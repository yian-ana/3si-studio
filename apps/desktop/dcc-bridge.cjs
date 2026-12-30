const { randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const { readFileSync, unlinkSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');

const ALLOWED_PROVIDERS = new Set(['3ds-max', 'blender', 'sketchup']);
const MAX_PAYLOAD_BYTES = 32 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const PROVIDER_ONLINE_MS = 5_000;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function sendJson(res, data, status = 200) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = MAX_PAYLOAD_BYTES) {
  const contentLength = Number(req.headers['content-length']);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw httpError(413, '同步数据超过大小限制。');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw httpError(413, '同步数据超过大小限制。');
    chunks.push(chunk);
  }
  if (!total) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, '请求 JSON 格式无效。');
  }
}

function normalizeProvider(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!ALLOWED_PROVIDERS.has(normalized)) {
    throw httpError(400, `不支持的建模软件标识：${value || '空'}`);
  }
  return normalized;
}

function validateOptionalImage(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > MAX_PAYLOAD_BYTES || !DATA_URL_RE.test(value)) {
    throw httpError(400, `${label} 必须是有效的 PNG/JPEG/WebP Base64 Data URL。`);
  }
  return value;
}

function sanitizePalette(palette) {
  if (!Array.isArray(palette)) return undefined;
  const out = [];
  for (const item of palette) {
    if (!item || typeof item !== 'object') continue;
    const hex = typeof item.hex === 'string' ? item.hex.trim().toUpperCase() : '';
    if (!/^#[0-9A-F]{6}$/.test(hex)) continue;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 120) : hex;
    out.push({ hex, name });
    if (out.length >= 256) break;
  }
  return out.length ? out : undefined;
}

function sanitizeCamera(camera) {
  if (!camera || typeof camera !== 'object' || Array.isArray(camera)) return undefined;
  const tuple3 = (val) => Array.isArray(val) && val.length === 3 && val.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? [val[0], val[1], val[2]] : undefined;
  const num = (val) => typeof val === 'number' && Number.isFinite(val) ? val : undefined;
  return {
    ...(typeof camera.name === 'string' && camera.name.trim() ? { name: camera.name.trim().slice(0, 120) } : {}),
    ...(num(camera.fov) ? { fov: camera.fov } : {}),
    ...(tuple3(camera.position) ? { position: tuple3(camera.position) } : {}),
    ...(tuple3(camera.target) ? { target: tuple3(camera.target) } : {}),
    ...(num(camera.width) && camera.width > 0 ? { width: Math.round(camera.width) } : {}),
    ...(num(camera.height) && camera.height > 0 ? { height: Math.round(camera.height) } : {}),
  };
}

function createDccBridge({
  discoveryDir,
  onViewport,
  onModelingChange,
  preferredPort = Number(process.env.THREE_SI_DCC_BRIDGE_PORT) || 18351,
} = {}) {
  const folder = discoveryDir || process.env.THREE_SI_DCC_BRIDGE_DIR
    || path.join(process.env.LOCALAPPDATA || process.env.APPDATA || process.cwd(), '3SI-Bridge');
  const discoveryFile = path.join(folder, 'dcc-bridge.json');
  const token = randomBytes(24).toString('hex');

  let server = null;
  let port = null;
  let seq = 0;
  let latestFrame = null;

  const providers = new Map();
  const modelingSessions = new Map();
  const commandQueues = new Map();
  const pendingCommands = new Map();

  function touchProvider(provider, meta = {}) {
    const existing = providers.get(provider) || { provider };
    const next = {
      ...existing,
      provider,
      ...(typeof meta.sceneName === 'string' && meta.sceneName.trim() ? { sceneName: meta.sceneName.trim().slice(0, 200) } : {}),
      ...(typeof meta.sourcePath === 'string' && meta.sourcePath.trim() ? { sourcePath: meta.sourcePath.trim().slice(0, 1024) } : {}),
      ...(typeof meta.version === 'string' && meta.version.trim() ? { version: meta.version.trim().slice(0, 64) } : {}),
      ...(Array.isArray(meta.capabilities) ? { capabilities: meta.capabilities.map(String).slice(0, 24) } : {}),
      lastSeenAt: new Date().toISOString(),
      lastSeenMs: Date.now(),
    };
    providers.set(provider, next);
    return next;
  }

  function formatFrameMeta(frame) {
    if (!frame) return null;
    return {
      seq: frame.seq,
      provider: frame.provider,
      sceneName: frame.sceneName,
      sourcePath: frame.sourcePath,
      camera: frame.camera,
      hasWireframe: Boolean(frame.lineartImage),
      hasDepth: Boolean(frame.depthImage),
      hasColorBlocks: Boolean(frame.colorBlockImage),
      paletteCount: frame.colorPalette?.length ?? 0,
      updatedAt: frame.updatedAt,
    };
  }

  function status() {
    const now = Date.now();
    const list = Array.from(providers.values()).map(({ lastSeenMs, ...info }) => ({
      ...info,
      online: now - (modelingSessions.get(info.provider)?.lastPoll ?? 0) < PROVIDER_ONLINE_MS,
    }));
    return {
      running: Boolean(server && port),
      port,
      discoveryFile,
      providers: list,
      latestFrameMeta: formatFrameMeta(latestFrame),
    };
  }

  function latestViewport() {
    return latestFrame;
  }

  function clearViewport() {
    latestFrame = null;
    return { ok: true };
  }

  function enqueueCommand(providerInput, action, params = {}, timeoutMs = 15_000, signal) {
    signal?.throwIfAborted();
    const provider = normalizeProvider(providerInput);
    if (typeof action !== 'string' || !action.trim() || action.length > 80) {
      throw httpError(400, '指令名称无效。');
    }
    const id = randomUUID();
    const command = {
      id,
      provider,
      action: action.trim(),
      params: params && typeof params === 'object' ? params : {},
      createdAt: new Date().toISOString(),
    };
    const queue = commandQueues.get(provider) || [];
    queue.push(command);
    commandQueues.set(provider, queue);

    return new Promise((resolve, reject) => {
      // A queued command must be picked up while this opt-in session is still online.
      // Once delivered, long modeling jobs keep their separate execution timeout.
      const session = modelingSessions.get(provider);
      const cancel = error => {
        clearTimeout(deliveryTimer);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        pendingCommands.delete(id);
        const q = commandQueues.get(provider);
        if (q) {
          const idx = q.findIndex((item) => item.id === id);
          if (idx >= 0) q.splice(idx, 1);
        }
        reject(error);
      };
      const onAbort = () => cancel(httpError(409, '已取消等待，已交给建模软件的指令需要核对执行结果。'));
      const timer = setTimeout(() => cancel(httpError(504, `等待 ${provider} 响应指令超时，请确认建模软件内的 3SI 桥接已开启。`)),
        Math.max(1000, Math.min(300_000, Number(timeoutMs) || 15_000)));
      timer.unref?.();
      const deliveryTimer = setTimeout(() => cancel(httpError(409, 'AI 建模连接已断开，未发送的指令已取消。')),
        Math.max(1, (session?.lastPoll ?? Date.now()) + PROVIDER_ONLINE_MS - Date.now()));
      deliveryTimer.unref?.();
      signal?.addEventListener('abort', onAbort, { once: true });
      pendingCommands.set(id, {
        resolve(value) { signal?.removeEventListener('abort', onAbort); resolve(value); },
        reject(error) { signal?.removeEventListener('abort', onAbort); reject(error); },
        timer, deliveryTimer, provider, session: session?.id,
      });
    });
  }

  async function handleRequest(req, res) {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const pathname = parsed.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, {
        ok: true,
        app: '3SI Studio',
        version: 1,
        providers: Array.from(ALLOWED_PROVIDERS),
      });
    }

    const headerToken = req.headers['x-3si-bridge-token'];
    if (headerToken !== token) {
      return sendJson(res, { error: '未授权的 DCC 桥接请求。' }, 401);
    }

    if (req.method === 'POST' && pathname === '/v1/dcc/heartbeat') {
      const body = await readJsonBody(req, 64 * 1024);
      const provider = normalizeProvider(body.provider);
      const info = touchProvider(provider, body);
      const queue = commandQueues.get(provider);
      return sendJson(res, { ok: true, provider: info.provider, pendingCommands: queue ? queue.length : 0 });
    }

    if (req.method === 'POST' && pathname === '/v1/dcc/viewport') {
      const body = await readJsonBody(req, MAX_PAYLOAD_BYTES);
      const provider = normalizeProvider(body.provider);
      const image = validateOptionalImage(body.image, '视口图像');
      if (!image) throw httpError(400, '缺少视口图像 data URL。');
      const lineartImage = validateOptionalImage(body.lineartImage ?? body.wireframeImage, '线框图');
      const depthImage = validateOptionalImage(body.depthImage, '深度图');
      const colorBlockImage = validateOptionalImage(body.colorBlockImage, '色块通道图');
      const colorPalette = sanitizePalette(body.colorPalette);

      seq += 1;
      const updatedAt = new Date().toISOString();
      latestFrame = {
        seq,
        provider,
        sceneName: typeof body.sceneName === 'string' && body.sceneName.trim() ? body.sceneName.trim().slice(0, 200) : '未命名场景',
        sourcePath: typeof body.sourcePath === 'string' && body.sourcePath.trim() ? body.sourcePath.trim().slice(0, 1024) : '',
        camera: sanitizeCamera(body.camera),
        image,
        ...(lineartImage ? { lineartImage } : {}),
        ...(depthImage ? { depthImage } : {}),
        ...(colorBlockImage ? { colorBlockImage } : {}),
        ...(colorPalette ? { colorPalette } : {}),
        updatedAt,
      };
      touchProvider(provider, {
        sceneName: latestFrame.sceneName,
        sourcePath: latestFrame.sourcePath,
        version: body.version,
        capabilities: body.capabilities,
      });
      // A manual frame does not authorize modeling or complete any command.
      onViewport?.(seq);
      return sendJson(res, { ok: true, seq, updatedAt });
    }

    if (req.method === 'GET' && (pathname === '/v1/dcc/commands/next' || pathname === '/v1/dcc/commands/poll')) {
      const provider = normalizeProvider(parsed.searchParams.get('provider'));
      const session = parsed.searchParams.get('session');
      if (!session || !/^[a-f0-9-]{32,36}$/i.test(session)) {
        return sendJson(res, { ok: true, command: null });
      }
      const prev = modelingSessions.get(provider);
      const now = Date.now();
      const changed = prev?.id !== session || now - prev.lastPoll >= PROVIDER_ONLINE_MS;
      clearTimeout(prev?.expires);
      const expires = onModelingChange && setTimeout(onModelingChange, PROVIDER_ONLINE_MS + 20);
      expires?.unref?.();
      modelingSessions.set(provider, { id: session, lastPoll: now, expires });
      touchProvider(provider, { capabilities: ['scene-info', 'run-script'] });
      if (changed) onModelingChange?.();
      const queue = commandQueues.get(provider);
      let nextCommand = null;
      while (queue?.length) {
        const candidate = queue.shift();
        const pending = pendingCommands.get(candidate.id);
        if (!pending) continue;
        clearTimeout(pending.deliveryTimer);
        if (pending.session === session) {
          nextCommand = candidate;
          break;
        }
        clearTimeout(pending.timer);
        pendingCommands.delete(candidate.id);
        pending.reject(httpError(409, 'AI 建模连接已更换，旧指令已取消。'));
      }
      return sendJson(res, { ok: true, command: nextCommand });
    }

    const resultMatch = pathname.match(/^\/v1\/dcc\/commands\/([a-f0-9-]{36})\/result$/);
    if (req.method === 'POST' && (resultMatch || pathname === '/v1/dcc/commands/result')) {
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const id = resultMatch ? resultMatch[1] : String(body.id || '').trim();
      const pending = id ? pendingCommands.get(id) : null;
      if (!pending) return sendJson(res, { ok: true, alreadyCompleted: true });
      clearTimeout(pending.deliveryTimer);
      clearTimeout(pending.timer);
      pendingCommands.delete(id);
      touchProvider(pending.provider);
      if (body.ok === false) {
        pending.reject(httpError(500, String(body.error || '建模软件执行指令失败。')));
      } else {
        pending.resolve({ ok: true, data: body.data ?? body.result ?? null });
      }
      return sendJson(res, { ok: true });
    }

    return sendJson(res, { error: '未知的桥接接口。' }, 404);
  }

  async function writeDiscovery() {
    await fs.mkdir(folder, { recursive: true });
    const isThreeSiExe = path.basename(process.execPath || '').toLowerCase() === '3si.exe';
    const updatedAt = new Date().toISOString();
    const payload = JSON.stringify({
      version: 1,
      host: '127.0.0.1',
      port,
      token,
      pid: process.pid,
      ...(isThreeSiExe ? { executable: process.execPath } : {}),
      updatedAt,
    }, null, 2);
    const pending = `${discoveryFile}.pending`;
    await fs.writeFile(pending, payload, 'utf8');
    await fs.rename(pending, discoveryFile);

    if (isThreeSiExe) {
      const appPathFile = path.join(folder, 'app-path.json');
      const appPathPending = `${appPathFile}.pending`;
      const appPayload = JSON.stringify({
        version: 1,
        executable: process.execPath,
        updatedAt,
      }, null, 2);
      await fs.writeFile(appPathPending, appPayload, 'utf8');
      await fs.rename(appPathPending, appPathFile);
    }
  }

  // Electron's will-quit does not wait for promises. Only remove our own record,
  // even if another bridge in the same process has taken over the directory.
  function removeDiscovery() {
    try {
      const parsed = JSON.parse(readFileSync(discoveryFile, 'utf8'));
      if (parsed.pid === process.pid && parsed.token === token) unlinkSync(discoveryFile);
    } catch {}
  }

  async function listenOn(candidatePort) {
    return new Promise((resolve, reject) => {
      const instance = createServer((req, res) => {
        handleRequest(req, res).catch((error) => {
          if (!res.headersSent && !res.destroyed) {
            sendJson(res, { error: error.message || '桥接服务内部错误。' }, error.status || 500);
          }
        });
      });
      instance.once('error', reject);
      instance.listen(candidatePort, '127.0.0.1', () => {
        instance.removeListener('error', reject);
        resolve(instance);
      });
    });
  }

  return {
    async start() {
      if (server) return { port, discoveryFile };
      try {
        server = await listenOn(preferredPort);
      } catch (error) {
        if (error.code !== 'EADDRINUSE' || preferredPort === 0) throw error;
        server = await listenOn(0);
      }
      port = server.address().port;
      await writeDiscovery();
      return { port, discoveryFile };
    },
    status,
    latestViewport,
    clearViewport,
    enqueueCommand,
    get token() { return token; },
    get port() { return port; },
    get discoveryFile() { return discoveryFile; },
    async close() {
      for (const [, pending] of pendingCommands) {
        clearTimeout(pending.deliveryTimer);
        clearTimeout(pending.timer);
        pending.reject(httpError(503, '3SI 桥接服务已关闭。'));
      }
      pendingCommands.clear();
      commandQueues.clear();
      for (const { expires } of modelingSessions.values()) clearTimeout(expires);
      modelingSessions.clear();
      if (server) {
        server.close();
        server.closeAllConnections?.();
        server = null;
        port = null;
      }
      removeDiscovery();
    },
  };
}

module.exports = { createDccBridge };
