import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download, Ellipsis, Eye, History, Image as ImageIcon, Link2, Maximize2, Minus, Plus, RotateCcw, Trash2, Upload, X,
} from 'lucide-react';
import { downloadImageSource } from '../lib/imageTools';
import { formatImageTaskTime } from '../lib/imageServices';
import { CanvasEdge, CanvasNode, CanvasView, CanvasWorkflow } from '../types';

const DEFAULT_NODE_WIDTH = 260;
const MIN_NODE_WIDTH = 160;
const MIN_NODE_HEIGHT = 130;
const MAX_NODE_SIZE = 1000;
const WORLD_WIDTH = 6000;
const WORLD_HEIGHT = 5000;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;
const DEFAULT_VIEW: CanvasView = { x: 56, y: 76, zoom: 0.78 };

interface Point {
  x: number;
  y: number;
}

interface Props {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  view: CanvasView;
  focusRequest: { nodeId: string; relatedNodeIds?: string[] } | null;
  onFocused: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<CanvasNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onMoveNode: (nodeId: string, x: number, y: number) => void;
  onViewChange: (view: CanvasView) => void;
  onImport: (files: File[], point: Point) => Promise<string[]>;
  onLink: (source: string, target: string) => void;
  onLatest?: () => void;
  onHistory: () => void;
  onAddText: (position: Point) => void;
  onCreateWorkflow?: (operation: CanvasWorkflow['operation'], position: Point, source?: CanvasNode) => void;
  renderWorkflow?: (node: CanvasNode) => React.ReactNode;
  onStopTask: (node: CanvasNode) => void;
  onRetryTask: (node: CanvasNode) => void;
  onSelectedImage: (id: string | null) => void;
  onUseStyleReference: (node: CanvasNode) => void;
  onBindMaterial: (node: CanvasNode) => void;
  canBindMaterial: boolean;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

function imageExtraHeight(node: CanvasNode) {
  return 29 + (node.generation || node.workflowResult ? 29 : 0);
}

function nodeSize(node: CanvasNode) {
  const width = node.width ?? (node.nodeType === 'workflow' ? 304 : DEFAULT_NODE_WIDTH);
  const ratio = node.imageAspectRatio ?? (node.width && node.height ? node.width / Math.max(1, node.height - imageExtraHeight(node)) : 1.38);
  return {
    width,
    height: node.height ?? (node.nodeType === 'workflow' ? (node.workflow?.operation === 'video' ? 320 : 284)
      : node.nodeType === 'text' ? 170 : Math.max(MIN_NODE_HEIGHT, width / ratio + imageExtraHeight(node))),
  };
}

function boundsForNodes(nodes: CanvasNode[]) {
  if (!nodes.length) return null;
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x + nodeSize(node).width));
  const maxY = Math.max(...nodes.map((node) => node.y + nodeSize(node).height));
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function edgePath(source: CanvasNode, target: CanvasNode) {
  const sourceSize = nodeSize(source);
  const targetSize = nodeSize(target);
  const sourceX = source.x + sourceSize.width;
  const sourceY = source.y + sourceSize.height / 2;
  const targetX = target.x;
  const targetY = target.y + targetSize.height / 2;
  const controlOffset = Math.max(80, Math.abs(targetX - sourceX) * 0.42);
  return `M ${sourceX} ${sourceY} C ${sourceX + controlOffset} ${sourceY}, ${targetX - controlOffset} ${targetY}, ${targetX} ${targetY}`;
}

const workflowEdgeLabels: Partial<Record<CanvasEdge['kind'], string>> = {
  'prompt-input': '提示词', 'image-input': '参考图', 'first-frame': '首帧', 'workflow-output': '输出',
};

function nodeTypeLabel(node: CanvasNode) {
  if (node.nodeType === 'video') return '视频';
  if (node.nodeType === 'workflow') return '';
  if (node.nodeType === 'text') return '文本';
  if (node.source === 'canvas') return '画布结果';
  if (node.source === 'import') return '参考图';
  if (node.kind === 'result') return 'AI 结果图';
  if (node.kind === 'reference') return '构图图';
  if (node.kind === 'color-blocks') return '材质色块图';
  return '结构图';
}

function downloadName(node: CanvasNode) {
  if (node.source === 'import') return node.title;
  const extension = /^data:image\/(png|jpeg|webp);/.exec(node.image ?? '')?.[1] ?? 'png';
  return `${node.title.replace(/[\\/:*?"<>|]+/g, '-') || 'image'}.${extension === 'jpeg' ? 'jpg' : extension}`;
}

