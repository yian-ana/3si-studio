import { useEffect, useRef, useState } from 'react';
import { Bot, Download, ExternalLink, FolderOpen, Globe, Keyboard, Loader2, Monitor, Moon, Plug, RefreshCw, Search, Settings, Sparkles, Sun, X } from 'lucide-react';
import type { ProjectSummary, ProjectWorkspace, AgentProvider, ImageServiceProfile, ServiceModelChoice, ServicePurpose, SketchUpImport } from '../types';
import { ImageServiceSettings, type ImageServiceInput } from './ImageServiceSettings';
import { getPurposeLabel, purposeLabels } from '../lib/imageServices';
import type { TrialAction, TrialCredentials, TrialStatus, TrialUsageData } from './TrialAccount';
import { useI18n } from '../lib/i18n';

export type ServiceKind = 'render' | 'gpt' | 'analysis' | 'agent' | 'seedance' | 'openai' | 'google' | 'magi';
export type SettingsSection = 'general' | 'shortcuts' | 'claude' | 'image-services' | 'agent' | `service-${ServicePurpose}`;
export type ClaudeState = 'unchecked' | 'missing' | 'unavailable' | 'signed-out' | 'connected';
type Theme = 'system' | 'light' | 'dark';
type LocalAgent = Exclude<AgentProvider, 'custom' | 'cloud'>;
type AcpAgent = 'codebuddy' | 'antigravity';
type ModelSelectableAgent = AcpAgent | 'codex';

interface ServiceSettings {
  baseUrl: string;
  model: string;
  last4: string | null;
  configured: boolean;
}

interface AgentUsageWindow {
  group?: string;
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
  usage?: AgentUsageWindow[];
}

function quotaLabel(minutes: number, isEn: boolean, group?: string) {
  const base = minutes === 10080
    ? (isEn ? 'This Week' : '本周')
    : minutes % 60 === 0
      ? (isEn ? `${minutes / 60}h` : `${minutes / 60} 小时`)
      : (isEn ? `${minutes}m` : `${minutes} 分钟`);
  return group ? `${group} · ${base}` : base;
}

