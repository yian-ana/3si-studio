import { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, RefreshCw, X } from 'lucide-react';

import type { ModelCapabilities } from '../types';
import { useI18n } from '../lib/i18n';

export interface CloudModelSummary {
  id: string;
  name: string;
  providerProtocol: string;
  purposes: string[];
  pricingMode: 'fixed' | 'per_second' | 'token';
  costPoints: number;
  costPoints1k?: number | null;
  costPointsPerSecond?: number | null;
  agentTariff?: { hours?: string; offPeakInput?: number; offPeakOutput?: number; peakInput?: number; peakOutput?: number };
  inputPointsPerMillion?: number | null;
  outputPointsPerMillion?: number | null;
  officialPriceNote?: string;
  capabilities?: ModelCapabilities;
}

export interface TrialUsageEntry {
  id: string;
  type: string;
  amountPoints: number;
  balanceAfterPoints: number;
  description: string;
  createdAt: string;
}

export interface TrialUsageData {
  license: TrialStatus['license'];
  entries: TrialUsageEntry[];
}

export interface TrialStatus {
  required: boolean;
  license?: { username: string; email?: string | null; deviceLabel?: string | null; state: 'active' | 'paused' | 'pending' | 'unbound'; balancePoints: number } | null;
  render?: { model: string; costPoints: number } | null;
  models?: CloudModelSummary[];
  features?: { motionVideoPoints?: number } | null;
  error?: string;
}

export type TrialAction = 'email' | 'activate' | 'login';
export interface TrialCredentials { email?: string; username?: string; password?: string; code: string }

const purposeLabelsZh: Record<string, string> = {
  render: '三维渲染',
  generate: '画布生图',
  edit: '画布改图',
  video: '图生视频',
  agent: '云端智能体',
};

const purposeLabelsEn: Record<string, string> = {
  render: '3D Render',
  generate: 'Text-to-Image',
  edit: 'Image Edit',
  video: 'Image-to-Video',
  agent: 'Cloud Agent',
};

export function TrialAccountButton({ status, onClick }: { status: TrialStatus; onClick(): void }) {
  const { t } = useI18n();
  return <button type="button" className="secondary-button" onClick={onClick}>
    <KeyRound size={15} /> {status.license ? t('3SI 账号', '3SI Account') : t('登录 3SI', 'Sign in')}
  </button>;
}

