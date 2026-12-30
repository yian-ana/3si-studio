import React, { useMemo, useRef, useState } from 'react';
import { Unlink2, X } from 'lucide-react';
import { formatCircledNumber } from '../lib/dccLiveImage';
import { useI18n } from '../lib/i18n';
import type { VisibleLivePin } from './DccLiveWorkspace';

interface ViewportPinOverlayProps {
  isMaterialBindingMode: boolean;
  interactiveBackdrop?: boolean;
  materialPins: VisibleLivePin[];
  style?: React.CSSProperties;
  onPlacePin?: (normX: number, normY: number, additive: boolean) => void;
  onMovePinLabel: (pinId: string, labelX: number, labelY: number) => void;
  onMovePinGroupLabel?: (bindingId: string, labelX: number, labelY: number) => void;
  onMovePinTarget: (pinId: string, targetX: number, targetY: number) => void;
  onSelectPin?: (bindingId: string) => void;
  onRenamePin?: (bindingId: string, text: string) => void;
  onMergePins?: (sourceBindingId: string, targetBindingId: string) => void;
  onSplitPinGroup?: (bindingId: string) => void;
  onDeletePin?: (bindingId: string) => void;
  onDropPinMaterial?: (bindingId: string, file: File) => void;
}

export const ViewportPinOverlay: React.FC<ViewportPinOverlayProps> = ({
  isMaterialBindingMode,
  interactiveBackdrop = false,
  materialPins,
  style,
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
}) => {
  const { t } = useI18n();
  const [dropHoverBindingId, setDropHoverBindingId] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activePinDragRef = useRef<{
    groupKey: string;
    bindingId?: string;
    pinId: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const activePinTargetDragRef = useRef<{ id: string } | null>(null);
  const mergeTargetRef = useRef<string | null>(null);
  const suppressClickRef = useRef(false);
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

  const normalizedStagePoint = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    };
  };

  const findNearestMergeTarget = (sourceBindingId: string | undefined, x: number, y: number): string | null => {
    if (!sourceBindingId || !onMergePins) return null;
    let bestId: string | null = null;
    let bestDist = 0.075;
    for (const g of pinGroups) {
      if (!g.bindingId || g.bindingId === sourceBindingId) continue;
      const d = Math.hypot(g.labelX - x, g.labelY - y);
      if (d < bestDist) {
        bestDist = d;
        bestId = g.bindingId;
      }
    }
    return bestId;
  };

  return (
    <div
      ref={stageRef}
      style={style}
      className={`absolute overflow-hidden ${
        interactiveBackdrop ? 'z-[29] cursor-crosshair' : 'z-[29] pointer-events-none'
      }`}
      onClick={(event) => {
        if (!interactiveBackdrop || !onPlacePin) return;
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (event.target !== event.currentTarget) return;
        const pt = normalizedStagePoint(event.clientX, event.clientY);
        if (!pt || pt.x < 0 || pt.x > 1 || pt.y < 0 || pt.y > 1) return;
        onPlacePin(pt.x, pt.y, event.ctrlKey || event.metaKey || event.shiftKey);
      }}
    >
      {/* Dashed Curved Pin Leader Lines */}
      {pinGroups.length > 0 && (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
        >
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
      )}

      {/* Draggable Arrowhead Target Handles */}
      {isMaterialBindingMode && materialPins.map((pin) => (
        <button
          key={`pin-target-${pin.id}`}
          type="button"
          title={t('拖动箭头尖端以微调指向位置', 'Drag arrowhead tip to fine-tune aim')}
          className="pointer-events-auto absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-red-500/90 shadow transition hover:scale-125"
          style={{
            left: `${pin.targetX * 100}%`,
            top: `${pin.targetY * 100}%`,
            width: pin.active ? 14 : 11,
            height: pin.active ? 14 : 11,
            cursor: 'move',
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            suppressClickRef.current = true;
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
          onPointerUp={() => {
            activePinTargetDragRef.current = null;
            window.setTimeout(() => { suppressClickRef.current = false; }, 0);
          }}
          onPointerCancel={() => {
            activePinTargetDragRef.current = null;
            suppressClickRef.current = false;
          }}
        />
      ))}

      {/* Unified Numbered Callout & Material Pin Cards */}
      {pinGroups.map((group) => {
        const isMergeTarget = Boolean(group.bindingId && mergeTargetBindingId === group.bindingId);
        const isDropTarget = Boolean(group.bindingId && dropHoverBindingId === group.bindingId);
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
              e.stopPropagation();
              if (group.bindingId && onSelectPin) {
                onSelectPin(group.bindingId);
              }
            }}
            onDragOver={(e) => {
              if (!group.bindingId || !onDropPinMaterial) return;
              if (Array.from(e.dataTransfer.types || []).includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'copy';
                if (dropHoverBindingId !== group.bindingId) setDropHoverBindingId(group.bindingId);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dropHoverBindingId === group.bindingId) {
                setDropHoverBindingId(null);
              }
            }}
            onDrop={(e) => {
              if (!group.bindingId || !onDropPinMaterial) return;
              setDropHoverBindingId(null);
              const file = Array.from(e.dataTransfer.files || []).find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name));
              if (!file) return;
              e.preventDefault();
              e.stopPropagation();
              onDropPinMaterial(group.bindingId, file);
            }}
            className={` absolute z-20 flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold text-white shadow-lg backdrop-blur-[2px] transition-transform ${
              isMergeTarget || isDropTarget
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
                  suppressClickRef.current = true;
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
                  window.setTimeout(() => { suppressClickRef.current = false; }, 0);
                }}
                onPointerCancel={() => {
                  activePinDragRef.current = null;
                  mergeTargetRef.current = null;
                  setMergeTargetBindingId(null);
                  suppressClickRef.current = false;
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
                onPointerDown={(e) => e.stopPropagation()}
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
    </div>
  );
};
