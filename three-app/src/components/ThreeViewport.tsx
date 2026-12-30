import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { OrbitControls, TransformControls, useGLTF } from '@react-three/drei';
import { Canvas, createPointerEvents, createPortal, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { encodeMotionGuide } from '../lib/motionVideo';
import type { GLTFParser } from 'three-stdlib';
import { dedupeMaterialRegions, groupSlotsByMesh, pairLegacySkpMaterials, regionKey } from '../lib/materialRegions';
import { easeInOutCubic, sampleCameraMotionPose, type CameraMotionConfig } from '../lib/cameraMotion';
import { tGlobal, useI18n } from '../lib/i18n';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { CameraFrame, CameraState, MaterialRegion, MirrorTone, RenderCamera, RenderInputImages, SceneObject, StructureGuideOptions, Vector3Tuple, ViewportAnnotations, ViewportAnnotationMode, ViewportBrushStroke, ViewportTextAnnotation } from '../types';
import type { VisibleLivePin } from './DccLiveWorkspace';
import { ViewportObjects, pickObject, visibleInTree } from './ViewportObjects';
import type { ViewportEditor } from './ViewportTools';
import { ViewportPinOverlay } from './ViewportPinOverlay';

export interface MirrorSurfaceSpec {
  regions: MaterialRegion[];
  tone: MirrorTone;
}

const MIRROR_REFLECTOR_TINT: Record<MirrorTone, number> = {
  silver: 0xf2f4f6,
  grey: 0x8f99a6,
  bronze: 0xba9e84,
  antique: 0xc5bfb0,
};

export type EditorView = 'perspective' | 'top' | 'front' | 'left';
export type ViewportDisplay = 'textured' | 'shaded' | 'wireframe';
type ViewCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera;

interface Props {
  editor?: ViewportEditor;
  modelUrl: string | null;
  modelEdgesUrl: string | null;
  showModelEdges: boolean;
  backgroundUrl: string | null;
  objects: SceneObject[];
  cameras: RenderCamera[];
  activeCameraId: string | null;
  selectedCameraId: string | null;
  editorView: EditorView;
  displayMode: ViewportDisplay;
  cameraPlacement: { position: Vector3Tuple | null } | null;
  orbitCenter?: Vector3Tuple | null;
  isPickingOrbitCenter?: boolean;
  onPickOrbitCenter?: (point: Vector3Tuple) => void;
  onPlaceCameraPoint: (position: Vector3Tuple) => void;
  onCameraChange: (camera: RenderCamera) => void;
  isMaterialBindingMode: boolean;
  materialPins?: VisibleLivePin[];
  onPlacePin?: (normX: number, normY: number, additive: boolean) => void;
  onMovePinLabel?: (pinId: string, labelX: number, labelY: number) => void;
  onMovePinGroupLabel?: (bindingId: string, labelX: number, labelY: number) => void;
  onMovePinTarget?: (pinId: string, targetX: number, targetY: number) => void;
  onSelectPin?: (bindingId: string) => void;
  onRenamePin?: (bindingId: string, text: string) => void;
  onMergePins?: (sourceBindingId: string, targetBindingId: string) => void;
  onSplitPinGroup?: (bindingId: string) => void;
  onDeletePin?: (bindingId: string) => void;
  onDropPinMaterial?: (bindingId: string, file: File) => void;
  selectedMaterialRegions: MaterialRegion[];
  mirrorSurfaces?: MirrorSurfaceSpec[];
  onMaterialRegionSelect: (region: MaterialRegion, additive: boolean) => void;
  onModelLoadError?: (message: string) => void;
  onModelReady?: (url: string | null) => void;
  isGenerating?: boolean;
  paused?: boolean;
  annotationMode?: ViewportAnnotationMode;
  annotations: ViewportAnnotations;
  annotationColor: string;
  annotationSize: number;
  annotationFontSize: number;
  onAnnotationsChange: (annotations: ViewportAnnotations) => void;
}

interface SceneFit {
  center: Vector3Tuple;
  radius: number;
  modelUrl: string;
  materialGroups: Map<string, MaterialRegion[]>;
}

export type MotionVideoStyle = 'textured' | 'clay' | 'depth';

export interface ViewportHandle {
  expandMaterialSelection: (regions: MaterialRegion[]) => MaterialRegion[];
  captureRenderInputs: (options: StructureGuideOptions, referenceLongEdge?: number) => RenderInputImages;
  getCameraState: () => CameraState;
  getMotionAnchor: () => { state: CameraState; target: Vector3Tuple; sceneRadius: number } | null;
  previewCameraMotion: (config: CameraMotionConfig, onProgress?: (t: number) => void, onDone?: () => void) => void;
  stopCameraMotion: () => void;
  recordCameraMotionVideo: (
    config: CameraMotionConfig,
    options: { style: MotionVideoStyle; durationSec: number },
    onProgress?: (t: number) => void,
  ) => Promise<{ blob: Blob; aspectRatio: number }>;
  captureMaterialMask: (regions: MaterialRegion[]) => string;
  resetCamera: () => void;
  getSceneInspector: () => {
    hasModel: boolean;
    center: Vector3Tuple;
    radius: number;
    surfaces: Array<{ index: number; label: string; regionCount: number; regions: MaterialRegion[] }>;
  };
  setLiveCameraPose: (position: Vector3Tuple, target: Vector3Tuple) => void;
  pickRegionsAtNormalizedPoint: (x: number, y: number) => MaterialRegion[];
  pickRegionsAtNormalizedPoints: (points: Array<{ x: number; y: number }>) => Array<{ regions: MaterialRegion[]; hitLabel: string | null }>;
  frameToViewportPoint: (x: number, y: number) => { x: number; y: number };
}

const DEFAULT_CAMERA: CameraState = {
  position: [12, 12, 12],
  quaternion: [0, 0, 0, 1],
  focalLength: 50,
  nearClip: 0.01,
  projectionMode: 'perspective',
  rollQuarterTurns: 0,
};

interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CaptureRuntime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: ViewCamera;
}

interface ProcessedDepth {
  dataUrl: string;
  mask: Uint8Array;
  values: Float32Array;
}

interface ProcessedNormal {
  dataUrl: string;
  mask: Uint8Array;
  values: Uint8ClampedArray;
}

const MAX_STRUCTURE_TARGET_DIMENSION = 4096;
const REFERENCE_IMAGE_LONG_EDGE = 3840;
const DRACO_DECODER_PATH = '/3d/draco/gltf/';

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

class ModelLoadErrorBoundary extends React.Component<{
  children: React.ReactNode;
  onError: (message: string) => void;
}, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    const message = error instanceof Error ? error.message : tGlobal('模型加载失败。', 'Failed to load 3D model.');
    this.props.onError(message);
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function hideCaptureExcluded(scene: THREE.Scene) {
  const hiddenObjects: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData.captureExcluded && object.visible) {
      hiddenObjects.push(object);
      object.visible = false;
    }
  });
  return () => {
    for (const object of hiddenObjects) object.visible = true;
  };
}

function materialRegionForMesh(mesh: THREE.Mesh, materialIndex = 0): MaterialRegion | null {
  const meshPath = mesh.userData.materialRegionPath;
  if (typeof meshPath !== 'string') return null;
  return {
    meshPath,
    materialIndex: Array.isArray(mesh.material) ? materialIndex : 0,
    label: mesh.name || tGlobal(`区域 ${meshPath}`, `Region ${meshPath}`),
  };
}

function indexMaterialRegions(root: THREE.Object3D, parser: GLTFParser, nativeSkp: boolean) {
  const legacyPairs = nativeSkp ? pairLegacySkpMaterials(parser.json.materials ?? []) : null;
  const byMaterial = new Map<string, MaterialRegion[]>();
  const byRegion = new Map<string, MaterialRegion[]>();
  const visit = (object: THREE.Object3D, path: string) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.userData.materialRegionPath = path;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const usedSlots = Array.isArray(mesh.material) ? new Set(mesh.geometry.groups.map(group => group.materialIndex)) : null;
      materials.forEach((material, slot) => {
        if (usedSlots && !usedSlots.has(slot)) return;
        const region = materialRegionForMesh(mesh, slot)!;
        const definition = parser.associations.get(material)?.materials;
        const sourceId = material.userData.yianSkpMaterialId;
        const key = nativeSkp && Number.isSafeInteger(sourceId) ? `skp:${sourceId}`
          : definition !== undefined ? `gltf:${legacyPairs?.get(definition) ?? definition}` : material.uuid;
        let group = byMaterial.get(key);
        if (!group) byMaterial.set(key, group = []);
        group.push(region);
        byRegion.set(regionKey(region), group);
      });
    }
    object.children.forEach((child, index) => visit(child, `${path}/${index}`));
  };
  visit(root, 'glb');
  return byRegion;
}

function getFrameRect(containerWidth: number, containerHeight: number, frame: CameraFrame | null): FrameRect {
  if (!frame || frame.mode === 'viewport' || !containerWidth || !containerHeight) {
    return { x: 0, y: 0, width: containerWidth, height: containerHeight };
  }
  const targetRatio = frame.width / frame.height;
  const containerRatio = containerWidth / containerHeight;
  if (containerRatio > targetRatio) {
    const width = containerHeight * targetRatio;
    return { x: (containerWidth - width) / 2, y: 0, width, height: containerHeight };
  }
  const height = containerWidth / targetRatio;
  return { x: 0, y: (containerHeight - height) / 2, width: containerWidth, height };
}

function getOutputSize(containerWidth: number, containerHeight: number, frame: CameraFrame | null) {
  if (!frame || frame.mode === 'viewport') {
    const ratio = containerWidth && containerHeight ? containerWidth / containerHeight : 16 / 9;
    return ratio >= 1
      ? { width: 1920, height: Math.round(1920 / ratio) }
      : { width: Math.round(1920 * ratio), height: 1920 };
  }
  return { width: frame.width, height: frame.height };
}

function getStructureTargetSize(
  displayWidth: number,
  displayHeight: number,
  frameRect: FrameRect,
  outputSize: { width: number; height: number },
) {
  const scale = Math.max(outputSize.width / frameRect.width, outputSize.height / frameRect.height);
  let width = Math.max(1, Math.round(displayWidth * scale));
  let height = Math.max(1, Math.round(displayHeight * scale));
  const clampScale = Math.min(1, MAX_STRUCTURE_TARGET_DIMENSION / Math.max(width, height));
  width = Math.max(1, Math.round(width * clampScale));
  height = Math.max(1, Math.round(height * clampScale));
  return { width, height };
}

function renderOverrideMaterial(
  runtime: CaptureRuntime,
  camera: ViewCamera,
  material: THREE.Material,
  width: number,
  height: number,
) {
  const { renderer, scene } = runtime;
  const target = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
  });
  const previousTarget = renderer.getRenderTarget();
  const previousOverrideMaterial = scene.overrideMaterial;
  const previousBackground = scene.background;
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(width * height * 4);

  try {
    scene.overrideMaterial = material;
    scene.background = null;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    const restoreVisibility = hideCaptureExcluded(scene);
    try {
      renderer.render(scene, camera);
    } finally {
      restoreVisibility();
    }
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    return pixels;
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    scene.overrideMaterial = previousOverrideMaterial;
    scene.background = previousBackground;
    target.dispose();
  }
}

function mountTemporaryMirrors(
  scene: THREE.Scene,
  captureCamera: THREE.Camera,
  mirrorSurfaces: MirrorSurfaceSpec[] | undefined,
  width: number,
  height: number,
): () => void {
  if (!mirrorSurfaces?.length) return () => {};
  scene.updateMatrixWorld(true);
  captureCamera.updateMatrixWorld(true);
  const cameraPos = new THREE.Vector3().setFromMatrixPosition(captureCamera.matrixWorld);
  const created: Array<{ reflector: Reflector; geometry: THREE.BufferGeometry }> = [];
  const texW = Math.max(256, Math.min(1024, width));
  const texH = Math.max(256, Math.min(1024, height));

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceCross = new THREE.Vector3();

  for (const spec of mirrorSurfaces) {
    if (!spec.regions.length) continue;
    const slots = groupSlotsByMesh(spec.regions);
    const tint = MIRROR_REFLECTOR_TINT[spec.tone] ?? MIRROR_REFLECTOR_TINT.silver;

    scene.traverseVisible((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || mesh.userData.captureExcluded) return;
      const selectedSlots = slots.get(mesh.userData.materialRegionPath);
      if (!selectedSlots?.size) return;
      const geom = mesh.geometry;
      const posAttr = geom?.getAttribute('position');
      if (!posAttr) return;

      const indexAttr = geom.getIndex();
      const ranges: Array<{ start: number; count: number }> = [];
      if (geom.groups && geom.groups.length > 0) {
        for (const group of geom.groups) {
          if (selectedSlots.has(group.materialIndex ?? 0) && group.count >= 3) {
            ranges.push({ start: group.start, count: group.count });
          }
        }
      } else if (selectedSlots.has(0)) {
        const total = indexAttr ? indexAttr.count : posAttr.count;
        if (total >= 3) ranges.push({ start: 0, count: total });
      }
      if (!ranges.length) return;

      // Extract world-space triangles and compute area-weighted normal & centroid
      const worldVerts: number[] = [];
      const normalSum = new THREE.Vector3();
      const centroidSum = new THREE.Vector3();
      let areaSum = 0;

      for (const range of ranges) {
        const end = range.start + range.count;
        for (let i = range.start; i + 2 < end; i += 3) {
          const i0 = indexAttr ? indexAttr.getX(i) : i;
          const i1 = indexAttr ? indexAttr.getX(i + 1) : i + 1;
          const i2 = indexAttr ? indexAttr.getX(i + 2) : i + 2;
          vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mesh.matrixWorld);
          vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mesh.matrixWorld);
          vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mesh.matrixWorld);

          e1.subVectors(vB, vA);
          e2.subVectors(vC, vA);
          faceCross.crossVectors(e1, e2);
          const triArea = faceCross.length() * 0.5;
          if (triArea < 1e-8) continue;

          worldVerts.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
          normalSum.add(faceCross);
          centroidSum.x += ((vA.x + vB.x + vC.x) / 3) * triArea;
          centroidSum.y += ((vA.y + vB.y + vC.y) / 3) * triArea;
          centroidSum.z += ((vA.z + vB.z + vC.z) / 3) * triArea;
          areaSum += triArea;
        }
      }

      if (areaSum < 1e-6 || worldVerts.length < 9) return;
      const normal = normalSum.normalize();
      if (normal.lengthSq() < 0.5) return;
      const centroid = centroidSum.divideScalar(areaSum);

      // Orient mirror normal toward the capture camera so double-sided faces always reflect cleanly
      const toCamera = new THREE.Vector3().subVectors(cameraPos, centroid);
      if (normal.dot(toCamera) < 0) normal.negate();

      // Build orthonormal basis with +Z = normal and 2mm forward offset to prevent z-fighting
      const upRef = Math.abs(normal.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const axisX = new THREE.Vector3().crossVectors(upRef, normal).normalize();
      const axisY = new THREE.Vector3().crossVectors(normal, axisX).normalize();
      const origin = centroid.clone().addScaledVector(normal, 0.002);

      const basisMatrix = new THREE.Matrix4().makeBasis(axisX, axisY, normal);
      basisMatrix.setPosition(origin);
      const invBasis = basisMatrix.clone().invert();

      // Transform triangles into mirror-local space (z ≈ 0) and enforce CCW front-facing winding
      const localPositions = new Float32Array(worldVerts.length);
      const localNormals = new Float32Array(worldVerts.length);
      for (let i = 0; i < worldVerts.length; i += 9) {
        vA.set(worldVerts[i], worldVerts[i + 1], worldVerts[i + 2]).applyMatrix4(invBasis);
        vB.set(worldVerts[i + 3], worldVerts[i + 4], worldVerts[i + 5]).applyMatrix4(invBasis);
        vC.set(worldVerts[i + 6], worldVerts[i + 7], worldVerts[i + 8]).applyMatrix4(invBasis);

        // Flatten tiny floating-point Z deviations onto the mirror plane
        const crossZ = (vB.x - vA.x) * (vC.y - vA.y) - (vB.y - vA.y) * (vC.x - vA.x);
        if (crossZ < 0) {
          // Swap B and C so front face points along +Z
          localPositions[i] = vA.x; localPositions[i + 1] = vA.y; localPositions[i + 2] = 0;
          localPositions[i + 3] = vC.x; localPositions[i + 4] = vC.y; localPositions[i + 5] = 0;
          localPositions[i + 6] = vB.x; localPositions[i + 7] = vB.y; localPositions[i + 8] = 0;
        } else {
          localPositions[i] = vA.x; localPositions[i + 1] = vA.y; localPositions[i + 2] = 0;
          localPositions[i + 3] = vB.x; localPositions[i + 4] = vB.y; localPositions[i + 5] = 0;
          localPositions[i + 6] = vC.x; localPositions[i + 7] = vC.y; localPositions[i + 8] = 0;
        }
        localNormals[i + 2] = 1;
        localNormals[i + 5] = 1;
        localNormals[i + 8] = 1;
      }

      const localGeo = new THREE.BufferGeometry();
      localGeo.setAttribute('position', new THREE.BufferAttribute(localPositions, 3));
      localGeo.setAttribute('normal', new THREE.BufferAttribute(localNormals, 3));

      const reflector = new Reflector(localGeo, {
        color: tint,
        textureWidth: texW,
        textureHeight: texH,
        clipBias: 0.003,
      });
      reflector.matrixAutoUpdate = false;
      reflector.matrix.copy(basisMatrix);
      reflector.matrixWorld.copy(basisMatrix);
      reflector.userData.temporaryMirror = true;
      scene.add(reflector);
      created.push({ reflector, geometry: localGeo });
    });
  }

  return () => {
    for (const item of created) {
      scene.remove(item.reflector);
      item.reflector.dispose();
      item.geometry.dispose();
    }
  };
}

