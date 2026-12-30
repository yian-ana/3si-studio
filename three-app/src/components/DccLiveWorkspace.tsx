import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Brush, MapPin, Unlink2, X } from 'lucide-react';
import { formatCircledNumber } from '../lib/dccLiveImage';
import { useI18n } from '../lib/i18n';
import type { DccLiveFrame, ViewportAnnotationMode, ViewportAnnotations } from '../types';

export const DCC_KEEP_VIEWPORT_DIRECTIVE =
  '严格保持原视口中的相机角度、透视关系、空间结构、硬装比例与家具位置不变，仅升级真实物理光影、材质质感与照片级写实氛围。';

export const DCC_KEEP_VIEWPORT_DIRECTIVE_EN =
  'Strictly preserve the exact camera angle, perspective, spatial architecture, proportions, and furniture placement from the synced viewport; upgrade only physically accurate lighting, surface materials, and photorealistic atmosphere.';

export interface VisibleLivePin {
  id: string;
  bindingId?: string;
  number: number;
  targetX: number;
  targetY: number;
  labelX: number;
  labelY: number;
  objectName?: string;
  instruction?: string;
  hasReference?: boolean;
  active?: boolean;
  bound?: boolean;
}

interface DccLiveWorkspaceProps {
  frame: DccLiveFrame;
  isMaterialBindingMode: boolean;
  materialPins: VisibleLivePin[];
  annotationMode: ViewportAnnotationMode;
  annotations: ViewportAnnotations;
  annotationColor: string;
  annotationSize: number;
  annotationFontSize: number;
  cameraChangedNotice?: boolean;
  onImageClick: (event: React.MouseEvent<HTMLImageElement>) => void;
  onMovePinLabel: (pinId: string, labelX: number, labelY: number) => void;
  onMovePinGroupLabel?: (bindingId: string, labelX: number, labelY: number) => void;
  onMovePinTarget: (pinId: string, targetX: number, targetY: number) => void;
  onSelectPin?: (bindingId: string) => void;
  onRenamePin?: (bindingId: string, text: string) => void;
  onMergePins?: (sourceBindingId: string, targetBindingId: string) => void;
  onSplitPinGroup?: (bindingId: string) => void;
  onDeletePin?: (bindingId: string) => void;
  onDropPinMaterial?: (bindingId: string, file: File) => void;
  onClearLivePins?: () => void;
  onDismissCameraNotice?: () => void;
  viewportTools?: React.ReactNode;
  onToggleBrush: () => void;
  onToggleMaterialBinding: () => void;
  onOpenLibrary?: () => void;
  onAnnotationsChange: React.Dispatch<React.SetStateAction<ViewportAnnotations>>;
}

