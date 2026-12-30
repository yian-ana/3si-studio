const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const valid = s => typeof s === 'string' && !s.includes('\0');
const limit = 12 * 1024 * 1024;

function parseConfig(text) {
  if (!valid(text) || text.length > 65536) throw Error('请提供 64 KB 以内的 MCP 配置。');
  let data;
  try { data = JSON.parse(text); } catch { throw Error('配置不是有效的 JSON，请检查引号和路径中的反斜杠。'); }
  if (object(data?.mcpServers)) {
    const servers = Object.values(data.mcpServers);
    if (servers.length !== 1) throw Error('每次请添加一个 MCP 服务。');
    data = servers[0];
  }
  if (!object(data) || data.url || (data.type && data.type !== 'stdio')) throw Error('目前支持本机 STDIO 服务。');
  const { command, args = [], env = {} } = data;
  if (!valid(command) || !/^[A-Za-z]:[\\/][^\r\n"]+\.exe$/i.test(command) ||
    /^(cmd|powershell|pwsh|wscript|cscript|mshta)\.exe$/i.test(path.win32.basename(command))) {
    throw Error('command 请填写可信的本机程序完整路径（.exe），不要填写终端命令。');
  }
  if (!Array.isArray(args) || !args.every(valid)) throw Error('args 必须是字符串数组。');
  if (!object(env) || Object.entries(env).some(([k, v]) => !/^[a-z_][a-z_0-9]*$/i.test(k) || !valid(v)
    || /^(NODE_OPTIONS|ELECTRON_.*|THREE_SI_.*|__proto__)$/i.test(k))) throw Error('请检查 env 环境变量名和值。');
  return { command, args, env };
}

function childEnv() {
  // Keep application credentials out of both third-party processes.
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(Path|SystemRoot|WINDIR|PATHEXT|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMDATA|ProgramFiles|ProgramFiles\(x86\)|HOMEDRIVE|HOMEPATH)$/i.test(key)));
}

function openStdio(config, onClose, launch = spawn) {
  const env = childEnv();
  const child = launch(config.command, config.args, {
    env: { ...env, ...config.env }, cwd: path.win32.dirname(config.command),
    stdio: ['pipe', 'pipe', 'ignore'], shell: false, windowsHide: true,
  });
  let closed = false, input = '', seq = 0;
  const pending = new Map();
  const tools = new Map();
  function close(reason = 'MCP 已断开。') {
    if (closed) return;
    closed = true;
    for (const entry of pending.values()) entry.finish(new Error(reason));
    child.stdin.destroy();
    child.stdout.destroy();
    if (child.exitCode === null && !child.killed) child.kill();
    onClose();
  }
  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }
  function request(method, params, timeout = 12000) {
    if (closed) return Promise.reject(Error('MCP 已断开。'));
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => close('MCP 响应超时，连接已关闭。请先核对操作结果。'), timeout);
      const finish = (error, value) => {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error); else resolve(value);
      };
      pending.set(id, { finish });
      try { send({ id, method, params }); } catch { close('无法向 MCP 发送请求。'); }
    });
  }
  child.once('error', () => close('无法启动 MCP，请确认程序路径和安装状态。'));
  child.once('exit', () => close('MCP 程序已退出，请检查启动参数。'));
  child.stdin.on('error', () => close());
  child.stdout.on('error', () => close());
  child.stdout.on('end', () => close('MCP 已停止输出，请检查启动参数。'));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    if (closed) return;
    input += chunk;
    if (input.length > limit) return close('MCP 回复过大，已断开。');
    let end;
    while (!closed && (end = input.indexOf('\n')) >= 0) {
      const line = input.slice(0, end).trim();
      input = input.slice(end + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { return close('MCP 输出不是有效的 JSON-RPC 消息。'); }
      if (msg?.jsonrpc !== '2.0') return close('MCP 消息格式错误。');
      if (msg.method) {
        if (msg.id !== undefined) send(msg.method === 'ping' ? { id: msg.id, result: {} }
          : { id: msg.id, error: { code: -32601, message: 'Unsupported client method' } });
        continue;
      }
      pending.get(msg.id)?.finish(msg.error ? Error('MCP 请求失败，错误码 ' + Number(msg.error.code)) : null, msg.result);
    }
  });
  return {
    close, tools,
    async init() {
      const info = await request('initialize', { protocolVersion: versions[0], capabilities: {},
        clientInfo: { name: '3si-studio', version: '1.0' } });
      if (!versions.includes(info?.protocolVersion) || !object(info.capabilities?.tools)) throw Error('服务不支持兼容的 MCP 工具协议。');
      send({ method: 'notifications/initialized' });
      let cursor;
      for (let page = 0; page < 24; page++) {
        const result = await request('tools/list', cursor ? { cursor } : {});
        if (!Array.isArray(result?.tools)) throw Error('无法读取 MCP 工具列表。');
        for (const tool of result.tools) {
          if (typeof tool?.name !== 'string' || !/^[\w.-]{1,128}$/.test(tool.name) || !object(tool.inputSchema)) continue;
          tools.set(tool.name, { name: tool.name, description: String(tool.description || '').slice(0, 600), inputSchema: tool.inputSchema });
        }
        cursor = result.nextCursor;
        if (!cursor) break;
        if (!valid(cursor) || page === 23) throw Error('MCP 工具列表分页异常。');
      }
      if (!tools.size) throw Error('该服务没有提供可用工具。');
    },
    async call(name, args, timeout = 120000) {
      if (!tools.has(name) || !object(args)) throw Error('无效的 MCP 工具或参数。');
      const result = await request('tools/call', { name, arguments: args }, timeout);
      if (!Array.isArray(result?.content) || result.isError) throw Error('第三方工具执行失败，请核对结果后再操作。');
      const text = result.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
      return { text: (text || JSON.stringify(result.structuredContent ?? null)).slice(0, 32000),
        omittedMedia: result.content.some(c => c.type !== 'text') };
    },
  };
}

