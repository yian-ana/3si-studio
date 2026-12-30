import type { CameraFramePreset, DccColorPaletteEntry, ViewportAnnotations } from '../types';
import { tGlobal } from './i18n';

export interface NormalizedCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function presetToAspectRatio(preset: CameraFramePreset): number {
  const [w, h] = preset.split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(tGlobal('无法解码同步视口图像。', 'Failed to decode synced viewport image.')));
    img.src = src;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

/**
 * Detects pure-black / dark letterbox bars around the edges of a viewport capture
 * and returns a normalized crop rectangle [0..1].
 */
export function detectDarkBorderCrop(img: HTMLImageElement): NormalizedCropRect {
  const sampleW = Math.min(img.naturalWidth, 320);
  const sampleH = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * sampleW));
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { x: 0, y: 0, w: 1, h: 1 };
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  const isDarkPixel = (x: number, y: number) => {
    const idx = (y * sampleW + x) * 4;
    return data[idx] <= 22 && data[idx + 1] <= 22 && data[idx + 2] <= 22;
  };

  const isDarkRow = (y: number) => {
    let dark = 0;
    for (let x = 0; x < sampleW; x += 1) {
      if (isDarkPixel(x, y)) dark += 1;
    }
    return dark / sampleW >= 0.96;
  };

  const isDarkCol = (x: number, top: number, bottom: number) => {
    const rows = Math.max(1, bottom - top + 1);
    let dark = 0;
    for (let y = top; y <= bottom; y += 1) {
      if (isDarkPixel(x, y)) dark += 1;
    }
    return dark / rows >= 0.96;
  };

  let top = 0;
  let bottom = sampleH - 1;
  while (top < sampleH * 0.4 && isDarkRow(top)) top += 1;
  while (bottom > sampleH * 0.6 && isDarkRow(bottom)) bottom -= 1;

  let left = 0;
  let right = sampleW - 1;
  while (left < sampleW * 0.4 && isDarkCol(left, top, bottom)) left += 1;
  while (right > sampleW * 0.6 && isDarkCol(right, top, bottom)) right -= 1;

  const w = right - left + 1;
  const h = bottom - top + 1;
  if (w < sampleW * 0.25 || h < sampleH * 0.25) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  return {
    x: left / sampleW,
    y: top / sampleH,
    w: w / sampleW,
    h: h / sampleH,
  };
}

export function applyAspectToNormalizedCrop(
  base: NormalizedCropRect,
  naturalWidth: number,
  naturalHeight: number,
  targetAspect?: number,
): NormalizedCropRect {
  if (!targetAspect || !Number.isFinite(targetAspect) || targetAspect <= 0) return base;
  const basePxW = base.w * naturalWidth;
  const basePxH = base.h * naturalHeight;
  const currentAspect = basePxW / Math.max(1, basePxH);
  if (Math.abs(currentAspect - targetAspect) < 0.005) return base;

  if (currentAspect > targetAspect) {
    const newW = (basePxH * targetAspect) / naturalWidth;
    return {
      x: base.x + (base.w - newW) / 2,
      y: base.y,
      w: newW,
      h: base.h,
    };
  }
  const newH = (basePxW / targetAspect) / naturalHeight;
  return {
    x: base.x,
    y: base.y + (base.h - newH) / 2,
    w: base.w,
    h: newH,
  };
}

export async function processLiveImageForRender(
  dataUrl: string,
  options: { targetAspect?: number; targetLongEdge?: number; trimBlackBorders?: boolean } = {},
): Promise<{ image: string; crop: NormalizedCropRect; width: number; height: number }> {
  const img = await loadHtmlImage(dataUrl);
  const trimmed = options.trimBlackBorders === false ? { x: 0, y: 0, w: 1, h: 1 } : detectDarkBorderCrop(img);
  const crop = applyAspectToNormalizedCrop(trimmed, img.naturalWidth, img.naturalHeight, options.targetAspect);

  const sx = Math.round(crop.x * img.naturalWidth);
  const sy = Math.round(crop.y * img.naturalHeight);
  const sw = Math.max(1, Math.round(crop.w * img.naturalWidth));
  const sh = Math.max(1, Math.round(crop.h * img.naturalHeight));

  const targetLongEdge = options.targetLongEdge ?? 3840;
  const srcLong = Math.max(sw, sh);
  const scale = targetLongEdge > 0 ? targetLongEdge / srcLong : 1;
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(tGlobal('浏览器画布初始化失败。', 'Failed to initialize browser canvas.'));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  return {
    image: canvas.toDataURL('image/jpeg', 0.92),
    crop,
    width: outW,
    height: outH,
  };
}