function PreviewDialog({ node, onClose }: { node: CanvasNode; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ pointerId: number; x: number; y: number; pan: Point } | null>(null);
  const adjustZoom = (nextZoom: number) => setZoom(clamp(nextZoom, 0.2, 8));
  if (!node.image) return null;
  return (
    <div className="canvas-dialog-backdrop" onClick={onClose}>
      <div className="canvas-preview-dialog workbench-float" onClick={(event) => event.stopPropagation()}>
        <div className="canvas-dialog-toolbar">
          <strong>{node.title}</strong>
          <button type="button" onClick={() => adjustZoom(zoom / 1.2)} title="缩小"><Minus size={15} /></button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => adjustZoom(zoom * 1.2)} title="放大"><Plus size={15} /></button>
          <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="重置"><RotateCcw size={15} /></button>
          <button type="button" onClick={() => void downloadImageSource(node.image!, downloadName(node))} title="保存"><Download size={15} /></button>
          <button type="button" onClick={onClose} title="关闭"><X size={16} /></button>
        </div>
        <div
          className="canvas-preview-stage"
          onWheel={(event) => {
            event.preventDefault();
            adjustZoom(zoom * (event.deltaY > 0 ? 0.9 : 1.1));
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, pan };
          }}
          onPointerMove={(event) => {
            const state = drag.current;
            if (!state || state.pointerId !== event.pointerId) return;
            setPan({ x: state.pan.x + event.clientX - state.x, y: state.pan.y + event.clientY - state.y });
          }}
          onPointerUp={(event) => {
            if (drag.current?.pointerId !== event.pointerId) return;
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }}
        >
          <img src={node.image} alt={node.title} draggable={false} style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }} />
        </div>
      </div>
    </div>
  );
}

