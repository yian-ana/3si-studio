const { randomBytes } = require('node:crypto');
const { createServer } = require('node:http');
const os = require('node:os');

const VIRTUAL_IFACE_RE = /(vethernet|vmware|virtualbox|vbox|hyper-v|wsl|docker|zerotier|tailscale|hamachi|loopback|teredo|isatap)/i;

function listLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || entry.family !== 'IPv4' || entry.internal) continue;
      const addr = entry.address;
      if (!addr || addr.startsWith('169.254.')) continue;
      const isVirtual = VIRTUAL_IFACE_RE.test(name);
      const isPrivate192 = addr.startsWith('192.168.');
      const isPrivate10 = addr.startsWith('10.');
      const isPrivate172 = /^172\.(1[6-9]|2\d|3[0-1])\./.test(addr);
      const priority = (isVirtual ? 10 : 0) + (isPrivate192 ? 0 : isPrivate10 ? 1 : isPrivate172 ? 2 : 5);
      candidates.push({ name, address: addr, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  const seen = new Set();
  return candidates.filter((item) => {
    if (seen.has(item.address)) return false;
    seen.add(item.address);
    return true;
  }).map(({ name, address }) => ({ name, address }));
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

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw Object.assign(new Error('请求数据过大'), { status: 413 });
    chunks.push(chunk);
  }
  if (!total) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('JSON 格式无效'), { status: 400 });
  }
}

