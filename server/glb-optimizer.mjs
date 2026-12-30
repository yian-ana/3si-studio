import { createRequire } from 'node:module';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, draco, prune } from '@gltf-transform/functions';
import { createDecoderModule, createEncoderModule } from 'draco3dgltf';

let dracoModulesPromise = null;

async function dracoModules() {
  if (!dracoModulesPromise) {
    dracoModulesPromise = Promise.all([
      createDecoderModule(),
      createEncoderModule(),
    ]).then(([decoder, encoder]) => ({ decoder, encoder }));
  }
  return dracoModulesPromise;
}

function getElectronNativeImage() {
  try {
    const req = createRequire(import.meta.url);
    const electron = req('electron');
    if (electron?.nativeImage && typeof electron.nativeImage.createFromBuffer === 'function') {
      return electron.nativeImage;
    }
  } catch {
    // Running outside Electron main process (e.g. cloud server / CLI).
  }
  return null;
}

function compressTexturesToMaxEdge(document, maxEdge = 2048) {
  const nativeImage = getElectronNativeImage();
  if (!nativeImage) return;

  const alphaTextures = new Set();
  for (const mat of document.getRoot().listMaterials()) {
    if (mat.getAlphaMode() !== 'OPAQUE') {
      const baseTex = mat.getBaseColorTexture();
      if (baseTex) alphaTextures.add(baseTex);
    }
  }

  for (const texture of document.getRoot().listTextures()) {
    const raw = texture.getImage();
    if (!raw || raw.byteLength < 16) continue;
    const mime = texture.getMimeType();
    if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') continue;

    let img;
    try {
      img = nativeImage.createFromBuffer(Buffer.from(raw));
    } catch {
      continue;
    }
    if (!img || img.isEmpty()) continue;
    const { width, height } = img.getSize();
    if (!width || !height) continue;

    const needsAlpha = alphaTextures.has(texture);
    const oversized = Math.max(width, height) > maxEdge;
    const largeOpaquePng = !needsAlpha && mime === 'image/png' && raw.byteLength > 512 * 1024;
    if (!oversized && !largeOpaquePng) continue;

    let processed = img;
    if (oversized) {
      const scale = maxEdge / Math.max(width, height);
      const nextW = Math.max(1, Math.round(width * scale));
      const nextH = Math.max(1, Math.round(height * scale));
      processed = img.resize({ width: nextW, height: nextH, quality: 'good' });
    }

    const outBuf = needsAlpha ? processed.toPNG() : processed.toJPEG(85);
    const outMime = needsAlpha ? 'image/png' : 'image/jpeg';
    if (outBuf.length > 0 && (oversized || outBuf.length < raw.byteLength)) {
      texture.setImage(new Uint8Array(outBuf));
      texture.setMimeType(outMime);
    }
  }
}

async function createIO() {
  const { decoder, encoder } = await dracoModules();
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': decoder,
      'draco3d.encoder': encoder,
    });
}

export async function optimizeGlb(input, options = {}) {
  const maxTextureSize = Number.isFinite(options.maxTextureSize) ? options.maxTextureSize : 2048;
  const io = await createIO();
  const document = await io.readBinary(input);

  compressTexturesToMaxEdge(document, maxTextureSize);

  await document.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    prune(options.preserveMaterials ? { keepSolidTextures: true, keepAttributes: true } : {}),
    draco({
      method: 'edgebreaker',
      encodeSpeed: 5,
      decodeSpeed: 5,
      quantizePosition: 16,
      quantizeNormal: 12,
      quantizeTexcoord: 12,
      quantizeColor: 8,
      quantizeGeneric: 12,
    }),
  );

  return Buffer.from(await io.writeBinary(document));
}

export async function validateGlb(input) {
  const io = await createIO();
  const document = await io.readBinary(input);
  if (!document.getRoot().listMeshes().length) throw new Error('SketchUp 场景中没有可导入的模型。');
}
