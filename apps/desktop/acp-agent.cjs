const { execFile, spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdir } = require('node:fs/promises');
const { createInterface } = require('node:readline');
const { promisify } = require('node:util');
const { instructions, prepareAgentInput } = require('./agent.cjs');
const { nativeGuide, turnHints, buildIncrementalContextBlock, filterSessionVisualImages, compactCommentaryStepTitle } = require('./agent-context.cjs');
const { agentPrompt } = require('../../server/agent-discipline.cjs');
const { structuredInstructions, structuredOutput } = require('./structured-agent.cjs');

const execute = promisify(execFile);

function agentEnvironment(command) {
  return { ...process.env, ...command.env, ...(command.script ? { ELECTRON_RUN_AS_NODE: '1' } : {}) };
}

function openAcp(command, args, cwd, signal, launch = spawn, { autoApprove = false } = {}) {
  signal.throwIfAborted();
  const child = launch(command.executable, [...(command.script ? [command.script] : []), ...args], {
    cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: agentEnvironment(command),
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let nextId = 0;
  let closed;
  let onUpdate = () => {};
  let activeSession;

  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }
  function stop(error = new Error('ACP 会话已关闭。')) {
    if (closed) return;
    closed = error;
    signal.removeEventListener('abort', abort);
    lines.close();
    for (const deferred of pending.values()) deferred.reject(error);
    pending.clear();
    child.stdin.end();
    child.kill();
  }
  function abort() {
    if (activeSession && !closed) send({ method: 'session/cancel', params: { sessionId: activeSession } });
    stop(signal.reason);
  }
  child.on('error', () => stop(new Error('无法启动智能体连接组件。')));
  child.on('close', () => stop(new Error('智能体连接组件已退出。')));
  child.stdin.on('error', () => stop(new Error('智能体连接已中断。')));
  child.stderr.resume();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  lines.on('line', line => {
    if (line.length > 1_048_576) {
      stop(new Error('智能体返回的消息过长。'));
      return;
    }
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message?.jsonrpc !== '2.0') return;
    if (typeof message.method === 'string') {
      if (message.id !== undefined) {
        if (message.method === 'session/request_permission') {
          if (autoApprove) {
            const options = Array.isArray(message.params?.options) ? message.params.options : [];
            const allow = options.find((opt) => /allow|approve|always|once/i.test(String(opt?.kind || opt?.optionId || opt?.name || ''))) || options[0];
            if (allow?.optionId) {
              send({ id: message.id, result: { outcome: { outcome: 'selected', optionId: allow.optionId } } });
            } else {
              send({ id: message.id, result: { outcome: { outcome: 'selected', optionId: 'allow_once' } } });
            }
          } else {
            send({ id: message.id, result: { outcome: { outcome: 'cancelled' } } });
          }
        } else {
          send({ id: message.id, error: { code: -32601, message: 'Method not available in 3SI' } });
        }
      } else if (message.method === 'session/update' && message.params?.sessionId === activeSession) {
        onUpdate(message.params.update);
      }
      return;
    }
    const deferred = pending.get(message.id);
    if (!deferred) return;
    pending.delete(message.id);
    if (message.error) {
      const detail = typeof message.error.message === 'string' && message.error.message.trim()
        ? `：${message.error.message.trim().slice(0, 200)}`
        : '';
      deferred.reject(Object.assign(new Error(`ACP 请求失败${detail}`), { rpcCode: message.error.code }));
    } else deferred.resolve(message.result);
  });
  return {
    request(method, params) {
      return new Promise((resolve, reject) => {
        if (closed) return reject(closed);
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        send({ id, method, params });
      });
    },
    listen(sessionId, handler) {
      activeSession = sessionId;
      onUpdate = handler;
    },
    stop,
  };
}

function sessionModels(session) {
  const config = session.configOptions?.find?.(option => option.type === 'select' && option.category === 'model');
  const available = config
    ? (config.options ?? []).flatMap(option => Array.isArray(option.options) ? option.options : [option])
    : (session.models?.availableModels ?? []);
  const models = available.map(item => ({ id: item?.value ?? item?.modelId, name: item?.name }))
    .filter(item => typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 180 &&
      typeof item.name === 'string' && item.name.length > 0 && item.name.length <= 180)
    .filter((item, index, entries) => entries.findIndex(entry => entry.id === item.id) === index).slice(0, 100);
  return { models, configId: config?.id, currentModel: config?.currentValue ?? session.models?.currentModelId };
}

