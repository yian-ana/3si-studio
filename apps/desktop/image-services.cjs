const { setTimeout: delay } = require('node:timers/promises');
const { generateGeminiRelayImage, parseUpstreamJson } = require('../../server/canvas-image-generation.js');
const { cameraImageRatios, supportsCanvasImageRatio } = require('../../public/image-metadata.js');

const purposes = ['render', 'generate', 'edit', 'analysis', 'video'];
const geminiModels = ['gemini-3-pro-image-preview', 'gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'];
const googleBaseUrl = 'https://generativelanguage.googleapis.com/v1beta';
const googleModels = ['gemini-3-pro-image', 'gemini-3.1-flash-image'];
const openAiBaseUrl = 'https://api.openai.com/v1';
const openAiModels = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2'];
const imageRatios = { '16:9': '1536x864', '1:1': '1024x1024', '9:16': '864x1536' };
const seedanceBaseUrl = 'https://ark.cn-beijing.volces.com/api/v3';
const seedanceModels = ['doubao-seedance-2-5-260628', 'doubao-seedance-2-5-flash-261115'];
const magiBaseUrl = 'https://api.sand.ai/compatible/ark/api/v3';
const magiModel = 'magi-2';

function serviceOptions(prefs) {
  const legacy = [
    { id: 'openai', name: 'OpenAI', protocol: 'openai', models: openAiModels, purposes: ['render', 'generate', 'edit'] },
    { id: 'google', name: 'Google Gemini', protocol: 'google', models: googleModels, purposes: ['render', 'generate', 'edit'] },
    { id: 'analysis', name: '风格参考分析', protocol: 'vision', models: [prefs.services?.analysis?.model || 'gpt-4o'], purposes: ['analysis'] },
    { id: 'seedance', name: '火山方舟 Seedance', protocol: 'seedance', models: seedanceModels, purposes: ['video'] },
    { id: 'magi', name: 'Sand.ai MAGI-2', protocol: 'magi', models: [magiModel], purposes: ['video'] },
  ].map(profile => ({ ...profile, configured: Boolean(prefs.services?.[profile.id]?.encryptedKey) }));
  const custom = Object.entries(prefs.imageServices ?? {}).map(([id, service]) => ({
    id, name: service.name, protocol: service.protocol, models: service.models, purposes: service.purposes,
    baseUrl: service.baseUrl, last4: service.last4, configured: Boolean(service.encryptedKey),
  }));
  return [...legacy, ...custom];
}

function validChoice(prefs, purpose, choice) {
  return serviceOptions(prefs).find(profile => profile.id === choice?.serviceId && profile.configured &&
    profile.purposes.includes(purpose) && profile.models.includes(choice.model));
}

function inlineImage(image) {
  const match = typeof image === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,([\w+/]+={0,2})$/.exec(image);
  if (!match || image.length > 36_000_000) throw Object.assign(new Error('参考图片格式无效或超过大小限制。'), { status: 400 });
  return { mimeType: match[1], data: match[2] };
}

async function generateOpenAiImage(service, { prompt, references, aspectRatio, quality }, fetchImpl, signal) {
  if (!cameraImageRatios.includes(aspectRatio)) {
    throw Object.assign(new Error('OpenAI 官方图像不支持当前画幅，请选择相机预设画幅。'), { status: 400 });
  }
  if (references.length > 16) {
    throw Object.assign(new Error('OpenAI 官方图像每次最多接收 16 张图，请减少控制图或局部材质组。'), { status: 400 });
  }
  const [width, height] = aspectRatio.split(':').map(Number);
  let common = width, remainder = height;
  while (remainder) [common, remainder] = [remainder, common % remainder];
  const units = [width / common, height / common];
  const target = quality === '2K' ? 2048 : width === height ? 1024 : 1536;
  const step = 16 * Math.round(target / (16 * Math.max(...units)));
  const size = units.map(value => value * step).join('x');
  const images = references.map(inlineImage);
  const fields = { model: service.model, prompt, size, quality: 'medium', output_format: 'png' };
  const headers = { Authorization: 'Bearer ' + service.apiKey };
  let body;
  if (images.length) {
    body = new FormData();
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    for (const [index, { mimeType, data }] of images.entries()) {
      body.append('image[]', new Blob([Buffer.from(data, 'base64')], { type: mimeType }), `reference-${index + 1}.${mimeType.split('/')[1]}`);
    }
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(fields);
  }
  const result = await parseUpstreamJson(await fetchImpl(`${openAiBaseUrl}/images/${images.length ? 'edits' : 'generations'}`, {
    method: 'POST', headers, body, signal,
  }), 'OpenAI 官方图像');
  const image = result.data?.[0]?.b64_json;
  if (typeof image !== 'string' || !image) throw new Error('OpenAI 未返回图片。');
  return 'data:image/png;base64,' + image;
}

