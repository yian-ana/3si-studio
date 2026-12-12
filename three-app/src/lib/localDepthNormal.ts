import { loadHtmlImage } from './dccLiveImage';

const MODEL_INPUT_SIZE = 518;
const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
const IMAGENET_STD = [0.229, 0.224, 0.225] as const;

type OrtModule = typeof import('onnxruntime-web');
type OrtSession = import('onnxruntime-web').InferenceSession;

let ortPromise: Promise<OrtModule> | null = null;
let sessionPromise: Promise<OrtSession> | null = null;

const resultCache = new Map<string, { depthImage: string; normalImage: string }>();

async function loadOrt(): Promise<OrtModule> {
  if (!ortPromise) {
    ortPromise = import('onnxruntime-web').then((ort) => {
      // Safe fallback when SharedArrayBuffer / crossOriginIsolated is disabled in Electron
      if (!globalThis.crossOriginIsolated) {
        ort.env.wasm.numThreads = 1;
      }
      return ort;
    });
  }
  return ortPromise;
}

async function getDepthSession(): Promise<{ ort: OrtModule; session: OrtSession }> {
  const ort = await loadOrt();
  if (!sessionPromise) {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/3d/';
    const modelUrl = `${base.replace(/\/?$/, '/')}models/depth-anything-v2-small.onnx`;
    sessionPromise = ort.InferenceSession.create(modelUrl, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    }).catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  const session = await sessionPromise;
  return { ort, session };
}

function resizeCanvasToDataUrl(source: HTMLCanvasElement, targetW: number, targetH: number): string {
  const maxLong = 1280;
  const scale = Math.min(1, maxLong / Math.max(1, targetW, targetH));
  const outW = Math.max(1, Math.round(targetW * scale));
  const outH = Math.max(1, Math.round(targetH * scale));
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) return source.toDataURL('image/png');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, outW, outH);
  return out.toDataURL('image/png');
}

function buildNormalCanvasFromDepth(normDepth: Float32Array, w: number, h: number, strength = 6.5): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const imgData = ctx.createImageData(w, h);
  const dst = imgData.data;

  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);

      const tl = normDepth[y0 * w + x0];
      const tc = normDepth[y0 * w + x];
      const tr = normDepth[y0 * w + x1];
      const ml = normDepth[y * w + x0];
      const mr = normDepth[y * w + x1];
      const bl = normDepth[y1 * w + x0];
      const bc = normDepth[y1 * w + x];
      const br = normDepth[y1 * w + x1];

      const dzdx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.25;
      const dzdy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * 0.25;

      let nx = -dzdx * strength;
      let ny = dzdy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p = (y * w + x) * 4;
      dst[p] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      dst[p + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      dst[p + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      dst[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export async function estimateLocalDepthAndNormal(
  imageDataUrl: string,
  outWidth?: number,
  outHeight?: number,
): Promise<{ depthImage: string; normalImage: string }> {
  const cacheKey = `${imageDataUrl.length}:${imageDataUrl.slice(0, 80)}:${imageDataUrl.slice(-40)}:${outWidth ?? 0}x${outHeight ?? 0}`;
  const cached = resultCache.get(cacheKey);
  if (cached) return cached;

  const [img, { ort, session }] = await Promise.all([
    loadHtmlImage(imageDataUrl),
    getDepthSession(),
  ]);

  const inputCanvas = document.createElement('canvas');
  inputCanvas.width = MODEL_INPUT_SIZE;
  inputCanvas.height = MODEL_INPUT_SIZE;
  const inputCtx = inputCanvas.getContext('2d', { willReadFrequently: true });
  if (!inputCtx) throw new Error('无法初始化本地深度推理画布。');
  inputCtx.imageSmoothingEnabled = true;
  inputCtx.imageSmoothingQuality = 'high';
  inputCtx.drawImage(img, 0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  const rgba = inputCtx.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE).data;

  const pixelCount = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const chw = new Float32Array(3 * pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const p = i * 4;
    chw[i] = (rgba[p] / 255 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    chw[pixelCount + i] = (rgba[p + 1] / 255 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    chw[2 * pixelCount + i] = (rgba[p + 2] / 255 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }

  const inputTensor = new ort.Tensor('float32', chw, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]);
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const outputs = await session.run({ [inputName]: inputTensor });
  const depthTensor = outputs[outputName];
  const rawDepth = depthTensor.data as Float32Array;
  const dims = depthTensor.dims;
  const dh = Number(dims[dims.length - 2] || MODEL_INPUT_SIZE);
  const dw = Number(dims[dims.length - 1] || MODEL_INPUT_SIZE);

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < rawDepth.length; i += 1) {
    const v = rawDepth[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const range = Math.max(1e-6, maxVal - minVal);
  const normDepth = new Float32Array(dw * dh);
  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = dw;
  depthCanvas.height = dh;
  const depthCtx = depthCanvas.getContext('2d');
  if (!depthCtx) throw new Error('无法生成深度图画布。');
  const depthImgData = depthCtx.createImageData(dw, dh);
  const dDst = depthImgData.data;

  for (let i = 0; i < dw * dh; i += 1) {
    const n = (rawDepth[i] - minVal) / range;
    normDepth[i] = n;
    const g = Math.max(0, Math.min(255, Math.round(n * 255)));
    const p = i * 4;
    dDst[p] = g;
    dDst[p + 1] = g;
    dDst[p + 2] = g;
    dDst[p + 3] = 255;
  }
  depthCtx.putImageData(depthImgData, 0, 0);

  const normalCanvas = buildNormalCanvasFromDepth(normDepth, dw, dh);
  const targetW = outWidth || img.naturalWidth;
  const targetH = outHeight || img.naturalHeight;
  const result = {
    depthImage: resizeCanvasToDataUrl(depthCanvas, targetW, targetH),
    normalImage: resizeCanvasToDataUrl(normalCanvas, targetW, targetH),
  };

  if (resultCache.size >= 4) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey) resultCache.delete(oldestKey);
  }
  resultCache.set(cacheKey, result);
  return result;
}