export interface LiveMaterialPin {
  number: number;
  targetX: number;
  targetY: number;
  labelX: number;
  labelY: number;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];
export function formatCircledNumber(n: number): string {
  return CIRCLED_NUMS[n - 1] ?? `#${n}`;
}

/**
 * Computes human-readable spatial anchor combining 2D position (left/center/right + top/mid/bottom)
 * and 3D depth tier (near/mid/far) sampled directly from the local Depth-Anything-V2 depth map.
 */
export async function describeSpatialAnchor(
  normX: number,
  normY: number,
  depthDataUrl?: string,
): Promise<string> {
  const horiz = normX < 0.33 ? tGlobal('画面左侧', 'Left') : normX > 0.67 ? tGlobal('画面右侧', 'Right') : tGlobal('画面中央', 'Center');
  const vert = normY < 0.28 ? tGlobal('顶部区域', 'Top') : normY > 0.72 ? tGlobal('底部区域', 'Bottom') : tGlobal('中部区域', 'Mid');
  let depthTier = '';
  if (depthDataUrl) {
    try {
      const img = await loadHtmlImage(depthDataUrl);
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const cx = Math.max(2, Math.min(w - 3, Math.round(normX * w)));
        const cy = Math.max(2, Math.min(h - 3, Math.round(normY * h)));
        const patch = ctx.getImageData(cx - 2, cy - 2, 5, 5).data;
        let sum = 0;
        for (let i = 0; i < patch.length; i += 4) sum += patch[i];
        const avg = sum / (patch.length / 4);
        depthTier = avg >= 170
          ? tGlobal('近景（靠镜头较近）', 'Foreground')
          : avg >= 90
            ? tGlobal('中景', 'Midground')
            : tGlobal('远景（纵深背景处）', 'Background');
      }
    } catch {}
  }
  return [horiz, vert, depthTier].filter(Boolean).join(tGlobal('·', ' · '));
}

/**
 * Bakes numbered material pins (①, ②, ③...) with dashed curved leader lines and small triangle arrowheads
 * onto the cropped 4K live reference image.
 */
