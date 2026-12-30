import { ProjectRecord, ProjectRepository, ProjectSummary, ProjectWorkspace } from '../types';
import { tGlobal, trGlobal } from './i18n';

const ASSET_REFERENCE_PREFIX = 'asset-ref:';
const PROJECT_KIND = '3d';

interface StoredProjectPayload {
  id: string;
  kind: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  taskCount: number;
  cameraCount: number;
  materialCount: number;
  isActive: boolean;
  storageFolder?: string;
  storageMissing?: boolean;
  modelAssetId?: string | null;
  backgroundAssetId?: string | null;
  workspace?: Omit<ProjectWorkspace, 'modelBlob' | 'backgroundBlob'>;
}

function dataUrlToBlob(dataUrl: string) {
  const [metadata, encoded = ''] = dataUrl.split(',', 2);
  const mimeType = metadata.match(/^data:([^;,]+)/)?.[1] ?? 'application/octet-stream';
  const bytes = metadata.includes(';base64')
    ? Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(encoded));
  return new Blob([bytes], { type: mimeType });
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read asset.'));
    reader.readAsDataURL(blob);
  });
}

function isDataUrl(value: string) {
  return value.startsWith('data:');
}

function isAssetReference(value: string) {
  return value.startsWith(ASSET_REFERENCE_PREFIX);
}

function assetIdFromReference(value: string) {
  return value.slice(ASSET_REFERENCE_PREFIX.length);
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('Content-Type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const raw = typeof data === 'object' && data && 'error' in data ? String(data.error) : String(data || tGlobal('请求失败', 'Request failed'));
    throw new Error(trGlobal(raw));
  }
  return data as T;
}

async function uploadAsset(blob: Blob, projectId?: string) {
  const mimeType = blob.type || 'application/octet-stream';
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const rawResponse = await fetch(`/api/project-assets/raw${query}`, {
    method: 'POST',
    headers: { 'Content-Type': mimeType },
    body: blob,
  });
  if (rawResponse.status !== 404) {
    return readApiResponse<{ id: string; reference: string; mimeType: string }>(rawResponse);
  }
  const dataUrl = await blobToDataUrl(blob);
  const response = await fetch('/api/project-assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: dataUrl,
      mimeType,
      projectId,
    }),
  });
  return readApiResponse<{ id: string; reference: string; mimeType: string }>(response);
}

async function loadAssetBlob(assetId: string | null | undefined) {
  if (!assetId) return null;
  const response = await fetch(`/api/project-assets/${encodeURIComponent(assetId)}`);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error ? trGlobal(String(data.error)) : tGlobal('项目资源缺失。', 'Project asset missing.'));
  }
  return response.blob();
}

function summarize(project: StoredProjectPayload): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    taskCount: project.taskCount,
    cameraCount: project.cameraCount,
    materialCount: project.materialCount,
    isActive: project.isActive,
    storageFolder: project.storageFolder,
    storageMissing: project.storageMissing,
  };
}

export class ServerProjectRepository implements ProjectRepository {
  private dataUrlAssetIds = new Map<string, string>();
  private modelAssetIds = new WeakMap<Blob, { projectId: string; assetId: string }>();
  private backgroundAssetIds = new WeakMap<Blob, { projectId: string; assetId: string }>();

  async listProjects() {
    const response = await fetch(`/api/projects?kind=${PROJECT_KIND}`);
    const data = await readApiResponse<{ projects: StoredProjectPayload[] }>(response);
    return data.projects.map(summarize);
  }

  async loadProject(id: string) {
    const response = await fetch(`/api/projects/${encodeURIComponent(id)}`);
    if (response.status === 404) return null;
    const project = await readApiResponse<StoredProjectPayload>(response);
    const workspace = project.workspace;
    if (!workspace) throw new Error(tGlobal('项目数据为空。', 'Project workspace data is empty.'));

    const loadedAssets = new Map<string, Promise<string>>();
    const hydrate = async (value: unknown): Promise<unknown> => {
      if (typeof value === 'string' && isAssetReference(value)) {
        const assetId = assetIdFromReference(value);
        let asset = loadedAssets.get(assetId);
        if (!asset) {
          asset = loadAssetBlob(assetId).then(async blob => {
            if (!blob) throw new Error(tGlobal(`项目资源缺失：${assetId}`, `Missing project asset: ${assetId}`));
            const dataUrl = await blobToDataUrl(blob);
            this.dataUrlAssetIds.set(id + '\0' + dataUrl, assetId);
            return dataUrl;
          });
          loadedAssets.set(assetId, asset);
        }
        return asset;
      }
      if (Array.isArray(value)) return Promise.all(value.map(hydrate));
      if (value && typeof value === 'object') {
        const result: Record<string, unknown> = {};
        await Promise.all(Object.entries(value).map(async ([key, item]) => {
          result[key] = await hydrate(item);
        }));
        return result;
      }
      return value;
    };

    const [modelBlob, backgroundBlob, hydratedWorkspace] = await Promise.all([
      workspace.sketchUpLink?.nativeAssetId && workspace.sketchUpLink.nativeAssetId === project.modelAssetId ? null : loadAssetBlob(project.modelAssetId),
      loadAssetBlob(project.backgroundAssetId),
      hydrate(workspace) as Promise<Omit<ProjectWorkspace, 'modelBlob' | 'backgroundBlob'>>,
    ]);
    if (modelBlob && project.modelAssetId) this.modelAssetIds.set(modelBlob, { projectId: id, assetId: project.modelAssetId });
    if (backgroundBlob && project.backgroundAssetId) this.backgroundAssetIds.set(backgroundBlob, { projectId: id, assetId: project.backgroundAssetId });

    return {
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      workspace: { ...hydratedWorkspace, modelBlob, backgroundBlob },
    };
  }

