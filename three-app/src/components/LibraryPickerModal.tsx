import { useEffect, useState } from 'react';
import { BookOpen, Loader2, Search, Trash2, Upload, X } from 'lucide-react';
import type { ResourceCategory, ResourceLibraryItem } from '../types';
import { useI18n } from '../lib/i18n';

interface Props {
  mode: 'background' | 'material';
  projectId?: string | null;
  hasCurrentBackground?: boolean;
  onSelectFile(file: File, description?: string): Promise<void> | void;
  onUploadFromDisk(): void;
  onClearBackground?(): void;
  onClose(): void;
}

export function LibraryPickerModal({
  mode,
  projectId = null,
  hasCurrentBackground = false,
  onSelectFile,
  onUploadFromDisk,
  onClearBackground,
  onClose,
}: Props) {
  const { t, tr } = useI18n();
  const [scope, setScope] = useState<'project' | 'global'>(projectId ? 'project' : 'global');
  const [category, setCategory] = useState<'all' | ResourceCategory>(mode === 'background' ? 'environment' : 'texture');
  const [items, setItems] = useState<ResourceLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const categories: ReadonlyArray<{ id: 'all' | ResourceCategory; label: string }> = [
    { id: 'all', label: t('全部', 'All') },
    { id: 'texture', label: t('材质贴图', 'Textures') },
    { id: 'furniture', label: t('家具单品', 'Furniture') },
    { id: 'style', label: t('风格参考图', 'Style Refs') },
    { id: 'environment', label: t('窗外景与灯光', 'Exterior & Light') },
  ];

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const qs = scope === 'project' && projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    fetch('/api/desktop/library' + qs)
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        const all = Array.isArray(data.items) ? (data.items as ResourceLibraryItem[]) : [];
        const withImg = all.filter((i) => Boolean(i.imageUrl));
        setItems(withImg);
        const defaultCat = mode === 'background' ? 'environment' : 'texture';
        if (withImg.length && !withImg.some((i) => i.category === defaultCat)) {
          setCategory('all');
        }
      })
      .catch(() => { if (alive) setError(t('读取本地资源库失败。', 'Failed to read local asset library.')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [mode, projectId, scope, t]);

  const filtered = items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    const kw = q.trim().toLowerCase();
    if (!kw) return true;
    return item.name.toLowerCase().includes(kw) || item.tags.some((tag) => tag.toLowerCase().includes(kw));
  });

  async function pick(item: ResourceLibraryItem) {
    if (!item.imageUrl || pickingId) return;
    setPickingId(item.id);
    setError('');
    try {
      const res = await fetch(item.imageUrl);
      if (!res.ok) throw new Error(t('无法读取资源库图片文件。', 'Unable to read library image file.'));
      const blob = await res.blob();
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const file = new File([blob], `${item.name}.${ext}`, { type: blob.type || 'image/jpeg' });
      const description = item.promptText?.trim()
        || (item.tags.length ? `${item.name} (${item.tags.join(', ')})` : item.name);
      await onSelectFile(file, description);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('应用素材失败。', 'Failed to apply library asset.'));
    } finally {
      setPickingId(null);
    }
  }

  return (
    <div role="dialog" aria-modal="true" className="desktop-interface fixed inset-0 z-[110] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <section
        className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          background: 'var(--desktop-card, #131316)',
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
              {mode === 'background'
                ? t('从本地资源库选择背景图', 'Pick Background from Library')
                : t('从本地资源库选择材质贴图', 'Pick Material Texture from Library')}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {projectId && (
              <div className="inline-flex rounded-lg border p-0.5 text-xs" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.12))' }}>
                <button
                  type="button"
                  onClick={() => setScope('project')}
                  className="rounded-md px-2.5 py-1 font-medium transition"
                  style={scope === 'project' ? { background: 'var(--desktop-text, #fff)', color: 'var(--desktop-surface, #09090b)' } : { color: 'var(--desktop-muted, #a1a1aa)' }}
                >
                  {t('本项目库', 'This Project')}
                </button>
                <button
                  type="button"
                  onClick={() => setScope('global')}
                  className="rounded-md px-2.5 py-1 font-medium transition"
                  style={scope === 'global' ? { background: 'var(--desktop-text, #fff)', color: 'var(--desktop-surface, #09090b)' } : { color: 'var(--desktop-muted, #a1a1aa)' }}
                >
                  {t('通用库', 'Global')}
                </button>
              </div>
            )}
            {mode === 'background' && hasCurrentBackground && onClearBackground && (
              <button type="button" className="secondary-button !py-1.5 text-xs" onClick={() => { onClearBackground(); onClose(); }}>
                <Trash2 size={13} /> {t('清除背景', 'Clear Background')}
              </button>
            )}
            <button type="button" className="primary-button !py-1.5 text-xs" onClick={() => { onClose(); onUploadFromDisk(); }}>
              <Upload size={13} /> {t('从电脑上传', 'Upload from Disk')}
            </button>
            <button type="button" aria-label={t('关闭', 'Close')} className="icon-button-small" onClick={onClose}><X size={16} /></button>
          </div>
        </header>

        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
          style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.06))' }}
        >
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className="rounded-full border px-3 py-1 text-xs font-medium transition"
                  style={active ? {
                    background: 'var(--desktop-text, #ffffff)',
                    borderColor: 'var(--desktop-text, #ffffff)',
                    color: 'var(--desktop-surface, #09090b)',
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
              placeholder={t('搜索素材名称或标签…', 'Search assets or tags…')}
              className="field-control !w-48 !py-1.5 !pl-8 text-xs"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {error && <p role="alert" className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">{error}</p>}
          {loading ? (
            <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--desktop-muted, #8e9099)' }}><Loader2 size={15} className="animate-spin" /> {t('正在读取本地资源库…', 'Loading local library…')}</p>
          ) : !filtered.length ? (
            <div
              className="rounded-xl border border-dashed p-10 text-center text-sm"
              style={{
                borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.16))',
                color: 'var(--desktop-muted, #8e9099)',
              }}
            >
              {t(
                '本地资源库当前分类暂无图片。可先在首页「资源库」上传常用材质与窗外景，或点击右上角「从电脑上传」。',
                'No images in this category yet. Upload reusable textures & backdrops under Home → Library, or click "Upload from Disk".',
              )}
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
                      <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>{item.tags.slice(0, 2).map((tag) => `#${tag}`).join(' ')}</div>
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
