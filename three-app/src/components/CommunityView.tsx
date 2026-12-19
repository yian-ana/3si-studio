import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Plug, Plus, RefreshCw, Search, Sparkles, Upload, X } from 'lucide-react';
import type { CommunityCategory, CommunityPost, DesktopSkill } from '../types';
import { SkillsView } from './SkillsView';
import { desktop } from './DesktopSettings';
import { useI18n } from '../lib/i18n';

interface DccProviderStatus {
  provider: string;
  online?: boolean;
  sceneName?: string;
  version?: string;
  capabilities?: string[];
  lastSeenAt?: string;
}

interface Props {
  searchQuery?: string;
  skills?: DesktopSkill[];
  activeSkillId?: string | null;
  defaultSection?: 'packs' | 'discover' | 'connectors';
  onSelectActiveSkill?: (id: string | null) => void;
  onRefreshSkills?: () => Promise<void>;
  onSkillSaved?: () => void;
  onLaunchCanvasWorkflow?: (workflowId: string, meta?: { title?: string }) => void;
}

export function CommunityView({
  searchQuery = '',
  skills = [],
  activeSkillId = null,
  defaultSection = 'packs',
  onSelectActiveSkill,
  onRefreshSkills,
  onSkillSaved,
  onLaunchCanvasWorkflow,
}: Props) {
  const { t, tr } = useI18n();
  const [section, setSection] = useState<'packs' | 'discover' | 'connectors'>(defaultSection);
  const [dccProviders, setDccProviders] = useState<DccProviderStatus[]>([]);
  const [dccLoading, setDccLoading] = useState(false);
  const [dccInstalling, setDccInstalling] = useState(false);
  const [dccMessage, setDccMessage] = useState('');
  const [dccTesting, setDccTesting] = useState<string | null>(null);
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

  const categories: ReadonlyArray<{ id: 'all' | CommunityCategory; label: string }> = [
    { id: 'all', label: t('全部', 'All') },
    { id: 'skill', label: t('技能包', 'Skills') },
    { id: 'canvas_workflow', label: t('工作流', 'Workflows') },
    { id: 'render_recipe', label: t('效果图配方', 'Render Recipes') },
  ];

  const catLabel: Record<string, string> = {
    canvas_workflow: t('工作流', 'Workflow'),
    skill: t('技能包', 'Skill'),
    prompt: t('技能包', 'Skill'),
    comfyui: t('工作流', 'Workflow'),
    render_recipe: t('效果图配方', 'Render Recipe'),
    asset_pack: t('效果图配方', 'Render Recipe'),
  };

  const builtinFloorplanPost: CommunityPost = {
    id: 'official-floorplan-panel',
    authorLabel: '3SI 官方',
    category: 'canvas_workflow',
    title: t('彩平图工作流', 'Colored Floor Plan Workflow'),
    description: t(
      '单面板合并工作流：放入平面布局图与风格参考图，一键分析可编辑提示词，确认后直出高质量彩色平面图。',
      'All-in-one canvas panel: drop a floor plan & style reference, analyze editable prompt parameters, then render a colored floor plan.',
    ),
    payload: {
      canvasWorkflow: 'floorplan',
      tags: [t('彩平图', 'Floor Plan'), t('锁结构', 'Layout Lock'), t('官方精选', 'Official')],
    },
    status: 'approved',
    downloadsCount: 0,
    createdAt: '',
  };

  const visiblePosts = (() => {
    const hasFloorplanFromCloud = posts.some((p) => p.category === 'canvas_workflow' && p.payload?.canvasWorkflow === 'floorplan');
    const keyword = q.trim().toLowerCase();
    const matchesBuiltin = (category === 'all' || category === 'canvas_workflow')
      && (!keyword || `${builtinFloorplanPost.title} ${builtinFloorplanPost.description} 彩平 floorplan`.toLowerCase().includes(keyword));
    return !hasFloorplanFromCloud && matchesBuiltin ? [builtinFloorplanPost, ...posts] : posts;
  })();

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
      if (!res.ok) throw new Error(data.error || t('读取公社内容失败。', 'Failed to load community posts.'));
      setPosts(Array.isArray(data.posts) ? data.posts : []);
      setCloudConnected(data.cloudConnected !== false);
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('读取公社内容失败。', 'Failed to load community posts.'));
    } finally {
      setLoading(false);
    }
  }, [category, q, t, tr]);

  useEffect(() => { void loadPosts(); }, [loadPosts]);

  const loadDccStatus = useCallback(async () => {
    setDccLoading(true);
    try {
      const res = await fetch('/api/dcc/status');
      if (res.ok) {
        const data = await res.json() as { providers?: DccProviderStatus[] };
        setDccProviders(Array.isArray(data.providers) ? data.providers : []);
      }
    } catch {
      // Ignore transient bridge status polling errors
    } finally {
      setDccLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section !== 'connectors') return;
    void loadDccStatus();
    const timer = window.setInterval(() => { void loadDccStatus(); }, 4000);
    return () => window.clearInterval(timer);
  }, [section, loadDccStatus]);

  async function installAllConnectors() {
    if (!desktop?.installDccPlugins) {
      setDccMessage(t('请在 3SI 桌面客户端中使用一键安装插件。', 'One-click plugin install is available in the 3SI desktop app.'));
      return;
    }
    setDccInstalling(true);
    setDccMessage('');
    try {
      const res = await desktop.installDccPlugins();
      const okText = res.installed.length
        ? t(`已安装/更新到：${res.installed.join('、')}（重启对应软件后生效）`, `Installed/updated: ${res.installed.join(', ')} (restart 3D apps to apply)`)
        : t('未检测到已安装的 SketchUp / Blender / 3ds Max 目录', 'No SketchUp / Blender / 3ds Max installation found');
      const missText = res.notFound.length ? t(`；未检测到：${res.notFound.join('、')}`, `; not found: ${res.notFound.join(', ')}`) : '';
      setDccMessage(okText + missText);
    } catch (err) {
      setDccMessage(err instanceof Error ? tr(err.message) : t('插件安装失败。', 'Plugin installation failed.'));
    } finally {
      setDccInstalling(false);
    }
  }

  async function testConnector(provider: string) {
    setDccTesting(provider);
    setDccMessage('');
    try {
      const res = await fetch('/api/dcc/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, action: 'get_scene_info', params: {}, timeoutMs: 10000 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || t('连接测试失败。', 'Connection test failed.'));
      const count = data.data?.entityCount ?? data.data?.objectCount ?? 0;
      const sceneName = data.data?.sceneName || t('当前场景', 'Current Scene');
      setDccMessage(t(`测试成功：已连通 ${provider}（${sceneName}，共 ${count} 个对象），可直接让 3SI Agent 操控建模！`, `Connected to ${provider} (${sceneName}, ${count} objects). Ready for 3SI Agent modeling!`));
    } catch (err) {
      setDccMessage(err instanceof Error ? tr(err.message) : t('测试失败，请确认已更新插件并重启建模软件。', 'Test failed. Update plugins and restart the 3D app.'));
    } finally {
      setDccTesting(null);
    }
  }

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3200);
  }

  async function markUsed(id: string) {
    await fetch(`/api/community/posts/${encodeURIComponent(id)}/use`, { method: 'POST' }).catch(() => {});
    setPosts((items) => items.map((p) => (p.id === id ? { ...p, downloadsCount: p.downloadsCount + 1 } : p)));
  }

  async function saveToLocal(post: CommunityPost) {
    if (post.category === 'canvas_workflow' || post.payload?.canvasWorkflow) {
      if (!onLaunchCanvasWorkflow) {
        flash(t('请先打开一个项目，再从云端广场将工作流小面板放入无限画布。', 'Open a project first to place this workflow panel onto the Infinite Canvas.'));
        return;
      }
      if (post.id !== 'official-floorplan-panel') void markUsed(post.id);
      onLaunchCanvasWorkflow(post.payload?.canvasWorkflow || 'floorplan', { title: post.title });
      return;
    }
    if (post.category === 'comfyui') {
      const wfData = post.payload?.comfyWorkflow
        ?? (() => { try { return JSON.parse(post.payload?.prompt || ''); } catch { return null; } })();
      if (!wfData || typeof wfData !== 'object') {
        flash(t('该投稿暂不包含有效的 ComfyUI 工作流 JSON。', 'This post does not contain a valid ComfyUI workflow JSON.'));
        return;
      }
      const res = await fetch('/api/desktop/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: post.title, data: wfData }),
      });
      if (res.ok) {
        void markUsed(post.id);
        flash(t(`已在软件中启用工作流「${post.title}」，打开画布即可直接使用！`, `Enabled workflow "${post.title}" — ready on the Infinite Canvas!`));
      } else {
        const data = await res.json().catch(() => ({}));
        setError(tr(data.error) || t('启用工作流失败。', 'Failed to enable workflow.'));
      }
      return;
    }
    const instructions = post.payload?.skill?.instructions
      || post.payload?.prompt
      || post.description;
    if (!instructions) { flash(t('该内容暂不包含可启用的指令或配方。', 'This post does not include usable skill instructions.')); return; }
    const res = await fetch('/api/desktop/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: post.payload?.skill?.name || post.title,
        description: post.description || t(`来自公社 · ${post.authorLabel}`, `From Community · ${post.authorLabel}`),
        category: catLabel[post.category] || t('公社精选', 'Community Pick'),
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
      flash(t(`已在软件中启用「${post.title}」，可在公社 → 技能包或 3SI Agent 中 @ 调用！`, `Enabled "${post.title}" — invoke it with @ inside 3SI Agent!`));
    } else {
      const data = await res.json().catch(() => ({}));
      setError(tr(data.error) || t('启用失败。', 'Failed to enable skill.'));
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
      if (!res.ok) throw new Error(data.error || t('投稿失败，请先登录 3SI Cloud 账号。', 'Submission failed. Please sign in to 3SI Cloud first.'));
      setSubmitOpen(false);
      setTitle(''); setDescription(''); setContentText(''); setTagsText(''); setCoverDataUrl('');
      flash(tr(data.message) || t('投稿已提交，审核通过后将在公社展示！', 'Submitted! Your post will appear once reviewed.'));
    } catch (err) {
      setError(err instanceof Error ? tr(err.message) : t('投稿失败。', 'Submission failed.'));
    } finally {
      setSubmitting(false);
    }
  }

  function handleCoverChange(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError(t('封面图大小不能超过 2 MB。', 'Cover image must not exceed 2 MB.'));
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
          <h1 className="text-[26px] font-semibold tracking-tight text-white">{t('公社', 'Community')}</h1>
          <p className="mt-1 text-sm text-zinc-400">{t('技能包与云端配方均限在 3SI 软件内直接使用，无需下载导出', 'Discover & enable skills, render recipes, and workflows directly inside 3SI Studio')}</p>
        </div>
        <div className="inline-flex rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-1">
          <button
            type="button"
            onClick={() => setSection('packs')}
            className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
              section === 'packs' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {t('技能包', 'My Skills')} ({skills.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('discover')}
            className={`rounded-lg px-4 py-1.5 text-[13px] transition ${
              section === 'discover' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {t('云端广场', 'Discover')}
          </button>
          <button
            type="button"
            onClick={() => setSection('connectors')}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] transition ${
              section === 'connectors' ? 'bg-white font-medium text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Plug size={13} />
            {t('连接器', 'Connectors')}
            {dccProviders.some((p) => p.online) && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>
      </div>

      {section === 'connectors' ? (
        <div>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] p-5">
            <div>
              <h2 className="text-[15px] font-semibold text-white">{t('本机三维软件 AI 建模连接器', 'Local 3D Software AI Modeling Connectors')}</h2>
              <p className="mt-1 text-[13px] text-zinc-400">
                {t('安装并打开对应软件后，直接对右侧 3SI Agent 说话即可操控软件建墙、改尺寸、摆家具并自动抓图自检（支持原生 Ctrl+Z 一键撤销）。', 'Install plugins and open your 3D app — then chat with 3SI Agent to build models, edit dimensions, and auto-verify with viewport snapshots (full native Ctrl+Z undo).')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" className="secondary-button" onClick={() => void loadDccStatus()} disabled={dccLoading}>
                <RefreshCw size={14} className={dccLoading ? 'animate-spin' : ''} /> {t('刷新状态', 'Refresh')}
              </button>
              <button type="button" className="primary-button" onClick={() => void installAllConnectors()} disabled={dccInstalling}>
                {dccInstalling ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
                {t('一键安装 / 更新插件', 'Install / Update Plugins')}
              </button>
            </div>
          </div>

          {dccMessage && (
            <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{dccMessage}</p>
          )}

          <div className="grid grid-cols-3 gap-5">
            {([
              {
                id: 'sketchup',
                name: 'SketchUp',
                lang: 'Ruby · mm',
                desc: t('支持 Agent 直接用毫米单位创建群组、墙体、门窗、柜体与调整材质，并实时回传视口截图。', 'Agent models groups, walls, openings, cabinetry in mm via Ruby API and inspects viewport snapshots.'),
                hint: t('用法：点上方「一键安装/更新插件」→ 重启 SketchUp 即可自动在线待命。', 'Setup: Install/Update plugins above, then restart SketchUp to auto-connect.'),
              },
              {
                id: 'blender',
                name: 'Blender',
                lang: 'Python (bpy)',
                desc: t('支持 Agent 通过 bpy/bmesh 脚本建模、修改器、布置灯光与相机，自动写入撤销历史。', 'Agent creates meshes, modifiers, lights & cameras via bpy/bmesh with full undo support.'),
                hint: t('用法：安装后在 Blender 偏好设置 → 插件启用「3SI Studio 实时联动」即自动待命。', 'Setup: Enable "3SI Studio" add-on in Blender Preferences to auto-connect.'),
              },
              {
                id: '3ds-max',
                name: '3ds Max',
                lang: 'MAXScript',
                desc: t('支持 Agent 执行 MAXScript 建模与修改参数、读取场景对象列表并同步实时视口画面。', 'Agent runs MAXScript modeling commands, reads scene hierarchy, and captures live viewports.'),
                hint: t('用法：安装后重启 Max → 点顶部菜单「3SI → 实时视口联动」保持面板打开即在线。', 'Setup: Restart 3ds Max and open top menu "3SI -> Live Viewport" to stay online.'),
              },
            ] as const).map((card) => {
              const st = dccProviders.find((p) => p.provider === card.id);
              const online = Boolean(st?.online);
              return (
                <article key={card.id} className="flex flex-col rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] p-5 transition hover:border-white/[0.18]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-zinc-600'}`} />
                      <h3 className="text-[16px] font-semibold text-white">{card.name}</h3>
                    </div>
                    <span className="rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-zinc-400">{card.lang}</span>
                  </div>
                  <div className="mb-3 text-xs">
                    {online ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-400">
                        <CheckCircle2 size={13} />
                        {t(`已连接 · ${st?.sceneName || st?.version || '待命中'}`, `Connected · ${st?.sceneName || st?.version || 'Ready'}`)}
                      </span>
                    ) : (
                      <span className="text-zinc-500">{t('未连接（未检测到软件运行）', 'Offline (app not detected)')}</span>
                    )}
                  </div>
                  <p className="text-[13px] leading-relaxed text-zinc-300">{card.desc}</p>
                  <p className="mt-3 rounded-lg bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-zinc-400">{card.hint}</p>
                  <div className="mt-auto flex items-center gap-2 pt-4">
                    <button
                      type="button"
                      className={online ? 'primary-button !py-1.5' : 'secondary-button !py-1.5'}
                      disabled={!online || dccTesting === card.id}
                      onClick={() => void testConnector(card.id)}
                    >
                      {dccTesting === card.id ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                      {online ? t('测试连通性', 'Test Connection') : t('等待软件打开', 'Waiting for App')}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : section === 'packs' ? (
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
              {categories.map((cat) => (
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
                  placeholder={t('搜索技能包、工作流、配方…', 'Search skills, workflows, recipes…')}
                  className="field-control !w-56 !pl-9 !py-2 text-[13px]"
                />
              </div>
              <button type="button" className="secondary-button" onClick={() => void loadPosts()} disabled={loading}>
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {t('刷新', 'Refresh')}
              </button>
              <button type="button" className="primary-button" onClick={() => setSubmitOpen(true)}>
                <Plus size={15} /> {t('投稿分享', 'Share Post')}
              </button>
            </div>
          </div>

          {notice && <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{notice}</p>}
          {error && <p role="alert" className="mb-5 rounded-xl border border-red-400/25 bg-red-400/5 px-4 py-3 text-sm text-red-200">{error}</p>}
          {!cloudConnected && (
            <div className="mb-6 rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-4 text-sm text-zinc-400">
              {t('当前为本机离线调试模式（未连接 3SI Cloud 线上公社）。登录 3SI Cloud 后将自动同步云端技能与工作流。', 'Offline mode — sign in to 3SI Cloud to browse and sync community skills & workflows.')}
            </div>
          )}

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin" /> {t('正在加载公社内容…', 'Loading community posts…')}</p>
          ) : !visiblePosts.length ? (
            <div className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
              {t('暂无匹配的公社内容。点击右上角「投稿分享」发布第一个技能或工作流。', 'No matching community posts yet. Click "Share Post" to publish the first skill or recipe.')}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-5">
              {visiblePosts.map((post) => (
                <article key={post.id} className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] transition hover:border-white/[0.18]">
                  {post.coverUrl ? (
                    <img src={post.coverUrl} alt={post.title} className="h-44 w-full object-cover" />
                  ) : (
                    <div className="flex h-32 items-center justify-center border-b border-white/[0.06] bg-white/[0.02] text-xs tracking-wider text-zinc-500">
                      {catLabel[post.category] || post.category}
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-5">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-zinc-500">
                      <span className="rounded-md border border-white/10 px-2 py-0.5 text-zinc-300">{catLabel[post.category] || post.category}</span>
                      <span>{post.authorLabel} · {t(`${post.downloadsCount} 次使用`, `${post.downloadsCount} uses`)}</span>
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
                        <Sparkles size={14} /> {post.category === 'canvas_workflow' ? t('立即使用', 'Use Now') : t('在软件中使用', 'Enable in Studio')}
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
                  <h2 className="text-lg font-semibold text-white">{t('投稿到 3SI 公社', 'Share to 3SI Community')}</h2>
                  <button type="button" className="icon-button-small" onClick={() => setSubmitOpen(false)}><X size={16} /></button>
                </div>
                <div className="grid gap-3.5">
                  <label className="field-label">
                    <span>{t('标题', 'Title')}</span>
                    <input className="field-control" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('例如：现代简约客厅·取消勾线写实技能', 'e.g. Modern Minimalist Living Room Photoreal Recipe')} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="field-label">
                      <span>{t('分类', 'Category')}</span>
                      <select className="field-control" value={subCategory} onChange={(e) => setSubCategory(e.target.value as CommunityCategory)}>
                        {categories.filter((c) => c.id !== 'all').map((c) => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field-label">
                      <span>{t('标签（逗号分隔）', 'Tags (comma-separated)')}</span>
                      <input className="field-control" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder={t('奶油风, 客厅, 取消勾线', 'minimalist, living room, daylight')} />
                    </label>
                  </div>
                  <label className="field-label">
                    <span>{t('封面效果图（可选，≤ 2 MB）', 'Cover Image (optional, ≤ 2 MB)')}</span>
                    <div className="flex items-center gap-2.5">
                      <label className="secondary-button cursor-pointer">
                        <Upload size={14} /> {t('选择图片', 'Choose Image')}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => handleCoverChange(e.target.files?.[0])} />
                      </label>
                      {coverDataUrl && <span className="text-xs text-zinc-300">{t('已选择封面图', 'Cover selected')}</span>}
                    </div>
                  </label>
                  <label className="field-label">
                    <span>{t('简介说明', 'Summary')}</span>
                    <textarea className="field-control" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('简述适用场景、灯光或参数说明', 'Briefly describe best use cases, lighting, or settings')} />
                  </label>
                  <label className="field-label">
                    <span>{subCategory === 'comfyui' ? t('ComfyUI 工作流 JSON', 'ComfyUI Workflow JSON') : subCategory === 'skill' ? t('技能指令内容', 'Skill Instructions') : t('效果图配方 / 提示词', 'Render Recipe / Prompt')}</span>
                    <textarea className="field-control" rows={4} required value={contentText} onChange={(e) => setContentText(e.target.value)} placeholder={t('粘贴完整技能指令、提示词或 ComfyUI 工作流 JSON', 'Paste full skill instructions, prompt, or ComfyUI workflow JSON')} />
                  </label>
                </div>
                <div className="mt-6 flex items-center justify-between">
                  <span className="text-xs text-zinc-500">{t('投稿需经管理员审核通过后公开展示', 'Posts appear publicly after moderation approval')}</span>
                  <div className="flex gap-2">
                    <button type="button" className="secondary-button" onClick={() => setSubmitOpen(false)}>{t('取消', 'Cancel')}</button>
                    <button type="submit" className="primary-button" disabled={submitting}>{submitting ? t('提交中…', 'Submitting…') : t('提交审核', 'Submit')}</button>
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