export async function bakeMaterialPinsOnLiveImage(
  dataUrl: string,
  pins: LiveMaterialPin[],
  crop: NormalizedCropRect,
): Promise<string> {
  if (!pins.length) return dataUrl;
  const img = await loadHtmlImage(dataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  const scale = Math.max(w, h) / 1000;
  const fillCol = '#ef4444';
  const badgeBg = 'rgba(239, 68, 68, 0.72)';
  const fontSize = Math.max(18, Math.round(22 * scale));
  ctx.font = `700 ${fontSize}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;

  const mapX = (nx: number) => ((nx - crop.x) / Math.max(1e-4, crop.w)) * w;
  const mapY = (ny: number) => ((ny - crop.y) / Math.max(1e-4, crop.h)) * h;

  for (const pin of pins) {
    const tx = mapX(pin.targetX);
    const ty = mapY(pin.targetY);
    if (tx < 0 || tx > w || ty < 0 || ty > h) continue;
    const lx = Math.max(8, Math.min(w - fontSize * 2.2, mapX(pin.labelX)));
    const ly = Math.max(8, Math.min(h - fontSize * 1.8, mapY(pin.labelY)));
    const labelText = formatCircledNumber(pin.number);
    const boxW = Math.round(fontSize * 1.9);
    const boxH = Math.round(fontSize * 1.5);
    const radius = Math.round(fontSize * 0.35);

    const startX = tx < lx ? lx : tx > lx + boxW ? lx + boxW : lx + boxW / 2;
    const startY = ly + boxH / 2;
    const midX = (startX + tx) / 2;
    const ctrl1X = startX + (tx < startX ? -Math.min(40 * scale, Math.abs(tx - startX) * 0.4) : Math.min(40 * scale, Math.abs(tx - startX) * 0.4));
    const ctrl1Y = startY;
    const ctrl2X = midX;
    const ctrl2Y = ty;

    ctx.save();
    ctx.strokeStyle = fillCol;
    ctx.lineWidth = Math.max(2, Math.round(2.4 * scale));
    ctx.setLineDash([Math.max(6, Math.round(6 * scale)), Math.max(4, Math.round(4 * scale))]);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    const angle = Math.atan2(ty - ctrl2Y, tx - ctrl2X);
    const triSize = Math.max(9, Math.round(10 * scale));
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - triSize * Math.cos(angle - Math.PI / 6), ty - triSize * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(tx - triSize * Math.cos(angle + Math.PI / 6), ty - triSize * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = badgeBg;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(1.5, 1.5 * scale);
    ctx.beginPath();
    ctx.roundRect(lx, ly, boxW, boxH, radius);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, lx + boxW / 2, ly + boxH / 2 + 1);
    ctx.restore();
  }
  return canvas.toDataURL('image/jpeg', 0.92);
}

export async function bakeAnnotationsOnLiveImage(
  dataUrl: string,
  annotations: ViewportAnnotations,
  crop: NormalizedCropRect = { x: 0, y: 0, w: 1, h: 1 },
): Promise<string> {
  if (!annotations.strokes.length && !annotations.texts.length) return dataUrl;
  const img = await loadHtmlImage(dataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);

  const mapX = (nx: number) => ((nx - crop.x) / Math.max(1e-4, crop.w)) * w;
  const mapY = (ny: number) => ((ny - crop.y) / Math.max(1e-4, crop.h)) * h;

  const scale = Math.max(w, h) / 1000;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of annotations.strokes) {
    if (stroke.points.length < 2) continue;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(2, stroke.size * scale);
    ctx.beginPath();
    ctx.moveTo(mapX(stroke.points[0].x), mapY(stroke.points[0].y));
    for (let i = 1; i < stroke.points.length; i += 1) {
      ctx.lineTo(mapX(stroke.points[i].x), mapY(stroke.points[i].y));
    }
    ctx.stroke();
  }
  for (const item of annotations.texts) {
    if (!item.text.trim()) continue;
    const fillCol = item.color || '#ef4444';
    const fontSize = Math.max(14, Math.round(item.fontSize * scale * 1.35));
    ctx.font = `600 ${fontSize}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
    const lines = item.text.split('\n');
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.42);
    const lineH = Math.round(fontSize * 1.28);
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), fontSize * 2);
    const boxW = Math.round(maxLineW + padX * 2);
    const boxH = Math.round(lines.length * lineH + padY * 2);
    const bx = Math.round(mapX(item.x));
    const by = Math.round(mapY(item.y));
    const radius = Math.round(fontSize * 0.32);

    // Draw dashed curved leader line + small triangle arrowhead if target anchor differs
    const hasTarget = typeof item.targetX === 'number' && typeof item.targetY === 'number';
    const tx = hasTarget ? Math.round(mapX(item.targetX as number)) : bx + Math.round(boxW / 2);
    const ty = hasTarget ? Math.round(mapY(item.targetY as number)) : by + boxH + Math.round(fontSize * 0.45);
    const dist = Math.hypot(tx - (bx + boxW / 2), ty - (by + boxH / 2));

    if (hasTarget && dist > boxH * 0.85) {
      const startX = tx < bx ? bx : tx > bx + boxW ? bx + boxW : bx + boxW / 2;
      const startY = by + boxH / 2;
      const midX = (startX + tx) / 2;
      const ctrl1X = startX + (tx < startX ? -Math.min(40 * scale, Math.abs(tx - startX) * 0.4) : Math.min(40 * scale, Math.abs(tx - startX) * 0.4));
      const ctrl1Y = startY;
      const ctrl2X = midX;
      const ctrl2Y = ty;

      ctx.save();
      ctx.strokeStyle = fillCol;
      ctx.lineWidth = Math.max(2, Math.round(2.2 * scale));
      ctx.setLineDash([Math.max(6, Math.round(6 * scale)), Math.max(4, Math.round(4 * scale))]);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small triangle arrowhead pointing at (tx, ty)
      const angle = Math.atan2(ty - ctrl2Y, tx - ctrl2X);
      const triSize = Math.max(8, Math.round(9 * scale));
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - triSize * Math.cos(angle - Math.PI / 6), ty - triSize * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(tx - triSize * Math.cos(angle + Math.PI / 6), ty - triSize * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      // Compact bottom pointer triangle right below pill
      const triW = Math.max(6, Math.round(fontSize * 0.35));
      const triH = Math.max(6, Math.round(fontSize * 0.38));
      const cx = bx + boxW / 2;
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(cx - triW, by + boxH - 1);
      ctx.lineTo(cx + triW, by + boxH - 1);
      ctx.lineTo(cx, by + boxH + triH);
      ctx.closePath();
      ctx.fill();
    }

    // Semi-transparent rounded callout pill background
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();

    // Crisp white label text
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      ctx.fillText(line, bx + padX, by + padY + idx * lineH);
    });
  }
  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Generates crisp white architectural lineart on a pure black background
 * directly from the live RGB viewport image (no 3ds Max triangle diagonals!).
 */
