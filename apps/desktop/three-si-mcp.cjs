#!/usr/bin/env node
/**
 * 3SI Studio Built-in Stdio MCP Server (zero external dependencies).
 * Bridges any MCP client (Antigravity, Codex, Claude Code, etc.) to the
 * running 3SI Studio desktop backend over localhost HTTP.
 */
'use strict';

const readline = require('node:readline');

const baseUrl = String(process.env.THREE_SI_MCP_URL || '').replace(/\/+$/, '');
const token = String(process.env.THREE_SI_MCP_TOKEN || '');
const sessionId = process.env.THREE_SI_MCP_SESSION;
const batchTool = {
  name: 'read_batch',
  description: '一次并行读取 2~4 个独立结果。多文件、多个行区间、同时查询项目与列表时必须优先使用本工具。每项直接填写 name 和参数，例如 {"name":"local_read","action":"read_file","path":"oak.txt","startLine":12,"endLine":12}。按请求顺序返回。',
  annotations: { readOnlyHint: true, destructiveHint: false },
  inputSchema: { type: 'object', additionalProperties: false, required: ['queries'], properties: {
    queries: { type: 'array', minItems: 2, maxItems: 4, items: {
      type: 'object', additionalProperties: false, required: ['name'], properties: {
        name: { type: 'string', enum: ['local_read','read_project','list_projects','search_library'] },
        action: { type: 'string', enum: ['read_file','list_dir'] }, path: { type: 'string' },
        startLine: { type: 'integer' }, endLine: { type: 'integer' }, limit: { type: 'integer' },
        offset: { type: 'integer' }, query: { type: 'string' }, category: { type: 'string' },
      },
    } },
  } },
};
function callTool(name, args) {
  return apiRequest('POST', '/api/mcp/call', { name, arguments: args, sessionId });
}

async function readBatch(queries) {
  const props = batchTool.inputSchema.properties.queries.items.properties;
  if (!Array.isArray(queries) || queries.length < 2 || queries.length > 4 || queries.some(q =>
    !q || !props.name.enum.includes(q.name) || Object.keys(q).some(k => !Object.hasOwn(props,k))
    || (q.name === 'local_read' && !props.action.enum.includes(q.action)))) {
    throw new Error('read_batch 只允许 2~4 项独立只读查询。');
  }
  const results = await Promise.allSettled(queries.map(({ name, ...args }) => callTool(name, args)));
  return { result: results.map(r => r.status === 'fulfilled' ? r.value.result : { ok: false, error: r.reason.message }),
    failed: results.some(r => r.status === 'rejected') };
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function apiRequest(method, pathname, body) {
  if (!baseUrl) throw new Error('THREE_SI_MCP_URL 未配置，请从 3SI Studio 启动。');
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-3si-desktop': token } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `3SI Studio 请求失败 (${res.status})`);
  return data;
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: '3si-studio', version: '1.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized') {
    return;
  }
  if (method === 'ping') {
    return send({ jsonrpc: '2.0', id, result: {} });
  }
  if (method === 'tools/list') {
    try {
      const data = await apiRequest('GET', '/api/mcp/tools');
      const tools = Array.isArray(data.tools) ? data.tools : [];
      tools.unshift(batchTool);
      return send({ jsonrpc: '2.0', id, result: { tools } });
    } catch (err) {
      return send({ jsonrpc: '2.0', id, error: { code: -32603, message: err.message } });
    }
  }
  if (method === 'tools/call') {
    const name = String(params?.name || '').trim();
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    try {
      const data = name === 'read_batch' ? await readBatch(args.queries) : await callTool(name, args);
      const content = [];
      if (data.imageDataUrl && /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i.test(data.imageDataUrl)) {
        const [, mimeType, b64] = /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(data.imageDataUrl);
        content.push({ type: 'image', mimeType, data: b64 });
      }
      const textPayload = data.result !== undefined ? data.result : data;
      content.push({
        type: 'text',
        text: typeof textPayload === 'string' ? textPayload : JSON.stringify(textPayload, null, 2),
      });
      return send({ jsonrpc: '2.0', id, result: { content, isError: Boolean(data.failed) } });
    } catch (err) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: String(err?.message || err) }],
          isError: true,
        },
      });
    }
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try { msg = JSON.parse(trimmed); } catch { return; }
  void handleRequest(msg);
});
process.stdin.resume();
