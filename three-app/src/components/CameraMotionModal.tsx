import React, { useState } from 'react';
import { Clapperboard, Copy, Check, Crosshair, Play, Square, Video, X } from 'lucide-react';
import {
  CAMERA_MOTION_PRESETS,
  motionLabelWithDirection,
  recommendedKeyframesForOrbitAngle,
  type CameraMotionConfig,
  type CameraMotionDirection,
  type CameraMotionIntensity,
  type CameraMotionKeyframeCount,
  type CameraMotionOrbitAngle,
  type CameraMotionOrbitElevation,
  type CameraMotionPresetId,
} from '../lib/cameraMotion';
import type { Vector3Tuple } from '../types';
import type { MotionVideoStyle } from './ThreeViewport';

interface CameraMotionModalProps {
  isPreviewing: boolean;
  isRecording: boolean;
  previewProgress: number;
  exportPoints?: number;
  orbitCenter: Vector3Tuple | null;
  isPickingOrbitCenter: boolean;
  onTogglePickOrbitCenter: () => void;
  onClearOrbitCenter: () => void;
  onPreview: (config: CameraMotionConfig) => void;
  onStopPreview: () => void;
  onGenerateKeyframes: (config: CameraMotionConfig, videoPrompt: string) => void;
  onRecordVideo: (config: CameraMotionConfig, style: MotionVideoStyle, durationSec: 3 | 5, videoPrompt: string) => void;
  onClose: () => void;
}

