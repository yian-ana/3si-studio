import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, FolderOpen, Loader2, Plus, RefreshCw, Settings2, X } from 'lucide-react';
import { desktop, type McpEntry, type MaxState } from './DesktopSettings';
import { useI18n } from '../lib/i18n';

type DccProvider = '3ds-max' | 'sketchup' | 'blender';
type DccPluginInfo = { installed: boolean; targets: string[] };
type Row = { id: string; name: string; description: string; host?: string; dcc?: DccProvider; saved?: McpEntry };
const maxId = 'max-ultra';
const action = 'inline-flex items-center gap-1.5 rounded-full border border-[var(--desktop-border)] bg-[var(--desktop-control)] px-3.5 py-1.5 text-[13px] font-medium transition hover:bg-[var(--desktop-active)] disabled:opacity-50';
const icon = 'rounded-md p-1.5 text-[var(--desktop-muted)] hover:bg-[var(--desktop-hover)] hover:text-[var(--desktop-text)]';
const field = 'w-full rounded-lg border border-[var(--desktop-border)] bg-[var(--desktop-control)] px-3 py-2 text-[13px] text-[var(--desktop-text)] outline-none focus:border-[var(--desktop-focus)]';
const muted = 'text-[var(--desktop-muted)]';

export function McpTools({ query = '', embedded }: { query?: string; embedded?: boolean; onSettings?: () => void }) {
  const { t } = useI18n();
  const [items, setItems] = useState<McpEntry[]>([]);
  const [converter, setConverter] = useState<MaxState>();
  const [dccPlugins, setDccPlugins] = useState<Partial<Record<DccProvider, DccPluginInfo>>>({});
  const [dccMessages, setDccMessages] = useState<Partial<Record<DccProvider, string>>>({});
  const [online, setOnline] = useState<string[]>([]);
  const [expanded, setExpanded] = useState('');
  const [name, setName] = useState('');
  const [config, setConfig] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [loading, setLoading] = useState(true);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++revision.current;
    try {
      const [state, pluginState] = await Promise.all([
        desktop?.maxStatus?.().catch(() => undefined),
        desktop?.dccPluginStatus?.().catch(() => undefined),
      ]);
      if (ticket === revision.current) {
        setConverter(state);
        if (pluginState) setDccPlugins(pluginState);
      }
      const stored = await desktop?.mcpManage?.('list');
      if (!stored) throw Error('无法读取连接状态，请检查 3SI 桌面端。');
      if (ticket !== revision.current) return;
      setItems(stored);
      const res = await fetch('/api/dcc/status');
      if (!res.ok) throw Error('无法读取建模软件状态。');
      const data = await res.json() as { providers: { online: boolean; provider: string }[] };
      if (ticket !== revision.current) return;
      setStatusError('');
      setOnline(data.providers.filter(p => p.online).map(p => p.provider));
    } catch (e) {
      if (ticket === revision.current) {
        setStatusError(String(e instanceof Error ? e.message : e));
        setOnline([]);
      }
    } finally { if (ticket === revision.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const unsubscribe = desktop?.onMcpChanged?.(refresh);
    window.addEventListener('focus', refresh);
    return () => { revision.current++; unsubscribe?.(); window.removeEventListener('focus', refresh); };
  }, [refresh]);

  const rows: Row[] = [
    { id: 'studio', name: '3SI Studio', description: t('AI 渲染、画布、视频生成', 'AI rendering, canvas and video generation') },
    { id: maxId, name: 'Max Ultra MCP', description: t('Max 专业建模、材质、灯光', '3ds Max modeling, materials and lighting'), saved: items.find(x => x.id === maxId) },
    { id: '3ds-max', dcc: '3ds-max', name: t('3SI Max 插件', '3SI Max Plugin'), description: t('3ds Max 模型发送、视口同步与 AI 建模', '3ds Max model send, viewport sync & AI modeling'), host: '3ds Max' },
    { id: 'sketchup', dcc: 'sketchup', name: 'SketchUp MCP', description: t('SketchUp 模型发送、视口同步与 AI 建模', 'SketchUp model send, viewport sync & AI modeling'), host: 'SketchUp' },
    { id: 'blender', dcc: 'blender', name: 'Blender MCP', description: t('Blender 模型发送、视口同步与 AI 建模', 'Blender model send, viewport sync & AI modeling'), host: 'Blender' },
    ...items.filter(x => x.id !== maxId).map(saved => ({ id: saved.id, name: saved.name, saved, description: t('本机 STDIO 服务', 'Local STDIO server') })),
    { id: 'add', name: t('自定义 MCP', 'Custom MCP'), description: t('接入其他第三方工具', 'Connect another third-party tool') },
  ];
  const shown = rows.filter(r => [r.name, r.host, r.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  function expand(row?: Row) {
    setError(''); setConfig(''); setName(row?.saved?.name || '');
    setExpanded(row && expanded !== row.id ? row.id : '');
  }
  async function run(row: Row, op: 'save' | 'connect' | 'disconnect' | 'remove' | 'guide') {
    if (!desktop?.mcpManage || busy) return;
    if (op === 'remove' && !window.confirm(t('移除此连接配置？不会卸载本机程序。', 'Remove this configuration? The local program will remain installed.'))) return;
    setBusy(row.id); setError('');
    try {
      const updated = await desktop.mcpManage(op, op === 'save' ? { id: row.id === 'add' ? undefined : row.id, name, config } : { id: row.id });
      if (updated) setItems(updated);
      if (op !== 'guide') expand();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); }
  }
  async function toggleDccPlugin(provider: DccProvider, enable: boolean) {
    if (busy) return;
    setBusy(provider);
    setError('');
    try {
      if (enable) {
        if (!desktop?.installDccPlugins) throw new Error(t('当前环境不支持自动安装插件。', 'Automatic plugin installation is unavailable.'));
        const res = await desktop.installDccPlugins(provider);
        const pluginState = await desktop.dccPluginStatus?.().catch(() => undefined);
        if (pluginState) setDccPlugins(pluginState);
        if (res.installed.length) {
          setDccMessages(prev => ({
            ...prev,
            [provider]: t(
              `已开启并安装到：${res.installed.join('、')}（重启建模软件后生效）`,
              `Enabled and installed to: ${res.installed.join(', ')} (restart app to apply)`,
            ),
          }));
          setExpanded(provider);
        } else {
          setDccMessages(prev => ({
            ...prev,
            [provider]: t(
              '未检测到本机安装的软件目录，可打开插件目录手动导入脚本。',
              'No default installation folder detected. Open the plugins folder to import manually.',
            ),
          }));
          setExpanded(provider);
        }
      } else {
        if (!desktop?.uninstallDccPlugins) throw new Error(t('当前环境不支持自动卸载插件。', 'Automatic plugin removal is unavailable.'));
        const res = await desktop.uninstallDccPlugins(provider);
        const pluginState = await desktop.dccPluginStatus?.().catch(() => undefined);
        if (pluginState) setDccPlugins(pluginState);
        setDccMessages(prev => ({
          ...prev,
          [provider]: res.removed.length
            ? t(`已关闭并卸载：${res.removed.join('、')}（重启建模软件后生效）`, `Disabled and removed from: ${res.removed.join(', ')} (restart app to apply)`)
            : t('已关闭插件。', 'Plugin disabled.'),
        }));
        if (expanded === provider) setExpanded('');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }
  const dot = <span className="h-2 w-2 shrink-0 rounded-full bg-[#34d399]" />;
  const connected = (row: Row) => !!row.saved?.connected || online.includes(row.id);
  function controls(row: Row): ReactNode {
    if (row.id === 'studio') return <span className="inline-flex items-center gap-2 text-[13px]">{dot}{t('已内置', 'Built in')}</span>;
    if (busy === row.id) return <Loader2 aria-label={t('处理中', 'Working')} size={16} className="animate-spin" />;
    if (row.dcc) {
      const info = dccPlugins[row.dcc];
      const isInstalled = Boolean(info?.installed);
      return (
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={action}
            disabled={!!busy || loading}
            onClick={() => void toggleDccPlugin(row.dcc!, !isInstalled)}
          >
            {isInstalled ? t('关闭', 'Turn off') : t('开启', 'Enable')}
          </button>
          <button
            type="button"
            className={icon}
            disabled={!!busy}
            aria-expanded={expanded === row.id}
            aria-label={t('插件说明与更新 ', 'Plugin options ') + row.name}
            title={t('使用说明 / 更新插件 / 插件目录', 'Usage guide / Update plugin / Open folder')}
            onClick={() => expand(row)}
          >
            <Settings2 size={15} />
          </button>
        </div>
      );
    }
    if (row.id === 'add') return (
      <button type="button" className={action} disabled={!!busy || loading} aria-expanded={expanded === row.id} onClick={() => expand(row)}>
        <Plus size={14} />{t('添加', 'Add')}
      </button>
    );
    return <div className="flex items-center gap-1">
      <button type="button" className={action} disabled={!!busy || loading}
        onClick={() => !row.saved ? expand(row) : void run(row, connected(row) ? 'disconnect' : 'connect')}>
        {row.id === maxId
          ? !row.saved ? t('配置', 'Configure') : connected(row) ? t('关闭', 'Turn off') : t('开启', 'Turn on')
          : connected(row) ? t('断开', 'Disconnect') : t('连接', 'Connect')}
      </button>
      {row.saved && !connected(row) && <button type="button" className={icon} disabled={!!busy}
        aria-expanded={expanded === row.id} aria-label={t('配置 ', 'Configure ') + row.name} onClick={() => expand(row)}><Settings2 size={15} /></button>}
    </div>;
  }
  function details(row: Row) {
    const max = row.id === maxId;
    return <div className="relative rounded-xl border border-[var(--desktop-border)] bg-[var(--desktop-card)] p-5 text-[13px] leading-6">
      <button type="button" className={icon + ' absolute right-3 top-3'} disabled={!!busy} aria-label={t('收起', 'Collapse')} onClick={() => expand()}><X size={15} /></button>
      {row.dcc ? <>
        <strong>{connected(row) ? t('AI 建模已连接', 'AI Modeling connected') : dccPlugins[row.dcc]?.installed ? t('插件已开启（重启建模软件后生效）', 'Plugin enabled (restart modeling app to apply)') : t('开启后自动安装对应软件插件', 'Click Enable to install plugin')}</strong>
        <p className={muted + ' my-2'}>{row.host === 'Blender'
          ? t('在 Blender 的 3D 视图按 N 打开「3SI 联动」侧栏（首次需在 Blender 编辑 → 偏好设置 → 插件中勾选启用 3SI），可一键发送模型、同步当前视口或按需开启 AI 建模连接。', 'In Blender Preferences → Add-ons enable 3SI, then press N in 3D View to send models, sync viewport, or toggle AI Modeling.')
          : row.host === 'SketchUp'
            ? t('在 SketchUp 顶部菜单打开「扩展程序 → 3SI Studio」，可一键发送模型、同步当前视口，或按需开启/关闭 AI 建模连接。', 'In SketchUp, open Extensions → 3SI Studio to send models, sync viewport, or toggle AI Modeling.')
            : t('在 3ds Max 顶部菜单打开「3SI」，包含「发送模型到 3SI」「同步当前视口」「AI 建模连接」三个功能。AI 建模默认关闭，需要时点击开启，再次点击关闭。', 'In 3ds Max top menu open 3SI for Send Model, Sync Current Viewport, and AI Modeling toggle.')}</p>
        {dccMessages[row.dcc] && <p className="mb-2.5 text-xs text-[var(--desktop-good)]">{dccMessages[row.dcc]}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={action} disabled={!!busy} onClick={() => void toggleDccPlugin(row.dcc!, true)}>
            {dccPlugins[row.dcc]?.installed ? t('重新覆盖更新插件', 'Reinstall / Update Plugin') : t('立即开启并安装', 'Enable & Install')}
          </button>
          {dccPlugins[row.dcc]?.installed && (
            <button type="button" className={action} disabled={!!busy} onClick={() => void toggleDccPlugin(row.dcc!, false)}>
              {t('关闭并卸载插件', 'Disable & Uninstall')}
            </button>
          )}
          {desktop?.openPluginsFolder && (
            <button type="button" className={action} disabled={!!busy} onClick={() => void desktop?.openPluginsFolder?.()}>
              <FolderOpen size={14} />{t('打开插件目录', 'Open Plugins Folder')}
            </button>
          )}
        </div>
      </> : <form className="grid max-w-2xl gap-3" onSubmit={e => { e.preventDefault(); void run(row, 'save'); }} autoComplete="off">
        <strong>{max ? t('配置 Max Ultra MCP', 'Configure Max Ultra MCP') : t('本机 MCP 配置', 'Local MCP configuration')}</strong>
        {max && <div className={muted}>
          {t('请先在下方开启「3SI Max 插件」并安装 Max Ultra MCP，然后重启 3ds Max。从 AI Client Setup → Manual setup 复制 STDIO 配置，关闭独立的 Max Ultra 面板并保持自启关闭。', 'Enable 3SI Max Plugin below and install Max Ultra MCP, restart Max, and copy STDIO settings from AI Client Setup → Manual setup. Close the standalone panel and leave auto-start off.')}
          <button type="button" className="ml-2 inline-flex items-center gap-1 underline" onClick={() => void run(row, 'guide')}>{t('官方安装页', 'Official setup')} <ExternalLink size={12} /></button>
          <p>{t('每次手动开启。关闭或退出 3SI 后，本次建模连接和专用服务会停止。', 'Start manually each time. Turning off or quitting 3SI stops this modeling session and its dedicated server.')}</p>
          {!dccPlugins['3ds-max']?.installed && (
            <button type="button" className="underline" onClick={() => void toggleDccPlugin('3ds-max', true)}>
              {t('顺手开启 3SI Max 插件', 'Enable 3SI Max Plugin')}
            </button>
          )}
        </div>}
        {!max && <input required maxLength={48} className={field} placeholder={t('工具名称', 'Tool name')} aria-label={t('工具名称', 'Tool name')} value={name} onChange={e => setName(e.target.value)} />}
        <label className="grid gap-1.5">
          {t('STDIO 配置（JSON）', 'STDIO configuration (JSON)')}
          <textarea required className={field + ' font-mono leading-5'} spellCheck={false} rows={5} maxLength={65536}
            placeholder={JSON.stringify({ command: 'C:/MCP/node.exe', args: ['C:/MCP/server.js', '--stdio'], env: {} }, null, 2)}
            value={config} onChange={e => setConfig(e.target.value)} />
        </label>
        <p className={muted}>{t('仅添加可信的本机程序。配置加密保存，可粘贴包含一个服务的 mcpServers 配置。连接需手动开启。', 'Use trusted local programs only. Settings are encrypted. A single mcpServers entry is also supported. Connections start manually.')}</p>
        <div className="flex items-center gap-3">
          <button type="submit" className="primary-button" disabled={!!busy || !config.trim() || (!max && !name.trim())}>{t('保存配置', 'Save configuration')}</button>
          {row.saved && <button type="button" className="text-[var(--desktop-error)]" disabled={!!busy} onClick={() => void run(row, 'remove')}>{t('移除配置', 'Remove')}</button>}
        </div>
      </form>}
    </div>;
  }
  return <section data-mcp-center="" className="mx-auto max-w-6xl px-6 py-8 text-[var(--desktop-text)] lg:px-10 lg:py-10">
    <div className="mb-5 flex items-center justify-between">
      {!embedded && <h1 className="text-[26px] font-semibold tracking-tight">{t('MCP 工具中心', 'MCP Tools')}</h1>}
      <button type="button" className={icon + ' ml-auto flex items-center gap-2 text-xs'} disabled={!!busy || loading}
        onClick={() => { setLoading(true); setError(''); void refresh(); }}>
        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />{t('刷新状态', 'Refresh status')}
      </button>
    </div>
    {(error || statusError) && <p className="mb-4 text-sm text-[var(--desktop-error)]" role="alert">{error || statusError}</p>}
    {converter && (!query.trim() || '3si max converter 模型转换 导入 maxdrop'.includes(query.trim().toLowerCase())) &&
      <div className="mb-7 flex items-center gap-4 rounded-xl border border-[var(--desktop-border)] px-4 py-3.5">
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-medium">{t('MAX 模型转换', 'MAX model conversion')}</div>
          <p className={'mt-1 text-xs ' + muted}>{converter.available
            ? t('在项目页导入 .max，按需在本机运行，无需开启 MCP。','Import .max from Projects. Runs locally on demand without MCP.')
            : t('请先安装独立的 3SI MAX Converter。','Install the separate 3SI MAX Converter first.')}</p>
          <div className={'mt-1.5 text-xs ' + muted}>Blender · <button className="underline" onClick={()=>void desktop?.maxCredits?.('maxdrop')}>MaxDrop ↗</button> · GPL-3.0-or-later</div>
        </div>
        {converter.ready ? <span className="flex items-center gap-2 text-[13px]">{dot}{t('已安装','Installed')}</span> :
          <button className={action} disabled={!converter.available || !!busy} onClick={async()=>{
            setBusy('max-install'); setError('');
            try { setConverter(await desktop?.maxInstall?.()); }
            catch(e) { setError(e instanceof Error ? e.message : String(e)); }
            finally {setBusy('');}
          }}>{busy==='max-install'?t('安装中…','Installing…'):t('安装','Install')}</button>}
      </div>}
    <table className="w-full table-fixed text-left text-sm">
      <thead className={'text-[13px] ' + muted}><tr>
        <th className="w-[31%] pb-3 font-medium">{t('工具', 'Tool')}</th>
        <th className="pb-3 font-medium">{t('功能', 'Features')}</th>
        <th className="w-[23%] min-w-32 pb-3 font-medium">{t('操作', 'Action')}</th>
      </tr></thead>
      <tbody>{shown.map(row => {
        const dccInfo = row.dcc ? dccPlugins[row.dcc] : undefined;
        const dccLive = row.dcc ? online.includes(row.id) : false;
        return <Fragment key={row.id}>
          <tr className="h-[68px] border-t border-[var(--desktop-border)] transition-colors hover:bg-[var(--desktop-hover)]">
            <th scope="row" className="break-words py-3 pr-3 font-medium">{row.name}</th>
            <td className="py-3 pr-2">{row.description}
              {row.id===maxId && <button type="button" className={'mt-1 block text-xs underline ' + muted} onClick={()=>void desktop?.maxCredits?.('ultra')}>3DGROUND · GitHub ↗</button>}
              {row.dcc && dccLive && (
                <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--desktop-good)]">
                  {dot}{t('AI 建模已连接', 'AI Modeling connected')}
                  {dccInfo?.targets?.length ? ` · ${dccInfo.targets.join(' / ')}` : ''}
                </div>
              )}
              {row.dcc && !dccLive && dccInfo?.installed && (
                <div className={'mt-1 flex items-center gap-1.5 text-xs ' + muted}>
                  {dot}{t('已开启', 'Enabled')} · {dccInfo.targets.join(' / ')}
                </div>
              )}
              {row.dcc && !dccInfo?.installed && dccMessages[row.dcc] && (
                <div className={'mt-1 text-xs ' + muted}>{dccMessages[row.dcc]}</div>
              )}
              {row.saved && !row.saved.connected && <div className={'mt-1 text-xs ' + muted}>{row.id === maxId ? t('已关闭 · 按需开启', 'Off · Start manually') : t('已配置 · 未连接', 'Configured · Disconnected')}</div>}
              {row.saved?.connected && <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--desktop-good)]">{dot}
                {row.id === maxId ? t('已开启', 'On') : t('MCP 已连接', 'MCP connected')} · {row.saved.count} {t('个工具', 'tools')}</div>}
            </td>
            <td className="py-3">{controls(row)}</td>
          </tr>
          {expanded === row.id && <tr><td colSpan={3} className="pb-4">{details(row)}</td></tr>}
        </Fragment>;
      })}</tbody>
    </table>
    {!shown.length && <p className={'py-12 text-center text-sm ' + muted}>{t('没有匹配的工具', 'No matching tools')}</p>}
  </section>;
}
