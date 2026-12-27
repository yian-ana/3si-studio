const fs = require('node:fs/promises');
const path = require('node:path');
const { homedir } = require('node:os');
const { acpAgentBridge } = require('./acp-agent.cjs');

async function findCodeBuddy(env = process.env, home = homedir()) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const directories = [path.join(local, 'codebuddy', 'bin'), ...(env.Path || env.PATH || '').split(path.delimiter)
    .map(dir => dir.trim().replace(/^"(.*)"$/, '$1')), path.join(roaming, 'npm')]
    .filter(dir => path.isAbsolute(dir) && !dir.startsWith('\\\\'));
  for (const directory of new Set(directories)) {
    const executable = path.join(directory, 'codebuddy.exe');
    if ((await fs.stat(executable).catch(() => null))?.isFile()) return { executable };
    const folder = path.join(directory, 'node_modules', '@tencent-ai', 'codebuddy-code');
    try {
      const manifest = JSON.parse(await fs.readFile(path.join(folder, 'package.json'), 'utf8'));
      const entry = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.codebuddy;
      const script = path.resolve(folder, entry);
      if (manifest.name === '@tencent-ai/codebuddy-code' && script.startsWith(folder + path.sep) &&
          /\.(?:cjs|mjs|js)$/i.test(script) && (await fs.stat(script)).isFile()) return { executable: process.execPath, script };
    } catch { /* This directory does not contain a usable npm installation. */ }
  }
  return null;
}

function codeBuddyBridge(folder, { locate = findCodeBuddy, ...options } = {}) {
  return acpAgentBridge(folder, {
    name: 'CodeBuddy Code',
    async locate() {
      const command = await locate();
      return command && { ...command, env: { CODEBUDDY_CODE_DISABLE_BACKGROUND_TASKS: '1' } };
    },
    args: ['--acp', '--tools', '', '--no-session-persistence', '--setting-sources', 'project,local',
      '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}'],
    fullPowerArgs: ['--acp'],
    ...options,
  });
}

module.exports = { codeBuddyBridge, findCodeBuddy };
