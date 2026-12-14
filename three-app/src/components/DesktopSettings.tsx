import { useEffect, useRef, useState } from 'react';
import { Bot, Download, ExternalLink, FolderOpen, Keyboard, Loader2, Monitor, Moon, Plug, RefreshCw, Search, Settings, Sparkles, Sun, X } from 'lucide-react';
import type { AgentProvider, ImageServiceProfile, ServiceModelChoice, ServicePurpose, SketchUpImport } from '../types';
import { ImageServiceSettings, type ImageServiceInput } from './ImageServiceSettings';
import { purposeLabels } from '../lib/imageServices';
import type { TrialAction, TrialCredentials, TrialStatus, TrialUsageData } from './TrialAccount';

export type ServiceKind = 'render' | 'gpt' | 'analysis' | 'agent' | 'seedance' | 'openai' | 'google' | 'magi';
export type SettingsSection = 'general' | 'shortcuts' | 'claude' | 'image-services' | 'agent' | `service-${ServicePurpose}`;
export type ClaudeState = 'unchecked' | 'missing' | 'unavailable' | 'signed-out' | 'connected';
type Theme = 'system' | 'light' | 'dark';
type LocalAgent = Exclude<AgentProvider, 'custom' | 'cloud'>;
type AcpAgent = 'codebuddy' | 'antigravity';

interface ServiceSettings {
  baseUrl: string;
  model: string;
  last4: string | null;
  configured: boolean;
}

interface AgentUsageWindow {
  minutes: number;
  usedPercent: number;
  resetsAt: number | null;
}

interface ClaudeStatus {
  state: ClaudeState;
  email?: string | null;
  plan?: string | null;
  usage?: AgentUsageWindow[];
}

interface AcpStatus {
  state: ClaudeState;
  enabled: boolean;
  version?: string;
  acceptsImages?: boolean;
  models?: { id: string; name: string }[];
  currentModel?: string;
  desktopFound?: boolean;
}

function quotaLabel(minutes: number) {
  if (minutes === 10080) return '本周';
  return minutes % 60 === 0 ? `${minutes / 60} 小时` : `${minutes} 分钟`;
}

const quotaReset = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function AgentQuota({ agent, usage = [], empty }: { agent: string; usage?: AgentUsageWindow[]; empty: string }) {
  const windows = usage.filter(item => item.resetsAt === null || item.resetsAt > Date.now());
  return <div className="desktop-agent-quota">
    {windows.length ? windows.map(({ minutes, usedPercent, resetsAt }, index) => (
      <div className="desktop-agent-quota-row" key={`${minutes}-${index}`}>
        <span>{quotaLabel(minutes)}</span>
        <progress max={100} value={usedPercent} aria-label={`${quotaLabel(minutes)} ${agent} 已用额度`} />
        <span className="desktop-agent-quota-info">
          <strong>已用 {Math.round(usedPercent)}%</strong>
          {resetsAt !== null && <span>{quotaReset.format(resetsAt)} 重置</span>}
        </span>
      </div>
    )) : <p className="desktop-settings-muted text-xs">{empty}</p>}
  </div>;
}

export interface DesktopPreferences {
  nativeSkp?: boolean;
  commercialMode?: boolean;
  version: string;
  folder: string;
  freeBytes: number | null;
  theme: Theme;
  isDefaultFolder: boolean;
  sketchUpExecutable?: string | null;
  codex: { enabled: boolean; connected: boolean; email: string | null; plan: string | null; usage: AgentUsageWindow[] };
  claude?: ClaudeStatus;
  codebuddy?: AcpStatus;
  antigravity?: AcpStatus;
  agentPrograms?: Partial<Record<LocalAgent, string>>;
  agentInstallCommands?: Partial<Record<LocalAgent, string>>;
  agentModels?: Partial<Record<AcpAgent, string>>;
  services: Record<ServiceKind, ServiceSettings>;
  imageServices?: ImageServiceProfile[];
  serviceAssignments?: Partial<Record<ServicePurpose, ServiceModelChoice | null>>;
}

