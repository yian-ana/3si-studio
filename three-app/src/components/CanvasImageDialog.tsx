import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { CanvasImageJob, CanvasNode, ServiceModelChoice } from '../types';
import { choiceKey } from '../lib/imageServices';

export function CanvasImageDialog({ source, initialPrompt, options, defaultChoice, onSettings, onSubmit, onClose }: {
  source?: CanvasNode;
  initialPrompt: string;
  options: { choice: ServiceModelChoice; label: string }[];
  defaultChoice?: ServiceModelChoice | null;
  onSettings(): void;
  onSubmit(job: CanvasImageJob, signal: AbortSignal): Promise<void>;
  onClose(): void;
}) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [choice, setChoice] = useState<ServiceModelChoice | null>(null);
  const [aspectRatio, setAspectRatio] = useState<CanvasImageJob['aspectRatio']>(() => {
    const ratio = source?.imageAspectRatio;
    return ratio && ratio > 1.25 ? '16:9' : ratio && ratio < 0.8 ? '9:16' : '1:1';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement | null>(null);
  const controller = useRef<AbortController | null>(null);
  const selected = options.find(item => choiceKey(item.choice) === choiceKey(choice ?? defaultChoice));
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      controller.current?.abort();
      element?.close();
    };
  }, []);

  return <dialog ref={dialog} aria-label={source ? '以图生图' : '画布生图'}
    className="m-auto w-[calc(100%-3rem)] max-w-lg bg-transparent p-0 backdrop:bg-black/65 backdrop:backdrop-blur-sm"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form aria-label={source ? '以图生图' : '画布生图'} className="workbench-float flex max-h-[85vh] w-full max-w-lg flex-col overflow-auto rounded-lg border p-5 shadow-2xl"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!selected || controller.current || !prompt.trim()) return;
        const abort = new AbortController();
        controller.current = abort;
        setBusy(true);
        setError('');
        try {
          await onSubmit({ operation: source ? 'edit' : 'generate', prompt: prompt.trim(), aspectRatio,
            serviceChoice: selected.choice, sourceNodeId: source?.id }, abort.signal);
          onClose();
        } catch (failure) {
          setError(abort.signal.aborted ? '任务已取消，可以再试。' : failure instanceof Error ? failure.message : '生成失败。');
        } finally {
          controller.current = null;
          setBusy(false);
        }
      }}>
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">{source ? '以图生图' : '画布生图'}</h2>
        <button type="button" className="icon-button-small" title="关闭生图面板" disabled={busy} onClick={onClose}><X size={16} /></button>
      </header>
      {source?.image && <div className="mb-3 flex items-center gap-3">
        <img className="h-16 w-24 rounded object-contain" src={source.image} alt="本次使用的原图" />
        <span className="break-all text-xs">{source.title}</span>
      </div>}
      <div className="grid gap-3">
        <label className="field-label">{source ? '修改要求' : '提示词'}
          <textarea className="field-control min-h-24 resize-y" required value={prompt} disabled={busy} maxLength={12000}
            onChange={event => setPrompt(event.target.value)} />
        </label>
        <label className="field-label">本次模型<select className="field-control" value={choiceKey(selected?.choice)} disabled={busy}
          onChange={event => setChoice(options.find(item => choiceKey(item.choice) === event.target.value)?.choice ?? null)}>
          <option value="" disabled>选择模型</option>
          {options.map(item => <option key={choiceKey(item.choice)} value={choiceKey(item.choice)}>{item.label}</option>)}
        </select></label>
        <label className="field-label">画幅<select className="field-control" value={aspectRatio} disabled={busy}
          onChange={event => setAspectRatio(event.target.value as CanvasImageJob['aspectRatio'])}>
          <option>1:1</option><option>16:9</option><option>9:16</option>
        </select></label>
        {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      </div>
      <footer className="mt-4 flex flex-wrap justify-end gap-2">
        {!busy && <button type="button" className="secondary-button" onClick={onSettings}>
          {selected ? '设置默认模型' : source ? '配置画布改图模型' : '配置画布生图模型'}
        </button>}
        {busy ? <><span role="status" className="flex items-center gap-2 text-xs"><Loader2 size={14} className="animate-spin" />正在生成</span>
          <button type="button" className="secondary-button" onClick={() => controller.current?.abort()}>取消生成</button></>
          : <button type="submit" className="primary-button" disabled={!selected || !prompt.trim()}>生成图片</button>}
      </footer>
    </form>
  </dialog>;
}
