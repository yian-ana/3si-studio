import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Image, Layers, Plug, Plus, ScanEye, Sparkles, Video, WandSparkles } from 'lucide-react';
import type { ImageServiceProfile, ServiceModelChoice, ServicePurpose } from '../types';
import type { TrialStatus } from './TrialAccount';
import { choiceKey, modelOptions, purposeLabels } from '../lib/imageServices';

export type ImageServiceInput = Required<Pick<ImageServiceProfile, 'name' | 'protocol' | 'models' | 'purposes' | 'baseUrl'>> & { apiKey: string };

const supportedPurposes: Record<ImageServiceInput['protocol'], ServicePurpose[]> = {
  gemini: ['render', 'generate', 'edit'],
  gpt: ['render', 'generate', 'edit'],
  vision: ['analysis'],
  video: ['video'],
  seedance: ['video'],
  openai: ['render', 'generate', 'edit'],
  google: ['render', 'generate', 'edit'],
  magi: ['video'],
};

function ProfileForm({ profile, purpose, busy, onSave, onClose, onOpenApiKeys }: {
  profile?: ImageServiceProfile;
  purpose?: ServicePurpose;
  busy: boolean;
  onSave(input: ImageServiceInput): Promise<boolean>;
  onClose(): void;
  onOpenApiKeys(kind: 'openai' | 'google' | 'magi'): void;
}) {
  const [name, setName] = useState(profile?.name ?? '');
  const [protocol, setProtocol] = useState<ImageServiceInput['protocol']>(profile?.protocol ?? (purpose === 'video' ? 'video' : purpose === 'analysis' ? 'vision' : 'gemini'));
  const [baseUrl, setBaseUrl] = useState(profile?.baseUrl ?? '');
  const preset = Boolean(profile && !profile.id.startsWith('custom-'));
  const [models, setModels] = useState(preset ? profile?.preferredModel ?? '' : profile?.models.join('\n') ?? '');
  const [purposes, setPurposes] = useState<ServicePurpose[]>(profile?.purposes ?? supportedPurposes[protocol]);
  const [apiKey, setApiKey] = useState('');
  return <form className="desktop-service-form" autoComplete="off" onSubmit={(event) => {
    event.preventDefault();
    void onSave({ name, protocol, baseUrl, models: models.split(/[\n,，]+/).map(model => model.trim()).filter(Boolean), purposes, apiKey })
      .then(ok => { if (ok) onClose(); });
  }}>
    {!preset && <label className="field-label">服务名称<input className="field-control" value={name} onChange={e => setName(e.target.value)} required maxLength={60} /></label>}
    {profile?.id !== 'magi' && <label className="field-label">服务地址<input className="field-control" type="url" value={baseUrl}
      placeholder="https://example.com/v1" onChange={e => setBaseUrl(e.target.value)} readOnly={['seedance', 'openai', 'google'].includes(profile?.id ?? '')} required /></label>}
    <label className="field-label">API Key<input className="field-control" type="password" autoComplete="new-password" value={apiKey}
      placeholder={profile?.last4 ? `已保存 ····${profile.last4}` : '输入 API Key'}
      onChange={e => setApiKey(e.target.value)} required={!profile?.configured} /></label>
    {profile?.id === 'openai' && <p className="desktop-settings-muted text-xs">
      使用 OpenAI 平台的 API Key。<button className="underline" type="button" onClick={() => onOpenApiKeys('openai')}>获取 API Key</button>
    </p>}
    {profile?.id === 'google' && <p className="desktop-settings-muted text-xs">
      使用 Google AI Studio 的 Gemini API Key。<button className="underline" type="button" onClick={() => onOpenApiKeys('google')}>获取 API Key</button>
    </p>}
    {profile?.id === 'seedance' && <p className="desktop-settings-muted text-xs">
      使用火山方舟控制台的 API Key。请先开通 Seedance 模型，保存后可在「图生视频」选择模型。
    </p>}
    {profile?.id === 'magi' && <p className="desktop-settings-muted text-xs">
      在 Sand.ai 开通 MAGI-2 后填入 API Key。保存后可在画布的「图生视频」里选择。
      <button className="ml-1 underline" type="button" onClick={() => onOpenApiKeys('magi')}>获取 API Key</button>
    </p>}
    {!preset && <details open={!profile} className="grid gap-3">
    <summary className="cursor-pointer text-sm font-medium">接口与模型</summary>
    <label className="field-label mt-2">接口协议<select className="field-control" value={protocol} onChange={e => {
      const value = e.target.value as ImageServiceInput['protocol'];
      setProtocol(value);
      setPurposes(current => {
        const available = current.filter(purpose => supportedPurposes[value].includes(purpose));
        return available.length ? available : [...supportedPurposes[value]];
      });
    }}>
      <option value="gemini">Gemini 兼容接口（/v1beta/models）</option>
      <option value="gpt">OpenAI 兼容生图接口（/images/generations）</option>
      <option value="video">OpenAI 兼容视频接口（/videos）</option>
    </select></label>
    <label className="field-label mt-2">模型 ID<textarea className="field-control min-h-16" placeholder="每行一个模型 ID" value={models}
      onChange={e => setModels(e.target.value)} required /></label>
    <fieldset className="mt-2 flex flex-wrap gap-3">
      <legend className="mb-2 text-xs">以上模型适用的任务</legend>
      {supportedPurposes[protocol].filter(purpose => purpose !== 'analysis').map(purpose => <label key={purpose} className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={purposes.includes(purpose)} onChange={e => setPurposes(current =>
          e.target.checked ? [...current, purpose] : current.filter(item => item !== purpose))} />{purposeLabels[purpose]}
      </label>)}
    </fieldset></details>}
    <div className="flex gap-2">
      <button type="submit" className="primary-button" disabled={busy || !purposes.length}>保存服务</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>取消</button>
    </div>
  </form>;
}

