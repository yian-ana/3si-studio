import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AgentPanel } from './components/AgentPanel';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { DesktopCanvas, mergeDesktopCanvas, type DesktopCanvasDocument } from './components/DesktopCanvas';
import { choiceKey, formatImageTaskTime, modelOptions } from './lib/imageServices';
import {
  bakeAnnotationsOnLiveImage,
  bakeMaterialPinsOnLiveImage,
  cropChannelDataUrl,
  describeSpatialAnchor,
  formatCircledNumber,
  generateCleanLineartFromImage,
  presetToAspectRatio,
  processLiveImageForRender,
  type LiveMaterialPin,
} from './lib/dccLiveImage';
import { estimateLocalDepthAndNormal } from './lib/localDepthNormal';
import type { AgentAttachment, AgentEntry, AgentProvider, CanvasImageJob, CanvasWorkflow, DccLiveFrame, DesktopSkill, ServiceModelChoice, SketchUpImport, SketchUpLink } from './types';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  Brush,
  Camera as CameraIcon,
  ChevronDown,
  ChevronLeft,
  CheckCircle2,
  Clapperboard,
  Download,
  Eye,
  Folder,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  ClipboardPaste,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Trash2,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { ThreeViewport, type EditorView, type MotionVideoStyle, type ViewportDisplay, type ViewportHandle } from './components/ThreeViewport';
import { DccLiveWorkspace, DCC_KEEP_VIEWPORT_DIRECTIVE, type VisibleLivePin } from './components/DccLiveWorkspace';
import { CameraMotionModal } from './components/CameraMotionModal';
import { CAMERA_MOTION_PRESETS, motionLabelWithDirection, sampleCameraMotionPose, type CameraMotionConfig } from './lib/cameraMotion';
import { DesktopProjects, type HomeTab } from './components/DesktopProjects';
import { CommunityView } from './components/CommunityView';
import { ResourceLibraryView } from './components/ResourceLibraryView';
import { LibraryPickerModal } from './components/LibraryPickerModal';
import { TrialAccount, TrialAccountButton, type TrialStatus } from './components/TrialAccount';
import { DesktopSettings, desktop, type DesktopPreferences, type SettingsSection } from './components/DesktopSettings';
import { blobAsDataUrl, downloadImageSource, getImageDimensions } from './lib/imageTools';
import { removeMaterialReferenceBackground } from './lib/materialBackgroundRemoval';
import { projectRepository } from './lib/projectRepository';
import { dedupeMaterialRegions, regionKey } from './lib/materialRegions';
import { CameraFramePreset, CameraState, CanvasEdge, CanvasNode, CanvasView, GeminiImageModel, GeminiImageSize, GeminiRenderMode, GenHistoryItem, MaterialBinding, MaterialCategory, MaterialRegion, ProjectRecord, ProjectSummary, ProjectWorkspace, PromptPresetCatalog, PromptPresetOption, PromptSelections, RenderCamera, RenderInputImages, RenderProvider, SceneObject, StructureGuideOptions, StylePromptAnalysisDraft, StyleReference, Vector3Tuple, ViewportAnnotationMode, ViewportAnnotations } from './types';
import type { RenderPromptMode } from './types';

interface ApiServiceStatus {
  protocol: string;
  protocolLabel: string;
  baseUrl: string;
  model: string;
  supportedModels?: GeminiImageModel[];
  keyConfigured: boolean;
  configured?: boolean;
  keySource: string;
}

interface ApiStatus {
  imageApi?: ApiServiceStatus;
  services: {
    gemini?: ApiServiceStatus;
    gpt?: ApiServiceStatus;
    renderer?: ApiServiceStatus;
    chat?: ApiServiceStatus;
    image?: ApiServiceStatus;
  };
}

interface AuthUser {
  id: string;
  username: string;
  role: string;
  enabled: boolean;
  balanceCents: number;
  balancePoints: number;
}

interface BillingEntry {
  id: string;
  type: string;
  amountPoints: number;
  balanceAfterPoints: number;
  description?: string;
  createdAt: string;
}

interface BillingData {
  user: AuthUser;
  entries: BillingEntry[];
}

interface PricingRule {
  key: string;
  label: string;
  pricePoints: number;
}

interface PreviewImage {
  title: string;
  image: string;
  fileName: string;
}

interface SelectOptionItem {
  value: string;
  label: string;
  disabled?: boolean;
}

const defaultCamera: CameraState = {
  position: [12, 12, 12],
  quaternion: [0, 0, 0, 1],
  focalLength: 50,
  nearClip: 0.01,
  projectionMode: 'perspective',
  rollQuarterTurns: 0,
};

const geminiAspectPresets: CameraFramePreset[] = ['16:10', '16:9', '21:9', '2:1', '5:3', '5:4', '3:2', '4:3', '1:1', '9:16'];
const gptAspectPresets: CameraFramePreset[] = ['16:9', '1:1', '9:16'];
const geminiAspectPresetSet = new Set<CameraFramePreset>(geminiAspectPresets);
const gptAspectPresetSet = new Set<CameraFramePreset>(gptAspectPresets);
const DEFAULT_GEMINI_MODEL: GeminiImageModel = 'gemini-3-pro-image-preview';
const DEFAULT_GPT_IMAGE_MODEL = 'gpt-image-2';
type RenderModel = GeminiImageModel | typeof DEFAULT_GPT_IMAGE_MODEL;
const renderModels: { value: RenderModel; label: string }[] = [
  { value: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image' },
  { value: 'gemini-3.1-flash-image-preview', label: 'Gemini 3.1 Flash Image' },
  { value: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image' },
  { value: DEFAULT_GPT_IMAGE_MODEL, label: 'GPT Image 2' },
];
const DEFAULT_RENDER_PROVIDER: RenderProvider = 'gemini';
const DEFAULT_RENDER_MODE: GeminiRenderMode = DEFAULT_GEMINI_MODEL;
const DEFAULT_FINAL_IMAGE_SIZE: GeminiImageSize = '2K';
const DEFAULT_STRUCTURE_GUIDES: StructureGuideOptions = { depth: true, normal: true, lineart: true, colorBlocks: true };
const MAX_MATERIAL_BINDINGS = 24;
const defaultPromptSelections: PromptSelections = {
  generationMode: 'normal_render',
  space: 'living_room',
  style: 'modern_light_french',
  lighting: 'warm_healing',
  weatherTime: '',
  exteriorView: 'none',
  artificialLight: '',
  cameraQuality: '',
  suffixPolicies: [],
};

function emptyViewportAnnotations(): ViewportAnnotations {
  return { strokes: [], texts: [] };
}

function normalizeViewportAnnotations(value: unknown): ViewportAnnotations {
  if (!value || typeof value !== 'object') return emptyViewportAnnotations();
  const input = value as Partial<ViewportAnnotations>;
  return {
    strokes: Array.isArray(input.strokes)
      ? input.strokes
        .filter((stroke) => stroke && typeof stroke === 'object' && Array.isArray(stroke.points))
        .map((stroke) => ({
          id: typeof stroke.id === 'string' ? stroke.id : crypto.randomUUID(),
          color: typeof stroke.color === 'string' ? stroke.color : '#ff2d2d',
          size: Number.isFinite(stroke.size) ? Math.max(1, Math.min(48, Number(stroke.size))) : 6,
          points: stroke.points
            .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
            .map((point) => ({ x: Math.max(0, Math.min(1, Number(point.x))), y: Math.max(0, Math.min(1, Number(point.y))) })),
        }))
      : [],
    texts: Array.isArray(input.texts)
      ? input.texts
        .filter((text) => text && typeof text === 'object')
        .map((text) => ({
          id: typeof text.id === 'string' ? text.id : crypto.randomUUID(),
          text: typeof text.text === 'string' ? text.text : '文字',
          x: Number.isFinite(text.x) ? Math.max(0, Math.min(1, Number(text.x))) : 0.5,
          y: Number.isFinite(text.y) ? Math.max(0, Math.min(1, Number(text.y))) : 0.5,
          color: typeof text.color === 'string' ? text.color : '#ff2d2d',
          fontSize: Number.isFinite(text.fontSize) ? Math.max(10, Math.min(96, Number(text.fontSize))) : 28,
        }))
      : [],
  };
}
const legacyPromptSelectionAliases = {
  generationMode: {
    space_with_material_board: 'normal_render',
    material_board_only: 'normal_render',
    custom_prompt: 'normal_render',
  },
  space: {
    bathroom: 'bright_bathroom',
    closed_cinema_room: 'multi_entertainment_room',
  },
  style: {
    quiet_luxury: 'modern_luxury',
    high_contrast_hotel: 'modern_luxury',
  },
  lighting: {
    overcast_diffuse: 'soft_warm',
    north_window_light: 'transparent_bright',
    sheer_curtain_sunlight: 'warm_healing',
    direct_sunlight: 'transparent_bright',
    mixed_warm_accent: 'warm_healing',
    full_artificial: 'refined_restrained',
  },
  exteriorView: {
    urban_highrise: 'city_skyline',
    street_view: 'street_trees',
  },
};
const MAX_MATERIAL_INSTRUCTION_LENGTH = 200;
const DEFAULT_CANVAS_VIEW: CanvasView = { x: 56, y: 76, zoom: 0.78 };

function modelForRenderMode(mode: GeminiRenderMode | string | undefined): GeminiImageModel {
  if (mode === 'gemini-3.1-flash-image-preview' || mode === 'gemini-2.5-flash-image') return mode;
  return DEFAULT_GEMINI_MODEL;
}

function imageSizeForRenderMode(mode: GeminiRenderMode, finalImageSize: GeminiImageSize, supported?: string[]): GeminiImageSize {
  if (mode === 'gemini-2.5-flash-image') return '1K';
  const valid = supported?.length ? supported : ['1K', '2K'];
  if (valid.includes(finalImageSize)) return finalImageSize;
  if (valid.includes('2K')) return '2K';
  return (valid[0] as GeminiImageSize) || DEFAULT_FINAL_IMAGE_SIZE;
}

function gptAspectRatioForCamera(camera: RenderCamera | null) {
  const frame = camera?.frame;
  if (frame?.mode === 'preset' && gptAspectPresetSet.has(frame.preset)) return frame.preset;
  return '16:9';
}

function gptSizeForFrame(camera: RenderCamera | null) {
  const aspectRatio = gptAspectRatioForCamera(camera);
  if (aspectRatio === '16:9') return '1536x864';
  if (aspectRatio === '9:16') return '864x1536';
  return '1024x1024';
}

const LIVE_ASPECT_PRESETS = ['16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16', '21:9'] as const;
type LiveAspectPreset = 'auto' | typeof LIVE_ASPECT_PRESETS[number];

function ratioStringToNumber(ratio: string): number | undefined {
  const parts = ratio.split(':').map(Number);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  return parts[0] / parts[1];
}

function resolveLiveAspectRatio(choice: LiveAspectPreset, width?: number, height?: number): typeof LIVE_ASPECT_PRESETS[number] {
  if (choice !== 'auto') return choice;
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return '16:9';
  const actual = w / h;
  let best: typeof LIVE_ASPECT_PRESETS[number] = '16:9';
  let bestDiff = Infinity;
  for (const preset of LIVE_ASPECT_PRESETS) {
    const target = ratioStringToNumber(preset) ?? 16 / 9;
    const diff = Math.abs(actual - target) / target;
    if (diff < bestDiff) {
      bestDiff = diff;
      best = preset;
    }
  }
  return best;
}

function aspectRatioForCamera(camera: RenderCamera | null) {
  const frame = camera?.frame;
  if (!frame) return undefined;
  if (frame.mode === 'preset') return frame.preset;
  return undefined;
}

function createCanvasRenderImage(taskId: string, image: string, rowIndex: number): CanvasNode {
  return { id: `${taskId}:result`, nodeType: 'image', source: 'render', taskId, kind: 'result',
    title: '3D 效果图', image, x: 80, y: 96 + rowIndex * 540 };
}

const DEFAULT_RENDER_PROMPT = '真实摄影作品，阴天漫射自然光，整体明亮通透，光比为1：1，材质真实，细节清晰，环境光从画面右侧进入，外景是自然景观';

function createEmptyWorkspace(promptSelections = defaultPromptSelections): ProjectWorkspace {
  return {
    modelBlob: null,
    backgroundBlob: null,
    sceneObjects: [],
    cameras: [],
    selectedCameraId: null,
    viewedCameraId: null,
    prompt: promptSelections.generationMode === 'normal_render' ? DEFAULT_RENDER_PROMPT : '',
    promptMode: 'auto',
    renderProvider: DEFAULT_RENDER_PROVIDER,
    renderMode: DEFAULT_RENDER_MODE,
    finalImageSize: DEFAULT_FINAL_IMAGE_SIZE,
    structureGuides: DEFAULT_STRUCTURE_GUIDES,
    promptSelections,
    styleReference: null,
    styleReferenceWeight: 0.6,
    stylePromptAnalysisDraft: null,
    activePage: 'config',
    activeMaterialCategory: 'hard',
    autoRemoveMaterialBackground: false,
    materialBindings: [],
    viewportAnnotations: emptyViewportAnnotations(),
    history: [],
    canvasNodes: [],
    canvasEdges: [],
    canvasView: DEFAULT_CANVAS_VIEW,
  };
}

function dimensionsForPreset(preset: CameraFramePreset) {
  const [width, height] = preset.split(':').map(Number);
  const ratio = width / height;
  return ratio >= 1
    ? { width: 1920, height: Math.round(1920 / ratio) }
    : { width: Math.round(1920 * ratio), height: 1920 };
}

function supportsAspectPreset(preset: CameraFramePreset) {
  return geminiAspectPresetSet.has(preset);
}

function hasActualImageDimensions(item: GenHistoryItem | null | undefined) {
  return Number.isFinite(item?.actualImageWidth)
    && Number.isFinite(item?.actualImageHeight)
    && Number(item?.actualImageWidth) > 0
    && Number(item?.actualImageHeight) > 0;
}

function actualImageMeets2K(item: GenHistoryItem | null | undefined) {
  return hasActualImageDimensions(item)
    && Math.max(Number(item?.actualImageWidth), Number(item?.actualImageHeight)) >= 2000;
}

function normalizeRollQuarterTurns(value: unknown): 0 | 1 | 2 | 3 {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return (((Math.round(value) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
}

function applyRollToQuaternion(quaternion: THREE.Quaternion, rollQuarterTurns: unknown) {
  const turns = normalizeRollQuarterTurns(rollQuarterTurns);
  if (!turns) return quaternion;
  return quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turns * Math.PI / 2));
}

function normalizeCameraState<T extends CameraState>(camera: T): T {
  return {
    ...camera,
    focalLength: Number.isFinite(camera.focalLength) && camera.focalLength > 0 ? camera.focalLength : defaultCamera.focalLength,
    nearClip: Number.isFinite(camera.nearClip) && camera.nearClip > 0 ? camera.nearClip : defaultCamera.nearClip,
    projectionMode: camera.projectionMode ?? defaultCamera.projectionMode,
    rollQuarterTurns: normalizeRollQuarterTurns(camera.rollQuarterTurns),
  };
}

function normalizeRenderCamera(camera: RenderCamera): RenderCamera {
  const normalized = normalizeCameraState(camera);
  const legacyFrame = normalized.frame as RenderCamera['frame'] & { mode?: string };
  const frame = legacyFrame?.mode === 'viewport' || legacyFrame?.mode === 'preset'
    ? normalized.frame
    : { mode: 'preset' as const, preset: '16:9' as const, ...dimensionsForPreset('16:9') };
  return {
    ...normalized,
    targetLocks: normalized.targetLocks ?? { sameHeight: false, sameX: false },
    frame,
  };
}

function normalizeSuffixPolicies(
  value: unknown,
  defaults: PromptSelections,
  availablePolicies: PromptPresetOption[] = [],
) {
  const validKeys = new Set(availablePolicies.map((option) => option.key));
  if (!validKeys.size) return [];
  const source = Array.isArray(value) && value.length ? value : defaults.suffixPolicies;
  return source.filter((key): key is string => typeof key === 'string' && validKeys.has(key));
}

function normalizePromptSelections(
  value: Partial<PromptSelections> | null | undefined,
  defaults = defaultPromptSelections,
  availableSuffixPolicies: PromptPresetOption[] = [],
): PromptSelections {
  const space = value?.space ?? defaults.space;
  const style = value?.style ?? defaults.style;
  const lighting = value?.lighting ?? defaults.lighting;
  const exteriorView = value?.exteriorView ?? defaults.exteriorView;
  const generationMode = value?.generationMode ?? defaults.generationMode;
  return {
    generationMode: legacyPromptSelectionAliases.generationMode[generationMode as keyof typeof legacyPromptSelectionAliases.generationMode] ?? generationMode,
    space: legacyPromptSelectionAliases.space[space as keyof typeof legacyPromptSelectionAliases.space] ?? space,
    style: legacyPromptSelectionAliases.style[style as keyof typeof legacyPromptSelectionAliases.style] ?? style,
    lighting: legacyPromptSelectionAliases.lighting[lighting as keyof typeof legacyPromptSelectionAliases.lighting] ?? lighting,
    weatherTime: value?.weatherTime ?? defaults.weatherTime,
    exteriorView: legacyPromptSelectionAliases.exteriorView[exteriorView as keyof typeof legacyPromptSelectionAliases.exteriorView] ?? exteriorView,
    artificialLight: value?.artificialLight ?? defaults.artificialLight,
    cameraQuality: value?.cameraQuality ?? defaults.cameraQuality,
    suffixPolicies: normalizeSuffixPolicies(value?.suffixPolicies, defaults, availableSuffixPolicies),
  };
}

function normalizeHistoryImageSize(item: GenHistoryItem): GeminiImageSize {
  if (item.imageSize === '4K') return '4K';
  return item.imageSize === '1K' || item.renderMode === 'preview' ? '1K' : '2K';
}

function normalizeStructureGuides(value: Partial<StructureGuideOptions> | null | undefined): StructureGuideOptions {
  return {
    depth: value?.depth ?? true,
    normal: value?.normal ?? true,
    lineart: value?.lineart ?? true,
    colorBlocks: value?.colorBlocks ?? true,
  };
}

function normalizeStyleReference(value: unknown): StyleReference | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as { image?: unknown; images?: unknown; weight?: unknown };
  const image = typeof input.image === 'string'
    ? input.image
    : Array.isArray(input.images) && typeof input.images[0] === 'string'
      ? input.images[0]
      : null;
  if (!image) return null;
  return {
    image,
    weight: typeof input.weight === 'number' ? input.weight : 0.6,
    mode: 'style',
  };
}

function isSameMaterialRegion(left: MaterialRegion, right: MaterialRegion) {
  return left.meshPath === right.meshPath && left.materialIndex === right.materialIndex;
}

function includesMaterialRegion(regions: MaterialRegion[], target: MaterialRegion) {
  return regions.some((region) => isSameMaterialRegion(region, target));
}

function materialCategoryLabel(category: MaterialCategory) {
  if (category === 'hard') return '硬装';
  if (category === 'soft') return '软装';
  return '灯带';
}

function fileFromClipboardItems(items: DataTransferItemList | readonly DataTransferItem[]) {
  for (const item of Array.from(items)) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (!file) continue;
    return new File([file], file.name || `clipboard-material-${Date.now()}.png`, {
      type: file.type || item.type,
      lastModified: file.lastModified || Date.now(),
    });
  }
  return null;
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('无法读取风格参考图。'));
    reader.readAsDataURL(file);
  });
}

async function optimizeModelFile(file: File, signal?: AbortSignal) {
  if (!file.name.toLowerCase().endsWith('.glb')) throw new Error('请选择单文件 .glb 模型。');
  const response = await fetch('/api/3d/models/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'model/gltf-binary' },
    body: file,
    signal,
  });
  if (!response.ok) throw new Error(await readApiErrorMessage(response, '模型优化失败，请检查 GLB 文件。'));
  const blob = await response.blob();
  if (!blob.size) throw new Error('模型优化失败：后端返回了空文件。');
  const model = new File([blob], file.name.replace(/\.glb$/i, '.optimized.glb'), { type: 'model/gltf-binary' });
  const originalSize = Number(response.headers.get('X-Original-Size') || file.size);
  const optimizedSize = Number(response.headers.get('X-Optimized-Size') || model.size);
  return { model, summary: `模型已优化：${formatFileSize(originalSize)} -> ${formatFileSize(optimizedSize)}` };
}

async function readStyleReferenceFile(file: File, weight: number): Promise<StyleReference> {
  return { image: await readFileAsDataUrl(file), weight, mode: 'style' };
}

async function validateReferenceImage(file: File) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const fourCC = (offset: number) => String.fromCharCode(...header.slice(offset, offset + 4));
  const mime = fourCC(0) === '\x89PNG' ? 'image/png'
    : header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff ? 'image/jpeg'
      : fourCC(0) === 'RIFF' && fourCC(8) === 'WEBP' ? 'image/webp' : undefined;
  const invalid = `无法读取参考图 ${file.name}。请选择有效的 PNG、JPG 或 WebP 文件。`;
  if (!mime) throw new Error(invalid);
  const image = new File([file], file.name, { type: mime });
  const bitmap = await createImageBitmap(image).catch(() => { throw new Error(invalid); });
  bitmap.close();
  return image;
}

function ensureTargetOffset(position: CameraState['position'], target: Vector3Tuple, distance = 0.01) {
  if (new THREE.Vector3().fromArray(position).distanceToSquared(new THREE.Vector3().fromArray(target)) < 0.0001) {
    target[2] = position[2] - Math.max(distance, 0.01);
  }
  return target;
}

function quaternionLookingAtTarget(
  position: CameraState['position'],
  target: Vector3Tuple,
  projectionMode: CameraState['projectionMode'],
  rollQuarterTurns: unknown = 0,
) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.fromArray(position);
  camera.lookAt(new THREE.Vector3().fromArray(target));
  if (projectionMode === 'two-point') {
    const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    rotation.x = 0;
    rotation.z = 0;
    camera.quaternion.setFromEuler(rotation);
  }
  applyRollToQuaternion(camera.quaternion, rollQuarterTurns);
  return camera.quaternion.toArray() as CameraState['quaternion'];
}

function isEditableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (
    target.matches('input, textarea, select, [data-custom-select]')
    || Boolean(target.closest('[data-custom-select]'))
    || target.isContentEditable
    || Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
  );
}