interface DesktopBridge {
  getTrialStatus?(): Promise<TrialStatus>;
  getTrialUsage?(): Promise<TrialUsageData>;
  chargeTrialFeature?(body: { feature: string; label?: string }): Promise<{ ok: boolean; feature: string; chargedPoints: number; balancePoints: number }>;
  sendTrialCode?(email: string): Promise<{ ok: boolean; email: string; expiresInSeconds: number; cooldownSeconds: number }>;
  connectTrial(action: TrialAction, input: TrialCredentials): Promise<TrialStatus>;
  disconnectTrial(): Promise<TrialStatus>;
  skpFilePath(file: File): string;
  getSettings(): Promise<DesktopPreferences>;
  connectCodex(): Promise<DesktopPreferences>;
  disconnectCodex(): Promise<DesktopPreferences>;
  detectClaude(): Promise<DesktopPreferences>;
  disconnectClaude(): Promise<DesktopPreferences>;
  openClaudeUsage(): Promise<void>;
  connectCodeBuddy(): Promise<DesktopPreferences>;
  disconnectCodeBuddy(): Promise<DesktopPreferences>;
  connectAntigravity(): Promise<DesktopPreferences>;
  disconnectAntigravity(): Promise<DesktopPreferences>;
  runAgentInstall(id: LocalAgent): Promise<void>;
  openAgentLogin(id: LocalAgent): Promise<void>;
  chooseAgentProgram(id: LocalAgent, reset?: boolean): Promise<DesktopPreferences>;
  setAgentModel(id: AcpAgent, model: string): Promise<DesktopPreferences>;
  openOfficialApiKeys(kind: 'openai' | 'google' | 'magi'): Promise<void>;
  onClaudeStatus(callback: (status: ClaudeStatus) => void): () => void;
  nextSketchUp(): Promise<SketchUpImport | null>;
  dismissSketchUp(id: string, provider?: SketchUpImport['provider']): Promise<void>;
  chooseSketchUp(): Promise<DesktopPreferences>;
  setTheme(theme: Theme): Promise<DesktopPreferences>;
  saveService(kind: ServiceKind, input: { baseUrl: string; model: string; apiKey: string }): Promise<DesktopPreferences>;
  saveImageService(id: string | null, input: ImageServiceInput): Promise<DesktopPreferences>;
  setServiceAssignment(purpose: ServicePurpose, choice: ServiceModelChoice | null): Promise<DesktopPreferences>;
  clearService(kind: string): Promise<DesktopPreferences>;
  openFolder(): Promise<void>;
  openSkillsFolder?(): Promise<void>;
  openPluginsFolder?(): Promise<void>;
  installDccPlugins?(): Promise<{ installed: string[]; notFound: string[]; pluginsDir: string }>;
  uninstallDccPlugins?(): Promise<{ removed: string[] }>;
  checkForUpdates?(): Promise<{ currentVersion: string; latestVersion: string; hasUpdate: boolean; notes: string; downloadUrl: string; checkedAt: number }>;
  downloadAndInstallUpdate?(url: string): Promise<{ ok: boolean; installing?: boolean; devMode?: boolean; installerPath?: string }>;
  onUpdateProgress?(callback: (payload: { stage: string; percent: number; receivedBytes: number; totalBytes: number; message?: string }) => void): () => void;
  openExternalUrl?(url: string): Promise<void>;
  submitFeedback?(payload: { authorLabel?: string; category: string; content: string; contact?: string }): Promise<{ ok: boolean }>;
  chooseFolder(): Promise<boolean>;
  selectProjectParent(): Promise<{ token: string; folder: string } | null>;
  resolveSkpParent?(file: File): Promise<{ token: string; folder: string } | null>;
  openProjectFolder(id: string): Promise<void>;
  openProjectFile(): Promise<string | null>;
  resetFolder(): Promise<boolean>;
  onBeforeClose(callback: () => Promise<boolean>): () => void;
}

declare global {
  interface Window { threesiDesktop?: DesktopBridge }
}

export const desktop = window.threesiDesktop;

const claudeLabels: Record<ClaudeState, string> = {
  unchecked: '尚未检测',
  missing: '未找到本机组件',
  unavailable: '检测失败，请检查或更新 Claude Code',
  'signed-out': '请在官方 Claude Code 登录',
  connected: '本机 Claude Code 账号',
};

const themes = [
  { value: 'system', label: '跟随系统', Icon: Monitor },
  { value: 'light', label: '浅色', Icon: Sun },
  { value: 'dark', label: '深色', Icon: Moon },
] as const;

const navigation = [
  { section: 'general', label: '通用', Icon: Settings },
  { section: 'agent', label: '3SI Agent', Icon: Bot },
  { section: 'image-services', label: '服务', Icon: Sparkles },
  { section: 'shortcuts', label: '键盘快捷键', Icon: Keyboard },
] as const;

const searchItems: { section: SettingsSection; id: string; label: string; category: string; keywords: string }[] = [
  { section: 'general', id: 'settings-theme', label: '主题', category: '通用', keywords: '外观 浅色 深色 跟随系统 颜色' },
  { section: 'general', id: 'settings-folder', label: '默认项目保存位置', category: '通用', keywords: '存储位置 项目库 文件夹 默认 目录 空间' },
  { section: 'general', id: 'settings-about', label: '关于', category: '通用', keywords: '版本 3SI 逸安' },
  { section: 'agent', id: 'settings-codex', label: 'Codex', category: '3SI Agent', keywords: '智能体 助手 连接 账号 登录' },
  { section: 'claude', id: 'settings-claude', label: 'Claude Code', category: '3SI Agent', keywords: '智能体 助手 连接 账号 登录 安装' },
  { section: 'agent', id: 'settings-codebuddy', label: 'CodeBuddy Code', category: '3SI Agent', keywords: '腾讯 智能体 助手 连接 登录 安装' },
  { section: 'agent', id: 'settings-antigravity', label: 'Google Antigravity', category: '3SI Agent', keywords: 'Google 谷歌 智能体 助手 连接 登录 安装' },
  { section: 'agent', id: 'settings-sketchup', label: 'SketchUp 2025', category: '3SI Agent', keywords: 'SKP 导入 文件 安装 插件' },
  { section: 'agent', id: 'settings-agent', label: '自有密钥', category: '3SI Agent', keywords: '智能体 助手 模型 服务地址 API Key 密钥' },
  { section: 'image-services', id: 'settings-image-services', label: '服务商', category: '服务', keywords: '3SI 添加 自定义 服务地址 API Key 密钥 OpenAI Google Gemini 火山方舟 Seedance Sand.ai MAGI-2' },
  ...(Object.keys(purposeLabels) as ServicePurpose[]).filter(purpose => purpose !== 'analysis').map(purpose => ({
    section: `service-${purpose}` as const, id: `settings-service-${purpose}`,
    label: purposeLabels[purpose], category: '服务', keywords: '默认模型 选择模型 风格',
  })),
  { section: 'shortcuts', id: 'settings-shortcuts', label: '键盘快捷键', category: '帮助', keywords: 'Enter Shift Esc WASD 相机 操作' },
];

