import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Image, Layers, Plug, Plus, ScanEye, Sparkles, Video, WandSparkles } from 'lucide-react';
import type { ImageServiceProfile, ServiceModelChoice, ServicePurpose } from '../types';
import type { TrialStatus } from './TrialAccount';
import { choiceKey, getPurposeLabel, modelOptions, purposeLabels } from '../lib/imageServices';
import { useI18n } from '../lib/i18n';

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
  const { t } = useI18n();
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
    {!preset && <label className="field-label">{t('服务名称', 'Provider Name')}<input className="field-control" value={name} onChange={e => setName(e.target.value)} required maxLength={60} /></label>}
    {profile?.id !== 'magi' && <label className="field-label">{t('服务地址', 'Base URL')}<input className="field-control" type="url" value={baseUrl}
      placeholder="https://example.com/v1" onChange={e => setBaseUrl(e.target.value)} readOnly={['seedance', 'openai', 'google'].includes(profile?.id ?? '')} required /></label>}
    <label className="field-label">API Key<input className="field-control" type="password" autoComplete="new-password" value={apiKey}
      placeholder={profile?.last4 ? t(`已保存 ····${profile.last4}`, `Saved ····${profile.last4}`) : t('输入 API Key', 'Enter API Key')}
      onChange={e => setApiKey(e.target.value)} required={!profile?.configured} /></label>
    {profile?.id === 'openai' && <p className="desktop-settings-muted text-xs">
      {t('使用 OpenAI 平台的 API Key。', 'Use an API Key from OpenAI Platform.')} <button className="underline" type="button" onClick={() => onOpenApiKeys('openai')}>{t('获取 API Key', 'Get API Key')}</button>
    </p>}
    {profile?.id === 'google' && <p className="desktop-settings-muted text-xs">
      {t('使用 Google AI Studio 的 Gemini API Key。', 'Use a Gemini API Key from Google AI Studio.')} <button className="underline" type="button" onClick={() => onOpenApiKeys('google')}>{t('获取 API Key', 'Get API Key')}</button>
    </p>}
    {profile?.id === 'seedance' && <p className="desktop-settings-muted text-xs">
      {t('使用火山方舟控制台的 API Key。请先开通 Seedance 模型，保存后可在「图生视频」选择模型。', 'Use a Volcengine Ark API Key with Seedance enabled. Selectable under Image-to-Video once saved.')}
    </p>}
    {profile?.id === 'magi' && <p className="desktop-settings-muted text-xs">
      {t('在 Sand.ai 开通 MAGI-2 后填入 API Key。保存后可在画布的「图生视频」里选择。', 'Enable MAGI-2 on Sand.ai and enter your API Key. Selectable under Image-to-Video once saved.')}
      <button className="ml-1 underline" type="button" onClick={() => onOpenApiKeys('magi')}>{t('获取 API Key', 'Get API Key')}</button>
    </p>}
    {!preset && <details open={!profile} className="grid gap-3">
    <summary className="cursor-pointer text-sm font-medium">{t('接口与模型', 'Protocol & Models')}</summary>
    <label className="field-label mt-2">{t('接口协议', 'API Protocol')}<select className="field-control" value={protocol} onChange={e => {
      const value = e.target.value as ImageServiceInput['protocol'];
      setProtocol(value);
      setPurposes(current => {
        const available = current.filter(purpose => supportedPurposes[value].includes(purpose));
        return available.length ? available : [...supportedPurposes[value]];
      });
    }}>
      <option value="gemini">{t('Gemini 兼容接口（/v1beta/models）', 'Gemini-Compatible (/v1beta/models)')}</option>
      <option value="gpt">{t('OpenAI 兼容生图接口（/images/generations）', 'OpenAI Images-Compatible (/images/generations)')}</option>
      <option value="video">{t('OpenAI 兼容视频接口（/videos）', 'OpenAI Video-Compatible (/videos)')}</option>
    </select></label>
    <label className="field-label mt-2">{t('模型 ID', 'Model IDs')}<textarea className="field-control min-h-16" placeholder={t('每行一个模型 ID', 'One model ID per line')} value={models}
      onChange={e => setModels(e.target.value)} required /></label>
    <fieldset className="mt-2 flex flex-wrap gap-3">
      <legend className="mb-2 text-xs">{t('以上模型适用的任务', 'Supported tasks for these models')}</legend>
      {supportedPurposes[protocol].filter(purpose => purpose !== 'analysis').map(purpose => <label key={purpose} className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={purposes.includes(purpose)} onChange={e => setPurposes(current =>
          e.target.checked ? [...current, purpose] : current.filter(item => item !== purpose))} />{getPurposeLabel(purpose)}
      </label>)}
    </fieldset></details>}
    <div className="flex gap-2">
      <button type="submit" className="primary-button" disabled={busy || !purposes.length}>{t('保存服务', 'Save Provider')}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>{t('取消', 'Cancel')}</button>
    </div>
  </form>;
}