export async function generateCleanLineartFromImage(
  dataUrl: string,
  outWidth?: number,
  outHeight?: number,
): Promise<string> {
  const img = await loadHtmlImage(dataUrl);
  const w = Math.min(outWidth ?? img.naturalWidth, 1600);
  const h = outHeight
    ? Math.round((outHeight / Math.max(1, outWidth ?? img.naturalWidth)) * w)
    : Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;

  // Convert to luminance with light 3x3 box blur to suppress texture noise
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4;
    lum[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
  }
  const smooth = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      smooth[idx] = (
        lum[idx - w - 1] + lum[idx - w] + lum[idx - w + 1] +
        lum[idx - 1] + lum[idx] * 2 + lum[idx + 1] +
        lum[idx + w - 1] + lum[idx + w] + lum[idx + w + 1]
      ) / 10;
    }
  }

  // Sobel gradient magnitude
  const mag = new Float32Array(w * h);
  const dir = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const gx =
        -smooth[idx - w - 1] + smooth[idx - w + 1] -
        2 * smooth[idx - 1] + 2 * smooth[idx + 1] -
        smooth[idx + w - 1] + smooth[idx + w + 1];
      const gy =
        -smooth[idx - w - 1] - 2 * smooth[idx - w] - smooth[idx - w + 1] +
        smooth[idx + w - 1] + 2 * smooth[idx + w] + smooth[idx + w + 1];
      const m = Math.hypot(gx, gy);
      mag[idx] = m;
      const angle = (Math.atan2(gy, gx) * 180 / Math.PI + 180) % 180;
      if (angle < 22.5 || angle >= 157.5) dir[idx] = 0;
      else if (angle < 67.5) dir[idx] = 1;
      else if (angle < 112.5) dir[idx] = 2;
      else dir[idx] = 3;
    }
  }

  // Non-maximum suppression for crisp 1px architectural lines on pure black background
  const out = ctx.createImageData(w, h);
  const dst = out.data;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const m = mag[idx];
      let n1 = 0;
      let n2 = 0;
      if (dir[idx] === 0) { n1 = mag[idx - 1]; n2 = mag[idx + 1]; }
      else if (dir[idx] === 1) { n1 = mag[idx - w + 1]; n2 = mag[idx + w - 1]; }
      else if (dir[idx] === 2) { n1 = mag[idx - w]; n2 = mag[idx + w]; }
      else { n1 = mag[idx - w - 1]; n2 = mag[idx + w + 1]; }

      const keep = m >= n1 && m >= n2 && m > 26;
      const val = keep ? Math.min(255, Math.round((m - 22) * 3.2)) : 0;
      const p = idx * 4;
      dst[p] = val;
      dst[p + 1] = val;
      dst[p + 2] = val;
      dst[p + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Magic-wand RGB flood fill directly on the synced viewport image.
 * Returns a transparent emerald highlight PNG (for preview) + a pure B&W mask PNG (for AI).
 */
export async function magicWandMaskFromRgbImage(
  imageDataUrl: string,
  normX: number,
  normY: number,
  tolerance = 28,
): Promise<{ maskDataUrl: string; coverage: number } | null> {
  const img = await loadHtmlImage(imageDataUrl);
  const w = Math.min(img.naturalWidth, 640);
  const h = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const src = ctx.getImageData(0, 0, w, h).data;

  const sx = Math.max(0, Math.min(w - 1, Math.floor(normX * w)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(normY * h)));
  const startIdx = (sy * w + sx) * 4;
  const sr = src[startIdx];
  const sg = src[startIdx + 1];
  const sb = src[startIdx + 2];

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  stack[top++] = sy * w + sx;
  visited[sy * w + sx] = 1;

  const maxDiff = tolerance * 3;
  let count = 0;
  while (top > 0) {
    const pos = stack[--top];
    count += 1;
    const x = pos % w;
    const y = (pos - x) / w;
    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x + 1 < w ? pos + 1 : -1,
      y > 0 ? pos - w : -1,
      y + 1 < h ? pos + w : -1,
    ];
    for (let i = 0; i < 4; i += 1) {
      const n = neighbors[i];
      if (n < 0 || visited[n]) continue;
      const p = n * 4;
      const dist = Math.abs(src[p] - sr) + Math.abs(src[p + 1] - sg) + Math.abs(src[p + 2] - sb);
      if (dist <= maxDiff) {
        visited[n] = 1;
        stack[top++] = n;
      }
    }
  }
  if (count < 16) return null;

  const out = ctx.createImageData(w, h);
  const dst = out.data;
  for (let i = 0; i < w * h; i += 1) {
    const val = visited[i] ? 255 : 0;
    const p = i * 4;
    dst[p] = val;
    dst[p + 1] = val;
    dst[p + 2] = val;
    dst[p + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return { maskDataUrl: canvas.toDataURL('image/png'), coverage: count / (w * h) };
}

/**
 * Merges one or more B&W mask PNGs (from magic-wand or freehand brush strokes)
 * into a single aligned B&W mask PNG cropped to match the rendered live image.
 */
export async function mergeMasksWithCrop(
  maskDataUrls: string[],
  crop: NormalizedCropRect,
  outWidth: number,
  outHeight: number,
): Promise<string> {
  const workW = Math.min(outWidth, 1600);
  const workH = Math.max(1, Math.round((outHeight / Math.max(1, outWidth)) * workW));
  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, workW, workH);
  ctx.globalCompositeOperation = 'lighten';
  for (const url of maskDataUrls) {
    if (!url) continue;
    try {
      const img = await loadHtmlImage(url);
      const sx = Math.round(crop.x * img.naturalWidth);
      const sy = Math.round(crop.y * img.naturalHeight);
      const sw = Math.max(1, Math.round(crop.w * img.naturalWidth));
      const sh = Math.max(1, Math.round(crop.h * img.naturalHeight));
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, workW, workH);
    } catch {}
  }
  return canvas.toDataURL('image/png');
}

