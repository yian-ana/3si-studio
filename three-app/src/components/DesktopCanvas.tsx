import { useCallback, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import type { CanvasEdge, CanvasNode, CanvasView, ImageServiceProfile } from '../types';
import { choiceKey, modelOptions } from '../lib/imageServices';
import { tGlobal, useI18n, type Locale } from '../lib/i18n';
import type { DesktopPreferences, SettingsSection } from './DesktopSettings';

type CanvasType = 'image' | 'text' | 'imageConfig' | 'videoConfig' | 'video' | 'llmConfig' | 'imageCompare' | 'floorplanPanel';

export interface DesktopCanvasApi {
  spawnFloorplanPanel(opts?: { label?: string; planUrl?: string; refUrl?: string; note?: string; prompt?: string; quality?: string }): Promise<{ ok: boolean; nodeId?: string; error?: string }>;
  updateFloorplanPanel(nodeId?: string, patch?: { planUrl?: string; refUrl?: string; note?: string; prompt?: string; quality?: string }): Promise<{ ok: boolean; nodeId?: string; hasPlan?: boolean; hasRef?: boolean; hasPrompt?: boolean; error?: string }>;
  analyzeFloorplanPanel(nodeId?: string): Promise<{ ok: boolean; nodeId?: string; prompt?: string; error?: string }>;
  generateFloorplanPanel(nodeId?: string): Promise<{ ok: boolean; nodeId?: string; outputNodeId?: string; error?: string }>;
  getCanvasStateSummary(): {
    floorplanPanels: Array<{ id: string; label: string; hasPlan: boolean; hasRef: boolean; hasPrompt: boolean; note: string }>;
    images: Array<{ id: string; label: string; selected: boolean }>;
    videos?: Array<{ id: string; label: string; selected: boolean }>;
    nodes?: Array<Record<string, unknown>>;
    edges?: Array<Record<string, unknown>>;
  };
  manageCanvas(payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  getDocument?(): Document | null;
}
type WebNode = { id: string; type: CanvasType; position: { x: number; y: number }; data: Record<string, unknown> };
type WebEdge = { id: string; source: string; target: string; type: string; data: { label: string } };
type WebWorkflow = { nodes: WebNode[]; edges: WebEdge[]; groups: unknown[]; view: CanvasView; theme?: string; templates?: unknown };

export type DesktopCanvasDocument = { workflow: WebWorkflow; imported: string[] };

function getLegacyEdge(kind: string): [string, string] {
  if (kind === 'prompt-input') return ['promptOrder', tGlobal('提示词', 'Prompt')];
  if (kind === 'image-input') return ['imageOrder', tGlobal('参考图', 'Reference')];
  if (kind === 'first-frame') return ['imageRole', tGlobal('首帧', 'First Frame')];
  if (kind === 'workflow-output') return ['output', tGlobal('输出', 'Output')];
  return ['default', tGlobal('连接', 'Link')];
}

export function mergeDesktopCanvas(
  saved: DesktopCanvasDocument | undefined, nodes: CanvasNode[], edges: CanvasEdge[], view: CanvasView, focusId?: string,
): DesktopCanvasDocument {
  const doc = saved ?? { workflow: { nodes: [], edges: [], groups: [], view }, imported: [] };
  const imported = new Set(doc.imported);
  const visible = new Set(doc.workflow.nodes.map(node => node.id));
  const added = nodes.filter(node => !visible.has(node.id) && (!imported.has(node.id) || node.id === focusId));
  const taskNodes = new Map(nodes.filter(node => node.workflowResult).map(node => [node.id, node]));
  let changed = !saved || added.length > 0;
  const merged = doc.workflow.nodes.map(node => {
    if (!node.data.legacyTask) return node;
    const original = taskNodes.get(node.id);
    const result = original?.workflowResult;
    if (!result || result.status === 'running') return node;
    changed = true;
    return { ...node, data: { ...node.data, legacyTask: false, loading: false,
      url: original.videoUrl ?? original.image ?? node.data.url, error: result.error } };
  });
  for (const node of added) {
    const workflow = node.workflow;
    const result = node.workflowResult;
    const type = workflow ? (workflow.operation === 'video' ? 'videoConfig' : 'imageConfig')
      : node.nodeType === 'workflow' ? 'imageConfig' : node.nodeType;
    imported.add(node.id);
    visible.add(node.id);
    merged.push({
      id: node.id, type, position: { x: node.x, y: node.y },
      data: {
        ...(workflow?.operation === 'edit' ? { imageMode: 'edit' } : {}),
        label: node.title, url: node.image ?? node.videoUrl, content: node.text,
        width: node.width, height: node.height, naturalWidth: node.naturalWidth, naturalHeight: node.naturalHeight,
        aspectRatio: node.imageAspectRatio, model: choiceKey(workflow?.serviceChoice),
        size: workflow?.aspectRatio, ratio: workflow?.aspectRatio, duration: workflow?.duration, resolution: workflow?.resolution,
        legacyTask: result?.status === 'running', loading: result?.status === 'running', error: result?.error,
      },
    });
  }
  if (!changed) return doc;
  const addedIds = new Set(added.map(node => node.id));
  const edgeIds = new Set(doc.workflow.edges.map(edge => edge.id));
  const translated = edges.filter(edge => !edgeIds.has(edge.id) && visible.has(edge.source) && visible.has(edge.target)
    && (addedIds.has(edge.source) || addedIds.has(edge.target))).map(edge => {
    const [type, label] = getLegacyEdge(edge.kind);
    return { id: edge.id, source: edge.source, target: edge.target, type, data: { label } };
  });
  return { imported: [...imported], workflow: { ...doc.workflow, nodes: merged, edges: [...doc.workflow.edges, ...translated] } };
}

type CanvasContext = {
  projectId: string; name: string; theme: string; locale: Locale; saveStatus: string;
  defaults: DesktopPreferences['serviceAssignments']; textModel?: string; chatModels?: Array<{ id: string; name: string }>;
  models: Record<'generate' | 'edit' | 'video', ReturnType<typeof availableModels>>;
  save: (doc: WebWorkflow) => void; focused: () => void;
  settings: (section: SettingsSection) => void; back: () => void;
  selected: (id: string | null) => void; submitting: (value: boolean) => void;
  useStyleReference: (file: File) => Promise<void>;
  setLocale?: (locale: Locale) => void;
  toggleAgent?: () => void;
  toggleSidebar?: () => void;
  openCommunity?: () => void;
  openLibrary?: () => void;
};

function availableModels(profiles: NonNullable<DesktopPreferences['imageServices']>, kind: 'generate' | 'edit' | 'video') {
  return modelOptions(profiles, kind).map(option => ({ ...option, key: choiceKey(option.choice) }));
}

export function DesktopCanvas({ projectId, name, visible, doc, focusId, preferences, extraProfiles = [], cloudTextModel, cloudTextModels = [], status, apiRef, onChange, onFocused, onSettings, onBack, onSelect, onSubmitting, onUseStyleReference, onToggleAgent, onToggleSidebar, onOpenCommunity, onOpenLibrary }: {
  projectId: string; name: string; visible: boolean; doc: DesktopCanvasDocument; focusId?: string;
  preferences: DesktopPreferences | null; extraProfiles?: ImageServiceProfile[]; cloudTextModel?: string; cloudTextModels?: Array<{ id: string; name: string }>; status: string;
  apiRef?: MutableRefObject<DesktopCanvasApi | null>;
  onChange: (document: DesktopCanvasDocument) => void; onFocused: () => void; onSettings: (section: SettingsSection) => void;
  onBack: () => void; onSelect: (id: string | null) => void; onSubmitting: (value: boolean) => void;
  onUseStyleReference: (file: File) => Promise<void>;
  onToggleAgent?: () => void;
  onToggleSidebar?: () => void;
  onOpenCommunity?: () => void;
  onOpenLibrary?: () => void;
}) {
  const { locale, setLocale, t } = useI18n();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sent = useRef<WebWorkflow>();
  const models = useMemo(() => {
    const profiles = [...extraProfiles, ...(preferences?.imageServices ?? [])];
    return { generate: availableModels(profiles, 'generate'), edit: availableModels(profiles, 'edit'), video: availableModels(profiles, 'video') };
  }, [extraProfiles, locale, preferences?.imageServices]);
  const sync = useCallback(() => {
    const frame = frameRef.current?.contentWindow as (Window & { threesiWebCanvas?: DesktopCanvasApi & { flushSave?: () => void; sync: (context: CanvasContext, doc?: WebWorkflow, focusId?: string) => void } }) | null;
    if (!frame?.threesiWebCanvas) return;
    if (!visible) {
      frame.threesiWebCanvas.flushSave?.();
    }
    if (apiRef) {
      apiRef.current = Object.assign(frame.threesiWebCanvas, {
        getDocument: () => frameRef.current?.contentDocument ?? null,
      });
    }
    const changed = sent.current !== doc.workflow;
    sent.current = doc.workflow;
    frame.threesiWebCanvas.sync({
      projectId, name, theme: document.body.classList.contains('magic-theme-white') ? 'white' : 'black',
      locale, saveStatus: status, models, defaults: preferences?.serviceAssignments ?? {},
      textModel: cloudTextModel || (preferences?.services.agent?.configured ? preferences.services.agent.model : undefined),
      chatModels: cloudTextModels,
      save(workflow) {
        const copy = structuredClone(workflow);
        sent.current = copy;
        onChange({ imported: doc.imported, workflow: copy });
      },
      focused: onFocused, settings: onSettings, back: onBack, selected: onSelect, submitting: onSubmitting,
      useStyleReference: onUseStyleReference, setLocale, toggleAgent: onToggleAgent, toggleSidebar: onToggleSidebar, openCommunity: onOpenCommunity, openLibrary: onOpenLibrary,
    }, changed ? doc.workflow : undefined, visible ? focusId : undefined);
  }, [cloudTextModel, doc, focusId, locale, models, name, onBack, onChange, onFocused, onOpenCommunity, onOpenLibrary, onSelect, onSettings, onSubmitting, onToggleAgent, onToggleSidebar, onUseStyleReference, preferences, projectId, setLocale, status, visible]);
  useEffect(sync, [sync]);
  useEffect(() => {
    window.addEventListener('3si-canvas-ready', sync);
    return () => window.removeEventListener('3si-canvas-ready', sync);
  }, [sync]);
  useEffect(() => {
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [sync]);
  return <iframe ref={frameRef} className="fixed inset-0 z-40 h-full w-full border-0 bg-[var(--desktop-surface)]"
    title={t('无限画布', 'Infinite Canvas')} src="/desktop-canvas/" allowFullScreen hidden={!visible} onLoad={sync} />;
}
