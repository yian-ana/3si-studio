const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { schema, structuredInstructions, structuredInput, structuredOutput } = require('./structured-agent.cjs');
const { findClaudeExecutables } = require('./claude-installation.cjs');

function invoke(executable, args, cwd, signal, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, args, {
      cwd, signal, windowsHide: true, maxBuffer: 512 * 1024,
      env: { ...process.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    }, (error, stdout) => {
      if (signal.aborted) return reject(signal.reason);
      if (error && typeof error.code !== 'number') return reject(error);
      resolve({ code: error?.code ?? 0, stdout });
    });
    child.stdin.on('error', () => {}); // The executable may exit before it reads input.
    child.stdin.end(input);
  });
}

const windowMinutes = { five_hour: 300, seven_day: 10080 };

function readClaudeUsage(entries) {
  const windows = new Map();
  for (const { type, rate_limit_info: info } of entries) {
    if (type !== 'rate_limit_event' || !info) continue;
    for (const [name, minutes] of Object.entries(windowMinutes)) {
      const limit = info.unifiedWindows?.[name] ?? (info.rateLimitType === name ? info : null);
      if (!Number.isFinite(limit?.utilization) || limit.utilization < 0) continue;
      const resetsAt = Number.isSafeInteger(limit.resetsAt) && limit.resetsAt > 0 && limit.resetsAt < 253402300800
        ? limit.resetsAt * 1000 : null;
      windows.set(minutes, { minutes, usedPercent: Math.min(100, limit.utilization * 100), resetsAt });
    }
  }
  return windows;
}

function claudeBridge(folder, { locate = findClaudeExecutables, run = invoke, onStatus = () => {} } = {}) {
  let usageIdentity;
  let usage = new Map();

  async function inspect(signal) {
    const found = await locate();
    const candidates = Array.isArray(found) ? found : [found].filter(Boolean);
    if (!candidates.length) return { state: 'missing' };
    await fs.mkdir(folder, { recursive: true });
    let signedOut = false;
    for (const executable of candidates) {
      try {
        signal.throwIfAborted();
        const status = await run(executable, ['auth', 'status'], folder, signal);
        const account = JSON.parse(status.stdout);
        if (account?.loggedIn === false) signedOut = true;
        if (account?.loggedIn !== true || status.code !== 0) continue;
        const email = typeof account.email === 'string' ? account.email : null;
        const plan = typeof account.subscriptionType === 'string' ? account.subscriptionType : null;
        const identity = email || account.accountUuid
          ? JSON.stringify([email, account.accountUuid, account.orgId, account.authMethod, plan])
          : null;
        return { state: 'connected', executable, email, plan, identity };
      } catch {
        signal.throwIfAborted();
      }
    }
    return { state: signedOut ? 'signed-out' : 'unavailable' };
  }

  function statusFor(account, readings = []) {
    if (account.state !== 'connected') {
      usage.clear();
      usageIdentity = undefined;
      return { state: account.state };
    }
    if (!account.identity || usageIdentity !== account.identity) usage.clear();
    usageIdentity = account.identity;
    for (const [minutes, entry] of readings) usage.set(minutes, entry);
    const now = Date.now();
    return { state: account.state, email: account.email, plan: account.plan,
      usage: [...usage.values()].filter(item => item.resetsAt === null || item.resetsAt > now)
        .sort((left, right) => left.minutes - right.minutes) };
  }

  async function completion(body, signal) {
    const { input, attachments } = structuredInput(body);
    const account = await inspect(signal);
    if (account.state !== 'connected') {
      throw Object.assign(new Error('请在官方 Claude Code 登录，再到 3SI 设置重新检测。'), { status: 409 });
    }
    const sysPrompt = body?.locale === 'en'
      ? structuredInstructions + '\nAlways write the "content" reply and any pin labels/instructions in clear, natural English.' + (typeof body?.skillPrompt === 'string' && body.skillPrompt.trim() ? `\n\n${body.skillPrompt.trim()}` : '')
      : structuredInstructions + (typeof body?.skillPrompt === 'string' && body.skillPrompt.trim() ? `\n\n当前启用技能说明：\n${body.skillPrompt.trim()}` : '');
    const args = [
      '-p', '--safe-mode', '--no-chrome', '--no-session-persistence', '--tools', '',
      '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--disallowed-tools', 'mcp__*', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--system-prompt', sysPrompt,
      '--json-schema', JSON.stringify(schema),
    ];
    const result = await run(account.executable, args, folder, signal, input);
    let entries;
    try {
      entries = result.stdout.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
    } catch {
      throw new Error('Claude Code 返回了无法识别的回复。');
    }
    const response = entries.findLast(entry => entry?.type === 'result');
    onStatus(statusFor(account, readClaudeUsage(entries.filter(Boolean))));
    const message = 'Claude Code 未返回可用回复，请检查官方客户端版本、登录状态或账号额度。';
    if (result.code !== 0 || response?.is_error) throw new Error(message);
    return structuredOutput(response?.structured_output, attachments, message);
  }

  return {
    async status(signal) { return statusFor(await inspect(signal)); },
    clearUsage() { usage.clear(); usageIdentity = undefined; },
    completion,
  };
}

module.exports = { claudeBridge };
