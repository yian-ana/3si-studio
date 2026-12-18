import { useCallback, useEffect, useState } from 'react';
import { FolderPlus, Image as ImageIcon, Loader2, Plus, Trash2, Upload, X } from 'lucide-react';
import type { ResourceCategory, ResourceLibraryItem } from '../types';
import { useI18n } from '../lib/i18n';

interface Props {
  searchQuery?: string;
  projectId?: string | null;
  projectName?: string;
}

export function ResourceLibraryView({
  searchQuery = '',
  projectId = null,
  projectName = '',
}: Props) {
  const { t, tr } = useI18n();
  const [scope, setScope] = useState<'project' | 'global'>(projectId ? 'project' : 'global');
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

  const visualCategories: ReadonlyArray<{ id: 'all' | ResourceCategory; label: string }> = [
    { id: 'all', label: t('全部素材', 'All Assets') },
    { id: 'texture', label: t('材质贴图', 'Textures') },
    { id: 'furniture', label: t('家具单品', 'Furniture') },
    { id: 'style', label: t('风格参考图', 'Style Refs') },
    { id: 'environment', label: t('窗外景与灯光', 'Exterior & Light') },
  ];

  const catLabel: Record<string, string> = {
    texture: t('材质贴图', 'Textures'),
    furniture: t('家具单品', 'Furniture'),
    style: t('风格参考图', 'Style Refs'),
    environment: t('窗外景与灯光', 'Exterior & Light'),
  };

  useEffect(() => {
    setScope(projectId ? 'project' : 'global');
  }, [projectId]);

  const activeProjectId = scope === 'project' && projectId ? projectId : '';

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (category !== 'all') sp.set('category', category);
      if (activeProjectId) sp.set('projectId', activeProjectId);
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      const res = await fetch('/api/desktop/library' + qs);
      const data = await res.json();
      const all = Array.isArray(data.items) ? (data.items as ResourceLibraryItem[]) : [];
      setItems(all.filter((i) => i.category !== 'prompt_snippet'));
    } catch {
      setError(t('读取本地资源库失败。', 'Failed to load local asset library.'));
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, category, t]);

  useEffect(() => { void loadItems(); }, [loadItems]);

  const filtered = items.filter((item) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().includes(q)
      || item.tags.some((tag) => tag.toLowerCase().includes(q));
  });

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 2800);
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError(t('图片大小不能超过 10 MB。', 'Image size must not exceed 10 MB.'));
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
          ...(activeProjectId ? { projectId: activeProjectId } : {}),
          name: name.trim(),
          category: addCategory,
          tags: tagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          promptText: descriptionText.trim() || undefined,
          imageDataUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('添加素材失败。', 'Failed to save asset.'));
      setAddOpen(false);
      setName(''); setTagsText(''); setDescriptionText(''); setImageDataUrl('');
      await loadItems();
      flash(activeProjectId ? t('已保存到本项目专属材质库！', 'Saved to this project library!') : t('已保存到通用资源库！', 'Saved to global library!'));
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('添加素材失败。', 'Failed to save asset.'));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: ResourceLibraryItem) {
    if (!window.confirm(t(`删除素材「${item.name}」？`, `Delete asset "${item.name}"?`))) return;
    const qs = activeProjectId ? `?projectId=${encodeURIComponent(activeProjectId)}` : '';
    const res = await fetch(`/api/desktop/library/${encodeURIComponent(item.id)}${qs}`, { method: 'DELETE' });
    if (res.ok) {
      await loadItems();
      flash(t('已删除素材。', 'Asset deleted.'));
    }
  }

  async function copyItemToProject(item: ResourceLibraryItem) {
    if (!projectId || !item.imageUrl || busy) return;
    setBusy(true);
    try {
      const imgRes = await fetch(item.imageUrl);
      if (!imgRes.ok) throw new Error(t('无法读取原图', 'Unable to read image'));
      const blob = await imgRes.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read error'));
        reader.readAsDataURL(blob);
      });
      const saveRes = await fetch('/api/desktop/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          name: item.name,
          category: item.category,
          tags: item.tags,
          promptText: item.promptText,
          imageDataUrl: dataUrl,
        }),
      });
      if (!saveRes.ok) throw new Error(t('导入项目库失败', 'Failed to copy to project library'));
      flash(t(`已将「${item.name}」加入本项目材质库`, `Copied "${item.name}" to this project's library`));
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('导入失败', 'Copy failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-10 py-10 text-zinc-100">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-white">
            {activeProjectId ? t(`项目材质库 · ${projectName || '当前项目'}`, `Project Library · ${projectName || 'Current Project'}`) : t('通用资源库', 'Global Library')}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            {activeProjectId
              ? t('仅属于当前 .3si 项目的专属材质与参考素材，3SI Agent 绑定材质时会优先使用本项目库', 'Dedicated textures & references saved inside this .3si project — prioritized automatically by 3SI Agent')
              : t('跨项目复用的本机通用仓库：随时可将常用材质一键导入具体项目', 'Your global reusable local library for textures, furniture references, style guides, and exterior views')}
          </p>
        </div>
        {projectId && (
          <div className="inline-flex rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-1">
            <button
              type="button"
              onClick={() => setScope('project')}
              className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
                scope === 'project' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {t('本项目材质库', 'This Project')}
            </button>
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
                scope === 'global' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {t('通用资源库', 'Global Library')}
            </button>
          </div>
        )}
      </div>

      <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {visualCategories.map((cat) => (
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
          <Plus size={15} /> {t('上传素材', 'Upload Asset')}
        </button>
      </div>

      {notice && <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{notice}</p>}
      {error && <p role="alert" className="mb-5 rounded-xl border border-red-400/25 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin" /> {t('正在加载素材…', 'Loading assets…')}</p>
      ) : !filtered.length ? (
        <div className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
          {t(
            '当前分类暂无素材。点击「上传素材」保存常用材质贴图、家具单品照片（方便 AI 识别）或风格参考图。',
            'No assets in this category yet. Click "Upload Asset" to save reusable material swatches, furniture photos, or style references.',
          )}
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
                <span className="mb-1 text-xs text-zinc-500">{catLabel[item.category] || item.category}</span>
                <h3 className="truncate text-[14px] font-medium text-white" title={item.name}>{item.name}</h3>
                {item.promptText && <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{item.promptText}</p>}
                {item.tags.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {item.tags.slice(0, 3).map((tag) => (
                      <span key={tag} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs text-zinc-400">#{tag}</span>
                    ))}
                  </div>
                )}
                <div className="mt-auto flex items-center justify-end gap-2 pt-4">
                  {projectId && scope === 'global' && item.imageUrl && (
                    <button type="button" className="secondary-button !px-2.5 !py-1 text-xs text-zinc-200" onClick={() => void copyItemToProject(item)} disabled={busy}>
                      <FolderPlus size={13} /> {t('导入本项目', 'Add to Project')}
                    </button>
                  )}
                  <button type="button" className="secondary-button !px-2.5 !py-1 text-xs text-zinc-400 hover:!text-red-300" onClick={() => void removeItem(item)}>
                    <Trash2 size={13} /> {t('删除', 'Delete')}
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
              <h2 className="text-lg font-semibold text-white">{t('上传视觉素材到本地', 'Save Visual Asset Locally')}</h2>
              <button type="button" className="icon-button-small" onClick={() => setAddOpen(false)}><X size={16} /></button>
            </div>
            <div className="grid gap-3.5">
              <label className="field-label">
                <span>{t('分类', 'Category')}</span>
                <select className="field-control" value={addCategory} onChange={(e) => setAddCategory(e.target.value as ResourceCategory)}>
                  {visualCategories.filter((c) => c.id !== 'all').map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                <span>{t('素材名称', 'Asset Name')}</span>
                <input className="field-control" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('例如：意式真皮沙发 / 白橡木地板贴图', 'e.g. White Oak Veneer / Cognac Leather Sofa')} />
              </label>
              <label className="field-label">
                <span>{t('选择图片（PNG / JPG / WebP，≤ 10 MB）', 'Image File (PNG / JPG / WebP, ≤ 10 MB)')}</span>
                <div className="flex items-center gap-2.5">
                  <label className="secondary-button cursor-pointer">
                    <Upload size={14} /> {t('选择图片', 'Choose Image')}
                    <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
                  </label>
                  {imageDataUrl && <span className="text-xs text-zinc-300">{t('已选择图片', 'Image selected')}</span>}
                </div>
              </label>
              <label className="field-label">
                <span>{t('标签（逗号分隔）', 'Tags (comma-separated)')}</span>
                <input className="field-control" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder={t('木饰面, 客厅, 意式', 'oak, living room, matte')} />
              </label>
              <label className="field-label">
                <span>{t('材质 / 画面描述（选填，绑定材质时自动填入）', 'Material / Prompt Note (optional, auto-filled on bind)')}</span>
                <textarea className="field-control" rows={2} value={descriptionText} onChange={(e) => setDescriptionText(e.target.value)} placeholder={t('例如：哑光白橡木直纹护墙板，自然细腻木纹质感', 'e.g. Matte straight-grain white oak wall paneling')} />
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="secondary-button" onClick={() => setAddOpen(false)}>{t('取消', 'Cancel')}</button>
              <button type="submit" className="primary-button" disabled={busy || !imageDataUrl}>{busy ? t('保存中…', 'Saving…') : t('保存到本地', 'Save Locally')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
