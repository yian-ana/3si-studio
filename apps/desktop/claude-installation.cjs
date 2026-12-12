const fs = require('node:fs/promises');
const path = require('node:path');
const { homedir } = require('node:os');

async function subdirectories(folder) {
  return (await fs.readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
}

async function findClaudeExecutables(env = process.env, { home = homedir(), arch = process.arch } = {}) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const directories = [path.join(home, '.local', 'bin'), ...(env.Path || env.PATH || '').split(path.delimiter)
    .map(dir => dir.trim().replace(/^"(.*)"$/, '$1')), path.join(roaming, 'npm'), path.join(local, 'pnpm'),
    path.join(local, 'Microsoft', 'WinGet', 'Links')]
    .filter(dir => path.isAbsolute(dir) && !dir.startsWith('\\\\'));
  const packages = path.join(local, 'Packages');
  const appRoots = [
    path.join(roaming, 'Claude', 'claude-code'),
    ...(await subdirectories(packages)).filter(name => /^Claude_/i.test(name))
      .map(name => path.join(packages, name, 'LocalCache', 'Roaming', 'Claude', 'claude-code')),
  ];
  const appVersions = (await Promise.all(appRoots.map(async root => (await subdirectories(root))
    .filter(name => /^\d+(?:\.\d+)+$/.test(name)).map(version => ({ root, version }))))).flat()
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  const fromApps = (await Promise.all(appVersions.map(async ({ root, version }) => {
    const folder = path.join(root, version);
    const builds = (await subdirectories(folder)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    return [path.join(folder, 'claude.exe'), ...builds.map(build => path.join(folder, build, 'claude.exe'))];
  }))).flat();
  const platformPackage = `claude-code-win32-${arch}`;
  const candidates = new Set([...fromApps, ...directories.flatMap(dir => {
    const vendor = path.join(dir, 'node_modules', '@anthropic-ai');
    const cli = path.join(vendor, 'claude-code');
    return [path.join(dir, 'claude.exe'), path.join(cli, 'bin', 'claude.exe'),
      path.join(vendor, platformPackage, 'claude.exe'),
      path.join(cli, 'node_modules', '@anthropic-ai', platformPackage, 'claude.exe')];
  })]);
  const existing = await Promise.all([...candidates].map(async file => {
    const info = await fs.stat(file).catch(() => null);
    return info?.isFile() && info.size > 0 ? file : null;
  }));
  return existing.filter(Boolean);
}

module.exports = { findClaudeExecutables };
