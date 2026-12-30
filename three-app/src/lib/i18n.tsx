import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Globe } from 'lucide-react';

export type Locale = 'zh' | 'en';

export const LOCALE_STORAGE_KEY = '3si_locale';

export function detectDefaultLocale(): Locale {
  if (typeof window === 'undefined') return 'zh';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {
    // ignore storage access errors
  }
  const navLang = (typeof navigator !== 'undefined' ? (navigator.language || navigator.languages?.[0] || '') : '').toLowerCase();
  return navLang.startsWith('zh') ? 'zh' : 'en';
}

let currentLocale: Locale = detectDefaultLocale();
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
  return currentLocale;
}

export function isEnLocale(): boolean {
  return currentLocale === 'en';
}

export function setGlobalLocale(next: Locale) {
  const normalized: Locale = next === 'en' ? 'en' : 'zh';
  if (currentLocale === normalized) return;
  currentLocale = normalized;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = normalized === 'en' ? 'en' : 'zh-CN';
    }
    window.dispatchEvent(new CustomEvent('3si-locale-change', { detail: normalized }));
  }
  listeners.forEach((fn) => fn(normalized));
}

export function tGlobal(zh: string, en: string): string {
  return currentLocale === 'en' ? en : zh;
}

// Comprehensive dictionary for dynamic backend/catalog/model labels & error strings
const EXACT_EN_DICT: Record<string, string> = {
  // Service purposes
  '三维渲染': '3D Render',
  '参考图分析': 'Style Analysis',
  '画布文生图': 'Canvas Text-to-Image',
  '画布生图': 'Canvas Text-to-Image',
  '画布图生图': 'Canvas Image-to-Image',
  '画布改图': 'Canvas Image Edit',
  '图生视频': 'Image-to-Video',
  '云端智能体': 'Cloud Agent',

  // Prompt catalog: generation modes
  '首张效果图': 'First Render',
  '同空间不同角度': 'Same Space · Multi-Angle',
  '同风格不同空间': 'Same Style · Multi-Space',
  '自定义提示词': 'Custom Prompt',

  // Prompt catalog: spaces
  '客厅': 'Living Room',
  '餐厅': 'Dining Room',
  '厨房': 'Kitchen',
  '客餐厅': 'Living & Dining',
  '卧室': 'Master Bedroom',
  '次卧': 'Guest Bedroom',
  '儿童房': "Kids' Room",
  '明卫生间': 'Daylit Bathroom',
  '暗卫生间': 'Windowless Bathroom',
  '茶室': 'Tea Room',
  '多功能娱乐空间': 'Media & Lounge Room',
  '书房': 'Study / Home Office',

  // Prompt catalog: styles
  '现代极简': 'Modern Minimalist',
  '奶油风': 'Warm Cream',
  '原木风': 'Natural Timber',
  '意式极简': 'Italian Minimalist',
  '侘寂风': 'Wabi-Sabi',
  '中古风': 'Mid-Century Modern',
  '轻奢现代': 'Quiet Luxury',
  '新中式': 'Modern Oriental',
  '现代轻法式': 'Modern French',

  // Prompt catalog: lighting moods
  '温暖治愈': 'Warm & Cozy',
  '安静松弛': 'Calm & Relaxed',
  '通透明亮': 'Bright & Airy',
  '高级克制': 'Refined & Restrained',
  '生活方式感': 'Lived-In Editorial',
  '清冷高级': 'Cool Architectural',
  '柔和温润': 'Soft Diffuse',
  '静谧禅意': 'Serene Zen',
  '精致优雅': 'Delicate & Elegant',
  '自然舒适': 'Natural Daylight',

  // Prompt catalog: exterior views
  '不指定外景': 'Unspecified Exterior',
  '城市天际线': 'City Skyline',
  '庭院绿植景观': 'Garden Greenery',
  '山景': 'Mountain View',
  '湖景': 'Lake View',
  '海景': 'Ocean View',
  '城市夜景': 'City Nightscape',
  '雨天窗景': 'Rainy Window',
  '森林景观': 'Forest Canopy',
  '竹林景观': 'Bamboo Courtyard',
  '街道树影': 'Street Foliage',

  // Prompt catalog: hard materials
  '硬装': 'Architectural',
  '软装': 'Furnishing',
  '灯带': 'Light Strip',
  '按图片参考': 'Match Reference Image',
  '涂料类': 'Paint / Plaster',
  '木质类': 'Wood / Veneer',
  '石材类': 'Natural Stone',
  '瓷砖类': 'Ceramic / Tile',
  '水泥肌理类': 'Microcement / Concrete',
  '金属类': 'Architectural Metal',
  '玻璃类': 'Glass',
  '软包壁布类': 'Fabric Wallcover',
  '特殊材质': 'Specialty Material',

  // Prompt catalog: finishes
  '哑光': 'Matte',
  '柔光': 'Satin / Soft Sheen',
  '半亮光': 'Semi-Gloss',
  '亮光': 'High Gloss',
  '镜面': 'Mirror',
  '磨砂': 'Frosted / Honed',
  '细腻肌理': 'Fine Texture',
  '粗粝肌理': 'Raw / Rough Texture',
  '拉丝质感': 'Brushed',
  '半透明': 'Translucent',

  // Prompt catalog: textures
  '无明显纹理': 'Smooth / Minimal Grain',
  '细腻纹理': 'Fine Grain',
  '自然纹理': 'Natural Grain',
  '明显纹理': 'Pronounced Grain',
  '粗犷纹理': 'Rugged Grain',
  '弱化纹理': 'Subtle Grain',
  '增强纹理': 'Enhanced Grain',
  '纹理更细': 'Finer Scale',
  '纹理更均匀': 'Uniform Grain',

  // Default auto render prompt
  '真实摄影作品，阴天漫射自然光，整体明亮通透，光比为1：1，材质真实，细节清晰，环境光从画面右侧进入，外景是自然景观':
    'Authentic architectural photography, soft overcast diffused daylight, bright and airy 1:1 lighting ratio, physically accurate materials, crisp detail, ambient daylight entering from the right, natural greenery outside',

  // Common statuses & errors
  '已保存': 'Saved',
  '本地已保存': 'Saved locally',
  '保存中': 'Saving…',
  '保存失败': 'Save failed',
  '未命名': 'Untitled',
  '未命名项目': 'Untitled Project',
  '自由视口': 'Free Viewport',
  '3SI 官方云服务': '3SI Cloud',
  '3SI 云端': '3SI Cloud',
  '文件或请求资料超过大小限制。': 'File or request payload exceeds the size limit.',
  '无法读取请求内容。': 'Unable to parse request payload.',
  '积分余额不足，请前往控制台充值。': 'Insufficient credits. Please top up in the console.',
  '请先登录 3SI 账号。': 'Please sign in to your 3SI account first.',
  '操作失败，请重试。': 'Operation failed. Please try again.',

  // Built-in Skills & Tags
  '视口画面自动标点': 'Auto-Pin Synced Viewport',
  '自动识别当前同步视口的主要硬装与软装，直接在画面上落好红色半透明编号点位，具体材质由设计师自行指定。':
    'Automatically detects key architectural & furnishing surfaces in the synced viewport and drops numbered translucent pins for custom material assignment.',
  '自动工作流': 'Auto Workflows',
  '自动标点': 'auto-pin',
  '视口同步': 'viewport-sync',
  '材质定位': 'material-pins',

  // Common Electron / Backend IPC messages
  '请输入有效的服务地址。': 'Please enter a valid Base URL.',
  '服务地址请使用不含账号、密钥或查询参数的 HTTP 或 HTTPS 地址。': 'Base URL must be a clean HTTP/HTTPS URL without credentials or query parameters.',
  '无法读取此服务的密钥，请在设置中重新填写。': 'Unable to decrypt stored API key. Please re-enter it in Settings.',
  '请填写 API Key。': 'Please enter an API Key.',
  '更换服务地址时，请重新填写该地址的 API Key。': 'Please re-enter the API Key when changing the Base URL.',
  '请粘贴完整的 API Key。': 'Please paste a valid, complete API Key.',
  '正式版仅支持 3SI 官方云服务。': 'This commercial build uses 3SI Cloud services.',
  '请填写服务名称、有效模型和至少一种支持的用途。': 'Please provide a provider name, valid model ID, and at least one supported purpose.',
  '请选择支持该用途且已配置的服务模型。': 'Please select a configured model that supports this purpose.',
  '正在连接更新服务器…': 'Connecting to update server…',
  '正在下载更新…': 'Downloading update…',
  '正在校验安装包…': 'Verifying installer…',
  '下载完成，正在静默更新并重启…': 'Download complete — applying update and restarting…',
  '更新失败': 'Update failed',

  // Primitive Meshes & Local Inference / QR Errors
  '默认立方体': 'Default Cube',
  '立方体': 'Cube',
  '球体': 'Sphere',
  '平面': 'Plane',
  '默认材质': 'Default Material',
  '无法初始化本地深度推理画布。': 'Failed to initialize local depth inference canvas.',
  '无法生成深度图画布。': 'Failed to generate depth map canvas.',

  // Desktop Backend, IPC, Agent, SketchUp, Project Library & Trial Errors
  '请填写技能名称和技能指令内容。': 'Please enter both skill name and skill instructions.',
  '内置技能不可删除。': 'Built-in skills cannot be deleted.',
  '请填写资源名称。': 'Please enter an asset name.',
  '资源图片仅支持 PNG、JPG 或 WebP。': 'Asset images must be PNG, JPG, or WebP.',
  '资源图片超过 10 MB 限制。': 'Asset image exceeds the 10 MB limit.',
  '请上传一张参考图，或填写常用提示词内容。': 'Please upload a reference image or enter prompt text.',
  '资源不存在。': 'Resource not found.',
  '资源图片不存在。': 'Asset image not found.',
  '图片不存在。': 'Image not found.',
  '项目不存在。': 'Project not found.',
  '项目资源缺失。': 'Project asset is missing.',
  '请求的功能不存在。': 'Requested endpoint does not exist.',
  '此服务供 3D 桌面应用使用。': 'This local service is reserved for the 3SI Desktop app.',
  '请求方式无效。': 'Invalid HTTP method.',
  '操作失败。': 'Operation failed.',
  '当前版本尚未配置 3SI Cloud。': '3SI Cloud is not configured in this build.',
  '当前为本地离线调试模式，暂未连接 3SI Cloud 公社。': 'Running in offline debug mode — 3SI Cloud Community is unavailable.',
  '画布操作无效。': 'Invalid canvas operation.',
  '请先在设置中配置对应的 AI 服务。': 'Please configure the required AI service in Settings first.',
  '不支持的 Gemini 图像模型。': 'Unsupported Gemini image model.',
  'AI 服务请求失败。': 'AI service request failed.',
  '无法下载生成的视频文件。': 'Failed to download generated video file.',
  '视频超过 80 MB 的下载限制。': 'Video exceeds the 80 MB download limit.',
  '请在服务中选择可用的图生视频模型。': 'Please select an available image-to-video model in Services.',
  '图生视频的输入或任务编号无效。': 'Invalid image-to-video input or task ID.',
  '视频服务未返回任务编号。': 'Video service did not return a task ID.',
  '视频服务报告任务失败。': 'Video service reported task failure.',
  '服务返回了无效的视频地址。': 'Service returned an invalid video URL.',
  '视频下载地址须使用 HTTPS。': 'Video download URL must use HTTPS.',
  '视频服务没有返回可保存的 MP4 或 WebM 文件。': 'Video service did not return a valid MP4 or WebM file.',
  '视频服务未返回有效视频。': 'Video service did not return a valid video.',
  '视频服务请求失败。': 'Video service request failed.',
  '音频数据无效，请重新录音。': 'Invalid audio data — please record again.',
  '请先登录 3SI Cloud 账号，或在设置中配置 OpenAI 兼容密钥后再使用语音输入。': 'Please sign in to 3SI Cloud or configure an OpenAI-compatible API key in Settings before using voice input.',
  '录音文件超过 10 MB 限制。': 'Voice recording exceeds the 10 MB limit.',
  '未识别到清晰语音，请靠近麦克风重试。': 'No clear speech detected — please speak closer to the microphone and retry.',
  '请先打开一个 3D 项目。': 'Please open a 3D project first.',
  '请先打开一个本地 3D 项目再保存运镜视频。': 'Please open a local 3D project before saving a camera motion video.',
  '运镜视频格式无效。': 'Invalid camera motion video format.',
  '运镜视频体积超过 44 MB 限制。': 'Camera motion video exceeds the 44 MB limit.',
  '正式版仅支持 3SI 官方云端智能体。': 'Official release supports 3SI Cloud Agent.',
  '未知的助手。': 'Unknown agent provider.',
  '请先连接本机 Codex，再按路径导入 SKP。': 'Please connect local Codex first before importing SKP by path.',
  '已有 SketchUp 导入任务正在处理。': 'Another SketchUp import task is already in progress.',
  '无法读取 SketchUp 导入数据，请重试。': 'Unable to read SketchUp import data — please retry.',
  'SketchUp 导入失败。': 'SketchUp import failed.',
  'DCC 桥接服务未启动。': 'DCC live bridge service is not running.',
  '正式版已启用云端提示词引擎，不支持导出底层出图请求。': 'Cloud prompt engine is active; raw request export is disabled.',
  '请先在「设置 → AI 服务」中配置对话/分析视觉 API（如 GPT-4o 或 Gemini）后再使用 AI 自动标点。': 'Please configure a Vision/Chat API (e.g. GPT-4o or Gemini) in Settings → AI Services before using Auto-Pin.',
  '请输入有效的提示词。': 'Please enter a valid prompt.',
  '3SI Cloud 智能体未返回可用提示词。': '3SI Cloud Agent did not return a usable prompt.',
  '3SI Cloud 尚未上架可用的智能体模型，请联系管理员在后台勾选智能体模型后再使用润色功能。': 'No active 3SI Cloud Agent model is currently available for prompt polishing.',
  '请先在设置中配置自有密钥的文本模型。': 'Please configure a custom-key Text/Chat model in Settings first.',
  '文本服务未返回可用提示词。': 'Text service did not return a usable prompt.',
  '无法连接文本服务，请检查服务地址、模型和网络。': 'Cannot reach text service — please check endpoint URL, model, and network.',
  '工作流 JSON 内容无效。': 'Invalid workflow JSON content.',

  // Agent / ACP / Codex / Claude errors
  'ACP 会话已关闭。': 'ACP session closed.',
  '无法启动智能体连接组件。': 'Failed to launch agent connector.',
  '智能体连接组件已退出。': 'Agent connector exited.',
  '智能体连接已中断。': 'Agent connection interrupted.',
  '智能体返回的消息过长。': 'Agent response exceeded maximum length.',
  'ACP 请求失败。': 'ACP request failed.',
  '智能体没有返回可用的回复。': 'Agent did not return a usable reply.',
  '智能体返回的 3SI 操作格式无效。': 'Agent returned an invalid 3SI action format.',
  '连接组件未返回支持的 ACP 版本。': 'Connector did not return a supported ACP version.',
  '连接组件未返回会话编号。': 'Connector did not return a session ID.',
  '智能体已停止。': 'Agent stopped.',
  '此智能体没有本机组件。': 'This agent has no local binary component.',
  '无法打开安装终端，请稍后重试。': 'Unable to open installation terminal — please try again.',
  '智能体返回了无效操作。': 'Agent returned an invalid operation.',
  '智能体请求了暂不支持的操作。': 'Agent requested an unsupported operation.',
  '智能体操作参数格式错误。': 'Malformed agent action arguments.',
  '智能体操作参数无效。': 'Invalid agent action parameters.',
  '智能体返回的提示词为空或过长。': 'Agent returned an empty or overly long prompt.',
  '智能体只能导入本条消息中的附件。': 'Agent can only import attachments from the current message.',
  '智能体资源库查询参数无效。': 'Invalid library search parameters from agent.',
  '查询关键词无效。': 'Invalid search keyword.',
  '资源库分类无效。': 'Invalid library category.',
  '智能体未识别到可标注的点位，请确认当前已同步视口画面后重试。': 'No pinnable surfaces detected — please sync the synced viewport first and retry.',
  '智能体返回的标注点位缺少名称或坐标，请重试。': 'Agent returned pins with missing labels or coordinates — please retry.',
  '智能体返回了无效参数。': 'Agent returned invalid parameters.',
  '对话长度超出限制，请开始新一轮对话。': 'Conversation length limit reached — please start a new chat.',
  '对话格式错误。': 'Invalid conversation format.',
  '工具结果无效。': 'Invalid tool result.',
  '缺少工具执行结果。': 'Missing tool execution result.',
  '对话内容过长。': 'Message content is too long.',
  '智能体操作数量无效。': 'Invalid number of agent actions.',
  '智能体操作标识重复。': 'Duplicate agent action ID.',
  '工具尚未执行完成。': 'Tool execution is still in progress.',
  '项目摘要过长。': 'Project summary is too long.',
  '附件信息无效。': 'Invalid attachment metadata.',
  '参考图片格式或大小无效。': 'Invalid reference image format or file size.',
  '请在设置的“智能体”中填写服务地址、模型和 API Key。': 'Please enter Endpoint URL, Model, and API Key under Settings → 3SI Agent.',
  '请连接本机 Codex 后再使用智能体导入附件。': 'Please connect local Codex before importing attachments via Agent.',
  '智能体接口没有返回可用回答，请检查模型兼容性。': 'Agent endpoint did not return a usable reply — please check model compatibility.',
  '智能体回答格式无效或过长。': 'Agent reply format is invalid or too long.',
  '智能体请求操作过多，请缩小任务范围。': 'Agent requested too many actions — please narrow the task.',
  '智能体返回了重复操作标识。': 'Agent returned duplicate action IDs.',
  '智能体返回了空回答，请重试。': 'Agent returned an empty reply — please retry.',
  '智能体请求已停止或超时。': 'Agent request was stopped or timed out.',
  '无法完成智能体请求，请检查服务地址、网络和模型设置。': 'Unable to complete agent request — please check endpoint URL, network, and model settings.',
  '请在官方 Claude Code 登录，再到 3SI 设置重新检测。': 'Please sign in to official Claude Code first, then click Detect again in 3SI Settings.',
  'Claude Code 返回了无法识别的回复。': 'Claude Code returned an unrecognized response.',
  'Claude Code 未返回可用回复，请检查官方客户端版本、登录状态或账号额度。': 'Claude Code did not return a usable reply — please check client version, login status, or quota.',
  'Codex 进程已退出，请重新连接。': 'Codex process exited — please reconnect.',
  'Codex 请求已停止或超时。': 'Codex request was stopped or timed out.',
  '未找到 Codex 命令行程序。请安装 Codex CLI 或确保 codex.exe 可以从 PATH 启动。': 'Codex CLI not found. Please install Codex CLI or ensure codex.exe is in PATH.',
  '无法启动本机 Codex 进程。': 'Failed to launch local Codex process.',
  'Codex 连接已关闭。': 'Codex connection closed.',
  'Codex 请求了额外工具、权限或账号操作，请检查本机登录后重试。': 'Codex requested external permissions or account actions — please verify local login and retry.',
  '未检测到 Codex。请先安装 Codex 桌面版或命令行工具，然后重新检测。': 'Codex not detected. Please install Codex Desktop or CLI first, then click Detect again.',
  '没有检测到已登录的 Codex ChatGPT 账号。请先在本机 Codex 登录，再点击连接。': 'No signed-in Codex ChatGPT account detected. Please sign in locally first, then click Connect.',
  '这个 Codex 连接报告了 3SI 范围之外的操作，已结束本轮。': 'Codex attempted an action outside 3SI scope; turn terminated.',
  'Codex 服务请求失败，请检查网络、登录状态和账号额度。': 'Codex request failed — please check network, login status, and quota.',
  'Codex 本轮未完成，请检查账号额度或稍后重试。': 'Codex turn did not complete — please check quota or retry shortly.',
  'Codex 未返回可识别的工作台指令，请重试。': 'Codex did not return a recognizable workbench action — please retry.',
  'Codex 返回了无效的工作台指令。': 'Codex returned an invalid workbench action.',
  'Codex 没有返回可显示的回答。': 'Codex did not return a displayable reply.',

  // SketchUp, Native SKP, Project Library, Trial, Main IPC & Image Services
  '模型缓存缺少可预览的几何。': 'Model cache contains no previewable geometry.',
  '几何缓存校验失败。': 'Geometry cache validation failed.',
  '贴图缓存校验失败。': 'Texture cache validation failed.',
  '贴图缓存不完整。': 'Texture cache is incomplete.',
  '几何分块索引无效。': 'Invalid geometry chunk index.',
  '边线缓存校验失败。': 'Edge cache validation failed.',
  '原生 SKP 读取失败。': 'Native SKP import failed.',
  '请检查文件和 SDK 运行库。': 'Please check the file and SketchUp SDK runtime.',
  '请选择本机保存的 .skp 文件。': 'Please select a local .skp file.',
  '找不到 SKP 文件，请检查路径。': 'SKP file not found — please verify the path.',
  'SKP 文件为空或无法读取。': 'SKP file is empty or unreadable.',
  '导入期间源模型发生了变化，请重新导入。': 'Source model changed during import — please re-import.',
  '请选择 3SI 项目文件夹以外的保存位置。': 'Please choose a folder outside an existing 3SI project bundle.',
  '请选择有效的 3SI 项目文件。': 'Please select a valid 3SI project file.',
  '无法识别此 3SI 项目文件。': 'Unrecognized 3SI project file.',
  '项目文件夹无法访问。请连接原磁盘，或从「打开项目文件」重新定位。': 'Project folder is inaccessible. Reconnect the drive or use "Open Project File" to relink.',
  '文件夹里的项目与项目库记录不匹配。': 'Project folder contents do not match the library record.',
  '请选择有效的保存文件夹。': 'Please choose a valid destination folder.',
  '请重新选择项目保存位置。': 'Please choose the project save folder again.',
  '项目编号无效。': 'Invalid project ID.',
  '项目文件正在打开，请稍后重试。': 'Project file is currently opening — please wait.',
  '项目文件与项目数据不匹配。': 'Project file does not match project metadata.',
  '项目资源缺失或指向项目文件夹之外。': 'Project asset is missing or points outside the project folder.',
  '模型缓存包含无效的文件链接。': 'Model cache contains an invalid file reference.',
  '项目缺少模型边线缓存。': 'Project is missing model edge cache.',
  '请选择项目文件夹里的「项目.3si」。': 'Please select the ".3si" file inside the project folder.',
  '项目文件夹不完整。请复制整个项目文件夹后再打开。': 'Incomplete project folder — please copy the entire project folder before opening.',
  '这个项目已在项目库中。请从项目库打开现有项目。': 'This project is already in your library — please open it from the project list.',
  '同编号的旧项目仍在库中，请从项目库打开现有项目。': 'A project with this ID already exists in your library — please open it from the project list.',
  '项目正在处理，请稍后重试。': 'Project is busy — please try again shortly.',
  '请输入一个本机 .skp 文件的完整路径。': 'Please enter the full path to a local .skp file.',
  '找不到这份 SKP 文件。请检查文件夹路径、文件名和访问权限。': 'SKP file not found — please check folder path, filename, and permissions.',
  '这份 SKP 超过 500 MiB，SketchUp 导出可能耗尽内存。请使用较小的模型副本后重试。': 'This SKP exceeds 500 MiB; SketchUp export may run out of memory. Please try a lighter copy.',
  '找不到 SketchUp 2025。请在「设置 → 3SI Agent」中选择 SketchUp 安装程序。': 'SketchUp 2025 not found. Please select SketchUp.exe under Settings → 3SI Agent.',
  'SketchUp 打开的模型与指定文件不符。': 'Model opened by SketchUp does not match the requested file.',
  '请选择 SketchUp 2025 的安装程序。': 'Please select the SketchUp 2025 executable.',
  'SketchUp 没有打开指定的 SKP。请检查文件能否在 SketchUp 2025 中正常打开。': 'SketchUp failed to open the specified SKP. Verify it opens cleanly in SketchUp 2025.',
  'SketchUp 未能导出模型。请检查模型与贴图后重试。': 'SketchUp failed to export the model. Please check geometry/textures and retry.',
  '无法启动 SketchUp 2025。请在助手设置中重新选择安装程序。': 'Unable to launch SketchUp 2025. Please re-select SketchUp.exe in Settings.',
  'SketchUp 在完成导入前已退出。请检查 SketchUp 和新版连接插件。': 'SketchUp exited before finishing export. Please verify SketchUp and the latest 3SI plugin.',
  'SketchUp 导出超时，请重试。': 'SketchUp export timed out — please retry.',
  'SketchUp 插件没有响应。请确认已启用新版连接插件，且 SketchUp 没有停在弹窗上。': 'SketchUp plugin did not respond. Make sure the latest 3SI plugin is enabled and no modal dialog is blocking SketchUp.',
  '3SI Cloud 地址须为 HTTPS 站点根地址。': '3SI Cloud URL must be an HTTPS root origin.',
  '3SI Cloud 请求失败。': '3SI Cloud request failed.',
  '无法连接 3SI Cloud，请检查网络后重试。': 'Cannot connect to 3SI Cloud — please check your internet connection.',
  '请先登录或激活 3SI。': 'Please sign in or activate 3SI first.',
  '请输入有效的邮箱地址。': 'Please enter a valid email address.',
  '无效的 3SI 账号操作。': 'Invalid 3SI account action.',
  '已连接。系统未能保存登录状态，下次打开需重新登录。': 'Connected (session could not be persisted to OS keyring; sign-in required next launch).',
  '已从本机退出，服务器暂未确认。': 'Signed out locally (server confirmation pending).',
  '请在「3SI 账号」中登录并激活账号。': 'Please sign in and activate your account under "3SI Account".',
  '参考图片格式无效或超过大小限制。': 'Invalid reference image format or size limit exceeded.',
  'OpenAI 官方图像不支持当前画幅，请选择相机预设画幅。': 'Official OpenAI Image API does not support this aspect ratio; please choose a preset camera ratio.',
  'OpenAI 官方图像每次最多接收 16 张图，请减少控制图或局部材质组。': 'Official OpenAI Image API accepts at most 16 images per request; reduce control maps or material groups.',
  'OpenAI 未返回图片。': 'OpenAI did not return an image.',
  '请填写有效的提示词与画幅。': 'Please provide a valid prompt and aspect ratio.',
  '请连接 1 至 14 张参考图。': 'Please connect 1 to 14 reference images.',
  '这个服务不支持画布生图。': 'This service does not support canvas image generation.',
  '服务未返回图片。': 'Service did not return an image.',
  '服务地址过长。': 'Endpoint URL is too long.',
  'Windows 密钥保护暂不可用。': 'Windows credential encryption is temporarily unavailable.',
  'Windows 密钥保护不可用。': 'Windows credential encryption is unavailable.',
  '当前页面无法使用桌面设置。': 'Desktop settings are unavailable on this page.',
  '无法完成操作。': 'Unable to complete operation.',
  '服务不存在。': 'Service does not exist.',
  '该服务不存在。': 'Service does not exist.',
  '此智能体使用 API Key 登录。': 'This agent authenticates via API Key.',
  '无法打开终端，请从官方安装说明进入登录。': 'Unable to open terminal — please sign in via the official CLI.',
  '请先重新检测，再选择已返回的模型。': 'Please click Detect first, then select one of the returned models.',
  '没有此服务的密钥页面。': 'No API key portal URL registered for this service.',
  '请选择 SketchUp 2025 安装文件夹里的 SketchUp.exe。': 'Please select SketchUp.exe inside your SketchUp 2025 installation folder.',
  '请选择有效的主题。': 'Please select a valid theme.',
  '请选择支持的 Gemini 图像模型。': 'Please select a supported Gemini image model.',
  '请输入有效的模型名称。': 'Please enter a valid model name.',
  '无法打开项目目录。': 'Unable to open projects folder.',
  '无法打开项目文件夹。': 'Unable to open project folder.',
  '无法打开技能目录。': 'Unable to open skills folder.',
  '无法打开插件目录。': 'Unable to open plugins folder.',
  '正在下载更新，请稍候。': 'Downloading update, please wait…',
  '该更新链接不支持应用内直下，请使用手动下载。': 'In-app download is unavailable for this URL; please download manually.',
  '下载的安装包体积异常，请改用浏览器手动下载。': 'Downloaded installer size looks incomplete — please download manually via browser.',
  '下载的文件不是有效的 Windows 安装包，请重试。': 'Downloaded file is not a valid Windows installer — please retry.',
  '不支持的链接地址。': 'Unsupported URL.',
};

