const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { createInterface } = require('node:readline');
const cacheVersion = 2;

async function cleanAbandonedImports(db) {
  for (const item of await fs.readdir(db.assetsDir, { withFileTypes: true })) {
    if (!item.isDirectory()) continue;
    const staged = /^\.skp-import-(\d+)-[\w-]{6}$/.exec(item.name);
    const published = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(item.name);
    if (!staged && !published) continue;
    const folder = path.join(db.assetsDir, item.name);
    const marker = path.join(folder, '.threesi-skp-pending');
    const owner = staged ? Number(staged[1]) : Number(await fs.readFile(marker, 'utf8').catch(() => ''));
    if (!Number.isSafeInteger(owner) || owner <= 0) continue;
    try { process.kill(owner, 0); continue; } catch (error) { if (error.code !== 'ESRCH') continue; }
    if (published && db.hasBundle(item.name)) await fs.rm(marker, { force: true });
    else await fs.rm(folder, { recursive: true, force: true, maxRetries: 4 });
  }
}

async function validateBundle(folder, signal) {
  const scene = JSON.parse(await fs.readFile(path.join(folder, 'scene.gltf'), 'utf8'));
  if (scene.asset?.version !== '2.0' || !scene.meshes?.length || !scene.buffers?.length || !scene.scenes?.[scene.scene]?.nodes?.length)
    throw new Error('模型缓存缺少可预览的几何。');
  for (const { uri, byteLength } of scene.buffers) {
    signal.throwIfAborted();
    if (!/^geometry-\d+\.bin$/.test(uri) || !Number.isSafeInteger(byteLength) || !byteLength ||
        (await fs.stat(path.join(folder, uri))).size !== byteLength) throw new Error('几何缓存校验失败。');
  }
  for (const { uri } of scene.images || []) {
    signal.throwIfAborted();
    if (!/^texture-\d+\.png$/.test(uri)) throw new Error('贴图缓存校验失败。');
    const image = await fs.open(path.join(folder, uri), 'r');
    try {
      const head = Buffer.alloc(24), end = Buffer.alloc(12);
      const { size } = await image.stat();
      if (size < 45) throw new Error('贴图缓存不完整。');
      await image.read(head, 0, head.length, 0);
      await image.read(end, 0, end.length, size - end.length);
      if (head.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || head.toString('ascii',12,16) !== 'IHDR' ||
          !head.readUInt32BE(16) || !head.readUInt32BE(20) || end.toString('ascii',4,8) !== 'IEND') throw new Error('贴图缓存校验失败。');
    } finally { await image.close(); }
  }
  for (const view of scene.bufferViews) {
    const size = scene.buffers[view.buffer]?.byteLength;
    if (!size || view.byteLength <= 0 || (view.byteOffset || 0) < 0 || (view.byteOffset || 0) + view.byteLength > size)
      throw new Error('几何分块索引无效。');
  }
  return scene.extras?.warnings || [];
}

async function validateModelEdges(folder, signal) {
  let data;
  try {
    data = await fs.readFile(path.join(folder, 'edges.gltf'), { encoding: 'utf8', signal });
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  const scene = JSON.parse(data);
  const size = scene.buffers?.[0]?.byteLength;
  if (scene.asset?.version !== '2.0' || !scene.scenes?.[scene.scene]?.nodes?.length || !scene.meshes?.length ||
      scene.buffers?.length !== 1 || scene.buffers[0].uri !== 'edges.bin' || !Number.isSafeInteger(size) || size <= 0 ||
      (await fs.stat(path.join(folder, 'edges.bin'))).size !== size) throw new Error('边线缓存校验失败。');
  return true;
}

async function convert(worker, file, stage, progress, signal) {
  await new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(worker, [file, stage, '--parent-pipe'], {
      cwd: stage, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, TEMP: stage, TMP: stage },
    });
    const cancel = () => child.kill();
    signal.addEventListener('abort', cancel, { once: true });
    let error = '';
    child.stderr.on('data', (chunk) => { error = (error + chunk).slice(-1200); });
    createInterface({ input: child.stdout }).on('line', (line) => { if (line.trim() === 'geometry') progress('geometry'); });
    child.once('error', (err) => { error = err.message; });
    child.once('close', (code) => {
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) reject(signal.reason);
      else if (code !== 0) reject(new Error('原生 SKP 读取失败。' + (error.trim() || '请检查文件和 SDK 运行库。')));
      else resolve();
    });
  });
}