  async saveProject(project: ProjectRecord, projectParentToken?: string) {
    let nextParentToken = projectParentToken;
    if (nextParentToken) {
      const prep = await fetch('/api/projects/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: project.id, name: project.name, projectParentToken: nextParentToken }),
      });
      if (prep.status !== 404) {
        await readApiResponse<{ ok: true }>(prep);
        nextParentToken = undefined;
      }
    }
    const pendingAssets = new Map<string, Promise<string>>();
    const persist = async (value: unknown): Promise<unknown> => {
      if (typeof value === 'string' && isDataUrl(value)) {
        const key = project.id + '\0' + value;
        const cachedAssetId = this.dataUrlAssetIds.get(key);
        if (cachedAssetId) return `${ASSET_REFERENCE_PREFIX}${cachedAssetId}`;
        let asset = pendingAssets.get(value);
        if (!asset) {
          asset = uploadAsset(dataUrlToBlob(value), project.id).then(result => {
            this.dataUrlAssetIds.set(key, result.id);
            return result.reference;
          });
          pendingAssets.set(value, asset);
        }
        return asset;
      }
      if (Array.isArray(value)) return Promise.all(value.map(persist));
      if (value && typeof value === 'object') {
        const result: Record<string, unknown> = {};
        await Promise.all(Object.entries(value).map(async ([key, item]) => {
          result[key] = await persist(item);
        }));
        return result;
      }
      return value;
    };

    const { modelBlob, backgroundBlob, ...workspace } = project.workspace;
    const cached = modelBlob ? this.modelAssetIds.get(modelBlob) : undefined;
    const cachedModel = cached?.projectId === project.id ? cached.assetId : undefined;
    const cachedBg = backgroundBlob ? this.backgroundAssetIds.get(backgroundBlob) : undefined;
    const cachedBgId = cachedBg?.projectId === project.id ? cachedBg.assetId : undefined;
    const [modelAsset, backgroundAsset, persistedWorkspace] = await Promise.all([
      modelBlob ? cachedModel ? Promise.resolve({ id: cachedModel }) : uploadAsset(modelBlob, project.id) : Promise.resolve(null),
      backgroundBlob ? cachedBgId ? Promise.resolve({ id: cachedBgId }) : uploadAsset(backgroundBlob, project.id) : Promise.resolve(null),
      persist(workspace) as Promise<Omit<ProjectWorkspace, 'modelBlob' | 'backgroundBlob'>>,
    ]);
    if (modelBlob && modelAsset) this.modelAssetIds.set(modelBlob, { projectId: project.id, assetId: modelAsset.id });
    if (backgroundBlob && backgroundAsset) this.backgroundAssetIds.set(backgroundBlob, { projectId: project.id, assetId: backgroundAsset.id });

    const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...project,
        projectParentToken: nextParentToken,
        kind: PROJECT_KIND,
        modelAssetId: modelAsset?.id ?? workspace.sketchUpLink?.nativeAssetId ?? null,
        backgroundAssetId: backgroundAsset?.id ?? null,
        workspace: persistedWorkspace,
      }),
    });
    return summarize(await readApiResponse<StoredProjectPayload>(response));
  }

  async renameProject(id: string, name: string) {
    const response = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    return summarize(await readApiResponse<StoredProjectPayload>(response));
  }

  async deleteProject(id: string) {
    const response = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await readApiResponse<{ ok: true }>(response);
  }

  async getActiveProjectId() {
    const response = await fetch(`/api/projects?kind=${PROJECT_KIND}`);
    const data = await readApiResponse<{ activeProjectId: string | null }>(response);
    return data.activeProjectId ?? null;
  }

  async setActiveProjectId(id: string | null) {
    const response = await fetch('/api/projects/active', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: PROJECT_KIND, projectId: id }),
    });
    await readApiResponse<{ ok: true }>(response);
  }
}

export const projectRepository = new ServerProjectRepository();
