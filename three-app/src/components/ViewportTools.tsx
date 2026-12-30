import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Brush, ChevronDown, ChevronUp, Eye, EyeOff, MapPin, Move, RotateCcw, Trash2, Undo2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { dedupeRootPaths, editHistory, emptyEdits, isSameOrDescendantPath } from '../lib/viewportEdits';
import type { Vector3Tuple, ViewportEdits, ViewportVisibility } from '../types';

export type ObjectChoice = { levels: {path:string; name:string}[]; at:number };
const emptyView: ViewportVisibility = {};

export function useViewportEditor(view: string, canPick: boolean, available: boolean) {
  const [state, dispatch] = useReducer(editHistory, {data:emptyEdits(), past:[]});
  const [choices, setChoices] = useState<ObjectChoice[]>([]);
  const [moving, setMoving] = useState(false);
  const visibility = state.data.views[view] ?? emptyView;
  const hidden = visibility.hidden ?? [];

  const targets = useMemo(() => {
    if (!canPick || !choices.length) return [];
    const active = choices.map((c) => c.levels[c.at]).filter(Boolean);
    const rootSet = new Set(dedupeRootPaths(active.map((a) => a.path)));
    const seen = new Set<string>();
    const out: { path: string; name: string }[] = [];
    for (const item of active) {
      if (rootSet.has(item.path) && !seen.has(item.path)) {
        seen.add(item.path);
        out.push(item);
      }
    }
    return out;
  }, [canPick, choices]);

  const choice = canPick && choices.length === 1 ? choices[0] : undefined;
  const target = targets[0];

  const cancel = useCallback(() => {
    setChoices([]);
    setMoving(false);
  }, []);
  useEffect(cancel, [view, cancel]);
  useEffect(()=>{if (!canPick) cancel();}, [canPick,cancel]);

  const reset = useCallback((value?:ViewportEdits) => {
    dispatch({type:'reset', value});
    cancel();
  }, [cancel]);

  const patch = useCallback((patchValue:ViewportVisibility) => dispatch({type:'visibility',view,patch:patchValue}),[view]);

  const setChoice = useCallback((next?: ObjectChoice) => {
    setChoices(next ? [next] : []);
  }, []);

  const hide = useCallback((pathOrPaths?: string | string[]) => {
    const raw = Array.isArray(pathOrPaths)
      ? pathOrPaths
      : typeof pathOrPaths === 'string'
        ? [pathOrPaths]
        : targets.map((t) => t.path);
    const roots = dedupeRootPaths(raw);
    if (!roots.length) return;
    patch({ hidden: [...new Set([...hidden, ...roots])] });
    cancel();
  }, [cancel, hidden, patch, targets]);

  const pick = useCallback((next: ObjectChoice, additive = false) => {
    if (!canPick || moving) return;
    const nextPath = next.levels[next.at]?.path;
    if (!nextPath) return;
    if (!additive) {
      setChoices([next]);
      return;
    }
    setChoices((prev) => {
      const hasOverlap = prev.some((c) => {
        const p = c.levels[c.at]?.path;
        return Boolean(p && (isSameOrDescendantPath(p, nextPath) || isSameOrDescendantPath(nextPath, p)));
      });
      if (hasOverlap) {
        return prev.filter((c) => {
          const p = c.levels[c.at]?.path;
          return !p || (!isSameOrDescendantPath(p, nextPath) && !isSameOrDescendantPath(nextPath, p));
        });
      }
      return [...prev, next];
    });
  }, [canPick, moving]);

  const remove = useCallback(() => {
    if (!targets.length) return;
    dispatch({ type: 'remove', paths: targets.map((t) => t.path) });
    cancel();
  }, [cancel, targets]);

  const undo = useCallback(() => {
    dispatch({type:'undo'});
    cancel();
  }, [cancel]);

  const move = useCallback((delta:Vector3Tuple) => {
    if (!targets.length) return;
    dispatch({ type: 'move', paths: targets.map((t) => t.path), delta });
  }, [targets]);

  return {
    data:state.data, canUndo:state.past.length>0, reset, undo, remove, move, cancel,
    view, visibility, hidden, patch, hide, available,
    target, targets, choice, choices, setChoice, moving:targets.length>0 && moving, setMoving,
    pick:canPick ? pick : undefined,
    restore:()=>{dispatch({type:'restore'});cancel();},
  };
}
export type ViewportEditor = ReturnType<typeof useViewportEditor>;

