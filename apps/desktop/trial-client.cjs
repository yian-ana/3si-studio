const { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

function trialOrigin(value, allowLoopback) {
  if (!value) return null;
  const url = new URL(value);
  const loopback = allowLoopback && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password
    || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('3SI Cloud 地址须为 HTTPS 站点根地址。');
  }
  return url.origin;
}

function createTrialClient({ cloudOrigin, allowLoopback, profile, protect, unprotect, fetchImpl = fetch }) {
  const origin = trialOrigin(cloudOrigin, allowLoopback);
  if (!origin) return null;
  const prefix = path.join(profile, 'trial-' + createHash('sha256').update(origin).digest('hex').slice(0, 24));
  const deviceFile = prefix + '.device';
  const sessionFile = prefix + '.session';
  let devicePromise;
  let token;
  let tokenRead;
  let license = null;
  let render = null;
  let models = [];
  let features = null;
  let statusRequest;
  let cachedChallenge = null;
  let cachedChallengeAt = 0;

  function takePrefetchedChallenge() {
    if (cachedChallenge && Date.now() - cachedChallengeAt < 80_000) {
      const ch = cachedChallenge;
      cachedChallenge = null;
      cachedChallengeAt = 0;
      return ch;
    }
    cachedChallenge = null;
    return null;
  }

  function warmNextChallenge() {
    if (cachedChallenge) return;
    request('challenge', { timeout: 8000 })
      .then((res) => {
        if (res?.challenge && !cachedChallenge) {
          cachedChallenge = res.challenge;
          cachedChallengeAt = Date.now();
        }
      })
      .catch(() => {});
  }

  async function readSecret(file) {
    const bytes = await fs.readFile(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    return bytes ? unprotect(bytes) : null;
  }

  async function writeSecret(file, value) {
    await fs.writeFile(file + '.pending', await protect(value));
    await fs.rename(file + '.pending', file);
  }

  function device() {
    if (!devicePromise) devicePromise = (async () => {
      const saved = await readSecret(deviceFile);
      if (saved) return createPrivateKey({ key: Buffer.from(saved, 'base64url'), format: 'der', type: 'pkcs8' });
      const { privateKey } = generateKeyPairSync('ed25519');
      await writeSecret(deviceFile, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url'));
      return privateKey;
    })().catch(error => {
      devicePromise = null;
      throw error;
    });
    return devicePromise;
  }

  async function request(route, { method = 'GET', headers, body, signal, timeout = 12_000 } = {}) {
    let response;
    try {
      const deadline = AbortSignal.timeout(timeout);
      response = await fetchImpl(origin + '/api/3si/' + route, {
        method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', credentials: 'omit',
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      const data = await response.json();
      if (response.ok) return data;
      throw Object.assign(new Error(data.error || '3SI Cloud 请求失败。'), { status: response.status, code: data.code });
    } catch (error) {
      signal?.throwIfAborted();
      if (error.status) throw error;
      throw Object.assign(new Error('无法连接 3SI Cloud，请检查网络后重试。'), { status: 503 });
    }
  }

  async function proof(purpose, subject, privateKey, signal, { allowPrefetched = false } = {}) {
    const prefetched = allowPrefetched ? takePrefetchedChallenge() : null;
    const challenge = prefetched || (await request('challenge', { signal })).challenge;
    const signature = sign(null, Buffer.from(JSON.stringify(['3si-trial-v1', purpose, subject, challenge])), privateKey).toString('base64url');
    return { challenge, signature, usedPrefetched: Boolean(prefetched) };
  }

  const view = error => ({ required: true, license, render, models, features, ...(error ? { error } : {}) });
  async function loadToken() {
    if (token === undefined) {
      tokenRead ??= readSecret(sessionFile).finally(() => { tokenRead = null; });
      const saved = await tokenRead;
      if (token === undefined) token = saved || null;
    }
    return token;
  }

  async function authorized(route, options = {}) {
    const current = await loadToken();
    if (!current) throw Object.assign(new Error('请先登录或激活 3SI。'), { status: 401, code: 'session_invalid' });
    const { challenge, signature } = await proof(route, current, await device(), options.signal);
    return request(route, { ...options, headers: {
      Authorization: 'Bearer ' + current, 'X-3SI-Challenge': challenge, 'X-3SI-Signature': signature,
    } });
  }

  function status() {
    if (!statusRequest) statusRequest = (async () => {
      let current;
      try {
        current = await loadToken();
        if (!current) return view();
        const result = await authorized('session');
        if (token === current) {
          ({ license, render } = result);
          models = Array.isArray(result.models) ? result.models : [];
          features = result.features && typeof result.features === 'object' ? result.features : null;
        }
        return view();
      } catch (error) {
        if (current && token === current && error.code === 'session_invalid') {
          token = null;
          license = null;
          render = null;
          models = [];
          features = null;
        }
        return view(error.message);
      }
    })().finally(() => { statusRequest = null; });
    return statusRequest;
  }

  return {
    status,
    imageCapabilities(modelId) {
      return models.find(model => model.id === modelId)?.capabilities;
    },
    async sendEmailCode(email) {
      const normalized = String(email ?? '').trim().toLowerCase();
      if (!normalized || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) {
        throw new Error('请输入有效的邮箱地址。');
      }
      return request('email/send-code', { method: 'POST', body: { email: normalized }, timeout: 20_000 });
    },
    async connect(purpose, input) {
      if (!['activate', 'login', 'email'].includes(purpose) || !input || typeof input !== 'object') {
        throw new Error('无效的 3SI 账号操作。');
      }
      const key = await device();
      let result;
      if (purpose === 'email') {
        const email = String(input.email ?? '').trim().toLowerCase();
        const code = String(input.code ?? '').trim();
        result = await request('email/verify', { method: 'POST', body: {
          email, code,
          publicKey: createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64url'),
          deviceLabel: os.hostname(),
          ...(await proof('email_verify', email, key)),
        } });
      } else {
        const username = String(input.username ?? '').trim();
        const password = String(input.password ?? '');
        const deviceInfo = {
          publicKey: createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64url'),
          deviceLabel: os.hostname(),
        };
        const details = purpose === 'activate'
          ? { code: String(input.code ?? '').trim(), ...deviceInfo }
          : deviceInfo;
        result = await request(purpose, { method: 'POST', body: {
          username, password, ...details, ...(await proof(purpose, username, key)),
        } });
      }
      ({ token, license, render } = result);
      models = Array.isArray(result.models) ? result.models : [];
      features = result.features && typeof result.features === 'object' ? result.features : null;
      try { await writeSecret(sessionFile, token); }
      catch { return view('已连接。系统未能保存登录状态，下次打开需重新登录。'); }
      return view();
    },
    async disconnect() {
      let message;
      try { if (await loadToken()) await authorized('logout', { method: 'POST' }); }
      catch (error) { if (error.code !== 'session_invalid') message = '已从本机退出，服务器暂未确认。'; }
      await writeSecret(sessionFile, '');
      token = null;
      license = null;
      render = null;
      models = [];
      features = null;
      return view(message);
    },
    async requireActive() {
      const current = await status();
      if (current.error || current.license?.state !== 'active') {
        throw Object.assign(new Error(current.error || '请在「3SI 账号」中登录并激活账号。'), { status: 403 });
      }
    },
    getUsage(signal) {
      return authorized('usage', { method: 'GET', signal, timeout: 15_000 });
    },
    async chargeFeature(body, signal) {
      const result = await authorized('charge-feature', { method: 'POST', body, signal, timeout: 15_000 });
      if (result && typeof result.balancePoints === 'number' && license) {
        license = { ...license, balancePoints: result.balancePoints };
      }
      return result;
    },
    generate(body, signal) {
      return authorized('render', { method: 'POST', body, signal, timeout: 255_000 });
    },
    canvasImage(body, signal) {
      return authorized('canvas/images', { method: 'POST', body, signal, timeout: 255_000 });
    },
    canvasVideoCreate(body, signal) {
      return authorized('canvas/videos/create', { method: 'POST', body, signal, timeout: 90_000 });
    },
    canvasVideoQuery(body, signal) {
      return authorized('canvas/videos/query', { method: 'POST', body, signal, timeout: 120_000 });
    },
    agentChat(body, signal) {
      return authorized('agent/chat', { method: 'POST', body, signal, timeout: 240_000 });
    },
    async agentChatStream(body, signal, callbacks = {}) {
      const current = await loadToken();
      if (!current) throw Object.assign(new Error('请先登录或激活 3SI。'), { status: 401, code: 'session_invalid' });
      const key = await device();
      const sendAttempt = async (allowPrefetched) => {
        const { challenge, signature, usedPrefetched } = await proof('agent/chat', current, key, signal, { allowPrefetched });
        warmNextChallenge();
        const deadline = AbortSignal.timeout(240_000);
        let response;
        try {
          response = await fetchImpl(origin + '/api/3si/agent/chat', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream',
              Authorization: 'Bearer ' + current,
              'X-3SI-Challenge': challenge,
              'X-3SI-Signature': signature,
            },
            body: JSON.stringify({ ...body, stream: true }),
            redirect: 'error',
            credentials: 'omit',
            signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
          });
        } catch (err) {
          signal?.throwIfAborted();
          throw Object.assign(new Error('无法连接 3SI Cloud，请检查网络后重试。'), { status: 503 });
        }
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          if (usedPrefetched && data?.code === 'device_proof') return null;
          throw Object.assign(new Error(data.error || '3SI Cloud 请求失败。'), { status: response.status, code: data.code });
        }
        return response;
      };

      const response = (await sendAttempt(true)) ?? (await sendAttempt(false));
      const ct = String(response.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/event-stream') || !response.body) {
        const data = await response.json();
        if (typeof data?.content === 'string' && data.content) callbacks?.onDelta?.(data.content);
        return data;
      }

      const decoder = new TextDecoder();
      let buf = '';
      let donePayload = null;
      let streamedText = '';
      const handleBlock = (rawBlock) => {
        let ev = 'message';
        let dataText = '';
        for (const rawLine of rawBlock.split(/\r?\n/)) {
          if (rawLine.startsWith('event:')) ev = rawLine.slice(6).trim();
          else if (rawLine.startsWith('data:')) dataText += rawLine.slice(5).trim();
        }
        if (!dataText) return;
        let payload;
        try { payload = JSON.parse(dataText); } catch { return; }
        if (ev === 'thinking' && typeof payload.text === 'string') {
          callbacks?.onThinking?.(payload.text);
        } else if (ev === 'delta' && typeof payload.text === 'string') {
          streamedText += payload.text;
          callbacks?.onDelta?.(payload.text);
        } else if (ev === 'done') {
          donePayload = payload;
        } else if (ev === 'error') {
          throw Object.assign(new Error(payload.error || '3SI Cloud 智能体请求失败。'), { status: payload.status || 502 });
        }
      };
      const feedChunk = (chunk) => {
        buf += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
        let sep;
        while ((sep = buf.indexOf('\n\n')) >= 0) {
          const rawBlock = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          handleBlock(rawBlock);
        }
      };
      if (typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) feedChunk(value);
        }
      } else {
        for await (const chunk of response.body) feedChunk(chunk);
      }
      buf += decoder.decode().replace(/\r\n/g, '\n');
      if (buf.trim()) handleBlock(buf);
      if (donePayload) return donePayload;
      if (streamedText) return { role: 'assistant', content: streamedText };
      throw new Error('3SI Cloud 智能体连接意外中断，请重试。');
    },
    transcribeAudio(audioDataUrl, signal) {
      return authorized('audio/transcribe', { method: 'POST', body: { audioDataUrl }, signal, timeout: 45_000 });
    },
    communityOrigin() {
      return origin;
    },
    listCommunityPosts({ category, q } = {}, signal) {
      const qs = new URLSearchParams();
      if (category) qs.set('category', category);
      if (q) qs.set('q', q);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request('community/posts' + suffix, { method: 'GET', signal, timeout: 15_000 });
    },
    submitCommunityPost(body, signal) {
      return authorized('community/posts', { method: 'POST', body, signal, timeout: 30_000 });
    },
    useCommunityPost(id, signal) {
      return request('community/posts/' + encodeURIComponent(id) + '/use', { method: 'POST', signal, timeout: 10_000 });
    },
  };
}

module.exports = { createTrialClient };