function responseFromText(text, attachments) {
  const reply = text.trim();
  if (!reply) throw new Error('智能体返回了空回复，可继续发送下一步指令。');
  if (reply.length > 80000) throw new Error('智能体单次输出的建模脚本过长，请让它分步建模（例如先建硬装再建家具）。');
  const fenced = /\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60/i.exec(reply)?.[1];
  const json = fenced ?? reply;
  let output;
  try { output = JSON.parse(json); } catch { return { role: 'assistant', content: reply.slice(0, 20000), tool_calls: [] }; }
  if (!output || typeof output !== 'object' || !Object.hasOwn(output, 'actions')) {
    return { role: 'assistant', content: reply.slice(0, 20000), tool_calls: [] };
  }
  return structuredOutput(output, attachments, '智能体返回的 3SI 操作格式无效。');
}

function acpAgentBridge(folder, { name, locate, args, fullPowerArgs, prepare, selectedModel, getMcpServerConfig, launch, readUsage, onUsage, version = '0.5.7', readVersion = async (command, signal) => {
  const { stdout } = await execute(command.executable, [...(command.script ? [command.script] : []), '--version'], {
    windowsHide: true, signal, cwd: folder, maxBuffer: 65536, env: agentEnvironment(command),
  });
  return stdout.match(/\b\d+\.\d+\.\d+(?:[-\w.]*)?\b/)?.[0];
} }) {
  const fullPowerSessions = new Map();

  function buildAcpMcpServers(mcpId) {
    const cfg = typeof getMcpServerConfig === 'function' ? getMcpServerConfig() : null;
    if (!cfg?.command) return [];
    return [{
      name: cfg.name || '3si-studio',
      command: cfg.command,
      args: cfg.args || [],
      env: Object.entries({ ...cfg.env, THREE_SI_MCP_SESSION: mcpId }).map(([k, v]) => ({ name: k, value: String(v) })),
    }];
  }

  async function runFullPowerTurn(command, body, signal, callbacks = {}) {
    const { messages, visual } = prepareAgentInput(body);
    const rawDir = typeof body?.workingDir === 'string' ? body.workingDir.trim() : '';
    const workingDir = rawDir || folder;
    await mkdir(workingDir, { recursive: true }).catch(() => {});
    const model = selectedModel?.() || '';
    const projectScope = typeof body?.projectId === 'string' && body.projectId.trim()
      ? body.projectId.trim().toLowerCase()
      : 'home';
    const sessionKey = `${projectScope}::${workingDir.toLowerCase()}::${model}`;
    if (body?.resetSession) {
      const old = fullPowerSessions.get(sessionKey);
      if (old) { try { old.peer.stop(); } catch {} fullPowerSessions.delete(sessionKey); }
    }
    let entry = fullPowerSessions.get(sessionKey);
    if (!entry) {
      const keepAlive = new AbortController();
      const peer = openAcp(command, fullPowerArgs || args, workingDir, keepAlive.signal, launch, { autoApprove: true });
      try {
        const hello = await peer.request('initialize', {
          protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: '3si-studio', title: '3SI Studio', version },
        });
        if (hello?.protocolVersion !== 1) throw new Error('连接组件未返回支持的 ACP 版本。');
        const mcpId = randomUUID();
        const session = await peer.request('session/new', { cwd: workingDir, mcpServers: buildAcpMcpServers(mcpId) });
        if (typeof session?.sessionId !== 'string' || !session.sessionId) throw new Error('连接组件未返回会话编号。');
        const { models, configId, currentModel } = sessionModels(session);
        if (model && model !== currentModel && models.some(item => item.id === model)) {
          await (configId
            ? peer.request('session/set_config_option', { sessionId: session.sessionId, configId, value: model })
            : peer.request('session/set_model', { sessionId: session.sessionId, modelId: model }));
        }
        entry = { peer, mcpId, hello, sessionId: session.sessionId, keepAlive, lastContext: null, imagesState: {} };
        fullPowerSessions.set(sessionKey, entry);
      } catch (err) {
        try { peer.stop(); } catch {}
        throw err;
      }
    }
    const { peer, hello, sessionId } = entry;
    callbacks?.onMcpSession?.(entry.mcpId);
    const onAbort = () => {
      if (fullPowerSessions.get(sessionKey) === entry) fullPowerSessions.delete(sessionKey);
      try { peer.request('session/cancel', { sessionId }).catch(() => {}); } catch {}
      peer.stop();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
    const hints = turnHints(entry, body);
    const { snapshot: nextCtxSnapshot, contextBlock, isInitial } = buildIncrementalContextBlock(entry.lastContext, body?.context, workingDir);
    const { images: sessionImages, imagesState: nextImagesState } = filterSessionVisualImages(visual, entry.imagesState);
    const initialGuide = isInitial
      ? instructions + '\n' + nativeGuide + '\n操作 3SI 时优先使用内置 3si-studio MCP 工具。'
      : '';
    const textSegments = [initialGuide, hints.text, (lastUserMsg?.content || '').trim()];
    if (contextBlock) textSegments.push(contextBlock);
    const prompt = [{
      type: 'text',
      text: textSegments.filter(Boolean).join('\n\n'),
    }];
    const acceptsImages = hello.agentCapabilities?.promptCapabilities?.image === true;
    for (const img of sessionImages) {
      if (acceptsImages) {
        const match = /^data:(image\/[\w.+-]+);base64,(.*)$/.exec(img.url);
        if (match) prompt.push({ type: 'image', mimeType: match[1], data: match[2] });
      }
    }
    let answer = '';
    let lastCommentary = '';
    peer.listen(sessionId, (update) => {
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        const chunk = String(update.content.text ?? '');
        if (chunk) {
          answer += chunk;
          callbacks?.onDelta?.(chunk);
        }
      } else if (update?.sessionUpdate === 'tool_call') {
        if (answer.trim()) {
          lastCommentary = answer.trim();
          const note = compactCommentaryStepTitle(lastCommentary);
          if (note) callbacks?.onStep?.({ id: `note_${randomUUID()}`, title: note, status: 'done' });
        }
        if (answer) {
          answer = '';
          callbacks?.onResetDelta?.();
        }
        const title = String(update.title || update.name || update.toolCallId || '执行工具');
        callbacks?.onStep?.({ id: String(update.toolCallId || randomUUID()), title, status: 'running' });
      } else if (update?.sessionUpdate === 'tool_call_update') {
        const st = update.status === 'completed' ? 'done' : update.status === 'failed' ? 'error' : 'running';
        callbacks?.onStep?.({ id: String(update.toolCallId || ''), title: update.title ? String(update.title) : undefined, status: st });
      }
    });
    try {
      const result = await peer.request('session/prompt', { sessionId, prompt });
      if (result?.stopReason === 'cancelled') throw new Error('智能体已停止。');
      entry.lastContext = nextCtxSnapshot;
      entry.locale = hints.locale;
      entry.skill = hints.skill;
      entry.imagesState = nextImagesState;
      if (readUsage && onUsage) {
        void readUsage(command, folder, AbortSignal.timeout(8000))
          .then(usage => { if (Array.isArray(usage) && usage.length) onUsage(usage); })
          .catch(() => {});
      }
      return { role: 'assistant', content: answer.trim() || lastCommentary || (body.locale === 'en' ? 'No final result received.' : '未收到最终结果。'), fullPower: true };
    } catch (err) {
      if (fullPowerSessions.get(sessionKey) === entry) fullPowerSessions.delete(sessionKey);
      try { peer.stop(); } catch {}
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }
  async function withSession(command, signal, action) {
    await mkdir(folder, { recursive: true });
    await prepare?.(folder);
    const peer = openAcp(command, args, folder, signal, launch);
    try {
      const hello = await peer.request('initialize', {
        protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: '3si-studio', title: '3SI Studio', version },
      });
      if (hello?.protocolVersion !== 1) throw new Error('连接组件未返回支持的 ACP 版本。');
      const session = await peer.request('session/new', { cwd: folder, mcpServers: [] });
      if (typeof session?.sessionId !== 'string' || !session.sessionId) throw new Error('连接组件未返回会话编号。');
      return await action(peer, hello, session);
    } finally {
      peer.stop();
    }
  }

  async function status(signal) {
    const command = await locate();
    if (!command) return { state: 'missing' };
    let version;
    try {
      await mkdir(folder, { recursive: true });
      version = await readVersion(command, signal);
      const info = await withSession(command, signal, (_peer, hello, session) => ({
        state: 'connected', version: version ?? hello.agentInfo?.version, ...sessionModels(session),
        acceptsImages: hello.agentCapabilities?.promptCapabilities?.image === true,
      }));
      if (readUsage) {
        const usage = await readUsage(command, folder, signal).catch(() => []);
        return { ...info, usage: Array.isArray(usage) ? usage : [] };
      }
      return info;
    } catch (error) {
      return { state: error.rpcCode === -32000 ? 'signed-out' : 'unavailable', version };
    }
  }

  async function completion(body, signal, callbacks) {
    const command = await locate();
    if (!command) throw Object.assign(new Error(`请先安装并连接 ${name}。`), { status: 409 });
    if (body?.fullPower === true && !body?.attachments?.length) {
      try {
        return await runFullPowerTurn(command, body, signal, callbacks);
      } catch (error) {
        if (error.rpcCode === -32000) throw Object.assign(new Error(`请先登录 ${name}，再在 3SI 中重新检测。`), { status: 409 });
        throw error;
      }
    }
    try {
      return await withSession(command, signal, async (peer, hello, session) => {
        const { messages, visual, attachments } = prepareAgentInput(body);
        const { sessionId } = session;
        const { models, configId, currentModel } = sessionModels(session);
        const model = selectedModel?.();
        if (model && model !== currentModel && models.some(item => item.id === model)) {
          await (configId
            ? peer.request('session/set_config_option', { sessionId, configId, value: model })
            : peer.request('session/set_model', { sessionId, modelId: model }));
        }
        const prompt = [{ type: 'text', text: agentPrompt(structuredInstructions, body) + [
          '\n回复必须为纯 JSON 对象（不要加多余解释），格式：{"content":"简短回复","actions":[...]}。',
          '可用 action 格式（参数直接平铺在 action 对象内，不要嵌套在 arguments 里）：',
          '- 查本地资源库：{"name":"search_library","query":"关键词(可选)","category":"texture"}',
          '- 实时画面打点：{"name":"annotate_live_viewport","pins":[{"objectName":"木柜","category":"hard","x":0.32,"y":0.48,"instruction":"材质描述(可选)","solidColor":"#E6DDD1(可选)","libraryItemId":"资源ID(可选)"}]}',
          '- 改提示词/出图：{"name":"set_prompt","prompt":"..."} 或 {"name":"render_image"}',
          '- 纯文字回答时 actions 为空数组 []。',
        ].join('\n') }];
        const acceptsImages = hello.agentCapabilities?.promptCapabilities?.image === true;
        for (const block of visual) {
          if (block.type === 'text') prompt.push(block);
          else if (acceptsImages) {
            const [, mimeType, data] = /^data:(image\/\w+);base64,(.*)$/.exec(block.image_url.url);
            prompt.push({ type: 'image', mimeType, data });
          }
        }
        if (!acceptsImages && visual.some(block => block.type === 'image_url')) {
          prompt.push({ type: 'text', text: '当前会话仅提供文字和项目参数，未提供图片。' });
        }
        prompt.push({ type: 'text', text: '对话和操作结果（JSON）\n' + JSON.stringify(messages) });
        let answer = '';
        peer.listen(sessionId, update => {
          if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
            answer = (answer + String(update.content.text ?? '')).slice(0, 80001);
          }
        });
        const result = await peer.request('session/prompt', { sessionId, prompt });
        if (result?.stopReason === 'cancelled') throw new Error('智能体已停止。');
        const reply = responseFromText(answer, attachments);
        if (readUsage && onUsage) {
          void readUsage(command, folder, AbortSignal.timeout(8000))
            .then(usage => { if (Array.isArray(usage) && usage.length) onUsage(usage); })
            .catch(() => {});
        }
        return reply;
      });
    } catch (error) {
      if (error.rpcCode === -32000) throw Object.assign(new Error(`请先登录 ${name}，再在 3SI 中重新检测。`), { status: 409 });
      throw error;
    }
  }

  return { status, completion };
}

module.exports = { acpAgentBridge };
