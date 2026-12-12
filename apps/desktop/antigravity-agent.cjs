const fs = require('node:fs/promises');
const path = require('node:path');
const { acpAgentBridge } = require('./acp-agent.cjs');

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
}, ...options } = {}) {
  return acpAgentBridge(folder, {
    name: 'Google Antigravity', locate, args: ['acp', '--agent', '3si-studio', '--sandbox'],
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

module.exports = { antigravityBridge, findAntigravity, findAntigravityDesktop };