function renderMaterialMask(
  runtime: CaptureRuntime,
  camera: ViewCamera,
  regions: MaterialRegion[],
  width: number,
  height: number,
) {
  const { renderer, scene } = runtime;
  const target = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
  });
  const slots = groupSlotsByMesh(regions);
  const maskMaterials = new Map<string, THREE.MeshBasicMaterial>();
  const maskMaterial = (source: THREE.Material, selected: boolean) => {
    const key = `${source.side}:${selected}:${source.visible}`;
    let material = maskMaterials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ color: selected ? 0xffffff : 0x000000, side: source.side,
        visible: source.visible, toneMapped: false });
      maskMaterials.set(key, material);
    }
    return material;
  };
  const maskScene = scene.clone(true);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(width * height * 4);

  try {
    maskScene.background = null;
    maskScene.environment = null;
    maskScene.fog = null;
    maskScene.overrideMaterial = null;
    maskScene.traverse((object) => {
      if (object.userData.captureExcluded) {
        object.visible = false;
        return;
      }
      if ((object as THREE.Light).isLight) {
        object.visible = false;
        return;
      }
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const selected = slots.get(mesh.userData.materialRegionPath);
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((source, index) => maskMaterial(source, selected?.has(index) ?? false));
      } else {
        mesh.material = maskMaterial(mesh.material, selected?.has(0) ?? false);
      }
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    });
    maskScene.updateMatrixWorld(true);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    renderer.render(maskScene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    return pixels;
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    maskScene.clear();
    maskMaterials.forEach(material => material.dispose());
    target.dispose();
  }
}

function renderMaterialIdBuffer(
  runtime: CaptureRuntime,
  camera: ViewCamera,
  width: number,
  height: number,
) {
  const { renderer, scene } = runtime;
  const target = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const idScene = scene.clone(true);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(width * height * 4);
  const idToRegion: Array<MaterialRegion | null> = [null];
  const createdMaterials: THREE.ShaderMaterial[] = [];

  const createIdMaterial = (id: number, source: THREE.Material) => {
    const r = ((id >> 16) & 255) / 255;
    const g = ((id >> 8) & 255) / 255;
    const b = (id & 255) / 255;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uIdColor: { value: new THREE.Vector3(r, g, b) } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uIdColor; void main() { gl_FragColor = vec4(uIdColor, 1.0); }',
      side: source.side,
      visible: source.visible,
      toneMapped: false,
      depthTest: true,
      depthWrite: true,
    });
    createdMaterials.push(mat);
    return mat;
  };

  try {
    idScene.background = null;
    idScene.environment = null;
    idScene.fog = null;
    idScene.overrideMaterial = null;
    idScene.traverse((object) => {
      if (object.userData.captureExcluded || (object as THREE.Light).isLight || !object.visible) {
        object.visible = false;
        return;
      }
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((source, idx) => {
          const region = materialRegionForMesh(mesh, idx);
          if (!region) return createIdMaterial(0, source);
          const id = idToRegion.length;
          idToRegion.push(region);
          return createIdMaterial(id, source);
        });
      } else {
        const region = materialRegionForMesh(mesh, 0);
        if (!region) {
          mesh.material = createIdMaterial(0, mesh.material);
        } else {
          const id = idToRegion.length;
          idToRegion.push(region);
          mesh.material = createIdMaterial(id, mesh.material);
        }
      }
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    });
    idScene.updateMatrixWorld(true);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    renderer.render(idScene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    return { pixels, idToRegion };
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    idScene.clear();
    createdMaterials.forEach((m) => m.dispose());
    target.dispose();
  }
}

function renderMaterialColorBlocks(
  runtime: CaptureRuntime,
  camera: ViewCamera,
  width: number,
  height: number,
) {
  const { renderer, scene } = runtime;
  const target = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    type: THREE.UnsignedByteType,
  });
  const colorBlockScene = scene.clone(true);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new THREE.Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(width * height * 4);
  const materialsBySource = new Map<string, THREE.MeshBasicMaterial>();
  const colorBlockMaterials: THREE.MeshBasicMaterial[] = [];

  const colorBlockMaterial = (source: THREE.Material) => {
    const key = source.uuid;
    const existing = materialsBySource.get(key);
    if (existing) return existing;
    const color = new THREE.Color().setHSL((materialsBySource.size * 0.61803398875) % 1, 0.68, 0.56);
    const material = new THREE.MeshBasicMaterial({
      color,
      side: source.side,
      toneMapped: false,
    });
    materialsBySource.set(key, material);
    colorBlockMaterials.push(material);
    return material;
  };

  try {
    colorBlockScene.background = null;
    colorBlockScene.environment = null;
    colorBlockScene.fog = null;
    colorBlockScene.overrideMaterial = null;
    colorBlockScene.traverse((object) => {
      if (object.userData.captureExcluded || (object as THREE.Light).isLight) {
        object.visible = false;
        return;
      }
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(colorBlockMaterial)
        : colorBlockMaterial(mesh.material);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    });
    colorBlockScene.updateMatrixWorld(true);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, true);
    renderer.render(colorBlockScene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    return pixels;
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    colorBlockScene.clear();
    colorBlockMaterials.forEach((material) => material.dispose());
    target.dispose();
  }
}

function cropRenderTargetPixels(
  pixels: Uint8Array,
  sourceWidth: number,
  sourceHeight: number,
  displayWidth: number,
  displayHeight: number,
  frameRect: FrameRect,
  outputSize: { width: number; height: number },
) {
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = sourceWidth;
  sourceCanvas.height = sourceHeight;
  const sourceContext = sourceCanvas.getContext('2d');
  if (!sourceContext) throw new Error(tGlobal('无法读取结构通道画布。', 'Unable to read structure pass canvas.'));

  const flippedPixels = new Uint8ClampedArray(pixels.length);
  const rowSize = sourceWidth * 4;
  for (let y = 0; y < sourceHeight; y += 1) {
    const sourceOffset = (sourceHeight - y - 1) * rowSize;
    flippedPixels.set(pixels.subarray(sourceOffset, sourceOffset + rowSize), y * rowSize);
  }
  sourceContext.putImageData(new ImageData(flippedPixels, sourceWidth, sourceHeight), 0, 0);

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = outputSize.width;
  outputCanvas.height = outputSize.height;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error(tGlobal('无法创建结构通道画布。', 'Unable to create structure pass canvas.'));
  outputContext.imageSmoothingEnabled = false;
  outputContext.drawImage(
    sourceCanvas,
    (frameRect.x / displayWidth) * sourceWidth,
    (frameRect.y / displayHeight) * sourceHeight,
    (frameRect.width / displayWidth) * sourceWidth,
    (frameRect.height / displayHeight) * sourceHeight,
    0,
    0,
    outputSize.width,
    outputSize.height,
  );
  return outputCanvas;
}

function drawAnnotationsOnCanvas(
  canvas: HTMLCanvasElement,
  annotations: ViewportAnnotations,
  displayWidth: number,
  displayHeight: number,
  frameRect: FrameRect,
) {
  if (!annotations.strokes.length && !annotations.texts.length) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const scaleX = canvas.width / frameRect.width;
  const scaleY = canvas.height / frameRect.height;
  const pointToOutput = (point: { x: number; y: number }) => ({
    x: (point.x * displayWidth - frameRect.x) * scaleX,
    y: (point.y * displayHeight - frameRect.y) * scaleY,
  });

  context.save();
  context.beginPath();
  context.rect(0, 0, canvas.width, canvas.height);
  context.clip();
  context.lineCap = 'round';
  context.lineJoin = 'round';

  for (const stroke of annotations.strokes) {
    if (!stroke.points.length) continue;
    const first = pointToOutput(stroke.points[0]);
    context.beginPath();
    context.strokeStyle = stroke.color;
    context.lineWidth = Math.max(1, stroke.size * ((scaleX + scaleY) / 2));
    context.moveTo(first.x, first.y);
    if (stroke.points.length === 1) {
      context.lineTo(first.x + 0.01, first.y + 0.01);
    } else {
      for (const point of stroke.points.slice(1)) {
        const next = pointToOutput(point);
        context.lineTo(next.x, next.y);
      }
    }
    context.stroke();
  }

  // Keep captured labels on the same system stack as the UI, even on a cold font cache.
  const labelFont = annotations.texts.length ? getComputedStyle(document.documentElement).fontFamily : '';
  for (const item of annotations.texts) {
    const text = item.text.trim();
    if (!text) continue;
    const fillCol = item.color || '#ef4444';
    const position = pointToOutput(item);
    const scale = (scaleX + scaleY) / 2;
    const fontSize = Math.max(12, item.fontSize * scale);
    context.font = `700 ${fontSize}px ${labelFont}`;
    const lines = text.split('\n');
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.42);
    const lineH = Math.round(fontSize * 1.28);
    const maxLineW = Math.max(...lines.map((l) => context.measureText(l).width), fontSize * 2);
    const boxW = Math.round(maxLineW + padX * 2);
    const boxH = Math.round(lines.length * lineH + padY * 2);
    const bx = position.x;
    const by = position.y;
    const radius = Math.round(fontSize * 0.32);

    const hasTarget = typeof item.targetX === 'number' && typeof item.targetY === 'number';
    const targetOut = hasTarget ? pointToOutput({ x: item.targetX as number, y: item.targetY as number }) : null;
    const dist = targetOut ? Math.hypot(targetOut.x - (bx + boxW / 2), targetOut.y - (by + boxH / 2)) : 0;

    if (targetOut && dist > boxH * 0.85) {
      const startX = targetOut.x < bx ? bx : targetOut.x > bx + boxW ? bx + boxW : bx + boxW / 2;
      const startY = by + boxH / 2;
      const midX = (startX + targetOut.x) / 2;
      const ctrl1X = startX + (targetOut.x < startX ? -Math.min(40 * scale, Math.abs(targetOut.x - startX) * 0.4) : Math.min(40 * scale, Math.abs(targetOut.x - startX) * 0.4));
      const ctrl1Y = startY;
      const ctrl2X = midX;
      const ctrl2Y = targetOut.y;

      context.save();
      context.strokeStyle = fillCol;
      context.lineWidth = Math.max(2, 2.2 * scale);
      context.setLineDash([Math.max(6, 6 * scale), Math.max(4, 4 * scale)]);
      context.beginPath();
      context.moveTo(startX, startY);
      context.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, targetOut.x, targetOut.y);
      context.stroke();
      context.setLineDash([]);

      const angle = Math.atan2(targetOut.y - ctrl2Y, targetOut.x - ctrl2X);
      const triSize = Math.max(8, 9 * scale);
      context.fillStyle = fillCol;
      context.beginPath();
      context.moveTo(targetOut.x, targetOut.y);
      context.lineTo(targetOut.x - triSize * Math.cos(angle - Math.PI / 6), targetOut.y - triSize * Math.sin(angle - Math.PI / 6));
      context.lineTo(targetOut.x - triSize * Math.cos(angle + Math.PI / 6), targetOut.y - triSize * Math.sin(angle + Math.PI / 6));
      context.closePath();
      context.fill();
      context.restore();
    } else {
      const triW = Math.max(6, fontSize * 0.35);
      const triH = Math.max(6, fontSize * 0.38);
      const cx = bx + boxW / 2;
      context.fillStyle = fillCol;
      context.beginPath();
      context.moveTo(cx - triW, by + boxH - 1);
      context.lineTo(cx + triW, by + boxH - 1);
      context.lineTo(cx, by + boxH + triH);
      context.closePath();
      context.fill();
    }

    context.save();
    context.globalAlpha = 0.7;
    context.fillStyle = fillCol;
    context.beginPath();
    context.roundRect(bx, by, boxW, boxH, radius);
    context.fill();
    context.restore();

    context.fillStyle = '#ffffff';
    context.textBaseline = 'top';
    for (const [index, line] of lines.entries()) {
      context.fillText(line, bx + padX, by + padY + index * lineH);
    }
  }
  context.restore();
}

function unpackRGBAToDepth(data: Uint8ClampedArray, offset: number) {
  const unpackDownscale = 255 / 256;
  return unpackDownscale * (
    data[offset] / 255 / (256 * 256 * 256)
    + data[offset + 1] / 255 / (256 * 256)
    + data[offset + 2] / 255 / 256
    + data[offset + 3] / 255
  );
}

function perspectiveDepthToDistance(depth: number, near: number, far: number) {
  return -(near * far) / ((far - near) * depth - far);
}

function processDepthCanvas(canvas: HTMLCanvasElement, camera: ViewCamera): ProcessedDepth {
  const context = canvas.getContext('2d');
  if (!context) throw new Error(tGlobal('无法处理深度图。', 'Unable to process depth map.'));
  const packed = context.getImageData(0, 0, canvas.width, canvas.height);
  const output = context.createImageData(canvas.width, canvas.height);
  const mask = new Uint8Array(canvas.width * canvas.height);
  const values = new Float32Array(canvas.width * canvas.height);
  let minDistance = Number.POSITIVE_INFINITY;
  let maxDistance = Number.NEGATIVE_INFINITY;

  for (let index = 0; index < mask.length; index += 1) {
    const offset = index * 4;
    const valid = packed.data[offset] !== 0
      || packed.data[offset + 1] !== 0
      || packed.data[offset + 2] !== 0
      || packed.data[offset + 3] !== 0;
    if (!valid) continue;
    const depth = unpackRGBAToDepth(packed.data, offset);
    const distance = camera instanceof THREE.OrthographicCamera
      ? THREE.MathUtils.lerp(camera.near, camera.far, depth)
      : perspectiveDepthToDistance(depth, camera.near, camera.far);
    mask[index] = 1;
    values[index] = distance;
    minDistance = Math.min(minDistance, distance);
    maxDistance = Math.max(maxDistance, distance);
  }

  const range = Math.max(maxDistance - minDistance, 0.0001);
  for (let index = 0; index < mask.length; index += 1) {
    const offset = index * 4;
    output.data[offset + 3] = 255;
    if (!mask[index]) continue;
    const normalized = (values[index] - minDistance) / range;
    values[index] = normalized;
    const grayscale = Math.round(38 + (1 - normalized) * 217);
    output.data[offset] = grayscale;
    output.data[offset + 1] = grayscale;
    output.data[offset + 2] = grayscale;
  }
  context.putImageData(output, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), mask, values };
}

