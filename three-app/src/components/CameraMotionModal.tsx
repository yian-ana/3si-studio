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
import { useI18n } from '../lib/i18n';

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
  const { isEn, t } = useI18n();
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

  const activePillStyle = {
    background: 'var(--desktop-text, #fafafa)',
    color: 'var(--desktop-surface, #09090b)',
  };
  const idlePillStyle = { color: 'var(--desktop-muted, #8e9099)' };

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
          <span>{t('自动运镜与关键帧', 'Auto Camera Motion')}</span>
        </div>
        <button
          type="button"
          className="icon-button-small"
          title={t('关闭', 'Close')}
          onClick={() => {
            if (isPreviewing) onStopPreview();
            onClose();
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div className="max-h-[78vh] space-y-3 overflow-y-auto p-3.5 text-xs">
        <div>
          <div className="mb-1.5 text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            {t('选择电影运镜预设（以当前视口为起点）', 'Select cinematic motion preset (starts from current view)')}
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
                  <div className="text-xs font-semibold">{isEn ? item.enLabel : item.label}</div>
                  {!isEn && <div className="text-[9px] opacity-70">{item.enLabel}</div>}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            {isEn ? preset.enSummary : preset.summary}
          </p>
        </div>

        {isOrbit ? (
          <div className="space-y-2.5 rounded-lg border p-2.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.09))', background: 'var(--desktop-control, rgba(255,255,255,0.025))' }}>
            <div>
              <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                <span>{t('1. 环绕圆心（锁定家具或建筑主体）', '1. Orbit Pivot (lock onto focal object)')}</span>
                {orbitCenter && (
                  <button type="button" className="text-red-400 hover:underline" onClick={onClearOrbitCenter}>
                    {t('清除中心', 'Clear')}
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
                  ? t('请在 3D 模型上点击目标物体…', 'Click target object in 3D viewport…')
                  : orbitCenter
                    ? t('已锁定 3D 环绕中心（点击重新拾取）', '3D Pivot Locked (click to re-pick)')
                    : t('拾取环绕中心（默认绕当前画面中心）', 'Pick 3D Orbit Pivot (default: view center)')}
              </button>
            </div>

            <div>
              <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('2. 环绕角度（自动匹配推荐关键帧数）', '2. Orbit Angle (auto-matches keyframes)')}</div>
              <div className="grid grid-cols-5 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([30, 60, 90, 180, 360] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    disabled={isPreviewing}
                    onClick={() => handleSelectOrbitAngle(deg)}
                    className="rounded-md py-1 text-[11px] font-medium transition"
                    style={orbitAngle === deg ? activePillStyle : idlePillStyle}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('3. 旋转方向', '3. Direction')}</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['left', t('向左', 'Left')], ['right', t('向右', 'Right')]] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setDirection(val)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={direction === val ? activePillStyle : idlePillStyle}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('螺旋升降', 'Elevation')}</div>
                <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['level', t('平飞', 'Level')], ['rise', t('缓升', 'Rise')], ['descend', t('缓降', 'Drop')]] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setOrbitElevation(val)}
                      className="rounded-md py-1 text-[10px] font-medium transition"
                      style={orbitElevation === val ? activePillStyle : idlePillStyle}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('关键帧数量', 'Keyframes')}</div>
              <div className="grid grid-cols-4 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([2, 3, 4, 6] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={isPreviewing}
                    onClick={() => setKeyframeCount(cnt)}
                    className="rounded-md py-1 text-[11px] font-medium transition"
                    style={keyframeCount === cnt ? activePillStyle : idlePillStyle}
                  >
                    {t(`${cnt} 帧`, `${cnt} KF`)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('运镜幅度', 'Distance')}</div>
                <div className="grid grid-cols-3 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['light', t('轻', 'Light')], ['medium', t('中', 'Med')], ['strong', t('大', 'Wide')]] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setIntensity(val)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={intensity === val ? activePillStyle : idlePillStyle}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {preset.supportsDirection ? t('运镜方向', 'Direction') : t('关键帧数量', 'Keyframes')}
                </div>
                {preset.supportsDirection ? (
                  <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                    {([['left', t('向左', 'Left')], ['right', t('向右', 'Right')]] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        disabled={isPreviewing}
                        onClick={() => setDirection(val)}
                        className="rounded-md py-1 text-[11px] font-medium transition"
                        style={direction === val ? activePillStyle : idlePillStyle}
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
                        style={keyframeCount === cnt ? activePillStyle : idlePillStyle}
                      >
                        {cnt === 2 ? t('首尾 2 帧', '2 Keyframes') : t('三段 3 帧', '3 Keyframes')}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {preset.supportsDirection && (
              <div>
                <div className="mb-1 text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('关键帧数量', 'Keyframes')}</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      disabled={isPreviewing}
                      onClick={() => setKeyframeCount(cnt)}
                      className="rounded-md py-1 text-[11px] font-medium transition"
                      style={keyframeCount === cnt ? activePillStyle : idlePillStyle}
                    >
                      {cnt === 2 ? t('首尾 2 帧（5s 一段）', '2 Keyframes (5s clip)') : t('三段 3 帧（连续两段）', '3 Keyframes (2 clips)')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {(isPreviewing || isRecording) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
              <span>{isRecording ? t('正在本地录制 3D 运镜视频…', 'Recording 3D motion guide locally…') : t('正在实时预览运镜…', 'Previewing camera motion…')}</span>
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

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="secondary-button h-8 justify-center text-xs"
            disabled={isRecording}
            onClick={() => (isPreviewing ? onStopPreview() : onPreview(config))}
          >
            {isPreviewing ? <><Square size={12} />{t('停止预览', 'Stop Preview')}</> : <><Play size={12} />{t('实时预览运镜', 'Preview Motion')}</>}
          </button>
          <button
            type="button"
            className="secondary-button h-8 justify-center text-xs"
            disabled={busy}
            onClick={() => onGenerateKeyframes(config, videoPrompt)}
          >
            {t(`记录 ${keyframeCount} 个关键帧`, `Save ${keyframeCount} Keyframes`)}
          </button>
        </div>

        <div className="space-y-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))', background: 'var(--desktop-control, rgba(255,255,255,0.03))' }}>
          <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>{t('导出 3D 运镜参考视频到画布', 'Export 3D Motion Guide to Canvas')}</span>
            <span>{exportPoints > 0 ? t(`30fps · 预览免费 · 导入 ${exportPoints} 积分`, `30fps · ${exportPoints} pts`) : t('30fps · 预览免费 · 导入免费', '30fps · Free')}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
              {([['clay', t('纯白模', 'Clay')], ['textured', t('带材质', 'Textured')], ['depth', t('深度视频', 'Depth')]] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  disabled={busy}
                  onClick={() => setVideoStyle(val)}
                  className="rounded-md py-1 text-[10px] font-medium transition"
                  style={videoStyle === val ? activePillStyle : idlePillStyle}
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
                  style={durationSec === sec ? activePillStyle : idlePillStyle}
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
              ? t('正在录制并保存到画布…', 'Recording & saving to Canvas…')
              : t(`录制 ${durationSec}s 运镜视频到画布${exportPoints > 0 ? ` · ${exportPoints} 积分` : ''}`, `Record ${durationSec}s Guide to Canvas${exportPoints > 0 ? ` · ${exportPoints} pts` : ''}`)}
          </button>
        </div>

        <div className="rounded-lg border p-2" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.08))', background: 'var(--desktop-control, rgba(255,255,255,0.03))' }}>
          <div className="mb-1 flex items-center justify-between text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>{t(`配套视频运镜词（${displayName}）`, `Matched Motion Prompt (${displayName})`)}</span>
            <button type="button" className="inline-flex items-center gap-1 hover:opacity-80" onClick={() => void copyPrompt()}>
              {copied ? <Check size={10} /> : <Copy size={10} />}
              {copied ? t('已复制', 'Copied') : t('复制', 'Copy')}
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