const descriptionsZh: Record<ServicePurpose, string> = {
  render: '用当前机位、构图参考和启用的控制图生成效果图',
  generate: '按提示词生成画布图片',
  edit: '修改画布里选中的图片',
  analysis: '从参考图提取风格和提示词',
  video: '用画布图片作为首帧生成视频',
};

const descriptionsEn: Record<ServicePurpose, string> = {
  render: 'Generate photorealistic renders from the active 3D view & structure guides',
  generate: 'Generate canvas images from text prompts',
  edit: 'Edit or refine selected images on the infinite canvas',
  analysis: 'Extract spatial style & prompt attributes from reference images',
  video: 'Generate spatial videos using a canvas image as the start frame',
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
  const { t, tr } = useI18n();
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
    ? t('选择默认模型', 'Select default model')
    : (choice.serviceId === '3si-cloud' || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(choice.model))
      ? (profiles.some(p => p.id === '3si-cloud')
        ? t('原云端模型已下架（请重选）', 'Previous cloud model retired (reselect)')
        : t('请登录 3SI 或选择本地模型', 'Sign in to 3SI or pick a local model'))
      : `${choice.model} (${t('不可用', 'Unavailable')})`;

  const pLabel = getPurposeLabel(purpose);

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
      aria-controls={open ? menuId : undefined} aria-label={`${pLabel}, ${chosen?.label ?? fallbackLabel}`}
      title={chosen?.label ?? fallbackLabel} onClick={() => onOpen(!open)}>
      <span className="truncate">{chosen?.label ?? fallbackLabel}</span>
      <ChevronDown size={15} className="shrink-0 desktop-settings-muted" />
    </button>
    {open && <div id={menuId} ref={menu} className="desktop-default-menu" role="group" aria-label={`${pLabel} ${t('模型', 'Models')}`}>
      {profiles.map(profile => <div key={profile.id} className="desktop-default-group" role="group" aria-label={tr(profile.name)}>
        <div className="desktop-default-group-title">
          <span className="truncate" title={tr(profile.name)}>{tr(profile.name)}</span>
          {!profile.configured && <button type="button" onClick={() => onConnect(profile.id)} disabled={busy}
            aria-label={`${t('连接', 'Connect ')}${tr(profile.name)}`}><Plug size={13} /> {t('连接', 'Connect')}</button>}
        </div>
        {profile.models.map(model => {
          const active = chosen?.choice.serviceId === profile.id && chosen.choice.model === model;
          const displayLabel = tr(profile.modelLabels?.[model] || model);
          return <button key={model} type="button" className="desktop-default-option" disabled={busy || !profile.configured}
            aria-pressed={active} title={displayLabel} onClick={() => finish({ serviceId: profile.id, model })}>
            <span className="truncate">{displayLabel}</span>{active && <Check size={15} aria-hidden="true" />}
          </button>;
        })}
      </div>)}
      {(!commercialMode || choice) && <div className="desktop-default-menu-actions">
        {!commercialMode && <button type="button" className="desktop-default-option" onClick={() => onConnect('new')} disabled={busy}><Plus size={14} /> {t('添加自定义服务', 'Add Custom Provider')}</button>}
        {choice && <button type="button" className="desktop-default-option" onClick={() => finish(null)} disabled={busy}>{t('清除默认模型', 'Clear Default Model')}</button>}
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
  const { isEn, t, tr } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const [pendingPurpose, setPendingPurpose] = useState<ServicePurpose>();
  const [openedPurpose, setOpenedPurpose] = useState<ServicePurpose>();
  const form = useRef<HTMLDivElement>(null);
  const visibleProfiles = commercialMode ? [] : profiles;
  const profile = visibleProfiles.find(item => item.id === editing);
  const cloudActive = trialStatus?.license?.state === 'active';
  const cloudModelCount = trialStatus?.models?.length ?? 0;
  const allProfiles = [...cloudProfiles, ...visibleProfiles];
  const descriptions = isEn ? descriptionsEn : descriptionsZh;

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
      <h3 className="font-semibold">{t('服务商', 'Providers')}</h3>
      <p className="desktop-settings-muted mt-1">{t('服务商配置一次，三维工作台和画布共用。', 'Configure providers once — shared across 3D Viewport and Infinite Canvas.')}</p>
      <div className="desktop-service-pills">
        <button type="button" className="desktop-service-pill" disabled={busy}
          aria-expanded={editing === '3si-cloud'} title={t('3SI 官方云服务', '3SI Official Cloud')}
          onClick={() => editing === '3si-cloud' ? setEditing(null) : configure('3si-cloud')}>
          <span className={`desktop-service-dot${cloudActive ? ' configured' : ''}`} aria-hidden="true" />
          <Sparkles size={14} className="shrink-0" />
          <span className="truncate font-medium">3SI</span>
          <small className="desktop-settings-muted shrink-0">{cloudActive ? t('已登录', 'Signed in') : t('未登录', 'Signed out')}</small>
        </button>
        {visibleProfiles.map(item => <button type="button" key={item.id} className="desktop-service-pill" disabled={busy}
          aria-expanded={editing === item.id} title={tr(item.name)}
          onClick={() => editing === item.id ? setEditing(null) : configure(item.id)}>
          <span className={`desktop-service-dot${item.configured ? ' configured' : ''}`} aria-hidden="true" />
          <span className="truncate">{tr(item.name)}</span><small className="desktop-settings-muted shrink-0">{item.configured ? t('已配置', 'Ready') : t('未配置', 'Not set')}</small>
        </button>)}
        {!commercialMode && <button type="button" className="desktop-service-pill" disabled={busy} aria-expanded={editing === 'new'}
          onClick={() => editing === 'new' ? setEditing(null) : configure('new')}><Plus size={15} />{t('添加服务', 'Add Provider')}</button>}
      </div>
      {editing === '3si-cloud' && <div ref={form} tabIndex={-1} className="desktop-service-card mt-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles size={15} />
              <h4 className="text-sm font-semibold">{t('3SI 官方云服务', '3SI Cloud')}</h4>
              <span className={cloudActive ? 'desktop-status-good text-xs' : 'desktop-settings-muted text-xs'}>
                {cloudActive ? t('已连接', 'Connected') : t('未登录', 'Signed out')}
              </span>
            </div>
            <p className="desktop-settings-muted mt-1 text-xs">
              {cloudActive
                ? t(
                    `账号：${trialStatus?.license?.email || trialStatus?.license?.username || '3SI 用户'} · 余额 ${trialStatus?.license?.balancePoints ?? 0} 积分 · 已同步 ${cloudModelCount} 款云端模型`,
                    `Account: ${trialStatus?.license?.email || trialStatus?.license?.username || '3SI User'} · Balance: ${trialStatus?.license?.balancePoints ?? 0} pts · ${cloudModelCount} cloud models synced`,
                  )
                : t('登录 3SI 账号即可一键使用官方精选的出图与视频模型，无需自行配置 API Key。', 'Sign in to 3SI Cloud to access curated rendering and spatial video models out of the box — no API key setup needed.')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenCloudAccount && <button type="button" className="primary-button" disabled={busy} onClick={onOpenCloudAccount}>
              {cloudActive ? t('管理账号 / 积分', 'Manage Account / Credits') : t('登录 3SI 账号', 'Sign in to 3SI')}
            </button>}
            <button type="button" className="secondary-button" onClick={() => setEditing(null)}>{t('收起', 'Collapse')}</button>
          </div>
        </div>
      </div>}
      {!commercialMode && editing && editing !== '3si-cloud' && <div ref={form} tabIndex={-1} className="desktop-service-card mt-4">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h4 className="text-sm font-medium">{profile ? tr(profile.name) : t('自定义服务', 'Custom Provider')}</h4>
          <div className="flex shrink-0 gap-1.5">
            {profile?.configured && <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              if (window.confirm(t(`清除「${profile.name}」的 API Key？`, `Clear API Key for "${tr(profile.name)}"?`))) onClear(profile.id);
            }}>{t('清除密钥', 'Clear Key')}</button>}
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
    <section aria-label={t('按用途选模型', 'Default models by task')} className="desktop-default-models">
      <h3 className="font-semibold">{t('默认模型', 'Default Models')}</h3>
      {(Object.keys(purposeLabels) as ServicePurpose[]).filter(purpose => purpose !== 'analysis').map(purpose => {
        const Icon = purposeIcons[purpose];
        return <div key={purpose} id={`settings-service-${purpose}`} tabIndex={-1}
          className="desktop-default-row" data-highlighted={focusPurpose === purpose}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="desktop-purpose-icon"><Icon size={17} /></span>
            <div><strong className="text-sm font-medium">{getPurposeLabel(purpose)}</strong>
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
