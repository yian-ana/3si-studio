import * as THREE from 'three';
import type { CameraState, Vector3Tuple } from '../types';
import { isEnLocale } from './i18n';

export type CameraMotionPresetId =
  | 'dolly_in'
  | 'dolly_out'
  | 'truck'
  | 'orbit'
  | 'crane_up'
  | 'pan';

export type CameraMotionIntensity = 'light' | 'medium' | 'strong' | number;
export type CameraMotionDirection = 'left' | 'right';
export type CameraMotionOrbitAngle = 30 | 60 | 90 | 180 | 360;
export type CameraMotionOrbitElevation = 'level' | 'rise' | 'descend';
export type CameraMotionKeyframeCount = 2 | 3 | 4 | 6;

export interface CameraMotionPreset {
  id: CameraMotionPresetId;
  label: string;
  enLabel: string;
  summary: string;
  enSummary: string;
  supportsDirection?: boolean;
  videoPrompt: (config: CameraMotionConfig) => string;
}

export function recommendedKeyframesForOrbitAngle(angle: CameraMotionOrbitAngle): CameraMotionKeyframeCount {
  if (angle <= 60) return 2;
  if (angle === 90) return 3;
  if (angle === 180) return 4;
  return 6;
}

export const CAMERA_MOTION_PRESETS: ReadonlyArray<CameraMotionPreset> = [
  {
    id: 'dolly_in',
    label: '缓推',
    enLabel: 'Dolly In',
    summary: '沿视线平稳向前推进，突出空间纵深与主体细节',
    enSummary: 'Smooth forward slider push along view axis, highlighting spatial depth and focal details',
    videoPrompt: () => isEnLocale()
      ? 'Cinematic slider camera smoothly dollying forward, keeping architectural geometry, furniture placement, and lighting rock-steady with natural optical depth of field.'
      : '电影级滑轨镜头平稳缓慢向前推进，保持空间结构、家具位置与光影严格稳定连续，自然光学景深过渡。',
  },
  {
    id: 'dolly_out',
    label: '缓拉',
    enLabel: 'Dolly Out',
    summary: '沿视线平稳向后拉远，从局部展开至空间全景',
    enSummary: 'Smooth backward slider pull revealing the full architectural volume from a focal detail',
    videoPrompt: () => isEnLocale()
      ? 'Cinematic slider camera smoothly dollying backward to reveal the complete room panorama, keeping architectural geometry, materials, and lighting strictly consistent.'
      : '电影级滑轨镜头平稳缓慢向后拉远展现完整空间全景，保持空间结构、材质与光影严格稳定连续。',
  },
  {
    id: 'truck',
    label: '横移',
    enLabel: 'Truck',
    summary: '水平滑轨平移，前景与背景产生高级视差层次',
    enSummary: 'Horizontal lateral slider tracking for rich foreground-to-background architectural parallax',
    supportsDirection: true,
    videoPrompt: (cfg) => isEnLocale()
      ? `Cinematic lateral slider camera smoothly trucking ${cfg.direction === 'left' ? 'left' : 'right'} with natural foreground/background parallax and rock-steady architectural structure.`
      : `电影级水平滑轨镜头平稳向${cfg.direction === 'left' ? '左' : '右'}匀速横移，前景与背景形成自然视差层次，空间结构与家具严格稳定不变。`,
  },
  {
    id: 'orbit',
    label: '环绕',
    enLabel: 'Orbit',
    summary: '精准锁定主体中心做弧线/整圈环绕，支持螺旋升降',
    enSummary: 'Arc or 360° orbit locked around a 3D focal point, with optional spiral elevation',
    supportsDirection: true,
    videoPrompt: (cfg) => {
      const deg = cfg.orbitAngle ?? 60;
      if (isEnLocale()) {
        const dirEn = cfg.direction === 'left' ? 'left' : 'right';
        const elevEn = cfg.orbitElevation === 'rise' ? ' while gently rising' : cfg.orbitElevation === 'descend' ? ' while gently descending' : '';
        return `Cinematic camera orbiting ${deg}° ${dirEn}${elevEn} around the central focal subject, preserving proportions, material textures, and ambient lighting.`;
      }
      const dir = cfg.direction === 'left' ? '左' : '右';
      const elev = cfg.orbitElevation === 'rise' ? '并螺旋缓升' : cfg.orbitElevation === 'descend' ? '并螺旋缓降' : '水平';
      return `电影级镜头围绕画面中心主体平稳向${dir}${elev}环绕 ${deg}°，主体比例、材质细节与环境光影严格稳定连续。`;
    },
  },
  {
    id: 'crane_up',
    label: '缓升',
    enLabel: 'Crane Up',
    summary: '摇臂缓慢垂直上升并微压俯角，展现挑高与格局',
    enSummary: 'Gentle vertical crane rise with subtle downward tilt, showcasing ceiling height and layout',
    videoPrompt: () => isEnLocale()
      ? 'Cinematic jib crane camera smoothly rising vertically with a subtle downward tilt over the space, keeping architecture, lighting, and textures strictly stable.'
      : '电影级摇臂镜头平稳缓慢垂直上升并微微俯视空间，保持建筑结构、光影与材质严格稳定连续。',
  },
  {
    id: 'pan',
    label: '慢摇',
    enLabel: 'Pan',
    summary: '机位固定原地缓慢摇镜，小空间 100% 防穿墙',
    enSummary: 'Tripod-locked smooth horizontal pan — 100% wall-clip-safe in compact rooms',
    supportsDirection: true,
    videoPrompt: (cfg) => isEnLocale()
      ? `Tripod-locked camera smoothly panning ${cfg.direction === 'left' ? 'left' : 'right'} across the interior space, rock-steady with continuous natural lighting and textures.`
      : `三脚架固定机位平稳缓慢向${cfg.direction === 'left' ? '左' : '右'}水平摇镜扫视空间，画面稳定无抖动，材质与光影连续真实。`,
  },
];