function CanvasImageNode({
  node, zoom, selected, onSelect, onMove, onResize, onPreview, onUpdate, onDelete, onImageContextMenu, onTextPrompt,
  onImageWorkflow, renderWorkflow, onStopTask, onRetryTask,
}: {
  node: CanvasNode;
  zoom: number;
  selected: boolean;
  onSelect: () => void;
  onMove: (nodeId: string, x: number, y: number) => void;
  onResize: (nodeId: string, width: number, height: number) => void;
  onPreview: (node: CanvasNode) => void;
  onUpdate: (nodeId: string, patch: Partial<CanvasNode>) => void;
  onDelete: (nodeId: string) => void;
  onImageContextMenu: (node: CanvasNode, event: React.MouseEvent) => void;
  onTextPrompt?: (node: CanvasNode) => void;
  onImageWorkflow?: (operation: 'edit' | 'video', node: CanvasNode) => void;
  renderWorkflow?: (node: CanvasNode) => React.ReactNode;
  onStopTask: (node: CanvasNode) => void;
  onRetryTask: (node: CanvasNode) => void;
}) {
  const moveDrag = useRef<{ pointerId: number; startX: number; startY: number; nodeX: number; nodeY: number } | null>(null);
  const resizeDrag = useRef<{ pointerId: number; startX: number; startY: number; width: number; height: number } | null>(null);
  const size = nodeSize(node);
  const task = node.workflowResult;
  return (
    <article data-canvas-node data-canvas-node-type={node.nodeType} className={`canvas-node canvas-node-image ${selected ? 'canvas-node-selected' : ''}`}
      style={{ left: node.x, top: node.y, width: size.width, height: size.height }}
      onContextMenu={node.image ? event => onImageContextMenu(node, event) : undefined}>
      {selected && node.image && (
        <div className="canvas-image-toolbar workbench-float">
          <button type="button" title="预览" onClick={() => onPreview(node)}><Eye size={13} /></button>
          <button type="button" title="保存" onClick={() => void downloadImageSource(node.image!, downloadName(node))}><Download size={13} /></button>
          {onImageWorkflow && <>
            <button type="button" onClick={() => onImageWorkflow('edit', node)}>图生图</button>
            <button type="button" onClick={() => onImageWorkflow('video', node)}>图生视频</button>
          </>}
          <button type="button" title="更多图片操作" onClick={event => onImageContextMenu(node, event)}><Ellipsis size={15} /></button>
          <button type="button" title="删除" onClick={() => onDelete(node.id)}><Trash2 size={13} /></button>
        </div>
      )}
      <div
        className="canvas-node-title"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          event.stopPropagation();
          onSelect();
          event.currentTarget.setPointerCapture(event.pointerId);
          moveDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, nodeX: node.x, nodeY: node.y };
        }}
        onPointerMove={(event) => {
          const state = moveDrag.current;
          if (!state || state.pointerId !== event.pointerId) return;
          onMove(node.id, state.nodeX + (event.clientX - state.startX) / zoom, state.nodeY + (event.clientY - state.startY) / zoom);
        }}
        onPointerUp={(event) => {
          if (moveDrag.current?.pointerId !== event.pointerId) return;
          moveDrag.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      >
        <span className="truncate">{node.title}</span>
        <span>{nodeTypeLabel(node)}</span>
        <button type="button" className="canvas-node-delete" title="删除节点" disabled={task?.status === 'running'} onClick={() => onDelete(node.id)}><Trash2 size={12} /></button>
      </div>
      {node.nodeType === 'workflow' ? renderWorkflow?.(node)
        : node.nodeType === 'text' ? <div className="flex min-h-0 flex-1 flex-col gap-1 p-2">
        <textarea aria-label="节点文本" className="field-control min-h-0 w-full flex-1 resize-none break-words p-1 text-xs"
          value={node.text ?? ''} placeholder="输入生图提示词" maxLength={12000}
          onChange={event => onUpdate(node.id, { text: event.target.value })} />
        {onTextPrompt && <button type="button" className="secondary-button shrink-0" onClick={() => onTextPrompt(node)}>用此文本生图</button>}
      </div> : node.image ? (
        <button type="button" className="canvas-node-image-button" onClick={onSelect} onDoubleClick={() => onPreview(node)}>
          <img
            src={node.image}
            className="canvas-node-image"
            alt={node.title}
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (!naturalWidth || !naturalHeight || (node.naturalWidth === naturalWidth && node.naturalHeight === naturalHeight)) return;
              onUpdate(node.id, { naturalWidth, naturalHeight, imageAspectRatio: naturalWidth / naturalHeight });
            }}
          />
        </button>
      ) : node.videoUrl ? <video className="min-h-0 w-full flex-1 bg-black" controls preload="metadata" src={node.videoUrl} />
      : task ? (
        <div className="canvas-node-placeholder flex-1 flex-col gap-2 p-3 text-center">
          <span role="status">{task.status === 'running' ? (node.nodeType === 'video' ? '正在生成视频…' : '正在生成图片…')
            : task.error ?? '任务未完成'}</span>
          {task.status === 'running' ? <button type="button" className="secondary-button"
            disabled={node.nodeType === 'video' && !task.providerJobId} onClick={() => onStopTask(node)}>
            {node.nodeType === 'video' ? '暂停查询' : '取消生成'}</button>
            : <button type="button" className="secondary-button" onClick={() => onRetryTask(node)}>
              {task.providerJobId ? '继续查询' : '重试'}</button>}
        </div>
      ) : (
        <div className="canvas-node-placeholder"><ImageIcon size={25} />暂无图片</div>
      )}
      {node.videoUrl && <div className="canvas-node-footer">
        <span className="truncate" title={task?.serviceName}>{task?.serviceChoice?.model}</span>
        <button type="button" onClick={() => void downloadImageSource(node.videoUrl!, '生成视频.mp4')}>下载</button>
      </div>}
      {node.generation && <div className="canvas-node-footer" title={`${node.generation.serviceName} · ${node.generation.serviceChoice.model}\n${node.generation.prompt}`}>
        <strong className="truncate">{node.generation.serviceChoice.model}</strong><span>{formatImageTaskTime(node.generation.elapsedMs) || node.generation.aspectRatio}</span>
      </div>}
      <button
        type="button"
        className="canvas-node-resize"
        title="调整节点尺寸"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          resizeDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, width: size.width, height: size.height };
        }}
        onPointerMove={(event) => {
          const state = resizeDrag.current;
          if (!state || state.pointerId !== event.pointerId) return;
          const nextWidth = clamp(state.width + (event.clientX - state.startX) / zoom, MIN_NODE_WIDTH, MAX_NODE_SIZE);
          const ratio = node.imageAspectRatio ?? Math.max(0.1, state.width / Math.max(1, state.height - imageExtraHeight(node)));
          onResize(node.id, nextWidth, clamp(nextWidth / ratio + imageExtraHeight(node), MIN_NODE_HEIGHT, MAX_NODE_SIZE));
        }}
        onPointerUp={(event) => {
          if (resizeDrag.current?.pointerId !== event.pointerId) return;
          resizeDrag.current = null;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      />
    </article>
  );
}

