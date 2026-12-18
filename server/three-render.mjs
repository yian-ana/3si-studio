import { createServer as createHttpServer } from 'node:http';
import { promises as dns } from 'node:dns';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DEFAULT_PROMPT_SELECTIONS, promptConfig } from './three-prompt-config.mjs';

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-2.5-flash-image';
const DEFAULT_GPT_IMAGE_MODEL = 'gpt-image-2';
const GPT_IMAGE_SIZES = {
  '16:9': '1536x864',
  '1:1': '1024x1024',
  '9:16': '864x1536',
};
const UNIFIED_IMAGE_SIZES = {
  '16:10': { '1K': '1024x640', '2K': '2048x1280' },
  '16:9': { '1K': '1024x576', '2K': '2048x1152' },
  '21:9': { '1K': '1024x439', '2K': '2048x878' },
  '2:1': { '1K': '1024x512', '2K': '2048x1024' },
  '5:3': { '1K': '1024x614', '2K': '2048x1229' },
  '5:4': { '1K': '1024x819', '2K': '2048x1638' },
  '3:2': { '1K': '1024x683', '2K': '2048x1365' },
  '4:3': { '1K': '1024x768', '2K': '2048x1536' },
  '1:1': { '1K': '1024x1024', '2K': '2048x2048' },
  '9:16': { '1K': '576x1024', '2K': '1152x2048' },
};
const SUPPORTED_MODELS = new Set(['gemini-2.5-flash-image', 'gemini-3-pro-image-preview', 'gemini-3.1-flash-image-preview']);
const SUPPORTED_IMAGE_SIZES = new Set(['1K', '2K']);
const PRO_NATIVE_ASPECT_RATIOS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
const MATERIAL_CATEGORY_LABELS = { hard: '硬装', soft: '软装', light_strip: '灯光' };
const MAX_MATERIAL_BINDINGS = 24;
const MAX_JSON_BYTES = 96 * 1024 * 1024;
const MAX_PROXY_BYTES = 18 * 1024 * 1024;
const STYLE_ANALYSIS_FIELDS = ['style_reference_prompt', 'atmosphere_prompt', 'light_shadow_ratio_prompt'];
const VISIBLE_GENERATION_MODE_KEYS = new Set(['normal_render', 'same_space_angles', 'same_style_spaces']);

function envValue(env, ...keys) {
  for (const key of keys) {
    if (env[key]) return env[key];
  }
  return '';
}

function noProxyMatches(hostname, noProxyValue) {
  if (!noProxyValue) return false;
  const host = hostname.toLowerCase();
  return noProxyValue.split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => (
      entry === '*'
      || entry === host
      || (entry.startsWith('.') && host.endsWith(entry))
      || (!entry.startsWith('.') && host.endsWith(`.${entry}`))
    ));
}