function processNormalCanvas(canvas: HTMLCanvasElement): ProcessedNormal {
  const context = canvas.getContext('2d');
  if (!context) throw new Error(tGlobal('无法处理法线图。', 'Unable to process normal map.'));
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const mask = new Uint8Array(canvas.width * canvas.height);

  for (let index = 0; index < mask.length; index += 1) {
    const offset = index * 4;
    const valid = image.data[offset] !== 0
      || image.data[offset + 1] !== 0
      || image.data[offset + 2] !== 0
      || image.data[offset + 3] !== 0;
    image.data[offset + 3] = 255;
    if (!valid) continue;
    mask[index] = 1;
  }
  context.putImageData(image, 0, 0);
  return { dataUrl: canvas.toDataURL('image/png'), mask, values: image.data };
}

function createLineartImage(depth: ProcessedDepth, normal: ProcessedNormal, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(tGlobal('无法创建线稿图。', 'Unable to create lineart map.'));
  const output = context.createImageData(width, height);
  const depthThreshold = 0.035;
  const normalThresholdSquared = 2900;
  const silhouetteNeighborOffsets = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const detailNeighborOffsets = [[1, 0], [0, 1]];

  for (let index = 0; index < width * height; index += 1) {
    output.data[index * 4 + 3] = 255;
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (!depth.mask[index] || !normal.mask[index]) continue;
      let isEdge = false;
      for (const [offsetX, offsetY] of silhouetteNeighborOffsets) {
        const neighborX = x + offsetX;
        const neighborY = y + offsetY;
        if (neighborX < 0 || neighborX >= width || neighborY < 0 || neighborY >= height) {
          isEdge = true;
          break;
        }
        const neighborIndex = neighborY * width + neighborX;
        if (!depth.mask[neighborIndex] || !normal.mask[neighborIndex]) {
          isEdge = true;
          break;
        }
      }
      if (!isEdge) {
        for (const [offsetX, offsetY] of detailNeighborOffsets) {
          const neighborX = x + offsetX;
          const neighborY = y + offsetY;
          if (neighborX >= width || neighborY >= height) continue;
          const neighborIndex = neighborY * width + neighborX;
          if (!depth.mask[neighborIndex] || !normal.mask[neighborIndex]) continue;
          const normalOffset = index * 4;
          const neighborNormalOffset = neighborIndex * 4;
          const deltaX = normal.values[normalOffset] - normal.values[neighborNormalOffset];
          const deltaY = normal.values[normalOffset + 1] - normal.values[neighborNormalOffset + 1];
          const deltaZ = normal.values[normalOffset + 2] - normal.values[neighborNormalOffset + 2];
          if (
            Math.abs(depth.values[index] - depth.values[neighborIndex]) > depthThreshold
            || deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ > normalThresholdSquared
          ) {
            isEdge = true;
            break;
          }
        }
      }
      if (!isEdge) continue;
      const offset = index * 4;
      output.data[offset] = 255;
      output.data[offset + 1] = 255;
      output.data[offset + 2] = 255;
    }
  }
  context.putImageData(output, 0, 0);
  return canvas.toDataURL('image/png');
}

function focalLengthToFov(focalLength: number) {
  const safeLength = Number.isFinite(focalLength) && focalLength > 0 ? focalLength : 50;
  return THREE.MathUtils.clamp(2 * Math.atan(12 / safeLength) * THREE.MathUtils.RAD2DEG, 0.1, 170);
}

function fovToFocalLength(fov: number) {
  return 12 / Math.tan((THREE.MathUtils.clamp(fov, 0.1, 170) * THREE.MathUtils.DEG2RAD) / 2);
}

const viewportPointerEvents: typeof createPointerEvents = (store) => {
  const events = createPointerEvents(store);
  const forward = new THREE.Vector3();
  return {
    ...events,
    filter: hits => hits.filter(hit => visibleInTree(hit.object)),
    compute(event, state, previous) {
      events.compute!(event, state, previous);
      const { camera, raycaster } = state;
      // Clipping planes use camera depth; raycaster limits use distance along the clicked ray.
      const depthPerUnit = raycaster.ray.direction.dot(camera.getWorldDirection(forward));
      raycaster.near = camera.near / depthPerUnit;
      raycaster.far = camera.far / depthPerUnit;
    },
  };
};

function applyCameraProjection(camera: THREE.PerspectiveCamera, state: CameraState & { target?: Vector3Tuple }) {
  camera.fov = focalLengthToFov(state.focalLength);
  camera.near = THREE.MathUtils.clamp(state.nearClip, 0.001, camera.far - 0.001);
  camera.updateProjectionMatrix();
  // A level lens keeps verticals parallel. Shift the framing to the independent target elevation.
  if (state.projectionMode === 'two-point' && state.target) {
    const [x, y, z] = state.position;
    const distance = Math.hypot(state.target[0] - x, state.target[2] - z);
    if (distance > 0.001) {
      const shift = (state.target[1] - y) / distance;
      const angle = normalizeRollQuarterTurns(state.rollQuarterTurns) * Math.PI / 2;
      const elements = camera.projectionMatrix.elements;
      elements[8] += elements[0] * shift * Math.sin(angle);
      elements[9] += elements[5] * shift * Math.cos(angle);
    }
  }
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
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

function levelCameraOrientation(camera: THREE.PerspectiveCamera) {
  const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  rotation.x = 0;
  rotation.z = 0;
  camera.quaternion.setFromEuler(rotation);
}

function readCameraState(camera: THREE.PerspectiveCamera, source: CameraState = DEFAULT_CAMERA): CameraState {
  return {
    position: camera.position.toArray() as Vector3Tuple,
    quaternion: camera.quaternion.toArray() as CameraState['quaternion'],
    focalLength: source.focalLength ?? fovToFocalLength(camera.fov),
    nearClip: source.nearClip ?? DEFAULT_CAMERA.nearClip,
    projectionMode: source.projectionMode ?? DEFAULT_CAMERA.projectionMode,
    rollQuarterTurns: normalizeRollQuarterTurns(source.rollQuarterTurns),
  };
}

function applyCameraState(camera: THREE.PerspectiveCamera, state: CameraState) {
  camera.position.fromArray(state.position);
  camera.quaternion.fromArray(state.quaternion);
  applyCameraProjection(camera, state);
}

function targetFromCamera(camera: THREE.PerspectiveCamera, distance: number) {
  return camera.position
    .clone()
    .add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(Math.max(distance, 0.01)))
    .toArray() as Vector3Tuple;
}

function hasSameHeightLock(camera: RenderCamera) {
  return camera.targetLocks.sameHeight;
}

function applyTargetLocks(position: Vector3Tuple, target: Vector3Tuple, camera: RenderCamera) {
  if (hasSameHeightLock(camera)) target[1] = position[1];
  return target;
}

function quaternionLookingAt(position: Vector3Tuple, target: Vector3Tuple, projectionMode: CameraState['projectionMode'], rollQuarterTurns: unknown = 0) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.fromArray(position);
  camera.lookAt(new THREE.Vector3().fromArray(target));
  if (projectionMode === 'two-point') levelCameraOrientation(camera);
  applyRollToQuaternion(camera.quaternion, rollQuarterTurns);
  return camera.quaternion.toArray() as CameraState['quaternion'];
}

function isEditableTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (
    target.matches('input, textarea, select')
    || target.isContentEditable
    || Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
  );
}

const ViewportDefaultLights = () => {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const cameraRelativePosition = useMemo(() => new THREE.Vector3(-4, 6, 5), []);

  useFrame(({ camera }) => {
    const viewTarget = new THREE.Vector3(0, 0, -10).applyQuaternion(camera.quaternion).add(camera.position);
    if (!lightRef.current) return;
    lightRef.current.position
      .copy(cameraRelativePosition)
      .applyQuaternion(camera.quaternion)
      .add(camera.position);
    target.position.copy(viewTarget);
    target.updateMatrixWorld();
  });

  return (
    <>
      <directionalLight ref={lightRef} target={target} intensity={0.2} />
      <primitive object={target} />
    </>
  );
};

const NeutralViewportEnvironment = () => {
  const { gl, scene } = useThree();

  useEffect(() => {
    const previousEnvironment = scene.environment;
    const generator = new THREE.PMREMGenerator(gl);
    const environmentTarget = generator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = environmentTarget.texture;

    return () => {
      if (scene.environment === environmentTarget.texture) scene.environment = previousEnvironment;
      environmentTarget.dispose();
      generator.dispose();
    };
  }, [gl, scene]);

  return (
    <>
      <ambientLight color="#ffffff" intensity={1} />
      <hemisphereLight args={['#ffffff', '#777777', 0.3]} />
    </>
  );
};

const CaptureRuntimeBridge = ({ onReady }: { onReady: (runtime: CaptureRuntime | null) => void }) => {
  const { gl, scene, camera } = useThree();

  useLayoutEffect(() => {
    onReady({ renderer: gl, scene, camera });
    return () => onReady(null);
  }, [camera, gl, onReady, scene]);

  return null;
};

const Model = ({
  url,
  onBounds,
  onRegionSelect,
  editor,
}: {
  editor?: ViewportEditor;
  url: string;
  onBounds: (fit: SceneFit) => void;
  onRegionSelect: (region: MaterialRegion, additive: boolean) => void;
}) => {
  const { scene, parser } = useGLTF(url, DRACO_DECODER_PATH);
  const gl = useThree(state => state.gl);
  const clonedScene = useMemo(() => scene.clone(true), [scene]);
  useLayoutEffect(() => {
    const isNativeSkp = url.endsWith('/scene.gltf');
    const downscaledTextures = new WeakSet<THREE.Texture>();
    const downscaleTextureTo2K = (texture: THREE.Texture | null | undefined) => {
      if (!texture || downscaledTextures.has(texture)) return;
      downscaledTextures.add(texture);
      const img = texture.image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } | undefined;
      if (!img) return;
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      const maxEdge = 2048;
      if (Math.max(w, h) <= maxEdge) return;
      try {
        const scale = maxEdge / Math.max(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img as CanvasImageSource, 0, 0, canvas.width, canvas.height);
        texture.image = canvas;
        texture.needsUpdate = true;
      } catch {
        // Ignore cross-origin or non-drawable texture sources.
      }
    };

    let totalMeshes = 0;
    let totalTriangles = 0;
    clonedScene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      totalMeshes += 1;
      const geo = mesh.geometry;
      if (geo) {
        totalTriangles += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3;
      }
    });
    const isHeavyScene = totalTriangles > 350_000 || totalMeshes > 500;
    const anisotropy = Math.min(isHeavyScene ? 4 : 8, gl.capabilities.getMaxAnisotropy());

    clonedScene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (isHeavyScene) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material) continue;
        const std = material as THREE.MeshStandardMaterial;
        downscaleTextureTo2K(std.map);
        downscaleTextureTo2K(std.normalMap);
        downscaleTextureTo2K(std.roughnessMap);
        downscaleTextureTo2K(std.metalnessMap);
        downscaleTextureTo2K(std.emissiveMap);
        downscaleTextureTo2K(std.aoMap);
        if (isNativeSkp) {
          const texture = std.map;
          if (!texture || texture.anisotropy >= anisotropy) continue;
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
        } else {
          // Safeguard imported .glb models (e.g. 3ds Max / V-Ray / Corona) against black materials & inverted normals.
          let changed = false;
          if (material.side !== THREE.DoubleSide) {
            material.side = THREE.DoubleSide;
            changed = true;
          }
          if (std.isMeshStandardMaterial) {
            if (!std.map && std.color && std.color.r < 0.02 && std.color.g < 0.02 && std.color.b < 0.02
              && !std.emissiveMap && (!std.emissive || (std.emissive.r < 0.02 && std.emissive.g < 0.02 && std.emissive.b < 0.02))) {
              std.color.setHex(0x45484e);
              changed = true;
            }
            if (!std.map && std.metalness > 0.85) {
              std.metalness = 0.85;
              if (std.roughness < 0.22) std.roughness = 0.22;
              changed = true;
            }
            if (std.envMapIntensity < 1.0) {
              std.envMapIntensity = 1.0;
              changed = true;
            }
            if (std.map && std.map.anisotropy < anisotropy) {
              std.map.anisotropy = anisotropy;
              std.map.needsUpdate = true;
            }
          }
          if (changed) material.needsUpdate = true;
        }
      }
    });
  }, [clonedScene, gl, url]);
  const materialGroups = useMemo(() => indexMaterialRegions(clonedScene, parser,
    url.endsWith('/scene.gltf') && parser.json.asset?.generator === 'Yian SKP 0.5.3'), [clonedScene, parser, url]);

  useEffect(() => () => {
    useGLTF.clear(url);
  }, [url]);

  useEffect(() => {
    clonedScene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clonedScene);
    if (bounds.isEmpty()) return;

    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    onBounds({
      center: sphere.center.toArray() as Vector3Tuple,
      radius: Math.max(sphere.radius, 0.01),
      modelUrl: url,
      materialGroups,
    });
  }, [clonedScene, materialGroups, onBounds, url]);

  return (
    <primitive
      object={clonedScene}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        const mesh = event.object as THREE.Mesh;
        const region = mesh.isMesh ? materialRegionForMesh(mesh, event.face?.materialIndex ?? 0) : null;
        if (!region) return;
        event.stopPropagation();
        pickObject(event,editor);
        onRegionSelect(region, event.ctrlKey);
      }}
    />
  );
};

const PrimitiveObject = ({ type, position, id, onRegionSelect, editor }: SceneObject & { editor?:ViewportEditor; onRegionSelect: (region: MaterialRegion, additive: boolean) => void }) => (
  <mesh
    position={position}
    name={type === 'Cube' ? '立方体' : type === 'Sphere' ? '球体' : '平面'}
    userData={{ materialRegionPath: `primitive:${id}` }}
    onClick={(event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      const mesh = event.object as THREE.Mesh;
      const region = materialRegionForMesh(mesh, event.face?.materialIndex ?? 0);
      pickObject(event,editor);
      if (region) onRegionSelect(region, event.ctrlKey);
    }}
  >
    {type === 'Cube' && <boxGeometry args={[2, 2, 2]} />}
    {type === 'Sphere' && <sphereGeometry args={[1, 32, 32]} />}
    {type === 'Image' && <planeGeometry args={[2, 2]} />}
    <meshStandardMaterial color="#888888" roughness={0.6} metalness={0} />
  </mesh>
);

const MaterialRegionHighlight = ({ regions }: { regions: MaterialRegion[] }) => {
  const { scene } = useThree();
  const group = useMemo(() => new THREE.Group(), []);
  useEffect(() => {
    const slots = groupSlotsByMesh(regions);
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const materials = new Map<THREE.Side, THREE.MeshBasicMaterial>();
    const highlight = (source: THREE.Material, selected: boolean) => {
      if (!selected || !source.visible) return hidden;
      let material = materials.get(source.side);
      if (!material) {
        material = new THREE.MeshBasicMaterial({
          color: 0x768948, depthWrite: false, opacity: 0.42, transparent: true, side: source.side,
        });
        materials.set(source.side, material);
      }
      return material;
    };
    scene.updateMatrixWorld(true);
    scene.traverseVisible(object => {
      const source = object as THREE.Mesh;
      const selected = slots.get(source.userData.materialRegionPath);
      if (!source.isMesh || !selected) return;
      const overlay = source.clone(false);
      overlay.material = Array.isArray(source.material)
        ? source.material.map((item, index) => highlight(item, selected.has(index)))
        : highlight(source.material, selected.has(0));
      overlay.userData = { captureExcluded: true };
      overlay.renderOrder = 30;
      overlay.matrixAutoUpdate = false;
      overlay.matrix.copy(source.matrixWorld);
      group.add(overlay);
    });
    return () => {
      group.clear();
      hidden.dispose();
      materials.forEach(material => material.dispose());
    };
  }, [group, regions, scene]);
  return <primitive object={group} />;
};