export function InfiniteCanvas({
  nodes, edges, view, focusRequest, onFocused, onUpdateNode, onDeleteNode, onMoveNode, onViewChange,
  onImport, onLink, onLatest, onHistory,
  onAddText, onCreateWorkflow, renderWorkflow, onStopTask, onRetryTask, onSelectedImage, onUseStyleReference, onBindMaterial, canBindMaterial,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const panning = useRef<{ pointerId: number; startX: number; startY: number; view: CanvasView } | null>(null);
  const [previewNode, setPreviewNode] = useState<CanvasNode | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkSource, setLinkSource] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState('');
  const [imageMenu, setImageMenu] = useState<{ nodeId: string; clientX: number; clientY: number } | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const nodeMap = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const imageMenuNode = imageMenu ? nodeMap.get(imageMenu.nodeId) : null;

  const focusNodes = useCallback((targetNodes: CanvasNode[]) => {
    const container = containerRef.current;
    const bounds = boundsForNodes(targetNodes);
    if (!container || !bounds) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    const zoom = Math.min(1, Math.max(MIN_ZOOM, Math.min((width - 48) / bounds.width, (height - 64) / bounds.height)));
    onViewChange({ x: (width - bounds.width * zoom) / 2 - bounds.minX * zoom, y: (height - bounds.height * zoom) / 2 - bounds.minY * zoom, zoom });
  }, [onViewChange]);
  const fitAll = useCallback(() => focusNodes(nodes), [focusNodes, nodes]);
  const adjustViewZoom = useCallback((factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const nextZoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const x = container.clientWidth / 2;
    const y = container.clientHeight / 2;
    const worldX = (x - view.x) / view.zoom;
    const worldY = (y - view.y) / view.zoom;
    onViewChange({ x: x - worldX * nextZoom, y: y - worldY * nextZoom, zoom: nextZoom });
  }, [onViewChange, view]);

  const importImages = async (files: FileList | null, client?: Point) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!files?.length || !rect || importing) return;
    const point = client
      ? { x: (client.x - rect.left - view.x) / view.zoom, y: (client.y - rect.top - view.y) / view.zoom }
      : { x: (Math.max(32, rect.width / 2 - 120) - view.x) / view.zoom, y: (Math.max(24, rect.height / 2 - 75) - view.y) / view.zoom };
    setImporting(true);
    setImportMessage('');
    try {
      setImportMessage((await onImport(Array.from(files), point)).join(' '));
    } finally {
      setImporting(false);
    }
  };

  const selectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    onSelectedImage(nodeMap.get(nodeId)?.image ? nodeId : null);
    if (!linking) return;
    if (!linkSource || !nodeMap.has(linkSource)) setLinkSource(nodeId);
    else if (nodeId !== linkSource) {
      onLink(linkSource, nodeId);
      setLinking(false);
      setLinkSource(null);
    }
  };

  useEffect(() => {
    if (!focusRequest) return;
    const node = nodeMap.get(focusRequest.nodeId);
    if (!node) return;
    const relatedNodes = (focusRequest.relatedNodeIds ?? []).flatMap(id => {
      const related = nodeMap.get(id);
      return related ? [related] : [];
    });
    focusNodes([node, ...relatedNodes]);
    setSelectedNodeId(node.id);
    onSelectedImage(node.image ? node.id : null);
    onFocused();
  }, [focusNodes, focusRequest, nodeMap, onFocused, onSelectedImage]);

  const worldPoint = (client?: Point) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const x = rect && client ? client.x - rect.left : 40;
    const y = rect && client ? client.y - rect.top : 40;
    return { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom };
  };

  return (
    <section aria-label="出图画布" className="relative flex h-full flex-col overflow-hidden"
      onKeyDown={(event) => { if (event.key === 'Escape') { setLinking(false); setLinkSource(null); setImageMenu(null); setAddMenu(null); } }}>
      <div className="workbench-float z-30 flex shrink-0 flex-wrap items-center gap-1.5 border-b p-1.5">
        <input ref={picker} type="file" className="hidden" accept=".png,.jpg,.jpeg,.webp" multiple
          onChange={(event) => {
            void importImages(event.currentTarget.files);
            event.currentTarget.value = '';
          }} />
        <button type="button" className="secondary-button" disabled={importing} onClick={() => picker.current?.click()}><Upload size={14} />导入参考图</button>
        <button type="button" className="secondary-button" onClick={() => onAddText(worldPoint())}>添加文本</button>
        {onCreateWorkflow && <button type="button" className="primary-button" onClick={() => onCreateWorkflow('generate', worldPoint())}><Plus size={14} />画布生图</button>}
        <button type="button" aria-pressed={linking} className={linking ? 'primary-button' : 'secondary-button'}
          disabled={nodes.length < 2} onClick={() => { setLinkSource(linking ? null : selectedNodeId); setLinking(!linking); }}>
          <Link2 size={14} />连线
        </button>
        <button type="button" className="secondary-button" disabled={!onLatest} onClick={onLatest}><ImageIcon size={14} />最近出图</button>
        <button type="button" className="secondary-button" onClick={onHistory}><History size={14} />历史记录</button>
        <button type="button" className="secondary-button" onClick={fitAll} disabled={!nodes.length}><Maximize2 size={14} />适配全部</button>
        <button type="button" className="secondary-button" onClick={() => onViewChange(DEFAULT_VIEW)}><RotateCcw size={14} />重置视图</button>
        <button type="button" className="secondary-button canvas-zoom-button" onClick={() => adjustViewZoom(1 / 1.15)} title="缩小画布"><Minus size={14} /></button>
        <button type="button" className="secondary-button canvas-zoom-button" onClick={() => adjustViewZoom(1.15)} title="放大画布"><Plus size={14} /></button>
        <span className="workbench-muted px-1 text-xs">{Math.round(view.zoom * 100)}%</span>
      </div>
      <div
        ref={containerRef}
        className="canvas-viewport min-h-0 flex-1"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = importing ? 'none' : 'copy';
          }
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          void importImages(event.dataTransfer.files, { x: event.clientX, y: event.clientY });
        }}
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).closest('[data-canvas-node]')) return;
          event.preventDefault();
          setImageMenu(null);
          setAddMenu({ x: event.clientX, y: event.clientY });
        }}
        onDoubleClick={event => {
          if ((event.target as HTMLElement).closest('[data-canvas-node]')) return;
          setAddMenu({ x: event.clientX, y: event.clientY });
        }}
        onWheel={(event) => {
          event.preventDefault();
          const rect = containerRef.current?.getBoundingClientRect();
          if (!rect) return;
          const nextZoom = clamp(view.zoom * (event.deltaY > 0 ? 0.9 : 1.1), MIN_ZOOM, MAX_ZOOM);
          const pointerX = event.clientX - rect.left;
          const pointerY = event.clientY - rect.top;
          const worldX = (pointerX - view.x) / view.zoom;
          const worldY = (pointerY - view.y) / view.zoom;
          onViewChange({ x: pointerX - worldX * nextZoom, y: pointerY - worldY * nextZoom, zoom: nextZoom });
        }}
        onPointerDown={(event) => {
          setImageMenu(null);
          setAddMenu(null);
          if ((event.target as HTMLElement).closest('[data-canvas-node]')) return;
          setSelectedNodeId(null);
          onSelectedImage(null);
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          panning.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, view };
        }}
        onPointerMove={(event) => {
          const state = panning.current;
          if (!state || state.pointerId !== event.pointerId) return;
          onViewChange({ ...state.view, x: state.view.x + event.clientX - state.startX, y: state.view.y + event.clientY - state.startY });
        }}
        onPointerUp={(event) => {
          if (panning.current?.pointerId === event.pointerId) {
            panning.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
      >
        {!nodes.length && <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-zinc-400"><ImageIcon size={36} strokeWidth={1.3} /><span className="text-sm font-semibold">暂无图片</span><span className="text-xs">可以拖入参考图。渲染结果会自动加入画布。</span></div>}
        <svg className="canvas-edge-layer" width={WORLD_WIDTH} height={WORLD_HEIGHT} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {edges.map((edge) => {
            const source = nodeMap.get(edge.source);
            const target = nodeMap.get(edge.target);
            if (!source || !target) return null;
            const label = workflowEdgeLabels[edge.kind];
            return <g key={edge.id}>
              <path className={`canvas-edge canvas-edge-${edge.kind}`} d={edgePath(source, target)} />
              {label && <text className="canvas-edge-label" textAnchor="middle"
                x={(source.x + nodeSize(source).width + target.x) / 2}
                y={(source.y + nodeSize(source).height / 2 + target.y + nodeSize(target).height / 2) / 2 - 7}>{label}</text>}
            </g>;
          })}
        </svg>
        <div className="canvas-world" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {nodes.map((node) => <CanvasImageNode
            key={node.id}
            node={node}
            zoom={view.zoom}
            selected={selectedNodeId === node.id}
            onSelect={() => selectNode(node.id)}
            onMove={onMoveNode}
            onResize={(nodeId, width, height) => onUpdateNode(nodeId, { width, height })}
            onPreview={setPreviewNode}
            renderWorkflow={renderWorkflow} onStopTask={onStopTask} onRetryTask={onRetryTask}
            onUpdate={onUpdateNode}
            onDelete={onDeleteNode}
            onTextPrompt={onCreateWorkflow && (textNode => onCreateWorkflow('generate', textNode, textNode))}
            onImageWorkflow={onCreateWorkflow && ((operation, source) => onCreateWorkflow(operation, source, source))}
            onImageContextMenu={(selectedNode, event) => {
              event.preventDefault();
              event.stopPropagation();
              selectNode(selectedNode.id);
              setAddMenu(null);
              const trigger = event.currentTarget.getBoundingClientRect();
              setImageMenu({ nodeId: selectedNode.id, clientX: event.clientX || trigger.left, clientY: event.clientY || trigger.bottom });
            }}
          />)}
        </div>
      </div>
      {(linking || importing || importMessage) && <div className="workbench-float absolute bottom-2 left-2 z-30 max-w-[calc(100%-1rem)] rounded-md border px-2.5 py-1.5 text-xs" role="status">
        {importing ? '正在导入参考图…' : linking ? (linkSource ? '选择目标图片。再次连接同一对图片可移除连线。' : '先选一张起点图片。') : importMessage}
      </div>}
      {imageMenuNode?.image && imageMenu && createPortal(<div className="canvas-node-menu" style={{
        left: Math.min(imageMenu.clientX, window.innerWidth - 180),
        top: Math.min(imageMenu.clientY, window.innerHeight - 268),
      }}>
        {onCreateWorkflow && <>
          <button type="button" onClick={() => { onCreateWorkflow('edit', imageMenuNode, imageMenuNode); setImageMenu(null); }}>图生图</button>
          <button type="button" onClick={() => { onCreateWorkflow('video', imageMenuNode, imageMenuNode); setImageMenu(null); }}>图生视频</button>
        </>}
        <button type="button" onClick={() => { onUseStyleReference(imageMenuNode); setImageMenu(null); }}>用作风格参考</button>
        <button type="button" disabled={!canBindMaterial} title={canBindMaterial ? undefined : '请先在 3D 视口选中材质区域'}
          onClick={() => { onBindMaterial(imageMenuNode); setImageMenu(null); }}>绑定到已选材质</button>
        {imageMenuNode.generation?.sourceNodeId && nodeMap.has(imageMenuNode.generation.sourceNodeId) &&
          <button type="button" onClick={() => {
            focusNodes([nodeMap.get(imageMenuNode.generation!.sourceNodeId!)!, imageMenuNode]);
            setImageMenu(null);
          }}>与原图一起查看</button>}
        <button type="button" onClick={() => { setPreviewNode(imageMenuNode); setImageMenu(null); }}><Eye size={14} />预览图片</button>
        <button type="button" onClick={() => { void downloadImageSource(imageMenuNode.image!, downloadName(imageMenuNode)); setImageMenu(null); }}><Download size={14} />保存图片</button>
        <button type="button" onClick={() => { onDeleteNode(imageMenuNode.id); setImageMenu(null); }}><Trash2 size={14} />删除节点</button>
      </div>, document.body)}
      {addMenu && createPortal(<div className="canvas-node-menu" style={{ left: Math.min(addMenu.x, window.innerWidth - 180), top: Math.min(addMenu.y, window.innerHeight - 145) }}>
        <button type="button" onClick={() => { onAddText(worldPoint(addMenu)); setAddMenu(null); }}>添加文本</button>
        {onCreateWorkflow && <button type="button" onClick={() => { onCreateWorkflow('generate', worldPoint(addMenu)); setAddMenu(null); }}>生成图片</button>}
        <button type="button" onClick={() => { picker.current?.click(); setAddMenu(null); }}>上传图片</button>
      </div>, document.body)}
      {previewNode?.image && createPortal(<PreviewDialog node={previewNode} onClose={() => setPreviewNode(null)} />, document.body)}
    </section>
  );
}
