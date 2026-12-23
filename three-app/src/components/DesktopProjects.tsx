import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen, Bot, Box, Check, ChevronsUpDown, Copy, ExternalLink, Folder, Loader2, LogOut, MessageSquare,
  PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Star, Users, X,
} from 'lucide-react';
import type { DesktopSkill, ProjectSummary } from '../types';
import type { TrialStatus } from './TrialAccount';
import { CommunityView } from './CommunityView';
import { ResourceLibraryView } from './ResourceLibraryView';
import { LanguageToggleButton, useI18n } from '../lib/i18n';

let surveyStartupHandled = false;

export type HomeTab = 'projects' | 'community' | 'library';

interface Props {
  projects: ProjectSummary[];
  loading: boolean;
  error: string | null;
  onRetry(): void;
  defaultFolder?: string;
  onCreate(name: string, parentToken?: string): Promise<void>;
  onOpen(id: string): Promise<void>;
  onOpenFromDisk(): Promise<void>;
  onChooseParent(): Promise<{ token: string; folder: string } | null>;
  onResolveSkpParent?(file: File): Promise<{ token: string; folder: string } | null>;
  onOpenFolder(id: string): Promise<void>;
  onRename(project: ProjectSummary, name: string): Promise<void>;
  onDelete(project: ProjectSummary): Promise<void>;
  onSettings(): void;
  accountButton?: ReactNode;
  trialStatus?: TrialStatus;
  onOpenCloudAccount?(): void;
  onDisconnectCloudAccount?(): Promise<void>;
  onAgent(): void;
  agentOpen: boolean;
  importBusy: boolean;
  onImportSkp?: (file: File, parentToken?: string) => Promise<void>;
  skills: DesktopSkill[];
  activeSkillId: string | null;
  onSelectActiveSkill(id: string | null): void;
  onRefreshSkills(): Promise<void>;
  activeTab?: HomeTab;
  onTabChange?(tab: HomeTab): void;
}