export interface CameraMotionPose {
  position: Vector3Tuple;
  quaternion: [number, number, number, number];
  target: Vector3Tuple;
  nearClip: number;
}

export interface CameraMotionConfig {
  presetId: CameraMotionPresetId;
  intensity: CameraMotionIntensity;
  durationSec?: number;
  direction: CameraMotionDirection;
  keyframeCount: CameraMotionKeyframeCount;
  orbitAngle?: CameraMotionOrbitAngle;
  orbitElevation?: CameraMotionOrbitElevation;
  orbitCenter?: Vector3Tuple | null;
}

// Motion guides are video inputs. Output durations can differ from accepted clip lengths.
export function motionGuideDurations(caps?: import('../types').ModelCapabilities): number[] {
  if (!caps) return [3, 4, 5];
  const low = Math.max(1, Math.ceil(caps.minReferenceSeconds ?? 1));
  const high = Math.floor(caps.maxReferenceSeconds ?? 0);
  if (caps.videoEdit) return [4, 6, 8, 10].filter(s => s >= low && (!high || s <= high));
  if (high) return Array.from({ length: Math.max(0, high - low + 1) }, (_, i) => low + i);
  return [...new Set(caps.durations ?? [])].filter(s => Number.isInteger(s) && s >= low
    && (!caps.referenceMaxDuration || s <= caps.referenceMaxDuration)).sort((a, b) => a - b);
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function intensityFactor(intensity: CameraMotionIntensity): number {
  if (typeof intensity === 'number') return THREE.MathUtils.clamp(intensity, 1, 100) / 100;
  if (intensity === 'light') return 0.6;
  if (intensity === 'strong') return 1.55;
  return 1.0;
}

export function sampleCameraMotionPose(
  baseState: CameraState,
  baseTarget: Vector3Tuple,
  sceneRadius: number,
  config: CameraMotionConfig,
  t: number,
): CameraMotionPose {
  const k = Math.max(0, Math.min(1, t));
  const scale = intensityFactor(config.intensity);
  const dirSign = config.direction === 'left' ? -1 : 1;

  const basePos = new THREE.Vector3().fromArray(baseState.position);
  const baseQuat = new THREE.Quaternion().fromArray(baseState.quaternion);
  const targetVec = new THREE.Vector3().fromArray(baseTarget);
  const distToTarget = Math.max(1.2, basePos.distanceTo(targetVec));

  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQuat).normalize();
  const flatForward = new THREE.Vector3(forward.x, 0, forward.z);
  if (flatForward.lengthSq() < 1e-6) flatForward.copy(forward);
  flatForward.normalize();
  const right = new THREE.Vector3().crossVectors(flatForward, THREE.Object3D.DEFAULT_UP).normalize();

  const baseMove = Math.max(0.6, Math.min(sceneRadius * 0.28, distToTarget * 0.35)) * scale;
  const forwardAnchor = basePos.clone().addScaledVector(forward, distToTarget);

  const pos = basePos.clone();
  const tgt = forwardAnchor.clone();
  const quat = baseQuat.clone();

  switch (config.presetId) {
    case 'dolly_in': {
      const step = Math.min(baseMove, distToTarget * 0.55) * k;
      pos.addScaledVector(forward, step);
      tgt.copy(pos).addScaledVector(forward, Math.max(1.0, distToTarget - step));
      break;
    }
    case 'dolly_out': {
      const step = baseMove * k;
      pos.addScaledVector(forward, -step);
      tgt.copy(pos).addScaledVector(forward, distToTarget + step);
      break;
    }
    case 'truck': {
      const step = baseMove * dirSign * k;
      pos.addScaledVector(right, step);
      tgt.copy(forwardAnchor).addScaledVector(right, step);
      break;
    }
    case 'orbit': {
      const center = config.orbitCenter
        ? new THREE.Vector3().fromArray(config.orbitCenter)
        : targetVec;
      const orbitDist = Math.max(0.8, basePos.distanceTo(center));
      const deg = config.orbitAngle ?? Math.round(26 * scale);
      const totalAngle = THREE.MathUtils.degToRad(deg) * dirSign;
      const offset = basePos.clone().sub(center);
      offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, totalAngle * k);
      pos.copy(center).add(offset);
      const elevMode = config.orbitElevation ?? 'level';
      if (elevMode !== 'level') {
        const lift = Math.max(0.35, Math.min(sceneRadius * 0.2, orbitDist * 0.28)) * k;
        pos.y += elevMode === 'rise' ? lift : -lift;
      }
      tgt.copy(center);
      const lookMat = new THREE.Matrix4().lookAt(pos, center, THREE.Object3D.DEFAULT_UP);
      quat.setFromRotationMatrix(lookMat);
      break;
    }
    case 'crane_up': {
      const lift = Math.max(0.45, Math.min(sceneRadius * 0.18, distToTarget * 0.24)) * scale * k;
      pos.y += lift;
      tgt.copy(forwardAnchor);
      if (k > 0) {
        const nextDir = forwardAnchor.clone().sub(pos).normalize();
        const deltaQ = new THREE.Quaternion().setFromUnitVectors(forward, nextDir);
        quat.copy(deltaQ).multiply(baseQuat);
      }
      break;
    }
    case 'pan': {
      const totalYaw = THREE.MathUtils.degToRad(20 * scale) * (-dirSign);
      const deltaQ = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, totalYaw * k);
      quat.copy(deltaQ).multiply(baseQuat);
      const nextDir = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
      tgt.copy(pos).addScaledVector(nextDir, distToTarget);
      break;
    }
  }

  let nearClip = baseState.nearClip;
  if (baseState.nearClip > 0.1) {
    const curFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
    const forwardTravel = pos.clone().sub(basePos).dot(curFwd);
    nearClip = Math.max(0.05, Number((baseState.nearClip - forwardTravel).toFixed(4)));
  }

  return {
    position: [pos.x, pos.y, pos.z],
    quaternion: [quat.x, quat.y, quat.z, quat.w],
    target: [tgt.x, tgt.y, tgt.z],
    nearClip,
  };
}

export function motionLabelWithDirection(preset: CameraMotionPreset, dir: CameraMotionDirection): string {
  if (isEnLocale()) {
    if (!preset.supportsDirection) return preset.enLabel;
    return `${preset.enLabel} ${dir === 'left' ? 'Left' : 'Right'}`;
  }
  if (!preset.supportsDirection) return preset.label;
  return `${dir === 'left' ? '左' : '右'}${preset.label}`;
}