export const DccLiveWorkspace: React.FC<DccLiveWorkspaceProps> = ({
  frame,
  isMaterialBindingMode,
  materialPins,
  annotationMode,
  annotations,
  annotationColor,
  annotationSize,
  annotationFontSize,
  cameraChangedNotice = false,
  onImageClick,
  onMovePinLabel,
  onMovePinGroupLabel,
  onMovePinTarget,
  onSelectPin,
  onRenamePin,
  onMergePins,
  onSplitPinGroup,
  onDeletePin,
  onDropPinMaterial,
  onClearLivePins,
  onDismissCameraNotice,
  viewportTools,
  onToggleBrush,
  onToggleMaterialBinding,
  onOpenLibrary,
  onAnnotationsChange,
}) => {
  const { t } = useI18n();
  const providerLabel = frame.provider === '3ds-max' ? '3ds Max' : frame.provider === 'blender' ? 'Blender' : 'SketchUp';
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgNatural, setImgNatural] = useState<{ w: number; h: number }>(() => ({
    w: frame.camera?.width && frame.camera.width > 0 ? frame.camera.width : 16,
    h: frame.camera?.height && frame.camera.height > 0 ? frame.camera.height : 9,
  }));
  const [stageBox, setStageBox] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      if (cw <= 0 || ch <= 0 || imgNatural.w <= 0 || imgNatural.h <= 0) return;
      const scale = Math.min(cw / imgNatural.w, ch / imgNatural.h);
      setStageBox({
        w: Math.max(1, Math.round(imgNatural.w * scale)),
        h: Math.max(1, Math.round(imgNatural.h * scale)),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [imgNatural.w, imgNatural.h]);
  const activeStrokeIdRef = useRef<string | null>(null);
  const erasingRef = useRef(false);
  const activeTextDragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const activeTextTargetDragRef = useRef<{ id: string } | null>(null);
  const activePinDragRef = useRef<{
    groupKey: string;
    bindingId?: string;
    pinId: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const activePinTargetDragRef = useRef<{ id: string } | null>(null);
  const mergeTargetRef = useRef<string | null>(null);
  const [mergeTargetBindingId, setMergeTargetBindingId] = useState<string | null>(null);

  const pinGroups = useMemo(() => {
    const groups: Array<{
      key: string;
      bindingId?: string;
      number: number;
      labelX: number;
      labelY: number;
      objectName?: string;
      instruction?: string;
      hasReference?: boolean;
      active?: boolean;
      bound?: boolean;
      pins: VisibleLivePin[];
    }> = [];
    const byKey = new Map<string, (typeof groups)[number]>();
    for (const pin of materialPins) {
      const key = pin.bindingId ? `binding:${pin.bindingId}` : `pending:${pin.number}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.pins.push(pin);
        existing.active = Boolean(existing.active || pin.active);
      } else {
        const entry = {
          key,
          bindingId: pin.bindingId,
          number: pin.number,
          labelX: pin.labelX,
          labelY: pin.labelY,
          objectName: pin.objectName,
          instruction: pin.instruction,
          hasReference: pin.hasReference,
          active: pin.active,
          bound: pin.bound,
          pins: [pin],
        };
        byKey.set(key, entry);
        groups.push(entry);
      }
    }
    return groups;
  }, [materialPins]);

  const findNearestMergeTarget = (sourceBindingId: string | undefined, x: number, y: number): string | null => {
    if (!sourceBindingId || !onMergePins) return null;
    let bestId: string | null = null;
    let bestDist = 0.075;
    for (const group of pinGroups) {
      if (!group.bindingId || group.bindingId === sourceBindingId) continue;
      const dist = Math.hypot(group.labelX - x, group.labelY - y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = group.bindingId;
      }
    }
    return bestId;
  };

  const normalizedStagePoint = (clientX: number, clientY: number) => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (clientY - box.top) / box.height)),
    };
  };

  const isStrokeHit = (points: Array<{ x: number; y: number }>, pt: { x: number; y: number }, radius = 0.022) => {
    if (!points.length) return false;
    if (points.length === 1) return Math.hypot(points[0].x - pt.x, points[0].y - pt.y) <= radius;
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq)) : 0;
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      if (Math.hypot(pt.x - px, pt.y - py) <= radius) return true;
    }
    return false;
  };

  const handleSvgPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const pt = normalizedStagePoint(event.clientX, event.clientY);
    if (!pt) return;
    if (annotationMode === 'eraser') {
      event.preventDefault();
      erasingRef.current = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onAnnotationsChange((prev) => {
        const nextStrokes = prev.strokes.filter((s) => !isStrokeHit(s.points, pt));
        return nextStrokes.length === prev.strokes.length ? prev : { ...prev, strokes: nextStrokes };
      });
    } else if (annotationMode === 'brush') {
      event.preventDefault();
      const id = crypto.randomUUID();
      activeStrokeIdRef.current = id;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onAnnotationsChange((prev) => ({
        ...prev,
        strokes: [...prev.strokes, { id, color: annotationColor, size: annotationSize, points: [pt] }],
      }));
    } else if (annotationMode === 'text') {
      event.preventDefault();
      const id = crypto.randomUUID();
      onAnnotationsChange((prev) => ({
        ...prev,
        texts: [
          ...prev.texts,
          {
            id,
            text: t('标注', 'Note'),
            x: Math.min(0.86, Math.max(0.02, pt.x - 0.04)),
            y: Math.max(0.03, pt.y - 0.09),
            targetX: pt.x,
            targetY: pt.y,
            color: annotationColor || '#ef4444',
            fontSize: annotationFontSize,
          },
        ],
      }));
    }
  };

  const handleSvgPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (annotationMode === 'eraser') {
      if (!erasingRef.current) return;
      const pt = normalizedStagePoint(event.clientX, event.clientY);
      if (!pt) return;
      onAnnotationsChange((prev) => {
        const nextStrokes = prev.strokes.filter((s) => !isStrokeHit(s.points, pt));
        return nextStrokes.length === prev.strokes.length ? prev : { ...prev, strokes: nextStrokes };
      });
      return;
    }
    if (annotationMode !== 'brush' || !activeStrokeIdRef.current) return;
    const pt = normalizedStagePoint(event.clientX, event.clientY);
    if (!pt) return;
    const id = activeStrokeIdRef.current;
    onAnnotationsChange((prev) => ({
      ...prev,
      strokes: prev.strokes.map((s) => (s.id === id ? { ...s, points: [...s.points, pt] } : s)),
    }));
  };

  const handleSvgPointerUp = () => {
    activeStrokeIdRef.current = null;
    erasingRef.current = false;
  };

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col overflow-hidden"
      style={{ background: 'var(--desktop-sidebar, #09090b)', color: 'var(--desktop-text, #fafafa)' }}
    >
      {/* Floating top-left toolbar matching 3D viewport */}
      <div className="absolute left-3 top-3 z-30 flex items-center gap-1.5">
        <div className="workbench-float flex items-center gap-1 rounded-md border px-1.5 py-1">
          <button
            type="button"
            className={`viewport-button ${annotationMode === 'brush' || annotationMode === 'eraser' ? 'viewport-button-active' : ''}`}
            title={t('画笔与橡皮擦', 'Brush & Eraser')}
            aria-pressed={annotationMode === 'brush' || annotationMode === 'eraser'}
            onClick={onToggleBrush}
          >
            <Brush size={15} />
          </button>
          <button
            type="button"
            className={`viewport-button ${isMaterialBindingMode ? 'viewport-button-active' : ''}`}
            title={isMaterialBindingMode
              ? t('退出标注模式', 'Exit Callout & Pinning')
              : t('标注与材质标点（点击画面打标写文字或绑材质，拖动靠近可合并）', 'Callout & Material Pinning (Click to place, type note or bind material, drag close to merge)')}
            aria-pressed={isMaterialBindingMode}
            onClick={onToggleMaterialBinding}
          >
            <MapPin size={15} />
          </button>
          {viewportTools}
          {onOpenLibrary && (
            <>
              <div className="mx-0.5 h-4 w-px bg-current opacity-15" />
              <button
                type="button"
                className="viewport-button"
                title={t('资源库', 'Asset Library')}
                aria-label={t('打开资源库', 'Open Asset Library')}
                onClick={onOpenLibrary}
              >
                <BookOpen size={15} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Camera-changed gentle notice banner */}
      {cameraChangedNotice && materialPins.length > 0 && (
        <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 workbench-float rounded-md border px-3 py-1.5 text-[11px] shadow-lg">
          <span>{t('镜头已变动，编号点位可能偏移（可拖动红点微调）', 'Camera moved — pin positions may have shifted (drag red dots to fine-tune)')}</span>
          {onClearLivePins && (
            <button
              type="button"
              className="secondary-button !h-6 !px-2 text-[11px]"
              onClick={onClearLivePins}
            >
              {t('清空编号', 'Clear Pins')}
            </button>
          )}
          {onDismissCameraNotice && (
            <button
              type="button"
              className="viewport-button !h-6 !w-6"
              title={t('忽略', 'Dismiss')}
              onClick={onDismissCameraNotice}
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      {/* Full-height complete viewport image; stageRef strictly hugs the rendered image bounds so 0..1 coordinates match exact image pixels */}
      <div ref={viewportRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div
          ref={stageRef}
          className="relative shrink-0 overflow-hidden"
          style={stageBox ? { width: stageBox.w, height: stageBox.h } : { width: '100%', height: '100%' }}
        >
        <img
          ref={imgRef}
          src={frame.image}
          alt={t(`${providerLabel} 同步视口`, `${providerLabel} Synced Viewport`)}
          draggable={false}
          onLoad={(event) => {
            const img = event.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setImgNatural((prev) => (prev.w === img.naturalWidth && prev.h === img.naturalHeight
                ? prev
                : { w: img.naturalWidth, h: img.naturalHeight }));
            }
          }}
          onClick={onImageClick}
          className={`block h-full w-full select-none object-fill ${isMaterialBindingMode ? 'cursor-crosshair' : ''}`}
        />

        {/* Brush, Text Leaders & Numbered Material Pin Leaders */}
        <svg
          className={`absolute inset-0 h-full w-full ${annotationMode === 'none' ? 'pointer-events-none' : 'z-20 cursor-crosshair'}`}
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
        >
          {annotations.strokes.map((stroke) => (
            <polyline
              key={stroke.id}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.size}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={stroke.points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')}
            />
          ))}
          {annotations.texts.map((item) => {
            if (typeof item.targetX !== 'number' || typeof item.targetY !== 'number') return null;
            const sx = (item.x + 0.04) * 1000;
            const sy = (item.y + 0.025) * 1000;
            const tx = item.targetX * 1000;
            const ty = item.targetY * 1000;
            if (Math.hypot(tx - sx, ty - sy) < 30) return null;
            const c1x = sx + (tx < sx ? -Math.min(60, Math.abs(tx - sx) * 0.4) : Math.min(60, Math.abs(tx - sx) * 0.4));
            const c1y = sy;
            const c2x = (sx + tx) / 2;
            const c2y = ty;
            const angle = Math.atan2(ty - c2y, tx - c2x);
            const tri = 12;
            const p1x = tx - tri * Math.cos(angle - Math.PI / 6);
            const p1y = ty - tri * Math.sin(angle - Math.PI / 6);
            const p2x = tx - tri * Math.cos(angle + Math.PI / 6);
            const p2y = ty - tri * Math.sin(angle + Math.PI / 6);
            const col = item.color || '#ef4444';
            return (
              <g key={`leader-${item.id}`}>
                <path
                  d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`}
                  fill="none"
                  stroke={col}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
                <polygon points={`${tx},${ty} ${p1x},${p1y} ${p2x},${p2y}`} fill={col} />
              </g>
            );
          })}
          {pinGroups.flatMap((group) => group.pins.map((pin) => {
            const sx = (group.labelX + 0.028) * 1000;
            const sy = (group.labelY + 0.022) * 1000;
            const tx = pin.targetX * 1000;
            const ty = pin.targetY * 1000;
            const c1x = sx + (tx < sx ? -Math.min(50, Math.abs(tx - sx) * 0.4) : Math.min(50, Math.abs(tx - sx) * 0.4));
            const c1y = sy;
            const c2x = (sx + tx) / 2;
            const c2y = ty;
            const angle = Math.atan2(ty - c2y, tx - c2x);
            const tri = 12;
            const p1x = tx - tri * Math.cos(angle - Math.PI / 6);
            const p1y = ty - tri * Math.sin(angle - Math.PI / 6);
            const p2x = tx - tri * Math.cos(angle + Math.PI / 6);
            const p2y = ty - tri * Math.sin(angle + Math.PI / 6);
            const isMergeTarget = Boolean(group.bindingId && mergeTargetBindingId === group.bindingId);
            const col = isMergeTarget ? '#22c55e' : group.active ? '#dc2626' : '#ef4444';
            return (
              <g key={`pin-leader-${pin.id}`}>
                <path
                  d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`}
                  fill="none"
                  stroke={col}
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
                <polygon points={`${tx},${ty} ${p1x},${p1y} ${p2x},${p2y}`} fill={col} />
              </g>
            );
          }))}
        </svg>

        {/* Draggable Arrowhead Target Handles (for fine-tuning pin aim) */}
        {isMaterialBindingMode && materialPins.map((pin) => (
          <button
            key={`pin-target-${pin.id}`}
            type="button"
            title={t('拖动箭头尖端以微调指向位置', 'Drag arrowhead tip to fine-tune aim')}
            className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-red-500/90 shadow transition hover:scale-125"
            style={{
              left: `${pin.targetX * 100}%`,
              top: `${pin.targetY * 100}%`,
              width: pin.active ? 14 : 11,
              height: pin.active ? 14 : 11,
              cursor: 'move',
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              activePinTargetDragRef.current = { id: pin.id };
            }}
            onPointerMove={(e) => {
              const drag = activePinTargetDragRef.current;
              if (!drag || drag.id !== pin.id) return;
              const pt = normalizedStagePoint(e.clientX, e.clientY);
              if (!pt) return;
              onMovePinTarget(pin.id, Math.max(0.01, Math.min(0.99, pt.x)), Math.max(0.01, Math.min(0.99, pt.y)));
            }}
            onPointerUp={() => { activePinTargetDragRef.current = null; }}
            onPointerCancel={() => { activePinTargetDragRef.current = null; }}
          />
        ))}

        {/* Unified Numbered Callout & Material Pin Cards (1 shared card per group, multi-arrow when merged) */}
        {pinGroups.map((group) => {
          const isMergeTarget = Boolean(group.bindingId && mergeTargetBindingId === group.bindingId);
          const primaryPin = group.pins[0];
          const displayText = (group.objectName && group.objectName.length > 0)
            ? group.objectName
            : (group.instruction ?? '')
                .replace(/^(?:纯色材质，主色调|Solid color material,\s*primary hex)\s*#[0-9A-Fa-f]{6}$/i, '')
                .split(/\r?\n/)[0];
          return (
            <div
              key={`pin-badge-${group.key}`}
              onClick={(e) => {
                if (group.bindingId && onSelectPin) {
                  e.stopPropagation();
                  onSelectPin(group.bindingId);
                }
              }}
              onDragOver={(e) => {
                if (!group.bindingId || !onDropPinMaterial) return;
                if (Array.from(e.dataTransfer.types || []).includes('Files')) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'copy';
                }
              }}
              onDrop={(e) => {
                if (!group.bindingId || !onDropPinMaterial) return;
                const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name));
                if (!file) return;
                e.preventDefault();
                e.stopPropagation();
                onDropPinMaterial(group.bindingId, file);
              }}
              className={`absolute z-20 flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold text-white shadow-lg backdrop-blur-[2px] transition-transform ${
                isMergeTarget
                  ? 'scale-110 ring-2 ring-emerald-400'
                  : group.active
                    ? 'scale-105 ring-2 ring-white/80'
                    : ''
              }`}
              style={{
                left: `${group.labelX * 100}%`,
                top: `${group.labelY * 100}%`,
                backgroundColor: isMergeTarget
                  ? 'rgba(16, 185, 129, 0.92)'
                  : group.active
                    ? 'rgba(220, 38, 38, 0.9)'
                    : 'rgba(239, 68, 68, 0.72)',
                borderColor: isMergeTarget
                  ? 'rgba(255,255,255,0.95)'
                  : group.active
                    ? 'rgba(255,255,255,0.9)'
                    : 'rgba(255,255,255,0.45)',
                pointerEvents: isMaterialBindingMode || group.bindingId ? 'auto' : 'none',
                cursor: group.bindingId ? 'pointer' : 'default',
              }}
            >
              {isMergeTarget && (
                <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow">
                  {t(`松手合并到 ${formatCircledNumber(group.number)}`, `Drop to merge into ${formatCircledNumber(group.number)}`)}
                </div>
              )}
              {isMaterialBindingMode && (
                <button
                  type="button"
                  title={t('拖动标签位置（靠近其他标注松手可合并）', 'Drag badge (drop onto another callout to merge)')}
                  className="grid h-4 w-4 shrink-0 cursor-move place-items-center rounded bg-white/15 text-[10px] hover:bg-white/25"
                  onPointerDown={(e) => {
                    const pt = normalizedStagePoint(e.clientX, e.clientY);
                    if (!pt || !primaryPin) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    activePinDragRef.current = {
                      groupKey: group.key,
                      bindingId: group.bindingId,
                      pinId: primaryPin.id,
                      offsetX: pt.x - group.labelX,
                      offsetY: pt.y - group.labelY,
                    };
                  }}
                  onPointerMove={(e) => {
                    const drag = activePinDragRef.current;
                    if (!drag || drag.groupKey !== group.key) return;
                    const pt = normalizedStagePoint(e.clientX, e.clientY);
                    if (!pt) return;
                    const nx = Math.max(0.01, Math.min(0.92, pt.x - drag.offsetX));
                    const ny = Math.max(0.01, Math.min(0.92, pt.y - drag.offsetY));
                    if (drag.bindingId && onMovePinGroupLabel) {
                      onMovePinGroupLabel(drag.bindingId, nx, ny);
                    } else {
                      onMovePinLabel(drag.pinId, nx, ny);
                    }
                    const nearest = findNearestMergeTarget(drag.bindingId, nx, ny);
                    mergeTargetRef.current = nearest;
                    setMergeTargetBindingId(nearest);
                  }}
                  onPointerUp={() => {
                    const drag = activePinDragRef.current;
                    const targetId = mergeTargetRef.current;
                    activePinDragRef.current = null;
                    mergeTargetRef.current = null;
                    if (drag?.bindingId && targetId && targetId !== drag.bindingId && onMergePins) {
                      onMergePins(drag.bindingId, targetId);
                    }
                    setMergeTargetBindingId(null);
                  }}
                  onPointerCancel={() => {
                    activePinDragRef.current = null;
                    mergeTargetRef.current = null;
                    setMergeTargetBindingId(null);
                  }}
                >
                  +
                </button>
              )}
              <span className="shrink-0">{formatCircledNumber(group.number)}</span>
              {group.bindingId && onRenamePin ? (
                <input
                  type="text"
                  value={displayText}
                  placeholder={isMaterialBindingMode ? t('输入标注…', 'Add note…') : ''}
                  readOnly={!isMaterialBindingMode}
                  onClick={(e) => {
                    if (isMaterialBindingMode) e.stopPropagation();
                  }}
                  onChange={(e) => onRenamePin(group.bindingId!, e.target.value)}
                  className="min-w-[3.5em] bg-transparent text-[11px] font-medium text-white placeholder-white/65 outline-none"
                  style={{ width: `${Math.max(isMaterialBindingMode ? 5 : (displayText ? 4 : 0), Math.min(16, displayText.length + 2))}em` }}
                />
              ) : (
                displayText && <span className="max-w-[7em] truncate text-[11px] font-medium opacity-95">{displayText}</span>
              )}
              {group.pins.length > 1 && (
                <span className="shrink-0 rounded bg-black/25 px-1 text-[10px] font-semibold">×{group.pins.length}</span>
              )}
              {isMaterialBindingMode && group.bindingId && group.pins.length > 1 && onSplitPinGroup && (
                <button
                  type="button"
                  title={t('拆分为独立标注', 'Split into separate callouts')}
                  className="grid h-4 w-4 shrink-0 place-items-center rounded bg-white/15 hover:bg-white/30"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSplitPinGroup(group.bindingId!);
                  }}
                >
                  <Unlink2 size={10} />
                </button>
              )}
              {isMaterialBindingMode && group.bindingId && onDeletePin && (
                <button
                  type="button"
                  title={t('删除此标注', 'Delete callout')}
                  className="absolute -right-2 -top-2 grid h-4 w-4 place-items-center rounded-full bg-zinc-900/90 text-[10px] text-white shadow hover:bg-red-500"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePin(group.bindingId!);
                  }}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          );
        })}

        {/* Draggable Arrowhead Target Handles for Text / Lighting Callouts */}
        {(annotationMode === 'text' || isMaterialBindingMode) && annotations.texts.map((item) => {
          if (typeof item.targetX !== 'number' || typeof item.targetY !== 'number') return null;
          const col = item.color || '#ef4444';
          return (
            <button
              key={`text-target-${item.id}`}
              type="button"
              title={t('拖动箭头尖端以微调指向位置', 'Drag arrowhead tip to fine-tune aim')}
              className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow transition hover:scale-125"
              style={{
                left: `${item.targetX * 100}%`,
                top: `${item.targetY * 100}%`,
                width: 11,
                height: 11,
                backgroundColor: col,
                cursor: 'move',
              }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                activeTextTargetDragRef.current = { id: item.id };
              }}
              onPointerMove={(e) => {
                const drag = activeTextTargetDragRef.current;
                if (!drag || drag.id !== item.id) return;
                const pt = normalizedStagePoint(e.clientX, e.clientY);
                if (!pt) return;
                const nx = Math.max(0.01, Math.min(0.99, pt.x));
                const ny = Math.max(0.01, Math.min(0.99, pt.y));
                onAnnotationsChange((prev) => ({
                  ...prev,
                  texts: prev.texts.map((t) => (t.id === item.id ? { ...t, targetX: nx, targetY: ny } : t)),
                }));
              }}
              onPointerUp={() => { activeTextTargetDragRef.current = null; }}
              onPointerCancel={() => { activeTextTargetDragRef.current = null; }}
            />
          );
        })}

        {/* Native 3SI-styled Text / Lighting Callout Pill Cards (editable & draggable in unified Callout mode too) */}
        {annotations.texts.map((item) => {
          const col = item.color || '#ef4444';
          const textEditable = annotationMode === 'text' || isMaterialBindingMode;
          const hasRemoteTarget = typeof item.targetX === 'number' && typeof item.targetY === 'number'
            && Math.hypot((item.targetX - (item.x + 0.04)) * 1000, (item.targetY - (item.y + 0.025)) * 1000) >= 30;
          return (
            <div
              key={item.id}
              className="absolute z-20 flex flex-col items-center"
              style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, pointerEvents: textEditable ? 'auto' : 'none' }}
            >
              <div
                className="relative flex items-center gap-1 rounded-md border border-white/35 px-2.5 py-1 shadow-lg backdrop-blur-[2px]"
                style={{ backgroundColor: `color-mix(in srgb, ${col} 68%, transparent)` }}
              >
                {textEditable && (
                  <button
                    type="button"
                    title={t('拖动标签位置（虚线引线自动跟随）', 'Drag label position (dashed leader follows)')}
                    className="grid h-4 w-4 shrink-0 cursor-move place-items-center rounded bg-white/15 text-[10px] text-white hover:bg-white/25"
                    onPointerDown={(e) => {
                      const pt = normalizedStagePoint(e.clientX, e.clientY);
                      if (!pt) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      activeTextDragRef.current = { id: item.id, offsetX: pt.x - item.x, offsetY: pt.y - item.y };
                    }}
                    onPointerMove={(e) => {
                      const drag = activeTextDragRef.current;
                      if (!drag || drag.id !== item.id) return;
                      const pt = normalizedStagePoint(e.clientX, e.clientY);
                      if (!pt) return;
                      const nx = Math.max(0.01, Math.min(0.92, pt.x - drag.offsetX));
                      const ny = Math.max(0.01, Math.min(0.92, pt.y - drag.offsetY));
                      onAnnotationsChange((prev) => ({
                        ...prev,
                        texts: prev.texts.map((t) => (t.id === item.id ? { ...t, x: nx, y: ny } : t)),
                      }));
                    }}
                    onPointerUp={() => { activeTextDragRef.current = null; }}
                    onPointerCancel={() => { activeTextDragRef.current = null; }}
                  >
                    +
                  </button>
                )}
                <textarea
                  value={item.text}
                  readOnly={!textEditable}
                  rows={Math.max(1, item.text.split('\n').length)}
                  onClick={(e) => { if (textEditable) e.stopPropagation(); }}
                  onChange={(e) => onAnnotationsChange((prev) => ({
                    ...prev,
                    texts: prev.texts.map((t) => (t.id === item.id ? { ...t, text: e.target.value } : t)),
                  }))}
                  className="min-h-[1.3em] min-w-[4.5em] resize-none bg-transparent font-semibold leading-snug text-white outline-none"
                  style={{ fontSize: item.fontSize, width: `${Math.max(5, Math.max(...item.text.split('\n').map(l => l.length)) + 2)}em` }}
                />
                {textEditable && (
                  <button
                    type="button"
                    className="absolute -right-2 -top-2 grid h-4 w-4 place-items-center rounded-full bg-zinc-900/90 text-[10px] text-white shadow hover:bg-red-500"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAnnotationsChange((prev) => ({
                        ...prev,
                        texts: prev.texts.filter((t) => t.id !== item.id),
                      }));
                    }}
                  >
                    <X size={10} />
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
      </div>
    </div>
  );
};