function createConnectors({ read, write, protect, unprotect, confirm, changed, launch, startUltra, choose }) {
  const active = new Map();
  let disposed = false;
  const idsInUse = new Set();
  const list = () => read().map(({ id, name }) => {
    const entry = active.get(id);
    return { id, name, connected: !!entry?.ready, count: entry?.ready ? entry.client.tools.size : 0 };
  });
  async function manage(operation, { id, name, config } = {}) {
    const saved = read().find(item => item.id === id);
    if (operation === 'list') return list();
    if (operation === 'disconnect') {
      const entry = active.get(id);
      if (entry) {
        entry.ready = false;
        try { await entry.host?.stop?.(); }
        finally { await entry.close(); }
      }
      return list();
    }
    if (operation === 'save') {
      if (!id) id = randomUUID();
      else if (!saved && id !== 'max-ultra') throw Error('未知的连接配置。');
      name = id === 'max-ultra' ? 'Max Ultra MCP' : String(name || '').trim();
      if (!name || name.length > 48 || /[\x00-\x1f]/.test(name)) throw Error('请输入 1 至 48 个字符的名称。');
    } else if (!saved) throw Error('请先配置 MCP。');
    if (idsInUse.has(id)) throw Error('该连接正在处理中。');
    idsInUse.add(id);
    try {
      if (operation === 'save' || operation === 'remove') {
        if (active.has(id)) throw Error('请先断开连接。');
        const secret = operation === 'save' ? await protect(JSON.stringify(parseConfig(config))) : null;
        const items = read().filter(item => item.id !== id);
        if (secret) {
          if (items.some(item => item.name === name) || (id !== 'max-ultra' && name === 'Max Ultra MCP')) throw Error('工具名称重复。');
          items.push({ id, name, secret });
        }
        await write(items);
      } else if (operation === 'connect') {
        if (active.has(id)) throw Error('服务已启动。');
        if (disposed) throw Error('3SI 正在退出。');
        const ctrl = new AbortController();
        const entry = {
          ready: false,
          close() {
            if (active.get(id) !== entry) return entry.closed;
            active.delete(id);
            ctrl.abort();
            entry.client?.close();
            entry.closed = entry.host?.close();
            changed();
            return entry.closed;
          },
        };
        active.set(id, entry);
        try {
          const cfg = parseConfig(await unprotect(saved.secret));
          ctrl.signal.throwIfAborted();
          if (!await confirm('connect', saved.name, cfg)) throw Error('已取消连接。');
          ctrl.signal.throwIfAborted();
          if (id === 'max-ultra' && startUltra) {
            entry.host = await startUltra(cfg, {choose, signal:ctrl.signal, onExit:entry.close, env:childEnv()});
            ctrl.signal.throwIfAborted();
          }
          entry.client = openStdio(entry.host?.config || cfg, entry.close, launch);
          await entry.client.init();
          if (id === 'max-ultra' && !entry.client.tools.has('max_list_instances')) throw Error('没有检测到 Max Ultra MCP 的实例查询工具。');
          if (entry.host) entry.instance = await entry.host.bind(entry.client);
          ctrl.signal.throwIfAborted();
          entry.ready = true;
        } catch (e) { await entry.close(); throw e; }
      } else throw Error('未知的 MCP 操作。');
      changed();
      return list();
    } finally { idsInUse.delete(id); }
  }

  async function execute({ action, server, tool, params = {} }, signal) {
    signal?.throwIfAborted();
    if (action === 'list' && !server) return list().filter(s => s.connected);
    const entry = active.get(server);
    const details = read().find(s => s.id === server);
    if (!entry?.ready || !details) throw Error('请先在「MCP 工具」中连接服务。');
    const tools = entry.client.tools;
    if (action === 'list') {
      if (!tool) return [...tools.keys()];
      if (!tools.has(tool)) throw Error('未找到这个工具。');
      return tools.get(tool);
    }
    if (action !== 'call' || !tools.has(tool) || !object(params)) throw Error('无效的 MCP 操作。');
    if (server === 'max-ultra' && tool === 'max_capture_viewport') throw Error('请在 Max 内点击「同步当前视口」。');
    if (entry.instance) {
      if (params.instance_id !== undefined && params.instance_id !== entry.instance) throw Error('只允许操作本次开启的 Max 实例。');
      if (tools.get(tool).inputSchema.properties?.instance_id) params = {...params, instance_id:entry.instance};
    }
    if (!await confirm('call', details.name, { tool, params })) throw Error('用户已拒绝 MCP 操作。');
    signal?.throwIfAborted();
    if (!entry.ready || entry !== active.get(server)) throw Error('连接已经更换。');
    const cancel = () => entry.client.close();
    signal?.addEventListener('abort', cancel, { once: true });
    try { return await entry.client.call(tool, params); }
    finally { signal?.removeEventListener('abort', cancel); }
  }
  function disconnectAll() {
    for (const entry of active.values()) entry.close();
  }
  return { manage, execute, disconnectAll, close() { disposed = true; disconnectAll(); } };
}

module.exports = { createConnectors, parseConfig };
