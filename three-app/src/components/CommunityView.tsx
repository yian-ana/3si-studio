import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Search, Sparkles, Upload, X } from 'lucide-react';
import type { CommunityCategory, CommunityPost, DesktopSkill } from '../types';
import { SkillsView } from './SkillsView';

const CATEGORIES: ReadonlyArray<{ id: 'all' | CommunityCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'skill', label: '技能包' },
  { id: 'comfyui', label: 'ComfyUI 工作流' },
  { id: 'render_recipe', label: '效果图配方' },
];

const CAT_LABEL: Record<string, string> = {
  skill: '技能包',
  prompt: '技能包',
  comfyui: 'ComfyUI 工作流',
  render_recipe: '效果图配方',
  asset_pack: '效果图配方',
};

interface Props {
  searchQuery?: string;
  skills?: DesktopSkill[];
  activeSkillId?: string | null;
  onSelectActiveSkill?: (id: string | null) => void;
  onRefreshSkills?: () => Promise<void>;
  onSkillSaved?: () => void;
}

export function CommunityView({
  searchQuery = '',
  skills = [],
  activeSkillId = null,
  onSelectActiveSkill,
  onRefreshSkills,
  onSkillSaved,
}: Props) {
  const [section, setSection] = useState<'packs' | 'discover'>('packs');
  const [category, setCategory] = useState<'all' | CommunityCategory>('all');
  const [q, setQ] = useState(searchQuery);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [cloudConnected, setCloudConnected] = useState(true);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [submitOpen, setSubmitOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [subCategory, setSubCategory] = useState<CommunityCategory>('skill');
  const [description, setDescription] = useState('');
  const [contentText, setContentText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [coverDataUrl, setCoverDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setQ(searchQuery); }, [searchQuery]);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (category !== 'all') qs.set('category', category);
      if (q.trim()) qs.set('q', q.trim());
      const res = await fetch('/api/community/posts' + (qs.toString() ? `?${qs.toString()}` : ''));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '读取公社内容失败。');
      setPosts(Array.isArray(data.posts) ? data.posts : []);
      setCloudConnected(data.cloudConnected !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取公社内容失败。');
    } finally {
      setLoading(false);
    }
  }, [category, q]);

  useEffect(() => { void loadPosts(); }, [loadPosts]);

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3200);
  }

  async function markUsed(id: string) {
    await fetch(`/api/community/posts/${encodeURIComponent(id)}/use`, { method: 'POST' }).catch(() => {});
    setPosts((items) => items.map((p) => (p.id === id ? { ...p, downloadsCount: p.downloadsCount + 1 } : p)));
  }

  async function saveToLocal(post: CommunityPost) {
    if (post.category === 'comfyui') {
      const wfData = post.payload?.comfyWorkflow
        ?? (() => { try { return JSON.parse(post.payload?.prompt || ''); } catch { return null; } })();
      if (!wfData || typeof wfData !== 'object') {
        flash('该投稿暂不包含有效的 ComfyUI 工作流 JSON。');
        return;
      }
      const res = await fetch('/api/desktop/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: post.title, data: wfData }),
      });
      if (res.ok) {
        void markUsed(post.id);
        flash(`已在软件中启用工作流「${post.title}」，打开画布即可直接使用！`);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || '启用工作流失败。');
      }
      return;
    }
    const instructions = post.payload?.skill?.instructions
      || post.payload?.prompt
      || post.description;
    if (!instructions) { flash('该内容暂不包含可启用的指令或配方。'); return; }
    const res = await fetch('/api/desktop/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: post.payload?.skill?.name || post.title,
        description: post.description || `来自公社 · ${post.authorLabel}`,
        category: CAT_LABEL[post.category] || '公社精选',
        kind: post.payload?.skill?.kind || 'prompt',
        instructions,
        tags: post.payload?.tags || [],
        source: 'community',
      }),
    });
    if (res.ok) {
      void markUsed(post.id);
      onSkillSaved?.();
      await onRefreshSkills?.();
      flash(`已在软件中启用「${post.title}」，可在公社 → 技能包或 3SI Agent 中 @ 调用！`);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || '启用失败。');
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const tags = tagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      const payload: Record<string, unknown> = { tags };
      if (subCategory === 'comfyui') {
        try { payload.comfyWorkflow = JSON.parse(contentText); }
        catch { payload.prompt = contentText.trim(); }
      } else if (subCategory === 'skill') {
        payload.skill = { name: title.trim(), description: description.trim(), instructions: contentText.trim(), kind: 'prompt', tags };
      } else {
        payload.prompt = contentText.trim();
      }
      const res = await fetch('/api/community/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category: subCategory,
          description: description.trim(),
          coverDataUrl,
          payload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '投稿失败，请先登录 3SI Cloud 账号。');
      setSubmitOpen(false);
      setTitle(''); setDescription(''); setContentText(''); setTagsText(''); setCoverDataUrl('');
      flash(data.message || '投稿已提交，审核通过后将在公社展示！');
    } catch (err) {
      setError(err instanceof Error ? err.message : '投稿失败。');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCoverChange(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('封面图大小不能超过 2 MB。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setCoverDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  }

  return (
    <div className="mx-auto max-w-6xl px-10 py-10 text-zinc-100">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-white">公社</h1>
          <p className="mt-1 text-sm text-zinc-400">技能包与云端配方均限在 3SI 软件内直接使用，无需下载导出</p>
        </div>
        <div className="inline-flex rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-1">
          <button
            type="button"
            onClick={() => setSection('packs')}
            className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
              section === 'packs' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            技能包 ({skills.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('discover')}
            className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
              section === 'discover' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            云端广场
          </button>
        </div>
      </div>

      {section === 'packs' ? (
        <SkillsView
          embedded
          skills={skills}
          activeSkillId={activeSkillId}
          onSelectActive={(id) => onSelectActiveSkill?.(id)}
          onRefresh={async () => { await onRefreshSkills?.(); }}
          searchQuery={q}
        />
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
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
            <div className="flex items-center gap-2.5">
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="搜索技能包、工作流、配方…"
                  className="field-control !w-56 !pl-9 !py-2 text-[13px]"
                />
              </div>
              <button type="button" className="secondary-button" onClick={() => void loadPosts()} disabled={loading}>
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> 刷新
              </button>
              <button type="button" className="primary-button" onClick={() => setSubmitOpen(true)}>
                <Plus size={15} /> 投稿分享
              </button>
            </div>
          </div>

      {notice && <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{notice}</p>}
      {error && <p role="alert" className="mb-5 rounded-xl border border-red-400/25 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}
      {!cloudConnected && (
        <div className="mb-6 rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-4 text-sm text-zinc-400">
          当前为本机离线调试模式（未连接 3SI Cloud 线上公社）。正式版登录 3SI Cloud 后将自动同步云端技能与工作流。
        </div>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin" /> 正在加载公社内容…</p>
      ) : !posts.length ? (
        <div className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
          暂无匹配的公社内容。点击右上角「投稿分享」发布第一个技能或工作流，或在云端管理后台发布官方精选。
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-5">
          {posts.map((post) => (
            <article key={post.id} className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] transition hover:border-white/[0.18]">
              {post.coverUrl ? (
                <img src={post.coverUrl} alt={post.title} className="h-44 w-full object-cover" />
              ) : (
                <div className="flex h-32 items-center justify-center border-b border-white/[0.06] bg-white/[0.02] text-xs tracking-wider text-zinc-500">
                  {CAT_LABEL[post.category] || post.category}
                </div>
              )}
              <div className="flex flex-1 flex-col p-5">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs text-zinc-500">
                  <span className="rounded-md border border-white/10 px-2 py-0.5 text-zinc-300">{CAT_LABEL[post.category] || post.category}</span>
                  <span>{post.authorLabel} · {post.downloadsCount} 次使用</span>
                </div>
                <h3 className="text-[15px] font-semibold text-white">{post.title}</h3>
                {post.description && <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-zinc-400">{post.description}</p>}
                {post.payload?.tags && post.payload.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {post.payload.tags.slice(0, 4).map((tag) => (
                      <span key={tag} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs text-zinc-400">#{tag}</span>
                    ))}
                  </div>
                )}
                <div className="mt-auto flex flex-wrap gap-2 pt-5">
                  <button type="button" className="primary-button !py-1.5" onClick={() => void saveToLocal(post)}>
                    <Sparkles size={14} /> 在软件中使用
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {submitOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
          <form onSubmit={(e) => void handleSubmit(e)} className="w-full max-w-lg rounded-2xl border border-white/[0.12] bg-[var(--desktop-card)] p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">投稿到 3SI 公社</h2>
              <button type="button" className="icon-button-small" onClick={() => setSubmitOpen(false)}><X size={16} /></button>
            </div>
            <div className="grid gap-3.5">
              <label className="field-label">
                <span>标题</span>
                <input className="field-control" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：现代简约客厅·取消勾线写实技能" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="field-label">
                  <span>分类</span>
                  <select className="field-control" value={subCategory} onChange={(e) => setSubCategory(e.target.value as CommunityCategory)}>
                    {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  <span>标签（逗号分隔）</span>
                  <input className="field-control" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="奶油风, 客厅, 取消勾线" />
                </label>
              </div>
              <label className="field-label">
                <span>封面效果图（可选，≤ 2 MB）</span>
                <div className="flex items-center gap-2.5">
                  <label className="secondary-button cursor-pointer">
                    <Upload size={14} /> 选择图片
                    <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => handleCoverChange(e.target.files?.[0])} />
                  </label>
                  {coverDataUrl && <span className="text-xs text-zinc-300">已选择封面图</span>}
                </div>
              </label>
              <label className="field-label">
                <span>简介说明</span>
                <textarea className="field-control" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="简述适用场景、灯光或参数说明" />
              </label>
              <label className="field-label">
                <span>{subCategory === 'comfyui' ? 'ComfyUI 工作流 JSON' : subCategory === 'skill' ? '技能指令内容' : '效果图配方 / 提示词'}</span>
                <textarea className="field-control" rows={4} required value={contentText} onChange={(e) => setContentText(e.target.value)} placeholder="粘贴完整技能指令、提示词或 ComfyUI 工作流 JSON" />
              </label>
            </div>
            <div className="mt-6 flex items-center justify-between">
              <span className="text-xs text-zinc-500">投稿需经管理员审核通过后公开展示</span>
              <div className="flex gap-2">
                <button type="button" className="secondary-button" onClick={() => setSubmitOpen(false)}>取消</button>
                <button type="submit" className="primary-button" disabled={submitting}>{submitting ? '提交中…' : '提交审核'}</button>
              </div>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
}