async function generateCanvasImage(service, body, fetchImpl, signal) {
  const { operation, prompt, aspectRatio, referenceImage, referenceImages, quality } = body;
  const validRatio = cameraImageRatios.includes(aspectRatio);
  if (!['generate', 'edit'].includes(operation) || typeof prompt !== 'string' || !prompt.trim() || String(prompt || '').length > 12000 ||
    !validRatio) {
    throw Object.assign(new Error('请填写有效的提示词与画幅。'), { status: 400 });
  }
  if (!supportsCanvasImageRatio(service.protocol, aspectRatio)) {
    throw Object.assign(new Error(`当前服务不支持 ${aspectRatio} 画幅，请在「尺寸」中选择可用比例。`), { status: 400 });
  }
  const references = operation === 'edit' ? (referenceImages ?? [referenceImage]) : [];
  if (!Array.isArray(references) || references.length > 14 || (operation === 'edit' && !references.length)) {
    throw Object.assign(new Error('请连接 1 至 14 张参考图。'), { status: 400 });
  }
  if (service.protocol === 'openai') {
    return generateOpenAiImage(service, { prompt, references, aspectRatio, quality }, fetchImpl, signal);
  }
  if (service.protocol === 'google') {
    const { generateWithOfficialGoogle } = await import('../../server/three-render.mjs');
    const parts = [{ text: prompt }, ...references.map(image => ({ inlineData: inlineImage(image) }))];
    return generateWithOfficialGoogle(service, parts, aspectRatio, quality === '2K' ? '2K' : '1K', fetchImpl, signal);
  }
  references.forEach(inlineImage);
  let result;
  if (service.protocol === 'gemini') {
    result = await generateGeminiRelayImage(service, {
      model: service.model, prompt, aspect_ratio: aspectRatio, quality: quality === '2K' ? '2K' : '1K',
      image: references,
    }, inlineImage, fetchImpl);
  } else if (service.protocol === 'gpt') {
    const response = await fetchImpl(service.baseUrl.replace(/\/+$/, '') + '/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + service.apiKey },
      body: JSON.stringify({ model: service.model, prompt, n: 1, size: imageRatios[aspectRatio], aspect_ratio: aspectRatio,
        ...(references.length ? { image: references } : {}) }),
    });
    result = await parseUpstreamJson(response, 'GPT 兼容图像接口');
  } else {
    throw Object.assign(new Error('这个服务不支持画布生图。'), { status: 400 });
  }
  const first = result.data?.[0];
  if (first?.b64_json) {
    const mimeType = /^image\/(png|jpeg|webp)$/.test(first.mime_type ?? '') ? first.mime_type : 'image/png';
    return `data:${mimeType};base64,${first.b64_json}`;
  }
  if (/^https?:\/\//i.test(first?.url ?? '')) return first.url;
  throw new Error('服务未返回图片。');
}

module.exports = {
  purposes, serviceOptions, validChoice, generateCanvasImage,
  seedanceBaseUrl, seedanceModels, googleBaseUrl, googleModels, openAiBaseUrl, openAiModels, generateOpenAiImage,
  magiBaseUrl, magiModel,
};
