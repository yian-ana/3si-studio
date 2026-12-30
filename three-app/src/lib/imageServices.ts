import type { ImageServiceProfile, ModelCapabilities, ServiceModelChoice, ServicePurpose } from '../types';
import { isEnLocale, tGlobal, trGlobal } from './i18n';

export const purposeLabels: Record<ServicePurpose, string> = {
  render: '三维渲染',
  analysis: '参考图分析',
  generate: '画布文生图',
  edit: '画布图生图',
  video: '图生视频',
};

export const purposeLabelsEn: Record<ServicePurpose, string> = {
  render: '3D Render',
  analysis: 'Style Analysis',
  generate: 'Canvas Text-to-Image',
  edit: 'Canvas Image-to-Image',
  video: 'Image-to-Video',
};

export function getPurposeLabel(purpose: ServicePurpose): string {
  return isEnLocale() ? purposeLabelsEn[purpose] : purposeLabels[purpose];
}

export function formatImageTaskTime(elapsedMs: number | undefined) {
  return typeof elapsedMs === 'number' ? tGlobal(`${(elapsedMs / 1000).toFixed(1)} 秒`, `${(elapsedMs / 1000).toFixed(1)}s`) : '';
}

export function inferModelCapabilities(modelId: string, protocol = '', purpose: ServicePurpose = 'render'): ModelCapabilities {
  const name = String(modelId || '').trim().toLowerCase();
  const proto = String(protocol || '').trim().toLowerCase();
  if (purpose === 'video' || proto === 'seedance' || proto === 'magi' || /video|i2v|t2v|v2v|seedance|kling-v|hailuo|minimax-h3|topaz-upscale/i.test(name)) {
    if (name.includes('omni-1.2')) {
      return { kind: 'video', resolutions: ['720p', '1080p', '4k'], defaultResolution: '1080p', aspectRatios: ['16:9', '9:16', '1:1'], defaultAspectRatio: '16:9', durations: [3, 5, 8, 10, 15], defaultDuration: 5, supportsLastFrame: true };
    }
    if (name.includes('hailuo-h3')) {
      return { kind: 'video', resolutions: ['768p', '2k'], defaultResolution: '2k', aspectRatios: ['16:9', '9:16', '1:1'], defaultAspectRatio: '16:9', durations: [5, 8, 10, 15], defaultDuration: 5, supportsLastFrame: true };
    }
    if (name.includes('kling-v4')) {
      return { kind: 'video', resolutions: ['720p', '1080p'], defaultResolution: '1080p', aspectRatios: ['16:9', '9:16', '1:1'], defaultAspectRatio: '16:9', durations: [3, 5, 8, 10, 15, 20, 30], defaultDuration: 5, supportsLastFrame: true };
    }
    if (name.includes('seedance-2.5') || name.includes('seedance-2.0') || proto === 'seedance') {
      return { kind: 'video', resolutions: ['480p', '720p', '1080p'], defaultResolution: '1080p', aspectRatios: ['auto', '16:9', '9:16', '1:1', '21:9'], defaultAspectRatio: 'auto', durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: true };
    }
    if (name.includes('minimax-h3-ow')) {
      return { kind: 'video', resolutions: ['480p', '768p', '1080p'], defaultResolution: '1080p', aspectRatios: ['16:9', '9:16', '1:1'], defaultAspectRatio: '16:9', durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: true };
    }
    if (name.includes('topaz-upscale')) {
      return { kind: 'video', resolutions: ['1080p', '2k', '4k'], defaultResolution: '4k', aspectRatios: ['auto'], defaultAspectRatio: 'auto', durations: [5], defaultDuration: 5, supportsLastFrame: false, isUpscale: true };
    }
    if (proto === 'magi' || name.includes('magi-2')) {
      return { kind: 'video', resolutions: ['1080p'], defaultResolution: '1080p', aspectRatios: ['auto', '16:9', '21:9', '4:3', '1:1', '3:4', '9:16'], defaultAspectRatio: 'auto', durations: [5, 8, 10, 15, 20, 30], defaultDuration: 5, supportsLastFrame: true };
    }
    return { kind: 'video', resolutions: ['720p', '1080p'], defaultResolution: '1080p', aspectRatios: ['16:9', '9:16', '1:1'], defaultAspectRatio: '16:9', durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: false };
  }
  if (name.includes('vosr2') && name.includes('upscale')) {
    return { kind: 'image', resolutions: ['2K', '4K'], defaultResolution: '4K', aspectRatios: ['auto'], defaultAspectRatio: 'auto', maxReferences: 1, isUpscale: true };
  }
  if (name.includes('seedream-v5.5') || name.includes('seedream')) {
    return { kind: 'image', resolutions: ['1K', '2K'], defaultResolution: '2K', aspectRatios: ['16:9', '4:3', '3:2', '1:1', '3:4', '2:3', '9:16', '21:9'], defaultAspectRatio: '16:9', maxReferences: 10 };
  }
  if (name.includes('flux-3')) {
    return { kind: 'image', resolutions: ['1K', '2K', '4K'], defaultResolution: '2K', aspectRatios: ['16:9', '4:3', '3:2', '5:4', '1:1', '3:4', '2:3', '9:16', '21:9'], defaultAspectRatio: '16:9', maxReferences: 9 };
  }
  if (name.includes('nano-banana') || name.includes('gpt-image-2.6')) {
    return { kind: 'image', resolutions: ['1K', '2K', '4K'], defaultResolution: '2K', aspectRatios: ['16:9', '4:3', '3:2', '5:4', '1:1', '3:4', '2:3', '9:16', '21:9'], defaultAspectRatio: '16:9', maxReferences: 14 };
  }
  return {
    kind: 'image',
    resolutions: name === 'gemini-2.5-flash-image' ? ['1K'] : ['1K', '2K'],
    defaultResolution: name === 'gemini-2.5-flash-image' ? '1K' : '2K',
    aspectRatios: proto === 'gpt' ? ['16:9', '1:1', '9:16'] : ['16:9', '21:9', '5:4', '3:2', '4:3', '1:1', '9:16'],
    defaultAspectRatio: '16:9',
    maxReferences: 14,
  };
}

