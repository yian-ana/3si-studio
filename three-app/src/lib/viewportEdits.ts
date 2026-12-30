import type { Vector3Tuple, ViewportEdits, ViewportVisibility } from '../types';

export const emptyEdits = (): ViewportEdits => ({ views: {}, offsets: {}, removed: [] });
const validPath = (key: unknown): key is string =>
  typeof key === 'string' && /^(glb(\/\d+)+|primitive:[^/]+)$/.test(key);
const paths = (values: unknown) => Array.isArray(values) ? [...new Set(values.filter(validPath))] : [];

export function isSameOrDescendantPath(candidate: string, ancestor: string): boolean {
  return candidate === ancestor || candidate.startsWith(ancestor + '/');
}

export function dedupeRootPaths(values: unknown): string[] {
  const unique = paths(values).sort((a, b) => a.length - b.length);
  const roots: string[] = [];
  for (const p of unique) {
    if (!roots.some((anc) => isSameOrDescendantPath(p, anc))) {
      roots.push(p);
    }
  }
  return roots;
}

export function readEdits(input?: ViewportEdits) {
  const result = emptyEdits();
  for (const [key, value] of Object.entries(input?.views ?? {})) {
    if (!value || !/^(free|live|camera:.+)$/.test(key)) continue;
    result.views[key] = {
      brushHidden: value.brushHidden === true,
      notesHidden: value.notesHidden === true,
      hidden: paths(value.hidden),
    };
  }
  for (const [path, vector] of Object.entries(input?.offsets ?? {})) {
    if (validPath(path) && Array.isArray(vector) && vector.length === 3 && vector.every(Number.isFinite)) {
      result.offsets[path] = vector;
    }
  }
  result.removed = paths(input?.removed);
  return result;
}

export type ViewChange =
  | { type: 'visibility'; view: string; patch: ViewportVisibility }
  | { type: 'move'; path?: string; paths?: string[]; delta: Vector3Tuple }
  | { type: 'remove'; path?: string; paths?: string[] }
  | { type: 'restore' };

export function updateEdits(data: ViewportEdits, change: ViewChange): ViewportEdits {
  switch (change.type) {
    case 'visibility': {
      const value = { ...data.views[change.view], ...change.patch };
      return { ...data, views: { ...data.views, [change.view]: value } };
    }
    case 'move': {
      const targets = dedupeRootPaths(change.paths ?? (change.path ? [change.path] : []));
      const { delta } = change;
      if (!targets.length || !delta.every(Number.isFinite) || delta.every((v) => Math.abs(v) < 1e-8)) return data;
      const offsets = { ...data.offsets };
      let changed = false;
      for (const path of targets) {
        const previous = offsets[path] ?? [0, 0, 0];
        const sum = delta.map((v, i) => v + previous[i]) as Vector3Tuple;
        if (!sum.every(Number.isFinite)) return data;
        if (sum.every((v) => Math.abs(v) < 1e-8)) {
          if (path in offsets) {
            delete offsets[path];
            changed = true;
          }
        } else {
          offsets[path] = sum;
          changed = true;
        }
      }
      return changed ? { ...data, offsets } : data;
    }
    case 'remove': {
      const targets = dedupeRootPaths(change.paths ?? (change.path ? [change.path] : []));
      const additions = targets.filter((p) => !data.removed.includes(p));
      return additions.length ? { ...data, removed: [...data.removed, ...additions] } : data;
    }
    case 'restore':
      return data.removed.length ? { ...data, removed: [] } : data;
  }
}

export type EditHistory = { data: ViewportEdits; past: ViewportEdits[] };
export function editHistory(state: EditHistory, action: ViewChange | {type:'reset'; value?:ViewportEdits} | {type:'undo'}): EditHistory {
  if (action.type === 'reset') return { data: readEdits(action.value), past: [] };
  if (action.type === 'undo') {
    return state.past.length ? {data: state.past[state.past.length - 1], past: state.past.slice(0, -1)} : state;
  }
  const data = updateEdits(state.data, action);
  return data === state.data ? state : { data, past: [...state.past.slice(-49), state.data] };
}
