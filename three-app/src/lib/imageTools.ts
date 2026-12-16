import { tGlobal } from './i18n';

export interface ImageDimensions {
  width: number;
  height: number;
  aspectRatio: number;
}

export interface NormalizedCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CroppedImage {
  image: string;
  naturalWidth: number;
  naturalHeight: number;
  imageAspectRatio: number;
}

export function blobAsDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(tGlobal('无法读取图片。', 'Failed to read image.')));
    reader.readAsDataURL(blob);
  });
}

async function sourceAsBlob(source: string) {
  const response = await fetch(source);
  if (!response.ok) throw new Error(tGlobal(`无法读取图片（HTTP ${response.status}）。`, `Failed to load image (HTTP ${response.status}).`));
  return response.blob();
}

async function loadImage(source: string) {
  const blob = await sourceAsBlob(source);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasAsPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(tGlobal('无法导出裁切图片。', 'Failed to export cropped image.')));
    }, 'image/png');
  });
}

export async function getImageDimensions(source: string): Promise<ImageDimensions> {
  let image: HTMLImageElement;
  try {
    image = await loadImage(source);
  } catch {
    image = new Image();
    image.src = source;
    await image.decode();
  }
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    aspectRatio: image.naturalWidth / image.naturalHeight,
  };
}

export async function downloadImageSource(source: string, filename: string) {
  const blob = await sourceAsBlob(source);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    const desktopExtension = window.threesiDesktop && desktopImageExtensions[blob.type];
    link.download = desktopExtension ? `${filename.replace(/\.[a-z0-9]+$/i, '')}.${desktopExtension}` : filename;
    link.click();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const desktopImageExtensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

export async function cropImageSource(
  source: string,
  crop: NormalizedCrop,
  rows = 1,
  columns = 1,
): Promise<CroppedImage[]> {
  const image = await loadImage(source);
  const cropX = Math.round(crop.x * image.naturalWidth);
  const cropY = Math.round(crop.y * image.naturalHeight);
  const cropWidth = Math.max(1, Math.round(crop.width * image.naturalWidth));
  const cropHeight = Math.max(1, Math.round(crop.height * image.naturalHeight));
  const results: CroppedImage[] = [];

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const sourceX = cropX + Math.round(column * cropWidth / columns);
      const sourceY = cropY + Math.round(row * cropHeight / rows);
      const sourceWidth = Math.max(1, Math.round((column + 1) * cropWidth / columns) - Math.round(column * cropWidth / columns));
      const sourceHeight = Math.max(1, Math.round((row + 1) * cropHeight / rows) - Math.round(row * cropHeight / rows));
      const canvas = document.createElement('canvas');
      canvas.width = sourceWidth;
      canvas.height = sourceHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error(tGlobal('当前浏览器不支持图片裁切。', 'Image cropping is not supported in this browser.'));
      context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight);
      results.push({
        image: await blobAsDataUrl(await canvasAsPng(canvas)),
        naturalWidth: sourceWidth,
        naturalHeight: sourceHeight,
        imageAspectRatio: sourceWidth / sourceHeight,
      });
    }
  }
  return results;
}
