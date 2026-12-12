import { useCallback, useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import type { ResourceCategory, ResourceLibraryItem } from '../types';

const VISUAL_CATEGORIES: ReadonlyArray<{ id: 'all' | ResourceCategory; label: string }> = [
  { id: 'all', label: '全部素材' },
  { id: 'texture', label: '材质贴图' },
  { id: 'furniture', label: '家具单品' },
  { id: 'style', label: '风格参考图' },
  { id: 'environment', label: '窗外景与灯光' },
];

const CAT_LABEL: Record<string, string> = {
  texture: '材质贴图',
  furniture: '家具单品',
  style: '风格参考图',
  environment: '窗外景与灯光',
};

interface Props {
  searchQuery?: string;
}

export function ResourceLibraryView({
  searchQuery = '',
}: Props) {
  const [category, setCategory] = useState<'all' | ResourceCategory>('all');
  const [items, setItems] = useState<ResourceLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [addCategory, setAddCategory] = useState<ResourceCategory>('texture');
  const [tagsText, setTagsText] = useState('');
  const [descriptionText, setDescriptionText] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const qs = category === 'all' ? '' : `?category=${encodeURIComponent(category)}`;
      const res = await fetch('/api/desktop/library' + qs);
      const data = await res.json();
      const all = Array.isArray(data.items) ? (data.items as ResourceLibraryItem[]) : [];
      setItems(all.filter((i) => i.category !== 'prompt_snippet'));
    } catch {
      setError('读取本地资源库失败。');
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => { void loadItems(); }, [loadItems]);

  const filtered = items.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().includes(q)
      || item.tags.some((t) => t.toLowerCase().includes(q));
  });

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 2800);
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('图片大小不能超过 10 MB。');
      return;
    }
    if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, ''));
    const reader = new FileReader();
    reader.onload = () => setImageDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !imageDataUrl || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/desktop/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          category: addCategory,
          tags: tagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          promptText: descriptionText.trim() || undefined,
          imageDataUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '添加素材失败。');
      setAddOpen(false);
      setName(''); setTagsText(''); setDescriptionText(''); setImageDataUrl('');
      await loadItems();
      flash('已保存到本机资源库！');
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加素材失败。');
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: ResourceLibraryItem) {
    if (!window.confirm(`删除素材「${item.name}」？`)) return;
    const res = await fetch(`/api/desktop/library/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    if (res.ok) {
      await loadItems();
      flash('已删除素材。');
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-10 py-10 text-zinc-100">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-white">资源库</h1>
          <p className="mt-1 text-sm text-zinc-400">你的本机私有仓库：管理材质贴图、家具单品、风格参考图与窗外景素材</p>
        </div>
      </div>

      <>
          <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {VISUAL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-full border px-4 py-1.5 text-[13px] transition ${
                    category === cat.id
                      ? 'border-white bg-white font-medium text-zinc-950'
                      : 'border-white/[0.1] bg-transparent text-zinc-400 hover:border-white/25 hover:text-zinc-100'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <button type="button" className="primary-button" onClick={() => setAddOpen(true)}>
              <Plus size={15} /> 上传素材
            </button>
          </div>

          {notice && <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{notice}</p>}
          {error && <p role="alert" className="mb-5 rounded-xl border border-red-400/25 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin" /> 正在加载素材…</p>
          ) : !filtered.length ? (
            <div className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
              当前分类暂无素材。点击「上传素材」保存常用材质贴图、家具单品照片（方便 AI 识别）或风格参考图。
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-5">
              {filtered.map((item) => (
                <article key={item.id} className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] transition hover:border-white/[0.18]">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt={item.name} className="h-40 w-full object-cover" />
                  ) : (
                    <div className="flex h-32 items-center justify-center bg-white/[0.02] text-zinc-600">
                      <ImageIcon size={24} />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-4">
                    <span className="mb-1 text-xs text-zinc-500">{CAT_LABEL[item.category] || item.category}</span>
                    <h3 className="truncate text-[14px] font-medium text-white" title={item.name}>{item.name}</h3>
                    {item.promptText && <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{item.promptText}</p>}
                    {item.tags.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs text-zinc-400">#{tag}</span>
                        ))}
                      </div>
                    )}
                    <div className="mt-auto flex justify-end pt-4">
                      <button type="button" className="secondary-button !px-2.5 !py-1 text-xs text-zinc-400 hover:!text-red-300" onClick={() => void removeItem(item)}>
                        <Trash2 size={13} /> 删除
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {addOpen && (
            <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
              <form onSubmit={(e) => void handleAdd(e)} className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[var(--desktop-card)] p-6 shadow-2xl">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-white">上传视觉素材到本地</h2>
                  <button type="button" className="icon-button-small" onClick={() => setAddOpen(false)}><X size={16} /></button>
                </div>
                <div className="grid gap-3.5">
                  <label className="field-label">
                    <span>分类</span>
                    <select className="field-control" value={addCategory} onChange={(e) => setAddCategory(e.target.value as ResourceCategory)}>
                      {VISUAL_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    <span>素材名称</span>
                    <input className="field-control" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：意式真皮沙发 / 白橡木地板贴图" />
                  </label>
                  <label className="field-label">
                    <span>选择图片（PNG / JPG / WebP，≤ 10 MB）</span>
                    <div className="flex items-center gap-2.5">
                      <label className="secondary-button cursor-pointer">
                        <Upload size={14} /> 选择图片
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
                      </label>
                      {imageDataUrl && <span className="text-xs text-zinc-300">已选择图片</span>}
                    </div>
                  </label>
                  <label className="field-label">
                    <span>标签（逗号分隔）</span>
                    <input className="field-control" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="木饰面, 客厅, 意式" />
                  </label>
                  <label className="field-label">
                    <span>材质 / 画面描述（选填，绑定材质时自动填入）</span>
                    <textarea className="field-control" rows={2} value={descriptionText} onChange={(e) => setDescriptionText(e.target.value)} placeholder="例如：哑光白橡木直纹护墙板，自然细腻木纹质感" />
                  </label>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                  <button type="button" className="secondary-button" onClick={() => setAddOpen(false)}>取消</button>
                  <button type="submit" className="primary-button" disabled={busy || !imageDataUrl}>{busy ? '保存中…' : '保存到本地'}</button>
                </div>
              </form>
            </div>
          )}
        </>
    </div>
  );
}