const PATTERN_EN_RULES: Array<[RegExp, (...args: string[]) => string]> = [
  [/^相机\s*(\d+)$/, (_, n) => `Camera ${n}`],
  [/^默认\s*·\s*(.+)$/, (_, rest) => `Default · ${translateDynamic(rest, 'en')}`],
  [/^(.+?)\s*（控结构主力.*）$/, (_, base) => `${base.trim()} (Primary Structural)`],
  [/^(.+?)\s*（高稳控结构.*）$/, (_, base) => `${base.trim()} (High-Stability Structural)`],
  [/^(.+?)\s*（建筑透视旗舰.*）$/, (_, base) => `${base.trim()} (ArchViz Flagship)`],
  [/^(.+)（不可用）$/, (_, base) => `${base} (Unavailable)`],
  [/^等待\s*(.+?)\s*响应指令超时.*$/, (_, app) => `Timed out waiting for ${app} live bridge response.`],
  [/^智能体返回的标注点位数量无效.*$/, () => 'Agent returned an invalid number of pins (must be 1–10).'],
  [/^已安装到：(.+)$/, (_, list) => `Installed to: ${list.replace(/、/g, ', ')}`],
  [/^已卸载插件：(.+)（重启建模软件后生效）$/, (_, list) => `Uninstalled from: ${list.replace(/、/g, ', ')} (restart 3D app to apply)`],
  [/^(.+?)\s*积分\/次(?:（1K:\s*(\d+)）)?$/, (_, pts, p1k) => `${pts} pts/run${p1k ? ` (1K: ${p1k})` : ''}`],
  [/^(.+?)\s*积分\/秒$/, (_, pts) => `${pts} pts/s`],
  [/^(\d+(?:\.\d+)?)\s*秒$/, (_, s) => `${s}s`],
  [/^请先安装并连接\s*(.+?)。$/, (_, name) => `Please install and connect ${name} first.`],
  [/^请先登录\s*(.+?)，再在 3SI 中重新检测。$/, (_, name) => `Please sign in to ${name} first, then click Detect again in 3SI.`],
  [/^请先在 3SI Agent 中启用本机\s*(.+?)。$/, (_, name) => `Please enable local ${name} under 3SI Agent settings first.`],
  [/^请先安装官方连接组件（(.+?)）。$/, (_, bin) => `Please install the official connector (${bin}) first.`],
  [/^请选择已安装的官方\s*(.+?)。$/, (_, bin) => `Please select the installed official ${bin}.`],
  [/^智能体接口返回 HTTP (\d+)。(.*)$/, (_, code, rest) => `Agent endpoint returned HTTP ${code}.${rest ? ` ${translateDynamic(rest, 'en')}` : ''}`],
  [/^视频接口 HTTP (\d+)。$/, (_, code) => `Video endpoint returned HTTP ${code}.`],
  [/^语音识别失败（HTTP (\d+)）$/, (_, code) => `Speech recognition failed (HTTP ${code}).`],
  [/^文本服务返回 HTTP (\d+)，请检查模型和 API Key。$/, (_, code) => `Text service returned HTTP ${code} — please verify model and API key.`],
  [/^检查更新失败（HTTP (\d+)）。$/, (_, code) => `Update check failed (HTTP ${code}).`],
  [/^下载更新失败（HTTP (\d+)）。$/, (_, code) => `Update download failed (HTTP ${code}).`],
  [/^提交失败（HTTP (\d+)）。$/, (_, code) => `Submission failed (HTTP ${code}).`],
  [/^(.+?)未返回可用的视频或任务状态。$/, (_, name) => `${name} did not return a valid video or task status.`],
  [/^(.+?)\s*同步未启用。$/, (_, label) => `${label} sync is not enabled.`],
  [/^(.+?)\s*同步正在处理。$/, (_, label) => `${label} sync is already in progress.`],
  [/^(.+?)\s*场景缓存无效或超过\s*(\d+)\s*MiB.*$/, (_, label, mb) => `${label} scene cache is invalid or exceeds ${mb} MiB (use "Sync Synced Viewport" for oversized scenes).`],
  [/^(.+?)\s*场景信息无效。$/, (_, label) => `Invalid ${label} scene metadata.`],
  [/^(.+?)\s*导出的场景缓存损坏，请重试。$/, (_, label) => `Exported ${label} scene cache is corrupted — please retry.`],
  [/^(.+?)\s*同步编号无效。$/, (_, label) => `Invalid ${label} sync ID.`],
  [/^未找到\s*(.+?)\s*同步文件，请重新发送。$/, (_, label) => `${label} sync file not found — please send again.`],
  [/^没有找到这次\s*(.+?)\s*同步任务。$/, (_, label) => `${label} sync task not found.`],
  [/^当前服务不支持\s*(.+?)\s*画幅，请在「尺寸」中选择可用比例。$/, (_, ratio) => `Current service does not support ${ratio}; please select an available aspect ratio.`],
  [/^本机 Codex 未能完成\s*(.+?)，请检查登录、版本或账号额度。$/, (_, method) => `Local Codex failed on ${method} — please check login, version, or quota.`],
];