export function DesktopProjects({
  projects, loading, error, onRetry, defaultFolder, onCreate, onOpen,
  onOpenFromDisk, onChooseParent, onResolveSkpParent, onOpenFolder, onRename, onDelete,
  onSettings, accountButton, trialStatus, onOpenCloudAccount, onDisconnectCloudAccount, onAgent, agentOpen, importBusy, onImportSkp,
  skills, activeSkillId, onSelectActiveSkill, onRefreshSkills,
  activeTab: controlledTab, onTabChange,
}: Props) {
  const { t, tr } = useI18n();
  const picker = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [internalTab, setInternalTab] = useState<HomeTab>('projects');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: HomeTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const survey: any = undefined;
  const [surveyEntry, setSurveyEntry] = useState<{ title: string; initial?: boolean } | null>(null);
  const [showSurvey, setShowSurvey] = useState(false);
  useEffect(() => {
    let active = true;
    survey?.list().then(entry => {
      if (!active) return;
      setSurveyEntry(entry);
      if (entry?.initial && !surveyStartupHandled) {
        surveyStartupHandled = true;
        setShowSurvey(true);
      }
    }).catch(error => console.error('量房项目读取失败', error));
    return () => { active = false; };
  }, [survey]);
  const [editor, setEditor] = useState<'new' | ProjectSummary | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [location, setLocation] = useState<{ token: string; folder: string } | null>(null);
  const [actionError, setActionError] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contacts, setContacts] = useState({
    wechat: '_3SIstudio',
    email: '1252710797@qq.com',
    bilibiliUrl: 'https://space.bilibili.com/503376357',
    youtubeUrl: 'https://www.youtube.com/@3SIStudio',
    discordUrl: 'https://discord.gg/fzwMJQ85wz',
    githubDiscussionsUrl: 'https://github.com/yian-ana/3si-studio/discussions',
  });
  const [copiedContact, setCopiedContact] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [fbCategory, setFbCategory] = useState<'bug' | 'suggestion' | 'billing' | 'other'>('suggestion');
  const [fbContent, setFbContent] = useState('');
  const [fbContact, setFbContact] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbMessage, setFbMessage] = useState('');
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [accountMenuOpen]);

  const desktopApi = (window as Window & {
    threesiDesktop?: {
      openExternalUrl?(url: string): Promise<void>;
      submitFeedback?(payload: { authorLabel?: string; category: string; content: string; contact?: string }): Promise<{ ok: boolean }>;
    };
  }).threesiDesktop;
  const cloudActive = trialStatus?.license?.state === 'active';
  const accountDisplayName = cloudActive
    ? (trialStatus?.license?.username || trialStatus?.license?.email || t('3SI 用户', '3SI User'))
    : t('3SI 账号（可选）', '3SI Account (Optional)');
  const accountAvatarChar = cloudActive
    ? (trialStatus?.license?.username || trialStatus?.license?.email || '3')[0].toUpperCase()
    : '3';
  const accountSubtext = cloudActive
    ? (trialStatus?.license?.email || t(`余额 ${trialStatus?.license?.balancePoints ?? 0} 积分`, `Balance: ${trialStatus?.license?.balancePoints ?? 0} pts`))
    : t('本地功能免登可用', 'Local features work without sign-in');

  useEffect(() => {
    if (!contactOpen) return;
    let active = true;
    fetch('https://3sicloud.yiandesign.cc/api/3si/public/models', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.contacts) return;
        setContacts((prev) => ({ ...prev, ...data.contacts }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [contactOpen]);

  function copyContactText(key: string, value: string) {
    if (!value) return;
    const markCopied = () => {
      setCopiedContact(key);
      setTimeout(() => setCopiedContact((cur) => (cur === key ? '' : cur)), 1800);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(value).then(markCopied).catch(() => {
        const el = document.createElement('textarea');
        el.value = value;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        markCopied();
      });
      return;
    }
    const el = document.createElement('textarea');
    el.value = value;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);
    markCopied();
  }

  async function handleSubmitFeedback() {
    if (!fbContent.trim()) {
      setFbMessage(t('请先填写反馈内容。', 'Please enter your feedback first.'));
      return;
    }
    setFbBusy(true);
    setFbMessage('');
    try {
      const authorLabel = cloudActive
        ? (trialStatus?.license?.email || trialStatus?.license?.username || '3SI User')
        : 'Desktop Guest';
      if (desktopApi?.submitFeedback) {
        await desktopApi.submitFeedback({
          authorLabel,
          category: fbCategory,
          content: fbContent.trim(),
          contact: fbContact.trim(),
        });
      } else {
        const res = await fetch('https://3sicloud.yiandesign.cc/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            authorLabel,
            category: fbCategory,
            content: fbContent.trim(),
            contact: fbContact.trim(),
          }),
        });
        if (!res.ok) throw new Error(t('提交失败，请稍后重试。', 'Submission failed. Please try again later.'));
      }
      setFbContent('');
      setFbMessage(t('已提交！感谢你的反馈，我们会在后台第一时间查看。', 'Submitted! Thank you for your feedback.'));
    } catch (err) {
      setFbMessage(err instanceof Error ? tr(err.message) : t('提交失败，请检查网络连接。', 'Submission failed. Please check your network.'));
    } finally {
      setFbBusy(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSidebarOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function perform(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try { await operation(); }
    catch (err) { setActionError(err instanceof Error ? tr(err.message) : t('项目操作失败。', 'Project action failed.')); }
    finally { setBusy(false); }
  }

  function prepareImport(files: FileList) {
    const file = files[0];
    if (files.length !== 1 || !/\.skp$/i.test(file?.name ?? '')) {
      setActionError(t('请一次选择一个 .skp 文件。', 'Please select one .skp file at a time.'));
      return;
    }
    setActiveTab('projects');
    setActionError('');
    setEditor(null);
    setLocation(null);
    setImportFile(file);
    if (onResolveSkpParent) {
      void onResolveSkpParent(file).then((detected) => {
        if (detected) setLocation(detected);
      }).catch(() => {});
    }
  }

  const filteredProjects = projects.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || (p.storageFolder || '').toLowerCase().includes(q);
  });

  const folderControl = (
    <div className="min-w-0 flex-1">
      <div className="mb-1.5 text-xs text-zinc-400">{t('保存位置', 'Save Location')}</div>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm text-zinc-200" title={location?.folder ?? defaultFolder}>{location?.folder ?? defaultFolder ?? t('默认项目保存位置', 'Default project folder')}</span>
        <button type="button" className="secondary-button shrink-0" disabled={busy} onClick={() => void perform(async () => {
          const selected = await onChooseParent();
          if (selected) setLocation(selected);
        })}>{t('更改位置', 'Change')}</button>
        {location && <button type="button" className="secondary-button shrink-0" disabled={busy} onClick={() => setLocation(null)}>{t('使用默认', 'Use Default')}</button>}
      </div>
    </div>
  );

  const navItems: ReadonlyArray<{ id: HomeTab; label: string; Icon: typeof Folder; badge?: number }> = [
    { id: 'projects', label: t('项目', 'Projects'), Icon: Folder, badge: (projects.length + Number(!!surveyEntry)) || undefined },
    { id: 'community', label: t('公社', 'Community'), Icon: Users },
    { id: 'library', label: t('资源库', 'Library'), Icon: BookOpen },
  ];

  
  const surveyMatch = surveyEntry && (surveyEntry.title + ' 量房 原始结构 平面').includes(searchQuery.trim());
  return (
    <div
      className="desktop-interface desktop-studio-shell flex h-full flex-col bg-[var(--desktop-surface)]"
      ref={(node) => { if (node) node.inert = importBusy; }}
      onDragOver={(event) => { if (onImportSkp) event.preventDefault(); }}
      onDrop={(event) => { if (onImportSkp) { event.preventDefault(); if (!busy && !loading && !importBusy) prepareImport(event.dataTransfer.files); } }}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[var(--desktop-sidebar)] px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label={sidebarOpen ? t('收起侧边栏', 'Collapse sidebar') : t('展开侧边栏', 'Expand sidebar')}
            className="icon-button-small"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <strong className="flex items-center gap-2 text-sm font-semibold tracking-tight text-white">
            <span className="grid h-6 w-6 place-items-center rounded-[6px] bg-[#f5f5f7] text-[10px] font-bold tracking-tight text-black">3SI</span>
            <span>3SI Studio</span>
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <LanguageToggleButton />
          {accountButton}
          <button type="button" className="secondary-button" onClick={onAgent} disabled={busy || loading} aria-expanded={agentOpen}>
            <Bot size={15} /> Ask 3SI
          </button>
          <button type="button" className="secondary-button" onClick={onSettings}>
            <Settings size={15} /> {t('设置', 'Settings')}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <aside className="flex w-64 shrink-0 flex-col border-r border-white/[0.08] bg-[var(--desktop-sidebar)] px-3.5 py-4 text-zinc-200">
            <div className="relative mb-5">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('搜索…', 'Search…')}
                aria-label={t('全局搜索', 'Global search')}
                className="w-full rounded-lg border border-white/[0.1] bg-white/[0.03] py-2 pl-9 pr-14 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[11px] text-zinc-500">
                Ctrl K
              </kbd>
            </div>

            <nav aria-label={t('主导航', 'Main Navigation')} className="grid gap-1">
              {navItems.map(({ id, label, Icon, badge }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] transition ${
                      active
                        ? 'bg-white/[0.1] font-medium text-white'
                        : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                    }`}
                  >
                    <Icon size={17} className="shrink-0" />
                    <span className="flex-1 truncate">{label}</span>
                    {badge !== undefined && <span className="text-xs text-zinc-500">{badge}</span>}
                  </button>
                );
              })}
            </nav>

            <div className="mb-2 mt-7 px-3 text-xs font-medium tracking-wide text-zinc-500">{t('我的项目', 'MY PROJECTS')}</div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
              {surveyEntry && <button type="button" disabled={busy} onClick={() => setShowSurvey(true)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-zinc-400 hover:bg-white/[0.05]">
                <Folder size={14} />{surveyEntry.title}
              </button>}
              {projects.length === 0 && !surveyEntry ? (
                <p className="px-3 text-[13px] text-zinc-600">{t('暂无项目', 'No projects yet')}</p>
              ) : (
                <div className="grid gap-0.5">
                  {projects.slice(0, 20).map((project) => (
                    <button
                      key={project.id}
                      type="button"
                      disabled={busy || project.storageMissing}
                      onClick={() => void perform(() => onOpen(project.id))}
                      title={project.name}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-zinc-400 transition hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
                    >
                      <Folder size={14} className="shrink-0 text-zinc-600" />
                      <span className="truncate">{project.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div ref={accountMenuRef} className="relative mt-3 pt-3" style={{ borderTop: '1px solid var(--desktop-border)' }}>
              {accountMenuOpen && (
                <div
                  className="absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden rounded-xl p-2 shadow-2xl"
                  style={{
                    background: 'var(--desktop-card)',
                    border: '1px solid var(--desktop-border)',
                    color: 'var(--desktop-text)',
                  }}
                >
                  <div className="mb-2 rounded-lg p-2.5" style={{ background: 'var(--desktop-control)' }}>
                    <div className="flex items-center gap-2.5">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        style={{ background: 'var(--desktop-active)', color: 'var(--desktop-text)' }}
                      >
                        {accountAvatarChar}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold" style={{ color: 'var(--desktop-text)' }}>{accountDisplayName}</div>
                        <div className="truncate text-[11px]" style={{ color: 'var(--desktop-muted)' }}>{accountSubtext}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="secondary-button mt-2.5 w-full justify-center text-xs"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        if (cloudActive && desktopApi?.openExternalUrl) {
                          void desktopApi.openExternalUrl('https://3sicloud.yiandesign.cc/account');
                        } else {
                          onOpenCloudAccount?.();
                        }
                      }}
                    >
                      {cloudActive ? t('个人主页 / 积分中心', 'Account & Credits Console') : t('登录 3SI 账号', 'Sign in to 3SI')}
                    </button>
                  </div>
                  <div className="space-y-0.5 text-[13px]">
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                      style={{ color: 'var(--desktop-text)' }}
                      onClick={() => { setAccountMenuOpen(false); onSettings(); }}
                    >
                      <Settings size={15} style={{ color: 'var(--desktop-muted)' }} />
                      <span>{t('设置', 'Settings')}</span>
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                      style={{ color: 'var(--desktop-text)' }}
                      onClick={() => { setAccountMenuOpen(false); setContactOpen(true); }}
                    >
                      <Users size={15} style={{ color: 'var(--desktop-muted)' }} />
                      <span>{t('加入社群 / 联系我们', 'Community & Contact')}</span>
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                      style={{ color: 'var(--desktop-text)' }}
                      onClick={() => {
                        setAccountMenuOpen(false);
                        const url = 'https://github.com/yian-ana/3si-studio';
                        if (desktopApi?.openExternalUrl) void desktopApi.openExternalUrl(url);
                        else window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                    >
                      <Star size={15} style={{ color: 'var(--desktop-muted)' }} />
                      <span>{t('GitHub 点亮星星', 'Star on GitHub')}</span>
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                      style={{ color: 'var(--desktop-text)' }}
                      onClick={() => { setAccountMenuOpen(false); setFbMessage(''); setFeedbackOpen(true); }}
                    >
                      <MessageSquare size={15} style={{ color: 'var(--desktop-muted)' }} />
                      <span>{t('反馈', 'Feedback')}</span>
                    </button>
                    {cloudActive && onDisconnectCloudAccount && (
                      <>
                        <div className="my-1" style={{ borderTop: '1px solid var(--desktop-border)' }} />
                        <button
                          type="button"
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                          style={{ color: 'var(--desktop-muted)' }}
                          onClick={() => { setAccountMenuOpen(false); void onDisconnectCloudAccount(); }}
                        >
                          <LogOut size={15} />
                          <span>{t('退出登录', 'Sign Out')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((open) => !open)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--desktop-hover)]"
                >
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    style={{ background: 'var(--desktop-active)', color: 'var(--desktop-text)' }}
                  >
                    {accountAvatarChar}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium" style={{ color: 'var(--desktop-text)' }}>{accountDisplayName}</div>
                  </div>
                  <ChevronsUpDown size={14} className="shrink-0" style={{ color: 'var(--desktop-muted)' }} />
                </button>
                <button
                  type="button"
                  aria-label={t('设置', 'Settings')}
                  onClick={onSettings}
                  className="icon-button-small shrink-0"
                >
                  <Settings size={15} />
                </button>
              </div>
            </div>
          </aside>
        )}

        <main className="min-w-0 flex-1 overflow-y-auto bg-[var(--desktop-surface)] text-zinc-100">
          {activeTab === 'community' && (
            <CommunityView
              searchQuery={searchQuery}
              skills={skills}
              activeSkillId={activeSkillId}
              onSelectActiveSkill={onSelectActiveSkill}
              onRefreshSkills={onRefreshSkills}
              onSkillSaved={() => void onRefreshSkills()}
            />
          )}
          {activeTab === 'library' && (
            <ResourceLibraryView searchQuery={searchQuery} />
          )}
          {activeTab === 'projects' && (
            <div className="mx-auto max-w-6xl px-10 py-10">
              <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-[26px] font-semibold tracking-tight text-white">{t('项目', 'Projects')}</h1>
                  <p className="mt-1 text-sm text-zinc-400">{t('拖入 .skp 模型即可直接新建并打开渲染工作台', 'Drop a .skp model anywhere to create a project and launch the workspace')}</p>
                </div>
                <div className="flex gap-2.5">
                  <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => void perform(onOpenFromDisk)}>{t('打开项目文件', 'Open Project File')}</button>
                  {onImportSkp && (
                    <>
                      <input ref={picker} type="file" accept=".skp" hidden onChange={(event) => {
                        if (event.target.files?.length) prepareImport(event.target.files);
                        event.target.value = '';
                      }} />
                      <button type="button" className="secondary-button" disabled={busy || loading} title={t('也可以将一个 SKP 文件拖入项目库', 'You can also drag & drop a .skp file here')} onClick={() => picker.current?.click()}>{t('导入 SKP', 'Import SKP')}</button>
                    </>
                  )}
                  <button type="button" className="primary-button" disabled={busy || loading} onClick={() => {
                    setName(''); setLocation(null); setImportFile(null); setEditor('new');
                  }}><Plus size={16} /> {t('新建项目', 'New Project')}</button>
                </div>
              </div>
              {editor && (
                <form className="mb-6 flex items-end gap-3 rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-5" onSubmit={(event) => {
                  event.preventDefault();
                  if (!name.trim()) return;
                  const target = editor;
                  void perform(async () => {
                    await (target === 'new' ? onCreate(name.trim(), location?.token) : onRename(target, name.trim()));
                    setEditor(null);
                  });
                }}>
                  <label className="field-label max-w-sm flex-1"><span>{editor === 'new' ? t('项目名称', 'Project Name') : t('新名称', 'New Name')}</span>
                    <input key={editor === 'new' ? 'new' : editor.id} className="field-control" autoFocus value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder={t('例如：客厅方案', 'e.g. Living Room Concept')} required />
                  </label>
                  {editor === 'new' && folderControl}
                  <button type="submit" className="primary-button" disabled={busy}>{editor === 'new' ? t('创建并打开', 'Create & Open') : t('保存名称', 'Save Name')}</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditor(null)}>{t('取消', 'Cancel')}</button>
                </form>
              )}
              {importFile && (
                <form className="mb-6 flex items-end gap-3 rounded-xl border border-white/[0.1] bg-[var(--desktop-card)] p-5" onSubmit={(event) => {
                  event.preventDefault();
                  if (!onImportSkp) return;
                  void perform(async () => {
                    await onImportSkp(importFile, location?.token);
                    setImportFile(null);
                  });
                }}>
                  <div className="max-w-xs self-center truncate text-sm font-medium text-white" title={importFile.name}>{importFile.name}</div>
                  {folderControl}
                  <button type="submit" className="primary-button" disabled={busy}>{t('导入并打开', 'Import & Open')}</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => setImportFile(null)}>{t('取消', 'Cancel')}</button>
                </form>
              )}
              {actionError && <p role="alert" className="mb-5 rounded-xl border border-red-400/25 bg-red-400/5 p-3.5 text-sm text-red-200">{actionError}</p>}
              {error && (
                <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-400/5 p-3.5 text-sm text-red-200">
                  <span>{tr(error)}</span><button type="button" className="secondary-button" disabled={loading || busy} onClick={onRetry}>{t('重新加载', 'Reload')}</button>
                </div>
              )}
              {loading && <p className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 size={16} className="animate-spin" /> {t('正在加载项目…', 'Loading projects…')}</p>}
              {!loading && !error && !filteredProjects.length && !surveyMatch && !editor && (
                <p className="rounded-xl border border-dashed border-white/15 p-12 text-center text-sm text-zinc-400">
                  {searchQuery.trim()
                    ? t('没有匹配的项目，请尝试其他关键词。', 'No matching projects found.')
                    : onImportSkp
                      ? t('项目库为空。将一个 .skp 文件拖到这里，或点击右上角「导入 SKP」。', 'No projects yet. Drop a .skp file here or click "Import SKP" above.')
                      : t('项目库为空。点击右上角「新建项目」开始。', 'No projects yet. Click "New Project" above to get started.')}
                </p>
              )}
              <div className="grid grid-cols-3 gap-5">
                {surveyEntry && surveyMatch && <button type="button" data-survey-entry disabled={busy} onClick={() => setShowSurvey(true)}
                  className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-[var(--desktop-border)] bg-[var(--desktop-card)] p-5 text-left hover:border-teal-600">
                  <strong className="flex items-center gap-2 text-[15px] text-[var(--desktop-text)]"><Folder size={17}/>{surveyEntry.title}</strong>
                  <span className="text-[13px] text-[var(--desktop-muted)]">原始结构 · 平面与现场核对</span>
                  <span className="primary-button mt-3 !py-1.5">打开项目</span>
                </button>}
                {filteredProjects.map((project) => (
                  <article key={project.id} className="flex min-w-0 flex-col rounded-xl border border-white/[0.08] bg-[var(--desktop-card)] p-5 transition hover:border-white/[0.18]">
                    <button type="button" disabled={busy || project.storageMissing} onClick={() => void perform(() => onOpen(project.id))} className="flex w-full items-center gap-2.5 text-left text-[15px] font-semibold text-white hover:opacity-85">
                      <Box size={17} className="shrink-0 text-zinc-500" /><span className="truncate" title={project.name}>{project.name}</span>
                    </button>
                    <p className="mt-2.5 text-[13px] text-zinc-400">{t(`${project.cameraCount} 台相机 · ${project.taskCount} 个结果`, `${project.cameraCount} cameras · ${project.taskCount} renders`)}</p>
                    {project.storageFolder && (
                      <p className="mt-1.5 truncate text-xs text-zinc-500" title={project.storageFolder}>
                        {project.storageMissing ? t('项目文件夹不可用', 'Project folder missing') : project.storageFolder}
                      </p>
                    )}
                    <div className="mt-auto flex flex-wrap gap-2 pt-5">
                      {project.storageMissing
                        ? <button type="button" className="secondary-button" disabled={busy} onClick={() => void perform(onOpenFromDisk)}>{t('重新定位', 'Relocate')}</button>
                        : (
                          <>
                            <button type="button" className="primary-button !py-1.5" disabled={busy} onClick={() => void perform(() => onOpen(project.id))}>{t('打开', 'Open')}</button>
                            <button type="button" className="secondary-button !py-1.5" disabled={busy} onClick={() => { setName(project.name); setImportFile(null); setEditor(project); }}>{t('重命名', 'Rename')}</button>
                            {project.storageFolder && <button type="button" className="secondary-button !py-1.5" disabled={busy} onClick={() => void perform(() => onOpenFolder(project.id))}>{t('文件夹', 'Folder')}</button>}
                          </>
                        )}
                      <button type="button" className="secondary-button !py-1.5" disabled={busy} onClick={() => {
                        if (window.confirm(project.storageFolder
                          ? t(`确定删除项目「${project.name}」？本地项目文件夹将移入回收站。`, `Delete project "${project.name}"? Its local folder will be moved to the Recycle Bin.`)
                          : t(`删除项目「${project.name}」？`, `Delete project "${project.name}"?`))) void perform(() => onDelete(project));
                      }}>{project.storageFolder ? t('移出', 'Remove') : t('删除', 'Delete')}</button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
      {contactOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setContactOpen(false)}>
          <div
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
            style={{ background: 'var(--desktop-card)', border: '1px solid var(--desktop-border)', color: 'var(--desktop-text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--desktop-text)' }}>{t('加入 3SI 社群 / 联系我们', 'Join 3SI Community & Contact')}</h3>
              <button type="button" className="icon-button-small" onClick={() => setContactOpen(false)}><X size={16} /></button>
            </div>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--desktop-muted)' }}>
              {t(
                '欢迎加入 3SI 设计师交流群，获取最新模型玩法、建筑室内提示词配方、建模联动教程与内测优先体验。',
                'Join the 3SI designer community for workflows, architectural prompt recipes, live-sync tutorials, and early access.',
              )}
            </p>
            <div
              className="mt-3 overflow-hidden rounded-xl py-1"
              style={{ background: 'var(--desktop-control)', border: '1px solid var(--desktop-border)', color: 'var(--desktop-text)' }}
            >
              {contacts.bilibiliUrl && (
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => void desktopApi?.openExternalUrl?.(contacts.bilibiliUrl)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <path d="m7.5 3.5 3 3m6-3-3 3" />
                      <rect x="3" y="6.5" width="18" height="13.5" rx="3.2" />
                      <path d="M9 11.5v2.5M15 11.5v2.5" />
                    </svg>
                    <span>{t('B站', 'Bilibili')}</span>
                  </span>
                  <ExternalLink size={13} style={{ color: 'var(--desktop-muted)' }} />
                </button>
              )}
              {contacts.youtubeUrl && (
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => void desktopApi?.openExternalUrl?.(contacts.youtubeUrl)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
                    </svg>
                    <span>YouTube</span>
                  </span>
                  <ExternalLink size={13} style={{ color: 'var(--desktop-muted)' }} />
                </button>
              )}
              {contacts.discordUrl && (
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => void desktopApi?.openExternalUrl?.(contacts.discordUrl)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.2.4a18 18 0 0 1 4.4 2.2 14.7 14.7 0 0 0-15.2 0A18 18 0 0 1 8.8 3.4L8.6 3a19.8 19.8 0 0 0-4.9 1.4C.6 9.1-.2 13.7.2 18.2a20 20 0 0 0 6 3l1.3-2.1a13 13 0 0 1-2-.9l.5-.4a14.2 14.2 0 0 0 12 0l.5.4a13 13 0 0 1-2 .9l1.3 2.1a20 20 0 0 0 6-3c.5-5.2-.8-9.8-3.5-13.8ZM8 15.4c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" />
                    </svg>
                    <span>Discord</span>
                  </span>
                  <ExternalLink size={13} style={{ color: 'var(--desktop-muted)' }} />
                </button>
              )}
              {contacts.githubDiscussionsUrl && (
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => void desktopApi?.openExternalUrl?.(contacts.githubDiscussionsUrl)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <path d="M12 .5A12 12 0 0 0 8.2 23.9c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z" />
                    </svg>
                    <span>{t('GitHub 讨论区', 'GitHub Discussions')}</span>
                  </span>
                  <ExternalLink size={13} style={{ color: 'var(--desktop-muted)' }} />
                </button>
              )}
              {contacts.wechat && (
                <button
                  type="button"
                  title={contacts.wechat}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => copyContactText('wechat', contacts.wechat)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <path d="M8.7 4C4.4 4 1 6.9 1 10.5c0 2 1.1 3.9 2.9 5.1l-.7 2.2 2.5-1.3c.9.3 2 .5 3 .5h.6c-.2-.6-.3-1.3-.3-2 0-3.3 3.1-6 7-6h.6C15.9 6.1 12.6 4 8.7 4Zm-2.5 4.9a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm5 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2ZM16 10.2c-3.4 0-6.2 2.3-6.2 5.2s2.8 5.2 6.2 5.2c.8 0 1.6-.1 2.3-.4l2 .9-.5-1.8c1.4-1 2.4-2.4 2.4-3.9 0-2.9-2.8-5.2-6.2-5.2Zm-2.1 4.1a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Zm4.2 0a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z" />
                    </svg>
                    <span>{t('微信', 'WeChat')}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--desktop-muted)' }}>
                    {copiedContact === 'wechat' ? <><Check size={13} /><span>{t('已复制', 'Copied')}</span></> : <><Copy size={12} /><span>{t('复制', 'Copy')}</span></>}
                  </span>
                </button>
              )}
              {contacts.email && (
                <button
                  type="button"
                  title={contacts.email}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                  style={{ color: 'var(--desktop-text)' }}
                  onClick={() => copyContactText('email', contacts.email)}
                >
                  <span className="inline-flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                      <rect x="2" y="4" width="20" height="16" rx="2" />
                      <path d="m22 7-10 6L2 7" />
                    </svg>
                    <span>{t('邮箱', 'Email')}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--desktop-muted)' }}>
                    {copiedContact === 'email' ? <><Check size={13} /><span>{t('已复制', 'Copied')}</span></> : <><Copy size={12} /><span>{t('复制', 'Copy')}</span></>}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
                style={{ color: 'var(--desktop-text)' }}
                onClick={() => void desktopApi?.openExternalUrl?.('https://3sicloud.yiandesign.cc')}
              >
                <span className="inline-flex items-center gap-3">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--desktop-muted)' }} aria-hidden="true">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
                  </svg>
                  <span>{t('官网', 'Website')}</span>
                </span>
                <ExternalLink size={13} style={{ color: 'var(--desktop-muted)' }} />
              </button>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="secondary-button" onClick={() => { setContactOpen(false); setFeedbackOpen(true); }}>{t('去留言反馈', 'Send Feedback')}</button>
              <button type="button" className="primary-button" onClick={() => setContactOpen(false)}>{t('知道了', 'Done')}</button>
            </div>
          </div>
        </div>
      )}

      {feedbackOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setFeedbackOpen(false)}>
          <div
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl"
            style={{ background: 'var(--desktop-card)', border: '1px solid var(--desktop-border)', color: 'var(--desktop-text)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold" style={{ color: 'var(--desktop-text)' }}>{t('提交反馈', 'Send Feedback')}</h3>
              <button type="button" className="icon-button-small" onClick={() => setFeedbackOpen(false)}><X size={16} /></button>
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--desktop-muted)' }}>{t('遇到问题、想要新模型或功能建议，直接发给 3SI 团队。', 'Report bugs, request models, or share feature ideas directly with the 3SI team.')}</p>
            <div className="mt-3 space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['suggestion', t('功能建议', 'Feature Idea')],
                  ['bug', t('问题反馈', 'Bug Report')],
                  ['billing', t('账号/积分', 'Account / Credits')],
                  ['other', t('其他', 'Other')],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={fbCategory === key ? 'primary-button h-7 px-2.5 text-xs' : 'secondary-button h-7 px-2.5 text-xs'}
                    onClick={() => setFbCategory(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                value={fbContent}
                onChange={(e) => setFbContent(e.target.value)}
                placeholder={t('请尽量描述清楚操作步骤或期望效果…', 'Describe the steps or what you would like to see…')}
                className="w-full resize-none rounded-lg p-2.5 text-xs outline-none"
                style={{
                  background: 'var(--desktop-control)',
                  border: '1px solid var(--desktop-border)',
                  color: 'var(--desktop-text)',
                }}
              />
              <input
                value={fbContact}
                onChange={(e) => setFbContact(e.target.value)}
                placeholder={t('联系方式（选填，微信 / 邮箱，方便回复你）', 'Contact info (optional, Email / Discord / WeChat)')}
                className="w-full rounded-lg px-2.5 py-2 text-xs outline-none"
                style={{
                  background: 'var(--desktop-control)',
                  border: '1px solid var(--desktop-border)',
                  color: 'var(--desktop-text)',
                }}
              />
              {fbMessage && <p className="text-xs" style={{ color: 'var(--desktop-text)' }}>{fbMessage}</p>}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="secondary-button" disabled={fbBusy} onClick={() => setFeedbackOpen(false)}>{t('关闭', 'Close')}</button>
              <button type="button" className="primary-button" disabled={fbBusy} onClick={() => void handleSubmitFeedback()}>
                {fbBusy ? t('提交中…', 'Sending…') : t('提交反馈', 'Submit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