function proxyUrlForRequest(input, env = process.env) {
  const requestUrl = input instanceof URL ? input : new URL(String(input));
  const noProxy = envValue(env, 'NO_PROXY', 'no_proxy');
  if (noProxyMatches(requestUrl.hostname, noProxy)) return '';
  if (requestUrl.protocol === 'https:') {
    return envValue(env, 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy');
  }
  if (requestUrl.protocol === 'http:') {
    return envValue(env, 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy');
  }
  return '';
}

function createFetchWithProxy(env = process.env) {
  const agents = new Map();
  return (input, init = {}) => {
    const requestUrl = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url);
    const proxyUrl = proxyUrlForRequest(requestUrl, env);
    if (!proxyUrl) return fetch(input, init);
    const cacheKey = `${requestUrl.protocol}:${proxyUrl}`;
    let agent = agents.get(cacheKey);
    if (!agent) {
      agent = requestUrl.protocol === 'http:' ? new HttpProxyAgent(proxyUrl) : new HttpsProxyAgent(proxyUrl);
      agents.set(cacheKey, agent);
    }
    return fetch(input, { ...init, agent });
  };
}

function parseEnvFile(contents) {
  const values = {};
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const rawValue = trimmed.slice(separator + 1).trim();
    values[key] = rawValue.replace(/^(['"])(.*)\1$/, '$2');
  }
  return values;
}

async function readJsonFile(filePath, fallback = {}) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function loadEnv(rootDir) {
  try {
    return parseEnvFile(await fs.readFile(path.join(rootDir, '.env'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function assertHttpUrl(value, fieldName) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${fieldName} 不是有效的网址。`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`${fieldName} 只允许使用 http 或 https。`);
  }
  return trimTrailingSlash(url.toString());
}

function publicServiceStatus(service, overrides = {}) {
  return {
    protocol: service.protocol,
    protocolLabel: service.protocol === 'gemini-native' || service.protocol === 'gemini' ? 'Gemini 原生' : '兼容接口',
    baseUrl: service.baseUrl,
    model: service.model,
    keyConfigured: Boolean(service.apiKey),
    keySource: service.keySource,
    ...overrides,
  };
}

function getStatus(settings) {
  const renderer = publicServiceStatus(settings.services.gemini, {
    protocol: 'gemini',
    protocolLabel: 'Gemini 原生',
    supportedModels: [...SUPPORTED_MODELS],
  });
  const gpt = publicServiceStatus(settings.services.gpt);
  return {
    imageApi: renderer,
    services: {
      gemini: renderer,
      gpt,
      renderer,
      chat: gpt,
    },
  };
}

function promptPresetCatalog() {
  const options = (entries) => Object.entries(entries).map(([key, value]) => ({ key, label: value.label }));
  return {
    generationModes: options(Object.fromEntries(
      Object.entries(promptConfig.generationModes).filter(([key]) => VISIBLE_GENERATION_MODE_KEYS.has(key)),
    )),
    spaces: options(promptConfig.spaces),
    styles: options(promptConfig.styles),
    lighting: options(promptConfig.lighting),
    weatherTime: options(promptConfig.weatherTime),
    exteriorViews: options(promptConfig.exteriorViews),
    artificialLights: options(promptConfig.artificialLights),
    cameraQualities: options(promptConfig.cameraQualities),
    suffixPolicies: options(promptConfig.suffixPolicies),
    hardMaterials: options(promptConfig.hardMaterials),
    hardFinishes: options(promptConfig.hardFinishes),
    hardTextures: options(promptConfig.hardTextures),
    defaults: DEFAULT_PROMPT_SELECTIONS,
  };
}

function legacyResolvePromptSelections(selections) {
  if (!selections || typeof selections !== 'object') throw new Error('提示词预设选择无效。');
  const space = promptConfig.spaces[selections.space];
  const style = promptConfig.styles[selections.style];
  const lighting = promptConfig.lighting[selections.lighting];
  if (!space) throw new Error('空间预设无效。');
  if (!style) throw new Error('风格预设无效。');
  if (!lighting) throw new Error('光影预设无效。');
  return { space, style, lighting };
}

function splitDataUrl(dataUrl, label = '参考图') {
  if (typeof dataUrl !== 'string') throw new Error(`缺少${label}。`);
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([a-zA-Z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new Error(`${label}格式无效。`);
  return { mimeType: match[1], base64: match[2].replace(/\s/g, '') };
}

function resolvePromptSelections(selections) {
  const input = selections && typeof selections === 'object' ? selections : {};
  const merged = {
    ...DEFAULT_PROMPT_SELECTIONS,
    ...input,
    suffixPolicies: Array.isArray(input.suffixPolicies) && input.suffixPolicies.length
      ? input.suffixPolicies
      : DEFAULT_PROMPT_SELECTIONS.suffixPolicies,
  };
  const aliases = promptConfig.aliases ?? {};
  const normalized = {
    ...merged,
    generationMode: aliases.generationModes?.[merged.generationMode] ?? merged.generationMode,
    space: aliases.spaces?.[merged.space] ?? merged.space,
    style: aliases.styles?.[merged.style] ?? merged.style,
    lighting: aliases.lighting?.[merged.lighting] ?? merged.lighting,
    exteriorView: aliases.exteriorViews?.[merged.exteriorView] ?? merged.exteriorView,
  };
  const generationMode = promptConfig.generationModes[normalized.generationMode];
  const space = promptConfig.spaces[normalized.space] ?? promptConfig.spaces[DEFAULT_PROMPT_SELECTIONS.space];
  const style = promptConfig.styles[normalized.style] ?? promptConfig.styles[DEFAULT_PROMPT_SELECTIONS.style];
  const lighting = promptConfig.lighting[normalized.lighting] ?? promptConfig.lighting[DEFAULT_PROMPT_SELECTIONS.lighting];
  const weatherTime = normalized.weatherTime ? promptConfig.weatherTime[normalized.weatherTime] : null;
  const exteriorView = normalized.exteriorView ? promptConfig.exteriorViews[normalized.exteriorView] : null;
  const artificialLight = normalized.artificialLight ? promptConfig.artificialLights[normalized.artificialLight] : null;
  const cameraQuality = normalized.cameraQuality ? promptConfig.cameraQualities[normalized.cameraQuality] : null;
  const suffixPolicies = merged.suffixPolicies
    .filter((key) => typeof key === 'string' && promptConfig.suffixPolicies[key])
    .map((key) => promptConfig.suffixPolicies[key]);
  if (!generationMode) throw new Error('生成模式预设无效。');
  if (normalized.generationMode === 'custom_prompt') {
    return {
      generationModeKey: normalized.generationMode,
      generationMode,
      space: null,
      style: null,
      lighting: null,
      weatherTime,
      exteriorView,
      artificialLight,
      cameraQuality,
      suffixPolicies: [],
      spaceStyleText: '',
    };
  }
  const spaceStyleText = promptConfig.spaceStylePrompts?.[space.label]?.[style.label]
    || `${style.label}${space.label}，${style.injectText}`;
  return { generationModeKey: normalized.generationMode, generationMode, space, style, lighting, weatherTime, exteriorView, artificialLight, cameraQuality, suffixPolicies, spaceStyleText };
}

function inlineImage(dataUrl, label) {
  const image = splitDataUrl(dataUrl, label);
  return { inline_data: { mime_type: image.mimeType, data: image.base64 } };
}

function imageResultFromProvider(data) {
  for (const candidate of data?.candidates ?? []) {
    for (const part of candidate?.content?.parts ?? []) {
      if (part.thought === true) continue;
      const inline = part.inlineData ?? part.inline_data;
      if (inline?.data) {
        return `data:${inline.mimeType ?? inline.mime_type ?? 'image/png'};base64,${inline.data}`;
      }
    }
  }
  if (typeof data?.image === 'string') return data.image;
  if (typeof data?.url === 'string') return data.url;
  throw new Error('Gemini 没有返回可用的图片。');
}

function compatibleJsonResponse(response, serviceLabel) {
  return response.text().then((text) => {
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`${serviceLabel}返回了无法解析的内容（HTTP ${response.status}）。`);
    }
    if (!response.ok) {
      const message = data?.error?.message ?? data?.message ?? `HTTP ${response.status}`;
      throw new Error(`${serviceLabel}请求失败：${message}`);
    }
    return data;
  });
}

function gptImageResultFromProvider(data) {
  const item = Array.isArray(data?.data) ? data.data[0] : data;
  const url = item?.url ?? item?.image_url ?? item?.imageUrl;
  if (typeof url === 'string' && url) return url;
  const base64 = item?.b64_json ?? item?.base64 ?? item?.image_base64;
  if (typeof base64 === 'string' && base64.trim()) return `data:image/png;base64,${base64.replace(/\s/g, '')}`;
  if (typeof data?.image === 'string') return data.image;
  throw new Error('GPT 图像接口没有返回可用图片。');
}

function findImageInValue(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const dataUrl = value.match(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/i)?.[0];
    if (dataUrl) return dataUrl.replace(/\s/g, '');
    const markdownUrl = value.match(/!\[[^\]]*]\((https?:\/\/[^)\s]+)\)/i)?.[1];
    if (markdownUrl) return markdownUrl;
    const imageUrl = value.match(/https?:\/\/[^\s"'<>)]*?(?:\.(?:png|jpe?g|webp|gif)|\/image-preview|\/images?\/)[^\s"'<>)]*/i)?.[0];
    return imageUrl || '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const image = findImageInValue(item);
      if (image) return image;
    }
    return '';
  }
  if (typeof value === 'object') {
    const base64 = value.b64_json ?? value.base64 ?? value.image_base64;
    if (typeof base64 === 'string' && base64.trim()) return `data:image/png;base64,${base64.replace(/\s/g, '')}`;
    for (const key of ['image', 'url', 'image_url', 'imageUrl', 'content']) {
      const image = findImageInValue(value[key]);
      if (image) return image;
    }
    for (const item of Object.values(value)) {
      const image = findImageInValue(item);
      if (image) return image;
    }
  }
  return '';
}

function parseGeminiSseText(text) {
  const chunks = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const parsed = JSON.parse(data);
      const image = findImageInValue(parsed);
      if (image) return image;
      for (const choice of parsed?.choices ?? []) {
        const deltaContent = choice?.delta?.content ?? choice?.message?.content ?? '';
        if (typeof deltaContent === 'string') chunks.push(deltaContent);
      }
    } catch {
      chunks.push(data);
    }
  }
  return findImageInValue(chunks.join(''));
}

async function parseGeminiRelayImageResponse(response) {
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.error?.message ?? data?.message ?? (text || `HTTP ${response.status}`);
    throw new Error(`Gemini 兼容接口请求失败：${message}`);
  }
  const image = data ? findImageInValue(data) : parseGeminiSseText(text);
  if (image) return image;
  const sseImage = parseGeminiSseText(text);
  if (sseImage) return sseImage;
  throw new Error('Gemini 兼容接口没有返回可用图片。');
}

async function parseUpstreamResponse(response) {
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Gemini 返回了无法解析的内容（HTTP ${response.status}）。`);
  }
  if (!response.ok) {
    const message = data?.error?.message ?? data?.message ?? `HTTP ${response.status}`;
    throw new Error(`Gemini 请求失败：${message}`);
  }
  return data;
}

function legacyGenerationPrompt(body) {
  const structureGuides = Object.keys(body.structureImages ?? {});
  const materialBindings = body.materialBindings ?? [];
  const expertPrompts = resolvePromptSelections(body.promptSelections);
  const supplementalPrompt = String(body.prompt ?? '').trim();
  const hardMaterialCount = materialBindings.filter((binding) => binding.category === 'hard').length;
  const softMaterialCount = materialBindings.filter((binding) => binding.category === 'soft').length;
  const lightStripMaterialCount = materialBindings.filter((binding) => binding.category === 'light_strip').length;
  const materialSummary = [
    hardMaterialCount ? `${hardMaterialCount} 组硬装` : '',
    softMaterialCount ? `${softMaterialCount} 组软装` : '',
    lightStripMaterialCount ? `${lightStripMaterialCount} 组灯光` : '',
  ].filter(Boolean).join('、');
  if (expertPrompts.generationModeKey === 'custom_prompt') {
    if (!supplementalPrompt) throw new Error('自定义提示词不能为空。');
    return [
      '你是一名享誉国际的建筑与室内空间摄影师，擅长以真实光学镜头语言呈现高级写实空间摄影作品。',
      '基于当前提交的 3D 构图参考图及附带的结构参考图组，严格锁定当前空间结构、透视关系、镜头方向、画面构图和主要体块关系，在此基础上生成具备真实物理材质质感、细腻自然光影与真实光学镜头层次的实景空间摄影照片。',
      '不得改变目标空间的基础结构、主要布局、整体比例关系、主要体块位置和透视方向。',
      `用户自定义提示词：${supplementalPrompt}`,
      structureGuides.length
        ? `后续附带 ${structureGuides.join('、')} 结构参考图。它们只用于辅助理解空间结构，禁止将结构图颜色或线条画进最终图像。`
        : '',
    body.styleReference
      ? `附带 1 张空间风格参考图。仅在不冲突用户自定义提示词和 3D 结构约束的前提下参考整体设计语言、空间气质、色彩倾向、自然光影、光影比和画面完成度，参考强度为 ${body.styleReference.weight.toFixed(2)}；不要复制参考图中的户型结构、构图、具体家具布局或装饰物。材质由后续 Mask 模块单独控制，不从风格参考图提取材质。`
      : '',
      materialOverviewLine(materialBindings),
      `全局负面约束：${promptConfig.globalNegative}`,
    ].filter(Boolean).join('\n\n');
  }
  return [
    '你是一名享誉国际的建筑与室内空间摄影师，擅长以真实光学镜头语言呈现高级写实空间摄影作品。',
    '严格保持第一张当前 3D 构图参考图的相机透视、空间关系、主体尺寸和构图；该图用于锁定结构、体块、明暗、遮挡关系和用户标注，不代表最终材质控制。',
    '允许改善光照、材质质感和整体氛围，但不要改变墙体、家具和主要物体的位置。',
    `空间类型：${expertPrompts.space.prompt}。`,
    `整体风格：${expertPrompts.style.prompt}。`,
    `光影氛围：${expertPrompts.lighting.prompt}。`,
    `质量要求：${promptConfig.globalNegative}。`,
    supplementalPrompt ? `用户补充要求：${supplementalPrompt}` : '',
    structureGuides.length
      ? `后续附带 ${structureGuides.join('、')} 结构参考图。它们只用于辅助理解空间结构，禁止将结构图颜色或线条画进最终图像。`
      : '',
    body.styleReference
      ? `附带 1 张空间风格参考图。只迁移它的整体设计语言、空间气质、色彩倾向、自然光影、光影比和画面完成度，参考强度为 ${body.styleReference.weight.toFixed(2)}。严格保持第一张当前 3D 构图参考图的构图和结构，不要复制空间风格参考图中的具体构图、户型结构或家具布局。材质由后续 Mask 模块单独控制，不从风格参考图提取材质。`
      : '',
    materialOverviewLine(materialBindings),
  ].filter(Boolean).join('\n\n');
}

function renderReferenceLabel(mode) {
  return mode === 'same_space_angles' ? '同空间效果参考图' : '空间风格参考图';
}

function renderReferenceInstruction(reference, mode) {
  if (!reference) return '';
  const label = renderReferenceLabel(mode);
  const weight = reference.weight.toFixed(2);
  if (mode === 'same_space_angles') {
    return `附带 1 张${label}（上一机位），参考强度为 ${weight}。同一面墙、地面、柜体、家具和灯光应延续上一张图的材质、颜色、纹理方向及光泽；自然光保持同一时段，灯具开关、光色和亮暗关系保持一致。以当前 3D 图确定新机位和物件位置，按新视角呈现阴影、高光与反射。上一机位看不到的区域按当前模型和相邻材质延续。局部材质绑定在各自的 Mask 白色范围内优先于这张参考图。`;
  }
  return `附带 1 张${label}。只参考整体风格、空间氛围、色彩倾向和光影比（明暗反差、阴影软硬、亮暗层次），参考强度为 ${weight}。采光方向、光源位置、相机和构图以当前 3D 场景和用户说明为准。不要复制参考图中的户型结构、家具、布局或装饰物。材质由局部 Mask 单独控制，不从风格参考图提取材质。`;
}

function generationPrompt(body) {
  const supplementalPrompt = String(body.prompt ?? '').trim();
  if (body.promptMode === 'manual') return supplementalPrompt;
  const structureGuides = Object.keys(body.structureImages ?? {});
  const materialBindings = body.materialBindings ?? [];
  const expertPrompts = resolvePromptSelections(body.promptSelections);
  const hardMaterialCount = materialBindings.filter((binding) => binding.category === 'hard').length;
  const softMaterialCount = materialBindings.filter((binding) => binding.category === 'soft').length;
  const lightStripMaterialCount = materialBindings.filter((binding) => binding.category === 'light_strip').length;
  const materialSummary = [
    hardMaterialCount ? `${hardMaterialCount} 组硬装` : '',
    softMaterialCount ? `${softMaterialCount} 组软装` : '',
    lightStripMaterialCount ? `${lightStripMaterialCount} 组灯光` : '',
  ].filter(Boolean).join('、');
  return [
    '你是一名享誉国际的建筑与室内空间摄影师，擅长以真实光学镜头语言呈现高级写实空间摄影作品。',
    '基于当前提交的 3D 构图参考图及附带的结构参考图组，严格锁定当前空间结构、透视关系、镜头方向、画面构图和主要体块关系，在此基础上生成具备真实物理材质质感、细腻自然光影与真实光学镜头层次的实景空间摄影照片。',
    '不得改变目标空间的基础结构、主要布局、整体比例关系、主要体块位置和透视方向。',
    '当前 3D 构图图如果带有用户的画笔红线、文字标签、虚线引线、箭头或圈注，请严格按标注意图执行局部要求，并在最终摄影成图中彻底消除所有标注痕迹。',
    `生成模式：${hasPinBindings(materialBindings)
      ? expertPrompts.generationMode.injectText.replace('以局部 Mask 模块精准控制材质', '以构图参考图中的编号箭头与深度图远近方位精准控制局部材质')
      : expertPrompts.generationMode.injectText}`,
    supplementalPrompt ? `用户渲染提示词：${supplementalPrompt}` : '',
    structureGuides.length
      ? `后续附带 ${structureGuides.join('、')} 结构参考图。它们只用于辅助理解空间结构，禁止将结构图颜色或线条画进最终图像。`
      : '',
    renderReferenceInstruction(body.styleReference, expertPrompts.generationModeKey),
    materialOverviewLine(materialBindings),
    `全局负面约束：${expertPrompts.generationModeKey === 'same_space_angles' ? promptConfig.sameSpaceNegative : promptConfig.globalNegative}`,
  ].filter(Boolean).join('\n\n');
}

function hardMaterialSelectionPrompt(binding) {
  if (binding.category !== 'hard') return '';
  const material = typeof binding.materialKey === 'string'
    ? promptConfig.hardMaterials[binding.materialKey]
    : null;
  const finish = typeof binding.finishKey === 'string'
    ? promptConfig.hardFinishes[binding.finishKey]
    : null;
  const texture = typeof binding.textureKey === 'string'
    ? promptConfig.hardTextures[binding.textureKey]
    : null;
  const traits = [
    material?.label || '',
    finish?.label ? `${finish.label}表面` : '',
    texture?.label || '',
  ].filter(Boolean).join('、');
  return traits
    ? `${traits}，按参考图表现材质质感、纹理方向与色彩关系。`
    : '按参考图表现材质质感、纹理方向与色彩关系。';
}

function circledNumber(n) {
  const map = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫'];
  return map[(Number(n) || 1) - 1] || `#${n}`;
}

function hasPinBindings(bindings) {
  return Array.isArray(bindings) && bindings.some((b) => Number.isInteger(b?.pinNumber) && b.pinNumber > 0);
}

function materialOverviewLine(materialBindings) {
  if (!materialBindings.length) return '';
  if (hasPinBindings(materialBindings)) {
    const pins = materialBindings
      .map((b, i) => {
        const obj = typeof b.objectName === 'string' && b.objectName.trim() ? b.objectName.trim() : '';
        const anchor = b.spatialAnchor ? `(${b.spatialAnchor})` : '';
        return `${circledNumber(b.pinNumber || i + 1)}${obj}${anchor}`;
      })
      .join('、');
    return `构图参考图中已用虚线引线标出局部材质编号：${pins}。请结合深度图的远近层次与画面左右方位，将各编号箭头指向的整块表面精准替换为对应编号的材质参考图，严禁误改其他方位或不同景深的物体，并在最终照片中彻底消除所有编号、虚线与小三角痕迹。`;
  }
  return `附带 ${materialBindings.length} 组局部材质参考图与黑白 Mask：每组材质仅应用于紧随其后的 Mask 白色区域，黑色区域禁止修改。`;
}

const MIRROR_TONE_PROMPTS = {
  silver: '高清银镜（高反射率无偏色平面镜）',
  grey: '灰镜（微暗中性灰调建筑装饰平面镜）',
  bronze: '茶镜（暖棕茶色调建筑装饰平面镜）',
  antique: '微做旧镜（柔和复古微氧化质感平面镜）',
};

function formatSingleMaterialPrompt(binding, index) {
  const categoryLabel = MATERIAL_CATEGORY_LABELS[binding.category];
  const label = String(binding.label || `${categoryLabel} ${index + 1}`);
  const instruction = materialBindingInstruction(binding);
  if (binding.mirrorTone && MIRROR_TONE_PROMPTS[binding.mirrorTone]) {
    const toneDesc = MIRROR_TONE_PROMPTS[binding.mirrorTone];
    return `${label}（真实物理平面镜 · ${toneDesc}，强度 ${binding.weight.toFixed(2)}）：3D 构图参考图镜面内已渲染真实透视倒影，请严格保留镜中空间结构、物体比例与光学反射透视，将其升级为清晰通透的真实镜面光学反射与精致边框倒角，禁止画成挂画、窗户或实墙。${instruction ? ` 补充要求：${instruction}` : ''}`;
  }
  if (Number.isInteger(binding.pinNumber) && binding.pinNumber > 0) {
    const pin = circledNumber(binding.pinNumber);
    const obj = typeof binding.objectName === 'string' && binding.objectName.trim() ? binding.objectName.trim() : '';
    const detail = [obj, binding.spatialAnchor ? `位于${binding.spatialAnchor}` : ''].filter(Boolean).join('，');
    const loc = detail ? `（${detail}）` : '';
    return `编号 ${pin}${loc} · ${categoryLabel}（参考强度 ${binding.weight.toFixed(2)}）${instruction ? `：${instruction}` : ''} 请将该编号箭头指向的整块区域替换为紧随其后的材质参考图。`;
  }
  return `${label} 材质参考图（参考强度 ${binding.weight.toFixed(2)}）${instruction ? `：${instruction}` : '。'}`;
}

function materialBindingInstruction(binding) {
  return [
    hardMaterialSelectionPrompt(binding),
    String(binding.instruction ?? '').trim(),
  ].filter(Boolean).join(' ');
}

function buildGeminiParts(body, includeImages = true) {
  const parts = [
    {
      text: [
        generationPrompt(body),
        `目标画幅比例：${body.aspectRatio || '16:9'}。`,
      ].filter(Boolean).join('\n\n'),
    },
  ];
  const addImage = (image, label) => {
    if (includeImages) parts.push(inlineImage(image, label));
  };
  if (body.promptMode === 'manual') {
    if (body.styleReference) {
      parts.push({ text: '以下为用户添加的参考图。' });
      addImage(body.styleReference.image, '用户添加的参考图');
    }
    return parts;
  }
  parts.push({ text: '图片 1：当前 3D 构图参考图，用于锁定最终构图、透视、体块、空间关系、遮挡关系和用户标注。' });
  addImage(body.referenceImage, '当前 3D 构图参考图');

  const structureLabels = {
    depth: '深度图',
    normal: '法线图',
    lineart: '线稿图',
  };
  for (const [key, image] of Object.entries(body.structureImages ?? {})) {
    if (!structureLabels[key]) throw new Error(`不支持的结构图类型：${key}`);
    parts.push({ text: `${structureLabels[key]}：仅作为结构约束。` });
    addImage(image, structureLabels[key]);
  }

  if (body.styleReference) {
    const label = renderReferenceLabel(body.promptSelections?.generationMode);
    parts.push({ text: `以下为${label}。` });
    addImage(body.styleReference.image, label);
  }

  for (const [index, binding] of (body.materialBindings ?? []).entries()) {
    const categoryLabel = MATERIAL_CATEGORY_LABELS[binding.category];
    const label = String(binding.label || `${categoryLabel} ${index + 1}`);
    const isPin = Number.isInteger(binding.pinNumber) && binding.pinNumber > 0;
    parts.push({ text: formatSingleMaterialPrompt(binding, index) });
    addImage(binding.referenceImage, `${label}材质参考图`);
    if (!isPin && binding.maskImage) {
      parts.push({ text: `${label} 黑白 Mask：仅允许在白色区域应用上一张材质图，黑色区域保持不变。` });
      addImage(binding.maskImage, `${label} Mask`);
    }
  }
  return parts;
}

function validateCommonGenerationBody(body) {
  if (body.styleReferences) throw new Error('空间风格参考图已改为单张，请重新上传。');
  if (body.styleReference) {
    if (body.styleReference.mode !== 'style') throw new Error('空间风格参考图模式无效。');
    splitDataUrl(body.styleReference.image, '空间风格参考图');
    if (!Number.isFinite(body.styleReference.weight)) throw new Error('风格参考强度无效。');
  }
  if (body.promptMode === 'manual') {
    if (!String(body.prompt ?? '').trim()) {
      throw Object.assign(new Error('手动模式下，请先填写渲染提示词。'), { status: 400, statusCode: 400 });
    }
    return;
  }
  resolvePromptSelections(body.promptSelections);
  splitDataUrl(body.referenceImage, '3D 视口截图');
  for (const [key, image] of Object.entries(body.structureImages ?? {})) {
    splitDataUrl(image, `${key}结构图`);
  }
  if (!Array.isArray(body.materialBindings ?? [])) throw new Error('材质绑定列表格式无效。');
  if ((body.materialBindings ?? []).length > MAX_MATERIAL_BINDINGS) throw new Error(`单次最多发送 ${MAX_MATERIAL_BINDINGS} 个材质组。`);
  for (const binding of body.materialBindings ?? []) {
    if (!MATERIAL_CATEGORY_LABELS[binding.category]) throw new Error('材质分类无效。');
    if (typeof binding.instruction !== 'string') throw new Error('材质说明格式无效。');
    if (binding.instruction.trim().length > 200) throw new Error('材质说明最多 200 个字符。');
    if (binding.materialKey != null && typeof binding.materialKey !== 'string') throw new Error('硬装材质类型格式无效。');
    if (binding.finishKey != null && typeof binding.finishKey !== 'string') throw new Error('硬装表面光泽格式无效。');
    if (binding.textureKey != null && typeof binding.textureKey !== 'string') throw new Error('硬装纹理控制格式无效。');
    if (binding.mirrorTone != null && !MIRROR_TONE_PROMPTS[binding.mirrorTone]) throw new Error('镜面类型格式无效。');
    splitDataUrl(binding.referenceImage, '材质参考图');
    const isPin = Number.isInteger(binding.pinNumber) && binding.pinNumber > 0;
    if (!isPin) {
      splitDataUrl(binding.maskImage, '材质 Mask');
    } else if (binding.maskImage) {
      splitDataUrl(binding.maskImage, '材质 Mask');
    }
    if (!Number.isFinite(binding.weight)) throw new Error('材质参考强度无效。');
  }
}

function validateGeminiGenerationBody(body) {
  if (!SUPPORTED_MODELS.has(body.model ?? DEFAULT_MODEL)) throw new Error('不支持的 Gemini 图像模型。');
  resolveImageSize(body);
  validateCommonGenerationBody(body);
}

function resolveImageSize(body) {
  const model = body.model ?? DEFAULT_MODEL;
  const imageSize = body.imageSize ?? (model === 'gemini-3-pro-image-preview' ? '2K' : '1K');
  if (!SUPPORTED_IMAGE_SIZES.has(imageSize)) throw new Error('不支持的 Gemini 输出分辨率。');
  if (model === 'gemini-2.5-flash-image' && imageSize !== '1K') throw new Error('Nano Banana Flash 仅支持 1K 输出。');
  return imageSize;
}

async function generateWithGemini(settings, body, fetchImpl) {
  validateGeminiGenerationBody(body);
  const model = body.model ?? DEFAULT_MODEL;
  const imageSize = resolveImageSize(body);
  const endpoint = `${settings.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': settings.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: buildGeminiParts(body) }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          imageConfig: {
            ...(body.aspectRatio ? { aspectRatio: body.aspectRatio } : {}),
            imageSize,
          },
        },
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 Gemini 图像 API，请检查代理、Base URL、网络或 Gemini 服务状态。${error instanceof Error ? ` (${error.message})` : ''}`);
  }
  return imageResultFromProvider(await parseUpstreamResponse(response));
}

export async function generateWithOfficialGoogle(service, parts, aspectRatio, imageSize, fetchImpl, signal) {
  if (!PRO_NATIVE_ASPECT_RATIOS.has(aspectRatio)) {
    throw Object.assign(new Error('Google 官方 Gemini 不支持当前画幅，请选择相机预设画幅。'), { status: 400 });
  }
  if (parts.filter(part => part.inlineData || part.inline_data).length > 14) {
    throw Object.assign(new Error('Google 官方 Gemini 每次最多接收 14 张图，请减少控制图或局部材质组。'), { status: 400 });
  }
  const response = await fetchImpl(`${DEFAULT_BASE_URL}/models/${encodeURIComponent(service.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': service.apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio, imageSize } },
    }),
    signal,
  });
  return imageResultFromProvider(await parseUpstreamResponse(response));
}

export function renderWithOfficialGoogle(service, body, fetchImpl, signal) {
  validateCommonGenerationBody(body);
  return generateWithOfficialGoogle(service, buildGeminiParts(body), body.aspectRatio, body.imageSize, fetchImpl, signal);
}

function gptReferenceImages(body) {
  if (body.promptMode === 'manual') return body.styleReference?.image ? [body.styleReference.image] : [];
  const images = [body.referenceImage];
  for (const image of Object.values(body.structureImages ?? {})) images.push(image);
  if (body.styleReference?.image) images.push(body.styleReference.image);
  for (const binding of body.materialBindings ?? []) {
    images.push(binding.referenceImage);
    const isPin = Number.isInteger(binding.pinNumber) && binding.pinNumber > 0;
    if (!isPin && binding.maskImage) images.push(binding.maskImage);
  }
  return images;
}

function gptMaterialInstructionPrompt(body) {
  return (body.materialBindings ?? [])
    .map((binding, index) => {
      const isPin = Number.isInteger(binding.pinNumber) && binding.pinNumber > 0;
      const line = formatSingleMaterialPrompt(binding, index);
      return isPin ? line : `${line} 仅应用于紧随其后的黑白 Mask 白色区域，黑色区域禁止修改。`;
    })
    .join('\n');
}

function imageUrlContent(dataUrl, label) {
  splitDataUrl(dataUrl, label);
  return { type: 'image_url', image_url: { url: dataUrl } };
}

function styleAnalysisInstruction() {
  return [
    '你是室内效果图的风格分析助手。只分析这张图片中可以延续到另一机位或另一个空间的观感。',
    '用中文短句分别说明三项：整体风格、氛围和光影比。风格描述设计与视觉表达，氛围描述情绪及整体色彩倾向，光影比描述明暗反差、阴影软硬和亮部暗部的过渡。',
    '光影比用可观察的相对强弱描述，无法可靠判断的精确比例不要猜测。不要分析材质、家具、布局、构图、相机和摄影参数，也不要推断窗户位置、入光方向、光束落点或具体灯具方案。',
    '只返回下面结构的 JSON，不要添加其他字段。每项填写一句可直接用于出图的短句。',
    JSON.stringify({ insertable_prompt_block: Object.fromEntries(STYLE_ANALYSIS_FIELDS.map(field => [field, ""])) }),
  ].join('\n');
}

function chatTextFromResponse(data) {
  const content = data?.choices?.[0]?.message?.content
    ?? data?.choices?.[0]?.delta?.content
    ?? data?.message?.content
    ?? data?.text
    ?? data?.output_text;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((item) => (
      typeof item === 'string'
        ? item
        : item?.text ?? item?.content ?? ''
    )).join('');
  }
  if (Array.isArray(data?.output)) {
    return data.output
      .flatMap((item) => item?.content ?? [])
      .map((item) => item?.text ?? '')
      .join('');
  }
  return '';
}

function parseJsonObjectFromText(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI 未返回可解析的 JSON。');
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error('AI 返回的 JSON 格式无效，请重新分析。');
  }
}

function normalizeStyleAnalysis(analysis) {
  const source = analysis?.insertable_prompt_block;
  const fields = STYLE_ANALYSIS_FIELDS.map(field => [field, typeof source?.[field] === "string" ? source[field].trim() : ""]);
  if (fields.some(([, value]) => !value || value.length > 240)) throw new Error('AI 返回的风格、氛围或光影比不完整，请重新分析。');
  return {
    template_type: '3d_style_reference_analysis',
    version: 'v4_style_only',
    insertable_prompt_block: Object.fromEntries(fields),
  };
}

export async function analyzeThreeStyleReferencePrompt(service, body, fetchImpl = fetch) {
  if (!body.styleReference?.image) throw new Error('请先上传空间风格参考图。');
  if (body.styleReference.mode !== 'style') throw new Error('空间风格参考图模式无效。');
  if (!service.apiKey) throw new Error('请先在管理后台配置 3D AI 项目的文本 API Key。');
  if (!service.baseUrl) throw new Error('请先在管理后台配置 3D AI 项目的文本 Base URL。');
  const content = [
    { type: 'text', text: styleAnalysisInstruction() },
    imageUrlContent(body.styleReference.image, '空间风格参考图'),
  ];

  let response;
  try {
    response = await fetchImpl(`${service.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: /^Bearer\s+/i.test(service.apiKey) ? service.apiKey : `Bearer ${service.apiKey}`,
      },
      body: JSON.stringify({
        model: service.model,
        stream: false,
        temperature: 0.2,
        max_tokens: 4096,
        messages: [{ role: 'user', content }],
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 3D 风格分析文本 API。${error instanceof Error ? ` (${error.message})` : ''}`);
  }
  const data = await compatibleJsonResponse(response, '3D 风格分析文本 API');
  return normalizeStyleAnalysis(parseJsonObjectFromText(chatTextFromResponse(data)));
}

export async function autoAnnotateLiveViewport(service, body, fetchImpl = fetch) {
  if (!body?.image) throw new Error('请先同步实时视口画面后再执行 AI 自动标点。');
  if (!service?.apiKey) throw new Error('请先在设置中配置视觉对话 API Key。');
  if (!service?.baseUrl) throw new Error('请先在设置中配置视觉对话 Base URL。');

  const promptText = [
    '你是一名资深建筑与室内设计视觉标注专家。请分析这张 3D 视口画面，找出其中最核心、最适合指定材质的 4 到 8 个主要表面或家具（优先大面积主体，避开天空、空白背景和极小杂物）。',
    '请严格只输出合法的 JSON 对象，不要包含任何 Markdown 代码块或多余解释，格式如下：',
    '{"pins":[{"objectName":"电视背景墙","category":"hard","x":0.52,"y":0.38}]}',
    '字段要求：',
    '- objectName：2~6 个中文字的简明名称（如：外立面墙体、玻璃幕墙、广场铺装、主墙面、地面、吊顶、主沙发、地毯、窗帘、餐桌）。',
    '- category：硬装/建筑结构/墙地面/立面/铺装填 "hard"，软装/家具/布艺/陈设填 "soft"。',
    '- x：目标可见区域视觉中心的归一化横坐标（0.05 到 0.95，左 0 右 1）。',
    '- y：目标可见区域视觉中心的归一化纵坐标（0.05 到 0.95，上 0 下 1）。',
    '确保每个点位精准落在对应物体内部中心，且彼此保持合理间距。',
  ].join('\n');

  const content = [
    { type: 'text', text: promptText },
    imageUrlContent(body.image, '实时视口画面'),
  ];

  let response;
  try {
    response = await fetchImpl(`${service.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: /^Bearer\s+/i.test(service.apiKey) ? service.apiKey : `Bearer ${service.apiKey}`,
      },
      body: JSON.stringify({
        model: service.model,
        stream: false,
        temperature: 0.15,
        max_tokens: 1500,
        messages: [{ role: 'user', content }],
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 AI 视觉标点服务。${error instanceof Error ? ` (${error.message})` : ''}`);
  }

  const data = await compatibleJsonResponse(response, 'AI 视觉标点服务');
  const parsed = parseJsonObjectFromText(chatTextFromResponse(data));
  const rawPins = Array.isArray(parsed?.pins) ? parsed.pins : [];
  const pins = [];
  for (const item of rawPins) {
    if (!item || typeof item !== 'object') continue;
    const objectName = String(item.objectName ?? item.name ?? item.label ?? '').trim().slice(0, 16);
    if (!objectName) continue;
    const x = Number(item.x);
    const y = Number(item.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const nx = Math.min(0.96, Math.max(0.04, x > 1 ? x / 1000 : x));
    const ny = Math.min(0.96, Math.max(0.04, y > 1 ? y / 1000 : y));
    if (pins.some((p) => Math.hypot(p.x - nx, p.y - ny) < 0.045)) continue;
    const category = item.category === 'soft' ? 'soft' : 'hard';
    pins.push({ objectName, category, x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) });
    if (pins.length >= 8) break;
  }
  if (!pins.length) throw new Error('AI 未能在当前画面中识别出有效标点，请调整镜头或手动点击打标。');
  return pins;
}

function buildGeminiRelayImageInputs(body) {
  const structureLabels = {
    depth: '深度图',
    normal: '法线图',
    lineart: '线稿图',
    colorBlocks: '材质色块图',
  };
  const images = [{ label: '当前 3D 构图参考图', image: body.referenceImage }];
  for (const [key, image] of Object.entries(body.structureImages ?? {})) {
    if (!structureLabels[key]) throw new Error(`不支持的结构图类型：${key}`);
    images.push({ label: structureLabels[key], image });
  }
  if (body.styleReference?.image) images.push({ label: '空间风格参考图', image: body.styleReference.image });
  for (const [index, binding] of (body.materialBindings ?? []).entries()) {
    const categoryLabel = MATERIAL_CATEGORY_LABELS[binding.category];
    const label = String(binding.label || `${categoryLabel} ${index + 1}`);
    const isPin = Number.isInteger(binding.pinNumber) && binding.pinNumber > 0;
    images.push({ label: `${label}材质参考图`, image: binding.referenceImage });
    if (!isPin && binding.maskImage) images.push({ label: `${label} Mask`, image: binding.maskImage });
  }
  return images;
}

async function generateWithGeminiRelay(service, body, fetchImpl) {
  const model = body.model || service.model || DEFAULT_MODEL;
  const requestBody = { ...body, model };
  if (service.allowConfiguredModels) validateCommonGenerationBody(requestBody);
  else validateGeminiGenerationBody(requestBody);
  if (!service.apiKey) throw new Error('请先配置图像服务的 API Key。');
  if (!service.baseUrl) throw new Error('请先配置图像服务的 API Base URL。');
  const imageSize = resolveImageSize(requestBody);
  const baseUrl = service.baseUrl.replace(/\/+$/, '').replace(/\/v1(?:beta)?$/i, '');
  const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const aspectRatio = PRO_NATIVE_ASPECT_RATIOS.has(requestBody.aspectRatio) ? requestBody.aspectRatio : null;

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: /^Bearer\s+/i.test(service.apiKey) ? service.apiKey : `Bearer ${service.apiKey}`,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: buildGeminiParts(requestBody) }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          imageConfig: {
            ...(aspectRatio ? { aspectRatio } : {}),
            imageSize,
          },
        },
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 Gemini 兼容接口，请检查服务地址、网络或服务状态。${error instanceof Error ? ` (${error.message})` : ''}`);
  }
  return imageResultFromProvider(await parseUpstreamResponse(response));
}

export async function generateWithGpt(settings, body, fetchImpl) {
  validateCommonGenerationBody(body);
  const model = settings.model || DEFAULT_GPT_IMAGE_MODEL;
  const aspectRatio = String(body.aspectRatio ?? '16:9');
  if (!Object.hasOwn(GPT_IMAGE_SIZES, aspectRatio)) throw new Error('GPT 图像渲染仅支持 16:9、1:1、9:16 三种画幅比例。');
  const imageSize = GPT_IMAGE_SIZES[aspectRatio];
  if (!settings.apiKey) throw new Error('请先在 API 设置中填写 GPT 图像 API Key。');
  if (!settings.baseUrl) throw new Error('请先在 API 设置中填写 GPT 图像 Base URL。');
  const images = gptReferenceImages(body);
  let response;
  try {
    response = await fetchImpl(`${settings.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        model,
        prompt: providerGenerationPrompt(body),
        n: 1,
        ...(images.length ? { image: images } : {}),
        aspect_ratio: aspectRatio,
        size: imageSize,
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 GPT 图像 API，请检查代理、Base URL、网络或服务状态。${error instanceof Error ? ` (${error.message})` : ''}`);
  }
  return gptImageResultFromProvider(await compatibleJsonResponse(response, 'GPT image API'));
}

function isPrivateIp(address) {
  if (address === '::1' || address === '::' || address.startsWith('fe80:') || address.startsWith('fc') || address.startsWith('fd')) {
    return true;
  }
  if (!net.isIPv4(address)) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10
    || a === 127
    || a === 0
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168);
}

export async function assertPublicUrl(rawUrl, lookup = dns.lookup) {
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('资源地址必须是无凭据的 HTTP 或 HTTPS 地址。');
  if (parsed.hostname === 'localhost') throw new Error('图片代理禁止访问本机地址。');
  if (net.isIP(parsed.hostname)) {
    if (isPrivateIp(parsed.hostname)) throw new Error('图片代理禁止访问内网地址。');
    return parsed;
  }
  const addresses = await lookup(parsed.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateIp(address))) {
    throw new Error('图片代理禁止访问内网地址。');
  }
  return parsed;
}

export async function fetchProxyImage(rawUrl, fetchImpl = fetch, lookup) {
  let current = await assertPublicUrl(rawUrl, lookup);
  for (let redirects = 0; redirects < 4; redirects += 1) {
    const response = await fetchImpl(current, { redirect: 'manual' });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      current = await assertPublicUrl(new URL(response.headers.get('location'), current).toString(), lookup);
      continue;
    }
    if (!response.ok) throw new Error(`远程图片读取失败（HTTP ${response.status}）。`);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.startsWith('image/')) throw new Error('远程地址不是图片。');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_PROXY_BYTES) throw new Error('远程图片超过大小限制。');
    return { bytes, contentType };
  }
  throw new Error('远程图片跳转次数过多。');
}

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

async function readRequestJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_JSON_BYTES) throw new Error('请求内容超过大小限制。');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new Error('请求 JSON 格式无效。');
  }
}

function contentTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
  }[extension] ?? 'application/octet-stream';
}

export function getThreePromptPresetCatalog() {
  return promptPresetCatalog();
}

function providerGenerationPrompt(body) {
  const prompt = generationPrompt(body);
  return body.promptMode === 'manual' ? prompt : [prompt, gptMaterialInstructionPrompt(body)].filter(Boolean).join('\n\n');
}

export function prepareThreeImageInputs(body) {
  validateCommonGenerationBody(body);
  return { prompt: providerGenerationPrompt(body), references: gptReferenceImages(body) };
}

export function previewThreePrompt(body, service) {
  return {
    prompt: service && (isGeminiRelayService(service, body) || isGeminiNativeService(service))
      ? buildGeminiParts(body, false).map((part) => part.text).join('\n\n')
      : providerGenerationPrompt(body),
  };
}

function isGeminiNativeService(service) {
  return String(service?.baseUrl || '').toLowerCase().includes('generativelanguage.googleapis.com');
}

function isGeminiRelayService(service) {
  return service?.protocol === 'gemini-relay' || service?.protocol === 'gemini';
}

function compatibleAspectRatio(body) {
  const aspectRatio = String(body.aspectRatio ?? '16:9');
  if (Object.hasOwn(UNIFIED_IMAGE_SIZES, aspectRatio)) return aspectRatio;
  throw new Error('统一图像 API 的兼容模式不支持当前画幅比例。');
}