export function translateDynamic(input: string | null | undefined, locale: Locale = currentLocale): string {
  if (!input) return input ?? '';
  if (locale !== 'en') return input;
  const trimmed = input.trim();
  if (!trimmed) return input;
  const exact = EXACT_EN_DICT[trimmed];
  if (exact) return exact;
  for (const [regex, replacer] of PATTERN_EN_RULES) {
    const m = trimmed.match(regex);
    if (m) return replacer(...m);
  }
  // Substring polish for composite cloud model names
  if (/[\u4e00-\u9fff]/.test(trimmed)) {
    return trimmed
      .replace(/即梦/g, 'Jimeng')
      .replace(/可灵/g, 'Kling')
      .replace(/海螺/g, 'Hailuo')
      .replace(/标准版/g, 'Standard')
      .replace(/专业版/g, 'Pro')
      .replace(/极速版/g, 'Fast')
      .replace(/控结构主力[^)）]*/g, 'Primary Structural')
      .replace(/高稳控结构[^)）]*/g, 'High-Stability')
      .replace(/建筑透视旗舰[^)）]*/g, 'ArchViz Flagship')
      .replace(/（/g, ' (')
      .replace(/）/g, ')');
  }
  return input;
}

export function trGlobal(input: string | null | undefined): string {
  return translateDynamic(input, currentLocale);
}

