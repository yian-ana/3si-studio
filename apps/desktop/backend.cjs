const { Worker } = require('node:worker_threads');
const { receiveFile } = require('../../server/project-store.js');
const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { appendFile, mkdir, readdir, readFile, stat, unlink, writeFile } = require('node:fs/promises');
const { readWindow, replaceUnique } = require('./agent-files.cjs');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { openProjectLibrary } = require('./project-library.cjs');
const { agentCompletion, tools: agentTools, instructions: agentInstructions } = require('./agent.cjs');
const { nativeTurn } = require('./native-turn.cjs');
const { importNativeSkp, validateModelEdges, cleanAbandonedImports } = require('./native-skp.cjs');
const { generateCanvasImage, generateOpenAiImage, magiBaseUrl } = require('./image-services.cjs');
const { getThreePromptUiCatalog } = require('./prompt-ui-catalog.cjs');
const { ensureCanvasImageResolution } = require('../../server/canvas-image-generation.js');
const { magiVideoRatios } = require('../../public/image-metadata.js');

const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};
const contentSecurity = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const canvasFiles = new Map([['', 'canvas.html'], ['styles.css', 'styles.css'], ['app.js', 'app.js'], ['canvas-i18n.js', 'canvas-i18n.js'], ['image-metadata.js', 'image-metadata.js']]);
const trialActions = new Set([
  'POST /api/agent/chat', 'POST /api/sketchup/import-path', 'POST /api/sketchup/import', 'POST /api/3ds-max/import', 'POST /api/blender/import',
  'POST /api/3d/style-reference-analysis', 'POST /api/3d/dcc/auto-annotate', 'POST /api/3d/canvas/images', 'POST /api/3d/canvas/videos/create',
  'POST /api/3d/canvas/polish',
]);

async function queryRegistryPaths(regKey, valueName) {
  if (process.platform !== 'win32') return [];
  return new Promise((resolve) => {
    execFile('reg', ['query', regKey, '/s', '/v', valueName], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) { resolve([]); return; }
      const hits = [];
      for (const line of stdout.split(/\r?\n/)) {
        const m = /\bREG_(?:SZ|EXPAND_SZ)\s+(.+)$/i.exec(line.trim());
        if (m && m[1]) hits.push(m[1].trim().replace(/^["']|["']$/g, ''));
      }
      resolve(hits);
    });
  });
}

async function queryFileAssocExecutables(ext, exeMatchRegex) {
  if (process.platform !== 'win32') return [];
  const runReg = (args) => new Promise((resolve) => {
    execFile('reg', args, { windowsHide: true, timeout: 3000 }, (err, stdout) => resolve(err || !stdout ? '' : stdout));
  });
  const progIds = new Set();
  const collectProgIds = (out) => {
    for (const line of out.split(/\r?\n/)) {
      const m = /\bREG_(?:SZ|EXPAND_SZ)\s+(.+)$/i.exec(line.trim());
      if (m && m[1] && !m[1].includes('\\')) progIds.add(m[1].trim());
      const sub = new RegExp(`HKEY_CLASSES_ROOT\\\\${ext.replace('.', '\\.')}\\\\([^\\\\\\s]+)`, 'i').exec(line.trim());
      if (sub && sub[1] && !/^(OpenWithProgids|OpenWithList|ShellNew|PersistentHandler)$/i.test(sub[1])) {
        progIds.add(sub[1].trim());
      }
    }
  };
  collectProgIds(await runReg(['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${ext}\\UserChoice`, '/v', 'ProgId']));
  collectProgIds(await runReg(['query', `HKCR\\${ext}`]));
  const openWith = await runReg(['query', `HKCR\\${ext}\\OpenWithProgids`]);
  for (const line of openWith.split(/\r?\n/)) {
    const m = /^\s*([^\s]+)\s+REG_(?:NONE|SZ)/i.exec(line);
    if (m && m[1]) progIds.add(m[1].trim());
  }
  const exes = [];
  for (const pid of progIds) {
    const cmdOut = await runReg(['query', `HKCR\\${pid}\\shell\\open\\command`, '/ve']);
    for (const line of cmdOut.split(/\r?\n/)) {
      const m = /\bREG_(?:SZ|EXPAND_SZ)\s+(.+)$/i.exec(line.trim());
      if (!m || !m[1]) continue;
      const rawCmd = m[1].trim();
      const quoted = /^"([^"]+\.exe)"/i.exec(rawCmd);
      const bare = /^([^\s"]+\.exe)/i.exec(rawCmd);
      const exePath = (quoted?.[1] || bare?.[1] || '').trim();
      if (exePath && exeMatchRegex.test(path.basename(exePath))) {
        exes.push(exePath);
      }
    }
  }
  return exes;
}

async function findDccExecutable(provider) {
  const drives = ['C:', 'D:', 'E:', 'F:'];
  const candidates = [];
  const pushIfFile = async (p) => {
    if (!p) return;
    const s = await stat(p).catch(() => null);
    if (s?.isFile() && !candidates.includes(p)) candidates.push(p);
  };
  const scanDirPattern = async (baseDir, prefixRegex, exeName) => {
    const entries = await readdir(baseDir, { withFileTypes: true }).catch(() => []);
    const matched = entries
      .filter((e) => e.isDirectory() && prefixRegex.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dirName of matched) {
      await pushIfFile(path.join(baseDir, dirName, exeName));
    }
  };

  if (provider === '3ds-max') {
    for (const p of await queryFileAssocExecutables('.max', /^3dsmax\.exe$/i)) await pushIfFile(p);
    const regDirs = [
      ...(await queryRegistryPaths('HKLM\\SOFTWARE\\Autodesk\\3dsMax', 'Installdir')),
      ...(await queryRegistryPaths('HKLM\\SOFTWARE\\Autodesk\\3dsMax', 'Location')),
    ].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dir of regDirs) await pushIfFile(path.join(dir, '3dsmax.exe'));
    const appPaths = await queryRegistryPaths('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\3dsmax.exe', '');
    for (const p of appPaths) await pushIfFile(p);
    for (const d of drives) {
      await scanDirPattern(`${d}\\Program Files\\Autodesk`, /^3ds Max/i, '3dsmax.exe');
      await scanDirPattern(`${d}\\Autodesk`, /^3ds Max/i, '3dsmax.exe');
    }
  } else if (provider === 'sketchup') {
    for (const p of await queryFileAssocExecutables('.skp', /^sketchup\.exe$/i)) await pushIfFile(p);
    const appPaths = await queryRegistryPaths('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\SketchUp.exe', '');
    for (const p of appPaths) await pushIfFile(p);
    for (const d of drives) {
      await scanDirPattern(`${d}\\Program Files\\SketchUp`, /^SketchUp/i, 'SketchUp.exe');
      await scanDirPattern(`${d}\\SketchUp`, /^SketchUp/i, 'SketchUp.exe');
      const entries = await readdir(`${d}\\Program Files\\SketchUp`, { withFileTypes: true }).catch(() => []);
      for (const e of entries.filter((x) => x.isDirectory() && /^SketchUp/i.test(x.name)).sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true }))) {
        await pushIfFile(path.join(`${d}\\Program Files\\SketchUp`, e.name, 'SketchUp', 'SketchUp.exe'));
      }
    }
  } else if (provider === 'blender') {
    for (const p of await queryFileAssocExecutables('.blend', /^blender(?:-launcher)?\.exe$/i)) {
      const sibling = path.join(path.dirname(p), 'blender.exe');
      await pushIfFile(sibling);
      await pushIfFile(p);
    }
    const appPaths = await queryRegistryPaths('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\blender.exe', '');
    for (const p of appPaths) await pushIfFile(p);
    for (const d of drives) {
      await scanDirPattern(`${d}\\Program Files\\Blender Foundation`, /^Blender/i, 'blender.exe');
      await scanDirPattern(`${d}\\Blender Foundation`, /^Blender/i, 'blender.exe');
    }
  }
  return candidates[0] || null;
}

function isPrivateOrBlockedHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '0:0:0:0:0:0:0:1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true;
  }
  return false;
}

async function fetchPublicWebpageLocal(rawUrl, fetchImpl = fetch, signal) {
  let parsed;
  try { parsed = new URL(String(rawUrl || '').trim()); } catch { throw httpError(400, '网址格式无效。'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || isPrivateOrBlockedHost(parsed.hostname)) {
    throw httpError(400, '仅允许访问公开的 http/https 网页地址。');
  }
  const resp = await fetchImpl(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    },
  });
  if (!resp.ok) throw httpError(502, `网页请求失败（HTTP ${resp.status}）。`);
  const html = (await resp.text()).slice(0, 600_000);
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim();
  const imgUrls = [];
  const seenImg = new Set();
  const pushImg = (u) => {
    if (!u || imgUrls.length >= 4) return;
    try {
      const abs = new URL(u, parsed.toString()).toString();
      if (!/^https?:\/\//i.test(abs) || isPrivateOrBlockedHost(new URL(abs).hostname)) return;
      if (/\.(svg|ico|gif)(\?|$)/i.test(abs) || /logo|icon|avatar|sprite|pixel|tracking/i.test(abs)) return;
      if (seenImg.has(abs)) return;
      seenImg.add(abs);
      imgUrls.push(abs);
    } catch {}
  };
  for (const m of html.matchAll(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi)) pushImg(m[1]);
  for (const m of html.matchAll(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/gi)) pushImg(m[1]);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 12000);
  const images = [];
  for (const imgUrl of imgUrls) {
    try {
      const ir = await fetchImpl(imgUrl, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!ir.ok) continue;
      const ct = (ir.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(ct)) continue;
      const buf = Buffer.from(await ir.arrayBuffer());
      if (buf.length < 4096 || buf.length > 4 * 1024 * 1024) continue;
      images.push({ url: imgUrl, dataUrl: `data:${ct};base64,${buf.toString('base64')}` });
    } catch {}
  }
  return { ok: true, url: parsed.toString(), title, text, images };
}

