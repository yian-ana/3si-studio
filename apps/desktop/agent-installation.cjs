const fs = require('node:fs/promises');
const path = require('node:path');
const { findCodexExecutable } = require('./codex-installation.cjs');
const { findClaudeExecutables } = require('./claude-installation.cjs');
const { findCodeBuddy } = require('./codebuddy-agent.cjs');
const { findAntigravity } = require('./antigravity-agent.cjs');

const localAgents = {
  codex: {
    binary: 'codex.exe', install: 'irm https://chatgpt.com/codex/install.ps1 | iex', login: ['login'],
    async locate() {
      const executable = await findCodexExecutable();
      return executable && { executable };
    },
  },
  claude: {
    binary: 'claude.exe', install: 'irm https://claude.ai/install.ps1 | iex', login: ['auth', 'login'],
    async locate() {
      const [executable] = await findClaudeExecutables();
      return executable && { executable };
    },
  },
  codebuddy: { binary: 'codebuddy.exe', install: 'irm https://www.codebuddy.cn/cli/install.ps1 | iex', login: [], locate: findCodeBuddy },
  antigravity: {
    binary: 'agy.exe', install: 'irm https://antigravity.google/cli/install.ps1 | iex', login: ['acp', '--login'],
    async locate() {
      const executable = await findAntigravity();
      return executable && { executable };
    },
  },
};

async function manualAgentExecutable(provider, selected) {
  const definition = localAgents[provider];
  if (!definition || typeof selected !== 'string' || selected.length > 1024 ||
    !path.isAbsolute(selected) || selected.startsWith('\\\\') || path.basename(selected).toLowerCase() !== definition.binary) return null;
  const executable = await fs.realpath(selected).catch(() => null);
  if (!executable || executable.length > 1024 || executable.startsWith('\\\\') ||
    path.basename(executable).toLowerCase() !== definition.binary) return null;
  const info = await fs.stat(executable).catch(() => null);
  return info?.isFile() && info.size > 0 ? executable : null;
}

function agentTerminalScript(script) {
  return ['@echo off', 'setlocal', '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NoExit -EncodedCommand ' +
    Buffer.from(script, 'utf16le').toString('base64'), ''].join('\r\n');
}

function agentLoginScript(command, args) {
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  return agentTerminalScript([
    command.script ? "$env:ELECTRON_RUN_AS_NODE = '1'" : '',
    '& ' + [command.executable, ...(command.script ? [command.script] : []), ...args].map(quote).join(' '),
  ].join('\r\n'));
}

async function runAgentInstaller(id, profile, openPath) {
  if (typeof id !== 'string' || !Object.hasOwn(localAgents, id)) throw new Error('此智能体没有本机组件。');
  const folder = path.join(profile, 'agent-install');
  await fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, id + '.cmd');
  await fs.writeFile(file, agentTerminalScript(localAgents[id].install), 'ascii');
  const error = await openPath(file);
  if (error) throw new Error('无法打开安装终端，请稍后重试。');
}

module.exports = { localAgents, manualAgentExecutable, agentLoginScript, runAgentInstaller };
