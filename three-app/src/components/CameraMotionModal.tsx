import React, { useState } from 'react';
import { Clapperboard, Copy, Check, Crosshair, Play, Square, Video, X } from 'lucide-react';
import {
  CAMERA_MOTION_PRESETS,
  motionLabelWithDirection,
  recommendedKeyframesForOrbitAngle,
  type CameraMotionConfig,
  type CameraMotionDirection,
  motionGuideDurations,
  type CameraMotionKeyframeCount,
  type CameraMotionOrbitAngle,
  type CameraMotionOrbitElevation,
  type CameraMotionPresetId,
} from '../lib/cameraMotion';
import type { Vector3Tuple } from '../types';
import type { MotionVideoStyle } from './ThreeViewport';
import { useI18n } from '../lib/i18n';

interface CameraMotionModalProps {
  videoModels: ReturnType<typeof import('../lib/imageServices').modelOptions>;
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
  onRecordVideo: (config: CameraMotionConfig, style: MotionVideoStyle, durationSec: number, videoPrompt: string) => void;
  onClose: () => void;
}

export const CameraMotionModal: React.FC<CameraMotionModalProps> = ({
  videoModels,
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
  const [intensity, setIntensity] = useState(35);
  const [direction, setDirection] = useState<CameraMotionDirection>('right');
  const [orbitAngle, setOrbitAngle] = useState<CameraMotionOrbitAngle>(30);
  const [orbitElevation, setOrbitElevation] = useState<CameraMotionOrbitElevation>('level');
  const [keyframeCount, setKeyframeCount] = useState<CameraMotionKeyframeCount>(2);
  const [videoStyle, setVideoStyle] = useState<MotionVideoStyle>('clay');
  const [modelKey, setModelKey] = useState('');
  const [requestedSec, setDurationSec] = useState(5);
  const models = videoModels.filter(item => motionGuideDurations(item.capabilities).length);
  const model = models.find(item => JSON.stringify(item.choice) === modelKey);
  const durations = motionGuideDurations(model?.capabilities);
  const durationSec = durations.reduce((a, b) => Math.abs(a - requestedSec) <= Math.abs(b - requestedSec) ? a : b);
  const [copied, setCopied] = useState(false);
  const busy = isPreviewing || isRecording;

  const preset = CAMERA_MOTION_PRESETS.find((p) => p.id === presetId) ?? CAMERA_MOTION_PRESETS[0];
  const isOrbit = presetId === 'orbit';
  const config: CameraMotionConfig = {
    presetId,
    intensity,
    durationSec,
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
      className="workbench-float absolute right-3 top-3 z-50 flex w-[340px] max-w-[calc(100%-24px)] max-h-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border shadow-2xl"
      style={{
        background: 'var(--desktop-card, #131316)',
        borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.14))',
        color: 'var(--desktop-text, #fafafa)',
      }}
    >
      <div
        className="flex shrink-0 items-center justify-between border-b px-3.5 py-2.5"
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

      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3.5 text-xs">
        <div>
          <div className="mb-1.5 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            {t('运镜方式', 'Motion')}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {CAMERA_MOTION_PRESETS.map((item) => {
              const active = item.id === presetId;
              return (
                <button
                  key={item.id}
                  title={isEn ? item.enSummary : item.summary}
                  type="button"
                  disabled={busy}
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
                </button>
              );
            })}
          </div>
        </div>

        {isOrbit ? (
          <div className="space-y-2.5 rounded-lg border p-2.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.09))', background: 'var(--desktop-control, rgba(255,255,255,0.025))' }}>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                <span>{t('环绕中心', 'Orbit pivot')}</span>
                {orbitCenter && (
                  <button type="button" className="text-red-400 hover:underline" onClick={onClearOrbitCenter}>
                    {t('清除中心', 'Clear')}
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onTogglePickOrbitCenter}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition"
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
                    ? t('重新拾取中心', 'Change pivot')
                    : t('拾取环绕中心', 'Pick orbit pivot')}
              </button>
            </div>

            <div>
              <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('环绕角度', 'Orbit angle')}</div>
              <div className="grid grid-cols-5 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([30, 60, 90, 180, 360] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectOrbitAngle(deg)}
                    className="rounded-md py-1 text-xs font-medium transition"
                    style={orbitAngle === deg ? activePillStyle : idlePillStyle}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('旋转方向', 'Direction')}</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['left', t('向左', 'Left')], ['right', t('向右', 'Right')]] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={busy}
                      onClick={() => setDirection(val)}
                      className="rounded-md py-1 text-xs font-medium transition"
                      style={direction === val ? activePillStyle : idlePillStyle}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('螺旋升降', 'Elevation')}</div>
                <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([['level', t('平飞', 'Level')], ['rise', t('缓升', 'Rise')], ['descend', t('缓降', 'Drop')]] as const).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      disabled={busy}
                      onClick={() => setOrbitElevation(val)}
                      className="rounded-md py-1 text-xs font-medium transition"
                      style={orbitElevation === val ? activePillStyle : idlePillStyle}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('关键帧数量', 'Keyframes')}</div>
              <div className="grid grid-cols-4 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                {([2, 3, 4, 6] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    disabled={busy}
                    onClick={() => setKeyframeCount(cnt)}
                    className="rounded-md py-1 text-xs font-medium transition"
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
                <label className="grid gap-1">
                  <span className="flex justify-between">{t('运镜幅度', 'Distance')}<output>{intensity}%</output></span>
                  <input type="range" aria-label={t('运镜幅度', 'Distance')} min={1} max={100} value={intensity}
                    className="h-7 w-full accent-emerald-400" disabled={busy} onChange={event => setIntensity(Number(event.target.value))} />
                </label>
              </div>

              <div>
                <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  {preset.supportsDirection ? t('运镜方向', 'Direction') : t('关键帧数量', 'Keyframes')}
                </div>
                {preset.supportsDirection ? (
                  <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                    {([['left', t('向左', 'Left')], ['right', t('向右', 'Right')]] as const).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        disabled={busy}
                        onClick={() => setDirection(val)}
                        className="rounded-md py-1 text-xs font-medium transition"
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
                        disabled={busy}
                        onClick={() => setKeyframeCount(cnt)}
                        className="rounded-md py-1 text-xs font-medium transition"
                        style={keyframeCount === cnt ? activePillStyle : idlePillStyle}
                      >
                        {cnt === 2 ? t('首尾 2 帧', '2 Keyframes') : t('3 帧', '3 Keyframes')}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {preset.supportsDirection && (
              <div>
                <div className="mb-1 text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{t('关键帧数量', 'Keyframes')}</div>
                <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
                  {([2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      disabled={busy}
                      onClick={() => setKeyframeCount(cnt)}
                      className="rounded-md py-1 text-xs font-medium transition"
                      style={keyframeCount === cnt ? activePillStyle : idlePillStyle}
                    >
                      {cnt === 2 ? t('首尾 2 帧', '2 Keyframes') : t('3 帧', '3 Keyframes')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {(isPreviewing || isRecording) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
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
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>{t('运镜参考视频', 'Motion guide')}</span>
            <span>30 fps</span>
          </div>
          <div className="grid gap-2">
            <div className="grid grid-cols-3 gap-0.5 rounded-lg border p-0.5" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.1))' }}>
              {([['clay', t('纯白模', 'Clay')], ['textured', t('带材质', 'Textured')], ['depth', t('深度视频', 'Depth')]] as const).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  disabled={busy}
                  onClick={() => setVideoStyle(val)}
                  className="rounded-md py-1 text-xs font-medium transition"
                  style={videoStyle === val ? activePillStyle : idlePillStyle}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {models.length > 0 && <select className="field-control w-full min-w-0" aria-label={t('参考视频模型', 'Reference video model')}
              disabled={busy} value={model ? modelKey : ''} onChange={event => setModelKey(event.target.value)}>
              <option value="">{t('仅本地录制 · 可选择视频模型', 'Local only · Match video model')}</option>
              {models.map(item => <option key={JSON.stringify(item.choice)} value={JSON.stringify(item.choice)}>{item.label}</option>)}
            </select>}
            <label className="grid gap-1">
              <span className="flex justify-between">{t('时长', 'Duration')}<output>{durationSec} s</output></span>
              <span className="flex items-center gap-2">
                {durations[0]}s
                <input type="range" aria-label={t('录制时长', 'Recording duration')} aria-valuetext={durationSec + ' s'}
                  min={0} max={durations.length - 1} value={durations.indexOf(durationSec)} className="min-w-0 flex-1 accent-emerald-400"
                  disabled={busy || durations.length === 1} onChange={event => setDurationSec(durations[Number(event.target.value)])} />
                {durations[durations.length - 1]}s
              </span>
            </label>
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
          <div className="mb-1 flex items-center justify-between text-xs" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            <span>{t(`配套视频运镜词（${displayName}）`, `Matched Motion Prompt (${displayName})`)}</span>
            <button type="button" className="inline-flex items-center gap-1 hover:opacity-80" onClick={() => void copyPrompt()}>
              {copied ? <Check size={10} /> : <Copy size={10} />}
              {copied ? t('已复制', 'Copied') : t('复制', 'Copy')}
            </button>
          </div>
          <details><summary className="cursor-pointer">{t('查看运镜词', 'Show prompt')}</summary>
          <div className="text-xs leading-relaxed" style={{ color: 'var(--desktop-text, #fafafa)' }}>
            {videoPrompt}
          </div></details>
        </div>
      </div>
    </div>
  );
};
