(function exposeImageMetadata(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ImageMetadata = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function createImageMetadata() {
  const cameraImageRatios = Object.freeze(["16:10", "16:9", "21:9", "2:1", "5:3", "5:4", "3:2", "4:3", "1:1", "9:16"]);
  const magiVideoRatios = Object.freeze(["16:9", "21:9", "4:3", "1:1", "3:4", "9:16"]);
  const threeAspectGpt = ["16:9", "1:1", "9:16"];
  const nativeGenerationRatios = ["16:9", "21:9", "5:4", "3:2", "4:3", "1:1", "9:16"];
  const commonRatios = [
    [1, 1], [4, 3], [3, 4], [3, 2], [2, 3], [16, 9], [9, 16],
    [21, 9], [9, 21], [5, 4], [4, 5], [16, 10], [2, 1], [5, 3], [4, 1], [1, 4], [8, 1], [1, 8],
  ];

  const cloudImageRatios = Object.freeze(["auto", "16:9", "21:9", "5:4", "4:5", "3:2", "2:3", "4:3", "3:4", "1:1", "9:16"]);

  function supportsCanvasImageRatio(protocol, ratio) {
    if (protocol === "cloud" || protocol === "3si-cloud") return cloudImageRatios.includes(ratio);
    if (protocol === "openai") return cameraImageRatios.includes(ratio);
    return (protocol === "gpt" ? threeAspectGpt : nativeGenerationRatios).includes(ratio);
  }

  function gcd(left, right) {
    let a = Math.abs(Math.round(left));
    let b = Math.abs(Math.round(right));
    while (b) [a, b] = [b, a % b];
    return a || 1;
  }

  function formatAspectRatio(width, height) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "";
    const ratio = w / h;
    const common = commonRatios.find(([rw, rh]) => Math.abs(ratio - rw / rh) / (rw / rh) <= 0.02);
    if (common) return `${common[0]}:${common[1]}`;
    const divisor = gcd(w, h);
    return `${Math.round(w) / divisor}:${Math.round(h) / divisor}`;
  }

  function formatImageMetadata(width, height) {
    const w = Math.round(Number(width));
    const h = Math.round(Number(height));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "";
    return `${w} × ${h} · ${formatAspectRatio(w, h)}`;
  }

  function getModelCapabilities(modelId, protocol = "", kind = "image") {
    const name = String(modelId || "").trim().toLowerCase();
    const proto = String(protocol || "").trim().toLowerCase();
    if (kind === "video" || proto === "seedance" || proto === "magi" || /video|i2v|t2v|v2v|seedance|kling-v|hailuo|minimax-h3|topaz-upscale/i.test(name)) {
      if (name.includes("omni-1.2")) {
        return { kind: "video", resolutions: ["720p", "1080p", "4k"], defaultResolution: "1080p", aspectRatios: ["16:9", "9:16", "1:1"], defaultAspectRatio: "16:9", durations: [3, 5, 8, 10, 15], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("hailuo-h3")) {
        return { kind: "video", resolutions: ["768p", "2k"], defaultResolution: "2k", aspectRatios: ["16:9", "9:16", "1:1"], defaultAspectRatio: "16:9", durations: [5, 8, 10, 15], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("kling-v4")) {
        return { kind: "video", resolutions: ["720p", "1080p"], defaultResolution: "1080p", aspectRatios: ["16:9", "9:16", "1:1"], defaultAspectRatio: "16:9", durations: [3, 5, 8, 10, 15, 20, 30], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("seedance-2.6")) {
        const isFlash = name.includes("flash");
        return { kind: "video", resolutions: isFlash ? ["720p", "1080p"] : ["720p", "1080p", "4k"], defaultResolution: "1080p", aspectRatios: ["auto", "16:9", "9:16", "1:1", "21:9", "4:3", "3:4"], defaultAspectRatio: "auto", durations: [4, 5, 8, 10, 15, 20, 30], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("seedance-2.5") || name.includes("seedance-2.0") || proto === "seedance") {
        return { kind: "video", resolutions: ["480p", "720p", "1080p"], defaultResolution: "1080p", aspectRatios: ["auto", "16:9", "9:16", "1:1", "21:9"], defaultAspectRatio: "auto", durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("minimax-h3-ow")) {
        return { kind: "video", resolutions: ["480p", "768p", "1080p"], defaultResolution: "1080p", aspectRatios: ["16:9", "9:16", "1:1"], defaultAspectRatio: "16:9", durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: true };
      }
      if (name.includes("topaz-upscale")) {
        return { kind: "video", resolutions: ["1080p", "2k", "4k"], defaultResolution: "4k", aspectRatios: ["auto"], defaultAspectRatio: "auto", durations: [5], defaultDuration: 5, supportsLastFrame: false, isUpscale: true };
      }
      if (proto === "magi" || name.includes("magi-2")) {
        return { kind: "video", resolutions: ["1080p"], defaultResolution: "1080p", aspectRatios: ["auto", ...magiVideoRatios], defaultAspectRatio: "auto", durations: Array.from({ length: 27 }, (_, i) => i + 4), defaultDuration: 5, supportsLastFrame: true };
      }
      return { kind: "video", resolutions: ["720p", "1080p"], defaultResolution: "1080p", aspectRatios: ["16:9", "9:16", "1:1"], defaultAspectRatio: "16:9", durations: [5, 8, 10], defaultDuration: 5, supportsLastFrame: false };
    }
    if (name.includes("vosr2") && name.includes("upscale")) {
      return { kind: "image", resolutions: ["2K", "4K"], defaultResolution: "4K", aspectRatios: ["auto"], defaultAspectRatio: "auto", maxReferences: 1, isUpscale: true };
    }
    if (name.includes("seedream-v5.5") || name.includes("seedream")) {
      return { kind: "image", resolutions: ["1K", "2K"], defaultResolution: "2K", aspectRatios: ["16:9", "4:3", "3:2", "1:1", "3:4", "2:3", "9:16", "21:9"], defaultAspectRatio: "16:9", maxReferences: 10 };
    }
    if (name.includes("flux-3")) {
      return { kind: "image", resolutions: ["1K", "2K", "4K"], defaultResolution: "2K", aspectRatios: ["16:9", "4:3", "3:2", "5:4", "1:1", "3:4", "2:3", "9:16", "21:9"], defaultAspectRatio: "16:9", maxReferences: 9 };
    }
    if (name.includes("layer-decomposition")) {
      return { kind: "image", resolutions: ["1K", "2K", "4K"], defaultResolution: "2K", aspectRatios: ["auto"], defaultAspectRatio: "auto", maxReferences: 1, isLayerDecomposition: true };
    }
    if (name.includes("image-nb-3") || name.includes("nano-banana-3")) {
      return { kind: "image", resolutions: ["1K", "2K", "4K", "8K"], defaultResolution: "2K", aspectRatios: ["16:9", "4:3", "3:2", "5:4", "1:1", "3:4", "2:3", "9:16", "21:9"], defaultAspectRatio: "16:9", maxReferences: 14 };
    }
    if (name.includes("nano-banana") || name.includes("image-nb-") || name.includes("gpt-image-2.6") || name.includes("image-g-v2.6") || name.includes("gemini-3")) {
      return { kind: "image", resolutions: ["1K", "2K", "4K"], defaultResolution: "2K", aspectRatios: ["16:9", "4:3", "3:2", "5:4", "1:1", "3:4", "2:3", "9:16", "21:9"], defaultAspectRatio: "16:9", maxReferences: 14 };
    }
    if (proto === "openai") {
      return { kind: "image", resolutions: ["1K", "2K"], defaultResolution: "2K", aspectRatios: [...cameraImageRatios], defaultAspectRatio: "16:9", maxReferences: 16 };
    }
    if (proto === "gpt") {
      return { kind: "image", resolutions: ["1K", "2K"], defaultResolution: "2K", aspectRatios: [...threeAspectGpt], defaultAspectRatio: "16:9", maxReferences: 10 };
    }
    return {
      kind: "image",
      resolutions: name === "gemini-2.5-flash-image" ? ["1K"] : ["1K", "2K", "4K"],
      defaultResolution: name === "gemini-2.5-flash-image" ? "1K" : "2K",
      aspectRatios: [...nativeGenerationRatios],
      defaultAspectRatio: "16:9",
      maxReferences: 14,
    };
  }

  return { formatAspectRatio, formatImageMetadata, cameraImageRatios, magiVideoRatios, supportsCanvasImageRatio, getModelCapabilities };
}));
