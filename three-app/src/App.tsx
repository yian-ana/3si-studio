import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AgentPanel } from './components/AgentPanel';
import type { NativeTurn } from './lib/agentBatch';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { DesktopCanvas, mergeDesktopCanvas, type DesktopCanvasApi, type DesktopCanvasDocument } from './components/DesktopCanvas';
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
  BookOpen, Plug,
  Bot,
  Brush,
  Camera as CameraIcon,
  ChevronDown,
  ChevronLeft,
  CheckCircle2,
  Clapperboard,
  Download,
  Eraser,
  Eye,
  EyeOff,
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
import { ThreeViewport, type EditorView, type MirrorSurfaceSpec, type MotionVideoStyle, type ViewportDisplay, type ViewportHandle } from './components/ThreeViewport';
import { DccLiveWorkspace, DCC_KEEP_VIEWPORT_DIRECTIVE, DCC_KEEP_VIEWPORT_DIRECTIVE_EN, type VisibleLivePin } from './components/DccLiveWorkspace';
import { CameraMotionModal } from './components/CameraMotionModal';
import { CAMERA_MOTION_PRESETS, motionLabelWithDirection, sampleCameraMotionPose, type CameraMotionConfig } from './lib/cameraMotion';
import { McpTools } from './components/McpTools';
import { DesktopProjects, type HomeTab } from './components/DesktopProjects';
import { CommunityView } from './components/CommunityView';
import { ResourceLibraryView } from './components/ResourceLibraryView';
import { LibraryPickerModal } from './components/LibraryPickerModal';
import { TrialAccount, TrialAccountButton, type TrialStatus } from './components/TrialAccount';
import { EmbeddedObjectActions, useViewportEditor } from './components/ViewportTools';
import { emptyEdits } from './lib/viewportEdits';
import { MaxImport } from './components/MaxImport';
import { DesktopSettings, desktop, type DesktopPreferences, type SettingsSection } from './components/DesktopSettings';
import { LanguageToggleButton, isEnLocale, tGlobal, trGlobal, useI18n } from './lib/i18n';
import { blobAsDataUrl, downloadImageSource, getImageDimensions } from './lib/imageTools';
import { removeMaterialReferenceBackground } from './lib/materialBackgroundRemoval';
import { projectRepository } from './lib/projectRepository';
import { dedupeMaterialRegions, regionKey } from './lib/materialRegions';
import { CameraFramePreset, CameraState, CanvasEdge, CanvasNode, CanvasView, GeminiImageModel, GeminiImageSize, GeminiRenderMode, GenHistoryItem, MaterialBinding, MaterialCategory, MaterialRegion, MirrorTone, ProjectRecord, ProjectSummary, ProjectWorkspace, PromptPresetCatalog, PromptPresetOption, PromptSelections, RenderCamera, RenderInputImages, RenderProvider, SceneObject, StructureGuideOptions, StylePromptAnalysisDraft, StyleReference, Vector3Tuple, ViewportAnnotationMode, ViewportAnnotations, ViewportBrushStroke, ViewportTextAnnotation } from './types';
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
          ...(typeof stroke.hidden === 'boolean' ? { hidden: stroke.hidden } : {}),
          ...(typeof stroke.cameraId === 'string' && stroke.cameraId ? { cameraId: stroke.cameraId } : {}),
        }))
      : [],
    texts: Array.isArray(input.texts)
      ? input.texts
        .filter((text) => text && typeof text === 'object')
        .map((text) => ({
          id: typeof text.id === 'string' ? text.id : crypto.randomUUID(),
          text: typeof text.text === 'string' ? text.text : tGlobal('文字', 'Text'),
          x: Number.isFinite(text.x) ? Math.max(0, Math.min(1, Number(text.x))) : 0.5,
          y: Number.isFinite(text.y) ? Math.max(0, Math.min(1, Number(text.y))) : 0.5,
          ...(Number.isFinite(text.targetX) ? { targetX: Math.max(0, Math.min(1, Number(text.targetX))) } : {}),
          ...(Number.isFinite(text.targetY) ? { targetY: Math.max(0, Math.min(1, Number(text.targetY))) } : {}),
          color: typeof text.color === 'string' ? text.color : '#ff2d2d',
          fontSize: Number.isFinite(text.fontSize) ? Math.max(10, Math.min(96, Number(text.fontSize))) : 28,
          ...(typeof text.hidden === 'boolean' ? { hidden: text.hidden } : {}),
          ...(typeof text.cameraId === 'string' && text.cameraId ? { cameraId: text.cameraId } : {}),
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
    title: tGlobal('3D 效果图', '3D Render'), image, x: 80, y: 96 + rowIndex * 540 };
}

const DEFAULT_RENDER_PROMPT = '真实摄影作品，阴天漫射自然光，整体明亮通透，光比为1：1，材质真实，细节清晰，环境光从画面右侧进入，外景是自然景观';
const DEFAULT_RENDER_PROMPT_EN = 'Authentic architectural photography, soft overcast diffused daylight, bright and airy 1:1 lighting ratio, physically accurate materials, crisp detail, ambient daylight entering from the right, natural greenery outside';
function defaultRenderPromptForLocale() {
  return isEnLocale() ? DEFAULT_RENDER_PROMPT_EN : DEFAULT_RENDER_PROMPT;
}
function isDefaultRenderPrompt(value: string) {
  const trimmed = value.trim();
  return trimmed === DEFAULT_RENDER_PROMPT || trimmed === DEFAULT_RENDER_PROMPT_EN;
}

function createEmptyWorkspace(promptSelections = defaultPromptSelections): ProjectWorkspace {
  return {
    modelBlob: null,
    backgroundBlob: null,
    sceneObjects: [],
    cameras: [],
    selectedCameraId: null,
    viewedCameraId: null,
    prompt: promptSelections.generationMode === 'normal_render' ? defaultRenderPromptForLocale() : '',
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

const MIRROR_TONE_META: Record<MirrorTone, { zh: string; en: string; colors: [string, string, string]; promptZh: string; promptEn: string }> = {
  silver: {
    zh: '高清银镜',
    en: 'Clear Silver Mirror',
    colors: ['#eef2f6', '#ffffff', '#cfd8e3'],
    promptZh: '真实物理高清银镜，高反射率无偏色，严格保留构图参考图镜面内的真实透视倒影与空间结构，细腻精致镜框倒角，禁止画成挂画或实墙。',
    promptEn: 'True optical clear silver mirror with crisp reflections; strictly preserve the reflected perspective and room geometry shown in the 3D reference image, never turning it into artwork or a solid wall.',
  },
  grey: {
    zh: '灰镜',
    en: 'Smoked Grey Mirror',
    colors: ['#6d7682', '#9aa4b2', '#4c545e'],
    promptZh: '真实物理灰镜（微暗中性灰调建筑装饰镜），严格保留构图参考图镜面内的真实透视倒影与空间结构，细腻镜面光泽，禁止画成挂画或实墙。',
    promptEn: 'Architectural smoked grey tinted mirror; strictly preserve the reflected perspective and room geometry shown in the 3D reference image with subtle neutral grey tint.',
  },
  bronze: {
    zh: '茶镜',
    en: 'Bronze Mirror',
    colors: ['#8c725a', '#c4aa90', '#634f3d'],
    promptZh: '真实物理茶镜（暖棕茶色调建筑装饰镜），严格保留构图参考图镜面内的真实透视倒影与空间结构，温润金属感反射，禁止画成挂画或实墙。',
    promptEn: 'Architectural warm bronze tinted mirror; strictly preserve the reflected perspective and room geometry shown in the 3D reference image with warm bronze tint.',
  },
  antique: {
    zh: '微做旧镜',
    en: 'Antique Mirror',
    colors: ['#9e9788', '#d2ccc0', '#7a7467'],
    promptZh: '真实物理微做旧镜（柔和复古微氧化质感平面镜），严格保留构图参考图镜面内的真实透视倒影与空间结构，边缘轻微做旧斑驳，禁止画成挂画或实墙。',
    promptEn: 'Subtle antique architectural mirror with soft aged patina; strictly preserve the reflected perspective and room geometry shown in the 3D reference image.',
  },
};

function createMirrorSwatch(tone: MirrorTone): string {
  const meta = MIRROR_TONE_META[tone] ?? MIRROR_TONE_META.silver;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 64, 64);
    grad.addColorStop(0, meta.colors[0]);
    grad.addColorStop(0.45, meta.colors[1]);
    grad.addColorStop(0.55, meta.colors[0]);
    grad.addColorStop(1, meta.colors[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(10, 54);
    ctx.lineTo(54, 10);
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}

function materialCategoryLabel(category: MaterialCategory) {
  if (category === 'hard') return tGlobal('硬装', 'Arch');
  if (category === 'soft') return tGlobal('软装', 'Decor');
  return tGlobal('灯光', 'Lighting');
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
    reader.onerror = () => reject(new Error(tGlobal('无法读取风格参考图。', 'Failed to read style reference image.')));
    reader.readAsDataURL(file);
  });
}

async function optimizeModelFile(file: File, signal?: AbortSignal) {
  if (!file.name.toLowerCase().endsWith('.glb')) throw new Error(tGlobal('请选择单文件 .glb 模型。', 'Please select a single-file .glb 3D model.'));
  const response = await fetch('/api/3d/models/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'model/gltf-binary' },
    body: file,
    signal,
  });
  if (!response.ok) throw new Error(await readApiErrorMessage(response, tGlobal('模型优化失败，请检查 GLB 文件。', 'Model optimization failed. Please check the GLB file.')));
  const blob = await response.blob();
  if (!blob.size) throw new Error(tGlobal('模型优化失败：后端返回了空文件。', 'Model optimization failed: empty response from backend.'));
  const model = new File([blob], file.name.replace(/\.glb$/i, '.optimized.glb'), { type: 'model/gltf-binary' });
  const originalSize = Number(response.headers.get('X-Original-Size') || file.size);
  const optimizedSize = Number(response.headers.get('X-Optimized-Size') || model.size);
  return {
    model,
    summary: tGlobal(
      `模型已优化：${formatFileSize(originalSize)} -> ${formatFileSize(optimizedSize)}`,
      `Model optimized: ${formatFileSize(originalSize)} → ${formatFileSize(optimizedSize)}`,
    ),
  };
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
  const invalid = tGlobal(
    `无法读取参考图 ${file.name}。请选择有效的 PNG、JPG 或 WebP 文件。`,
    `Cannot decode ${file.name}. Please choose a valid PNG, JPG, or WebP image.`,
  );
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
  const { tr } = useI18n();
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
        title={selectedOption ? tr(selectedOption.label) : undefined}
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
        <span className="min-w-0 flex-1 truncate text-left">{selectedOption ? tr(selectedOption.label) : ''}</span>
        <ChevronDown size={13} className="shrink-0" />
      </button>
      {isOpen && !disabled && (
        <div className={`select-control-menu ${openAbove ? 'select-control-menu-above' : ''}`}
          id={listboxIdRef.current} aria-label={ariaLabel} role="listbox" tabIndex={-1}>
          {options.map((option, index) => {
            const displayLabel = tr(option.label);
            return (
            <button
              key={option.value}
              type="button"
              role="option"
              id={`${listboxIdRef.current}-${index}`}
              disabled={option.disabled}
              tabIndex={ariaLabel ? -1 : undefined}
              aria-selected={option.value === value}
              title={openAbove ? displayLabel : undefined}
              className={`select-control-option${option.value === value ? ' selected' : ''}${index === highlightedIndex ? ' highlighted' : ''}`}
              onMouseEnter={() => { if (!option.disabled) setHighlightedIndex(index); }}
              onClick={() => commitOption(option)}
            >
              <span>{displayLabel}</span>
            </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ? trGlobal(data.error) : tGlobal('请求失败，请检查后端状态。', 'Request failed. Please check backend status.'));
  return data;
}

async function readApiErrorMessage(response: Response, fallback: string) {
  try {
    const contentType = response.headers.get('Content-Type') ?? '';
    if (contentType.includes('application/json')) {
      const data = await response.json();
      return data.error ? trGlobal(data.error) : fallback;
    }
    const text = await response.text();
    return text ? trGlobal(text) : fallback;
  } catch {
    return fallback;
  }
}

function promptFromStyleAnalysisDraft(draft: StylePromptAnalysisDraft): string {
  const block = draft.insertable_prompt_block;
  const legacy = draft.reference_analysis;
  const dot = isEnLocale() ? '.' : '。';
  return [
    [tGlobal('风格', 'Style'), draft.version === 'v4_style_only' ? block?.style_reference_prompt : legacy?.overall_style_direction],
    [tGlobal('氛围', 'Atmosphere'), block?.atmosphere_prompt ?? legacy?.spatial_atmosphere],
    [tGlobal('光影比', 'Lighting Ratio'), block?.light_shadow_ratio_prompt ?? legacy?.light_shadow_ratio],
  ].flatMap(([label, text]) => {
    if (typeof text !== 'string' || !text.trim()) return [];
    return [label + '\n' + text.trim().replace(/[。.]+$/u, '') + dot];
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
  const { t, tr } = useI18n();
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
      setError(saveError instanceof Error ? saveError.message : t('设置保存失败。', 'Failed to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
      <form onSubmit={handleSave} className="w-full max-w-2xl overflow-hidden workbench-float rounded-lg border shadow-2xl">
        <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">{t('API 设置', 'API Settings')}</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">{t('仅保留 Gemini 图像接口与 GPT 图像接口。', 'Configure Gemini Image API and GPT Image API.')}</p>
          </div>
          <button type="button" onClick={onClose} className="icon-button-small" title={t('关闭', 'Close')}><X size={17} /></button>
        </div>

        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <section className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
              <h3 className="mb-3 text-xs font-semibold text-zinc-200">Gemini API</h3>
              <div className="space-y-3">
                <label className="field-label"><span>Base URL</span><input value={geminiBaseUrl} onChange={(event) => setGeminiBaseUrl(event.target.value)} className="field-control" required /></label>
                <label className="field-label"><span>API Key</span><input type="password" value={geminiApiKey} onChange={(event) => setGeminiApiKey(event.target.value)} className="field-control" placeholder={geminiStatus?.keyConfigured ? t('留空保留已有 Key', 'Leave blank to keep existing key') : t('输入 API Key', 'Enter API Key')} /></label>
              </div>
            </section>
            <section className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
              <h3 className="mb-3 text-xs font-semibold text-zinc-200">{t('GPT 图像 API', 'GPT Image API')}</h3>
              <div className="space-y-3">
                <label className="field-label"><span>Base URL</span><input value={gptBaseUrl} onChange={(event) => setGptBaseUrl(event.target.value)} className="field-control" placeholder="OpenAI-compatible Images Base URL" /></label>
                <label className="field-label"><span>API Key</span><input type="password" value={gptApiKey} onChange={(event) => setGptApiKey(event.target.value)} className="field-control" placeholder={gptStatus?.keyConfigured ? t('留空保留已有 Key', 'Leave blank to keep existing key') : t('输入 API Key', 'Enter API Key')} /></label>
                <label className="field-label"><span>{t('固定模型', 'Model')}</span><div className="field-control flex items-center text-zinc-300">{DEFAULT_GPT_IMAGE_MODEL}</div></label>
              </div>
            </section>
          </div>
          <div className="rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3 text-xs leading-relaxed text-zinc-400">
            <div>Gemini: {geminiStatus?.keyConfigured ? t('已配置', 'Configured') : t('未配置', 'Not configured')} · {geminiStatus?.protocolLabel ?? t('Gemini 原生', 'Native Gemini')}</div>
            <div>{t('GPT 图像', 'GPT Image')}: {gptStatus?.keyConfigured ? t('已配置', 'Configured') : t('未配置', 'Not configured')} · {DEFAULT_GPT_IMAGE_MODEL}</div>
          </div>

          {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-300">{tr(error)}</div>}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-4">
          <button type="button" onClick={onClose} className="secondary-button">{t('取消', 'Cancel')}</button>
          <button type="submit" disabled={saving} className="primary-button">
            {saving && <Loader2 size={15} className="animate-spin" />}
            {t('保存设置', 'Save Settings')}
          </button>
        </div>
      </form>
    </div>
  );
}

function billingTypeLabel(entry: BillingEntry) {
  if (entry.type === 'manual') return entry.amountPoints >= 0 ? tGlobal('充值', 'Top-Up') : tGlobal('管理员扣除', 'Admin Debit');
  if (entry.type === 'usage_debit') return tGlobal('AI 扣费', 'AI Usage');
  if (entry.type === 'usage_refund') return tGlobal('失败退款', 'Refund');
  return entry.type || tGlobal('流水', 'Entry');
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
  const { t, tr } = useI18n();
  const entries = data?.entries ?? [];
  const rechargeOrders = entries.filter((entry) => entry.type === 'manual' && entry.amountPoints > 0);
  const renderEntry = (entry: BillingEntry) => {
    const amountText = `${entry.amountPoints >= 0 ? '+' : ''}${entry.amountPoints}`;
    return (
      <article key={entry.id} className="flex items-start justify-between gap-4 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-100">{billingTypeLabel(entry)}</div>
          <div className="mt-1 text-[11px] text-zinc-500">{new Date(entry.createdAt).toLocaleString()}</div>
          <div className="mt-1 truncate text-[11px] text-zinc-400">{entry.description || t('无说明', 'No description')}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-sm font-bold ${entry.amountPoints >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{amountText}</div>
          <div className="mt-1 text-[11px] text-zinc-500">{t(`余额 ${entry.balanceAfterPoints}`, `Bal ${entry.balanceAfterPoints}`)}</div>
        </div>
      </article>
    );
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      <div className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div>
            <div className="text-xs font-semibold text-zinc-500">{t('当前积分', 'Current Credits')}</div>
            <div className="mt-1 text-3xl font-bold text-emerald-200">{data?.user.balancePoints ?? 0}</div>
          </div>
          <button type="button" onClick={onClose} className="icon-button-small" title={t('关闭', 'Close')}><X size={17} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-auto p-5">
          {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-300">{tr(error)}</div>}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">{t('积分明细', 'Credit History')}</h2>
            {isLoading ? <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">{t('正在读取积分明细...', 'Loading credit history…')}</div> : entries.length ? entries.slice(0, 80).map(renderEntry) : <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">{t('暂无积分明细', 'No credit history yet')}</div>}
          </section>
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">{t('充值订单', 'Top-Up Orders')}</h2>
            {isLoading ? <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">{t('正在读取充值订单...', 'Loading top-up orders…')}</div> : rechargeOrders.length ? rechargeOrders.slice(0, 40).map(renderEntry) : <div className="rounded-md border border-dashed border-white/10 p-6 text-center text-xs text-zinc-500">{t('暂无充值订单', 'No top-up orders yet')}</div>}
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
  const { t } = useI18n();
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
        setFeedback(t('注册成功，请等待管理员启用并充值。', 'Registered successfully. Please wait for account activation.'));
        setMode('login');
        return;
      }
      onAuthenticated(data.user);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : t('请求失败', 'Request failed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose}>
      <section className="grid w-full max-w-2xl grid-cols-[0.9fr_1fr] overflow-hidden workbench-float rounded-xl border shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="auth-hero-panel flex min-h-[320px] flex-col justify-end p-7">
          <strong className="text-2xl font-bold text-zinc-100">{t('登录', 'Sign In')}</strong>
          <span className="mt-3 text-sm leading-6 text-zinc-400">{t('查看 3D 项目、保存模型资产并调用 AI 渲染服务。', 'Access 3D projects, store scene assets, and invoke AI rendering services.')}</span>
        </div>
        <form className="relative grid content-center gap-4 p-7" onSubmit={submit}>
          <button type="button" className="icon-button-small absolute right-4 top-4" onClick={onClose} aria-label={t('关闭登录', 'Close Sign-In')}><X size={16} /></button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`secondary-button h-9 ${mode === 'login' ? 'border-emerald-300/50 bg-emerald-400/15 text-emerald-100' : ''}`} onClick={() => { setMode('login'); setFeedback(''); }}>{t('登录', 'Sign In')}</button>
            <button type="button" className={`secondary-button h-9 ${mode === 'register' ? 'border-emerald-300/50 bg-emerald-400/15 text-emerald-100' : ''}`} onClick={() => { setMode('register'); setFeedback(''); }}>{t('注册', 'Register')}</button>
          </div>
          <label className="field-label">
            <span>{t('用户名', 'Username')}</span>
            <input className="field-control" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoFocus required />
          </label>
          <label className="field-label">
            <span>{t('密码', 'Password')}</span>
            <input className="field-control" value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" required />
          </label>
          <button type="submit" className="primary-button" disabled={isSubmitting}>{mode === 'login' ? t('登录', 'Sign In') : t('注册', 'Register')}</button>
          <div className={`min-h-5 text-xs leading-5 ${feedback.includes('成功') || feedback.toLowerCase().includes('successfully') ? 'text-emerald-300' : 'text-red-300'}`}>{feedback}</div>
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
  const { locale, isEn, t, tr } = useI18n();
  const [modelBlob, setModelBlob] = useState<Blob | null>(null);
  const [backgroundBlob, setBackgroundBlob] = useState<Blob | null>(null);
  const [modelUrl, setModelUrl] = useState<string | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [sceneObjects, setSceneObjects] = useState<SceneObject[]>([]);
  const [cameras, setCameras] = useState<RenderCamera[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [focalLengthDraft, setFocalLengthDraft] = useState<string | null>(null);
  const [nearClipDraft, setNearClipDraft] = useState<string | null>(null);
  useEffect(() => {
    setFocalLengthDraft(null);
    setNearClipDraft(null);
  }, [selectedCameraId]);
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
  const [prompt, setPrompt] = useState(() => defaultRenderPromptForLocale());
  const [promptMode, setPromptMode] = useState<RenderPromptMode>('auto');
  const promptRef = useRef(prompt);
  promptRef.current = prompt;
  useEffect(() => {
    setPrompt((current) => (isDefaultRenderPrompt(current) ? (isEn ? DEFAULT_RENDER_PROMPT_EN : DEFAULT_RENDER_PROMPT) : current));
  }, [isEn]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCapturingRender, setIsCapturingRender] = useState(false);
  const [maxInputFile,setMaxInputFile]=useState<File|null>(null);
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
  const [workspaceModal, setWorkspaceModal] = useState<'community' | 'library' | 'mcp' | null>(null);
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
  const canvasApiRef = useRef<DesktopCanvasApi | null>(null);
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
        error: failure instanceof Error ? failure.message : tGlobal('无法验证 3SI 账号状态，请检查网络后重试。', 'Unable to verify 3SI account status. Check your network and try again.'),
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
  const dccLiveFrameRef = useRef<DccLiveFrame | null>(null);
  dccLiveFrameRef.current = dccLiveFrame;
  const dccAutoProjectBusyRef = useRef(false);
  const dccProjectsRef = useRef<ProjectSummary[]>([]);
  const dccOpenProjectRef = useRef<((id: string, opts?: { updateUrl?: boolean }) => Promise<void>) | null>(null);
  const dccCreateProjectRef = useRef<((name: string, opts?: { openAfterCreate?: boolean }) => Promise<string | null | undefined>) | null>(null);
  const [dccLiveActive, setDccLiveActive] = useState(false);
  const [dccGuideLoading, setDccGuideLoading] = useState(false);
  const [dccKeepViewportPrompt, setDccKeepViewportPrompt] = useState(true);
  const [dccAspectRatio, setDccAspectRatio] = useState<LiveAspectPreset>('auto');
  const [dccCameraChangedNotice, setDccCameraChangedNotice] = useState(false);
  const [replacingBindingId, setReplacingBindingId] = useState<string | null>(null);
  const [hoveredBindingId, setHoveredBindingId] = useState<string | null>(null);
  const [materialDropTargetId, setMaterialDropTargetId] = useState<string | null>(null);
  const copiedMaterialImageRef = useRef<string | null>(null);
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
      ? t('这个模型没有可显示的 SketchUp 边线。', 'This model has no SketchUp edges to display.')
      : t('这个项目还没有边线。回到项目库，重新拖入原来的 SKP 一次即可补齐。', 'No edges generated yet. Re-import the original .skp from Project Home once to generate clean edges.'));
  }, [sketchUpLink?.hasModelEdges, t]);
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
  const activeRenderChoice = projectRenderChoice;
  const activeRenderOption = configuredRenderOptions.find(item => choiceKey(item.choice) === choiceKey(activeRenderChoice));
  const activeRenderResolutions = (activeRenderOption?.capabilities?.resolutions?.filter(
    (r): r is GeminiImageSize => r === '1K' || r === '2K' || r === '4K' || r === '8K',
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
  const currentProjectIdRef = useRef<string | null>(null);
  currentProjectIdRef.current = currentProjectId;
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
    ? t('积分读取失败', 'Failed to load credits')
    : renderCostPoints === null
      ? t('读取积分...', 'Loading credits…')
      : renderBalanceInsufficient
        ? t(`余额不足，需 ${renderCostPoints} 积分`, `Insufficient balance (${renderCostPoints} pts required)`)
        : t(`需 ${renderCostPoints} 积分`, `${renderCostPoints} pts per render`);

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
  const isAnnotationForActiveCamera = useCallback(
    (item: { cameraId?: string }) => !item.cameraId || !viewedCameraId || item.cameraId === viewedCameraId,
    [viewedCameraId],
  );
  const liveImage = !!(dccLiveActive && dccLiveFrame);
  const toolsDisabled = projectScreen !== 'workspace' || activePage !== 'config' || !!(isCapturingRender || agentBusy ||
    isOptimizingModel || sketchUpSyncing || maxInputFile || workspaceModal || desktopSettingsSection ||
    isHistoryDialogOpen || isPromptDialogOpen || guidePreview || previewImage || cameraMotionOpen || cameraPlacement);
  const viewEditor = useViewportEditor(liveImage ? 'live' : viewedCameraId ? 'camera:'+viewedCameraId : 'free',
    !toolsDisabled && !liveImage && !isMaterialBindingMode && annotationMode === 'none', !liveImage);
  const viewEditorCancel = viewEditor.cancel;
  useEffect(() => { viewEditorCancel(); }, [editorView, viewEditorCancel]);
  const {data:viewportEdits,reset:resetViewportEdits,visibility} = viewEditor;
  const objectChanges = !!(viewEditor.hidden.length || viewportEdits.removed.length || Object.keys(viewportEdits.offsets).length);
  const stopDrawing = () => {
    setAnnotationMode('none');
    setIsMaterialBindingMode(false);
  };
  useEffect(() => {
    if (visibility.brushHidden && (annotationMode === 'brush' || annotationMode === 'eraser')) setAnnotationMode('none');
    if (visibility.notesHidden) {
      if (annotationMode === 'text') setAnnotationMode('none');
      if (isMaterialBindingMode) setIsMaterialBindingMode(false);
    }
  }, [visibility, annotationMode, isMaterialBindingMode]);
  const activeMaterialBindings = useMemo(
    () => {
      const excluded = [...viewportEdits.removed, ...viewEditor.hidden];
      return materialBindings.filter(binding => !binding.hidden && isAnnotationForActiveCamera(binding)
        && !(visibility.notesHidden && binding.regions.some(region=>region.meshPath.startsWith('dcc-pin:')))
        && !(excluded.length && binding.regions.length && binding.regions.every(region=>excluded.some(
          path=>region.meshPath===path || region.meshPath.startsWith(path+'/')))));
    },
    [isAnnotationForActiveCamera, materialBindings, viewportEdits, visibility],
  );
  const currentCameraAnnotations = useMemo<ViewportAnnotations>(() => ({
    strokes: viewportAnnotations.strokes.filter(isAnnotationForActiveCamera),
    texts: viewportAnnotations.texts.filter(isAnnotationForActiveCamera),
  }), [isAnnotationForActiveCamera, viewportAnnotations]);
  const activeViewportAnnotations = useMemo<ViewportAnnotations>(() => ({
    strokes: visibility.brushHidden ? [] : currentCameraAnnotations.strokes.filter((s) => !s.hidden),
    texts: visibility.notesHidden ? [] : currentCameraAnnotations.texts.filter((item) => !item.hidden),
  }), [currentCameraAnnotations,visibility]);
  const handleViewportAnnotationsChange = useCallback<React.Dispatch<React.SetStateAction<ViewportAnnotations>>>((nextOrUpdater) => {
    setViewportAnnotations((prev) => {
      const keepStroke = (s: { cameraId?: string; hidden?: boolean }) => Boolean(visibility.brushHidden || s.hidden) || !isAnnotationForActiveCamera(s);
      const keepText = (item: { cameraId?: string; hidden?: boolean }) => Boolean(visibility.notesHidden || item.hidden) || !isAnnotationForActiveCamera(item);
      const prevActive: ViewportAnnotations = {
        strokes: prev.strokes.filter((s) => !keepStroke(s)),
        texts: prev.texts.filter((item) => !keepText(item)),
      };
      const nextActive = typeof nextOrUpdater === 'function' ? nextOrUpdater(prevActive) : nextOrUpdater;
      return {
        strokes: [
          ...prev.strokes.filter(keepStroke),
          ...nextActive.strokes.map((s) => ({ ...s, cameraId: s.cameraId ?? (viewedCameraId || undefined) })),
        ],
        texts: [
          ...prev.texts.filter(keepText),
          ...nextActive.texts.map((item) => ({ ...item, cameraId: item.cameraId ?? (viewedCameraId || undefined) })),
        ],
      };
    });
  }, [isAnnotationForActiveCamera, viewedCameraId,visibility]);
  const visibleMaterialBindings = useMemo(
    () => materialBindings.filter((binding) => binding.category === activeMaterialCategory && isAnnotationForActiveCamera(binding)),
    [activeMaterialCategory, isAnnotationForActiveCamera, materialBindings],
  );
  const imageHistory = useMemo(() => history.filter((item) => Boolean(item.generatedImage)), [history]);
  const latestImageHistoryItem = imageHistory[0] ?? null;
  const regionDialogBinding = useMemo(
    () => materialBindings.find((binding) => binding.id === regionDialogBindingId) ?? null,
    [materialBindings, regionDialogBindingId],
  );
  const highlightedBinding = visibleMaterialBindings.find((binding) => binding.id === highlightedBindingId && !binding.hidden);
  const mirrorSurfaces = useMemo<MirrorSurfaceSpec[]>(() => (
    activeMaterialBindings
      .filter((binding) => Boolean(binding.mirrorTone) && !binding.regions.some((r) => r.meshPath.startsWith('dcc-pin:')))
      .map((binding) => ({ regions: binding.regions, tone: binding.mirrorTone! }))
  ), [activeMaterialBindings]);
  const pinNumberByBindingId = useMemo(() => {
    const map = new Map<string, number>();
    let seq = 0;
    for (const binding of activeMaterialBindings) {
      if (binding.regions.some((r) => r.meshPath.startsWith('dcc-pin:'))) {
        seq += 1;
        map.set(binding.id, seq);
      }
    }
    return map;
  }, [activeMaterialBindings]);
  const visibleLivePins = useMemo<VisibleLivePin[]>(() => {
    if (visibility.notesHidden) return [];
    const pins: VisibleLivePin[] = [];
    let maxPin = 0;
    for (const binding of activeMaterialBindings) {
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
          objectName: typeof binding.objectName === 'string'
            ? binding.objectName
            : binding.instruction
                .replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i, '')
                .split(/\r?\n/)[0],
          instruction: binding.instruction,
          hasReference: Boolean(binding.referenceImage),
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
  }, [highlightedBindingId, hoveredBindingId, activeMaterialBindings, visibility.notesHidden, pinNumberByBindingId, selectedMaterialRegions]);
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

  const openAuthDialog = useCallback((message = tGlobal('登录后才能继续操作', 'Please sign in to continue')) => {
    setAuthDialogMessage(message);
  }, []);

  const requireAuth = useCallback((message = tGlobal('登录后才能继续操作', 'Please sign in to continue')) => {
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
    setError(t('GPT 图像渲染仅支持 16:9、1:1、9:16，已切换为 16:9。', 'GPT Image rendering supports 16:9, 1:1, and 9:16 only — switched to 16:9.'));
  }, [cameras, useLegacyGptFrame, selectedCameraId, viewedCameraId, t]);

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
      if (projectScreen !== 'workspace' || activePage !== 'config' || annotationMode !== 'none' || isCapturingRender
        || isHistoryDialogOpen || isPromptDialogOpen || guidePreview || previewImage) return;
      const onDisplayMenu = event.target instanceof HTMLSelectElement &&
        (event.target.getAttribute('aria-label') === '视口显示模式' || event.target.getAttribute('aria-label') === 'Viewport Display Mode');
      if (event.code === 'F4' && sketchUpLink?.nativeAssetId && (!isEditableTarget(event.target) || onDisplayMenu)) {
        event.preventDefault();
        if (objectChanges) setSketchUpNotice(tGlobal('编辑物体后暂停叠加原始边线。','Original edges are paused while objects are edited.'));
        else if (!modelEdgesUrl) showMissingModelEdges();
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
  }, [activePage, annotationMode, cameraPlacement, cameras, objectChanges, changeEditorView, displayMode, guidePreview, isCapturingRender,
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

  useEffect(() => desktop?.onAntigravityStatus?.(status => {
    setDesktopPreferences(current => current ? { ...current, antigravity: { ...current.antigravity, ...status } } : current);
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
      setProjectError(loadError instanceof Error ? trGlobal(loadError.message) : tGlobal('无法读取本地项目。', 'Unable to load local projects.'));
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
      setProjectError(desktop ? t('无法连接本地项目服务，请重新打开软件。', 'Unable to connect to local project service. Please restart 3SI Studio.') : null);
      setIsProjectsLoading(false);
    }
  }, [authUser, isAuthChecked, isTrialLocked, loadProjects, t]);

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
    viewportEdits,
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
    viewportEdits,
  ]);

  const applyWorkspace = useCallback((workspace: ProjectWorkspace, reopening = false) => {
    const restoredCameras = workspace.cameras.map(normalizeRenderCamera);
    const resumeId = [workspace.viewedCameraId, workspace.lastViewedCameraId, workspace.selectedCameraId]
      .find(id => restoredCameras.some(camera => camera.id === id)) ?? restoredCameras[0]?.id ?? null;
    setModelOptimizationSummary(null);
    resetViewportEdits(workspace.viewportEdits);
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
    const restoreFreeView = workspace.viewportEdits?.views?.free && !workspace.viewedCameraId;
    setViewedCameraId(reopening && !restoreFreeView ? resumeId : workspace.viewedCameraId);
    setLastViewedCameraId(reopening ? resumeId : workspace.lastViewedCameraId ?? workspace.viewedCameraId);
    const loadedMode = workspace.promptSelections?.generationMode ?? defaultPromptSelections.generationMode;
    setPrompt(workspace.prompt?.trim() ? workspace.prompt : (loadedMode === 'normal_render' ? DEFAULT_RENDER_PROMPT : ''));
    setPromptMode(workspace.promptMode === 'manual' ? 'manual' : 'auto');
    setAgentEntries(workspace.agentEntries ?? []);
    setAgentOpen(false);
    setRenderModelChoice(renderModels.find(({ value }) => value === workspace.renderModel)?.value ?? null);
    setRenderServiceChoice(workspace.renderChoice ?? null);
    setAgentProvider(workspace.agentProvider ?? null);
    setFinalImageSize(workspace.finalImageSize === '1K' || workspace.finalImageSize === '4K' || workspace.finalImageSize === '8K' ? workspace.finalImageSize : DEFAULT_FINAL_IMAGE_SIZE);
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
        ? { ...node.workflowResult, status: 'failed' as const, error: tGlobal('上次任务中断，可重新生成。', 'Previous task interrupted — click Retry to regenerate.') } : node.workflowResult,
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
  }, [promptPresetCatalog, resetViewportEdits]);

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
        setError(saveError instanceof Error
          ? tGlobal(`项目保存失败：${saveError.message}`, `Failed to save project: ${saveError.message}`)
          : tGlobal('项目保存失败。', 'Failed to save project.'));
        return false;
      }
    };
    if (!desktop) return save();
    const result = desktopSaveQueue.current.then(save, save);
    desktopSaveQueue.current = result;
    return result;
  }, [collectWorkspace, updateProjectSummary]);

  const flushDesktopProject = useCallback(async () => {
    if (maxInputFile || motionRecording || sketchUpPending.current || agentPending.current || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current || webCanvasSubmissions.current > 0 || isOptimizingModel) {
      const busyMessage = tGlobal('请等待当前任务完成后再离开项目。', 'Please wait for the active task to finish before leaving the project.');
      setError(busyMessage);
      if (desktop) setSketchUpNotice(busyMessage);
      return false;
    }
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    const saved = await saveCurrentProject();
    if (!saved && desktop) setSketchUpNotice(tGlobal('项目保存失败，请检查磁盘空间或保存目录后再关闭。', 'Project save failed. Please check disk space and your save folder before closing.'));
    return saved;
  }, [maxInputFile, motionRecording, isOptimizingModel, saveCurrentProject]);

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

  const requestMaxImport = (file: File) => {
    if (!desktop?.maxConvert || maxInputFile) return;
    if (isOptimizingModel || sketchUpSyncing || agentBusy || sketchUpPending.current || agentPending.current ||
        desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current) {
      setSketchUpNotice(t('请等待当前任务完成后再导入 MAX。','Finish the current task before importing MAX.'));
      return;
    }
    if (!requireAuth(t('请先登录再导入模型','Sign in to import a model'))) return;
    setMaxInputFile(file);
  };
  const isCurrentWorkspaceSceneEmpty = isWorkspaceReadyRef.current
    && Boolean(activeProjectRef.current)
    && !modelBlob
    && !sketchUpLink?.nativeAssetId
    && sceneObjects.length === 0
    && !backgroundBlob
    && cameras.length === 0
    && materialBindings.length === 0
    && viewportAnnotations.strokes.length === 0
    && viewportAnnotations.texts.length === 0
    && canvasNodes.length === 0
    && !(webCanvas?.workflow?.nodes?.length);

  const saveMaxModel = async (id: string) => {
    if (!desktop?.maxSave) throw Error(t('请重新打开桌面端。','Reopen the desktop app.'));
    if (isWorkspaceReadyRef.current && !await saveCurrentProject()) throw Error(t('请先保存当前项目。','Save the current project first.'));
    const active = activeProjectRef.current;
    const reuseEmptyActive = isCurrentWorkspaceSceneEmpty && active
      ? { id: active.id, name: active.name, createdAt: active.createdAt }
      : undefined;
    const baseWorkspace = reuseEmptyActive
      ? {
          ...collectWorkspace(),
          modelBlob: null,
          sketchUpLink: undefined,
          sceneObjects: [],
          cameras: [],
          selectedCameraId: null,
          viewedCameraId: null,
          materialBindings: [],
          viewportAnnotations: emptyViewportAnnotations(),
          viewportEdits: emptyEdits(),
        }
      : createEmptyWorkspace(promptPresetCatalog?.defaults ?? defaultPromptSelections);
    const summary = await desktop.maxSave(id, baseWorkspace, reuseEmptyActive);
    updateProjectSummary(summary);
    await openProject(summary.id,{updateUrl:true,skipSave:true});
    if (!isWorkspaceReadyRef.current || activeProjectRef.current?.id !== summary.id) {
      setProjectError(t('已保存到项目库，请从项目库打开。','Saved to Projects. Open it from the library.'));
    }
  };

  const importLibraryGlb = async (file: File, projectParentToken?: string) => {
    if (!requireAuth(t('请先登录再导入模型', 'Sign in to import a model'))) return;
    if (!/\.glb$/i.test(file.name)) {
      setSketchUpNotice(t('请选择 .glb 模型文件。', 'Please select a .glb model file.'));
      return;
    }
    setSketchUpSyncing(true);
    setSketchUpNotice(t(`读取并优化模型 · ${file.name}…`, `Reading & optimizing · ${file.name}…`));
    try {
      const { model, summary } = await optimizeModelFile(file);
      const now = new Date().toISOString();
      const projectName = file.name.replace(/\.glb$/i, '').trim() || t('导入的模型', 'Imported Model');
      const workspace = createEmptyWorkspace(promptPresetCatalog?.defaults ?? defaultPromptSelections);
      workspace.modelBlob = model;
      const project: ProjectRecord = {
        id: crypto.randomUUID(),
        name: projectName,
        createdAt: now,
        updatedAt: now,
        workspace,
      };
      const savedSummary = await projectRepository.saveProject(project, projectParentToken);
      updateProjectSummary(savedSummary);
      await openProject(savedSummary.id, { updateUrl: true, skipSave: true });
      setModelOptimizationSummary(summary);
      setSketchUpNotice(t(`已导入并保存为项目「${savedSummary.name}」。`, `Imported and saved as project "${savedSummary.name}".`));
    } finally {
      setSketchUpSyncing(false);
    }
  };

  const importModelFileToWorkspace = async (file: File) => {
    if (isOptimizingModel || sketchUpSyncing || Boolean(maxInputFile) || isCapturingRender) return;
    if (desktop && /\.max$/i.test(file.name)) {
      requestMaxImport(file);
      return;
    }
    if (desktop && /\.skp$/i.test(file.name)) {
      await importLibrarySkp(file);
      return;
    }
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setError(desktop
        ? t('请选择 .max、.skp 或 .glb 三维模型文件。', 'Please select a .max, .skp or .glb model.')
        : t('请选择单文件 .glb 模型。', 'Please select a single-file .glb 3D model.'));
      return;
    }
    const hasExistingSceneWork = Boolean(
      modelBlob
      || sketchUpLink?.nativeAssetId
      || sceneObjects.length > 0
      || cameras.length > 0
      || materialBindings.length > 0
      || viewportAnnotations.strokes.length > 0
      || viewportAnnotations.texts.length > 0
      || objectChanges,
    );
    if (hasExistingSceneWork) {
      const ok = window.confirm(t(
        '替换当前项目的三维模型将清空现有的相机、材质绑定、标注和视口物体编辑。确定替换当前模型吗？',
        'Replacing the 3D model in this project will clear existing cameras, material bindings, annotations, and viewport object edits. Replace current model?',
      ));
      if (!ok) return;
    }
    setError(null);
    setModelOptimizationSummary(null);
    setIsOptimizingModel(true);
    try {
      const { model, summary } = await optimizeModelFile(file);
      const active = activeProjectRef.current;
      const canPersistImmediately = Boolean(active && isWorkspaceReadyRef.current);

      if (canPersistImmediately && active) {
        if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
        const nextWorkspace: ProjectWorkspace = {
          ...collectWorkspace(),
          modelBlob: model,
          sketchUpLink: undefined,
          sceneObjects: [],
          cameras: [],
          selectedCameraId: null,
          viewedCameraId: null,
          materialBindings: [],
          viewportAnnotations: emptyViewportAnnotations(),
          viewportEdits: emptyEdits(),
          stylePromptAnalysisDraft: null,
        };
        let saveErr: unknown = null;
        const persistImportedGlb = async () => {
          setSaveStatus('saving');
          const updatedAt = new Date().toISOString();
          try {
            const savedSummary = await projectRepository.saveProject({ ...active, updatedAt, workspace: nextWorkspace });
            if (activeProjectRef.current?.id === active.id) activeProjectRef.current = { ...active, updatedAt };
            updateProjectSummary(savedSummary);
            setSaveStatus('saved');
            return true;
          } catch (saveError) {
            saveErr = saveError;
            setSaveStatus('failed');
            return false;
          }
        };
        let persistedOk = false;
        if (desktop) {
          const queued = desktopSaveQueue.current.then(persistImportedGlb, persistImportedGlb);
          desktopSaveQueue.current = queued.catch(() => false);
          persistedOk = Boolean(await queued);
        } else {
          persistedOk = await persistImportedGlb();
        }
        if (!persistedOk) {
          throw new Error(saveErr instanceof Error
            ? t(`项目保存失败，已保留原模型与编辑：${saveErr.message}`, `Failed to save project; original model & edits preserved: ${saveErr.message}`)
            : t('项目保存失败，已保留原模型与编辑。', 'Failed to save project; original model & edits preserved.'));
        }
        flushSync(() => {
          setSceneObjects([]);
          clearRenderCameras();
          resetViewportEdits();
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
          setSaveStatus('saved');
        });
        viewportRef.current?.resetCamera();
        return;
      }

      setSceneObjects([]);
      clearRenderCameras();
      resetViewportEdits();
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
      setError(uploadError instanceof Error ? uploadError.message : t('模型优化失败，请检查 GLB 文件。', 'Model optimization failed. Please check the GLB file.'));
    } finally {
      setIsOptimizingModel(false);
    }
  };

  const handleModelUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await importModelFileToWorkspace(file);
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
      setError(uploadError instanceof Error ? uploadError.message : t('无法读取风格参考图。', 'Failed to read style reference image.'));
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
        setError(err instanceof Error ? err.message : tGlobal('读取材质参考图失败。', 'Failed to read material reference image.'));
      }
      return;
    }
    if (selectedMaterialRegions.length === 0) return;
    const regionsToBind = dedupeMaterialRegions(selectedMaterialRegions);
    const selectedKeys = new Set(regionsToBind.map(regionKey));
    const isSelected = (region: MaterialRegion) => selectedKeys.has(regionKey(region));
    try {
      setIsRemovingMaterialBackground(autoRemoveMaterialBackground);
      setMaterialBackgroundRemovalProgress(autoRemoveMaterialBackground ? tGlobal('准备本地抠图...', 'Preparing local background removal…') : null);
      const referenceImage = autoRemoveMaterialBackground
        ? await removeMaterialReferenceBackground(file, setMaterialBackgroundRemovalProgress)
        : await readFileAsDataUrl(file);
      const conflictingBinding = materialBindings.find((binding) => (
        binding.category !== activeMaterialCategory
        && binding.regions.some(isSelected)
      ));
      if (conflictingBinding) {
        const conflictingRegion = conflictingBinding.regions.find(isSelected);
        const catName = materialCategoryLabel(conflictingBinding.category);
        throw new Error(
          tGlobal(
            `${conflictingRegion?.label ?? '所选区域'}已绑定为 ${catName}，请先切换到 ${catName} 标签解绑。`,
            `${conflictingRegion?.label ?? 'Selected region'} is already bound under ${catName}. Switch to the ${catName} tab to unbind it first.`,
          ),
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
        throw new Error(tGlobal(`单次最多绑定 ${MAX_MATERIAL_BINDINGS} 个材质组。`, `Up to ${MAX_MATERIAL_BINDINGS} material groups can be bound.`));
      }
      const isPinTarget = targetRegions.some((region) => region.meshPath.startsWith('dcc-pin:'));
      const maskImage = isPinTarget ? '' : (viewportRef.current?.captureMaterialMask(targetRegions) ?? '');
      if (!isPinTarget && !maskImage) throw new Error(tGlobal('无法生成所选区域的材质 Mask。', 'Unable to capture material mask for the selected region.'));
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
      setError(uploadError instanceof Error ? uploadError.message : tGlobal('无法读取材质参考图。', 'Failed to read material reference image.'));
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

  const applyMaterialDataUrlToBinding = useCallback((bindingId: string, referenceImage: string) => {
    setMaterialBindings((items) => items.map((entry) => {
      if (entry.id !== bindingId) return entry;
      const cleanedInstruction = /^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i.test(entry.instruction.trim())
        ? ''
        : entry.instruction;
      return { ...entry, referenceImage, instruction: cleanedInstruction };
    }));
    setError(null);
  }, []);

  const handleDropMaterialOnBinding = useCallback(async (bindingId: string, file: File) => {
    try {
      const valid = await validateReferenceImage(file);
      const referenceImage = await readFileAsDataUrl(valid);
      applyMaterialDataUrlToBinding(bindingId, referenceImage);
      setHighlightedBindingId(bindingId);
    } catch (err) {
      setError(err instanceof Error ? err.message : tGlobal('无法读取拖入的材质图片，请拖入 PNG、JPG 或 WebP 图片。', 'Cannot decode dropped texture. Please drop a PNG, JPG, or WebP image.'));
    }
  }, [applyMaterialDataUrlToBinding]);

  const readClipboardMaterialDataUrl = useCallback(async (): Promise<string | null> => {
    if (desktop?.readClipboardImage) {
      try {
        const nativeDataUrl = await desktop.readClipboardImage();
        if (nativeDataUrl) return nativeDataUrl;
      } catch {}
    }
    if (navigator.clipboard?.read) {
      try {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
          const imageType = item.types.find((type) => type.startsWith('image/'));
          if (!imageType) continue;
          const blob = await item.getType(imageType);
          return await blobAsDataUrl(blob);
        }
      } catch {}
    }
    return copiedMaterialImageRef.current;
  }, []);

  const copyBindingMaterialToClipboard = useCallback(async (bindingId: string): Promise<boolean> => {
    const binding = materialBindings.find((item) => item.id === bindingId);
    if (!binding?.referenceImage) return false;
    copiedMaterialImageRef.current = binding.referenceImage;
    if (desktop?.writeClipboardImage) {
      try {
        await desktop.writeClipboardImage(binding.referenceImage);
      } catch {}
    } else if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        const resp = await fetch(binding.referenceImage);
        const blob = await resp.blob();
        const pngBlob = blob.type === 'image/png' ? blob : new Blob([blob], { type: 'image/png' });
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      } catch {}
    }
    setSketchUpNotice(tGlobal('已复制材质贴图（可按 Ctrl+V 粘贴到其他材质区域）', 'Copied material texture (press Ctrl+V on another target to paste)'));
    return true;
  }, [materialBindings]);

  const resolveActiveMaterialPasteTargetId = useCallback((): string | null => {
    if (regionDialogBindingId && materialBindings.some((b) => b.id === regionDialogBindingId)) {
      return regionDialogBindingId;
    }
    if (
      projectScreen !== 'workspace'
      || activePage !== 'config'
      || guidePreview
      || previewImage
      || isHistoryDialogOpen
      || isPromptDialogOpen
      || cameraMotionOpen
      || workspaceModal
      || desktopSettingsSection
    ) {
      return null;
    }
    if (highlightedBindingId && materialBindings.some((b) => b.id === highlightedBindingId)) {
      return highlightedBindingId;
    }
    return null;
  }, [
    activePage,
    cameraMotionOpen,
    desktopSettingsSection,
    guidePreview,
    highlightedBindingId,
    isHistoryDialogOpen,
    isPromptDialogOpen,
    materialBindings,
    previewImage,
    projectScreen,
    regionDialogBindingId,
    workspaceModal,
  ]);

  useEffect(() => {
    let pasteHandledAt = 0;
    let fallbackPasteTimer = 0;
    const isCleanConfigSurface = () => (
      projectScreen === 'workspace'
      && activePage === 'config'
      && !guidePreview
      && !previewImage
      && !isHistoryDialogOpen
      && !isPromptDialogOpen
      && !cameraMotionOpen
      && !workspaceModal
      && !desktopSettingsSection
      && !document.querySelector('dialog[open]')
    );

    const extractEventImageFile = (clipboardData: DataTransfer | null): File | null => {
      if (!clipboardData) return null;
      const fromItems = fileFromClipboardItems(clipboardData.items);
      if (fromItems) return fromItems;
      for (const f of Array.from(clipboardData.files || [])) {
        if (f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name)) return f;
      }
      return null;
    };

    const handlePaste = (event: ClipboardEvent) => {
      if (isRemovingMaterialBackground) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('.desktop-agent-panel')) return;

      const targetBindingId = resolveActiveMaterialPasteTargetId();
      const canCreateFromRegions = !targetBindingId && isCleanConfigSurface() && isMaterialBindingMode && selectedMaterialRegions.length > 0;
      if (!targetBindingId && !canCreateFromRegions) return;

      const inEditable = isEditableTarget(target);
      const imageFile = extractEventImageFile(event.clipboardData);
      if (imageFile) {
        event.preventDefault();
        pasteHandledAt = Date.now();
        if (targetBindingId) {
          void handleDropMaterialOnBinding(targetBindingId, imageFile);
        } else {
          void bindMaterialReferenceFile(imageFile);
        }
        return;
      }

      const plainText = event.clipboardData?.getData('text/plain') ?? '';
      if (inEditable && plainText) return;

      // Windows Explorer Ctrl+C file copy puts FileNameW on native clipboard without image items in DOM paste event
      event.preventDefault();
      pasteHandledAt = Date.now();
      void (async () => {
        const dataUrl = await readClipboardMaterialDataUrl();
        if (!dataUrl) {
          if (regionDialogBindingId || !inEditable) {
            setError(tGlobal('剪贴板中没有可用图片。请先复制图片（或复制贴图文件），或直接将图片拖入材质框。', 'No image found in clipboard. Copy an image/file first, or drag & drop a texture onto the card.'));
          }
          return;
        }
        if (targetBindingId) {
          applyMaterialDataUrlToBinding(targetBindingId, dataUrl);
        } else if (canCreateFromRegions) {
          const resp = await fetch(dataUrl);
          const blob = await resp.blob();
          const ext = (blob.type.split('/')[1] || 'png').split('+')[0];
          await bindMaterialReferenceFile(new File([blob], `clipboard-material-${Date.now()}.${ext}`, { type: blob.type || 'image/png' }));
        }
      })();
    };

    const handleClipboardHotkeys = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'c' && key !== 'v') return;
      const target = event.target instanceof HTMLElement ? event.target : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      if (target?.closest('.desktop-agent-panel')) return;

      const targetBindingId = resolveActiveMaterialPasteTargetId();
      const canCreateFromRegions = !targetBindingId && isCleanConfigSurface() && isMaterialBindingMode && selectedMaterialRegions.length > 0;

      if (key === 'c') {
        if (!targetBindingId) return;
        if (isEditableTarget(target)) return;
        const selectionText = window.getSelection?.()?.toString() ?? '';
        if (selectionText.trim()) return;
        const binding = materialBindings.find((b) => b.id === targetBindingId);
        if (!binding?.referenceImage) return;
        event.preventDefault();
        void copyBindingMaterialToClipboard(targetBindingId);
        return;
      }

      // Ctrl+V fallback when Chromium doesn't dispatch a DOM paste event (e.g. non-input focus with CF_HDROP file copy)
      if (key === 'v') {
        if (!targetBindingId && !canCreateFromRegions) return;
        if (isEditableTarget(target)) return;
        if (fallbackPasteTimer) window.clearTimeout(fallbackPasteTimer);
        fallbackPasteTimer = window.setTimeout(() => {
          fallbackPasteTimer = 0;
          if (Date.now() - pasteHandledAt < 180) return;
          void (async () => {
            const dataUrl = await readClipboardMaterialDataUrl();
            if (!dataUrl) {
              setError(tGlobal('剪贴板中没有可用图片。请先复制图片（或复制贴图文件），或直接将图片拖入材质框。', 'No image found in clipboard. Copy an image/file first, or drag & drop a texture onto the card.'));
              return;
            }
            if (targetBindingId) {
              applyMaterialDataUrlToBinding(targetBindingId, dataUrl);
            } else if (canCreateFromRegions) {
              const resp = await fetch(dataUrl);
              const blob = await resp.blob();
              const ext = (blob.type.split('/')[1] || 'png').split('+')[0];
              await bindMaterialReferenceFile(new File([blob], `clipboard-material-${Date.now()}.${ext}`, { type: blob.type || 'image/png' }));
            }
          })();
        }, 40);
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleClipboardHotkeys);
    return () => {
      if (fallbackPasteTimer) window.clearTimeout(fallbackPasteTimer);
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleClipboardHotkeys);
    };
  }, [
    activePage,
    applyMaterialDataUrlToBinding,
    bindMaterialReferenceFile,
    copyBindingMaterialToClipboard,
    handleDropMaterialOnBinding,
    isMaterialBindingMode,
    isRemovingMaterialBackground,
    materialBindings,
    readClipboardMaterialDataUrl,
    regionDialogBindingId,
    resolveActiveMaterialPasteTargetId,
    selectedMaterialRegions.length,
  ]);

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
    const stripSolid = (s: string) => s.replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i, '');
    setMaterialBindings((items) => items.map((item) => {
      if (item.id !== bindingId) return item;
      const prevCleaned = stripSolid(item.instruction);
      const prevFirstLine = prevCleaned.split(/\r?\n/)[0];
      const prevName = item.objectName ?? '';
      const shouldSyncName = !prevName.trim()
        || prevName.trim() === prevFirstLine.trim()
        || prevName.trim() === prevCleaned.trim();
      const nextFirstLine = stripSolid(value).split(/\r?\n/)[0];
      return {
        ...item,
        instruction: value,
        ...(shouldSyncName ? { objectName: nextFirstLine } : {}),
      };
    }));
  };

  const deleteMaterialBinding = (bindingId: string) => {
    setMaterialBindings((items) => items.filter((item) => item.id !== bindingId));
    if (regionDialogBindingId === bindingId) setRegionDialogBindingId(null);
  };

  const updateCamera = useCallback((nextCamera: RenderCamera) => {
    setCameras((items) => items.map((camera) => camera.id === nextCamera.id ? normalizeRenderCamera(nextCamera) : camera));
  }, []);

  const addViewportCamera = () => {
    const anchor = viewportRef.current?.getMotionAnchor();
    if (!anchor || editorView !== 'perspective') return;
    cameraSequence.current += 1;
    const camera = normalizeRenderCamera({
      ...anchor.state,
      id: crypto.randomUUID(),
      name: t(`相机 ${String(cameraSequence.current).padStart(2, '0')}`, `Camera ${String(cameraSequence.current).padStart(2, '0')}`),
      target: [...(viewedCamera?.target ?? anchor.target)] as Vector3Tuple,
      targetLocks: { sameHeight: false, sameX: false },
      frame: viewedCamera ? { ...viewedCamera.frame } : { mode: 'viewport', preset: '16:9', width: 1920, height: 1080 },
    });
    setCameras(items => [...items, camera]);
    viewCamera(camera.id);
    setError(null);
  };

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
      setError(t('目标点与相机太近，请点一个更远的位置。', 'Target point is too close to the camera. Please click farther away.'));
      return;
    }
    cameraSequence.current += 1;
    const camera: RenderCamera = {
      ...defaultCamera,
      position,
      quaternion: quaternionLookingAtTarget(position, point, 'perspective', 0),
      id: crypto.randomUUID(),
      name: t(`相机 ${String(cameraSequence.current).padStart(2, '0')}`, `Camera ${String(cameraSequence.current).padStart(2, '0')}`),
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
    if (!Number.isFinite(parsed)) return;
    if (property === 'nearClip') {
      if (parsed < 0) return;
      const nextValue = parsed === 0 ? 0.01 : THREE.MathUtils.clamp(parsed, 0.01, 2000);
      updateCamera({ ...selectedCamera, nearClip: nextValue });
      return;
    }
    if (parsed <= 0) return;
    updateCamera({ ...selectedCamera, focalLength: THREE.MathUtils.clamp(parsed, 1, 500) });
  };

  const handleCameraRoll = (direction: -1 | 1) => {
    if (!selectedCamera) return;
    const position = new THREE.Vector3().fromArray(selectedCamera.position);
    const target = new THREE.Vector3().fromArray(selectedCamera.target);
    const offset = target.sub(position);
    if (offset.lengthSq() < 0.0001) offset.set(0, 0, -1);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), direction * Math.PI / 2);
    const nextTarget = position.clone().add(offset).toArray() as Vector3Tuple;
    if (selectedCamera.targetLocks.sameHeight) nextTarget[1] = selectedCamera.position[1];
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
    if (!selectedCamera) return;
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
    const target = [...selectedCamera.target] as Vector3Tuple;
    ensureTargetOffset(selectedCamera.position, target);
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
    const textOnlyPinLines = latestMaterialBindings
      .filter((binding) => !binding.referenceImage && binding.regions.some((r) => r.meshPath.startsWith('dcc-pin:')))
      .map((binding, idx) => {
        const namePart = (binding.objectName ?? '').trim();
        const instPart = (binding.instruction ?? '').trim();
        const note = namePart && instPart && namePart !== instPart
          ? `${namePart}（${instPart}）`
          : (instPart || namePart);
        if (!note) return '';
        const pinNumber = binding.pinNumber ?? pinNumberByBindingId.get(binding.id) ?? (idx + 1);
        const pinRegions = binding.regions.filter((r) => r.meshPath.startsWith('dcc-pin:'));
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
        const anchor = binding.spatialAnchor || fallbackAnchor;
        return `${formatCircledNumber(pinNumber)}${anchor ? `（${anchor}）` : ''}：${note}`;
      })
      .filter(Boolean);
    const effectivePrompt = textOnlyPinLines.length > 0
      ? [
        prompt.trim(),
        `画面编号标注要求（请严格按构图参考图中红色编号虚线箭头所指位置执行，且最终成图中务必去除所有红色编号标签与虚线箭头）：\n${textOnlyPinLines.map((line) => `- ${line}`).join('\n')}`,
      ].filter(Boolean).join('\n\n')
      : prompt;
    return {
      prompt: effectivePrompt,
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
            ...(binding.mirrorTone ? { mirrorTone: binding.mirrorTone } : {}),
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
    const base = buildGenerationRequestPayload({}, activeMaterialBindings, { includeImageData: false });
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
  }, [buildGenerationRequestPayload, dccAspectRatio, dccKeepViewportPrompt, dccLiveActive, dccLiveFrame, activeMaterialBindings]);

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
      const message = previewError instanceof Error ? previewError.message : t('无法预览出图请求。', 'Unable to preview render request.');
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
      setStylePromptAnalysisStatus(t('请先上传空间风格参考图。', 'Please upload a style reference image first.'));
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
        setStylePromptAnalysisStatus(t('已写入渲染提示词', 'Applied to render prompt'));
      } else {
        setStylePromptAnalysisStatus(t('分析完成，已保留当前提示词', 'Analysis ready — existing prompt kept'));
      }
      setError(null);
    } catch (analysisError) {
      if ((activeProjectRef.current?.id ?? null) !== currentProjectId || styleReferenceRef.current?.image !== styleReference.image) return;
      const message = analysisError instanceof Error ? analysisError.message : t('风格参考图分析失败。', 'Style reference analysis failed.');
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
    setStylePromptAnalysisStatus(t('已写入渲染提示词', 'Applied to render prompt'));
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
        title: t(`历史结果 ${index + 1}`, `Render ${index + 1}`),
        image: item.generatedImage,
        fileName: historyImageFileName(item, index),
      }] : []),
      ...(inputs?.referenceImage ? [{ title: t(`构图参考图${index + 1}`, `Composition ${index + 1}`), image: inputs.referenceImage, fileName: `3d-reference-${sequence}.jpg` }] : []),
      ...(inputs?.depthImage ? [{
        title: t(`深度图${index + 1}`, `Depth ${index + 1}`),
        image: inputs.depthImage,
        fileName: `3d-depth-${sequence}.png`,
      }] : []),
      ...(inputs?.normalImage ? [{
        title: t(`法线图${index + 1}`, `Normal ${index + 1}`),
        image: inputs.normalImage,
        fileName: `3d-normal-${sequence}.png`,
      }] : []),
      ...(inputs?.lineartImage ? [{
        title: t(`线稿图${index + 1}`, `Lineart ${index + 1}`),
        image: inputs.lineartImage,
        fileName: `3d-lineart-${sequence}.png`,
      }] : []),
      ...(inputs?.colorBlockImage ? [{
        title: t(`材质色块图${index + 1}`, `Material ID ${index + 1}`),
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
    const needsCloudLogin = commercialMode || activeRenderChoice?.serviceId === '3si-cloud';
    if (needsCloudLogin && trialStatus.required && (trialStatus.error || trialStatus.license?.state !== 'active')) {
      setTrialOpen(true);
      return;
    }
    if (promptMode === 'manual' && !prompt.trim()) {
      const message = t('手动模式下，请先填写渲染提示词。', 'In Manual Prompt mode, please enter a render prompt first.');
      setError(message);
      return { ok: false, error: message };
    }
    if (desktop && !activeImageApiConfigured) {
      if (configuredRenderOptions.length) setError(t('请先选择渲染模型', 'Select a render model first'));
      else setDesktopSettingsSection('service-render');
      return;
    }
    if (renderBalanceInsufficient) {
      setError(t('积分不足，请联系管理员充值。', 'Insufficient credits. Please top up your account.'));
      return;
    }
    const liveMode = Boolean(dccLiveActive && dccLiveFrame);
    if (!viewedCamera && !liveMode) {
      setError(t('请先进入一台渲染相机的查看视角。', 'Please enter a render camera view first.'));
      return;
    }
    const effectiveCamera: RenderCamera = liveMode
      ? {
        ...(viewedCamera ?? {
          id: 'dcc-live-camera',
          name: dccLiveFrame?.camera?.name || t('同步视口相机', 'Synced Viewport Camera'),
          ...defaultCamera,
          target: dccLiveFrame?.camera?.target ?? [0, 0, 0],
          targetLocks: { sameHeight: false, sameX: false },
          frame: { mode: 'viewport', preset: '16:9', width: 3840, height: 2160 },
        }),
        name: dccLiveFrame?.camera?.name || viewedCamera?.name || t('同步视口相机', 'Synced Viewport Camera'),
        frame: {
          mode: (officialGoogleRender || officialOpenAiRender || useLegacyGptFrame) ? 'preset' : 'viewport',
          preset: '16:9',
          width: dccLiveFrame?.camera?.width || 3840,
          height: dccLiveFrame?.camera?.height || 2160,
        },
      }
      : viewedCamera!;
    if ((officialGoogleRender || officialOpenAiRender) && !(effectiveCamera.frame.mode === 'preset' && activeAspectPresets.includes(effectiveCamera.frame.preset))) {
      setError(t('当前图像接口需要可用的相机预设画幅，请先选择画幅比例。', 'This image provider requires a preset aspect ratio. Please choose a safe frame ratio.'));
      return;
    }
    if (effectiveCamera.frame.mode === 'preset' && !supportsAspectPreset(effectiveCamera.frame.preset)) {
      setError(t('当前图像接口不支持所选画幅比例，请选择可用比例。', 'The selected aspect ratio is not supported by this provider.'));
      return;
    }
    if (useLegacyGptFrame && !(effectiveCamera.frame.mode === 'preset' && gptAspectPresetSet.has(effectiveCamera.frame.preset))) {
      setError(t('GPT 图像渲染仅支持 16:9、1:1、9:16，请先选择可用安全框比例。', 'GPT Image rendering supports 16:9, 1:1, and 9:16 only.'));
      return;
    }
    setError(null);
    if (desktop) desktopRenderPending.current = true;
    setIsGenerating(true);
    setIsCapturingRender(true);
    const startedAt = performance.now();
    try {
      signal?.throwIfAborted();
      const viewport = viewportRef.current;
      // Capture the same live pose and frame as the reference, guides, and masks before awaiting the provider.
      const camera: RenderCamera = liveMode
        ? effectiveCamera
        : { ...effectiveCamera, ...viewport?.getCameraState(), frame: { ...effectiveCamera.frame } };
      // Render exactly what the user sent and annotated. Do not recapture on generation.
      const activeLiveFrame = dccLiveFrame;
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
          const pinBindings = activeMaterialBindings.filter(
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
            const hasContent = Boolean(binding.referenceImage || binding.objectName?.trim() || binding.instruction?.trim());
            if (!hasContent) continue;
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
          const referenceWithAnnotations = await bakeAnnotationsOnLiveImage(referenceWithPins, activeViewportAnnotations, processed.crop);
          inputs = {
            referenceImage: referenceWithAnnotations,
            ...(lineartImage ? { lineartImage } : {}),
            ...(depthImage ? { depthImage } : {}),
          };
        } else {
          if (!viewport) throw new Error(t('无法捕获渲染相机画面。', 'Unable to capture render camera viewport.'));
          const capturedInputs = viewport.captureRenderInputs(structureGuides);
          if (!capturedInputs.referenceImage) throw new Error(t('无法捕获渲染相机画面。', 'Unable to capture render camera viewport.'));
          const pinBindings3d = activeMaterialBindings.filter((b) => b.regions.some((r) => r.meshPath.startsWith('dcc-pin:')));
          const meshBindings3d = activeMaterialBindings.filter((b) => !b.regions.some((r) => r.meshPath.startsWith('dcc-pin:')));
          const refreshedMap = new Map<string, string>();
          for (const binding of meshBindings3d) {
            refreshedMap.set(binding.id, viewport.captureMaterialMask(binding.regions));
          }
          if (refreshedMap.size > 0) {
            setMaterialBindings((prev) => prev.map((b) => (refreshedMap.has(b.id) ? { ...b, maskImage: refreshedMap.get(b.id)! } : b)));
          }
          const pinsToBake3d: LiveMaterialPin[] = [];
          const resolvedPinBindings3d: MaterialBinding[] = [];
          let fallbackSeq3d = 0;
          for (const binding of pinBindings3d) {
            const hasContent = Boolean(binding.referenceImage || binding.objectName?.trim() || binding.instruction?.trim());
            if (!hasContent) continue;
            fallbackSeq3d += 1;
            const pinSeq = pinNumberByBindingId.get(binding.id) ?? fallbackSeq3d;
            const anchors: string[] = [];
            for (const region of binding.regions) {
              if (!region.meshPath.startsWith('dcc-pin:')) continue;
              const rx = region.pinX ?? 0.5;
              const ry = region.pinY ?? 0.5;
              pinsToBake3d.push({
                number: pinSeq,
                targetX: rx,
                targetY: ry,
                labelX: region.pinLabelX ?? Math.min(0.92, Math.max(0.02, rx - 0.02)),
                labelY: region.pinLabelY ?? Math.max(0.03, ry - 0.08),
              });
              const anchor = await describeSpatialAnchor(rx, ry, capturedInputs.depthImage);
              if (anchor && !anchors.includes(anchor)) anchors.push(anchor);
            }
            resolvedPinBindings3d.push({
              ...binding,
              pinNumber: pinSeq,
              spatialAnchor: anchors.join('、') || undefined,
              maskImage: '',
            });
          }
          const referenceWithPins3d = pinsToBake3d.length > 0
            ? await bakeMaterialPinsOnLiveImage(capturedInputs.referenceImage, pinsToBake3d, { x: 0, y: 0, w: 1, h: 1 })
            : capturedInputs.referenceImage;
          inputs = {
            ...capturedInputs,
            referenceImage: referenceWithPins3d,
          };
          latestMaterialBindings = [
            ...resolvedPinBindings3d,
            ...meshBindings3d.map((binding) => ({
              ...binding,
              maskImage: refreshedMap.get(binding.id) ?? binding.maskImage,
            })),
          ];
        }
      }
      const baseRequest = buildGenerationRequestPayload(inputs ?? {}, latestMaterialBindings, { camera });
      const liveRatioDirective = liveMode && liveResolvedAspectRatio
        ? t(
          `目标画面比例严格按 ${liveResolvedAspectRatio} 构图输出，保持镜头主体完整自然，避免裁切变形。`,
          `Strictly output in ${liveResolvedAspectRatio} aspect ratio, preserving complete composition without cropping or distortion.`,
        )
        : '';
      const liveDirective = [
        liveMode && dccKeepViewportPrompt ? (isEn ? DCC_KEEP_VIEWPORT_DIRECTIVE_EN : DCC_KEEP_VIEWPORT_DIRECTIVE) : '',
        liveRatioDirective,
      ].filter(Boolean).join('\n');
      const request = {
        ...baseRequest,
        ...(liveMode && liveResolvedAspectRatio ? { aspectRatio: liveResolvedAspectRatio } : {}),
        ...(liveDirective ? { prompt: [liveDirective, baseRequest.prompt].filter(Boolean).join('\n') } : {}),
      };
      setIsCapturingRender(false);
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
      if (!data.image) throw new Error(t('渲染服务未返回图片。', 'Render service did not return an image.'));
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
      const message = generationError instanceof Error ? tr(generationError.message) : t('图像生成失败。', 'Image generation failed.');
      setError(message);
      return { ok: false, error: message };
    } finally {
      desktopRenderPending.current = false;
      setIsCapturingRender(false);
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
    resetViewportEdits();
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
    setPrompt(defaultRenderPromptForLocale());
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
        if (file.size > 25 * 1024 * 1024) throw new Error(t(`${file.name} 超过 25 MB。`, `${file.name} exceeds 25 MB.`));
        const image = await validateReferenceImage(file);
        const src = await readFileAsDataUrl(image);
        nodes.push({ id: crypto.randomUUID(), nodeType: 'image', source: 'import',
          title: file.name, image: src, x: position.x + nodes.length * 280, y: position.y });
      } catch (error) {
        errors.push(error instanceof Error ? error.message : t(`无法读取 ${file.name}。`, `Failed to read ${file.name}.`));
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
      ? { id: webSelected.id, nodeType: 'image', source: 'canvas', title: String(webSelected.data.label || t('图片', 'Image')),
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
    if (!projectId || !desktop) throw new Error(t('请在桌面版打开项目后再生图。', 'Open a project in the desktop app first.'));
    if (canvasJobPending.current || desktopRenderPending.current || desktopAnalysisPending.current
      || sketchUpPending.current || isOptimizingModel) throw new Error(t('请等待当前任务完成后再试。', 'Please wait for the active task to finish.'));
    const source = job.operation === 'edit'
      ? (selectedCanvasImage?.id === job.sourceNodeId ? selectedCanvasImage : canvasNodes.find(node => node.id === job.sourceNodeId && node.image))
      : undefined;
    if (job.operation === 'edit' && !source?.image) throw new Error(t('请先在画布选中要修改的图片。', 'Select an image on the canvas to edit first.'));
    const option = modelOptions(imageProfiles, job.operation).find(item => choiceKey(item.choice) === choiceKey(job.serviceChoice));
    if (!option) throw new Error(t('请在服务设置中配置本次操作使用的模型。', 'Configure a model for this operation in Service Settings first.'));
    canvasJobPending.current = true;
    const startedAt = performance.now();
    try {
      let referenceImage = source?.image;
      if (referenceImage?.startsWith('/api/project-assets/')) {
        const asset = await fetch(referenceImage, { signal });
        if (!asset.ok) throw new Error(t('无法读取画布图片。', 'Unable to load canvas image.'));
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
      if (activeProjectRef.current?.id !== projectId) throw new Error(t('项目已切换，请在目标项目重新发起操作。', 'Project switched. Please retry inside the target project.'));
      const id = resultNode?.id ?? crypto.randomUUID();
      const title = job.operation === 'edit' ? t('改图结果', 'Edited Image') : t('生图结果', 'Generated Image');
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
    if (!projectId || activeProjectRef.current?.id !== projectId) throw new Error(t('项目已切换，请在目标项目中重新选择。', 'Project switched. Please select again in the target project.'));
    useCanvasStyleReference(reference);
  };

  const bindCanvasMaterial = async (node: CanvasNode) => {
    if (!node.image || !selectedMaterialRegions.length) return;
    try {
      const image = await (await fetch(node.image)).blob();
      await bindMaterialReferenceFile(new File([image], node.title, { type: image.type }));
      setActivePage('config');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('无法读取画布图片。', 'Unable to load canvas image.'));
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
      id: crypto.randomUUID(), nodeType: 'text', source: 'canvas', title: t('提示词', 'Prompt'), text: '',
      x: source ? source.x : position.x, y: source ? y - 192 : y,
    };
    const aspect = source?.imageAspectRatio;
    const config: CanvasNode = {
      id, nodeType: 'workflow', source: 'canvas',
      title: operation === 'video' ? t('图生视频配置', 'Img2Video Config') : operation === 'edit' ? t('图生图配置', 'Img2Img Config') : t('图片生成配置', 'Image Generation'),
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
    const serviceChoice = workflow.serviceChoice;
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
      title: operation === 'video' ? t('视频结果', 'Video Output') : t('图片结果', 'Image Output'),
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
      const caps = modelOptions(imageProfiles, operation).find(item => choiceKey(item.choice) === choiceKey(serviceChoice))?.capabilities;
      if (caps?.supportsFirstFrame === false) throw new Error(t('该模型请在全能参考节点中使用。', 'Use this model in reference mode.'));
      const duration = caps?.durations?.includes(workflow.duration ?? 5) ? workflow.duration ?? 5 : caps?.defaultDuration ?? 5;
      const resolution = caps?.resolutions.includes(workflow.resolution ?? '') ? workflow.resolution : caps?.defaultResolution;
      const ratio = caps?.aspectRatios.includes(aspectRatio) ? aspectRatio : caps?.defaultAspectRatio ?? aspectRatio;
      const send = async <T,>(payload: object) => readApiResponse<T>(await fetch('/api/3d/canvas/videos/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, serviceChoice, ...payload }),
      }));
      let request: object = { prompt, aspectRatio: ratio, duration, resolution, referenceImage: source?.image };
      if (caps?.quoteRequired) {
        const q = await send<{ quoteId: string; points: number; maxPoints: number }>({ ...request, quoteOnly: true });
        if (!q.quoteId || !Number.isSafeInteger(q.maxPoints) || q.maxPoints <= 0) throw new Error(t('报价无效。', 'Invalid quote.'));
        if (controller.signal.aborted || !window.confirm(t(
          `${resolution} · ${duration} 秒，预计 ${q.points} 积分，最多预扣 ${q.maxPoints} 积分。按实结算，多退不补。确认生成？`,
          `${resolution} · ${duration}s, estimated ${q.points} pts, capped at ${q.maxPoints} pts. Generate?`))) {
          controller.abort();
          throw new Error('Cancelled');
        }
        request = { quoteId: q.quoteId };
      }
      const data = await send<{ jobId: string; serviceName: string }>(request);
      updateCanvasNode(result.id, { workflowResult: { ...running, providerJobId: data.jobId, serviceName: data.serviceName } });
    } catch (failure) {
      updateCanvasNode(result.id, { workflowResult: { ...running, status: controller.signal.aborted ? 'cancelled' : 'failed',
        error: controller.signal.aborted ? t('已取消生成。', 'Cancelled.') : failure instanceof Error ? failure.message : t('任务失败。', 'Task failed.') } });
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
            error: failure instanceof Error ? failure.message : tGlobal('查询视频任务失败。', 'Failed to query video task status.') } });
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
    if (task?.providerJobId) updateCanvasNode(node.id, { workflowResult: { ...task, status: 'cancelled', error: t('已暂停本机查询，服务端任务可继续运行。', 'Local polling paused — cloud task continues in background.') } });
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
    const options = modelOptions(imageProfiles, operation).filter(item => !video || item.capabilities?.supportsFirstFrame !== false);
    const choice = workflow.serviceChoice;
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
      <label className="field-label">{t('模型', 'Model')}<select className="field-control" aria-label={t('工作流模型', 'Workflow Model')} disabled={busy}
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
        <option value="">{t('请选择模型', 'Select a model')}</option>
        {workflow.serviceChoice && !active && <option value={choiceKey(workflow.serviceChoice)} disabled>{t('模型不可用', 'Model Unavailable')}</option>}
        {options.map(item => <option key={choiceKey(item.choice)} value={choiceKey(item.choice)}>{tr(item.label)}</option>)}
      </select></label>
      {video && !!caps?.resolutions.length && <label className="field-label">{t('分辨率', 'Resolution')}
        <select className="field-control" disabled={busy}
          value={caps.resolutions.includes(workflow.resolution ?? '') ? workflow.resolution : caps.defaultResolution}
          onChange={event => update({ resolution: event.target.value })}>
          {caps.resolutions.map(r => <option key={r} value={r}>{r.toUpperCase()}</option>)}
        </select></label>}
      <div className={video ? 'grid grid-cols-2 gap-2' : ''}>
        <label className="field-label">{t('画幅', 'Aspect Ratio')}<select className="field-control" value={currentRatio} disabled={busy}
          onChange={event => update({ aspectRatio: event.target.value as CanvasWorkflow['aspectRatio'] })}>
          {ratioChoices.map(r => <option key={r} value={r}>{r}</option>)}
        </select></label>
        {video && active && <label className="field-label">{t('时长', 'Duration')} · {currentDuration}s
          <input type="range" min={0} max={durationChoices.length - 1} value={durationChoices.indexOf(currentDuration)}
            disabled={busy || durationChoices.length === 1} onChange={event => update({ duration: durationChoices[Number(event.target.value)] })} />
        </label>}
      </div>
      <div className="truncate workbench-muted" title={text}>{t('提示词', 'Prompt')} · {text || t('请填写或连入文本节点', 'Enter or connect a text node')}</div>
      {operation !== 'generate' && <div className="flex min-w-0 items-center gap-2 workbench-muted">
        {image?.image && <img src={image.image} alt="" className="h-9 w-12 shrink-0 rounded object-cover" />}
        <span className="truncate">{video ? t('首帧', 'First Frame') : t('参考图', 'Reference')} · {image?.title ?? t('请连入图片节点', 'Connect an image node')}</span>
      </div>}
      {active ? (() => {
        const p = active.pricing;
        const estPts = p
          ? (p.pricingMode === 'per_second'
            ? Math.max(1, Math.ceil(Number(p.costPointsPerSecond || 0) * Number(currentDuration || 5)))
            : p.costPoints)
          : 0;
        const ptsSuffix = caps?.quoteRequired ? t(' · 先报价', ' · Get quote') : estPts > 0 ? t(` · ${estPts} 积分`, ` · ${estPts} pts`) : '';
        return <button type="button" className="primary-button justify-center" disabled={busy || !text || (operation !== 'generate' && !image?.image)}
          onClick={() => void runCanvasWorkflow(node)}>{busy ? t('生成中…', 'Generating…') : `${video ? t('生成视频', 'Generate Video') : t('生成图片', 'Generate Image')}${ptsSuffix}`}</button>;
      })()
        : <button type="button" className="secondary-button" onClick={() => setDesktopSettingsSection(`service-${operation}`)}>{t('配置模型', 'Configure Model')}</button>}
    </div>;
  };

  const openProject = useCallback(async (projectId: string, options: { updateUrl?: boolean; skipSave?: boolean } = {}) => {
    if (!requireAuth(tGlobal('登录后才能打开 3D 项目', 'Sign in to open 3D projects'))) return;
    try {
      if (!options.skipSave && isWorkspaceReadyRef.current) await saveCurrentProject();
      isWorkspaceReadyRef.current = false;
      setProjectError(null);
      const project = await projectRepository.loadProject(projectId);
      if (!project) throw new Error(tGlobal('项目不存在。', 'Project not found.'));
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
      setProjectError(openError instanceof Error ? trGlobal(openError.message) : tGlobal('无法打开项目。', 'Failed to open project.'));
      setProjectScreen('home');
    }
  }, [applyWorkspace, requireAuth, saveCurrentProject]);

  const importSketchUp = async (ticket: SketchUpImport) => {
    if (!desktop || sketchUpPending.current || agentPending.current || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current
      || isOptimizingModel || desktopSettingsSection || isProjectsLoading || !authUser
      || isTrialLocked) return;
    sketchUpPending.current = true;
    setSketchUpSyncing(true);
    const fromMax = ticket.provider === '3ds-max';
    const fromBlender = ticket.provider === 'blender';
    const label = fromMax ? '3ds Max' : fromBlender ? 'Blender' : 'SketchUp';
    setSketchUpNotice(t(`正在接收 ${label} 场景…`, `Receiving scene from ${label}…`));
    try {
      if (ticket.error) throw new Error(ticket.error);
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      if (!await saveCurrentProject()) throw new Error(t(`当前项目保存失败，请保存后在 ${label} 重新发送。`, `Failed to save current project. Please save first and resend from ${label}.`));
      const response = await fetch(fromMax ? '/api/3ds-max/import' : fromBlender ? '/api/blender/import' : '/api/sketchup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ticket.id, initialWorkspace: createEmptyWorkspace(promptPresetCatalog?.defaults) }),
      });
      const result = await readApiResponse<{ projectId: string; updated: boolean; needsRebind: boolean }>(response);
      await openProject(result.projectId, { updateUrl: true, skipSave: true });
      void loadProjects();
      const detail = result.needsRebind ? t(' 模型已变更，请重新绑定局部材质区域。', ' Scene geometry changed — please rebind local material regions.') : '';
      setSketchUpNotice(t(
        `${label} 项目已${result.updated ? '更新' : '导入'}。${detail}`,
        `${label} scene ${result.updated ? 'updated' : 'imported'}.${detail}`,
      ));
    } catch (error) {
      await desktop.dismissSketchUp(ticket.id, ticket.provider).catch(() => {});
      setSketchUpNotice(error instanceof Error ? tr(error.message) : t(`${label} 同步失败，请重试。`, `${label} sync failed. Please try again.`));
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
    let receiving = false;
    let queued = false;
    let pendingSeq = 0;
    const receiveViewport = async (seq?: number) => {
      if (seq !== undefined) pendingSeq = Math.max(pendingSeq, seq);
      if (disposed || document.hidden || (seq !== undefined && seq <= dccLiveSeqRef.current)) return;
      if (receiving) {
        queued = true;
        return;
      }
      receiving = true;
      try {
        do {
          queued = false;
          const frameRes = await fetch('/api/dcc/viewport/latest');
          if (!frameRes.ok) break;
          const payload = await frameRes.json() as { frame?: DccLiveFrame | null };
          if (payload?.frame && !disposed && payload.frame.seq > dccLiveSeqRef.current) {
            const cam = payload.frame.camera;
            const camSig = cam ? JSON.stringify([cam.position, cam.target, cam.fov]) : '';
            if (camSig && dccLastCameraSigRef.current && dccLastCameraSigRef.current !== camSig) {
              setDccCameraChangedNotice(true);
            }
            if (camSig) dccLastCameraSigRef.current = camSig;
            dccLiveSeqRef.current = payload.frame.seq;
            // Ensure a real local project is open so renders, material pins, and Infinite Canvas are persisted to disk.
            if (!currentProjectIdRef.current && !dccAutoProjectBusyRef.current) {
              dccAutoProjectBusyRef.current = true;
              try {
                const providerLabel = payload.frame.provider === '3ds-max'
                  ? '3ds Max'
                  : payload.frame.provider === 'blender'
                    ? 'Blender'
                    : 'SketchUp';
                const sceneLabel = (payload.frame.sceneName || '').trim() || tGlobal('视口同步', 'Viewport Sync');
                const liveProjectName = `${providerLabel} · ${sceneLabel}`.slice(0, 80);
                const existing = dccProjectsRef.current.find((p) => p.name === liveProjectName);
                if (existing && dccOpenProjectRef.current) {
                  await dccOpenProjectRef.current(existing.id, { updateUrl: true });
                } else if (dccCreateProjectRef.current) {
                  await dccCreateProjectRef.current(liveProjectName, { openAfterCreate: true });
                }
              } finally {
                dccAutoProjectBusyRef.current = false;
              }
            }
            if (!disposed) {
              setDccLiveFrame(payload.frame);
              setDccLiveActive(true);
              setActivePage('config');
              setProjectScreen('workspace');
            }
          }
        } while (queued && !disposed);
      } catch {
        // A new frame or restoring the window will retry a transient failure.
      } finally {
        receiving = false;
      }
    };
    const unsubscribe = desktop.onDccViewport?.(seq => { void receiveViewport(seq); });
    const onVisible = () => {
      if (!document.hidden && (!dccLiveSeqRef.current || pendingSeq > dccLiveSeqRef.current)) void receiveViewport();
    };
    document.addEventListener('visibilitychange', onVisible);
    void receiveViewport();
    return () => {
      disposed = true;
      unsubscribe?.();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isTrialLocked]);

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
      const referenceWithAnnotations = await bakeAnnotationsOnLiveImage(referenceWithPins, activeViewportAnnotations, processed.crop);
      setGuidePreview({
        referenceImage: referenceWithAnnotations,
        ...(lineartImage ? { lineartImage } : {}),
        ...(depthImage ? { depthImage } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('控制图预览生成失败。', 'Failed to generate control map preview.'));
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

  const bindMirrorMaterial = (tone: MirrorTone = 'silver') => {
    if (!selectedMaterialRegions.length) return;
    const meta = MIRROR_TONE_META[tone];
    const swatch = createMirrorSwatch(tone);
    const isPinTarget = selectedMaterialRegions.some((r) => r.meshPath.startsWith('dcc-pin:'));
    const maskImage = isPinTarget ? '' : (viewportRef.current?.captureMaterialMask(selectedMaterialRegions) ?? '');
    const binding: MaterialBinding = {
      id: crypto.randomUUID(),
      category: 'hard',
      regions: selectedMaterialRegions,
      referenceImage: swatch,
      maskImage,
      weight: 0.9,
      mirrorTone: tone,
      objectName: t(`镜面（${meta.zh}）`, `Mirror (${meta.en})`),
      instruction: t(meta.promptZh, meta.promptEn),
    };
    setActiveMaterialCategory('hard');
    setMaterialBindings((items) => [...items.slice(0, MAX_MATERIAL_BINDINGS - 1), binding]);
    setSelectedMaterialRegions([]);
    setHighlightedBindingId(binding.id);
    setRegionDialogBindingId(binding.id);
  };

  const updateMaterialBindingMirrorTone = (bindingId: string, nextTone: MirrorTone | '') => {
    setMaterialBindings((items) => items.map((item) => {
      if (item.id !== bindingId) return item;
      if (!nextTone) {
        return { ...item, mirrorTone: undefined };
      }
      const meta = MIRROR_TONE_META[nextTone];
      return {
        ...item,
        category: 'hard',
        mirrorTone: nextTone,
        referenceImage: createMirrorSwatch(nextTone),
        objectName: t(`镜面（${meta.zh}）`, `Mirror (${meta.en})`),
        instruction: t(meta.promptZh, meta.promptEn),
      };
    }));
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
      instruction: t(`纯色材质，主色调 ${hex}`, `Solid color material, primary hex ${hex}`),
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
      const nextInstruction = /(?:主色调|primary hex)\s*#[0-9A-Fa-f]{6}/i.test(item.instruction)
        ? item.instruction.replace(/(?:主色调|primary hex)\s*#[0-9A-Fa-f]{6}/i, t(`主色调 ${hex.toUpperCase()}`, `primary hex ${hex.toUpperCase()}`))
        : item.instruction.trim()
          ? t(`${item.instruction.trim()}，主色调 ${hex.toUpperCase()}`, `${item.instruction.trim()}, primary hex ${hex.toUpperCase()}`)
          : t(`纯色材质，主色调 ${hex.toUpperCase()}`, `Solid color material, primary hex ${hex.toUpperCase()}`);
      return { ...item, referenceImage: swatch, instruction: nextInstruction };
    }));
  };

  const renameMaterialRegionLabel = (bindingId: string, targetRegion: MaterialRegion, nextLabel: string) => {
    const stripSolid = (s: string) => s.replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i, '');
    setMaterialBindings((items) => items.map((binding) => {
      if (binding.id !== bindingId) return binding;
      const prevName = (binding.objectName ?? '').trim();
      const prevRegionLabel = (targetRegion.label ?? '').trim();
      const nextRegions = binding.regions.map((r) => (
        isSameMaterialRegion(r, targetRegion) ? { ...r, label: nextLabel } : r
      ));
      const isFirst = binding.regions.length > 0 && isSameMaterialRegion(binding.regions[0], targetRegion);
      const cleanedInst = stripSolid(binding.instruction).trim();
      const syncInst = isFirst && (!cleanedInst || cleanedInst === prevName || cleanedInst === prevRegionLabel);
      return {
        ...binding,
        regions: nextRegions,
        objectName: isFirst ? nextLabel : (binding.objectName ?? nextRegions[0]?.label),
        ...(syncInst ? { instruction: nextLabel } : {}),
      };
    }));
  };

  const mergeMaterialBindingInto = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setMaterialBindings((items) => {
      const source = items.find((b) => b.id === sourceId);
      const target = items.find((b) => b.id === targetId);
      if (!source || !target) return items;
      const anchorPin = target.regions.find((r) => r.meshPath.startsWith('dcc-pin:'));
      const anchorX = anchorPin?.pinLabelX;
      const anchorY = anchorPin?.pinLabelY;
      const mergedRegions = dedupeMaterialRegions([...target.regions, ...source.regions]).map((r) => (
        r.meshPath.startsWith('dcc-pin:') && typeof anchorX === 'number' && typeof anchorY === 'number'
          ? { ...r, pinLabelX: anchorX, pinLabelY: anchorY }
          : r
      ));
      const tName = (target.objectName ?? '').trim();
      const sName = (source.objectName ?? '').trim();
      const mergedName = tName && sName && tName !== sName ? `${tName} / ${sName}` : (tName || sName || undefined);
      const tInst = target.instruction.trim();
      const sInst = source.instruction.trim();
      const mergedInst = tInst && sInst && tInst !== sInst ? `${tInst}；${sInst}` : (tInst || sInst);
      return items
        .filter((b) => b.id !== sourceId)
        .map((b) => (b.id === targetId ? {
          ...b,
          objectName: mergedName,
          regions: mergedRegions,
          referenceImage: b.referenceImage || source.referenceImage,
          instruction: mergedInst,
        } : b));
    });
    setHighlightedBindingId(targetId);
    setRegionDialogBindingId((prev) => (prev === sourceId ? targetId : prev));
  };

  const handleSplitLivePinGroup = (bindingId: string) => {
    setMaterialBindings((items) => {
      const target = items.find((b) => b.id === bindingId);
      if (!target) return items;
      const pinRegions = target.regions.filter((r) => r.meshPath.startsWith('dcc-pin:'));
      if (pinRegions.length <= 1) return items;
      const nonPinRegions = target.regions.filter((r) => !r.meshPath.startsWith('dcc-pin:'));
      const next: MaterialBinding[] = [];
      for (const item of items) {
        if (item.id !== bindingId) {
          next.push(item);
          continue;
        }
        pinRegions.forEach((region, index) => {
          const rx = region.pinX ?? 0.5;
          const ry = region.pinY ?? 0.5;
          const resetRegion: MaterialRegion = {
            ...region,
            pinLabelX: Math.min(0.9, Math.max(0.02, rx - 0.02)),
            pinLabelY: Math.max(0.03, ry - 0.08),
          };
          next.push({
            ...item,
            id: index === 0 ? item.id : crypto.randomUUID(),
            regions: index === 0 ? [...nonPinRegions, resetRegion] : [resetRegion],
          });
        });
      }
      return next;
    });
  };

  const handleMoveLivePinGroupLabel = (bindingId: string, labelX: number, labelY: number) => {
    setMaterialBindings((items) => items.map((binding) => (
      binding.id === bindingId
        ? {
          ...binding,
          regions: binding.regions.map((r) => (
            r.meshPath.startsWith('dcc-pin:') ? { ...r, pinLabelX: labelX, pinLabelY: labelY } : r
          )),
        }
        : binding
    )));
  };

  const handleRenameLivePin = (bindingId: string, text: string) => {
    const stripSolid = (s: string) => s.replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i, '');
    setMaterialBindings((items) => items.map((binding) => {
      if (binding.id !== bindingId) return binding;
      const prevName = (binding.objectName ?? '').trim();
      const cleanedInst = stripSolid(binding.instruction).trim();
      const prevFirstLine = cleanedInst.split(/\r?\n/)[0].trim();
      const syncInst = !cleanedInst
        || cleanedInst === prevName
        || (!prevName && cleanedInst === prevFirstLine && !cleanedInst.includes('\n'));
      const nextRegions = binding.regions.map((r, idx) => (
        idx === 0 && r.meshPath.startsWith('dcc-pin:') && text.trim()
          ? { ...r, label: text.trim() }
          : r
      ));
      return {
        ...binding,
        objectName: text,
        instruction: syncInst ? text : binding.instruction,
        regions: nextRegions,
      };
    }));
  };

  const handleDeleteLivePin = (bindingId: string) => {
    setMaterialBindings((items) => items.filter((b) => b.id !== bindingId));
    setHighlightedBindingId((prev) => (prev === bindingId ? null : prev));
    setRegionDialogBindingId((prev) => (prev === bindingId ? null : prev));
  };

  const placeViewportPin = (normX: number, normY: number, additive = false) => {
    if (!isMaterialBindingMode) return;
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return;

    const h = normX < 0.33 ? t('左侧', 'Left') : normX > 0.67 ? t('右侧', 'Right') : t('中央', 'Center');
    const v = normY < 0.33 ? t('上部', 'Top') : normY > 0.67 ? t('下部', 'Bottom') : t('中部', 'Mid');
    const pinRegion: MaterialRegion = {
      meshPath: `dcc-pin:${crypto.randomUUID()}`,
      materialIndex: 0,
      label: t(`编号点位（${h}${v}）`, `Pin (${v}-${h})`),
      pinX: normX,
      pinY: normY,
      pinLabelX: Math.min(0.9, Math.max(0.02, normX - 0.02)),
      pinLabelY: Math.max(0.03, normY - 0.08),
    };
    if (additive && highlightedBindingId) {
      const target = materialBindings.find((b) => b.id === highlightedBindingId && b.regions.some((r) => r.meshPath.startsWith('dcc-pin:')));
      if (target) {
        const anchor = target.regions.find((r) => r.meshPath.startsWith('dcc-pin:'));
        const alignedPin: MaterialRegion = anchor
          ? { ...pinRegion, pinLabelX: anchor.pinLabelX ?? pinRegion.pinLabelX, pinLabelY: anchor.pinLabelY ?? pinRegion.pinLabelY }
          : pinRegion;
        setMaterialBindings((items) => items.map((b) => (
          b.id === target.id ? { ...b, regions: [...b.regions, alignedPin] } : b
        )));
        return;
      }
    }
    const newId = crypto.randomUUID();
    const newBinding: MaterialBinding = {
      id: newId,
      cameraId: viewedCameraId || undefined,
      category: activeMaterialCategory,
      regions: [pinRegion],
      referenceImage: '',
      maskImage: '',
      weight: 1,
      instruction: '',
    };
    setMaterialBindings((items) => [...items, newBinding]);
    setSelectedMaterialRegions([]);
    setHighlightedBindingId(newId);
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
    placeViewportPin(normX, normY, event.ctrlKey || event.metaKey || event.shiftKey);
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
    setMaterialBindings((items) => items.filter((b) => !(isAnnotationForActiveCamera(b) && b.regions.some((r) => r.meshPath.startsWith('dcc-pin:')))));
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
      setError(t('请先打开 3D 模型视口再记录运镜关键帧。', 'Open a 3D model viewport before generating motion keyframes.'));
      return;
    }
    const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === config.presetId) ?? CAMERA_MOTION_PRESETS[0];
    const isFull360 = config.presetId === 'orbit' && config.orbitAngle === 360;
    const baseName = config.presetId === 'orbit'
      ? `${motionLabelWithDirection(preset, config.direction)} ${config.orbitAngle ?? 60}°`
      : motionLabelWithDirection(preset, config.direction);
    const count = config.keyframeCount;
    const stops = Array.from({ length: count }, (_, idx) => {
      const rawT = isFull360 ? idx / count : (count <= 1 ? 0 : idx / (count - 1));
      const tag = idx === 0
        ? t('起点', 'Start')
        : (!isFull360 && idx === count - 1)
          ? t('终点', 'End')
          : isFull360
            ? `${Math.round(rawT * 360)}°`
            : t(`第${idx + 1}帧`, `Frame ${idx + 1}`);
      return { t: rawT, tag };
    });
    const baseFrame = viewedCamera?.frame ?? selectedCamera?.frame ?? { mode: 'preset' as const, preset: '16:9' as const, width: 1920, height: 1080 };

    const created: RenderCamera[] = stops.map(({ t: rawT, tag }) => {
      const pose = sampleCameraMotionPose(anchor.state, anchor.target, anchor.sceneRadius, config, rawT);
      return normalizeRenderCamera({
        ...anchor.state,
        position: pose.position,
        quaternion: pose.quaternion,
        target: pose.target,
        nearClip: pose.nearClip,
        id: crypto.randomUUID(),
        name: `${baseName} · ${tag}`,
        frame: { ...baseFrame },
        targetLocks: { sameHeight: false, sameX: false },
      });
    });

    setCameras((items) => [...items, ...created]);
    if (created[0]) setSelectedCameraId(created[0].id);
    setSketchUpNotice(t(
      `已记录「${baseName}」的 ${created.length} 个关键帧机位（可在左侧相机列表依次查看或出图）`,
      `Created ${created.length} keyframe cameras for "${baseName}" (select them in the Cameras panel to view or render)`,
    ));
  };

  const motionVideoExportPoints = trialStatus.license?.state === 'active'
    ? (typeof trialStatus.features?.motionVideoPoints === 'number' ? trialStatus.features.motionVideoPoints : 10)
    : 0;

  const handleRecordMotionVideo = async (
    config: CameraMotionConfig,
    style: MotionVideoStyle,
    durationSec: number,
    videoPrompt: string,
  ) => {
    if (!viewportRef.current || motionRecording) return;
    if (!currentProjectId) {
      setError(t('请先打开或保存一个本地 3D 项目，再录制运镜视频到画布。', 'Open or save a local 3D project before recording motion video to the canvas.'));
      return;
    }
    if (motionVideoExportPoints > 0 && desktop?.chargeTrialFeature) {
      const currentBalance = trialStatus.license?.balancePoints ?? 0;
      if (currentBalance < motionVideoExportPoints) {
        setError(t(
          `积分不足：导入 3D 运镜视频到画布需 ${motionVideoExportPoints} 积分，当前余额 ${currentBalance} 积分。`,
          `Insufficient credits: exporting 3D motion video requires ${motionVideoExportPoints} pts (balance: ${currentBalance} pts).`,
        ));
        return;
      }
    }
    const recordingProjectId = currentProjectId;
    setMotionRecording(true);
    setMotionProgress(0);
    setError(null);
    try {
      const { blob, aspectRatio } = await viewportRef.current.recordCameraMotionVideo(
        config,
        { style, durationSec },
        (rawT) => setMotionProgress(rawT),
      );
      if (activeProjectRef.current?.id && activeProjectRef.current.id !== recordingProjectId) {
        throw new Error(t('录制期间项目已切换，已取消导出以避免扣费错位。', 'Project changed during recording; export cancelled to avoid billing mismatch.'));
      }
      const videoDataUrl = await blobAsDataUrl(blob);
      const res = await fetch('/api/3d/motion-video/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: recordingProjectId, videoDataUrl }),
      });
      const saved = await readApiResponse<{ videoUrl: string; assetId: string }>(res);

      const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === config.presetId) ?? CAMERA_MOTION_PRESETS[0];
      const baseName = config.presetId === 'orbit'
        ? `${motionLabelWithDirection(preset, config.direction)} ${config.orbitAngle ?? 60}°`
        : motionLabelWithDirection(preset, config.direction);
      const styleLabel = style === 'clay' ? t('白模参考', 'Clay Guide') : style === 'depth' ? t('深度视频', 'Depth Pass') : t('带材质参考', 'Textured Guide');
      if (motionVideoExportPoints > 0 && desktop?.chargeTrialFeature) {
        await desktop.chargeTrialFeature({
          feature: 'motion_video_export',
          label: t(`3D 运镜导入画布 · ${baseName} (${durationSec}s)`, `3D Motion Video · ${baseName} (${durationSec}s)`),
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
      setSketchUpNotice(t(
        `已保存「${newVideoNode.title}」到无限画布，切到「画布」即可播放、下载或作为视频参考！`,
        `Saved "${newVideoNode.title}" to Canvas — switch to the Canvas tab to preview, download, or feed into Video Generation!`,
      ));
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('录制运镜视频失败。', 'Failed to record camera motion video.'));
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
    if (!requireAuth(tGlobal('登录后才能创建 3D 项目', 'Sign in to create 3D projects'))) return;
    const projectName = name.trim() || tGlobal('未命名项目', 'Untitled Project');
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
        return project.id;
      }
      setProjectScreen('home');
      return project.id;
    } catch (createError) {
      setProjectError(createError instanceof Error ? trGlobal(createError.message) : tGlobal('无法创建项目。', 'Failed to create project.'));
      setProjectScreen('home');
      return null;
    }
  }, [openProject, promptPresetCatalog?.defaults, requireAuth, saveCurrentProject, updateProjectSummary]);

  useEffect(() => {
    const handleParentMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const message = event.data;
      if (!message || typeof message !== 'object' || message.type !== 'threesi:create-3d-project') return;
      void createProjectCardFromParent(typeof message.name === 'string' ? message.name : tGlobal('未命名项目', 'Untitled Project'));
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
      if (params.get('projectId') || params.get('newProjectName')) openAuthDialog(tGlobal('登录后才能打开 3D 项目', 'Sign in to open 3D projects'));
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
      setProjectError(renameError instanceof Error ? trGlobal(renameError.message) : tGlobal('无法重命名项目。', 'Failed to rename project.'));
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
      setProjectError(deleteError instanceof Error ? trGlobal(deleteError.message) : tGlobal('无法删除项目。', 'Failed to delete project.'));
    }
  }, []);

  dccProjectsRef.current = projects;
  dccOpenProjectRef.current = openProject;
  dccCreateProjectRef.current = createProjectCardFromParent;

  const returnToProjectHome = useCallback(async () => {
    if (desktop) {
      if (!await flushDesktopProject()) return;
      activeProjectRef.current = null;
      isWorkspaceReadyRef.current = false;
      currentProjectIdRef.current = null;
      setCurrentProjectId(null);
      setDccLiveActive(false);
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

  const parentFolderOf = (folder: string) => {
    const cleaned = folder.replace(/[\\/]+$/, '');
    const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
    return idx > 2 ? cleaned.slice(0, idx) : '';
  };

  const normalizeWinDir = (p: string) => p.trim().replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();

  const resolveCurrentProjectFolders = () => {
    const id = currentProjectIdRef.current || currentProjectId;
    const matched = id ? projects.find((p) => p.id === id) : undefined;
    const projectFolder = (matched?.storageFolder || '').trim();
    const rawParent = projectFolder ? parentFolderOf(projectFolder) : '';
    const defaultRoot = (desktopPreferences?.folder || '').trim();
    const isParentDefaultRoot = Boolean(rawParent && defaultRoot && normalizeWinDir(rawParent) === normalizeWinDir(defaultRoot));
    const projectParentFolder = isParentDefaultRoot ? projectFolder : rawParent;
    return { projectFolder, projectParentFolder };
  };

  const projectForAgent = () => {
    const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
    if (!currentProjectId) {
      return {
        inProject: false,
        activeView: workspaceModal || 'home',
        ...(desktopPreferences?.folder ? { defaultWorkspaceFolder: desktopPreferences.folder } : {}),
        projects: projects.slice(0, 40).map((p) => ({
          id: p.id,
          name: p.name,
          ...(p.storageFolder ? { projectFolder: p.storageFolder } : {}),
        })),
      };
    }
    const canvasSummary = (activePage === 'output' || canvasOpened)
      ? (canvasApiRef.current?.getCanvasStateSummary?.() ?? null)
      : null;
    const hasCanvasNodes = Boolean(
      canvasSummary && (
        (Array.isArray(canvasSummary.nodes) && canvasSummary.nodes.length > 0)
        || (Array.isArray(canvasSummary.floorplanPanels) && canvasSummary.floorplanPanels.length > 0)
      ),
    );
    return {
      inProject: true,
      activeView: workspaceModal || (activePage === 'output' ? 'canvas' : '3d'),
      name: currentProjectName,
      ...(projectFolder ? { projectFolder } : {}),
      ...(projectParentFolder && projectParentFolder !== projectFolder ? { projectParentFolder } : {}),
      hasModel: Boolean(modelBlob || sketchUpLink?.nativeAssetId),
      ...(sceneObjects.length > 0 ? { objects: sceneObjects.length } : {}),
      camera: viewedCamera
        ? {
            id: viewedCamera.id,
            name: viewedCamera.name,
            focalLength: viewedCamera.focalLength,
            twoPoint: viewedCamera.projectionMode === 'two-point',
            framePreset: viewedCamera.frame?.preset || '16:9',
          }
        : null,
      ...(cameras.length > 0
        ? {
            cameras: cameras.map((c) => ({
              id: c.id,
              name: c.name,
              focalLength: c.focalLength,
              twoPoint: c.projectionMode === 'two-point',
              active: c.id === viewedCameraId,
            })),
          }
        : {}),
      ...(prompt.trim() ? { prompt } : {}),
      promptMode,
      generationMode: promptSelections.generationMode,
      finalImageSize,
      ...(materialBindings.length > 0
        ? {
            materialGroups: materialBindings.map((binding) => ({
              id: binding.id,
              objectName: binding.objectName,
              category: binding.category,
              ...(binding.hidden ? { hidden: true } : {}),
              ...(binding.mirrorTone ? { mirrorTone: binding.mirrorTone } : {}),
              ...(binding.instruction ? { instruction: binding.instruction } : {}),
            })),
          }
        : {}),
      ...(currentCameraAnnotations.texts.length > 0
        ? {
            viewportCallouts: currentCameraAnnotations.texts.map((item) => ({
              id: item.id,
              text: item.text,
              targetX: Number((item.targetX ?? item.x).toFixed(3)),
              targetY: Number((item.targetY ?? item.y).toFixed(3)),
              ...(item.hidden ? { hidden: true } : {}),
            })),
          }
        : {}),
      ...(styleReference ? { hasStyleReference: true } : {}),
      ...(history.length > 0 ? { resultCount: history.length } : {}),
      ...(selectedCanvasImage ? { canvasSelection: { title: selectedCanvasImage.title } } : {}),
      ...(hasCanvasNodes ? { canvas: canvasSummary } : {}),
    };
  };

  const ensureCanvasApi = async () => {
    setWorkspaceModal(null);
    setCanvasOpened(true);
    setActivePage('output');
    const deadline = Date.now() + 3500;
    while (!canvasApiRef.current && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    if (!canvasApiRef.current) {
      throw new Error(t('无限画布正在初始化，请稍后重试。', 'Infinite Canvas is still initializing, please retry in a moment.'));
    }
    return canvasApiRef.current;
  };

  const launchCanvasWorkflowFromCommunity = (workflowId: string, meta?: { title?: string }) => {
    if (!currentProjectId) return;
    void (async () => {
      try {
        const api = await ensureCanvasApi();
        if (workflowId === 'floorplan') {
          await api.spawnFloorplanPanel({ label: meta?.title || t('彩平图工作流', 'Colored Floor Plan') });
        }
      } catch (err) {
        setProjectError(err instanceof Error ? err.message : t('无法打开画布工作流。', 'Unable to open canvas workflow.'));
      }
    })();
  };

  const agentContext = async (includeImages: boolean) => {
    if (isOptimizingModel || desktopRenderPending.current || desktopAnalysisPending.current || canvasJobPending.current) {
      throw new Error(t('请等待当前任务完成后再使用助手。', 'Please wait for the active task to finish before using 3SI Agent.'));
    }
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
        if (!ctx) throw new Error(t('无法读取视口截图。', 'Unable to capture viewport snapshot.'));
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.82);
      } finally { bitmap.close(); }
    };
    const latestLiveFrame = dccLiveFrameRef.current ?? dccLiveFrame;
    const liveActive = Boolean((dccLiveActive || !currentProjectIdRef.current) && latestLiveFrame?.image);
    if (liveActive && latestLiveFrame?.image) {
      try {
        images.viewport = await resize(latestLiveFrame.image);
      } catch {
        // Fallback if live viewport image cannot be decoded.
      }
    } else if (currentProjectIdRef.current && (modelBlob || sketchUpLink?.nativeAssetId || sceneObjects.length || backgroundBlob)) {
      try {
        const inputs = viewportRef.current?.captureRenderInputs({ depth: false, normal: false, lineart: false, colorBlocks: false }, 1280);
        if (inputs?.referenceImage) images.viewport = inputs.referenceImage;
      } catch {
        // The reference image is usable while the new project's viewport initializes.
      }
    }
    if (currentProjectIdRef.current && styleReference?.image) images.styleReference = await resize(styleReference.image);
    return {
      context: {
        ...projectForAgent(),
        viewportAvailable: Boolean(images.viewport),
        liveViewportActive: liveActive,
        ...(liveActive && latestLiveFrame ? { liveProvider: latestLiveFrame.provider, liveSceneName: latestLiveFrame.sceneName } : {}),
      },
      images,
    };
  };

  const importAgentAttachments = async (attachments: AgentAttachment[], signal: AbortSignal) => {
    const active = activeProjectRef.current;
    if (!desktop || !active || !isWorkspaceReadyRef.current) throw new Error(t('请先打开一个本地项目。', 'Please open a local project first.'));
    const modelFile = attachments.find((item) => item.kind === 'model')?.file;
    const imageFile = attachments.find((item) => item.kind === 'styleReference')?.file;
    const createProject = Boolean(modelFile && (modelBlob || sketchUpLink?.nativeAssetId || sceneObjects.length));
    const name = modelFile?.name.replace(/\.glb$/i, '').trim() || t('导入的模型', 'Imported Model');
    const updatedAt = new Date().toISOString();
    const target = createProject ? { id: crypto.randomUUID(), name, createdAt: updatedAt } : active;
    const workspace = createProject ? createEmptyWorkspace(promptPresetCatalog?.defaults) : collectWorkspace();

    const reference = imageFile ? await readStyleReferenceFile(await validateReferenceImage(imageFile), workspace.styleReferenceWeight) : null;
    signal.throwIfAborted();
    const optimized = modelFile ? await optimizeModelFile(modelFile, signal) : null;
    if (optimized) { workspace.modelBlob = optimized.model; delete workspace.sketchUpLink; delete workspace.viewportEdits; }
    if (reference) {
      workspace.styleReference = reference;
      workspace.stylePromptAnalysisDraft = null;
    }

    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    await desktopSaveQueue.current;
    signal.throwIfAborted();
    const summary = await projectRepository.saveProject({ ...target, updatedAt, workspace }).catch((error: unknown) => {
      throw new Error(t(
        `保存导入结果失败，请检查项目目录可写和剩余空间后重试。${error instanceof Error ? ` ${error.message}` : ''}`,
        `Failed to save imported assets. Check folder permissions and free disk space.${error instanceof Error ? ` ${error.message}` : ''}`,
      ));
    });
    updateProjectSummary(summary);
    const imported = attachments.map(({ file }) => file.name).join(t('、', ', '));
    if (createProject) {
      return {
        projectId: summary.id,
        content: t(`已导入 ${imported}，并保存为新项目「${summary.name}」。`, `Imported ${imported} and saved as new project "${summary.name}".`),
      };
    }

    activeProjectRef.current = { ...active, updatedAt };
    flushSync(() => {
      if (optimized) {
        resetViewportEdits();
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
    return { content: t(`已导入 ${imported}，并保存到当前项目。`, `Imported ${imported} into the current project.`) };
  };

  const openAgentProject = async (id: string) => {
    if (!await flushDesktopProject()) return;
    await openProject(id, { updateUrl: true, skipSave: true });
    if (activeProjectRef.current?.id === id) setAgentOpen(true);
  };

  const importAgentSketchUpPath = async (file: string, name: string, signal: AbortSignal, status: (text: string) => void, projectParentToken?: string) => {
    const active = activeProjectRef.current;
    if (!desktop || sketchUpPending.current || (active && !isWorkspaceReadyRef.current)) throw new Error(t('项目库正在忙，请稍后重试。', 'Project library is busy. Please try again shortly.'));
    const stages: Record<string, string> = {
      reading: t('读取模型', 'Reading SKP model'),
      geometry: t('处理几何和贴图', 'Processing geometry & textures'),
      opening: t('正在打开 SketchUp', 'Opening SketchUp'),
      exporting: t('正在导出模型和贴图', 'Exporting model & textures'),
      saving: t('保存项目', 'Saving project'),
    };
    let result: { projectId: string; updated: boolean; needsRebind?: boolean; cached?: boolean; warnings?: string[]; usedExistingLocation?: boolean } | undefined;
    sketchUpPending.current = true;
    try {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      if (!await saveCurrentProject()) throw new Error(t('当前项目保存失败，请保存后重试。', 'Failed to save current project. Please save and retry.'));
      signal.throwIfAborted();
      const response = await fetch('/api/sketchup/import-path', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ file, projectId: active?.id ?? null, projectParentToken, initialWorkspace: createEmptyWorkspace(promptPresetCatalog?.defaults) }),
      });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, t('无法启动 SketchUp 导入。', 'Failed to start SketchUp import.')));
      if (!response.body) throw new Error(t('无法读取 SketchUp 导入进度。', 'Unable to read SketchUp import progress.'));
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
      if (!result) throw new Error(t('SketchUp 导入未完成，请重试。', 'SketchUp import did not complete. Please try again.'));
      if (active && result.projectId === active.id) {
        // Refresh before autosave resumes so the previous model cannot overwrite the new import.
        isWorkspaceReadyRef.current = false;
        try {
          const updated = await projectRepository.loadProject(active.id);
          if (!updated) throw new Error(t('项目不存在。', 'Project not found.'));
          activeProjectRef.current = { ...active, updatedAt: updated.updatedAt };
          flushSync(() => { applyWorkspace(updated.workspace); setAgentOpen(true); });
          isWorkspaceReadyRef.current = true;
        } catch {
          return { projectId: active.id, content: t(`已保存 ${name}。请点「打开项目」重新载入模型。`, `Saved ${name}. Click "Open Project" to reload the model.`) };
        }
      }
      await loadProjects();
      const detail = result.needsRebind ? t(' 模型已变更，请重新绑定局部材质区域。', ' Scene changed — please rebind local material regions.') : '';
      const warnings = result.warnings?.length ? t(` 有 ${result.warnings.length} 条材质提示，可在项目内查看。`, ` ${result.warnings.length} material note(s) available inside the project.`) : '';
      const locationNotice = result.usedExistingLocation ? t(' 已沿用项目原保存位置。', ' Kept existing project folder location.') : '';
      const actionWord = result.cached
        ? t('已复用缓存', 'Loaded from cache:')
        : result.updated
          ? t('已更新', 'Updated')
          : t('已导入', 'Imported');
      return { projectId: result.projectId, content: `${actionWord} ${name}.${locationNotice}${detail}${warnings}` };
    } finally {
      sketchUpPending.current = false;
    }
  };

  const importLibrarySkp = async (file: File, projectParentToken?: string) => {
    if (!desktop || manualSkp.current || agentPending.current) return;
    if (!/\.skp$/i.test(file.name)) { setSketchUpNotice(t('请一次选择一个 .skp 文件。', 'Please select one .skp file at a time.')); return; }
    const abort = new AbortController();
    manualSkp.current = abort;
    setSketchUpSyncing(true);
    setSketchUpNotice(t(`读取模型 · ${file.name}…`, `Reading model · ${file.name}…`));
    try {
      const result = await importAgentSketchUpPath(desktop.skpFilePath(file), file.name, abort.signal, setSketchUpNotice, projectParentToken);
      await openProject(result.projectId, { updateUrl: true });
      setSketchUpNotice(result.content);
    } catch (error) {
      setSketchUpNotice(abort.signal.aborted ? t('已取消导入。', 'Import cancelled.') : error instanceof Error ? tr(error.message) : t('导入失败。', 'Import failed.'));
    } finally {
      manualSkp.current = null;
      setSketchUpSyncing(false);
    }
  };

  const executeAgentTool = async (name: string, args: Record<string, unknown>, signal: AbortSignal) => {
    if (name === 'read_project') {
      const summary = projectForAgent();
      if (args.captureViewport === true) {
        const snap = await agentContext(true).catch(() => ({ images: {} as Record<string, string> }));
        const vp = typeof snap.images?.viewport === 'string' ? snap.images.viewport : '';
        return {
          ...summary,
          viewportCaptured: Boolean(vp),
          ...(vp ? { _visionImages: [vp] } : {}),
        };
      }
      return summary;
    }
    if (name === 'search_library') {
      const chatImages = Array.isArray(args.__chatImages) ? (args.__chatImages as string[]) : [];
      const saveIdx = Number(args.saveChatImageIndex);
      if (Number.isInteger(saveIdx) && saveIdx >= 1 && chatImages[saveIdx - 1]) {
        const saveName = typeof args.saveName === 'string' && args.saveName.trim() ? args.saveName.trim() : t('新材质贴图', 'New Texture');
        const saveCat = typeof args.category === 'string' && args.category !== 'all' ? args.category : 'texture';
        const saveRes = await fetch('/api/desktop/library', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            ...(currentProjectId && args.scope !== 'global' ? { projectId: currentProjectId } : {}),
            name: saveName,
            category: saveCat,
            tags: Array.isArray(args.saveTags) ? args.saveTags : [],
            imageDataUrl: chatImages[saveIdx - 1],
          }),
        });
        const savedData = await saveRes.json().catch(() => ({}));
        if (!saveRes.ok) throw new Error(savedData.error || t('保存材质到项目库失败。', 'Failed to save asset to library.'));
        return { ok: true, saved: savedData.item };
      }
      const scopeMode = typeof args.scope === 'string' ? args.scope : 'auto';
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const category = typeof args.category === 'string' ? args.category : 'all';
      type LibRaw = { id: string; name: string; category: string; tags?: string[]; promptText?: string; imageUrl?: string; scope?: string };
      const fetchScope = async (pid: string) => {
        const qs = pid ? `?projectId=${encodeURIComponent(pid)}` : '';
        const res = await fetch('/api/desktop/library' + qs, { signal });
        if (!res.ok) return [] as LibRaw[];
        const d = await res.json() as { items?: LibRaw[] };
        return (Array.isArray(d.items) ? d.items : []).map((it) => ({ ...it, scope: pid ? 'project' : 'global' }));
      };
      let rawList: LibRaw[] = [];
      if (currentProjectId && scopeMode !== 'global') {
        rawList = await fetchScope(currentProjectId);
      }
      if (scopeMode === 'global' || (scopeMode === 'auto' && rawList.length < 40)) {
        const globalItems = await fetchScope('');
        rawList = [...rawList, ...globalItems];
      }
      const items = rawList
        .filter((item) => Boolean(item.imageUrl))
        .filter((item) => category === 'all' || item.category === category)
        .filter((item) => !query || item.name.toLowerCase().includes(query) || (item.tags ?? []).some((tag) => tag.toLowerCase().includes(query)))
        .slice(0, 40)
        .map(({ id, name: itemName, category: cat, tags, promptText, scope }) => ({
          id, name: itemName, category: cat, scope: scope || 'global', tags: tags ?? [], promptText: promptText || '',
        }));
      return { ok: true, count: items.length, projectLibraryActive: Boolean(currentProjectId), items };
    }
    if (name === 'annotate_live_viewport') {
      const isLiveMode = Boolean(dccLiveActive && dccLiveFrame);
      if (!isLiveMode && !currentProjectIdRef.current) {
        throw new Error(t('请先打开一个项目或手动同步视口后再自动标点。', 'Open a project or sync a viewport first.'));
      }
      const rawPins = Array.isArray(args.pins) ? args.pins as Array<{
        objectName: string; category: 'hard' | 'soft' | 'light_strip'; x: number; y: number;
        linePoints?: Array<{ x: number; y: number }>;
        instruction?: string; solidColor?: string; libraryItemId?: string;
      }> : [];
      if (!rawPins.length) throw new Error(t('未收到有效标注点位。', 'No valid annotation pins returned.'));

      const toViewportPt = (pt: { x: number; y: number }) => (
        !isLiveMode && viewportRef.current?.frameToViewportPoint
          ? viewportRef.current.frameToViewportPoint(pt.x, pt.y)
          : { x: Math.min(0.98, Math.max(0.02, pt.x)), y: Math.min(0.98, Math.max(0.02, pt.y)) }
      );
      const compactLabel = (raw: string) => {
        const cleaned = raw.replace(/[：:，,。；;（(].*$/, '').trim() || raw.trim();
        return cleaned.slice(0, 12);
      };

      // Optionally load library items (project library prioritized over global library)
      const libraryMap = new Map<string, { name: string; imageUrl: string; promptText?: string }>();
      if (rawPins.some((p) => p.libraryItemId)) {
        for (const qs of [currentProjectId ? `?projectId=${encodeURIComponent(currentProjectId)}` : null, ''].filter((v): v is string => v !== null)) {
          try {
            const libRes = await fetch('/api/desktop/library' + qs, { signal });
            if (libRes.ok) {
              const libData = await libRes.json() as { items?: Array<{ id: string; name: string; imageUrl?: string; promptText?: string }> };
              for (const item of libData.items ?? []) {
                if (item.id && item.imageUrl && !libraryMap.has(item.id)) {
                  libraryMap.set(item.id, { name: item.name, imageUrl: item.imageUrl, promptText: item.promptText });
                }
              }
            }
          } catch {}
        }
      }

      // Batch GPU pixel-ID picking once for all 3D material pins (exact match with viewport near-clip & two-point projection)
      const materialPinIndices: number[] = [];
      const materialPinCoords: Array<{ x: number; y: number }> = [];
      if (!isLiveMode) {
        rawPins.forEach((p, idx) => {
          if (p.category !== 'light_strip') {
            materialPinIndices.push(idx);
            materialPinCoords.push({ x: p.x, y: p.y });
          }
        });
      }
      const gpuPickMap = new Map<number, { regions: MaterialRegion[]; hitLabel: string | null }>();
      if (!isLiveMode && materialPinCoords.length) {
        const pickedList = viewportRef.current?.pickRegionsAtNormalizedPoints(materialPinCoords) ?? [];
        materialPinIndices.forEach((pinIdx, k) => {
          if (pickedList[k]) gpuPickMap.set(pinIdx, pickedList[k]);
        });
      }

      const placedLabels: Array<{ x: number; y: number }> = [];
      const pickNonOverlappingLabel = (tx: number, ty: number) => {
        const candidates = [
          { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.max(0.03, ty - 0.08) },
          { x: Math.min(0.86, Math.max(0.02, tx + 0.05)), y: Math.max(0.03, ty - 0.05) },
          { x: Math.min(0.86, Math.max(0.02, tx - 0.11)), y: Math.max(0.03, ty - 0.05) },
          { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.min(0.9, ty + 0.06) },
        ];
        for (const c of candidates) {
          if (!placedLabels.some((p) => Math.abs(p.x - c.x) < 0.09 && Math.abs(p.y - c.y) < 0.055)) {
            placedLabels.push(c);
            return c;
          }
        }
        const fallback = { x: Math.min(0.86, Math.max(0.02, tx - 0.03)), y: Math.max(0.03, ty - 0.08) };
        placedLabels.push(fallback);
        return fallback;
      };

      const newBindings: MaterialBinding[] = [];
      const newLightCallouts: ViewportTextAnnotation[] = [];
      const newLightStrokes: ViewportBrushStroke[] = [];
      const summary: Array<{
        pinNumber: number; objectName: string; category: string;
        matchedLibrary?: string; solidColor?: string; hitSurface?: string | null; mode: string;
      }> = [];
      for (let i = 0; i < rawPins.length; i += 1) {
        const pin = rawPins[i];
        let referenceImage = '';
        let instruction = pin.instruction?.trim() || '';
        let matchedLibrary: string | undefined;
        let solidColor: string | undefined;

        // Lighting annotations: NEVER bind to bottom material cards; draw warm lines for linear strips and compact callouts for pendant/wall lights
        if (pin.category === 'light_strip') {
          const validLine = Array.isArray(pin.linePoints)
            ? pin.linePoints.filter((pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y))
            : [];
          const shortText = compactLabel(pin.objectName);
          if (validLine.length >= 2) {
            const vpLine = validLine.map((pt) => toViewportPt(pt));
            newLightStrokes.push({
              id: crypto.randomUUID(),
              color: '#f59e0b',
              size: 4,
              points: vpLine,
              cameraId: viewedCameraId || undefined,
            });
            const mid = vpLine[Math.floor(vpLine.length / 2)];
            const lbl = pickNonOverlappingLabel(mid.x, mid.y);
            newLightCallouts.push({
              id: crypto.randomUUID(),
              text: shortText,
              x: lbl.x,
              y: lbl.y,
              targetX: mid.x,
              targetY: mid.y,
              color: '#f59e0b',
              fontSize: Math.max(12, Math.min(annotationFontSize, 15)),
              cameraId: viewedCameraId || undefined,
            });
            summary.push({ pinNumber: i + 1, objectName: shortText, category: 'light_strip', mode: 'light_line' });
          } else {
            const vpPt = toViewportPt({ x: pin.x, y: pin.y });
            const lbl = pickNonOverlappingLabel(vpPt.x, vpPt.y);
            newLightCallouts.push({
              id: crypto.randomUUID(),
              text: shortText,
              x: lbl.x,
              y: lbl.y,
              targetX: vpPt.x,
              targetY: vpPt.y,
              color: '#f59e0b',
              fontSize: Math.max(12, Math.min(annotationFontSize, 15)),
              cameraId: viewedCameraId || undefined,
            });
            summary.push({ pinNumber: i + 1, objectName: shortText, category: 'light_strip', mode: 'light_callout' });
          }
          continue;
        }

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
          if (!instruction) instruction = t(`纯色材质，主色调 ${solidColor}`, `Solid color material, primary hex ${solidColor}`);
          else if (!instruction.includes(solidColor)) instruction = t(`${instruction}，主色调 ${solidColor}`, `${instruction}, primary hex ${solidColor}`);
        }

        if (isLiveMode) {
          const lbl = pickNonOverlappingLabel(pin.x, pin.y);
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
          summary.push({ pinNumber: i + 1, objectName: pin.objectName, category: pin.category, matchedLibrary, solidColor, mode: 'live' });
        } else {
          // 3D Model Viewport Mode: GPU pixel-ID picked regions (100% aligned with near-clip & two-point projection)
          const picked = gpuPickMap.get(i);
          const pickedRegions = picked?.regions ?? [];
          if (pickedRegions.length > 0) {
            if (!referenceImage) {
              solidColor = '#E6E2DC';
              referenceImage = createSolidColorSwatch(solidColor);
            }
            const maskImage = viewportRef.current?.captureMaterialMask(pickedRegions) ?? '';
            newBindings.push({
              id: crypto.randomUUID(),
              category: pin.category === 'soft' ? 'soft' : 'hard',
              objectName: pin.objectName,
              source: 'agent',
              regions: pickedRegions,
              referenceImage,
              maskImage,
              weight: 0.85,
              instruction: instruction || pin.objectName,
            });
            summary.push({
              pinNumber: i + 1,
              objectName: pin.objectName,
              category: pin.category,
              matchedLibrary,
              solidColor,
              hitSurface: picked?.hitLabel ?? null,
              mode: '3d_gpu_pick',
            });
          } else {
            summary.push({
              pinNumber: i + 1,
              objectName: pin.objectName,
              category: pin.category,
              hitSurface: null,
              mode: '3d_miss',
            });
          }
        }
      }

      flushSync(() => {
        if (newBindings.length) {
          setMaterialBindings((prev) => {
            const kept = prev.filter((item) => !(item.source === 'agent' && !item.referenceImage));
            const room = Math.max(0, MAX_MATERIAL_BINDINGS - kept.length);
            return [...kept, ...newBindings.slice(0, room)];
          });
          setIsMaterialBindingMode(true);
        }
        if (newLightCallouts.length || newLightStrokes.length) {
          setViewportAnnotations((prev) => ({
            strokes: [...prev.strokes, ...newLightStrokes],
            texts: [...prev.texts, ...newLightCallouts],
          }));
        }
        setSelectedMaterialRegions([]);
        setDccCameraChangedNotice(false);
      });
      return {
        ok: true,
        count: newBindings.length,
        lightingLines: newLightStrokes.length,
        lightingCallouts: newLightCallouts.length,
        pins: summary,
      };
    }
    if (name === 'set_prompt') {
      const chatImages = Array.isArray(args.__chatImages) ? (args.__chatImages as string[]) : [];
      const styleChatIdx = Number(args.styleReferenceChatImageIndex);
      let nextStyleRef: StyleReference | null | undefined;
      if (args.clearStyleReference === true) {
        nextStyleRef = null;
      } else if (Number.isInteger(styleChatIdx) && styleChatIdx >= 1 && chatImages[styleChatIdx - 1]) {
        const resp = await fetch(chatImages[styleChatIdx - 1]);
        const blob = await resp.blob();
        const file = new File([blob], `style-ref-${styleChatIdx}.png`, { type: blob.type || 'image/png' });
        const w = typeof args.styleReferenceWeight === 'number' ? THREE.MathUtils.clamp(args.styleReferenceWeight, 0.05, 1) : styleReferenceWeight;
        nextStyleRef = await readStyleReferenceFile(file, w);
      } else if (typeof args.styleReferenceLibraryKeyword === 'string' && args.styleReferenceLibraryKeyword.trim()) {
        const kw = args.styleReferenceLibraryKeyword.trim().toLowerCase();
        type LibEntry = { name: string; imageUrl?: string; tags?: string[] };
        const list: LibEntry[] = [];
        for (const qs of [currentProjectId ? `?projectId=${encodeURIComponent(currentProjectId)}` : null, ''].filter((v): v is string => v !== null)) {
          try {
            const r = await fetch('/api/desktop/library' + qs, { signal });
            if (r.ok) list.push(...(((await r.json()) as { items?: LibEntry[] }).items ?? []));
          } catch {}
        }
        const hit = list.find((it) => it.imageUrl && (it.name.toLowerCase().includes(kw) || (it.tags ?? []).some((tg) => tg.toLowerCase().includes(kw))));
        if (hit?.imageUrl) {
          const r = await fetch(hit.imageUrl, { signal });
          if (r.ok) {
            const b = await r.blob();
            const f = new File([b], `${hit.name}.jpg`, { type: b.type || 'image/jpeg' });
            const w = typeof args.styleReferenceWeight === 'number' ? THREE.MathUtils.clamp(args.styleReferenceWeight, 0.05, 1) : styleReferenceWeight;
            nextStyleRef = await readStyleReferenceFile(f, w);
          }
        }
      }
      flushSync(() => {
        if (typeof args.prompt === 'string' && args.prompt.trim()) {
          setPrompt(args.prompt.slice(0, 12000));
        }
        if (args.promptMode === 'auto' || args.promptMode === 'manual') {
          setPromptMode(args.promptMode);
        }
        if (args.generationMode === 'normal_render' || args.generationMode === 'same_space_angles' || args.generationMode === 'same_style_spaces') {
          const gm = args.generationMode;
          setPromptSelections((prev) => ({ ...prev, generationMode: gm }));
        }
        if (args.structureGuides && typeof args.structureGuides === 'object') {
          const sg = args.structureGuides as Partial<StructureGuideOptions>;
          setStructureGuides((prev) => ({
            depth: typeof sg.depth === 'boolean' ? sg.depth : prev.depth,
            normal: typeof sg.normal === 'boolean' ? sg.normal : prev.normal,
            lineart: typeof sg.lineart === 'boolean' ? sg.lineart : prev.lineart,
            colorBlocks: typeof sg.colorBlocks === 'boolean' ? sg.colorBlocks : prev.colorBlocks,
          }));
        }
        if (nextStyleRef !== undefined) {
          setStyleReference(nextStyleRef);
        } else if (typeof args.styleReferenceWeight === 'number' && Number.isFinite(args.styleReferenceWeight)) {
          const w = THREE.MathUtils.clamp(args.styleReferenceWeight, 0.05, 1);
          setStyleReferenceWeight(w);
          setStyleReference((prev) => (prev ? { ...prev, weight: w } : null));
        }
        if (args.finalImageSize === '1K' || args.finalImageSize === '2K' || args.finalImageSize === '4K' || args.finalImageSize === '8K') {
          setFinalImageSize(args.finalImageSize);
        }
        if (args.displayMode === 'textured' || args.displayMode === 'shaded' || args.displayMode === 'wireframe' || args.displayMode === 'clay') {
          setDisplayMode(args.displayMode === 'clay' ? 'shaded' : args.displayMode);
        }
        if (typeof args.showModelEdges === 'boolean') {
          setShowModelEdges(args.showModelEdges);
        }
      });
      const updatedFields: string[] = [];
      if (typeof args.prompt === 'string' && args.prompt.trim()) updatedFields.push('prompt');
      if (args.promptMode === 'auto' || args.promptMode === 'manual') updatedFields.push('promptMode');
      if (args.generationMode) updatedFields.push('generationMode');
      if (args.structureGuides) updatedFields.push('structureGuides');
      if (nextStyleRef !== undefined || args.styleReferenceWeight !== undefined) updatedFields.push('styleReference');
      if (args.finalImageSize) updatedFields.push('finalImageSize');
      if (args.displayMode) updatedFields.push('displayMode');
      if (typeof args.showModelEdges === 'boolean') updatedFields.push('showModelEdges');
      return {
        ok: true,
        updated: updatedFields.length ? updatedFields : ['settings'],
        promptMode: args.promptMode || promptMode,
        generationMode: args.generationMode || promptSelections.generationMode,
        finalImageSize: args.finalImageSize || finalImageSize,
      };
    }
    if (name === 'render_image') {
      if (!activeImageApiConfigured) { setDesktopSettingsSection('service-render'); throw new Error(t('请先选择三维渲染模型，再发送生成要求。', 'Please configure a 3D Render model first.')); }
      if (!viewedCamera && !(dccLiveActive && dccLiveFrame)) throw new Error(t('请先添加相机，并点击相机的查看按钮，再发送生成要求。', 'Please add a camera and enter its view first.'));
      if (isOptimizingModel || desktopRenderPending.current || desktopAnalysisPending.current) throw new Error(t('当前已有任务执行中。', 'Another task is currently running.'));
      const result = await handleGenerate(signal);
      if (!result?.ok) throw new Error(result?.error || t('无法开始渲染，请检查工作台中的提示。', 'Unable to start rendering. Check the workbench notice.'));
      return result;
    }
    if (name === 'generate_canvas_image' || name === 'edit_canvas_image') {
      const operation = name === 'edit_canvas_image' ? 'edit' : 'generate';
      const source = operation === 'edit' ? selectedCanvasImage : undefined;
      if (operation === 'edit' && !source) throw new Error(t('请先在画布选中要修改的图片，然后再发给助手。', 'Select an image on the canvas first before asking the agent to edit it.'));
      const serviceChoice = desktopPreferences?.serviceAssignments?.[operation];
      if (!serviceChoice || !modelOptions(imageProfiles, operation).some(item => choiceKey(item.choice) === choiceKey(serviceChoice))) {
        setDesktopSettingsSection(`service-${operation}`);
        const opName = operation === 'edit' ? t('画布改图', 'Canvas Image Edit') : t('画布生图', 'Canvas Text-to-Image');
        throw new Error(t(`请先选择「${opName}」的默认模型，然后再试。`, `Please select a default model for "${opName}" first.`));
      }
      if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 12000) throw new Error(t('提示词格式无效。', 'Invalid prompt format.'));
      const ratio = source?.imageAspectRatio ?? 1;
      return runCanvasImageJob({ operation, prompt: args.prompt, aspectRatio: ratio > 1.25 ? '16:9' : ratio < 0.8 ? '9:16' : '1:1',
        serviceChoice, sourceNodeId: source?.id }, signal);
    }
    if (name === 'list_projects') {
      return {
        ok: true,
        count: projects.length,
        projects: projects.slice(0, 50).map((p) => ({
          id: p.id,
          name: p.name,
          ...(p.id === currentProjectId ? { current: true } : {}),
          ...(p.storageFolder ? { projectFolder: p.storageFolder } : {}),
        })),
      };
    }
    if (name === 'open_project') {
      const targetId = typeof args.projectId === 'string' ? args.projectId.trim() : '';
      const targetName = typeof args.name === 'string' ? args.name.trim() : '';
      const targetView = args.view === 'canvas' ? 'canvas' : '3d';
      const found = targetId
        ? projects.find((p) => p.id === targetId)
        : (projects.find((p) => p.name === targetName)
          || projects.find((p) => p.name.toLowerCase() === targetName.toLowerCase())
          || projects.find((p) => p.name.toLowerCase().includes(targetName.toLowerCase())));
      if (!found) {
        const names = projects.slice(0, 12).map((p) => p.name).join('、') || t('暂无项目', 'None');
        throw new Error(t(`未找到名为「${targetName || targetId}」的项目。当前已有项目：${names}`, `Project "${targetName || targetId}" not found. Existing projects: ${names}`));
      }
      const wasHomeTurn = projectScreen === 'home' || !currentProjectIdRef.current;
      let migratedUserEntry: AgentEntry | null = null;
      if (wasHomeTurn && agentPending.current) {
        setLibraryAgentEntries((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].role === 'user') {
            migratedUserEntry = prev[prev.length - 1];
            return prev.slice(0, -1);
          }
          return prev;
        });
      }
      await openProject(found.id, { updateUrl: true });
      if (migratedUserEntry) {
        const moved = migratedUserEntry;
        setAgentEntries((prev) => [...prev, moved].slice(-100));
      }
      currentProjectIdRef.current = found.id;
      setWorkspaceModal(null);
      if (targetView === 'canvas') {
        setCanvasOpened(true);
        setActivePage('output');
      } else {
        setActivePage('config');
      }
      setAgentOpen(true);
      return { ok: true, projectId: found.id, name: found.name, view: targetView };
    }
    if (name === 'switch_view') {
      const view = typeof args.view === 'string' ? args.view : '';
      if (view === 'home') {
        if (isWorkspaceReadyRef.current) await saveCurrentProject();
        setWorkspaceModal(null);
        setProjectScreen('home');
        setAgentOpen(true);
        return { ok: true, view: 'home' };
      }
      if (!currentProjectId) {
        throw new Error(t('请先打开或新建一个项目，再切换到该界面。', 'Open or create a project first before switching to that view.'));
      }
      if (view === '3d') {
        setWorkspaceModal(null);
        setActivePage('config');
        return { ok: true, view: '3d' };
      }
      if (view === 'canvas') {
        setWorkspaceModal(null);
        setCanvasOpened(true);
        setActivePage('output');
        return { ok: true, view: 'canvas' };
      }
      if (view === 'community') {
        setWorkspaceModal('community');
        return { ok: true, view: 'community' };
      }
      if (view === 'library') {
        setWorkspaceModal('library');
        return { ok: true, view: 'library' };
      }
      throw new Error(t('不支持的目标界面。', 'Unsupported target view.'));
    }
    if (name === 'external_mcp') {
      if (!desktop?.mcpExecute) throw new Error(t('请在 3SI 桌面端使用 MCP 工具。', 'MCP tools require 3SI desktop.'));
      signal.throwIfAborted();
      const id = crypto.randomUUID();
      const cancel = () => { void desktop?.mcpCancel?.(id); };
      signal.addEventListener('abort', cancel, { once: true });
      try { return await desktop.mcpExecute(id, args); }
      finally { signal.removeEventListener('abort', cancel); }
    }
    if (name === 'dcc_modeling') {
      const action = String(args.action || 'status').trim().toLowerCase();
      const fetchDccStatus = async () => {
        const r = await fetch('/api/dcc/status', { signal });
        const d = await r.json().catch(() => ({})) as {
          running?: boolean;
          providers?: Array<{ provider: string; online?: boolean; sceneName?: string; version?: string; capabilities?: string[] }>;
        };
        if (!r.ok) throw new Error(t('无法读取建模软件连接状态。', 'Failed to read DCC bridge status.'));
        return d;
      };
      if (action === 'status') {
        const st = await fetchDccStatus();
        const providers = Array.isArray(st.providers) ? st.providers : [];
        const onlineProviders = providers.filter((p) => p.online);
        return {
          ok: true,
          bridgeRunning: Boolean(st.running),
          onlineCount: onlineProviders.length,
          providers,
          hint: onlineProviders.length
            ? undefined
            : t('请在建模软件的 3SI 插件中开启「AI 建模连接」。单次视口同步不会开启连接。', 'Enable AI Modeling in the 3SI plugin. Sending a viewport does not enable it.'),
        };
      }
      if (action === 'launch') {
        const targetProvider = typeof args.provider === 'string' ? args.provider.trim().toLowerCase() : '3ds-max';
        const filePath = typeof (args.filePath ?? args.path) === 'string' ? String(args.filePath ?? args.path).trim() : '';
        const r = await fetch('/api/dcc/launch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ provider: targetProvider, ...(filePath ? { filePath } : {}), waitForOnline: false }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || t(`自动启动 ${targetProvider} 失败。`, `Failed to launch ${targetProvider}.`));
        return d;
      }
      let provider = typeof args.provider === 'string' ? args.provider.trim().toLowerCase() : '';
      if (!['sketchup', 'blender', '3ds-max'].includes(provider)) {
        const st = await fetchDccStatus();
        const firstOnline = (st.providers ?? []).find((p) => p.online);
        if (!firstOnline) {
          throw new Error(t('请在建模软件的 3SI 插件中开启「AI 建模连接」。', 'Enable AI Modeling in the 3SI plugin in your modeling app.'));
        }
        provider = firstOnline.provider;
      }
      const sendDccCommand = async (cmdAction: string, cmdParams: Record<string, unknown> = {}, timeoutMs = 25000) => {
        const r = await fetch('/api/dcc/commands', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ provider, action: cmdAction, params: cmdParams, timeoutMs }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || t(`建模软件 ${provider} 执行 ${cmdAction} 失败。`, `DCC command ${cmdAction} failed on ${provider}.`));
        return d;
      };
      if (action === 'scene_info') {
        const res = await sendDccCommand('get_scene_info', {}, 15000);
        return { ok: true, provider, scene: res.data ?? res };
      }
      if (action === 'run_script') {
        const script = typeof args.script === 'string' ? args.script : '';
        if (!script.trim()) throw new Error(t('请提供要执行的建模脚本。', 'Please provide modeling script.'));
        const description = typeof args.description === 'string' ? args.description.trim() : '3SI Agent 建模';
        const res = await sendDccCommand('run_script', { script, description }, 180000);
        return { ok: true, provider, description, result: res.data ?? res, viewportCaptured: false };
      }
      throw new Error(t('不支持的建模软件操作。', 'Unsupported dcc_modeling action.'));
    }
    if (name === 'create_project') {
      const rawName = args.name ?? args.projectName ?? args.title;
      const projectName = typeof rawName === 'string' && rawName.trim() ? rawName.trim().slice(0, 80) : t('未命名项目', 'Untitled Project');
      const wasHomeTurn = projectScreen === 'home' || !currentProjectIdRef.current;
      let migratedUserEntry: AgentEntry | null = null;
      if (wasHomeTurn && agentPending.current) {
        setLibraryAgentEntries((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].role === 'user') {
            migratedUserEntry = prev[prev.length - 1];
            return prev.slice(0, -1);
          }
          return prev;
        });
      }
      const createdId = await createProjectCardFromParent(projectName, { openAfterCreate: true });
      if (!createdId) throw new Error(t('创建项目失败，请检查权限或重试。', 'Failed to create project.'));
      if (migratedUserEntry) {
        const moved = migratedUserEntry;
        setAgentEntries((prev) => [...prev, moved].slice(-100));
      }
      currentProjectIdRef.current = createdId;
      setAgentOpen(true);
      return { ok: true, projectId: createdId, name: projectName };
    }
    if (name === 'find_local_files') {
      const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
      const normalizeDir = (p: string) => p.trim().replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
      const rawTargetDir = args.directory ?? args.path ?? args.folder ?? args.dir ?? args.folderPath ?? '';
      const requestedDir = typeof rawTargetDir === 'string' ? rawTargetDir.trim() : '';
      const isExactProjectSubfolder = Boolean(
        requestedDir && projectFolder && projectParentFolder && normalizeDir(requestedDir) === normalizeDir(projectFolder),
      );
      const targetDir = !requestedDir || isExactProjectSubfolder
        ? (projectParentFolder || projectFolder)
        : requestedDir;
      if (args.openInExplorer === true) {
        const res = await fetch('/api/agent/open-local-path', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ path: targetDir }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t('无法打开该本机路径。', 'Unable to open local path.'));
        return data;
      }
      const res = await fetch('/api/agent/find-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          directory: targetDir,
          keyword: args.keyword ?? args.query,
          extensions: args.extensions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('查找本机文件失败。', 'Failed to search local files.'));
      return data;
    }
    if (name === 'local_read') {
      const op = String(args.action || 'list_dir').trim().toLowerCase();
      const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
      const defaultDir = projectParentFolder || projectFolder || desktopPreferences?.folder || '';
      const rawPath = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : defaultDir;
      const loadLocalImageScaled = async (filePath: string, maxEdge: number) => {
        const r = await fetch('/api/agent/read-local-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ filePath }),
        });
        if (!r.ok) throw new Error(t(`无法读取本地图片：${filePath}`, `Unable to read local image: ${filePath}`));
        const blob = await r.blob();
        const bmp = await createImageBitmap(blob);
        try {
          const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height, 1));
          const w = Math.max(1, Math.round(bmp.width * scale));
          const h = Math.max(1, Math.round(bmp.height * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          if (!ctx) throw new Error('Canvas unavailable');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(bmp, 0, 0, w, h);
          return { dataUrl: c.toDataURL('image/jpeg', 0.82), width: bmp.width, height: bmp.height };
        } finally {
          bmp.close();
        }
      };
      if (op === 'inspect_images') {
        const list = Array.isArray(args.paths) ? args.paths.map((p) => String(p || '').trim()).filter(Boolean).slice(0, 6)
          : (rawPath ? [rawPath] : []);
        if (!list.length) throw new Error(t('请提供要查看的本地图片路径（paths）。', 'Please provide image file paths to inspect.'));
        const loaded: Array<{ index: number; path: string; width: number; height: number }> = [];
        const visionImages: string[] = [];
        for (let i = 0; i < list.length; i += 1) {
          const img = await loadLocalImageScaled(list[i], 1280);
          loaded.push({ index: i + 1, path: list[i], width: img.width, height: img.height });
          visionImages.push(img.dataUrl);
        }
        return { ok: true, count: loaded.length, inspected: loaded, _visionImages: visionImages };
      }
      if (op === 'contact_sheet') {
        if (!rawPath) throw new Error(t('请提供要生成缩略图拼版的文件夹路径。', 'Please provide a folder path for the contact sheet.'));
        const r = await fetch('/api/agent/workspace-fs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ action: 'list_images', path: rawPath, baseDir: defaultDir }),
        });
        const d = await r.json().catch(() => ({})) as { directory?: string; total?: number; images?: Array<{ name: string; path: string; size: number }>; error?: string };
        if (!r.ok) throw new Error(d.error || t('读取文件夹照片失败。', 'Failed to list folder images.'));
        const allImages = Array.isArray(d.images) ? d.images : [];
        if (!allImages.length) return { ok: true, directory: d.directory || rawPath, totalImages: 0, page: 1, totalPages: 0, items: [] };
        const pageSize = 25;
        const totalPages = Math.ceil(allImages.length / pageSize);
        const page = Math.min(totalPages, Math.max(1, Number(args.page) || 1));
        const slice = allImages.slice((page - 1) * pageSize, page * pageSize);
        const cols = 5;
        const rows = Math.max(1, Math.ceil(slice.length / cols));
        const cellW = 320;
        const cellH = 260;
        const sheet = document.createElement('canvas');
        sheet.width = cols * cellW;
        sheet.height = rows * cellH;
        const ctx = sheet.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#111113';
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        const items: Array<{ code: string; name: string; path: string }> = [];
        for (let i = 0; i < slice.length; i += 1) {
          const item = slice[i];
          const globalIdx = (page - 1) * pageSize + i + 1;
          const code = String(globalIdx).padStart(3, '0');
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x0 = col * cellW;
          const y0 = row * cellH;
          items.push({ code, name: item.name, path: item.path });
          ctx.fillStyle = '#1c1c1f';
          ctx.fillRect(x0 + 6, y0 + 6, cellW - 12, cellH - 12);
          try {
            const rr = await fetch('/api/agent/read-local-file', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({ filePath: item.path }),
            });
            if (rr.ok) {
              const bmp = await createImageBitmap(await rr.blob());
              try {
                const pad = 10;
                const availW = cellW - pad * 2;
                const availH = cellH - 38;
                const sc = Math.min(availW / Math.max(1, bmp.width), availH / Math.max(1, bmp.height));
                const dw = Math.round(bmp.width * sc);
                const dh = Math.round(bmp.height * sc);
                const dx = x0 + Math.round((cellW - dw) / 2);
                const dy = y0 + 8 + Math.round((availH - dh) / 2);
                ctx.drawImage(bmp, dx, dy, dw, dh);
              } finally {
                bmp.close();
              }
            }
          } catch {}
          ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
          ctx.fillRect(x0 + 10, y0 + 10, 56, 26);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 15px ui-monospace, Consolas, monospace';
          ctx.fillText(code, x0 + 20, y0 + 28);
          ctx.fillStyle = '#d4d4d8';
          ctx.font = '12px sans-serif';
          ctx.fillText(item.name.slice(0, 26), x0 + 12, y0 + cellH - 12);
        }
        const sheetDataUrl = sheet.toDataURL('image/jpeg', 0.84);
        return {
          ok: true,
          directory: d.directory || rawPath,
          totalImages: allImages.length,
          page,
          totalPages,
          items,
          hint: '5×5 缩略图拼版已送入视觉上下文。如需看清某几张的尺寸或局部细节，请调用 local_read(action="inspect_images", paths=[对应完整路径])。',
          _visionImages: [sheetDataUrl],
        };
      }
      const res = await fetch('/api/agent/workspace-fs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          action: op,
          path: rawPath,
          baseDir: defaultDir,
          countLines: args.countLines === true,
          startLine: args.startLine,
          endLine: args.endLine,
          offset: args.offset,
          limit: args.limit,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('读取本地文件失败。', 'Failed to read local file.'));
      return data;
    }
    if (name === 'local_write') {
      const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
      const baseDir = projectParentFolder || projectFolder || desktopPreferences?.folder;
      if (typeof args.content !== 'string') throw new Error(t('需要提供写入内容。', 'Missing content.'));
      const targetPath = typeof args.path === 'string' ? args.path.trim() : '';
      const content = typeof args.content === 'string' ? args.content : '';
      if (!targetPath) throw new Error(t('请提供写入文件路径。', 'Please provide target file path.'));
      const res = await fetch('/api/agent/workspace-fs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ action: 'write_file', path: targetPath, baseDir, content, expectedText: args.expectedText, append: Boolean(args.append) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('写入本地文件失败。', 'Failed to write local file.'));
      return data;
    }
    if (name === 'local_shell') {
      const command = typeof args.command === 'string' ? args.command.trim() : '';
      if (!command) throw new Error(t('请提供要执行的命令。', 'Please provide command to run.'));
      const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
      const cwd = (typeof args.cwd === 'string' && args.cwd.trim())
        ? args.cwd.trim()
        : (projectParentFolder || projectFolder || desktopPreferences?.folder || '');
      const res = await fetch('/api/agent/run-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ command, cwd, timeoutMs: args.timeoutMs }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('命令执行失败。', 'Command execution failed.'));
      return data;
    }
    if (name === 'web_research') {
      const op = String(args.action || 'search').trim().toLowerCase();
      const res = await fetch('/api/agent/web-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ action: op, query: args.query, url: args.url }),
      });
      const data = await res.json().catch(() => ({})) as { images?: Array<{ url: string; dataUrl: string }>; error?: string; [k: string]: unknown };
      if (!res.ok) throw new Error(data.error || t('联网请求失败。', 'Web request failed.'));
      if (Array.isArray(data.images) && data.images.length > 0) {
        const visionImages: string[] = [];
        for (const item of data.images.slice(0, 4)) {
          try {
            const b = await (await fetch(item.dataUrl)).blob();
            const bmp = await createImageBitmap(b);
            try {
              const sc = Math.min(1, 1024 / Math.max(bmp.width, bmp.height, 1));
              const c = document.createElement('canvas');
              c.width = Math.max(1, Math.round(bmp.width * sc));
              c.height = Math.max(1, Math.round(bmp.height * sc));
              const ctx = c.getContext('2d');
              if (ctx) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, c.width, c.height);
                ctx.drawImage(bmp, 0, 0, c.width, c.height);
                visionImages.push(c.toDataURL('image/jpeg', 0.8));
              }
            } finally {
              bmp.close();
            }
          } catch {}
        }
        const { images: rawImgs, ...rest } = data;
        return { ...rest, fetchedImageCount: rawImgs.length, imageUrls: rawImgs.map((i) => i.url), ...(visionImages.length ? { _visionImages: visionImages } : {}) };
      }
      return data;
    }
    if (name === 'import_local_model') {
      const rawPath = args.filePath ?? args.path ?? args.file ?? args.modelPath;
      const filePath = typeof rawPath === 'string' ? rawPath.trim() : '';
      if (!filePath) throw new Error(t('请提供有效的本机模型文件路径。', 'Please provide a valid local model file path.'));
      const fileName = filePath.split(/[\\/]/).pop() || 'model';
      const customProjectName = typeof args.projectName === 'string' ? args.projectName.trim() : '';
      if (/\.skp$/i.test(fileName)) {
        const result = await importAgentSketchUpPath(filePath, customProjectName ? `${customProjectName}.skp` : fileName, signal, () => {});
        return { ok: true, ...result };
      }
      if (/\.glb$/i.test(fileName)) {
        if (!currentProjectIdRef.current) {
          const newId = await createProjectCardFromParent(customProjectName || fileName.replace(/\.glb$/i, ''), { openAfterCreate: true });
          if (!newId) throw new Error(t('无法自动创建项目用于导入 GLB。', 'Unable to create a project for GLB import.'));
          currentProjectIdRef.current = newId;
          setAgentOpen(true);
        }
        const fileRes = await fetch('/api/agent/read-local-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ filePath }),
        });
        if (!fileRes.ok) {
          const errData = await fileRes.json().catch(() => ({}));
          throw new Error(errData.error || t('无法读取该 GLB 文件。', 'Unable to read GLB file.'));
        }
        const blob = await fileRes.blob();
        const file = new File([blob], fileName, { type: 'model/gltf-binary' });
        const result = await importAgentAttachments([{ id: crypto.randomUUID(), kind: 'model', file }], signal);
        return { ok: true, ...result };
      }
      throw new Error(t('目前支持直接导入 .skp 或 .glb 3D 模型文件。', 'Only .skp or .glb 3D model files can be imported directly.'));
    }
    if (name === 'canvas_open_floorplan_workflow') {
      if (!currentProjectId) {
        const createdId = await createProjectCardFromParent(t('彩平图项目', 'Floor Plan Project'), { openAfterCreate: true });
        if (!createdId) throw new Error(t('请先打开或创建一个项目再使用彩平图工作流。', 'Open or create a project first.'));
      }
      const api = await ensureCanvasApi();
      const chatImages = Array.isArray(args.__chatImages) ? (args.__chatImages as string[]) : [];
      const planIdx = Number(args.planImageIndex);
      const refIdx = Number(args.refImageIndex);
      const planUrl = Number.isInteger(planIdx) && planIdx >= 1 ? chatImages[planIdx - 1] : undefined;
      const refUrl = Number.isInteger(refIdx) && refIdx >= 1 ? chatImages[refIdx - 1] : undefined;
      const existingNodeId = typeof args.nodeId === 'string' && args.nodeId.trim() ? args.nodeId.trim() : undefined;
      const summary = api.getCanvasStateSummary();
      const targetId = existingNodeId || summary.floorplanPanels[summary.floorplanPanels.length - 1]?.id;
      if (targetId && (existingNodeId || planUrl || refUrl || args.note !== undefined || args.prompt !== undefined || args.quality !== undefined)) {
        return api.updateFloorplanPanel(targetId, {
          ...(planUrl ? { planUrl } : {}),
          ...(refUrl ? { refUrl } : {}),
          ...(typeof args.note === 'string' ? { note: args.note } : {}),
          ...(typeof args.prompt === 'string' ? { prompt: args.prompt } : {}),
          ...(typeof args.quality === 'string' ? { quality: args.quality } : {}),
        });
      }
      const created = await api.spawnFloorplanPanel({
        ...(planUrl ? { planUrl } : {}),
        ...(refUrl ? { refUrl } : {}),
        ...(typeof args.note === 'string' ? { note: args.note } : {}),
        ...(typeof args.prompt === 'string' ? { prompt: args.prompt } : {}),
        ...(typeof args.quality === 'string' ? { quality: args.quality } : {}),
      });
      return { ...created, hasPlan: Boolean(planUrl), hasRef: Boolean(refUrl) };
    }
    if (name === 'canvas_analyze_floorplan') {
      if (!currentProjectId) throw new Error(t('请先打开包含彩平图面板的项目。', 'Open a project with a Floor Plan panel first.'));
      const api = await ensureCanvasApi();
      const nodeId = typeof args.nodeId === 'string' ? args.nodeId : undefined;
      const res = await api.analyzeFloorplanPanel(nodeId);
      if (!res.ok) throw new Error(res.error || t('彩平提示词分析失败。', 'Floor plan analysis failed.'));
      return res;
    }
    if (name === 'canvas_generate_floorplan') {
      if (!currentProjectId) throw new Error(t('请先打开包含彩平图面板的项目。', 'Open a project with a Floor Plan panel first.'));
      const api = await ensureCanvasApi();
      const nodeId = typeof args.nodeId === 'string' ? args.nodeId : undefined;
      if (typeof args.prompt === 'string' && args.prompt.trim()) {
        await api.updateFloorplanPanel(nodeId, { prompt: args.prompt.trim() });
      }
      const res = await api.generateFloorplanPanel(nodeId);
      if (!res.ok) throw new Error(res.error || t('彩平图生成失败。', 'Floor plan generation failed.'));
      return { ok: true, nodeId: res.nodeId, canvasNodeId: res.outputNodeId };
    }
    if (name === 'manage_project') {
      const action = String(args.action || '');
      const targetId = typeof args.projectId === 'string' ? args.projectId.trim() : '';
      const targetName = typeof args.name === 'string' ? args.name.trim() : '';
      const found = targetId
        ? projects.find((p) => p.id === targetId)
        : (projects.find((p) => p.name === targetName)
          || projects.find((p) => p.name.toLowerCase() === targetName.toLowerCase())
          || (currentProjectId && !targetName ? projects.find((p) => p.id === currentProjectId) : undefined));
      if (!found) throw new Error(t('未找到要操作的项目。', 'Target project not found.'));
      if (action === 'rename') {
        const newName = typeof args.newName === 'string' ? args.newName.trim() : '';
        if (!newName) throw new Error(t('请提供新项目名称。', 'Please provide newName.'));
        await renameProject(found, newName);
        return { ok: true, projectId: found.id, newName };
      }
      if (action === 'delete') {
        await deleteProject(found);
        return { ok: true, deletedId: found.id, name: found.name };
      }
      throw new Error(t('不支持的项目管理操作。', 'Unsupported manage_project action.'));
    }
    if (name === 'control_3d_camera') {
      if (!currentProjectIdRef.current) throw new Error(t('请先打开一个 3D 项目再调整相机。', 'Open a 3D project first.'));
      setActivePage('config');
      setWorkspaceModal(null);
      const rawAction = String(args.action || '').trim().toLowerCase();
      const actionMap: Record<string, string> = {
        list: 'list', get: 'list', info: 'list',
        reset: 'reset', fit: 'reset',
        create: 'create', add: 'create', new: 'create', place: 'create', add_camera: 'create', create_camera: 'create',
        switch: 'switch', select: 'switch', view: 'switch', enter: 'switch', use: 'switch',
        adjust: 'adjust', update: 'adjust', move: 'adjust', set: 'adjust', modify: 'adjust', edit: 'adjust', look: 'adjust',
        delete: 'delete', remove: 'delete',
      };
      let action = actionMap[rawAction] || (args.preset || args.focalLength || args.twoPointPerspective !== undefined ? 'create' : 'list');
      if (action === 'adjust' && cameras.length === 0) action = 'create';
      if (action === 'list') {
        return {
          ok: true,
          viewedCameraId,
          cameras: cameras.map((c) => ({
            id: c.id,
            name: c.name,
            focalLength: c.focalLength,
            twoPointPerspective: c.projectionMode === 'two-point',
            frame: c.frame,
            position: c.position,
            target: c.target,
          })),
        };
      }
      if (action === 'reset') {
        setViewedCameraId(null);
        viewportRef.current?.resetCamera();
        return { ok: true, action: 'reset' };
      }
      const findCam = () => {
        const cid = typeof args.cameraId === 'string' ? args.cameraId.trim() : '';
        const cname = typeof args.cameraName === 'string' ? args.cameraName.trim().toLowerCase() : '';
        return (cid ? cameras.find((c) => c.id === cid) : undefined)
          || (cname ? cameras.find((c) => c.name.toLowerCase() === cname || c.name.toLowerCase().includes(cname)) : undefined)
          || (viewedCamera ?? selectedCamera ?? cameras[cameras.length - 1]);
      };
      if (action === 'switch') {
        const cam = findCam();
        if (!cam) throw new Error(t('未找到要切换的相机。', 'Target camera not found.'));
        viewCamera(cam.id);
        return { ok: true, cameraId: cam.id, name: cam.name, focalLength: cam.focalLength, twoPointPerspective: cam.projectionMode === 'two-point' };
      }
      if (action === 'delete') {
        const cam = findCam();
        if (!cam) throw new Error(t('未找到要删除的相机。', 'Camera not found.'));
        deleteCamera(cam.id);
        return { ok: true, deletedId: cam.id, name: cam.name };
      }
      const inspector = viewportRef.current?.getSceneInspector();
      const center = inspector?.center ?? [0, 0, 0];
      const radius = Math.max(1.5, inspector?.radius ?? 5);
      const projectionMode = typeof args.twoPointPerspective === 'boolean'
        ? (args.twoPointPerspective ? 'two-point' : 'perspective')
        : (viewedCamera?.projectionMode ?? 'perspective');
      const focalLength = typeof args.focalLength === 'number' && Number.isFinite(args.focalLength)
        ? THREE.MathUtils.clamp(args.focalLength, 12, 200)
        : (args.preset === 'diagonal_wide' ? 24 : (viewedCamera?.focalLength ?? 35));
      const framePresetRaw = typeof args.framePreset === 'string' ? args.framePreset : '16:9';
      const buildFrame = (base?: RenderCamera['frame']): RenderCamera['frame'] => {
        if (framePresetRaw === 'viewport') return { mode: 'viewport', preset: '16:9', width: 1920, height: 1080 };
        if (args.framePreset) {
          const p = framePresetRaw as CameraFramePreset;
          return { mode: 'preset', preset: p, ...dimensionsForPreset(p) };
        }
        return base ?? { mode: 'preset', preset: '16:9', width: 1920, height: 1080 };
      };

      if (action === 'create') {
        const preset = typeof args.preset === 'string' ? args.preset : 'diagonal_wide';
        const eyeY = center[1] + (preset === 'top_down' ? radius * 1.45 : preset === 'eye_level' ? -radius * 0.08 : radius * 0.08);
        const dist = radius * (preset === 'diagonal_wide' || preset === 'eye_level' ? 0.68 : preset === 'top_down' ? 1.3 : 0.85);
        let offset: Vector3Tuple = [dist * 0.72, eyeY - center[1], dist * 0.72];
        if (preset === 'front' || preset === 'eye_level') offset = [0, eyeY - center[1], dist];
        else if (preset === 'back') offset = [0, eyeY - center[1], -dist];
        else if (preset === 'left') offset = [-dist, eyeY - center[1], 0];
        else if (preset === 'right') offset = [dist, eyeY - center[1], 0];
        else if (preset === 'top_down') offset = [dist * 0.35, radius * 1.5, dist * 0.35];

        // If user did not specify a preset and already rotated viewport manually, capture current live pose
        const anchor = !args.preset ? viewportRef.current?.getMotionAnchor() : null;
        const position: Vector3Tuple = anchor
          ? anchor.state.position
          : [center[0] + offset[0], center[1] + offset[1], center[2] + offset[2]];
        const target: Vector3Tuple = anchor
          ? anchor.target
          : [center[0], center[1], center[2]];

        cameraSequence.current += 1;
        const camName = typeof args.cameraName === 'string' && args.cameraName.trim()
          ? args.cameraName.trim()
          : t(`相机 ${String(cameraSequence.current).padStart(2, '0')}`, `Camera ${String(cameraSequence.current).padStart(2, '0')}`);
        const newCam: RenderCamera = normalizeRenderCamera({
          ...defaultCamera,
          id: crypto.randomUUID(),
          name: camName,
          position,
          target,
          focalLength,
          projectionMode,
          quaternion: quaternionLookingAtTarget(position, target, projectionMode, 0),
          frame: buildFrame(),
          targetLocks: { sameHeight: false, sameX: false },
          rollQuarterTurns: 0,
        });
        flushSync(() => {
          setCameraPlacement(null);
          setEditorView('perspective');
          setCameras((items) => [...items, newCam]);
          setSelectedCameraId(newCam.id);
          setViewedCameraId(newCam.id);
          setLastViewedCameraId(newCam.id);
        });
        viewportRef.current?.setLiveCameraPose(newCam.position, newCam.target);
        return {
          ok: true,
          cameraId: newCam.id,
          name: newCam.name,
          focalLength: newCam.focalLength,
          twoPointPerspective: newCam.projectionMode === 'two-point',
          frame: newCam.frame,
        };
      }

      if (action === 'adjust') {
        const baseCam = findCam();
        const anchor = viewportRef.current?.getMotionAnchor();
        const curPos = new THREE.Vector3().fromArray(baseCam?.position ?? anchor?.state.position ?? [center[0], center[1], center[2] + radius]);
        const curTarget = new THREE.Vector3().fromArray(baseCam?.target ?? anchor?.target ?? center);
        const rel = curPos.clone().sub(curTarget);
        const spherical = new THREE.Spherical().setFromVector3(rel);
        if (typeof args.yawDeltaDeg === 'number' && Number.isFinite(args.yawDeltaDeg)) {
          spherical.theta += THREE.MathUtils.degToRad(args.yawDeltaDeg);
        }
        if (typeof args.pitchDeltaDeg === 'number' && Number.isFinite(args.pitchDeltaDeg)) {
          spherical.phi = THREE.MathUtils.clamp(spherical.phi - THREE.MathUtils.degToRad(args.pitchDeltaDeg), 0.08, Math.PI - 0.08);
        }
        if (typeof args.distanceScale === 'number' && Number.isFinite(args.distanceScale) && args.distanceScale > 0.05) {
          spherical.radius = Math.max(0.25, spherical.radius * args.distanceScale);
        }
        rel.setFromSpherical(spherical);
        const nextPosVec = curTarget.clone().add(rel);
        if (typeof args.heightDelta === 'number' && Number.isFinite(args.heightDelta)) {
          nextPosVec.y += args.heightDelta;
          curTarget.y += args.heightDelta;
        }
        const nextPos: Vector3Tuple = [Number(nextPosVec.x.toFixed(4)), Number(nextPosVec.y.toFixed(4)), Number(nextPosVec.z.toFixed(4))];
        const nextTarget: Vector3Tuple = [
          Number(curTarget.x.toFixed(4)),
          baseCam?.targetLocks.sameHeight ? nextPos[1] : Number(curTarget.y.toFixed(4)),
          Number(curTarget.z.toFixed(4)),
        ];
        if (baseCam) {
          const updated = normalizeRenderCamera({
            ...baseCam,
            ...(typeof args.cameraName === 'string' && args.cameraName.trim() ? { name: args.cameraName.trim() } : {}),
            position: nextPos,
            target: nextTarget,
            focalLength: typeof args.focalLength === 'number' ? focalLength : baseCam.focalLength,
            projectionMode: typeof args.twoPointPerspective === 'boolean' ? projectionMode : baseCam.projectionMode,
            frame: buildFrame(baseCam.frame),
            quaternion: quaternionLookingAtTarget(nextPos, nextTarget, typeof args.twoPointPerspective === 'boolean' ? projectionMode : baseCam.projectionMode, baseCam.rollQuarterTurns ?? 0),
          });
          flushSync(() => {
            updateCamera(updated);
            viewCamera(updated.id);
          });
          viewportRef.current?.setLiveCameraPose(updated.position, updated.target);
          return { ok: true, cameraId: updated.id, name: updated.name, focalLength: updated.focalLength, twoPointPerspective: updated.projectionMode === 'two-point' };
        }
        viewportRef.current?.setLiveCameraPose(nextPos, nextTarget);
        return { ok: true, liveOnly: true, position: nextPos, target: nextTarget };
      }
      throw new Error(t('不支持的相机操作。', 'Unsupported camera action.'));
    }
    if (name === 'bind_3d_material') {
      if (!currentProjectIdRef.current) throw new Error(t('请先打开一个 3D 项目。', 'Open a 3D project first.'));
      setActivePage('config');
      setWorkspaceModal(null);
      const action = String(args.action || 'list_surfaces');
      const inspector = viewportRef.current?.getSceneInspector();
      if (!inspector?.hasModel) {
        throw new Error(t('当前项目尚未加载 3D 模型，请先导入 SKP 或 GLB 模型。', 'No 3D model loaded in this project yet.'));
      }
      if (action === 'list_surfaces') {
        return {
          ok: true,
          surfaceCount: inspector.surfaces.length,
          surfaces: inspector.surfaces.map((s) => ({ index: s.index, label: s.label, regionCount: s.regionCount })),
          currentBindings: materialBindings.map((b) => ({ id: b.id, objectName: b.objectName, category: b.category, mirrorTone: b.mirrorTone, instruction: b.instruction })),
        };
      }
      if (action === 'toggle_visibility') {
        const bid = typeof args.bindingId === 'string' ? args.bindingId.trim() : '';
        const kw = typeof args.surfaceKeyword === 'string' ? args.surfaceKeyword.trim().toLowerCase() : '';
        const explicitHidden = typeof args.hidden === 'boolean' ? args.hidden : undefined;
        let toggledCount = 0;
        flushSync(() => {
          setMaterialBindings((prev) => prev.map((b) => {
            const matches = bid ? b.id === bid : (!kw || (b.objectName || '').toLowerCase().includes(kw) || b.instruction.toLowerCase().includes(kw));
            if (!matches) return b;
            toggledCount += 1;
            return { ...b, hidden: explicitHidden ?? !b.hidden };
          }));
        });
        return { ok: true, toggledCount };
      }
      if (action === 'clear') {
        const kw = typeof args.surfaceKeyword === 'string' ? args.surfaceKeyword.trim().toLowerCase() : '';
        flushSync(() => {
          if (!kw) setMaterialBindings([]);
          else setMaterialBindings((prev) => prev.filter((b) => !(b.objectName || '').toLowerCase().includes(kw)));
        });
        return { ok: true, cleared: kw || 'all' };
      }
      const sIdx = Number(args.surfaceIndex);
      const sKw = typeof args.surfaceKeyword === 'string' ? args.surfaceKeyword.trim().toLowerCase() : '';
      const matchedSurface = (Number.isInteger(sIdx) && sIdx >= 1 ? inspector.surfaces.find((s) => s.index === sIdx) : undefined)
        || (sKw ? inspector.surfaces.find((s) => s.label.toLowerCase() === sKw || s.label.toLowerCase().includes(sKw)) : undefined);
      if (!matchedSurface) {
        const sampleNames = inspector.surfaces.slice(0, 20).map((s) => `[${s.index}] ${s.label}`).join('、');
        throw new Error(t(`未匹配到目标 3D 表面，请先查看表面列表。可用表面示例：${sampleNames}`, `Target 3D surface not matched. Available surfaces: ${sampleNames}`));
      }
      const regions = viewportRef.current?.expandMaterialSelection(matchedSurface.regions) ?? matchedSurface.regions;
      const maskImage = viewportRef.current?.captureMaterialMask(regions) ?? '';

      if (action === 'set_mirror') {
        const tone: MirrorTone = (['silver', 'grey', 'bronze', 'antique'].includes(String(args.mirrorTone)) ? args.mirrorTone : 'silver') as MirrorTone;
        const meta = MIRROR_TONE_META[tone];
        const binding: MaterialBinding = {
          id: crypto.randomUUID(),
          category: 'hard',
          source: 'agent',
          regions,
          referenceImage: createMirrorSwatch(tone),
          maskImage,
          weight: 0.9,
          mirrorTone: tone,
          objectName: `${matchedSurface.label} · ${t(meta.zh, meta.en)}`,
          instruction: typeof args.instruction === 'string' && args.instruction.trim() ? args.instruction.trim() : t(meta.promptZh, meta.promptEn),
        };
        flushSync(() => {
          setIsMaterialBindingMode(true);
          setMaterialBindings((prev) => [...prev.slice(0, MAX_MATERIAL_BINDINGS - 1), binding]);
        });
        return { ok: true, surface: matchedSurface.label, mirrorTone: tone, objectName: binding.objectName };
      }

      // action === 'bind'
      let referenceImage = '';
      let instruction = typeof args.instruction === 'string' ? args.instruction.trim() : '';
      let matchedAssetName = '';
      const chatImages = Array.isArray(args.__chatImages) ? (args.__chatImages as string[]) : [];
      const chatIdx = Number(args.chatImageIndex);
      if (Number.isInteger(chatIdx) && chatIdx >= 1 && chatImages[chatIdx - 1]) {
        referenceImage = chatImages[chatIdx - 1];
        matchedAssetName = `chatImage${chatIdx}`;
      }
      if (!referenceImage && (args.libraryItemId || args.libraryKeyword)) {
        const libId = typeof args.libraryItemId === 'string' ? args.libraryItemId.trim() : '';
        const libKw = typeof args.libraryKeyword === 'string' ? args.libraryKeyword.trim().toLowerCase() : '';
        type LibEntry = { id: string; name: string; imageUrl?: string; promptText?: string; tags?: string[] };
        const candidates: LibEntry[] = [];
        for (const qs of [currentProjectId ? `?projectId=${encodeURIComponent(currentProjectId)}` : null, ''].filter((v): v is string => v !== null)) {
          try {
            const r = await fetch('/api/desktop/library' + qs, { signal });
            if (r.ok) {
              const d = await r.json() as { items?: LibEntry[] };
              candidates.push(...(d.items ?? []));
            }
          } catch {}
        }
        const picked = (libId ? candidates.find((c) => c.id === libId) : undefined)
          || (libKw ? candidates.find((c) => c.name.toLowerCase().includes(libKw) || (c.tags ?? []).some((tg) => tg.toLowerCase().includes(libKw))) : undefined);
        if (picked?.imageUrl) {
          const imgRes = await fetch(picked.imageUrl, { signal });
          if (imgRes.ok) {
            referenceImage = await blobAsDataUrl(await imgRes.blob());
            matchedAssetName = picked.name;
            if (!instruction && picked.promptText) instruction = picked.promptText;
          }
        }
      }
      if (!referenceImage && typeof args.solidColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(args.solidColor.trim())) {
        const hex = args.solidColor.trim().toUpperCase();
        referenceImage = createSolidColorSwatch(hex);
        matchedAssetName = hex;
        if (!instruction) instruction = t(`纯色材质，主色调 ${hex}`, `Solid color material, hex ${hex}`);
      }
      if (!referenceImage && args.category === 'light_strip') {
        const warmHex = '#FFE4B5';
        referenceImage = createSolidColorSwatch(warmHex);
        matchedAssetName = t('暖光照明', 'Warm Lighting');
        if (!instruction) instruction = t(`${matchedSurface.label}：柔和建筑暖光照明，自然洗墙过渡`, `${matchedSurface.label}: soft warm architectural lighting`);
      }
      if (!referenceImage) {
        throw new Error(t('请指定项目材质库中的贴图（libraryItemId 或 libraryKeyword）、色号（solidColor #RRGGBB）或在对话中发送材质参考图。', 'Specify a library texture, solidColor (#RRGGBB), or attach a material image in chat.'));
      }
      const binding: MaterialBinding = {
        id: crypto.randomUUID(),
        category: args.category === 'soft' ? 'soft' : args.category === 'light_strip' ? 'light_strip' : 'hard',
        source: 'agent',
        regions,
        referenceImage,
        maskImage,
        weight: 0.85,
        objectName: matchedAssetName ? `${matchedSurface.label} · ${matchedAssetName}` : matchedSurface.label,
        instruction: instruction || `${matchedSurface.label}：${matchedAssetName}`,
      };
      flushSync(() => {
        setIsMaterialBindingMode(true);
        setMaterialBindings((prev) => [...prev.slice(0, MAX_MATERIAL_BINDINGS - 1), binding]);
      });
      return { ok: true, surface: matchedSurface.label, boundTo: matchedAssetName, category: binding.category };
    }
    if (name === 'annotate_viewport') {
      if (!currentProjectIdRef.current) throw new Error(t('请先打开一个项目。', 'Open a project first.'));
      setActivePage('config');
      setWorkspaceModal(null);
      const action = String(args.action || 'list');
      if (action === 'list') {
        return {
          ok: true,
          cameraId: viewedCameraId,
          annotations: currentCameraAnnotations.texts.map((item) => ({
            id: item.id,
            text: item.text,
            targetX: item.targetX ?? item.x,
            targetY: item.targetY ?? item.y,
            hidden: Boolean(item.hidden),
          })),
        };
      }
      if (action === 'clear') {
        flushSync(() => {
          setViewportAnnotations((prev) => ({
            strokes: prev.strokes.filter((s) => !isAnnotationForActiveCamera(s)),
            texts: prev.texts.filter((item) => !isAnnotationForActiveCamera(item)),
          }));
        });
        return { ok: true, cleared: 'current_camera' };
      }
      if (action === 'add') {
        const isLive = Boolean(dccLiveActive && dccLiveFrame);
        const toVp = (x: number, y: number) => (
          !isLive && viewportRef.current?.frameToViewportPoint
            ? viewportRef.current.frameToViewportPoint(x, y)
            : { x: Math.min(0.96, Math.max(0.04, x)), y: Math.min(0.96, Math.max(0.04, y)) }
        );
        const normCoord = (v: unknown, fallback = 0.5) => {
          const n = Number(v);
          if (!Number.isFinite(n)) return fallback;
          return Math.min(0.96, Math.max(0.04, n > 1 ? n / 1000 : n));
        };
        const rawItems = Array.isArray(args.items) ? args.items as Array<{
          text: string; targetX?: number; targetY?: number; labelX?: number; labelY?: number;
          color?: string; linePoints?: Array<{ x: number; y: number }>;
        }> : [];
        if (!rawItems.length) throw new Error(t('请提供要标注的位置与说明 items。', 'Provide items to annotate.'));
        const created: Array<{ id: string; text: string; type: 'line' | 'callout'; targetX: number; targetY: number }> = [];
        const newTexts: ViewportTextAnnotation[] = [];
        const newStrokes: ViewportBrushStroke[] = [];
        rawItems.slice(0, 12).forEach((raw, idx) => {
          const col = typeof raw.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.color) ? raw.color : '#f59e0b';
          const cleanText = (String(raw.text || '').replace(/[：:，,。；;（(].*$/, '').trim() || String(raw.text || '').trim()).slice(0, 14) || t('灯光标注', 'Lighting');
          const validLine = Array.isArray(raw.linePoints)
            ? raw.linePoints
              .filter((pt) => pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y)))
              .map((pt) => toVp(normCoord(pt.x), normCoord(pt.y)))
            : [];
          if (validLine.length >= 2) {
            const strokeId = crypto.randomUUID();
            newStrokes.push({
              id: strokeId,
              color: col,
              size: 4,
              points: validLine,
              cameraId: viewedCameraId || undefined,
            });
            const mid = validLine[Math.floor(validLine.length / 2)];
            const lx = typeof raw.labelX === 'number' && Number.isFinite(raw.labelX)
              ? toVp(normCoord(raw.labelX), normCoord(raw.labelY ?? mid.y)).x
              : Math.min(0.86, Math.max(0.03, mid.x + (idx % 2 === 0 ? -0.07 : 0.05)));
            const ly = typeof raw.labelY === 'number' && Number.isFinite(raw.labelY)
              ? toVp(normCoord(raw.labelX ?? mid.x), normCoord(raw.labelY)).y
              : Math.min(0.88, Math.max(0.03, mid.y + (mid.y > 0.2 ? -0.08 : 0.07)));
            newTexts.push({
              id: crypto.randomUUID(),
              text: cleanText,
              x: Number(lx.toFixed(4)),
              y: Number(ly.toFixed(4)),
              targetX: Number(mid.x.toFixed(4)),
              targetY: Number(mid.y.toFixed(4)),
              color: col,
              fontSize: Math.max(12, Math.min(annotationFontSize, 15)),
              cameraId: viewedCameraId || undefined,
            });
            created.push({ id: strokeId, text: cleanText, type: 'line', targetX: Number(mid.x.toFixed(4)), targetY: Number(mid.y.toFixed(4)) });
            return;
          }
          const vpTarget = toVp(normCoord(raw.targetX), normCoord(raw.targetY));
          const offsetX = idx % 2 === 0 ? -0.08 : 0.05;
          const offsetY = vpTarget.y > 0.22 ? -0.09 : 0.08;
          const vpLabel = (typeof raw.labelX === 'number' && Number.isFinite(raw.labelX) && typeof raw.labelY === 'number' && Number.isFinite(raw.labelY))
            ? toVp(normCoord(raw.labelX), normCoord(raw.labelY))
            : {
              x: Math.min(0.86, Math.max(0.03, vpTarget.x + offsetX)),
              y: Math.min(0.88, Math.max(0.03, vpTarget.y + offsetY)),
            };
          const id = crypto.randomUUID();
          created.push({ id, text: cleanText, type: 'callout', targetX: Number(vpTarget.x.toFixed(4)), targetY: Number(vpTarget.y.toFixed(4)) });
          newTexts.push({
            id,
            text: cleanText,
            x: Number(vpLabel.x.toFixed(4)),
            y: Number(vpLabel.y.toFixed(4)),
            targetX: Number(vpTarget.x.toFixed(4)),
            targetY: Number(vpTarget.y.toFixed(4)),
            color: col,
            fontSize: Math.max(12, Math.min(annotationFontSize, 15)),
            cameraId: viewedCameraId || undefined,
          });
        });
        flushSync(() => {
          setViewportAnnotations((prev) => ({
            strokes: [...prev.strokes, ...newStrokes],
            texts: [...prev.texts, ...newTexts],
          }));
        });
        return { ok: true, count: created.length, lines: newStrokes.length, callouts: newTexts.length, items: created };
      }
      const aid = typeof args.annotationId === 'string' ? args.annotationId.trim() : '';
      const kw = typeof args.keyword === 'string' ? args.keyword.trim().toLowerCase() : '';
      const matchItem = (item: { id: string; text: string; cameraId?: string }) =>
        isAnnotationForActiveCamera(item) && (aid ? item.id === aid : (!kw || item.text.toLowerCase().includes(kw)));
      if (action === 'toggle_visibility') {
        const explicitHidden = typeof args.hidden === 'boolean' ? args.hidden : undefined;
        let count = 0;
        flushSync(() => {
          setViewportAnnotations((prev) => ({
            strokes: prev.strokes.map((s) => {
              if (!isAnnotationForActiveCamera(s) || aid || kw) return s;
              return { ...s, hidden: explicitHidden ?? !s.hidden };
            }),
            texts: prev.texts.map((item) => {
              if (!matchItem(item)) return item;
              count += 1;
              return { ...item, hidden: explicitHidden ?? !item.hidden };
            }),
          }));
        });
        return { ok: true, toggledCount: count };
      }
      if (action === 'update') {
        let updatedCount = 0;
        flushSync(() => {
          setViewportAnnotations((prev) => ({
            ...prev,
            texts: prev.texts.map((item) => {
              if (!matchItem(item)) return item;
              updatedCount += 1;
              const nextTx = typeof args.targetX === 'number' ? Math.min(0.95, Math.max(0.05, args.targetX > 1 ? args.targetX / 1000 : args.targetX)) : item.targetX;
              const nextTy = typeof args.targetY === 'number' ? Math.min(0.95, Math.max(0.05, args.targetY > 1 ? args.targetY / 1000 : args.targetY)) : item.targetY;
              return {
                ...item,
                ...(typeof args.newText === 'string' && args.newText.trim() ? { text: args.newText.trim().slice(0, 80) } : {}),
                ...(nextTx !== undefined ? { targetX: nextTx } : {}),
                ...(nextTy !== undefined ? { targetY: nextTy } : {}),
              };
            }),
          }));
        });
        return { ok: true, updatedCount };
      }
      if (action === 'remove') {
        flushSync(() => {
          setViewportAnnotations((prev) => ({
            ...prev,
            texts: prev.texts.filter((item) => !matchItem(item)),
          }));
        });
        return { ok: true };
      }
      throw new Error(t('不支持的视口标注操作。', 'Unsupported annotate_viewport action.'));
    }
    if (name === 'record_3d_camera_motion') {
      if (!currentProjectIdRef.current) throw new Error(t('请先打开一个 3D 项目。', 'Open a 3D project first.'));
      if (!viewportRef.current) throw new Error(t('3D 视口尚未就绪。', '3D viewport is not ready.'));
      setActivePage('config');
      setWorkspaceModal(null);
      await new Promise((r) => window.setTimeout(r, 120));
      const rawPreset = String(args.presetId || 'dolly_in');
      const presetMap: Record<string, 'dolly_in' | 'dolly_out' | 'truck' | 'crane_up' | 'pan' | 'orbit'> = {
        dolly_in: 'dolly_in', push_in: 'dolly_in',
        dolly_out: 'dolly_out', pull_out: 'dolly_out',
        truck: 'truck',
        crane_up: 'crane_up', pedestal: 'crane_up',
        pan: 'pan',
        orbit: 'orbit',
      };
      const presetId = presetMap[rawPreset] ?? 'dolly_in';
      const style = (['clay', 'textured', 'depth'].includes(String(args.style)) ? args.style : 'clay') as 'clay' | 'textured' | 'depth';
      const durationSec: 3 | 5 = Number(args.durationSec) === 3 ? 3 : 5;
      const direction: 'left' | 'right' = args.direction === 'left' ? 'left' : 'right';
      const intensity: 'light' | 'medium' | 'strong' = args.intensity === 'light' || args.intensity === 'strong' ? args.intensity : 'medium';
      const orbitAngle: 30 | 60 | 90 | 180 | 360 = [30, 60, 90, 180, 360].includes(Number(args.orbitAngle)) ? (Number(args.orbitAngle) as 30 | 60 | 90 | 180 | 360) : 60;
      const orbitElevation: 'level' | 'rise' | 'descend' = args.orbitElevation === 'rise' || args.orbitElevation === 'descend' ? args.orbitElevation : 'level';
      const config = {
        presetId,
        direction,
        intensity,
        keyframeCount: 3 as const,
        ...(presetId === 'orbit' ? { orbitAngle, orbitElevation } : {}),
      };
      if (motionVideoExportPoints > 0 && desktop?.chargeTrialFeature) {
        const currentBalance = trialStatus.license?.balancePoints ?? 0;
        if (currentBalance < motionVideoExportPoints) {
          throw new Error(t(`积分不足：导入 3D 运镜视频到画布需 ${motionVideoExportPoints} 积分。`, `Insufficient credits (${motionVideoExportPoints} pts required).`));
        }
      }
      setMotionRecording(true);
      try {
        const { blob, aspectRatio } = await viewportRef.current.recordCameraMotionVideo(config, { style, durationSec });
        const videoDataUrl = await blobAsDataUrl(blob);
        const res = await fetch('/api/3d/motion-video/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ projectId: currentProjectId, videoDataUrl }),
        });
        const saved = await readApiResponse<{ videoUrl: string; assetId: string }>(res);
        const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === presetId) ?? CAMERA_MOTION_PRESETS[0];
        const baseName = presetId === 'orbit'
          ? `${motionLabelWithDirection(preset, config.direction)} ${config.orbitAngle ?? 60}°`
          : motionLabelWithDirection(preset, config.direction);
        const styleLabel = style === 'clay' ? t('白模参考', 'Clay Guide') : style === 'depth' ? t('深度视频', 'Depth Pass') : t('带材质参考', 'Textured Guide');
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
          text: '',
          x: maxX + 80,
          y: 120,
          imageAspectRatio: aspectRatio || 16 / 9,
        };
        flushSync(() => {
          setCanvasNodes((items) => [...items, newVideoNode]);
          setCanvasFocus({ nodeId: newVideoNode.id });
        });
        return { ok: true, canvasNodeId: newVideoNode.id, title: newVideoNode.title, videoUrl: saved.videoUrl, durationSec, style };
      } finally {
        setMotionRecording(false);
        setMotionProgress(0);
      }
    }
    if (name === 'canvas_manage') {
      if (!currentProjectIdRef.current) throw new Error(t('请先打开一个项目再操作无限画布。', 'Open a project first before editing the Infinite Canvas.'));
      const api = await ensureCanvasApi();
      const res = await api.manageCanvas(args);
      if (res.ok === false) throw new Error(String(res.error || t('画布操作失败。', 'Canvas operation failed.')));
      return res;
    }
    if (name === 'ui_interact') {
      const action = String(args.action || 'inspect');
      const docs: Array<{ scope: string; doc: Document }> = [{ scope: 'studio', doc: document }];
      const canvasDoc = activePage === 'output' ? canvasApiRef.current?.getDocument?.() : null;
      if (canvasDoc) docs.unshift({ scope: 'canvas', doc: canvasDoc });
      const collectElements = () => {
        const found: Array<{ el: HTMLElement; scope: string; tag: string; text: string; value?: string }> = [];
        for (const { scope, doc } of docs) {
          const nodes = Array.from(doc.querySelectorAll<HTMLElement>('button, input, select, textarea, [role="button"]'));
          for (const el of nodes) {
            if (found.length >= 90) break;
            if (el.closest('.desktop-agent-panel, [data-mcp-center]')) continue;
            if (el.matches('input[type="password"],input[type="hidden"],[autocomplete="one-time-code"]')) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width < 4 || rect.height < 4) continue;
            const style = doc.defaultView?.getComputedStyle(el);
            if (style?.display === 'none' || style?.visibility === 'hidden') continue;
            const text = (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            if (!text && !['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) continue;
            const val = 'value' in el ? String((el as HTMLInputElement).value || '').slice(0, 60) : undefined;
            found.push({ el, scope, tag: el.tagName.toLowerCase(), text, ...(val ? { value: val } : {}) });
          }
        }
        return found;
      };
      const elements = collectElements();
      if (action === 'inspect') {
        return {
          ok: true,
          count: elements.length,
          elements: elements.map((item, idx) => ({ index: idx + 1, scope: item.scope, tag: item.tag, text: item.text, ...(item.value ? { value: item.value } : {}) })),
        };
      }
      const idx = Number(args.index);
      const kw = typeof args.targetText === 'string' ? args.targetText.trim().toLowerCase() : '';
      const target = (Number.isInteger(idx) && idx >= 1 ? elements[idx - 1] : undefined)
        || (kw ? elements.find((item) => item.text.toLowerCase() === kw || item.text.toLowerCase().includes(kw)) : undefined);
      if (!target) throw new Error(t('未找到匹配的界面控件，请先调用 inspect 查看列表。', 'Target UI element not found. Call inspect first.'));
      if (action === 'click') {
        if (/生成|出图|录制|扣费|充值|删除|generate|render|record|charge|delete/i.test(target.text)) {
          throw new Error(t('请使用对应专用工具执行该操作。', 'Use the dedicated tool for this action.'));
        }
        target.el.click();
        return { ok: true, clicked: target.text || target.tag, scope: target.scope };
      }
      if (action === 'set_value') {
        const val = String(args.value ?? '');
        const input = target.el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const proto = target.el.tagName === 'TEXTAREA'
          ? window.HTMLTextAreaElement.prototype
          : target.el.tagName === 'SELECT'
            ? window.HTMLSelectElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(input, val);
        else input.value = val;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, updated: target.text || target.tag, value: val };
      }
      throw new Error(t('不支持的界面操作。', 'Unsupported ui_interact action.'));
    }
    throw new Error(t('暂不支持此操作。', 'Unsupported tool action.'));
  };

  const pendingMcpActionLinksRef = useRef<{ taskId?: string; canvasNodeId?: string } | null>(null);
  const nativeTurn = useRef<NativeTurn | null>(null);
  useEffect(() => {
    if (!desktop) return;
    const es = new EventSource('/api/mcp/events');
    const onToolCall = async (ev: MessageEvent) => {
      let payload: { id?: string; turnId?: string; name?: string; arguments?: Record<string, unknown> } | null = null;
      try { payload = JSON.parse(ev.data); } catch { return; }
      if (!payload?.id || !payload.name) return;
      try {
        const toolArgs = payload.arguments ?? {};
        const turn = nativeTurn.current;
        if (!turn || turn.id !== payload.turnId) throw new Error('当前操作所属的对话已结束。');
        const rawRes = await turn.execute(payload.name, toolArgs);
        if (turn !== nativeTurn.current) throw new Error('当前操作所属的对话已结束。');
        let imageDataUrl: string | undefined;
        let cleanResult: unknown = rawRes;
        if (rawRes && typeof rawRes === 'object' && '_visionImages' in (rawRes as Record<string, unknown>)) {
          const { _visionImages, ...rest } = rawRes as Record<string, unknown> & { _visionImages?: string[] };
          cleanResult = rest;
          if (Array.isArray(_visionImages) && _visionImages[0]) imageDataUrl = _visionImages[0];
        } else {
          const act = String(toolArgs.action || '').trim().toLowerCase();
          const shouldAttachViewport = (payload.name === 'control_3d_camera' && ['create', 'switch', 'adjust', 'reset'].includes(act))
            || payload.name === 'annotate_live_viewport'
            || (payload.name === 'annotate_viewport' && act !== 'list');
          if (shouldAttachViewport) {
            try {
              const snap = await agentContext(true);
              imageDataUrl = snap.images?.viewport;
            } catch {}
          }
        }
        const linkObj = cleanResult as { taskId?: string; canvasNodeId?: string } | null;
        if (linkObj && (linkObj.taskId || linkObj.canvasNodeId)) {
          pendingMcpActionLinksRef.current = {
            ...(pendingMcpActionLinksRef.current ?? {}),
            ...(linkObj.taskId ? { taskId: linkObj.taskId } : {}),
            ...(linkObj.canvasNodeId ? { canvasNodeId: linkObj.canvasNodeId } : {}),
          };
        }
        await fetch('/api/mcp/result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: payload.id, ok: true, result: cleanResult, ...(imageDataUrl ? { imageDataUrl } : {}) }),
        });
      } catch (err) {
        await fetch('/api/mcp/result', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: payload.id, ok: false, error: err instanceof Error ? err.message : String(err) }),
        }).catch(() => {});
      }
    };
    es.addEventListener('tool_call', onToolCall as unknown as EventListener);
    return () => {
      es.removeEventListener('tool_call', onToolCall as unknown as EventListener);
      es.close();
    };
  }, []);

  const openBilling = useCallback(async () => {
    if (!requireAuth(tGlobal('登录后才能查看积分', 'Sign in to view credit balance'))) return;
    setIsBillingOpen(true);
    setIsBillingLoading(true);
    setBillingError(null);
    try {
      const response = await fetch('/api/billing/me');
      const data = await readApiResponse<BillingData>(response);
      setBillingData(data);
      setAuthUser(data.user);
    } catch (billingLoadError) {
      setBillingError(billingLoadError instanceof Error ? billingLoadError.message : tGlobal('账单读取失败', 'Failed to load billing history'));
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
    const { projectFolder, projectParentFolder } = resolveCurrentProjectFolders();
    const agentWorkingDir = projectParentFolder || projectFolder || desktopPreferences?.folder || '';
    const localModelAgent = provider === 'codex' || provider === 'codebuddy' || provider === 'antigravity' ? provider : null;
    const localAgentModels = localModelAgent === 'codex'
      ? (desktopPreferences?.codex?.models ?? [])
      : localModelAgent
        ? (desktopPreferences?.[localModelAgent]?.models ?? [])
        : [];
    const localAgentModel = localModelAgent
      ? (desktopPreferences?.agentModels?.[localModelAgent]
        || (localModelAgent === 'codex' ? desktopPreferences?.codex?.currentModel : desktopPreferences?.[localModelAgent]?.currentModel)
        || localAgentModels[0]?.id
        || '')
      : '';
    const localModelDisplayName = localAgentModels.find((m) => m.id === localAgentModel)?.name || localAgentModel;
    const activeModelLabel = provider === 'custom'
      ? (desktopPreferences?.services.agent?.model || t('未配置模型', 'No model configured'))
      : provider === 'codex'
        ? (localModelDisplayName || (desktopPreferences?.codex?.plan ? `Codex (${desktopPreferences.codex.plan})` : t('Codex 默认模型', 'Codex Default')))
        : provider === 'claude'
          ? t('Claude 默认模型', 'Claude Default')
          : provider === 'codebuddy'
            ? (localModelDisplayName || t('CodeBuddy 默认模型', 'CodeBuddy Default'))
            : provider === 'antigravity'
              ? (localModelDisplayName || t('Antigravity 默认模型', 'Antigravity Default'))
              : undefined;
    return desktop && <div hidden={!agentOpen}><AgentPanel key="global-3si-agent"
    nativeTurn={nativeTurn}
    projectId={projectId} workingDir={agentWorkingDir} commercialMode={commercialMode} provider={provider} available={availableAgents}
    cloudAgentModels={cloudAgentModels}
    cloudAgentModel={cloudAgentModel || cloudAgentModels[0]?.id}
    onCloudAgentModelChange={setCloudAgentModel}
    localAgentModels={localAgentModels}
    localAgentModel={localAgentModel}
    onLocalAgentModelChange={localModelAgent && desktop?.setAgentModel
      ? (modelId) => {
        const setModel = desktop?.setAgentModel;
        if (!setModel) return;
        void setModel(localModelAgent, modelId)
          .then((next) => setDesktopPreferences(next))
          .catch((err) => setError(err instanceof Error ? tr(err.message) : t('切换智能体模型失败。', 'Failed to switch agent model.')));
      }
      : undefined}
    activeModelLabel={activeModelLabel}
    skills={desktopSkills}
    activeSkillId={activeSkillId}
    onActiveSkillChange={setActiveSkillId}
    acceptsImages={provider === 'antigravity' || provider === 'codebuddy' ? desktopPreferences?.[provider]?.acceptsImages === true : true}
    onProviderChange={projectId ? setAgentProvider : setLibraryAgentProvider}
    entries={projectId ? agentEntries : libraryAgentEntries}
     canvasSelection={projectId ? selectedCanvasImage?.title : undefined}
    append={(entry) => flushSync(() => {
      let nextEntry = entry;
      if (entry.role === 'assistant' && pendingMcpActionLinksRef.current) {
        nextEntry = { ...pendingMcpActionLinksRef.current, ...entry };
        pendingMcpActionLinksRef.current = null;
      }
      (projectId ? setAgentEntries : setLibraryAgentEntries)((items) => [...items, nextEntry].slice(-100));
    })}
    setBusy={(value) => { if (value) pendingMcpActionLinksRef.current = null; agentPending.current = value; setAgentBusy(value); }}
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
      <span role="status">{tr(sketchUpNotice)}</span>
      {manualSkp.current && <button className="secondary-button" onClick={() => manualSkp.current?.abort()}>{t('取消导入', 'Cancel Import')}</button>}
      {!sketchUpSyncing && <button type="button" className="icon-button-small shrink-0" aria-label={t('关闭同步提示', 'Dismiss Notice')} onClick={() => setSketchUpNotice('')}><X size={15} /></button>}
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
            <span>{t('正在验证 3SI 账号状态…', 'Verifying 3SI account status…')}</span>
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

  const projectDesktop = desktop;
  const currentNoteOverlayCount = currentCameraAnnotations.texts.length
    + materialBindings.filter((b) => isAnnotationForActiveCamera(b) && b.regions.some((r) => r.meshPath.startsWith('dcc-pin:'))).length
    + selectedMaterialRegions.filter((r) => r.meshPath.startsWith('dcc-pin:')).length;
  return (
    <div className="three-app-screen notranslate h-screen min-h-[720px] w-screen min-w-[1100px] overflow-hidden" translate="no">
      {maxInputFile && <MaxImport file={maxInputFile} intoCurrentProject={projectScreen === 'workspace' && isCurrentWorkspaceSceneEmpty} close={()=>setMaxInputFile(null)} save={saveMaxModel}/>}
      {sketchUpStatus}
      {accountDialog}
      {desktopSettings}
      {renderAgentPanel(projectScreen === 'home' ? null : currentProjectId)}
      {projectScreen === 'home' ? (
        <>
          {desktop && <DesktopProjects projects={projects} loading={isProjectsLoading} error={projectError} onRetry={() => void loadProjects()}
            defaultFolder={desktopPreferences?.folder}
            onCreate={async (name, projectParentToken) => { await createProjectCardFromParent(name, { openAfterCreate: true, projectParentToken }); }}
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
            onImportMax={desktop.maxConvert ? requestMaxImport : undefined}
            onImportSkp={desktopPreferences?.nativeSkp ? importLibrarySkp : undefined}
            onImportGlb={importLibraryGlb}
            agentOpen={agentOpen} importBusy={agentBusy || sketchUpSyncing}
            skills={desktopSkills} activeSkillId={activeSkillId}
            onSelectActiveSkill={setActiveSkillId} onRefreshSkills={loadDesktopSkills}
            activeTab={homeTab} onTabChange={setHomeTab} />}
          {isBillingOpen && <BillingDialog data={billingData} isLoading={isBillingLoading} error={billingError} onClose={() => setIsBillingOpen(false)} />}
          {authDialogMessage && <AuthDialog message={authDialogMessage} onClose={() => { setAuthDialogMessage(''); redirectToMagicThree(); }} onAuthenticated={handleAuthenticated} />}
        </>
      ) : (
        <>
          <input ref={modelInputRef} type="file" accept={desktop ? '.max,.skp,.glb,model/gltf-binary' : '.glb,model/gltf-binary'} className="hidden" onChange={handleModelUpload} />
          {guidePreview && <div role="dialog" aria-modal="true" aria-label={t('控制图预览', 'Control Maps Preview')} className="desktop-interface fixed inset-0 z-50 grid place-items-center bg-black/70" onKeyDown={(e) => { if (e.key === 'Escape') setGuidePreview(null); }}>
        <section className="workbench-float max-h-[90vh] w-[min(1000px,90vw)] overflow-auto rounded-lg border p-5 shadow-2xl">
          <div className="mb-3 flex justify-between"><strong>{t('当前视角 · 控制图', 'Current View · Control Maps')}</strong><button autoFocus className="secondary-button" onClick={() => setGuidePreview(null)}>{t('关闭预览', 'Close Preview')}</button></div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { title: t('构图参考', 'Composition Reference'), isRef: true, image: guidePreview.referenceImage, fileName: '3d-reference.jpg' },
              { title: t('深度图', 'Depth Map'), isRef: false, image: guidePreview.depthImage, fileName: '3d-depth.png' },
              { title: t('线稿图', 'Lineart'), isRef: false, image: guidePreview.lineartImage, fileName: '3d-lineart.png' },
              { title: t('材质色块图', 'Material ID'), isRef: false, image: guidePreview.colorBlockImage, fileName: '3d-material-ids.png' },
              { title: t('法线图', 'Normal Map'), isRef: false, image: guidePreview.normalImage, fileName: '3d-normal.png' },
            ].map(({ title, isRef, image, fileName }) => image && <figure key={fileName}>
              <img src={image} alt={title} className="w-full object-contain" />
              <figcaption className="flex items-center justify-between gap-2 py-1">
                <span>{title}{isRef && ' · 4K'}</span>
                <button type="button" className="secondary-button" aria-label={t(`将${title}加入画布`, `Add ${title} to Canvas`)} onClick={() => addGuideToCanvas(title, image)}>
                  <Plus size={13} /> {t('加入画布', 'Add to Canvas')}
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
          <button className="editor-back-button" disabled={sketchUpSyncing} onClick={() => void returnToProjectHome()} aria-label={t('返回项目管理', 'Back to Projects')} title={t('返回项目列表', 'Back to Project Home')}>
            <ChevronLeft size={18} />
          </button>
        </div>

        <div className="text-xs font-semibold text-zinc-400">
          3SI Studio · {currentProjectName || t('未命名项目', 'Untitled Project')}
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
            {saveStatus === 'failed' ? t('保存失败', 'Save failed') : saveStatus === 'saving' ? t('保存中', 'Saving…') : t('已保存', 'Saved')}
          </div>
          {desktop
            ? <>
              <LanguageToggleButton />
              {accountButton}
              <button type="button" className="secondary-button" aria-pressed={agentOpen} disabled={sketchUpSyncing || agentBusy || isCapturingRender || isOptimizingModel || isAnalyzingStyleReference} onClick={() => setAgentOpen(open => !open)}><Bot size={15} /> 3SI Agent</button>
              <button type="button" className="secondary-button" disabled={sketchUpSyncing || agentBusy} onClick={() => setDesktopSettingsSection('general')}><Settings size={15} /> {t('设置', 'Settings')}</button>
            </>
            : <button type="button" className="secondary-button points-button-3d" onClick={() => void openBilling()}>{t(`积分 ${authUser?.balancePoints ?? 0}`, `Credits ${authUser?.balancePoints ?? 0}`)}</button>}
        </div>
      </header>

      <main className="grid h-[calc(100%-48px)] grid-cols-[280px_minmax(0,1fr)_360px] grid-rows-[minmax(0,1fr)_260px] gap-1 p-1">
        <Panel
          title={desktop ? (
            <div className="workbench-tabs" role="group" aria-label={t('工作区', 'Workspace')}>
              <button type="button" aria-pressed={activePage === 'config'} onClick={() => setActivePage('config')}>
                {dccLiveActive && dccLiveFrame ? t('视口同步', 'Viewport Sync') : t('3D 视口', '3D Viewport')}
              </button>
              <button type="button" aria-pressed={activePage === 'output'} onClick={() => setActivePage('output')}>{t('画布', 'Canvas')}</button>
            </div>
          ) : t('3D 视口', '3D Viewport')}
          center={activePage === 'config' && dccLiveActive && dccLiveFrame ? (
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--desktop-text, #fafafa)' }} />
              <span className="font-semibold" style={{ color: 'var(--desktop-text, #fafafa)' }}>
                {t('手动同步', 'Manual Sync')} · {dccLiveFrame.provider === '3ds-max' ? '3ds Max' : dccLiveFrame.provider === 'blender' ? 'Blender' : 'SketchUp'}
              </span>
              <span className="max-w-[260px] truncate">
                {dccLiveFrame.sceneName}{dccLiveFrame.camera?.name ? ` · ${dccLiveFrame.camera.name}` : ''}
              </span>
            </div>
          ) : undefined}
          hint={activePage === 'config' && !(dccLiveActive && dccLiveFrame) && viewedCamera ? tr(viewedCamera.name) : undefined}
          actions={activePage === 'config' && dccLiveActive && dccLiveFrame ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                {t('在建模软件中点击「同步当前视口」更新画面', 'Click Sync Current Viewport in your modeling app to update')}
              </span>
              <button
                type="button"
                className="secondary-button h-6 px-2 text-[11px]"
                title={t('退出同步画面，返回 3SI 独立模型模式', 'Exit synced frame and return to standalone 3D viewport')}
                onClick={() => void exitDccLiveViewport()}
              >
                <X size={11} />{t('退出', 'Exit')}
              </button>
            </div>
          ) : undefined}
          className={dccLiveActive && dccLiveFrame ? 'col-start-1 col-span-2 row-start-1' : 'col-start-2 row-start-1'}
          blocked={workspaceBlocked}
        >
          <div className="relative h-full">
          <div
            className={`three-viewport-host relative h-full overflow-hidden ${activePage === 'output' ? 'invisible' : ''}`}
            aria-hidden={activePage === 'output'}
            onDragOver={(event) => {
              if (activePage !== 'config' || (dccLiveActive && dccLiveFrame)) return;
              if (Array.from(event.dataTransfer.types || []).includes('Files')) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
              }
            }}
            onDrop={(event) => {
              if (activePage !== 'config' || (dccLiveActive && dccLiveFrame)) return;
              const file = event.dataTransfer.files?.[0];
              if (!file || !/\.(max|skp|glb)$/i.test(file.name)) return;
              event.preventDefault();
              void importModelFileToWorkspace(file);
            }}
          >
            <ThreeViewport
              editor={viewEditor}
              modelEdgesUrl={modelEdgesUrl}
              showModelEdges={showModelEdges && !objectChanges && !viewEditor.moving}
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
                setSketchUpNotice(t('已锁定 3D 环绕中心点，可点「实时预览运镜」查看环绕效果', '3D orbit pivot locked — click "Preview Motion" to inspect the orbit trajectory'));
              }}
              onPlaceCameraPoint={placeCameraPoint}
              onCameraChange={updateCamera}
              isMaterialBindingMode={isMaterialBindingMode}
              materialPins={!dccLiveActive ? visibleLivePins : []}
              onPlacePin={placeViewportPin}
              onMovePinLabel={handleMoveLivePinLabel}
              onMovePinGroupLabel={handleMoveLivePinGroupLabel}
              onMovePinTarget={handleMoveLivePinTarget}
              onSelectPin={handleSelectLivePin}
              onRenamePin={handleRenameLivePin}
              onMergePins={mergeMaterialBindingInto}
              onSplitPinGroup={handleSplitLivePinGroup}
              onDeletePin={handleDeleteLivePin}
              onDropPinMaterial={handleDropMaterialOnBinding}
              selectedMaterialRegions={highlightedBinding?.regions ?? selectedMaterialRegions}
              mirrorSurfaces={mirrorSurfaces}
              onMaterialRegionSelect={handleMaterialRegionSelect}
              onModelLoadError={(message) => setError(t(`模型加载失败：${message}`, `Failed to load model: ${message}`))}
              isGenerating={isCapturingRender}
              annotationMode={annotationMode}
              annotations={activeViewportAnnotations}
              annotationColor={annotationColor}
              annotationSize={annotationSize}
              annotationFontSize={annotationFontSize}
              onAnnotationsChange={handleViewportAnnotationsChange}
            />

            {dccLiveActive && dccLiveFrame && (
              <DccLiveWorkspace
                frame={dccLiveFrame}
                isMaterialBindingMode={isMaterialBindingMode}
                annotationMode={annotationMode}
                annotations={activeViewportAnnotations}
                annotationColor={annotationColor}
                annotationSize={annotationSize}
                annotationFontSize={annotationFontSize}
                materialPins={visibleLivePins}
                cameraChangedNotice={dccCameraChangedNotice}
                onMovePinLabel={handleMoveLivePinLabel}
                onMovePinGroupLabel={handleMoveLivePinGroupLabel}
                onMovePinTarget={handleMoveLivePinTarget}
                onSelectPin={handleSelectLivePin}
                onRenamePin={handleRenameLivePin}
                onMergePins={mergeMaterialBindingInto}
                onSplitPinGroup={handleSplitLivePinGroup}
                onDeletePin={handleDeleteLivePin}
                onDropPinMaterial={handleDropMaterialOnBinding}
                onClearLivePins={handleClearLivePins}
                onDismissCameraNotice={() => setDccCameraChangedNotice(false)}
                onImageClick={(event) => handleDccLiveImageClick(event)}
                onToggleBrush={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  if (visibility.brushHidden) viewEditor.patch({brushHidden:false});
                  setAnnotationMode((mode) => (mode === 'brush' || mode === 'eraser' ? 'none' : 'brush'));
                }}
                onToggleMaterialBinding={() => {
                  setAnnotationMode('none');
                  if (isMaterialBindingMode) setSelectedMaterialRegions([]);
                  if (visibility.notesHidden) viewEditor.patch({notesHidden:false});
                  setIsMaterialBindingMode(!isMaterialBindingMode);
                }}
                onOpenLibrary={desktop ? () => setWorkspaceModal('library') : undefined}
                onAnnotationsChange={handleViewportAnnotationsChange}
              />
            )}

            <div className="absolute left-3 top-3 z-30 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5 has-[[aria-expanded=true]]:z-[51]">
              <div className="workbench-float flex items-center gap-1 rounded-md border px-1.5 py-1">
                <select aria-label={t('视口视角', 'Viewport View')} className="field-control !h-7 !w-auto shrink-0 !px-1.5 text-xs"
                  value={viewedCameraId ? 'camera' : editorView}
                  onChange={event => {
                    const value = event.target.value;
                    if (value === 'camera') {
                      const camera = selectedCamera ?? cameras[0];
                      if (camera) viewCamera(camera.id);
                    } else changeEditorView(value as EditorView);
                  }}>
                  <option value="top">{t('顶视图（T）', 'Top (T)')}</option>
                  <option value="front">{t('前视图（F）', 'Front (F)')}</option>
                  <option value="left">{t('左视图（L）', 'Left (L)')}</option>
                  <option value="perspective">{t('透视图（P）', 'Perspective (P)')}</option>
                  <option value="camera" disabled={!cameras.length}>{t('相机视图（C）', 'Camera (C)')}</option>
                </select>
                <select aria-label={t('视口显示模式', 'Viewport Display Mode')} className="field-control !h-7 !w-auto shrink-0 !px-1.5 text-xs"
                  title={objectChanges && modelEdgesUrl ? t('编辑物体后暂停叠加原始边线','Original edges paused while objects are edited') : undefined}
                  value={displayMode !== 'wireframe' && !objectChanges && showModelEdges && modelEdgesUrl ? `${displayMode}-edges` : displayMode}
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
                  <option value="textured">{t('材质', 'Textured')}</option>
                  {sketchUpLink?.nativeAssetId && <option disabled={objectChanges} value="textured-edges">{t('材质 + 边线（F4）', 'Textured + Edges (F4)')}</option>}
                  <option value="shaded">{t('白模', 'Clay')}</option>
                  {sketchUpLink?.nativeAssetId && <option disabled={objectChanges} value="shaded-edges">{t('白模 + 边线', 'Clay + Edges')}</option>}
                  <option value="wireframe">{t('线框', 'Wireframe')}</option>
                </select>
              </div>
              <button
                className="viewport-button"
                title={isOptimizingModel || sketchUpSyncing
                  ? t('正在导入模型...', 'Importing model…')
                  : desktop
                    ? t('导入 3D 模型（.max / .skp / .glb）', 'Import 3D model (.max / .skp / .glb)')
                    : t('上传 GLB，保留材质并 Draco 压缩', 'Upload GLB with Draco compression')}
                disabled={isOptimizingModel || sketchUpSyncing}
                onClick={() => modelInputRef.current?.click()}
              >
                {isOptimizingModel || sketchUpSyncing ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              </button>
              <button
                className={`viewport-button ${backgroundUrl ? 'viewport-button-active' : ''}`}
                title={desktop
                  ? (backgroundUrl ? t('背景图（资源库 / 更换 / 清除）', 'Backdrop (Library / Replace / Clear)') : t('背景图（从本地资源库或电脑选择）', 'Backdrop (Choose from Library or Disk)'))
                  : (backgroundUrl ? t('清除背景图', 'Clear Backdrop') : t('上传背景图', 'Upload Backdrop'))}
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
                className={`viewport-button ${annotationMode === 'brush' || annotationMode === 'eraser' ? 'viewport-button-active' : ''}`}
                title={t('画笔与橡皮擦', 'Brush & Eraser')}
                aria-pressed={annotationMode === 'brush' || annotationMode === 'eraser'}
                onClick={() => {
                  setIsMaterialBindingMode(false);
                  setSelectedMaterialRegions([]);
                  if (visibility.brushHidden) viewEditor.patch({brushHidden:false});
                  setAnnotationMode((mode) => (mode === 'brush' || mode === 'eraser' ? 'none' : 'brush'));
                }}
              >
                <Brush size={15} />
              </button>
              <button
                className={`viewport-button ${isMaterialBindingMode ? 'viewport-button-active' : ''}`}
                title={isMaterialBindingMode
                  ? t('退出标注模式', 'Exit Callout & Pinning')
                  : t('标注与材质标点（点击画面打标写文字或绑材质，拖动靠近可合并）', 'Callout & Material Pinning (Click to place, type note or bind material, drag close to merge)')}
                aria-pressed={isMaterialBindingMode}
                onClick={() => {
                  setAnnotationMode('none');
                  if (!isMaterialBindingMode && !dccLiveActive && !viewedCameraId && cameras.length > 0) {
                    const targetCam = selectedCamera ?? cameras[0];
                    if (targetCam) viewCamera(targetCam.id);
                  }
                  if (isMaterialBindingMode) setSelectedMaterialRegions([]);
                  if (visibility.notesHidden) viewEditor.patch({notesHidden:false});
                  setIsMaterialBindingMode(!isMaterialBindingMode);
                }}
              >
                <MapPin size={15} />
              </button>
              {desktop && (
                <>
                  <div className="mx-0.5 h-4 w-px bg-current opacity-15" />
                  <button
                    type="button"
                    className={`viewport-button ${workspaceModal === 'library' ? 'viewport-button-active' : ''}`}
                    title={t('资源库', 'Asset Library')}
                    aria-label={t('打开资源库', 'Open Asset Library')}
                    onClick={() => setWorkspaceModal('library')}
                  >
                    <BookOpen size={15} />
                  </button>
                  <button
                    type="button"
                    className={`viewport-button ${cameraMotionOpen ? 'viewport-button-active' : ''}`}
                    title={t('自动运镜与关键帧（6 种电影运镜预设 + 实时预览）', 'Auto Camera Motion & Keyframes (6 cinematic presets + live preview)')}
                    aria-label={t('自动运镜', 'Auto Camera Motion')}
                    disabled={motionRecording}
                    onClick={() => {
                      if (motionRecording) return;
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
                videoModels={modelOptions(imageProfiles, 'video').filter(({ capabilities: caps }) => caps.supportsReferenceVideo || caps.videoEdit)}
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
                  if (motionRecording) return;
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
                    {t('正在优化模型，可能需要几十秒...', 'Optimizing 3D model — this may take up to a minute…')}
                  </span>
                ) : (
                  <span className="text-emerald-200">{modelOptimizationSummary}</span>
                )}
              </div>
            )}

            {isMaterialBindingMode && (
              <div className="absolute left-3 top-14 z-50 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 workbench-float rounded-md border px-2.5 py-2 text-xs shadow-lg">
                <MapPin size={14} className="text-red-500" />
                <span>
                  {t('点击画面打标（可输入文字或绑材质）· 拖动标注靠近其他标注可合并，合并后可一键拆分', 'Click viewport to place callout (type note or bind material) · Drag close to another callout to merge, or split anytime')}
                </span>
                {visibleLivePins.length > 0 && (
                  <button
                    type="button"
                    className="secondary-button h-7 px-2 text-[11px] text-red-300"
                    onClick={handleClearLivePins}
                  >
                    <Trash2 size={12} />{t('清空标注', 'Clear Callouts')}
                  </button>
                )}
              </div>
            )}

            {annotationMode !== 'none' && (
              <div className="absolute left-3 top-14 z-50 flex items-center gap-2 workbench-float rounded-md border px-2.5 py-2 text-xs shadow-lg">
                {annotationMode === 'eraser'
                  ? <Eraser size={14} className="text-red-500" />
                  : annotationMode === 'brush'
                    ? <Brush size={14} className="text-red-500" />
                    : <Type size={14} className="text-red-500" />}
                <span>{annotationMode === 'eraser' ? t('橡皮擦', 'Eraser') : annotationMode === 'brush' ? t('画笔', 'Brush') : t('文字', 'Text')}</span>
                {annotationMode !== 'eraser' && (
                  <input
                    type="color"
                    value={annotationColor}
                    onChange={(event) => setAnnotationColor(event.target.value)}
                    className="h-6 w-8 rounded border border-white/10 bg-transparent"
                    title={t('颜色', 'Color')}
                  />
                )}
                {annotationMode === 'brush' || annotationMode === 'eraser' ? (
                  <>
                    {annotationMode === 'brush' && (
                      <>
                        <input
                          type="range"
                          min="2"
                          max="32"
                          value={annotationSize}
                          onChange={(event) => setAnnotationSize(Number(event.target.value))}
                          className="w-28 accent-red-500"
                          title={t('画笔粗细', 'Brush Size')}
                        />
                        <span className="w-8 text-zinc-500">{annotationSize}px</span>
                      </>
                    )}
                    <button
                      type="button"
                      className={`secondary-button h-7 px-2 text-[11px] ${annotationMode === 'eraser' ? '!border-red-400/70 !bg-red-500/20 !text-red-200' : ''}`}
                      onClick={() => setAnnotationMode((mode) => (mode === 'eraser' ? 'brush' : 'eraser'))}
                      title={t('切换橡皮擦（滑过线条即可整条擦除）', 'Toggle Eraser (drag over a stroke to erase it)')}
                    >
                      <Eraser size={12} />
                      {annotationMode === 'eraser' ? t('切回画笔', 'Back to Brush') : t('橡皮擦', 'Eraser')}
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
                      title={t('文字大小', 'Font Size')}
                    />
                    <span className="w-8 text-zinc-500">{annotationFontSize}px</span>
                  </>
                )}
                <button
                  type="button"
                  className="secondary-button h-7 px-2 text-[11px] text-red-300"
                  disabled={!currentCameraAnnotations.strokes.length && !currentCameraAnnotations.texts.length}
                  onClick={() => setViewportAnnotations((prev) => ({
                    strokes: prev.strokes.filter((s) => !isAnnotationForActiveCamera(s)),
                    texts: prev.texts.filter((item) => !isAnnotationForActiveCamera(item)),
                  }))}
                >
                  <Trash2 size={12} />{t('清空当前', 'Clear')}
                </button>
              </div>
            )}



            <div className="viewport-help pointer-events-none absolute bottom-3 right-3 z-30 max-w-[calc(100%-1.5rem)] rounded-md border px-2.5 py-2 text-xs leading-relaxed">
              {annotationMode === 'eraser'
                ? t('橡皮擦：按住左键滑过画笔线条即可整条擦除', 'Eraser: Hold Left-Click and drag over any stroke to erase it')
                : annotationMode === 'brush'
                ? t('画笔标注：按住左键绘制 · 标注会随构图参考图提交给 AI', 'Brush Annotation: Hold Left-Click to draw · Submitted to AI with composition reference')
                : annotationMode === 'text'
                  ? t('文字标注：点击视口添加文字 · 拖动 + 移动 · 标注会提交给 AI', 'Text Callout: Click viewport to place callout · Drag + to reposition · Submitted to AI')
                  : viewedCamera
                    ? viewedCamera.projectionMode === 'two-point' && viewedCamera.targetLocks.sameHeight
                      ? t('两点透视（禁左右转）· 同高锁定（禁上下转）· WASD 漫游 · E/Q 升降 · 中键平移 · 滚轮推拉', '2-Point (Yaw locked) · Level Lock (Pitch locked) · WASD Fly · E/Q Up/Down · Middle-Drag Pan · Scroll Dolly')
                      : viewedCamera.projectionMode === 'two-point'
                        ? t('两点透视（禁左右转，右键可上下微调）· WASD 漫游 · E/Q 升降 · 中键平移 · 滚轮推拉', '2-Point (Yaw locked, Right-Drag vertical shift) · WASD Fly · E/Q Up/Down · Middle-Drag Pan · Scroll Dolly')
                        : viewedCamera.targetLocks.sameHeight
                          ? t('同高锁定（禁上下转，右键可左右转向）· WASD 漫游 · E/Q 升降 · 中键平移 · 滚轮推拉', 'Level Lock (Pitch locked, Right-Drag horizontal look) · WASD Fly · E/Q Up/Down · Middle-Drag Pan · Scroll Dolly')
                          : t('WASD 漫游 · E/Q 升降 · 中键平移 · 滚轮推拉 · 右键转向 · Shift 微调 · P 透视图', 'WASD Fly · E/Q Up/Down · Middle-Drag Pan · Scroll Dolly · Right-Drag Look · Shift Fine-Tune · P Free View')
                    : editorView !== 'perspective'
                      ? t('中键平移 · 滚轮缩放 · C 进入相机', 'Middle-Drag Pan · Scroll Zoom · C Camera View')
                      : t('WASD 漫游 · E/Q 升降 · 右键环视 · 中键平移 · 滚轮缩放 · C 进入相机', 'WASD Fly · E/Q Up/Down · Right-Drag Look · Middle-Drag Pan · Scroll Zoom · C Camera View')}
            </div>
            {cameraPlacement && <div className="workbench-float absolute bottom-12 left-3 z-30 flex items-center gap-2 rounded-md border px-3 py-2 text-xs" role="status">
              {cameraPlacement.position ? t('再点镜头朝向的位置', 'Now click the camera look-at target') : t('点击顶视图放置相机机身', 'Click in Top View to place camera body')}
              <button type="button" className="secondary-button" onClick={() => setCameraPlacement(null)}>{t('取消', 'Cancel')}</button>
            </div>}
          </div>
          {!desktop && activePage === 'output' && <div className="absolute inset-0">
            <InfiniteCanvas nodes={canvasNodes} edges={canvasEdges} view={canvasView}
              focusRequest={canvasFocus} onFocused={clearCanvasFocus}
              onUpdateNode={updateCanvasNode} onDeleteNode={deleteCanvasNode} onMoveNode={moveCanvasNode} onViewChange={setCanvasView}
              onImport={importCanvasImages} onLink={toggleCanvasLink}
              onAddText={(position) => setCanvasNodes(items => [...items, {
                ...position, id: crypto.randomUUID(), nodeType: 'text', source: 'canvas', title: t('文本', 'Text'), text: '',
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
            <Eye size={12} />{t('查看出图请求', 'Inspect Request')}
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
                  {t('提示词保持原视口构图与比例（4K 自动去黑边）', 'Lock exact viewport composition & framing (4K auto-crop bars)')}
                </label>
                <p className="text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {t('使用上次同步的画面生成，成图直发画布', 'Render the last synced frame and send the result to Canvas')}
                </p>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="shrink-0 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                    {t('出图比例', 'Aspect Ratio')}
                  </span>
                  <SelectControl
                    ariaLabel={t('同步画面出图比例', 'Synced Frame Aspect Ratio')}
                    className="h-7 flex-1 text-[11px]"
                    value={dccAspectRatio}
                    disabled={isGenerating}
                    onChange={(val) => setDccAspectRatio(val as LiveAspectPreset)}
                    options={[
                      {
                        value: 'auto',
                        label: t(
                          `跟随视口（${resolveLiveAspectRatio('auto', dccLiveFrame.camera?.width, dccLiveFrame.camera?.height)}）`,
                          `Match Viewport (${resolveLiveAspectRatio('auto', dccLiveFrame.camera?.width, dccLiveFrame.camera?.height)})`,
                        ),
                      },
                      ...LIVE_ASPECT_PRESETS.map((r) => ({ value: r, label: r })),
                    ]}
                  />
                </div>
              </div>
            )}
            <div className="shrink-0 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-2">
              <div className="text-[10px] font-semibold text-zinc-400">{t('结构图', 'Structure Guides')}</div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1.5">
                {([
                  ['depth', t('深度图', 'Depth Map')],
                  ['normal', t('法线图', 'Normal Map')],
                  ['lineart', t('线稿图', 'Lineart')],
                  ['colorBlocks', t('材质色块图', 'Material ID')],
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
                {promptMode === 'manual'
                  ? t('手动出图时，构图参考、控制图和局部材质绑定不参与生成。', 'In Manual Prompt mode, composition, structure guides, and local material bindings are bypassed.')
                  : t('构图参考按原画幅生成 4K 图，并随视口显示边线。材质色块图仅用于检查材质分区，不提交给 AI。', 'Composition is captured in 4K matching viewport edges. Material ID is for local inspection only.')}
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
                      {dccGuideLoading ? t('计算深度/线稿中…', 'Computing Depth / Lineart…') : t('预览控制图', 'Preview Control Maps')}
                    </button>
                  </div>
                  <div className="mt-1.5 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                    {t('在同步画面上点击打点即可绑定材质', 'Click the synced frame to add material pins')}
                  </div>
                </div>
              )}
              {!dccLiveActive && (sketchUpLink || modelUrl || sceneObjects.length > 0) && (
                <div className="mt-2 border-t border-white/10 pt-2 text-[11px] text-zinc-400">
                  {sketchUpLink && (
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {sketchUpLink.provider === '3ds-max' ? '3ds Max' : sketchUpLink.provider === 'blender' ? 'Blender' : 'SketchUp'} {t('同步', 'Synced')} · {new Date(sketchUpLink.syncedAt).toLocaleString(isEn ? 'en-US' : 'zh-CN')}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="secondary-button h-7 px-2.5 text-[11px]"
                    disabled={Boolean(modelUrl && readyModelUrl !== modelUrl)}
                    onClick={async () => {
                      try {
                        const images = viewportRef.current?.captureRenderInputs({ depth: true, normal: true, lineart: true, colorBlocks: true });
                        if (images) {
                          const pinsToBake: LiveMaterialPin[] = visibleLivePins.map((p) => ({
                            number: p.number,
                            targetX: p.targetX,
                            targetY: p.targetY,
                            labelX: p.labelX,
                            labelY: p.labelY,
                          }));
                          const referenceWithPins = images.referenceImage && pinsToBake.length > 0
                            ? await bakeMaterialPinsOnLiveImage(images.referenceImage, pinsToBake, { x: 0, y: 0, w: 1, h: 1 })
                            : images.referenceImage;
                          setGuidePreview({
                            ...images,
                            ...(referenceWithPins ? { referenceImage: referenceWithPins } : {}),
                          });
                        }
                      } catch (err) {
                        setError(err instanceof Error ? tr(err.message) : t('控制图生成失败。', 'Failed to capture control maps.'));
                      }
                    }}
                  >
                    {t('预览控制图', 'Preview Control Maps')}
                  </button>
                  {!!sketchUpLink?.warnings?.length && (
                    <details className="mt-1.5 text-[10px]">
                      <summary>{t(`材质导入提示（${sketchUpLink.warnings.length}）`, `Material Import Notes (${sketchUpLink.warnings.length})`)}</summary>
                      {sketchUpLink.warnings.map((message) => <p key={message}>{tr(message)}</p>)}
                    </details>
                  )}
                </div>
              )}
            </div>
            <label className="grid shrink-0 gap-1 text-[10px] text-zinc-500">
              {t('生成模式', 'Render Mode')}
              <SelectControl
                value={promptSelections.generationMode}
                disabled={!promptPresetCatalog || promptMode === 'manual'}
                onChange={(nextValue) => {
                  setPromptSelections((selections) => ({ ...selections, generationMode: nextValue }));
                  setPrompt((current) => {
                    if (nextValue === 'normal_render') {
                      return current.trim() ? current : defaultRenderPromptForLocale();
                    }
                    return isDefaultRenderPrompt(current) ? '' : current;
                  });
                }}
                className="h-8 px-1.5 text-[11px]"
                options={
                  promptPresetCatalog
                    ? promptPresetCatalog.generationModes.map((option) => ({ value: option.key, label: option.label }))
                    : [{ value: promptSelections.generationMode, label: t('加载中...', 'Loading…') }]
                }
              />
            </label>
            <div className="shrink-0 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-zinc-300">
                    {sameSpaceReference ? t('同空间效果参考图', 'Same-Space Angle Reference') : t('空间风格参考图', 'Style Reference')}
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-600">
                    {sameSpaceReference
                      ? t('添加上一机位的效果图，沿用材质和灯光。', 'Attach a render from another angle to preserve materials & lighting.')
                      : t('最多 1 张，重新上传会替换当前图片', 'Up to 1 image — uploading again replaces the current reference')}
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary-button h-7 shrink-0 px-2 text-[11px]"
                  onClick={() => styleReferenceInputRef.current?.click()}
                >
                  <Upload size={13} />{styleReference ? t('替换参考图', 'Replace') : t('添加参考图', 'Add Image')}
                </button>
              </div>
              {styleReference && (
                <div className="mt-2">
                  <div className="relative w-fit overflow-hidden rounded border border-white/10">
                    <img src={styleReference.image} className="h-14 w-20 object-cover" alt={t('空间风格参考图', 'Style Reference')} />
                    <button
                      type="button"
                      className="absolute right-0.5 top-0.5 rounded bg-black/70 p-0.5 text-zinc-300 hover:text-red-300"
                      title={t('删除空间风格参考图', 'Remove Style Reference')}
                      onClick={clearStyleReference}
                    >
                      <X size={11} />
                    </button>
                  </div>
                </div>
              )}
              <label className="mt-2 grid gap-1 text-[10px] text-zinc-500">
                {sameSpaceReference ? t('参考强度', 'Reference Weight') : t('风格强度', 'Style Weight')} {styleReferenceWeight.toFixed(2)}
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
                {isAnalyzingStyleReference ? t('正在分析风格...', 'Analyzing style…') : t('分析风格参考图', 'Analyze Style Reference')}
              </button>
              {stylePromptSuggestion ? (
                <details key={currentProjectId} className="mt-2 rounded-md border border-white/10">
                  <summary className="cursor-pointer rounded-md px-2 py-1.5 text-[11px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500">
                    {t('风格、氛围与光影比', 'Style, Atmosphere & Lighting Ratio')}
                    <span className="ml-2 workbench-muted" role="status">
                      {stylePromptAnalysisStatus || (canReviewStyleSuggestion ? t('可查看并应用分析结果', 'Review & apply extracted prompt') : '')}
                    </span>
                  </summary>
                  <div className="grid gap-2 border-t border-white/10 p-2">
                    <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed workbench-muted">
                      {stylePromptSuggestion}
                    </pre>
                    <button type="button" onClick={applyStyleAnalysisToPrompt} disabled={isAnalyzingStyleReference || !canReviewStyleSuggestion}
                      className="secondary-button h-7 justify-self-end px-2 text-[11px]">
                      <ClipboardPaste size={13} />{t('应用分析结果', 'Apply to Prompt')}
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
                <label htmlFor="render-prompt">{t('渲染提示词', 'Render Prompt')}</label>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] workbench-muted">
                  <input type="checkbox" role="switch" checked={promptMode === 'auto'}
                    onChange={(event) => setPromptMode(event.target.checked ? 'auto' : 'manual')}
                    className="accent-emerald-400" />
                  {t('自动提示词', 'Auto Prompt')}
                </label>
              </div>
              <textarea
                id="render-prompt"
                aria-describedby="render-prompt-mode-hint"
                aria-required={promptMode === 'manual'}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={promptMode === 'auto'
                  ? t('可留空，也可以补充渲染要求。', 'Optional — add lighting, mood, or material notes.')
                  : t('填写你希望 AI 怎么渲染。', 'Describe how AI should render this scene.')}
                className="min-h-20 w-full flex-1 resize-none rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3 text-sm font-normal leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-emerald-400/50"
              />
              <p id="render-prompt-mode-hint" className="text-[11px] workbench-muted">
                {promptMode === 'auto'
                  ? t('软件会补充内置出图要求。', '3SI automatically attaches spatial & material constraints.')
                  : styleReference
                    ? t('发送手写提示词和已添加的参考图。', 'Sends your custom prompt plus the attached reference image.')
                    : t('仅发送手写提示词。', 'Sends only your custom prompt.')}
              </p>
            </div>
            {!viewedCamera && !(dccLiveActive && dccLiveFrame) && <div className="text-[11px] text-amber-300/80">{t('请先添加相机，并点击列表中的查看按钮进入渲染视角。', 'Add a camera first and click the eye icon to enter its render view.')}</div>}
            {!promptPresetCatalog && <div className="text-[11px] text-amber-300/80">{t('提示词预设尚未加载，请检查本地后端。', 'Prompt presets have not loaded yet. Please check local backend.')}</div>}
            <div className="grid min-w-0 shrink-0 gap-1.5">
              {desktop && !useLegacyGptFrame && <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="shrink-0 text-[11px] workbench-muted">{t('输出清晰度', 'Resolution')}</span>
                <SelectControl ariaLabel={t('输出清晰度', 'Resolution')} className="h-[32px] flex-1" openAbove
                  value={activeRenderResolutions.includes(finalImageSize) ? finalImageSize : activeRenderDefaultRes}
                  disabled={isGenerating || isAnalyzingStyleReference || isOptimizingModel || activeRenderResolutions.length <= 1}
                  onChange={value => setFinalImageSize(value as GeminiImageSize)}
                  options={activeRenderResolutions.map(res => ({ value: res, label: res }))} />
              </div>}
              {desktop && <div className="flex min-w-0 items-center gap-1.5">
                <SelectControl ariaLabel={t('渲染模型', 'Render Model')} className="render-model-control h-[36px] min-w-0 flex-1" openAbove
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
                    { value: '', label: t('请选择模型', 'Select a model') },
                    ...(projectRenderChoice && !activeRenderOption
                      ? [{ value: choiceKey(projectRenderChoice), label: `${projectRenderChoice.model}${t('（不可用）', ' (Unavailable)')}`, disabled: true }]
                      : []),
                    ...configuredRenderOptions.map(({ choice, label }) => ({ value: choiceKey(choice), label })),
                  ]} />
                <button type="button" className="secondary-button h-[36px] shrink-0" disabled={isGenerating || isAnalyzingStyleReference}
                  aria-label={t('配置三维渲染模型', 'Configure 3D Render Models')} title={t('配置三维渲染模型', 'Configure 3D Render Models')} onClick={() => setDesktopSettingsSection('service-render')}><Settings size={14} /></button>
              </div>}
              {!desktop && !activeImageApiConfigured && <div className="text-[11px] text-amber-300/80">{t('渲染服务尚未配置', 'Render service not configured')}</div>}
              {(() => {
                const isCloudRender = activeRenderChoice?.serviceId === '3si-cloud' && Boolean(activeCloudRenderModel || trialStatus.render);
                const effRes = activeRenderResolutions.includes(finalImageSize) ? finalImageSize : activeRenderDefaultRes;
                const cloudPts = isCloudRender
                  ? (activeCloudRenderModel
                    ? (effRes === '1K' && activeCloudRenderModel.costPoints1k != null
                      ? activeCloudRenderModel.costPoints1k
                      : effRes === '4K' || effRes === '8K'
                        ? Math.ceil(activeCloudRenderModel.costPoints * (effRes === '8K' ? 1.8 : 1.35))
                        : activeCloudRenderModel.costPoints)
                    : (trialStatus.render?.costPoints ?? 0))
                  : 0;
                return <>
                  <button onClick={() => void handleGenerate()} disabled={isGenerating || (Boolean(desktop) && isAnalyzingStyleReference) || isOptimizingModel || !promptPresetCatalog || (!viewedCamera && !(dccLiveActive && dccLiveFrame)) || renderBalanceInsufficient} className="primary-button h-10 justify-center">
                    {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    {isGenerating
                      ? t('正在生成图像...', 'Generating render…')
                      : `${t('生成渲染图', 'Generate Render')}${cloudPts > 0 ? t(` · ${cloudPts} 积分`, ` · ${cloudPts} pts`) : ''}`}
                  </button>
                  {desktop && latestImageHistoryItem && <button type="button" className="secondary-button justify-center text-xs"
                    onClick={() => showResultOnCanvas(latestImageHistoryItem.id)}>{t('在画布查看', 'View on Canvas')}</button>}
                  {!desktop && <div className={`text-center text-[11px] font-semibold ${pricingLoadFailed ? 'text-amber-300' : renderBalanceInsufficient ? 'text-red-300' : 'text-emerald-300'}`}>
                    {renderCostText}
                  </div>}
                  {isCloudRender && <div className="text-center text-[11px] text-zinc-400">
                    {t(
                      `${effRes} 每次 ${cloudPts} 积分 · 余额 ${trialStatus.license?.balancePoints ?? 0} 积分`,
                      `${effRes} · ${cloudPts} pts/run · Balance ${trialStatus.license?.balancePoints ?? 0} pts`,
                    )}
                  </div>}
                </>;
              })()}
            </div>
            {error && <div className="rounded-md border border-red-400/20 bg-red-400/5 p-2 text-xs leading-relaxed text-red-300">{tr(error)}</div>}
          </div>
        </Panel>

        {!(dccLiveActive && dccLiveFrame) && (
        <Panel title={t('相机', 'Cameras')} hint={desktop ? undefined : t('自由视口中编辑目标相机', 'Edit cameras in Free View')} className="col-start-1 row-start-1">
          <div className="h-full overflow-y-auto text-xs"
            ref={(node) => { if (node) node.inert = workspaceBlocked; }}>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 px-2 py-2">
              <button type="button" className="secondary-button flex-1 whitespace-nowrap" disabled={Boolean(cameraPlacement) || isCapturingRender || motionPreviewing || motionRecording || editorView !== 'perspective'}
                title={editorView === 'perspective' ? t('按当前视口增加相机', 'Create camera from current view') : t('请先切换到透视视口', 'Switch to perspective view first')}
                onClick={addViewportCamera}>
                <Plus size={13} />{t('从当前视口', 'From View')}
              </button>
              <button type="button" className="secondary-button flex-1 whitespace-nowrap" disabled={Boolean(cameraPlacement) || isCapturingRender} onClick={beginCameraPlacement}>
                <Plus size={13} />{t('顶视图布置', 'Place from Top')}
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto p-1.5">
              <button
                className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${!viewedCamera && editorView === 'perspective' ? 'bg-emerald-400/15 text-emerald-200' : 'text-zinc-400 hover:bg-white/5'}`}
                onClick={enterFreeViewport}
              >
                <Eye size={13} />{t('自由视口', 'Free View')}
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
                    <CameraIcon size={13} className="shrink-0" /><span className="truncate">{tr(camera.name)}</span>
                  </button>
                  <button
                    className={`px-1.5 py-1.5 ${viewedCameraId === camera.id ? 'text-emerald-300' : 'text-zinc-600 hover:text-zinc-200'}`}
                    title={t(`查看 ${camera.name}`, `View ${tr(camera.name)}`)}
                    onClick={() => viewCamera(camera.id)}
                  >
                    <Eye size={13} />
                  </button>
                  <button className="px-2 py-1.5 text-zinc-600 hover:text-red-300" title={t(`删除 ${camera.name}`, `Delete ${tr(camera.name)}`)} onClick={() => deleteCamera(camera.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            {selectedCamera && (
              <div className="border-t border-white/10 p-2">
                <div className="mb-2 grid gap-1.5">
                  <label className="field-label">
                    {t('相机高度（mm）', 'Camera Height (mm)')}
                    <input type="number" step="10" value={Number((selectedCamera.position[1] * 1000).toFixed(2))}
                      onChange={event => handleCameraHeightChange(event.target.value)} className="field-control" />
                  </label>
                  {!viewedCameraId && <button type="button" className="primary-button justify-center"
                    onClick={() => viewCamera(selectedCamera.id)}><Eye size={13} />{t('进入相机视角', 'Enter Camera View')}</button>}
                  <label className="field-label">
                    {t('焦距（mm）', 'Focal Length (mm)')}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={focalLengthDraft ?? String(selectedCamera.focalLength)}
                      onChange={event => {
                        const raw = event.target.value;
                        if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
                        setFocalLengthDraft(raw);
                        const parsed = Number.parseFloat(raw);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          handleCameraPropertyChange('focalLength', raw);
                        }
                      }}
                      onBlur={() => {
                        if (focalLengthDraft !== null) {
                          const parsed = Number.parseFloat(focalLengthDraft);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            handleCameraPropertyChange('focalLength', String(parsed));
                          }
                        }
                        setFocalLengthDraft(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
                      }}
                      className="field-control"
                    />
                  </label>
                </div>
                <div className="mb-2 grid gap-1">
                  <button
                    type="button"
                    title={t('开启后锁定水平左右转向，保持墙体竖线垂直', 'Lock horizontal left/right yaw and keep vertical lines straight')}
                    className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition ${
                      selectedCamera.projectionMode === 'two-point'
                        ? 'border-emerald-400/60 bg-emerald-400/15 font-medium text-emerald-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'
                    }`}
                    aria-pressed={selectedCamera.projectionMode === 'two-point'}
                    onClick={() => handleProjectionModeChange(selectedCamera.projectionMode === 'two-point' ? 'perspective' : 'two-point')}
                  >
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${selectedCamera.projectionMode === 'two-point' ? 'bg-emerald-400' : 'bg-zinc-500/50'}`} />
                    {t('两点透视', '2-Point Perspective')}
                  </button>
                </div>
                <div className="mb-2 grid gap-1">
                  <button
                    type="button"
                    aria-pressed={selectedCamera.targetLocks.sameHeight}
                    title={t('开启后锁定上下俯仰，保持相机与目标点同高', 'Lock vertical up/down pitch and keep camera & target at equal elevation')}
                    className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition ${
                      selectedCamera.targetLocks.sameHeight
                        ? 'border-emerald-400/60 bg-emerald-400/15 font-medium text-emerald-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'
                    }`}
                    onClick={() => handleTargetLockChange('sameHeight', !selectedCamera.targetLocks.sameHeight)}
                  >
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${selectedCamera.targetLocks.sameHeight ? 'bg-emerald-400' : 'bg-zinc-500/50'}`} />
                    {t('同高锁定', 'Lock Elevation')}
                  </button>
                </div>
                <div className="mb-2 rounded border border-white/10 bg-[var(--three-control-bg)] p-1.5">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-500">
                    <span>{t('相机旋转', 'Camera Roll')}</span>
                    <span>{(selectedCamera.rollQuarterTurns ?? 0) * 90}°</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      className="secondary-button h-7 justify-center px-2 text-[11px]"
                      title={t('相机左旋 90°', 'Roll Left 90°')}
                      onClick={() => handleCameraRoll(-1)}
                    >
                      <RotateCcw size={13} />{t('左旋 90°', 'Roll -90°')}
                    </button>
                    <button
                      type="button"
                      className="secondary-button h-7 justify-center px-2 text-[11px]"
                      title={t('相机右旋 90°', 'Roll Right 90°')}
                      onClick={() => handleCameraRoll(1)}
                    >
                      <RotateCw size={13} />{t('右旋 90°', 'Roll +90°')}
                    </button>
                  </div>
                </div>
                <div className="mb-2 grid gap-1.5">
                  <label className="grid gap-1 text-[10px] text-zinc-500">
                    {t('裁切 unit', 'Near Clip (m)')}
                    <input
                      type="text"
                      inputMode="decimal"
                      value={nearClipDraft ?? String(selectedCamera.nearClip)}
                      onChange={(event) => {
                        const raw = event.target.value;
                        if (raw !== '' && !/^\d*\.?\d*$/.test(raw)) return;
                        setNearClipDraft(raw);
                        if (raw.trim() === '0') {
                          handleCameraPropertyChange('nearClip', '0');
                          return;
                        }
                        const parsed = Number.parseFloat(raw);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          handleCameraPropertyChange('nearClip', raw);
                        }
                      }}
                      onBlur={() => {
                        if (nearClipDraft !== null) {
                          const trimmed = nearClipDraft.trim();
                          if (trimmed === '0' || trimmed === '') {
                            handleCameraPropertyChange('nearClip', '0');
                          } else {
                            const parsed = Number.parseFloat(trimmed);
                            if (Number.isFinite(parsed) && parsed >= 0) {
                              handleCameraPropertyChange('nearClip', String(parsed));
                            }
                          }
                        }
                        setNearClipDraft(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
                      }}
                      className="h-7 w-full rounded border border-white/10 bg-[var(--three-control-bg)] px-2 text-zinc-200 outline-none focus:border-emerald-400/50"
                    />
                  </label>
                </div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>{t('相机安全框', 'Safe Frame')}</span>
                  <span>{selectedCamera.frame.width} × {selectedCamera.frame.height}</span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {!useLegacyGptFrame && !officialGoogleRender && !officialOpenAiRender && (
                    <button
                      className={`rounded border px-2 py-1.5 text-[11px] ${selectedCamera.frame.mode === 'viewport' ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-200' : 'border-white/10 bg-white/5 text-zinc-400 hover:bg-white/10'}`}
                      onClick={() => handleFramePresetChange('viewport')}
                    >
                      {t('当前视口', 'Viewport')}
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
                  <div className="mt-1.5 text-[10px] leading-relaxed text-amber-200/70">{t('参考图会严格裁剪；AI 输出比例由当前接口决定，可能需要二次裁剪。', 'Reference pass crops strictly to viewport; final AI ratio depends on the provider.')}</div>
                )}
                {useLegacyGptFrame && (
                  <div className="mt-1.5 text-[10px] leading-relaxed text-emerald-200/70">{t('GPT 图像渲染仅提供横图 16:9、方图 1:1、竖图 9:16 三档安全框。', 'GPT Image rendering supports 16:9, 1:1, and 9:16 safe frames.')}</div>
                )}
              </div>
            )}
          </div>
        </Panel>
        )}

        <Panel title={t('局部材质绑定', 'Local Material Binding')} hint={t('同图自动合并区域', 'Auto-merges identical textures')} className="col-span-2 col-start-1 row-start-2" blocked={workspaceBlocked}>
          <div className="flex h-full min-h-0 flex-col gap-2 p-2">
            <div className="flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-1">
              {(['hard', 'soft', 'light_strip'] as MaterialCategory[]).map((category) => {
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
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <EmbeddedObjectActions
                  editor={viewEditor}
                  disabled={toolsDisabled}
                  stopDrawing={stopDrawing}
                  brushCount={currentCameraAnnotations.strokes.length}
                  noteCount={currentNoteOverlayCount}
                />
                {materialBindings.length > 0 && (
                  <button
                    type="button"
                    className="flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold transition hover:bg-white/10"
                    style={{ color: 'var(--desktop-text, #fafafa)' }}
                    title={t('一键隐藏或恢复全部绑定（换相机出图无需删除）', 'Hide or restore all bindings without deleting')}
                    onClick={() => {
                      const allHidden = materialBindings.every((b) => b.hidden);
                      setMaterialBindings((prev) => prev.map((b) => ({ ...b, hidden: !allHidden })));
                    }}
                  >
                    {materialBindings.every((b) => b.hidden) ? <Eye size={11} /> : <EyeOff size={11} />}
                    {materialBindings.every((b) => b.hidden) ? t('全部显示', 'Show All') : t('全部隐藏', 'Hide All')}
                  </button>
                )}
                <span className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {t(`生效 ${activeMaterialBindings.length}/${materialBindings.length}`, `Active ${activeMaterialBindings.length}/${materialBindings.length}`)}
                </span>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {visibleMaterialBindings.length === 0 ? (
                <div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-white/10 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {t(`点击左上角定位图标，在画面打标写文字或绑定${materialCategoryLabel(activeMaterialCategory)}贴图 / 纯色`, `Click the Pin icon at top-left to place callouts, type notes, or bind ${materialCategoryLabel(activeMaterialCategory)} textures / colors`)}
                </div>
              ) : (
                visibleMaterialBindings.map((binding, idx) => {
                  const isHighlighted = highlightedBindingId === binding.id;
                  const isSelected = isHighlighted || binding.regions.some((region) => includesMaterialRegion(selectedMaterialRegions, region));
                  const pinNo = pinNumberByBindingId.get(binding.id);
                  const badgeText = pinNo ? formatCircledNumber(pinNo) : `M${idx + 1}`;
                  const titleText = binding.objectName?.trim()
                    || binding.instruction.replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*/i, '').trim()
                    || (pinNo ? t(`编号 ${formatCircledNumber(pinNo)}`, `Pin ${formatCircledNumber(pinNo)}`) : binding.regions[0]?.label || t(`材质 ${idx + 1}`, `Material ${idx + 1}`));
                  const subtitleText = pinNo
                    ? t(`${binding.regions.length} 个点位 · 双击编辑`, `${binding.regions.length} pin${binding.regions.length > 1 ? 's' : ''} · Double-click`)
                    : t(`${binding.regions.length} 个区域 · 双击编辑`, `${binding.regions.length} region${binding.regions.length > 1 ? 's' : ''} · Double-click`);
                  return (
                    <div
                      key={binding.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isHighlighted}
                      onMouseEnter={() => setHoveredBindingId(binding.id)}
                      onMouseLeave={() => setHoveredBindingId((prev) => (prev === binding.id ? null : prev))}
                      onDragOver={(event) => {
                        if (Array.from(event.dataTransfer.types || []).includes('Files')) {
                          event.preventDefault();
                          event.stopPropagation();
                          event.dataTransfer.dropEffect = 'copy';
                          if (materialDropTargetId !== binding.id) setMaterialDropTargetId(binding.id);
                        }
                      }}
                      onDragLeave={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null) && materialDropTargetId === binding.id) {
                          setMaterialDropTargetId(null);
                        }
                      }}
                      onDrop={(event) => {
                        setMaterialDropTargetId(null);
                        const file = Array.from(event.dataTransfer.files || []).find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name));
                        if (!file) return;
                        event.preventDefault();
                        event.stopPropagation();
                        void handleDropMaterialOnBinding(binding.id, file);
                      }}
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
                      title={binding.hidden
                        ? t('已隐藏（不参与本次出图）· 点击小眼睛恢复', 'Hidden (excluded from render) · Click eye icon to restore')
                        : t('单击高亮定位，双击编辑材质与说明', 'Click to highlight · Double-click to edit texture & notes')}
                      className={`group relative flex h-16 w-48 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition ${binding.hidden ? 'opacity-45' : ''}`}
                      style={{
                        borderColor: materialDropTargetId === binding.id ? '#10b981' : isSelected ? '#ef4444' : 'var(--desktop-border, rgba(255, 255, 255, 0.12))',
                        background: materialDropTargetId === binding.id ? 'rgba(16, 185, 129, 0.14)' : isSelected ? 'rgba(239, 68, 68, 0.08)' : 'var(--three-control-bg)',
                      }}
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border border-black/15 bg-black/10">
                        {binding.referenceImage ? (
                          <img src={binding.referenceImage} alt={titleText} className="h-full w-full object-cover" />
                        ) : (
                          <div className="grid h-full w-full place-items-center border border-dashed border-red-400/50 text-[10px] text-red-500">
                            {t('待配', 'Unset')}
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
                        title={binding.hidden ? t('恢复显示（参与出图）', 'Show (include in render)') : t('隐藏（保留数据，不参与本次出图）', 'Hide (keep saved, exclude from render)')}
                        className={`absolute right-6 top-1 grid h-4 w-4 place-items-center rounded-full bg-black/60 text-[10px] text-white transition hover:bg-zinc-700 ${binding.hidden ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMaterialBindings((prev) => prev.map((item) => (item.id === binding.id ? { ...item, hidden: !item.hidden } : item)));
                        }}
                      >
                        {binding.hidden ? <EyeOff size={10} /> : <Eye size={10} />}
                      </button>
                      <button
                        type="button"
                        title={t('删除此材质绑定', 'Delete Material Group')}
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
          title={t('图片生成', 'Render Output')}
          className="col-start-3 row-start-2"
          blocked={workspaceBlocked}
          actions={(
            <button
              type="button"
              className="secondary-button h-6 px-2 text-[10px]"
              onClick={openPromptPreview}
            >
              <Eye size={12} />{t('查看出图请求', 'Inspect Request')}
            </button>
          )}
        >
          <div id="workbench-render-result" tabIndex={-1} role="region" aria-label={t('渲染结果', 'Render Result')} className="flex h-full flex-col justify-between gap-3 p-3">
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
              {latestImageHistoryItem?.generatedImage ? (
                <img
                  src={latestImageHistoryItem.generatedImage}
                  alt={t('本次生成图片', 'Latest Render')}
                  className="h-full w-full cursor-zoom-in object-contain"
                  onDoubleClick={() => openImagePreview({
                    title: t('本次生成图片', 'Latest Render'),
                    image: latestImageHistoryItem.generatedImage ?? '',
                    fileName: '3d-render-latest.png',
                  })}
                />
              ) : (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs leading-relaxed text-zinc-600">
                  {t('生成完成后，这里会显示本次图片的下载入口。', 'Your generated render will appear here once complete.')}
                </div>
              )}
            </div>
            {hasActualImageDimensions(latestImageHistoryItem) && (
              <div className={`shrink-0 text-center text-[10px] ${actualImageMeets2K(latestImageHistoryItem) ? 'text-zinc-500' : 'text-amber-300'}`}>
                {t('实际尺寸', 'Actual Size')} {latestImageHistoryItem?.actualImageWidth} × {latestImageHistoryItem?.actualImageHeight}
                {!actualImageMeets2K(latestImageHistoryItem) && t(' · 上游未达到 2K', ' · Below 2K')}
              </div>
            )}
            <div className="grid shrink-0 grid-cols-2 gap-2">
              <button
                type="button"
                className="secondary-button h-10 justify-center text-xs"
                disabled={!latestImageHistoryItem?.generatedImage}
                onClick={() => void downloadLatestImage()}
              >
                <Download size={14} />{t('下载这次图片', 'Download Render')}
              </button>
              <button
                type="button"
                className="secondary-button h-10 justify-center text-xs"
                onClick={() => setIsHistoryDialogOpen(true)}
              >
                <Eye size={14} />{t('查看历史记录', 'History')}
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
              <button type="button" onClick={closeImagePreview} className="icon-button-small" title={t('关闭', 'Close')}>
                <X size={17} />
              </button>
            </div>
            <div className="min-h-0 flex-1 bg-[var(--three-control-bg)] p-4">
              <img src={previewImage.image} alt={previewImage.title} className="h-full w-full object-contain" />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-4">
              <button type="button" onClick={closeImagePreview} className="secondary-button">{t('关闭', 'Close')}</button>
              <button type="button" onClick={() => void downloadPreviewImage()} className="primary-button">
                <Download size={14} />{t('下载', 'Download')}
              </button>
            </div>
          </div>
        </div>
      )}

      {isPromptDialogOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label={t('查看出图请求', 'Inspect Render Request')}
            onKeyDown={(event) => { if (event.key === 'Escape') setIsPromptDialogOpen(false); }}
            className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl">
            <div className="flex shrink-0 items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">{t('查看出图请求', 'Inspect Render Request')}</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  {promptPreviewTab === 'prompt'
                    ? t('包含按当前设置附加的结构和材质约束。', 'Includes spatial structure and local material constraints attached by 3SI.')
                    : t('发往应用接口的参数预览，省略图片数据。', 'API payload preview (base64 image buffers omitted).')}
                </p>
              </div>
              <button autoFocus type="button" onClick={() => setIsPromptDialogOpen(false)} className="icon-button-small" title={t('关闭', 'Close')}>
                <X size={17} />
              </button>
            </div>
            <div className="px-5 pt-4">
              <div className="workbench-tabs" role="group" aria-label={t('出图请求格式', 'Request Format')}>
                {([['prompt', t('提交给模型的文字', 'Compiled Prompt')], ['json', t('请求 JSON', 'Request JSON')]] as const).map(([tab, label]) => (
                  <button key={tab} type="button" aria-pressed={promptPreviewTab === tab}
                    onClick={() => { setPromptPreviewTab(tab); setPromptCopyStatus('idle'); }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
              <pre className="min-h-52 whitespace-pre-wrap break-words rounded-md border border-white/10 bg-[var(--three-control-bg)] p-4 text-xs leading-relaxed">
                {selectedPromptPreview || currentPreview?.error || t('正在整理出图提示词…', 'Compiling render prompt…')}
              </pre>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 px-5 py-4">
              <span role="status" className={`text-xs ${promptCopyStatus === 'copied' ? 'text-emerald-300' : promptCopyStatus === 'failed' ? 'text-red-300' : 'workbench-muted'}`}>
                {promptCopyStatus === 'copied' ? t('已复制', 'Copied') : promptCopyStatus === 'failed' ? t('复制失败', 'Copy failed') : ''}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsPromptDialogOpen(false)} className="secondary-button">{t('关闭', 'Close')}</button>
                <button type="button" onClick={() => void copyPromptPreview()} disabled={!selectedPromptPreview} className="primary-button">
                  <ClipboardPaste size={14} />{t('复制', 'Copy')}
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
                <h2 className="text-sm font-semibold">{t('生成历史记录', 'Generation History')}</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  {t(`共 ${imageHistory.length + canvasImageHistory.length} 张结果图。`, `${imageHistory.length + canvasImageHistory.length} output image(s) total.`)}
                </p>
              </div>
              <button type="button" onClick={() => setIsHistoryDialogOpen(false)} className="icon-button-small" title={t('关闭', 'Close')}>
                <X size={17} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-5">
              {canvasImageHistory.length > 0 && <section className="mb-5">
                <h3 className="mb-2 text-sm font-semibold">{t('画布图片', 'Canvas Images')}</h3>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                  {canvasImageHistory.map(node => <article key={node.id} className="overflow-hidden rounded-md border border-white/10 bg-[var(--three-control-bg)]">
                    <img src={node.image} alt={node.title} className="aspect-video w-full object-contain" loading="lazy" />
                    <div className="grid gap-1 p-2 text-xs">
                      <strong>{node.title}</strong>
                      <span className="break-all workbench-muted">{[node.generation?.serviceName, node.generation?.serviceChoice.model, formatImageTaskTime(node.generation?.elapsedMs)].filter(Boolean).join(' · ')}</span>
                      <p className="line-clamp-2 break-words" title={node.generation?.prompt}>{node.generation?.prompt}</p>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className="secondary-button" onClick={() => { setIsHistoryDialogOpen(false); openCanvasImage(node.id); }}>{t('在画布查看', 'View on Canvas')}</button>
                        <button type="button" className="secondary-button" onClick={() => void downloadImageSource(node.image!, node.title)}><Download size={12} />{t('下载', 'Download')}</button>
                      </div>
                    </div>
                  </article>)}
                </div>
              </section>}
              {canvasImageHistory.length > 0 && imageHistory.length > 0 && <h3 className="mb-2 text-sm font-semibold">{t('三维渲染', '3D Renders')}</h3>}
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
                            title={t('双击放大', 'Double-click to zoom')}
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
                            {t(`选择图片 ${index + 1}`, `Select #${index + 1}`)}
                          </label>
                          <div className="text-[11px] leading-relaxed workbench-muted">
                            <div>{item.serviceName ? tr(item.serviceName) : (item.renderProvider === 'gpt' ? t('GPT 图像', 'GPT Image') : t('Gemini 图像', 'Gemini Image'))}</div>
                            <div>{item.model ?? DEFAULT_GEMINI_MODEL}</div>
                            {'name' in item.camera && <div>{t('机位', 'Camera')} {tr(item.camera.name)} · {item.camera.focalLength} mm</div>}
                            {item.elapsedMs !== undefined && <div>{t('耗时', 'Elapsed')} {formatImageTaskTime(item.elapsedMs)}</div>}
                            {item.aspectRatio && <div>{t('画幅', 'Aspect')} {item.aspectRatio}</div>}
                            {hasActualImageDimensions(item) && (
                              <div className={actualImageMeets2K(item) ? '' : 'text-amber-300'}>
                                {t('实际尺寸', 'Size')} {item.actualImageWidth} × {item.actualImageHeight}
                                {!actualImageMeets2K(item) && t(' · 上游未达到 2K', ' · Below 2K')}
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
                                    title={t('双击放大', 'Double-click to zoom')}
                                  >
                                    <img src={preview.image} alt={preview.title} className="h-full w-full cursor-zoom-in object-cover" />
                                  </button>
                                  <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                                    <span className="min-w-0 truncate text-[11px] workbench-muted">{preview.title.replace(` ${index + 1}`, '')}</span>
                                    <button
                                      type="button"
                                      className="rounded p-0.5 workbench-muted hover:bg-white/10 hover:text-emerald-200"
                                      title={t(`下载${preview.title}`, `Download ${preview.title}`)}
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
                            <button type="button" className="secondary-button h-7 px-2 text-[11px]" onClick={() => restoreFromHistory(item)}>{t('恢复参数', 'Restore Params')}</button>
                            <button type="button" className="secondary-button h-7 px-2 text-[11px]" onClick={() => void downloadHistoryImages([item])}>
                              <Download size={12} />{t('下载', 'Download')}
                            </button>
                          </div>
                          {desktop && <button type="button" className="secondary-button w-full" onClick={() => showResultOnCanvas(item.id)}>{t('在画布查看', 'View on Canvas')}</button>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : canvasImageHistory.length ? null : (
                <div className="flex min-h-64 items-center justify-center rounded-md border border-dashed border-white/10 text-sm workbench-muted">
                  {t('还没有生成历史。', 'No generation history yet.')}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 px-5 py-4">
              <span className="text-xs workbench-muted">{t(`已选择 ${selectedHistoryIds.size} 张`, `${selectedHistoryIds.size} selected`)}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsHistoryDialogOpen(false)} className="secondary-button">{t('关闭', 'Close')}</button>
                {imageHistory.length > 0 && <>
                  <button type="button" onClick={() => void downloadHistoryImages(imageHistory)} className="secondary-button">
                    <Download size={14} />{canvasImageHistory.length ? t('下载所有渲染图', 'Download All Renders') : t('下载所有图片', 'Download All')}
                  </button>
                  <button type="button" disabled={!selectedHistoryIds.size} onClick={() => void downloadSelectedHistoryImages()} className="primary-button">
                    <Download size={14} />{t('下载选中图片', 'Download Selected')}
                  </button>
                </>}
              </div>
            </div>
          </div>
        </div>
      )}

      {regionDialogBinding && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label={t('编辑材质绑定', 'Edit Material Binding')} onKeyDown={(event) => { if (event.key === 'Escape') setRegionDialogBindingId(null); }}
            className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden workbench-float rounded-lg border shadow-2xl">
            <div className="flex shrink-0 items-start justify-between border-b border-white/10 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold">{t('绑定区域', 'Material Binding')}</h2>
                <p className="mt-1 text-xs leading-relaxed workbench-muted">
                  {t(
                    `${materialCategoryLabel(regionDialogBinding.category)}材质已绑定 ${regionDialogBinding.regions.length} 个区域。`,
                    `${materialCategoryLabel(regionDialogBinding.category)} group bound to ${regionDialogBinding.regions.length} target(s).`,
                  )}
                </p>
              </div>
              <button autoFocus type="button" onClick={() => setRegionDialogBindingId(null)} className="icon-button-small" title={t('关闭', 'Close')}>
                <X size={17} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-auto p-5">
              <div className="mb-4 grid grid-cols-2 gap-3">
                <div
                  onDragOver={(event) => {
                    if (Array.from(event.dataTransfer.types || []).includes('Files')) {
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = 'copy';
                      if (materialDropTargetId !== `dialog:${regionDialogBinding.id}`) {
                        setMaterialDropTargetId(`dialog:${regionDialogBinding.id}`);
                      }
                    }
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null) && materialDropTargetId === `dialog:${regionDialogBinding.id}`) {
                      setMaterialDropTargetId(null);
                    }
                  }}
                  onDrop={(event) => {
                    setMaterialDropTargetId(null);
                    const file = Array.from(event.dataTransfer.files || []).find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name));
                    if (!file) return;
                    event.preventDefault();
                    event.stopPropagation();
                    void handleDropMaterialOnBinding(regionDialogBinding.id, file);
                  }}
                  title={regionDialogBinding.referenceImage
                    ? t('支持 Ctrl+C 复制此贴图 · 按 Ctrl+V 或拖入新图片即可替换', 'Press Ctrl+C to copy · Press Ctrl+V or drag & drop an image to replace')
                    : t('按 Ctrl+V 粘贴图片或直接从电脑拖入图片', 'Press Ctrl+V to paste or drag & drop an image here')}
                  className={`overflow-hidden rounded-md border bg-[var(--three-control-bg)] transition ${
                    materialDropTargetId === `dialog:${regionDialogBinding.id}`
                      ? 'border-emerald-400 ring-2 ring-emerald-400/40'
                      : 'border-white/10'
                  }`}
                >
                  {regionDialogBinding.referenceImage ? (
                    <img src={regionDialogBinding.referenceImage} className="h-28 w-full object-cover" alt={t(`${materialCategoryLabel(regionDialogBinding.category)}材质参考图`, `${materialCategoryLabel(regionDialogBinding.category)} Reference`)} />
                  ) : (
                    <div className="flex h-28 flex-col items-center justify-center gap-1.5 border-b border-dashed border-red-400/30 px-3 text-center">
                      <span className="text-xs font-medium text-red-400">{t('待配材质（未配图时出图将自动跳过）', 'No texture assigned (skipped during render until bound)')}</span>
                      <span className="text-[10px] workbench-muted">{t('按 Ctrl+V 粘贴、直接拖入图片、选资源库或点纯色即可绑定', 'Press Ctrl+V, drag & drop an image, pick from Library, or click a solid swatch')}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/10 px-2 py-1.5 text-[11px] workbench-muted">
                    <div className="flex items-center gap-1">
                      {desktop ? (
                        <button
                          type="button"
                          className="secondary-button !h-6 !px-2 text-[10px]"
                          onClick={() => {
                            setReplacingBindingId(regionDialogBinding.id);
                            setLibraryPickerMode('material');
                          }}
                        >
                          {t('资源库', 'Library')}
                        </button>
                      ) : (
                        <span className="text-[10px] workbench-muted">Ctrl+C / Ctrl+V</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        defaultValue="#E6DDD1"
                        title={t('自定义纯色', 'Custom Solid Color')}
                        onChange={(event) => updateMaterialBindingSolidColor(regionDialogBinding.id, event.target.value)}
                        className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
                      />
                      {['#F3EFEA', '#E6DDD1', '#D6C3A5', '#B8A99A', '#7A7D82', '#2E3033'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          title={t(`设为纯色 ${hex}`, `Set solid color ${hex}`)}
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
                        <span className="text-[11px] font-medium">{t('视口同步 · 编号箭头定位', 'Viewport Sync · Numbered Pin Anchor')}</span>
                        <span className="text-[10px] workbench-muted">{t('出图时将自动结合深度图锁定远近与方位', 'Automatically locks 3D depth & spatial zone on render')}</span>
                      </div>
                      <div className="border-t border-white/10 px-2 py-1 text-[11px] workbench-muted">{t('无需黑白 Mask · 省一半参考图额度', 'Mask-free · Saves 50% reference image slots')}</div>
                    </>
                  ) : (
                    <>
                      {regionMaskPreview
                        ? <img src={regionMaskPreview} className="h-28 w-full bg-black object-contain" alt={`${materialCategoryLabel(regionDialogBinding.category)} Mask`} />
                        : <div className="grid h-28 place-items-center text-xs workbench-muted">{t('暂无当前视角的 Mask', 'No mask in current camera view')}</div>}
                      <div className="border-t border-white/10 px-2 py-1 text-[11px] workbench-muted">{t('当前视角 Mask · 白色为可见绑定区域', 'Current View Mask · White = bound surface')}</div>
                    </>
                  )}
                </div>
              </div>

              <div className="mb-4 rounded-md border border-white/10 bg-[var(--three-control-bg)] p-3">
                <label className="grid gap-1 text-[11px] workbench-muted">
                  {t('统一强度', 'Binding Strength')} {regionDialogBinding.weight.toFixed(2)}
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

                {regionDialogBinding.category === 'hard' && !pinNumberByBindingId.has(regionDialogBinding.id) && (
                  <div className="mt-3 grid gap-2 rounded-md border border-white/10 bg-black/15 p-2.5">
                    <div>
                      <div className="text-[11px] font-semibold">{t('物理镜面反射（按需单帧渲染）', 'Planar Mirror Reflection (On-Demand)')}</div>
                      <div className="mt-0.5 text-[10px] leading-relaxed workbench-muted">
                        {regionDialogBinding.mirrorTone
                          ? t('预览控制图与出图时将自动计算真实镜中倒影，平时操作 3D 视口零卡顿', 'Renders true mirror reflection during Control Map preview & AI Render with zero viewport lag')
                          : t('开启后无需上传贴图，自动在底图中渲染真实镜面反射', 'Enable to render real 3D mirror reflection into the base reference image')}
                      </div>
                    </div>
                    <SelectControl
                      value={regionDialogBinding.mirrorTone ?? ''}
                      onChange={(nextValue) => updateMaterialBindingMirrorTone(regionDialogBinding.id, nextValue as MirrorTone | '')}
                      className="h-8 w-full px-2 text-[11px]"
                      options={[
                        { value: '', label: t('普通材质', 'Standard') },
                        { value: 'silver', label: t('高清银镜', 'Clear Silver') },
                        { value: 'grey', label: t('灰镜', 'Smoked Grey') },
                        { value: 'bronze', label: t('茶镜', 'Bronze Mirror') },
                        { value: 'antique', label: t('微做旧镜', 'Antique Mirror') },
                      ]}
                    />
                  </div>
                )}

                {regionDialogBinding.category === 'hard' && !regionDialogBinding.mirrorTone && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      {t('材质类型', 'Material Type')}
                      <SelectControl
                        value={regionDialogBinding.materialKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'materialKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: t('按图片参考', 'Match Reference Image') },
                          ...(promptPresetCatalog?.hardMaterials ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      {t('表面质感', 'Surface Finish')}
                      <SelectControl
                        value={regionDialogBinding.finishKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'finishKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: t('按图片参考', 'Match Reference Image') },
                          ...(promptPresetCatalog?.hardFinishes ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] workbench-muted">
                      {t('纹理控制', 'Grain / Texture')}
                      <SelectControl
                        value={regionDialogBinding.textureKey ?? ''}
                        onChange={(nextValue) => updateHardMaterialBindingOption(regionDialogBinding.id, 'textureKey', nextValue)}
                        className="h-8 px-2 text-[11px]"
                        options={[
                          { value: '', label: t('按图片参考', 'Match Reference Image') },
                          ...(promptPresetCatalog?.hardTextures ?? []).map((option) => ({ value: option.key, label: option.label })),
                        ]}
                      />
                    </label>
                  </div>
                )}

                <label className="mt-3 grid gap-1 text-[11px] workbench-muted">
                  {t('编辑说明', 'Material Notes')}
                  <textarea
                    value={regionDialogBinding.instruction}
                    onChange={(event) => updateMaterialBindingInstruction(regionDialogBinding.id, event.target.value)}
                    placeholder={t('例如：浅灰色瓷砖，哑光表面，弱反射，保留细腻水泥纹理。', 'e.g., Warm light-grey microcement, matte finish, subtle troweled grain.')}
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
                          placeholder={t('输入区域或物体名称…', 'Enter region or object name…')}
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
                        {t('高亮', 'Highlight')}
                      </button>
                      <button
                        type="button"
                        className="secondary-button h-7 px-2 text-[10px] text-red-300"
                        onClick={() => {
                          removeMaterialRegion(regionDialogBinding.id, region);
                          if (regionDialogBinding.regions.length <= 1) setRegionDialogBindingId(null);
                        }}
                      >
                        {t('移除', 'Remove')}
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
                  {t('删除整组材质', 'Delete Group')}
                </button>
              </div>
              <button type="button" onClick={() => setRegionDialogBindingId(null)} className="secondary-button shrink-0">{t('关闭', 'Close')}</button>
            </div>
          </div>
        </div>
      )}

      {desktop && workspaceSidebarOpen && (
        <>
          {!workspaceModal && <div className="fixed inset-0 top-12 z-40 bg-black/35" onClick={() => setWorkspaceSidebarOpen(false)} />}
          <aside className="desktop-interface fixed bottom-0 left-0 top-12 z-[60] flex w-64 flex-col border-r border-[var(--desktop-border)] bg-[var(--desktop-sidebar)] px-3.5 py-4 text-[var(--desktop-text)] shadow-2xl">
            <div className="relative mb-5">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--desktop-muted)]" />
              <input
                value={workspaceSidebarQuery}
                onChange={(e) => setWorkspaceSidebarQuery(e.target.value)}
                placeholder={t('搜索项目…', 'Search projects…')}
                aria-label={t('搜索项目', 'Search projects')}
                className="w-full rounded-lg border border-[var(--desktop-border)] bg-[var(--desktop-control)] py-2 pl-9 pr-3 text-[13px] text-[var(--desktop-text)] placeholder:text-[var(--desktop-muted)] focus:border-[var(--desktop-focus)] focus:outline-none"
              />
            </div>

            <nav aria-label={t('工作区侧边导航', 'Workspace Navigation')} className="grid gap-1">
              {([
                { id: 'projects' as const, label: t('项目', 'Projects'), Icon: Folder, badge: projects.length || undefined },
                { id: 'community' as const, label: t('公社', 'Community'), Icon: Users, badge: undefined },
                { id: 'library' as const, label: t('资源库', 'Library'), Icon: BookOpen, badge: undefined },
                { id: 'mcp' as const, label: t('MCP 工具', 'MCP Tools'), Icon: Plug, badge: undefined },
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

            <div className="mb-2 mt-7 px-3 text-xs font-medium tracking-wide text-[var(--desktop-muted)]">{t('我的项目', 'My Projects')}</div>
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
                aria-label={t('设置', 'Settings')}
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
              <strong className="text-sm font-semibold">{workspaceModal === 'community' ? t('3SI 公社', '3SI Community') : workspaceModal === 'mcp' ? t('MCP 工具中心', 'MCP Tools') : t('本地资源库', 'Local Asset Library')}</strong>
              <button type="button" className="secondary-button !py-1.5" onClick={() => { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); }}>
                <X size={14} /> {t('返回项目', 'Back to Project')}
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {workspaceModal === 'mcp' ? (
                <McpTools embedded onSettings={() => { setWorkspaceModal(null); setWorkspaceSidebarOpen(false); setDesktopSettingsSection('general'); }} />
              ) : workspaceModal === 'community' ? (
                <CommunityView
                  defaultSection="discover"
                  skills={desktopSkills}
                  activeSkillId={activeSkillId}
                  onSelectActiveSkill={setActiveSkillId}
                  onRefreshSkills={loadDesktopSkills}
                  onSkillSaved={() => void loadDesktopSkills()}
                  onLaunchCanvasWorkflow={launchCanvasWorkflowFromCommunity}
                />
              ) : (
                <ResourceLibraryView projectId={currentProjectId} projectName={currentProjectName} />
              )}
            </div>
          </section>
        </div>
      )}
      {desktop && libraryPickerMode && (
        <LibraryPickerModal
          mode={libraryPickerMode}
          projectId={currentProjectId}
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
        key={currentProjectId} projectId={currentProjectId} name={currentProjectName || t('未命名项目', 'Untitled Project')}
        visible={activePage === 'output'} doc={webCanvasDocument} focusId={canvasFocus?.nodeId}
        apiRef={canvasApiRef}
        preferences={desktopPreferences} extraProfiles={cloudProfiles} cloudTextModel={cloudAgentModels[0]?.name} cloudTextModels={cloudAgentModels.map((m) => ({ id: m.id, name: m.name }))}
        status={saveStatus === 'failed' ? t('保存失败', 'Save failed') : saveStatus === 'saving' ? t('保存中', 'Saving…') : t('本地已保存', 'Saved locally')}
        onChange={changeWebCanvas} onFocused={clearCanvasFocus} onSettings={setDesktopSettingsSection}
        onBack={() => setActivePage('config')} onSelect={setSelectedCanvasImageId}
        onSubmitting={setWebCanvasSubmitting} onUseStyleReference={useDesktopCanvasStyle}
        onToggleAgent={() => setAgentOpen((open) => !open)}
        onOpenCommunity={() => setWorkspaceModal('community')}
        onOpenLibrary={() => setWorkspaceModal('library')} />}
      {isBillingOpen && <BillingDialog data={billingData} isLoading={isBillingLoading} error={billingError} onClose={() => setIsBillingOpen(false)} />}
      {authDialogMessage && <AuthDialog message={authDialogMessage} onClose={() => setAuthDialogMessage('')} onAuthenticated={handleAuthenticated} />}
        </>
      )}
    </div>
  );
}