interface I18nContextValue {
  locale: Locale;
  isEn: boolean;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  t: (zh: string, en: string) => string;
  tr: (text: string | null | undefined) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: currentLocale,
  isEn: currentLocale === 'en',
  setLocale: setGlobalLocale,
  toggleLocale: () => setGlobalLocale(currentLocale === 'en' ? 'zh' : 'en'),
  t: (zh, en) => (currentLocale === 'en' ? en : zh),
  tr: (text) => translateDynamic(text, currentLocale),
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectDefaultLocale());

  useEffect(() => {
    currentLocale = locale;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
    }
    try {
      (window as unknown as { threesiDesktop?: { setLocale?: (l: Locale) => unknown } }).threesiDesktop?.setLocale?.(locale);
    } catch {
      // ignore outside desktop shell
    }
    const handler = (next: Locale) => setLocaleState(next);
    listeners.add(handler);
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCALE_STORAGE_KEY && (e.newValue === 'zh' || e.newValue === 'en')) {
        setGlobalLocale(e.newValue);
      }
    };
    const onCustomLocale = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if ((detail === 'zh' || detail === 'en') && detail !== currentLocale) {
        setGlobalLocale(detail);
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('3si-locale-change', onCustomLocale);
    return () => {
      listeners.delete(handler);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('3si-locale-change', onCustomLocale);
    };
  }, [locale]);

  const setLocale = useCallback((next: Locale) => setGlobalLocale(next), []);
  const toggleLocale = useCallback(() => setGlobalLocale(currentLocale === 'en' ? 'zh' : 'en'), []);
  const t = useCallback((zh: string, en: string) => (locale === 'en' ? en : zh), [locale]);
  const tr = useCallback((text: string | null | undefined) => translateDynamic(text, locale), [locale]);

  const value = useMemo<I18nContextValue>(() => ({
    locale,
    isEn: locale === 'en',
    setLocale,
    toggleLocale,
    t,
    tr,
  }), [locale, setLocale, toggleLocale, t, tr]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function LanguageToggleButton({ className = 'secondary-button' }: { className?: string }) {
  const { isEn, toggleLocale } = useI18n();
  return (
    <button
      type="button"
      className={className}
      onClick={toggleLocale}
      title={isEn ? '切换为简体中文' : 'Switch to English'}
      aria-label={isEn ? '切换为简体中文' : 'Switch to English'}
    >
      <Globe size={14} />
      <span>{isEn ? '中文' : 'EN'}</span>
    </button>
  );
}
