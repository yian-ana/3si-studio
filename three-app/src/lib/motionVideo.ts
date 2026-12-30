import { tGlobal } from './i18n';

const FPS = 30;

// The desktop renderer only exports silent, single-track VP8 guides.
// EBML element sizes use a four-byte VINT (the project asset limit is 80 MB).
function element(id: number, ...parts: BlobPart[]) {
  const payload = new Blob(parts);
  const idLength = Math.ceil((32 - Math.clz32(id)) / 8);
  const header = new DataView(new ArrayBuffer(8));
  header.setUint32(0, id);
  header.setUint32(4, 0x10000000 + payload.size);
  return new Blob([header.buffer.slice(4 - idLength), payload]);
}

function uint(id: number, value: number) {
  const data = new DataView(new ArrayBuffer(4));
  data.setUint32(0, value);
  return element(id, data);
}

function webm(width: number, height: number, durationMs: number, clusters: Blob[]) {
  const duration = new DataView(new ArrayBuffer(8));
  duration.setFloat64(0, durationMs);
  const header = element(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8),
    element(0x4282, 'webm'), uint(0x4287, 2), uint(0x4285, 2));
  const info = element(0x1549a966, uint(0x2ad7b1, 1000000), element(0x4489, duration),
    element(0x4d80, '3SI Studio'), element(0x5741, '3SI Studio'));
  const track = element(0xae, uint(0xd7, 1), uint(0x73c5, 1), uint(0x83, 1), element(0x86, 'V_VP8'),
    uint(0x23e383, Math.round(1e9 / FPS)), element(0xe0, uint(0xb0, width), uint(0xba, height)));
  return new Blob([header, element(0x18538067, info, element(0x1654ae6b, track), ...clusters)], { type: 'video/webm' });
}

// Encode the requested timeline, independent of GPU speed or background window throttling.
export async function encodeMotionGuide(canvas: HTMLCanvasElement, seconds: number, draw: (t: number) => void) {
  if (typeof VideoEncoder === 'undefined') throw new Error(tGlobal('当前环境不支持视频编码。', 'Video encoding is unavailable.'));
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) throw new RangeError(tGlobal('录制时长无效。', 'Invalid guide duration.'));
  const total = seconds * FPS;
  const clusters: Blob[] = [];
  let blocks: Blob[] = [];
  let clusterMs = 0;
  let failure: Error | undefined;
  let written = 0;
  const flushCluster = () => {
    if (blocks.length) clusters.push(element(0x1f43b675, uint(0xe7, clusterMs), ...blocks));
    blocks = [];
  };
  const encoder = new VideoEncoder({
    error: err => { failure = err; },
    output: chunk => {
      const ms = Math.round(chunk.timestamp / 1000);
      if (chunk.type === 'key') {
        flushCluster();
        clusterMs = ms;
      }
      const block = new Uint8Array(chunk.byteLength + 4);
      block[0] = 0x81;
      new DataView(block.buffer).setInt16(1, ms - clusterMs);
      block[3] = chunk.type === 'key' ? 0x80 : 0;
      chunk.copyTo(block.subarray(4));
      blocks.push(element(0xa3, block));
      written++;
    },
  });
  try {
    encoder.configure({ codec: 'vp8', width: canvas.width, height: canvas.height, framerate: FPS, bitrate: 5_000_000 });
    for (let i = 0; i < total; i++) {
      if (failure) throw failure;
      draw(i / (total - 1));
      const timestamp = Math.round(i * 1e6 / FPS);
      const frame = new VideoFrame(canvas, { timestamp, duration: Math.round((i + 1) * 1e6 / FPS) - timestamp });
      try { encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 }); }
      finally { frame.close(); }
      if (encoder.encodeQueueSize >= 6) await encoder.flush();
      if (i % 3 === 2) await new Promise(resolve => window.setTimeout(resolve, 0));
    }
    await encoder.flush();
    if (failure) throw failure;
    if (written !== total) throw new Error(tGlobal('录制缺帧，请重试。', 'Incomplete guide. Please retry.'));
    flushCluster();
    return webm(canvas.width, canvas.height, seconds * 1000, clusters);
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}
