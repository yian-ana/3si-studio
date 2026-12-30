export type Vector3Tuple = [number, number, number];
export type QuaternionTuple = [number, number, number, number];
export type CameraProjectionMode = 'perspective' | 'two-point';

export interface CameraState {
  position: Vector3Tuple;
  quaternion: QuaternionTuple;
  focalLength: number;
  nearClip: number;
  projectionMode: CameraProjectionMode;
  rollQuarterTurns?: 0 | 1 | 2 | 3;
}

export type CameraFrameMode = 'viewport' | 'preset';
export type CameraFramePreset = '16:10' | '16:9' | '21:9' | '5:3' | '5:4' | '3:2' | '4:3' | '1:1' | '2:1' | '9:16';

export interface CameraFrame {
  mode: CameraFrameMode;
  preset: CameraFramePreset;
  width: number;
  height: number;
}

export interface CameraTargetLocks {
  sameHeight: boolean;
  sameX: boolean;
}

export interface RenderCamera extends CameraState {
  id: string;
  name: string;
  frame: CameraFrame;
  target: Vector3Tuple;
  targetLocks: CameraTargetLocks;
}

export interface SketchUpLink {
  provider?: '3ds-max' | 'blender';
  nativeAssetId?: string;
  hasModelEdges?: boolean;
  warnings?: string[];
  modelHash: string;
  syncedAt: string;
}

export interface SketchUpImport {
  id: string;
  error?: string;
  provider?: '3ds-max' | 'blender';
}

export type DccProvider = '3ds-max' | 'blender' | 'sketchup';

export interface DccColorPaletteEntry {
  hex: string;
  name: string;
}

export interface DccLiveFrame {
  seq: number;
  provider: DccProvider;
  sceneName: string;
  sourcePath?: string;
  camera?: {
    name?: string;
    fov?: number;
    position?: Vector3Tuple;
    target?: Vector3Tuple;
    width?: number;
    height?: number;
  };
  image: string;
  lineartImage?: string;
  depthImage?: string;
  colorBlockImage?: string;
  colorPalette?: DccColorPaletteEntry[];
  updatedAt: string;
}

export type SceneObjectType = 'Sphere' | 'Cube' | 'Image';

export interface SceneObject {
  id: string;
  type: SceneObjectType;
  position: Vector3Tuple;
}

export interface RenderInputImages {
  referenceImage: string;
  depthImage?: string;
  normalImage?: string;
  lineartImage?: string;
  colorBlockImage?: string;
}

export interface StructureGuideOptions {
  depth: boolean;
  normal: boolean;
  lineart: boolean;
  colorBlocks: boolean;
}

export type ViewportAnnotationMode = 'none' | 'brush' | 'eraser' | 'text';

export interface ViewportAnnotationPoint {
  x: number;
  y: number;
}

export interface ViewportBrushStroke {
  id: string;
  color: string;
  size: number;
  points: ViewportAnnotationPoint[];
  hidden?: boolean;
  cameraId?: string;
}

export interface ViewportTextAnnotation {
  id: string;
  text: string;
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  color: string;
  fontSize: number;
  hidden?: boolean;
  cameraId?: string;
}

export interface ViewportAnnotations {
  strokes: ViewportBrushStroke[];
  texts: ViewportTextAnnotation[];
}

export type GeminiImageModel = 'gemini-3-pro-image-preview' | 'gemini-3.1-flash-image-preview' | 'gemini-2.5-flash-image';
export type GeminiRenderMode = GeminiImageModel | 'preview' | 'final';
export type GeminiImageSize = '1K' | '2K' | '4K' | '8K';
export type RenderProvider = 'gemini' | 'gpt';

export interface PromptSelections {
  generationMode: string;
  space: string;
  style: string;
  lighting: string;
  weatherTime: string;
  exteriorView: string;
  artificialLight: string;
  cameraQuality: string;
  suffixPolicies: string[];
}

export interface PromptPresetOption {
  key: string;
  label: string;
}