function AgentQuota({ agent, usage = [], empty }: { agent: string; usage?: AgentUsageWindow[]; empty: string }) {
  const { isEn, t } = useI18n();
  const quotaReset = new Intl.DateTimeFormat(isEn ? 'en-US' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const windows = usage.filter(item => item.resetsAt === null || item.resetsAt > Date.now());
  const grouped = windows.some(item => Boolean(item.group));
  return <div className="desktop-agent-quota">
    {windows.length ? windows.map(({ group, minutes, usedPercent, resetsAt }, index) => (
      <div className={grouped ? 'desktop-agent-quota-row grouped' : 'desktop-agent-quota-row'} key={`${group ?? ''}-${minutes}-${index}`}>
        <span className="truncate" title={quotaLabel(minutes, isEn, group)}>{quotaLabel(minutes, isEn, group)}</span>
        <progress max={100} value={usedPercent} aria-label={`${quotaLabel(minutes, isEn, group)} ${agent}`} />
        <span className="desktop-agent-quota-info">
          <strong>{t(`已用 ${Math.round(usedPercent)}%`, `${Math.round(usedPercent)}% used`)}</strong>
          {resetsAt !== null && <span>{t(`${quotaReset.format(resetsAt)} 重置`, `Resets ${quotaReset.format(resetsAt)}`)}</span>}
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
  codex: {
    enabled: boolean;
    connected: boolean;
    email: string | null;
    plan: string | null;
    usage: AgentUsageWindow[];
    models?: { id: string; name: string; isDefault?: boolean }[];
    currentModel?: string | null;
  };
  claude?: ClaudeStatus;
  codebuddy?: AcpStatus;
  antigravity?: AcpStatus;
  agentPrograms?: Partial<Record<LocalAgent, string>>;
  agentInstallCommands?: Partial<Record<LocalAgent, string>>;
  agentModels?: Partial<Record<ModelSelectableAgent, string>>;
  services: Record<ServiceKind, ServiceSettings>;
  imageServices?: ImageServiceProfile[];
  serviceAssignments?: Partial<Record<ServicePurpose, ServiceModelChoice | null>>;
}

export type McpEntry = { id: string; name: string; connected: boolean; count: number };
export type MaxReport = {
  nodes:number; recoveredFaces:number; sourceObjects?:number; materials:number; embedded:number; mapped:number; cameras:number;
  found:number; missing:string[]; broken:string[]; approximate:string[]; simplified:string[]; relinked:string[];
  geometryWarnings:number; materialWarnings:number; warnings:string[];
};
export type MaxState = {available:boolean; ready:boolean};
interface DesktopBridge {
  maxStatus?():Promise<MaxState>;
  maxInstall?():Promise<MaxState>;
  maxConvert?(file:File, chooseMaps:boolean):Promise<{id:string;report:MaxReport}|null>;
  maxSave?(id:string, workspace:ProjectWorkspace, existingProject?:{id:string;name:string;createdAt?:string}):Promise<ProjectSummary>;
  maxRelease?(id:string):Promise<void>;
  maxCancel?():Promise<void>;
  maxCredits?(id:'blender'|'ultra'|'maxdrop'|'zstandard'|'gpl'):Promise<void>;
  onMaxProgress?(callback:(stage:string)=>void):()=>void;
  mcpManage?(operation: 'list' | 'save' | 'remove' | 'connect' | 'disconnect' | 'guide', data?: { id?: string; name?: string; config?: string }): Promise<McpEntry[] | void>;
  onMcpChanged?(callback: () => void): () => void;
  mcpExecute?(id: string, data: Record<string, unknown>): Promise<unknown>;
  mcpCancel?(id: string): Promise<void>;
  getTrialStatus?(): Promise<TrialStatus>;
  getTrialUsage?(): Promise<TrialUsageData>;
  chargeTrialFeature?(body: { feature: string; label?: string }): Promise<{ ok: boolean; feature: string; chargedPoints: number; balancePoints: number }>;
  sendTrialCode?(email: string): Promise<{ ok: boolean; email: string; expiresInSeconds: number; cooldownSeconds: number }>;
  connectTrial(action: TrialAction, input: TrialCredentials): Promise<TrialStatus>;
  disconnectTrial(): Promise<TrialStatus>;
  skpFilePath(file: File): string;
  readClipboardImage?(): Promise<string | null>;
  writeClipboardImage?(dataUrl: string): Promise<boolean>;
  getSettings(): Promise<DesktopPreferences>;
  connectCodex(): Promise<DesktopPreferences>;
  disconnectCodex(): Promise<DesktopPreferences>;
  detectClaude(): Promise<DesktopPreferences>;
  disconnectClaude(): Promise<DesktopPreferences>;
  openClaudeUsage(): Promise<void>;
  openCodeBuddyUsage?(): Promise<void>;
  connectCodeBuddy(): Promise<DesktopPreferences>;
  disconnectCodeBuddy(): Promise<DesktopPreferences>;
  connectAntigravity(): Promise<DesktopPreferences>;
  disconnectAntigravity(): Promise<DesktopPreferences>;
  runAgentInstall(id: LocalAgent): Promise<void>;
  openAgentLogin(id: LocalAgent): Promise<void>;
  chooseAgentProgram(id: LocalAgent, reset?: boolean): Promise<DesktopPreferences>;
  setAgentModel(id: ModelSelectableAgent, model: string): Promise<DesktopPreferences>;
  openOfficialApiKeys(kind: 'openai' | 'google' | 'magi'): Promise<void>;
  onDccViewport?(callback: (seq: number) => void): () => void;
  onClaudeStatus(callback: (status: ClaudeStatus) => void): () => void;
  onAntigravityStatus?(callback: (status: AcpStatus) => void): () => void;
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
  const { locale, setLocale, isEn, t, tr } = useI18n();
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

  const claudeLabels: Record<ClaudeState, string> = {
    unchecked: t('尚未检测', 'Not checked yet'),
    missing: t('未找到本机组件', 'Local CLI not found'),
    unavailable: t('检测失败，请检查或更新 Claude Code', 'Check failed — verify or update Claude Code'),
    'signed-out': t('请在官方 Claude Code 登录', 'Sign in inside official Claude Code CLI'),
    connected: t('本机 Claude Code 账号', 'Local Claude Code Account'),
  };

  const themes = [
    { value: 'system', label: t('跟随系统', 'System'), Icon: Monitor },
    { value: 'light', label: t('浅色', 'Light'), Icon: Sun },
    { value: 'dark', label: t('深色', 'Dark'), Icon: Moon },
  ] as const;

  const navigation = [
    { section: 'general', label: t('通用', 'General'), Icon: Settings },
    { section: 'agent', label: '3SI Agent', Icon: Bot },
    { section: 'image-services', label: t('服务', 'Providers'), Icon: Sparkles },
    { section: 'shortcuts', label: t('键盘快捷键', 'Shortcuts'), Icon: Keyboard },
  ] as const;

  const searchItems: { section: SettingsSection; id: string; label: string; category: string; keywords: string }[] = [
    { section: 'general', id: 'settings-language', label: t('语言', 'Language'), category: t('通用', 'General'), keywords: '语言 language english 中文 英文' },
    { section: 'general', id: 'settings-theme', label: t('主题', 'Theme'), category: t('通用', 'General'), keywords: '外观 浅色 深色 跟随系统 颜色 theme light dark appearance' },
    { section: 'general', id: 'settings-folder', label: t('默认项目保存位置', 'Default Storage Folder'), category: t('通用', 'General'), keywords: '存储位置 项目库 文件夹 默认 目录 空间 folder storage path' },
    { section: 'general', id: 'settings-plugins', label: t('建模软件插件', '3D Software Plugins'), category: t('通用', 'General'), keywords: '插件 SketchUp 3ds Max Blender plugin install' },
    { section: 'general', id: 'settings-about', label: t('关于', 'About & Updates'), category: t('通用', 'General'), keywords: '版本 更新 3SI version update' },
    { section: 'agent', id: 'settings-codex', label: 'Codex', category: '3SI Agent', keywords: '智能体 助手 连接 账号 登录 agent codex' },
    { section: 'claude', id: 'settings-claude', label: 'Claude Code', category: '3SI Agent', keywords: '智能体 助手 连接 账号 登录 安装 agent claude' },
    { section: 'agent', id: 'settings-codebuddy', label: 'CodeBuddy Code', category: '3SI Agent', keywords: '腾讯 智能体 助手 连接 登录 安装 codebuddy' },
    { section: 'agent', id: 'settings-antigravity', label: 'Google Antigravity', category: '3SI Agent', keywords: 'Google 谷歌 智能体 助手 连接 登录 安装 antigravity' },
    { section: 'agent', id: 'settings-sketchup', label: 'SketchUp 2025', category: '3SI Agent', keywords: 'SKP 导入 文件 安装 插件' },
    { section: 'agent', id: 'settings-agent', label: t('自有密钥', 'Custom API Key'), category: '3SI Agent', keywords: '智能体 助手 模型 服务地址 API Key 密钥 byok' },
    { section: 'image-services', id: 'settings-image-services', label: t('服务商', 'Providers'), category: t('服务', 'Providers'), keywords: '3SI 添加 自定义 服务地址 API Key 密钥 OpenAI Google Gemini Seedance Sand.ai MAGI-2 provider' },
    ...(Object.keys(purposeLabels) as ServicePurpose[]).filter(purpose => purpose !== 'analysis').map(purpose => ({
      section: `service-${purpose}` as const, id: `settings-service-${purpose}`,
      label: getPurposeLabel(purpose), category: t('服务', 'Providers'), keywords: '默认模型 选择模型 风格 default model',
    })),
    { section: 'shortcuts', id: 'settings-shortcuts', label: t('键盘快捷键', 'Keyboard Shortcuts'), category: t('帮助', 'Help'), keywords: 'Enter Shift Esc WASD QE 升降 相机 操作 shortcuts hotkeys' },
  ];

  const shortcutGroups = [
    {
      title: t('3D 视口与手动同步', '3D Viewport & Manual Sync'),
      items: [
        [t('第一人称前后左右漫游', 'First-Person Forward/Back/Left/Right Fly'), 'W / A / S / D'],
        [t('垂直上升 / 垂直下降视线高度', 'Elevate Up / Lower Down Vertically'), 'E / Q'],
        [t('慢速精细漫游（0.2 倍速微调机位）', 'Slow Fine Camera Fly (0.2× speed)'), 'Shift + W/A/S/D/Q/E'],
        [t('原地转动视角（两点透视下自动锁定防歪）', 'Look Around (Level-locked in 2-Point)'), t('按住鼠标右键拖动', 'Right-Drag')],
        [t('平移 / 推拉相机', 'Pan / Dolly Camera'), t('中键拖动 / 滚轮', 'Middle-Drag / Wheel')],
        [t('微调平移与推拉', 'Fine Pan & Dolly'), t('Shift + 中键拖动或滚轮', 'Shift + Middle-Drag or Wheel')],
        [t('顶视图 / 前视图 / 左视图 / 透视图', 'Top / Front / Left / Perspective View'), 'T / F / L / P'],
        [t('进入所选渲染相机视图', 'Enter Selected Camera View'), 'C'],
        [t('切换线框与材质或白模显示', 'Toggle Wireframe / Clay Display'), 'F3'],
        [t('显示或隐藏 SketchUp 模型边线', 'Toggle SketchUp Model Edges'), 'F4'],
        [t('材质区域多选 / 同编号追加标点', 'Multi-Select Surfaces / Add Pin Target'), t('Ctrl（或 Shift）+ 左键点击', 'Ctrl (or Shift) + Left-Click')],
        [t('取消放置相机 / 关闭弹窗', 'Cancel Camera Placement / Close Dialog'), 'Esc'],
      ],
    },
    {
      title: t('无限画布', 'Infinite Canvas'),
      items: [
        [t('框选多个节点 / 平移画布', 'Marquee Select / Pan Canvas'), t('空白处左键拖动 / 鼠标中键拖动', 'Empty Left-Drag / Middle-Drag')],
        [t('缩放画布', 'Zoom Canvas'), t('鼠标滚轮', 'Mouse Wheel')],
        [t('全选画布所有节点', 'Select All Nodes'), 'Ctrl + A'],
        [t('删除选中节点或选中的连线', 'Delete Selected Nodes or Wire'), 'Delete / Backspace'],
        [t('快速复制节点', 'Quick Duplicate Node'), t('Shift + 左键点击节点', 'Shift + Left-Click Node')],
        [t('将剪贴板图片直接粘贴进画布', 'Paste Clipboard Image onto Canvas'), 'Ctrl + V'],
        [t('撤销上一步节点移动或调整', 'Undo Last Node Move / Resize'), 'Ctrl + Z'],
        [t('快速断开连线', 'Quick Disconnect Wire'), t('双击连线', 'Double-Click Wire')],
        [t('大图预览 / 长提示词大窗编辑', 'Full Image Preview / Expand Text Editor'), t('双击图片节点 / 双击文本节点', 'Double-Click Image / Text Node')],
      ],
    },
    {
      title: t('3SI Agent 助手', '3SI Agent'),
      items: [
        [t('发送助手消息', 'Send Agent Message'), 'Enter'],
        [t('在助手输入框换行', 'New Line in Agent Input'), 'Shift + Enter'],
        [t('唤起本地技能菜单', 'Open Skills Menu'), '@'],
        [t('粘贴截图或复制的图片作为参考图', 'Paste Screenshot / Image as Reference'), 'Ctrl + V'],
      ],
    },
  ] as const;

  const query = search.trim().toLowerCase();
  const commercialMode = Boolean(preferences?.commercialMode);
  const showSketchUpSettings = Boolean(preferences && !preferences.nativeSkp);
  const hiddenCommercialIds = new Set(['settings-codex', 'settings-claude', 'settings-codebuddy', 'settings-antigravity', 'settings-agent']);
  const results = query ? searchItems.filter((item) => {
    if (item.id === 'settings-sketchup' && !showSketchUpSettings) return false;
    if (commercialMode && hiddenCommercialIds.has(item.id)) return false;
    const keywords = commercialMode && item.id === 'settings-image-services'
      ? '3SI 官方 云端 服务 模型 cloud models'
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
    const bridge = window.threesiDesktop;
    if (!bridge?.onUpdateProgress) return;
    return bridge.onUpdateProgress((payload) => setUpdateProgress(payload));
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
      setMessage(error instanceof Error ? tr(error.message) : t('操作失败，请重试。', 'Operation failed. Please try again.'));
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
      <summary className="cursor-pointer text-xs">{t('连接组件', 'CLI Bridge')}</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="secondary-button" id={`agent-install-button-${id}`} disabled={busy || !command}
          aria-expanded={confirmInstall} aria-controls={`agent-install-confirm-${id}`}
          onClick={() => confirmInstall ? closeAgentInstall() : setInstallAgent(id)}>{t('安装连接组件', 'Install CLI Bridge')}</button>
        <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(() => desktop!.openAgentLogin(id), t('请在终端完成登录，随后返回这里重新检测。', 'Complete sign-in in the terminal, then click Re-check here.'))}>{t('在终端登录', 'Sign In via Terminal')}</button>
        <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(async () => onSaved(await desktop!.chooseAgentProgram(id)))}>{t('手动选择程序', 'Select Executable')}</button>
        {chosen && <button type="button" className="secondary-button" disabled={busy}
          onClick={() => void run(async () => onSaved(await desktop!.chooseAgentProgram(id, true)))}>{t('恢复自动检测', 'Reset Auto-Detect')}</button>}
      </div>
      {confirmInstall && <div id={`agent-install-confirm-${id}`} role="group" aria-label={t(`确认安装 ${name} 连接组件`, `Confirm ${name} CLI installation`)}
        className="mt-3 grid gap-3 rounded-md border border-[var(--desktop-border)] bg-[var(--desktop-surface)] p-3">
        <p className="text-xs">{t(`将在 PowerShell 中运行 ${name} 的官方安装命令。`, `Run the official ${name} installation command in PowerShell.`)}</p>
        <pre className="m-0 whitespace-pre-wrap break-all rounded-md border border-[var(--desktop-border)] bg-[var(--desktop-control)] px-3 py-2 text-xs"><code>{command}</code></pre>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className="secondary-button" disabled={busy} onClick={closeAgentInstall}>{t('取消', 'Cancel')}</button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => {
            void run(() => desktop!.runAgentInstall(id), t('已打开安装终端。安装完成后，可在终端登录并返回检测。', 'Installer terminal opened. Sign in once finished and click Re-check.'))
              .then(opened => { if (opened) closeAgentInstall(); });
          }}>{t('运行安装', 'Run Install')}</button>
        </div>
      </div>}
      {chosen && <p className="desktop-settings-muted mt-2 text-xs">{t(`已选择 ${chosen}，连接后生效。`, `Selected ${chosen} — reconnect to apply.`)}</p>}
    </details>;
  }

  return (
    <dialog ref={dialogRef} aria-label={t('设置', 'Settings')} className="desktop-interface desktop-settings"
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
        <nav aria-label={t('设置分类', 'Settings Categories')} className="desktop-settings-nav">
          <label className="desktop-settings-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label={t('搜索设置', 'Search settings')} placeholder={t('搜索设置', 'Search settings…')} value={search} disabled={busy}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) selectResult(results[0]);
              }} />
          </label>
          {query ? (
            <div className="mt-4">
              {results.length ? results.map((item) => <button type="button" disabled={busy} key={item.id} className="desktop-settings-link desktop-search-result"
                onClick={() => selectResult(item)}><span>{item.label}</span><small>{item.category}</small></button>)
                : <div role="status" className="desktop-settings-muted px-2 text-sm">{t('未找到相关设置', 'No matching settings')}</div>}
            </div>
          ) : navigation.map(({ section: target, label, Icon }, index) => (
            <div key={target}>
              {(index === 0 || target === 'shortcuts') && <div className="desktop-settings-nav-label">{index === 0 ? t('设置', 'Settings') : t('帮助', 'Help')}</div>}
              <button type="button" autoFocus={target === 'general'} disabled={busy} onClick={() => onSection(target)}
                aria-current={page === target ? 'page' : undefined} className="desktop-settings-link"><Icon size={17} />{label}</button>
            </div>
          ))}
        </nav>
        <div className="desktop-settings-content">
          <header className="desktop-settings-heading">
            <h2 className="text-2xl font-semibold">{heading}</h2>
            <button type="button" aria-label={t('关闭设置', 'Close settings')} className="icon-button-small" disabled={busy} onClick={onClose}><X size={18} /></button>
          </header>
          <div className="desktop-settings-scroll" ref={contentRef}>
          {!preferences && section !== 'shortcuts' && (
            <div className="flex items-center gap-3 text-sm desktop-settings-muted">
              {busy && <Loader2 size={16} className="animate-spin" />}
              <span>{t('设置尚未载入', 'Settings not loaded yet')}</span>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(onReload)}>{t('重新加载', 'Reload')}</button>
            </div>
          )}
          {preferences && section === 'general' && (
            <>
              <h3 className="desktop-setting-group">{t('账号', 'Account')}</h3>
              <div className="desktop-setting-row" id="settings-account" tabIndex={-1}>
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">
                    {(trialStatus?.license?.username || trialStatus?.license?.email || '3')[0].toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-medium">
                      {trialStatus?.license?.state === 'active'
                        ? (trialStatus.license.username || trialStatus.license.email || t('3SI 用户', '3SI User'))
                        : t('未登录 3SI 账号', 'Not signed in to 3SI')}
                    </div>
                    <div className="desktop-settings-muted mt-0.5 truncate text-xs">
                      {trialStatus?.license?.state === 'active'
                        ? t(
                            `${trialStatus.license.email || '3SI Cloud'} · 余额 ${trialStatus.license.balancePoints ?? 0} 积分`,
                            `${trialStatus.license.email || '3SI Cloud'} · Balance: ${trialStatus.license.balancePoints ?? 0} pts`,
                          )
                        : t('登录后可使用 3SI 官方出图/视频模型与云端智能体', 'Sign in to access curated 3SI Cloud rendering, video, and agent models')}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {trialStatus?.license?.state === 'active' ? (
                    <>
                      <button type="button" className="secondary-button" disabled={busy}
                        onClick={() => void run(() => desktop!.openExternalUrl!('https://3sicloud.yiandesign.cc/account'))}>
                        {t('管理账号', 'Manage Account')} <ExternalLink size={13} />
                      </button>
                      {onOpenCloudAccount && <button type="button" className="secondary-button" disabled={busy} onClick={onOpenCloudAccount}>
                        {t('切换 / 退出', 'Switch / Sign Out')}
                      </button>}
                    </>
                  ) : (
                    onOpenCloudAccount && <button type="button" className="primary-button" disabled={busy} onClick={onOpenCloudAccount}>
                      {t('登录 3SI 账号', 'Sign in to 3SI')}
                    </button>
                  )}
                </div>
              </div>
              <h3 className="desktop-setting-group">{t('外观与语言', 'Appearance & Language')}</h3>
              <div className="desktop-setting-row" id="settings-language" tabIndex={-1}>
                <div>
                  <div className="font-medium">{t('界面语言', 'Language')}</div>
                  <p className="desktop-settings-muted mt-1">{t('切换 3SI Studio 工作台显示语言。', 'Choose the display language for 3SI Studio.')}</p>
                </div>
                <div className="desktop-theme-picker" role="group" aria-label={t('界面语言', 'Language')}>
                  <button type="button" aria-pressed={locale === 'zh'} disabled={busy} onClick={() => setLocale('zh')}>
                    <Globe size={15} />简体中文
                  </button>
                  <button type="button" aria-pressed={locale === 'en'} disabled={busy} onClick={() => setLocale('en')}>
                    <Globe size={15} />English
                  </button>
                </div>
              </div>
              <div className="desktop-setting-row" id="settings-theme" tabIndex={-1}>
                <div>
                  <div className="font-medium">{t('主题', 'Theme')}</div>
                  <p className="desktop-settings-muted mt-1">{t('选择 3SI 的界面配色。', 'Choose the color theme for 3SI Studio.')}</p>
                </div>
                <div className="desktop-theme-picker" role="group" aria-label={t('主题', 'Theme')}>
                  {themes.map(({ value, label, Icon }) => <button type="button" key={value} aria-pressed={preferences.theme === value}
                    disabled={busy} onClick={() => void run(async () => onSaved(await desktop!.setTheme(value)))}>
                    <Icon size={15} />{label}
                  </button>)}
                </div>
              </div>
              <h3 className="desktop-setting-group">{t('存储位置', 'Storage')}</h3>
              <div className="desktop-setting-row" id="settings-folder" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">{t('全局技能、工作流与资源库位置', 'Global Skills, Workflows & Library Location')}</div>
                  <div className="desktop-settings-muted mt-1 break-all">{preferences.folder}</div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    {t(
                      '用于存放全局技能（skills/*.md）、工作流（workflows/）、资源库（library/）及未指定路径时的默认项目；各项目产生的模型、效果图与画布资料均独立保存在项目各自的 .3si 文件夹中。',
                      'Stores global skills (skills/*.md), workflows (workflows/), library assets (library/), and default projects. Each project saves its own 3D models, renders, and canvas data inside its dedicated .3si folder.',
                    )}
                  </div>
                  {preferences.freeBytes !== null && <div className="desktop-settings-muted mt-1">{t(`所在磁盘剩余 ${(preferences.freeBytes / 1024 ** 3).toFixed(1)} GB`, `${(preferences.freeBytes / 1024 ** 3).toFixed(1)} GB free on disk`)}</div>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="secondary-button" disabled={busy || preferences.isDefaultFolder} onClick={() => void run(onResetFolder)}>{t('恢复默认', 'Reset Default')}</button>
                  {desktop?.openSkillsFolder && <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => desktop.openSkillsFolder!())}><FolderOpen size={14} /> {t('技能目录', 'Skills Folder')}</button>}
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => desktop!.openFolder())}><FolderOpen size={14} /> {t('打开', 'Open')}</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(onChooseFolder)}>{t('更改…', 'Change…')}</button>
                </div>
              </div>
              <h3 className="desktop-setting-group">{t('建模软件插件', '3D Software Plugins')}</h3>
              <div className="desktop-setting-row" id="settings-plugins" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">{t('视口同步与模型导入插件', 'Viewport Sync & Direct Import Plugins')}</div>
                  <p className="desktop-settings-muted mt-1 text-xs">
                    {t(
                      '安装后请重启 SketchUp、3ds Max 或 Blender。在插件中点「同步当前视口」发送一张画面。AI 建模连接默认关闭，需要时单独开启。',
                      'Restart SketchUp, 3ds Max or Blender after installation. Click Sync Current Viewport in the plugin to send one frame. Enable AI Modeling separately when needed.',
                    )}
                  </p>
                  {pluginInstallResult && <p className="mt-1.5 text-xs">{pluginInstallResult}</p>}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {desktop?.installDccPlugins && <button type="button" className="primary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await desktop.installDccPlugins!();
                      const okText = res.installed.length
                        ? t(`已安装到：${res.installed.join('、')}`, `Installed to: ${res.installed.join(', ')}`)
                        : t('未检测到已安装的建模软件目录', 'No supported 3D software installations detected');
                      const missText = res.notFound.length
                        ? t(`（未检测到：${res.notFound.join('、')}）`, ` (Not detected: ${res.notFound.join(', ')})`)
                        : '';
                      setPluginInstallResult(`${okText}${missText}`);
                    })}>
                    <Plug size={14} /> {t('一键安装插件', 'Install Plugins')}
                  </button>}
                  {desktop?.uninstallDccPlugins && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await desktop.uninstallDccPlugins!();
                      setPluginInstallResult(res.removed.length
                        ? t(`已卸载插件：${res.removed.join('、')}（重启建模软件后生效）`, `Uninstalled from: ${res.removed.join(', ')} (restart 3D app to apply)`)
                        : t('未检测到已安装的 3SI 建模软件插件', 'No installed 3SI plugins found'));
                    })}>
                    {t('一键卸载插件', 'Uninstall Plugins')}
                  </button>}
                  {desktop?.openPluginsFolder && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(() => desktop.openPluginsFolder!())}>
                    <FolderOpen size={14} /> {t('打开插件目录', 'Open Plugins Folder')}
                  </button>}
                </div>
              </div>
              <h3 className="desktop-setting-group">{t('关于', 'About')}</h3>
              <div className="desktop-setting-row" id="settings-about" tabIndex={-1}>
                <div className="min-w-0">
                  <div className="font-medium">3SI {preferences.version}</div>
                  <div className="desktop-settings-muted mt-1 text-xs">© 2026 3SI Studio · MIT</div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    <button className="underline" onClick={() => void desktop?.maxCredits?.('ultra')}>Max Ultra MCP · 3DGROUND ↗</button>
                    {' · '}{t('独立第三方工具，按原作者条款使用', 'External tool subject to its own terms')}
                  </div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    3SI MAX Converter · <button className="underline" onClick={() => void desktop?.maxCredits?.('gpl')}>GPL-3.0-or-later</button>
                    {' · '}<button className="underline" onClick={() => void desktop?.maxCredits?.('maxdrop')}>MaxDrop</button>
                    {' · '}<button className="underline" onClick={() => void desktop?.maxCredits?.('blender')}>Blender</button>
                    {' · '}<button className="underline" onClick={() => void desktop?.maxCredits?.('zstandard')}>python-zstandard</button>
                  </div>
                  <div className="desktop-settings-muted mt-1 text-xs">
                    {updateInfo
                      ? (updateInfo.hasUpdate
                        ? t(`发现新版本 ${updateInfo.latestVersion}（当前 ${updateInfo.currentVersion}）`, `New version ${updateInfo.latestVersion} available (current: ${updateInfo.currentVersion})`)
                        : t(`已是最新版本。上次检查：${new Date(updateInfo.checkedAt).toLocaleTimeString()}`, `Up to date. Last checked: ${new Date(updateInfo.checkedAt).toLocaleTimeString()}`))
                      : t('点击右侧按钮检查 3SI 最新版本。', 'Check for the latest 3SI Studio release.')}
                  </div>
                  {updateProgress && updateProgress.stage !== 'error' && (
                    <div className="mt-2 max-w-xs">
                      <div className="desktop-settings-muted flex items-center justify-between text-xs">
                        <span>{tr(updateProgress.message) || t('正在下载更新…', 'Downloading update…')}</span>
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
                      {showReleaseNotes ? t('收起更新内容', 'Hide Release Notes') : t('查看本次更新内容', 'View Release Notes')}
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
                        setUpdateProgress({ stage: 'downloading', percent: 0, receivedBytes: 0, totalBytes: 0, message: t('正在连接更新服务器…', 'Connecting to update server…') });
                        await desktop.downloadAndInstallUpdate!(updateInfo.downloadUrl);
                      })}>
                      {updateProgress?.stage === 'downloading' || updateProgress?.stage === 'verifying' || updateProgress?.stage === 'installing'
                        ? <><Loader2 size={13} className="animate-spin" /> {t('更新中…', 'Updating…')}</>
                        : <><Download size={13} /> {t('一键更新', 'One-Click Update')}</>}
                    </button>
                  )}
                  {updateInfo?.hasUpdate && desktop?.openExternalUrl && (
                    <button type="button" className="secondary-button" disabled={busy}
                      onClick={() => void run(() => desktop.openExternalUrl!(updateInfo.downloadUrl))}>
                      {t('手动下载', 'Manual Download')} <ExternalLink size={13} />
                    </button>
                  )}
                  {desktop?.checkForUpdates && <button type="button" className="secondary-button" disabled={busy}
                    onClick={() => void run(async () => {
                      const info = await desktop.checkForUpdates!();
                      setUpdateInfo(info);
                    })}>
                    <RefreshCw size={13} /> {t('检查更新', 'Check for Updates')}
                  </button>}
                </div>
              </div>
            </>
          )}
          {section === 'shortcuts' && (
            <div id="settings-shortcuts" tabIndex={-1}>
              {shortcutGroups.map((group) => (
                <div key={group.title}>
                  <h3 className="desktop-setting-group">{group.title}</h3>
                  <dl>
                    {group.items.map(([label, keys]) => (
                      <div key={label} className="desktop-setting-row">
                        <dt>{label}</dt>
                        <dd><kbd className="desktop-shortcut">{keys}</kbd></dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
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
                }, t('服务已保存，可在下方选择模型。', 'Provider saved. Select default models below.'))}
                onAssign={(purpose, choice) => void run(async () => onSaved(await desktop!.setServiceAssignment(purpose, choice)), t('默认模型已保存。', 'Default model saved.'))}
                onClear={(id) => void run(async () => onSaved(await desktop!.clearService(id)), t('API Key 已清除。', 'API Key cleared.'))}
              />}
              {page === 'agent' && (() => {
                const cloudActive = trialStatus?.license?.state === 'active';
                const cloudAgentCount = trialStatus?.models?.filter(m => m.purposes.includes('agent')).length ?? 0;
                return <section className="desktop-service-card p-4" id="settings-3si-agent" tabIndex={-1}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Sparkles size={18} className="desktop-settings-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-semibold">{t('3SI 官方智能体', '3SI Cloud Agent')}</strong>
                        <span className={cloudActive ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                          {cloudActive ? t('已连接', 'Connected') : t('未登录', 'Signed out')}
                        </span>
                      </div>
                      <p className="desktop-settings-muted mt-1 text-xs">
                        {cloudActive
                          ? t(
                              `${trialStatus?.license?.email || trialStatus?.license?.username || '3SI 账号'} · 余额 ${trialStatus?.license?.balancePoints ?? 0} 积分${cloudAgentCount > 0 ? ` · 可用 ${cloudAgentCount} 款云端对话模型` : ' · 暂未上架云端对话模型'}`,
                              `${trialStatus?.license?.email || trialStatus?.license?.username || '3SI Account'} · Balance: ${trialStatus?.license?.balancePoints ?? 0} pts${cloudAgentCount > 0 ? ` · ${cloudAgentCount} cloud chat models ready` : ' · No cloud chat models active'}`,
                            )
                          : t('登录 3SI 账号即可开箱使用官方云端智能体，无需单独安装本地工具。', 'Sign in to 3SI Cloud to use the built-in spatial agent out of the box — no local CLI needed.')}
                      </p>
                    </div>
                    {onOpenCloudAccount && <button type="button" disabled={busy} className={cloudActive ? 'secondary-button' : 'primary-button'}
                      onClick={onOpenCloudAccount}>
                      {cloudActive ? t('管理账号 / 积分', 'Manage Account / Credits') : t('登录 3SI 账号', 'Sign in to 3SI')}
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
                        ? [preferences.codex.email || t('本机 ChatGPT 账号', 'Local ChatGPT Account'), preferences.codex.plan].filter(Boolean).join(' · ')
                        : t('使用本机 Codex 登录的 ChatGPT 账号', 'Use your local Codex ChatGPT sign-in')}
                    </p>
                  </div>
                  {preferences.codex?.enabled ? <>
                    <span className={preferences.codex.connected ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                      {preferences.codex.connected ? t('已连接', 'Connected') : t('等待重新检测', 'Pending re-check')}
                    </span>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.connectCodex()), t('已刷新 Codex 账号和额度。', 'Refreshed Codex account and quota.'))}>{t('刷新额度', 'Refresh Quota')}</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.disconnectCodex()), t('已断开 3SI 中的 Codex 连接。', 'Disconnected Codex from 3SI.'))}>{t('断开连接', 'Disconnect')}</button>
                  </> : <button type="button" disabled={busy} className="primary-button"
                    onClick={() => void run(async () => onSaved(await desktop!.connectCodex()), t('已连接本机 Codex。', 'Connected to local Codex.'))}>{t('连接 Codex', 'Connect Codex')}</button>}
                </div>
                {preferences.codex?.connected && <AgentQuota agent="Codex" usage={preferences.codex.usage} empty={t('当前额度暂不可用，可稍后刷新。', 'Quota info currently unavailable. Refresh later.')} />}
                {preferences.codex?.connected && Boolean(preferences.codex.models?.length) && (
                  <label className="field-label mt-3">
                    <span>{t('使用模型', 'Model')}</span>
                    <select
                      className="field-control"
                      disabled={busy}
                      value={preferences.agentModels?.codex ?? ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        void run(
                          async () => onSaved(await desktop!.setAgentModel('codex', value)),
                          t('已更新 Codex 模型。', 'Updated Codex model.'),
                        );
                      }}
                    >
                      <option value="">
                        {preferences.codex.currentModel && !preferences.agentModels?.codex
                          ? t(`跟随默认（${preferences.codex.models?.find((m) => m.id === preferences.codex.currentModel)?.name || preferences.codex.currentModel}）`, `Follow default (${preferences.codex.models?.find((m) => m.id === preferences.codex.currentModel)?.name || preferences.codex.currentModel})`)
                          : t('跟随 Codex 默认模型', 'Follow Codex default')}
                      </option>
                      {preferences.codex.models?.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                  </label>
                )}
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
                    <span className="desktop-status-good text-xs">{t('已连接', 'Connected')}</span>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(() => desktop!.openClaudeUsage())}>{t('查看用量', 'View Usage')}</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.detectClaude()))}>{t('重新检测', 'Re-check')}</button>
                    <button type="button" disabled={busy} className="secondary-button"
                      onClick={() => void run(async () => onSaved(await desktop!.disconnectClaude()), t('已断开 3SI 中的 Claude Code 连接。', 'Disconnected Claude Code from 3SI.'))}>{t('断开连接', 'Disconnect')}</button>
                  </> : <>
                    <button type="button" className="primary-button" disabled={busy}
                      onClick={() => void run(async () => onSaved(await desktop!.detectClaude()))}>{t('连接 Claude Code', 'Connect Claude Code')}</button>
                  </>}
                </div>
                {preferences.claude?.state === 'connected' && <AgentQuota agent="Claude Code" usage={preferences.claude.usage}
                  empty={t('有会话用量数据时会在这里显示，也可打开官方用量页。', 'Session usage appears here when available, or open the official usage page.')} />}
                {agentSetup('claude', 'Claude Code')}
              </section>}
              {page === 'agent' && !commercialMode && ([
                ['codebuddy', isEn ? 'Tencent CodeBuddy Code' : '腾讯 CodeBuddy Code', () => desktop!.connectCodeBuddy(), () => desktop!.disconnectCodeBuddy()],
                ['antigravity', 'Google Antigravity', () => desktop!.connectAntigravity(), () => desktop!.disconnectAntigravity()],
              ] as const).map(([id, name, connect, disconnect]) => {
                const status = preferences[id];
                const models = status?.models ?? [];
                const saved = preferences.agentModels?.[id] ?? '';
                const model = models.some(item => item.id === saved) ? saved : '';
                const stateLabel = status?.desktopFound && (status.state === 'unchecked' || status.state === 'missing')
                  ? t('已发现 Antigravity 桌面版，需要安装连接组件。', 'Antigravity desktop app detected — install CLI bridge to connect.')
                  : status?.state === 'connected' ? [status.version, status.enabled ? t('已连接 · ACP', 'Connected · ACP') : t('已断开连接', 'Disconnected')].filter(Boolean).join(' · ')
                    : status?.state === 'unavailable' ? t('连接组件未能建立 ACP 会话，请检查版本后重试。', 'Failed to start ACP session — check version and retry.')
                      : status?.state === 'signed-out' ? t('已找到连接组件，请在终端登录。', 'CLI bridge found — please sign in via terminal.')
                        : claudeLabels[status?.state ?? 'unchecked'];
                return <section className="desktop-service-card p-4" id={`settings-${id}`} tabIndex={-1} key={id}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Bot size={18} className="desktop-settings-muted shrink-0" />
                    <div className="min-w-0 flex-1">
                      <strong className="text-sm font-semibold">{name}</strong>
                      <p className="desktop-settings-muted mt-1 text-xs" role="status">{stateLabel}</p>
                    </div>
                    {id === 'codebuddy' && status?.enabled && desktop?.openCodeBuddyUsage && (
                      <button type="button" className="secondary-button" disabled={busy}
                        onClick={() => void run(() => desktop.openCodeBuddyUsage!())}>{t('查看用量', 'View Usage')}</button>
                    )}
                    <button type="button" className={status?.enabled ? 'secondary-button' : 'primary-button'} disabled={busy}
                      onClick={() => void run(async () => onSaved(await connect()), id === 'antigravity' && status?.enabled ? t('已刷新 Antigravity 连接和额度。', 'Refreshed Antigravity connection and quota.') : '')}>
                      {status?.enabled ? (id === 'antigravity' ? t('刷新额度', 'Refresh Quota') : t('重新检测', 'Re-check')) : t('检测并启用', 'Detect & Enable')}
                    </button>
                    {status?.enabled && <button type="button" className="secondary-button" disabled={busy}
                      onClick={() => void run(async () => onSaved(await disconnect()))}>{t('断开连接', 'Disconnect')}</button>}
                  </div>
                  {id === 'antigravity' && status?.enabled && (
                    <AgentQuota agent="Google Antigravity" usage={status.usage}
                      empty={t('当前额度暂不可用，可点击“刷新额度”重试。', 'Quota info currently unavailable. Click Refresh Quota to retry.')} />
                  )}
                  {id === 'codebuddy' && status?.enabled && (
                    <div className="desktop-agent-quota">
                      <p className="desktop-settings-muted text-xs">{t('CodeBuddy CLI 暂未开放实时额度接口，可点击上方“查看用量”前往官方控制台查看。', 'CodeBuddy CLI does not expose live quota data yet. Click View Usage to check your quota in the official console.')}</p>
                    </div>
                  )}
                  {status?.enabled && models.length > 0 && <label className="field-label mt-3">{t('对话模型', 'Chat Model')}
                    <select className="field-control" value={model} disabled={busy}
                      onChange={event => {
                        const choice = event.currentTarget.value;
                        void run(async () => onSaved(await desktop!.setAgentModel(id, choice)));
                      }}>
                      <option value="">{t('使用客户端默认模型', 'Use client default model')}</option>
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
                    <p className="desktop-settings-muted mt-1 break-all text-xs">{preferences.sketchUpExecutable || t('按路径导入 SKP 所用的安装程序', 'SketchUp executable used for direct .skp import')}</p>
                  </div>
                  <button type="button" className="secondary-button shrink-0" disabled={busy}
                    onClick={() => void run(async () => onSaved(await desktop!.chooseSketchUp()), '')}>{t('选择程序', 'Select App')}</button>
                </div>
              </section>}
              {page === 'agent' && !commercialMode && <section className="desktop-service-card">
                <button type="button" id="settings-agent" disabled={busy} aria-expanded={editing === 'agent'}
                  onClick={() => setEditing(editing === 'agent' ? null : 'agent')} className="desktop-service-trigger">
                  <Bot size={18} className="desktop-settings-muted shrink-0" />
                  <span className="flex-1"><strong className="block text-sm font-semibold">{t('自有密钥', 'Custom API Key')}</strong><span className="desktop-settings-muted">{t('OpenAI 兼容助手', 'OpenAI-Compatible Agent')}</span></span>
                  <span className="desktop-settings-muted">{preferences.services.agent.configured ? t('已保存', 'Saved') : t('未配置', 'Not set')}</span>
                </button>
                {editing === 'agent' && <ServiceForm saved={preferences.services.agent} busy={busy}
                  onSave={input => run(async () => onSaved(await desktop!.saveService('agent', input)), t('服务设置已保存。', 'Provider settings saved.'))}
                  onClear={() => void run(async () => onSaved(await desktop!.clearService('agent')), t('API Key 已清除。', 'API Key cleared.'))} />}
              </section>}
            </div>
          )}
          <div className={`mt-5 min-h-5 text-xs ${failed ? 'desktop-status-error' : 'desktop-settings-muted'}`} aria-live="polite">{busy ? t('正在处理…', 'Processing…') : message}</div>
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
  const { t } = useI18n();
  const [baseUrl, setBaseUrl] = useState(saved.baseUrl);
  const [model, setModel] = useState(saved.model);
  const [apiKey, setApiKey] = useState('');
  return (
    <form autoComplete="off" className="desktop-service-form" onSubmit={(event) => {
      event.preventDefault();
      void onSave({ baseUrl, model, apiKey }).then((ok) => { if (ok) setApiKey(''); });
    }}>
      <label className="field-label"><span>{t('服务地址', 'Base URL')}</span><input className="field-control" type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://example.com/v1" required /></label>
      <label className="field-label"><span>{t('模型', 'Model ID')}</span><input className="field-control" value={model} onChange={(event) => setModel(event.target.value)} required /></label>
      <label className="field-label"><span>API Key</span><input className="field-control" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={saved.configured ? t(`已保存 ····${saved.last4}`, `Saved ····${saved.last4}`) : t('输入 API Key', 'Enter API Key')} required={!saved.configured} /></label>
      <div className="flex justify-end gap-2">
        {saved.configured && <button type="button" className="secondary-button" disabled={busy} onClick={onClear}>{t('清除密钥', 'Clear Key')}</button>}
        <button type="submit" className="primary-button" disabled={busy}>{t('保存', 'Save')}</button>
      </div>
    </form>
  );
}
