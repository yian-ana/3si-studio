import { blobAsDataUrl } from './imageTools';
import type { BaseSession } from '@bunnio/rembg-web';

type ProgressCallback = (message: string) => void;

let sessionPromise: Promise<BaseSession> | null = null;

export async function removeMaterialReferenceBackground(file: File, onProgress?: ProgressCallback) {
  onProgress?.('正在加载本地抠图模块...');
  const library = await import('@bunnio/rembg-web');
  library.rembgConfig.setBaseUrl('/models');
  library.rembgConfig.setCustomModelPath('u2netp', '/models/u2netp.onnx');

  if (!sessionPromise) {
    sessionPromise = Promise.resolve(library.newSession('u2netp'));
  }

  onProgress?.('正在使用本地 u2netp 模型抠图...');
  const output = await library.remove(file, {
    session: await sessionPromise,
    postProcessMask: true,
    onProgress: (progress) => onProgress?.(`${progress.message} ${Math.round(progress.progress)}%`),
  });
  onProgress?.('正在生成透明 PNG...');
  return blobAsDataUrl(output);
}