/**
 * Draws green translucent overlay onto a canvas from one or more B&W mask data URLs.
 */
export async function drawMaskOverlayOnCanvas(
  canvas: HTMLCanvasElement,
  maskDataUrls: string[],
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (!maskDataUrls.length) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const first = await loadHtmlImage(maskDataUrls[0]);
  const w = first.naturalWidth;
  const h = first.naturalHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const offCtx = off.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return;
  offCtx.fillStyle = '#000000';
  offCtx.fillRect(0, 0, w, h);
  offCtx.globalCompositeOperation = 'lighten';
  for (const url of maskDataUrls) {
    try {
      const img = await loadHtmlImage(url);
      offCtx.drawImage(img, 0, 0, w, h);
    } catch {}
  }
  const src = offCtx.getImageData(0, 0, w, h).data;
  const out = ctx.createImageData(w, h);
  const dst = out.data;
  for (let i = 0; i < src.length; i += 4) {
    if (src[i] > 128) {
      dst[i] = 239;
      dst[i + 1] = 68;
      dst[i + 2] = 68;
      dst[i + 3] = 115;
    }
  }
  ctx.putImageData(out, 0, 0);
}

export async function cropChannelDataUrl(
  dataUrl: string,
  crop: NormalizedCropRect,
  outWidth: number,
  outHeight: number,
  lossless = false,
): Promise<string> {
  const img = await loadHtmlImage(dataUrl);
  const sx = Math.round(crop.x * img.naturalWidth);
  const sy = Math.round(crop.y * img.naturalHeight);
  const sw = Math.max(1, Math.round(crop.w * img.naturalWidth));
  const sh = Math.max(1, Math.round(crop.h * img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.imageSmoothingEnabled = !lossless;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outWidth, outHeight);
  return lossless ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.9);
}