export const CameraMotionModal: React.FC<CameraMotionModalProps> = ({
  isPreviewing,
  isRecording,
  previewProgress,
  exportPoints = 0,
  orbitCenter,
  isPickingOrbitCenter,
  onTogglePickOrbitCenter,
  onClearOrbitCenter,
  onPreview,
  onStopPreview,
  onGenerateKeyframes,
  onRecordVideo,
  onClose,
}) => {
  const [presetId, setPresetId] = useState<CameraMotionPresetId>('orbit');
  const [intensity, setIntensity] = useState<CameraMotionIntensity>('medium');
  const [direction, setDirection] = useState<CameraMotionDirection>('right');
  const [orbitAngle, setOrbitAngle] = useState<CameraMotionOrbitAngle>(60);
  const [orbitElevation, setOrbitElevation] = useState<CameraMotionOrbitElevation>('level');
  const [keyframeCount, setKeyframeCount] = useState<CameraMotionKeyframeCount>(2);
  const [videoStyle, setVideoStyle] = useState<MotionVideoStyle>('clay');
  const [durationSec, setDurationSec] = useState<3 | 5>(5);
  const [copied, setCopied] = useState(false);
  const busy = isPreviewing || isRecording;

  const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === presetId) ?? CAMERA_MOTION_PRESETS[0];
  const isOrbit = presetId === 'orbit';
  const config: CameraMotionConfig = {
    presetId,
    intensity,
    direction,
    keyframeCount,
    ...(isOrbit ? { orbitAngle, orbitElevation, orbitCenter } : {}),
  };
  const videoPrompt = preset.videoPrompt(config);
  const displayName = isOrbit
    ? `${motionLabelWithDirection(preset, direction)} ${orbitAngle}°`
    : motionLabelWithDirection(preset, direction);

  const handleSelectPreset = (nextId: CameraMotionPresetId) => {
    setPresetId(nextId);
    if (nextId === 'orbit') {
      setKeyframeCount(recommendedKeyframesForOrbitAngle(orbitAngle));
    } else if (keyframeCount > 3) {
      setKeyframeCount(2);
    }
  };

  const handleSelectOrbitAngle = (deg: CameraMotionOrbitAngle) => {
    setOrbitAngle(deg);
    setKeyframeCount(recommendedKeyframesForOrbitAngle(deg));
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(videoPrompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div
      className="workbench-float absolute right-3 top-3 z-50 w-80 overflow-hidden rounded-xl border shadow-2xl"
      style={{
        background: 'var(--desktop-card, #131316)',
        borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.14))',
        color: 'var(--desktop-text, #fafafa)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.08))' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Clapperboard size={14} />
          <span>自动运镜与关键帧</span>
        </div>
        <button
          type="button"
          className="icon-button-small"
          title="关闭"
          onClick={() => {
            if (isPreviewing) onStopPreview();
            onClose();
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div className="max-h-[78vh] space-y-3 overflow-y-auto p-3.5 text-xs">
        {/* 6 Presets Grid */}
        <div>
          <div className="mb-1.5 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            选择电影运镜预设（以当前视口为起点）
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {CAMERA_MOTION_PRESETS.map((item) => {
              const active = item.id === presetId;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isPreviewing}
                  onClick={() => handleSelectPreset(item.id)}
                  className="rounded-lg border px-2 py-2 text-center transition"
                  style={active ? {
                    background: 'var(--desktop-text, #fafafa)',
                    borderColor: 'var(--desktop-text, #fafafa)',
                    color: 'var(--desktop-surface, #09090b)',
                  } : {
                    background: 'var(--desktop-control, rgba(255,255,255,0.04))',
                    borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))',
                    color: 'var(--desktop-text, #fafafa)',
                  }}
                >
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="text-[9px] opacity-70">{item.enLabel}</div>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            {preset.summary}
          </p>
        </div>

        {/* Pro Orbit Controls */}
        {isOrbit ? (
          <div className="space-y-2.5 rounded-lg border p-2.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.09))', background: 'var(--desktop-control, rgba(255,255,255,0.025))' }}>
            {/* 1. Pick Orbit Center */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                <span>1. 环绕圆心（锁定家具或建筑主体）</span>
                {orbitCenter && (
                  <button type="button" className="text-red-400 hover:underline" onClick={onClearOrbitCenter}>
                    清除中心
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={isPreviewing}
                onClick={onTogglePickOrbitCenter}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border text-[11px] font-medium transition"
                style={isPickingOrbitCenter ? {
                  borderColor: '#ef4444',
                  background: 'rgba(239, 68, 68, 0.16)',
                  color: '#ef4444',
                } : {
                  borderColor: 'var(--desktop-border, rgba(255,255,255,0.12))',
                  background: 'transparent',
                  color: 'var(--desktop-text, #fafafa)',
                }}
              >
                <Crosshair size={13} />
                {isPickingOrbitCenter
                  ? '请在 3D 模型上点击目标物体…'
                  : orbitCenter
                    ? '已锁定 3D 环绕中心（点击重新拾取）'
                    : '拾取环绕中心（默认绕当前画面中心）'}
              </button>
            </div>

            {/* 2. Exact Angle */}
            <div>
              <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>2. 环绕角度（自动匹配推荐关键帧数）</div>
              <div className="grid grid-cols-5 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([30, 60, 90, 180, 360] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    disabled={isPreviewing}
                    onClick={() => handleSelectOrbitAngle(deg)}
                    className="rounded-md py-1 text-[11px] font-medium transition"
                    style={orbitAngle === deg ? {
                      background: 'var(--desktop-text, #fafafa)',
                      color: 'var(--desktop-surface, #09090b)',
                    } : { color: 'var(--desktop-muted, #8e9099)' }}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Direction + Spiral Elevation */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>3. 旋转方向</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['left', '向左'], ['right', '向右']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setDirection(val)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={direction === val ? {
                        background: 'var(--desktop-text, #fafafa)',
                        color: 'var(--desktop-surface, #09090b)',
                      } : { color: 'var(--desktop-muted, #8e9099)' }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>螺旋升降</div>
                <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['level', '平飞'], ['rise', '缓升'], ['descend', '缓降']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setOrbitElevation(val)}
                      className="rounded-md py-1 text-[10px] font-medium transition"
                      style={orbitElevation === val ? {
                        background: 'var(--desktop-text, #fafafa)',
                        color: 'var(--desktop-surface, #09090b)',
                      } : { color: 'var(--desktop-muted, #8e9099)' }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Keyframe count override */}
            <div>
              <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>关键帧数量</div>
              <div className="grid grid-cols-4 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([2, 3, 4, 6] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={isPreviewing}
                    onClick={() => setKeyframeCount(cnt)}
                    className="rounded-md py-1 text-[11px] font-medium transition"
                    style={keyframeCount === cnt ? {
                      background: 'var(--desktop-text, #fafafa)',
                      color: 'var(--desktop-surface, #09090b)',
                    } : { color: 'var(--desktop-muted, #8e9099)' }}
                  >
                    {cnt} 帧
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Standard Non-Orbit Controls */
          <>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>运镜幅度</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['light', '轻'], ['medium', '中'], ['strong', '大']] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setIntensity(val)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={intensity === val ? {
                        background: 'var(--desktop-text, #fafafa)',
                        color: 'var(--desktop-surface, #09090b)',
                      } : { color: 'var(--desktop-muted, #8e9099)' }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {preset.supportsDirection ? '运镜方向' : '关键帧数量'}
                </div>
                {preset.supportsDirection ? (
                  <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                    {([['left', '向左'], ['right', '向右']] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        disabled={isPreviewing}
                        onClick={() => setDirection(val)}
                        className="rounded-md py-1 text-[11px] font-medium transition"
                        style={direction === val ? {
                          background: 'var(--desktop-accent, #fafafa)',
                          color: 'var(--desktop-accent-text, #09090b)',
                        } : { color: 'var(--desktop-muted, #8e9099)' }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                    {([2, 3] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        disabled={isPreviewing}
                        onClick={() => setKeyframeCount(cnt)}
                        className="rounded-md py-1 text-[11px] font-medium transition"
                        style={keyframeCount === cnt ? {
                          background: 'var(--desktop-accent, #fafafa)',
                          color: 'var(--desktop-accent-text, #09090b)',
                        } : { color: 'var(--desktop-muted, #8e9099)' }}
                      >
                        {cnt === 2 ? '首尾 2 帧' : '三段 3 帧'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {preset.supportsDirection && (
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>关键帧数量</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setKeyframeCount(cnt)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={keyframeCount === cnt ? {
                        background: 'var(--desktop-text, #fafafa)',
                        color: 'var(--desktop-surface, #09090b)',
                      } : { color: 'var(--desktop-muted, #8e9099)' }}
                    >
                      {cnt === 2 ? '首尾 2 帧（5s 一段）' : '三段 3 帧（连续两段）'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* Preview / Recording progress bar */}
        {(isPreviewing || isRecording) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
              <span>{isRecording ? '正在本地录制 3D 运镜视频…' : '正在实时预览运镜…'}</span>
              <span>{Math.round(previewProgress * 100)}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
              <div
                className="h-full rounded-full bg-red-500 transition-[width] duration-75"
                style={{ width: `${Math.round(previewProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Preview & Keyframes */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="secondary-button h-8 justify-center text-xs"
            disabled={isRecording}
            onClick={() => (isPreviewing ? onStopPreview() : onPreview(config))}
          >
            {isPreviewing ? <><Square size={12} />停止预览</> : <><Play size={12} />实时预览运镜</>}
          </button>
          <button
            type="button"
            className="secondary-button h-8 justify-center text-xs"
            disabled={busy}
            onClick={() => onGenerateKeyframes(config, videoPrompt)}
          >
            记录 {keyframeCount} 个关键帧
          </button>
        </div>

        {/* Record 3D Reference Video directly to Infinite Canvas */}
        <div className="space-y-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))', background: 'var(--desktop-control, rgba(255,255,255,0.03))' }}>
          <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>导出 3D 运镜参考视频到画布</span>
            <span>{exportPoints > 0 ? `30fps · 预览免费 · 导入 ${exportPoints} 积分` : '30fps · 预览免费 · 导入免费'}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
              {([['clay', '纯白模'], ['textured', '带材质'], ['depth', '深度视频']] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  disabled={busy}
                  onClick={() => setVideoStyle(val)}
                  className="rounded-md py-1 text-[10px] font-medium transition"
                  style={videoStyle === val ? {
                    background: 'var(--desktop-accent, #fafafa)',
                    color: 'var(--desktop-accent-text, #09090b)',
                  } : { color: 'var(--desktop-muted, #8e9099)' }}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
              {([3, 5] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={busy}
                  onClick={() => setDurationSec(sec)}
                  className="rounded-md px-2 py-1 text-[10px] font-medium transition"
                  style={durationSec === sec ? {
                    background: 'var(--desktop-accent, #fafafa)',
                    color: 'var(--desktop-accent-text, #09090b)',
                  } : { color: 'var(--desktop-muted, #8e9099)' }}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            className="primary-button h-8 w-full justify-center text-xs"
            disabled={busy}
            onClick={() => onRecordVideo(config, videoStyle, durationSec, videoPrompt)}
          >
            <Video size={13} />
            {isRecording
              ? '正在录制并保存到画布…'
              : `录制 ${durationSec}s 运镜视频到画布${exportPoints > 0 ? ` · ${exportPoints} 积分` : ''}`}
          </button>
        </div>

        {/* Auto-matched video motion prompt */}
        <div className="rounded-lg border p-2" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.08))', background: 'var(--desktop-control, rgba(255,255,255,0.03))' }}>
          <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>配套视频运镜词（{displayName}）</span>
            <button type="button" className="inline-flex items-center gap-1 hover:opacity-80" onClick={() => void copyPrompt()}>
              {copied ? <Check size={10} /> : <Copy size={10} />}
              {copied ? '已复制' : '复制'}
            </button>
          </div>
          <div className="text-[11px] leading-relaxed" style={{ color: 'var(--desktop-text, #fafafa)' }}>
            {videoPrompt}
          </div>
        </div>
      </div>
    </div>
  );
};