function mobileControllerHtml(token) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<title>3SI 虚拟摄像机</title>
<style>
  * { box-sizing: border-box; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: #09090b; color: #fafafa;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    touch-action: none;
  }
  .app { display: flex; flex-direction: column; width: 100%; height: 100%; padding: env(safe-area-inset-top, 10px) 12px env(safe-area-inset-bottom, 12px); gap: 10px; }
  .topbar { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: #a1a1aa; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); color: #fafafa; font-weight: 600; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 8px #22c55e; }
  .dot.offline { background: #ef4444; box-shadow: none; }
  .viewfinder {
    position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 36vh;
    border-radius: 14px; overflow: hidden; background: #141418;
    border: 1px solid rgba(255,255,255,0.12);
    display: flex; align-items: center; justify-content: center;
  }
  .viewfinder img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .vf-empty { font-size: 12px; color: #71717a; text-align: center; padding: 0 16px; }
  .vf-grid {
    position: absolute; inset: 0; pointer-events: none;
    background-image:
      linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px);
    background-size: 33.333% 33.333%;
  }
  .vf-flash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; transition: opacity 180ms ease-out; }
  .vf-flash.on { opacity: 0.65; transition: none; }
  .vf-hud {
    position: absolute; left: 8px; right: 8px; bottom: 8px;
    display: flex; justify-content: space-between; align-items: center;
    font-size: 11px; color: rgba(255,255,255,0.88); pointer-events: none;
  }
  .vf-tag { background: rgba(9,9,11,0.68); padding: 2px 8px; border-radius: 6px; backdrop-filter: blur(4px); }

  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .seg { display: inline-flex; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; padding: 2px; gap: 2px; }
  .seg button {
    border: 0; background: transparent; color: #a1a1aa; font-size: 11px; font-weight: 600;
    padding: 5px 9px; border-radius: 8px; cursor: pointer;
  }
  .seg button.active { background: #fafafa; color: #09090b; }

  .pads { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr 44px; gap: 10px; }
  .pad {
    position: relative; border-radius: 16px; background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.1); overflow: hidden;
    display: flex; align-items: center; justify-content: center;
  }
  .pad-label { position: absolute; top: 8px; left: 10px; font-size: 11px; color: #71717a; pointer-events: none; }
  .joy-ring {
    width: 116px; height: 116px; border-radius: 50%;
    border: 1.5px dashed rgba(255,255,255,0.18); position: relative;
    display: flex; align-items: center; justify-content: center;
  }
  .joy-knob {
    width: 48px; height: 48px; border-radius: 50%;
    background: rgba(250,250,250,0.92); box-shadow: 0 4px 16px rgba(0,0,0,0.5);
    transform: translate3d(0,0,0); transition: transform 60ms linear;
  }
  .look-hint { font-size: 12px; color: #52525b; text-align: center; pointer-events: none; line-height: 1.5; }
  .elev-col { display: flex; flex-direction: column; gap: 8px; }
  .elev-btn {
    flex: 1; border-radius: 14px; border: 1px solid rgba(255,255,255,0.12);
    background: rgba(255,255,255,0.06); color: #fafafa; font-size: 15px; font-weight: 700;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  }
  .elev-btn:active, .elev-btn.pressed { background: rgba(250,250,250,0.22); }
  .elev-sub { font-size: 9px; color: #a1a1aa; font-weight: 500; }

  .footer { display: flex; align-items: center; justify-content: center; gap: 12px; padding-bottom: 2px; }
  .shutter {
    flex: 1; max-width: 280px; height: 50px; border-radius: 999px; border: 2px solid rgba(255,255,255,0.3);
    background: #ef4444; color: #fff; font-size: 15px; font-weight: 700;
    display: flex; align-items: center; justify-content: center; gap: 8px;
    box-shadow: 0 8px 24px rgba(239,68,68,0.35);
  }
  .shutter:active { transform: scale(0.97); background: #dc2626; }
  .toast {
    position: fixed; top: 54px; left: 50%; transform: translateX(-50%);
    background: rgba(24,24,27,0.92); color: #fafafa; border: 1px solid rgba(255,255,255,0.15);
    padding: 6px 14px; border-radius: 999px; font-size: 12px; opacity: 0; pointer-events: none;
    transition: opacity 180ms; z-index: 50;
  }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
<div class="app">
  <div class="topbar">
    <span class="pill"><span id="dot" class="dot"></span><span id="connText">已连接 3SI 3D 视口</span></span>
    <span id="recBadge">已录 0 个机位</span>
  </div>

  <div class="viewfinder">
    <img id="vfImg" alt="3SI 3D 预览" style="display:none" />
    <div id="vfEmpty" class="vf-empty">等待 3SI 同步 3D 画面…<br/>请确保电脑端已打开 3D 模型项目</div>
    <div class="vf-grid"></div>
    <div id="vfFlash" class="vf-flash"></div>
    <div class="vf-hud">
      <span class="vf-tag" id="focalHud">35mm</span>
      <span class="vf-tag" id="speedHud">中速</span>
    </div>
  </div>

  <div class="toolbar">
    <div class="seg" id="focalSeg">
      <button type="button" data-f="24">24mm</button>
      <button type="button" data-f="35" class="active">35mm</button>
      <button type="button" data-f="50">50mm</button>
      <button type="button" data-f="85">85mm</button>
    </div>
    <div class="seg" id="speedSeg">
      <button type="button" data-s="0.45">慢</button>
      <button type="button" data-s="1.0" class="active">中</button>
      <button type="button" data-s="2.2">快</button>
    </div>
  </div>

  <div class="pads">
    <div class="pad" id="joyPad">
      <span class="pad-label">左手 · 走位</span>
      <div class="joy-ring"><div class="joy-knob" id="joyKnob"></div></div>
    </div>
    <div class="pad" id="lookPad">
      <span class="pad-label">右手 · 转视角</span>
      <div class="look-hint">单指滑动<br/>旋转镜头方向</div>
    </div>
    <div class="elev-col">
      <button type="button" class="elev-btn" id="btnUp">▲<span class="elev-sub">升</span></button>
      <button type="button" class="elev-btn" id="btnDown">▼<span class="elev-sub">降</span></button>
    </div>
  </div>

  <div class="footer">
    <button type="button" class="shutter" id="btnRecord">● 记录当前机位</button>
  </div>
</div>
<div id="toast" class="toast"></div>

<script>
(function() {
  const TOKEN = ${JSON.stringify(token)};
  let speed = 1.0;
  let joyX = 0, joyY = 0;
  let elevDir = 0;
  let pendingYaw = 0, pendingPitch = 0;
  let pendingFocal = null;
  let recordedCount = 0;
  let toastTimer = null;

  const dot = document.getElementById('dot');
  const connText = document.getElementById('connText');
  const recBadge = document.getElementById('recBadge');
  const vfImg = document.getElementById('vfImg');
  const vfEmpty = document.getElementById('vfEmpty');
  const vfFlash = document.getElementById('vfFlash');
  const focalHud = document.getElementById('focalHud');
  const speedHud = document.getElementById('speedHud');
  const toastEl = document.getElementById('toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  function setOnline(ok) {
    dot.classList.toggle('offline', !ok);
    connText.textContent = ok ? '已连接 3SI 3D 视口' : '连接中断，请检查同一 Wi-Fi';
  }

  // Focal length selector
  document.querySelectorAll('#focalSeg button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#focalSeg button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const f = Number(btn.dataset.f);
      pendingFocal = f;
      focalHud.textContent = f + 'mm';
    });
  });

  // Speed selector
  document.querySelectorAll('#speedSeg button').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#speedSeg button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      speed = Number(btn.dataset.s);
      speedHud.textContent = btn.textContent + '速';
    });
  });

  // Left joystick (WASD move)
  const joyPad = document.getElementById('joyPad');
  const joyKnob = document.getElementById('joyKnob');
  let joyPid = null, joyCenter = { x: 0, y: 0 };
  const MAX_R = 42;
  joyPad.addEventListener('pointerdown', (e) => {
    if (joyPid !== null) return;
    joyPid = e.pointerId;
    joyPad.setPointerCapture(e.pointerId);
    const r = joyPad.getBoundingClientRect();
    joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    updateJoy(e.clientX, e.clientY);
  });
  joyPad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyPid) return;
    updateJoy(e.clientX, e.clientY);
  });
  function endJoy(e) {
    if (e.pointerId !== joyPid) return;
    joyPid = null; joyX = 0; joyY = 0;
    joyKnob.style.transform = 'translate3d(0,0,0)';
  }
  joyPad.addEventListener('pointerup', endJoy);
  joyPad.addEventListener('pointercancel', endJoy);
  function updateJoy(cx, cy) {
    let dx = cx - joyCenter.x;
    let dy = cy - joyCenter.y;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_R) { dx = dx / dist * MAX_R; dy = dy / dist * MAX_R; }
    joyX = dx / MAX_R;
    joyY = -dy / MAX_R; // forward positive
    joyKnob.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
  }

  // Right look pad (yaw / pitch)
  const lookPad = document.getElementById('lookPad');
  let lookPid = null, lastLook = { x: 0, y: 0 };
  lookPad.addEventListener('pointerdown', (e) => {
    if (lookPid !== null) return;
    lookPid = e.pointerId;
    lookPad.setPointerCapture(e.pointerId);
    lastLook = { x: e.clientX, y: e.clientY };
  });
  lookPad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookPid) return;
    const dx = e.clientX - lastLook.x;
    const dy = e.clientY - lastLook.y;
    lastLook = { x: e.clientX, y: e.clientY };
    pendingYaw += -dx * 0.0045;
    pendingPitch += -dy * 0.0038;
  });
  function endLook(e) { if (e.pointerId === lookPid) lookPid = null; }
  lookPad.addEventListener('pointerup', endLook);
  lookPad.addEventListener('pointercancel', endLook);

  // Elevation buttons
  function bindElev(el, dir) {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); elevDir = dir; el.classList.add('pressed'); });
    const stop = () => { if (elevDir === dir) elevDir = 0; el.classList.remove('pressed'); };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('pointerleave', stop);
  }
  bindElev(document.getElementById('btnUp'), 1);
  bindElev(document.getElementById('btnDown'), -1);

  // Record camera shutter
  document.getElementById('btnRecord').addEventListener('click', async () => {
    if (navigator.vibrate) navigator.vibrate(25);
    vfFlash.classList.add('on');
    setTimeout(() => vfFlash.classList.remove('on'), 60);
    try {
      const res = await fetch('/api/record?token=' + encodeURIComponent(TOKEN), { method: 'POST' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      recordedCount = data.recordedCount || (recordedCount + 1);
      recBadge.textContent = '已录 ' + recordedCount + ' 个机位';
      showToast('已记录机位 #' + recordedCount);
      setOnline(true);
    } catch {
      showToast('记录失败，请检查电脑端连接');
      setOnline(false);
    }
  });

  // Send movement ticks at ~20Hz only when active
  let sendingMove = false;
  setInterval(async () => {
    const moveStep = 0.14 * speed;
    const dx = Math.abs(joyX) > 0.08 ? joyX * moveStep : 0;
    const dz = Math.abs(joyY) > 0.08 ? joyY * moveStep : 0;
    const dy = elevDir !== 0 ? elevDir * 0.08 * speed : 0;
    const yaw = pendingYaw;
    const pitch = pendingPitch;
    const focalLength = pendingFocal;
    if (!dx && !dy && !dz && !yaw && !pitch && focalLength === null) return;
    if (sendingMove) return;
    pendingYaw = 0; pendingPitch = 0; pendingFocal = null;
    sendingMove = true;
    try {
      const res = await fetch('/api/move?token=' + encodeURIComponent(TOKEN), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dx, dy, dz, yaw, pitch, ...(focalLength !== null ? { focalLength } : {}) }),
      });
      setOnline(res.ok);
    } catch {
      setOnline(false);
    } finally {
      sendingMove = false;
    }
  }, 50);

  // Pull live 3D preview thumbnail at ~2.5 fps
  let previewBusy = false;
  setInterval(async () => {
    if (previewBusy || document.hidden) return;
    previewBusy = true;
    try {
      const res = await fetch('/api/preview.jpg?token=' + encodeURIComponent(TOKEN) + '&t=' + Date.now(), { cache: 'no-store' });
      if (res.ok && res.status === 200) {
        const blob = await res.blob();
        if (blob.size > 100) {
          const prevUrl = vfImg.dataset.url;
          const nextUrl = URL.createObjectURL(blob);
          vfImg.src = nextUrl;
          vfImg.dataset.url = nextUrl;
          vfImg.style.display = 'block';
          vfEmpty.style.display = 'none';
          if (prevUrl) URL.revokeObjectURL(prevUrl);
        }
        setOnline(true);
      }
    } catch {
      setOnline(false);
    } finally {
      previewBusy = false;
    }
  }, 420);
})();
</script>
</body>
</html>`;
}

function createMobileCameraBridge({ preferredPort = 18352 } = {}) {
  let server = null;
  let port = null;
  let token = '';
  let lastPhoneSeenMs = 0;
  let recordedCount = 0;
  let previewJpeg = null;

  let delta = { dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, focalLength: null };
  let pendingRecords = 0;

  function resetState() {
    delta = { dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, focalLength: null };
    pendingRecords = 0;
    lastPhoneSeenMs = 0;
    recordedCount = 0;
    previewJpeg = null;
  }

  function isAuthorized(req, url) {
    const t = url.searchParams.get('token') || req.headers['x-3si-mobile-token'];
    return Boolean(token) && t === token;
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/') {
      if (!isAuthorized(req, url)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('链接已过期或无效，请在 3SI 桌面端重新扫码。');
      }
      lastPhoneSeenMs = Date.now();
      const html = Buffer.from(mobileControllerHtml(token), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'Cache-Control': 'no-store',
      });
      return res.end(html);
    }

    if (!isAuthorized(req, url)) {
      return sendJson(res, { error: '未授权访问' }, 401);
    }

    lastPhoneSeenMs = Date.now();

    if (req.method === 'POST' && url.pathname === '/api/move') {
      const body = await readJsonBody(req);
      const num = (v, limit) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(-limit, Math.min(limit, n)) : 0;
      };
      delta.dx += num(body.dx, 5);
      delta.dy += num(body.dy, 5);
      delta.dz += num(body.dz, 5);
      delta.yaw += num(body.yaw, 1.5);
      delta.pitch += num(body.pitch, 1.5);
      if (body.focalLength !== undefined) {
        const fl = Number(body.focalLength);
        if (Number.isFinite(fl) && fl >= 14 && fl <= 200) delta.focalLength = Math.round(fl);
      }
      return sendJson(res, { ok: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/record') {
      recordedCount += 1;
      pendingRecords += 1;
      return sendJson(res, { ok: true, recordedCount });
    }

    if (req.method === 'GET' && url.pathname === '/api/preview.jpg') {
      if (!previewJpeg) {
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': previewJpeg.length,
        'Cache-Control': 'no-store',
      });
      return res.end(previewJpeg);
    }

    return sendJson(res, { error: 'Not Found' }, 404);
  }

  function status() {
    const ips = listLanIpv4Addresses();
    const running = Boolean(server && port);
    const primaryIp = ips[0]?.address || '127.0.0.1';
    const connected = running && lastPhoneSeenMs > 0 && (Date.now() - lastPhoneSeenMs) < 8000;
    return {
      running,
      port,
      token: running ? token : '',
      connected,
      recordedCount,
      ips,
      url: running ? `http://${primaryIp}:${port}/?token=${token}` : '',
    };
  }

  async function start() {
    if (server && port) return status();
    resetState();
    token = randomBytes(8).toString('hex');
    const srv = createServer((req, res) => {
      Promise.resolve(handleRequest(req, res)).catch((err) => {
        if (!res.headersSent && !res.destroyed) {
          sendJson(res, { error: err?.message || 'Internal Error' }, err?.status || 500);
        }
      });
    });

    const listenOn = (p) => new Promise((resolve, reject) => {
      const onErr = (err) => { srv.off('listening', onOk); reject(err); };
      const onOk = () => { srv.off('error', onErr); resolve(); };
      srv.once('error', onErr);
      srv.once('listening', onOk);
      srv.listen(p, '0.0.0.0');
    });

    try {
      await listenOn(preferredPort);
    } catch {
      await listenOn(0);
    }
    server = srv;
    port = srv.address().port;
    return status();
  }

  async function stop() {
    if (!server) return status();
    const closing = server;
    server = null;
    port = null;
    token = '';
    resetState();
    await new Promise((resolve) => closing.close(() => resolve()));
    return status();
  }

  function poll() {
    const out = {
      ...status(),
      delta: { ...delta },
      records: pendingRecords,
    };
    delta = { dx: 0, dy: 0, dz: 0, yaw: 0, pitch: 0, focalLength: null };
    pendingRecords = 0;
    return out;
  }

  function setPreviewDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg;base64,')) return;
    const b64 = dataUrl.slice('data:image/jpeg;base64,'.length);
    if (b64.length > 2 * 1024 * 1024) return;
    previewJpeg = Buffer.from(b64, 'base64');
  }

  return { start, stop, status, poll, setPreviewDataUrl };
}

module.exports = { createMobileCameraBridge, listLanIpv4Addresses };