function compatibleImageSize(body, aspectRatio) {
  const imageSize = SUPPORTED_IMAGE_SIZES.has(body.imageSize) ? body.imageSize : '2K';
  return UNIFIED_IMAGE_SIZES[aspectRatio][imageSize] ?? UNIFIED_IMAGE_SIZES[aspectRatio]['2K'];
}

async function generateWithUnifiedCompatible(service, body, fetchImpl) {
  validateCommonGenerationBody(body);
  const images = gptReferenceImages(body);
  const aspectRatio = compatibleAspectRatio(body);
  const imageSize = compatibleImageSize(body, aspectRatio);
  if (!service.apiKey) throw new Error('请先在当前网页 API 设置中填写图像 API Key。');
  if (!service.baseUrl) throw new Error('请先在当前网页 API 设置中填写图像 Base URL。');
  let response;
  try {
    response = await fetchImpl(`${service.baseUrl.replace(/\/$/, '')}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${service.apiKey}`,
      },
      body: JSON.stringify({
        model: service.model || body.model || DEFAULT_GPT_IMAGE_MODEL,
        prompt: providerGenerationPrompt(body),
        n: 1,
        ...(images.length ? { image: images } : {}),
        aspect_ratio: aspectRatio,
        size: imageSize,
      }),
    });
  } catch (error) {
    throw new Error(`无法连接统一图像 API，请检查 Base URL、网络或服务状态。${error instanceof Error ? ` (${error.message})` : ''}`);
  }
  return gptImageResultFromProvider(await compatibleJsonResponse(response, 'Unified image API'));
}

