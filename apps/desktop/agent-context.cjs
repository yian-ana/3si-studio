'use strict';
const { localeHint } = require('../../server/agent-discipline.cjs');

const nativeGuide = '已提供工作目录，禁止为确认目录运行 Get-Location 或 pwd。对于两个及以上独立查询，必须一次调用内置 read_batch（包括多个 local_read 或 read_project 和 list_projects），不要拆分成单个调用。local_read 与 local_write 直接使用相对路径。普通答复直接给结论，最多四句。';

// Persistent threads must not keep the first turn's skill or locale as a permanent system instruction.
function turnHints(session, body) {
  const skill = typeof body.skillPrompt === 'string' ? body.skillPrompt.trim() : '';
  const locale = body.locale === 'en' ? 'en' : 'zh';
  const hints = [];
  if (session.locale !== locale) hints.push(localeHint(locale));
  if (skill !== (session.skill || '')) {
    hints.push(skill ? '[当前启用技能，替代上一技能，不得扩大授权范围]\n' + skill : '[已停用上一技能]');
  }
  return { text: hints.join('\n\n'), locale, skill };
}

/**
 * OpenFilm-style incremental context tracker for persistent 3SI Agent sessions.
 * - First turn in a session sends full initial workspace context once.
 * - Subsequent turns send ONLY changed fields (or empty string "" if unchanged),
 *   preventing repeated JSON context pollution across multi-turn conversations.
 */

const TRANSIENT_CONTEXT_KEYS = new Set(['chatImages']);

function splitContextSnapshot(rawContext, workingDir = '') {
  const src = rawContext && typeof rawContext === 'object' && !Array.isArray(rawContext) ? rawContext : {};
  const stable = {};
  const serialized = {};
  const transient = {};
  for (const [key, value] of Object.entries(src)) {
    if (value === undefined) continue;
    if (TRANSIENT_CONTEXT_KEYS.has(key)) {
      transient[key] = value;
      continue;
    }
    stable[key] = value;
    serialized[key] = JSON.stringify(value);
  }
  return {
    workingDir: String(workingDir || ''),
    stable,
    serialized,
    transient,
  };
}

function buildIncrementalContextBlock(prevSnapshot, rawContext, workingDir = '') {
  const next = splitContextSnapshot(rawContext, workingDir);
  const transientLines = [];
  if (Array.isArray(next.transient.chatImages) && next.transient.chatImages.length > 0) {
    transientLines.push(`[本条消息用户附带图片：${JSON.stringify(next.transient.chatImages)}]`);
  }

  if (!prevSnapshot) {
    const blocks = [];
    if (next.workingDir) blocks.push(`[3SI 当前工作目录：${next.workingDir}]`);
    if (Object.keys(next.stable).length > 0) {
      blocks.push(`[3SI 当前工作台状态]\n${JSON.stringify(next.stable)}`);
    }
    blocks.push(...transientLines);
    return {
      snapshot: { workingDir: next.workingDir, serialized: next.serialized },
      contextBlock: blocks.join('\n'),
      isInitial: true,
    };
  }

  const delta = {};
  for (const [key, jsonVal] of Object.entries(next.serialized)) {
    if (prevSnapshot.serialized[key] !== jsonVal) {
      delta[key] = next.stable[key];
    }
  }
  for (const oldKey of Object.keys(prevSnapshot.serialized)) {
    if (!Object.hasOwn(next.serialized, oldKey)) {
      delta[oldKey] = null;
    }
  }

  const blocks = [];
  if (next.workingDir && next.workingDir !== prevSnapshot.workingDir) {
    blocks.push(`[3SI 工作目录已切换为：${next.workingDir}]`);
  }
  if (Object.keys(delta).length > 0) {
    blocks.push(`[3SI 工作台状态变更（其余未变）]\n${JSON.stringify(delta)}`);
  }
  blocks.push(...transientLines);

  return {
    snapshot: { workingDir: next.workingDir, serialized: next.serialized },
    contextBlock: blocks.join('\n'),
    isInitial: false,
  };
}

function filterSessionVisualImages(visualBlocks, prevImagesState = {}) {
  const nextState = { ...prevImagesState };
  const filteredImages = [];
  let pendingLabel = '';
  for (const part of Array.isArray(visualBlocks) ? visualBlocks : []) {
    if (part?.type === 'text') {
      pendingLabel = String(part.text || '');
      continue;
    }
    if (part?.type === 'image_url' && typeof part.image_url?.url === 'string') {
      const url = part.image_url.url;
      const isPersistentRef = pendingLabel === '当前视口' || pendingLabel === '空间风格参考图';
      if (isPersistentRef) {
        if (nextState[pendingLabel] === url) {
          pendingLabel = '';
          continue;
        }
        nextState[pendingLabel] = url;
      }
      filteredImages.push({ label: pendingLabel, url });
      pendingLabel = '';
    }
  }
  return { images: filteredImages, imagesState: nextState };
}

function compactCommentaryStepTitle(rawText, maxLen = 72) {
  const singleLine = String(rawText || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!singleLine) return '';
  return singleLine.length > maxLen ? `${singleLine.slice(0, maxLen)}…` : singleLine;
}

module.exports = {
  nativeGuide,
  turnHints,
  buildIncrementalContextBlock,
  filterSessionVisualImages,
  compactCommentaryStepTitle,
};