const descriptions: Record<ServicePurpose, string> = {
  render: '用当前机位、构图参考和启用的控制图生成效果图',
  generate: '按提示词生成画布图片',
  edit: '修改画布里选中的图片',
  analysis: '从参考图提取风格和提示词',
  video: '用画布图片作为首帧生成视频',
};

const purposeIcons = { render: Layers, analysis: ScanEye, generate: Image, edit: WandSparkles, video: Video };

function DefaultModelPicker({ profiles, choice, purpose, busy, open, commercialMode = false, onOpen, onConnect, onAssign }: {
  profiles: ImageServiceProfile[];
  choice?: ServiceModelChoice | null;
  purpose: ServicePurpose;
  busy: boolean;
  open: boolean;
  commercialMode?: boolean;
  onOpen(open: boolean): void;
  onConnect(id: string): void;
  onAssign(choice: ServiceModelChoice | null): void;
}) {
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const chosen = modelOptions(profiles, purpose).find(model => choiceKey(model.choice) === choiceKey(choice));

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const anchor = trigger.current;
    const popup = menu.current;
    const scroll = anchor.closest('.desktop-settings-scroll');
    if (!scroll) return;
    function position() {
      const visible = scroll!.getBoundingClientRect();
      const button = anchor.getBoundingClientRect();
      const below = visible.bottom - button.bottom - 12;
      const above = button.top - visible.top - 12;
      const up = below < Math.min(popup.scrollHeight, 300) && above > below;
      popup.dataset.direction = up ? 'up' : 'down';
      popup.style.maxHeight = `${Math.max(80, Math.min(340, up ? above : below))}px`;
    }
    position();
    (popup.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? popup.querySelector<HTMLButtonElement>('button'))?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    scroll.addEventListener('scroll', position);
    return () => {
      window.removeEventListener('resize', position);
      scroll.removeEventListener('scroll', position);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open, onOpen]);

  const finish = (value: ServiceModelChoice | null) => {
    onOpen(false);
    onAssign(value);
    trigger.current?.focus();
  };

  const fallbackLabel = !choice
    ? '选择默认模型'
    : (choice.serviceId === '3si-cloud' || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(choice.model))
      ? (profiles.some(p => p.id === '3si-cloud') ? '原云端模型已下架（请重选）' : '请登录 3SI 或选择本地模型')
      : `${choice.model}（不可用）`;

  return <div className="desktop-default-picker" ref={root} onBlur={event => {
    if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onOpen(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      onOpen(false);
      trigger.current?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || (open && ['Home', 'End'].includes(event.key))) {
      event.preventDefault();
      if (!open) { onOpen(true); return; }
      const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      if (!buttons.length) return;
      const current = buttons.findIndex(button => button === document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : (current + (event.key === 'ArrowDown' || current < 0 ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  }}>
    <button type="button" ref={trigger} className="desktop-default-trigger" disabled={busy} aria-expanded={open}
      aria-controls={open ? menuId : undefined} aria-label={`${purposeLabels[purpose]}，${chosen?.label ?? fallbackLabel}`}
      title={chosen?.label ?? fallbackLabel} onClick={() => onOpen(!open)}>
      <span className="truncate">{chosen?.label ?? fallbackLabel}</span>
      <ChevronDown size={15} className="shrink-0 desktop-settings-muted" />
    </button>
    {open && <div id={menuId} ref={menu} className="desktop-default-menu" role="group" aria-label={`${purposeLabels[purpose]}模型`}>
      {profiles.map(profile => <div key={profile.id} className="desktop-default-group" role="group" aria-label={profile.name}>
        <div className="desktop-default-group-title">
          <span className="truncate" title={profile.name}>{profile.name}</span>
          {!profile.configured && <button type="button" onClick={() => onConnect(profile.id)} disabled={busy}
            aria-label={`连接${profile.name}`}><Plug size={13} /> 连接</button>}
        </div>
        {profile.models.map(model => {
          const active = chosen?.choice.serviceId === profile.id && chosen.choice.model === model;
          const displayLabel = profile.modelLabels?.[model] || model;
          return <button key={model} type="button" className="desktop-default-option" disabled={busy || !profile.configured}
            aria-pressed={active} title={displayLabel} onClick={() => finish({ serviceId: profile.id, model })}>
            <span className="truncate">{displayLabel}</span>{active && <Check size={15} aria-hidden="true" />}
          </button>;
        })}
      </div>)}
      {(!commercialMode || choice) && <div className="desktop-default-menu-actions">
        {!commercialMode && <button type="button" className="desktop-default-option" onClick={() => onConnect('new')} disabled={busy}><Plus size={14} /> 添加自定义服务</button>}
        {choice && <button type="button" className="desktop-default-option" onClick={() => finish(null)} disabled={busy}>清除默认模型</button>}
      </div>}
    </div>}
  </div>;
}

export function ImageServiceSettings({ profiles, cloudProfiles = [], trialStatus, commercialMode = false, assignments, focusPurpose, busy, onSave, onAssign, onClear, onOpenApiKeys, onOpenCloudAccount }: {
  profiles: ImageServiceProfile[];
  cloudProfiles?: ImageServiceProfile[];
  trialStatus?: TrialStatus;
  commercialMode?: boolean;
  assignments: Partial<Record<ServicePurpose, ServiceModelChoice | null>>;
  focusPurpose?: ServicePurpose;
  busy: boolean;
  onSave(id: string | null, input: ImageServiceInput): Promise<boolean>;
  onAssign(purpose: ServicePurpose, choice: ServiceModelChoice | null): void;
  onClear(id: string): void;
  onOpenApiKeys(kind: 'openai' | 'google' | 'magi'): void;
  onOpenCloudAccount?(): void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pendingPurpose, setPendingPurpose] = useState<ServicePurpose>();
  const [openedPurpose, setOpenedPurpose] = useState<ServicePurpose>();
  const form = useRef<HTMLDivElement>(null);
  const visibleProfiles = commercialMode ? [] : profiles;
  const profile = visibleProfiles.find(item => item.id === editing);
  const cloudActive = trialStatus?.license?.state === 'active';
  const cloudModelCount = trialStatus?.models?.length ?? 0;
  const allProfiles = [...cloudProfiles, ...visibleProfiles];
  function configure(id: string, purpose?: ServicePurpose) {
    setOpenedPurpose(undefined);
    setPendingPurpose(purpose);
    setEditing(id);
    requestAnimationFrame(() => {
      form.current?.scrollIntoView({ block: 'nearest' });
      form.current?.focus({ preventScroll: true });
    });
  }

  return <>
    <section id="settings-image-services" tabIndex={-1} className="desktop-service-providers">
      <h3 className="font-semibold">服务商</h3>
      <p className="desktop-settings-muted mt-1">服务商配置一次，三维工作台和画布共用。</p>
      <div className="desktop-service-pills">
        <button type="button" className="desktop-service-pill" disabled={busy}
          aria-expanded={editing === '3si-cloud'} title="3SI 官方云服务"
          onClick={() => editing === '3si-cloud' ? setEditing(null) : configure('3si-cloud')}>
          <span className={`desktop-service-dot${cloudActive ? ' configured' : ''}`} aria-hidden="true" />
          <Sparkles size={14} className="shrink-0" />
          <span className="truncate font-medium">3SI</span>
          <small className="desktop-settings-muted shrink-0">{cloudActive ? '已登录' : '未登录'}</small>
        </button>
        {visibleProfiles.map(item => <button type="button" key={item.id} className="desktop-service-pill" disabled={busy}
          aria-expanded={editing === item.id} title={item.name}
          onClick={() => editing === item.id ? setEditing(null) : configure(item.id)}>
          <span className={`desktop-service-dot${item.configured ? ' configured' : ''}`} aria-hidden="true" />
          <span className="truncate">{item.name}</span><small className="desktop-settings-muted shrink-0">{item.configured ? '已配置' : '未配置'}</small>
        </button>)}
        {!commercialMode && <button type="button" className="desktop-service-pill" disabled={busy} aria-expanded={editing === 'new'}
          onClick={() => editing === 'new' ? setEditing(null) : configure('new')}><Plus size={15} />添加服务</button>}
      </div>
      {editing === '3si-cloud' && <div ref={form} tabIndex={-1} className="desktop-service-card mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles size={15} />
              <h4 className="text-sm font-semibold">3SI 官方云服务</h4>
              <span className={cloudActive ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                {cloudActive ? '已连接' : '未登录'}
              </span>
            </div>
            <p className="desktop-settings-muted mt-1 text-xs">
              {cloudActive
                ? `账号：${trialStatus?.license?.email || trialStatus?.license?.username || '3SI 用户'} · 余额 ${trialStatus?.license?.balancePoints ?? 0} 积分 · 已同步 ${cloudModelCount} 款云端模型`
                : '登录 3SI 账号即可一键使用官方精选的出图与视频模型，无需自行配置 API Key。'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenCloudAccount && <button type="button" className="primary-button" disabled={busy} onClick={onOpenCloudAccount}>
              {cloudActive ? '管理账号 / 积分' : '登录 3SI 账号'}
            </button>}
            <button type="button" className="secondary-button" onClick={() => setEditing(null)}>收起</button>
          </div>
        </div>
      </div>}
      {!commercialMode && editing && editing !== '3si-cloud' && <div ref={form} tabIndex={-1} className="desktop-service-card mt-4">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h4 className="text-sm font-medium">{profile?.name ?? '自定义服务'}</h4>
          <div className="flex shrink-0 gap-1.5">
            {profile?.configured && <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              if (window.confirm(`清除「${profile.name}」的 API Key？`)) onClear(profile.id);
            }}>清除密钥</button>}
          </div>
        </div>
        <ProfileForm key={editing} profile={profile} purpose={pendingPurpose} busy={busy} onOpenApiKeys={onOpenApiKeys}
          onSave={async input => {
            const saved = await onSave(profile?.id ?? null, input);
            if (saved && pendingPurpose) {
              document.getElementById(`settings-service-${pendingPurpose}`)?.scrollIntoView({ block: 'nearest' });
              setOpenedPurpose(pendingPurpose);
            }
            return saved;
          }}
          onClose={() => setEditing(null)} />
      </div>}
    </section>
    <section aria-label="按用途选模型" className="desktop-default-models">
      <h3 className="font-semibold">默认模型</h3>
      {(Object.keys(purposeLabels) as ServicePurpose[]).filter(purpose => purpose !== 'analysis').map(purpose => {
        const Icon = purposeIcons[purpose];
        return <div key={purpose} id={`settings-service-${purpose}`} tabIndex={-1}
          className="desktop-default-row" data-highlighted={focusPurpose === purpose}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="desktop-purpose-icon"><Icon size={17} /></span>
            <div><strong className="text-sm font-medium">{purposeLabels[purpose]}</strong>
              <p className="desktop-settings-muted mt-0.5 text-xs">{descriptions[purpose]}</p></div>
          </div>
          <DefaultModelPicker profiles={allProfiles.filter(item => item.purposes.includes(purpose))}
            choice={assignments[purpose]} purpose={purpose} busy={busy} open={openedPurpose === purpose}
            commercialMode={commercialMode}
            onOpen={open => setOpenedPurpose(current => open ? purpose : current === purpose ? undefined : current)}
            onConnect={id => configure(id, purpose)} onAssign={choice => onAssign(purpose, choice)} />
        </div>;
      })}
    </section>
  </>;
}
