import { useEffect, useState } from 'react';
import { BookOpen, Loader2, Search, Trash2, Upload, X } from 'lucide-react';
import type { ResourceCategory, ResourceLibraryItem } from '../types';

const CATEGORIES: ReadonlyArray<{ id: 'all' | ResourceCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'texture', label: '材质贴图' },
  { id: 'furniture', label: '家具单品' },
  { id: 'style', label: '风格参考图' },
  { id: 'environment', label: '窗外景与灯光' },
];

interface Props {
  mode: 'background' | 'material';
  hasCurrentBackground?: boolean;
  onSelectFile(file: File, description?: string): Promise<void> | void;
  onUploadFromDisk(): void;
  onClearBackground?(): void;
  onClose(): void;
}

export function LibraryPickerModal({
  mode,
  hasCurrentBackground = false,
  onSelectFile,
  onUploadFromDisk,
  onClearBackground,
  onClose,
}: Props) {
  const [category, setCategory] = useState<'all' | ResourceCategory>(mode === 'background' ? 'environment' : 'texture');
  const [items, setItems] = useState<ResourceLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch('/api/desktop/library')
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        const all = Array.isArray(data.items) ? (data.items as ResourceLibraryItem[]) : [];
        const withImg = all.filter((i) => Boolean(i.imageUrl));
        setItems(withImg);
        // If default category has no items yet, automatically fall back to 'all'
        const defaultCat = mode === 'background' ? 'environment' : 'texture';
        if (withImg.length && !withImg.some((i) => i.category === defaultCat)) {
          setCategory('all');
        }
      })
      .catch(() => { if (alive) setError('读取本地资源库失败。'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [mode]);

  const filtered = items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    const kw = q.trim().toLowerCase();
    if (!kw) return true;
    return item.name.toLowerCase().includes(kw) || item.tags.some((t) => t.toLowerCase().includes(kw));
  });

  async function pick(item: ResourceLibraryItem) {
    if (!item.imageUrl || pickingId) return;
    setPickingId(item.id);
    setError('');
    try {
      const res = await fetch(item.imageUrl);
      if (!res.ok) throw new Error('无法读取资源库图片文件。');
      const blob = await res.blob();
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const file = new File([blob], `${item.name}.${ext}`, { type: blob.type || 'image/jpeg' });
      const description = item.promptText?.trim()
        || (item.tags.length ? `${item.name}（${item.tags.join('、')}）` : item.name);
      await onSelectFile(file, description);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '应用素材失败。');
    } finally {
      setPickingId(null);
    }
  }

  return (
    <div role="dialog" aria-modal="true" className="desktop-interface fixed inset-0 z-[110] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <section
        className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          background: 'var(--desktop-panel, #131316)',
          borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.12))',
          color: 'var(--desktop-text, #fafafa)',
        }}
      >
        <header
          className="flex items-center justify-between border-b px-6 py-4"
          style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.08))' }}
        >
          <div className="flex items-center gap-2.5">
            <BookOpen size={18} style={{ color: 'var(--desktop-muted, #a1a1aa)' }} />
            <h2 className="text-base font-semibold" style={{ color: 'var(--desktop-text, #fafafa)' }}>
              {mode === 'background' ? '从本地资源库选择背景图' : '从本地资源库选择材质贴图'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {mode === 'background' && hasCurrentBackground && onClearBackground && (
              <button type="button" className="secondary-button !py-1.5 text-xs" onClick={() => { onClearBackground(); onClose(); }}>
                <Trash2 size={13} /> 清除背景
              </button>
            )}
            <button type="button" className="primary-button !py-1.5 text-xs" onClick={() => { onClose(); onUploadFromDisk(); }}>
              <Upload size={13} /> 从电脑上传
            </button>
            <button type="button" aria-label="关闭" className="icon-button-small" onClick={onClose}><X size={16} /></button>
          </div>
        </header>

        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
          style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.06))' }}
        >
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className="rounded-full border px-3 py-1 text-xs font-medium transition"
                  style={active ? {
                    background: 'var(--desktop-accent, #ffffff)',
                    borderColor: 'var(--desktop-accent, #ffffff)',
                    color: 'var(--desktop-accent-text, #09090b)',
                  } : {
                    background: 'transparent',
                    borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.14))',
                    color: 'var(--desktop-muted, #a1a1aa)',
                  }}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--desktop-muted, #8e9099)' }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索素材名称或标签…"
              className="field-control !w-48 !py-1.5 !pl-8 text-xs"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {error && <p role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">{error}</p>}
          {loading ? (
            <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--desktop-muted, #8e9099)' }}><Loader2 size={15} className="animate-spin" /> 正在读取本地资源库…</p>
          ) : !filtered.length ? (
            <div
              className="rounded-xl border border-dashed p-10 text-center text-sm"
              style={{
                borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.16))',
                color: 'var(--desktop-muted, #8e9099)',
              }}
            >
              本地资源库当前分类暂无图片。可先在首页「资源库」上传常用材质与窗外景，或点击右上角「从电脑上传」。
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-3.5">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(pickingId)}
                  onClick={() => void pick(item)}
                  className="group flex flex-col overflow-hidden rounded-xl border text-left transition hover:opacity-95"
                  style={{
                    borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.1))',
                    background: 'var(--desktop-control, rgba(255, 255, 255, 0.03))',
                  }}
                >
                  <div className="relative h-28 w-full overflow-hidden bg-black/20">
                    <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover transition group-hover:scale-105" />
                    {pickingId === item.id && (
                      <div className="absolute inset-0 grid place-items-center bg-black/60">
                        <Loader2 size={18} className="animate-spin text-white" />
                      </div>
                    )}
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-xs font-medium" style={{ color: 'var(--desktop-text, #fafafa)' }} title={item.name}>{item.name}</div>
                    {item.tags.length > 0 && (
                      <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{item.tags.slice(0, 2).map((t) => `#${t}`).join(' ')}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
