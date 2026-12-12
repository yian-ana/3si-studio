const { readdir, stat } = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');

async function fileInfo(file) {
  return stat(file).catch(() => null);
}

async function hasExecutable(file) {
  const info = await fileInfo(file);
  return info?.isFile() && info.size > 0;
}

async function findCodexExecutable(env = process.env, { home = homedir(), arch = process.arch } = {}) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const codexBin = path.join(local, 'OpenAI', 'Codex', 'bin');
  const builds = await readdir(codexBin, { withFileTypes: true }).catch(() => []);
  const appCopies = await Promise.all(builds.filter(item => item.isDirectory()).map(async item => {
    const file = path.join(codexBin, item.name, 'codex.exe');
    return { file, info: await fileInfo(file) };
  }));
  const nativeCandidates = [
    ...appCopies.filter(item => item.info?.isFile() && item.info.size > 0)
      .sort((left, right) => right.info.mtimeMs - left.info.mtimeMs).map(item => item.file),
    path.join(codexBin, 'codex.exe'),
    path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
  ];
  for (const file of nativeCandidates) if (await hasExecutable(file)) return file;

  const directories = new Set([
    ...(env.Path || env.PATH || '').split(path.delimiter).map(part => part.trim().replace(/^"(.*)"$/, '$1')),
    path.join(roaming, 'npm'),
    path.join(local, 'pnpm'),
    path.join(local, 'Microsoft', 'WinGet', 'Links'),
    path.join(home, '.local', 'bin'),
  ].filter(directory => path.isAbsolute(directory)));
  const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  const platformPackage = `codex-win32-${arch}`;
  for (const directory of directories) {
    const direct = path.join(directory, 'codex.exe');
    if (await hasExecutable(direct)) return direct;
    const packages = path.join(directory, 'node_modules', '@openai');
    for (const npmPackage of [
      path.join(packages, 'codex', 'node_modules', '@openai', platformPackage),
      path.join(packages, platformPackage),
      path.join(packages, 'codex'),
    ]) {
      for (const bin of ['bin', 'codex']) {
        const file = path.join(npmPackage, 'vendor', triple, bin, 'codex.exe');
        if (await hasExecutable(file)) return file;
      }
    }
  }
  return null;
}

module.exports = { findCodexExecutable };