export async function generateThreeImage(service, body, fetchImpl = fetch) {
  if (isGeminiRelayService(service, body)) {
    return generateWithGeminiRelay({
      ...service,
      protocol: 'gemini-relay',
      model: service.model || body.model || DEFAULT_MODEL,
    }, body, fetchImpl);
  }
  if (isGeminiNativeService(service)) {
    if (!service.apiKey) throw new Error('请先在当前网页 API 设置中填写图像 API Key。');
    return generateWithGemini({
      protocol: 'gemini',
      baseUrl: service.baseUrl.replace(/\/$/, '').replace(/\/v1$/i, '/v1beta'),
      apiKey: service.apiKey,
      model: service.model || DEFAULT_MODEL,
      keySource: 'current-server',
    }, body, fetchImpl);
  }
  return generateWithUnifiedCompatible(service, body, fetchImpl);
}

export function createAppServer(options = {}) {
  const rootDir = options.rootDir ?? path.resolve(import.meta.dirname, '..');
  const settingsPath = options.settingsPath ?? path.join(rootDir, '.local-3d-settings.json');
  const distDir = options.distDir ?? path.join(rootDir, 'dist');
  const fetchImpl = options.fetchImpl ?? createFetchWithProxy();
  const lookup = options.lookup ?? dns.lookup;

  async function loadSettings() {
    const [env, stored] = await Promise.all([loadEnv(rootDir), readJsonFile(settingsPath)]);
    const storedIsLegacyGemini = !stored.protocol || stored.protocol === 'gemini' || stored.provider === 'gemini';
    const storedServices = stored.services ?? {};
    const buildService = ({
      storedService = {},
      envBaseUrl = '',
      envApiKey = '',
      fallbackBaseUrl = '',
      fallbackApiKey = '',
      fallbackKeySource = '未配置',
      protocol,
      model = '',
    }) => {
      const apiKey = storedService.apiKey || envApiKey || fallbackApiKey || '';
      return {
        protocol: storedService.protocol || protocol,
        baseUrl: trimTrailingSlash(storedService.baseUrl || envBaseUrl || fallbackBaseUrl || ''),
        apiKey,
        model: storedService.model || model,
        keySource: storedService.apiKey
          ? '.local-3d-settings.json'
          : envApiKey
            ? '.env'
            : fallbackApiKey
              ? fallbackKeySource
              : '未配置',
      };
    };
    const renderer = buildService({
      storedService: storedServices.gemini ?? storedServices.renderer ?? (storedIsLegacyGemini ? { baseUrl: stored.baseUrl, apiKey: stored.apiKey } : {}),
      envBaseUrl: env.LOCAL_3D_RENDERER_BASE_URL || env.LOCAL_3D_IMAGE_BASE_URL,
      envApiKey: env.LOCAL_3D_RENDERER_API_KEY || env.LOCAL_3D_IMAGE_API_KEY,
      fallbackBaseUrl: DEFAULT_BASE_URL,
      protocol: 'gemini',
      model: DEFAULT_MODEL,
    });
    const legacyGptService = storedServices.gpt
      ?? storedServices.canvasImage
      ?? (storedServices.chat || storedServices.shared
        ? { ...storedServices.shared, ...storedServices.chat, model: undefined }
        : {});
    const fixedGptService = { ...legacyGptService, model: undefined };
    const legacyShared = storedServices.shared ?? {};
    const gpt = buildService({
      storedService: fixedGptService,
      envBaseUrl: env.LOCAL_GPT_BASE_URL || env.LOCAL_CANVAS_CHAT_BASE_URL || env.LOCAL_CANVAS_SHARED_BASE_URL,
      envApiKey: env.LOCAL_GPT_API_KEY || env.LOCAL_CANVAS_CHAT_API_KEY || env.LOCAL_CANVAS_SHARED_API_KEY,
      fallbackBaseUrl: storedServices.gpt || storedServices.chat ? legacyShared.baseUrl : '',
      fallbackApiKey: storedServices.gpt || storedServices.chat ? legacyShared.apiKey : '',
      fallbackKeySource: legacyShared.apiKey ? '.local-3d-settings.json' : '未配置',
      protocol: 'openai-compatible',
      model: DEFAULT_GPT_IMAGE_MODEL,
    });
    return { services: { gemini: renderer, gpt } };
  }

  async function saveSettings(body) {
    const [current, stored] = await Promise.all([loadSettings(), readJsonFile(settingsPath)]);
    const storedServices = stored.services ?? {};
    if (!body.services) {
      const gemini = current.services.gemini;
      const saved = {
        version: 2,
        services: {
          gemini: {
            protocol: 'gemini',
            baseUrl: assertHttpUrl(String(body.baseUrl ?? gemini.baseUrl), 'Gemini Base URL'),
            apiKey: String(body.apiKey ?? '').trim() || gemini.apiKey || '',
          },
        },
      };
      await fs.writeFile(settingsPath, `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
      return loadSettings();
    }
    const optionalUrl = (value, label) => {
      const trimmed = String(value ?? '').trim();
      return trimmed ? assertHttpUrl(trimmed, label) : '';
    };
    const services = body.services ?? {};
    const saved = {
      version: 2,
      services: {
        gemini: {
          protocol: 'gemini',
          baseUrl: assertHttpUrl(String((services.gemini ?? services.renderer)?.baseUrl ?? current.services.gemini.baseUrl), 'Gemini Base URL'),
          apiKey: String((services.gemini ?? services.renderer)?.apiKey ?? '').trim() || current.services.gemini.apiKey || '',
        },
        gpt: {
          protocol: 'openai-compatible',
          baseUrl: optionalUrl((services.gpt ?? services.chat)?.baseUrl, 'GPT Base URL'),
          apiKey: String((services.gpt ?? services.chat)?.apiKey ?? '').trim() || current.services.gpt.apiKey || '',
          model: DEFAULT_GPT_IMAGE_MODEL,
        },
      },
    };
    await fs.writeFile(settingsPath, `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
    return loadSettings();
  }

  async function generate(body) {
    const settings = await loadSettings();
    const provider = body.provider === 'gpt' ? 'gpt' : 'gemini';
    if (provider === 'gpt') return generateWithGpt(settings.services.gpt, body, fetchImpl);
    const renderer = settings.services.gemini;
    if (!renderer.apiKey) throw new Error('请先在 API 设置中填写 Gemini API Key。');
    return generateWithGemini(renderer, body, fetchImpl);
  }

  return createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (request.method === 'GET' && url.pathname === '/api/status') {
        return sendJson(response, 200, getStatus(await loadSettings()));
      }
      if (request.method === 'GET' && url.pathname === '/api/prompt-presets') {
        return sendJson(response, 200, promptPresetCatalog());
      }
      if (request.method === 'POST' && url.pathname === '/api/prompt-preview') {
        const body = await readRequestJson(request);
        return sendJson(response, 200, previewThreePrompt(body, body.provider === 'gpt' ? undefined : { protocol: 'gemini-relay' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/settings') {
        return sendJson(response, 200, getStatus(await saveSettings(await readRequestJson(request))));
      }
      if (request.method === 'POST' && url.pathname === '/api/images/generations') {
        const image = await generate(await readRequestJson(request));
        const result = image.startsWith('http://') || image.startsWith('https://')
          ? `/api/image-proxy?url=${encodeURIComponent(image)}`
          : image;
        return sendJson(response, 200, { image: result });
      }
      if (request.method === 'GET' && url.pathname === '/api/image-proxy') {
        const target = url.searchParams.get('url');
        if (!target) throw new Error('缺少远程图片地址。');
        const image = await fetchProxyImage(target, fetchImpl, lookup);
        response.writeHead(200, { 'Content-Type': image.contentType, 'Cache-Control': 'private, max-age=300' });
        return response.end(image.bytes);
      }
      if (request.method === 'GET') {
        const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
        const resolvedDistDir = path.resolve(distDir);
        const safePath = path.resolve(resolvedDistDir, relative);
        if (safePath !== resolvedDistDir && !safePath.startsWith(`${resolvedDistDir}${path.sep}`)) {
          throw new Error('无效的文件路径。');
        }
        try {
          const file = await fs.readFile(safePath);
          response.writeHead(200, { 'Content-Type': contentTypeFor(safePath) });
          return response.end(file);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          const index = await fs.readFile(path.join(distDir, 'index.html'));
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return response.end(index);
        }
      }
      sendJson(response, 404, { error: '接口不存在。' });
    } catch (error) {
      sendJson(response, 400, { error: error instanceof Error ? error.message : '请求失败。' });
    }
  });
}
