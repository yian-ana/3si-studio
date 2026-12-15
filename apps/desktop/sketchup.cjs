const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const ticketPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sketchUpCacheLimitMiB = 1024;
const maxCacheLimitMiB = 1024;
// Native SU 2025 GLB export can exhaust memory well before writing the output file.
const maxPathSourceSize = 500 * 1024 * 1024;

function localModelPath(value) {
  return typeof value === 'string' && value.length <= 4096 && /^[a-z]:[\\/]/i.test(value)
    && /\.skp$/i.test(value) && !/[<>:"|?*\x00-\x1f]/.test(value.slice(2));
}

function sourceIdentity(source) {
  return path.win32.normalize(source).toLowerCase();
}

function providerLabel(provider) {
  if (provider === '3ds-max') return '3ds Max';
  if (provider === 'blender') return 'Blender';
  return 'SketchUp';
}

function providerExt(provider) {
  if (provider === '3ds-max') return '.max';
  if (provider === 'blender') return '.blend';
  return '.skp';
}

function providerPrefix(provider) {
  if (provider === '3ds-max') return 'max-';
  if (provider === 'blender') return 'bl-';
  return 'su-';
}

async function modelTicket(manifest, model, provider = 'sketchup') {
  const isExternalDcc = provider === '3ds-max' || provider === 'blender';
  const label = providerLabel(provider);
  const limitMiB = isExternalDcc ? maxCacheLimitMiB : sketchUpCacheLimitMiB;
  const [manifestStat, modelStat] = await Promise.all([fs.lstat(manifest), fs.lstat(model)]);
  if (!manifestStat.isFile() || manifestStat.size > 16000 || !modelStat.isFile() || modelStat.size < 20 || modelStat.size > limitMiB * 1024 * 1024) {
    throw new Error(`${label} 场景缓存无效或超过 ${limitMiB} MiB（超大场景建议改用「同步当前视口」免导出实时联动）。`);
  }
  const item = JSON.parse(await fs.readFile(manifest, 'utf8'));
  if (item.version !== 1 || typeof item.source !== 'string' || !path.win32.isAbsolute(item.source)
    || path.win32.extname(item.source).toLowerCase() !== providerExt(provider)
    || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 260) {
    throw new Error(`${label} 场景信息无效。`);
  }
  const sourceKey = createHash('sha256').update(sourceIdentity(item.source)).digest('hex');
  return { source: item.source, projectId: providerPrefix(provider) + sourceKey, name: item.name.trim(), model, manifest, size: modelStat.size,
    ...(isExternalDcc ? { provider } : {}) };
}

async function readModel(ticket) {
  const bytes = await fs.readFile(ticket.model);
  if (bytes.length !== ticket.size || bytes.toString('ascii', 0, 4) !== 'glTF'
    || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error(`${providerLabel(ticket.provider)} 导出的场景缓存损坏，请重试。`);
  }
  return { ...ticket, bytes };
}

function sketchUpTicket(args) {
  const argument = args.find((item) => item.startsWith('--threesi-sketchup='));
  const id = argument?.slice('--threesi-sketchup='.length);
  return id && ticketPattern.test(id) ? id : null;
}

function createSketchUpInbox(folder, provider = 'sketchup') {
  const tickets = new Map();
  const isExternalDcc = provider === '3ds-max' || provider === 'blender';
  const label = providerLabel(provider);

  async function load(id) {
    if (!ticketPattern.test(id)) throw new Error(`${label} 同步编号无效。`);
    return { id, ...await modelTicket(path.join(folder, id + '.json'), path.join(folder, id + '.glb'), provider) };
  }

  function add(id) {
    if (id && !tickets.has(id)) tickets.set(id, load(id).catch((error) => ({ id, error: error.code === 'ENOENT'
      ? `未找到 ${label} 同步文件，请重新发送。` : error.message })));
  }

  return {
    add,
    async next() {
      if (isExternalDcc && !tickets.size) {
        const entries = await fs.readdir(folder, { withFileTypes: true }).catch((error) => {
          if (error.code === 'ENOENT') return [];
          throw error;
        });
        const manifest = entries.find((entry) => entry.isFile() && entry.name.endsWith('.json') && ticketPattern.test(entry.name.slice(0, -5)));
        if (manifest) add(manifest.name.slice(0, -5));
      }
      const pending = tickets.values().next().value;
      if (!pending) return null;
      const { id, error } = await pending;
      return { id, error, ...(isExternalDcc ? { provider } : {}) };
    },
    async read(id) {
      const ticket = await tickets.get(id);
      if (!ticket || ticket.error) throw new Error(`没有找到这次 ${label} 同步任务。`);
      return readModel(ticket);
    },
    async finish(id, imported = false) {
      const ticket = await tickets.get(id);
      tickets.delete(id);
      if (imported && ticket && !ticket.error) {
        const exportedFiles = [ticket.manifest, ticket.model];
        if (isExternalDcc) exportedFiles.push(ticket.model + '.log');
        await Promise.allSettled(exportedFiles.map((file) => fs.unlink(file)));
      } else if (isExternalDcc && ticket) {
        await fs.rename(path.join(folder, id + '.json'), path.join(folder, id + '.failed')).catch(() => {});
      }
    },
  };
}

function createSketchUpPathRunner({ folder, getExecutable, launch = spawn, timeoutMs = 240000, pollMs = 300 }) {
  return async (file, progress, signal) => {
    if (!localModelPath(file)) throw new Error('请输入一个本机 .skp 文件的完整路径。');
    const source = await fs.realpath(path.win32.normalize(file)).catch(() => null);
    const info = localModelPath(source) ? await fs.stat(source).catch(() => null) : null;
    if (!info?.isFile()) {
      throw new Error('找不到这份 SKP 文件。请检查文件夹路径、文件名和访问权限。');
    }
    if (info.size > maxPathSourceSize) {
      throw new Error('这份 SKP 超过 500 MiB，SketchUp 导出可能耗尽内存。请使用较小的模型副本后重试。');
    }
    const executable = await getExecutable();
    if (!executable) throw new Error('找不到 SketchUp 2025。请在「设置 → 3SI Agent」中选择 SketchUp 安装程序。');
    signal.throwIfAborted();
    await fs.mkdir(folder, { recursive: true });
    const job = await fs.mkdtemp(path.join(folder, 'path-'));
    const request = path.join(job, 'request.json');
    const status = path.join(job, 'exporting');
    const failure = path.join(job, 'error.json');
    const manifest = path.join(job, 'result.json');
    const model = path.join(job, 'scene.glb');
    const expiresAt = Date.now() + timeoutMs;
    let startedExport = false;
    let exited = false;
    let launchFailed = false;
    const exists = (filename) => fs.access(filename).then(() => true, () => false);
    try {
      await fs.writeFile(request, JSON.stringify({ version: 1, source, expiresAt }), { flag: 'wx' });
      signal.throwIfAborted();
      progress('opening');
      const child = launch(executable, [source], {
        cwd: path.dirname(executable), shell: false, stdio: 'ignore',
        env: { ...process.env, THREE_SI_SKETCHUP_IMPORT_JOB: job },
      });
      child.once('error', () => { launchFailed = true; });
      child.once('exit', () => { exited = true; });
      child.unref();
      while (Date.now() < expiresAt) {
        signal.throwIfAborted();
        if (!startedExport && await exists(status)) {
          startedExport = true;
          progress('exporting');
        }
        if (await exists(manifest)) {
          const ticket = await modelTicket(manifest, model);
          if (sourceIdentity(ticket.source) !== sourceIdentity(source)) throw new Error('SketchUp 打开的模型与指定文件不符。');
          return await readModel(ticket);
        }
        if (await exists(failure)) {
          const { code } = JSON.parse(await fs.readFile(failure, 'utf8'));
          if (code === 'version') throw new Error('请选择 SketchUp 2025 的安装程序。');
          if (code === 'model') throw new Error('SketchUp 没有打开指定的 SKP。请检查文件能否在 SketchUp 2025 中正常打开。');
          throw new Error('SketchUp 未能导出模型。请检查模型与贴图后重试。');
        }
        if (launchFailed) throw new Error('无法启动 SketchUp 2025。请在助手设置中重新选择安装程序。');
        if (exited) throw new Error('SketchUp 在完成导入前已退出。请检查 SketchUp 和新版连接插件。');
        await delay(pollMs, undefined, { signal });
      }
      throw new Error(startedExport ? 'SketchUp 导出超时，请重试。' : 'SketchUp 插件没有响应。请确认已启用新版连接插件，且 SketchUp 没有停在弹窗上。');
    } finally {
      // Removing the request revokes the lease. Late exports are never queued as manual imports.
      await fs.unlink(request).catch(() => {});
      await Promise.allSettled([status, failure, failure + '.pending', manifest, manifest + '.pending', model].map((file) => fs.unlink(file)));
      await fs.rmdir(job).catch(() => {});
    }
  };
}

module.exports = { createSketchUpInbox, createSketchUpPathRunner, sketchUpTicket };