export function TrialAccount({ status, locked = false, onClose, onOpenExternal, onConnect, onRefresh, onDisconnect, onLoadUsage }: {
  status: TrialStatus;
  locked?: boolean;
  onClose(): void;
  onOpenExternal?(url: string): void;
  onSendCode?(email: string): Promise<{ ok: boolean; email: string; expiresInSeconds: number; cooldownSeconds: number }>;
  onConnect(action: TrialAction, input: TrialCredentials): Promise<void>;
  onRefresh(): Promise<void>;
  onDisconnect(): Promise<void>;
  onLoadUsage?(): Promise<TrialUsageData>;
}) {
  const { isEn, t, tr } = useI18n();
  const [accountTab, setAccountTab] = useState<'overview' | 'models' | 'usage'>('overview');
  const [usageEntries, setUsageEntries] = useState<TrialUsageEntry[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const purposeMap = isEn ? purposeLabelsEn : purposeLabelsZh;

  function formatModelCost(model: CloudModelSummary) {
    if (model.capabilities?.quoteRequired) return isEn ? 'Confirm quote before generation' : '生成前按参数确认积分';
    if (model.pricingMode === 'per_second') {
      return isEn
        ? `${model.costPointsPerSecond ?? model.costPoints} pts/s`
        : `${model.costPointsPerSecond ?? model.costPoints} 积分/秒`;
    }
    if (model.agentTariff?.hours) {
      const t = model.agentTariff;
      return `平时 ${t.offPeakInput}/${t.offPeakOutput} · 高峰 ${t.peakInput}/${t.peakOutput} 积分/百万 Token（${t.hours}）`;
    }
    if (model.pricingMode === 'token') {
      return isEn
        ? `In ${model.inputPointsPerMillion ?? 0} / Out ${model.outputPointsPerMillion ?? 0} pts / 1M tokens`
        : `输入 ${model.inputPointsPerMillion ?? 0} / 输出 ${model.outputPointsPerMillion ?? 0} 积分/百万 token`;
    }
    return isEn
      ? `${model.costPoints} pts/run${model.costPoints1k != null ? ` (1K: ${model.costPoints1k})` : ''}`
      : `${model.costPoints} 积分/次${model.costPoints1k != null ? `（1K: ${model.costPoints1k}）` : ''}`;
  }

  useEffect(() => {
    if (accountTab !== 'usage' || !status.license || !onLoadUsage) return;
    let active = true;
    setUsageLoading(true);
    setError('');
    onLoadUsage().then(data => {
      if (active) setUsageEntries(data.entries || []);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? tr(failure.message) : t('无法加载用量明细。', 'Failed to load usage history.'));
    }).finally(() => {
      if (active) setUsageLoading(false);
    });
    return () => { active = false; };
  }, [accountTab, status.license, onLoadUsage, t, tr]);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await operation();
      setPassword('');
    } catch (failure) {
      setError(failure instanceof Error ? tr(failure.message) : t('无法完成账号操作。', 'Account action failed.'));
    } finally {
      setBusy(false);
    }
  }

  const license = status.license;
  const statusText = license?.state === 'active'
    ? t('已激活', 'Active')
    : license?.state === 'paused'
      ? t('账号已暂停', 'Paused')
      : t('账号不可用', 'Unavailable');

  return <div className={`desktop-interface fixed inset-0 z-[100] grid place-items-center ${locked ? 'bg-[var(--desktop-bg,#09090b)]' : 'bg-black/60'}`}
    onKeyDown={event => { if (!locked && event.key === 'Escape' && !busy) onClose(); }}>
    <section className="workbench-float grid w-[440px] max-w-[calc(100vw-32px)] gap-4 rounded-xl border p-6 shadow-2xl"
      role="dialog" aria-modal="true" aria-labelledby="three-si-trial-title">
      <header className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          {locked && <div className="flex items-center gap-2">
            <span className="inline-flex h-6 items-center justify-center rounded-md bg-[var(--desktop-text,#fafafa)] px-1.5 text-[11px] font-bold tracking-tight text-[var(--desktop-bg,#09090b)]">3SI</span>
            <span className="text-xs font-medium opacity-65">3SI Studio</span>
          </div>}
          <h2 id="three-si-trial-title" className="text-base font-semibold">
            {locked ? (license ? t('账号暂不可用', 'Account Unavailable') : t('登录 3SI 账号', 'Sign in to 3SI')) : t('3SI 账号', '3SI Account')}
          </h2>
          {locked && <p className="text-xs opacity-65">
            {license
              ? t('当前账号状态未激活，无法进入工作台。请续期或切换可用账号。', 'This account is inactive. Please renew or switch to an active account.')
              : t('请先登录并验证本机授权，解锁 3SI Studio 工作台。', 'Sign in to verify this device and unlock 3SI Studio.')}
          </p>}
        </div>
        {!locked && <button type="button" className="secondary-button" aria-label={t('关闭账号窗口', 'Close account dialog')} onClick={onClose} disabled={busy}><X size={16} /></button>}
      </header>
      {license ? <>
        {!locked && <div className="flex gap-2">
          <button type="button" className={accountTab === 'overview' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('overview')}>{t('账号概览', 'Overview')}</button>
          <button type="button" className={accountTab === 'models' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('models')}>{t('模型价目', 'Models')} ({status.models?.length ?? 0})</button>
          <button type="button" className={accountTab === 'usage' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('usage')}>{t('用量明细', 'Usage')}</button>
        </div>}
        {(locked || accountTab === 'overview') && <>
          <div className="grid gap-2 text-sm">
            <strong>{license.email || license.username} · {statusText}</strong>
            {license.deviceLabel && <span>{t(`已绑定电脑 ${license.deviceLabel}`, `Bound device: ${license.deviceLabel}`)}</span>}
            <span>{t(`3SI Cloud 余额 ${license.balancePoints} 积分`, `3SI Cloud Balance: ${license.balancePoints} pts`)}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="primary-button" type="button" disabled={busy} onClick={() => void run(onRefresh)}>
              <RefreshCw size={14} /> {t('刷新状态', 'Refresh')}
            </button>
            {locked && onOpenExternal && <button className="secondary-button" type="button" disabled={busy}
              onClick={() => onOpenExternal('https://3sicloud.yiandesign.cc/account')}>
              {t('前往控制台', 'Open Console')} <ExternalLink size={13} />
            </button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(onDisconnect)}>
              {locked ? t('切换账号 / 退出', 'Switch / Sign Out') : t('退出登录', 'Sign Out')}
            </button>
          </div>
        </>}
        {!locked && accountTab === 'models' && (
          <div className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 text-xs">
            {status.models?.length ? status.models.map(model => (
              <div key={model.id} className="grid gap-1 rounded-lg border border-current/15 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm">{tr(model.name)}</strong>
                  <span className="shrink-0 opacity-80">{formatModelCost(model)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 opacity-70">
                  <span>{model.purposes.map(key => purposeMap[key] || key).join(' / ')}</span>
                  {model.officialPriceNote && <span>{t(`参考：${model.officialPriceNote}`, `Ref: ${model.officialPriceNote}`)}</span>}
                </div>
              </div>
            )) : <p className="text-sm opacity-70">{t('管理员尚未在 3SI Cloud 上架模型目录。', 'No models published on 3SI Cloud yet.')}</p>}
          </div>
        )}
        {!locked && accountTab === 'usage' && (
          <div className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 text-xs">
            {usageLoading ? <p className="text-sm opacity-70">{t('正在加载用量明细…', 'Loading usage history…')}</p>
              : usageEntries.length ? usageEntries.map(entry => (
                <div key={entry.id} className="flex items-center justify-between gap-2 rounded-lg border border-current/15 p-2.5">
                  <div className="grid gap-0.5">
                    <strong className="text-xs">{tr(entry.description || entry.type)}</strong>
                    <span className="opacity-65">{new Date(entry.createdAt).toLocaleString(isEn ? 'en-US' : 'zh-CN')} · {t(`余额 ${entry.balanceAfterPoints}`, `Balance ${entry.balanceAfterPoints}`)}</span>
                  </div>
                  <span className={entry.amountPoints >= 0 ? 'font-semibold text-emerald-400' : 'font-semibold text-amber-300'}>
                    {entry.amountPoints >= 0 ? `+${entry.amountPoints}` : entry.amountPoints}
                  </span>
                </div>
              )) : <p className="text-sm opacity-70">{t('暂无消费或赠送记录。', 'No usage records yet.')}</p>}
          </div>
        )}
      </> : <>
        <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          void run(() => onConnect('login', { username, password, code: '' }));
        }}>
          <label className="field-label"><span>{t('邮箱地址', 'Email Address')}</span>
            <input className="field-control" autoFocus required autoComplete="username"
              placeholder={t('请输入注册邮箱（name@example.com）', 'Enter your email (name@example.com)')}
              maxLength={254} value={username} onChange={event => setUsername(event.target.value)} disabled={busy} />
          </label>
          <label className="field-label"><span>{t('密码', 'Password')}</span>
            <input className="field-control" type="password" autoComplete="current-password"
              placeholder={t('请输入密码', 'Enter your password')}
              required minLength={6} maxLength={20} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
          </label>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? t('正在验证…', 'Verifying…') : t('登录并绑定这台电脑', 'Sign In & Bind This PC')}
          </button>
        </form>
        <div className="flex items-center justify-between gap-2 border-t border-current/10 pt-3 text-xs opacity-75">
          {onOpenExternal ? (
            <button type="button" className="inline-flex items-center gap-1 underline hover:opacity-100" disabled={busy}
              onClick={() => onOpenExternal('https://3sicloud.yiandesign.cc/account')}>
              {t('还没有账号？前往官网注册', 'No account yet? Register on website')} <ExternalLink size={12} />
            </button>
          ) : <span />}
          {status.error && (
            <button type="button" className="secondary-button h-7 px-2.5 text-xs" disabled={busy}
              onClick={() => void run(onRefresh)}>
              <RefreshCw size={12} /> {t('重试连接', 'Retry')}
            </button>
          )}
        </div>
      </>}
      {(error || status.error) && <p role="status" className="text-sm text-red-400">{tr(error || status.error)}</p>}
    </section>
  </div>;
}