const shortcuts = [
  ['顶视图 / 前视图 / 左视图 / 透视图', 'T / F / L / P'],
  ['进入所选相机视图', 'C'],
  ['切换线框与材质或着色显示', 'F3'],
  ['显示或隐藏 SketchUp 模型边线', 'F4'],
  ['平移 / 推拉 / 转动渲染相机', '中键拖动 / 滚轮 / 右键拖动'],
  ['微调相机移动', 'Shift + 中键拖动或滚轮'],
  ['在视口中移动相机', '按住鼠标右键 + W / A / S / D'],
  ['取消放置相机', 'Esc'],
  ['发送助手消息', 'Enter'],
  ['在助手输入框换行', 'Shift + Enter'],
  ['关闭设置', 'Esc'],
];

interface Props {
  section: SettingsSection;
  preferences: DesktopPreferences | null;
  cloudProfiles?: ImageServiceProfile[];
  trialStatus?: TrialStatus;
  onOpenCloudAccount?(): void;
  onSection(section: SettingsSection): void;
  onSaved(value: DesktopPreferences): void;
  onReload(): Promise<void>;
  onClose(): void;
  onChooseFolder(): Promise<void>;
  onResetFolder(): Promise<void>;
}

export function DesktopSettings({ section, preferences, cloudProfiles = [], trialStatus, onOpenCloudAccount, onSection, onSaved, onReload, onClose, onChooseFolder, onResetFolder }: Props) {
  const [editing, setEditing] = useState<SettingsSection | null>(section === 'agent' ? null : section);
  const [installAgent, setInstallAgent] = useState<LocalAgent | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [updateInfo, setUpdateInfo] = useState<{ currentVersion: string; latestVersion: string; hasUpdate: boolean; notes: string; downloadUrl: string; checkedAt: number } | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{ stage: string; percent: number; receivedBytes: number; totalBytes: number; message?: string } | null>(null);
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [pluginInstallResult, setPluginInstallResult] = useState<string>('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<string | null>(null);
  const query = search.trim().toLowerCase();
  const commercialMode = Boolean(preferences?.commercialMode);
  const showSketchUpSettings = Boolean(preferences && !preferences.nativeSkp);
  const hiddenCommercialIds = new Set(['settings-codex', 'settings-claude', 'settings-codebuddy', 'settings-antigravity', 'settings-agent']);
  const results = query ? searchItems.filter((item) => {
    if (item.id === 'settings-sketchup' && !showSketchUpSettings) return false;
    if (commercialMode && hiddenCommercialIds.has(item.id)) return false;
    const keywords = commercialMode && item.id === 'settings-image-services'
      ? '3SI 官方 云端 服务 模型'
      : item.keywords;
    return query.split(/\s+/).every((term) => `${item.label} ${item.category} ${keywords}`.toLowerCase().includes(term));
  }) : [];
  const focusPurpose = section.startsWith('service-') ? section.slice(8) as ServicePurpose : undefined;
  const settingsLoaded = Boolean(preferences);
  const page = focusPurpose ? 'image-services' : section === 'claude' ? 'agent' : section;
  const heading = navigation.find((item) => item.section === page)?.label;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const desktop = window.threesiDesktop;
    if (!desktop?.onUpdateProgress) return;
    return desktop.onUpdateProgress((payload) => setUpdateProgress(payload));
  }, []);

  useEffect(() => {
    setEditing(section === 'agent' && focusTarget.current !== 'settings-agent' ? null : section);
    setInstallAgent(null);
    setMessage('');
    setFailed(false);
    if (!focusPurpose) contentRef.current?.scrollTo({ top: 0 });
  }, [focusPurpose, section]);

  useEffect(() => {
    if (!focusPurpose || !settingsLoaded) return;
    const target = document.getElementById(`settings-service-${focusPurpose}`);
    target?.scrollIntoView({ block: 'nearest' });
    target?.focus({ preventScroll: true });
  }, [focusPurpose, settingsLoaded]);

  useEffect(() => {
    if (!focusTarget.current || search || !preferences) return;
    const target = document.getElementById(focusTarget.current);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
    focusTarget.current = null;
  }, [section, search, preferences]);

  function selectResult(item: typeof searchItems[number]) {
    focusTarget.current = item.id;
    setEditing(item.id === 'settings-codex' ? null : item.section);
    setSearch('');
    onSection(item.section);
  }

  async function run(operation: () => Promise<unknown>, success = '') {
    if (busy) return false;
    setBusy(true);
    setMessage('');
    setFailed(false);
    try {
      await operation();
      setMessage(success);
      return true;
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : '操作失败，请重试。');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function closeAgentInstall() {
    if (installAgent) requestAnimationFrame(() => document.getElementById(`agent-install-button-${installAgent}`)?.focus());
    setInstallAgent(null);
  }

  function agentSetup(id: LocalAgent, name: string) {
    const chosen = preferences?.agentPrograms?.[id];
    const command = preferences?.agentInstallCommands?.[id];
    const confirmInstall = installAgent === id && Boolean(command);
    return <details className="mt-3 border-t border-[var(--desktop-border)] pt-2">
      <summary className="cursor-pointer text-xs">连接组件</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="secondary-button" id={`agent-install-button-${id}`} disabled={busy || !command}
          aria-expanded={confirmInstall} aria-controls={`agent-install-confirm-${id}`}
          onClick={() => confirmInstall ? closeAgentInstall() : setInstallAgent(id)}>安装连接组件</button>
        <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(() => desktop!.openAgentLogin(id), '请在终端完成登录，随后返回这里重新检测。')}>在终端登录</button>
        <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(async () => onSaved(await desktop!.chooseAgentProgram(id)))}>手动选择程序</button>
        {chosen && <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(async () => onSaved(await desktop!.chooseAgentProgram(id, true)))}>恢复自动检测</button>}
      </div>
      {confirmInstall && <div id={`agent-install-confirm-${id}`} role="group" aria-label={`确认安装 ${name} 连接组件`}
        className="mt-3 grid gap-3 rounded-md border border-[var(--desktop-border)] bg-[var(--desktop-surface)] p-3">
        <p className="text-xs">将在 PowerShell 中运行 {name} 的官方安装命令。</p>
        <pre className="m-0 whitespace-pre-wrap break-all rounded-md border border-[var(--desktop-border)] bg-[var(--desktop-control)] px-3 py-2 text-xs"><code>{command}</code></pre>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className="secondary-button" disabled={busy} onClick={closeAgentInstall}>取消</button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => {
            void run(() => desktop!.runAgentInstall(id), '已打开安装终端。安装完成后，可在终端登录并返回检测。')
              .then(opened => { if (opened) closeAgentInstall(); });
          }}>运行安装</button>
        </div>
      </div>}
      {chosen && <p className="desktop-settings-muted mt-2 text-xs">已选择 {chosen}，连接后生效。</p>}
    </details>;
  }

  return (
    <dialog ref={dialogRef} aria-label="设置" className="desktop-interface desktop-settings"
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape' || !installAgent) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) closeAgentInstall();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (busy) return;
        if (installAgent) closeAgentInstall();
        else onClose();
      }}>
      <div className="desktop-settings-layout">
        <nav aria-label="设置分类" className="desktop-settings-nav">
          <label className="desktop-settings-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="搜索设置" placeholder="搜索设置" value={search} disabled={busy}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) selectResult(results[0]);
              }} />
          </label>
          {query ? (
            <div className="mt-4">
              {results.length ? results.map((item) => <button type="button" disabled={busy} key={item.id} className="desktop-settings-link desktop-search-result"
                onClick={() => selectResult(item)}><span>{item.label}</span><small>{item.category}</small></button>)
                : <div role="status" className="desktop-settings-muted px-2 text-sm">未找到相关设置</div>}
            </div>
          ) : navigation.map(({ section: target, label, Icon }, index) => (
            <div key={target}>
              {(index === 0 || target === 'shortcuts') && <div className="desktop-settings-nav-label">{index === 0 ? '设置' : '帮助'}</div>}
              <button type="button" autoFocus={target === 'general'} disabled={busy} onClick={() => onSection(target)}
                aria-current={page === target ? 'page' : undefined} className="desktop-settings-link"><Icon size={17} />{label}</button>
            </div>
          ))}
        </nav>
        <div className="desktop-settings-content">
          <header className="desktop-settings-heading">
            <h2 className="text-2xl font-semibold">{heading}</h2>
            <button type="button" aria-label="关闭设置" className="icon-button-small" disabled={busy} onClick={onClose}><X size={18} /></button>
          </header>
          <div className="desktop-settings-scroll" ref={contentRef}>
          {!preferences && section !== 'shortcuts' && (
            <div className="flex items-center gap-3 text-sm desktop-settings-muted">
              {busy && <Loader2 size={16} className="animate-spin" />}
              <span>设置尚未载入</span>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(onReload)}>重新加载</button>
            </div>
          )}
          {preferences && section === 'general' && (
            <>
              <h3 className="desktop-setting-group">账号</h3>
              <div className="desktop-setting-row" id="settings-account" tabIndex={-1}>
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">
                    {(trialStatus?.license?.username || trialStatus?.license?.email || '3')[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {trialStatus?.license?.state === 'active'
                        ? (trialStatus.license.username || trialStatus.license.email || '3SI 用户')
                        : '未登录 3SI 账号'}
                    </div>
                    <div className="desktop-settings-muted mt-0.5 truncate text-xs">
                      {trialStatus?.license?.state === 'active'
                        ? `${trialStatus.license.email || '3SI Cloud'} · 余额 ${trialStatus.license.balancePoints ?? 0} 积分`
                        : '登录后可使用 3SI 官方出图/视频模型与云端智能体'}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {trialStatus?.license?.state === 'active' ? (
                    <>
                      <button type="button" className="secondary-button" disabled={busy}
                        onClick={() => void run(() => desktop!.openExternalUrl!('https://3sicloud.yiandesign.cc/account'))}>
                        管理账号 <ExternalLink size={13} />
                      </button>
                      {onOpenCloudAccount && <button type="button" className="secondary-button" disabled={busy} onClick={onOpenCloudAccount}>
                        切换 / 退出
                      </button>}
                    </>
                  ) : (
                    onOpenCloudAccount && <button type="button" className="primary-button" disabled={busy} onClick={onOpenCloudAccount}>
                      登录 3SI 账号
                    </button>
                  )}
                </div>
              </div>
              <h3 className="desktop-setting-group">外观</h3>
              <div className="desktop-setting-row" id="settings-theme" tabIndex={-1}>
                <div>
                  <div className="font-medium">主题</div>
                  <p className="desktop-settings-muted mt-1">选择 3SI 的界面配色。</p>
                </div>
                <div className="desktop-theme-picker" role="group" aria-label="主题">
                  {themes.map(({ value, label, Icon }) => <button type="button" key={value} aria-pressed={preferences.theme === value}
                    disabled={busy} onClick={() => void run(async () => onSaved(await desktop!.setTheme(value)))}>
                    <Icon size={15} />{label}
                  </button>)}
                </div>
              </div>
              <h3 className="desktop-setting-group">存储位置</h3>
              <div className="desktop-setting-row" id="settings-folder" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">全局技能、工作流与资源库位置</div>
                  <div className="desktop-settings-muted mt-1 break-all">{preferences.folder}</div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    用于存放全局技能（skills/*.md）、工作流（workflows/）、资源库（library/）及未指定路径时的默认项目；各项目产生的模型、效果图与画布资料均独立保存在项目各自的 .3si 文件夹中。
                  </div>
                  {preferences.freeBytes !== null && <div className="desktop-settings-muted mt-1">所在磁盘剩余 {(preferences.freeBytes / 1024 ** 3).toFixed(1)} GB</div>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="secondary-button" disabled={busy || preferences.isDefaultFolder} onClick={() => void run(onResetFolder)}>恢复默认</button>
                  {desktop?.openSkillsFolder && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => desktop.openSkillsFolder!())}><FolderOpen size={14} /> 技能目录</button>}
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => desktop!.openFolder())}><FolderOpen size={14} /> 打开</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(onChooseFolder)}>更改…</button>
                </div>
              </div>
              <h3 className="desktop-setting-group">建模软件插件</h3>
              <div className="desktop-setting-row" id="settings-plugins" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">实时联动与模型导入插件</div>
                  <p className="desktop-settings-muted mt-1 text-xs">
                    自动扫描本机已安装的 SketchUp / 3ds Max / Blender 版本并一键写入最新 3SI 插件（安装后重启建模软件生效）。
                  </p>
                  {pluginInstallResult && <p className="mt-1.5 text-xs">{pluginInstallResult}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {desktop?.installDccPlugins && <button type="button" className="primary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await desktop.installDccPlugins!();
                      const okText = res.installed.length ? `已安装到：${res.installed.join('、')}` : '未检测到已安装的建模软件目录';
                      const missText = res.notFound.length ? `（未检测到：${res.notFound.join('、')}）` : '';
                      setPluginInstallResult(`${okText}${missText}`);
                    })}>
                    <Plug size={14} /> 一键安装插件
                  </button>}
                  {desktop?.uninstallDccPlugins && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await desktop.uninstallDccPlugins!();
                      setPluginInstallResult(res.removed.length
                        ? `已卸载插件：${res.removed.join('、')}（重启建模软件后生效）`
                        : '未检测到已安装的 3SI 建模软件插件');
                    })}>
                    一键卸载插件
                  </button>}
                  {desktop?.openPluginsFolder && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(() => desktop.openPluginsFolder!())}>
                    <FolderOpen size={14} /> 打开插件目录
                  </button>}
                </div>
              </div>
              <h3 className="desktop-setting-group">关于</h3>
              <div className="desktop-setting-row" id="settings-about" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">3SI {preferences.version}</div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    {updateInfo
                      ? (updateInfo.hasUpdate
                        ? `发现新版本 ${updateInfo.latestVersion}（当前 ${updateInfo.currentVersion}）`
                        : `已是最新版本。上次检查：${new Date(updateInfo.checkedAt).toLocaleTimeString()}`)
                      : '点击右侧按钮检查 3SI 最新版本。'}
                  </div>
                  {updateProgress && updateProgress.stage !== 'error' && (
                    <div className="mt-2 max-w-xs">
                      <div className="desktop-settings-muted flex items-center justify-between text-xs">
                        <span>{updateProgress.message || '正在下载更新…'}</span>
                        <span>
                          {updateProgress.totalBytes > 0
                            ? `${updateProgress.percent}% (${(updateProgress.receivedBytes / 1048576).toFixed(1)}/${(updateProgress.totalBytes / 1048576).toFixed(1)} MB)`
                            : `${updateProgress.percent}%`}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-current transition-all duration-200" style={{ width: `${Math.max(4, Math.min(100, updateProgress.percent))}%` }} />
                      </div>
                    </div>
                  )}
                  {updateInfo?.notes && (
                    <button type="button" className="mt-1.5 text-xs underline opacity-80 hover:opacity-100"
                      onClick={() => setShowReleaseNotes(v => !v)}>
                      {showReleaseNotes ? '收起更新内容' : '查看本次更新内容'}
                    </button>
                  )}
                  {showReleaseNotes && updateInfo?.notes && (
                    <pre className="desktop-settings-muted mt-1.5 whitespace-pre-wrap rounded border border-white/10 p-2 text-xs">{updateInfo.notes}</pre>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {updateInfo?.hasUpdate && desktop?.downloadAndInstallUpdate && (
                    <button type="button" className="primary-button" disabled={busy || updateProgress?.stage === 'downloading' || updateProgress?.stage === 'verifying' || updateProgress?.stage === 'installing'}
                      onClick={() => void run(async () => {
                        setUpdateProgress({ stage: 'downloading', percent: 0, receivedBytes: 0, totalBytes: 0, message: '正在连接更新服务器…' });
                        await desktop.downloadAndInstallUpdate!(updateInfo.downloadUrl);
                      })}>
                      {updateProgress?.stage === 'downloading' || updateProgress?.stage === 'verifying' || updateProgress?.stage === 'installing'
                        ? <><Loader2 size={13} className="animate-spin" /> 更新中…</>
                        : <><Download size={13} /> 一键更新</>}
                    </button>
                  )}
                  {updateInfo?.hasUpdate && desktop?.openExternalUrl && (
                    <button type="button" className="secondary-button" disabled={busy}
                      onClick={() => void run(() => desktop.openExternalUrl!(updateInfo.downloadUrl))}>
                      手动下载 <ExternalLink size={13} />
                    </button>
                  )}
                  {desktop?.checkForUpdates && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const info = await desktop.checkForUpdates!();
                      setUpdateInfo(info);
                    })}>
                    <RefreshCw size={13} /> 检查更新
                  </button>}
                </div>
              </div>
            </>
          )}
          {section === 'shortcuts' && (
            <dl id="settings-shortcuts" tabIndex={-1}>
              {shortcuts.map(([label, keys]) => <div key={label} className="desktop-setting-row">
                <dt>{label}</dt><dd><kbd className="desktop-shortcut">{keys}</kbd></dd>
              </div>)}
            </dl>
          )}
          {preferences && (page === 'agent' || page === 'image-services') && (
            <div className="grid gap-3">
              {page === 'image-services' && <ImageServiceSettings profiles={(preferences.imageServices ?? []).filter(profile => profile.purposes.some(purpose => purpose !== 'analysis'))} cloudProfiles={cloudProfiles} trialStatus={trialStatus} commercialMode={commercialMode} onOpenCloudAccount={onOpenCloudAccount} assignments={preferences.serviceAssignments ?? {}} busy={busy} focusPurpose={focusPurpose}
                onOpenApiKeys={kind => void run(() => desktop!.openOfficialApiKeys(kind))}
                onSave={(id, input) => run(async () => {
                  const saved = id === 'render' || id === 'gpt' || id === 'analysis' || id === 'seedance' || id === 'openai' || id === 'google' || id === 'magi'
                    ? await desktop!.saveService(id, { baseUrl: input.baseUrl, model: input.models[0] ?? '', apiKey: input.apiKey })
                    : await desktop!.saveImageService(id, input);
                  onSaved(saved);
                }, '服务已保存，可在下方选择模型。')}
                onAssign={(purpose, choice) => void run(async () => onSaved(await desktop!.setServiceAssignment(purpose, choice)), '默认模型已保存。')}
                onClear={(id) => void run(async () => onSaved(await desktop!.clearService(id)), 'API Key 已清除。')}
              />}
              {page === 'agent' && (() => {
                const cloudActive = trialStatus?.license?.state === 'active';
                const cloudAgentCount = trialStatus?.models?.filter(m => m.purposes.includes('agent')).length ?? 0;
                return <section className="desktop-service-card p-4" id="settings-3si-agent" tabIndex={-1}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Sparkles size={18} className="desktop-settings-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-semibold">3SI 官方智能体</strong>
                        <span className={cloudActive ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                          {cloudActive ? '已连接' : '未登录'}
                        </span>
                      </div>
                      <p className="desktop-settings-muted mt-1 text-xs">
                        {cloudActive
                          ? `${trialStatus?.license?.email || trialStatus?.license?.username || '3SI 账号'} · 余额 ${trialStatus?.license?.balancePoints ?? 0} 积分${cloudAgentCount > 0 ? ` · 可用 ${cloudAgentCount} 款云端对话模型` : ' · 暂未上架云端对话模型（可在云端后台勾选「云端智能体」模型）'}`
                          : '登录 3SI 账号即可开箱使用官方云端智能体，无需单独安装本地工具。'}
                      </p>
                    </div>
                    {onOpenCloudAccount && <button type="button" disabled={busy} className={cloudActive ? 'secondary-button' : 'primary-button'}
                      onClick={onOpenCloudAccount}>
                      {cloudActive ? '管理账号 / 积分' : '登录 3SI 账号'}
                    </button>}
                  </div>
                </section>;
              })()}
              {page === 'agent' && !commercialMode && <section className="desktop-service-card p-4" id="settings-codex" tabIndex={-1}>
                <div className="flex flex-wrap items-center gap-3">
                  <Bot size={18} className="desktop-settings-muted shrink-0" />
                  <div className="min-w-0 flex-1">
                    <strong className="text-sm font-semibold">Codex</strong>
                    <p className="desktop-settings-muted mt-1 text-xs">
                      {preferences.codex?.enabled
                        ? [preferences.codex.email || '本机 ChatGPT 账号', preferences.codex.plan].filter(Boolean).join(' · ')
                        : '使用本机 Codex 登录的 ChatGPT 账号'}
                    </p>
                  </div>
                  {preferences.codex?.enabled ? <>
                    <span className={preferences.codex.connected ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                      {preferences.codex.connected ? '已连接' : '等待重新检测'}
                    </span>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.connectCodex()), '已刷新 Codex 账号和额度。')}>刷新额度</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.disconnectCodex()), '已断开 3SI 中的 Codex 连接。')}>断开连接</button>
                  </> : <button type="button" disabled={busy} className="primary-button"
                    onClick={() => void run(async () => onSaved(await desktop!.connectCodex()), '已连接本机 Codex。')}>连接 Codex</button>}
                </div>
                {preferences.codex?.connected && <AgentQuota agent="Codex" usage={preferences.codex.usage} empty="当前额度暂不可用，可稍后刷新。" />}
                {agentSetup('codex', 'Codex')}
              </section>}
              {page === 'agent' && !commercialMode && <section className="desktop-service-card p-4" id="settings-claude" tabIndex={-1}>
                <div className="flex flex-wrap items-center gap-3">
                  <Bot size={18} className="desktop-settings-muted shrink-0" />
                  <div className="min-w-0 flex-1">
                    <strong className="text-sm font-semibold">Claude Code</strong>
                    <p className="desktop-settings-muted mt-1 text-xs">{preferences.claude?.state === 'connected'
                      ? [preferences.claude.email || claudeLabels.connected, preferences.claude.plan].filter(Boolean).join(' · ')
                      : claudeLabels[preferences.claude?.state ?? 'unchecked']}</p>
                  </div>
                  {preferences.claude?.state === 'connected' ? <>
                    <span className="desktop-status-good text-xs">已连接</span>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(() => desktop!.openClaudeUsage())}>查看用量</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.detectClaude()))}>重新检测</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.disconnectClaude()), '已断开 3SI 中的 Claude Code 连接。')}>断开连接</button>
                  </> : <>
                    <button type="button" className="primary-button" disabled={busy}
                      onClick={() => void run(async () => onSaved(await desktop!.detectClaude()))}>连接 Claude Code</button>
                  </>}
                </div>
                {preferences.claude?.state === 'connected' && <AgentQuota agent="Claude Code" usage={preferences.claude.usage}
                  empty="有会话用量数据时会在这里显示，也可打开官方用量页。" />}
                {agentSetup('claude', 'Claude Code')}
              </section>}
              {page === 'agent' && !commercialMode && ([
                ['codebuddy', '腾讯 CodeBuddy Code', () => desktop!.connectCodeBuddy(), () => desktop!.disconnectCodeBuddy()],
                ['antigravity', 'Google Antigravity', () => desktop!.connectAntigravity(), () => desktop!.disconnectAntigravity()],
              ] as const).map(([id, name, connect, disconnect]) => {
                const status = preferences[id];
                const models = status?.models ?? [];
                const saved = preferences.agentModels?.[id] ?? '';
                const model = models.some(item => item.id === saved) ? saved : '';
                const stateLabel = status?.desktopFound && (status.state === 'unchecked' || status.state === 'missing')
                  ? '已发现 Antigravity 桌面版，需要安装连接组件。'
                  : status?.state === 'connected' ? [status.version, status.enabled ? '已连接 · ACP' : '已断开连接'].filter(Boolean).join(' · ')
                    : status?.state === 'unavailable' ? '连接组件未能建立 ACP 会话，请检查版本后重试。'
                      : status?.state === 'signed-out' ? '已找到连接组件，请在终端登录。'
                        : claudeLabels[status?.state ?? 'unchecked'];
                return <section className="desktop-service-card p-4" id={`settings-${id}`} tabIndex={-1} key={id}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Bot size={18} className="desktop-settings-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <strong className="text-sm font-semibold">{name}</strong>
                      <p className="desktop-settings-muted mt-1 text-xs" role="status">{stateLabel}</p>
                    </div>
                    <button type="button" className={status?.enabled ? 'secondary-button' : 'primary-button'} disabled={busy}
                      onClick={() => void run(async () => onSaved(await connect()))}>{status?.enabled ? '重新检测' : '检测并启用'}</button>
                    {status?.enabled && <button type="button" className="secondary-button" disabled={busy}
                      onClick={() => void run(async () => onSaved(await disconnect()))}>断开连接</button>}
                  </div>
                  {status?.enabled && models.length > 0 && <label className="field-label mt-3">对话模型
                    <select className="field-control" value={model} disabled={busy}
                      onChange={event => {
                        const choice = event.currentTarget.value;
                        void run(async () => onSaved(await desktop!.setAgentModel(id, choice)));
                      }}>
                      <option value="">使用客户端默认模型</option>
                      {models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>}
                  {agentSetup(id, name)}
                </section>;
              })}
              {page === 'agent' && showSketchUpSettings && <section className="desktop-service-card" id="settings-sketchup" tabIndex={-1}>
                <div className="desktop-service-trigger">
                  <FolderOpen size={18} className="desktop-settings-muted shrink-0" />
                  <div className="min-w-0 flex-1">
                    <strong className="text-sm font-semibold">SketchUp 2025</strong>
                    <p className="desktop-settings-muted mt-1 break-all text-xs">{preferences.sketchUpExecutable || '按路径导入 SKP 所用的安装程序'}</p>
                  </div>
                  <button type="button" className="secondary-button shrink-0" disabled={busy}
                    onClick={() => void run(async () => onSaved(await desktop!.chooseSketchUp()), '')}>选择程序</button>
                </div>
              </section>}
              {page === 'agent' && !commercialMode && <section className="desktop-service-card">
                <button type="button" id="settings-agent" disabled={busy} aria-expanded={editing === 'agent'}
                  onClick={() => setEditing(editing === 'agent' ? null : 'agent')} className="desktop-service-trigger">
                  <Bot size={18} className="desktop-settings-muted shrink-0" />
                  <span className="flex-1"><strong className="block text-sm font-semibold">自有密钥</strong><span className="desktop-settings-muted">OpenAI 兼容助手</span></span>
                  <span className="desktop-settings-muted">{preferences.services.agent.configured ? '已保存' : '未配置'}</span>
                </button>
                {editing === 'agent' && <ServiceForm saved={preferences.services.agent} busy={busy}
                  onSave={input => run(async () => onSaved(await desktop!.saveService('agent', input)), '服务设置已保存。')}
                  onClear={() => void run(async () => onSaved(await desktop!.clearService('agent')), 'API Key 已清除。')} />}
              </section>}
            </div>
          )}
          <div className={`mt-5 min-h-5 text-xs ${failed ? 'desktop-status-error' : 'desktop-settings-muted'}`} aria-live="polite">{busy ? '正在处理…' : message}</div>
          </div>
        </div>
      </div>
    </dialog>
  );
}

function ServiceForm({ saved, busy, onSave, onClear }: {
  saved: ServiceSettings; busy: boolean;
  onSave(input: { baseUrl: string; model: string; apiKey: string }): Promise<boolean>; onClear(): void;
}) {
  const [baseUrl, setBaseUrl] = useState(saved.baseUrl);
  const [model, setModel] = useState(saved.model);
  const [apiKey, setApiKey] = useState('');
  return (
    <form autoComplete="off" className="desktop-service-form" onSubmit={(event) => {
      event.preventDefault();
      void onSave({ baseUrl, model, apiKey }).then((saved) => { if (saved) setApiKey(''); });
    }}>
      <label className="field-label"><span>服务地址</span><input className="field-control" type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://example.com/v1" required /></label>
      <label className="field-label"><span>模型</span><input className="field-control" value={model} onChange={(event) => setModel(event.target.value)} required /></label>
      <label className="field-label"><span>API Key</span><input className="field-control" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={saved.configured ? `已保存 ····${saved.last4}` : '输入 API Key'} required={!saved.configured} /></label>
      <div className="flex justify-end gap-2">
        {saved.configured && <button type="button" className="secondary-button" disabled={busy} onClick={onClear}>清除 Key</button>}
        <button type="submit" className="primary-button" disabled={busy}>保存</button>
      </div>
    </form>
  );
}