// Public model IDs from the legacy Cloud catalog. Never infer from translated names.
const legacyReferenceModels = new Set([
  'a6876622-92cb-4d11-9b16-b83a008f719a',
  'f2d24340-20e5-4a6b-99c2-56d931b9e293',
  '596e018b-705c-4de1-ba2c-ea6bf88e0931',
]);

function optionCapabilities(profile: ImageServiceProfile, model: string, purpose: ServicePurpose) {
  const caps = profile.modelCapabilities?.[model] ?? inferModelCapabilities(model, profile.protocol, purpose);
  if (purpose !== 'video' || profile.id !== '3si-cloud' || caps.quoteRequired ||
      caps.supportsReferenceVideo !== undefined || caps.videoEdit !== undefined || !legacyReferenceModels.has(model)) return caps;
  return { ...caps, supportsReferenceVideo: true };
}

export function modelOptions(profiles: ImageServiceProfile[], purpose: ServicePurpose) {
  return profiles.filter(profile => profile.configured && profile.purposes.includes(purpose))
    .flatMap(profile => profile.models.map(model => ({
      choice: { serviceId: profile.id, model },
      label: `${trGlobal(profile.name)} · ${trGlobal(profile.modelLabels?.[model] || model)}`,
      serviceName: trGlobal(profile.name),
      protocol: profile.protocol,
      capabilities: optionCapabilities(profile, model, purpose),
      pricing: profile.modelPricing?.[model] ?? null,
    })));
}

export function choiceKey(choice: ServiceModelChoice | null | undefined) {
  return choice ? JSON.stringify([choice.serviceId, choice.model]) : '';
}