export async function pickColorIdAtPoint(
  colorBlockDataUrl: string,
  normX: number,
  normY: number,
  palette?: DccColorPaletteEntry[],
): Promise<{ hex: string; name: string } | null> {
  const img = await loadHtmlImage(colorBlockDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const px = Math.max(0, Math.min(img.naturalWidth - 1, Math.floor(normX * img.naturalWidth)));
  const py = Math.max(0, Math.min(img.naturalHeight - 1, Math.floor(normY * img.naturalHeight)));
  const pixel = ctx.getImageData(px, py, 1, 1).data;
  const [r, g, b] = [pixel[0], pixel[1], pixel[2]];
  // Ignore pure black background
  if (r <= 18 && g <= 18 && b <= 18) return null;

  if (palette?.length) {
    let best: DccColorPaletteEntry | null = null;
    let bestDist = Infinity;
    for (const entry of palette) {
      const [er, eg, eb] = hexToRgb(entry.hex);
      const dist = colorDistance(r, g, b, er, eg, eb);
      if (dist < bestDist) {
        bestDist = dist;
        best = entry;
      }
    }
    if (best && bestDist <= 42) {
      return { hex: best.hex.toUpperCase(), name: best.name };
    }
  }
  const hex = rgbToHex(r, g, b);
  return { hex, name: tGlobal(`色块 ${hex}`, `Swatch ${hex}`) };
}

export async function drawSelectedIdHighlight(
  canvas: HTMLCanvasElement,
  colorBlockDataUrl: string,
  selectedHexes: string[],
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (!selectedHexes.length) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const img = await loadHtmlImage(colorBlockDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  const offCtx = off.getContext('2d', { willReadFrequently: true });
  if (!offCtx) return;
  offCtx.drawImage(img, 0, 0);
  const src = offCtx.getImageData(0, 0, w, h).data;
  const out = ctx.createImageData(w, h);
  const dst = out.data;
  const targets = selectedHexes.map(hexToRgb);

  for (let i = 0; i < src.length; i += 4) {
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    let matched = false;
    for (let t = 0; t < targets.length; t += 1) {
      if (colorDistance(r, g, b, targets[t][0], targets[t][1], targets[t][2]) <= 36) {
        matched = true;
        break;
      }
    }
    if (matched) {
      dst[i] = 239;
      dst[i + 1] = 68;
      dst[i + 2] = 68;
      dst[i + 3] = 115;
    }
  }
  ctx.putImageData(out, 0, 0);
}

export async function buildMaskFromColorIds(
  colorBlockDataUrl: string,
  selectedHexes: string[],
  crop: NormalizedCropRect,
  outWidth: number,
  outHeight: number,
): Promise<string> {
  const img = await loadHtmlImage(colorBlockDataUrl);
  const sx = Math.round(crop.x * img.naturalWidth);
  const sy = Math.round(crop.y * img.naturalHeight);
  const sw = Math.max(1, Math.round(crop.w * img.naturalWidth));
  const sh = Math.max(1, Math.round(crop.h * img.naturalHeight));

  const workW = Math.min(outWidth, 1920);
  const workH = Math.max(1, Math.round((outHeight / Math.max(1, outWidth)) * workW));

  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, workW, workH);

  const imgData = ctx.getImageData(0, 0, workW, workH);
  const data = imgData.data;
  const targets = selectedHexes.map(hexToRgb);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    let matched = false;
    for (let t = 0; t < targets.length; t += 1) {
      if (colorDistance(r, g, b, targets[t][0], targets[t][1], targets[t][2]) <= 36) {
        matched = true;
        break;
      }
    }
    const val = matched ? 255 : 0;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