interface NavigationProps {
  activeCamera: RenderCamera | null;
  cameraRef: React.RefObject<THREE.PerspectiveCamera>;
  controlsRef: React.MutableRefObject<any>;
  motionNearOverrideRef: React.MutableRefObject<number | null>;
  fit: SceneFit | null;
  isEnabled: boolean;
  perspectiveView: boolean;
  onCameraChange: (camera: RenderCamera) => void;
}

const ViewportNavigation = ({
  activeCamera,
  cameraRef,
  controlsRef,
  motionNearOverrideRef,
  fit,
  isEnabled,
  perspectiveView,
  onCameraChange,
}: NavigationProps) => {
  const { gl } = useThree();
  const freeCamera = useRef<CameraState>(DEFAULT_CAMERA);
  const freeTarget = useRef(new THREE.Vector3(0, 0, 0));
  const activeTargetDistance = useRef(1);
  const previousActiveId = useRef<string | null>(null);
  const rightMouseDown = useRef(false);
  const middleMouseDown = useRef(false);
  const pressedKeys = useRef(new Set<string>());
  const lastPointer = useRef({ x: 0, y: 0 });

  const syncFreeCamera = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls || activeCamera) return;
    freeCamera.current = readCameraState(camera);
    freeTarget.current.copy(controls.target);
  }, [activeCamera, cameraRef, controlsRef]);

  const syncActiveCamera = useCallback(() => {
    const camera = cameraRef.current;
    if (!camera || !activeCamera) return;
    const position = camera.position.toArray() as Vector3Tuple;
    const level = activeCamera.projectionMode === 'two-point';
    const [x, y, z] = activeCamera.position;
    const distance = level ? Math.max(0.01, Math.hypot(activeCamera.target[0] - x, activeCamera.target[2] - z)) : activeTargetDistance.current;
    const target = applyTargetLocks(position, targetFromCamera(camera, distance), activeCamera);
    if (level && !activeCamera.targetLocks.sameHeight) target[1] = position[1] + activeCamera.target[1] - y;
    camera.quaternion.fromArray(quaternionLookingAt(position, target, activeCamera.projectionMode, activeCamera.rollQuarterTurns));
    onCameraChange({
      ...activeCamera,
      ...readCameraState(camera, activeCamera),
      target,
    });
  }, [activeCamera, cameraRef, onCameraChange]);

  useLayoutEffect(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    const previousId = previousActiveId.current;
    if (!previousId && activeCamera) {
      freeCamera.current = readCameraState(camera);
      freeTarget.current.copy(controls.target);
    }

    if (activeCamera) {
      activeTargetDistance.current = Math.max(
        new THREE.Vector3().fromArray(activeCamera.position).distanceTo(new THREE.Vector3().fromArray(activeCamera.target)),
        0.01,
      );
      applyCameraState(camera, activeCamera);
    } else if (previousId) {
      applyCameraState(camera, freeCamera.current);
      controls.target.copy(freeTarget.current);
      controls.update();
    }

    previousActiveId.current = activeCamera?.id ?? null;
  }, [activeCamera?.id, cameraRef, controlsRef]);

  useLayoutEffect(() => {
    const camera = cameraRef.current;
    if (!camera || !activeCamera) return;
    applyCameraState(camera, activeCamera);
  }, [activeCamera?.focalLength, activeCamera?.id, activeCamera?.nearClip, activeCamera?.position, activeCamera?.projectionMode, activeCamera?.quaternion, activeCamera?.rollQuarterTurns, cameraRef]);

  useEffect(() => {
    if (!activeCamera) return;
    activeTargetDistance.current = Math.max(
      new THREE.Vector3().fromArray(activeCamera.position).distanceTo(new THREE.Vector3().fromArray(activeCamera.target)),
      0.01,
    );
  }, [activeCamera?.position, activeCamera?.target]);

  useEffect(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls || !fit) return;

    const center = new THREE.Vector3().fromArray(fit.center);
    const direction = camera.position.clone().sub(controls.target);
    if (direction.lengthSq() < 0.0001) direction.set(1, 1, 1);
    direction.normalize();

    const distance = Math.max(fit.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)), fit.radius * 2) * 1.15;
    freeTarget.current.copy(center);
    freeCamera.current = {
      ...freeCamera.current,
      position: center.clone().addScaledVector(direction, distance).toArray() as Vector3Tuple,
    };

    if (!activeCamera) {
      camera.position.fromArray(freeCamera.current.position);
      controls.target.copy(center);
      controls.update();
      freeCamera.current = readCameraState(camera);
    }
  }, [cameraRef, controlsRef, fit]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.mouseButtons.LEFT = -1;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = -1;
  }, [controlsRef]);

  useEffect(() => {
    const canvas = gl.domElement;

    const handlePointerDown = (event: PointerEvent) => {
      if (!isEnabled || !perspectiveView) return;
      if (!activeCamera && event.button === 1 && controlsRef.current) {
        controlsRef.current.mouseButtons.MIDDLE = event.altKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      }
      if (activeCamera && event.button === 1) {
        event.preventDefault();
        middleMouseDown.current = true;
        lastPointer.current = { x: event.clientX, y: event.clientY };
        canvas.setPointerCapture?.(event.pointerId);
      }
      if (event.button === 2) {
        event.preventDefault();
        rightMouseDown.current = true;
        lastPointer.current = { x: event.clientX, y: event.clientY };
        canvas.setPointerCapture?.(event.pointerId);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      const camera = cameraRef.current;
      if (!camera || !isEnabled || !perspectiveView || (!rightMouseDown.current && !middleMouseDown.current)) return;

      const deltaX = event.clientX - lastPointer.current.x;
      const deltaY = event.clientY - lastPointer.current.y;
      lastPointer.current = { x: event.clientX, y: event.clientY };

      if (middleMouseDown.current && activeCamera) {
        const fine = event.shiftKey ? 0.2 : 1;
        const perPixel = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
          * THREE.MathUtils.clamp(activeTargetDistance.current, 0.2, 8) / Math.max(canvas.clientHeight, 1);
        const offset = new THREE.Vector3(-deltaX, deltaY, 0).applyQuaternion(camera.quaternion).multiplyScalar(perPixel * fine);
        camera.position.add(offset);
        // Pan the camera and its target together, keeping their relative orientation.
        onCameraChange({ ...activeCamera, position: camera.position.toArray(),
          target: new THREE.Vector3().fromArray(activeCamera.target)
            .add(camera.position).sub(new THREE.Vector3().fromArray(activeCamera.position)).toArray() });
        return;
      }


      if (activeCamera && activeCamera.projectionMode === 'two-point') {
        if (hasSameHeightLock(activeCamera)) return;
        const angle = normalizeRollQuarterTurns(activeCamera.rollQuarterTurns) * Math.PI / 2;
        const effectiveDeltaY = deltaY * Math.cos(angle) + deltaX * Math.sin(angle);
        const horizDist = Math.max(
          0.05,
          Math.hypot(activeCamera.target[0] - activeCamera.position[0], activeCamera.target[2] - activeCamera.position[2]),
        );
        const maxOffset = horizDist * 1.5;
        const nextOffsetY = THREE.MathUtils.clamp(
          (activeCamera.target[1] - activeCamera.position[1]) - effectiveDeltaY * 0.003 * horizDist,
          -maxOffset,
          maxOffset,
        );
        const nextTarget: Vector3Tuple = [
          activeCamera.target[0],
          activeCamera.position[1] + nextOffsetY,
          activeCamera.target[2],
        ];
        onCameraChange({ ...activeCamera, target: nextTarget });
        return;
      }

      const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      rotation.y -= deltaX * 0.003;
      rotation.x = activeCamera && hasSameHeightLock(activeCamera)
        ? 0
        : THREE.MathUtils.clamp(rotation.x - deltaY * 0.003, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
      rotation.z = activeCamera ? normalizeRollQuarterTurns(activeCamera.rollQuarterTurns) * Math.PI / 2 : 0;
      camera.quaternion.setFromEuler(rotation);
      if (activeCamera) {
        syncActiveCamera();
      } else {
        const controls = controlsRef.current;
        if (!controls) return;
        const targetDistance = Math.max(camera.position.distanceTo(controls.target), fit?.radius ?? 1, 0.1);
        controls.target.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(targetDistance));
        syncFreeCamera();
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button === 2 || event.type === 'pointercancel') rightMouseDown.current = false;
      if (event.button === 1 || event.type === 'pointercancel') middleMouseDown.current = false;
    };

    const handleWheel = (event: WheelEvent) => {
      const camera = cameraRef.current;
      if (!camera || !activeCamera || !isEnabled || !perspectiveView || !event.deltaY) return;
      event.preventDefault();
      const direction = camera.getWorldDirection(new THREE.Vector3());
      const step = THREE.MathUtils.clamp(activeTargetDistance.current * 0.04, 0.01, 0.2) * (event.shiftKey ? 0.2 : 1);
      camera.position.addScaledVector(direction, -Math.sign(event.deltaY) * step);
      syncActiveCamera();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (document.querySelector('dialog[open], [role="dialog"]')) return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
        pressedKeys.current.add(event.code);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      pressedKeys.current.delete(event.code);
      if (event.ctrlKey || event.metaKey || event.altKey) {
        pressedKeys.current.delete('KeyW');
        pressedKeys.current.delete('KeyA');
        pressedKeys.current.delete('KeyS');
        pressedKeys.current.delete('KeyD');
        pressedKeys.current.delete('KeyQ');
        pressedKeys.current.delete('KeyE');
      }
    };
    const handleBlur = () => {
      rightMouseDown.current = false;
      middleMouseDown.current = false;
      pressedKeys.current.clear();
    };
    const handleContextMenu = (event: MouseEvent) => {
      if (rightMouseDown.current || activeCamera) event.preventDefault();
    };

    canvas.addEventListener('pointerdown', handlePointerDown, true);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointercancel', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown, true);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [activeCamera, cameraRef, controlsRef, fit?.radius, gl, isEnabled, onCameraChange, perspectiveView, syncActiveCamera, syncFreeCamera]);

  useFrame((_, delta) => {
    const camera = cameraRef.current;
    if (!camera) return;
    if (activeCamera) {
      const overrideNear = motionNearOverrideRef.current;
      applyCameraProjection(
        camera,
        overrideNear !== null ? { ...activeCamera, nearClip: overrideNear } : activeCamera,
      );
    }
    if (!isEnabled || !perspectiveView) return;

    const keys = pressedKeys.current;
    const forwardAmount = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const rightAmount = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    const upAmount = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));
    if (!forwardAmount && !rightAmount && !upAmount) return;

    const distance = (activeCamera
      ? THREE.MathUtils.clamp(activeTargetDistance.current * 0.5, 0.1, 2)
      : Math.max(fit?.radius ?? 1, 0.1) * 0.75) * delta * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 0.2 : 1);
    const movement = new THREE.Vector3();
    movement.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), forwardAmount);
    movement.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), rightAmount);
    movement.addScaledVector(new THREE.Vector3(0, 1, 0), upAmount);
    if (movement.lengthSq() > 0) {
      const offset = movement.normalize().multiplyScalar(distance);
      camera.position.add(offset);
      if (activeCamera) {
        syncActiveCamera();
      } else {
        controlsRef.current?.target.add(offset);
        syncFreeCamera();
      }
    }
  });

  const handleFreeCameraMove = useCallback(() => {
    const camera = cameraRef.current;
    if (!camera || activeCamera) return;
    freeCamera.current = readCameraState(camera);
    if (controlsRef.current) freeTarget.current.copy(controlsRef.current.target);
  }, [activeCamera, cameraRef, controlsRef]);

  return (
    <OrbitControls
      camera={cameraRef.current ?? undefined}
      ref={controlsRef}
      makeDefault={perspectiveView}
      enableDamping={false}
      enabled={isEnabled && !activeCamera && perspectiveView}
      onChange={handleFreeCameraMove}
    />
  );
};

interface TargetCameraHelperProps {
  camera: RenderCamera;
  fitRadius: number;
  onCameraChange: (camera: RenderCamera) => void;
  editorView: EditorView;
}

