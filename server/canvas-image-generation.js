function canonicalizeCanvasApiBaseUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const parsed = new URL(raw);
  return parsed.href.replace(/\/$/, "");
}

function isGeminiRelayImageService(service, model = "") {
  const proto = String(service?.protocol || "").toLowerCase();
  if (proto === "gemini-relay" || proto === "gemini") return true;
  return false;
}

function geminiImageSize(payload, model) {
  if (String(model).includes("2.5-flash-image")) return "";
  const quality = String(payload.quality || "").toUpperCase();
  return quality.includes("2K") || quality.includes("高清") || quality.includes("4K") ? "2K" : "1K";
}

function upstreamErrorMessage(data, fallback) {
  return data?.error?.message || (typeof data?.error === "string" ? data.error : "") || data?.message || data?.raw || fallback;
}

async function parseUpstreamJson(response, label = "图片接口") {
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    const error = new Error(`${label}返回了非 JSON 内容，请检查 API Base URL 是否包含 /v1。`);
    error.statusCode = 502;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(upstreamErrorMessage(data, `${label} HTTP ${response.status}`));
    error.statusCode = response.status;
    throw error;
  }
  if (!data) {
    const error = new Error(`${label}返回了空响应。`);
    error.statusCode = 502;
    throw error;
  }
  return data;
}

function findGeminiInlineImage(payload) {
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const candidate of candidates) {
    for (const part of candidate?.content?.parts || []) {
      const image = part?.inlineData || part?.inline_data;
      if (image?.data) {
        return {
          data: image.data,
          mimeType: image.mimeType || image.mime_type || "image/png",
        };
      }
    }
  }
  return null;
}

function geminiNoImageMessage(payload) {
  const reasons = (payload?.candidates || [])
    .map((candidate) => candidate?.finishReason || candidate?.finish_reason)
    .filter(Boolean);
  const promptReason = payload?.promptFeedback?.blockReason || payload?.prompt_feedback?.block_reason;
  const reason = promptReason || reasons[0];
  return reason
    ? `Gemini 兼容接口未返回图片（原因：${reason}）。请调整提示词或参考图后重试。`
    : "Gemini 兼容接口未返回可用图片，请稍后重试。";
}

async function generateGeminiRelayImage(service, payload, imageSourceToInlineData, fetchImpl = fetch) {
  const model = String(payload.model || service.model || "").trim();
  const baseUrl = canonicalizeCanvasApiBaseUrl(service.baseUrl).replace(/\/v1(?:beta)?$/i, "");
  const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const parts = [{ text: String(payload.prompt || "Generate an image.").trim() || "Generate an image." }];

  for (const source of (Array.isArray(payload.image) ? payload.image : payload.image ? [payload.image] : []).slice(0, 14)) {
    const inline = await imageSourceToInlineData(source);
    if (inline?.data) {
      parts.push({ inline_data: { mime_type: inline.mimeType || "image/png", data: inline.data } });
    }
  }

  const ratio = /^\d+:\d+$/.test(String(payload.size || payload.aspect_ratio || ""))
    ? String(payload.size || payload.aspect_ratio)
    : "";
  const imageSize = geminiImageSize(payload, model);
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: /^Bearer\s+/i.test(service.apiKey) ? service.apiKey : `Bearer ${service.apiKey}`,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig: {
            ...(ratio ? { aspectRatio: ratio } : {}),
            ...(imageSize ? { imageSize } : {}),
          },
        },
      }),
    });
  } catch (error) {
    throw new Error(`无法连接 Gemini 兼容接口：${error instanceof Error ? error.message : "网络请求失败"}`);
  }

  const data = await parseUpstreamJson(response, "Gemini 兼容接口");
  const image = findGeminiInlineImage(data);
  if (!image) {
    const error = new Error(geminiNoImageMessage(data));
    error.statusCode = 502;
    throw error;
  }
  return { data: [{ b64_json: image.data, mime_type: image.mimeType }], provider: "gemini-relay", model };
}

async function ensureCanvasImageResolution(imageBytes, requestedSize = "1K") {
  const sharp = require("sharp");
  const input = Buffer.isBuffer(imageBytes) ? imageBytes : Buffer.from(imageBytes || "");
  const metadata = await sharp(input).metadata();
  const width = Number(metadata.width || 0);
  const height = Number(metadata.height || 0);
  const requested = String(requestedSize || "1K").toUpperCase();
  const targetLongestEdge = requested === "2K" ? 2048 : 1024;
  const longestEdge = Math.max(width, height);
  if (!width || !height || longestEdge >= targetLongestEdge) {
    return { imageBytes: input, width, height, upscaled: false, mimeType: metadata.format === "webp" ? "image/webp" : "image/png" };
  }

  const scale = targetLongestEdge / longestEdge;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const output = await sharp(input)
    .resize(targetWidth, targetHeight, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();
  return { imageBytes: output, width: targetWidth, height: targetHeight, upscaled: true, mimeType: "image/png" };
}

module.exports = {
  canonicalizeCanvasApiBaseUrl,
  ensureCanvasImageResolution,
  findGeminiInlineImage,
  generateGeminiRelayImage,
  isGeminiRelayImageService,
  parseUpstreamJson,
};