async function importNativeSkp({ worker, db, user, file, initialWorkspace, parent, progress, signal }) {
  if (typeof file !== 'string' || !/^[a-z]:[\\/]/i.test(file) || /[<>:"|?*\x00-\x1f]/.test(file.slice(2)) || !/\.skp$/i.test(file))
    throw new Error('请选择本机保存的 .skp 文件。');
  const source = await fs.realpath(file).catch(() => { throw new Error('找不到 SKP 文件，请检查路径。'); });
  const before = await fs.stat(source);
  if (!before.isFile() || !before.size) throw new Error('SKP 文件为空或无法读取。');
  const id = 'su-' + createHash('sha256').update(path.win32.normalize(source).toLowerCase()).digest('hex');
  progress('reading');
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(source, { signal })) digest.update(chunk);
  const verifySource = async () => {
    const after = await fs.stat(source);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino)
      throw new Error('导入期间源模型发生了变化，请重新导入。');
  };
  const modelHash = digest.digest('hex');
  const previous = db.loadProject(user, id);
  const link = previous?.workspace?.sketchUpLink;
  if (previous?.modelAssetId && link?.nativeAssetId === previous.modelAssetId && link.modelHash === modelHash
      && link.cacheVersion === cacheVersion && typeof link.hasModelEdges === 'boolean') {
    const asset = db.loadAssetInfo(user, previous.modelAssetId);
    if (asset && await (async () => {
      const folder = path.dirname(asset.file_path);
      await validateBundle(folder, signal);
      return await validateModelEdges(folder, signal) === link.hasModelEdges;
    })().catch(() => false)) {
      await verifySource();
      signal.throwIfAborted();
      return { projectId: id, updated: true, cached: true, warnings: link.warnings || [] };
    }
  }
  signal.throwIfAborted();
  const store = db.importStore?.(id, path.parse(source).name, parent)?.db ?? db;
  let stage;
  try {
    if (store.assetsDir !== db.assetsDir) await cleanAbandonedImports(store);
    stage = await fs.mkdtemp(path.join(store.assetsDir, '.skp-import-' + process.pid + '-'));
    await fs.writeFile(path.join(stage, '.threesi-skp-pending'), String(process.pid));
    await convert(worker, source, stage, progress, signal);
    progress('saving');
    const warnings = await validateBundle(stage, signal);
    const hasModelEdges = await validateModelEdges(stage, signal);
    await verifySource();
    signal.throwIfAborted();
    const current = db.loadProject(user, id);
    const workspace = { ...(current?.workspace ?? initialWorkspace) };
    const needsRebind = Boolean(workspace.materialBindings?.length &&
      (workspace.sketchUpLink?.modelHash !== modelHash || workspace.sketchUpLink?.cacheVersion !== cacheVersion));
    if (needsRebind) workspace.materialBindings = [];
    if (workspace.sketchUpLink?.modelHash !== modelHash || workspace.sketchUpLink?.cacheVersion !== cacheVersion) {
      delete workspace.viewportEdits;
    }
    const syncedAt = new Date().toISOString();
    workspace.sketchUpLink = { modelHash, syncedAt, warnings, cacheVersion, hasModelEdges };
    db.saveProjectBundle(user, {
      ...current, id, kind: '3d', name: current?.name ?? path.parse(source).name, updatedAt: syncedAt, workspace,
    }, stage);
    return { projectId: id, updated: Boolean(current), needsRebind, warnings };
  } finally {
    try { if (stage) await fs.rm(stage, { recursive: true, force: true, maxRetries: 4 }); }
    finally { await db.abandonImport?.(id); }
  }
}
module.exports = { importNativeSkp, validateBundle, validateModelEdges, cleanAbandonedImports };

