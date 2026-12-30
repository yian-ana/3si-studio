const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { createProjectStore: createAppDatabase } = require('../../server/project-store');
const { validateBundle, validateModelEdges } = require('./native-skp.cjs');

const projectFile = '项目.3si';
const projectIdFormat = /^[\w-]{1,128}$/;
const directoryKey = folder => process.platform === 'win32' ? folder.toLowerCase() : folder;

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

function isFile(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

function isWithin(folder, file) {
  const relative = path.relative(folder, file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function makeFolder(parent, name) {
  const root = fs.realpathSync(parent);
  for (let dir = root; ; dir = path.dirname(dir)) {
    if (isFile(path.join(dir, projectFile))) throw error(400, '请选择 3SI 项目文件夹以外的保存位置。');
    if (dir === path.dirname(dir)) break;
  }
  const clean = String(name || '项目').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60).replace(/[. ]+$/, '') || '项目';
  return fs.mkdtempSync(path.join(root, clean + '-'));
}

// 项目库所在的文件夹。早期版本叫 "Yian-3D"，资源用绝对路径记录；
// 首次运行新版时整体改名为 "project-library"，并改写数据库里的资源路径。迁移失败则继续使用旧文件夹。
// 注意：同一存储位置下的 "library" 是通用资源库，不能用作项目库的名字。
function libraryRoot(folder) {
  const current = path.join(folder, 'project-library');
  const previous = path.join(folder, 'Yian-3D');
  if (fs.existsSync(current) || !fs.existsSync(previous)) return current;
  try { fs.renameSync(previous, current); } catch { return previous; }
  let store;
  try {
    store = createAppDatabase(current);
    store.relocateAssetPaths(path.join(previous, 'data', 'assets'), path.join(current, 'data', 'assets'));
    store.close();
    return current;
  } catch {
    try { store?.close(); } catch {}
    try { fs.renameSync(current, previous); return previous; } catch { return current; }
  }
}

function openProjectLibrary(folder, getDefaultParent) {
  const legacy = createAppDatabase(libraryRoot(folder));
  const user = legacy.ensureAdmin('desktop', randomBytes(32).toString('hex'));
  const storage = legacy.desktopLocations();
  const index = new Map(storage.list().map(entry => [entry.id, { folder: entry.folder, summary: JSON.parse(entry.summary) }]));
  const handles = new Map();
  const drafts = new Map();
  const opening = new Set();
  const assetOwners = new Map();
  const parents = new Map();

  const markerPath = dir => path.join(dir, projectFile);
  const databasePath = dir => path.join(dir, 'data', 'app.db');

  function available(dir) {
    try { return isFile(markerPath(dir)) && isFile(databasePath(dir)); }
    catch { return false; }
  }

  function connect(dir) {
    const db = createAppDatabase(dir, { relativeAssets: true });
    try { return { folder: dir, db, user: db.ensureAdmin('desktop', randomBytes(32).toString('hex')) }; }
    catch (failure) { db.close(); throw failure; }
  }

  function readMarker(dir) {
    const file = markerPath(dir);
    if (!isFile(file) || fs.statSync(file).size > 4096) throw error(400, '请选择有效的 3SI 项目文件。');
    let marker;
    try { marker = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    if (marker?.version !== 1 || !projectIdFormat.test(marker.id ?? '')) throw error(400, '无法识别此 3SI 项目文件。');
    return marker.id;
  }

  function handle(id) {
    const entry = index.get(id);
    if (!entry) return drafts.get(id);
    if (!available(entry.folder)) throw error(409, '项目文件夹无法访问。请连接原磁盘，或从「打开项目文件」重新定位。');
    if (handles.has(id)) return handles.get(id);
    if (readMarker(entry.folder) !== id) throw error(409, '文件夹里的项目与项目库记录不匹配。');
    const opened = connect(entry.folder);
    handles.set(id, opened);
    return opened;
  }

  function rememberParent(value) {
    if (!value) return null;
    const parent = fs.realpathSync(value);
    if (!fs.statSync(parent).isDirectory()) throw error(400, '请选择有效的保存文件夹。');
    // Selecting a parent grants one future create/import action.
    if (parents.size >= 32) parents.delete(parents.keys().next().value);
    const token = randomUUID();
    parents.set(token, parent);
    return { token, folder: parent };
  }

  function takeParent(token) {
    if (!token) return undefined;
    const parent = parents.get(token);
    if (!parent) throw error(400, '请重新选择项目保存位置。');
    parents.delete(token);
    return parent;
  }

  function newHandle(id, name, parent) {
    if (!projectIdFormat.test(id)) throw error(400, '项目编号无效。');
    const dir = makeFolder(parent || getDefaultParent(), name);
    return { ...connect(dir), ino: fs.statSync(dir, { bigint: true }).ino };
  }

  async function discardUnpublished(entry) {
    entry.db.close();
    // Only remove the directory created by this operation, while it has no project file.
    try {
      const resolved = await fsp.realpath(entry.folder);
      const info = await fsp.stat(resolved, { bigint: true });
      if (directoryKey(resolved) !== directoryKey(entry.folder) || info.ino !== entry.ino || isFile(markerPath(resolved))) return;
      await fsp.rm(resolved, { recursive: true, force: true });
    } catch {}
  }

  function writeHandle(id, name, parent) {
    if (opening.has(id)) throw error(409, '项目文件正在打开，请稍后重试。');
    const saved = handle(id);
    if (saved) return saved;
    if (legacy.loadProject(user, id)) return { db: legacy, user };
    const draft = newHandle(id, name, parent);
    drafts.set(id, draft);
    return draft;
  }

  function register(id, entry, project) {
    const marker = markerPath(entry.folder);
    if (!isFile(marker)) fs.writeFileSync(marker, JSON.stringify({ version: 1, id }), { flag: 'wx' });
    else if (readMarker(entry.folder) !== id) throw error(409, '文件夹里的项目与项目库记录不匹配。');
    storage.set(id, entry.folder, project);
    index.set(id, { folder: entry.folder, summary: project });
    handles.set(id, entry);
    drafts.delete(id);
    return { ...project, storageFolder: entry.folder };
  }

  function saveInProject(project, parent, save) {
    const entry = writeHandle(project.id, project.name, parent);
    const summary = save(entry);
    return entry.db === legacy ? summary : register(project.id, entry, summary);
  }

  function load(id) {
    const entry = handle(id);
    return entry ? entry.db.loadProject(entry.user, id) : legacy.loadProject(user, id);
  }

  function lookupAsset(id) {
    const cached = assetOwners.get(id);
    if (cached && (!index.has(cached) || available(index.get(cached).folder))) {
      const entry = handle(cached);
      if (entry) return entry;
    }
    function lookup(projectId) {
      if (index.has(projectId) && !available(index.get(projectId).folder)) return null;
      const target = handle(projectId);
      if (target.db.loadAssetInfo(target.user, id)) {
        assetOwners.set(id, projectId);
        return target;
      }
      return null;
    }
    for (const projectId of new Set([...handles.keys(), ...drafts.keys()])) {
      const target = lookup(projectId);
      if (target) return target;
    }
    if (legacy.loadAssetInfo(user, id)) return { db: legacy, user };
    for (const projectId of index.keys()) {
      if (handles.has(projectId)) continue;
      const target = lookup(projectId);
      if (target) return target;
    }
    return { db: legacy, user };
  }

  async function verifyPackage(entry, id) {
    const record = entry.db.loadProject(entry.user, id);
    if (record?.kind !== '3d') throw error(400, '项目文件与项目数据不匹配。');
    for (const asset of entry.db.listProjectAssets(entry.user, record)) {
      const file = fs.realpathSync(asset.file_path);
      if (!isWithin(entry.db.assetsDir, file) || !isFile(file)) throw error(400, '项目资源缺失或指向项目文件夹之外。');
      if (asset.mime_type === 'model/gltf+json') {
        for (const part of await fsp.readdir(path.dirname(file), { withFileTypes: true })) {
          if (!part.isFile()) throw error(400, '模型缓存包含无效的文件链接。');
        }
        await validateBundle(path.dirname(file), new AbortController().signal);
        const edges = await validateModelEdges(path.dirname(file));
        if (!edges && record.workspace.sketchUpLink?.hasModelEdges) throw error(400, '项目缺少模型边线缓存。');
      }
    }
    return record;
  }

  async function addProject(file) {
    if (!file || path.basename(file) !== projectFile) throw error(400, '请选择项目文件夹里的「项目.3si」。');
    const dir = await fsp.realpath(path.dirname(file));
    const id = readMarker(dir);
    if (!available(dir)) throw error(400, '项目文件夹不完整。请复制整个项目文件夹后再打开。');
    const existing = index.get(id);
    if (existing && available(existing.folder)) {
      if (directoryKey(existing.folder) === directoryKey(dir)) return id;
      throw error(409, '这个项目已在项目库中。请从项目库打开现有项目。');
    }
    if (!existing && legacy.loadProject(user, id)) throw error(409, '同编号的旧项目仍在库中，请从项目库打开现有项目。');
    if (opening.has(id) || drafts.has(id)) throw error(409, '项目正在处理，请稍后重试。');
    opening.add(id);
    let entry;
    try {
      entry = connect(dir);
      await verifyPackage(entry, id);
      const summary = entry.db.listProjects(entry.user, '3d').find(item => item.id === id);
      const previous = handles.get(id);
      register(id, entry, summary);
      previous?.db.close();
      return id;
    } catch (failure) {
      entry?.db.close();
      throw failure;
    } finally {
      opening.delete(id);
    }
  }

  const db = {
    assetsDir: legacy.assetsDir,
    hasBundle: id => legacy.hasBundle(id),
    getActiveProjectId: (_user, kind) => legacy.getActiveProjectId(user, kind),
    setActiveProjectId: (_user, kind, id) => legacy.setActiveProjectId(user, kind, id),
    listProjects(_user, kind) {
      const active = legacy.getActiveProjectId(user, kind);
      const portable = [...index].map(([id, entry]) => ({
        ...entry.summary, storageFolder: entry.folder, storageMissing: !available(entry.folder), isActive: id === active,
      }));
      return [...legacy.listProjects(user, kind).filter(item => !index.has(item.id)), ...portable]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    loadProject: (_user, id) => load(id),
    previousModel(_user, id) {
      const entry = handle(id) || { db: legacy, user };
      return entry.db.previousModel(entry.user, id);
    },
    async saveAssetStream(_user, stream, type, id) {
      const entry = id ? writeHandle(id) : { db: legacy, user };
      const asset = await entry.db.saveAssetStream(entry.user, stream, type, id);
      if (id && entry.db !== legacy) assetOwners.set(asset.id, id);
      return asset;
    },
    saveProject: (_user, project, parent) => saveInProject(project, parent, entry => entry.db.saveProject(entry.user, project)),
    saveProjectModel: (_user, project, bytes, parent) => saveInProject(project, parent, entry => entry.db.saveProjectModel(entry.user, project, bytes)),
    saveProjectBundle: (_user, project, stage) => saveInProject(project, undefined, entry => entry.db.saveProjectBundle(entry.user, project, stage)),
    importStore: (id, name, parent) => writeHandle(id, name, parent),
    async abandonImport(id) {
      const entry = drafts.get(id);
      if (!entry) return;
      drafts.delete(id);
      await discardUnpublished(entry);
    },
    renameProject(_user, id, name) {
      if (!load(id)) throw error(404, '项目不存在。');
      return saveInProject({ id, name }, undefined, entry => entry.db.renameProject(entry.user, id, name));
    },
    async deleteProject(_user, id) {
      if (opening.has(id)) throw error(409, '项目文件正在打开，请稍后重试。');
      const targetFolder = index.get(id)?.folder || handles.get(id)?.folder || null;
      legacy.deleteProject(user, id);
      storage.remove(id);
      index.delete(id);
      handles.get(id)?.db.close();
      handles.delete(id);
      for (const [assetId, owner] of assetOwners) if (owner === id) assetOwners.delete(assetId);
      if (
        targetFolder
        && directoryKey(path.resolve(targetFolder)) !== directoryKey(path.resolve(folder))
        && available(targetFolder)
      ) {
        let trashItem = null;
        try {
          ({ shell: { trashItem } } = require('electron'));
        } catch {
          trashItem = null;
        }
        if (typeof trashItem === 'function') {
          try {
            await trashItem(path.resolve(targetFolder));
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 180));
            await trashItem(path.resolve(targetFolder)).catch(() => {});
          }
        }
      }
    },
    saveAsset(_user, body) {
      const id = body.projectId || body.project_id;
      const entry = id ? writeHandle(id) : { db: legacy, user };
      const asset = entry.db.saveAsset(entry.user, body);
      if (id && entry.db !== legacy) assetOwners.set(asset.id, id);
      return asset;
    },
    saveAssetBytes(_user, bytes, type, id) {
      const entry = id ? writeHandle(id) : { db: legacy, user };
      const asset = entry.db.saveAssetBytes(entry.user, bytes, type, id);
      if (id && entry.db !== legacy) assetOwners.set(asset.id, id);
      return asset;
    },
    loadAssetInfo(_user, id) {
      const entry = lookupAsset(id);
      return entry.db.loadAssetInfo(entry.user, id);
    },
    loadAsset(_user, id) {
      const entry = lookupAsset(id);
      return entry.db.loadAsset(entry.user, id);
    },
    close() {
      for (const entry of [...handles.values(), ...drafts.values()]) entry.db.close();
      legacy.close();
    },
  };

  return {
    db, user, rememberParent, takeParent, addProject,
    projectFolder(id) {
      if (!load(id)) throw error(404, '项目不存在。');
      return index.get(id)?.folder ?? folder;
    },
  };
}

module.exports = { openProjectLibrary };
