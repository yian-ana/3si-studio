// 3SI Studio 桌面端本地项目库：只负责项目与资源的本地存储（SQLite）。
// 表结构与 server/database.js 中的同名表保持一致，新旧版本创建的项目文件可以互相打开。
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function createProjectStore(rootDir, { relativeAssets = false } = {}) {
  const dataDir = path.join(rootDir, "data");
  const assetsDir = path.join(dataDir, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const db = new DatabaseSync(path.join(dataDir, "app.db"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  // users 表的列必须与 server/database.js 完全一致（含两个余额列），否则旧版打开新建的项目时写入会失败。
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      enabled INTEGER NOT NULL DEFAULT 0,
      balance_cents INTEGER NOT NULL DEFAULT 0,
      balance_points INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'canvas',
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      task_count INTEGER NOT NULL DEFAULT 0,
      camera_count INTEGER NOT NULL DEFAULT 0,
      material_count INTEGER NOT NULL DEFAULT 0,
      model_asset_id TEXT,
      background_asset_id TEXT,
      workspace_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS previous_model (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      snapshot TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_assets (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id TEXT,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_meta (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value TEXT,
      PRIMARY KEY (user_id, key)
    );
  `);
  ensureColumn(db, "users", "balance_points", "INTEGER NOT NULL DEFAULT 0");

  function transaction(callback) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = callback();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  // 本机默认用户：项目和资源都挂在它名下，与任何云端账号无关。
  function ensureAdmin(username, password) {
    if (!username || !password) return;
    const existing = getUserByUsername(username);
    const passwordRecord = hashPassword(password);
    const timestamp = now();
    if (existing) {
      db.prepare(`
        UPDATE users
        SET password_hash = ?, password_salt = ?, role = 'admin', enabled = 1, updated_at = ?
        WHERE id = ?
      `).run(passwordRecord.hash, passwordRecord.salt, timestamp, existing.id);
      return publicUser(getUserById(existing.id));
    }
    db.prepare(`
      INSERT INTO users (id, username, password_hash, password_salt, role, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 1, ?, ?)
    `).run(randomId(), username, passwordRecord.hash, passwordRecord.salt, timestamp, timestamp);
    return publicUser(getUserByUsername(username));
  }

  const projectSelect = `
    SELECT projects.*, users.username AS owner_username
    FROM projects
    JOIN users ON users.id = projects.owner_user_id
  `;

  function listProjects(user, kind = null, includeWorkspace = false) {
    const params = [];
    const where = [];
    if (user.role !== "admin") {
      where.push("owner_user_id = ?");
      params.push(user.id);
    }
    if (kind) {
      where.push("kind = ?");
      params.push(kind);
    }
    const rows = db.prepare(`
      ${projectSelect}
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY updated_at DESC
    `).all(...params);
    const activeId = getUserMeta(user.id, `active_project_${kind || "all"}`);
    return rows.map((row) => publicProject(row, activeId, includeWorkspace));
  }

  function loadProject(user, id) {
    const project = db.prepare(`${projectSelect} WHERE projects.id = ?`).get(id);
    if (!project) return null;
    assertProjectAccess(user, project);
    return publicProject(project, getUserMeta(user.id, `active_project_${project.kind}`), true);
  }

  function previousModel(user, id) {
    if (!loadProject(user, id)) return null;
    const row = db.prepare("SELECT snapshot FROM previous_model WHERE project_id=?").get(id);
    return row ? JSON.parse(row.snapshot) : null;
  }

  function saveProject(user, payload) {
    if (payload.replaceModel === true) {
      return transaction(() => {
        const current = loadProject(user, payload.id);
        if (!current || current.updatedAt !== payload.expectedUpdatedAt) throw Error("项目已更改，请重新打开后再替换模型。");
        db.prepare("INSERT OR REPLACE INTO previous_model(project_id,snapshot) VALUES (?,?)")
          .run(payload.id, JSON.stringify(current));
        return saveProject(user, { ...payload, replaceModel: false });
      });
    }
    assertEnabledForWrite(user);
    const id = String(payload.id || randomId());
    const kind = normalizeProjectKind(payload.kind);
    const existing = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    if (existing) assertProjectAccess(user, existing);
    const timestamp = now();
    const createdAt = payload.createdAt || payload.created_at || existing?.created_at || timestamp;
    const updatedAt = payload.updatedAt || payload.updated_at || timestamp;
    const workspace = payload.workspace || {};
    const counts = projectCounts(workspace, payload);
    const row = {
      id,
      owner_user_id: existing?.owner_user_id || user.id,
      kind,
      name: String(payload.name || existing?.name || "未命名项目").trim() || "未命名项目",
      created_at: createdAt,
      updated_at: updatedAt,
      task_count: counts.taskCount,
      camera_count: counts.cameraCount,
      material_count: counts.materialCount,
      model_asset_id: payload.modelAssetId || payload.model_asset_id || null,
      background_asset_id: payload.backgroundAssetId || payload.background_asset_id || null,
      workspace_json: JSON.stringify(workspace),
    };
    db.prepare(`
      INSERT INTO projects (id, owner_user_id, kind, name, created_at, updated_at, task_count, camera_count, material_count, model_asset_id, background_asset_id, workspace_json)
      VALUES (@id, @owner_user_id, @kind, @name, @created_at, @updated_at, @task_count, @camera_count, @material_count, @model_asset_id, @background_asset_id, @workspace_json)
      ON CONFLICT(id) DO UPDATE SET
        kind = excluded.kind,
        name = excluded.name,
        updated_at = excluded.updated_at,
        task_count = excluded.task_count,
        camera_count = excluded.camera_count,
        material_count = excluded.material_count,
        model_asset_id = excluded.model_asset_id,
        background_asset_id = excluded.background_asset_id,
        workspace_json = excluded.workspace_json
    `).run(row);
    return publicProject(db.prepare("SELECT * FROM projects WHERE id = ?").get(id), getUserMeta(user.id, `active_project_${kind}`), false);
  }

  function renameProject(user, id, name) {
    assertEnabledForWrite(user);
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    if (!project) notFound("项目不存在");
    assertProjectAccess(user, project);
    db.prepare("UPDATE projects SET name = ?, updated_at = ? WHERE id = ?").run(String(name || "").trim() || project.name, now(), id);
    return publicProject(db.prepare("SELECT * FROM projects WHERE id = ?").get(id), getUserMeta(user.id, `active_project_${project.kind}`), false);
  }

  function deleteProject(user, id) {
    assertEnabledForWrite(user);
    const project = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    if (!project) return;
    assertProjectAccess(user, project);
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  function getActiveProjectId(user, kind) {
    return getUserMeta(user.id, `active_project_${kind || "all"}`);
  }

  function setActiveProjectId(user, kind, id) {
    setUserMeta(user.id, `active_project_${kind || "all"}`, id || null);
  }

  function saveAsset(user, payload) {
    const rawData = String(payload.data || "");
    const dataUrlMatch = rawData.match(/^data:([^;,]+);base64,(.+)$/);
    const mimeType = String(payload.mimeType || payload.mime_type || dataUrlMatch?.[1] || "application/octet-stream");
    const base64 = dataUrlMatch ? dataUrlMatch[2] : rawData;
    const buffer = Buffer.from(base64, "base64");
    return saveAssetBytes(user, buffer, mimeType, payload.projectId || payload.project_id);
  }

  function saveAssetBytes(user, buffer, mimeType, projectId) {
    assertEnabledForWrite(user);
    const id = randomId();
    if (!buffer.length) {
      const error = new Error("资源内容为空");
      error.statusCode = 400;
      throw error;
    }
    const extension = extensionForMime(mimeType);
    const filePath = path.join(assetsDir, `${id}${extension}`);
    fs.writeFileSync(filePath, buffer);
    try {
      db.prepare(`
        INSERT INTO project_assets (id, owner_user_id, project_id, file_path, mime_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, user.id, projectId || null, assetPathForStorage(filePath), mimeType, now());
    } catch (error) {
      try { fs.unlinkSync(filePath); } catch {}
      throw error;
    }
    return { id, reference: `asset-ref:${id}`, mimeType };
  }

  async function saveAssetStream(user, stream, mimeType, projectId) {
    assertEnabledForWrite(user);
    const id = randomId();
    const file = path.join(assetsDir, id + extensionForMime(mimeType));
    const tmp = file + ".part";
    await receiveFile(stream, tmp);
    try {
      await fs.promises.rename(tmp, file);
      db.prepare("INSERT INTO project_assets (id, owner_user_id, project_id, file_path, mime_type, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(id, user.id, projectId || null, assetPathForStorage(file), mimeType, now());
      return { id, reference: `asset-ref:${id}`, mimeType };
    } catch (err) {
      await fs.promises.unlink(tmp).catch(() => {});
      await fs.promises.unlink(file).catch(() => {});
      throw err;
    }
  }

  function saveProjectModel(user, project, buffer) {
    let asset;
    try {
      return transaction(() => {
        asset = saveAssetBytes(user, buffer, "model/gltf-binary", project.id);
        return saveProject(user, { ...project, modelAssetId: asset.id });
      });
    } catch (error) {
      if (asset) {
        try { fs.unlinkSync(path.join(assetsDir, asset.id + extensionForMime(asset.mimeType))); } catch {}
      }
      throw error;
    }
  }

  function saveProjectBundle(user, project, stage) {
    const id = randomId();
    const folder = path.join(assetsDir, id);
    if (path.dirname(stage) !== assetsDir || !/^\.skp-import-[\w-]+$/.test(path.basename(stage))) throw new Error("无效的模型缓存目录");
    fs.renameSync(stage, folder);
    try {
      const saved = transaction(() => {
        db.prepare("INSERT INTO project_assets (id, owner_user_id, project_id, file_path, mime_type, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run(id, user.id, project.id, assetPathForStorage(path.join(folder, "scene.gltf")), "model/gltf+json", now());
        project.workspace.sketchUpLink.nativeAssetId = id;
        return saveProject(user, { ...project, modelAssetId: id });
      });
      try { fs.unlinkSync(path.join(folder, ".threesi-skp-pending")); } catch {}
      return saved;
    } catch (error) {
      fs.rmSync(folder, { recursive: true, force: true });
      throw error;
    }
  }

  function loadAssetInfo(user, id) {
    const asset = db.prepare("SELECT * FROM project_assets WHERE id = ?").get(id);
    if (!asset) return null;
    if (user.role !== "admin" && asset.owner_user_id !== user.id) {
      const error = new Error("Forbidden");
      error.statusCode = 403;
      throw error;
    }
    return { ...asset, file_path: resolveAssetPath(asset.file_path) };
  }

  function assetPathForStorage(file) {
    return relativeAssets ? path.relative(assetsDir, file) : file;
  }

  function resolveAssetPath(relative) {
    if (!relativeAssets) return relative;
    const resolved = path.resolve(assetsDir, relative);
    if (path.isAbsolute(relative) || !resolved.startsWith(assetsDir + path.sep)) {
      throw new Error("项目资源路径无效。");
    }
    return resolved;
  }

  function listProjectAssets(user, project) {
    const ids = new Set([project.modelAssetId, project.backgroundAssetId].filter(Boolean));
    const pending = [project.workspace];
    while (pending.length) {
      const value = pending.pop();
      if (typeof value === "string") {
        const reference = /^(?:asset-ref:|\/api\/project-assets\/)([\w-]+)(?:$|[/?#])/.exec(value);
        if (reference) ids.add(reference[1]);
      } else if (value && typeof value === "object") {
        for (const child of Object.values(value)) pending.push(child);
      }
    }
    return [...ids].map(id => {
      const asset = loadAssetInfo(user, id);
      if (!asset) throw new Error("项目资源缺失。");
      return asset;
    });
  }

  function desktopLocations() {
    db.exec(`CREATE TABLE IF NOT EXISTS desktop_project_locations (
      id TEXT PRIMARY KEY,
      folder TEXT NOT NULL,
      summary TEXT NOT NULL
    )`);
    return {
      list: () => db.prepare("SELECT * FROM desktop_project_locations").all(),
      set: (id, folder, summary) => db.prepare(`INSERT INTO desktop_project_locations (id, folder, summary) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET folder = excluded.folder, summary = excluded.summary`).run(id, folder, JSON.stringify(summary)),
      remove: id => db.prepare("DELETE FROM desktop_project_locations WHERE id = ?").run(id),
    };
  }

  function loadAsset(user, id) {
    const asset = loadAssetInfo(user, id);
    if (!asset) return null;
    return {
      id: asset.id,
      mimeType: asset.mime_type,
      buffer: fs.readFileSync(asset.file_path),
    };
  }

  function getUserById(id) {
    return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  }

  function getUserByUsername(username) {
    return db.prepare("SELECT * FROM users WHERE lower(username) = lower(?)").get(String(username || "").trim());
  }

  function getUserMeta(userId, key) {
    return db.prepare("SELECT value FROM user_meta WHERE user_id = ? AND key = ?").get(userId, key)?.value || null;
  }

  function setUserMeta(userId, key, value) {
    db.prepare(`
      INSERT INTO user_meta (user_id, key, value) VALUES (?, ?, ?)
      ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
    `).run(userId, key, value);
  }

  // 资源文件夹整体搬家后，改写以绝对路径记录的资源位置（仅用于旧版项目库迁移）。
  function relocateAssetPaths(fromAssetsDir, toAssetsDir) {
    if (relativeAssets) return 0;
    const from = path.resolve(fromAssetsDir) + path.sep;
    const to = path.resolve(toAssetsDir) + path.sep;
    return Number(db.prepare(`
      UPDATE project_assets SET file_path = ? || substr(file_path, ?)
      WHERE substr(file_path, 1, ?) = ?
    `).run(to, from.length + 1, from.length, from).changes);
  }

  return {
    close: () => db.close(),
    relocateAssetPaths,
    ensureAdmin,
    listProjects,
    loadProject,
    saveProject,
    renameProject,
    deleteProject,
    getActiveProjectId,
    setActiveProjectId,
    saveAsset,
    saveAssetBytes,
    saveAssetStream,
    previousModel,
    saveProjectModel,
    saveProjectBundle,
    listProjectAssets,
    desktopLocations,
    hasBundle: (id) => Boolean(db.prepare("SELECT 1 FROM project_assets WHERE id=? AND mime_type='model/gltf+json'").get(id)),
    assetsDir,
    loadAssetInfo,
    loadAsset,
  };
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function publicProject(row, activeId, includeWorkspace) {
  const workspace = includeWorkspace ? JSON.parse(row.workspace_json || "{}") : undefined;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ownerUserId: row.owner_user_id,
    ownerUsername: row.owner_username,
    taskCount: Number(row.task_count || 0),
    cameraCount: Number(row.camera_count || 0),
    materialCount: Number(row.material_count || 0),
    isActive: row.id === activeId,
    modelAssetId: row.model_asset_id,
    backgroundAssetId: row.background_asset_id,
    ...(includeWorkspace ? { workspace } : {}),
  };
}

function ensureColumn(db, tableName, columnName, definition) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (columns.some((column) => column.name === columnName)) return false;
  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  return true;
}

function projectCounts(workspace, payload) {
  return {
    taskCount: Number(payload.taskCount ?? workspace.history?.length ?? workspace.nodes?.length ?? 0),
    cameraCount: Number(payload.cameraCount ?? workspace.cameras?.length ?? 0),
    materialCount: Number(payload.materialCount ?? workspace.materialBindings?.length ?? 0),
  };
}

function assertProjectAccess(user, project) {
  if (user.role === "admin" || project.owner_user_id === user.id) return;
  const error = new Error("Forbidden");
  error.statusCode = 403;
  throw error;
}

function assertEnabledForWrite(user) {
  if (user.role === "admin" || user.enabled) return;
  const error = new Error("账号未启用");
  error.statusCode = 403;
  throw error;
}

function normalizeProjectKind(kind) {
  if (kind === "3d" || kind === "floorplan") return kind;
  return "canvas";
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return {
    salt,
    hash: crypto.scryptSync(String(password), salt, 64).toString("hex"),
  };
}

function extensionForMime(mimeType) {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/webp") return ".webp";
  if (mimeType === "model/gltf-binary") return ".glb";
  return ".bin";
}

function randomId() {
  return crypto.randomUUID();
}

function now() {
  return new Date().toISOString();
}

function notFound(message) {
  const error = new Error(message);
  error.statusCode = 404;
  throw error;
}

module.exports = { createProjectStore };

// Stream to a unique sibling file. Keep the socket alive for a useful 4xx response.
async function receiveFile(stream, filename, limit = 512 * 1024 * 1024) {
  const tooLarge = () => Object.assign(Error('文件超过 512 MiB 上限。'), { status: 413 });
  const expected = Number(stream.headers?.['content-length']);
  if (expected > limit) throw tooLarge();
  let size = 0;
  const file = await fs.promises.open(filename, 'wx');
  try {
    try {
      for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > limit) throw tooLarge();
        await file.writeFile(chunk);
      }
      if (!size || (Number.isFinite(expected) && expected !== size)) throw Object.assign(Error('资源为空或传输不完整。'), { status: 400 });
      await file.sync();
    } finally { await file.close(); }
    return size;
  } catch (err) {
    await fs.promises.unlink(filename).catch(() => {});
    throw err;
  }
}
module.exports.receiveFile = receiveFile;
