const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { acpAgentBridge } = require('./acp-agent.cjs');

const WINDOW_MINUTES = { '5h': 300, weekly: 10080 };

function normalizeGroupLabel(name) {
  const text = String(name || '').trim();
  if (/^gemini\b/i.test(text)) return 'Gemini';
  if (/claude/i.test(text) && /gpt/i.test(text)) return 'Claude / GPT';
  return text || undefined;
}

function parseAntigravityUsage(raw) {
  let parsed;
  try { parsed = JSON.parse(String(raw || '').trim()); } catch { return []; }
  const groups = parsed?.command?.data?.groups;
  if (!Array.isArray(groups)) return [];
  const windows = [];
  for (const group of groups) {
    const groupLabel = normalizeGroupLabel(group?.name);
    const buckets = Array.isArray(group?.buckets) ? group.buckets : [];
    const groupItems = [];
    for (const bucket of buckets) {
      const remaining = Number(bucket?.remaining_fraction);
      if (!Number.isFinite(remaining) || remaining < 0 || remaining > 1) continue;
      const minutes = WINDOW_MINUTES[bucket?.window] ?? (bucket?.window === 'daily' ? 1440 : 0);
      if (!minutes) continue;
      const parsedReset = bucket?.reset_time ? Date.parse(bucket.reset_time) : NaN;
      const resetsAt = Number.isFinite(parsedReset) && parsedReset > 0 ? parsedReset : null;
      groupItems.push({
        group: groupLabel,
        minutes,
        usedPercent: Math.max(0, Math.min(100, (1 - remaining) * 100)),
        resetsAt,
      });
    }
    groupItems.sort((a, b) => a.minutes - b.minutes);
    windows.push(...groupItems);
  }
  return windows;
}

function readAntigravityUsage(command, cwd, signal) {
  return new Promise((resolve) => {
    if (!command?.executable || signal?.aborted) return resolve([]);
    let settled = false;
    const finish = (items) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(items);
    };
    let child;
    try {
      child = spawn(command.executable, [...(command.script ? [command.script] : []), 'usage', '--json'], {
        cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...command.env, ...(command.script ? { ELECTRON_RUN_AS_NODE: '1' } : {}) },
      });
    } catch {
      return resolve([]);
    }
    let stdout = '';
    const onAbort = () => { try { child.kill(); } catch {} finish([]); };
    const timer = setTimeout(onAbort, 8000);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 262144) stdout += String(chunk);
    });
    child.stderr.resume();
    child.on('error', () => finish([]));
    child.on('close', (code) => finish(code === 0 ? parseAntigravityUsage(stdout) : []));
  });
}

async function findAntigravity(env = process.env) {
  const paths = (env.Path || env.PATH || '').split(path.delimiter).map(dir => dir.trim().replace(/^"(.*)"$/, '$1'));
  if (env.LOCALAPPDATA) paths.unshift(path.join(env.LOCALAPPDATA, 'agy', 'bin'));
  for (const dir of new Set(paths)) {
    if (!path.isAbsolute(dir) || dir.startsWith('\\\\')) continue;
    const file = path.join(dir, 'agy.exe');
    const info = await fs.stat(file).catch(() => null);
    if (info?.isFile() && info.size > 0) return file;
  }
  return null;
}

async function findAntigravityDesktop(env = process.env) {
  const local = env.LOCALAPPDATA;
  const roots = [local && path.join(local, 'Programs'), local, env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean);
  for (const root of new Set(roots)) {
    for (const name of ['Antigravity', 'Antigravity IDE', 'Google Antigravity', path.join('Google', 'Antigravity')]) {
      for (const binary of ['Antigravity.exe', 'antigravity-ide.exe']) {
        const info = await fs.stat(path.join(root, name, binary)).catch(() => null);
        if (info?.isFile() && info.size > 0) return true;
      }
    }
  }
  return false;
}

function antigravityBridge(folder, { locate = async () => {
  const executable = await findAntigravity();
  return executable && { executable };
}, readUsage = readAntigravityUsage, ...options } = {}) {
  return acpAgentBridge(folder, {
    name: 'Google Antigravity', locate, readUsage,
    args: ['acp', '--agent', '3si-studio', '--sandbox'],
    fullPowerArgs: ['acp'],
    async prepare(cwd) {
      const agents = path.join(cwd, '.agents', 'agents');
      await fs.mkdir(agents, { recursive: true });
      await fs.writeFile(path.join(agents, '3si-studio.md'), [
        '---', 'name: 3si-studio', 'description: 3SI Studio design assistant', 'tools: []', 'mainAgent: true',
        'subagent: false', 'commandExecutionPolicy: "off"', 'mcpServers: []', 'skills: []', 'plugins: []', '---',
        'Assist with design using only the context supplied by 3SI.',
      ].join('\n'));
    },
    ...options,
  });
}

module.exports = { antigravityBridge, findAntigravity, findAntigravityDesktop, parseAntigravityUsage, readAntigravityUsage };

