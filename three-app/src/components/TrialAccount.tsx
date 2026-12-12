import { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, RefreshCw, X } from 'lucide-react';

import type { ModelCapabilities } from '../types';

export interface CloudModelSummary {
  id: string;
  name: string;
  providerProtocol: string;
  purposes: string[];
  pricingMode: 'fixed' | 'per_second' | 'token';
  costPoints: number;
  costPoints1k?: number | null;
  costPointsPerSecond?: number | null;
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

const purposeLabels: Record<string, string> = {
  render: '三维渲染',
  generate: '画布生图',
  edit: '画布改图',
  video: '图生视频',
  agent: '云端智能体',
};

function formatModelCost(model: CloudModelSummary) {
  if (model.pricingMode === 'per_second') {
    return `${model.costPointsPerSecond ?? model.costPoints} 积分/秒`;
  }
  if (model.pricingMode === 'token') {
    return `输入 ${model.inputPointsPerMillion ?? 0} / 输出 ${model.outputPointsPerMillion ?? 0} 积分/百万 token`;
  }
  return `${model.costPoints} 积分/次${model.costPoints1k != null ? `（1K: ${model.costPoints1k}）` : ''}`;
}

export function TrialAccountButton({ status, onClick }: { status: TrialStatus; onClick(): void }) {
  return <button type="button" className="secondary-button" onClick={onClick}>
    <KeyRound size={15} /> {status.license ? '3SI 账号' : '登录 / 激活 3SI'}
  </button>;
}

export function TrialAccount({ status, locked = false, onClose, onOpenExternal, onSendCode, onConnect, onRefresh, onDisconnect, onLoadUsage }: {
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
  const [action, setAction] = useState<TrialAction>(locked ? 'login' : 'email');
  const [accountTab, setAccountTab] = useState<'overview' | 'models' | 'usage'>('overview');
  const [usageEntries, setUsageEntries] = useState<TrialUsageEntry[]>([]);
  const [usageLoading, setUsageLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown(value => (value <= 1 ? 0 : value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown > 0]);

  useEffect(() => {
    if (accountTab !== 'usage' || !status.license || !onLoadUsage) return;
    let active = true;
    setUsageLoading(true);
    setError('');
    onLoadUsage().then(data => {
      if (active) setUsageEntries(data.entries || []);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : '无法加载用量明细。');
    }).finally(() => {
      if (active) setUsageLoading(false);
    });
    return () => { active = false; };
  }, [accountTab, status.license, onLoadUsage]);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await operation();
      setPassword('');
      setCode('');
      setNotice('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法完成账号操作。');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendCode() {
    if (!onSendCode || sendingCode || busy || cooldown > 0) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError('请先填写邮箱地址。');
      return;
    }
    setSendingCode(true);
    setError('');
    setNotice('');
    try {
      const result = await onSendCode(trimmed);
      setCooldown(result.cooldownSeconds || 60);
      setNotice('验证码已发送，10 分钟内有效，请查收邮件（未收到请检查垃圾箱）。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '验证码发送失败，请稍后重试。');
    } finally {
      setSendingCode(false);
    }
  }

  const license = status.license;
  const statusText = license?.state === 'active' ? '已激活' : license?.state === 'paused' ? '账号已暂停' : '账号不可用';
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
            {locked ? (license ? '账号暂不可用' : '登录 3SI 账号') : '3SI 账号'}
          </h2>
          {locked && <p className="text-xs opacity-65">
            {license
              ? '当前账号状态未激活，无法进入工作台。请续期或切换可用账号。'
              : '请先登录并验证本机授权，解锁 3SI Studio 工作台。'}
          </p>}
        </div>
        {!locked && <button type="button" className="secondary-button" aria-label="关闭账号窗口" onClick={onClose} disabled={busy}><X size={16} /></button>}
      </header>
      {license ? <>
        {!locked && <div className="flex gap-2">
          <button type="button" className={accountTab === 'overview' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('overview')}>账号概览</button>
          <button type="button" className={accountTab === 'models' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('models')}>模型价目 ({status.models?.length ?? 0})</button>
          <button type="button" className={accountTab === 'usage' ? 'primary-button' : 'secondary-button'}
            onClick={() => setAccountTab('usage')}>用量明细</button>
        </div>}
        {(locked || accountTab === 'overview') && <>
          <div className="grid gap-2 text-sm">
            <strong>{license.email || license.username} · {statusText}</strong>
            {license.deviceLabel && <span>已绑定电脑 {license.deviceLabel}</span>}
            <span>3SI Cloud 余额 {license.balancePoints} 积分</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="primary-button" type="button" disabled={busy} onClick={() => void run(onRefresh)}>
              <RefreshCw size={14} /> 刷新状态
            </button>
            {locked && onOpenExternal && <button className="secondary-button" type="button" disabled={busy}
              onClick={() => onOpenExternal('https://3sicloud.yiandesign.cc/account')}>
              前往控制台 <ExternalLink size={13} />
            </button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(onDisconnect)}>
              {locked ? '切换账号 / 退出' : '退出登录'}
            </button>
          </div>
        </>}
        {!locked && accountTab === 'models' && (
          <div className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 text-xs">
            {status.models?.length ? status.models.map(model => (
              <div key={model.id} className="grid gap-1 rounded-lg border border-current/15 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm">{model.name}</strong>
                  <span className="shrink-0 opacity-80">{formatModelCost(model)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 opacity-70">
                  <span>{model.purposes.map(key => purposeLabels[key] || key).join(' / ')}</span>
                  {model.officialPriceNote && <span>参考：{model.officialPriceNote}</span>}
                </div>
              </div>
            )) : <p className="text-sm opacity-70">管理员尚未在 3SI Cloud 上架模型目录。</p>}
          </div>
        )}
        {!locked && accountTab === 'usage' && (
          <div className="grid max-h-[320px] gap-2 overflow-y-auto pr-1 text-xs">
            {usageLoading ? <p className="text-sm opacity-70">正在加载用量明细…</p>
              : usageEntries.length ? usageEntries.map(entry => (
                <div key={entry.id} className="flex items-center justify-between gap-2 rounded-lg border border-current/15 p-2.5">
                  <div className="grid gap-0.5">
                    <strong className="text-xs">{entry.description || entry.type}</strong>
                    <span className="opacity-65">{new Date(entry.createdAt).toLocaleString('zh-CN')} · 余额 {entry.balanceAfterPoints}</span>
                  </div>
                  <span className={entry.amountPoints >= 0 ? 'font-semibold text-emerald-400' : 'font-semibold text-amber-300'}>
                    {entry.amountPoints >= 0 ? `+${entry.amountPoints}` : entry.amountPoints}
                  </span>
                </div>
              )) : <p className="text-sm opacity-70">暂无消费或赠送记录。</p>}
          </div>
        )}
      </> : <>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action === 'login' ? 'primary-button' : 'secondary-button'} aria-pressed={action === 'login'}
            disabled={busy} onClick={() => { setError(''); setNotice(''); setPassword(''); setCode(''); setAction('login'); }}>密码登录</button>
          <button type="button" className={action === 'email' ? 'primary-button' : 'secondary-button'} aria-pressed={action === 'email'}
            disabled={busy} onClick={() => { setError(''); setNotice(''); setCode(''); setAction('email'); }}>邮箱验证码</button>
          <button type="button" className={action === 'activate' ? 'primary-button' : 'secondary-button'} aria-pressed={action === 'activate'}
            disabled={busy} onClick={() => { setError(''); setNotice(''); setPassword(''); setCode(''); setAction('activate'); }}>邀请码激活</button>
        </div>
        {action === 'email' ? (
          <form className="grid gap-3" onSubmit={event => {
            event.preventDefault();
            void run(() => onConnect('email', { email, code }));
          }}>
            <label className="field-label"><span>邮箱地址</span>
              <input className="field-control" type="email" autoFocus required autoComplete="email" placeholder="name@example.com"
                maxLength={254} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
            </label>
            <label className="field-label"><span>6 位邮箱验证码</span>
              <div className="flex gap-2">
                <input className="field-control flex-1" type="text" inputMode="numeric" pattern="\d{6}" required autoComplete="one-time-code"
                  placeholder="请输入 6 位数字" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} disabled={busy} />
                <button type="button" className="secondary-button shrink-0" disabled={busy || sendingCode || cooldown > 0 || !onSendCode}
                  onClick={() => void handleSendCode()}>
                  {sendingCode ? '发送中…' : cooldown > 0 ? `${cooldown}s 后重试` : '发送验证码'}
                </button>
              </div>
            </label>
            <button type="submit" className="primary-button" disabled={busy || code.length !== 6}>
              {busy ? '正在验证…' : '登录 / 激活这台电脑'}
            </button>
          </form>
        ) : (
          <form className="grid gap-3" onSubmit={event => {
            event.preventDefault();
            void run(() => onConnect(action, { username, password, code }));
          }}>
            <label className="field-label"><span>{action === 'login' ? '邮箱地址 / 账号' : '账号'}</span>
              <input className="field-control" autoFocus required autoComplete="username"
                placeholder={action === 'login' ? '请输入注册邮箱（name@example.com）' : '请输入管理员分配的账号'}
                maxLength={254} value={username} onChange={event => setUsername(event.target.value)} disabled={busy} />
            </label>
            {action === 'activate' && <label className="field-label"><span>邀请码</span>
              <input className="field-control" required autoComplete="off" maxLength={43} value={code} onChange={event => setCode(event.target.value)} disabled={busy} />
            </label>}
            <label className="field-label"><span>{action === 'activate' ? '密码（首次设置）' : '密码'}</span>
              <input className="field-control" type="password" autoComplete={action === 'activate' ? 'off' : 'current-password'}
                placeholder="请输入密码"
                required minLength={6} maxLength={20} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
            </label>
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? '正在验证…' : action === 'activate' ? '激活这台电脑' : '登录并绑定这台电脑'}
            </button>
          </form>
        )}
        {locked && (
          <div className="flex items-center justify-between gap-2 border-t border-current/10 pt-3 text-xs opacity-75">
            {onOpenExternal ? (
              <button type="button" className="inline-flex items-center gap-1 underline hover:opacity-100" disabled={busy}
                onClick={() => onOpenExternal('https://3sicloud.yiandesign.cc/account')}>
                还没有账号？前往官网注册 <ExternalLink size={12} />
              </button>
            ) : <span />}
            {status.error && (
              <button type="button" className="secondary-button h-7 px-2.5 text-xs" disabled={busy}
                onClick={() => void run(onRefresh)}>
                <RefreshCw size={12} /> 重试连接
              </button>
            )}
          </div>
        )}
      </>}
      {notice && <p role="status" className="text-sm text-emerald-400">{notice}</p>}
      {(error || status.error) && <p role="status" className="text-sm text-red-400">{error || status.error}</p>}
    </section>
  </div>;
}