async function searchWebLocal(query, fetchImpl = fetch, signal) {
  const q = String(query || '').trim();
  if (!q) throw httpError(400, '请输入搜索关键词。');
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
  const resp = await fetchImpl(url, {
    method: 'GET',
    signal,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
  });
  if (!resp.ok) throw httpError(502, `搜索服务返回 HTTP ${resp.status}`);
  const html = await resp.text();
  const results = [];
  const blocks = html.split(/class="result__body"/i).slice(1, 10);
  for (const block of blocks) {
    const linkMatch = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!linkMatch) continue;
    let href = linkMatch[1].replace(/&amp;/g, '&');
    const uddg = /[?&]uddg=([^&]+)/.exec(href);
    if (uddg) { try { href = decodeURIComponent(uddg[1]); } catch {} }
    const title = linkMatch[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const snipMatch = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i.exec(block);
    const snippet = (snipMatch?.[1] || snipMatch?.[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (title && href) results.push({ title, url: href, snippet });
  }
  return { ok: true, query: q, results };
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readBytes(req, maxBytes) {
  if (Number(req.headers['content-length']) > maxBytes) {
    throw httpError(413, '文件或请求资料超过大小限制。');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) throw httpError(413, '文件或请求资料超过大小限制。');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readJson(req, maxBytes = 96 * 1024 * 1024) {
  const bytes = await readBytes(req, maxBytes);
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw httpError(400, '无法读取请求内容。');
  }
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function openLibrary(folder, getDefaultProjectParent) {
  return { ...openProjectLibrary(folder, getDefaultProjectParent ?? (() => folder)), pending: new Map(), recent: new Map() };
}

function desktopBackend({ folder, getDefaultProjectParent, staticDir, token, getService, resolveImageService = async () => null, fetchImpl = fetch, sketchup, maxInbox, blenderInbox, dccBridge, nativeWorker, runSketchUpPath, getCodex = () => null, getClaude = () => null, getCodeBuddy = () => null, getAntigravity = () => null, trial, commercialMode = false, requireLoginGate = false }) {
  let optimizing = false;
  const library = openLibrary(folder, getDefaultProjectParent);
  const engine = () => import('../../server/three-render.mjs');
  const sketchUpImports = new Set();
  let pathImportActive = false;
  const shutdown = new AbortController();
  const mcpEventClients = new Set();
  const mcpPendingCalls = new Map();
  const nativeTurns = new Map();
  let mcpHeartbeatTimer = null;
  const ensureMcpHeartbeat = () => {
    if (mcpHeartbeatTimer) return;
    mcpHeartbeatTimer = setInterval(() => {
      for (const client of mcpEventClients) {
        if (client.writableEnded || client.destroyed) { mcpEventClients.delete(client); continue; }
        try { client.write(': ping\n\n'); } catch { mcpEventClients.delete(client); }
      }
      if (!mcpEventClients.size && mcpHeartbeatTimer) {
        clearInterval(mcpHeartbeatTimer);
        mcpHeartbeatTimer = null;
      }
    }, 25_000);
  };

  async function saveSketchUpImport(db, user, ticket, initialWorkspace, signal, parent) {
    const hash = createHash('sha256').update(ticket.bytes).digest('hex');
    const previous = db.loadProject(user, ticket.projectId);
    const modelChanged = !previous?.modelAssetId || previous.workspace?.sketchUpLink?.modelHash !== hash;
    let modelBytes = ticket.bytes;
    if (modelChanged) {
      const { validateGlb, optimizeGlb } = await import('../../server/glb-optimizer.mjs');
      await validateGlb(modelBytes);
      if (modelBytes.length > 40 * 1024 * 1024) {
        try {
          const optimized = await optimizeGlb(modelBytes, { maxTextureSize: 2048 });
          if (optimized && optimized.length > 20 && optimized.length < modelBytes.length) {
            modelBytes = optimized;
          }
        } catch {
          // Keep validated original bytes if optimization fails on an exotic GLB.
        }
      }
    }
    const workspace = { ...(previous?.workspace ?? initialWorkspace) };
    const needsRebind = Boolean(modelChanged && workspace.materialBindings?.length);
    if (modelChanged) {
      workspace.materialBindings = [];
      delete workspace.viewportEdits;
    }
    workspace.sketchUpLink = { modelHash: hash, syncedAt: new Date().toISOString(), ...(ticket.provider ? { provider: ticket.provider } : {}) };
    const project = {
      ...previous, id: ticket.projectId, kind: '3d', name: previous?.name ?? ticket.name,
      updatedAt: workspace.sketchUpLink.syncedAt, workspace,
    };
    signal?.throwIfAborted();
    if (modelChanged) db.saveProjectModel(user, project, modelBytes, parent);
    else db.saveProject(user, project);
    return { projectId: ticket.projectId, updated: Boolean(previous), needsRebind };
  }

  const skillsDir = path.join(folder, 'skills');
  const workflowsDir = path.join(folder, 'workflows');
  const libraryDir = path.join(folder, 'library');
  const libraryFile = path.join(libraryDir, 'index.json');
  const libraryFilesDir = path.join(libraryDir, 'files');
  const legacyStudioDir = path.join(folder, '.3si-studio');
  const legacySkillsFile = path.join(legacyStudioDir, 'skills.json');
  const legacyLibraryFile = path.join(legacyStudioDir, 'library.json');
  const legacyLibraryFilesDir = path.join(legacyStudioDir, 'library-files');

  const BUILTIN_SKILLS = [
    {
      id: 'builtin-auto-annotate-live',
      name: '视口画面自动标点',
      description: '自动识别当前同步视口的主要硬装与软装，直接在画面上落好红色半透明编号点位，具体材质由设计师自行指定。',
      category: '自动工作流',
      kind: 'workflow',
      tags: ['自动标点', '视口同步', '材质定位'],
      builtin: true,
      source: 'builtin',
      instructions: '执行视口画面自动标点工作流：直接观察随消息附带的同步视口画面，识别其中最多 10 个（建议 4~8 个）最核心的硬装（墙面、地面、柜体、立面）与软装（沙发、地毯、窗帘、桌椅），不要查询本地资源库，也不要绑定任何材质图（libraryItemId）或纯色（solidColor），仅调用 annotate_live_viewport 一次性落好纯编号点位（坐标瞄准各物体可见区域中心，硬装填 hard、软装填 soft），在底部生成最多 10 个待配材质卡片留给用户自行决定。完成后用简洁清单列出每个编号对应的物体。',
    },
  ];

  async function readJsonFile(filePath, fallback) {
    try {
      const raw = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  async function writeJsonFile(filePath, data) {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  function parseSkillMarkdown(raw, fileName) {
    const text = String(raw || '').replace(/\r\n/g, '\n');
    const baseName = fileName.replace(/\.md$/i, '');
    let meta = {};
    let body = text.trim();
    const fm = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
    if (fm) {
      for (const line of fm[1].split('\n')) {
        const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
        if (!kv) continue;
        const key = kv[1].trim();
        let val = kv[2].trim();
        if (val.startsWith('[') && val.endsWith(']')) {
          try { meta[key] = JSON.parse(val); continue; } catch {}
          meta[key] = val.slice(1, -1).split(/[,，]/).map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
        } else {
          meta[key] = val.replace(/^["']|["']$/g, '');
        }
      }
      body = fm[2].trim();
    }
    const headingMatch = /^#\s+(.+)$/m.exec(body);
    const name = String(meta.name || headingMatch?.[1] || baseName).trim().slice(0, 80);
    const id = String(meta.id || `md-${baseName}`).trim().slice(0, 80);
    const tags = Array.isArray(meta.tags)
      ? meta.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 10)
      : typeof meta.tags === 'string' && meta.tags ? meta.tags.split(/[,，]/).map(t => t.trim()).filter(Boolean).slice(0, 10) : [];
    return {
      id,
      fileName,
      name,
      description: String(meta.description || '').trim().slice(0, 400),
      category: String(meta.category || '本地技能').trim().slice(0, 40) || '本地技能',
      kind: ['prompt', 'workflow', 'local_bridge'].includes(meta.kind) ? meta.kind : 'prompt',
      instructions: body,
      tags,
      builtin: false,
      source: meta.source === 'community' ? 'community' : 'local',
    };
  }

  function formatSkillMarkdown(record) {
    const safeTags = JSON.stringify(record.tags || []);
    const escapeVal = (v) => String(v || '').replace(/\r?\n/g, ' ').trim();
    return [
      '---',
      `id: ${escapeVal(record.id)}`,
      `name: ${escapeVal(record.name)}`,
      `description: ${escapeVal(record.description)}`,
      `category: ${escapeVal(record.category)}`,
      `kind: ${escapeVal(record.kind)}`,
      `source: ${escapeVal(record.source || 'local')}`,
      `tags: ${safeTags}`,
      '---',
      '',
      record.instructions.trim(),
      '',
    ].join('\n');
  }

  function safeSkillFileName(name, id) {
    const slug = String(name || '').trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 48).trim() || id;
    const shortId = String(id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8);
    return `${slug}-${shortId}.md`;
  }

  async function ensureStudioDirs() {
    await Promise.all([
      mkdir(skillsDir, { recursive: true }),
      mkdir(workflowsDir, { recursive: true }),
      mkdir(libraryFilesDir, { recursive: true }),
    ]);
  }

  async function migrateLegacySkillsOnce() {
    const legacy = await readJsonFile(legacySkillsFile, []);
    if (!legacy.length) return;
    await ensureStudioDirs();
    const existingFiles = new Set((await readdir(skillsDir).catch(() => [])).filter(f => /\.md$/i.test(f)));
    for (const item of legacy) {
      if (!item?.name || !item?.instructions) continue;
      const fileName = safeSkillFileName(item.name, item.id || randomUUID());
      if (!existingFiles.has(fileName)) {
        await writeFile(path.join(skillsDir, fileName), formatSkillMarkdown({
          id: item.id || randomUUID(),
          name: item.name,
          description: item.description || '',
          category: item.category || '本地技能',
          kind: item.kind || 'prompt',
          source: item.source || 'local',
          tags: Array.isArray(item.tags) ? item.tags : [],
          instructions: item.instructions,
        }), 'utf8');
      }
    }
    await unlink(legacySkillsFile).catch(() => {});
  }

  async function listLocalSkills() {
    await ensureStudioDirs();
    await migrateLegacySkillsOnce();
    const entries = await readdir(skillsDir).catch(() => []);
    const custom = [];
    for (const fileName of entries.filter(f => /\.md$/i.test(f)).sort()) {
      try {
        const raw = await readFile(path.join(skillsDir, fileName), 'utf8');
        const parsed = parseSkillMarkdown(raw, fileName);
        if (parsed.instructions) custom.push(parsed);
      } catch {}
    }
    return [...BUILTIN_SKILLS, ...custom];
  }

  async function saveLocalSkill(input) {
    await ensureStudioDirs();
    const name = String(input?.name || '').trim().slice(0, 80);
    const instructions = String(input?.instructions || '').trim();
    if (!name || !instructions) throw httpError(400, '请填写技能名称和技能指令内容。');
    const nowIso = new Date().toISOString();
    const id = typeof input.id === 'string' && input.id.trim() && !input.id.startsWith('builtin-')
      ? input.id.trim().slice(0, 80) : randomUUID();
    const record = {
      id,
      name,
      description: String(input?.description || '').trim().slice(0, 400),
      category: String(input?.category || '本地技能').trim().slice(0, 40) || '本地技能',
      kind: ['prompt', 'workflow', 'local_bridge'].includes(input?.kind) ? input.kind : 'prompt',
      instructions,
      tags: Array.isArray(input?.tags) ? input.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 10) : [],
      builtin: false,
      source: input?.source === 'community' ? 'community' : 'local',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    // Remove older file with same id if renamed
    const existing = await listLocalSkills();
    const prev = existing.find(s => !s.builtin && s.id === id);
    const fileName = prev?.fileName || safeSkillFileName(name, id);
    await writeFile(path.join(skillsDir, fileName), formatSkillMarkdown(record), 'utf8');
    return { ...record, fileName };
  }

  async function deleteLocalSkill(id) {
    if (String(id).startsWith('builtin-')) throw httpError(400, '内置技能不可删除。');
    const existing = await listLocalSkills();
    const target = existing.find(s => !s.builtin && s.id === id);
    if (target?.fileName) {
      await unlink(path.join(skillsDir, target.fileName)).catch(() => {});
    }
    return { ok: true };
  }

  const RESOURCE_CATEGORIES = new Set(['texture', 'furniture', 'style', 'environment', 'prompt_snippet']);

  function resolveLibraryDirs(scopedRef, projectId) {
    if (!projectId) {
      return {
        indexFile: libraryFile,
        filesDir: libraryFilesDir,
        legacyIndex: legacyLibraryFile,
        legacyFiles: legacyLibraryFilesDir,
        mediaQuery: '',
        scope: 'global',
      };
    }
    if (!/^[\w-]{1,128}$/.test(String(projectId))) throw httpError(400, '项目 ID 格式无效。');
    const pFolder = scopedRef.projectFolder(String(projectId));
    const dir = path.resolve(pFolder) === path.resolve(folder)
      ? path.join(folder, 'project-library', 'projects', String(projectId), 'library')
      : path.join(pFolder, 'library');
    return {
      indexFile: path.join(dir, 'index.json'),
      filesDir: path.join(dir, 'files'),
      legacyIndex: null,
      legacyFiles: null,
      mediaQuery: `?projectId=${encodeURIComponent(String(projectId))}`,
      scope: 'project',
    };
  }

  async function listLocalLibrary(category, scopedRef = null, projectId = '') {
    await ensureStudioDirs();
    const dirs = resolveLibraryDirs(scopedRef, projectId);
    let items = await readJsonFile(dirs.indexFile, []);
    if (!items.length && dirs.legacyIndex) {
      const legacy = await readJsonFile(dirs.legacyIndex, []);
      if (legacy.length) items = legacy;
    }
    const filtered = category && RESOURCE_CATEGORIES.has(category) ? items.filter(i => i.category === category) : items;
    return filtered.map(({ fileName, ...rest }) => ({
      ...rest,
      scope: dirs.scope,
      ...(fileName ? { imageUrl: `/api/desktop/library/media/${fileName}${dirs.mediaQuery}` } : {}),
    }));
  }

  async function saveLocalLibraryItem(input, scopedRef = null) {
    const projectId = typeof input?.projectId === 'string' ? input.projectId.trim() : '';
    const dirs = resolveLibraryDirs(scopedRef, projectId);
    const name = String(input?.name || '').trim().slice(0, 100);
    if (!name) throw httpError(400, '请填写资源名称。');
    const category = RESOURCE_CATEGORIES.has(input?.category) ? input.category : 'texture';
    const promptText = String(input?.promptText || '').trim().slice(0, 4000);
    let fileName = '';
    if (typeof input?.imageDataUrl === 'string' && input.imageDataUrl.trim()) {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(input.imageDataUrl.trim());
      if (!match) throw httpError(400, '资源图片仅支持 PNG、JPG 或 WebP。');
      const bytes = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw httpError(400, '资源图片超过 10 MB 限制。');
      const ext = match[1].toLowerCase() === 'image/png' ? 'png' : match[1].toLowerCase() === 'image/webp' ? 'webp' : 'jpg';
      await mkdir(dirs.filesDir, { recursive: true });
      fileName = `${randomUUID()}.${ext}`;
      await writeFile(path.join(dirs.filesDir, fileName), bytes);
    }
    if (!fileName && !promptText) throw httpError(400, '请上传一张参考图，或填写常用提示词内容。');
    await mkdir(path.dirname(dirs.indexFile), { recursive: true });
    const items = await readJsonFile(dirs.indexFile, []);
    const record = {
      id: randomUUID(),
      category,
      name,
      tags: Array.isArray(input?.tags) ? input.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 10) : [],
      ...(fileName ? { fileName } : {}),
      ...(promptText ? { promptText } : {}),
      createdAt: new Date().toISOString(),
    };
    items.unshift(record);
    await writeJsonFile(dirs.indexFile, items);
    const { fileName: fn, ...rest } = record;
    return { ...rest, scope: dirs.scope, ...(fn ? { imageUrl: `/api/desktop/library/media/${fn}${dirs.mediaQuery}` } : {}) };
  }

  async function deleteLocalLibraryItem(id, scopedRef = null, projectId = '') {
    const dirs = resolveLibraryDirs(scopedRef, projectId);
    const items = await readJsonFile(dirs.indexFile, []);
    const target = items.find(i => i.id === id);
    const next = items.filter(i => i.id !== id);
    await writeJsonFile(dirs.indexFile, next);
    if (target?.fileName) {
      await unlink(path.join(dirs.filesDir, target.fileName)).catch(() => {});
    }
    return { ok: true };
  }

  async function serveFile(pathname, res) {
    const canvasFile = pathname.startsWith('/desktop-canvas/') && canvasFiles.get(pathname.slice('/desktop-canvas/'.length));
    // Older 3D views may still request /3d/fonts/. Both paths resolve to public/fonts.
    const sharedFont = pathname === '/studio-fonts.css' || /^\/(?:3d\/)?fonts\/BaiWuchangKeke-(Thin|Regular|Bold)\.ttf$/.test(pathname);
    const root = canvasFile || sharedFont ? path.resolve(__dirname, '../../public') : staticDir;
    const relative = canvasFile || (pathname === '/3d' || pathname === '/3d/' ? 'index.html'
      : decodeURIComponent(pathname.replace(/^\/(?:3d\/)?/, '')));
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) throw httpError(404, '资源不存在。');
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw httpError(404, '资源不存在。');
    res.writeHead(200, {
      'Content-Type': contentTypes[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      ...(sharedFont ? { 'Cache-Control': 'private, max-age=3600' } : {}),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': canvasFile === 'canvas.html'
        ? contentSecurity.replace("frame-ancestors 'none'", "frame-ancestors 'self'").replace("object-src 'none'", "frame-src 'none'; object-src 'none'")
        : contentSecurity.replace("object-src 'none'", "frame-src 'self'; object-src 'none'"),
    });
    await pipeline(createReadStream(file), res);
  }

  async function runAi(scoped, kind, payload, signal) {
    const { db, user, pending, recent } = scoped;
    if (!payload.projectId || db.loadProject(user, payload.projectId)?.kind !== '3d') {
      throw httpError(404, '项目不存在。');
    }
    const key = /^[\w-]{36}$/.test(payload.requestId || '')
      ? `${kind}:${payload.projectId}:${payload.requestId}` : null;
    if (key && pending.has(key)) return pending.get(key);
    const previous = key && recent.get(key);
    if (previous && Date.now() < previous.until) {
      if (!previous.result) throw httpError(409, '该请求已经完成，请在项目中核对结果，未重复提交。');
      return previous.result;
    }
    const call = (async () => {
      if (payload.serviceChoice?.serviceId === '3si-cloud' && ['render', 'canvas'].includes(kind)) {
        const caps = trial?.imageCapabilities?.(payload.serviceChoice.model);
        const ratio = payload.aspectRatio;
        if (ratio && ratio !== 'auto' && !caps?.isUpscale && !caps?.isLayerDecomposition &&
            caps?.aspectRatios?.length && !caps.aspectRatios.includes(ratio)) {
          throw httpError(400, `当前模型不支持 ${ratio} 画幅，未提交生成，请先选择支持的画幅。`);
        }
      }
      if (kind === 'render') {
        if (payload.serviceChoice?.serviceId === '3si-cloud') {
          if (!trial) throw httpError(409, '当前版本尚未配置 3SI Cloud。');
          const { projectId, ...request } = payload;
          return trial.generate({ ...request, model: payload.serviceChoice.model }, signal);
        }
        if (requireLoginGate) await trial?.requireActive();
      }
      const canvas = kind === 'canvas';
      if (canvas && !['generate', 'edit'].includes(payload.operation)) throw httpError(400, '画布操作无效。');
      if (canvas && payload.serviceChoice?.serviceId === '3si-cloud') {
        if (!trial) throw httpError(409, '当前版本尚未配置 3SI Cloud。');
        const { projectId, ...request } = payload;
        const result = await trial.canvasImage({ ...request, model: payload.serviceChoice.model }, signal);
        let image = result.image;
        const isMultiLayer = Array.isArray(result.images) && result.images.length > 1;
        if (!isMultiLayer && payload.quality === '2K' && typeof image === 'string' && image.includes(',')) {
          const base64 = image.slice(image.indexOf(',') + 1);
          const resized = await ensureCanvasImageResolution(Buffer.from(base64, 'base64'), '2K');
          if (resized.upscaled) image = `data:${resized.mimeType};base64,${resized.imageBytes.toString('base64')}`;
        }
        return { ...result, image };
      }
      const legacyGpt = kind === 'render' && (payload.renderProvider === 'gpt' || payload.model === 'gpt-image-2');
      const selected = payload.serviceChoice && await resolveImageService(canvas ? payload.operation : kind, payload.serviceChoice);
      const service = payload.serviceChoice || canvas ? selected : await getService(legacyGpt ? 'gpt' : kind);
      if (!service?.apiKey) throw httpError(409, '请先在设置中配置对应的 AI 服务。');
      const gpt = kind === 'render' && (selected ? ['gpt', 'openai'].includes(selected.protocol) : legacyGpt);
      const render = await engine();
      const upstreamFetch = (url, init) => fetchImpl(url, {
        ...init, redirect: 'error', signal: AbortSignal.any([signal, init?.signal, AbortSignal.timeout(240_000)].filter(Boolean)),
      });
      try {
        if (kind === 'analysis') {
          return { analysis: await render.analyzeThreeStyleReferencePrompt(service, payload, upstreamFetch) };
        }
        const geminiModels = ['gemini-3-pro-image-preview', 'gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'];
        const model = selected?.model ?? (gpt ? 'gpt-image-2' : payload.model ?? service.model);
        if (!canvas && !selected && !gpt && !geminiModels.includes(model)) throw httpError(400, '不支持的 Gemini 图像模型。');
        const requestedSize = String(payload.imageSize || payload.quality || '2K').toUpperCase();
        const imageSize = model === 'gemini-2.5-flash-image' ? '1K'
          : ['1K', '2K', '4K'].includes(requestedSize) ? requestedSize : '2K';
        let image;
        if (canvas) image = await generateCanvasImage(service, payload, upstreamFetch, signal);
        else if (selected?.protocol === 'openai') {
          image = await generateOpenAiImage(service, {
            ...render.prepareThreeImageInputs(payload), aspectRatio: payload.aspectRatio, quality: imageSize,
          }, upstreamFetch, signal);
        } else if (selected?.protocol === 'google') {
          image = await render.renderWithOfficialGoogle(service, { ...payload, imageSize }, upstreamFetch, signal);
        } else if (gpt) image = await render.generateWithGpt({ ...service, model }, payload, upstreamFetch);
        else image = await render.generateThreeImage(
            { ...service, model, protocol: 'gemini-relay', allowConfiguredModels: Boolean(selected) },
            { ...payload, model, imageSize }, upstreamFetch,
        );
        if (/^https?:\/\//i.test(image)) {
          const { bytes, contentType } = await render.fetchProxyImage(image, (url, init) =>
            fetchImpl(url, { ...init, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) }));
          image = `data:${contentType};base64,${bytes.toString('base64')}`;
        }
        if (canvas) {
          if (payload.quality === '2K') {
            const base64 = image.slice(image.indexOf(',') + 1);
            const resized = await ensureCanvasImageResolution(Buffer.from(base64, 'base64'), '2K');
            if (resized.upscaled) image = `data:${resized.mimeType};base64,${resized.imageBytes.toString('base64')}`;
          }
          return { image, model, serviceId: service.id, serviceName: service.name };
        }
        return { image, model, renderProvider: gpt ? 'gpt' : 'gemini', imageSize: gpt ? undefined : imageSize,
          ...(selected ? { serviceId: selected.id, serviceName: selected.name } : {}) };
      } catch (error) {
        if (error.status === 400) throw error;
        const raw = String(error.message || 'AI 服务请求失败。');
        const secret = service.apiKey.replace(/^Bearer\s+/i, '');
        const message = raw.split(secret).join('••••').slice(0, 500);
        throw httpError(502, message);
      }
    })();
    if (key) pending.set(key, call);
    try {
      const result = await call;
      if (key) {
        // Keep only one large result, but remember other completed IDs through the retry window.
        for (const [id, entry] of recent) {
          if (entry.until <= Date.now()) recent.delete(id);
          else delete entry.result;
        }
        recent.set(key, { result, until: Date.now() + 300_000 });
      }
      return result;
    } finally {
      if (key) pending.delete(key);
    }
  }

  async function runCanvasVideo(scoped, body, query) {
    const { db, user } = scoped;
    if (!body.projectId || db.loadProject(user, body.projectId)?.kind !== '3d') throw httpError(404, '项目不存在。');
    if (body.serviceChoice?.serviceId === '3si-cloud') {
      if (!trial) throw httpError(409, '当前版本尚未配置 3SI Cloud。');
      if (!query) {
        const { projectId, ...request } = body;
        if (body.serviceChoice.model === 'd5db1e5b-cc6b-4aea-baff-6e642f326d98' && !body.quoteId && body.quoteOnly !== true) {
          throw httpError(409, '视频超分需支持按源片报价的服务，请更换模型。');
        }
        return trial.canvasVideoCreate({ ...request, model: body.serviceChoice.model });
      }
      const polled = await trial.canvasVideoQuery({ jobId: body.jobId });
      if (polled.status === 'complete' && typeof polled.videoDataUrl === 'string' && polled.videoDataUrl.includes(',')) {
        const base64 = polled.videoDataUrl.slice(polled.videoDataUrl.indexOf(',') + 1);
        const bytes = Buffer.from(base64, 'base64');
        const mime = polled.mimeType === 'video/webm' ? 'video/webm' : 'video/mp4';
        const asset = db.saveAssetBytes(user, bytes, mime, body.projectId);
        return { status: 'complete', costPoints: polled.costPoints, videoUrl: `/api/project-assets/${asset.id}` };
      }
      if (polled.status === 'complete' && typeof polled.videoUrl === 'string' && /^https?:\/\//i.test(polled.videoUrl)) {
        const media = await fetchImpl(polled.videoUrl, { redirect: 'follow', signal: AbortSignal.timeout(90_000) });
        if (!media.ok || !media.body) throw httpError(502, '无法下载生成的视频文件。');
        let mime = (media.headers.get('content-type') ?? 'video/mp4').split(';')[0].trim().toLowerCase();
        const chunks = [];
        let size = 0;
        for await (const chunk of media.body) {
          size += chunk.length;
          if (size > 80 * 1024 * 1024) throw httpError(502, '视频超过 80 MB 的下载限制。');
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks, size);
        if (mime === 'application/octet-stream' && bytes.subarray(4, 8).toString('ascii') === 'ftyp') mime = 'video/mp4';
        if (!['video/mp4', 'video/webm'].includes(mime)) mime = 'video/mp4';
        const asset = db.saveAssetBytes(user, bytes, mime, body.projectId);
        return { status: 'complete', costPoints: polled.costPoints, videoUrl: `/api/project-assets/${asset.id}` };
      }
      return polled;
    }
    const service = await resolveImageService('video', body.serviceChoice);
    if (!service?.apiKey || !['video', 'seedance', 'magi'].includes(service.protocol)) {
      throw httpError(409, '请在服务中选择可用的图生视频模型。');
    }
    const seedance = service.protocol === 'seedance';
    const magi = service.protocol === 'magi';
    const ark = seedance || magi;
    const base = magi ? magiBaseUrl : service.baseUrl.replace(/\/+$/, '');
    const ratios = magi ? magiVideoRatios : seedance ? ['auto', '16:9', '1:1', '9:16', '21:9'] : ['16:9', '1:1', '9:16'];
    const validDuration = magi ? Number.isInteger(body.duration) && body.duration >= 4 && body.duration <= 30
      : [5, 8, 10].includes(body.duration);
    const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 240 && !/[\x00-\x1f]/.test(value);
    const { referenceImage: reference, lastFrameImage } = body;
    const isImage = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
    if (query ? !validId(body.jobId) : typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 12000
      || !ratios.includes(body.aspectRatio) || !validDuration || !isImage(reference)
      || (lastFrameImage != null && (!ark || !isImage(lastFrameImage)))) {
      throw httpError(400, '图生视频的输入或任务编号无效。');
    }
    const endpoint = ark
      ? '/contents/generations/tasks' + (query ? '/' + encodeURIComponent(body.jobId) : '')
      : (query ? '/video/query?id=' + encodeURIComponent(body.jobId) : '/video/create');
    const frame = (url, role) => ({ type: 'image_url', image_url: { url }, role });
    const payload = ark ? {
      model: service.model, content: [{ type: 'text', text: body.prompt }, frame(reference, 'first_frame'),
        ...(lastFrameImage ? [frame(lastFrameImage, 'last_frame')] : [])],
      duration: body.duration, generate_audio: false,
      ...(magi ? { ratio: body.aspectRatio, resolution: '1080p' }
        : { ratio: 'adaptive', resolution: '720p', output_format: 'mp4' }),
    } : { model: service.model, prompt: body.prompt, aspect_ratio: body.aspectRatio, duration: body.duration, images: [reference] };
    try {
      const response = await fetchImpl(base + endpoint, {
        method: query ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + service.apiKey },
        ...(query ? {} : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(60_000), redirect: 'error',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || result.error || `视频接口 HTTP ${response.status}。`);
      if (!query) {
        if (!validId(result.id)) throw new Error('视频服务未返回任务编号。');
        return { jobId: result.id, serviceName: service.name };
      }
      const status = String(result.status).toLowerCase();
      if (['failed', 'error', 'canceled', 'cancelled', 'expired'].includes(status)) {
        return { status: 'failed', error: String(result.error?.message || result.error || '视频服务报告任务失败。').split(service.apiKey).join('••••').slice(0, 300) };
      }
      const videoUrl = ark ? result.content?.video_url : result.video_url;
      if (ark && ['queued', 'running'].includes(status)) return { status: 'running' };
      if (!videoUrl) {
        if (ark) throw new Error(`${service.name}未返回可用的视频或任务状态。`);
        return { status: 'running' };
      }
      const target = new URL(videoUrl, base);
      if (target.username || target.password || !['http:', 'https:'].includes(target.protocol)) throw new Error('服务返回了无效的视频地址。');
      if (ark && target.protocol !== 'https:') throw new Error('视频下载地址须使用 HTTPS。');
      if (target.origin !== new URL(base).origin) await (await engine()).assertPublicUrl(target.toString());
      const media = await fetchImpl(target, { redirect: 'error', signal: AbortSignal.timeout(60_000) });
      let mime = (media.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      const genericDownload = ark && mime === 'application/octet-stream';
      if (!media.ok || !media.body || (!genericDownload && !['video/mp4', 'video/webm'].includes(mime))) {
        throw new Error('视频服务没有返回可保存的 MP4 或 WebM 文件。');
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of media.body) {
        size += chunk.length;
        if (size > 80 * 1024 * 1024) throw new Error('视频超过 80 MB 的下载限制。');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks, size);
      if (genericDownload && bytes.subarray(4, 8).toString('ascii') === 'ftyp') mime = 'video/mp4';
      if (!bytes.length || mime === 'application/octet-stream') throw new Error('视频服务未返回有效视频。');
      const asset = db.saveAssetBytes(user, bytes, mime, body.projectId);
      return { status: 'complete', videoUrl: `/api/project-assets/${asset.id}` };
    } catch (error) {
      throw httpError(502, String(error.message || '视频服务请求失败。').split(service.apiKey).join('••••').slice(0, 500));
    }
  }

  async function handleApi(req, res, pathname, scoped) {
    const { db, user } = scoped;
    const route = `${req.method} ${pathname}`;
    if (requireLoginGate && trial) {
      await trial.requireActive();
    }
    switch (route) {
      case 'POST /api/agent/transcribe': {
        const body = await readJson(req, 14 * 1024 * 1024);
        const audioDataUrl = typeof body?.audioDataUrl === 'string' ? body.audioDataUrl : '';
        const match = /^data:(audio\/[a-z0-9.+-]+)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i.exec(audioDataUrl.trim());
        if (!match) throw httpError(400, '音频数据无效，请重新录音。');
        const abort = new AbortController();
        const onClose = () => { if (!res.writableEnded) abort.abort(); };
        res.once('close', onClose);
        try {
          const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45_000)]);
          if (trial) {
            const st = await trial.status();
            if (st?.license?.state === 'active') {
              return json(res, await trial.transcribeAudio(audioDataUrl, signal));
            }
          }
          const svc = (await getService('agent')) || (await resolveImageService('render'));
          if (!svc?.apiKey || !svc?.baseUrl) {
            throw httpError(409, '请先登录 3SI Cloud 账号，或在设置中配置 OpenAI 兼容密钥后再使用语音输入。');
          }
          const mime = match[1].toLowerCase();
          const bytes = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
          if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw httpError(400, '录音文件超过 10 MB 限制。');
          const ext = ({ 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' })[mime] || 'webm';
          const rawBase = String(svc.baseUrl).replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
          const v1Base = rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1`;
          const form = new FormData();
          form.append('file', new Blob([bytes], { type: mime }), `voice.${ext}`);
          form.append('model', 'whisper-1');
          form.append('language', 'zh');
          const response = await fetchImpl(`${v1Base}/audio/transcriptions`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${svc.apiKey.replace(/^Bearer\s+/i, '')}` },
            body: form,
            signal,
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw httpError(502, data?.error?.message || data?.error || `语音识别失败（HTTP ${response.status}）`);
          const text = typeof data?.text === 'string' ? data.text.trim() : '';
          if (!text) throw httpError(422, '未识别到清晰语音，请靠近麦克风重试。');
          return json(res, { text });
        } finally {
          res.off('close', onClose);
        }
      }
      case 'POST /api/agent/chat': {
        const body = await readJson(req, 16 * 1024 * 1024);
        if (body.projectId && db.loadProject(user, body.projectId)?.kind !== '3d') {
          throw httpError(404, '项目不存在或尚未打开。');
        }
        const abort = new AbortController();
        const onClose = () => { if (!res.writableEnded) abort.abort(); };
        res.once('close', onClose);
        try {
          const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(480000)]);
          if (commercialMode && body.provider && body.provider !== 'cloud') {
            throw httpError(403, '正式版仅支持 3SI 官方云端智能体。');
          }
          const provider = commercialMode ? 'cloud' : (body.provider ?? (getCodex() ? 'codex' : 'custom'));
          const openSseStream = () => {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              'Connection': 'keep-alive',
              'X-Content-Type-Options': 'nosniff',
            });
            return (eventName, payload) => {
              if (res.writableEnded || res.destroyed) return;
              try { res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`); } catch {}
            };
          };
          if (provider === 'cloud') {
            if (!trial) throw httpError(409, '当前版本尚未配置 3SI Cloud。');
            const cloudPayload = {
              ...body,
              tools: agentTools,
              systemInstructions: agentInstructions,
            };
            if (body.stream === true && typeof trial.agentChatStream === 'function') {
              const emit = openSseStream();
              try {
                const answer = await trial.agentChatStream(cloudPayload, signal, {
                  onThinking: (text) => emit('thinking', { text }),
                  onDelta: (text) => emit('delta', { text }),
                });
                emit('done', { message: answer });
              } catch (err) {
                emit('error', { error: err?.message || '3SI Cloud 智能体执行失败。' });
              } finally {
                if (!res.writableEnded) res.end();
              }
              return;
            }
            return json(res, await trial.agentChat(cloudPayload, signal));
          }
          if (provider === 'custom') {
            const svc = await getService('agent');
            if (body.stream === true) {
              const emit = openSseStream();
              try {
                const answer = await agentCompletion(body, svc, signal, fetchImpl, {
                  onThinking: (text) => emit('thinking', { text }),
                  onDelta: (text) => emit('delta', { text }),
                });
                emit('done', { message: answer });
              } catch (err) {
                emit('error', { error: err?.message || '智能体执行失败。' });
              } finally {
                if (!res.writableEnded) res.end();
              }
              return;
            }
            return json(res, await agentCompletion(body, svc, signal, fetchImpl));
          }
          const localAgents = { codex: getCodex, claude: getClaude, codebuddy: getCodeBuddy, antigravity: getAntigravity };
          const names = { codex: 'Codex', claude: 'Claude Code', codebuddy: 'CodeBuddy Code', antigravity: 'Google Antigravity' };
          if (!Object.hasOwn(localAgents, provider)) throw httpError(400, '未知的助手。');
          const agent = localAgents[provider]();
          if (!agent) throw httpError(409, `请先在 3SI Agent 中启用本机 ${names[provider]}。`);
          if (body.stream === true) {
            const emit = openSseStream();
            let sessionId;
            const turn = nativeTurn(signal, body.nativeTurnId);
            try {
              const answer = await agent.completion(body, signal, {
                onMcpSession: id => {
                  signal.throwIfAborted();
                  if (nativeTurns.has(id)) throw httpError(409, '当前会话仍有任务执行中。');
                  sessionId = id;
                  nativeTurns.set(id, turn);
                },
                onThinking: (text) => emit('thinking', { text }),
                onDelta: (text) => emit('delta', { text }),
                onResetDelta: () => emit('reset_delta', {}),
                onStep: (step) => emit('step', step),
              });
              emit('done', { message: answer });
            } catch (err) {
              emit('error', { error: err?.message || '智能体执行失败。' });
            } finally {
              turn.close();
              if (sessionId) nativeTurns.delete(sessionId);
              if (!res.writableEnded) res.end();
            }
            return;
          }
          const answer = await agent.completion(body, signal);
          return json(res, answer);
        } finally {
          res.off('close', onClose);
        }
      }
      case 'GET /api/mcp/tools': {
        const tools = agentTools
          .filter((item) => item?.type === 'function' && item.function?.name)
          .map((item) => ({
            name: item.function.name,
            description: item.function.description || '',
            inputSchema: item.function.parameters || { type: 'object', properties: {} },
          }));
        return json(res, { tools });
      }
      case 'GET /api/mcp/events': {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Content-Type-Options': 'nosniff',
        });
        res.write('event: ready\ndata: {"ok":true}\n\n');
        mcpEventClients.add(res);
        ensureMcpHeartbeat();
        req.on('close', () => { mcpEventClients.delete(res); });
        return;
      }
      case 'POST /api/mcp/call': {
        const body = await readJson(req, 4 * 1024 * 1024);
        const toolName = String(body.name || '').trim();
        const toolArgs = body.arguments && typeof body.arguments === 'object' ? body.arguments : {};
        const turn = nativeTurns.get(body.sessionId);
        if (!turn?.turnId) throw httpError(409, '没有匹配的活动工具会话。');
        if (!agentTools.some(tool => tool.function.name === toolName)) throw httpError(400, '未知的 MCP 工具。');
        if (!mcpEventClients.size) {
          throw httpError(503, '3SI Studio 工作台界面尚未就绪，请保持 3SI 窗口打开后重试。');
        }
        const result = await turn.run(toolName, toolArgs, signal => new Promise((resolve, reject) => {
          const client = [...mcpEventClients].reverse().find(c => !c.destroyed && !c.writableEnded);
          if (!client) return reject(httpError(503, '工作台已断开。'));
          const id = randomUUID();
          const finish = (fn, value) => {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            mcpPendingCalls.delete(id);
            fn(value);
          };
          const abort = () => finish(reject, httpError(409, '操作已取消。'));
          const timer = setTimeout(() => finish(reject, httpError(504, `3SI 工具 ${toolName} 执行超时。`)), 300_000);
          signal.addEventListener('abort', abort, { once: true });
          mcpPendingCalls.set(id, { resolve: v => finish(resolve, v), reject: e => finish(reject, e) });
          try {
            client.write(`event: tool_call\ndata: ${JSON.stringify({ id, turnId: turn.turnId, name: toolName, arguments: toolArgs })}\n\n`);
          } catch (e) { finish(reject, e); }
        }));
        return json(res, result);
      }
      case 'POST /api/mcp/result': {
        const body = await readJson(req, 16 * 1024 * 1024);
        const callId = String(body.id || '').trim();
        const pending = mcpPendingCalls.get(callId);
        if (!pending) return json(res, { ok: false, ignored: true });
        mcpPendingCalls.delete(callId);
        if (body.ok === false) pending.reject(httpError(400, String(body.error || '工具执行失败。')));
        else pending.resolve({ ok: true, result: body.result, ...(body.imageDataUrl ? { imageDataUrl: body.imageDataUrl } : {}) });
        return json(res, { ok: true });
      }
      case 'POST /api/agent/workspace-fs': {
        const body = await readJson(req, 16 * 1024 * 1024);
        const op = String(body.action || 'list_dir').trim().toLowerCase();
        const rawPath = String(body.path || body.directory || '').trim().replace(/^["']|["']$/g, '');
        if (!rawPath) throw httpError(400, '请提供有效的本地路径。');
        const base = typeof body.baseDir === 'string' && path.isAbsolute(body.baseDir) ? body.baseDir : folder;
        const resolved = path.resolve(base, rawPath);
        const controller = new AbortController();
        res.once('close', () => { if (!res.writableEnded) controller.abort(); });
        const lowerResolved = resolved.toLowerCase();
        if (op === 'write_file') {
          if (/^c:\\(windows|program files|program files \(x86\)|programdata)(\\|$)/i.test(lowerResolved)) {
            throw httpError(403, '安全保护：禁止向系统目录写入文件。');
          }
          if (typeof body.content !== 'string') throw httpError(400, '需要提供写入内容。');
          const content = body.content;
          if ('expectedText' in body) {
            if (body.append) throw httpError(400, '不能同时替换和追加。');
            await replaceUnique(resolved, body.expectedText, content, controller.signal);
            return json(res, { ok: true, path: resolved, replaced: 1, bytes: Buffer.byteLength(content) });
          }
          await mkdir(path.dirname(resolved), { recursive: true });
          if (body.append === true) await appendFile(resolved, content, 'utf8');
          else await writeFile(resolved, content, 'utf8');
          return json(res, { ok: true, path: resolved, appended: Boolean(body.append), bytes: Buffer.byteLength(content, 'utf8') });
        }
        if (op === 'read_file') {
          const fstat = await stat(resolved).catch(() => null);
          if (!fstat?.isFile()) throw httpError(404, `找不到文件：${resolved}`);
          const startLine = Math.max(1, Math.floor(Number(body.startLine) || 1));
          const requestedEnd = Number(body.endLine);
          const endLine = Number.isFinite(requestedEnd) && requestedEnd >= startLine
            ? Math.min(startLine + 1999, Math.floor(requestedEnd))
            : startLine + 799;
          const page = await readWindow(resolved, startLine, endLine, body.countLines === true, controller.signal);
          return json(res, { ok: true, path: resolved, size: fstat.size, ...page });
        }
        if (op === 'list_images') {
          const dstat = await stat(resolved).catch(() => null);
          if (!dstat?.isDirectory()) throw httpError(404, `找不到文件夹：${resolved}`);
          const imgExts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
          const skipDirs = new Set(['node_modules', '.git', '$recycle.bin']);
          const limit = Math.min(2000, Math.max(1, Math.floor(Number(body.limit) || 1000)));
          const images = [];
          const queue = [{ dir: resolved, depth: 0 }];
          let scanned = 0;
          while (queue.length && scanned < 20000 && images.length < limit) {
            const cur = queue.shift();
            let entries;
            try { entries = await readdir(cur.dir, { withFileTypes: true }); } catch { continue; }
            entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            for (const entry of entries) {
              scanned += 1;
              if (scanned > 20000 || images.length >= limit) break;
              const full = path.join(cur.dir, entry.name);
              if (entry.isDirectory()) {
                if (cur.depth < 5 && !skipDirs.has(entry.name.toLowerCase())) queue.push({ dir: full, depth: cur.depth + 1 });
              } else if (entry.isFile() && imgExts.has(path.extname(entry.name).toLowerCase())) {
                const st = await stat(full).catch(() => null);
                images.push({ name: entry.name, path: full, size: st?.size || 0 });
              }
            }
          }
          return json(res, { ok: true, directory: resolved, total: images.length, images });
        }
        const dstat = await stat(resolved).catch(() => null);
        if (!dstat?.isDirectory()) throw httpError(404, `找不到文件夹：${resolved}`);
        const entries = await readdir(resolved, { withFileTypes: true });
        entries.sort((a, b) => (Number(b.isDirectory()) - Number(a.isDirectory())) || a.name.localeCompare(b.name, undefined, { numeric: true }));
        const offset = Math.max(0, Math.floor(Number(body.offset) || 0));
        const limit = Math.min(2000, Math.max(1, Math.floor(Number(body.limit) || 500)));
        const items = entries.slice(offset, offset + limit).map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'dir' : 'file',
          path: path.join(resolved, e.name),
        }));
        return json(res, {
          ok: true,
          directory: resolved,
          total: entries.length,
          offset,
          count: items.length,
          hasMore: offset + items.length < entries.length,
          items,
        });
      }
      case 'POST /api/agent/run-command': {
        const body = await readJson(req, 128 * 1024);
        const command = String(body.command || '').trim();
        if (!command || command.length > 32000) throw httpError(400, '请提供有效的命令内容。');
        if (/\b(?:diskpart|bcdedit|format-volume)\b/i.test(command)
          || /(?:\brm\b|\bdel\b|\brd\b|\brmdir\b|remove-item)[^\r\n;|&]*c:[\\/](?:windows|program files)/i.test(command)) {
          throw httpError(403, '安全保护：禁止对系统核心目录或磁盘分区执行破坏性命令。');
        }
        const cwd = body.cwd ? path.resolve(String(body.cwd).trim()) : os.homedir();
        const cwdStat = await stat(cwd).catch(() => null);
        const effectiveCwd = cwdStat?.isDirectory() ? cwd : os.homedir();
        const timeoutMs = Math.min(180_000, Math.max(5000, Number(body.timeoutMs) || 60_000));
        const shellExe = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
        const shellArgs = process.platform === 'win32'
          ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command]
          : ['-c', command];
        const result = await new Promise((resolve) => {
          const child = spawn(shellExe, shellArgs, { cwd: effectiveCwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
          let stdout = '';
          let stderr = '';
          let done = false;
          const killTree = () => {
            if (process.platform === 'win32' && child.pid) {
              execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => {});
            } else {
              try { child.kill(); } catch {}
            }
          };
          const onReqClose = () => { if (!res.writableEnded) { killTree(); finish(-1, false); } };
          res.once('close', onReqClose);
          const finish = (exitCode, timedOut = false) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            res.off('close', onReqClose);
            resolve({ ok: exitCode === 0 && !timedOut, exitCode, timedOut, cwd: effectiveCwd, stdout: stdout.slice(0, 24000), stderr: stderr.slice(0, 12000) });
          };
          const timer = setTimeout(() => { killTree(); finish(-1, true); }, timeoutMs);
          child.stdout.on('data', (d) => { if (stdout.length < 32000) stdout += d.toString('utf8'); });
          child.stderr.on('data', (d) => { if (stderr.length < 16000) stderr += d.toString('utf8'); });
          child.on('error', (err) => { stderr += String(err?.message || err); finish(-1); });
          child.on('close', (code) => finish(code ?? -1));
        });
        return json(res, result);
      }
      case 'POST /api/agent/web-research': {
        const body = await readJson(req, 32 * 1024);
        const op = String(body.action || 'search').trim().toLowerCase();
        const abort = new AbortController();
        const onClose = () => { if (!res.writableEnded) abort.abort(); };
        res.once('close', onClose);
        try {
          const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(30_000)]);
          if (op === 'fetch_url') {
            return json(res, await fetchPublicWebpageLocal(body.url, fetchImpl, signal));
          }
          return json(res, await searchWebLocal(body.query, fetchImpl, signal));
        } finally {
          res.off('close', onClose);
        }
      }
      case 'POST /api/agent/find-files': {
        const body = await readJson(req, 16_384);
        const rawDir = String(body.directory || body.path || body.folder || body.dir || body.folderPath || '').trim().replace(/^["']|["']$/g, '');
        if (!rawDir) throw httpError(400, '请提供要查找的文件夹路径。');
        const home = os.homedir();
        const aliasMap = new Map([
          ['桌面', path.join(home, 'Desktop')], ['desktop', path.join(home, 'Desktop')],
          ['文档', path.join(home, 'Documents')], ['documents', path.join(home, 'Documents')],
          ['下载', path.join(home, 'Downloads')], ['downloads', path.join(home, 'Downloads')],
        ]);
        const resolvedDir = aliasMap.get(rawDir.toLowerCase()) || path.resolve(rawDir);
        const info = await stat(resolvedDir).catch(() => null);
        if (!info || !info.isDirectory()) throw httpError(404, `找不到文件夹：${resolvedDir}`);
        const keyword = String(body.keyword || '').trim().toLowerCase();
        const rawExts = Array.isArray(body.extensions) && body.extensions.length
          ? body.extensions
          : ['.max', '.skp', '.blend', '.glb', '.gltf', '.fbx', '.obj', '.dwg', '.dxf', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.mp4'];
        const exts = new Set(rawExts.map((e) => {
          const s = String(e || '').trim().toLowerCase();
          return s.startsWith('.') ? s : `.${s}`;
        }).filter((s) => /^\.[a-z0-9]{1,8}$/.test(s)));
        const skipDirs = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information', 'windows', 'program files', 'program files (x86)']);
        const matches = [];
        let scanned = 0;
        const queue = [{ dir: resolvedDir, depth: 0 }];
        while (queue.length && scanned < 2000 && matches.length < 30) {
          const current = queue.shift();
          let entries;
          try { entries = await readdir(current.dir, { withFileTypes: true }); } catch { continue; }
          for (const entry of entries) {
            scanned += 1;
            if (scanned > 2000 || matches.length >= 30) break;
            const fullPath = path.join(current.dir, entry.name);
            if (entry.isDirectory()) {
              if (current.depth < 4 && !skipDirs.has(entry.name.toLowerCase())) {
                queue.push({ dir: fullPath, depth: current.depth + 1 });
              }
            } else if (entry.isFile()) {
              const ext = path.extname(entry.name).toLowerCase();
              if (exts.size && !exts.has(ext)) continue;
              if (keyword && !entry.name.toLowerCase().includes(keyword) && !fullPath.toLowerCase().includes(keyword)) continue;
              const fstat = await stat(fullPath).catch(() => null);
              matches.push({
                name: entry.name,
                path: fullPath,
                ext,
                size: fstat?.size || 0,
                modifiedAt: fstat?.mtime ? fstat.mtime.toISOString() : '',
              });
            }
          }
        }
        return json(res, { ok: true, directory: resolvedDir, count: matches.length, matches });
      }
      case 'POST /api/agent/read-local-file': {
        const body = await readJson(req, 16_384);
        const filePath = path.resolve(String(body.filePath || '').trim().replace(/^["']|["']$/g, ''));
        const ext = path.extname(filePath).toLowerCase();
        const allowedMime = {
          '.glb': 'model/gltf-binary',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
        };
        if (!Object.hasOwn(allowedMime, ext)) throw httpError(400, '仅支持读取 .glb 模型或图片文件。');
        const fstat = await stat(filePath).catch(() => null);
        if (!fstat || !fstat.isFile()) throw httpError(404, `找不到文件：${filePath}`);
        if (fstat.size > 200 * 1024 * 1024) throw httpError(413, '文件超过 200 MB 大小限制。');
        res.writeHead(200, {
          'Content-Type': allowedMime[ext],
          'Content-Length': String(fstat.size),
          'Cache-Control': 'no-store',
        });
        await pipeline(createReadStream(filePath), res);
        return;
      }
      case 'POST /api/agent/open-local-path': {
        const body = await readJson(req, 16_384);
        const rawPath = String(body.path || '').trim().replace(/^["']|["']$/g, '');
        if (!rawPath) throw httpError(400, '请提供要打开的本机路径。');
        const home = os.homedir();
        const aliasMap = new Map([
          ['桌面', path.join(home, 'Desktop')], ['desktop', path.join(home, 'Desktop')],
          ['文档', path.join(home, 'Documents')], ['documents', path.join(home, 'Documents')],
          ['下载', path.join(home, 'Downloads')], ['downloads', path.join(home, 'Downloads')],
        ]);
        const resolved = aliasMap.get(rawPath.toLowerCase()) || path.resolve(rawPath);
        const info = await stat(resolved).catch(() => null);
        if (!info) throw httpError(404, `找不到路径：${resolved}`);
        const args = info.isDirectory() ? [resolved] : [`/select,${resolved}`];
        const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore' });
        child.unref();
        return json(res, { ok: true, path: resolved, kind: info.isDirectory() ? 'directory' : 'file' });
      }
      case 'GET /api/auth/me':
        return json(res, { authenticated: true, user });
      case 'GET /api/projects':
        return json(res, { projects: db.listProjects(user, '3d'), activeProjectId: db.getActiveProjectId(user, '3d') });
      case 'POST /api/projects/active': {
        const body = await readJson(req, 4096);
        db.setActiveProjectId(user, '3d', body.projectId || null);
        return json(res, { ok: true });
      }
      case 'POST /api/project-assets':
        return json(res, db.saveAsset(user, await readJson(req)));
      case 'POST /api/projects/prepare': {
        if (requireLoginGate && trial) await trial.requireActive();
        const { id, name, projectParentToken } = await readJson(req, 4096);
        if (!projectParentToken || db.loadProject(user, id)) throw httpError(409, '无法预留项目目录。');
        db.importStore(id, name, scoped.takeParent(projectParentToken));
        return json(res, { ok: true });
      }
      case 'POST /api/project-assets/raw': {
        const urlObj = new URL(req.url, 'http://127.0.0.1');
        const projectId = urlObj.searchParams.get('projectId') || undefined;
        const mimeType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim() || 'application/octet-stream';
        return json(res, await db.saveAssetStream(user, req, mimeType, projectId));
      }
      case 'POST /api/sketchup/import-path': {
        if (!nativeWorker && (!runSketchUpPath || !getCodex())) throw httpError(409, '请先连接本机 Codex，再按路径导入 SKP。');
        if (pathImportActive || sketchUpImports.size) throw httpError(409, '已有 SketchUp 导入任务正在处理。');
        const { file, projectId, initialWorkspace, projectParentToken } = await readJson(req, 32000);
        const parent = scoped.takeParent(projectParentToken);
        if (projectId !== null && (!projectId || db.loadProject(user, projectId)?.kind !== '3d')) throw httpError(404, '项目不存在。');
        if (pathImportActive || sketchUpImports.size) throw httpError(409, '已有 SketchUp 导入任务正在处理。');
        const abort = new AbortController();
        const onClose = () => { if (!res.writableEnded) abort.abort(); };
        res.once('close', onClose);
        if (res.destroyed) abort.abort();
        pathImportActive = true;
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
        const send = (event) => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n'); };
        try {
          if (nativeWorker) {
            const result = await importNativeSkp({ worker: nativeWorker, db, user, file, initialWorkspace, parent,
              progress: (stage) => send({ stage }), signal: AbortSignal.any([shutdown.signal, abort.signal]) });
            send({ result: { ...result, usedExistingLocation: Boolean(parent && result.updated) } });
            return;
          }
          const ticket = await runSketchUpPath(file, (stage) => send({ stage }), abort.signal);
          abort.signal.throwIfAborted();
          send({ stage: 'saving' });
          const result = await saveSketchUpImport(db, user, ticket, initialWorkspace, abort.signal, parent);
          send({ result: { ...result, usedExistingLocation: Boolean(parent && result.updated) } });
        } catch (error) {
          send({ error: error.code ? '无法读取 SketchUp 导入数据，请重试。' : error.message || 'SketchUp 导入失败。' });
        } finally {
          pathImportActive = false;
          res.off('close', onClose);
          if (!res.destroyed) res.end();
        }
        return;
      }
      case 'POST /api/sketchup/import':
      case 'POST /api/3ds-max/import':
      case 'POST /api/blender/import': {
        const fromMax = pathname === '/api/3ds-max/import';
        const fromBlender = pathname === '/api/blender/import';
        const inbox = fromMax ? maxInbox : fromBlender ? blenderInbox : sketchup;
        const label = fromMax ? '3ds Max' : fromBlender ? 'Blender' : 'SketchUp';
        if (!inbox) throw httpError(404, `${label} 同步未启用。`);
        const { id, initialWorkspace } = await readJson(req, 32000);
        const key = `${label}:${id}`;
        if (pathImportActive || sketchUpImports.has(key)) throw httpError(409, `${label} 同步正在处理。`);
        sketchUpImports.add(key);
        try {
          const ticket = await inbox.read(id);
          const result = await saveSketchUpImport(db, user, ticket, initialWorkspace);
          await inbox.finish(id, true);
          return json(res, result);
        } finally {
          sketchUpImports.delete(key);
        }
      }
      case 'GET /api/dcc/status':
        return json(res, dccBridge ? dccBridge.status() : { running: false, port: null, providers: [], latestFrameMeta: null });
      case 'GET /api/dcc/viewport/latest': {
        if (!dccBridge) return json(res, { frame: null });
        return json(res, { frame: dccBridge.latestViewport() });
      }
      case 'POST /api/dcc/viewport/clear':
        return json(res, dccBridge ? dccBridge.clearViewport() : { ok: true });
      case 'POST /api/dcc/launch': {
        if (!dccBridge) throw httpError(503, 'DCC 桥接服务未启动。');
        const body = await readJson(req, 16_384);
        const provider = String(body.provider || '').trim().toLowerCase();
        if (!['sketchup', 'blender', '3ds-max'].includes(provider)) {
          throw httpError(400, '请指定要启动的软件：3ds-max、sketchup 或 blender。');
        }
        const rawFile = typeof body.filePath === 'string' ? body.filePath.trim().replace(/^["']|["']$/g, '') : '';
        const resolvedFile = rawFile ? path.resolve(rawFile) : '';
        if (resolvedFile) {
          const fstat = await stat(resolvedFile).catch(() => null);
          if (!fstat?.isFile()) throw httpError(404, `找不到要打开的文件：${resolvedFile}`);
        }
        const isOnlineNow = () => {
          const st = dccBridge.status();
          return Boolean(st.providers?.some((p) => p.provider === provider && p.online));
        };
        if (isOnlineNow() && !resolvedFile) {
          return json(res, { ok: true, alreadyOnline: true, online: true, provider });
        }
        const exe = await findDccExecutable(provider);
        if (!exe) {
          throw httpError(404, `未在电脑上检测到已安装的 ${provider} 程序，请确认已安装该软件。`);
        }
        const launchArgs = resolvedFile ? [resolvedFile] : [];
        const child = spawn(exe, launchArgs, { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
        const waitForOnline = body.waitForOnline === true;
        const maxWaitMs = Math.min(120_000, Math.max(5000, Number(body.timeoutMs) || 75_000));
        let online = isOnlineNow();
        if (waitForOnline && !online) {
          let aborted = false;
          const onClose = () => { aborted = true; };
          res.on('close', onClose);
          try {
            const deadline = Date.now() + maxWaitMs;
            while (!aborted && Date.now() < deadline) {
              await new Promise((resolve) => setTimeout(resolve, 1200));
              if (isOnlineNow()) {
                online = true;
                break;
              }
            }
          } finally {
            res.off('close', onClose);
          }
        }
        return json(res, {
          ok: true,
          launched: true,
          online,
          provider,
          executable: exe,
          ...(resolvedFile ? { filePath: resolvedFile } : {}),
          ...(online ? {} : { hint: `${provider} 已启动。请在建模软件的 3SI 插件里手动开启「AI 建模连接」。` }),
        });
      }
      case 'POST /api/dcc/commands': {
        if (!dccBridge) throw httpError(503, 'DCC 桥接服务未启动。');
        const body = await readJson(req, 8 * 1024 * 1024);
        const action = String(body.action || '').trim();
        const params = body.params && typeof body.params === 'object' ? { ...body.params } : {};
        if (!['get_scene_info', 'run_script'].includes(action)) {
          throw httpError(400, '请在建模软件的 3SI 插件里点击「同步当前视口」。');
        }
        if (!dccBridge.status().providers.some(p => p.provider === body.provider && p.online)) {
          throw httpError(409, '请在建模软件的 3SI 插件里开启「AI 建模连接」。');
        }
        if (action === 'run_script') {
          const script = typeof params.script === 'string' ? params.script : '';
          if (!script.trim()) throw httpError(400, '建模脚本不能为空。');
          if (/\b(DOSCommand|ShellLaunch|HiddenDOSCommand|deleteFile|removeDir|subprocess|os\.system|os\.remove|os\.unlink|shutil\.rmtree|FileUtils\.rm|File\.delete|File\.unlink|Dir\.rmdir|Kernel\.system|Kernel\.exec|Process\.spawn)\b/i.test(script)) {
            throw httpError(400, '安全策略已拦截：建模脚本禁止调用删除文件或执行系统命令的接口。');
          }
          params.scriptB64 = Buffer.from(script, 'utf8').toString('base64');
        }
        const defaultTimeout = action === 'run_script' ? 180_000 : 25_000;
        const controller = new AbortController();
        res.once('close', () => { if (!res.writableEnded) controller.abort(); });
        const result = await dccBridge.enqueueCommand(body.provider, action, params, body.timeoutMs || defaultTimeout, controller.signal);
        return json(res, result);
      }
      case 'GET /api/3d/prompt-presets':
        return json(res, getThreePromptUiCatalog());
      case 'POST /api/3d/prompt-preview': {
        if (commercialMode) throw httpError(403, '正式版已启用云端提示词引擎，不支持导出底层出图请求。');
        const body = await readJson(req, 1024 * 1024);
        if (trial && body.serviceChoice?.serviceId === '3si-cloud') {
          const { render } = await trial.status();
          const service = render?.promptProtocol ? { protocol: render.promptProtocol } : undefined;
          return json(res, (await engine()).previewThreePrompt(body, service));
        }
        const selected = body.serviceChoice && await resolveImageService('render', body.serviceChoice);
        const unified = selected ? ['gpt', 'openai'].includes(selected.protocol) : body.renderProvider === 'gpt' || body.model === 'gpt-image-2';
        return json(res, (await engine()).previewThreePrompt(body, unified ? undefined : { protocol: 'gemini-relay' }));
      }
      case 'POST /api/3d/models/optimize': {
        if (optimizing) throw httpError(409, '已有模型正在优化。');
        optimizing = true;
        const file = path.join(db.assetsDir, randomUUID() + '.glb.part');
        let worker;
        const stop = () => { if (worker) void worker.terminate(); };
        res.once('close', stop);
        shutdown.signal.addEventListener('abort', stop, { once: true });
        const timeout = setTimeout(stop, 10 * 60_000);
        try {
          const size = await receiveFile(req, file);
          if (res.destroyed || shutdown.signal.aborted) return;
          const output = await new Promise((resolve, reject) => {
            worker = new Worker(require.resolve('./glb-worker.cjs'), { workerData: file });
            worker.once('message', result => result.error ? reject(httpError(400, result.error)) : resolve(result.bytes));
            worker.once('error', reject);
            worker.once('exit', () => reject(httpError(408, '模型优化已中止。')));
          });
          res.writeHead(200, {
            'Content-Type': 'model/gltf-binary', 'X-Original-Size': size, 'X-Optimized-Size': output.length,
          });
          return res.end(output);
        } finally {
          clearTimeout(timeout);
          shutdown.signal.removeEventListener('abort', stop);
          res.off('close', stop);
          if (worker) await worker.terminate().catch(() => {});
          await unlink(file).catch(() => {});
          optimizing = false;
        }
      }
      case 'POST /api/3d/dcc/auto-annotate': {
        const body = await readJson(req, 24 * 1024 * 1024);
        const agentSvc = await getService('agent');
        const analysisSvc = await getService('analysis');
        const service = agentSvc?.apiKey ? agentSvc : analysisSvc?.apiKey ? analysisSvc : null;
        if (!service?.apiKey || !service?.baseUrl) {
          throw httpError(409, '请先在「设置 → AI 服务」中配置对话/分析视觉 API（如 GPT-4o 或 Gemini）后再使用 AI 自动标点。');
        }
        const render = await engine();
        const upstreamFetch = (url, init) => fetchImpl(url, {
          ...init, redirect: 'error', signal: AbortSignal.any([init?.signal, AbortSignal.timeout(90_000)].filter(Boolean)),
        });
        const pins = await render.autoAnnotateLiveViewport(service, body, upstreamFetch);
        return json(res, { pins });
      }
      case 'POST /api/3d/images/generations':
      case 'POST /api/3d/style-reference-analysis':
      case 'POST /api/3d/canvas/images': {
        const kind = pathname.endsWith('/canvas/images') ? 'canvas' : pathname.endsWith('/generations') ? 'render' : 'analysis';
        const abort = new AbortController();
        const onClose = () => { if (!res.writableEnded) abort.abort(); };
        res.once('close', onClose);
        try { return json(res, await runAi(scoped, kind, await readJson(req, kind === 'canvas' ? 38_000_000 : undefined), abort.signal)); }
        finally { res.off('close', onClose); }
      }
      case 'POST /api/3d/canvas/videos/create':
      case 'POST /api/3d/canvas/videos/query': {
        const query = pathname.endsWith('/query');
        return json(res, await runCanvasVideo(scoped, await readJson(req, query ? 4096 : 64_000_000), query));
      }
      case 'POST /api/3d/motion-video/save': {
        const body = await readJson(req, 112 * 1024 * 1024);
        if (!body.projectId || db.loadProject(user, body.projectId)?.kind !== '3d') {
          throw httpError(404, '请先打开一个本地 3D 项目再保存视频。');
        }
        const match = typeof body.videoDataUrl === 'string'
          ? /^data:(video\/(?:webm|mp4|quicktime|x-m4v))(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/.exec(body.videoDataUrl)
          : null;
        if (!match) throw httpError(400, '视频格式不受支持（支持 MP4 / WebM / MOV）。');
        const mimeType = match[1] === 'video/x-m4v' ? 'video/mp4' : match[1];
        const bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
        if (!bytes.length || bytes.length > 80 * 1024 * 1024) {
          throw httpError(413, '视频体积超过 80 MB 限制。');
        }
        const asset = db.saveAssetBytes(user, bytes, mimeType, body.projectId);
        return json(res, {
          assetId: asset.id,
          videoUrl: `/api/project-assets/${asset.id}`,
          mimeType,
          size: bytes.length,
        }, 201);
      }
      case 'POST /api/3d/canvas/polish': {
        const body = await readJson(req, 12 * 1024 * 1024);
        if (!body.projectId || db.loadProject(user, body.projectId)?.kind !== '3d') throw httpError(404, '项目不存在。');
        const mode = body.mode === 'floorplan_analyze' ? 'floorplan_analyze' : 'polish';
        const prompt = typeof body.text === 'string' ? body.text.trim() : '';
        const rawImages = Array.isArray(body.images)
          ? body.images.filter((img) => typeof img === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img) && img.length <= 4_000_000).slice(0, 2)
          : [];
        if (mode !== 'floorplan_analyze' && (!prompt || prompt.length > 12000)) throw httpError(400, '请输入有效的提示词。');
        if (mode === 'floorplan_analyze' && rawImages.length < 2) {
          throw httpError(400, '请先在左侧两张图片节点中分别放入「平面布局图」和「风格参考图」。');
        }

        const floorplanSystemPrompt = [
          '你是室内设计彩色平面图的“参考图分析与提示词整理助手”。不要生成图片，不要调用任何工具，直接输出合法的纯 JSON 对象（不要加 Markdown 代码块包裹）。',
          '输入图像角色：图一（当前视口）是原始平面布局图（结构锁定图）；图二（空间风格参考图）是视觉参考图（只提取风格、色彩、材质、光影和表现手法，绝不复制户型结构）。',
          '最高优先级规则：',
          '- 严格保留图一的墙体、门窗、房间边界、家具位置、尺寸线、数字、文字标注与整体比例；',
          '- 禁止编造图二不存在的颜色、材质或光效；若图二有人物，只提炼色彩/光感/氛围，禁止人物进入彩平图；',
          '- 输出 JSON 必须包含字段：reference_type（彩平图/实景照片/材质图/氛围图）、reference_summary（一句话总结风格特征）、generation_instructions（含 output_type、structure_lock、visual_rules、text_and_dimension_rules、negative_rules）。',
        ].join('\n');

        const userText = mode === 'floorplan_analyze'
          ? `请分析附带的两张图片（图一为平面布局图，图二为风格参考图），按规则输出可供图像模型直接使用的结构化 JSON 生成参数。${prompt ? `\n用户补充要求：${prompt}` : ''}`
          : (rawImages.length
            ? `请结合附带参考图润色或生成以下提示词，保留原意和关键约束，保持与原提示词相同的语言（若输入为英文则输出英文，若输入为中文则输出中文），不要调用任何工具，直接输出纯文本结果：\n\n${prompt}`
            : `请润色以下图片或视频生成提示词，保留原意和关键约束，保持与原提示词相同的语言（若输入为英文则输出英文，若输入为中文则输出中文），不要调用任何工具，直接输出润色后的纯文本提示词：\n\n${prompt}`);

        if (trial) {
          const st = await trial.status();
          const cloudAgentModel = st?.license?.state === 'active'
            ? (st.models ?? []).find(m => Array.isArray(m.purposes) && m.purposes.includes('agent') && (!body.textModel || m.id === body.textModel))
            : null;
          if (cloudAgentModel) {
            const cloudImages = {};
            if (rawImages[0]) cloudImages.viewport = rawImages[0];
            if (rawImages[1]) cloudImages.styleReference = rawImages[1];
            const reply = await trial.agentChat({
              model: cloudAgentModel.id,
              ...(mode === 'floorplan_analyze' ? { skillPrompt: floorplanSystemPrompt } : {}),
              ...(Object.keys(cloudImages).length ? { images: cloudImages } : {}),
              messages: [{
                role: 'user',
                content: userText,
              }],
              context: {},
            }, AbortSignal.timeout(90_000));
            const output = typeof reply?.content === 'string' ? reply.content.trim() : '';
            if (!output || output.length > 20000) throw httpError(502, '3SI Cloud 智能体未返回可用提示词。');
            return json(res, { text: output });
          }
          if (commercialMode) {
            throw httpError(409, '3SI Cloud 尚未上架可用的智能体模型，请联系管理员在后台勾选智能体模型后再使用润色功能。');
          }
        }
        const service = await getService('agent');
        if (body.textModel && service?.model !== body.textModel) throw httpError(409, '所选文本模型不可用，请重新选择。');
        if (!service?.apiKey) throw httpError(409, '请先在设置中配置自有密钥的文本模型。');
        try {
          const userContent = rawImages.length
            ? [
              { type: 'text', text: userText },
              ...rawImages.map((url) => ({ type: 'image_url', image_url: { url } })),
            ]
            : prompt;
          const reply = await fetchImpl(service.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90_000),
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + service.apiKey },
            body: JSON.stringify({ model: service.model, messages: [
              {
                role: 'system',
                content: mode === 'floorplan_analyze'
                  ? floorplanSystemPrompt
                  : '润色图片或视频生成提示词，保留原意和关键约束，保持与原提示词相同的语言（若输入为英文则输出英文，若输入为中文则输出中文），直接输出润色后的提示词。',
              },
              { role: 'user', content: userContent },
            ] }),
          });
          if (!reply.ok) throw httpError(502, `文本服务返回 HTTP ${reply.status}，请检查模型和 API Key。`);
          const output = (await reply.json()).choices?.[0]?.message?.content;
          if (typeof output !== 'string' || !output.trim() || output.length > 20000) throw httpError(502, '文本服务未返回可用提示词。');
          return json(res, { text: output });
        } catch (error) {
          if (error.status) throw error;
          throw httpError(502, '无法连接文本服务，请检查服务地址、模型和网络。');
        }
      }
    }

    if (pathname === '/api/desktop/skills' && req.method === 'GET') {
      return json(res, { skills: await listLocalSkills() });
    }
    if (pathname === '/api/desktop/skills' && req.method === 'POST') {
      return json(res, { skill: await saveLocalSkill(await readJson(req, 64 * 1024)) }, 201);
    }
    const skillDelMatch = pathname.match(/^\/api\/desktop\/skills\/([^/]+)$/);
    if (skillDelMatch && req.method === 'DELETE') {
      return json(res, await deleteLocalSkill(decodeURIComponent(skillDelMatch[1])));
    }

    if (pathname === '/api/desktop/workflows' && req.method === 'GET') {
      await ensureStudioDirs();
      const files = (await readdir(workflowsDir).catch(() => [])).filter(f => /\.json$/i.test(f)).sort();
      const workflows = [];
      for (const fileName of files) {
        try {
          const raw = await readFile(path.join(workflowsDir, fileName), 'utf8');
          const parsed = JSON.parse(raw);
          const nodeCount = Array.isArray(parsed?.nodes) ? parsed.nodes.length : Object.keys(parsed || {}).length;
          workflows.push({ fileName, name: fileName.replace(/\.json$/i, ''), nodeCount, data: parsed });
        } catch {}
      }
      return json(res, { workflows });
    }
    if (pathname === '/api/desktop/workflows' && req.method === 'POST') {
      await ensureStudioDirs();
      const body = await readJson(req, 5 * 1024 * 1024);
      const rawName = String(body?.name || 'comfyui-workflow').trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80) || 'comfyui-workflow';
      const fileName = rawName.toLowerCase().endsWith('.json') ? rawName : `${rawName}.json`;
      if (!body?.data || typeof body.data !== 'object') throw httpError(400, '工作流 JSON 内容无效。');
      await writeFile(path.join(workflowsDir, fileName), JSON.stringify(body.data, null, 2), 'utf8');
      return json(res, { fileName, name: fileName.replace(/\.json$/i, '') }, 201);
    }
    const wfDelMatch = pathname.match(/^\/api\/desktop\/workflows\/([^/]+)$/);
    if (wfDelMatch && req.method === 'DELETE') {
      const clean = path.basename(decodeURIComponent(wfDelMatch[1]));
      if (/\.json$/i.test(clean)) await unlink(path.join(workflowsDir, clean)).catch(() => {});
      return json(res, { ok: true });
    }

    if (pathname === '/api/desktop/library' && req.method === 'GET') {
      const sp = new URL(req.url, 'http://127.0.0.1').searchParams;
      const cat = sp.get('category') || undefined;
      const pid = sp.get('projectId') || '';
      return json(res, { items: await listLocalLibrary(cat, scoped, pid) });
    }
    if (pathname === '/api/desktop/library' && req.method === 'POST') {
      return json(res, { item: await saveLocalLibraryItem(await readJson(req, 15 * 1024 * 1024), scoped) }, 201);
    }
    const libMediaMatch = pathname.match(/^\/api\/desktop\/library\/media\/([a-z0-9-]+\.(?:png|jpg|webp))$/i);
    if (libMediaMatch && req.method === 'GET') {
      const pid = new URL(req.url, 'http://127.0.0.1').searchParams.get('projectId') || '';
      const dirs = resolveLibraryDirs(scoped, pid);
      let file = path.join(dirs.filesDir, libMediaMatch[1]);
      let info = await stat(file).catch(() => null);
      if (!info?.isFile() && dirs.legacyFiles) {
        file = path.join(dirs.legacyFiles, libMediaMatch[1]);
        info = await stat(file).catch(() => null);
      }
      if (!info?.isFile()) throw httpError(404, '资源图片不存在。');
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime, 'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=3600' });
      await pipeline(createReadStream(file), res);
      return;
    }
    const libDelMatch = pathname.match(/^\/api\/desktop\/library\/([^/]+)$/);
    if (libDelMatch && req.method === 'DELETE') {
      const pid = new URL(req.url, 'http://127.0.0.1').searchParams.get('projectId') || '';
      return json(res, await deleteLocalLibraryItem(decodeURIComponent(libDelMatch[1]), scoped, pid));
    }

    if (pathname === '/api/community/posts' && req.method === 'GET') {
      if (!trial) return json(res, { posts: [], cloudConnected: false });
      const u = new URL(req.url, 'http://127.0.0.1');
      const data = await trial.listCommunityPosts({
        category: u.searchParams.get('category') || undefined,
        q: u.searchParams.get('q') || undefined,
      });
      const posts = (Array.isArray(data.posts) ? data.posts : []).map(post => ({
        ...post,
        coverUrl: typeof post.coverUrl === 'string' && post.coverUrl.startsWith('/api/3si/community/media/')
          ? post.coverUrl.replace('/api/3si/community/media/', '/api/community/media/')
          : post.coverUrl,
      }));
      return json(res, { posts, cloudConnected: true });
    }
    if (pathname === '/api/community/posts' && req.method === 'POST') {
      if (!trial) throw httpError(409, '当前为本地离线调试模式，暂未连接 3SI Cloud 公社。');
      return json(res, await trial.submitCommunityPost(await readJson(req, 4 * 1024 * 1024)), 201);
    }
    const commUseMatch = pathname.match(/^\/api\/community\/posts\/([^/]+)\/use$/);
    if (commUseMatch && req.method === 'POST') {
      if (!trial) return json(res, { ok: true });
      return json(res, await trial.useCommunityPost(decodeURIComponent(commUseMatch[1])));
    }
    const commMediaMatch = pathname.match(/^\/api\/community\/media\/([a-z0-9-]+\.(?:png|jpg|webp))$/i);
    if (commMediaMatch && req.method === 'GET') {
      if (!trial) throw httpError(404, '图片不存在。');
      const upstream = await fetchImpl(`${trial.communityOrigin()}/api/3si/community/media/${commMediaMatch[1]}`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!upstream.ok) throw httpError(404, '图片不存在。');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || 'image/jpeg',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(buf);
    }

    const project = pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (project) {
      const id = decodeURIComponent(project[1]);
      if (req.method === 'PUT') {
        const { projectParentToken, ...data } = await readJson(req);
        if (requireLoginGate && trial && !db.loadProject(user, id)) await trial.requireActive();
        return json(res, db.saveProject(user, { ...data, id, kind: '3d' }, scoped.takeParent(projectParentToken)));
      }
      if (req.method === 'GET') {
        const previous = new URL(req.url, 'http://127.0.0.1').searchParams.get('previous') === '1';
        const record = previous ? db.previousModel(user, id) : db.loadProject(user, id);
        if (!record) throw httpError(404, '项目不存在。');
        const link = record.workspace?.sketchUpLink;
        if (link?.nativeAssetId && link.nativeAssetId === record.modelAssetId && link.hasModelEdges === undefined) {
          const asset = db.loadAssetInfo(user, record.modelAssetId);
          if (asset?.mime_type === 'model/gltf+json' &&
              await validateModelEdges(path.dirname(asset.file_path)).catch(() => false)) {
            link.hasModelEdges = true;
          }
        }
        return json(res, record);
      }
      if (req.method === 'PATCH') return json(res, db.renameProject(user, id, (await readJson(req, 4096)).name));
      if (req.method === 'DELETE') {
        await db.deleteProject(user, id);
        return json(res, { ok: true });
      }
    }
    const bundle = pathname.match(/^\/api\/project-assets\/([\w-]+)\/(scene\.gltf|geometry-\d+\.bin|texture-\d+\.png|edges\.gltf|edges\.bin)$/);
    if (bundle && req.method === 'GET') {
      const item = db.loadAssetInfo(user, bundle[1]);
      if (item?.mime_type !== 'model/gltf+json') throw httpError(404, '项目资源缺失。');
      const file = path.join(path.dirname(item.file_path), bundle[2]);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw httpError(404, '项目资源缺失。');
      res.writeHead(200, { 'Content-Type': { '.gltf': 'model/gltf+json', '.png': 'image/png', '.bin': 'application/octet-stream' }[path.extname(file)],
        'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff' });
      await pipeline(createReadStream(file), res);
      return;
    }
    const asset = pathname.match(/^\/api\/project-assets\/([^/]+)$/);
    if (asset && req.method === 'GET') {
      const id = decodeURIComponent(asset[1]);
      const info = db.loadAssetInfo(user, id);
      if (info && ['video/mp4', 'video/webm'].includes(info.mime_type)) {
        const videoStat = await stat(info.file_path).catch(() => null);
        if (!videoStat?.isFile()) throw httpError(404, '项目资源缺失。');
        const { size } = videoStat;
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        const start = range ? Number(range[1]) : 0;
        const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        if (start > end || !Number.isSafeInteger(start)) {
          res.writeHead(416, { 'Content-Range': `bytes */${size}` });
          return res.end();
        }
        res.writeHead(range ? 206 : 200, { 'Content-Type': info.mime_type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
        await pipeline(createReadStream(info.file_path, { start, end }), res);
        return;
      }
      const item = db.loadAsset(user, id);
      if (!item) throw httpError(404, '项目资源缺失。');
      res.writeHead(200, { 'Content-Type': item.mimeType, 'X-Content-Type-Options': 'nosniff' });
      return res.end(item.buffer);
    }
    throw httpError(404, '请求的功能不存在。');
  }

  const server = createServer(async (req, res) => {
    if (req.headers['x-3si-desktop'] !== token || req.headers.host !== `127.0.0.1:${server.address().port}`) {
      return json(res, { error: '此服务供 3D 桌面应用使用。' }, 403);
    }
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname, library);
      } else if (req.method === 'GET') await serveFile(pathname, res);
      else throw httpError(405, '请求方式无效。');
    } catch (error) {
      if (!res.headersSent && !res.destroyed) json(res, { error: error.message || '操作失败。' }, error.status || error.statusCode || 500);
    }
  });

  return {
    async start() {
      if (nativeWorker) await cleanAbandonedImports(library.db);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      return `http://127.0.0.1:${server.address().port}`;
    },
    // Store the validated GLB and project together without a base64/JSON round trip.
    saveMaxProject(id, name, workspace, bytes, createdAt) {
      // Preserve the serialized assets of an empty project. Never trust an outdated renderer's empty flag.
      const current = library.db.loadProject(library.user, id);
      if (current?.modelAssetId || current?.workspace?.sketchUpLink?.nativeAssetId || current?.workspace?.sceneObjects?.length) {
        throw httpError(409, '当前项目已有模型，请新建项目导入。');
      }
      return library.db.saveProjectModel(library.user, {id, kind:'3d', name, ...(createdAt ? {createdAt} : {}),
        workspace: current?.workspace ?? workspace, backgroundAssetId: current?.backgroundAssetId },
        Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    },
    rememberProjectParent: dir => library.rememberParent(dir),
    openProjectFile: file => library.addProject(file),
    projectFolder: id => library.projectFolder(id),
    close() {
      shutdown.abort();
      server.close();
      server.closeAllConnections();
      library.db.close();
    },
  };
}

module.exports = { desktopBackend };