function SelectControl({
  value,
  options,
  onChange,
  disabled = false,
  className = '',
  ariaLabel,
  openAbove = false,
}: {
  value: string;
  options: SelectOptionItem[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  openAbove?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listboxIdRef = useRef(`select-${Math.random().toString(36).slice(2)}`);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex] ?? options[0];
  const initialHighlight = selectedOption?.disabled ? options.findIndex(option => !option.disabled) : selectedIndex;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) setHighlightedIndex(initialHighlight);
  }, [isOpen, initialHighlight]);

  const commitOption = useCallback((option: SelectOptionItem | undefined) => {
    if (!option || option.disabled) return;
    onChange(option.value);
    setIsOpen(false);
    buttonRef.current?.focus();
  }, [onChange]);

  const moveHighlight = useCallback((step: number) => {
    const enabled = options.flatMap((option, index) => option.disabled ? [] : [index]);
    if (!enabled.length) return;
    setHighlightedIndex(index => {
      const current = enabled.indexOf(index);
      return enabled[current === -1 ? (step > 0 ? 0 : enabled.length - 1)
        : (current + step + enabled.length) % enabled.length];
    });
  }, [options]);

  useEffect(() => {
    if (openAbove && isOpen && highlightedIndex >= 0) {
      document.getElementById(`${listboxIdRef.current}-${highlightedIndex}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [openAbove, isOpen, highlightedIndex]);

  return (
    <div ref={rootRef} className={`select-control ${isOpen ? 'open' : ''} ${className}`} data-custom-select
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false); }}>
      <button
        ref={buttonRef}
        type="button"
        className="select-control-button"
        disabled={disabled}
        role={ariaLabel ? 'combobox' : undefined}
        aria-label={ariaLabel}
        title={selectedOption?.label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxIdRef.current}
        aria-activedescendant={ariaLabel && isOpen && highlightedIndex >= 0 ? `${listboxIdRef.current}-${highlightedIndex}` : undefined}
        onClick={() => {
          if (!disabled) setIsOpen((open) => !open);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!isOpen) setIsOpen(true);
            else moveHighlight(1);
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!isOpen) setIsOpen(true);
            else moveHighlight(-1);
          }
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!isOpen) setIsOpen(true);
            else commitOption(options[highlightedIndex]);
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setIsOpen(false);
          }
        }}
      >
        <span className="min-w-0 flex-1 truncate text-left">{selectedOption?.label ?? ''}</span>
        <ChevronDown size={13} className="shrink-0" />
      </button>
      {isOpen && !disabled && (
        <div className={`select-control-menu ${openAbove ? 'select-control-menu-above' : ''}`}
          id={listboxIdRef.current} aria-label={ariaLabel} role="listbox" tabIndex={-1}>
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              id={`${listboxIdRef.current}-${index}`}
              disabled={option.disabled}
              tabIndex={ariaLabel ? -1 : undefined}
              aria-selected={option.value === value}
              title={openAbove ? option.label : undefined}
              className={`select-control-option${option.value === value ? ' selected' : ''}${index === highlightedIndex ? ' highlighted' : ''}`}
              onMouseEnter={() => { if (!option.disabled) setHighlightedIndex(index); }}
              onClick={() => commitOption(option)}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败，请检查后端状态。');
  return data;
}

async function readApiErrorMessage(response: Response, fallback: string) {
  try {
    const contentType = response.headers.get('Content-Type') ?? '';
    if (contentType.includes('application/json')) {
      const data = await response.json();
      return data.error || fallback;
    }
    const text = await response.text();
    return text || fallback;
  } catch {
    return fallback;
  }
}

function promptFromStyleAnalysisDraft(draft: StylePromptAnalysisDraft): string {
  const block = draft.insertable_prompt_block;
  const legacy = draft.reference_analysis;
  return [
    ['风格', draft.version === 'v4_style_only' ? block?.style_reference_prompt : legacy?.overall_style_direction],
    ['氛围', block?.atmosphere_prompt ?? legacy?.spatial_atmosphere],
    ['光影比', block?.light_shadow_ratio_prompt ?? legacy?.light_shadow_ratio],
  ].flatMap(([label, text]) => {
    if (typeof text !== 'string' || !text.trim()) return [];
    return [label + '\n' + text.trim().replace(/[。]+$/u, '') + '。'];
  }).join('\n\n');
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / (1024 ** exponent);
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

function Panel({
  title,
  center,
  hint,
  children,
  actions,
  blocked = false,
  className = '',
}: {
  title: React.ReactNode;
  center?: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  blocked?: boolean;
  className?: string;
}) {
  return (
    <section className={`work-panel ${className}`} ref={(node) => { if (node) node.inert = blocked; }}>
      <div className="panel-heading relative">
        <span>{title}</span>
        {center && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            {center}
          </div>
        )}
        <div className="flex items-center gap-2">
          {hint && <span className="text-zinc-600">{hint}</span>}
          {actions}
        </div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

function ApiSettingsModal({
  status,
  onClose,
  onSaved,
}: {
  status: ApiStatus | null;
  onClose: () => void;
  onSaved: (status: ApiStatus) => void;
}) {
  const geminiStatus = status?.services.gemini ?? status?.services.renderer;
  const gptStatus = status?.services.gpt ?? status?.services.chat;
  const [geminiBaseUrl, setGeminiBaseUrl] = useState(geminiStatus?.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [gptBaseUrl, setGptBaseUrl] = useState(gptStatus?.baseUrl ?? '');
  const [gptApiKey, setGptApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          services: {
            gemini: { baseUrl: geminiBaseUrl, apiKey: geminiApiKey },
            gpt: { baseUrl: gptBaseUrl, apiKey: gptApiKey },
          },
        }),
      });
      onSaved(await readApiResponse<ApiStatus>(response));
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '设置保存失败。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
      <form onSubmit={handleSave} className="w-full max-w-2xl overflow-hidden workbench-float rounded-lg border shadow-2xl">
        <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">API 设置</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">仅保留 Gemini 图像接口与 GPT 图像接口。</p>
          </div>
          <button type="button" onClick={onClose} className="icon-button-small" title="关闭"><X size={17} /></button>
        </div>

        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <section className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
              <h3 className="mb-3 text-xs font-semibold text-zinc-200">Gemini API</h3>
              <div className="space-y-3">
                <label className="field-label"><span>Base URL</span><input value={geminiBaseUrl} onChange={(event) => setGeminiBaseUrl(event.target.value)} className="field-control" required /></label>
                <label className="field-label"><span>API Key</span><input type="password" value={geminiApiKey} onChange={(event) => setGeminiApiKey(event.target.value)} className="field-control" placeholder={geminiStatus?.keyConfigured ? '留空保留已有 Key' : '输入 API Key'} /></label>
              </div>
            </section>
            <section className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
              <h3 className="mb-3 text-xs font-semibold text-zinc-200">GPT 图像 API</h3>
              <div className="space-y-3">
                <label className="field-label"><span>Base URL</span><input value={gptBaseUrl} onChange={(event) => setGptBaseUrl(event.target.value)} className="field-control" placeholder="OpenAI-compatible Images Base URL" /></label>
                <label className="field-label"><span>API Key</span><input type="password" value={gptApiKey} onChange={(event) => setGptApiKey(event.target.value)} className="field-control" placeholder={gptStatus?.keyConfigured ? '留空保留已有 Key' : '输入 API Key'} /></label>
                <label className="field-label"><span>固定模型</span><div className="field-control flex items-center text-zinc-300">{DEFAULT_GPT_IMAGE_MODEL}</div></label>
              </div>
            </section>
          </div>
          <div className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3 text-xs leading-relaxed text-zinc-400">
            <div>Gemini：{geminiStatus?.keyConfigured ? '已配置' : '未配置'} · {geminiStatus?.protocolLabel ?? 'Gemini 原生'}</div>
            <div>GPT 图像：{gptStatus?.keyConfigured ? '已配置' : '未配置'} · {DEFAULT_GPT_IMAGE_MODEL}</div>
          </div>

          {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-300">{error}</div>}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-4">
          <button type="button" onClick={onClose} className="secondary-button">取消</button>
          <button type="submit" disabled={saving} className="primary-button">
            {saving && <Loader2 size={15} className="animate-spin" />}
            保存设置
          </button>
        </div>
      </form>
    </div>
  );
}

function billingTypeLabel(entry: BillingEntry) {
  if (entry.type === 'manual') return entry.amountPoints >= 0 ? '充值' : '管理员扣除';
  if (entry.type === 'usage_debit') return 'AI 扣费';
  if (entry.type === 'usage_refund') return '失败退款';
  return entry.type || '流水';
}

function BillingDialog({
  data,
  isLoading,
  error,
  onClose,
}: {
  data: BillingData | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const entries = data?.entries ?? [];
  const rechargeOrders = entries.filter((entry) => entry.type === 'manual' && entry.amountPoints > 0);
  const renderEntry = (entry: BillingEntry) => {
    const amountText = `${entry.amountPoints >= 0 ? '+' : ''}${entry.amountPoints}`;
    return (
      <article key={entry.id} className="flex items-start justify-between gap-4 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-100">{billingTypeLabel(entry)}</div>
          <div className="mt-1 text-[11px] text-zinc-500">{new Date(entry.createdAt).toLocaleString()}</div>
          <div className="mt-1 truncate text-[11px] text-zinc-400">{entry.description || '无说明'}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-sm font-bold ${entry.amountPoints >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{amountText}</div>
          <div className="mt-1 text-[11px] text-zinc-500">余额 {entry.balanceAfterPoints}</div>
        </div>
      </article>
    );
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div>
            <div className="text-xs font-semibold text-zinc-500">当前积分</div>
            <div className="mt-1 text-3xl font-bold text-emerald-200">{data?.user.balancePoints ?? 0}</div>
          </div>
          <button type="button" onClick={onClose} className="icon-button-small" title="关闭"><X size={17} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-auto p-5">
          {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-300">{error}</div>}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">积分明细</h2>
            {isLoading ? <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">正在读取积分明细...</div> : entries.length ? entries.slice(0, 80).map(renderEntry) : <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">暂无积分明细</div>}
          </section>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">充值订单</h2>
            {isLoading ? <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">正在读取充值订单...</div> : rechargeOrders.length ? rechargeOrders.slice(0, 40).map(renderEntry) : <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">暂无充值订单</div>}
          </section>
        </div>
      </div>
    </div>
  );
}

function AuthDialog({
  message,
  onClose,
  onAuthenticated,
}: {
  message: string;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState(message);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSubmitting(true);
    setFeedback('');
    try {
      const response = await fetch(mode === 'login' ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await readApiResponse<{ ok: true; user: AuthUser }>(response);
      if (mode === 'register') {
        setFeedback('注册成功，请等待管理员启用并充值。');
        setMode('login');
        return;
      }
      onAuthenticated(data.user);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '请求失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      <section className="grid w-full max-w-2xl grid-cols-[0.9fr_1fr] overflow-hidden workbench-float rounded-xl border shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="auth-hero-panel flex min-h-[320px] flex-col justify-end p-7">
          <strong className="text-2xl font-bold text-zinc-100">登录</strong>
          <span className="mt-3 text-sm leading-6 text-zinc-400">查看 3D 项目、保存模型资产并调用 AI 渲染服务。</span>
        </div>
        <form className="relative grid content-center gap-4 p-7" onSubmit={submit}>
          <button type="button" className="icon-button-small absolute right-4 top-4" onClick={onClose} aria-label="关闭登录"><X size={16} /></button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`secondary-button h-9 ${mode === 'login' ? 'border-emerald-300/50 bg-emerald-400/15 text-emerald-100' : ''}`} onClick={() => { setMode('login'); setFeedback(''); }}>登录</button>
            <button type="button" className={`secondary-button h-9 ${mode === 'register' ? 'border-emerald-300/50 bg-emerald-400/15 text-emerald-100' : ''}`} onClick={() => { setMode('register'); setFeedback(''); }}>注册</button>
          </div>
          <label className="field-label">
            <span>用户名</span>
            <input className="field-control" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoFocus required />
          </label>
          <label className="field-label">
            <span>密码</span>
            <input className="field-control" value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" required />
          </label>
          <button type="submit" className="primary-button" disabled={isSubmitting}>{mode === 'login' ? '登录' : '注册'}</button>
          <div className={`min-h-5 text-xs leading-5 ${feedback.includes('成功') ? 'text-emerald-300' : 'text-red-300'}`}>{feedback}</div>
        </form>
      </section>
    </div>
  );
}

function magicThreeUrl() {
  return '/magic?view=3d';
}

function redirectToMagicThree() {
  window.location.href = magicThreeUrl();
}

export default function App() {
  const [modelBlob, setModelBlob] = useState<Blob | null>(null);
  const [backgroundBlob, setBackgroundBlob] = useState<Blob | null>(null);
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [sceneObjects, setSceneObjects] = useState<SceneObject[]>([]);
  const [cameras, setCameras] = useState<RenderCamera[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [viewedCameraId, setViewedCameraId] = useState<string | null>(null);
  const [lastViewedCameraId, setLastViewedCameraId] = useState<string | null>(null);
  const [editorView, setEditorView] = useState<EditorView>('perspective');
  const [displayMode, setDisplayMode] = useState<ViewportDisplay>('textured');
  const [showModelEdges, setShowModelEdges] = useState(false);
  const lastSolidMode = useRef<Exclude<ViewportDisplay, 'wireframe'>>('textured');
  const [cameraPlacement, setCameraPlacement] = useState<{ position: Vector3Tuple | null } | null>(null);
  const changeEditorView = useCallback((view: EditorView) => {
    setViewedCameraId(null);
    setCameraPlacement(null);
    setEditorView(view);
  }, []);
  const viewCamera = useCallback((id: string) => {
    setCameraPlacement(null);
    setEditorView('perspective');
    setSelectedCameraId(id);
    setViewedCameraId(id);
    setLastViewedCameraId(id);
  }, []);
  const [prompt, setPrompt] = useState(DEFAULT_RENDER_PROMPT);
  const [promptMode, setPromptMode] = useState<RenderPromptMode>('auto');
  const promptRef = useRef(prompt);
  promptRef.current = prompt;
  const [isGenerating, setIsGenerating] = useState(false);
  const [isOptimizingModel, setIsOptimizingModel] = useState(false);
  const [modelOptimizationSummary, setModelOptimizationSummary] = useState<string | null>(null);
  const [renderModelChoice, setRenderModelChoice] = useState<RenderModel | null>(null);
  const [renderServiceChoice, setRenderServiceChoice] = useState<ServiceModelChoice | null>(null);
  const [agentProvider, setAgentProvider] = useState<AgentProvider | null>(null);
  const [libraryAgentProvider, setLibraryAgentProvider] = useState<AgentProvider | null>(null);
  const [cloudAgentModel, setCloudAgentModel] = useState<string>('');
  const [desktopSkills, setDesktopSkills] = useState<DesktopSkill[]>([]);
  const [activeSkillId, setActiveSkillId] = useState<string | null>(null);
  const [libraryPickerMode, setLibraryPickerMode] = useState<'background' | 'material' | null>(null);
  const [homeTab, setHomeTab] = useState<HomeTab>('projects');
  const [workspaceSidebarOpen, setWorkspaceSidebarOpen] = useState(false);
  const [workspaceSidebarQuery, setWorkspaceSidebarQuery] = useState('');
  const [workspaceModal, setWorkspaceModal] = useState<'community' | 'library' | null>(null);
  const loadDesktopSkills = useCallback(async () => {
    if (!desktop) return;
    try {
      const response = await fetch('/api/desktop/skills');
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data.skills)) setDesktopSkills(data.skills);
    } catch {}
  }, [desktop]);
  const [finalImageSize, setFinalImageSize] = useState<GeminiImageSize>(DEFAULT_FINAL_IMAGE_SIZE);
  const [structureGuides, setStructureGuides] = useState<StructureGuideOptions>(DEFAULT_STRUCTURE_GUIDES);
  const [promptPresetCatalog, setPromptPresetCatalog] = useState<PromptPresetCatalog | null>(null);
  const [promptSelections, setPromptSelections] = useState<PromptSelections>(defaultPromptSelections);
  const sameSpaceReference = promptSelections.generationMode === 'same_space_angles';
  const [styleReference, setStyleReference] = useState<StyleReference | null>(null);
  const styleReferenceRef = useRef(styleReference);
  styleReferenceRef.current = styleReference;
  const [styleReferenceWeight, setStyleReferenceWeight] = useState(0.6);
  const [stylePromptAnalysisDraft, setStylePromptAnalysisDraft] = useState<StylePromptAnalysisDraft | null>(null);
  const [stylePromptAppliedText, setStylePromptAppliedText] = useState<string | null>(null);
  const [isAnalyzingStyleReference, setIsAnalyzingStyleReference] = useState(false);
  const [stylePromptAnalysisStatus, setStylePromptAnalysisStatus] = useState('');
  const [activePage, setActivePage] = useState<'config' | 'output'>('config');
  const [activeMaterialCategory, setActiveMaterialCategory] = useState<MaterialCategory>('hard');
  const [autoRemoveMaterialBackground, setAutoRemoveMaterialBackground] = useState(false);
  const [isRemovingMaterialBackground, setIsRemovingMaterialBackground] = useState(false);
  const [materialBackgroundRemovalProgress, setMaterialBackgroundRemovalProgress] = useState<string | null>(null);
  const [isMaterialBindingMode, setIsMaterialBindingMode] = useState(false);
  const [selectedMaterialRegions, setSelectedMaterialRegions] = useState<MaterialRegion[]>([]);
  const [highlightedBindingId, setHighlightedBindingId] = useState<string | null>(null);
  const [materialBindings, setMaterialBindings] = useState<MaterialBinding[]>([]);
  const [regionDialogBindingId, setRegionDialogBindingId] = useState<string | null>(null);
  const [regionMaskPreview, setRegionMaskPreview] = useState<string | null>(null);
  const [history, setHistory] = useState<GenHistoryItem[]>([]);
  const [isHistoryDialogOpen, setIsHistoryDialogOpen] = useState(false);
  const [isPromptDialogOpen, setIsPromptDialogOpen] = useState(false);
  const [promptPreviewTab, setPromptPreviewTab] = useState<'prompt' | 'json'>('prompt');
  const [promptPreview, setPromptPreview] = useState<{ request: string; text?: string; error?: string } | null>(null);
  const [promptCopyStatus, setPromptCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [previewImage, setPreviewImage] = useState<PreviewImage | null>(null);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Set<string>>(() => new Set());
  const [canvasNodes, setCanvasNodes] = useState<CanvasNode[]>([]);
  const [canvasEdges, setCanvasEdges] = useState<CanvasEdge[]>([]);
  const [canvasView, setCanvasView] = useState<CanvasView>(DEFAULT_CANVAS_VIEW);
  const [webCanvas, setWebCanvas] = useState<DesktopCanvasDocument>();
  const webCanvasRef = useRef<DesktopCanvasDocument>();
  const [canvasOpened, setCanvasOpened] = useState(false);
  const webCanvasSubmissions = useRef(0);
  const setWebCanvasSubmitting = useCallback((busy: boolean) => {
    webCanvasSubmissions.current += busy ? 1 : -1;
  }, []);
  const changeWebCanvas = useCallback((document: DesktopCanvasDocument) => {
    webCanvasRef.current = document;
    setWebCanvas(document);
  }, []);
  const [canvasFocus, setCanvasFocus] = useState<{ nodeId: string; relatedNodeIds?: string[] } | null>(null);
  const workflowControllers = useRef(new Map<string, AbortController>());
  const [selectedCanvasImageId, setSelectedCanvasImageId] = useState<string | null>(null);
  const canvasJobPending = useRef(false);
  useEffect(() => {
    if (activePage !== 'output') setSelectedCanvasImageId(null);
    else setCanvasOpened(true);
  }, [activePage]);
  const clearCanvasFocus = useCallback(() => setCanvasFocus(null), []);
  const [viewportAnnotations, setViewportAnnotations] = useState<ViewportAnnotations>(() => emptyViewportAnnotations());
  const [annotationMode, setAnnotationMode] = useState<ViewportAnnotationMode>('none');
  const [annotationColor, setAnnotationColor] = useState('#ef4444');
  const [annotationSize, setAnnotationSize] = useState(6);
  const [annotationFontSize, setAnnotationFontSize] = useState(15);
  const [error, setError] = useState<string | null>(null);
  const [apiStatus, setApiStatus] = useState<ApiStatus | null>(null);
  const [desktopPreferences, setDesktopPreferences] = useState<DesktopPreferences | null>(null);
  const [trialStatus, setTrialStatus] = useState<TrialStatus>({ required: false });
  const [trialReady, setTrialReady] = useState<boolean>(() => !desktop?.getTrialStatus);
  const [trialOpen, setTrialOpen] = useState(false);
  const refreshTrial = useCallback(async () => {
    if (!desktop?.getTrialStatus) {
      setTrialReady(true);
      return;
    }
    try {
      setTrialStatus(await desktop.getTrialStatus());
    } catch (failure) {
      setTrialStatus((prev) => ({
        ...prev,
        required: true,
        error: failure instanceof Error ? failure.message : '无法验证 3SI 账号状态，请检查网络后重试。',
      }));
    } finally {
      setTrialReady(true);
    }
  }, []);
  useEffect(() => {
    if (!desktop?.getTrialStatus) return;
    const update = () => void refreshTrial();
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshTrial]);
  const commercialMode = Boolean(desktopPreferences?.commercialMode);
  const isTrialLocked = Boolean(desktop && commercialMode && (!trialReady || (trialStatus.required && trialStatus.license?.state !== 'active')));
  useEffect(() => {
    if (isTrialLocked) return;
    void loadDesktopSkills();
  }, [isTrialLocked, loadDesktopSkills]);
  const [desktopSettingsSection, setDesktopSettingsSection] = useState<SettingsSection | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentEntries, setAgentEntries] = useState<AgentEntry[]>([]);
  const [libraryAgentEntries, setLibraryAgentEntries] = useState<AgentEntry[]>([]);
  const [sketchUpLink, setSketchUpLink] = useState<SketchUpLink>();
  const modelEdgesUrl = sketchUpLink?.hasModelEdges && sketchUpLink.nativeAssetId
    ? `/api/project-assets/${encodeURIComponent(sketchUpLink.nativeAssetId)}/edges.gltf` : null;
  const [sketchUpSyncing, setSketchUpSyncing] = useState(false);
  const [sketchUpNotice, setSketchUpNotice] = useState('');
  const [dccLiveFrame, setDccLiveFrame] = useState<DccLiveFrame | null>(null);
  const [dccLiveActive, setDccLiveActive] = useState(false);
  const [dccLiveRefreshing, setDccLiveRefreshing] = useState(false);
  const [dccGuideLoading, setDccGuideLoading] = useState(false);
  const [dccKeepViewportPrompt, setDccKeepViewportPrompt] = useState(true);
  const [dccAutoCaptureOnRender, setDccAutoCaptureOnRender] = useState(true);
  const [dccAspectRatio, setDccAspectRatio] = useState<LiveAspectPreset>('auto');
  const [dccCameraChangedNotice, setDccCameraChangedNotice] = useState(false);
  const [replacingBindingId, setReplacingBindingId] = useState<string | null>(null);
  const [hoveredBindingId, setHoveredBindingId] = useState<string | null>(null);
  const [cameraMotionOpen, setCameraMotionOpen] = useState(false);
  const [motionPreviewing, setMotionPreviewing] = useState(false);
  const [motionRecording, setMotionRecording] = useState(false);
  const [motionProgress, setMotionProgress] = useState(0);
  const [orbitCenter, setOrbitCenter] = useState<Vector3Tuple | null>(null);
  const [isPickingOrbitCenter, setIsPickingOrbitCenter] = useState(false);
  const dccLiveSeqRef = useRef(0);
  const dccLastCameraSigRef = useRef('');
  const showMissingModelEdges = useCallback(() => {
    setSketchUpNotice(sketchUpLink?.hasModelEdges === false
      ? '这个模型没有可显示的 SketchUp 边线。'
      : '这个项目还没有边线。回到项目库，重新拖入原来的 SKP 一次即可补齐。');
  }, [sketchUpLink?.hasModelEdges]);
  const manualSkp = useRef<AbortController | null>(null);
  const [guidePreview, setGuidePreview] = useState<RenderInputImages | null>(null);
  const [readyModelUrl, setReadyModelUrl] = useState<string | null>(null);
  const sketchUpPending = useRef(false);
  const agentPending = useRef(false);
  const [projectScreen, setProjectScreen] = useState<'home' | 'workspace'>('home');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [authDialogMessage, setAuthDialogMessage] = useState('');
  const [isBillingOpen, setIsBillingOpen] = useState(false);
  const [billingData, setBillingData] = useState<BillingData | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [isBillingLoading, setIsBillingLoading] = useState(false);
  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [pricingLoadFailed, setPricingLoadFailed] = useState(false);
  const activeImageApiStatus = apiStatus?.services?.image ?? apiStatus?.imageApi ?? apiStatus?.services?.gemini ?? apiStatus?.services?.renderer;
  const cloudProfiles = useMemo(() => {
    if (trialStatus.license?.state !== 'active' || !trialStatus.models?.length) return [];
    const byPurpose = (purpose: 'render' | 'generate' | 'edit' | 'video') =>
      trialStatus.models!.filter(model => model.purposes.includes(purpose));
    const list: import('./types').ImageServiceProfile[] = [];
    for (const purpose of ['render', 'generate', 'edit', 'video'] as const) {
      const matched = byPurpose(purpose);
      if (!matched.length) continue;
      const modelLabels: Record<string, string> = {};
      const modelCapabilities: Record<string, import('./types').ModelCapabilities> = {};
      const modelPricing: NonNullable<import('./types').ImageServiceProfile['modelPricing']> = {};
      for (const m of matched) {
        modelLabels[m.id] = m.name;
        if (m.capabilities) modelCapabilities[m.id] = m.capabilities;
        modelPricing[m.id] = {
          pricingMode: m.pricingMode,
          costPoints: m.costPoints,
          costPoints1k: m.costPoints1k ?? null,
          costPointsPerSecond: m.costPointsPerSecond ?? null,
        };
      }
      list.push({
        id: '3si-cloud',
        name: '3SI',
        protocol: purpose === 'video' ? 'video' : 'gemini',
        models: matched.map(m => m.id),
        purposes: [purpose],
        configured: true,
        modelLabels,
        modelCapabilities,
        modelPricing,
      });
    }
    return list;
  }, [trialStatus.license?.state, trialStatus.models]);
  const imageProfiles = [...cloudProfiles, ...(desktopPreferences?.imageServices ?? [])];
  const cloudRenderModels = trialStatus.models?.filter(model => model.purposes.includes('render')) ?? [];
  const cloudChoice = cloudRenderModels.length
    ? { serviceId: '3si-cloud', model: cloudRenderModels[0].id }
    : trialStatus.render ? { serviceId: '3si-cloud', model: trialStatus.render.model } : null;
  const configuredRenderOptions = modelOptions(imageProfiles, 'render');
  if (cloudChoice && !configuredRenderOptions.some(item => choiceKey(item.choice) === choiceKey(cloudChoice))) {
    configuredRenderOptions.unshift({
      choice: cloudChoice,
      label: `3SI Cloud · ${cloudChoice.model}`,
      serviceName: '3SI Cloud',
      protocol: 'gemini',
      capabilities: { kind: 'image', resolutions: ['1K', '2K'], defaultResolution: '2K', aspectRatios: ['16:9', '4:3', '3:2', '1:1', '9:16'], defaultAspectRatio: '16:9', maxReferences: 14 },
      pricing: trialStatus.render ? { pricingMode: 'fixed', costPoints: trialStatus.render.costPoints } : null,
    });
  }
  const projectRenderChoice = renderServiceChoice ?? (renderModelChoice
    ? { serviceId: renderModelChoice === DEFAULT_GPT_IMAGE_MODEL ? 'gpt' : 'render', model: renderModelChoice } : null);
  const defaultRenderChoice = desktopPreferences?.serviceAssignments?.render ?? cloudChoice;
  const activeRenderChoice = projectRenderChoice ?? defaultRenderChoice;
  const activeRenderOption = configuredRenderOptions.find(item => choiceKey(item.choice) === choiceKey(activeRenderChoice));
  const activeRenderResolutions = (activeRenderOption?.capabilities?.resolutions?.filter(
    (r): r is GeminiImageSize => r === '1K' || r === '2K' || r === '4K',
  ) ?? ['1K', '2K']);
  const activeRenderDefaultRes = (activeRenderResolutions.includes(activeRenderOption?.capabilities?.defaultResolution as GeminiImageSize)
    ? activeRenderOption?.capabilities?.defaultResolution as GeminiImageSize
    : activeRenderResolutions.includes('2K') ? '2K' : activeRenderResolutions[0] ?? '2K');
  const activeCloudRenderModel = activeRenderChoice?.serviceId === '3si-cloud'
    ? trialStatus.models?.find(m => m.id === activeRenderChoice.model) ?? null
    : null;
  useEffect(() => {
    if (!activeRenderResolutions.includes(finalImageSize)) {
      setFinalImageSize(activeRenderDefaultRes);
    }
  }, [activeRenderDefaultRes, activeRenderResolutions.join(','), finalImageSize]);
  const renderModel = desktop ? activeRenderChoice?.model ?? renderModelChoice ?? modelForRenderMode(desktopPreferences?.services.render.model) : DEFAULT_GEMINI_MODEL;
  const officialGoogleRender = activeRenderOption?.protocol === 'google';
  const officialOpenAiRender = activeRenderOption?.protocol === 'openai';
  const renderProvider: RenderProvider = (activeRenderOption ? activeRenderOption.protocol === 'gpt' || officialOpenAiRender : renderModel === DEFAULT_GPT_IMAGE_MODEL) ? 'gpt' : 'gemini';
  const useLegacyGptFrame = renderProvider === 'gpt' && !officialOpenAiRender;
  const renderMode = modelForRenderMode(renderModel);
  const activeImageApiConfigured = desktop
    ? Boolean(activeRenderOption)
    : Boolean(activeImageApiStatus?.configured ?? activeImageApiStatus?.keyConfigured);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [isProjectsLoading, setIsProjectsLoading] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [currentProjectName, setCurrentProjectName] = useState('');
  useEffect(() => {
    document.title = projectScreen === 'workspace' && currentProjectName ? `3SI · ${currentProjectName}` : '3SI';
  }, [currentProjectName, projectScreen]);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const pricingByKey = useMemo(() => new Map(pricingRules.map((rule) => [rule.key, rule.pricePoints])), [pricingRules]);
  const renderCostPoints = pricingByKey.get('three_d_image') ?? null;
  const renderBalanceInsufficient = renderCostPoints !== null
    && Boolean(authUser)
    && authUser?.role !== 'admin'
    && (authUser?.balancePoints ?? 0) < renderCostPoints;
  const renderCostText = pricingLoadFailed
    ? '积分读取失败'
    : renderCostPoints === null
      ? '读取积分...'
      : renderBalanceInsufficient
        ? `余额不足，需 ${renderCostPoints} 积分`
        : `需 ${renderCostPoints} 积分`;

  const viewportRef = useRef<ViewportHandle>(null);
  const desktopSaveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const desktopRenderPending = useRef(false);
  const desktopAnalysisPending = useRef(false);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const styleReferenceInputRef = useRef<HTMLInputElement>(null);
  const materialReferenceInputRef = useRef<HTMLInputElement>(null);
  const cameraSequence = useRef(0);
  const activeProjectRef = useRef<Omit<ProjectRecord, 'workspace'> | null>(null);
  const isWorkspaceReadyRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const routeHandledRef = useRef(false);
  const selectedCamera = useMemo(() => cameras.find((camera) => camera.id === selectedCameraId) ?? null, [cameras, selectedCameraId]);
  const viewedCamera = useMemo(() => cameras.find((camera) => camera.id === viewedCameraId) ?? null, [cameras, viewedCameraId]);
  const activeAspectPresets = useLegacyGptFrame ? gptAspectPresets : officialGoogleRender
    ? geminiAspectPresets.filter(preset => !['16:10', '2:1', '5:3'].includes(preset)) : geminiAspectPresets;
  const visibleMaterialBindings = useMemo(
    () => materialBindings.filter((binding) => binding.category === activeMaterialCategory),
    [activeMaterialCategory, materialBindings],
  );
  const imageHistory = useMemo(() => history.filter((item) => Boolean(item.generatedImage)), [history]);
  const latestImageHistoryItem = imageHistory[0] ?? null;
  const regionDialogBinding = useMemo(
    () => materialBindings.find((binding) => binding.id === regionDialogBindingId) ?? null,
    [materialBindings, regionDialogBindingId],
  );
  const highlightedBinding = visibleMaterialBindings.find((binding) => binding.id === highlightedBindingId);
  const pinNumberByBindingId = useMemo(() => {
    const map = new Map<string, number>();
    let seq = 0;
    for (const binding of materialBindings) {
      if (binding.regions.some((r) => r.meshPath.startsWith('dcc-pin:'))) {
        seq += 1;
        map.set(binding.id, seq);
      }
    }
    return map;
  }, [materialBindings]);
  const visibleLivePins = useMemo<VisibleLivePin[]>(() => {
    const pins: VisibleLivePin[] = [];
    let maxPin = 0;
    for (const binding of materialBindings) {
      const pinNo = pinNumberByBindingId.get(binding.id);
      if (!pinNo) continue;
      maxPin = Math.max(maxPin, pinNo);
      const active = highlightedBindingId === binding.id || hoveredBindingId === binding.id;
      for (const region of binding.regions) {
        if (!region.meshPath.startsWith('dcc-pin:')) continue;
        const rx = region.pinX ?? 0.5;
        const ry = region.pinY ?? 0.5;
        pins.push({
          id: region.meshPath,
          bindingId: binding.id,
          number: pinNo,
          targetX: rx,
          targetY: ry,
          labelX: region.pinLabelX ?? Math.min(0.92, Math.max(0.02, rx - 0.02)),
          labelY: region.pinLabelY ?? Math.max(0.03, ry - 0.08),
          objectName: binding.objectName,
          active,
          bound: true,
        });
      }
    }
    const pendingPinNo = maxPin + 1;
    for (const region of selectedMaterialRegions) {
      if (!region.meshPath.startsWith('dcc-pin:')) continue;
      const rx = region.pinX ?? 0.5;
      const ry = region.pinY ?? 0.5;
      pins.push({
        id: region.meshPath,
        number: pendingPinNo,
        targetX: rx,
        targetY: ry,
        labelX: region.pinLabelX ?? Math.min(0.92, Math.max(0.02, rx - 0.02)),
        labelY: region.pinLabelY ?? Math.max(0.03, ry - 0.08),
        active: true,
        bound: false,
      });
    }
    return pins;
  }, [highlightedBindingId, hoveredBindingId, materialBindings, pinNumberByBindingId, selectedMaterialRegions]);
  const previewRegions = regionDialogBinding?.regions;
  useEffect(() => {
    if (!previewRegions || previewRegions.some((r) => r.meshPath.startsWith('dcc-pin:'))) {
      setRegionMaskPreview(null);
      return;
    }
    try {
      setRegionMaskPreview(viewportRef.current?.captureMaterialMask(previewRegions) ?? null);
    } catch {
      setRegionMaskPreview(null);
    }
  }, [previewRegions, viewedCamera]);

  const openAuthDialog = useCallback((message = '登录后才能继续操作') => {
    setAuthDialogMessage(message);
  }, []);

  const requireAuth = useCallback((message = '登录后才能继续操作') => {
    if (authUser) return true;
    openAuthDialog(message);
    return false;
  }, [authUser, openAuthDialog]);

  const handleAuthenticated = useCallback((user: AuthUser) => {
    setAuthUser(user);
    setIsAuthChecked(true);
    setAuthDialogMessage('');
  }, []);

  useEffect(() => {
    if (!useLegacyGptFrame) return;
    const cameraIds = new Set([selectedCameraId, viewedCameraId].filter(Boolean));
    if (!cameraIds.size) return;
    const needsNormalize = cameras.some((camera) => (
      cameraIds.has(camera.id) && !(camera.frame.mode === 'preset' && gptAspectPresetSet.has(camera.frame.preset))
    ));
    if (!needsNormalize) return;
    setCameras((items) => items.map((camera) => {
      if (!cameraIds.has(camera.id) || (camera.frame.mode === 'preset' && gptAspectPresetSet.has(camera.frame.preset))) {
        return camera;
      }
      return { ...camera, frame: { mode: 'preset', preset: '16:9', ...dimensionsForPreset('16:9') } };
    }));
    setError('GPT 图像渲染仅支持 16:9、1:1、9:16，已切换为 16:9。');
  }, [cameras, useLegacyGptFrame, selectedCameraId, viewedCameraId]);

  useEffect(() => {
    const preventBrowserFileOpen = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
    };
    window.addEventListener('dragover', preventBrowserFileOpen);
    window.addEventListener('drop', preventBrowserFileOpen);
    return () => {
      window.removeEventListener('dragover', preventBrowserFileOpen);
      window.removeEventListener('drop', preventBrowserFileOpen);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (agentPending.current || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
        || document.querySelector('dialog[open]')) return;
      if (projectScreen !== 'workspace' || activePage !== 'config' || annotationMode !== 'none' || isGenerating
        || isHistoryDialogOpen || isPromptDialogOpen || guidePreview || previewImage) return;
      const onDisplayMenu = event.target instanceof HTMLSelectElement &&
        event.target.getAttribute('aria-label') === '视口显示模式';
      if (event.code === 'F4' && sketchUpLink?.nativeAssetId && (!isEditableTarget(event.target) || onDisplayMenu)) {
        event.preventDefault();
        if (!modelEdgesUrl) showMissingModelEdges();
        else if (displayMode === 'wireframe') {
          setDisplayMode(lastSolidMode.current);
          setShowModelEdges(true);
        } else setShowModelEdges(show => !show);
        return;
      }
      if (isEditableTarget(event.target)) return;
      const view = ({ KeyT: 'top', KeyF: 'front', KeyL: 'left', KeyP: 'perspective' } as Record<string, EditorView>)[event.code];
      if (view) {
        event.preventDefault();
        changeEditorView(view);
        return;
      }
      if (event.code === 'F3') {
        event.preventDefault();
        setDisplayMode(mode => mode === 'wireframe' ? lastSolidMode.current : 'wireframe');
      }
      if (event.code === 'Escape' && cameraPlacement) {
        event.preventDefault();
        setCameraPlacement(null);
      }
      if (event.code === 'KeyC') {
        const target = cameras.find(camera => camera.id === selectedCameraId) ?? cameras[0];
        if (!target) return;
        event.preventDefault();
        viewCamera(target.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePage, annotationMode, cameraPlacement, cameras, changeEditorView, displayMode, guidePreview, isGenerating,
    isHistoryDialogOpen, isPromptDialogOpen, modelEdgesUrl, previewImage, projectScreen, selectedCameraId,
    showMissingModelEdges, sketchUpLink?.nativeAssetId, viewCamera]);

  useEffect(() => {
    if (isTrialLocked) return;
    fetch('/api/auth/me')
      .then((response) => readApiResponse<{ authenticated: boolean; user?: AuthUser }>(response))
      .then((data) => setAuthUser(data.user ?? null))
      .catch(() => setAuthUser(null))
      .finally(() => setIsAuthChecked(true));
    if (!desktop) fetch('/api/pricing')
      .then((response) => readApiResponse<{ pricing: PricingRule[] }>(response))
      .then((data) => {
        setPricingRules(data.pricing ?? []);
        setPricingLoadFailed(false);
      })
      .catch(() => {
        setPricingRules([]);
        setPricingLoadFailed(true);
      });
    fetch('/api/3d/prompt-presets')
      .then((response) => readApiResponse<PromptPresetCatalog>(response))
      .then((catalog) => {
        setPromptPresetCatalog(catalog);
      })
      .catch(() => setPromptPresetCatalog(null));
  }, [isTrialLocked]);

  const loadDesktopPreferences = useCallback(async () => {
    if (desktop) setDesktopPreferences(await desktop.getSettings());
  }, []);

  useEffect(() => {
    void loadDesktopPreferences().catch(() => {});
  }, [loadDesktopPreferences]);

  useEffect(() => desktop?.onClaudeStatus(status => {
    setDesktopPreferences(current => current ? { ...current, claude: status } : current);
  }), []);

  useEffect(() => {
    if (!promptPresetCatalog) return;
    setPromptSelections((current) => (
      normalizePromptSelections(current, promptPresetCatalog.defaults, promptPresetCatalog.suffixPolicies)
    ));
  }, [promptPresetCatalog]);

  useEffect(() => {
    if (desktop) return;
    if (!currentProjectId) {
      setApiStatus(null);
      return;
    }
    fetch(`/api/status?projectId=${encodeURIComponent(currentProjectId)}`)
      .then((response) => readApiResponse<ApiStatus>(response))
      .then(setApiStatus)
      .catch(() => setApiStatus(null));
  }, [currentProjectId]);

  useEffect(() => {
    if (desktop || !authUser) return;
    fetch('/api/pricing')
      .then((response) => readApiResponse<{ pricing: PricingRule[] }>(response))
      .then((data) => {
        setPricingRules(data.pricing ?? []);
        setPricingLoadFailed(false);
      })
      .catch(() => {
        setPricingRules([]);
        setPricingLoadFailed(true);
      });
  }, [authUser]);

  useEffect(() => {
    const nextUrl = modelBlob ? URL.createObjectURL(modelBlob) : null;
    setModelUrl(nextUrl ?? (sketchUpLink?.nativeAssetId ? `/api/project-assets/${encodeURIComponent(sketchUpLink.nativeAssetId)}/scene.gltf` : null));
    return () => {
      if (nextUrl) URL.revokeObjectURL(nextUrl);
    };
  }, [modelBlob, sketchUpLink?.nativeAssetId]);

  useEffect(() => {
    const nextUrl = backgroundBlob ? URL.createObjectURL(backgroundBlob) : null;
    setBackgroundUrl(nextUrl);
    return () => {
      if (nextUrl) URL.revokeObjectURL(nextUrl);
    };
  }, [backgroundBlob]);

  const loadProjects = useCallback(async () => {
    setIsProjectsLoading(true);
    setProjectError(null);
    try {
      setProjects(await projectRepository.listProjects());
    } catch (loadError) {
      setProjectError(loadError instanceof Error ? loadError.message : '无法读取本地项目。');
    } finally {
      setIsProjectsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isTrialLocked || !isAuthChecked) return;
    if (authUser) {
      void loadProjects();
    } else {
      setProjects([]);
      setProjectError(desktop ? '无法连接本地项目服务，请重新打开软件。' : null);
      setIsProjectsLoading(false);
    }
  }, [authUser, isAuthChecked, isTrialLocked, loadProjects]);

  const collectWorkspace = useCallback((): ProjectWorkspace => ({
    ...(desktop ? { agentEntries } : {}),
    agentProvider,
    renderModel: renderModelChoice,
    renderChoice: renderServiceChoice,
    sketchUpLink,
    modelBlob,
    backgroundBlob,
    sceneObjects,
    cameras,
    selectedCameraId,
    viewedCameraId,
    lastViewedCameraId,
    prompt,
    promptMode,
    renderProvider,
    renderMode,
    finalImageSize,
    structureGuides,
    promptSelections,
    styleReference,
    styleReferenceWeight,
    stylePromptAnalysisDraft,
    stylePromptAppliedText,
    activePage,
    activeMaterialCategory,
    autoRemoveMaterialBackground,
    materialBindings,
    viewportAnnotations,
    history,
    canvasNodes,
    canvasEdges,
    canvasView,
    desktopCanvas: desktop ? mergeDesktopCanvas(webCanvasRef.current, canvasNodes, canvasEdges, canvasView) : undefined,
  }), [
    agentEntries,
    agentProvider,
    renderModelChoice,
    renderServiceChoice,
    sketchUpLink,
    activeMaterialCategory,
    activePage,
    autoRemoveMaterialBackground,
    backgroundBlob,
    cameras,
    canvasEdges,
    canvasNodes,
    canvasView,
    webCanvas,
    finalImageSize,
    history,
    materialBindings,
    modelBlob,
    prompt,
    promptMode,
    promptSelections,
    renderProvider,
    renderMode,
    sceneObjects,
    selectedCameraId,
    structureGuides,
    styleReferenceWeight,
    styleReference,
    stylePromptAnalysisDraft,
    stylePromptAppliedText,
    viewedCameraId,
    lastViewedCameraId,
    viewportAnnotations,
  ]);

  const applyWorkspace = useCallback((workspace: ProjectWorkspace, reopening = false) => {
    const restoredCameras = workspace.cameras.map(normalizeRenderCamera);
    const resumeId = [workspace.viewedCameraId, workspace.lastViewedCameraId, workspace.selectedCameraId]
      .find(id => restoredCameras.some(camera => camera.id === id)) ?? restoredCameras[0]?.id ?? null;
    setModelOptimizationSummary(null);
    setModelBlob(workspace.modelBlob);
    setGuidePreview(null);
    setSketchUpLink(workspace.sketchUpLink);
    setBackgroundBlob(workspace.backgroundBlob);
    setSceneObjects(workspace.sceneObjects);
    setCameras(restoredCameras);
    setEditorView('perspective');
    setCameraPlacement(null);
    setDisplayMode('textured');
    lastSolidMode.current = 'textured';
    setSelectedCameraId(reopening ? resumeId : workspace.selectedCameraId);
    setViewedCameraId(reopening ? resumeId : workspace.viewedCameraId);
    setLastViewedCameraId(reopening ? resumeId : workspace.lastViewedCameraId ?? workspace.viewedCameraId);
    const loadedMode = workspace.promptSelections?.generationMode ?? defaultPromptSelections.generationMode;
    setPrompt(workspace.prompt?.trim() ? workspace.prompt : (loadedMode === 'normal_render' ? DEFAULT_RENDER_PROMPT : ''));
    setPromptMode(workspace.promptMode === 'manual' ? 'manual' : 'auto');
    setAgentEntries(workspace.agentEntries ?? []);
    setAgentOpen(false);
    setRenderModelChoice(renderModels.find(({ value }) => value === workspace.renderModel)?.value ?? null);
    setRenderServiceChoice(workspace.renderChoice ?? null);
    setAgentProvider(workspace.agentProvider ?? null);
    setFinalImageSize(workspace.finalImageSize === '1K' || workspace.finalImageSize === '4K' ? workspace.finalImageSize : DEFAULT_FINAL_IMAGE_SIZE);
    setStructureGuides(normalizeStructureGuides(workspace.structureGuides));
    setPromptSelections(normalizePromptSelections(
      workspace.promptSelections,
      promptPresetCatalog?.defaults ?? defaultPromptSelections,
      promptPresetCatalog?.suffixPolicies,
    ));
    const legacyWorkspace = workspace as ProjectWorkspace & { styleReferences?: unknown };
    const restoredStyleReference = normalizeStyleReference(workspace.styleReference ?? legacyWorkspace.styleReferences);
    setStyleReference(restoredStyleReference);
    setStyleReferenceWeight(restoredStyleReference?.weight ?? workspace.styleReferenceWeight ?? 0.6);
    setStylePromptAnalysisDraft(workspace.stylePromptAnalysisDraft ?? null);
    setStylePromptAppliedText(workspace.stylePromptAppliedText ?? null);
    setStylePromptAnalysisStatus('');
    setActivePage('config');
    setActiveMaterialCategory(['hard', 'soft', 'light_strip'].includes(workspace.activeMaterialCategory) ? workspace.activeMaterialCategory : 'hard');
    setAutoRemoveMaterialBackground(workspace.autoRemoveMaterialBackground ?? false);
    setMaterialBindings(workspace.materialBindings);
    setViewportAnnotations(normalizeViewportAnnotations(workspace.viewportAnnotations));
    setAnnotationMode('none');
    setHistory(workspace.history.map((item) => {
      const legacyItem = item as GenHistoryItem & { styleReferences?: unknown };
      return {
        ...item,
        camera: normalizeCameraState(item.camera),
        renderProvider: item.renderProvider ?? DEFAULT_RENDER_PROVIDER,
        renderMode: modelForRenderMode(item.renderMode ?? item.model),
        imageSize: item.renderProvider === 'gpt' ? item.imageSize : normalizeHistoryImageSize(item),
        structureGuides: normalizeStructureGuides(item.structureGuides),
        promptSelections: normalizePromptSelections(
          item.promptSelections,
          promptPresetCatalog?.defaults ?? defaultPromptSelections,
          promptPresetCatalog?.suffixPolicies,
        ),
        styleReference: normalizeStyleReference(item.styleReference ?? legacyItem.styleReferences),
      };
    }));
    const restoredCanvasNodes = (workspace.canvasNodes ?? []).filter((node) => node.source === 'canvas' || node.source === 'render' || node.source === 'import' || node.taskId).map((node) => ({
      ...node,
      nodeType: node.nodeType === 'text' || node.nodeType === 'workflow' || node.nodeType === 'video' ? node.nodeType : 'image' as const,
      workflowResult: node.workflowResult?.status === 'running' && !node.workflowResult.providerJobId
        ? { ...node.workflowResult, status: 'failed' as const, error: '上次任务中断，可重新生成。' } : node.workflowResult,
      source: node.source ?? 'render' as const,
    }));
    const restoredNodeIds = new Set(restoredCanvasNodes.map((node) => node.id));
    setCanvasNodes(restoredCanvasNodes);
    setCanvasEdges((workspace.canvasEdges ?? []).filter((edge) => (
      restoredNodeIds.has(edge.source) && restoredNodeIds.has(edge.target)
    )));
    setCanvasView(workspace.canvasView ?? DEFAULT_CANVAS_VIEW);
    webCanvasRef.current = workspace.desktopCanvas;
    setWebCanvas(workspace.desktopCanvas);
    setCanvasOpened(false);
    setCanvasFocus(null);
    setSelectedCanvasImageId(null);
    setIsMaterialBindingMode(false);
    setSelectedMaterialRegions([]);
    setHighlightedBindingId(null);
    setRegionDialogBindingId(null);
    setError(null);
    cameraSequence.current = restoredCameras.reduce((sequence, camera) => {
      const number = Number(camera.name.match(/^(?:Camera|相机) (\d+)$/)?.[1]);
      return Number.isSafeInteger(number) && number < Number.MAX_SAFE_INTEGER ? Math.max(sequence, number) : sequence;
    }, restoredCameras.length);
  }, [promptPresetCatalog]);

  const updateProjectSummary = useCallback((summary: ProjectSummary) => {
    setProjects((items) => [summary, ...items.filter((item) => item.id !== summary.id)]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
  }, []);

  const saveCurrentProject = useCallback(async () => {
    const project = activeProjectRef.current;
    if (!project || !isWorkspaceReadyRef.current) return true;
    const workspace = collectWorkspace();
    const save = async () => {
      setSaveStatus('saving');
      const updatedAt = new Date().toISOString();
      try {
        const summary = await projectRepository.saveProject({ ...project, updatedAt, workspace });
        if (activeProjectRef.current?.id === project.id) activeProjectRef.current = { ...project, updatedAt };
        updateProjectSummary(summary);
        setSaveStatus('saved');
        return true;
      } catch (saveError) {
        setSaveStatus('failed');
        setError(saveError instanceof Error ? `项目保存失败：${saveError.message}` : '项目保存失败。');
        return false;
      }
    };
    if (!desktop) return save();
    const result = desktopSaveQueue.current.then(save, save);
    desktopSaveQueue.current = result;
    return result;
  }, [collectWorkspace, updateProjectSummary]);

  const flushDesktopProject = useCallback(async () => {
    if (sketchUpPending.current || agentPending.current || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current || webCanvasSubmissions.current > 0 || isOptimizingModel) {
      const busyMessage = '请等待当前任务完成后再离开项目。';
      setError(busyMessage);
      if (desktop) setSketchUpNotice(busyMessage);
      return false;
    }
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    const saved = await saveCurrentProject();
    if (!saved && desktop) setSketchUpNotice('项目保存失败，请检查磁盘空间或保存目录后再关闭。');
    return saved;
  }, [isOptimizingModel, saveCurrentProject]);

  useEffect(() => desktop?.onBeforeClose(async () => {
    if (isTrialLocked) return true;
    if (desktopPreferences?.nativeSkp && sketchUpPending.current) {
      manualSkp.current?.abort();
      return (await desktopSaveQueue.current) !== false;
    }
    return flushDesktopProject();
  }), [desktopPreferences?.nativeSkp, flushDesktopProject, isTrialLocked]);

  useEffect(() => {
    if (!currentProjectId || !isWorkspaceReadyRef.current || sketchUpPending.current) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void saveCurrentProject();
    }, 60_000);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [collectWorkspace, currentProjectId, saveCurrentProject]);

  const clearRenderCameras = () => {
    setLastViewedCameraId(null);
    setCameras([]);
    setSelectedCameraId(null);
    setViewedCameraId(null);
  };

  const handleModelUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setError('请选择单文件 .glb 模型。');
      return;
    }
    setError(null);
    setModelOptimizationSummary(null);
    setIsOptimizingModel(true);
    try {
      const { model, summary } = await optimizeModelFile(file);

      setSceneObjects([]);
      clearRenderCameras();
      setModelBlob(model);
      setSketchUpLink(undefined);
      setMaterialBindings([]);
      setSelectedMaterialRegions([]);
      setIsMaterialBindingMode(false);
      setViewportAnnotations(emptyViewportAnnotations());
      setAnnotationMode('none');
      setStylePromptAnalysisDraft(null);
      setStylePromptAnalysisStatus('');
      setModelOptimizationSummary(summary);
      viewportRef.current?.resetCamera();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '模型优化失败，请检查 GLB 文件。');
    } finally {
      setIsOptimizingModel(false);
    }
  };

  const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBackgroundBlob(file);
  };

  const handleStyleReferenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setStyleReference(await readStyleReferenceFile(file, styleReferenceWeight));
      setStylePromptAnalysisDraft(null);
      setStylePromptAnalysisStatus('');
      setError(null);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '无法读取风格参考图。');
    }
  };

  const handleStyleReferenceWeightChange = (value: string) => {
    const weight = THREE.MathUtils.clamp(Number.parseFloat(value), 0, 1);
    if (!Number.isFinite(weight)) return;
    setStyleReferenceWeight(weight);
    setStyleReference((input) => input ? { ...input, weight } : null);
  };

  const clearStyleReference = () => {
    setStyleReference(null);
    setStylePromptAnalysisDraft(null);
    setStylePromptAnalysisStatus('');
  };

  const handleMaterialRegionSelect = useCallback((region: MaterialRegion, additive: boolean) => {
    setHighlightedBindingId(null);
    setSelectedMaterialRegions((regions) => {
      if (!additive) return [region];
      return includesMaterialRegion(regions, region)
        ? regions.filter((selectedRegion) => !isSameMaterialRegion(selectedRegion, region))
        : [...regions, region];
    });
  }, []);

  const bindMaterialReferenceFile = useCallback(async (file: File, initialInstruction?: string) => {
    if (replacingBindingId) {
      const targetId = replacingBindingId;
      setReplacingBindingId(null);
      try {
        const referenceImage = await readFileAsDataUrl(file);
        setMaterialBindings((items) => items.map((item) => (
          item.id === targetId
            ? {
              ...item,
              referenceImage,
              instruction: item.instruction.trim() ? item.instruction : (initialInstruction?.trim() || ''),
            }
            : item
        )));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : '读取材质参考图失败。');
      }
      return;
    }
    if (selectedMaterialRegions.length === 0) return;
    const regionsToBind = dedupeMaterialRegions(selectedMaterialRegions);
    const selectedKeys = new Set(regionsToBind.map(regionKey));
    const isSelected = (region: MaterialRegion) => selectedKeys.has(regionKey(region));
    try {
      setIsRemovingMaterialBackground(autoRemoveMaterialBackground);
      setMaterialBackgroundRemovalProgress(autoRemoveMaterialBackground ? '准备本地抠图...' : null);
      const referenceImage = autoRemoveMaterialBackground
        ? await removeMaterialReferenceBackground(file, setMaterialBackgroundRemovalProgress)
        : await readFileAsDataUrl(file);
      const conflictingBinding = materialBindings.find((binding) => (
        binding.category !== activeMaterialCategory
        && binding.regions.some(isSelected)
      ));
      if (conflictingBinding) {
        const conflictingRegion = conflictingBinding.regions.find(isSelected);
        throw new Error(
          `${conflictingRegion?.label ?? '所选区域'}已绑定为 ${materialCategoryLabel(conflictingBinding.category)}，请先切换到 ${materialCategoryLabel(conflictingBinding.category)} 标签解绑。`,
        );
      }

      const matchingBinding = materialBindings.find((binding) => (
        binding.category === activeMaterialCategory
        && binding.referenceImage === referenceImage
      ));
      const targetId = matchingBinding?.id ?? crypto.randomUUID();
      const targetRegions = dedupeMaterialRegions([
        ...(matchingBinding?.regions ?? []),
        ...regionsToBind,
      ]);
      const retainedItems = materialBindings
        .map((item) => item.category === activeMaterialCategory
          ? { ...item, regions: item.regions.filter((region) => !isSelected(region)) }
          : item)
        .filter((item) => item.regions.length > 0);
      const targetBinding = retainedItems.find((item) => item.id === targetId);
      if (!targetBinding && retainedItems.length >= MAX_MATERIAL_BINDINGS) {
        throw new Error(`单次最多绑定 ${MAX_MATERIAL_BINDINGS} 个材质组。`);
      }
      const isPinTarget = targetRegions.some((region) => region.meshPath.startsWith('dcc-pin:'));
      const maskImage = isPinTarget ? '' : (viewportRef.current?.captureMaterialMask(targetRegions) ?? '');
      if (!isPinTarget && !maskImage) throw new Error('无法生成所选区域的材质 Mask。');
      const binding: MaterialBinding = {
        id: targetId,
        category: activeMaterialCategory,
        regions: targetRegions,
        referenceImage,
        maskImage,
        weight: targetBinding?.weight ?? matchingBinding?.weight ?? 0.85,
        materialKey: activeMaterialCategory === 'hard'
          ? targetBinding?.materialKey ?? matchingBinding?.materialKey
          : undefined,
        finishKey: activeMaterialCategory === 'hard'
          ? targetBinding?.finishKey ?? matchingBinding?.finishKey
          : undefined,
        textureKey: activeMaterialCategory === 'hard'
          ? targetBinding?.textureKey ?? matchingBinding?.textureKey
          : undefined,
        instruction: targetBinding?.instruction || matchingBinding?.instruction || initialInstruction || '',
      };
      setMaterialBindings(targetBinding
        ? retainedItems.map((item) => item.id === targetId ? binding : item)
        : [...retainedItems, binding]);
      setError(null);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '无法读取材质参考图。');
    } finally {
      setIsRemovingMaterialBackground(false);
      setMaterialBackgroundRemovalProgress(null);
    }
  }, [activeMaterialCategory, autoRemoveMaterialBackground, materialBindings, replacingBindingId, selectedMaterialRegions]);

  const handleMaterialReferenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await bindMaterialReferenceFile(file);
  };

  const pasteMaterialReferenceFromClipboard = useCallback(async () => {
    if (selectedMaterialRegions.length === 0) {
      setError('请先开启材质绑定模式，并点击模型表面选择材质区域。');
      return;
    }
    if (!navigator.clipboard?.read) {
      setError('当前浏览器不支持主动读取剪贴板。请直接按 Ctrl+V，或使用“上传材质”。');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const clipboardItem of clipboardItems) {
        const imageType = clipboardItem.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;
        const blob = await clipboardItem.getType(imageType);
        const extension = imageType.split('/')[1]?.split('+')[0] || 'png';
        await bindMaterialReferenceFile(new File([blob], `clipboard-material-${Date.now()}.${extension}`, { type: imageType }));
        return;
      }
      setError('剪贴板中没有可用图片。请先从微信、网页或截图工具复制图片。');
    } catch {
      setError('无法读取剪贴板图片。请允许剪贴板权限，或直接按 Ctrl+V / 使用“上传材质”。');
    }
  }, [bindMaterialReferenceFile, selectedMaterialRegions.length]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (activePage !== 'config' || !isMaterialBindingMode || selectedMaterialRegions.length === 0 || isRemovingMaterialBackground) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.matches('input, textarea, select, [data-custom-select]')
        || Boolean(target.closest('[data-custom-select]'))
        || target.isContentEditable
        || Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
      )) return;
      const file = event.clipboardData ? fileFromClipboardItems(event.clipboardData.items) : null;
      if (!file) {
        setError('剪贴板中没有可用图片。请先从微信、网页或截图工具复制图片。');
        return;
      }
      event.preventDefault();
      void bindMaterialReferenceFile(file);
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activePage, bindMaterialReferenceFile, isMaterialBindingMode, isRemovingMaterialBackground, selectedMaterialRegions.length]);

  const removeMaterialRegion = (bindingId: string, regionToRemove: MaterialRegion) => {
    setMaterialBindings((items) => items.flatMap((item) => {
      if (item.id !== bindingId) return [item];
      const regions = item.regions.filter((region) => !isSameMaterialRegion(region, regionToRemove));
      if (regions.length === 0) return [];
      return [{ ...item, regions }];
    }));
    setSelectedMaterialRegions((regions) => (
      regions.filter((region) => !isSameMaterialRegion(region, regionToRemove))
    ));
  };

  const updateMaterialBindingWeight = (bindingId: string, value: string) => {
    const weight = THREE.MathUtils.clamp(Number.parseFloat(value), 0, 1);
    if (!Number.isFinite(weight)) return;
    setMaterialBindings((items) => items.map((item) => item.id === bindingId ? { ...item, weight } : item));
  };

  const updateHardMaterialBindingOption = (bindingId: string, key: 'materialKey' | 'finishKey' | 'textureKey', value: string) => {
    setMaterialBindings((items) => items.map((item) => (
      item.id === bindingId
        ? { ...item, [key]: value || undefined }
        : item
    )));
  };

  const updateMaterialBindingInstruction = (bindingId: string, value: string) => {
    if (value.trim().length > MAX_MATERIAL_INSTRUCTION_LENGTH) return;
    setMaterialBindings((items) => items.map((item) => (
      item.id === bindingId ? { ...item, instruction: value } : item
    )));
  };

  const deleteMaterialBinding = (bindingId: string) => {
    setMaterialBindings((items) => items.filter((item) => item.id !== bindingId));
    if (regionDialogBindingId === bindingId) setRegionDialogBindingId(null);
  };

  const updateCamera = useCallback((nextCamera: RenderCamera) => {
    setCameras((items) => items.map((camera) => camera.id === nextCamera.id ? normalizeRenderCamera(nextCamera) : camera));
  }, []);

  const beginCameraPlacement = () => {
    changeEditorView('top');
    setActivePage('config');
    setAnnotationMode('none');
    setIsMaterialBindingMode(false);
    setCameraPlacement({ position: null });
  };

  const placeCameraPoint = (point: Vector3Tuple) => {
    if (!cameraPlacement) return;
    const position = cameraPlacement.position;
    if (!position) {
      setCameraPlacement({ position: point });
      setError(null);
      return;
    }
    if (Math.hypot(point[0] - position[0], point[2] - position[2]) < 0.01) {
      setError('目标点与相机太近，请点一个更远的位置。');
      return;
    }
    cameraSequence.current += 1;
    const camera: RenderCamera = {
      ...defaultCamera,
      position,
      quaternion: quaternionLookingAtTarget(position, point, 'perspective', 0),
      id: crypto.randomUUID(),
      name: `相机 ${String(cameraSequence.current).padStart(2, '0')}`,
      frame: { mode: 'preset', preset: '16:9', width: 1920, height: 1080 },
      target: point,
      targetLocks: { sameHeight: false, sameX: false },
      rollQuarterTurns: 0,
    };
    setCameras((items) => [...items, camera]);
    setSelectedCameraId(camera.id);
    setCameraPlacement(null);
    setError(null);
  };

  const deleteCamera = (cameraId: string) => {
    if (lastViewedCameraId === cameraId) setLastViewedCameraId(null);
    setCameras((items) => items.filter((camera) => camera.id !== cameraId));
    if (selectedCameraId === cameraId) setSelectedCameraId(null);
    if (viewedCameraId === cameraId) setViewedCameraId(null);
  };

  const handleFramePresetChange = (preset: CameraFramePreset | 'viewport') => {
    if (!selectedCamera) return;
    if (preset === 'viewport') {
      updateCamera({ ...selectedCamera, frame: { ...selectedCamera.frame, mode: 'viewport' } });
      return;
    }
    updateCamera({ ...selectedCamera, frame: { mode: 'preset', preset, ...dimensionsForPreset(preset) } });
  };

  const handleCameraPropertyChange = (property: 'focalLength' | 'nearClip', value: string) => {
    if (!selectedCamera) return;
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const nextValue = property === 'focalLength'
      ? parsed
      : THREE.MathUtils.clamp(parsed, 0.01, 2000);
    updateCamera({ ...selectedCamera, [property]: nextValue });
  };

  const handleCameraRoll = (direction: -1 | 1) => {
    if (!selectedCamera) return;
    const position = new THREE.Vector3().fromArray(selectedCamera.position);
    const target = new THREE.Vector3().fromArray(selectedCamera.target);
    const offset = target.sub(position);
    if (offset.lengthSq() < 0.0001) offset.set(0, 0, -1);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), direction * Math.PI / 2);
    const nextTarget = position.clone().add(offset).toArray() as Vector3Tuple;
    if (selectedCamera.targetLocks.sameHeight || selectedCamera.projectionMode === 'two-point') nextTarget[1] = selectedCamera.position[1];
    ensureTargetOffset(selectedCamera.position, nextTarget);
    updateCamera({
      ...selectedCamera,
      target: nextTarget,
      quaternion: quaternionLookingAtTarget(
        selectedCamera.position,
        nextTarget,
        selectedCamera.projectionMode,
        selectedCamera.rollQuarterTurns,
      ),
    });
  };

  const handleCameraHeightChange = (value: string) => {
    if (!selectedCamera) return;
    const nextY = Number.parseFloat(value) / 1000;
    if (!Number.isFinite(nextY)) return;
    const deltaY = nextY - selectedCamera.position[1];
    const position = [...selectedCamera.position] as Vector3Tuple;
    const target = [...selectedCamera.target] as Vector3Tuple;
    position[1] = nextY;
    target[1] += deltaY;
    updateCamera({
      ...selectedCamera,
      position,
      target,
      quaternion: quaternionLookingAtTarget(position, target, selectedCamera.projectionMode, selectedCamera.rollQuarterTurns),
    });
  };

  const handleTargetLockChange = (property: 'sameHeight' | 'sameX', enabled: boolean) => {
    if (!selectedCamera || (property === 'sameHeight' && selectedCamera.projectionMode === 'two-point')) return;
    const targetLocks = { ...selectedCamera.targetLocks, [property]: enabled };
    if (property === 'sameX') {
      updateCamera({ ...selectedCamera, targetLocks });
      return;
    }
    const target = [...selectedCamera.target] as Vector3Tuple;
    if (enabled && property === 'sameHeight') target[1] = selectedCamera.position[1];
    ensureTargetOffset(selectedCamera.position, target);
    updateCamera({
      ...selectedCamera,
      target,
      targetLocks,
      quaternion: quaternionLookingAtTarget(selectedCamera.position, target, selectedCamera.projectionMode, selectedCamera.rollQuarterTurns),
    });
  };

  const handleProjectionModeChange = (projectionMode: CameraState['projectionMode']) => {
    if (!selectedCamera || selectedCamera.projectionMode === projectionMode) return;
    if (projectionMode === 'perspective') {
      updateCamera({ ...selectedCamera, projectionMode });
      return;
    }

    const quaternion = new THREE.Quaternion().fromArray(selectedCamera.quaternion);
    const rotation = new THREE.Euler().setFromQuaternion(quaternion, 'YXZ');
    rotation.x = 0;
    rotation.z = 0;
    quaternion.setFromEuler(rotation);
    const position = new THREE.Vector3().fromArray(selectedCamera.position);
    const targetDistance = Math.max(position.distanceTo(new THREE.Vector3().fromArray(selectedCamera.target)), 0.01);
    const target = position
      .clone()
      .add(new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion).multiplyScalar(targetDistance))
      .toArray() as CameraState['position'];
    target[1] = selectedCamera.position[1];
    ensureTargetOffset(selectedCamera.position, target, targetDistance);
    updateCamera({
      ...selectedCamera,
      projectionMode,
      quaternion: quaternionLookingAtTarget(selectedCamera.position, target, projectionMode, selectedCamera.rollQuarterTurns),
      target,
    });
  };

  const buildGenerationRequestPayload = useCallback((
    inputs: Partial<RenderInputImages>,
    latestMaterialBindings: MaterialBinding[],
    options: { includeImageData?: boolean; camera?: RenderCamera } = {},
  ) => {
    const includeImageData = options.includeImageData ?? true;
    const camera = options.camera ?? viewedCamera;
    const imageSize = renderProvider === 'gpt' && !officialOpenAiRender
      ? gptSizeForFrame(camera)
      : imageSizeForRenderMode(renderMode, finalImageSize, activeRenderResolutions);
    const requestAspectRatio = aspectRatioForCamera(camera);
    const requestPromptSelections = normalizePromptSelections(
      promptSelections,
      promptPresetCatalog?.defaults ?? defaultPromptSelections,
      promptPresetCatalog?.suffixPolicies,
    );
    const structureImages = includeImageData
      ? {
        ...(inputs.depthImage ? { depth: inputs.depthImage } : {}),
        ...(inputs.normalImage ? { normal: inputs.normalImage } : {}),
        ...(inputs.lineartImage ? { lineart: inputs.lineartImage } : {}),
      }
      : {
        ...(structureGuides.depth ? { depth: true } : {}),
        ...(!dccLiveActive && structureGuides.normal ? { normal: true } : {}),
        ...(structureGuides.lineart ? { lineart: true } : {}),
      };
    return {
      prompt,
      promptMode,
      model: renderModel,
      ...(desktop ? { renderProvider } : {}),
      ...(desktop && activeRenderChoice ? { serviceChoice: activeRenderChoice } : {}),
      imageSize,
      ...(promptMode === 'auto' ? {
        promptSelections: { generationMode: requestPromptSelections.generationMode },
        ...(includeImageData && inputs.referenceImage ? { referenceImage: inputs.referenceImage } : {}),
        structureImages,
        materialBindings: latestMaterialBindings
          .filter((binding) => Boolean(binding.referenceImage))
          .map((binding, index) => {
          const pinRegions = binding.regions.filter((region) => region.meshPath.startsWith('dcc-pin:'));
          const isPinBinding = pinRegions.length > 0 || (Number.isInteger(binding.pinNumber) && (binding.pinNumber ?? 0) > 0);
          if (isPinBinding) {
            const pinNumber = binding.pinNumber ?? pinNumberByBindingId.get(binding.id) ?? (index + 1);
            const objectName = binding.objectName?.trim()
              || pinRegions.map((r) => r.label.trim()).filter((l) => l && !l.startsWith('编号点位')).join('、')
              || '';
            const fallbackAnchor = pinRegions
              .map((r) => {
                const nx = r.pinX ?? 0.5;
                const ny = r.pinY ?? 0.5;
                const h = nx < 0.33 ? '画面左侧' : nx > 0.67 ? '画面右侧' : '画面中央';
                const v = ny < 0.33 ? '上部区域' : ny > 0.67 ? '下部区域' : '中部区域';
                return `${h}·${v}`;
              })
              .filter((v, i, arr) => arr.indexOf(v) === i)
              .join('、');
            return {
              label: `${materialCategoryLabel(binding.category)}材质 ${formatCircledNumber(pinNumber)}`,
              category: binding.category,
              pinNumber,
              ...(objectName ? { objectName } : {}),
              ...(binding.spatialAnchor || fallbackAnchor ? { spatialAnchor: binding.spatialAnchor || fallbackAnchor } : {}),
              ...(includeImageData ? { referenceImage: binding.referenceImage } : {}),
              weight: binding.weight,
              instruction: binding.instruction,
              ...(binding.category === 'hard' ? { materialKey: binding.materialKey, finishKey: binding.finishKey, textureKey: binding.textureKey } : {}),
            };
          }
          return {
            label: `${materialCategoryLabel(binding.category)}材质 ${index + 1}：${binding.regions.map((region) => region.label).join('、')}`,
            category: binding.category,
            ...(includeImageData ? { referenceImage: binding.referenceImage, maskImage: binding.maskImage } : {}),
            weight: binding.weight,
            instruction: binding.instruction,
            ...(binding.category === 'hard' ? { materialKey: binding.materialKey, finishKey: binding.finishKey, textureKey: binding.textureKey } : {}),
          };
        }),
      } : {}),
      ...(styleReference
        ? {
          styleReference: includeImageData
            ? styleReference
            : { mode: styleReference.mode, weight: styleReference.weight },
        }
        : {}),
      ...(requestAspectRatio ? { aspectRatio: requestAspectRatio } : {}),
    };
  }, [activeRenderChoice, dccLiveActive, finalImageSize, officialOpenAiRender, pinNumberByBindingId, prompt, promptMode, promptPresetCatalog, promptSelections, renderMode, renderModel, renderProvider, structureGuides, styleReference, viewedCamera]);

  const promptPreviewJson = useMemo(() => {
    const base = buildGenerationRequestPayload({}, materialBindings, { includeImageData: false });
    if (dccLiveActive && dccLiveFrame) {
      const liveRatio = resolveLiveAspectRatio(dccAspectRatio, dccLiveFrame.camera?.width, dccLiveFrame.camera?.height);
      const liveDirective = [
        dccKeepViewportPrompt ? DCC_KEEP_VIEWPORT_DIRECTIVE : '',
        `目标画面比例严格按 ${liveRatio} 构图输出，保持镜头主体完整自然，避免裁切变形。`,
      ].filter(Boolean).join('\n');
      return JSON.stringify({
        ...base,
        aspectRatio: liveRatio,
        prompt: [liveDirective, base.prompt].filter(Boolean).join('\n'),
      }, null, 2);
    }
    return JSON.stringify(base, null, 2);
  }, [buildGenerationRequestPayload, dccAspectRatio, dccKeepViewportPrompt, dccLiveActive, dccLiveFrame, materialBindings]);

  const openPromptPreview = () => {
    setPromptCopyStatus('idle');
    setPromptPreviewTab('prompt');
    setPromptPreview(null);
    setIsPromptDialogOpen(true);
  };

  useEffect(() => {
    if (!isPromptDialogOpen) return;
    const controller = new AbortController();
    void fetch('/api/3d/prompt-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: promptPreviewJson,
      signal: controller.signal,
    }).then(readApiResponse<{ prompt: string }>).then(({ prompt: text }) => {
      if (!controller.signal.aborted) setPromptPreview({ request: promptPreviewJson, text });
    }).catch((previewError) => {
      if (controller.signal.aborted) return;
      const message = previewError instanceof Error ? previewError.message : '无法预览出图请求。';
      setPromptPreview({ request: promptPreviewJson, error: message });
    });
    return () => controller.abort();
  }, [isPromptDialogOpen, promptPreviewJson]);

  const currentPreview = promptPreview?.request === promptPreviewJson ? promptPreview : null;
  const selectedPromptPreview = promptPreviewTab === 'json' ? promptPreviewJson : currentPreview?.text;
  const copyPromptPreview = async () => {
    if (!selectedPromptPreview) return;
    try {
      await navigator.clipboard.writeText(selectedPromptPreview);
      setPromptCopyStatus('copied');
      window.setTimeout(() => setPromptCopyStatus('idle'), 1400);
    } catch {
      setPromptCopyStatus('failed');
    }
  };

  const stylePromptSuggestion = useMemo(() => {
    if (!stylePromptAnalysisDraft) return '';
    try { return promptFromStyleAnalysisDraft(stylePromptAnalysisDraft); }
    catch { return ''; }
  }, [stylePromptAnalysisDraft]);
  const canReviewStyleSuggestion = stylePromptSuggestion && stylePromptSuggestion !== stylePromptAppliedText;

  const handleAnalyzeStyleReference = async () => {
    if (desktop && (desktopAnalysisPending.current || desktopRenderPending.current || canvasJobPending.current)) return;
    if (desktop) return;
    if (!styleReference) {
      setStylePromptAnalysisStatus('请先上传空间风格参考图。');
      return;
    }
    setError(null);
    setStylePromptAnalysisStatus('');
    if (desktop) desktopAnalysisPending.current = true;
    setIsAnalyzingStyleReference(true);
    const promptAtStart = promptRef.current;
    try {
      const response = await fetch('/api/3d/style-reference-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: currentProjectId,
          ...(desktop ? { requestId: crypto.randomUUID() } : {}),
          styleReference,
        }),
      });
      const data = await readApiResponse<{ analysis: StylePromptAnalysisDraft }>(response);
      if ((activeProjectRef.current?.id ?? null) !== currentProjectId || styleReferenceRef.current?.image !== styleReference.image) return;
      const nextPrompt = promptFromStyleAnalysisDraft(data.analysis);
      setStylePromptAnalysisDraft(data.analysis);
      if (promptRef.current === promptAtStart && (!promptAtStart.trim() || promptAtStart === stylePromptAppliedText)) {
        setPrompt(nextPrompt);
        setStylePromptAppliedText(nextPrompt);
        setStylePromptAnalysisStatus('已写入渲染提示词');
      } else {
        setStylePromptAnalysisStatus('分析完成，已保留当前提示词');
      }
      setError(null);
    } catch (analysisError) {
      if ((activeProjectRef.current?.id ?? null) !== currentProjectId || styleReferenceRef.current?.image !== styleReference.image) return;
      const message = analysisError instanceof Error ? analysisError.message : '风格参考图分析失败。';
      setStylePromptAnalysisStatus(message);
      setError(message);
    } finally {
      desktopAnalysisPending.current = false;
      setIsAnalyzingStyleReference(false);
    }
  };

  const applyStyleAnalysisToPrompt = () => {
    if (!stylePromptSuggestion) return;
    const current = promptRef.current.trimEnd();
    const prior = stylePromptAppliedText ? '\n\n' + stylePromptAppliedText : '';
    const userPrompt = current === stylePromptAppliedText ? ''
      : prior && current.endsWith(prior) ? current.slice(0, -prior.length) : current;
    setStylePromptAppliedText(stylePromptSuggestion);
    setPrompt([userPrompt, stylePromptSuggestion].filter(Boolean).join('\n\n'));
    setStylePromptAnalysisStatus('已写入渲染提示词');
    setError(null);
  };

  const historyImageFileName = (item: GenHistoryItem, index = 0) => (
    `3d-render-${new Date().toISOString().slice(0, 10)}-${String(index + 1).padStart(2, '0')}.png`
  );

  const historyPreviewImages = (item: GenHistoryItem, index = 0): PreviewImage[] => {
    const sequence = String(index + 1).padStart(2, '0');
    const inputs = item.renderInputs;
    return [
      ...(item.generatedImage ? [{
        title: `历史结果 ${index + 1}`,
        image: item.generatedImage,
        fileName: historyImageFileName(item, index),
      }] : []),
      ...(inputs?.referenceImage ? [{ title: `构图参考图${index + 1}`, image: inputs.referenceImage, fileName: `3d-reference-${sequence}.jpg` }] : []),
      ...(inputs?.depthImage ? [{
        title: `深度图${index + 1}`,
        image: inputs.depthImage,
        fileName: `3d-depth-${sequence}.png`,
      }] : []),
      ...(inputs?.normalImage ? [{
        title: `法线图${index + 1}`,
        image: inputs.normalImage,
        fileName: `3d-normal-${sequence}.png`,
      }] : []),
      ...(inputs?.lineartImage ? [{
        title: `线稿图${index + 1}`,
        image: inputs.lineartImage,
        fileName: `3d-lineart-${sequence}.png`,
      }] : []),
      ...(inputs?.colorBlockImage ? [{
        title: `材质色块图${index + 1}`,
        image: inputs.colorBlockImage,
        fileName: `3d-color-blocks-${sequence}.png`,
      }] : []),
    ];
  };

  const openImagePreview = (image: PreviewImage) => {
    setPreviewImage(image);
  };

  const closeImagePreview = () => {
    setPreviewImage(null);
  };

  const downloadPreviewImage = async () => {
    if (!previewImage) return;
    await downloadImageSource(previewImage.image, previewImage.fileName);
  };

  const downloadHistoryImages = async (items: GenHistoryItem[]) => {
    for (const [index, item] of items.entries()) {
      if (!item.generatedImage) continue;
      await downloadImageSource(item.generatedImage, historyImageFileName(item, index));
    }
  };

  const downloadLatestImage = async () => {
    if (!latestImageHistoryItem?.generatedImage) return;
    await downloadImageSource(latestImageHistoryItem.generatedImage, '3d-render-latest.png');
  };

  const downloadSelectedHistoryImages = async () => {
    const selectedItems = imageHistory.filter((item) => selectedHistoryIds.has(item.id));
    await downloadHistoryImages(selectedItems);
  };

  const toggleHistorySelection = (itemId: string) => {
    setSelectedHistoryIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const handleGenerate = async (signal?: AbortSignal) => {
    if (desktop && (desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current)) return;
    if (trialStatus.required && (trialStatus.error || trialStatus.license?.state !== 'active')) {
      setTrialOpen(true);
      return;
    }
    if (promptMode === 'manual' && !prompt.trim()) {
      const message = '手动模式下，请先填写渲染提示词。';
      setError(message);
      return { ok: false, error: message };
    }
    if (desktop && !activeImageApiConfigured) {
      setDesktopSettingsSection('service-render');
      return;
    }
    if (renderBalanceInsufficient) {
      setError('积分不足，请联系管理员充值。');
      return;
    }
    const liveMode = Boolean(dccLiveActive && dccLiveFrame);
    if (!viewedCamera && !liveMode) {
      setError('请先进入一台渲染相机的查看视角。');
      return;
    }
    const effectiveCamera: RenderCamera = liveMode
      ? {
        ...(viewedCamera ?? {
          id: 'dcc-live-camera',
          name: dccLiveFrame?.camera?.name || '实时视口相机',
          ...defaultCamera,
          target: dccLiveFrame?.camera?.target ?? [0, 0, 0],
          targetLocks: { sameHeight: false, sameX: false },
          frame: { mode: 'viewport', preset: '16:9', width: 3840, height: 2160 },
        }),
        name: dccLiveFrame?.camera?.name || viewedCamera?.name || '实时视口相机',
        frame: {
          mode: (officialGoogleRender || officialOpenAiRender || useLegacyGptFrame) ? 'preset' : 'viewport',
          preset: '16:9',
          width: dccLiveFrame?.camera?.width || 3840,
          height: dccLiveFrame?.camera?.height || 2160,
        },
      }
      : viewedCamera!;
    if ((officialGoogleRender || officialOpenAiRender) && !(effectiveCamera.frame.mode === 'preset' && activeAspectPresets.includes(effectiveCamera.frame.preset))) {
      setError('当前图像接口需要可用的相机预设画幅，请先选择画幅比例。');
      return;
    }
    if (effectiveCamera.frame.mode === 'preset' && !supportsAspectPreset(effectiveCamera.frame.preset)) {
      setError('当前图像接口不支持所选画幅比例，请选择可用比例。');
      return;
    }
    if (useLegacyGptFrame && !(effectiveCamera.frame.mode === 'preset' && gptAspectPresetSet.has(effectiveCamera.frame.preset))) {
      setError('GPT 图像渲染仅支持 16:9、1:1、9:16，请先选择可用安全框比例。');
      return;
    }
    setError(null);
    if (desktop) desktopRenderPending.current = true;
    setIsGenerating(true);
    const startedAt = performance.now();
    try {
      signal?.throwIfAborted();
      const viewport = viewportRef.current;
      // Capture the same live pose and frame as the reference, guides, and masks before awaiting the provider.
      const camera: RenderCamera = liveMode
        ? effectiveCamera
        : { ...effectiveCamera, ...viewport?.getCameraState(), frame: { ...effectiveCamera.frame } };
      let activeLiveFrame = dccLiveFrame;
      if (liveMode && activeLiveFrame && dccAutoCaptureOnRender) {
        try {
          const cmdRes = await fetch('/api/dcc/commands', {
            method: 'POST',
            signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider: activeLiveFrame.provider,
              action: 'capture_viewport',
              timeoutMs: 2500,
            }),
          });
          if (cmdRes.ok) {
            const latestRes = await fetch('/api/dcc/viewport/latest', { signal });
            if (latestRes.ok) {
              const latestPayload = await latestRes.json() as { frame?: DccLiveFrame | null };
              if (latestPayload?.frame) {
                activeLiveFrame = latestPayload.frame;
                dccLiveSeqRef.current = latestPayload.frame.seq;
                setDccLiveFrame(latestPayload.frame);
              }
            }
          }
        } catch {
          // Gracefully fall back to the already-synced live frame if DCC auto-polling is paused.
        }
      }
      let inputs: RenderInputImages | undefined;
      let latestMaterialBindings = materialBindings;
      let liveResolvedAspectRatio: string | undefined = liveMode && activeLiveFrame
        ? resolveLiveAspectRatio(dccAspectRatio, activeLiveFrame.camera?.width, activeLiveFrame.camera?.height)
        : undefined;
      if (promptMode === 'auto') {
        if (liveMode && activeLiveFrame) {
          const targetAspect = dccAspectRatio !== 'auto'
            ? ratioStringToNumber(dccAspectRatio)
            : effectiveCamera.frame.mode === 'preset'
              ? presetToAspectRatio(effectiveCamera.frame.preset)
              : undefined;
          const processed = await processLiveImageForRender(activeLiveFrame.image, {
            targetAspect,
            targetLongEdge: 3840,
            trimBlackBorders: true,
          });
          liveResolvedAspectRatio = resolveLiveAspectRatio(dccAspectRatio, processed.width, processed.height);
          const pinBindings = materialBindings.filter(
            (b) => Boolean(b.referenceImage) && b.regions.some((r) => r.meshPath.startsWith('dcc-pin:')),
          );
          const needDepthForAnchors = structureGuides.depth || pinBindings.length > 0;
          const [lineartImage, localDepthNormal] = await Promise.all([
            structureGuides.lineart
              ? generateCleanLineartFromImage(processed.image, processed.width, processed.height)
              : Promise.resolve(undefined),
            needDepthForAnchors
              ? estimateLocalDepthAndNormal(processed.image, processed.width, processed.height).catch(() => null)
              : Promise.resolve(null),
          ]);
          const computedDepthImage = localDepthNormal?.depthImage
            ?? (activeLiveFrame.depthImage
              ? await cropChannelDataUrl(activeLiveFrame.depthImage, processed.crop, processed.width, processed.height, false)
              : undefined);
          const depthImage = structureGuides.depth ? computedDepthImage : undefined;

          const livePinsToBake: LiveMaterialPin[] = [];
          const resolvedPinBindings: MaterialBinding[] = [];
          let fallbackSeq = 0;
          for (const binding of pinBindings) {
            fallbackSeq += 1;
            const pinSeq = pinNumberByBindingId.get(binding.id) ?? fallbackSeq;
            const anchors: string[] = [];
            for (const region of binding.regions) {
              if (!region.meshPath.startsWith('dcc-pin:')) continue;
              const rx = region.pinX ?? 0.5;
              const ry = region.pinY ?? 0.5;
              livePinsToBake.push({
                number: pinSeq,
                targetX: rx,
                targetY: ry,
                labelX: region.pinLabelX ?? Math.min(0.92, Math.max(0.02, rx - 0.02)),
                labelY: region.pinLabelY ?? Math.max(0.03, ry - 0.08),
              });
              const cropX = (rx - processed.crop.x) / Math.max(0.001, processed.crop.w);
              const cropY = (ry - processed.crop.y) / Math.max(0.001, processed.crop.h);
              const anchor = await describeSpatialAnchor(
                Math.min(1, Math.max(0, cropX)),
                Math.min(1, Math.max(0, cropY)),
                computedDepthImage,
              );
              if (anchor && !anchors.includes(anchor)) anchors.push(anchor);
            }
            resolvedPinBindings.push({
              ...binding,
              pinNumber: pinSeq,
              spatialAnchor: anchors.join('、') || undefined,
              maskImage: '',
            });
          }
          latestMaterialBindings = resolvedPinBindings;

          const referenceWithPins = livePinsToBake.length > 0
            ? await bakeMaterialPinsOnLiveImage(processed.image, livePinsToBake, processed.crop)
            : processed.image;
          const referenceWithAnnotations = await bakeAnnotationsOnLiveImage(referenceWithPins, viewportAnnotations, processed.crop);
          inputs = {
            referenceImage: referenceWithAnnotations,
            ...(lineartImage ? { lineartImage } : {}),
            ...(depthImage ? { depthImage } : {}),
          };
        } else {
          if (!viewport) throw new Error('无法捕获渲染相机画面。');
          inputs = viewport.captureRenderInputs(structureGuides);
          if (!inputs.referenceImage) throw new Error('无法捕获渲染相机画面。');
          latestMaterialBindings = materialBindings.map((binding) => ({
            ...binding,
            maskImage: viewport.captureMaterialMask(binding.regions),
          }));
          setMaterialBindings(latestMaterialBindings);
        }
      }
      const baseRequest = buildGenerationRequestPayload(inputs ?? {}, latestMaterialBindings, { camera });
      const liveRatioDirective = liveMode && liveResolvedAspectRatio
        ? `目标画面比例严格按 ${liveResolvedAspectRatio} 构图输出，保持镜头主体完整自然，避免裁切变形。`
        : '';
      const liveDirective = [
        liveMode && dccKeepViewportPrompt ? DCC_KEEP_VIEWPORT_DIRECTIVE : '',
        liveRatioDirective,
      ].filter(Boolean).join('\n');
      const request = {
        ...baseRequest,
        ...(liveMode && liveResolvedAspectRatio ? { aspectRatio: liveResolvedAspectRatio } : {}),
        ...(liveDirective ? { prompt: [liveDirective, baseRequest.prompt].filter(Boolean).join('\n') } : {}),
      };
      const response = await fetch('/api/3d/images/generations', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...request,
          projectId: currentProjectId,
          ...(desktop ? { requestId: crypto.randomUUID() } : {}),
        }),
      });
      const data = await readApiResponse<{ image: string; model?: string; renderProvider?: RenderProvider; imageSize?: string; serviceId?: string; serviceName?: string }>(response);
      if (activeRenderChoice?.serviceId === '3si-cloud') void refreshTrial().catch(() => {});
      if (!data.image) throw new Error('渲染服务未返回图片。');
      const actualDimensions = await getImageDimensions(data.image).catch(() => null);
      signal?.throwIfAborted();
      const taskId = crypto.randomUUID();
      const item: GenHistoryItem = {
        id: taskId,
        prompt,
        promptMode: request.promptMode,
        promptSelections,
        camera,
        generatedImage: data.image,
        renderInputs: inputs,
        renderProvider: data.renderProvider ?? renderProvider,
        model: data.model ?? renderModel,
        serviceChoice: data.serviceId ? { serviceId: data.serviceId, model: data.model ?? renderModel } : activeRenderChoice ?? undefined,
        serviceName: data.serviceName,
        elapsedMs: Math.round(performance.now() - startedAt),
        renderMode,
        imageSize: data.imageSize ?? request.imageSize,
        aspectRatio: request.aspectRatio,
        ...(actualDimensions ? {
          actualImageWidth: actualDimensions.width,
          actualImageHeight: actualDimensions.height,
        } : {}),
        structureGuides,
        styleReference,
        materialBindings: latestMaterialBindings,
      };
      setCanvasNodes((items) => [...items, createCanvasRenderImage(taskId, data.image, history.length)]);
      setHistory((items) => [item, ...items]);
      return { ok: true, taskId, width: actualDimensions?.width, height: actualDimensions?.height };
    } catch (generationError) {
      if (signal?.aborted) throw signal.reason;
      const message = generationError instanceof Error ? generationError.message : '图像生成失败。';
      setError(message);
      return { ok: false, error: message };
    } finally {
      desktopRenderPending.current = false;
      setIsGenerating(false);
      if (!desktop) fetch('/api/auth/me')
        .then((response) => readApiResponse<{ authenticated: boolean; user?: AuthUser }>(response))
        .then((data) => setAuthUser(data.user ?? null))
        .catch(() => undefined);
    }
  };

  const resetScene = () => {
    setEditorView('perspective');
    setCameraPlacement(null);
    setModelBlob(null);
    setSketchUpLink(undefined);
    setModelOptimizationSummary(null);
    setSceneObjects([]);
    setBackgroundBlob(null);
    clearRenderCameras();
    setRenderModelChoice(null);
    setRenderServiceChoice(null);
    setFinalImageSize(DEFAULT_FINAL_IMAGE_SIZE);
    setStructureGuides(DEFAULT_STRUCTURE_GUIDES);
    setPromptSelections(promptPresetCatalog?.defaults ?? defaultPromptSelections);
    setStyleReference(null);
    setStyleReferenceWeight(0.6);
    setStylePromptAnalysisDraft(null);
    setStylePromptAnalysisStatus('');
    setActivePage('config');
    setActiveMaterialCategory('hard');
    setIsMaterialBindingMode(false);
    setSelectedMaterialRegions([]);
    setMaterialBindings([]);
    setViewportAnnotations(emptyViewportAnnotations());
    setAnnotationMode('none');
    setRegionDialogBindingId(null);
    setHistory([]);
    setCanvasNodes([]);
    setCanvasEdges([]);
    setCanvasView(DEFAULT_CANVAS_VIEW);
    webCanvasRef.current = undefined;
    setWebCanvas(undefined);
    setCanvasOpened(false);
    setCanvasFocus(null);
    setSelectedCanvasImageId(null);
    setPrompt(DEFAULT_RENDER_PROMPT);
    setPromptMode('auto');
    setError(null);
    viewportRef.current?.resetCamera();
  };

  const enterFreeViewport = () => {
    changeEditorView('perspective');
  };

  const restoreFromHistory = (item: GenHistoryItem) => {
    setPrompt(item.prompt);
    setPromptMode(item.promptMode === 'manual' ? 'manual' : 'auto');
    setRenderServiceChoice(item.serviceChoice ?? null);
    setRenderModelChoice(item.renderProvider === 'gpt' || item.model === DEFAULT_GPT_IMAGE_MODEL
      ? DEFAULT_GPT_IMAGE_MODEL : modelForRenderMode(item.model ?? item.renderMode));
    setFinalImageSize(normalizeHistoryImageSize(item));
    setStructureGuides(normalizeStructureGuides(item.structureGuides));
    setPromptSelections(normalizePromptSelections(
      item.promptSelections,
      promptPresetCatalog?.defaults ?? defaultPromptSelections,
      promptPresetCatalog?.suffixPolicies,
    ));
    const legacyItem = item as GenHistoryItem & { styleReferences?: unknown };
    const restoredStyleReference = normalizeStyleReference(item.styleReference ?? legacyItem.styleReferences);
    setStyleReference(restoredStyleReference);
    setStyleReferenceWeight(restoredStyleReference?.weight ?? 0.6);
    setStylePromptAnalysisStatus('');
    setMaterialBindings(item.materialBindings ?? []);
    setSelectedMaterialRegions([]);
    setActivePage('config');
    setIsHistoryDialogOpen(false);
  };

  const moveCanvasNode = useCallback((nodeId: string, x: number, y: number) => {
    setCanvasNodes((items) => items.map((node) => node.id === nodeId ? { ...node, x, y } : node));
  }, []);

  const updateCanvasNode = useCallback((nodeId: string, patch: Partial<CanvasNode>) => {
    setCanvasNodes((items) => items.map((node) => node.id === nodeId ? { ...node, ...patch } : node));
  }, []);

  const deleteCanvasNode = useCallback((nodeId: string) => {
    setCanvasNodes((items) => items.filter((node) => node.id !== nodeId));
    setCanvasEdges((items) => items.filter((edge) => edge.source !== nodeId && edge.target !== nodeId));
  }, []);

  const importCanvasImages = async (files: File[], position: Pick<CanvasNode, 'x' | 'y'>) => {
    const projectId = activeProjectRef.current?.id;
    const nodes: CanvasNode[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name} 超过 25 MB。`);
        const image = await validateReferenceImage(file);
        const src = await readFileAsDataUrl(image);
        nodes.push({ id: crypto.randomUUID(), nodeType: 'image', source: 'import',
          title: file.name, image: src, x: position.x + nodes.length * 280, y: position.y });
      } catch (error) {
        errors.push(error instanceof Error ? error.message : `无法读取 ${file.name}。`);
      }
    }
    if (activeProjectRef.current?.id === projectId) setCanvasNodes(current => [...current, ...nodes]);
    return errors;
  };

  const webCanvasDocument = useMemo(() =>
    mergeDesktopCanvas(webCanvas, canvasNodes, canvasEdges, canvasView, canvasFocus?.nodeId),
  [webCanvas, canvasNodes, canvasEdges, canvasView, canvasFocus?.nodeId]);
  const webSelected = webCanvasDocument.workflow.nodes.find(node => node.id === selectedCanvasImageId && node.type === 'image');
  const selectedCanvasImage: CanvasNode | undefined = activePage === 'output'
    ? webSelected && typeof webSelected.data.url === 'string'
      ? { id: webSelected.id, nodeType: 'image', source: 'canvas', title: String(webSelected.data.label || '图片'),
        ...webSelected.position, image: webSelected.data.url }
      : canvasNodes.find(node => node.id === selectedCanvasImageId && node.image)
    : undefined;

  const openCanvasImage = (nodeId: string) => {
    setActivePage('output');
    setCanvasFocus({ nodeId });
  };

  const addGuideToCanvas = (title: string, image: string) => {
    const nodes = desktop ? webCanvasDocument.workflow.nodes.map((node) => ({
      x: node.position.x, width: Number(node.data.width) || 260,
    })) : canvasNodes;
    const view = desktop ? webCanvasDocument.workflow.view : canvasView;
    const node: CanvasNode = {
      id: crypto.randomUUID(), nodeType: 'image', source: 'import', title, image,
      x: nodes.reduce((right, item) => Math.max(right, item.x + (item.width ?? 260) + 48), (80 - view.x) / view.zoom),
      y: (96 - view.y) / view.zoom,
    };
    setCanvasNodes((items) => [...items, node]);
    setGuidePreview(null);
    openCanvasImage(node.id);
  };

  const runCanvasImageJob = async (job: CanvasImageJob, signal: AbortSignal, resultNode?: CanvasNode) => {
    const projectId = activeProjectRef.current?.id;
    if (!projectId || !desktop) throw new Error('请在桌面版打开项目后再生图。');
    if (canvasJobPending.current || desktopRenderPending.current || desktopAnalysisPending.current
      || sketchUpPending.current || isOptimizingModel) throw new Error('请等待当前任务完成后再试。');
    const source = job.operation === 'edit'
      ? (selectedCanvasImage?.id === job.sourceNodeId ? selectedCanvasImage : canvasNodes.find(node => node.id === job.sourceNodeId && node.image))
      : undefined;
    if (job.operation === 'edit' && !source?.image) throw new Error('请先在画布选中要修改的图片。');
    const option = modelOptions(imageProfiles, job.operation).find(item => choiceKey(item.choice) === choiceKey(job.serviceChoice));
    if (!option) throw new Error('请在服务设置中配置本次操作使用的模型。');
    canvasJobPending.current = true;
    const startedAt = performance.now();
    try {
      let referenceImage = source?.image;
      if (referenceImage?.startsWith('/api/project-assets/')) {
        const asset = await fetch(referenceImage, { signal });
        if (!asset.ok) throw new Error('无法读取画布图片。');
        referenceImage = await blobAsDataUrl(await asset.blob());
      }
      const response = await fetch('/api/3d/canvas/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...job, projectId, requestId: crypto.randomUUID(), referenceImage }),
        signal,
      });
      const data = await readApiResponse<{ image: string; model: string; serviceId: string; serviceName: string }>(response);
      const dimensions = await getImageDimensions(data.image);
      signal.throwIfAborted();
      if (activeProjectRef.current?.id !== projectId) throw new Error('项目已切换，请在目标项目重新发起操作。');
      const id = resultNode?.id ?? crypto.randomUUID();
      const title = job.operation === 'edit' ? '改图结果' : '生图结果';
      const destination = source
        ? { x: source.x + (source.width ?? 260) + 64, y: source.y }
        : { x: (40 - canvasView.x) / canvasView.zoom, y: (40 - canvasView.y) / canvasView.zoom };
      const previousEdits = source ? canvasEdges.filter(edge => edge.source === source.id && edge.kind === 'canvas-result').length : 0;
      const generated: CanvasNode = {
        ...destination,
        y: destination.y + previousEdits * 330,
        id, nodeType: 'image', source: 'canvas', title, image: data.image,
        naturalWidth: dimensions.width, naturalHeight: dimensions.height, imageAspectRatio: dimensions.width / dimensions.height,
        generation: { ...job, serviceChoice: { serviceId: data.serviceId, model: data.model }, serviceName: data.serviceName,
          elapsedMs: Math.round(performance.now() - startedAt), createdAt: new Date().toISOString() },
      };
      if (resultNode) updateCanvasNode(id, { image: generated.image, workflowResult: { status: 'complete' },
        naturalWidth: dimensions.width, naturalHeight: dimensions.height,
        imageAspectRatio: generated.imageAspectRatio, generation: generated.generation });
      else setCanvasNodes(items => [...items, generated]);
      if (source && !resultNode) setCanvasEdges(items => [...items, { id, source: source.id, target: id, kind: 'canvas-result' }]);
      return { canvasNodeId: id, title, serviceName: data.serviceName, model: data.model };
    } finally {
      canvasJobPending.current = false;
    }
  };

  const useCanvasStyleReference = (reference: StyleReference) => {
    setStyleReference(reference);
    setStylePromptAnalysisDraft(null);
    setStylePromptAnalysisStatus('');
    setActivePage('config');
  };

  const useCanvasStyle = (node: CanvasNode) => {
    if (node.image) useCanvasStyleReference({ image: node.image, mode: 'style', weight: styleReferenceWeight });
  };

  const useDesktopCanvasStyle = async (file: File) => {
    const projectId = currentProjectId;
    const reference = await readStyleReferenceFile(await validateReferenceImage(file), styleReferenceWeight);
    if (!projectId || activeProjectRef.current?.id !== projectId) throw new Error('项目已切换，请在目标项目中重新选择。');
    useCanvasStyleReference(reference);
  };

  const bindCanvasMaterial = async (node: CanvasNode) => {
    if (!node.image || !selectedMaterialRegions.length) return;
    try {
      const image = await (await fetch(node.image)).blob();
      await bindMaterialReferenceFile(new File([image], node.title, { type: image.type }));
      setActivePage('config');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法读取画布图片。');
    }
  };

  const toggleCanvasLink = (source: string, target: string) => {
    if (source === target) return;
    const from = canvasNodes.find(node => node.id === source);
    const config = canvasNodes.find(node => node.id === target)?.workflow;
    const kind = !config ? 'reference-link' : from?.nodeType === 'text' ? 'prompt-input'
      : from?.image && config.operation !== 'generate' ? (config.operation === 'video' ? 'first-frame' : 'image-input') : null;
    if (!kind) return;
    setCanvasEdges((current) => {
      const existing = current.find(edge => edge.kind === kind && edge.source === source && edge.target === target);
      return existing ? current.filter(edge => edge.id !== existing.id)
        : [...current.filter(edge => kind === 'reference-link' || edge.kind !== kind || edge.target !== target),
          { id: crypto.randomUUID(), source, target, kind }];
    });
  };

  const createCanvasWorkflow = (operation: CanvasWorkflow['operation'], position: Pick<CanvasNode, 'x' | 'y'>, source?: CanvasNode) => {
    const id = crypto.randomUUID();
    const branch = source ? canvasEdges.filter(edge => edge.source === source.id
      && ['first-frame', 'image-input', 'prompt-input'].includes(edge.kind)).length : 0;
    const y = (source?.y ?? position.y) + branch * 550;
    const text: CanvasNode = source?.nodeType === 'text' ? source : {
      id: crypto.randomUUID(), nodeType: 'text', source: 'canvas', title: '提示词', text: '',
      x: source ? source.x : position.x, y: source ? y - 192 : y,
    };
    const aspect = source?.imageAspectRatio;
    const config: CanvasNode = {
      id, nodeType: 'workflow', source: 'canvas',
      title: operation === 'video' ? '图生视频配置' : operation === 'edit' ? '图生图配置' : '图片生成配置',
      x: (source?.x ?? position.x) + (source?.width ?? 260) + 104, y,
      workflow: { operation, aspectRatio: aspect && aspect > 1.25 ? '16:9' : aspect && aspect < 0.8 ? '9:16' : '1:1',
        ...(operation === 'video' ? { duration: 5 } : {}) },
    };
    setCanvasNodes(items => [...items, ...(source?.id === text.id ? [] : [text]), config]);
    setCanvasEdges(items => [...items, { id: crypto.randomUUID(), source: text.id, target: id, kind: 'prompt-input' },
      ...(source?.image ? [{ id: crypto.randomUUID(), source: source.id, target: id,
        kind: operation === 'video' ? 'first-frame' as const : 'image-input' as const }] : [])]);
    setCanvasFocus({ nodeId: id, relatedNodeIds: source?.image ? [text.id, source.id] : [text.id] });
  };

  const workflowInput = (id: string, kind: CanvasEdge['kind']) => {
    const edge = canvasEdges.find(item => item.target === id && item.kind === kind);
    return edge && canvasNodes.find(node => node.id === edge.source);
  };

  const runCanvasWorkflow = async (config: CanvasNode, retry?: CanvasNode) => {
    const projectId = activeProjectRef.current?.id;
    const workflow = config.workflow;
    if (!projectId || !workflow || canvasJobPending.current || desktopRenderPending.current
      || desktopAnalysisPending.current || workflowControllers.current.has(config.id) ||
      canvasEdges.some(edge => edge.source === config.id && edge.kind === 'workflow-output'
        && canvasNodes.some(node => node.id === edge.target && node.workflowResult?.status === 'running'))) return;
    const { operation, aspectRatio } = workflow;
    const serviceChoice = workflow.serviceChoice ?? desktopPreferences?.serviceAssignments?.[operation];
    if (!serviceChoice || !modelOptions(imageProfiles, operation).some(item => choiceKey(item.choice) === choiceKey(serviceChoice))) {
      setDesktopSettingsSection(`service-${operation}`);
      return;
    }
    const prompt = workflowInput(config.id, 'prompt-input')?.text?.trim();
    const source = workflowInput(config.id, operation === 'video' ? 'first-frame' : 'image-input');
    if (!prompt || (operation !== 'generate' && !source?.image)) return;
    const count = canvasEdges.filter(edge => edge.kind === 'workflow-output' && edge.source === config.id).length;
    const startedAt = Date.now();
    const running = { status: 'running' as const, serviceChoice, startedAt };
    const result: CanvasNode = retry ? { ...retry, workflowResult: running } : {
      id: crypto.randomUUID(), nodeType: operation === 'video' ? 'video' : 'image', source: 'canvas',
      title: operation === 'video' ? '视频结果' : '图片结果',
      x: config.x + (config.width ?? 304) + 104, y: config.y + count * 550,
      imageAspectRatio: aspectRatio === '16:9' ? 16 / 9 : aspectRatio === '9:16' ? 9 / 16 : 1,
      workflowResult: running,
    };
    const controller = new AbortController();
    workflowControllers.current.set(config.id, controller);
    workflowControllers.current.set(result.id, controller);
    if (retry) updateCanvasNode(result.id, { workflowResult: running });
    else {
      setCanvasNodes(items => [...items, result]);
      setCanvasEdges(items => [...items, { id: crypto.randomUUID(), source: config.id, target: result.id, kind: 'workflow-output' }]);
    }
    setCanvasFocus({ nodeId: result.id });
    try {
      if (operation !== 'video') {
        await runCanvasImageJob({ operation, aspectRatio, serviceChoice, prompt, sourceNodeId: source?.id }, controller.signal, result);
        return;
      }
      canvasJobPending.current = true;
      const response = await fetch('/api/3d/canvas/videos/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, serviceChoice, prompt, aspectRatio, duration: workflow.duration ?? 5, referenceImage: source?.image }),
      });
      const data = await readApiResponse<{ jobId: string; serviceName: string }>(response);
      updateCanvasNode(result.id, { workflowResult: { ...running, providerJobId: data.jobId, serviceName: data.serviceName } });
    } catch (failure) {
      updateCanvasNode(result.id, { workflowResult: { ...running, status: controller.signal.aborted ? 'cancelled' : 'failed',
        error: controller.signal.aborted ? '已取消生成。' : failure instanceof Error ? failure.message : '任务失败。' } });
    } finally {
      if (operation === 'video') canvasJobPending.current = false;
      workflowControllers.current.delete(config.id);
      workflowControllers.current.delete(result.id);
    }
  };

  useEffect(() => {
    const controllers = workflowControllers.current;
    return () => {
      controllers.forEach(controller => controller.abort());
      controllers.clear();
    };
  }, [currentProjectId]);

  useEffect(() => {
    if (!desktop || !currentProjectId) return;
    for (const node of canvasNodes) {
      const task = node.workflowResult;
      if (task?.status !== 'running' || !task.providerJobId || workflowControllers.current.has(node.id)) continue;
      const controller = new AbortController();
      const { signal } = controller;
      workflowControllers.current.set(node.id, controller);
      void (async () => {
        try {
          while (!signal.aborted) {
            const response = await fetch('/api/3d/canvas/videos/query', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
              body: JSON.stringify({ projectId: currentProjectId, serviceChoice: task.serviceChoice, jobId: task.providerJobId }),
            });
            const data = await readApiResponse<{ status: 'running' | 'complete' | 'failed'; videoUrl?: string; error?: string }>(response);
            signal.throwIfAborted();
            if (data.status !== 'running') {
              updateCanvasNode(node.id, { videoUrl: data.videoUrl, workflowResult: { ...task, status: data.status,
                providerJobId: data.status === 'failed' ? undefined : task.providerJobId, error: data.error,
                elapsedMs: Date.now() - (task.startedAt ?? Date.now()) } });
              return;
            }
            await new Promise<void>(resolve => {
              const resume = () => { window.clearTimeout(timer); signal.removeEventListener('abort', resume); resolve(); };
              const timer = window.setTimeout(resume, 4000);
              signal.addEventListener('abort', resume, { once: true });
            });
          }
        } catch (failure) {
          if (!signal.aborted) updateCanvasNode(node.id, { workflowResult: { ...task, status: 'failed',
            error: failure instanceof Error ? failure.message : '查询视频任务失败。' } });
        } finally {
          if (workflowControllers.current.get(node.id) === controller) workflowControllers.current.delete(node.id);
        }
      })();
    }
  }, [canvasNodes, currentProjectId, updateCanvasNode]);

  const stopCanvasWorkflow = (node: CanvasNode) => {
    const task = node.workflowResult;
    if (node.nodeType === 'video' && !task?.providerJobId) return;
    workflowControllers.current.get(node.id)?.abort();
    if (task?.providerJobId) updateCanvasNode(node.id, { workflowResult: { ...task, status: 'cancelled', error: '已暂停本机查询，服务端任务可继续运行。' } });
  };

  const retryCanvasWorkflow = (node: CanvasNode) => {
    if (node.workflowResult?.providerJobId) {
      updateCanvasNode(node.id, { workflowResult: { ...node.workflowResult, status: 'running', error: undefined } });
      return;
    }
    const config = workflowInput(node.id, 'workflow-output');
    if (config) void runCanvasWorkflow(config, node);
  };

  const renderCanvasWorkflow = (node: CanvasNode) => {
    const workflow = node.workflow;
    if (!workflow) return null;
    const { operation } = workflow;
    const video = operation === 'video';
    const options = modelOptions(imageProfiles, operation);
    const choice = workflow.serviceChoice ?? desktopPreferences?.serviceAssignments?.[operation];
    const active = options.find(item => choiceKey(item.choice) === choiceKey(choice));
    const text = workflowInput(node.id, 'prompt-input')?.text?.trim();
    const image = workflowInput(node.id, video ? 'first-frame' : 'image-input');
    const busy = canvasEdges.some(edge => edge.source === node.id && edge.kind === 'workflow-output'
      && canvasNodes.some(result => result.id === edge.target && result.workflowResult?.status === 'running'));
    const caps = active?.capabilities;
    const supportedRatios = (caps?.aspectRatios?.filter(r => r === '16:9' || r === '1:1' || r === '9:16') as CanvasWorkflow['aspectRatio'][] | undefined);
    const ratioChoices: CanvasWorkflow['aspectRatio'][] = supportedRatios?.length ? supportedRatios : ['16:9', '1:1', '9:16'];
    const durationChoices = caps?.durations?.length ? caps.durations : [5, 8, 10];
    const currentRatio = ratioChoices.includes(workflow.aspectRatio) ? workflow.aspectRatio : ratioChoices[0];
    const currentDuration = durationChoices.includes(workflow.duration ?? 5) ? (workflow.duration ?? 5) : (caps?.defaultDuration ?? durationChoices[0]);
    const update = (patch: Partial<CanvasWorkflow>) => updateCanvasNode(node.id, { workflow: { ...workflow, ...patch } });
    return <div className="grid min-h-0 flex-1 content-start gap-2 overflow-auto p-2 text-xs">
      <label className="field-label">模型<select className="field-control" aria-label="工作流模型" disabled={busy}
        value={choiceKey(workflow.serviceChoice)} onChange={event => {
          const picked = options.find(item => choiceKey(item.choice) === event.target.value);
          const nextCaps = picked?.capabilities;
          const nextRatios = (nextCaps?.aspectRatios?.filter(r => r === '16:9' || r === '1:1' || r === '9:16') as CanvasWorkflow['aspectRatio'][] | undefined);
          const nextDurations = nextCaps?.durations;
          update({
            serviceChoice: picked?.choice,
            ...(nextRatios?.length && !nextRatios.includes(workflow.aspectRatio) ? { aspectRatio: nextRatios[0] } : {}),
            ...(video && nextDurations?.length && !nextDurations.includes(workflow.duration ?? 5) ? { duration: nextCaps?.defaultDuration ?? nextDurations[0] } : {}),
          });
        }}>
        <option value="">{!workflow.serviceChoice && active ? `默认 · ${active.label}` : '使用默认模型'}</option>
        {workflow.serviceChoice && !active && <option value={choiceKey(workflow.serviceChoice)} disabled>模型不可用</option>}
        {options.map(item => <option key={choiceKey(item.choice)} value={choiceKey(item.choice)}>{item.label}</option>)}
      </select></label>
      <div className={video ? 'grid grid-cols-2 gap-2' : ''}>
        <label className="field-label">画幅<select className="field-control" value={currentRatio} disabled={busy}
          onChange={event => update({ aspectRatio: event.target.value as CanvasWorkflow['aspectRatio'] })}>
          {ratioChoices.map(r => <option key={r} value={r}>{r}</option>)}
        </select></label>
        {video && <label className="field-label">时长（秒）<select className="field-control" value={currentDuration} disabled={busy}
          onChange={event => update({ duration: Number(event.target.value) })}>
          {durationChoices.map(d => <option key={d} value={d}>{d}</option>)}
        </select></label>}
      </div>
      <div className="truncate workbench-muted" title={text}>提示词 · {text || '请填写或连入文本节点'}</div>
      {operation !== 'generate' && <div className="flex min-w-0 items-center gap-2 workbench-muted">
        {image?.image && <img src={image.image} alt="" className="h-9 w-12 shrink-0 rounded object-cover" />}
        <span className="truncate">{video ? '首帧' : '参考图'} · {image?.title ?? '请连入图片节点'}</span>
      </div>}
      {active ? (() => {
        const p = active.pricing;
        const estPts = p
          ? (p.pricingMode === 'per_second'
            ? Math.max(1, Math.ceil(Number(p.costPointsPerSecond || 0) * Number(currentDuration || 5)))
            : p.costPoints)
          : 0;
        const ptsSuffix = estPts > 0 ? ` · ${estPts} 积分` : '';
        return <button type="button" className="primary-button justify-center" disabled={busy || !text || (operation !== 'generate' && !image?.image)}
          onClick={() => void runCanvasWorkflow(node)}>{busy ? '生成中…' : `${video ? '生成视频' : '生成图片'}${ptsSuffix}`}</button>;
      })()
        : <button type="button" className="secondary-button" onClick={() => setDesktopSettingsSection(`service-${operation}`)}>配置模型</button>}
    </div>;
  };

  const openProject = useCallback(async (projectId: string, options: { updateUrl?: boolean; skipSave?: boolean } = {}) => {
    if (!requireAuth('登录后才能打开 3D 项目')) return;
    try {
      if (!options.skipSave && isWorkspaceReadyRef.current) await saveCurrentProject();
      isWorkspaceReadyRef.current = false;
      setProjectError(null);
      const project = await projectRepository.loadProject(projectId);
      if (!project) throw new Error('项目不存在。');
      activeProjectRef.current = {
        id: project.id,
        name: project.name,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
      };
      setCurrentProjectId(project.id);
      setCurrentProjectName(project.name);
      applyWorkspace(project.workspace, true);
      await projectRepository.setActiveProjectId(project.id);
      setProjects((items) => items.map((item) => ({ ...item, isActive: item.id === project.id })));
      if (options.updateUrl) {
        window.history.pushState(null, '', `/3d?projectId=${encodeURIComponent(project.id)}`);
      }
      setProjectScreen('workspace');
      setSaveStatus('saved');
      isWorkspaceReadyRef.current = true;
    } catch (openError) {
      setProjectError(openError instanceof Error ? openError.message : '无法打开项目。');
      setProjectScreen('home');
    }
  }, [applyWorkspace, requireAuth, saveCurrentProject]);

  const importSketchUp = async (ticket: SketchUpImport) => {
    if (!desktop || sketchUpPending.current || agentPending.current || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current
      || isOptimizingModel || desktopSettingsSection || isProjectsLoading || !authUser
      || (trialStatus.required && (trialStatus.error || trialStatus.license?.state !== 'active'))) return;
    sketchUpPending.current = true;
    setSketchUpSyncing(true);
    const fromMax = ticket.provider === '3ds-max';
    const fromBlender = ticket.provider === 'blender';
    const label = fromMax ? '3ds Max' : fromBlender ? 'Blender' : 'SketchUp';
    setSketchUpNotice(`正在接收 ${label} 场景…`);
    try {
      if (ticket.error) throw new Error(ticket.error);
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      if (!await saveCurrentProject()) throw new Error(`当前项目保存失败，请保存后在 ${label} 重新发送。`);
      const response = await fetch(fromMax ? '/api/3ds-max/import' : fromBlender ? '/api/blender/import' : '/api/sketchup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ticket.id, initialWorkspace: createEmptyWorkspace(promptPresetCatalog?.defaults) }),
      });
      const result = await readApiResponse<{ projectId: string; updated: boolean; needsRebind: boolean }>(response);
      await openProject(result.projectId, { updateUrl: true, skipSave: true });
      void loadProjects();
      const detail = result.needsRebind ? ' 模型已变更，请重新绑定局部材质区域。' : '';
      setSketchUpNotice(`${label} 项目已${result.updated ? '更新' : '导入'}。${detail}`);
    } catch (error) {
      await desktop.dismissSketchUp(ticket.id, ticket.provider).catch(() => {});
      setSketchUpNotice(error instanceof Error ? error.message : `${label} 同步失败，请重试。`);
    } finally {
      sketchUpPending.current = false;
      setSketchUpSyncing(false);
    }
  };

  const importSketchUpRef = useRef(importSketchUp);
  importSketchUpRef.current = importSketchUp;
  useEffect(() => {
    const bridge = desktop;
    if (!bridge?.nextSketchUp || isTrialLocked) return;
    let disposed = false;
    let polling = false;
    const poll = async () => {
      if (disposed || polling) return;
      polling = true;
      try {
        const ticket = await bridge.nextSketchUp().catch(() => null);
        if (ticket && !disposed) await importSketchUpRef.current(ticket);
      } finally {
        polling = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 850);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [isTrialLocked]);

  useEffect(() => {
    if (!desktop || isTrialLocked) return;
    let disposed = false;
    let polling = false;
    const pollDcc = async () => {
      if (disposed || polling || document.hidden) return;
      polling = true;
      try {
        const res = await fetch('/api/dcc/status');
        if (!res.ok) return;
        const status = await res.json() as { latestFrameMeta?: { seq?: number } | null };
        const nextSeq = status?.latestFrameMeta?.seq ?? 0;
        if (nextSeq > dccLiveSeqRef.current) {
          const frameRes = await fetch('/api/dcc/viewport/latest');
          if (!frameRes.ok) return;
          const payload = await frameRes.json() as { frame?: DccLiveFrame | null };
          if (payload?.frame && !disposed) {
            const cam = payload.frame.camera;
            const camSig = cam ? JSON.stringify([cam.position, cam.target, cam.fov]) : '';
            if (camSig && dccLastCameraSigRef.current && dccLastCameraSigRef.current !== camSig) {
              setDccCameraChangedNotice(true);
            }
            if (camSig) dccLastCameraSigRef.current = camSig;
            dccLiveSeqRef.current = payload.frame.seq;
            setDccLiveFrame(payload.frame);
            setDccLiveActive(true);
            setProjectScreen('workspace');
          }
        }
      } catch {
        // Ignore transient poll errors while desktop backend initializes.
      } finally {
        polling = false;
      }
    };
    void pollDcc();
    const timer = window.setInterval(() => { void pollDcc(); }, 1000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [isTrialLocked]);

  const refreshDccViewport = async () => {
    if (!dccLiveFrame || dccLiveRefreshing) return;
    setDccLiveRefreshing(true);
    try {
      const response = await fetch('/api/dcc/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: dccLiveFrame.provider, action: 'capture_viewport', timeoutMs: 18000 }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || '未能触发建模软件刷新视口，请确认实时跟随已开启。');
      }
      const frameRes = await fetch('/api/dcc/viewport/latest');
      if (frameRes.ok) {
        const payload = await frameRes.json() as { frame?: DccLiveFrame | null };
        if (payload?.frame) {
          dccLiveSeqRef.current = payload.frame.seq;
          setDccLiveFrame(payload.frame);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新实时视口失败。');
    } finally {
      setDccLiveRefreshing(false);
    }
  };

  const previewDccGuideMaps = async () => {
    if (!dccLiveFrame || dccGuideLoading) return;
    setDccGuideLoading(true);
    try {
      const processed = await processLiveImageForRender(dccLiveFrame.image, {
        targetLongEdge: 1920,
        trimBlackBorders: true,
      });
      const [lineartImage, localDepthNormal] = await Promise.all([
        generateCleanLineartFromImage(processed.image, processed.width, processed.height),
        estimateLocalDepthAndNormal(processed.image, processed.width, processed.height).catch(() => null),
      ]);
      const depthImage = localDepthNormal?.depthImage
        ?? (dccLiveFrame.depthImage
          ? await cropChannelDataUrl(dccLiveFrame.depthImage, processed.crop, processed.width, processed.height, false)
          : undefined);
      const pinsToBake: LiveMaterialPin[] = visibleLivePins.map((p) => ({
        number: p.number,
        targetX: p.targetX,
        targetY: p.targetY,
        labelX: p.labelX,
        labelY: p.labelY,
      }));
      const referenceWithPins = pinsToBake.length > 0
        ? await bakeMaterialPinsOnLiveImage(processed.image, pinsToBake, processed.crop)
        : processed.image;
      const referenceWithAnnotations = await bakeAnnotationsOnLiveImage(referenceWithPins, viewportAnnotations, processed.crop);
      setGuidePreview({
        referenceImage: referenceWithAnnotations,
        ...(lineartImage ? { lineartImage } : {}),
        ...(depthImage ? { depthImage } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '控制图预览生成失败。');
    } finally {
      setDccGuideLoading(false);
    }
  };

  const createSolidColorSwatch = (hex: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, 256, 256);
    }
    return canvas.toDataURL('image/png');
  };

  const bindSolidColorMaterial = (hex = '#E6DDD1') => {
    if (!selectedMaterialRegions.length) return;
    const swatch = createSolidColorSwatch(hex);
    const binding: MaterialBinding = {
      id: crypto.randomUUID(),
      category: activeMaterialCategory,
      regions: selectedMaterialRegions,
      referenceImage: swatch,
      maskImage: '',
      weight: 0.85,
      instruction: `纯色材质，主色调 ${hex}`,
    };
    setMaterialBindings((items) => [...items.slice(0, MAX_MATERIAL_BINDINGS - 1), binding]);
    setSelectedMaterialRegions([]);
    setHighlightedBindingId(binding.id);
    setRegionDialogBindingId(binding.id);
  };

  const updateMaterialBindingSolidColor = (bindingId: string, hex: string) => {
    const swatch = createSolidColorSwatch(hex);
    setMaterialBindings((items) => items.map((item) => {
      if (item.id !== bindingId) return item;
      const nextInstruction = /主色调\s*#[0-9A-Fa-f]{6}/.test(item.instruction)
        ? item.instruction.replace(/主色调\s*#[0-9A-Fa-f]{6}/, `主色调 ${hex.toUpperCase()}`)
        : item.instruction.trim()
          ? `${item.instruction.trim()}，主色调 ${hex.toUpperCase()}`
          : `纯色材质，主色调 ${hex.toUpperCase()}`;
      return { ...item, referenceImage: swatch, instruction: nextInstruction };
    }));
  };

  const pasteMaterialToBinding = async (bindingId: string) => {
    if (!navigator.clipboard?.read) {
      setError('当前浏览器环境不支持读取剪贴板图片，请直接点击「资源库」上传。');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        const referenceImage = await blobAsDataUrl(blob);
        setMaterialBindings((items) => items.map((entry) => (
          entry.id === bindingId ? { ...entry, referenceImage } : entry
        )));
        setError(null);
        return;
      }
      setError('剪贴板中没有可用图片。请先从微信、网页或截图工具复制一张材质图。');
    } catch {
      setError('无法读取剪贴板图片，请确认已复制图片或通过「资源库」上传。');
    }
  };

  const renameMaterialRegionLabel = (bindingId: string, targetRegion: MaterialRegion, nextLabel: string) => {
    setMaterialBindings((items) => items.map((binding) => {
      if (binding.id !== bindingId) return binding;
      const nextRegions = binding.regions.map((r) => (
        isSameMaterialRegion(r, targetRegion) ? { ...r, label: nextLabel } : r
      ));
      const isFirst = binding.regions.length > 0 && isSameMaterialRegion(binding.regions[0], targetRegion);
      return {
        ...binding,
        regions: nextRegions,
        objectName: isFirst ? nextLabel : (binding.objectName ?? nextRegions[0]?.label),
      };
    }));
  };

  const mergeMaterialBindingInto = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setMaterialBindings((items) => {
      const source = items.find((b) => b.id === sourceId);
      const target = items.find((b) => b.id === targetId);
      if (!source || !target) return items;
      const mergedRegions = dedupeMaterialRegions([...target.regions, ...source.regions]);
      return items
        .filter((b) => b.id !== sourceId)
        .map((b) => (b.id === targetId ? {
          ...b,
          regions: mergedRegions,
          referenceImage: b.referenceImage || source.referenceImage,
          instruction: b.instruction.trim() ? b.instruction : source.instruction,
        } : b));
    });
    setHighlightedBindingId(targetId);
    setRegionDialogBindingId(targetId);
  };

  const handleDccLiveImageClick = (event: React.MouseEvent<HTMLImageElement>) => {
    if (!isMaterialBindingMode || !dccLiveFrame) return;
    const img = event.currentTarget;
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height || !img.naturalWidth || !img.naturalHeight) return;

    const imgAspect = img.naturalWidth / img.naturalHeight;
    const boxAspect = rect.width / rect.height;
    let drawW = rect.width;
    let drawH = rect.height;
    let offsetX = 0;
    let offsetY = 0;

    if (boxAspect > imgAspect) {
      drawH = rect.height;
      drawW = rect.height * imgAspect;
      offsetX = (rect.width - drawW) / 2;
    } else {
      drawW = rect.width;
      drawH = rect.width / imgAspect;
      offsetY = (rect.height - drawH) / 2;
    }

    const normX = (event.clientX - rect.left - offsetX) / drawW;
    const normY = (event.clientY - rect.top - offsetY) / drawH;
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return;

    const h = normX < 0.33 ? '左侧' : normX > 0.67 ? '右侧' : '中央';
    const v = normY < 0.33 ? '上部' : normY > 0.67 ? '下部' : '中部';
    const pinRegion: MaterialRegion = {
      meshPath: `dcc-pin:${crypto.randomUUID()}`,
      materialIndex: 0,
      label: `编号点位（${h}${v}）`,
      pinX: normX,
      pinY: normY,
      pinLabelX: Math.min(0.92, Math.max(0.02, normX - 0.02)),
      pinLabelY: Math.max(0.03, normY - 0.08),
    };
    handleMaterialRegionSelect(pinRegion, event.ctrlKey || event.metaKey || event.shiftKey);
  };

  const handleMoveLivePinLabel = (pinId: string, labelX: number, labelY: number) => {
    setSelectedMaterialRegions((regions) => regions.map((r) => (
      r.meshPath === pinId ? { ...r, pinLabelX: labelX, pinLabelY: labelY } : r
    )));
    setMaterialBindings((items) => items.map((binding) => (
      binding.regions.some((r) => r.meshPath === pinId)
        ? {
          ...binding,
          regions: binding.regions.map((r) => (
            r.meshPath === pinId ? { ...r, pinLabelX: labelX, pinLabelY: labelY } : r
          )),
        }
        : binding
    )));
  };

  const handleMoveLivePinTarget = (pinId: string, targetX: number, targetY: number) => {
    setSelectedMaterialRegions((regions) => regions.map((r) => (
      r.meshPath === pinId ? { ...r, pinX: targetX, pinY: targetY } : r
    )));
    setMaterialBindings((items) => items.map((binding) => (
      binding.regions.some((r) => r.meshPath === pinId)
        ? {
          ...binding,
          regions: binding.regions.map((r) => (
            r.meshPath === pinId ? { ...r, pinX: targetX, pinY: targetY } : r
          )),
        }
        : binding
    )));
  };

  const handleSelectLivePin = (bindingId: string) => {
    const found = materialBindings.find((b) => b.id === bindingId);
    if (found && (found.category === 'hard' || found.category === 'soft')) {
      setActiveMaterialCategory(found.category);
    }
    setHighlightedBindingId((prev) => (prev === bindingId ? null : bindingId));
  };

  const handleClearLivePins = () => {
    setSelectedMaterialRegions((regions) => regions.filter((r) => !r.meshPath.startsWith('dcc-pin:')));
    setMaterialBindings((items) => items.filter((b) => !b.regions.some((r) => r.meshPath.startsWith('dcc-pin:'))));
    setHighlightedBindingId(null);
    setDccCameraChangedNotice(false);
  };

  const handlePreviewCameraMotion = (config: CameraMotionConfig) => {
    if (!viewportRef.current) return;
    setMotionPreviewing(true);
    setMotionProgress(0);
    viewportRef.current.previewCameraMotion(
      config,
      (t) => setMotionProgress(t),
      () => {
        setMotionPreviewing(false);
        setMotionProgress(0);
      },
    );
  };

  const handleStopCameraMotion = () => {
    viewportRef.current?.stopCameraMotion();
    setMotionPreviewing(false);
    setMotionProgress(0);
  };

  const handleGenerateMotionKeyframes = (config: CameraMotionConfig, _videoPrompt: string) => {
    const anchor = viewportRef.current?.getMotionAnchor();
    if (!anchor) {
      setError('请先打开 3D 模型视口再记录运镜关键帧。');
      return;
    }
    const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === config.presetId) ?? CAMERA_MOTION_PRESETS[0];
    const isFull360 = config.presetId === 'orbit' && config.orbitAngle === 360;
    const baseName = config.presetId === 'orbit'
      ? `${motionLabelWithDirection(preset, config.direction)} ${config.orbitAngle ?? 60}°`
      : motionLabelWithDirection(preset, config.direction);
    const count = config.keyframeCount;
    const stops = Array.from({ length: count }, (_, idx) => {
      const t = isFull360 ? idx / count : (count <= 1 ? 0 : idx / (count - 1));
      const tag = idx === 0
        ? '起点'
        : (!isFull360 && idx === count - 1)
          ? '终点'
          : isFull360
            ? `${Math.round(t * 360)}°`
            : `第${idx + 1}帧`;
      return { t, tag };
    });
    const baseFrame = viewedCamera?.frame ?? selectedCamera?.frame ?? { mode: 'preset' as const, preset: '16:9' as const, width: 1920, height: 1080 };

    const created: RenderCamera[] = stops.map(({ t, tag }) => {
      const pose = sampleCameraMotionPose(anchor.state, anchor.target, anchor.sceneRadius, config, t);
      return normalizeRenderCamera({
        ...anchor.state,
        position: pose.position,
        quaternion: pose.quaternion,
        target: pose.target,
        id: crypto.randomUUID(),
        name: `${baseName} · ${tag}`,
        frame: { ...baseFrame },
        targetLocks: { sameHeight: false, sameX: false },
      });
    });

    setCameras((items) => [...items, ...created]);
    if (created[0]) setSelectedCameraId(created[0].id);
    setSketchUpNotice(`已记录「${baseName}」的 ${created.length} 个关键帧机位（可在右侧相机列表依次查看或出图）`);
  };

  const motionVideoExportPoints = trialStatus.license?.state === 'active'
    ? (typeof trialStatus.features?.motionVideoPoints === 'number' ? trialStatus.features.motionVideoPoints : 10)
    : 0;

  const handleRecordMotionVideo = async (
    config: CameraMotionConfig,
    style: MotionVideoStyle,
    durationSec: 3 | 5,
    videoPrompt: string,
  ) => {
    if (!viewportRef.current || motionRecording) return;
    if (!currentProjectId) {
      setError('请先打开或保存一个本地 3D 项目，再录制运镜视频到画布。');
      return;
    }
    if (motionVideoExportPoints > 0 && desktop?.chargeTrialFeature) {
      const currentBalance = trialStatus.license?.balancePoints ?? 0;
      if (currentBalance < motionVideoExportPoints) {
        setError(`积分不足：导入 3D 运镜视频到画布需 ${motionVideoExportPoints} 积分，当前余额 ${currentBalance} 积分。`);
        return;
      }
    }
    setMotionRecording(true);
    setMotionProgress(0);
    setError(null);
    try {
      const { blob, aspectRatio } = await viewportRef.current.recordCameraMotionVideo(
        config,
        { style, durationSec },
        (t) => setMotionProgress(t),
      );
      const videoDataUrl = await blobAsDataUrl(blob);
      const res = await fetch('/api/3d/motion-video/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: currentProjectId, videoDataUrl }),
      });
      const saved = await readApiResponse<{ videoUrl: string; assetId: string }>(res);

      const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === config.presetId) ?? CAMERA_MOTION_PRESETS[0];
      const baseName = config.presetId === 'orbit'
        ? `${motionLabelWithDirection(preset, config.direction)} ${config.orbitAngle ?? 60}°`
        : motionLabelWithDirection(preset, config.direction);
      const styleLabel = style === 'clay' ? '白模参考' : style === 'depth' ? '深度视频' : '带材质参考';
      if (motionVideoExportPoints > 0 && desktop?.chargeTrialFeature) {
        await desktop.chargeTrialFeature({
          feature: 'motion_video_export',
          label: `3D 运镜导入画布 · ${baseName} (${durationSec}s)`,
        });
        void refreshTrial().catch(() => {});
      }
      const maxX = canvasNodes.reduce((acc, node) => Math.max(acc, node.x + (node.width ?? 320)), 80);
      const newVideoNode: CanvasNode = {
        id: crypto.randomUUID(),
        nodeType: 'video',
        source: 'render',
        title: `${baseName} · ${styleLabel} (${durationSec}s)`,
        videoUrl: saved.videoUrl,
        text: videoPrompt,
        x: maxX + 80,
        y: 120,
        imageAspectRatio: aspectRatio || 16 / 9,
      };
      setCanvasNodes((items) => [...items, newVideoNode]);
      setCanvasFocus({ nodeId: newVideoNode.id });
      setSketchUpNotice(`已保存「${newVideoNode.title}」到无限画布，切到「画布」即可播放、下载或作为视频参考！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '录制运镜视频失败。');
    } finally {
      setMotionRecording(false);
      setMotionProgress(0);
    }
  };

  const exitDccLiveViewport = async () => {
    setDccLiveActive(false);
    setDccLiveFrame(null);
    await fetch('/api/dcc/viewport/clear', { method: 'POST' }).catch(() => {});
  };

  const createProjectCardFromParent = useCallback(async (name: string, options: { openAfterCreate?: boolean; apiConnectionId?: string; projectParentToken?: string } = {}) => {
    if (!requireAuth('登录后才能创建 3D 项目')) return;
    const projectName = name.trim() || '未命名项目';
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: crypto.randomUUID(),
      name: projectName,
      createdAt: now,
      updatedAt: now,
      apiConnectionId: options.apiConnectionId,
      workspace: createEmptyWorkspace(promptPresetCatalog?.defaults ?? defaultPromptSelections),
    };
    try {
      if (isWorkspaceReadyRef.current) await saveCurrentProject();
      const summary = await projectRepository.saveProject(project, options.projectParentToken);
      updateProjectSummary(summary);
      setProjectError(null);
      if (options.openAfterCreate) {
        window.history.replaceState(null, '', `/3d?projectId=${encodeURIComponent(project.id)}`);
        await openProject(project.id);
        return;
      }
      setProjectScreen('home');
    } catch (createError) {
      setProjectError(createError instanceof Error ? createError.message : '无法创建项目。');
      setProjectScreen('home');
    }
  }, [openProject, promptPresetCatalog?.defaults, requireAuth, saveCurrentProject, updateProjectSummary]);

  useEffect(() => {
    const handleParentMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const message = event.data;
      if (!message || typeof message !== 'object' || message.type !== 'threesi:create-3d-project') return;
      void createProjectCardFromParent(typeof message.name === 'string' ? message.name : '未命名项目');
    };
    window.addEventListener('message', handleParentMessage);
    return () => window.removeEventListener('message', handleParentMessage);
  }, [createProjectCardFromParent]);

  useEffect(() => {
    if (routeHandledRef.current || isProjectsLoading || !isAuthChecked) return;
    const params = new URLSearchParams(window.location.search);
    const hasProjectRoute = Boolean(params.get('projectId') || params.get('newProjectName'));
    if (!hasProjectRoute) {
      if (authUser) routeHandledRef.current = true;
      if (!desktop) redirectToMagicThree();
      return;
    }
    if (!authUser) {
      if (params.get('projectId') || params.get('newProjectName')) openAuthDialog('登录后才能打开 3D 项目');
      return;
    }
    routeHandledRef.current = true;
    const projectId = params.get('projectId');
    const newProjectName = params.get('newProjectName');
    const apiConnectionId = params.get('apiConnectionId');
    if (projectId) {
      void openProject(projectId);
      return;
    }
    if (newProjectName) {
      void createProjectCardFromParent(newProjectName, { openAfterCreate: true, apiConnectionId: apiConnectionId || undefined });
    }
  }, [authUser, createProjectCardFromParent, isAuthChecked, isProjectsLoading, openAuthDialog, openProject]);

  const renameProject = useCallback(async (project: ProjectSummary, name: string) => {
    if (name === project.name) return;
    try {
      const summary = await projectRepository.renameProject(project.id, name);
      updateProjectSummary(summary);
      if (activeProjectRef.current?.id === project.id) {
        activeProjectRef.current = { ...activeProjectRef.current, name, updatedAt: summary.updatedAt };
        setCurrentProjectName(name);
      }
    } catch (renameError) {
      setProjectError(renameError instanceof Error ? renameError.message : '无法重命名项目。');
    }
  }, [updateProjectSummary]);

  const deleteProject = useCallback(async (project: ProjectSummary) => {
    try {
      await projectRepository.deleteProject(project.id);
      setProjects((items) => items.filter((item) => item.id !== project.id));
      if (activeProjectRef.current?.id === project.id) {
        activeProjectRef.current = null;
        isWorkspaceReadyRef.current = false;
        setCurrentProjectId(null);
        setCurrentProjectName('');
      }
    } catch (deleteError) {
      setProjectError(deleteError instanceof Error ? deleteError.message : '无法删除项目。');
    }
  }, []);

  const returnToProjectHome = useCallback(async () => {
    if (desktop) {
      if (!await flushDesktopProject()) return;
      activeProjectRef.current = null;
      isWorkspaceReadyRef.current = false;
      setCurrentProjectId(null);
      setProjectScreen('home');
      window.history.replaceState(null, '', '/3d');
      return;
    }
    await saveCurrentProject();
    redirectToMagicThree();
  }, [flushDesktopProject, saveCurrentProject]);

  const changeDesktopFolder = async (restoreDefault = false) => {
    if (!desktop) return;
    const changed = await (restoreDefault ? desktop.resetFolder() : desktop.chooseFolder());
    if (changed) setDesktopPreferences(await desktop.getSettings());
  };

  const showResultOnCanvas = (taskId: string) => {
    const item = imageHistory.find((entry) => entry.id === taskId);
    if (!item?.generatedImage) return;
    const existingResult = canvasNodes.find((node) => node.taskId === taskId && node.kind === 'result');
    if (!existingResult) {
      const row = history.length - history.findIndex((entry) => entry.id === taskId) - 1;
      const node = createCanvasRenderImage(taskId, item.generatedImage, row);
      setCanvasNodes((current) => current.some((saved) => saved.id === node.id) ? current : [...current, node]);
    }
    setIsHistoryDialogOpen(false);
    setCanvasFocus({ nodeId: existingResult?.id ?? `${taskId}:result` });
    setActivePage('output');
  };

  const canvasImageHistory = canvasNodes.filter(node => node.generation && node.image).slice().reverse();
  const latestCanvasImage = [...canvasNodes].reverse().find(node => node.generation || (node.kind === 'result' && node.taskId));

  const projectForAgent = () => ({
    name: currentProjectName,
    hasModel: Boolean(modelBlob || sketchUpLink?.nativeAssetId),
    objects: sceneObjects.length,
    camera: viewedCamera ? { name: viewedCamera.name, focalLength: viewedCamera.focalLength, frame: viewedCamera.frame } : null,
    prompt,
    materialGroups: materialBindings.map((binding) => ({ category: binding.category, instruction: binding.instruction })),
    hasStyleReference: Boolean(styleReference),
    resultCount: history.length,
    canvasSelection: selectedCanvasImage ? { title: selectedCanvasImage.title } : null,
    canvasModels: {
      generate: desktopPreferences?.serviceAssignments?.generate?.model,
      edit: desktopPreferences?.serviceAssignments?.edit?.model,
    },
  });

  const agentContext = async (includeImages: boolean) => {
    if (isOptimizingModel || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current) throw new Error('请等待当前任务完成后再使用助手。');
    const images: Record<string, string> = {};
    if (!includeImages) return { context: projectForAgent(), images };
    const resize = async (source: string) => {
      const bitmap = await createImageBitmap(await (await fetch(source)).blob());
      try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法读取视口截图。');
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.82);
      } finally { bitmap.close(); }
    };
    const liveActive = Boolean(dccLiveActive && dccLiveFrame?.image);
    if (liveActive && dccLiveFrame?.image) {
      try {
        images.viewport = await resize(dccLiveFrame.image);
      } catch {
        // Fallback if live viewport image cannot be decoded.
      }
    } else if (modelBlob || sketchUpLink?.nativeAssetId || sceneObjects.length || backgroundBlob) {
      try {
        const inputs = viewportRef.current?.captureRenderInputs({ depth: false, normal: false, lineart: false, colorBlocks: false }, 1280);
        if (inputs?.referenceImage) images.viewport = inputs.referenceImage;
      } catch {
        // The reference image is usable while the new project's viewport initializes.
      }
    }
    if (styleReference?.image) images.styleReference = await resize(styleReference.image);
    return {
      context: {
        ...projectForAgent(),
        viewportAvailable: Boolean(images.viewport),
        liveViewportActive: liveActive,
        ...(liveActive && dccLiveFrame ? { liveProvider: dccLiveFrame.provider, liveSceneName: dccLiveFrame.sceneName } : {}),
      },
      images,
    };
  };

  const importAgentAttachments = async (attachments: AgentAttachment[], signal: AbortSignal) => {
    const active = activeProjectRef.current;
    if (!desktop || !active || !isWorkspaceReadyRef.current) throw new Error('请先打开一个本地项目。');
    const modelFile = attachments.find((item) => item.kind === 'model')?.file;
    const imageFile = attachments.find((item) => item.kind === 'styleReference')?.file;
    const createProject = Boolean(modelFile && (modelBlob || sketchUpLink?.nativeAssetId || sceneObjects.length));
    const name = modelFile?.name.replace(/\.glb$/i, '').trim() || '导入的模型';
    const updatedAt = new Date().toISOString();
    const target = createProject ? { id: crypto.randomUUID(), name, createdAt: updatedAt } : active;
    const workspace = createProject ? createEmptyWorkspace(promptPresetCatalog?.defaults) : collectWorkspace();

    const reference = imageFile ? await readStyleReferenceFile(await validateReferenceImage(imageFile), workspace.styleReferenceWeight) : null;
    signal.throwIfAborted();
    const optimized = modelFile ? await optimizeModelFile(modelFile, signal) : null;
    if (optimized) { workspace.modelBlob = optimized.model; delete workspace.sketchUpLink; }
    if (reference) {
      workspace.styleReference = reference;
      workspace.stylePromptAnalysisDraft = null;
    }

    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    await desktopSaveQueue.current;
    signal.throwIfAborted();
    const summary = await projectRepository.saveProject({ ...target, updatedAt, workspace }).catch((error: unknown) => {
      throw new Error(`保存导入结果失败，请检查项目目录可写和剩余空间后重试。${error instanceof Error ? ` ${error.message}` : ''}`);
    });
    updateProjectSummary(summary);
    const imported = attachments.map(({ file }) => file.name).join('、');
    if (createProject) return { projectId: summary.id, content: `已导入 ${imported}，并保存为新项目「${summary.name}」。` };

    activeProjectRef.current = { ...active, updatedAt };
    flushSync(() => {
      if (optimized) {
        setModelBlob(optimized.model);
        setSketchUpLink(undefined);
        setModelOptimizationSummary(optimized.summary);
      }
      if (reference) {
        setStyleReference(reference);
        setStylePromptAnalysisDraft(null);
        setStylePromptAnalysisStatus('');
      }
      setSaveStatus('saved');
      setError(null);
    });
    if (optimized) viewportRef.current?.resetCamera();
    return { content: `已导入 ${imported}，并保存到当前项目。` };
  };

  const openAgentProject = async (id: string) => {
    if (!await flushDesktopProject()) return;
    await openProject(id, { updateUrl: true, skipSave: true });
    if (activeProjectRef.current?.id === id) setAgentOpen(true);
  };

  const importAgentSketchUpPath = async (file: string, name: string, signal: AbortSignal, status: (text: string) => void, projectParentToken?: string) => {
    const active = activeProjectRef.current;
    if (!desktop || sketchUpPending.current || (active && !isWorkspaceReadyRef.current)) throw new Error('项目库正在忙，请稍后重试。');
    const stages: Record<string, string> = { reading: '读取模型', geometry: '处理几何和贴图', opening: '正在打开 SketchUp', exporting: '正在导出模型和贴图', saving: '保存项目' };
    let result: { projectId: string; updated: boolean; needsRebind?: boolean; cached?: boolean; warnings?: string[]; usedExistingLocation?: boolean } | undefined;
    sketchUpPending.current = true;
    try {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      if (!await saveCurrentProject()) throw new Error('当前项目保存失败，请保存后重试。');
      signal.throwIfAborted();
      const response = await fetch('/api/sketchup/import-path', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ file, projectId: active?.id ?? null, projectParentToken, initialWorkspace: createEmptyWorkspace(promptPresetCatalog?.defaults) }),
      });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, '无法启动 SketchUp 导入。'));
      if (!response.body) throw new Error('无法读取 SketchUp 导入进度。');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line) continue;
            const event = JSON.parse(line);
            if (event.error) throw new Error(event.error);
            if (event.stage && stages[event.stage]) status(`${stages[event.stage]} · ${name}…`);
            if (event.result) result = event.result;
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      if (!result) throw new Error('SketchUp 导入未完成，请重试。');
      if (active && result.projectId === active.id) {
        // Refresh before autosave resumes so the previous model cannot overwrite the new import.
        isWorkspaceReadyRef.current = false;
        try {
          const updated = await projectRepository.loadProject(active.id);
          if (!updated) throw new Error('项目不存在。');
          activeProjectRef.current = { ...active, updatedAt: updated.updatedAt };
          flushSync(() => { applyWorkspace(updated.workspace); setAgentOpen(true); });
          isWorkspaceReadyRef.current = true;
        } catch {
          return { projectId: active.id, content: `已保存 ${name}。请点「打开项目」重新载入模型。` };
        }
      }
      await loadProjects();
      const detail = result.needsRebind ? ' 模型已变更，请重新绑定局部材质区域。' : '';
      const warnings = result.warnings?.length ? ` 有 ${result.warnings.length} 条材质提示，可在项目内查看。` : '';
      const locationNotice = result.usedExistingLocation ? ' 已沿用项目原保存位置。' : '';
      return { projectId: result.projectId, content: `${result.cached ? '已复用缓存' : result.updated ? '已更新' : '已导入'} ${name}。${locationNotice}${detail}${warnings}` };
    } finally {
      sketchUpPending.current = false;
    }
  };

  const importLibrarySkp = async (file: File, projectParentToken?: string) => {
    if (!desktop || manualSkp.current || agentPending.current) return;
    if (!/\.skp$/i.test(file.name)) { setSketchUpNotice('请一次选择一个 .skp 文件。'); return; }
    const abort = new AbortController();
    manualSkp.current = abort;
    setSketchUpSyncing(true);
    setSketchUpNotice(`读取模型 · ${file.name}…`);
    try {
      const result = await importAgentSketchUpPath(desktop.skpFilePath(file), file.name, abort.signal, setSketchUpNotice, projectParentToken);
      await openProject(result.projectId, { updateUrl: true });
      setSketchUpNotice(result.content);
    } catch (error) {
      setSketchUpNotice(abort.signal.aborted ? '已取消导入。' : error instanceof Error ? error.message : '导入失败。');
    } finally {
      manualSkp.current = null;
      setSketchUpSyncing(false);
    }
  };

  const executeAgentTool = async (name: string, args: Record<string, unknown>, signal: AbortSignal) => {
    if (name === 'read_project') return projectForAgent();
    if (name === 'search_library') {
      const res = await fetch('/api/desktop/library', { signal });
      if (!res.ok) throw new Error('无法读取本地资源库。');
      const data = await res.json() as { items?: Array<{ id: string; name: string; category: string; tags?: string[]; promptText?: string; imageUrl?: string }> };
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const category = typeof args.category === 'string' ? args.category : 'all';
      const items = (Array.isArray(data.items) ? data.items : [])
        .filter((item) => Boolean(item.imageUrl))
        .filter((item) => category === 'all' || item.category === category)
        .filter((item) => !query || item.name.toLowerCase().includes(query) || (item.tags ?? []).some((t) => t.toLowerCase().includes(query)))
        .slice(0, 40)
        .map(({ id, name: itemName, category: cat, tags, promptText }) => ({ id, name: itemName, category: cat, tags: tags ?? [], promptText: promptText || '' }));
      return { ok: true, count: items.length, items };
    }
    if (name === 'annotate_live_viewport') {
      if (!dccLiveActive || !dccLiveFrame) {
        throw new Error('当前未开启实时联动视口，请先从 3ds Max / Blender / SketchUp 同步实时画面后再自动标点。');
      }
      const rawPins = Array.isArray(args.pins) ? args.pins as Array<{
        objectName: string; category: 'hard' | 'soft'; x: number; y: number;
        instruction?: string; solidColor?: string; libraryItemId?: string;
      }> : [];
      if (!rawPins.length) throw new Error('未收到有效标注点位。');

      // Optionally load library items if any pin referenced a libraryItemId
      const libraryMap = new Map<string, { name: string; imageUrl: string; promptText?: string }>();
      if (rawPins.some((p) => p.libraryItemId)) {
        try {
          const libRes = await fetch('/api/desktop/library', { signal });
          if (libRes.ok) {
            const libData = await libRes.json() as { items?: Array<{ id: string; name: string; imageUrl?: string; promptText?: string }> };
            for (const item of libData.items ?? []) {
              if (item.id && item.imageUrl) libraryMap.set(item.id, { name: item.name, imageUrl: item.imageUrl, promptText: item.promptText });
            }
          }
        } catch {}
      }

      const placedLabels: Array<{ x: number; y: number }> = [];
      const pickNonOverlappingLabel = (tx: number, ty: number) => {
        const candidates = [
          { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.max(0.03, ty - 0.09) },
          { x: Math.min(0.86, Math.max(0.02, tx + 0.05)), y: Math.max(0.03, ty - 0.06) },
          { x: Math.min(0.86, Math.max(0.02, tx - 0.12)), y: Math.max(0.03, ty - 0.06) },
          { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.min(0.9, ty + 0.06) },
        ];
        for (const c of candidates) {
          if (!placedLabels.some((p) => Math.abs(p.x - c.x) < 0.1 && Math.abs(p.y - c.y) < 0.06)) {
            placedLabels.push(c);
            return c;
          }
        }
        const fallback = { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.max(0.03, ty - 0.09) };
        placedLabels.push(fallback);
        return fallback;
      };

      const newBindings: MaterialBinding[] = [];
      const summary: Array<{ pinNumber: number; objectName: string; category: string; matchedLibrary?: string; solidColor?: string }> = [];
      for (let i = 0; i < rawPins.length; i += 1) {
        const pin = rawPins[i];
        const lbl = pickNonOverlappingLabel(pin.x, pin.y);
        let referenceImage = '';
        let instruction = pin.instruction?.trim() || '';
        let matchedLibrary: string | undefined;
        let solidColor: string | undefined;

        if (pin.libraryItemId && libraryMap.has(pin.libraryItemId)) {
          const libItem = libraryMap.get(pin.libraryItemId)!;
          try {
            const imgRes = await fetch(libItem.imageUrl, { signal });
            if (imgRes.ok) {
              const blob = await imgRes.blob();
              referenceImage = await blobAsDataUrl(blob);
              matchedLibrary = libItem.name;
              if (!instruction && libItem.promptText) instruction = libItem.promptText;
            }
          } catch {}
        }
        if (!referenceImage && pin.solidColor && /^#[0-9A-Fa-f]{6}$/.test(pin.solidColor)) {
          solidColor = pin.solidColor.toUpperCase();
          referenceImage = createSolidColorSwatch(solidColor);
          if (!instruction) instruction = `纯色材质，主色调 ${solidColor}`;
          else if (!instruction.includes(solidColor)) instruction = `${instruction}，主色调 ${solidColor}`;
        }

        newBindings.push({
          id: crypto.randomUUID(),
          category: pin.category === 'soft' ? 'soft' : 'hard',
          objectName: pin.objectName,
          source: 'agent',
          regions: [{
            meshPath: `dcc-pin:${crypto.randomUUID()}`,
            materialIndex: 0,
            label: pin.objectName,
            pinX: pin.x,
            pinY: pin.y,
            pinLabelX: lbl.x,
            pinLabelY: lbl.y,
          }],
          referenceImage,
          maskImage: '',
          weight: 0.85,
          instruction,
        });
        summary.push({ pinNumber: i + 1, objectName: pin.objectName, category: pin.category, matchedLibrary, solidColor });
      }

      flushSync(() => {
        setMaterialBindings((prev) => {
          const kept = prev.filter((item) => !(item.source === 'agent' && !item.referenceImage));
          const room = Math.max(0, MAX_MATERIAL_BINDINGS - kept.length);
          return [...kept, ...newBindings.slice(0, room)];
        });
        setSelectedMaterialRegions([]);
        setIsMaterialBindingMode(true);
        setDccCameraChangedNotice(false);
      });
      return { ok: true, count: newBindings.length, pins: summary };
    }
    if (name === 'set_prompt') {
      if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 12000) throw new Error('提示词格式无效。');
      flushSync(() => setPrompt(args.prompt as string));
      return { ok: true, prompt: args.prompt };
    }
    if (name === 'render_image') {
      if (!activeImageApiConfigured) { setDesktopSettingsSection('service-render'); throw new Error('请先选择三维渲染模型，再发送生成要求。'); }
      if (!viewedCamera && !(dccLiveActive && dccLiveFrame)) throw new Error('请先添加相机，并点击相机的查看按钮，再发送生成要求。');
      if (isOptimizingModel || desktopRenderPending.current || desktopAnalysisPending.current) throw new Error('当前已有任务执行中。');
      const result = await handleGenerate(signal);
      if (!result?.ok) throw new Error(result?.error || '无法开始渲染，请检查工作台中的提示。');
      return result;
    }
    if (name === 'generate_canvas_image' || name === 'edit_canvas_image') {
      const operation = name === 'edit_canvas_image' ? 'edit' : 'generate';
      const source = operation === 'edit' ? selectedCanvasImage : undefined;
      if (operation === 'edit' && !source) throw new Error('请先在画布选中要修改的图片，然后再发给助手。');
      const serviceChoice = desktopPreferences?.serviceAssignments?.[operation];
      if (!serviceChoice || !modelOptions(imageProfiles, operation).some(item => choiceKey(item.choice) === choiceKey(serviceChoice))) {
        setDesktopSettingsSection(`service-${operation}`);
        throw new Error(`请先选择「${operation === 'edit' ? '画布改图' : '画布生图'}」的默认模型，然后再试。`);
      }
      if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 12000) throw new Error('提示词格式无效。');
      const ratio = source?.imageAspectRatio ?? 1;
      setAgentEntries(items => [...items, { role: 'action' as const, action: 'canvas' as const,
        content: source ? `正在修改「${source.title}」 · ${serviceChoice.model}` : `正在生成画布图片 · ${serviceChoice.model}` }].slice(-100));
      return runCanvasImageJob({ operation, prompt: args.prompt, aspectRatio: ratio > 1.25 ? '16:9' : ratio < 0.8 ? '9:16' : '1:1',
        serviceChoice, sourceNodeId: source?.id }, signal);
    }
    throw new Error('暂不支持此操作。');
  };

  const openBilling = useCallback(async () => {
    if (!requireAuth('登录后才能查看积分')) return;
    setIsBillingOpen(true);
    setIsBillingLoading(true);
    setBillingError(null);
    try {
      const response = await fetch('/api/billing/me');
      const data = await readApiResponse<BillingData>(response);
      setBillingData(data);
      setAuthUser(data.user);
    } catch (billingLoadError) {
      setBillingError(billingLoadError instanceof Error ? billingLoadError.message : '账单读取失败');
    } finally {
      setIsBillingLoading(false);
    }
  }, [requireAuth]);

  const desktopSettings = desktopSettingsSection && <DesktopSettings section={desktopSettingsSection} preferences={desktopPreferences}
    cloudProfiles={cloudProfiles} trialStatus={trialStatus}
    onOpenCloudAccount={() => { setDesktopSettingsSection(null); setTrialOpen(true); }}
    onSection={setDesktopSettingsSection} onSaved={setDesktopPreferences} onClose={() => setDesktopSettingsSection(null)}
    onReload={loadDesktopPreferences} onChooseFolder={() => changeDesktopFolder()} onResetFolder={() => changeDesktopFolder(true)} />;
  const availableAgents = {
    cloud: Boolean(trialStatus.license?.state === 'active' && trialStatus.models?.some(model => model.purposes.includes('agent'))),
    codex: !commercialMode && Boolean(desktopPreferences?.codex?.enabled),
    claude: !commercialMode && desktopPreferences?.claude?.state === 'connected',
    codebuddy: !commercialMode && Boolean(desktopPreferences?.codebuddy?.enabled),
    antigravity: !commercialMode && Boolean(desktopPreferences?.antigravity?.enabled),
    custom: !commercialMode && Boolean(desktopPreferences?.services.agent?.configured),
  };
  const defaultAgent = commercialMode
    ? 'cloud'
    : ((['cloud', 'codex', 'custom', 'claude', 'codebuddy', 'antigravity'] as const).find(id => availableAgents[id]) ?? 'codex');
  const cloudAgentModels = useMemo(
    () => (trialStatus.models ?? []).filter((model) => model.purposes.includes('agent')),
    [trialStatus.models],
  );
  const renderAgentPanel = (projectId: string | null) => {
    const provider = commercialMode ? 'cloud' : ((projectId ? agentProvider : libraryAgentProvider) ?? defaultAgent);
    const activeModelLabel = provider === 'custom'
      ? (desktopPreferences?.services.agent?.model || '未配置模型')
      : provider === 'codex'
        ? (desktopPreferences?.codex?.plan ? `Codex (${desktopPreferences.codex.plan})` : 'Codex 默认模型')
        : provider === 'claude'
          ? 'Claude 默认模型'
          : provider === 'codebuddy'
            ? (desktopPreferences?.codebuddy?.currentModel || 'CodeBuddy 默认模型')
            : provider === 'antigravity'
              ? (desktopPreferences?.antigravity?.currentModel || 'Antigravity 默认模型')
              : undefined;
    return desktop && <div hidden={!agentOpen}><AgentPanel key={projectId ?? 'library'}
    projectId={projectId} commercialMode={commercialMode} provider={provider} available={availableAgents}
    cloudAgentModels={cloudAgentModels}
    cloudAgentModel={cloudAgentModel || cloudAgentModels[0]?.id}
    onCloudAgentModelChange={setCloudAgentModel}
    activeModelLabel={activeModelLabel}
    skills={desktopSkills}
    activeSkillId={activeSkillId}
    onActiveSkillChange={setActiveSkillId}
    acceptsImages={provider === 'antigravity' || provider === 'codebuddy' ? desktopPreferences?.[provider]?.acceptsImages === true : true}
    onProviderChange={projectId ? setAgentProvider : setLibraryAgentProvider}
    entries={projectId ? agentEntries : libraryAgentEntries}
     canvasSelection={projectId ? selectedCanvasImage?.title : undefined}
    append={(entry) => flushSync(() => (projectId ? setAgentEntries : setLibraryAgentEntries)((items) => [...items, entry].slice(-100)))}
    setBusy={(value) => { agentPending.current = value; setAgentBusy(value); }}
    context={agentContext} execute={executeAgentTool} importAttachments={importAgentAttachments} importSketchUpPath={importAgentSketchUpPath}
    onSettings={() => setDesktopSettingsSection(provider === 'claude' ? 'claude' : 'agent')}
    canViewResult={(taskId) => imageHistory.some((item) => item.id === taskId)}
    onViewResult={showResultOnCanvas}
     canViewCanvasResult={(nodeId) => webCanvasDocument.workflow.nodes.some(node => node.id === nodeId)}
     onViewCanvasResult={openCanvasImage}
    canOpenProject={(id) => projects.some((item) => item.id === id)}
    onOpenProject={(id) => void openAgentProject(id)}
    onClose={() => setAgentOpen(false)} /></div>;
  };
  const workspaceBlocked = agentBusy || sketchUpSyncing;
  const sketchUpStatus = desktop && sketchUpNotice && (
    <div className="desktop-interface fixed bottom-4 left-1/2 z-50 flex max-w-[80vw] -translate-x-1/2 items-center gap-3 rounded-lg border border-[var(--desktop-border)] bg-[var(--desktop-surface)] px-4 py-3 text-sm text-[var(--desktop-text)] shadow-xl">
      {sketchUpSyncing && <Loader2 size={16} className="shrink-0 animate-spin" />}
      <span role="status">{sketchUpNotice}</span>
      {manualSkp.current && <button className="secondary-button" onClick={() => manualSkp.current?.abort()}>取消导入</button>}
      {!sketchUpSyncing && <button type="button" className="icon-button-small shrink-0" aria-label="关闭同步提示" onClick={() => setSketchUpNotice('')}><X size={15} /></button>}
    </div>
  );

  const accountButton = trialStatus.required && <TrialAccountButton status={trialStatus} onClick={() => {
    setTrialOpen(true);
    void refreshTrial().catch(() => {});
  }} />;
  const desktopAccount = desktop;
  const accountDialog = desktopAccount && trialOpen && <TrialAccount status={trialStatus}
    onClose={() => setTrialOpen(false)} onRefresh={refreshTrial}
    onOpenExternal={desktopAccount.openExternalUrl ? (url) => void desktopAccount.openExternalUrl!(url) : undefined}
    onSendCode={desktopAccount.sendTrialCode ? (email) => desktopAccount.sendTrialCode!(email) : undefined}
    onLoadUsage={desktopAccount.getTrialUsage ? () => desktopAccount.getTrialUsage!() : undefined}
    onConnect={async (action, input) => setTrialStatus(await desktopAccount.connectTrial(action, input))}
    onDisconnect={async () => setTrialStatus(await desktopAccount.disconnectTrial())} />;

  if (desktop && commercialMode && !trialReady) {
    return (
      <div className="three-app-screen desktop-interface notranslate grid h-screen min-h-[720px] w-screen min-w-[1100px] place-items-center overflow-hidden bg-[var(--desktop-bg,#09090b)]" translate="no">
        <div className="grid justify-items-center gap-3 text-center">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--desktop-text,#fafafa)] text-sm font-bold tracking-tight text-[var(--desktop-bg,#09090b)] shadow-lg">3SI</span>
          <div className="flex items-center gap-2 text-sm opacity-80">
            <Loader2 size={16} className="animate-spin" />
            <span>正在验证 3SI 账号状态…</span>
          </div>
        </div>
      </div>
    );
  }

  if (desktopAccount && isTrialLocked) {
    return (
      <div className="three-app-screen desktop-interface notranslate h-screen min-h-[720px] w-screen min-w-[1100px] overflow-hidden bg-[var(--desktop-bg,#09090b)]" translate="no">
        <TrialAccount
          locked
          status={trialStatus}
          onClose={() => {}}
          onRefresh={refreshTrial}
          onOpenExternal={desktopAccount.openExternalUrl ? (url) => void desktopAccount.openExternalUrl!(url) : undefined}
          onSendCode={desktopAccount.sendTrialCode ? (email) => desktopAccount.sendTrialCode!(email) : undefined}
          onConnect={async (action, input) => {
            const next = await desktopAccount.connectTrial(action, input);
            setTrialStatus(next);
            if (next.license?.state === 'active') setTrialOpen(false);
          }}
          onDisconnect={async () => setTrialStatus(await desktopAccount.disconnectTrial())}
        />
      </div>
    );
  }

  if (projectScreen === 'home') {
    const projectDesktop = desktop;
    return (
      <div className="three-app-screen notranslate h-screen min-h-[720px] w-screen min-w-[1100px] overflow-hidden" translate="no">
        {sketchUpStatus}
        {desktop && <DesktopProjects projects={projects} loading={isProjectsLoading} error={projectError} onRetry={() => void loadProjects()}
          defaultFolder={desktopPreferences?.folder}
          onCreate={(name, projectParentToken) => createProjectCardFromParent(name, { openAfterCreate: true, projectParentToken })}
          onOpen={(id) => openProject(id, { updateUrl: true })} onRename={renameProject} onDelete={deleteProject}
          onChooseParent={desktop.selectProjectParent} onResolveSkpParent={desktop.resolveSkpParent} onOpenFolder={desktop.openProjectFolder}
          onOpenFromDisk={async () => {
            const id = await projectDesktop?.openProjectFile();
            if (id) { await loadProjects(); await openProject(id, { updateUrl: true }); }
          }}
          onSettings={() => setDesktopSettingsSection('general')} onAgent={() => setAgentOpen((open) => !open)} accountButton={accountButton}
          trialStatus={trialStatus}
          onOpenCloudAccount={() => setTrialOpen(true)}
          onDisconnectCloudAccount={async () => {
            if (desktopAccount?.disconnectTrial) setTrialStatus(await desktopAccount.disconnectTrial());
          }}
          onImportSkp={desktopPreferences?.nativeSkp ? importLibrarySkp : undefined}
          agentOpen={agentOpen} importBusy={agentBusy || sketchUpSyncing}
          skills={desktopSkills} activeSkillId={activeSkillId}
          onSelectActiveSkill={setActiveSkillId} onRefreshSkills={loadDesktopSkills}
          activeTab={homeTab} onTabChange={setHomeTab} />}
        {renderAgentPanel(null)}
        {desktopSettings}
        {accountDialog}
        {isBillingOpen && <BillingDialog data={billingData} isLoading={isBillingLoading} error={billingError} onClose={() => setIsBillingOpen(false)} />}
        {authDialogMessage && <AuthDialog message={authDialogMessage} onClose={() => { setAuthDialogMessage(''); redirectToMagicThree(); }} onAuthenticated={handleAuthenticated} />}
      </div>
    );
  }

  return (
    <div className="three-app-screen notranslate h-screen min-h-[720px] w-screen min-w-[1100px] overflow-hidden" translate="no">
      {sketchUpStatus}
      {accountDialog}
      {!desktop && <input ref={modelInputRef} type="file" accept=".glb,model/gltf-binary" className="hidden" onChange={handleModelUpload} />}
      {guidePreview && <div role="dialog" aria-modal="true" aria-label="控制图预览" className="desktop-interface fixed inset-0 z-50 grid place-items-center bg-black/70" onKeyDown={(e) => { if (e.key === 'Escape') setGuidePreview(null); }}>
        <section className="workbench-float max-h-[90vh] w-[min(1000px,90vw)] overflow-auto rounded-lg border p-5 shadow-2xl">
          <div className="mb-3 flex justify-between"><strong>当前视角 · 控制图</strong><button autoFocus className="secondary-button" onClick={() => setGuidePreview(null)}>关闭预览</button></div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { title: '构图参考', image: guidePreview.referenceImage, fileName: '3d-reference.jpg' },
              { title: '深度图', image: guidePreview.depthImage, fileName: '3d-depth.png' },
              { title: '线稿图', image: guidePreview.lineartImage, fileName: '3d-lineart.png' },
              { title: '材质色块图', image: guidePreview.colorBlockImage, fileName: '3d-material-ids.png' },
              { title: '法线图', image: guidePreview.normalImage, fileName: '3d-normal.png' },
            ].map(({ title, image, fileName }) => image && <figure key={fileName}>
              <img src={image} alt={title} className="w-full object-contain" />
              <figcaption className="flex items-center justify-between gap-2 py-1">
                <span>{title}{title === '构图参考' && ' · 4K'}</span>
                <button type="button" className="secondary-button" aria-label={`将${title}加入画布`} onClick={() => addGuideToCanvas(title, image)}>
                  <Plus size={13} /> 加入画布
                </button>
              </figcaption>
            </figure>)}
          </div>
        </section>
      </div>}
      <input ref={imageInputRef} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={handleImageUpload} />
      <input ref={styleReferenceInputRef} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={handleStyleReferenceUpload} />
      <input ref={materialReferenceInputRef} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={handleMaterialReferenceUpload} />

      <header className="three-app-header flex h-12 items-center justify-between border-b px-3">
        <div className="editor-header-left">
          <button className="editor-back-button" disabled={sketchUpSyncing} onClick={() => void returnToProjectHome()} aria-label="返回项目管理" title="返回项目列表">
            <ChevronLeft size={18} />
          </button>
        </div>

        <div className="text-xs font-semibold text-zinc-400">
          3SI Studio · {currentProjectName || '未命名项目'}
        </div>

        <div className="flex items-center gap-2">
          <div className={`status-pill ${
            saveStatus === 'failed'
              ? 'text-red-300'
              : saveStatus === 'saving'
                ? 'text-amber-300'
                : 'text-zinc-400'
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${
              saveStatus === 'failed'
                ? 'bg-red-400'
                : saveStatus === 'saving'
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
            }`} />
            {saveStatus === 'failed' ? '保存失败' : saveStatus === 'saving' ? '保存中' : '已保存'}
          </div>
          {desktop
            ? <>
              {accountButton}
              <button type="button" className="secondary-button" aria-pressed={agentOpen} disabled={sketchUpSyncing || agentBusy || isGenerating || isOptimizingModel || isAnalyzingStyleReference} onClick={() => setAgentOpen(open => !open)}><Bot size={15} /> 3SI Agent</button>
              <button type="button" className="secondary-button" disabled={sketchUpSyncing || agentBusy} onClick={() => setDesktopSettingsSection('general')}><Settings size={15} /> 设置</button>
            </>
            : <button type="button" className="secondary-button points-button-3d" onClick={() => void openBilling()}>积分 {authUser?.balancePoints ?? 0}</button>}
        </div>
      </header>

      <main className="grid h-[calc(100%-48px)] grid-cols-[280px_minmax(0,1fr)_360px] grid-rows-[minmax(0,1fr)_260px] gap-1 p-1">
        <Panel
          title={desktop ? (
            <div className="workbench-tabs" role="group" aria-label="工作区">
              <button type="button" aria-pressed={activePage === 'config'} onClick={() => setActivePage('config')}>
                {dccLiveActive && dccLiveFrame ? '实时联动' : '3D 视口'}
              </button>
              <button type="button" aria-pressed={activePage === 'output'} onClick={() => setActivePage('output')}>画布</button>
            </div>
          ) : '3D 视口'}
          center={activePage === 'config' && dccLiveActive && dccLiveFrame ? (
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--desktop-text, #fafafa)' }} />
              <span className="font-semibold" style={{ color: 'var(--desktop-text, #fafafa)' }}>
                实时视口 · {dccLiveFrame.provider === '3ds-max' ? '3ds Max' : dccLiveFrame.provider === 'blender' ? 'Blender' : 'SketchUp'}
              </span>
              <span className="max-w-[260px] truncate">
                {dccLiveFrame.sceneName}{dccLiveFrame.camera?.name ? ` · ${dccLiveFrame.camera.name}` : ''}
              </span>
            </div>
          ) : undefined}
          hint={activePage === 'config' && !(dccLiveActive && dccLiveFrame) && viewedCamera ? viewedCamera.name : undefined}
          actions={activePage === 'config' && dccLiveActive && dccLiveFrame ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="secondary-button h-6 px-2 text-[11px]"
                disabled={dccLiveRefreshing}
                title="立即抓取最新视口画面"
                onClick={() => void refreshDccViewport()}
              >
                <RotateCw size={11} className={dccLiveRefreshing ? 'animate-spin' : ''} />刷新
              </button>
              <button
                type="button"
                className="secondary-button h-6 px-2 text-[11px]"
                title="退出实时联动，返回 3SI 独立模型模式"
                onClick={() => void exitDccLiveViewport()}
              >
                <X size={11} />退出
              </button>
            </div>
          ) : undefined}
          className={dccLiveActive && dccLiveFrame ? 'col-start-1 col-span-2 row-start-1' : 'col-start-2 row-start-1'}
          blocked={workspaceBlocked}
        >
          <div className="relative h-full">
          <div className={`three-viewport-host relative h-full overflow-hidden ${activePage === 'output' ? 'invisible' : ''}`} aria-hidden={activePage === 'output'}>
            <ThreeViewport
              modelEdgesUrl={modelEdgesUrl}
              showModelEdges={showModelEdges}
              key={currentProjectId}
              ref={viewportRef}
              paused={activePage === 'output' || (dccLiveActive && Boolean(dccLiveFrame))}
              modelUrl={modelUrl}
              onModelReady={setReadyModelUrl}
              backgroundUrl={backgroundUrl}
              objects={sceneObjects}
              cameras={cameras}
              activeCameraId={viewedCameraId}
              selectedCameraId={selectedCameraId}
              editorView={editorView}
              displayMode={displayMode}
              cameraPlacement={cameraPlacement}
              orbitCenter={cameraMotionOpen ? orbitCenter : null}
              isPickingOrbitCenter={cameraMotionOpen && isPickingOrbitCenter}
              onPickOrbitCenter={(pt) => {
                setOrbitCenter(pt);
                setIsPickingOrbitCenter(false);
                setSketchUpNotice('已锁定 3D 环绕中心点，可点「实时预览运镜」查看环绕效果');
              }}
              onPlaceCameraPoint={placeCameraPoint}
              onCameraChange={updateCamera}
              isMaterialBindingMode={isMaterialBindingMode}
              selectedMaterialRegions={highlightedBinding?.regions ?? selectedMaterialRegions}
              onMaterialRegionSelect={handleMaterialRegionSelect}
              onModelLoadError={(message) => setError(`模型加载失败：${message}`)}
              isGenerating={isGenerating}
              annotationMode={annotationMode}
              annotations={viewportAnnotations}
              annotationColor={annotationColor}
              annotationSize={annotationSize}
              annotationFontSize={annotationFontSize}
              onAnnotationsChange={setViewportAnnotations}
            />

            {dccLiveActive && dccLiveFrame && (
              <DccLiveWorkspace
                frame={dccLiveFrame}
                isMaterialBindingMode={isMaterialBindingMode}
                annotationMode={annotationMode}
                annotations={viewportAnnotations}
                annotationColor={annotationColor}
                annotationSize={annotationSize}
                annotationFontSize={annotationFontSize}
                materialPins={visibleLivePins}
                cameraChangedNotice={dccCameraChangedNotice}
                onMovePinLabel={handleMoveLivePinLabel}
                onMovePinTarget={handleMoveLivePinTarget}
                onSelectPin={handleSelectLivePin}
                onClearLivePins={handleClearLivePins}
                onDismissCameraNotice={() => setDccCameraChangedNotice(false)}
                onImageClick={(event) => handleDccLiveImageClick(event)}
                onToggleBrush={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  setAnnotationMode((mode) => (mode === 'brush' ? 'none' : 'brush'));
                }}
                onToggleText={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  setAnnotationMode((mode) => (mode === 'text' ? 'none' : 'text'));
                }}
                onToggleMaterialBinding={() => {
                  setAnnotationMode('none');
                  if (isMaterialBindingMode) setSelectedMaterialRegions([]);
                  setIsMaterialBindingMode(!isMaterialBindingMode);
                }}
                onOpenLibrary={desktop ? () => setWorkspaceModal('library') : undefined}
                onAnnotationsChange={setViewportAnnotations}
              />
            )}

            <div className="absolute left-3 top-3 z-30 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5">
              <div className="workbench-float flex items-center gap-1 rounded-md border px-1.5 py-1">
                <select aria-label="视口视角" className="field-control !h-7 !w-auto shrink-0 !px-1.5 text-xs"
                  value={viewedCameraId ? 'camera' : editorView}
                  onChange={event => {
                    const value = event.target.value;
                    if (value === 'camera') {
                      const camera = selectedCamera ?? cameras[0];
                      if (camera) viewCamera(camera.id);
                    } else changeEditorView(value as EditorView);
                  }}>
                  <option value="top">顶视图（T）</option>
                  <option value="front">前视图（F）</option>
                  <option value="left">左视图（L）</option>
                  <option value="perspective">透视图（P）</option>
                  <option value="camera" disabled={!cameras.length}>相机视图（C）</option>
                </select>
                <select aria-label="视口显示模式" className="field-control !h-7 !w-auto shrink-0 !px-1.5 text-xs"
                  value={displayMode !== 'wireframe' && showModelEdges && modelEdgesUrl ? `${displayMode}-edges` : displayMode}
                  onChange={event => {
                    const value = event.target.value;
                    const edges = value.endsWith('-edges');
                    if (edges && !modelEdgesUrl) {
                      showMissingModelEdges();
                      return;
                    }
                    const mode = value.replace(/-edges$/, '') as ViewportDisplay;
                    if (mode !== 'wireframe') {
                      lastSolidMode.current = mode;
                      setShowModelEdges(edges);
                    }
                    setDisplayMode(mode);
                  }}>
                  <option value="textured">材质</option>
                  {sketchUpLink?.nativeAssetId && <option value="textured-edges">材质 + 边线（F4）</option>}
                  <option value="shaded">着色</option>
                  {sketchUpLink?.nativeAssetId && <option value="shaded-edges">着色 + 边线</option>}
                  <option value="wireframe">线框</option>
                </select>
              </div>
              {!desktop && <button
                className="viewport-button"
                title={isOptimizingModel ? '正在优化模型...' : '上传 GLB，保留材质并 Draco 压缩'}
                disabled={isOptimizingModel}
                onClick={() => modelInputRef.current?.click()}
              >
                {isOptimizingModel ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              </button>}
              <button
                className={`viewport-button ${backgroundUrl ? 'viewport-button-active' : ''}`}
                title={desktop ? (backgroundUrl ? '背景图（资源库 / 更换 / 清除）' : '背景图（从本地资源库或电脑选择）') : (backgroundUrl ? '清除背景图' : '上传背景图')}
                onClick={() => {
                  if (desktop) setLibraryPickerMode('background');
                  else if (backgroundUrl) setBackgroundBlob(null);
                  else imageInputRef.current?.click();
                }}
              >
                <ImageIcon size={15} />
              </button>
              <span className="mx-0.5 h-6 w-px bg-white/10" />
              <button
                className={`viewport-button ${annotationMode === 'brush' ? 'viewport-button-active' : ''}`}
                title="画笔标注"
                aria-pressed={annotationMode === 'brush'}
                onClick={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  setAnnotationMode((mode) => (mode === 'brush' ? 'none' : 'brush'));
                }}
              >
                <Brush size={15} />
              </button>
              <button
                className={`viewport-button ${annotationMode === 'text' ? 'viewport-button-active' : ''}`}
                title="文字标注"
                aria-pressed={annotationMode === 'text'}
                onClick={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  setAnnotationMode((mode) => (mode === 'text' ? 'none' : 'text'));
                }}
              >
                <Type size={15} />
              </button>
              <button
                className={`viewport-button ${isMaterialBindingMode ? 'viewport-button-active' : ''}`}
                title="材质面绑定"
                aria-pressed={isMaterialBindingMode}
                onClick={() => {
                  setAnnotationMode('none');
                  if (isMaterialBindingMode) setSelectedMaterialRegions([]);
                  setIsMaterialBindingMode(!isMaterialBindingMode);
                }}
              >
                <Layers size={15} />
              </button>
              {desktop && (
                <>
                  <div className="mx-0.5 h-4 w-px bg-current opacity-15" />
                  <button
                    type="button"
                    className={`viewport-button ${workspaceModal === 'library' ? 'viewport-button-active' : ''}`}
                    title="资源库"
                    aria-label="打开资源库"
                    onClick={() => setWorkspaceModal('library')}
                  >
                    <BookOpen size={15} />
                  </button>
                  <button
                    type="button"
                    className={`viewport-button ${cameraMotionOpen ? 'viewport-button-active' : ''}`}
                    title="自动运镜与关键帧（6 种电影运镜预设 + 实时预览）"
                    aria-label="自动运镜"
                    onClick={() => {
                      if (cameraMotionOpen) {
                        handleStopCameraMotion();
                        setCameraMotionOpen(false);
                      } else {
                        setCameraMotionOpen(true);
                      }
                    }}
                  >
                    <Clapperboard size={15} />
                  </button>
                </>
              )}
            </div>

            {desktop && cameraMotionOpen && !dccLiveActive && (
              <CameraMotionModal
                isPreviewing={motionPreviewing}
                isRecording={motionRecording}
                previewProgress={motionProgress}
                exportPoints={motionVideoExportPoints}
                orbitCenter={orbitCenter}
                isPickingOrbitCenter={isPickingOrbitCenter}
                onTogglePickOrbitCenter={() => setIsPickingOrbitCenter((v) => !v)}
                onClearOrbitCenter={() => {
                  setOrbitCenter(null);
                  setIsPickingOrbitCenter(false);
                }}
                onPreview={handlePreviewCameraMotion}
                onStopPreview={handleStopCameraMotion}
                onGenerateKeyframes={handleGenerateMotionKeyframes}
                onRecordVideo={(cfg, style, sec, vp) => void handleRecordMotionVideo(cfg, style, sec, vp)}
                onClose={() => {
                  setIsPickingOrbitCenter(false);
                  setCameraMotionOpen(false);
                }}
              />
            )}

            {(isOptimizingModel || modelOptimizationSummary) && (
              <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2 workbench-float rounded-md border px-3 py-2 text-xs shadow-lg">
                {isOptimizingModel ? (
                  <span className="flex items-center gap-2">
                    <Loader2 size={13} className="animate-spin text-emerald-300" />
                    正在优化模型，可能需要几十秒...
                  </span>
                ) : (
                  <span className="text-emerald-200">{modelOptimizationSummary}</span>
                )}
              </div>
            )}

            {isMaterialBindingMode && (
              <div className="absolute left-3 top-14 z-50 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 workbench-float rounded-md border px-2.5 py-2 text-xs shadow-lg">
                {dccLiveActive
                  ? <MapPin size={14} className="text-red-500" />
                  : <Layers size={14} style={{ color: 'var(--desktop-text, #fafafa)' }} />}
                {selectedMaterialRegions.length > 0 ? (
                  <>
                    {dccLiveActive ? (
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-red-500/80 px-1 text-[10px] font-bold text-white">
                          {formatCircledNumber(pinNumberByBindingId.size + 1)}
                        </span>
                        待配材质（{selectedMaterialRegions.length} 处）
                      </span>
                    ) : (
                      <span title={selectedMaterialRegions.map((region) => region.label).join('、')}>
                        已选 {selectedMaterialRegions.length} 个区域
                      </span>
                    )}
                    {!dccLiveActive && (
                      <button type="button" className="secondary-button h-7 px-2 text-[11px]" disabled={isRemovingMaterialBackground}
                        title="将整个模型中共用所选材质的区域加入选择"
                        onClick={() => setSelectedMaterialRegions(regions => viewportRef.current?.expandMaterialSelection(regions) ?? regions)}>
                        选择相同材质
                      </button>
                    )}
                    <button className="secondary-button h-7 px-2 text-[11px]" disabled={isRemovingMaterialBackground} onClick={() => void pasteMaterialReferenceFromClipboard()}>
                      <ClipboardPaste size={13} />粘贴材质
                    </button>
                    <button className="secondary-button h-7 px-2 text-[11px]" disabled={isRemovingMaterialBackground} onClick={() => materialReferenceInputRef.current?.click()}>
                      <Upload size={13} />上传材质
                    </button>
                    {desktop && (
                      <button type="button" className="secondary-button h-7 px-2 text-[11px]" disabled={isRemovingMaterialBackground} onClick={() => setLibraryPickerMode('material')}>
                        资源库材质
                      </button>
                    )}
                    <button type="button" className="secondary-button h-7 px-2 text-[11px]" disabled={isRemovingMaterialBackground} onClick={() => bindSolidColorMaterial()}>
                      纯色材质
                    </button>
                    <button
                      type="button"
                      className="viewport-button h-7 w-7"
                      title="清空选择"
                      disabled={isRemovingMaterialBackground}
                      onClick={() => setSelectedMaterialRegions([])}
                    >
                      <X size={13} />
                    </button>
                  </>
                ) : (
                  <span>{dccLiveActive ? '点击画面打标 · 按住 Ctrl 多处共用同一编号（也可在右侧 3SI Agent 语音/文字自动标点）' : '点击选择区域，按住 Ctrl 可多选'}</span>
                )}
              </div>
            )}

            {annotationMode !== 'none' && (
              <div className="absolute left-3 top-14 z-50 flex items-center gap-2 workbench-float rounded-md border px-2.5 py-2 text-xs shadow-lg">
                {annotationMode === 'brush' ? <Brush size={14} className="text-red-500" /> : <Type size={14} className="text-red-500" />}
                <span>{annotationMode === 'brush' ? '画笔' : '文字'}</span>
                <input
                  type="color"
                  value={annotationColor}
                  onChange={(event) => setAnnotationColor(event.target.value)}
                  className="h-6 w-8 rounded border border-white/10 bg-transparent"
                  title="颜色"
                />
                {annotationMode === 'brush' ? (
                  <>
                    <input
                      type="range"
                      min="2"
                      max="32"
                      value={annotationSize}
                      onChange={(event) => setAnnotationSize(Number(event.target.value))}
                      className="w-28 accent-red-500"
                      title="画笔粗细"
                    />
                    <span className="w-8 text-zinc-500">{annotationSize}px</span>
                    <button
                      type="button"
                      className="secondary-button h-7 px-2 text-[11px]"
                      disabled={!viewportAnnotations.strokes.length}
                      onClick={() => setViewportAnnotations((items) => ({ ...items, strokes: items.strokes.slice(0, -1) }))}
                    >
                      撤销
                    </button>
                  </>
                ) : (
                  <>
                    <input
                      type="range"
                      min="12"
                      max="72"
                      value={annotationFontSize}
                      onChange={(event) => setAnnotationFontSize(Number(event.target.value))}
                      className="w-28 accent-emerald-400"
                      title="文字大小"
                    />
                    <span className="w-8 text-zinc-500">{annotationFontSize}px</span>
                    <button
                      type="button"
                      className="secondary-button h-7 px-2 text-[11px]"
                      disabled={!viewportAnnotations.texts.length}
                      onClick={() => setViewportAnnotations((items) => ({ ...items, texts: items.texts.slice(0, -1) }))}
                    >
                      撤销
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="secondary-button h-7 px-2 text-[11px] text-red-300"
                  disabled={!viewportAnnotations.strokes.length && !viewportAnnotations.texts.length}
                  onClick={() => setViewportAnnotations(emptyViewportAnnotations())}
                >
                  <Trash2 size={12} />清空
                </button>
              </div>
            )}



            <div className="viewport-help pointer-events-none absolute bottom-3 right-3 z-30 max-w-[calc(100%-1.5rem)] rounded-md border px-2.5 py-2 text-xs leading-relaxed">
              {annotationMode === 'brush'
                ? '画笔标注：按住左键绘制 · 标注会随构图参考图提交给 AI'
                : annotationMode === 'text'
                  ? '文字标注：点击视口添加文字 · 拖动 + 移动 · 标注会提交给 AI'
                  : viewedCamera
                    ? viewedCamera.projectionMode === 'two-point'
                      ? '两点透视已锁定正角度转向 · 中键平移 · 滚轮推拉 · Shift 微调'
                      : '中键平移 · 滚轮推拉 · 右键转向 · Shift 微调 · P 透视图'
                    : editorView !== 'perspective'
                      ? '中键平移 · 滚轮缩放 · C 进入相机'
                      : '中键平移 · Alt+中键环绕 · 滚轮缩放 · C 进入相机'}
            </div>
            {cameraPlacement && <div className="workbench-float absolute bottom-12 left-3 z-30 flex items-center gap-2 rounded-md border px-3 py-2 text-xs" role="status">
              {cameraPlacement.position ? '再点镜头朝向的位置' : '点击顶视图放置相机机身'}
              <button type="button" className="secondary-button" onClick={() => setCameraPlacement(null)}>取消</button>
            </div>}
          </div>
          {!desktop && activePage === 'output' && <div className="absolute inset-0">
            <InfiniteCanvas nodes={canvasNodes} edges={canvasEdges} view={canvasView}
              focusRequest={canvasFocus} onFocused={clearCanvasFocus}
              onUpdateNode={updateCanvasNode} onDeleteNode={deleteCanvasNode} onMoveNode={moveCanvasNode} onViewChange={setCanvasView}
              onImport={importCanvasImages} onLink={toggleCanvasLink}
              onAddText={(position) => setCanvasNodes(items => [...items, {
                ...position, id: crypto.randomUUID(), nodeType: 'text', source: 'canvas', title: '文本', text: '',
              }])}
              onCreateWorkflow={desktop ? createCanvasWorkflow : undefined}
              renderWorkflow={renderCanvasWorkflow} onStopTask={stopCanvasWorkflow} onRetryTask={retryCanvasWorkflow}
              onSelectedImage={setSelectedCanvasImageId}
              onUseStyleReference={useCanvasStyle}
              onBindMaterial={node => void bindCanvasMaterial(node)}
              canBindMaterial={selectedMaterialRegions.length > 0 && !isRemovingMaterialBackground}
              onHistory={() => setIsHistoryDialogOpen(true)}
              onLatest={latestCanvasImage?.generation ? () => openCanvasImage(latestCanvasImage.id)
                : latestImageHistoryItem ? () => showResultOnCanvas(latestImageHistoryItem.id) : undefined}
            />
          </div>}
          </div>
        </Panel>

        <Panel title="3SI Render" className={`col-start-3 row-start-1 ${desktop ? 'row-span-2' : ''}`} blocked={workspaceBlocked}
          actions={desktop && !commercialMode && <button type="button" className="secondary-button h-6 px-2 text-xs"
            onClick={openPromptPreview}>
            <Eye size={12} />查看出图请求
          </button>}>
          <div className="flex h-full min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden p-2">
            {dccLiveActive && dccLiveFrame && (
              <div
                className="shrink-0 space-y-1.5 rounded-md p-2"
                style={{
                  background: 'var(--three-control-bg)',
                  border: '1px solid var(--desktop-border, rgba(255, 255, 255, 0.09))',
                }}
              >
                <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--desktop-text, #fafafa)' }}>
                  <input
                    type="checkbox"
                    checked={dccKeepViewportPrompt}
                    onChange={(event) => setDccKeepViewportPrompt(event.target.checked)}
                    style={{ accentColor: 'var(--desktop-focus, #ffffff)' }}
                  />
                  提示词保持原视口构图与比例（4K 自动去黑边）
                </label>
                <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  <input
                    type="checkbox"
                    checked={dccAutoCaptureOnRender}
                    onChange={(event) => setDccAutoCaptureOnRender(event.target.checked)}
                    style={{ accentColor: 'var(--desktop-focus, #ffffff)' }}
                  />
                  点击生成时自动抓取最新画面，成图直发画布
                </label>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="shrink-0 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                    出图比例
                  </span>
                  <SelectControl
                    ariaLabel="实时画面出图比例"
                    className="h-7 flex-1 text-[11px]"
                    value={dccAspectRatio}
                    disabled={isGenerating}
                    onChange={(val) => setDccAspectRatio(val as LiveAspectPreset)}
                    options={[
                      {
                        value: 'auto',
                        label: `跟随视口（${resolveLiveAspectRatio('auto', dccLiveFrame.camera?.width, dccLiveFrame.camera?.height)}）`,
                      },
                      ...LIVE_ASPECT_PRESETS.map((r) => ({ value: r, label: r })),
                    ]}
                  />
                </div>
              </div>
            )}
            <div className="shrink-0 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-2">
              <div className="text-[10px] font-semibold text-zinc-400">结构图</div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1.5">
                {([
                  ['depth', '深度图'],
                  ['normal', '法线图'],
                  ['lineart', '线稿图'],
                  ['colorBlocks', '材质色块图'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={structureGuides[key]}
                      disabled={promptMode === 'manual'}
                      onChange={(event) => setStructureGuides((guides) => ({ ...guides, [key]: event.target.checked }))}
                      className="accent-emerald-400"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="mt-1.5 text-[9px] leading-relaxed text-zinc-600">
                {promptMode === 'manual' ? '手动出图时，构图参考、控制图和局部材质绑定不参与生成。'
                  : '构图参考按原画幅生成 4K 图，并随视口显示边线。材质色块图仅用于检查材质分区，不提交给 AI。'}
              </div>
              {dccLiveActive && dccLiveFrame && (
                <div className="mt-2 border-t pt-2" style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.09))' }}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="secondary-button h-7 px-2.5 text-[11px]"
                      disabled={dccGuideLoading}
                      onClick={() => void previewDccGuideMaps()}
                    >
                      {dccGuideLoading ? '计算深度/线稿中…' : '预览控制图'}
                    </button>
                  </div>
                  <div className="mt-1.5 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                    实时联动已切换为编号标注定位，直接点击视口打点即可绑定材质
                  </div>
                </div>
              )}
              {!dccLiveActive && sketchUpLink && (
                <div className="mt-2 border-t border-white/10 pt-2 text-[11px] text-zinc-400">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate">{sketchUpLink.provider === '3ds-max' ? '3ds Max' : sketchUpLink.provider === 'blender' ? 'Blender' : 'SketchUp'} 同步 · {new Date(sketchUpLink.syncedAt).toLocaleString('zh-CN')}</span>
                  </div>
                  {(sketchUpLink.nativeAssetId || sketchUpLink.provider === '3ds-max' || sketchUpLink.provider === 'blender') && (
                    <button
                      type="button"
                      className="secondary-button mt-1.5 h-7 px-2.5 text-[11px]"
                      disabled={!modelUrl || readyModelUrl !== modelUrl}
                      onClick={async () => {
                        try {
                          const images = viewportRef.current?.captureRenderInputs({ depth: true, normal: true, lineart: true, colorBlocks: true });
                          if (images) setGuidePreview(images);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : '控制图生成失败。');
                        }
                      }}
                    >
                      预览控制图
                    </button>
                  )}
                  {!!sketchUpLink.warnings?.length && (
                    <details className="mt-1.5 text-[10px]">
                      <summary>材质导入提示（{sketchUpLink.warnings.length}）</summary>
                      {sketchUpLink.warnings.map((message) => <p key={message}>{message}</p>)}
                    </details>
                  )}
                </div>
              )}
            </div>
            <label className="grid shrink-0 gap-1 text-[10px] text-zinc-500">
              生成模式
              <SelectControl
                value={promptSelections.generationMode}
                disabled={!promptPresetCatalog || promptMode === 'manual'}
                onChange={(nextValue) => {
                  setPromptSelections((selections) => ({ ...selections, generationMode: nextValue }));
                  setPrompt((current) => {
                    if (nextValue === 'normal_render') {
                      return current.trim() ? current : DEFAULT_RENDER_PROMPT;
                    }
                    return current.trim() === DEFAULT_RENDER_PROMPT ? '' : current;
                  });
                }}
                className="h-8 px-1.5 text-[11px]"
                options={
                  promptPresetCatalog
                    ? promptPresetCatalog.generationModes.map((option) => ({ value: option.key, label: option.label }))
                    : [{ value: promptSelections.generationMode, label: '加载中...' }]
                }
              />
            </label>
            <div className="shrink-0 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-zinc-300">
                    {sameSpaceReference ? '同空间效果参考图' : '空间风格参考图'}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-600">
                    {sameSpaceReference ? '添加上一机位的效果图，沿用材质和灯光。' : '最多 1 张，重新上传会替换当前图片'}
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary-button h-7 shrink-0 px-2 text-[11px]"
                  onClick={() => styleReferenceInputRef.current?.click()}
                >
                  <Upload size={13} />{styleReference ? '替换参考图' : '添加参考图'}
                </button>
              </div>
              {styleReference && (
                <div className="mt-2">
                  <div className="relative w-fit overflow-hidden rounded border border-white/10">
                    <img src={styleReference.image} className="h-14 w-20 object-cover" alt="空间风格参考图" />
                    <button
                      type="button"
                      className="absolute right-0.5 top-0.5 rounded bg-black/70 p-0.5 text-zinc-300 hover:text-red-300"
                      title="删除空间风格参考图"
                      onClick={clearStyleReference}
                    >
                      <X size={11} />
                    </button>
                  </div>
                </div>
              )}
              <label className="mt-2 grid gap-1 text-[10px] text-zinc-500">
                {sameSpaceReference ? '参考强度' : '风格强度'} {styleReferenceWeight.toFixed(2)}
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={styleReferenceWeight}
                  onChange={(event) => handleStyleReferenceWeightChange(event.target.value)}
                  className="w-full accent-emerald-400"
                />
              </label>
              {!desktop && <>
              <button
                type="button"
                onClick={() => void handleAnalyzeStyleReference()}
                disabled={!styleReference || isAnalyzingStyleReference || isGenerating}
                className="secondary-button mt-2 h-8 w-full justify-center px-2 text-[11px]"
              >
                {isAnalyzingStyleReference ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                {isAnalyzingStyleReference ? '正在分析风格...' : '分析风格参考图'}
              </button>
              {stylePromptSuggestion ? (
                <details key={currentProjectId} className="mt-2 rounded-md border border-white/10">
                  <summary className="cursor-pointer rounded-md px-2 py-1.5 text-[11px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500">
                    风格、氛围与光影比
                    <span className="ml-2 workbench-muted" role="status">
                      {stylePromptAnalysisStatus || (canReviewStyleSuggestion ? '可查看并应用分析结果' : '')}
                    </span>
                  </summary>
                  <div className="grid gap-2 border-t border-white/10 p-2">
                    <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed workbench-muted">
                      {stylePromptSuggestion}
                    </pre>
                    <button type="button" onClick={applyStyleAnalysisToPrompt} disabled={isAnalyzingStyleReference || !canReviewStyleSuggestion}
                      className="secondary-button h-7 justify-self-end px-2 text-[11px]">
                      <ClipboardPaste size={13} />应用分析结果
                    </button>
                  </div>
                </details>
              ) : stylePromptAnalysisStatus && (
                <div role="status" className="mt-2 text-[11px] leading-relaxed workbench-muted">{stylePromptAnalysisStatus}</div>
              )}
              </>}
            </div>
            <div className="flex min-h-36 flex-1 flex-col gap-1 text-xs font-medium">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="render-prompt">渲染提示词</label>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] workbench-muted">
                  <input type="checkbox" role="switch" checked={promptMode === 'auto'}
                    onChange={(event) => setPromptMode(event.target.checked ? 'auto' : 'manual')}
                    className="accent-emerald-400" />
                  自动提示词
                </label>
              </div>
              <textarea
                id="render-prompt"
                aria-describedby="render-prompt-mode-hint"
                aria-required={promptMode === 'manual'}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={promptMode === 'auto' ? '可留空，也可以补充渲染要求。' : '填写你希望 AI 怎么渲染。'}
                className="min-h-20 w-full flex-1 resize-none rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3 text-sm font-normal leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-emerald-400/50"
              />
              <p id="render-prompt-mode-hint" className="text-[11px] workbench-muted">
                {promptMode === 'auto' ? '软件会补充内置出图要求。'
                  : styleReference ? '发送手写提示词和已添加的参考图。' : '仅发送手写提示词。'}
              </p>
            </div>
            {!viewedCamera && <div className="text-[11px] text-amber-300/80">请先添加相机，并点击列表中的查看按钮进入渲染视角。</div>}
            {!promptPresetCatalog && <div className="text-[11px] text-amber-300/80">提示词预设尚未加载，请检查本地后端。</div>}
            <div className="grid min-w-0 shrink-0 gap-1.5">
              {desktop && !useLegacyGptFrame && <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="shrink-0 text-[11px] workbench-muted">输出清晰度</span>
                <SelectControl ariaLabel="输出清晰度" className="h-[32px] flex-1" openAbove
                  value={activeRenderResolutions.includes(finalImageSize) ? finalImageSize : activeRenderDefaultRes}
                  disabled={isGenerating || isAnalyzingStyleReference || isOptimizingModel || activeRenderResolutions.length <= 1}
                  onChange={value => setFinalImageSize(value as GeminiImageSize)}
                  options={activeRenderResolutions.map(res => ({ value: res, label: res }))} />
              </div>}
              {desktop && <div className="flex min-w-0 items-center gap-1.5">
                <SelectControl ariaLabel="渲染模型" className="render-model-control h-[36px] min-w-0 flex-1" openAbove
                  value={choiceKey(projectRenderChoice)} disabled={isGenerating || isAnalyzingStyleReference || isOptimizingModel}
                  onChange={value => {
                    setError(null);
                    setRenderModelChoice(null);
                    const picked = configuredRenderOptions.find(item => choiceKey(item.choice) === value);
                    setRenderServiceChoice(picked?.choice ?? null);
                    const nextResList = picked?.capabilities?.resolutions ?? ['1K', '2K'];
                    if (!nextResList.includes(finalImageSize)) {
                      const nextDef = picked?.capabilities?.defaultResolution;
                      setFinalImageSize((nextDef === '1K' || nextDef === '2K' || nextDef === '4K') ? nextDef : '2K');
                    }
                  }}
                  options={[
                    { value: '', label: defaultRenderChoice
                      ? `默认 · ${configuredRenderOptions.find(item => choiceKey(item.choice) === choiceKey(defaultRenderChoice))?.label ?? '模型不可用'}`
                      : '尚未选择默认模型' },
                    ...(projectRenderChoice && !activeRenderOption
                      ? [{ value: choiceKey(projectRenderChoice), label: `${projectRenderChoice.model}（不可用）`, disabled: true }]
                      : []),
                    ...configuredRenderOptions.map(({ choice, label }) => ({ value: choiceKey(choice), label })),
                  ]} />
                <button type="button" className="secondary-button h-[36px] shrink-0" disabled={isGenerating || isAnalyzingStyleReference}
                  aria-label="配置三维渲染模型" title="配置三维渲染模型" onClick={() => setDesktopSettingsSection('service-render')}><Settings size={14} /></button>
              </div>}
              {!desktop && !activeImageApiConfigured && <div className="text-[11px] text-amber-300/80">渲染服务尚未配置</div>}
              {(() => {
                const isCloudRender = activeRenderChoice?.serviceId === '3si-cloud' && Boolean(activeCloudRenderModel || trialStatus.render);
                const effRes = activeRenderResolutions.includes(finalImageSize) ? finalImageSize : activeRenderDefaultRes;
                const cloudPts = isCloudRender
                  ? (activeCloudRenderModel
                    ? (effRes === '1K' && activeCloudRenderModel.costPoints1k != null
                      ? activeCloudRenderModel.costPoints1k
                      : effRes === '4K'
                        ? Math.max(activeCloudRenderModel.costPoints, Math.ceil(activeCloudRenderModel.costPoints * 1.35))
                        : activeCloudRenderModel.costPoints)
                    : (trialStatus.render?.costPoints ?? 0))
                  : 0;
                return <>
                  <button onClick={() => void handleGenerate()} disabled={isGenerating || (Boolean(desktop) && isAnalyzingStyleReference) || isOptimizingModel || !promptPresetCatalog || (!viewedCamera && !(dccLiveActive && dccLiveFrame)) || renderBalanceInsufficient} className="primary-button h-10 justify-center">
                    {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    {isGenerating ? '正在生成图像...' : `生成渲染图${cloudPts > 0 ? ` · ${cloudPts} 积分` : ''}`}
                  </button>
                  {desktop && latestImageHistoryItem && <button type="button" className="secondary-button justify-center text-xs"
                    onClick={() => showResultOnCanvas(latestImageHistoryItem.id)}>在画布查看</button>}
                  {!desktop && <div className={`text-center text-[11px] font-semibold ${pricingLoadFailed ? 'text-amber-300' : renderBalanceInsufficient ? 'text-red-300' : 'text-emerald-300'}`}>
                    {renderCostText}
                  </div>}
                  {isCloudRender && <div className="text-center text-[11px] text-zinc-400">
                    {effRes} 每次 {cloudPts} 积分 · 余额 {trialStatus.license?.balancePoints ?? 0} 积分
                  </div>}
                </>;
              })()}
            </div>
            {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-2 text-xs leading-relaxed text-red-300">{error}</div>}
          </div>
        </Panel>

        {!(dccLiveActive && dccLiveFrame) && (
        <Panel title="相机" hint={desktop ? undefined : '自由视口中编辑目标相机'} className="col-start-1 row-start-1">
          <div className="h-full overflow-y-auto text-xs"
            ref={(node) => { if (node) node.inert = workspaceBlocked; }}>
            <div className="flex items-center justify-end border-b border-white/10 px-2.5 py-2">
              <button type="button" className="secondary-button" disabled={Boolean(cameraPlacement) || isGenerating} onClick={beginCameraPlacement}>
                <Plus size={13} />新建相机
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto p-1.5">
              <button
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${!viewedCamera && editorView === 'perspective' ? 'bg-emerald-400/15 text-emerald-200' : 'text-zinc-400 hover:bg-white/5'}`}
                onClick={enterFreeViewport}
              >
                <Eye size={13} />自由视口
              </button>
              {cameras.map((camera) => (
                <div key={camera.id} className={`flex items-center rounded ${
                  viewedCameraId === camera.id
                    ? 'bg-emerald-400/15 text-emerald-200'
                    : selectedCameraId === camera.id
                      ? 'bg-white/10 text-zinc-200'
                      : 'text-zinc-400 hover:bg-white/5'
                }`}>
                  <button className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left" onClick={() => {
                    if (viewedCameraId) viewCamera(camera.id);
                    else { setCameraPlacement(null); setSelectedCameraId(camera.id); }
                  }}>
                    <CameraIcon size={13} className="shrink-0" /><span className="truncate">{camera.name}</span>
                  </button>
                  <button
                    className={`px-1.5 py-1.5 ${viewedCameraId === camera.id ? 'text-emerald-300' : 'text-zinc-600 hover:text-zinc-200'}`}
                    title={`查看 ${camera.name}`}
                    onClick={() => viewCamera(camera.id)}
                  >
                    <Eye size={13} />
                  </button>
                  <button className="px-2 py-1.5 text-zinc-600 hover:text-red-300" title={`删除 ${camera.name}`} onClick={() => deleteCamera(camera.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            {selectedCamera && (
              <div className="border-t border-white/10 p-2">
                <div className="mb-2 grid gap-1.5">
                  <label className="field-label">
                    相机高度（mm）
                    <input type="number" step="10" value={Number((selectedCamera.position[1] * 1000).toFixed(2))}
                      onChange={event => handleCameraHeightChange(event.target.value)} className="field-control" />
                  </label>
                  {!viewedCameraId && <button type="button" className="primary-button justify-center"
                    onClick={() => viewCamera(selectedCamera.id)}><Eye size={13} />进入相机视角</button>}
                  <label className="field-label">
                    焦距（mm）
                    <input type="number" min="0.0001" step="1" value={selectedCamera.focalLength}
                      onChange={event => handleCameraPropertyChange('focalLength', event.target.value)} className="field-control" />
                  </label>
                </div>
                <div className="mb-2 grid gap-1">
                  <button
                    className={`rounded border px-2 py-1.5 text-[11px] ${selectedCamera.projectionMode === 'two-point' ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200' : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'}`}
                    onClick={() => handleProjectionModeChange(selectedCamera.projectionMode === 'two-point' ? 'perspective' : 'two-point')}
                  >
                    两点透视
                  </button>
                </div>
                <div className="mb-2 grid gap-1">
                  <button
                    disabled={selectedCamera.projectionMode === 'two-point'}
                    title={selectedCamera.projectionMode === 'two-point' ? '两点透视始终保持相机与目标点同高' : '锁定相机与目标点的世界 Y 坐标'}
                    className={`rounded border px-2 py-1.5 text-[11px] ${
                      selectedCamera.projectionMode === 'two-point' || selectedCamera.targetLocks.sameHeight
                        ? 'border-sky-400/60 bg-sky-400/15 text-sky-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'
                    } disabled:cursor-not-allowed disabled:opacity-70`}
                    onClick={() => handleTargetLockChange('sameHeight', !selectedCamera.targetLocks.sameHeight)}
                  >
                    同高锁定
                  </button>
                </div>
                <div className="mb-2 rounded border border-white/10 bg-[var(--three-control-bg)] p-1.5">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-500">
                    <span>相机旋转</span>
                    <span>{(selectedCamera.rollQuarterTurns ?? 0) * 90}°</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      className="secondary-button h-7 justify-center px-2 text-[11px]"
                      title="相机左旋 90°"
                      onClick={() => handleCameraRoll(-1)}
                    >
                      <RotateCcw size={13} />左旋 90°
                    </button>
                    <button
                      type="button"
                      className="secondary-button h-7 justify-center px-2 text-[11px]"
                      title="相机右旋 90°"
                      onClick={() => handleCameraRoll(1)}
                    >
                      <RotateCw size={13} />右旋 90°
                    </button>
                  </div>
                </div>
                <div className="mb-2 grid gap-1.5">
                  <label className="grid gap-1 text-[10px] text-zinc-500">
                    裁切 unit
                    <input
                      type="number"
                      min="0.01"
                      max="2000"
                      step="0.01"
                      value={selectedCamera.nearClip}
                      onChange={(event) => handleCameraPropertyChange('nearClip', event.target.value)}
                      className="h-7 w-full rounded border border-white/10 bg-[var(--three-control-bg)] px-2 text-zinc-200 outline-none focus:border-emerald-400/50"
                    />
                  </label>
                </div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>相机安全框</span>
                  <span>{selectedCamera.frame.width} × {selectedCamera.frame.height}</span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {!useLegacyGptFrame && !officialGoogleRender && !officialOpenAiRender && (
                    <button
                      className={`rounded border px-2 py-1.5 text-[11px] ${selectedCamera.frame.mode === 'viewport' ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200' : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'}`}
                      onClick={() => handleFramePresetChange('viewport')}
                    >
                      当前视口
                    </button>
                  )}
                  {activeAspectPresets.map((preset) => (
                    <button
                      key={preset}
                      title={preset}
                      className={`rounded border px-2 py-1.5 text-[11px] ${
                        selectedCamera.frame.mode === 'preset' && selectedCamera.frame.preset === preset
                          ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'
                      }`}
                      onClick={() => handleFramePresetChange(preset)}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {!useLegacyGptFrame && !officialGoogleRender && !officialOpenAiRender && selectedCamera.frame.mode === 'viewport' && (
                  <div className="mt-1.5 text-[10px] leading-relaxed text-amber-200/70">参考图会严格裁剪；AI 输出比例由当前接口决定，可能需要二次裁剪。</div>
                )}
                {useLegacyGptFrame && (
                  <div className="mt-1.5 text-[10px] leading-relaxed text-emerald-200/70">GPT 图像渲染仅提供横图 16:9、方图 1:1、竖图 9:16 三档安全框。</div>
                )}
              </div>
            )}
          </div>
        </Panel>
        )}

        <Panel title="局部材质绑定" hint="同图自动合并区域" className="col-span-2 col-start-1 row-start-2" blocked={workspaceBlocked}>
          <div className="flex h-full min-h-0 flex-col gap-2 p-2">
            <div className="flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-1">
              {(['hard', 'soft'] as MaterialCategory[]).map((category) => {
                const count = materialBindings.filter((b) => b.category === category).length;
                const active = activeMaterialCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    className="flex items-center gap-1.5 rounded px-3 py-1 text-[11px] font-semibold transition"
                    style={active ? {
                      background: 'var(--desktop-accent, #1c1c1e)',
                      color: 'var(--desktop-accent-text, #fafafa)',
                    } : {
                      color: 'var(--desktop-muted, #8e9099)',
                    }}
                    onClick={() => {
                      setActiveMaterialCategory(category);
                      setHighlightedBindingId(null);
                      setSelectedMaterialRegions([]);
                    }}
                  >
                    <span>{materialCategoryLabel(category)}</span>
                    <span className="rounded px-1 text-[10px] opacity-75">{count}</span>
                  </button>
                );
              })}
              <span className="ml-auto rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                材质组 {materialBindings.length}/{MAX_MATERIAL_BINDINGS}
              </span>
            </div>
            <div className="flex min-h-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {visibleMaterialBindings.length === 0 ? (
                <div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-white/10 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {dccLiveActive
                    ? `点击左上角定位图标，在画面打点绑定${materialCategoryLabel(activeMaterialCategory)}贴图或纯色`
                    : `开启材质面绑定，点击模型表面并绑定${materialCategoryLabel(activeMaterialCategory)}参考图`}
                </div>
              ) : (
                visibleMaterialBindings.map((binding, idx) => {
                  const isHighlighted = highlightedBindingId === binding.id;
                  const isSelected = isHighlighted || binding.regions.some((region) => includesMaterialRegion(selectedMaterialRegions, region));
                  const pinNo = pinNumberByBindingId.get(binding.id);
                  const badgeText = pinNo ? formatCircledNumber(pinNo) : `M${idx + 1}`;
                  const titleText = binding.objectName?.trim()
                    || binding.instruction.replace(/^纯色材质，主色调\s*/, '').trim()
                    || (pinNo ? `编号 ${formatCircledNumber(pinNo)}` : binding.regions[0]?.label || `材质 ${idx + 1}`);
                  const subtitleText = pinNo
                    ? `${binding.regions.length} 个点位 · 双击编辑`
                    : `${binding.regions.length} 个区域 · 双击编辑`;
                  return (
                    <div
                      key={binding.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isHighlighted}
                      onMouseEnter={() => setHoveredBindingId(binding.id)}
                      onMouseLeave={() => setHoveredBindingId((prev) => (prev === binding.id ? null : prev))}
                      onClick={(event) => {
                        setActivePage('config');
                        if (!binding.referenceImage) {
                          setHighlightedBindingId(binding.id);
                          setRegionDialogBindingId(binding.id);
                          return;
                        }
                        if (event.detail <= 1) setHighlightedBindingId(isHighlighted ? null : binding.id);
                        if (event.detail === 0) setRegionDialogBindingId(binding.id);
                      }}
                      onDoubleClick={() => {
                        setHighlightedBindingId(binding.id);
                        setRegionDialogBindingId(binding.id);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setRegionDialogBindingId(binding.id);
                        }
                      }}
                      title="单击高亮定位，双击编辑材质与说明"
                      className="group relative flex h-16 w-48 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition"
                      style={{
                        borderColor: isSelected ? '#ef4444' : 'var(--desktop-border, rgba(255, 255, 255, 0.12))',
                        background: isSelected ? 'rgba(239, 68, 68, 0.08)' : 'var(--three-control-bg)',
                      }}
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border border-black/15 bg-black/10">
                        {binding.referenceImage ? (
                          <img src={binding.referenceImage} alt={titleText} className="h-full w-full object-cover" />
                        ) : (
                          <div className="grid h-full w-full place-items-center border border-dashed border-red-400/50 text-[10px] text-red-500">
                            待配
                          </div>
                        )}
                        <span className="absolute left-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-red-500/80 px-1 text-[10px] font-bold leading-none text-white shadow">
                          {badgeText}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold" style={{ color: 'var(--desktop-text, #fafafa)' }}>
                          {titleText}
                        </div>
                        <div className="mt-0.5 truncate text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                          {subtitleText}
                        </div>
                      </div>
                      <button
                        type="button"
                        title="删除此材质绑定"
                        className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-black/50 text-[10px] text-white opacity-0 transition hover:bg-red-500 group-hover:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteMaterialBinding(binding.id);
                        }}
                      >
                        <X size={10} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </Panel>
        {!desktop && <Panel
          title="图片生成"
          className="col-start-3 row-start-2"
          blocked={workspaceBlocked}
          actions={(
            <button
              type="button"
              className="secondary-button h-6 px-2 text-[10px]"
              onClick={openPromptPreview}
            >
              <Eye size={12} />查看出图请求
            </button>
          )}
        >
          <div id="workbench-render-result" tabIndex={-1} role="region" aria-label="渲染结果" className="flex h-full flex-col justify-between gap-3 p-3">
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
              {latestImageHistoryItem?.generatedImage ? (
                <img
                  src={latestImageHistoryItem.generatedImage}
                  alt="本次生成图片"
                  className="h-full w-full cursor-zoom-in object-contain"
                  onDoubleClick={() => openImagePreview({
                    title: '本次生成图片',
                    image: latestImageHistoryItem.generatedImage ?? '',
                    fileName: '3d-render-latest.png',
                  })}
                />
              ) : (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs leading-relaxed text-zinc-600">
                  生成完成后，这里会显示本次图片的下载入口。                </div>
              )}
            </div>
            {hasActualImageDimensions(latestImageHistoryItem) && (
              <div className={`shrink-0 text-center text-[10px] ${actualImageMeets2K(latestImageHistoryItem) ? 'text-zinc-500' : 'text-amber-300'}`}>
                实际尺寸 {latestImageHistoryItem?.actualImageWidth} × {latestImageHistoryItem?.actualImageHeight}
                {!actualImageMeets2K(latestImageHistoryItem) && ' · 上游未达到 2K'}
              </div>
            )}
            <div className="grid shrink-0 grid-cols-2 gap-2">
              <button
                type="button"
                className="secondary-button h-10 justify-center text-xs"
                disabled={!latestImageHistoryItem?.generatedImage}
                onClick={() => void downloadLatestImage()}
              >
                <Download size={14} />下载这次图片
              </button>
              <button
                type="button"
                className="secondary-button h-10 justify-center text-xs"
                onClick={() => setIsHistoryDialogOpen(true)}
              >
                <Eye size={14} />查看历史记录
              </button>
            </div>
          </div>
        </Panel>}
      </main>

      {previewImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          onClick={closeImagePreview}
        >
          <div
            className="flex h-full max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <h2 className="truncate text-sm font-semibold">{previewImage.title}</h2>
              <button type="button" onClick={closeImagePreview} className="icon-button-small" title="关闭">
                <X size={17} />
              </button>
            </div>
            <div className="min-h-0 flex-1 bg-[var(--three-control-bg)] p-4">
              <img src={previewImage.image} alt={previewImage.title} className="h-full w-full object-contain" />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-4">
              <button type="button" onClick={closeImagePreview} className="secondary-button">关闭</button>
              <button type="button" onClick={() => void downloadPreviewImage()} className="primary-button">
                <Download size={14} />下载
              </button>
            </div>
          </div>
        </div>
      )}

      {isPromptDialogOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="查看出图请求"
            onKeyDown={(event) => { if (event.key === 'Escape') setIsPromptDialogOpen(false); }}
            className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl">
            <div className="flex shrink-0 items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">查看出图请求</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  {promptPreviewTab === 'prompt' ? '包含按当前设置附加的结构和材质约束。'
                    : desktop ? '发往本地应用接口的参数预览，省略图片数据。' : '发往应用接口的参数预览，省略图片数据。'}
                </p>
              </div>
              <button autoFocus type="button" onClick={() => setIsPromptDialogOpen(false)} className="icon-button-small" title="关闭">
                <X size={17} />
              </button>
            </div>
            <div className="px-5 pt-4">
              <div className="workbench-tabs" role="group" aria-label="出图请求格式">
                {([['prompt', '提交给模型的文字'], ['json', '请求 JSON']] as const).map(([tab, label]) => (
                  <button key={tab} type="button" aria-pressed={promptPreviewTab === tab}
                    onClick={() => { setPromptPreviewTab(tab); setPromptCopyStatus('idle'); }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
              <pre className="min-h-52 whitespace-pre-wrap break-words rounded-md border border-white/10 bg-[var(--three-control-bg)] p-4 text-xs leading-relaxed">
                {selectedPromptPreview || currentPreview?.error || '正在整理出图提示词…'}
              </pre>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 px-5 py-4">
              <span role="status" className={`text-xs ${promptCopyStatus === 'copied' ? 'text-emerald-300' : promptCopyStatus === 'failed' ? 'text-red-300' : 'workbench-muted'}`}>
                {promptCopyStatus === 'copied' ? '已复制' : promptCopyStatus === 'failed' ? '复制失败' : ''}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsPromptDialogOpen(false)} className="secondary-button">关闭</button>
                <button type="button" onClick={() => void copyPromptPreview()} disabled={!selectedPromptPreview} className="primary-button">
                  <ClipboardPaste size={14} />复制
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isHistoryDialogOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div className="flex max-h-[84vh] w-full max-w-5xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl">
            <div className="flex shrink-0 items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">生成历史记录</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  共 {imageHistory.length + canvasImageHistory.length} 张结果图。                </p>
              </div>
              <button type="button" onClick={() => setIsHistoryDialogOpen(false)} className="icon-button-small" title="关闭">
                <X size={17} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-5">
              {canvasImageHistory.length > 0 && <section className="mb-5">
                <h3 className="mb-2 text-sm font-semibold">画布图片</h3>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                  {canvasImageHistory.map(node => <article key={node.id} className="overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
                    <img src={node.image} alt={node.title} className="aspect-video w-full object-contain" loading="lazy" />
                    <div className="grid gap-1 p-2 text-xs">
                      <strong>{node.title}</strong>
                      <span className="break-all workbench-muted">{[node.generation?.serviceName, node.generation?.serviceChoice.model, formatImageTaskTime(node.generation?.elapsedMs)].filter(Boolean).join(' · ')}</span>
                      <p className="line-clamp-2 break-words" title={node.generation?.prompt}>{node.generation?.prompt}</p>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className="secondary-button" onClick={() => { setIsHistoryDialogOpen(false); openCanvasImage(node.id); }}>在画布查看</button>
                        <button type="button" className="secondary-button" onClick={() => void downloadImageSource(node.image!, node.title)}><Download size={12} />下载</button>
                      </div>
                    </div>
                  </article>)}
                </div>
              </section>}
              {canvasImageHistory.length > 0 && imageHistory.length > 0 && <h3 className="mb-2 text-sm font-semibold">三维渲染</h3>}
              {imageHistory.length ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                  {imageHistory.map((item, index) => {
                    const previews = historyPreviewImages(item, index);
                    const finalPreview = previews[0];
                    const structurePreviews = previews.slice(1);
                    return (
                      <article key={item.id} className={`overflow-hidden rounded-md border ${selectedHistoryIds.has(item.id) ? 'border-emerald-300/70 bg-emerald-400/10' : 'border-white/10 bg-[var(--three-control-bg)]'}`}>
                        {finalPreview && (
                          <button
                            type="button"
                            className="block aspect-video w-full bg-[var(--three-control-bg)]"
                            onClick={() => toggleHistorySelection(item.id)}
                            onDoubleClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              openImagePreview(finalPreview);
                            }}
                            title="双击放大"
                          >
                            <img src={finalPreview.image} alt={finalPreview.title} className="h-full w-full cursor-zoom-in object-cover" />
                          </button>
                        )}
                        <div className="space-y-2 p-2">
                          <label className="flex items-center gap-2 text-[11px] text-zinc-300">
                            <input
                              type="checkbox"
                              checked={selectedHistoryIds.has(item.id)}
                              onChange={() => toggleHistorySelection(item.id)}
                              className="accent-emerald-400"
                            />
                            选择图片 {index + 1}
                          </label>
                          <div className="text-[11px] leading-relaxed workbench-muted">
                            <div>{item.serviceName ?? (item.renderProvider === 'gpt' ? 'GPT 图像' : 'Gemini 图像')}</div>
                            <div>{item.model ?? DEFAULT_GEMINI_MODEL}</div>
                            {'name' in item.camera && <div>机位 {item.camera.name} · {item.camera.focalLength} mm</div>}
                            {item.elapsedMs !== undefined && <div>耗时 {formatImageTaskTime(item.elapsedMs)}</div>}
                            {item.aspectRatio && <div>画幅 {item.aspectRatio}</div>}
                            {hasActualImageDimensions(item) && (
                              <div className={actualImageMeets2K(item) ? '' : 'text-amber-300'}>
                                实际尺寸 {item.actualImageWidth} × {item.actualImageHeight}
                                {!actualImageMeets2K(item) && ' · 上游未达到 2K'}
                              </div>
                            )}
                          </div>
                          {structurePreviews.length > 0 && (
                            <div className="grid grid-cols-2 gap-1">
                              {structurePreviews.map((preview) => (
                                <div key={preview.fileName} className="overflow-hidden rounded border border-white/10 bg-[var(--three-control-bg)]">
                                  <button
                                    type="button"
                                    className="block aspect-video w-full"
                                    onDoubleClick={(event) => {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      openImagePreview(preview);
                                    }}
                                    title="双击放大"
                                  >
                                    <img src={preview.image} alt={preview.title} className="h-full w-full cursor-zoom-in object-cover" />
                                  </button>
                                  <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                                    <span className="min-w-0 truncate text-[11px] workbench-muted">{preview.title.replace(` ${index + 1}`, '')}</span>
                                    <button
                                      type="button"
                                      className="rounded p-0.5 workbench-muted hover:bg-white/10 hover:text-emerald-200"
                                      title={`下载${preview.title}`}
                                      onClick={() => void downloadImageSource(preview.image, preview.fileName)}
                                    >
                                      <Download size={11} />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-1">
                            <button type="button" className="secondary-button h-7 px-2 text-[11px]" onClick={() => restoreFromHistory(item)}>恢复参数</button>
                            <button type="button" className="secondary-button h-7 px-2 text-[11px]" onClick={() => void downloadHistoryImages([item])}>
                              <Download size={12} />下载
                            </button>
                          </div>
                          {desktop && <button type="button" className="secondary-button w-full" onClick={() => showResultOnCanvas(item.id)}>在画布查看</button>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : canvasImageHistory.length ? null : (
                <div className="flex min-h-64 items-center justify-center rounded-md border border-dashed border-white/10 text-sm workbench-muted">
                  还没有生成历史。                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 px-5 py-4">
              <span className="text-xs workbench-muted">已选择 {selectedHistoryIds.size} 张</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsHistoryDialogOpen(false)} className="secondary-button">关闭</button>
                {imageHistory.length > 0 && <>
                  <button type="button" onClick={() => void downloadHistoryImages(imageHistory)} className="secondary-button">
                    <Download size={14} />{canvasImageHistory.length ? '下载所有渲染图' : '下载所有图片'}
                  </button>
                  <button type="button" disabled={!selectedHistoryIds.size} onClick={() => void downloadSelectedHistoryImages()} className="primary-button">
                    <Download size={14} />下载选中图片
                  </button>
                </>}
              </div>
            </div>
          </div>
        </div>
      )}

      {regionDialogBinding && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="编辑材质绑定" onKeyDown={(event) => { if (event.key === 'Escape') setRegionDialogBindingId(null); }}
            className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl">
            <div className="flex shrink-0 items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">绑定区域</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  {materialCategoryLabel(regionDialogBinding.category)}材质已绑定 {regionDialogBinding.regions.length} 个区域。                </p>
              </div>
              <button autoFocus type="button" onClick={() => setRegionDialogBindingId(null)} className="icon-button-small" title="关闭">
                <X size={17} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-5">
              <div className="mb-4 grid grid-cols-2 gap-3">
                <div className="overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
                  {regionDialogBinding.referenceImage ? (
                    <img src={regionDialogBinding.referenceImage} className="h-28 w-full object-cover" alt={`${materialCategoryLabel(regionDialogBinding.category)}材质参考图`} />
                  ) : (
                    <div className="flex h-28 flex-col items-center justify-center gap-1.5 border-b border-dashed border-red-400/30 px-3 text-center">
                      <span className="text-xs font-medium text-red-400">待配材质（未配图时出图将自动跳过）</span>
                      <span className="text-[10px] workbench-muted">点击下方上传贴图、选资源库或点纯色即可完成绑定</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 px-2 py-1.5 text-[11px] workbench-muted">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="secondary-button !h-6 !px-2 text-[10px]"
                        onClick={() => void pasteMaterialToBinding(regionDialogBinding.id)}
                      >
                        <ClipboardPaste size={11} />粘贴材质
                      </button>
                      {desktop && (
                        <button
                          type="button"
                          className="secondary-button !h-6 !px-2 text-[10px]"
                          onClick={() => {
                            setReplacingBindingId(regionDialogBinding.id);
                            setLibraryPickerMode('material');
                          }}
                        >
                          资源库
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        defaultValue="#E6DDD1"
                        title="自定义纯色"
                        onChange={(event) => updateMaterialBindingSolidColor(regionDialogBinding.id, event.target.value)}
                        className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
                      />
                      {['#F3EFEA', '#E6DDD1', '#D6C3A5', '#B8A99A', '#7A7D82', '#2E3033'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          title={`设为纯色 ${hex}`}
                          onClick={() => updateMaterialBindingSolidColor(regionDialogBinding.id, hex)}
                          className="h-4 w-4 rounded-sm border border-black/25 transition hover:scale-110"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <div className="overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
                  {pinNumberByBindingId.has(regionDialogBinding.id) ? (
                    <>
                      <div className="flex h-28 flex-col items-center justify-center gap-1.5 px-3 text-center">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#1c1c1e] text-sm font-bold text-white shadow">
                          {formatCircledNumber(pinNumberByBindingId.get(regionDialogBinding.id)!)}
                        </span>
                        <span className="text-[11px] font-medium">实时联动 · 编号箭头定位</span>
                        <span className="text-[10px] workbench-muted">出图时将自动结合深度图锁定远近与方位</span>
                      </div>
                      <div className="border-t border-white/10 px-2 py-1 text-[11px] workbench-muted">无需黑白 Mask · 省一半参考图额度</div>
                    </>
                  ) : (
                    <>
                      {regionMaskPreview
                        ? <img src={regionMaskPreview} className="h-28 w-full bg-black object-contain" alt={`${materialCategoryLabel(regionDialogBinding.category)} Mask`} />
                        : <div className="grid h-28 place-items-center text-xs workbench-muted">暂无当前视角的 Mask</div>}
                      <div className="border-t border-white/10 px-2 py-1 text-[11px] workbench-muted">当前视角 Mask · 白色为可见绑定区域</div>
                    </>
                  )}
                </div>
              </div>

              <div className="mb-4 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
                <label className="grid gap-1 text-[11px] workbench-muted">
                  统一强度 {regionDialogBinding.weight.toFixed(2)}
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={regionDialogBinding.weight}
                    onChange={(event) => updateMaterialBindingWeight(regionDialogBinding.id, event.target.value)}
                    className="w-full accent-emerald-400"
                  />
                </label>

                {regionDialogBinding.category === 'hard' && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      材质类型
                      <SelectControl
                        value={regionDialogBinding.materialKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'materialKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: '按图片参考' },
                          ...(promptPresetCatalog?.hardMaterials ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      表面质感
                      <SelectControl
                        value={regionDialogBinding.finishKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'finishKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: '按图片参考' },
                          ...(promptPresetCatalog?.hardFinishes ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      纹理控制
                      <SelectControl
                        value={regionDialogBinding.textureKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'textureKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: '按图片参考' },
                          ...(promptPresetCatalog?.hardTextures ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                  </div>
                )}

                <label className="mt-3 grid gap-1 text-[11px] workbench-muted">
                  编辑说明
                  <textarea
                    value={regionDialogBinding.instruction}
                    onChange={(event) => updateMaterialBindingInstruction(regionDialogBinding.id, event.target.value)}
                    placeholder="例如：浅灰色瓷砖，哑光表面，弱反射，保留细腻水泥纹理。"
                    className="min-h-24 w-full resize-y rounded-md border border-white/10 bg-[var(--three-control-bg)] p-2 text-xs leading-relaxed text-zinc-200 outline-none focus:border-emerald-400/50"
                  />
                </label>
                <div className="mt-1 text-right text-[11px] workbench-muted">
                  {regionDialogBinding.instruction.trim().length} / {MAX_MATERIAL_INSTRUCTION_LENGTH}
                </div>
              </div>

              <div className="grid gap-2">
                {regionDialogBinding.regions.map((region) => {
                  const isPinRegion = region.meshPath.startsWith('dcc-pin:');
                  return (
                    <div key={`${region.meshPath}:${region.materialIndex}`} className="flex items-center gap-2 rounded-md border border-white/10 bg-[var(--three-control-bg)] px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <input
                          type="text"
                          value={region.label}
                          onChange={(event) => renameMaterialRegionLabel(regionDialogBinding.id, region, event.target.value)}
                          placeholder="输入区域或物体名称…"
                          className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold outline-none transition hover:border-white/15 focus:border-white/30"
                          style={{ color: 'var(--desktop-text, #fafafa)' }}
                        />
                        {!isPinRegion && (
                          <div className="mt-0.5 truncate px-1 text-[11px] workbench-muted">{region.meshPath}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="secondary-button h-7 px-2 text-[10px]"
                        onClick={() => {
                          setHighlightedBindingId(null);
                          setSelectedMaterialRegions([region]);
                          setRegionDialogBindingId(null);
                        }}
                      >
                        高亮
                      </button>
                      <button
                        type="button"
                        className="secondary-button h-7 px-2 text-[10px] text-red-300"
                        onClick={() => {
                          removeMaterialRegion(regionDialogBinding.id, region);
                          if (regionDialogBinding.regions.length <= 1) setRegionDialogBindingId(null);
                        }}
                      >
                        移除
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 px-5 py-3.5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="secondary-button shrink-0 text-red-300"
                  onClick={() => deleteMaterialBinding(regionDialogBinding.id)}
                >
                  删除整组材质
                </button>
                {(() => {
                  const isCurrentPin = pinNumberByBindingId.has(regionDialogBinding.id);
                  const mergeTargets = materialBindings.filter((b) => (
                    b.id !== regionDialogBinding.id && pinNumberByBindingId.has(b.id) === isCurrentPin
                  ));
                  if (!mergeTargets.length) return null;
                  return (
                    <SelectControl
                      value=""
                      onChange={(targetId) => { if (targetId) mergeMaterialBindingInto(regionDialogBinding.id, targetId); }}
                      className="h-8 w-44 max-w-[180px] px-2.5 text-xs"
                      options={[
                        { value: '', label: '融合标号到…' },
                        ...mergeTargets.map((target, i) => {
                          const tPin = pinNumberByBindingId.get(target.id);
                          const tPrefix = tPin ? formatCircledNumber(tPin) : `M${i + 1}`;
                          const rawName = target.objectName?.trim() || target.regions[0]?.label || '未命名';
                          const tName = rawName.length > 12 ? `${rawName.slice(0, 12)}…` : rawName;
                          return { value: target.id, label: `合并到 ${tPrefix} ${tName}` };
                        }),
                      ]}
                    />
                  );
                })()}
              </div>
              <button type="button" onClick={() => setRegionDialogBindingId(null)} className="secondary-button shrink-0">关闭</button>
            </div>
          </div>
        </div>
      )}

      {currentProjectId && renderAgentPanel(currentProjectId)}
      {desktop && workspaceSidebarOpen && (
        <>
          {!workspaceModal && <div className="fixed inset-0 top-12 z-40 bg-black/35" onClick={() => setWorkspaceSidebarOpen(false)} />}
          <aside className="desktop-interface fixed bottom-0 left-0 top-12 z-[60] flex w-64 flex-col border-r border-[var(--desktop-border)] bg-[var(--desktop-sidebar)] px-3.5 py-4 text-[var(--desktop-text)] shadow-2xl">
            <div className="relative mb-5">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--desktop-muted)]" />
              <input
                value={workspaceSidebarQuery}
                onChange={(e) => setWorkspaceSidebarQuery(e.target.value)}
                placeholder="搜索项目…"
                aria-label="搜索项目"
                className="w-full rounded-lg border border-[var(--desktop-border)] bg-[var(--desktop-control)] py-2 pl-9 pr-3 text-[13px] text-[var(--desktop-text)] placeholder:text-[var(--desktop-muted)] focus:border-[var(--desktop-focus)] focus:outline-none"
              />
            </div>

            <nav aria-label="工作区侧边导航" className="grid gap-1">
              {([
                { id: 'projects' as const, label: '项目', Icon: Folder, badge: projects.length || undefined },
                { id: 'community' as const, label: '公社', Icon: Users, badge: undefined },
                { id: 'library' as const, label: '资源库', Icon: BookOpen, badge: undefined },
              ]).map(({ id, label, Icon, badge }) => {
                const isModalActive = workspaceModal === id;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={sketchUpSyncing}
                    onClick={() => {
                      if (id === 'projects') {
                        setWorkspaceModal(null);
                        setWorkspaceSidebarOpen(false);
                        setHomeTab('projects');
                        void returnToProjectHome();
                      } else {
                        setWorkspaceModal(id);
                      }
                    }}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] transition ${
                      isModalActive
                        ? 'bg-[var(--desktop-active)] font-medium text-[var(--desktop-text)]'
                        : 'text-[var(--desktop-muted)] hover:bg-[var(--desktop-hover)] hover:text-[var(--desktop-text)]'
                    }`}
                  >
                    <Icon size={17} className="shrink-0" />
                    <span className="flex-1 truncate">{label}</span>
                    {badge !== undefined && <span className="text-xs text-[var(--desktop-muted)]">{badge}</span>}
                  </button>
                );
              })}
            </nav>

            <div className="mb-2 mt-7 px-3 text-xs font-medium tracking-wide text-[var(--desktop-muted)]">我的项目</div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
              <div className="grid gap-0.5">
                {projects
                  .filter((p) => !workspaceSidebarQuery.trim() || p.name.toLowerCase().includes(workspaceSidebarQuery.trim().toLowerCase()))
                  .slice(0, 25)
                  .map((project) => {
                    const isCurrent = project.id === currentProjectId;
                    return (
                      <button
                        key={project.id}
                        type="button"
                        disabled={sketchUpSyncing || project.storageMissing}
                        onClick={() => {
                          setWorkspaceModal(null);
                          setWorkspaceSidebarOpen(false);
                          if (!isCurrent) void openProject(project.id, { updateUrl: true });
                        }}
                        title={project.name}
                        className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition ${
                          isCurrent && !workspaceModal
                            ? 'bg-[var(--desktop-active)] font-medium text-[var(--desktop-text)]'
                            : 'text-[var(--desktop-muted)] hover:bg-[var(--desktop-hover)] hover:text-[var(--desktop-text)] disabled:opacity-40'
                        }`}
                      >
                        <Folder size={14} className="shrink-0 opacity-70" />
                        <span className="truncate">{project.name}</span>
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-[var(--desktop-border)] pt-3">
              <button
                type="button"
                onClick={() => { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); setAgentOpen((open) => !open); }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-[var(--desktop-muted)] hover:bg-[var(--desktop-hover)] hover:text-[var(--desktop-text)]"
              >
                <Bot size={15} /> <span>3SI Agent</span>
              </button>
              <button
                type="button"
                aria-label="设置"
                onClick={() => { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); setDesktopSettingsSection('general'); }}
                className="icon-button-small"
              >
                <Settings size={16} />
              </button>
            </div>
          </aside>
        </>
      )}
      {desktop && workspaceModal && (
        <div
          role="dialog"
          aria-modal="true"
          className={`desktop-interface desktop-studio-shell fixed bottom-0 right-0 top-12 z-50 grid place-items-center bg-black/50 p-6 backdrop-blur-sm ${workspaceSidebarOpen ? 'left-64' : 'left-0'}`}
          onKeyDown={(e) => { if (e.key === 'Escape') { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); } }}
          onClick={(e) => { if (e.target === e.currentTarget) { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); } }}
        >
          <section className="flex h-[min(820px,calc(100vh-88px))] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--desktop-border)] bg-[var(--desktop-surface)] text-[var(--desktop-text)] shadow-2xl">
            <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--desktop-border)] bg-[var(--desktop-sidebar)] px-6">
              <strong className="text-sm font-semibold">{workspaceModal === 'community' ? '3SI 公社' : '本地资源库'}</strong>
              <button type="button" className="secondary-button !py-1.5" onClick={() => { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); }}>
                <X size={14} /> 返回项目
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {workspaceModal === 'community' ? (
                <CommunityView
                  skills={desktopSkills}
                  activeSkillId={activeSkillId}
                  onSelectActiveSkill={setActiveSkillId}
                  onRefreshSkills={loadDesktopSkills}
                  onSkillSaved={() => void loadDesktopSkills()}
                />
              ) : (
                <ResourceLibraryView />
              )}
            </div>
          </section>
        </div>
      )}
      {desktop && libraryPickerMode && (
        <LibraryPickerModal
          mode={libraryPickerMode}
          hasCurrentBackground={Boolean(backgroundUrl)}
          onSelectFile={async (file, description) => {
            if (libraryPickerMode === 'background') setBackgroundBlob(file);
            else await bindMaterialReferenceFile(file, description);
          }}
          onUploadFromDisk={() => {
            if (libraryPickerMode === 'background') imageInputRef.current?.click();
            else materialReferenceInputRef.current?.click();
          }}
          onClearBackground={() => setBackgroundBlob(null)}
          onClose={() => setLibraryPickerMode(null)}
        />
      )}
      {desktop && currentProjectId && (canvasOpened || activePage === 'output') && <DesktopCanvas
        key={currentProjectId} projectId={currentProjectId} name={currentProjectName || '未命名项目'}
        visible={activePage === 'output'} doc={webCanvasDocument} focusId={canvasFocus?.nodeId}
        preferences={desktopPreferences} extraProfiles={cloudProfiles} cloudTextModel={cloudAgentModels[0]?.name} status={saveStatus === 'failed' ? '保存失败' : saveStatus === 'saving' ? '保存中' : '本地已保存'}
        onChange={changeWebCanvas} onFocused={clearCanvasFocus} onSettings={setDesktopSettingsSection}
        onBack={() => setActivePage('config')} onSelect={setSelectedCanvasImageId}
        onSubmitting={setWebCanvasSubmitting} onUseStyleReference={useDesktopCanvasStyle}
        onToggleAgent={() => setAgentOpen((open) => !open)}
        onOpenCommunity={() => setWorkspaceModal('community')}
        onOpenLibrary={() => setWorkspaceModal('library')} />}
      {desktopSettings}
      {isBillingOpen && <BillingDialog data={billingData} isLoading={isBillingLoading} error={billingError} onClose={() => setIsBillingOpen(false)} />}
      {authDialogMessage && <AuthDialog message={authDialogMessage} onClose={() => setAuthDialogMessage('')} onAuthenticated={handleAuthenticated} />}

    </div>
  );
}