const TargetCameraHelper = ({ camera, fitRadius, onCameraChange, editorView }: TargetCameraHelperProps) => {
  const cameraAnchor = useMemo(() => new THREE.Group(), []);
  const targetAnchor = useMemo(() => new THREE.Group(), []);
  const [activeHandle, setActiveHandle] = useState<'camera' | 'target'>('camera');
  const helperScale = THREE.MathUtils.clamp(fitRadius * 0.035, 0.08, 0.35);
  const position = useMemo(() => new THREE.Vector3().fromArray(camera.position), [camera.position]);
  const target = useMemo(() => new THREE.Vector3().fromArray(camera.target), [camera.target]);
  const targetDistance = Math.max(position.distanceTo(target), helperScale * 4);
  const frameRatio = camera.frame.width / camera.frame.height;
  const frustumLength = THREE.MathUtils.clamp(targetDistance * 0.42, helperScale * 5, Math.max(fitRadius * 1.5, helperScale * 6));
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(focalLengthToFov(camera.focalLength)) / 2) * frustumLength;
  const halfWidth = halfHeight * frameRatio;

  const frustumGeometry = useMemo(() => {
    const origin = new THREE.Vector3(0, 0, 0);
    const corners = [
      new THREE.Vector3(-halfWidth, halfHeight, -frustumLength),
      new THREE.Vector3(halfWidth, halfHeight, -frustumLength),
      new THREE.Vector3(halfWidth, -halfHeight, -frustumLength),
      new THREE.Vector3(-halfWidth, -halfHeight, -frustumLength),
    ];
    return new THREE.BufferGeometry().setFromPoints([
      origin, corners[0],
      origin, corners[1],
      origin, corners[2],
      origin, corners[3],
      corners[0], corners[1],
      corners[1], corners[2],
      corners[2], corners[3],
      corners[3], corners[0],
    ]);
  }, [frustumLength, halfHeight, halfWidth]);

  const connectorGeometry = useMemo(
    () => new THREE.BufferGeometry().setFromPoints([position, target]),
    [position, target],
  );

  useEffect(() => () => frustumGeometry.dispose(), [frustumGeometry]);
  useEffect(() => () => connectorGeometry.dispose(), [connectorGeometry]);
  useEffect(() => setActiveHandle('camera'), [camera.id]);


  const handleObjectChange = useCallback(() => {
    const nextPosition = cameraAnchor.position.toArray() as Vector3Tuple;
    const nextTarget = targetAnchor.position.toArray() as Vector3Tuple;
    const sameHeight = hasSameHeightLock(camera);
    const isTwoPoint = camera.projectionMode === 'two-point';
    const baseDx = camera.target[0] - camera.position[0];
    const baseDz = camera.target[2] - camera.position[2];
    const sameXOffset = baseDx;
    if (activeHandle === 'camera') {
      if (isTwoPoint) {
        nextTarget[0] = nextPosition[0] + baseDx;
        nextTarget[2] = nextPosition[2] + baseDz;
      } else if (camera.targetLocks.sameX) {
        nextTarget[0] = nextPosition[0] + sameXOffset;
      }
      if (sameHeight) nextTarget[1] = nextPosition[1];
      targetAnchor.position.fromArray(nextTarget);
    } else {
      if (isTwoPoint) {
        const horizLen = Math.hypot(baseDx, baseDz);
        if (horizLen > 0.001) {
          const ux = baseDx / horizLen;
          const uz = baseDz / horizLen;
          const proj = Math.max(0.05, (nextTarget[0] - nextPosition[0]) * ux + (nextTarget[2] - nextPosition[2]) * uz);
          nextTarget[0] = nextPosition[0] + ux * proj;
          nextTarget[2] = nextPosition[2] + uz * proj;
        }
        if (sameHeight) nextTarget[1] = nextPosition[1];
        targetAnchor.position.fromArray(nextTarget);
      } else {
        if (camera.targetLocks.sameX) nextPosition[0] = nextTarget[0] - sameXOffset;
        if (sameHeight) nextPosition[1] = nextTarget[1];
        cameraAnchor.position.fromArray(nextPosition);
      }
    }
    if (Math.hypot(nextPosition[0] - nextTarget[0], nextPosition[2] - nextTarget[2]) < 0.01) nextTarget[2] -= 0.05;
    onCameraChange({
      ...camera,
      position: nextPosition,
      target: nextTarget,
      quaternion: quaternionLookingAt(nextPosition, nextTarget, camera.projectionMode, camera.rollQuarterTurns),
    });
  }, [activeHandle, camera, cameraAnchor, onCameraChange, targetAnchor]);

  return (
    <group userData={{ captureExcluded: true }}>
      <primitive
        object={cameraAnchor}
        position={camera.position}
        quaternion={camera.quaternion}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation();
          setActiveHandle('camera');
        }}
      >
        <mesh>
          <boxGeometry args={[helperScale * 1.5, helperScale, helperScale * 1.15]} />
          <meshBasicMaterial color="#fbbf24" depthTest={false} transparent opacity={0.9} />
        </mesh>
        <mesh position={[0, 0, -helperScale * 0.95]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[helperScale * 0.34, helperScale * 0.48, helperScale * 0.8, 16]} />
          <meshBasicMaterial color="#fde68a" depthTest={false} transparent opacity={0.92} />
        </mesh>
        <lineSegments geometry={frustumGeometry} renderOrder={10}>
          <lineBasicMaterial color="#768948" depthTest={false} transparent opacity={0.8} />
        </lineSegments>
      </primitive>
      <lineSegments geometry={connectorGeometry} renderOrder={10}>
        <lineBasicMaterial color="#fef3c7" depthTest={false} transparent opacity={0.85} />
      </lineSegments>
      <primitive
        object={targetAnchor}
        position={camera.target}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation();
          setActiveHandle('target');
        }}
      >
        <mesh>
          <sphereGeometry args={[helperScale * 0.34, 16, 16]} />
          <meshBasicMaterial color="#60a5fa" depthTest={false} transparent opacity={0.95} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[helperScale * 0.62, helperScale * 0.08, 8, 24]} />
          <meshBasicMaterial color="#bfdbfe" depthTest={false} transparent opacity={0.9} />
        </mesh>
      </primitive>
      <TransformControls
        key={`${camera.id}-${activeHandle}`}
        object={activeHandle === 'camera' ? cameraAnchor : targetAnchor}
        mode="translate"
        space="world"
        showX={editorView !== 'left'}
        showY={editorView !== 'top'}
        showZ={editorView !== 'front'}
        onObjectChange={handleObjectChange}
      />
    </group>
  );
};

function OrthographicNavigation({ view, fit, isEnabled }: {
  view: Exclude<EditorView, 'perspective'>;
  fit: SceneFit | null;
  isEnabled: boolean;
}) {
  const { set, get, size } = useThree();
  const [camera] = useState(() => Object.assign(new THREE.OrthographicCamera(), { manual: true }));
  const controls = useRef<any>(null);

  useLayoutEffect(() => {
    const previous = get().camera;
    set({ camera });
    return () => set({ camera: previous });
  }, [camera, get, set]);

  useLayoutEffect(() => {
    const center = new THREE.Vector3().fromArray(fit?.center ?? [0, 0, 0]);
    const distance = (fit?.radius ?? 2) * 4;
    const direction = view === 'top' ? new THREE.Vector3(0, 1, 0)
      : view === 'front' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(-1, 0, 0);
    camera.up.set(0, view === 'top' ? 0 : 1, view === 'top' ? -1 : 0);
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.near = 0.01;
    camera.far = Math.max(100, distance * 4);
    camera.zoom = 1;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    if (controls.current) {
      controls.current.target.copy(center);
      controls.current.update();
    }
  }, [camera, fit, view]);

  useLayoutEffect(() => {
    const aspect = Math.max(0.01, size.width / Math.max(size.height, 1));
    const extent = (fit?.radius ?? 2) * 1.1;
    const halfHeight = extent / Math.min(1, aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
  }, [camera, fit, size.height, size.width]);

  return <OrbitControls ref={(value) => {
    controls.current = value;
    if (value) {
      value.mouseButtons.LEFT = undefined;
      value.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
      value.mouseButtons.RIGHT = undefined;
    }
  }} camera={camera} makeDefault enabled={isEnabled}
    enableRotate={false} enableDamping={false} minZoom={0.04} maxZoom={100} />;
}

function ModelEdgeLines({ url }: { url: string }) {
  const { scene } = useGLTF(url, false, false);
  const lines = useMemo(() => scene.clone(true), [scene]);
  const material = useMemo(() => {
    const result = new THREE.LineBasicMaterial({
      color: '#26282a', opacity: 0.82, transparent: true, depthWrite: false, toneMapped: false,
    });
    result.onBeforeCompile = shader => {
      // Move coplanar lines slightly toward the camera without disabling depth testing.
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\ngl_Position.z -= 0.000001 * gl_Position.w;');
    };
    return result;
  }, []);
  useLayoutEffect(() => {
    lines.traverse(object => {
      const line = object as THREE.LineSegments;
      if (line.isLineSegments) line.material = material;
    });
  }, [lines, material]);
  useEffect(() => () => material.dispose(), [material]);
  return <primitive object={lines} />;
}

function renderModelEdgeOverlay(renderer: THREE.WebGLRenderer, overlay: THREE.Scene, camera: THREE.Camera) {
  const previousAutoClear = renderer.autoClear;
  try {
    renderer.autoClear = false;
    renderer.render(overlay, camera);
  } finally {
    renderer.autoClear = previousAutoClear;
  }
}

function createViewportOverrideMaterial(mode: ViewportDisplay): THREE.Material | null {
  if (mode === 'wireframe') return new THREE.MeshBasicMaterial({ color: '#9eaeba', wireframe: true });
  if (mode === 'shaded') return new THREE.MeshStandardMaterial({ color: '#c7c9ce', roughness: 0.95 });
  return null;
}

function ViewportAppearance({ mode, nativeSkp, edgesUrl, overlay, showEdges }: {
  mode: ViewportDisplay;
  nativeSkp: boolean;
  edgesUrl: string | null;
  overlay: THREE.Scene;
  showEdges: boolean;
}) {
  const gl = useThree(state => state.gl);
  const material = useMemo(() => createViewportOverrideMaterial(mode), [mode]);
  useEffect(() => () => { material?.dispose(); }, [material]);
  useEffect(() => () => { if (edgesUrl) useGLTF.clear(edgesUrl); }, [edgesUrl]);
  useLayoutEffect(() => {
    const previous = gl.toneMappingExposure;
    if (nativeSkp) gl.toneMappingExposure = 0.8;
    return () => { gl.toneMappingExposure = previous; };
  }, [gl, nativeSkp]);
  useFrame(({ gl, scene, camera }) => {
    const previous = scene.overrideMaterial;
    try {
      if (material) scene.overrideMaterial = material;
      gl.render(scene, camera);
      if (showEdges) renderModelEdgeOverlay(gl, overlay, camera);
    } finally {
      scene.overrideMaterial = previous;
    }
  }, 1);
  return showEdges && edgesUrl ? createPortal(
    <ModelLoadErrorBoundary key={edgesUrl} onError={message => {
      useGLTF.clear(edgesUrl);
      console.warn('模型边线载入失败', message);
    }}>
      <React.Suspense fallback={null}><ModelEdgeLines url={edgesUrl} /></React.Suspense>
    </ModelLoadErrorBoundary>, overlay,
  ) : null;
}

interface SceneProps {
  editor?: ViewportEditor;
  modelUrl: string | null;
  objects: SceneObject[];
  activeCamera: RenderCamera | null;
  selectedCamera: RenderCamera | null;
  editorView: EditorView;
  placementPoint: Vector3Tuple | null;
  orbitCenter?: Vector3Tuple | null;
  cameraRef: React.RefObject<THREE.PerspectiveCamera>;
  controlsRef: React.MutableRefObject<any>;
  motionNearOverrideRef: React.MutableRefObject<number | null>;
  fit: SceneFit | null;
  isEnabled: boolean;
  isMaterialBindingMode: boolean;
  materialPins?: VisibleLivePin[];
  onPlacePin?: (normX: number, normY: number, additive: boolean) => void;
  onMovePinLabel?: (pinId: string, labelX: number, labelY: number) => void;
  onMovePinGroupLabel?: (bindingId: string, labelX: number, labelY: number) => void;
  onMovePinTarget?: (pinId: string, targetX: number, targetY: number) => void;
  onSelectPin?: (bindingId: string) => void;
  onRenamePin?: (bindingId: string, text: string) => void;
  onMergePins?: (sourceBindingId: string, targetBindingId: string) => void;
  onSplitPinGroup?: (bindingId: string) => void;
  onDeletePin?: (bindingId: string) => void;
  onDropPinMaterial?: (bindingId: string, file: File) => void;
  selectedMaterialRegions: MaterialRegion[];
  onBounds: (fit: SceneFit) => void;
  onCameraChange: (camera: RenderCamera) => void;
  onMaterialRegionSelect: (region: MaterialRegion, additive: boolean) => void;
  onModelLoadError: (message: string) => void;
}

const Scene = ({
  editor,
  modelUrl,
  objects,
  activeCamera,
  selectedCamera,
  editorView,
  placementPoint,
  orbitCenter,
  cameraRef,
  controlsRef,
  motionNearOverrideRef,
  fit,
  isEnabled,
  isMaterialBindingMode,
  selectedMaterialRegions,
  onBounds,
  onCameraChange,
  onMaterialRegionSelect,
  onModelLoadError,
}: SceneProps) => (
  <>
    <NeutralViewportEnvironment />
    <ViewportDefaultLights />
    {modelUrl && (
      <ModelLoadErrorBoundary key={modelUrl} onError={onModelLoadError}>
        <React.Suspense fallback={null}>
          <Model editor={editor} url={modelUrl} onBounds={onBounds} onRegionSelect={isMaterialBindingMode ? onMaterialRegionSelect : () => {}} />
        </React.Suspense>
      </ModelLoadErrorBoundary>
    )}
    {objects.map((object) => <PrimitiveObject editor={editor} key={object.id} {...object} onRegionSelect={isMaterialBindingMode ? onMaterialRegionSelect : () => {}} />)}
    {!modelUrl && objects.length === 0 && (
      <mesh
        position={[0, 0, 0]}
        name="默认立方体"
        userData={{ materialRegionPath: 'primitive:default' }}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          if (!isMaterialBindingMode && !editor?.pick) return;
          event.stopPropagation();
          pickObject(event,editor);
          const region = materialRegionForMesh(event.object as THREE.Mesh, event.face?.materialIndex ?? 0);
          if (region) onMaterialRegionSelect(region, event.ctrlKey);
        }}
      >
        <boxGeometry args={[2, 2, 2]} />
        <meshStandardMaterial color="#888888" roughness={0.6} metalness={0} />
      </mesh>
    )}
    {editor && <ViewportObjects editor={editor} model={fit} objects={objects} view={editorView} />}
    {selectedMaterialRegions.length > 0 && <MaterialRegionHighlight regions={selectedMaterialRegions} />}
    {!editor?.target && !activeCamera && selectedCamera && (
      <TargetCameraHelper camera={selectedCamera} fitRadius={fit?.radius ?? 2} onCameraChange={onCameraChange} editorView={editorView} />
    )}
    {placementPoint && <mesh position={placementPoint} renderOrder={10} userData={{ captureExcluded: true }}>
      <sphereGeometry args={[THREE.MathUtils.clamp((fit?.radius ?? 2) * 0.025, 0.05, 0.28), 12, 8]} />
      <meshBasicMaterial color="#fde68a" depthTest={false} />
    </mesh>}
    {orbitCenter && <group position={orbitCenter} userData={{ captureExcluded: true }}>
      <mesh renderOrder={11}>
        <sphereGeometry args={[THREE.MathUtils.clamp((fit?.radius ?? 2) * 0.02, 0.04, 0.24), 16, 12]} />
        <meshBasicMaterial color="#ef4444" depthTest={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
        <ringGeometry args={[
          THREE.MathUtils.clamp((fit?.radius ?? 2) * 0.036, 0.07, 0.4),
          THREE.MathUtils.clamp((fit?.radius ?? 2) * 0.048, 0.095, 0.52),
          32,
        ]} />
        <meshBasicMaterial color="#ef4444" side={THREE.DoubleSide} transparent opacity={0.85} depthTest={false} />
      </mesh>
    </group>}
    <ViewportNavigation
      activeCamera={activeCamera}
      cameraRef={cameraRef}
      controlsRef={controlsRef}
      motionNearOverrideRef={motionNearOverrideRef}
      fit={fit}
      isEnabled={isEnabled && !isMaterialBindingMode}
      perspectiveView={editorView === 'perspective'}
      onCameraChange={onCameraChange}
    />
    {editorView !== 'perspective' && <OrthographicNavigation view={editorView} fit={fit} isEnabled={isEnabled} />}
  </>
);

