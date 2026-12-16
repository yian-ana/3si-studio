import { blobAsDataUrl } from './imageTools';
import { tGlobal } from './i18n';
import type { BaseSession } from '@bunnio/rembg-web';

type ProgressCallback = (message: string) => void;

let sessionPromise: Promise<BaseSession> | null = null;

export async function removeMaterialReferenceBackground(file: File, onProgress?: ProgressCallback) {
  onProgress?.(tGlobal('正在加载本地抠图模块...', 'Loading local background-removal engine…'));
  const library = await import('@bunnio/rembg-web');
  library.rembgConfig.setBaseUrl('/models');
  library.rembgConfig.setCustomModelPath('u2netp', '/models/u2netp.onnx');

  if (!sessionPromise) {
    sessionPromise = Promise.resolve(library.newSession('u2netp'));
  }

  onProgress?.(tGlobal('正在使用本地 u2netp 模型抠图...', 'Removing background locally with U²-Net…'));
  const output = await library.remove(file, {
    session: await sessionPromise,
    postProcessMask: true,
    onProgress: (progress) => onProgress?.(`${progress.message} ${Math.round(progress.progress)}%`),
  });
  onProgress?.(tGlobal('正在生成透明 PNG...', 'Encoding transparent PNG…'));
  return blobAsDataUrl(output);
}