export interface PromptPresetCatalog {
  generationModes: PromptPresetOption[];
  spaces: PromptPresetOption[];
  styles: PromptPresetOption[];
  lighting: PromptPresetOption[];
  weatherTime: PromptPresetOption[];
  exteriorViews: PromptPresetOption[];
  artificialLights: PromptPresetOption[];
  cameraQualities: PromptPresetOption[];
  suffixPolicies: PromptPresetOption[];
  hardMaterials: PromptPresetOption[];
  hardFinishes: PromptPresetOption[];
  hardTextures: PromptPresetOption[];
  defaults: PromptSelections;
}

export interface StyleReference {
  image: string;
  weight: number;
  mode: 'style';
}

export interface StyleAnalysisCameraContext {
  focalLengthMm: number;
  projectionMode: CameraProjectionMode;
  aspectRatio: string;
}

export interface StylePromptAnalysisDraft {
  template_type?: string;
  version?: string;
  image_roles?: Record<string, unknown>;
  reference_analysis?: Record<string, unknown>;
  natural_light_analysis?: Record<string, unknown>;
  photographic_quality_analysis?: {
    exposure_and_dynamic_range?: string;
    highlight_rolloff_and_shadow_detail?: string;
    depth_of_field_and_background_clarity?: string;
    sharpness_and_detail_completion?: string;
    color_grading_and_post_tone?: string;
    noise_grain_and_cleanliness?: string;
    photorealism_and_final_finish?: string;
  };
  camera_parameter_analysis?: {
    imaging_category?: string;
    reference_camera_model?: string;
    focal_length_mm?: number;
    focal_length_source?: string;
    projection_mode?: CameraProjectionMode;
    frame_aspect_ratio?: string;
    aperture?: string;
    shutter_speed?: string;
    iso?: string;
    focus_method?: string;
    white_balance_and_color_science?: string;
    quality_supplement?: string;
    inference_basis?: string;
  };
  artificial_light_annotation_analysis?: Record<string, unknown>;
  structure_lock_rules?: Record<string, unknown>;
  insertable_prompt_block?: Record<string, unknown>;
  negative_prompt?: string | string[];
  manual_review_notes?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MaterialRegion {
  meshPath: string;
  materialIndex: number;
  label: string;
  pinX?: number;
  pinY?: number;
  pinLabelX?: number;
  pinLabelY?: number;
}

export type MaterialCategory = 'hard' | 'soft' | 'light_strip';
export type MirrorTone = 'silver' | 'grey' | 'bronze' | 'antique';

export interface MaterialBinding {
  id: string;
  category: MaterialCategory;
  regions: MaterialRegion[];
  referenceImage: string;
  maskImage: string;
  weight: number;
  instruction: string;
  materialKey?: string;
  finishKey?: string;
  textureKey?: string;
  mirrorTone?: MirrorTone;
  pinNumber?: number;
  spatialAnchor?: string;
  objectName?: string;
  hidden?: boolean;
  cameraId?: string;
  source?: 'user' | 'agent';
}

export type CanvasImageKind = 'reference' | 'depth' | 'normal' | 'lineart' | 'color-blocks' | 'result';
export type CanvasNodeType = 'image' | 'text' | 'workflow' | 'video';
export type CanvasNodeSource = 'render' | 'import' | 'canvas';
export type CanvasEdgeKind = 'render-guide' | 'reference-link' | 'canvas-result' | 'prompt-input' | 'image-input' | 'first-frame' | 'workflow-output';

export type ServicePurpose = 'render' | 'generate' | 'edit' | 'analysis' | 'video';
export type CanvasImageOperation = 'generate' | 'edit';
export interface ServiceModelChoice { serviceId: string; model: string }
export interface ModelCapabilities {
  kind: 'image' | 'video';
  endpointKind?: string;
  resolutions: string[];
  defaultResolution: string;
  aspectRatios: string[];
  defaultAspectRatio: string;
  durations?: number[];
  defaultDuration?: number;
  supportsLastFrame?: boolean;
  maxReferences?: number;
  isUpscale?: boolean;
  supportsReferenceVideo?: boolean;
  supportsFirstFrame?: boolean;
  quoteRequired?: boolean;
  referenceMaxDuration?: number;
  minReferenceSeconds?: number;
  maxReferenceSeconds?: number;
  videoEdit?: boolean;
  previewRates?: { resolution?: string; reference?: string; points: number; duration?: number }[];
  rateUnit?: string;
}

export interface ImageServiceProfile {
  id: string;
  name: string;
  protocol: 'gemini' | 'gpt' | 'vision' | 'video' | 'seedance' | 'openai' | 'google' | 'magi';
  models: string[];
  purposes: ServicePurpose[];
  configured: boolean;
  baseUrl?: string;
  last4?: string | null;
  preferredModel?: string;
  modelLabels?: Record<string, string>;
  modelCapabilities?: Record<string, ModelCapabilities>;
  modelPricing?: Record<string, {
    pricingMode: 'fixed' | 'per_second' | 'token';
    costPoints: number;
    costPoints1k?: number | null;
    costPointsPerSecond?: number | null;
  }>;
}

export interface CanvasImageJob {
  operation: CanvasImageOperation;
  prompt: string;
  aspectRatio: '16:9' | '1:1' | '9:16';
  serviceChoice: ServiceModelChoice;
  sourceNodeId?: string;
}

export interface CanvasWorkflow {
  operation: CanvasImageOperation | 'video';
  aspectRatio: CanvasImageJob['aspectRatio'];
  serviceChoice?: ServiceModelChoice;
  duration?: number;
  resolution?: string;
}

export interface CanvasWorkflowResult {
  status: 'running' | 'failed' | 'cancelled' | 'complete';
  error?: string;
  providerJobId?: string;
  serviceChoice?: ServiceModelChoice;
  serviceName?: string;
  startedAt?: number;
  elapsedMs?: number;
}

export interface CanvasNode {
  id: string;
  nodeType: CanvasNodeType;
  taskId?: string;
  kind?: CanvasImageKind;
  source?: CanvasNodeSource;
  title: string;
  image?: string;
  text?: string;
  workflow?: CanvasWorkflow;
  workflowResult?: CanvasWorkflowResult;
  videoUrl?: string;
  generation?: CanvasImageJob & { serviceName: string; createdAt?: string; elapsedMs?: number };
  width?: number;
  height?: number;
  imageAspectRatio?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  x: number;
  y: number;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  kind: CanvasEdgeKind;
}

export interface CanvasView {
  x: number;
  y: number;
  zoom: number;
}

export type RenderPromptMode = 'auto' | 'manual';

export interface GenHistoryItem {
  id: string;
  prompt: string;
  promptMode?: RenderPromptMode;
  camera: CameraState | RenderCamera;
  generatedImage?: string | null;
  renderInputs?: RenderInputImages | null;
  model?: string;
  serviceChoice?: ServiceModelChoice;
  serviceName?: string;
  elapsedMs?: number;
  renderProvider?: RenderProvider;
  renderMode?: GeminiRenderMode;
  imageSize?: string;
  aspectRatio?: string;
  actualImageWidth?: number;
  actualImageHeight?: number;
  structureGuides?: StructureGuideOptions;
  promptSelections?: PromptSelections;
  styleReference?: StyleReference | null;
  stylePromptAnalysisDraft?: StylePromptAnalysisDraft | null;
  materialBindings?: MaterialBinding[];
  isPending?: boolean;
}

export type AgentProvider = 'codex' | 'claude' | 'codebuddy' | 'antigravity' | 'cloud' | 'custom';

export interface AgentStepItem {
  id: string;
  title: string;
  status?: 'running' | 'done' | 'error';
}

export interface AgentEntry {
  role: 'user' | 'assistant' | 'action';
  content: string;
  action?: 'read' | 'prompt' | 'render' | 'canvas' | 'import' | 'annotate' | 'error' | 'stopped';
  steps?: AgentStepItem[];
  taskId?: string;
  canvasNodeId?: string;
  projectId?: string;
}

export interface AgentAttachment {
  id: string;
  kind: 'model' | 'styleReference' | 'localFile';
  file: File;
  localPath?: string;
}

export interface ViewportVisibility {
  brushHidden?: boolean;
  notesHidden?: boolean;
  hidden?: string[];
}

export interface ViewportEdits {
  views: Record<string, ViewportVisibility>;
  offsets: Record<string, Vector3Tuple>;
  removed: string[];
}

export interface ProjectWorkspace {
  viewportEdits?: ViewportEdits;
  agentProvider?: AgentProvider | null;
  renderModel?: GeminiImageModel | 'gpt-image-2' | null;
  renderChoice?: ServiceModelChoice | null;
  agentEntries?: AgentEntry[];
  sketchUpLink?: SketchUpLink;
  modelBlob: Blob | null;
  backgroundBlob: Blob | null;
  sceneObjects: SceneObject[];
  cameras: RenderCamera[];
  selectedCameraId: string | null;
  viewedCameraId: string | null;
  lastViewedCameraId?: string | null;
  prompt: string;
  promptMode?: RenderPromptMode;
  renderProvider: RenderProvider;
  renderMode: GeminiRenderMode;
  finalImageSize: GeminiImageSize;
  structureGuides: StructureGuideOptions;
  promptSelections: PromptSelections;
  styleReference: StyleReference | null;
  styleReferenceWeight: number;
  stylePromptAnalysisDraft?: StylePromptAnalysisDraft | null;
  stylePromptAppliedText?: string | null;
  activePage: 'config' | 'output';
  activeMaterialCategory: MaterialCategory;
  autoRemoveMaterialBackground: boolean;
  materialBindings: MaterialBinding[];
  viewportAnnotations?: ViewportAnnotations;
  history: GenHistoryItem[];
  canvasNodes: CanvasNode[];
  canvasEdges: CanvasEdge[];
  canvasView: CanvasView;
  desktopCanvas?: import('./components/DesktopCanvas').DesktopCanvasDocument;
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  apiConnectionId?: string;
  workspace: ProjectWorkspace;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  taskCount: number;
  cameraCount: number;
  materialCount: number;
  isActive: boolean;
  storageFolder?: string;
  storageMissing?: boolean;
}

export interface ProjectAsset {
  id: string;
  projectId: string;
  blob: Blob;
}

export interface ProjectRepository {
  listProjects(): Promise<ProjectSummary[]>;
  loadProject(id: string): Promise<ProjectRecord | null>;
  saveProject(project: ProjectRecord, projectParentToken?: string): Promise<ProjectSummary>;
  renameProject(id: string, name: string): Promise<ProjectSummary>;
  deleteProject(id: string): Promise<void>;
  getActiveProjectId(): Promise<string | null>;
  setActiveProjectId(id: string | null): Promise<void>;
}

export type SkillKind = 'prompt' | 'workflow' | 'local_bridge';

export interface DesktopSkill {
  id: string;
  name: string;
  description: string;
  category: string;
  kind: SkillKind;
  instructions: string;
  tags: string[];
  builtin?: boolean;
  source?: 'builtin' | 'local' | 'community';
  createdAt?: string;
  updatedAt?: string;
}

export type CommunityCategory = 'canvas_workflow' | 'render_recipe' | 'prompt' | 'comfyui' | 'skill' | 'asset_pack';

export interface CommunityPost {
  id: string;
  authorLabel: string;
  category: CommunityCategory;
  title: string;
  description: string;
  coverUrl?: string;
  payload: {
    prompt?: string;
    skill?: Partial<DesktopSkill>;
    comfyWorkflow?: unknown;
    canvasWorkflow?: string;
    tags?: string[];
  };
  status: 'pending' | 'approved' | 'rejected';
  downloadsCount: number;
  createdAt: string;
}

export type ResourceCategory = 'texture' | 'furniture' | 'style' | 'environment' | 'prompt_snippet';

export interface ResourceLibraryItem {
  id: string;
  category: ResourceCategory;
  name: string;
  tags: string[];
  imageUrl?: string;
  promptText?: string;
  createdAt: string;
}
