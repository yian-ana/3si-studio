'use strict';
const { createReadStream, createWriteStream } = require('node:fs');
const { lstat, rename, unlink } = require('node:fs/promises');
const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');

async function readWindow(file, start, end, countLines, signal) {
  const stream = createReadStream(file, { encoding: 'utf8', signal });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  const picked = [];
  let n = 0, bytes = 0, hasMore = false;
  try {
    for await (const line of lines) {
      n++;
      if (n < start || hasMore) continue;
      const text = line.length > 8192 ? line.slice(0, 8192) + ' …[单行过长已截断]' : line;
      const len = Buffer.byteLength(text) + 1;
      if (n > end || bytes + len > 96 * 1024) {
        hasMore = true;
        if (!countLines) break;
        continue;
      }
      picked.push(text);
      bytes += len;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  signal?.throwIfAborted();
  return { startLine: start, endLine: start + picked.length - 1,
    totalLines: hasMore && !countLines ? null : n, hasMore,
    ...(hasMore ? { nextStartLine: start + picked.length } : {}), content: picked.join('\n') };
}

// Replace only one unambiguous byte range. Keep original line endings, BOM and trailing bytes.
async function replaceUnique(file, expected, content, signal) {
  if (typeof expected !== 'string' || !expected || typeof content !== 'string') throw new Error('替换需要提供非空原文和替换文本。');
  const before = await lstat(file, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) throw new Error('仅支持普通独立文件的局部替换。');
  const match = Buffer.from(expected);
  const tmp = file + '.' + randomUUID() + '.pending';
  let found = false, created = false;
  async function* replace(source) {
    let tail = Buffer.alloc(0);
    let emitted = 0;
    for await (const chunk of source) {
      const data = Buffer.concat([tail, chunk]);
      const i = data.indexOf(match);
      if (i >= 0) {
        if (found || data.indexOf(match, i + 1) >= 0) throw new Error('原文匹配多处，请补充前后文。');
        found = true;
        yield data.subarray(0, i);
        yield Buffer.from(content);
        emitted = i + match.length;
      }
      const cut = Math.max(0, data.length - match.length + 1);
      // Retain the original suffix to detect overlapping matches across chunks.
      if (cut > emitted) yield data.subarray(emitted, cut);
      emitted = Math.max(0, emitted - cut);
      tail = data.subarray(cut);
    }
    if (!found) throw new Error('未匹配到原文，请先局部核对。');
    yield tail.subarray(emitted);
  }
  try {
    const dest = createWriteStream(tmp, { flags: 'wx', mode: Number(before.mode & 0o777n) });
    dest.once('open', () => { created = true; });
    await pipeline(createReadStream(file), replace, dest, { signal });
    const after = await lstat(file, { bigint: true });
    if (['ino', 'size', 'mtimeNs', 'ctimeNs'].some(k => before[k] !== after[k])) throw new Error('编辑期间文件已变化，未覆盖。');
    signal?.throwIfAborted();
    await rename(tmp, file);
  } catch (error) {
    if (created) await unlink(tmp).catch(() => {});
    throw error;
  }
}
module.exports = { readWindow, replaceUnique };
