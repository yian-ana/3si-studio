function tSkp(zh: string, en: string): string {
  try {
    const saved = (globalThis as { localStorage?: Storage }).localStorage?.getItem('3si_locale');
    if (saved === 'en') return en;
    if (saved === 'zh') return zh;
    if (typeof window !== 'undefined') {
      const lang = (globalThis.navigator?.language || '').toLowerCase();
      if (lang && !lang.startsWith('zh')) return en;
    }
  } catch {
    // ignore storage errors
  }
  return zh;
}

function getPathHelp() {
  return tSkp(
    '请发送一个本机 .skp 的完整路径，或将文件夹路径和文件名分两行发送。',
    'Please enter a full local .skp file path, or send the folder path and filename on two lines.',
  );
}

export type PendingSketchUpPart = { folder: string } | { filename: string };

export function collectSketchUpPath(text: string, pending: PendingSketchUpPart | null) {
  if (/[a-z]:[\\/][\s\S]*(?:\.skp\b|(?:文件名|模型名(?:字)?)\s*[:：])/i.test(text)) {
    return { model: parseSketchUpPath(text) };
  }
  const folder = /^(?:(?:导入[，, ]*)?(?:文件夹(?:路径)?|目录|路径)\s*[:：]\s*)?["“]?([a-z]:[\\/][^<>:"|?*\r\n，；]*?)["”]?$/i.exec(text)?.[1]?.trim();
  if (folder && !/\.(?:skp|skb|max|fbx|glb|gltf|blend|exe)$/i.test(folder)) {
    if (pending && 'filename' in pending) return { model: parseSketchUpPath(folder.replace(/[\\/]+$/, '') + '\\' + pending.filename) };
    return { pending: { folder }, prompt: tSkp('已记下文件夹，请发送 SKP 文件名。', 'Folder saved — now send the SKP filename.') };
  }
  const declaredName = /^(?:导入\s*|(?:文件名|模型名(?:字)?)\s*[:：]\s*)?["“]?([^<>:"|?*\\/\r\n”]+?\.skp)["”]?$/i.exec(text)?.[1]
    ?? /^(?:文件名|模型名(?:字)?)\s*[:：]\s*([^<>:"|?*\\/\r\n]+)$/.exec(text)?.[1];
  const filename = declaredName ?? (pending && 'folder' in pending && /^[\w\u3400-\u9fff ()（）.-]{1,220}$/.test(text) ? text : null);
  if (filename && !/[. ]$/.test(filename) && !/\.(?:max|glb|fbx|blend)$/i.test(filename)) {
    const name = /\.skp$/i.test(filename) ? filename : filename + '.skp';
    if (pending && 'folder' in pending) return { model: parseSketchUpPath(pending.folder.replace(/[\\/]+$/, '') + '\\' + name) };
    return { pending: { filename: name }, prompt: tSkp('请发送这份 SKP 所在的文件夹路径。', 'Please send the folder path containing this SKP file.') };
  }
  return { model: parseSketchUpPath(text) };
}

export function parseSketchUpPath(text: string): { path: string; name: string; message: string } | null {
  const pathHelp = getPathHelp();
  const drives = [...text.matchAll(/(?<![A-Za-z0-9])[A-Za-z]:[\\/]/g)];
  const namedModel = /(?:文件名|模型名字?|名字|名称)\s*[:：]\s*["'“「『`]?([^\\/.:："'”」』`\r\n]+?)(?=["'”」』`]?\s*$)/;
  if (drives.length === 1) {
    text = text.replace(namedModel, (match) => match.trimEnd() + '.skp' + match.slice(match.trimEnd().length));
  }
  const extensions = [...text.matchAll(/\.skp(?=$|[^\w.\\/])/gi)]
    .filter(({ index }) => !drives.length || index >= drives[0].index);
  const hasNetworkPath = /\\\\[^\s\\]/.test(text);
  if (!drives.length && !hasNetworkPath) {
    if (namedModel.test(text) || extensions.some(({ index }) => index > 0 && /[^\s（("'「“]/.test(text[index - 1]))) throw new Error(pathHelp);
    return null;
  }
  if (hasNetworkPath || drives.length !== 1 || extensions.length !== 1) {
    throw new Error(pathHelp);
  }
  const start = drives[0].index;
  const end = extensions[0].index + 4;
  const value = text.slice(start, end);
  const separator = /["'”」』`]?\s*(?:\r?\n\s*|[，,；;]\s*(?=(?:文件名|模型名字?|名字|名称)\s*[:：])|(?:里的|里面的|下的|中的|\+)\s*|(?=(?:文件名|模型名字?|名字|名称)\s*[:：]))(?:(?:文件名|模型名字?|名字|名称)\s*[:：]\s*)?["'“「『`]?/;
  const parts = value.split(separator);
  let source = parts[0].trim();
  if (parts.length === 2 && parts[1].trim() && !/[\\/]/.test(parts[1])) {
    source = source.replace(/[\\/]+$/, '') + '\\' + parts[1].trim();
  } else if (parts.length !== 1) {
    throw new Error(pathHelp);
  }
  const name = source.split(/[\\/]/).pop() ?? '';
  if (!/^\S.*\.skp$/i.test(name) || /[<>:"|?*\x00-\x1f]/.test(source.slice(2))) throw new Error(pathHelp);
  // Keep the visible conversation and the model request free of the original folder.
  const message = (text.slice(0, start) + name + text.slice(end)).trim();
  return { path: source.replace(/\//g, '\\'), name, message };
}