export const ThreeViewport = memo(forwardRef<ViewportHandle, Props>(({
  editor,
  modelUrl,
  modelEdgesUrl,
  showModelEdges,
  backgroundUrl,
  objects,
  cameras,
  activeCameraId,
  selectedCameraId,
  editorView,
  displayMode,
  cameraPlacement,
  orbitCenter = null,
  isPickingOrbitCenter = false,
  onPickOrbitCenter,
  onPlaceCameraPoint,
  onCameraChange,
  isMaterialBindingMode,
  materialPins = [],
  onPlacePin,
  onMovePinLabel,
  onMovePinGroupLabel,
  onMovePinTarget,
  onSelectPin,
  onRenamePin,
  onMergePins,
  onSplitPinGroup,
  onDeletePin,
  onDropPinMaterial,
  selectedMaterialRegions,
  mirrorSurfaces,
  onMaterialRegionSelect,
  onModelLoadError,
  isGenerating = false,
  paused = false,
  onModelReady,
  annotationMode = 'none',
  annotations,
  annotationColor,
  annotationSize,
  annotationFontSize,
  onAnnotationsChange,
}, ref) => {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const edgeOverlay = useMemo(() => new THREE.Scene(), [modelEdgesUrl]);
  const includeModelEdges = Boolean(modelEdgesUrl && showModelEdges && displayMode !== 'wireframe');
  // OrbitControls orients its camera during construction. Give it the final
  // viewport camera from the first render, before restoring a saved pose.
  const [viewportCamera] = useState(() => {
    const camera = new THREE.PerspectiveCamera(focalLengthToFov(DEFAULT_CAMERA.focalLength));
    camera.position.fromArray(DEFAULT_CAMERA.position);
    return camera;
  });
  const cameraRef = useRef(viewportCamera);
  const controlsRef = useRef<any>(null);
  const motionRafRef = useRef<number | null>(null);
  const motionRestoreRef = useRef<(() => void) | null>(null);
  const motionNearOverrideRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (motionRafRef.current !== null) window.cancelAnimationFrame(motionRafRef.current);
  }, []);
  const captureRuntimeRef = useRef<CaptureRuntime | null>(null);
  const placementPress = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const activeStrokeId = useRef<string | null>(null);
  const activeTextDrag = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const activeTextTargetDrag = useRef<{ id: string } | null>(null);
  const [fit, setFit] = useState<SceneFit | null>(null);
  useEffect(() => { onModelReady?.(fit?.modelUrl ?? null); }, [fit, onModelReady]);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [modelLoadError, setModelLoadError] = useState<string | null>(null);
  const activeCamera = cameras.find((camera) => camera.id === activeCameraId) ?? null;
  const selectedCamera = cameras.find((camera) => camera.id === selectedCameraId) ?? null;
  const isAnnotationMode = annotationMode !== 'none';
  const handleCaptureRuntimeReady = useCallback((runtime: CaptureRuntime | null) => {
    captureRuntimeRef.current = runtime;
  }, []);

  useEffect(() => {
    setFit(null);
    setModelLoadError(null);
  }, [modelUrl]);

  const handleModelLoadError = useCallback((message: string) => {
    setModelLoadError(message);
    onModelLoadError?.(message);
  }, [onModelLoadError]);

  useEffect(() => {
    const resizeCanvas = () => {
      if (containerRef.current) {
        const width = containerRef.current.clientWidth;
        const height = containerRef.current.clientHeight;
        setContainerSize({ width, height });
      }
    };
    resizeCanvas();
    const observer = new ResizeObserver(resizeCanvas);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', resizeCanvas);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resizeCanvas);
    };
  }, []);

  const annotationPointFromEvent = useCallback((event: { clientX: number; clientY: number }) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    };
  }, []);

  const erasingRef = useRef(false);

  const isStrokeHit = useCallback((stroke: ViewportBrushStroke, pt: { x: number; y: number }, radius = 0.022) => {
    const pts = stroke.points;
    if (!pts.length) return false;
    if (pts.length === 1) return Math.hypot(pts[0].x - pt.x, pts[0].y - pt.y) <= radius;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if (Math.hypot(pt.x - px, pt.y - py) <= radius) return true;
    }
    return false;
  }, []);

  const handleBrushPointerDown = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    if ((annotationMode !== 'brush' && annotationMode !== 'eraser') || event.button !== 0) return;
    const point = annotationPointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (annotationMode === 'eraser') {
      erasingRef.current = true;
      const next = annotations.strokes.filter((stroke) => !isStrokeHit(stroke, point));
      if (next.length !== annotations.strokes.length) {
        onAnnotationsChange({ ...annotations, strokes: next });
      }
      return;
    }
    const stroke: ViewportBrushStroke = {
      id: crypto.randomUUID(),
      color: annotationColor,
      size: annotationSize,
      points: [point],
    };
    activeStrokeId.current = stroke.id;
    onAnnotationsChange({ ...annotations, strokes: [...annotations.strokes, stroke] });
  }, [annotationColor, annotationMode, annotationPointFromEvent, annotationSize, annotations, isStrokeHit, onAnnotationsChange]);

  const handleBrushPointerMove = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    if (annotationMode === 'eraser') {
      if (!erasingRef.current) return;
      const point = annotationPointFromEvent(event);
      if (!point) return;
      event.preventDefault();
      event.stopPropagation();
      const next = annotations.strokes.filter((stroke) => !isStrokeHit(stroke, point));
      if (next.length !== annotations.strokes.length) {
        onAnnotationsChange({ ...annotations, strokes: next });
      }
      return;
    }
    if (annotationMode !== 'brush' || !activeStrokeId.current) return;
    const point = annotationPointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    const strokeId = activeStrokeId.current;
    onAnnotationsChange({
      ...annotations,
      strokes: annotations.strokes.map((stroke) => {
        if (stroke.id !== strokeId) return stroke;
        const previous = stroke.points[stroke.points.length - 1];
        if (previous && Math.hypot(previous.x - point.x, previous.y - point.y) < 0.002) return stroke;
        return { ...stroke, points: [...stroke.points, point] };
      }),
    });
  }, [annotationMode, annotationPointFromEvent, annotations, isStrokeHit, onAnnotationsChange]);

  const handleBrushPointerUp = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    if (!activeStrokeId.current && !erasingRef.current) return;
    activeStrokeId.current = null;
    erasingRef.current = false;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  }, []);

  const handleTextLayerClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (annotationMode !== 'text' || event.target !== event.currentTarget) return;
    const point = annotationPointFromEvent(event);
    if (!point) return;
    const text: ViewportTextAnnotation = {
      id: crypto.randomUUID(),
      text: tGlobal('标注', 'Note'),
      x: Math.min(0.88, Math.max(0.02, point.x - 0.04)),
      y: Math.max(0.03, point.y - 0.09),
      targetX: point.x,
      targetY: point.y,
      color: annotationColor || '#ef4444',
      fontSize: annotationFontSize,
    };
    onAnnotationsChange({ ...annotations, texts: [...annotations.texts, text] });
  }, [annotationColor, annotationFontSize, annotationMode, annotationPointFromEvent, annotations, onAnnotationsChange]);

  const updateTextAnnotation = useCallback((id: string, patch: Partial<ViewportTextAnnotation>) => {
    onAnnotationsChange({
      ...annotations,
      texts: annotations.texts.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  }, [annotations, onAnnotationsChange]);

  const handleTextDragStart = useCallback((event: React.PointerEvent<HTMLButtonElement>, item: ViewportTextAnnotation) => {
    const point = annotationPointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    activeTextDrag.current = { id: item.id, offsetX: point.x - item.x, offsetY: point.y - item.y };
  }, [annotationPointFromEvent]);

  const handleTextDragMove = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = activeTextDrag.current;
    if (!drag) return;
    const point = annotationPointFromEvent(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    updateTextAnnotation(drag.id, {
      x: clamp01(point.x - drag.offsetX),
      y: clamp01(point.y - drag.offsetY),
    });
  }, [annotationPointFromEvent, updateTextAnnotation]);

  const handleTextDragEnd = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    if (!activeTextDrag.current) return;
    activeTextDrag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  }, []);

  const captureReferenceImage = useCallback((longEdge = REFERENCE_IMAGE_LONG_EDGE) => {
    const glCanvas = canvasRef.current;
    const runtime = captureRuntimeRef.current;
    if (!glCanvas || !runtime) throw new Error(tGlobal('渲染视口还未就绪，请稍后重试。', '3D viewport is not ready yet. Please try again in a moment.'));
    if (includeModelEdges && !edgeOverlay.children.length) {
      throw new Error(tGlobal('模型边线还未就绪。请等视口显示边线后重试，或关闭边线继续。', 'Model edges are still loading. Wait for edges to appear or disable edges to continue.'));
    }
    const displayWidth = containerRef.current?.clientWidth ?? glCanvas.clientWidth;
    const displayHeight = containerRef.current?.clientHeight ?? glCanvas.clientHeight;
    if (!displayWidth || !displayHeight) throw new Error(tGlobal('无法读取渲染视口尺寸，请稍后重试。', 'Unable to read viewport dimensions. Please try again.'));
    const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const baseSize = getOutputSize(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const scale = longEdge / Math.max(baseSize.width, baseSize.height);
    const width = Math.max(1, Math.round(baseSize.width * scale));
    const height = Math.max(1, Math.round(baseSize.height * scale));
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) throw new Error(tGlobal('无法创建构图参考画布。', 'Unable to create composition reference canvas.'));

    const { renderer, scene, camera } = runtime;
    const captureCamera = camera.clone();
    if (activeCamera && captureCamera instanceof THREE.PerspectiveCamera) applyCameraProjection(captureCamera, activeCamera);
    // Map the safety frame to the full output so the GPU renders only the crop at its final resolution.
    const cropProjection = new THREE.Matrix4().set(
      displayWidth / frameRect.width, 0, 0, (displayWidth - 2 * frameRect.x - frameRect.width) / frameRect.width,
      0, displayHeight / frameRect.height, 0, (2 * frameRect.y + frameRect.height - displayHeight) / frameRect.height,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    captureCamera.projectionMatrix.premultiply(cropProjection);
    captureCamera.projectionMatrixInverse.copy(captureCamera.projectionMatrix).invert();
    const previousSize = renderer.getSize(new THREE.Vector2());
    const previousRatio = renderer.getPixelRatio();
    const previousTarget = renderer.getRenderTarget();
    const previousOverride = scene.overrideMaterial;
    const tempOverride = createViewportOverrideMaterial(displayMode);
    let restoreVisibility = () => {};
    let unmountMirrors = () => {};
    try {
      restoreVisibility = hideCaptureExcluded(scene);
      if (displayMode === 'textured') {
        unmountMirrors = mountTemporaryMirrors(scene, captureCamera, mirrorSurfaces, width, height);
      }
      if (tempOverride) scene.overrideMaterial = tempOverride;
      // The screen framebuffer applies the same tone mapping and output color space as the viewport.
      renderer.setRenderTarget(null);
      renderer.setDrawingBufferSize(width, height, 1);
      const gl = renderer.getContext();
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
        throw new Error(tGlobal(`当前图形环境无法生成 ${width} × ${height} 的构图参考。`, `Your GPU cannot allocate a ${width} × ${height} framebuffer.`));
      }
      renderer.render(scene, captureCamera);
      if (includeModelEdges) renderModelEdgeOverlay(renderer, edgeOverlay, captureCamera);
      ctx.drawImage(glCanvas, 0, 0);
    } finally {
      try {
        unmountMirrors();
        restoreVisibility();
        renderer.setDrawingBufferSize(previousSize.x, previousSize.y, previousRatio);
        if (tempOverride) scene.overrideMaterial = tempOverride;
        renderer.render(scene, camera);
        if (includeModelEdges) renderModelEdgeOverlay(renderer, edgeOverlay, camera);
      } finally {
        scene.overrideMaterial = previousOverride;
        tempOverride?.dispose();
        renderer.setRenderTarget(previousTarget);
      }
    }
    drawAnnotationsOnCanvas(tempCanvas, annotations, displayWidth, displayHeight, frameRect);
    return tempCanvas.toDataURL('image/jpeg', 0.92);
  }, [activeCamera, annotations, displayMode, edgeOverlay, includeModelEdges, mirrorSurfaces]);

  const captureStructureImages = useCallback((options: StructureGuideOptions) => {
    const runtime = captureRuntimeRef.current;
    const camera = runtime?.camera;
    const glCanvas = canvasRef.current;
    if (!runtime || !camera || !glCanvas) throw new Error(tGlobal('结构通道渲染器尚未准备完成。', 'Structure pass renderer is not ready yet.'));
    const displayWidth = containerRef.current?.clientWidth ?? glCanvas.clientWidth;
    const displayHeight = containerRef.current?.clientHeight ?? glCanvas.clientHeight;
    const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const outputSize = getOutputSize(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const targetSize = getStructureTargetSize(displayWidth, displayHeight, frameRect, outputSize);
    const needsDepth = options.depth || options.lineart;
    const needsNormal = options.normal || options.lineart;
    const depthMaterial = needsDepth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }) : null;
    const normalMaterial = needsNormal ? new THREE.MeshNormalMaterial({ side: THREE.DoubleSide }) : null;

    runtime.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    if (activeCamera && camera instanceof THREE.PerspectiveCamera) applyCameraProjection(camera, activeCamera);
    try {
      const depth = depthMaterial
        ? processDepthCanvas(cropRenderTargetPixels(
          renderOverrideMaterial(runtime, camera, depthMaterial, targetSize.width, targetSize.height),
          targetSize.width,
          targetSize.height,
          displayWidth,
          displayHeight,
          frameRect,
          outputSize,
        ), camera)
        : null;
      const normal = normalMaterial
        ? processNormalCanvas(cropRenderTargetPixels(
          renderOverrideMaterial(runtime, camera, normalMaterial, targetSize.width, targetSize.height),
          targetSize.width,
          targetSize.height,
          displayWidth,
          displayHeight,
          frameRect,
          outputSize,
        ))
        : null;
      const colorBlockImage = options.colorBlocks
        ? cropRenderTargetPixels(
          renderMaterialColorBlocks(runtime, camera, targetSize.width, targetSize.height),
          targetSize.width,
          targetSize.height,
          displayWidth,
          displayHeight,
          frameRect,
          outputSize,
        ).toDataURL('image/png')
        : undefined;
      return {
        ...(options.depth && depth ? { depthImage: depth.dataUrl } : {}),
        ...(options.normal && normal ? { normalImage: normal.dataUrl } : {}),
        ...(options.lineart && depth && normal ? { lineartImage: createLineartImage(depth, normal, outputSize.width, outputSize.height) } : {}),
        ...(colorBlockImage ? { colorBlockImage } : {}),
      };
    } finally {
      depthMaterial?.dispose();
      normalMaterial?.dispose();
    }
  }, [activeCamera]);

  const captureMaterialMask = useCallback((regions: MaterialRegion[]) => {
    const runtime = captureRuntimeRef.current;
    const camera = runtime?.camera;
    const glCanvas = canvasRef.current;
    if (!runtime || !camera || !glCanvas) throw new Error(tGlobal('材质 Mask 渲染器尚未准备完成。', 'Material mask renderer is not ready yet.'));
    const displayWidth = containerRef.current?.clientWidth ?? glCanvas.clientWidth;
    const displayHeight = containerRef.current?.clientHeight ?? glCanvas.clientHeight;
    const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const outputSize = getOutputSize(displayWidth, displayHeight, activeCamera?.frame ?? null);
    const targetSize = getStructureTargetSize(displayWidth, displayHeight, frameRect, outputSize);

    runtime.scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    if (activeCamera && camera instanceof THREE.PerspectiveCamera) applyCameraProjection(camera, activeCamera);
    const pixels = renderMaterialMask(runtime, camera, regions, targetSize.width, targetSize.height);
    const canvas = cropRenderTargetPixels(
      pixels,
      targetSize.width,
      targetSize.height,
      displayWidth,
      displayHeight,
      frameRect,
      outputSize,
    );
    return canvas.toDataURL('image/png');
  }, [activeCamera]);

  useImperativeHandle(ref, () => ({
    expandMaterialSelection: (regions) => {
      if (fit?.modelUrl !== modelUrl || !fit) return regions;
      const groups = new Set<MaterialRegion[]>();
      for (const region of regions) {
        const group = fit.materialGroups.get(regionKey(region));
        if (group) groups.add(group);
      }
      return dedupeMaterialRegions([...regions, ...Array.from(groups).flat()]);
    },
    captureRenderInputs: (options, referenceLongEdge) => {
      const referenceImage = captureReferenceImage(referenceLongEdge);
      return { referenceImage, ...captureStructureImages(options) };
    },
    getCameraState: () => {
      const camera = cameraRef.current;
      return camera ? readCameraState(camera, activeCamera ?? DEFAULT_CAMERA) : DEFAULT_CAMERA;
    },
    getMotionAnchor: () => {
      const camera = cameraRef.current;
      if (!camera) return null;
      const state = readCameraState(camera, activeCamera ?? DEFAULT_CAMERA);
      const controls = controlsRef.current;
      let target: Vector3Tuple;
      if (activeCamera) {
        target = [...activeCamera.target];
      } else if (controls) {
        target = [controls.target.x, controls.target.y, controls.target.z];
      } else {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const dist = Math.max(2, (fit?.radius ?? 5) * 0.6);
        target = [
          camera.position.x + fwd.x * dist,
          camera.position.y + fwd.y * dist,
          camera.position.z + fwd.z * dist,
        ];
      }
      return { state, target, sceneRadius: fit?.radius ?? 5 };
    },
    previewCameraMotion: (config, onProgress, onDone) => {
      const camera = cameraRef.current;
      if (!camera) { onDone?.(); return; }
      if (motionRafRef.current !== null) {
        window.cancelAnimationFrame(motionRafRef.current);
        motionRafRef.current = null;
      }
      motionRestoreRef.current?.();
      motionRestoreRef.current = null;

      const controls = controlsRef.current;
      const prevControlsEnabled = controls ? controls.enabled : true;
      if (controls) controls.enabled = false;
      const baseState = readCameraState(camera, activeCamera ?? DEFAULT_CAMERA);
      const basePos = camera.position.clone();
      const baseQuat = camera.quaternion.clone();
      const baseNear = camera.near;
      const anchorClipPlane = baseNear > 0.1;
      const baseCtrlTarget = controls ? controls.target.clone() : null;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQuat);
      const fallbackDist = Math.max(2, (fit?.radius ?? 5) * 0.6);
      const baseTarget: Vector3Tuple = activeCamera?.target ?? (baseCtrlTarget
        ? [baseCtrlTarget.x, baseCtrlTarget.y, baseCtrlTarget.z]
        : [basePos.x + fwd.x * fallbackDist, basePos.y + fwd.y * fallbackDist, basePos.z + fwd.z * fallbackDist]);
      const sceneRadius = fit?.radius ?? 5;

      motionRestoreRef.current = () => {
        motionNearOverrideRef.current = null;
        camera.position.copy(basePos);
        camera.quaternion.copy(baseQuat);
        if (anchorClipPlane) {
          camera.near = baseNear;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        if (controls) {
          if (baseCtrlTarget) controls.target.copy(baseCtrlTarget);
          controls.enabled = prevControlsEnabled;
        }
      };

      const durationMs = (config.durationSec ?? 5) * 1000;
      const holdMs = 350;
      const startTime = performance.now();
      const tempFwd = new THREE.Vector3();
      const tempDelta = new THREE.Vector3();

      const tick = (now: number) => {
        const elapsed = now - startTime;
        if (elapsed <= durationMs) {
          const rawT = Math.min(1, elapsed / durationMs);
          const eased = easeInOutCubic(rawT);
          const pose = sampleCameraMotionPose(baseState, baseTarget, sceneRadius, config, eased);
          camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
          camera.quaternion.set(pose.quaternion[0], pose.quaternion[1], pose.quaternion[2], pose.quaternion[3]);
          if (anchorClipPlane) {
            tempFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
            tempDelta.copy(camera.position).sub(basePos);
            const forwardTravel = tempDelta.dot(tempFwd);
            const nextNear = THREE.MathUtils.clamp(baseNear - forwardTravel, 0.05, Math.max(0.1, camera.far - 0.1));
            motionNearOverrideRef.current = nextNear;
            camera.near = nextNear;
            camera.updateProjectionMatrix();
          }
          camera.updateMatrixWorld();
          onProgress?.(rawT);
          motionRafRef.current = window.requestAnimationFrame(tick);
        } else if (elapsed <= durationMs + holdMs) {
          onProgress?.(1);
          motionRafRef.current = window.requestAnimationFrame(tick);
        } else {
          motionRafRef.current = null;
          motionRestoreRef.current?.();
          motionRestoreRef.current = null;
          onProgress?.(0);
          onDone?.();
        }
      };
      motionRafRef.current = window.requestAnimationFrame(tick);
    },
    stopCameraMotion: () => {
      if (motionRafRef.current !== null) {
        window.cancelAnimationFrame(motionRafRef.current);
        motionRafRef.current = null;
      }
      motionRestoreRef.current?.();
      motionRestoreRef.current = null;
    },
    recordCameraMotionVideo: async (config, options, onProgress) => {
      const camera = cameraRef.current;
      const runtime = captureRuntimeRef.current;
      if (!camera || !runtime) {
        throw new Error(tGlobal('3D 视口尚未就绪，无法录制运镜视频。', '3D viewport is not ready to record camera motion video.'));
      }
      if (motionRafRef.current !== null) {
        window.cancelAnimationFrame(motionRafRef.current);
        motionRafRef.current = null;
      }
      motionRestoreRef.current?.();
      motionRestoreRef.current = null;

      const srcDom = runtime.renderer.domElement;
      const srcW = Math.max(320, srcDom.width || 1280);
      const srcH = Math.max(240, srcDom.height || 720);
      const displayW = Math.max(1, containerRef.current?.clientWidth || srcDom.clientWidth || srcW);
      const displayH = Math.max(1, containerRef.current?.clientHeight || srcDom.clientHeight || srcH);
      const frameRect = getFrameRect(displayW, displayH, activeCamera?.frame ?? null);
      const cropX = Math.max(0, Math.round((frameRect.x / displayW) * srcW));
      const cropY = Math.max(0, Math.round((frameRect.y / displayH) * srcH));
      const cropW = Math.max(16, Math.min(srcW - cropX, Math.round((frameRect.width / displayW) * srcW)));
      const cropH = Math.max(16, Math.min(srcH - cropY, Math.round((frameRect.height / displayH) * srcH)));
      const aspectRatio = cropW / cropH;
      const longEdge = 1280;
      const scale = Math.min(1, longEdge / Math.max(cropW, cropH));
      const outW = Math.max(160, Math.round((cropW * scale) / 2) * 2);
      const outH = Math.max(160, Math.round((cropH * scale) / 2) * 2);

      const offCanvas = document.createElement('canvas');
      offCanvas.width = outW;
      offCanvas.height = outH;
      const offCtx = offCanvas.getContext('2d');
      if (!offCtx) {
        throw new Error(tGlobal('无法创建离屏录制画布。', 'Unable to create recording canvas.'));
      }

      const controls = controlsRef.current;
      const prevControlsEnabled = controls ? controls.enabled : true;
      if (controls) controls.enabled = false;
      const baseState = readCameraState(camera, activeCamera ?? DEFAULT_CAMERA);
      const basePos = camera.position.clone();
      const baseQuat = camera.quaternion.clone();
      const baseNear = camera.near;
      const anchorClipPlane = baseNear > 0.1;
      const baseCtrlTarget = controls ? controls.target.clone() : null;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQuat);
      const fallbackDist = Math.max(2, (fit?.radius ?? 5) * 0.6);
      const baseTarget: Vector3Tuple = activeCamera?.target ?? (baseCtrlTarget
        ? [baseCtrlTarget.x, baseCtrlTarget.y, baseCtrlTarget.z]
        : [basePos.x + fwd.x * fallbackDist, basePos.y + fwd.y * fallbackDist, basePos.z + fwd.z * fallbackDist]);
      const sceneRadius = fit?.radius ?? 5;

      // Temporarily hide captureExcluded helpers and apply clay/depth override if requested
      const hiddenHelpers: THREE.Object3D[] = [];
      runtime.scene.traverse((obj) => {
        if (obj.userData?.captureExcluded && obj.visible) {
          obj.visible = false;
          hiddenHelpers.push(obj);
        }
      });
      const origOverride = runtime.scene.overrideMaterial;
      const origBg = runtime.scene.background;
      let tempMat: THREE.Material | null = null;
      if (options.style === 'clay') {
        tempMat = new THREE.MeshStandardMaterial({
          color: 0xe6e4df,
          roughness: 0.88,
          metalness: 0.04,
          side: THREE.DoubleSide,
        });
        runtime.scene.overrideMaterial = tempMat;
      } else if (options.style === 'depth') {
        tempMat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
        runtime.scene.overrideMaterial = tempMat;
        runtime.scene.background = new THREE.Color(0x000000);
      }

      const cleanup = () => {
        motionNearOverrideRef.current = null;
        if (motionRafRef.current !== null) {
          window.cancelAnimationFrame(motionRafRef.current);
          motionRafRef.current = null;
        }
        runtime.scene.overrideMaterial = origOverride;
        runtime.scene.background = origBg;
        tempMat?.dispose();
        for (const obj of hiddenHelpers) obj.visible = true;
        camera.position.copy(basePos);
        camera.quaternion.copy(baseQuat);
        if (anchorClipPlane) {
          camera.near = baseNear;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        if (controls) {
          if (baseCtrlTarget) controls.target.copy(baseCtrlTarget);
          controls.enabled = prevControlsEnabled;
        }
        runtime.renderer.render(runtime.scene, runtime.camera);
      };

      const tempFwd = new THREE.Vector3();
      const tempDelta = new THREE.Vector3();
      const draw = (rawT: number) => {
        if (captureRuntimeRef.current !== runtime) throw new Error(tGlobal('视口已关闭。', 'Viewport was closed.'));
        const eased = easeInOutCubic(rawT);
        const pose = sampleCameraMotionPose(baseState, baseTarget, sceneRadius, config, eased);
        camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
        camera.quaternion.set(pose.quaternion[0], pose.quaternion[1], pose.quaternion[2], pose.quaternion[3]);
        if (anchorClipPlane) {
          tempFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
          tempDelta.copy(camera.position).sub(basePos);
          const forwardTravel = tempDelta.dot(tempFwd);
          const nextNear = THREE.MathUtils.clamp(baseNear - forwardTravel, 0.05, Math.max(0.1, camera.far - 0.1));
          motionNearOverrideRef.current = nextNear;
          camera.near = nextNear;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        runtime.renderer.render(runtime.scene, runtime.camera);
        offCtx.clearRect(0, 0, outW, outH);
        offCtx.drawImage(srcDom, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
        onProgress?.(rawT);

      };
      try {
        const blob = await encodeMotionGuide(offCanvas, options.durationSec, draw);
        return { blob, aspectRatio };
      } finally {
        cleanup();
      }
    },
    captureMaterialMask,
    resetCamera: () => {
      if (!cameraRef.current) return;
      if (activeCamera) {
        applyCameraState(cameraRef.current, activeCamera);
        return;
      }
      const controls = controlsRef.current;
      const center = new THREE.Vector3().fromArray(fit?.center ?? [0, 0, 0]);
      const radius = fit?.radius ?? 2;
      cameraRef.current.position.copy(center).add(new THREE.Vector3(radius * 2.5, radius * 2.5, radius * 2.5));
      if (controls) {
        controls.target.copy(center);
        controls.update();
      }
    },
    getSceneInspector: () => {
      const uniqueGroups = fit ? Array.from(new Set(fit.materialGroups.values())) : [];
      const surfaces = uniqueGroups
        .filter((g) => g.length > 0)
        .slice(0, 120)
        .map((regions, idx) => {
          const sample = regions[0];
          const label = sample?.label || sample?.meshPath || `Surface ${idx + 1}`;
          return {
            index: idx + 1,
            label,
            regionCount: regions.length,
            regions: dedupeMaterialRegions(regions),
          };
        });
      return {
        hasModel: Boolean(fit),
        center: fit?.center ?? [0, 0, 0],
        radius: fit?.radius ?? 5,
        surfaces,
      };
    },
    setLiveCameraPose: (position, target) => {
      const camera = cameraRef.current;
      if (!camera) return;
      camera.position.set(position[0], position[1], position[2]);
      camera.lookAt(target[0], target[1], target[2]);
      camera.updateMatrixWorld();
      const controls = controlsRef.current;
      if (controls) {
        controls.target.set(target[0], target[1], target[2]);
        controls.update();
      }
      const runtime = captureRuntimeRef.current;
      if (runtime) runtime.renderer.render(runtime.scene, runtime.camera);
    },
    frameToViewportPoint: (x, y) => {
      const glCanvas = canvasRef.current;
      const displayWidth = Math.max(1, containerRef.current?.clientWidth || glCanvas?.clientWidth || 1);
      const displayHeight = Math.max(1, containerRef.current?.clientHeight || glCanvas?.clientHeight || 1);
      const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
      return {
        x: clamp01((frameRect.x + clamp01(x) * frameRect.width) / displayWidth),
        y: clamp01((frameRect.y + clamp01(y) * frameRect.height) / displayHeight),
      };
    },
    pickRegionsAtNormalizedPoints: (points) => {
      const runtime = captureRuntimeRef.current;
      const glCanvas = canvasRef.current;
      if (!runtime || !glCanvas || !points.length) {
        return points.map(() => ({ regions: [], hitLabel: null }));
      }
      const displayWidth = Math.max(1, containerRef.current?.clientWidth || glCanvas.clientWidth || 1);
      const displayHeight = Math.max(1, containerRef.current?.clientHeight || glCanvas.clientHeight || 1);
      const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
      const aspect = Math.max(0.1, frameRect.width / Math.max(1, frameRect.height));
      const pickLongEdge = 512;
      const pickW = aspect >= 1 ? pickLongEdge : Math.max(16, Math.round(pickLongEdge * aspect));
      const pickH = aspect >= 1 ? Math.max(16, Math.round(pickLongEdge / aspect)) : pickLongEdge;

      const captureCamera = runtime.camera.clone();
      runtime.scene.updateMatrixWorld(true);
      captureCamera.updateMatrixWorld(true);
      if (activeCamera && captureCamera instanceof THREE.PerspectiveCamera) {
        applyCameraProjection(captureCamera, activeCamera);
      }
      const cropProjection = new THREE.Matrix4().set(
        displayWidth / frameRect.width, 0, 0, (displayWidth - 2 * frameRect.x - frameRect.width) / frameRect.width,
        0, displayHeight / frameRect.height, 0, (2 * frameRect.y + frameRect.height - displayHeight) / frameRect.height,
        0, 0, 1, 0,
        0, 0, 0, 1,
      );
      captureCamera.projectionMatrix.premultiply(cropProjection);
      captureCamera.projectionMatrixInverse.copy(captureCamera.projectionMatrix).invert();

      const { pixels, idToRegion } = renderMaterialIdBuffer(runtime, captureCamera, pickW, pickH);
      const sampleIdAt = (cx: number, cy: number, radius: number) => {
        const votes = new Map<number, number>();
        for (let dy = -radius; dy <= radius; dy += 1) {
          const py = cy + dy;
          if (py < 0 || py >= pickH) continue;
          for (let dx = -radius; dx <= radius; dx += 1) {
            const px = cx + dx;
            if (px < 0 || px >= pickW) continue;
            const offset = (py * pickW + px) * 4;
            const id = (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2];
            if (id <= 0 || id >= idToRegion.length || !idToRegion[id]) continue;
            const weight = dx === 0 && dy === 0 ? 3 : 1;
            votes.set(id, (votes.get(id) ?? 0) + weight);
          }
        }
        let bestId = 0;
        let bestScore = 0;
        for (const [id, score] of votes.entries()) {
          if (score > bestScore) {
            bestScore = score;
            bestId = id;
          }
        }
        return bestId;
      };

      return points.map((pt) => {
        const px = Math.min(pickW - 1, Math.max(0, Math.round(clamp01(pt.x) * (pickW - 1))));
        // WebGL readRenderTargetPixels origin is bottom-left while normalized y=0 is top.
        const py = Math.min(pickH - 1, Math.max(0, Math.round((1 - clamp01(pt.y)) * (pickH - 1))));
        const id = sampleIdAt(px, py, 1) || sampleIdAt(px, py, 3);
        const region = id > 0 ? idToRegion[id] : null;
        if (!region) return { regions: [], hitLabel: null };
        const group = fit?.modelUrl === modelUrl ? fit.materialGroups.get(regionKey(region)) : undefined;
        return {
          regions: dedupeMaterialRegions(group ? [region, ...group] : [region]),
          hitLabel: region.label || region.meshPath || null,
        };
      });
    },
    pickRegionsAtNormalizedPoint: (x, y) => {
      const runtime = captureRuntimeRef.current;
      const glCanvas = canvasRef.current;
      if (!runtime || !glCanvas) return [];
      const displayWidth = Math.max(1, containerRef.current?.clientWidth || glCanvas.clientWidth || 1);
      const displayHeight = Math.max(1, containerRef.current?.clientHeight || glCanvas.clientHeight || 1);
      const frameRect = getFrameRect(displayWidth, displayHeight, activeCamera?.frame ?? null);
      const aspect = Math.max(0.1, frameRect.width / Math.max(1, frameRect.height));
      const pickLongEdge = 512;
      const pickW = aspect >= 1 ? pickLongEdge : Math.max(16, Math.round(pickLongEdge * aspect));
      const pickH = aspect >= 1 ? Math.max(16, Math.round(pickLongEdge / aspect)) : pickLongEdge;
      const captureCamera = runtime.camera.clone();
      runtime.scene.updateMatrixWorld(true);
      captureCamera.updateMatrixWorld(true);
      if (activeCamera && captureCamera instanceof THREE.PerspectiveCamera) {
        applyCameraProjection(captureCamera, activeCamera);
      }
      const cropProjection = new THREE.Matrix4().set(
        displayWidth / frameRect.width, 0, 0, (displayWidth - 2 * frameRect.x - frameRect.width) / frameRect.width,
        0, displayHeight / frameRect.height, 0, (2 * frameRect.y + frameRect.height - displayHeight) / frameRect.height,
        0, 0, 1, 0,
        0, 0, 0, 1,
      );
      captureCamera.projectionMatrix.premultiply(cropProjection);
      captureCamera.projectionMatrixInverse.copy(captureCamera.projectionMatrix).invert();
      const { pixels, idToRegion } = renderMaterialIdBuffer(runtime, captureCamera, pickW, pickH);
      const px = Math.min(pickW - 1, Math.max(0, Math.round(clamp01(x) * (pickW - 1))));
      const py = Math.min(pickH - 1, Math.max(0, Math.round((1 - clamp01(y)) * (pickH - 1))));
      const offset = (py * pickW + px) * 4;
      const id = (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2];
      const region = id > 0 && id < idToRegion.length ? idToRegion[id] : null;
      if (!region) return [];
      const group = fit?.modelUrl === modelUrl ? fit.materialGroups.get(regionKey(region)) : undefined;
      return dedupeMaterialRegions(group ? [region, ...group] : [region]);
    },
  }), [activeCamera, captureMaterialMask, captureReferenceImage, captureStructureImages, fit, modelUrl]);

  return (
    <div ref={containerRef} className={`three-viewport-host relative h-full w-full overflow-hidden ${editor?.moving ? 'cursor-move' : cameraPlacement || isPickingOrbitCenter ? 'cursor-crosshair' : ''}`}
      onPointerDownCapture={event => {
        if ((cameraPlacement || isPickingOrbitCenter) && event.button === 0 && event.target === canvasRef.current) {
          placementPress.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        }
      }}
      onPointerUpCapture={event => {
        if (event.target !== canvasRef.current || event.button !== 0) return;
        if (isPickingOrbitCenter && onPickOrbitCenter) {
          const press = placementPress.current;
          placementPress.current = null;
          const runtime = captureRuntimeRef.current;
          if (!runtime || press?.pointerId !== event.pointerId
            || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) return;
          event.stopPropagation();
          const rect = canvasRef.current.getBoundingClientRect();
          const ndc = new THREE.Vector2(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1,
          );
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(ndc, runtime.camera);
          const meshes: THREE.Object3D[] = [];
          runtime.scene.traverseVisible((obj) => {
            if ((obj as THREE.Mesh).isMesh && obj.visible && !obj.userData?.captureExcluded) {
              let excluded = false;
              let parent = obj.parent;
              while (parent) {
                if (parent.userData?.captureExcluded) { excluded = true; break; }
                parent = parent.parent;
              }
              if (!excluded) meshes.push(obj);
            }
          });
          const hits = raycaster.intersectObjects(meshes, false);
          if (hits.length > 0) {
            const p = hits[0].point;
            onPickOrbitCenter([p.x, p.y, p.z]);
          }
          return;
        }
        if (!cameraPlacement || editorView !== 'top') return;
        event.stopPropagation();
        const press = placementPress.current;
        placementPress.current = null;
        const camera = captureRuntimeRef.current?.camera;
        if (press?.pointerId !== event.pointerId || !(camera instanceof THREE.OrthographicCamera)
          || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const point = new THREE.Vector3((event.clientX - rect.left) / rect.width * 2 - 1,
          1 - (event.clientY - rect.top) / rect.height * 2, 0).unproject(camera);
        onPlaceCameraPoint([point.x, 0, point.z]);
      }}
      onPointerCancelCapture={() => { placementPress.current = null; }}>
      {modelUrl?.endsWith('/scene.gltf') && fit?.modelUrl !== modelUrl && !modelLoadError &&
        <div role="status" className="pointer-events-none absolute inset-x-0 top-12 z-30 text-center text-xs"><span className="rounded bg-black/70 px-3 py-2 text-white">{t('正在载入模型和贴图…', 'Loading 3D model & textures…')}</span></div>}
      {backgroundUrl && (
        <div className="absolute inset-0 z-0 bg-cover bg-center transition-opacity duration-700" style={{ backgroundImage: `url(${backgroundUrl})` }} />
      )}
      <div className="absolute inset-0 z-10">
        <Canvas onPointerMissed={(event)=>{if (event.button===0 && !event.ctrlKey && !event.metaKey && editor?.target && !editor.moving) editor.cancel();}} ref={canvasRef} frameloop={paused ? 'never' : 'always'} dpr={[1, 1.5]} camera={viewportCamera} events={viewportPointerEvents} gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }}>
          <CaptureRuntimeBridge onReady={handleCaptureRuntimeReady} />
          <ViewportAppearance mode={displayMode} nativeSkp={Boolean(modelUrl?.endsWith('/scene.gltf'))}
            edgesUrl={modelEdgesUrl} overlay={edgeOverlay} showEdges={includeModelEdges} />
          <Scene
            editor={editor}
            modelUrl={modelUrl}
            objects={objects}
            activeCamera={activeCamera}
            selectedCamera={selectedCamera}
            editorView={editorView}
            placementPoint={cameraPlacement?.position ?? null}
            orbitCenter={orbitCenter}
            cameraRef={cameraRef}
            controlsRef={controlsRef}
            motionNearOverrideRef={motionNearOverrideRef}
            fit={fit}
            isEnabled={!isGenerating && !isAnnotationMode && !isMaterialBindingMode && !editor?.moving}
            isMaterialBindingMode={false}
            selectedMaterialRegions={selectedMaterialRegions}
            onBounds={setFit}
            onCameraChange={onCameraChange}
            onMaterialRegionSelect={onMaterialRegionSelect}
            onModelLoadError={handleModelLoadError}
          />
        </Canvas>
      </div>
      <svg
        className={`absolute inset-0 z-20 h-full w-full ${annotationMode === 'brush' || annotationMode === 'eraser' ? 'cursor-crosshair' : 'pointer-events-none'}`}
        width={containerSize.width}
        height={containerSize.height}
        onPointerDown={handleBrushPointerDown}
        onPointerMove={handleBrushPointerMove}
        onPointerUp={handleBrushPointerUp}
        onPointerCancel={handleBrushPointerUp}
      >
        {annotations.strokes.map((stroke) => {
          const points = stroke.points
            .map((point) => `${point.x * containerSize.width},${point.y * containerSize.height}`)
            .join(' ');
          const first = stroke.points[0];
          return stroke.points.length <= 1 && first ? (
            <circle
              key={stroke.id}
              cx={first.x * containerSize.width}
              cy={first.y * containerSize.height}
              r={Math.max(1, stroke.size / 2)}
              fill={stroke.color}
            />
          ) : (
            <polyline
              key={stroke.id}
              points={points}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.size}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
        {annotations.texts.map((item) => {
          if (typeof item.targetX !== 'number' || typeof item.targetY !== 'number') return null;
          const sx = (item.x + 0.04) * containerSize.width;
          const sy = (item.y + 0.02) * containerSize.height;
          const tx = item.targetX * containerSize.width;
          const ty = item.targetY * containerSize.height;
          const dist = Math.hypot(tx - sx, ty - sy);
          if (dist < 24) return null;
          const c1x = sx + (tx < sx ? -Math.min(40, Math.abs(tx - sx) * 0.4) : Math.min(40, Math.abs(tx - sx) * 0.4));
          const c1y = sy;
          const c2x = (sx + tx) / 2;
          const c2y = ty;
          const angle = Math.atan2(ty - c2y, tx - c2x);
          const triSize = 9;
          const p1x = tx - triSize * Math.cos(angle - Math.PI / 6);
          const p1y = ty - triSize * Math.sin(angle - Math.PI / 6);
          const p2x = tx - triSize * Math.cos(angle + Math.PI / 6);
          const p2y = ty - triSize * Math.sin(angle + Math.PI / 6);
          const col = item.color || '#ef4444';
          return (
            <g key={`leader-${item.id}`}>
              <path
                d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`}
                fill="none"
                stroke={col}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              <polygon points={`${tx},${ty} ${p1x},${p1y} ${p2x},${p2y}`} fill={col} />
            </g>
          );
        })}
      </svg>
      {containerSize.width > 0 && containerSize.height > 0 && (() => {
        const pinStageRect = getFrameRect(containerSize.width, containerSize.height, activeCamera?.frame ?? null);
        return (
          <ViewportPinOverlay
            isMaterialBindingMode={isMaterialBindingMode}
            interactiveBackdrop={isMaterialBindingMode && annotationMode === 'none'}
            materialPins={materialPins}
            style={{
              left: pinStageRect.x,
              top: pinStageRect.y,
              width: pinStageRect.width,
              height: pinStageRect.height,
            }}
            onPlacePin={onPlacePin}
            onMovePinLabel={(pinId, lx, ly) => onMovePinLabel?.(pinId, lx, ly)}
            onMovePinGroupLabel={onMovePinGroupLabel}
            onMovePinTarget={(pinId, tx, ty) => onMovePinTarget?.(pinId, tx, ty)}
            onSelectPin={onSelectPin}
            onRenamePin={onRenamePin}
            onMergePins={onMergePins}
            onSplitPinGroup={onSplitPinGroup}
            onDeletePin={onDeletePin}
            onDropPinMaterial={onDropPinMaterial}
          />
        );
      })()}
      <div
        className={`absolute inset-0 z-30 ${annotationMode === 'text' ? 'cursor-text' : 'pointer-events-none'}`}
        onClick={annotationMode === 'text' ? handleTextLayerClick : undefined}
      >
        {(annotationMode === 'text' || isMaterialBindingMode) && annotations.texts.map((item) => {
          if (typeof item.targetX !== 'number' || typeof item.targetY !== 'number') return null;
          const col = item.color || '#ef4444';
          return (
            <button
              key={`text-target-${item.id}`}
              type="button"
              title={t('拖动箭头尖端以微调指向位置', 'Drag arrowhead tip to fine-tune aim')}
              className="pointer-events-auto absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow transition hover:scale-125"
              style={{
                left: `${item.targetX * 100}%`,
                top: `${item.targetY * 100}%`,
                width: 11,
                height: 11,
                backgroundColor: col,
                cursor: 'move',
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                activeTextTargetDrag.current = { id: item.id };
              }}
              onPointerMove={(e) => {
                const drag = activeTextTargetDrag.current;
                if (!drag || drag.id !== item.id) return;
                const pt = annotationPointFromEvent(e);
                if (!pt) return;
                updateTextAnnotation(item.id, {
                  targetX: clamp01(pt.x),
                  targetY: clamp01(pt.y),
                });
              }}
              onPointerUp={() => { activeTextTargetDrag.current = null; }}
              onPointerCancel={() => { activeTextTargetDrag.current = null; }}
            />
          );
        })}
        {annotations.texts.map((item) => {
          const col = item.color || '#ef4444';
          const canEditText = annotationMode === 'text' || isMaterialBindingMode;
          const hasRemoteTarget = typeof item.targetX === 'number' && typeof item.targetY === 'number'
            && Math.hypot((item.targetX - (item.x + 0.04)) * containerSize.width, (item.targetY - (item.y + 0.02)) * containerSize.height) >= 24;
          return (
            <div
              key={item.id}
              className="group absolute flex flex-col items-center"
              style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, pointerEvents: canEditText ? 'auto' : 'none' }}
              onClick={(event) => event.stopPropagation()}
            >
              <div
                className="relative flex items-center gap-1 rounded-md border border-white/35 px-2.5 py-1 shadow-lg backdrop-blur-[2px]"
                style={{ backgroundColor: `color-mix(in srgb, ${col} 68%, transparent)` }}
              >
                {canEditText && (
                  <button
                    type="button"
                    className="grid h-4 w-4 shrink-0 cursor-move place-items-center rounded bg-black/20 text-[10px] text-white/90 hover:bg-black/40"
                    title={t('拖动标签位置（虚线引线自动跟随）', 'Drag label position (dashed leader follows)')}
                    onPointerDown={(event) => handleTextDragStart(event, item)}
                    onPointerMove={handleTextDragMove}
                    onPointerUp={handleTextDragEnd}
                    onPointerCancel={handleTextDragEnd}
                  >
                    +
                  </button>
                )}
                <textarea
                  value={item.text}
                  readOnly={!canEditText}
                  onChange={(event) => updateTextAnnotation(item.id, { text: event.target.value })}
                  className="min-h-[1.3em] min-w-[4.5em] resize-none bg-transparent font-semibold leading-snug text-white outline-none placeholder:text-white/70"
                  style={{ fontSize: item.fontSize, width: `${Math.max(5, Math.max(...item.text.split('\n').map(l => l.length)) + 2)}em` }}
                  rows={Math.max(1, item.text.split('\n').length)}
                  onPointerDown={(event) => event.stopPropagation()}
                />
                {canEditText && (
                  <button
                    type="button"
                    className="absolute -right-2 -top-2 grid h-4 w-4 place-items-center rounded-full bg-zinc-900/90 text-[10px] text-white shadow hover:bg-red-500"
                    title={t('删除标注', 'Delete Callout')}
                    onClick={() => onAnnotationsChange({ ...annotations, texts: annotations.texts.filter((text) => text.id !== item.id) })}
                  >
                    ×
                  </button>
                )}
              </div>
              {!hasRemoteTarget && (
                <div
                  className="h-0 w-0"
                  style={{
                    borderLeft: '6px solid transparent',
                    borderRight: '6px solid transparent',
                    borderTop: `7px solid ${col}`,
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      {modelLoadError && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[32] w-[min(520px,calc(100%-32px))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-red-400/30 bg-zinc-950/90 p-3 text-xs leading-relaxed text-red-200 shadow-2xl backdrop-blur-md">
          <div className="font-semibold text-red-100">{t('模型加载失败', 'Failed to Load 3D Model')}</div>
          <div className="mt-1 break-words text-red-200/80">{modelLoadError}</div>
        </div>
      )}
      {activeCamera && (() => {
        const frameRect = getFrameRect(containerSize.width, containerSize.height, activeCamera.frame);
        const right = Math.max(containerSize.width - frameRect.x - frameRect.width, 0);
        const bottom = Math.max(containerSize.height - frameRect.y - frameRect.height, 0);
        return (
          <div className="pointer-events-none absolute inset-0 z-[21]">
            <div className="absolute left-0 top-0 bg-black/55" style={{ width: frameRect.x, height: '100%' }} />
            <div className="absolute right-0 top-0 bg-black/55" style={{ width: right, height: '100%' }} />
            <div className="absolute bg-black/55" style={{ left: frameRect.x, right, top: 0, height: frameRect.y }} />
            <div className="absolute bg-black/55" style={{ left: frameRect.x, right, bottom: 0, height: bottom }} />
            <div className="absolute border border-emerald-200/70" style={{ left: frameRect.x, top: frameRect.y, width: frameRect.width, height: frameRect.height }} />
          </div>
        );
      })()}
    </div>
  );
}));