type EmbeddedProps = {
  editor: ViewportEditor;
  brushCount: number;
  noteCount: number;
  stopDrawing: () => void;
  disabled: boolean;
};

export function EmbeddedObjectActions({
  editor: e,
  brushCount,
  noteCount,
  stopDrawing,
  disabled,
}: EmbeddedProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ bottom: number; right: number }>({ bottom: 48, right: 24 });

  const { choice, targets } = e;
  const hasSelection = e.available && targets.length > 0;
  const count = targets.length;
  const { brushHidden, notesHidden } = e.visibility;
  const anyHidden = Boolean(brushHidden || notesHidden || e.hidden.length > 0);

  const toggleOverlay = (key: 'brushHidden' | 'notesHidden') => {
    if (!e.visibility[key]) stopDrawing();
    e.patch({ [key]: !e.visibility[key] });
  };

  const updateMenuPosition = useCallback(() => {
    const el = triggerWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const bottom = Math.max(8, window.innerHeight - rect.top + 6);
    const right = Math.max(8, Math.min(window.innerWidth - 208, window.innerWidth - rect.right));
    setMenuPos({ bottom, right });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const onLayout = () => updateMenuPosition();
    window.addEventListener('resize', onLayout);
    window.addEventListener('scroll', onLayout, true);
    return () => {
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('scroll', onLayout, true);
    };
  }, [open, updateMenuPosition, hasSelection, count]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      const node = event.target as Node;
      if (!triggerWrapRef.current?.contains(node) && !menuRef.current?.contains(node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [open]);

  useEffect(() => { setOpen(false); }, [e.view, disabled]);

  useEffect(() => {
    if (disabled) return;
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented
        || event.repeat
        || event.altKey
        || document.querySelector('dialog[open],[aria-modal="true"]')
        || (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable=true],[data-custom-select]'))
      ) return;
      if (event.key === 'Escape' && (open || e.targets.length)) {
        if (open) setOpen(false);
        else e.cancel();
      } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.code === 'KeyZ' && e.canUndo) {
        e.undo();
        setOpen(false);
      } else if (event.key === 'Delete' && e.targets.length && !event.ctrlKey && !event.metaKey) {
        e.remove();
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [e, open, disabled]);

  const btn = 'inline-flex h-6 items-center gap-1 rounded border border-white/10 bg-white/5 px-2 text-[11px] font-medium transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40';
  const row = 'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-[var(--three-hover-bg)] disabled:opacity-40';
  const stateBadge = (off: boolean | undefined, total: number) => (
    <span className="ml-auto flex items-center gap-1">
      {off ? t('显示', 'Show') : t('隐藏', 'Hide')} {total || ''}
      {off ? <Eye size={14} /> : <EyeOff size={14} />}
    </span>
  );

  const label = count > 1
    ? t(`已选 ${count} 项`, `${count} selected`)
    : (targets[0]?.name || t('已选物体', 'Selected'));

  const portalHost = typeof document !== 'undefined'
    ? (document.querySelector('.three-app-screen') ?? document.body)
    : null;

  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('物体与视图操作', 'Object and visibility actions')}>
      {hasSelection && (
        <>
          <span
            className="max-w-[110px] truncate rounded bg-emerald-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-200"
            title={e.moving ? t('在视口拖动平移 · 按住 Shift 上下升降', 'Drag in viewport to move · Hold Shift for height') : label}
          >
            {label}
          </span>
          {choice && choice.levels.length > 1 && (
            <>
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-35"
                title={t('选上一级组合', 'Select parent group')}
                disabled={disabled || choice.at === choice.levels.length - 1 || e.moving}
                onClick={() => e.setChoice({ ...choice, at: choice.at + 1 })}
              >
                <ChevronUp size={13} />
              </button>
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-white/5 hover:bg-white/10 disabled:opacity-35"
                title={t('选下一级零件', 'Select child part')}
                disabled={disabled || !choice.at || e.moving}
                onClick={() => e.setChoice({ ...choice, at: choice.at - 1 })}
              >
                <ChevronDown size={13} />
              </button>
            </>
          )}
        </>
      )}

      {e.available && (
        <button
          type="button"
          disabled={disabled || !hasSelection}
          aria-pressed={e.moving}
          title={
            !hasSelection
              ? t('先在视口点选物体（按住 Ctrl 可多选）后移动', 'Click an object in viewport first (Ctrl to multi-select)')
              : e.moving
                ? t('在视口拖动平移 · 按住 Shift 上下升降 · 点击完成', 'Drag to move · Hold Shift for height · Click when done')
                : t('拖动移动所选物体（Shift 上下升降）', 'Drag to move selected objects (Shift for vertical)')
          }
          className={e.moving
            ? 'inline-flex h-6 items-center gap-1 rounded border border-emerald-400/60 bg-emerald-400/20 px-2 text-[11px] font-semibold text-emerald-200'
            : btn}
          style={e.moving ? undefined : { color: 'var(--desktop-text, #fafafa)' }}
          onClick={() => e.setMoving(!e.moving)}
        >
          <Move size={12} />
          {e.moving ? t('完成移动', 'Done') : t('移动', 'Move')}
        </button>
      )}

      <div ref={triggerWrapRef} className="inline-flex items-center">
        {hasSelection ? (
          <div className={`inline-flex h-6 items-center overflow-hidden rounded border transition ${
            open || anyHidden ? 'border-emerald-400/50 bg-emerald-400/15' : 'border-white/10 bg-white/5'
          }`}>
            <button
              type="button"
              disabled={disabled}
              className="inline-flex h-full items-center gap-1 px-2 text-[11px] font-medium hover:bg-white/10 disabled:opacity-40"
              style={{ color: 'var(--desktop-text, #fafafa)' }}
              title={t('在当前视图隐藏所选物体', 'Hide selected objects in current view')}
              onClick={() => e.hide()}
            >
              <EyeOff size={12} />
              {t('隐藏', 'Hide')}
            </button>
            <span className="h-3.5 w-px bg-white/15" />
            <button
              type="button"
              disabled={disabled}
              aria-expanded={open}
              aria-label={t('展开隐藏菜单', 'Open visibility menu')}
              title={t('管理画笔、标注与已隐藏物体', 'Manage brush, callouts & hidden objects')}
              className="inline-flex h-full items-center justify-center px-1.5 hover:bg-white/10 disabled:opacity-40"
              style={{ color: 'var(--desktop-text, #fafafa)' }}
              onClick={() => setOpen((v) => !v)}
            >
              <ChevronUp size={12} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled}
            aria-expanded={open}
            aria-label={t('隐藏', 'Visibility')}
            title={t('管理当前视图的画笔、标注与隐藏物体', 'Manage brush, callouts & hidden objects in this view')}
            className={`inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-medium transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 ${
              open || anyHidden ? 'border-emerald-400/50 bg-emerald-400/15' : 'border-white/10 bg-white/5'
            }`}
            style={{ color: 'var(--desktop-text, #fafafa)' }}
            onClick={() => setOpen((v) => !v)}
          >
            {anyHidden ? <EyeOff size={12} /> : <Eye size={12} />}
            {t('隐藏', 'Hide')}
            {e.hidden.length > 0 && <span className="rounded bg-white/15 px-1 text-[10px] leading-tight">{e.hidden.length}</span>}
            <ChevronUp size={12} />
          </button>
        )}
      </div>

      {e.available && (
        <button
          type="button"
          disabled={disabled || !hasSelection}
          className={`${btn} ${hasSelection ? '!text-red-400' : ''}`}
          style={hasSelection ? undefined : { color: 'var(--desktop-text, #fafafa)' }}
          title={
            !hasSelection
              ? t('先在视口点选物体（按住 Ctrl 可多选）后删除', 'Click an object in viewport first (Ctrl to multi-select)')
              : t('从项目删除所选物体（可按 Ctrl+Z 撤销）', 'Delete selected objects from project (Ctrl+Z to undo)')
          }
          onClick={e.remove}
        >
          <Trash2 size={12} />
          {t('删除', 'Delete')}
        </button>
      )}

      <button
        type="button"
        disabled={disabled || !e.canUndo}
        aria-label={t('撤销', 'Undo')}
        title={t('撤销物体或隐藏操作 (Ctrl+Z)', 'Undo object or visibility change (Ctrl+Z)')}
        className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-white/5 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        style={{ color: 'var(--desktop-text, #fafafa)' }}
        onClick={() => { e.undo(); setOpen(false); }}
      >
        <Undo2 size={12} />
      </button>

      {hasSelection && (
        <button
          type="button"
          aria-label={t('取消选择', 'Deselect')}
          title={t('取消选择 (Esc)', 'Deselect (Esc)')}
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/10 bg-white/5 hover:bg-white/10"
          style={{ color: 'var(--desktop-text, #fafafa)' }}
          onClick={e.cancel}
        >
          <X size={12} />
        </button>
      )}

      {open && portalHost && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', bottom: menuPos.bottom, right: menuPos.right }}
          className="workbench-float z-[95] w-52 rounded-xl border p-1.5 shadow-2xl"
          role="group"
          aria-label={t('当前视图可见性', 'View visibility')}
        >
          <div className="workbench-muted px-2 py-1 text-[11px]">{t('仅当前视图', 'This view only')}</div>
          <button
            type="button"
            className={row}
            aria-pressed={!!brushHidden}
            disabled={!brushCount && !brushHidden}
            onClick={() => toggleOverlay('brushHidden')}
          >
            <Brush size={14} />{t('画笔', 'Brush')}{stateBadge(brushHidden, brushCount)}
          </button>
          <button
            type="button"
            className={row}
            aria-pressed={!!notesHidden}
            disabled={!noteCount && !notesHidden}
            onClick={() => toggleOverlay('notesHidden')}
          >
            <MapPin size={14} />{t('标注', 'Callouts')}{stateBadge(notesHidden, noteCount)}
          </button>
          {hasSelection && (
            <button
              type="button"
              className={row}
              onClick={() => { e.hide(); setOpen(false); }}
            >
              <Box size={14} />{t('隐藏所选物体', 'Hide selected')}<span className="ml-auto">{count}</span>
            </button>
          )}
          {e.hidden.length > 0 && (
            <button
              type="button"
              className={row}
              onClick={() => { e.patch({ hidden: [] }); setOpen(false); }}
            >
              <Eye size={14} />{t('显示隐藏的物体', 'Show hidden objects')} · {e.hidden.length}
            </button>
          )}
          {e.data.removed.length > 0 && e.available && (
            <button
              type="button"
              className={`${row} mt-1 border-t border-white/10`}
              onClick={() => { e.restore(); setOpen(false); }}
            >
              <RotateCcw size={14} />{t('恢复项目已删除物体', 'Restore deleted objects')} · {e.data.removed.length}
            </button>
          )}
        </div>,
        portalHost,
      )}
    </div>
  );
}
