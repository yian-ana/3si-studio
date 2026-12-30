import { useEffect, useRef, useState } from 'react';
import { Box, Loader2, X } from 'lucide-react';
import { desktop, type MaxReport } from './DesktopSettings';
import { useI18n } from '../lib/i18n';

type Props = {
  file:File;
  intoCurrentProject?:boolean;
  close:()=>void;
  save:(id:string)=>Promise<void>;
};

export function MaxImport({file,intoCurrentProject=false,close,save}:Props) {
  const {t}=useI18n();
  const [stage,setStage]=useState('');
  const [error,setError]=useState('');
  const [result,setResult]=useState<{id:string;report:MaxReport}>();
  const [extra,setExtra]=useState(false);
  const busy=useRef(false);
  const stop=useRef(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const ticket=useRef('');
  const mounted=useRef(false);
  const report=result?.report;
  const stages:Record<string,string>={
    setup:t('检查本地组件','Checking local converter'),
    install:t('安装转换组件','Installing converter'),
    reading:t('解析场景和物体层级','Reading scene and hierarchy'),
    textures:t('匹配并处理贴图','Processing textures'),
    export:t('生成三维模型','Exporting geometry'),
    optimizing:t('压缩并核对网格和材质','Optimizing and checking materials'),
    saving:t('保存新项目','Saving new project'),
    stopping:t('正在取消','Canceling'),
  };
  useEffect(()=>{
    mounted.current=true;
    const modal=dialog.current;
    modal?.showModal();
    const off=desktop?.onMaxProgress?.(s=>{if (!stop.current && busy.current && s!=='empty') setStage(s);});
    return ()=>{
      mounted.current=false;
      modal?.close();
      off?.();
      if (busy.current) void desktop?.maxCancel?.();
      if (ticket.current) void desktop?.maxRelease?.(ticket.current);
    };
  },[]);
  const start=async(chooseMaps:boolean)=>{
    if (!desktop?.maxConvert || busy.current) return;
    busy.current=true;
    stop.current=false;
    setStage('setup');setError('');
    try {
      const status=await desktop.maxStatus?.();
      if (stop.current || !mounted.current) return;
      if (!status?.available) throw Error(t('找不到独立的 3SI MAX Converter，请先安装组件。','Install the separate 3SI MAX Converter first.'));
      if (!status.ready) {
        setStage('install');
        if (!(await desktop.maxInstall?.())?.ready) return;
      }
      if (stop.current || !mounted.current) return;
      setStage('reading');
      const data=await desktop.maxConvert(file,chooseMaps);
      if (!data) return;
      if (stop.current || !mounted.current) {
        void desktop.maxRelease?.(data.id);
        if (mounted.current) setResult(undefined);
        return;
      }
      ticket.current=data.id;
      setResult(data);
    } catch(e) {
      if (!stop.current) setError(e instanceof Error?e.message:String(e));
    } finally {busy.current=false;setStage('');}
  };
  const cancel=()=>{
    if (!busy.current) {close();return;}
    stop.current=true;setStage('stopping');void desktop?.maxCancel?.();
  };
  const commit=async()=>{
    if (!result||busy.current) return;
    busy.current=true;setStage('saving');setError('');
    try {await save(result.id);busy.current=false;close();}
    catch(e){setError(e instanceof Error?e.message:String(e));}
    finally {busy.current=false;setStage('');}
  };
  const locked=stage==='stopping'||stage==='saving'||stage==='install';
  return <dialog ref={dialog} className="desktop-interface m-auto rounded-2xl bg-transparent p-0 backdrop:bg-black/65"
    aria-label={t('导入 MAX','Import MAX')} onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();if (!locked) cancel();}}>
    <section className="max-h-[85vh] w-[540px] max-w-[94vw] overflow-auto rounded-2xl border border-[var(--desktop-border)] bg-[var(--desktop-surface)] p-6 text-sm text-[var(--desktop-text)] shadow-2xl">
      <header className="flex items-center gap-3"><Box size={19}/><h2 className="flex-1 text-lg font-semibold">{t('导入 MAX','Import MAX')}</h2>
        <button disabled={locked} aria-label={t('关闭','Close')} onClick={cancel}><X size={17}/></button></header>
      <div className="my-4 truncate font-medium" title={file.name}>{file.name} · {(file.size/1048576).toFixed(1)} MiB</div>
      {stage ? <div role="status" className="flex items-center gap-3 py-7"><Loader2 className="animate-spin" size={17}/>{stages[stage]||stage}…</div> :
        report ? <>
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--desktop-hover)] p-4">
            {[[t('网格节点','Mesh nodes'),report.nodes],[t('内嵌图片','Images'),report.embedded],[t('相机','Cameras'),report.cameras]].map(([name,value])=>
              <div key={name}><div className="text-xs text-[var(--desktop-muted)]">{name}</div><div className="mt-1 text-xl font-semibold">{value}</div></div>)}
          </div>
          <p className="mt-4">{t('已匹配贴图','Textures found')} {report.found} · {t('材质带基础贴图','Mapped materials')} {report.mapped} · {t('恢复多边形','Recovered polygons')} {report.recoveredFaces}</p>
          {!!(report.missing.length+report.broken.length) && <details open className="mt-3 rounded-lg border border-amber-500/30 p-3">
            <summary className="cursor-pointer">{t('缺失或无法读取的贴图','Missing or unreadable textures')} · {report.missing.length+report.broken.length}</summary>
            <div className="mt-2 max-h-24 overflow-auto break-all text-xs leading-5">{[...report.missing,...report.broken].map((s,i)=><div key={i}>{s}</div>)}</div>
          </details>}
          <details className="mt-3 text-[var(--desktop-muted)]">
            <summary className="cursor-pointer">{t('转换详情','Conversion details')} · {t('几何提示','Geometry warnings')} {report.geometryWarnings} · {t('材质提示','Material warnings')} {report.materialWarnings}</summary>
            <p className="mt-2 text-xs leading-5">{t('自动重新匹配','Relinked')} {report.relinked.length} · {t('简化材质','Simplified materials')} {report.simplified.length}</p>
            {report.warnings.map((s,i)=><div key={i} className="break-words text-xs leading-5">{s}</div>)}
          </details>
          {!!report.approximate.length && <p className="mt-2 break-words text-xs">{t('以下布尔物体仅恢复了基础形状，需核对开孔','Check cutouts on approximate Boolean objects')} · {report.approximate.join('、')}</p>}
          <p className="mt-3 text-xs text-[var(--desktop-muted)]">{t('转换仅供预览，请核对物体和材质。选择贴图文件夹可重新转换。','Check objects and materials in the preview. Retry with an extra texture folder if needed.')}</p>
        </> : <>
          <p className="leading-6">{intoCurrentProject
            ? t('本机转换并直接保存到当前项目。自动搜索模型所在文件夹及子文件夹中的贴图。','Convert locally and save directly into the current project. The model folder and subfolders are searched for textures.')
            : t('本机转换并新建项目，不覆盖当前场景。自动搜索模型所在文件夹及子文件夹中的贴图。','Convert locally into a new project. The model folder and subfolders are searched for textures.')}</p>
          <label className="mt-4 flex items-center gap-2"><input type="checkbox" checked={extra} onChange={e=>setExtra(e.target.checked)}/>{t('另外选择贴图文件夹','Choose an additional texture folder')}</label>
          <p className="mt-3 text-xs leading-5 text-[var(--desktop-muted)]">{t('首次使用需安装独立转换组件。复杂材质、修改器、代理和灯光可能无法完整保留。','Requires the local converter. Complex materials, modifiers, proxies and lighting may differ.')}</p>
        </>}
      {error&&<p role="alert" className="mt-3 text-[var(--desktop-error)]">{error}</p>}
      <footer className="mt-6 flex items-center justify-end gap-3">
        {!stage&&result&&<button className="secondary-button mr-auto" onClick={()=>void start(true)}>{t('补充贴图','Relink textures')}</button>}
        <button className="secondary-button" disabled={locked} onClick={cancel}>{t('取消','Cancel')}</button>
        {!stage&&<button autoFocus className="primary-button" onClick={()=>result?void commit():void start(extra)}>{result?(intoCurrentProject?t('保存到当前项目','Save to project'):t('新建并打开','Create & open')):t('开始转换','Convert')}</button>}
      </footer>
    </section>
  </dialog>;
}
