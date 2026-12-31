const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, safeStorage, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { createWriteStream, mkdirSync } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { desktopBackend } = require('./backend.cjs');
const { createTrialClient } = require('./trial-client.cjs');
const trialConfig = require('./trial-config.cjs');
const { createSketchUpInbox, createSketchUpPathRunner, sketchUpTicket } = require('./sketchup.cjs');
const { createMaxConverter } = require('./max-converter.cjs');
const { startUltra } = require('./max-ultra.cjs');
const { createConnectors } = require('./mcp-connectors.cjs');
const { createDccBridge } = require('./dcc-bridge.cjs');
const { codexBridge } = require('./codex-agent.cjs');
const { claudeBridge } = require('./claude-agent.cjs');
const { findClaudeExecutables } = require('./claude-installation.cjs');
const { codeBuddyBridge } = require('./codebuddy-agent.cjs');
const { antigravityBridge, findAntigravityDesktop } = require('./antigravity-agent.cjs');
const { localAgents, manualAgentExecutable, agentLoginScript, runAgentInstaller } = require('./agent-installation.cjs');
const { purposes, serviceOptions, validChoice, seedanceBaseUrl, seedanceModels,
  googleBaseUrl, googleModels, openAiBaseUrl, openAiModels, magiBaseUrl, magiModel } = require('./image-services.cjs');

const staticDir = path.join(__dirname, '../../three-app/dist');
const commercialMode = process.env.THREE_SI_COMMERCIAL_MODE === '1';
const themeModes = ['system', 'light', 'dark'];
const sketchUpInbox = process.env.THREE_SI_SKETCHUP_INBOX
  || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), '3SI-Bridge', 'SketchUpBridge');
const sketchup = createSketchUpInbox(sketchUpInbox);
const maxInbox = createSketchUpInbox(process.env.THREE_SI_3DS_MAX_INBOX
  || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), '3SI-Bridge', '3dsMaxBridge'), '3ds-max');
const blenderInbox = createSketchUpInbox(process.env.THREE_SI_BLENDER_INBOX
  || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), '3SI-Bridge', 'BlenderBridge'), 'blender');
const serviceDefaults = {
  render: { baseUrl: '', model: 'gemini-3-pro-image-preview' },
  gpt: { baseUrl: '', model: 'gpt-image-2' },
  openai: { baseUrl: openAiBaseUrl, model: openAiModels[0] },
  google: { baseUrl: googleBaseUrl, model: googleModels[0] },
  analysis: { baseUrl: '', model: 'gpt-4o' },
  seedance: { baseUrl: seedanceBaseUrl, model: seedanceModels[0] },
  magi: { baseUrl: magiBaseUrl, model: magiModel },
  agent: { baseUrl: '', model: 'gpt-4o' },
};

const testProfile = process.env.THREE_SI_DESKTOP_PROFILE;
if (testProfile) {
  const profile = path.resolve(testProfile);
  for (const [name, folder] of [['userData', profile], ['sessionData', path.join(profile, 'chromium')]]) {
    mkdirSync(folder, { recursive: true });
    app.setPath(name, folder);
  }
}

let window;
let backend;
let dccBridge;
let connectors;
let origin;
let preferences;
let preferencesFile;
let nativeWorker;
let trial;
let defaultProjectFolder;
let codex;
let codexAccount;
let claude;
let claudeStatus = { state: 'unchecked' };
let codeBuddy;
let codeBuddyStatus = { state: 'unchecked' };
let antigravity;
let antigravityStatus = { state: 'unchecked' };
let writeQueue = Promise.resolve();

function serializeChange(operation) {
  const result = writeQueue.then(operation);
  writeQueue = result.catch(() => {});
  return result;
}

async function savePreferences(next) {
  const pending = preferencesFile + '.pending';
  await fs.writeFile(pending, JSON.stringify(next), 'utf8');
  await fs.rename(pending, preferencesFile);
  preferences = next;
}

function isEnUI() {
  if (preferences?.locale === 'en') return true;
  if (preferences?.locale === 'zh') return false;
  try {
    return !String(app.getLocale() || 'zh').toLowerCase().startsWith('zh');
  } catch {
    return false;
  }
}

function normalizedUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch {
    throw new Error('请输入有效的服务地址。');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('服务地址请使用不含账号、密钥或查询参数的 HTTP 或 HTTPS 地址。');
  }
  if (url.href.length > 2048) throw new Error('服务地址过长。');
  return url.href.replace(/\/+$/, '');
}

async function findSketchUpExecutable() {
  const standard = process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'SketchUp', 'SketchUp 2025', 'SketchUp.exe');
  for (const candidate of [preferences.sketchUpExecutable, standard]) {
    if (typeof candidate === 'string' && path.isAbsolute(candidate) && path.basename(candidate).toLowerCase() === 'sketchup.exe'
      && (await fs.stat(candidate).catch(() => null))?.isFile()) return candidate;
  }
  return null;
}

async function publicSettings() {
  const projectParent = preferences.projectParent ?? preferences.folder;
  const drive = await fs.statfs(projectParent).catch(() => null);
  const services = Object.fromEntries(Object.entries(serviceDefaults).map(([kind, fallback]) => {
    if (commercialMode) {
      return [kind, { baseUrl: '', model: '', last4: null, configured: false }];
    }
    const saved = preferences.services[kind];
    return [kind, {
      baseUrl: saved?.baseUrl ?? fallback.baseUrl,
      model: saved?.model ?? fallback.model,
      last4: saved?.last4 ?? null,
      configured: Boolean(saved?.encryptedKey),
    }];
  }));
  const serviceAssignments = commercialMode
    ? Object.fromEntries(
        Object.entries(preferences.serviceAssignments ?? {})
          .filter(([, choice]) => choice && choice.serviceId === '3si-cloud'),
      )
    : { ...preferences.serviceAssignments };
  if (!commercialMode) {
    for (const purpose of ['render', 'analysis']) {
      if (!Object.hasOwn(serviceAssignments, purpose) && services[purpose].configured) {
        serviceAssignments[purpose] = { serviceId: purpose, model: services[purpose].model };
      }
    }
  }
  return {
    version: app.getVersion(), folder: projectParent, services, nativeSkp: Boolean(nativeWorker),
    commercialMode,
    freeBytes: drive ? drive.bsize * drive.bavail : null,
    theme: nativeTheme.themeSource,
    isDefaultFolder: sameFolder(projectParent, defaultProjectFolder),
    sketchUpExecutable: nativeWorker ? null : await findSketchUpExecutable(),
    codex: commercialMode
      ? { enabled: false, connected: false, email: null, plan: null, usage: [], models: [], currentModel: null }
      : {
        enabled: preferences.codex === true,
        connected: Boolean(codexAccount),
        email: codexAccount?.email ?? null,
        plan: codexAccount?.plan ?? null,
        usage: codexAccount?.usage ?? [],
        models: codexAccount?.models ?? [],
        currentModel: preferences.agentModels?.codex || codexAccount?.defaultModel || null,
      },
    claude: commercialMode ? { state: 'unchecked' } : claudeStatus,
    codebuddy: commercialMode
      ? { state: 'unchecked', enabled: false }
      : { ...codeBuddyStatus, enabled: preferences.codebuddy === true && codeBuddyStatus.state === 'connected' },
    antigravity: commercialMode
      ? { state: 'unchecked', enabled: false, desktopFound: false }
      : { ...antigravityStatus, enabled: preferences.antigravity === true && antigravityStatus.state === 'connected',
        desktopFound: !antigravityStatus.version && await findAntigravityDesktop() },
    agentPrograms: commercialMode
      ? {}
      : Object.fromEntries(Object.keys(localAgents).filter(id => preferences.agentPrograms?.[id])
        .map(id => [id, path.basename(preferences.agentPrograms[id])])),
    agentInstallCommands: commercialMode
      ? {}
      : Object.fromEntries(Object.entries(localAgents).map(([id, definition]) => [id, definition.install])),
    agentModels: commercialMode ? {} : (preferences.agentModels ?? {}),
    imageServices: commercialMode
      ? []
      : serviceOptions(preferences).map(profile => {
        const saved = services[profile.id];
        return saved ? { ...profile, baseUrl: saved.baseUrl, last4: saved.last4, preferredModel: saved.model } : profile;
      }),
    serviceAssignments,
  };
}

function sameFolder(left, right) {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

async function changeProjectFolder(folder) {
  if (sameFolder(folder, preferences.projectParent ?? preferences.folder)) return false;
  await fs.mkdir(folder, { recursive: true });
  await savePreferences({ ...preferences, projectParent: folder });
  return true;
}

async function getService(kind) {
  if (commercialMode) return null;
  const saved = preferences.services[kind] ?? preferences.imageServices?.[kind];
  if (!saved?.encryptedKey) return null;
  try {
    const { result: apiKey } = await safeStorage.decryptStringAsync(Buffer.from(saved.encryptedKey, 'base64'));
    return { baseUrl: saved.baseUrl, model: saved.model, apiKey };
  } catch {
    throw new Error('无法读取此服务的密钥，请在设置中重新填写。');
  }
}

async function resolveImageService(purpose, choice) {
  if (commercialMode) return null;
  const profile = validChoice(preferences, purpose, choice);
  if (!profile) return null;
  const service = await getService(profile.id);
  return service && { ...service, id: profile.id, name: profile.name, model: choice.model, protocol: profile.protocol };
}

async function encryptedCredentials(inputKey, baseUrl, previous) {
  const apiKey = String(inputKey || '').trim().replace(/^Bearer\s+/i, '');
  if (!apiKey) {
    if (!previous?.encryptedKey) throw new Error('请填写 API Key。');
    if (baseUrl !== previous.baseUrl) throw new Error('更换服务地址时，请重新填写该地址的 API Key。');
    return { encryptedKey: previous.encryptedKey, last4: previous.last4 };
  }
  if (apiKey.length < 4 || apiKey.length > 4096 || /[\s\x00-\x1F\x7F]/.test(apiKey)) throw new Error('请粘贴完整的 API Key。');
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windows 密钥保护暂不可用。');
  return { encryptedKey: (await safeStorage.encryptStringAsync(apiKey)).toString('base64'), last4: apiKey.slice(-4) };
}

function allowRenderer(channel, listener) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame
      || new URL(event.senderFrame.url).origin !== origin) {
      return { error: '当前页面无法使用桌面设置。' };
    }
    try {
      return { value: await listener(...args) };
    } catch (error) {
      return { error: error.message || '无法完成操作。' };
    }
  });
}

async function locateAgent(id) {
  const manual = preferences.agentPrograms?.[id];
  if (manual) {
    const executable = await manualAgentExecutable(id, manual);
    return executable && { executable };
  }
  return localAgents[id].locate();
}

async function refreshAgent(id) {
  if (id === 'codex') {
    codexAccount = await codex.account(AbortSignal.timeout(25000));
    await savePreferences({ ...preferences, codex: true });
  } else if (id === 'claude') {
    claudeStatus = await claude.status(AbortSignal.timeout(12000)).catch(() => ({ state: 'unavailable' }));
    await savePreferences({ ...preferences, claude: claudeStatus.state === 'connected' });
  } else {
    const bridge = id === 'antigravity' ? antigravity : codeBuddy;
    const status = await bridge.status(AbortSignal.timeout(18000)).catch(() => ({ state: 'unavailable' }));
    if (id === 'antigravity') antigravityStatus = status;
    else codeBuddyStatus = status;
    await savePreferences({ ...preferences, [id]: status.state === 'connected' });
  }
  return publicSettings();
}

function registerSettings() {
  const ensureTrialActive = async () => {
    if (commercialMode && trial) await trial.requireActive();
  };
  const calls = new Map();
  allowRenderer('desktop:mcp-manage', async (operation, data) => {
    if (operation !== 'disconnect') await ensureTrialActive();
    if (operation === 'guide') return shell.openExternal('https://maxpkg.dev/catalog/max-ultra-mcp');
    if (operation === 'save' || operation === 'remove') return serializeChange(() => connectors.manage(operation, data));
    return connectors.manage(operation, data);
  });
  allowRenderer('desktop:mcp-execute', async (id, request) => {
    if (typeof id !== 'string' || calls.has(id)) throw Error('无效的 MCP 请求。');
    const ctrl = new AbortController();
    calls.set(id, ctrl);
    try {
      await ensureTrialActive();
      return await connectors.execute(request, ctrl.signal);
    } finally { calls.delete(id); }
  });
  allowRenderer('desktop:mcp-cancel', id => { calls.get(id)?.abort(); });
  const assertNotCommercial = () => {
    if (commercialMode) throw new Error('正式版仅支持 3SI 官方云服务。');
  };
  if (trial) {
    allowRenderer('desktop:trial-status', () => trial.status());
    allowRenderer('desktop:trial-usage', async () => { await trial.requireActive(); return trial.getUsage(); });
    allowRenderer('desktop:trial-charge-feature', async (body) => { await trial.requireActive(); return trial.chargeFeature(body); });
    allowRenderer('desktop:trial-send-code', (email) => trial.sendEmailCode(email));
    allowRenderer('desktop:trial-connect', (purpose, input) => serializeChange(() => trial.connect(purpose, input)));
    allowRenderer('desktop:trial-disconnect', () => serializeChange(() => trial.disconnect()));
  } else {
    allowRenderer('desktop:trial-status', () => ({ required: false }));
  }
  allowRenderer('desktop:settings', () => serializeChange(async () => {
    if (!commercialMode && preferences.codex && codexAccount === undefined) {
      codexAccount = await codex.account(AbortSignal.timeout(8000)).catch(() => null);
    }
    return publicSettings();
  }));
  allowRenderer('desktop:save-image-service', (id, input) => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    const entries = preferences.imageServices ?? {};
    if (id !== null && (!Object.hasOwn(entries, id) || !id.startsWith('custom-'))) throw new Error('服务不存在。');
    const name = String(input.name ?? '').trim();
    const protocol = input.protocol;
    const available = protocol === 'video' ? ['video'] : protocol === 'vision' ? ['analysis'] : protocol === 'gemini' ? ['render', 'generate', 'edit']
      : protocol === 'gpt' ? ['render', 'generate', 'edit', 'analysis'] : [];
    const selected = Array.isArray(input.purposes) ? [...new Set(input.purposes)] : [];
    const models = Array.isArray(input.models) ? [...new Set(input.models.map(model => String(model).trim()))] : [];
    if (!name || name.length > 60 || !selected.length || selected.some(purpose => !available.includes(purpose)) ||
      !models.length || models.length > 30 || models.some(model => !model || model.length > 120 || /\s/.test(model))) {
      throw new Error('请填写服务名称、有效模型和至少一种支持的用途。');
    }
    const baseUrl = normalizedUrl(input.baseUrl);
    const credentials = await encryptedCredentials(input.apiKey, baseUrl, entries[id]);
    const key = id ?? 'custom-' + randomUUID();
    await savePreferences({ ...preferences, imageServices: { ...entries,
      [key]: { name, baseUrl, protocol, models, purposes: selected, ...credentials },
    } });
    return publicSettings();
  }));
  allowRenderer('desktop:set-service-assignment', (purpose, choice) => serializeChange(async () => {
    await ensureTrialActive();
    const isCloudChoice = choice && choice.serviceId === '3si-cloud' && typeof choice.model === 'string' && choice.model.trim().length > 0 && choice.model.length <= 160;
    if (commercialMode && choice !== null && !isCloudChoice) {
      throw new Error('正式版仅支持 3SI 官方云服务。');
    }
    if (!purposes.includes(purpose) || (choice !== null && !isCloudChoice && !validChoice(preferences, purpose, choice))) {
      throw new Error('请选择支持该用途且已配置的服务模型。');
    }
    await savePreferences({ ...preferences, serviceAssignments: { ...preferences.serviceAssignments, [purpose]: choice } });
    return publicSettings();
  }));
  allowRenderer('desktop:detect-claude', () => serializeChange(async () => { assertNotCommercial(); await ensureTrialActive(); return refreshAgent('claude'); }));
  allowRenderer('desktop:disconnect-claude', () => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    await savePreferences({ ...preferences, claude: false });
    claude.clearUsage();
    claudeStatus = { state: 'unchecked' };
    return publicSettings();
  }));
  allowRenderer('desktop:claude-usage', () => { assertNotCommercial(); return shell.openExternal('https://claude.ai/settings/usage'); });
  allowRenderer('desktop:codebuddy-usage', () => { assertNotCommercial(); return shell.openExternal('https://copilot.tencent.com/'); });
  allowRenderer('desktop:connect-codebuddy', () => serializeChange(async () => { assertNotCommercial(); await ensureTrialActive(); return refreshAgent('codebuddy'); }));
  allowRenderer('desktop:disconnect-codebuddy', () => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    await savePreferences({ ...preferences, codebuddy: false });
    return publicSettings();
  }));
  allowRenderer('desktop:connect-antigravity', () => serializeChange(async () => { assertNotCommercial(); await ensureTrialActive(); return refreshAgent('antigravity'); }));
  allowRenderer('desktop:disconnect-antigravity', () => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    await savePreferences({ ...preferences, antigravity: false });
    return publicSettings();
  }));
  allowRenderer('desktop:agent-install', async (id) => { assertNotCommercial(); await ensureTrialActive(); return runAgentInstaller(id, app.getPath('userData'), file => shell.openPath(file)); });
  allowRenderer('desktop:agent-login', async (id) => {
    assertNotCommercial();
    await ensureTrialActive();
    if (!Object.hasOwn(localAgents, id)) throw new Error('此智能体使用 API Key 登录。');
    const command = await locateAgent(id);
    if (!command) throw new Error(`请先安装官方连接组件（${localAgents[id].binary}）。`);
    const folder = path.join(app.getPath('userData'), 'agent-login');
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(folder, id + '.cmd');
    await fs.writeFile(file, agentLoginScript(command, localAgents[id].login), 'ascii');
    const error = await shell.openPath(file);
    if (error) throw new Error('无法打开终端，请从官方安装说明进入登录。');
  });
  allowRenderer('desktop:agent-program', (id, reset = false) => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    if (!Object.hasOwn(localAgents, id)) throw new Error('此智能体没有本机组件。');
    const programs = { ...preferences.agentPrograms };
    if (reset === true) delete programs[id];
    else {
      const definition = localAgents[id];
      const choice = await dialog.showOpenDialog(window, { title: isEnUI() ? `Select ${definition.binary}` : `选择 ${definition.binary}`, properties: ['openFile'],
        filters: [{ name: isEnUI() ? 'Windows Executable' : 'Windows 可执行程序', extensions: ['exe'] }] });
      if (choice.canceled) return publicSettings();
      const executable = await manualAgentExecutable(id, choice.filePaths[0]);
      if (!executable) throw new Error(`请选择已安装的官方 ${definition.binary}。`);
      programs[id] = executable;
    }
    await savePreferences({ ...preferences, agentPrograms: programs, [id]: false });
    if (id === 'codex') codexAccount = null;
    if (id === 'claude') claudeStatus = { state: 'unchecked' };
    if (id === 'codebuddy') codeBuddyStatus = { state: 'unchecked' };
    if (id === 'antigravity') antigravityStatus = { state: 'unchecked' };
    return publicSettings();
  }));
  allowRenderer('desktop:agent-model', (id, model) => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    if (id === 'codex') {
      const list = codexAccount?.models ?? [];
      if (!codexAccount || (model !== '' && !list.some(item => item.id === model))) {
        throw new Error('请先刷新 Codex 状态，再选择已返回的模型。');
      }
      await savePreferences({ ...preferences, agentModels: { ...preferences.agentModels, codex: model } });
      return publicSettings();
    }
    const status = id === 'antigravity' ? antigravityStatus : id === 'codebuddy' ? codeBuddyStatus : null;
    if (status?.state !== 'connected' || (model !== '' && !status.models.some(item => item.id === model))) {
      throw new Error('请先重新检测，再选择已返回的模型。');
    }
    await savePreferences({ ...preferences, agentModels: { ...preferences.agentModels, [id]: model } });
    return publicSettings();
  }));
  allowRenderer('desktop:official-api-keys', (kind) => {
    assertNotCommercial();
    const pages = { openai: 'https://platform.openai.com/api-keys', google: 'https://aistudio.google.com/api-keys',
      magi: 'https://platform.sand.ai/app/keys/' };
    if (!Object.hasOwn(pages, kind)) throw new Error('没有此服务的密钥页面。');
    return shell.openExternal(pages[kind]);
  });
  allowRenderer('desktop:connect-codex', () => serializeChange(async () => { assertNotCommercial(); await ensureTrialActive(); return refreshAgent('codex'); }));
  allowRenderer('desktop:disconnect-codex', () => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    await savePreferences({ ...preferences, codex: false });
    codexAccount = null;
    return publicSettings();
  }));
  allowRenderer('desktop:next-sketchup', async () => { await ensureTrialActive(); return await sketchup.next() ?? await maxInbox.next() ?? await blenderInbox.next(); });
  allowRenderer('desktop:dismiss-sketchup', async (id, provider) => { await ensureTrialActive(); return (provider === '3ds-max' ? maxInbox : provider === 'blender' ? blenderInbox : sketchup).finish(id); });
  allowRenderer('desktop:choose-sketchup', () => serializeChange(async () => {
    await ensureTrialActive();
    const result = await dialog.showOpenDialog(window, {
      title: isEnUI() ? 'Select SketchUp.exe (SketchUp 2025)' : '选择 SketchUp 2025 安装程序中的 SketchUp.exe',
      defaultPath: await findSketchUpExecutable() || undefined,
      properties: ['openFile'], filters: [{ name: isEnUI() ? 'SketchUp Executable' : 'SketchUp 程序', extensions: ['exe'] }],
    });
    if (result.canceled) return publicSettings();
    const executable = await fs.realpath(result.filePaths[0]);
    if (path.basename(executable).toLowerCase() !== 'sketchup.exe' || !(await fs.stat(executable)).isFile()) {
      throw new Error('请选择 SketchUp 2025 安装文件夹里的 SketchUp.exe。');
    }
    await savePreferences({ ...preferences, sketchUpExecutable: executable });
    return publicSettings();
  }));
  allowRenderer('desktop:set-theme', (theme) => serializeChange(async () => {
    if (!themeModes.includes(theme)) throw new Error('请选择有效的主题。');
    await savePreferences({ ...preferences, theme });
    nativeTheme.themeSource = theme;
    return publicSettings();
  }));
  allowRenderer('desktop:set-locale', (locale) => serializeChange(async () => {
    if (locale !== 'zh' && locale !== 'en') return false;
    if (preferences && preferences.locale !== locale) {
      await savePreferences({ ...preferences, locale });
    }
    return true;
  }));
  allowRenderer('desktop:save-service', (kind, input) => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    if (!Object.hasOwn(serviceDefaults, kind)) throw new Error('该服务不存在。');
    const previous = preferences.services[kind];
    const fixed = ['seedance', 'openai', 'google', 'magi'].includes(kind);
    const baseUrl = fixed ? serviceDefaults[kind].baseUrl : normalizedUrl(input.baseUrl);
    const model = fixed || kind === 'gpt' ? serviceDefaults[kind].model : String(input.model || serviceDefaults[kind].model).trim();
    if (kind === 'render' && !['gemini-3-pro-image-preview', 'gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'].includes(model)) {
      throw new Error('请选择支持的 Gemini 图像模型。');
    }
    if (model.length > 120 || !model) throw new Error('请输入有效的模型名称。');
    const credentials = await encryptedCredentials(input.apiKey, baseUrl, previous);
    const serviceAssignments = { ...preferences.serviceAssignments };
    if ((kind === 'render' || kind === 'analysis') && !previous?.encryptedKey && !Object.hasOwn(serviceAssignments, kind)) {
      serviceAssignments[kind] = null;
    }
    await savePreferences({ ...preferences, serviceAssignments,
      services: { ...preferences.services, [kind]: { baseUrl, model, ...credentials } } });
    return publicSettings();
  }));
  allowRenderer('desktop:clear-service', (kind) => serializeChange(async () => {
    assertNotCommercial();
    await ensureTrialActive();
    const custom = preferences.imageServices;
    if (typeof kind === 'string' && kind.startsWith('custom-') && custom && Object.hasOwn(custom, kind)) {
      await savePreferences({ ...preferences, imageServices: { ...custom, [kind]: { ...custom[kind], encryptedKey: null, last4: null } } });
      return publicSettings();
    }
    if (!Object.hasOwn(serviceDefaults, kind)) throw new Error('该服务不存在。');
    const services = { ...preferences.services };
    if (services[kind]) services[kind] = { ...services[kind], encryptedKey: null, last4: null };
    await savePreferences({ ...preferences, services });
    return publicSettings();
  }));
  allowRenderer('desktop:open-folder', async () => {
    await ensureTrialActive();
    const error = await shell.openPath(preferences.projectParent ?? preferences.folder);
    if (error) throw new Error('无法打开项目目录。');
  });
  allowRenderer('desktop:open-skills-folder', async () => {
    await ensureTrialActive();
    const dir = path.join(preferences.folder, 'skills');
    await fs.mkdir(dir, { recursive: true });
    const error = await shell.openPath(dir);
    if (error) throw new Error('无法打开技能目录。');
  });
  const resolvePluginsDir = () => (app.isPackaged
    ? path.join(process.resourcesPath, 'plugins')
    : path.resolve(__dirname, '../../plugins'));
  allowRenderer('desktop:open-plugins-folder', async () => {
    await ensureTrialActive();
    const dir = resolvePluginsDir();
    const error = await shell.openPath(dir);
    if (error) throw new Error('无法打开插件目录。');
  });
  // 清理旧版插件：早期版本的插件文件名带有旧品牌名，升级或卸载时一并删除，避免新旧两套插件同时加载。
  const LEGACY_PLUGIN_FILES = {
    sketchup: [['yian_3d_connector.rb', false], ['yian_3d_connector', true]],
    blender: ['yian_3d_bridge.py'],
    maxStartup: ['yian-3d-connector.ms', 'yian-3d-live-bridge.ms'],
    maxMacros: /^Yian ?3D-Yian3D_.+\.mcr$/i,
  };
  const removePath = async (target, recursive = false) => {
    if (!(await fs.stat(target).catch(() => null))) return false;
    await fs.rm(target, { recursive, force: true }).catch(() => {});
    return true;
  };
  const maxPluginMacros = /^3SI-ThreeSI_(?:SendToStudio|LiveViewport|AIModeling)\.mcr$/i;
  const maxBundleDir = appData => path.join(appData, 'Autodesk', 'ApplicationPlugins', '3SIStudioMax.bundle');
  const removeMaxMacros = async (macrosDir, pattern) => {
    let removedAny = false;
    for (const name of await fs.readdir(macrosDir).catch(() => [])) {
      if (pattern.test(name) && await removePath(path.join(macrosDir, name))) removedAny = true;
    }
    return removedAny;
  };
  const removeLegacyPlugins = {
    async sketchup(pluginsFolder) {
      let removedAny = false;
      for (const [name, recursive] of LEGACY_PLUGIN_FILES.sketchup) {
        if (await removePath(path.join(pluginsFolder, name), recursive)) removedAny = true;
      }
      return removedAny;
    },
    async blender(addonsFolder) {
      let removedAny = false;
      for (const name of LEGACY_PLUGIN_FILES.blender) {
        if (await removePath(path.join(addonsFolder, name))) removedAny = true;
      }
      return removedAny;
    },
    async max(scriptsFolder, macrosFolder) {
      let removedAny = false;
      for (const name of LEGACY_PLUGIN_FILES.maxStartup) {
        if (await removePath(path.join(scriptsFolder, 'startup', name))) removedAny = true;
      }
      if (await removeMaxMacros(macrosFolder, LEGACY_PLUGIN_FILES.maxMacros)) removedAny = true;
      return removedAny;
    },
  };
  allowRenderer('desktop:dcc-plugin-status', async () => {
    const appData = process.env.APPDATA || app.getPath('appData');
    const localAppData = process.env.LOCALAPPDATA || appData;
    const isFile = async (p) => Boolean((await fs.stat(p).catch(() => null))?.isFile());

    const suTargets = [];
    const suRoot = path.join(appData, 'SketchUp');
    const suDirs = await fs.readdir(suRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of suDirs) {
      if (!entry.isDirectory() || !/^SketchUp\s+\d+/i.test(entry.name)) continue;
      if (await isFile(path.join(suRoot, entry.name, 'SketchUp', 'Plugins', 'threesi_sketchup.rb'))) {
        suTargets.push(entry.name);
      }
    }

    const blTargets = [];
    const blRoot = path.join(appData, 'Blender Foundation', 'Blender');
    const blDirs = await fs.readdir(blRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of blDirs) {
      if (!entry.isDirectory() || !/^\d+\.\d+/.test(entry.name)) continue;
      if (await isFile(path.join(blRoot, entry.name, 'scripts', 'addons', 'threesi_blender.py'))) {
        blTargets.push(`Blender ${entry.name}`);
      }
    }

    const maxTargets = [];
    const bundle = maxBundleDir(appData);
    const hasBundle = await isFile(path.join(bundle, 'threesi_max.ms'));
    const maxRoot = path.join(localAppData, 'Autodesk', '3dsMax');
    const maxDirs = await fs.readdir(maxRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of maxDirs) {
      if (!entry.isDirectory()) continue;
      const modern = /^202[5-7](?:\D|$)/.test(entry.name);
      const matchedLocales = [];
      for (const locale of ['ENU', 'CHS', 'CHT']) {
        const localeDir = path.join(maxRoot, entry.name, locale);
        if (!(await fs.stat(localeDir).catch(() => null))?.isDirectory()) continue;
        const ok = modern ? hasBundle : await isFile(path.join(localeDir, 'scripts', 'startup', 'threesi_max.ms'));
        if (ok) matchedLocales.push(locale);
      }
      if (matchedLocales.length) {
        maxTargets.push(`3ds Max ${entry.name.replace(/\s*-\s*64bit$/i, '')}`);
      }
    }
    if (!maxTargets.length && hasBundle) maxTargets.push('3ds Max 2025+');

    return {
      '3ds-max': { installed: maxTargets.length > 0, targets: maxTargets },
      sketchup: { installed: suTargets.length > 0, targets: suTargets },
      blender: { installed: blTargets.length > 0, targets: blTargets },
    };
  });
  allowRenderer('desktop:install-dcc-plugins', async (target) => {
    await ensureTrialActive();
    const only = target === '3ds-max' || target === 'sketchup' || target === 'blender' ? target : null;
    const pluginsDir = resolvePluginsDir();
    const installed = [];
    const notFound = [];
    const appData = process.env.APPDATA || app.getPath('appData');
    const localAppData = process.env.LOCALAPPDATA || appData;

    // 1. SketchUp (all installed 202x versions)
    if (!only || only === 'sketchup') {
      let suCount = 0;
      const suRoot = path.join(appData, 'SketchUp');
      const suDirs = await fs.readdir(suRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of suDirs) {
        if (!entry.isDirectory() || !/^SketchUp\s+\d+/i.test(entry.name)) continue;
        const targetPlugins = path.join(suRoot, entry.name, 'SketchUp', 'Plugins');
        if (!(await fs.stat(targetPlugins).catch(() => null))?.isDirectory()) continue;
        await removeLegacyPlugins.sketchup(targetPlugins);
        const srcRb = path.join(pluginsDir, 'sketchup', 'threesi_sketchup.rb');
        const srcDir = path.join(pluginsDir, 'sketchup', 'threesi_sketchup');
        if ((await fs.stat(srcRb).catch(() => null))?.isFile()) {
          await fs.copyFile(srcRb, path.join(targetPlugins, 'threesi_sketchup.rb'));
        }
        if ((await fs.stat(srcDir).catch(() => null))?.isDirectory()) {
          await fs.cp(srcDir, path.join(targetPlugins, 'threesi_sketchup'), { recursive: true, force: true });
        }
        installed.push(entry.name);
        suCount += 1;
      }
      if (!suCount) notFound.push('SketchUp');
    }

    // 2. Blender (all installed versions)
    if (!only || only === 'blender') {
      let blCount = 0;
      const blRoot = path.join(appData, 'Blender Foundation', 'Blender');
      const blDirs = await fs.readdir(blRoot, { withFileTypes: true }).catch(() => []);
      const srcBl = path.join(pluginsDir, 'blender', 'threesi_blender.py');
      if ((await fs.stat(srcBl).catch(() => null))?.isFile()) {
        for (const entry of blDirs) {
          if (!entry.isDirectory() || !/^\d+\.\d+/.test(entry.name)) continue;
          const addonsDir = path.join(blRoot, entry.name, 'scripts', 'addons');
          await fs.mkdir(addonsDir, { recursive: true });
          await removeLegacyPlugins.blender(addonsDir);
          await fs.copyFile(srcBl, path.join(addonsDir, 'threesi_blender.py'));
          installed.push(`Blender ${entry.name}`);
          blCount += 1;
        }
      }
      if (!blCount) notFound.push('Blender');
    }

    // 3. 3ds Max (all installed versions, supporting ENU / CHS / CHT locales)
    if (!only || only === '3ds-max') {
      let maxCount = 0;
      let bundleInstalled = false;
      const maxSource = path.join(pluginsDir, '3ds-max');
      const maxRoot = path.join(localAppData, 'Autodesk', '3dsMax');
      const maxDirs = await fs.readdir(maxRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of maxDirs) {
        if (!entry.isDirectory()) continue;
        for (const locale of ['ENU', 'CHS', 'CHT']) {
          const localeDir = path.join(maxRoot, entry.name, locale);
          if (!(await fs.stat(localeDir).catch(() => null))?.isDirectory()) continue;
          const startupScript = path.join(localeDir, 'scripts', 'startup', 'threesi_max.ms');
          const src = path.join(maxSource, 'threesi_max.ms');
          if (/^202[2-7](?:\D|$)/.test(entry.name)) {
            await fs.mkdir(path.dirname(startupScript), { recursive: true });
            for (const file of ['threesi_ultra.py', 'threesi_ultra.ms']) {
              await fs.copyFile(path.join(maxSource, file), path.join(path.dirname(startupScript), file));
            }
          }
          // New CUI menus are registered before user startup scripts run.
          // One Autodesk package covers all supported modern releases and locales.
          if (/^202[5-7](?:\D|$)/.test(entry.name)) {
            if (!bundleInstalled) {
              const bundle = maxBundleDir(appData);
              await fs.mkdir(bundle, { recursive: true });
              await fs.copyFile(src, path.join(bundle, 'threesi_max.ms'));
              await fs.copyFile(path.join(maxSource, 'PackageContents.xml'), path.join(bundle, 'PackageContents.xml'));
              bundleInstalled = true;
            }
            await fs.rm(startupScript, { force: true });
            // Pre-start scripts load before user macros. Old generated copies could override the new actions.
            await removeMaxMacros(path.join(localeDir, 'usermacros'), maxPluginMacros);
          } else {
            await fs.mkdir(path.dirname(startupScript), { recursive: true });
            await fs.copyFile(src, startupScript);
          }
          await removeLegacyPlugins.max(path.join(localeDir, 'scripts'), path.join(localeDir, 'usermacros'));
          installed.push(`3ds Max ${entry.name} (${locale})`);
          maxCount += 1;
        }
      }
      if (!maxCount) notFound.push('3ds Max');
    }

    return { installed, notFound, pluginsDir };
  });
  allowRenderer('desktop:uninstall-dcc-plugins', async (target) => {
    await ensureTrialActive();
    const only = target === '3ds-max' || target === 'sketchup' || target === 'blender' ? target : null;
    const removed = [];
    const appData = process.env.APPDATA || app.getPath('appData');
    const localAppData = process.env.LOCALAPPDATA || appData;

    const removeIfExists = async (targetPath, recursive = false) => {
      if (!(await fs.stat(targetPath).catch(() => null))) return false;
      await fs.rm(targetPath, { recursive, force: true }).catch(() => {});
      return true;
    };

    // 1. SketchUp
    if (!only || only === 'sketchup') {
      const suRoot = path.join(appData, 'SketchUp');
      const suDirs = await fs.readdir(suRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of suDirs) {
        if (!entry.isDirectory() || !/^SketchUp\s+\d+/i.test(entry.name)) continue;
        const targetPlugins = path.join(suRoot, entry.name, 'SketchUp', 'Plugins');
        const r1 = await removeIfExists(path.join(targetPlugins, 'threesi_sketchup.rb'));
        const r2 = await removeIfExists(path.join(targetPlugins, 'threesi_sketchup'), true);
        const r3 = await removeLegacyPlugins.sketchup(targetPlugins);
        if (r1 || r2 || r3) removed.push(entry.name);
      }
    }

    // 2. Blender
    if (!only || only === 'blender') {
      const blRoot = path.join(appData, 'Blender Foundation', 'Blender');
      const blDirs = await fs.readdir(blRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of blDirs) {
        if (!entry.isDirectory() || !/^\d+\.\d+/.test(entry.name)) continue;
        const addonsDir = path.join(blRoot, entry.name, 'scripts', 'addons');
        const b1 = await removeIfExists(path.join(addonsDir, 'threesi_blender.py'));
        const b2 = await removeLegacyPlugins.blender(addonsDir);
        if (b1 || b2) {
          removed.push(`Blender ${entry.name}`);
        }
      }
    }

    // 3. 3ds Max (ENU / CHS / CHT)
    if (!only || only === '3ds-max') {
      const bundle = maxBundleDir(appData);
      const manifestRemoved = await removeIfExists(path.join(bundle, 'PackageContents.xml'));
      const scriptRemoved = await removeIfExists(path.join(bundle, 'threesi_max.ms'));
      if (manifestRemoved || scriptRemoved) {
        await fs.rmdir(bundle).catch(() => {}); // leave any unrelated files intact
        removed.push('3ds Max 2025–2027 (3SI Studio)');
      }
      const maxRoot = path.join(localAppData, 'Autodesk', '3dsMax');
      const maxDirs = await fs.readdir(maxRoot, { withFileTypes: true }).catch(() => []);
      for (const entry of maxDirs) {
        if (!entry.isDirectory()) continue;
        for (const locale of ['ENU', 'CHS', 'CHT']) {
          const localeDir = path.join(maxRoot, entry.name, locale);
          const u1 = await removeIfExists(path.join(localeDir, 'scripts', 'startup', 'threesi_ultra.ms'));
          const u2 = await removeIfExists(path.join(localeDir, 'scripts', 'startup', 'threesi_ultra.py'));
          const m1 = await removeIfExists(path.join(localeDir, 'scripts', 'startup', 'threesi_max.ms'));
          const m2 = await removeMaxMacros(path.join(localeDir, 'usermacros'), maxPluginMacros);
          const m3 = await removeLegacyPlugins.max(path.join(localeDir, 'scripts'), path.join(localeDir, 'usermacros'));
          if (m1 || m2 || m3 || u1 || u2) removed.push(`3ds Max ${entry.name} (${locale})`);
        }
      }
    }

    return { removed };
  });
  const cloudOrigin = () => {
    const raw = process.env.THREE_SI_TRIAL_CLOUD_ORIGIN || trialConfig?.cloudOrigin || 'https://3sicloud.yiandesign.cc';
    return String(raw).replace(/\/+$/, '');
  };
  const compareSemver = (a, b) => {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  };
  allowRenderer('desktop:check-updates', async () => {
    const currentVersion = app.getVersion();
    const res = await fetch(`${cloudOrigin()}/api/releases/latest`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`检查更新失败（HTTP ${res.status}）。`);
    const data = await res.json();
    const latestVersion = String(data?.version || currentVersion);
    return {
      currentVersion,
      latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      notes: String(data?.notes || ''),
      downloadUrl: String(data?.downloadUrl || `${cloudOrigin()}/`),
      checkedAt: Date.now(),
    };
  });
  let updateDownloading = false;
  allowRenderer('desktop:download-and-install-update', async (targetUrl) => {
    if (updateDownloading) throw new Error('正在下载更新，请稍候。');
    const parsed = new URL(String(targetUrl || ''));
    const allowedHosts = new Set([
      'dl.yiandesign.cc',
      '3sicloud.yiandesign.cc',
      'threesi-downloads-1439818340.cos.ap-guangzhou.myqcloud.com',
      'github.com',
      'objects.githubusercontent.com',
    ]);
    if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname.toLowerCase()) || !parsed.pathname.toLowerCase().endsWith('.exe')) {
      throw new Error('该更新链接不支持应用内直下，请使用手动下载。');
    }
    const sendProgress = (payload) => {
      try {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) win.webContents.send('desktop:update-progress', payload);
        }
      } catch {}
    };

    updateDownloading = true;
    const updateDir = path.join(os.tmpdir(), '3SI-Update');
    const partPath = path.join(updateDir, '3SI-Setup-x64.exe.part');
    const installerPath = path.join(updateDir, '3SI-Setup-x64.exe');
    try {
      await fs.mkdir(updateDir, { recursive: true });
      await fs.rm(partPath, { force: true }).catch(() => {});
      sendProgress({ stage: 'downloading', percent: 0, receivedBytes: 0, totalBytes: 0, message: '正在连接更新服务器…' });

      const res = await fetch(parsed.toString(), {
        headers: { 'User-Agent': `3SI-Desktop/${app.getVersion()}` },
        redirect: 'follow',
      });
      if (!res.ok || !res.body) throw new Error(`下载更新失败（HTTP ${res.status}）。`);

      const totalBytes = Number(res.headers.get('content-length') || 0);
      const out = createWriteStream(partPath);
      const reader = res.body.getReader();
      let receivedBytes = 0;
      let lastEmit = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            receivedBytes += value.byteLength;
            if (!out.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
              await new Promise((resolve) => out.once('drain', resolve));
            }
            const now = Date.now();
            if (now - lastEmit >= 200) {
              lastEmit = now;
              const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
              sendProgress({ stage: 'downloading', percent, receivedBytes, totalBytes, message: `正在下载更新…` });
            }
          }
        }
      } finally {
        await new Promise((resolve, reject) => {
          out.on('error', reject);
          out.end(resolve);
        });
      }

      sendProgress({ stage: 'verifying', percent: 100, receivedBytes, totalBytes: totalBytes || receivedBytes, message: '正在校验安装包…' });
      const stat = await fs.stat(partPath);
      if (stat.size < 10 * 1024 * 1024) {
        throw new Error('下载的安装包体积异常，请改用浏览器手动下载。');
      }
      const fh = await fs.open(partPath, 'r');
      const header = Buffer.alloc(2);
      try {
        await fh.read(header, 0, 2, 0);
      } finally {
        await fh.close();
      }
      if (header[0] !== 0x4d || header[1] !== 0x5a) {
        throw new Error('下载的文件不是有效的 Windows 安装包，请重试。');
      }
      await fs.rm(installerPath, { force: true }).catch(() => {});
      await fs.rename(partPath, installerPath);

      const isThreeSiExe = app.isPackaged && path.basename(process.execPath).toLowerCase() === '3si.exe';
      if (!isThreeSiExe) {
        sendProgress({ stage: 'done', percent: 100, receivedBytes, totalBytes: totalBytes || receivedBytes, message: '开发模式：安装包已下载至临时目录。' });
        return { ok: true, devMode: true, installerPath };
      }

      const installDir = path.dirname(process.execPath);
      sendProgress({ stage: 'installing', percent: 100, receivedBytes, totalBytes: totalBytes || receivedBytes, message: '下载完成，正在静默更新并重启…' });
      const child = spawn(
        installerPath,
        ['--updated', '/S', '--force-run', `/D=${installDir}`],
        {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          windowsVerbatimArguments: true,
          cwd: updateDir,
        },
      );
      child.unref();

      setTimeout(() => {
        app.quit();
      }, 150);
      return { ok: true, installing: true };
    } catch (error) {
      await fs.rm(partPath, { force: true }).catch(() => {});
      sendProgress({ stage: 'error', percent: 0, receivedBytes: 0, totalBytes: 0, message: error?.message || '更新失败' });
      throw error;
    } finally {
      updateDownloading = false;
    }
  });
  allowRenderer('desktop:open-external', async (targetUrl) => {
    const parsed = new URL(String(targetUrl || ''));
    if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('不支持的链接地址。');
    await shell.openExternal(parsed.toString());
  });
  allowRenderer('desktop:submit-feedback', async (payload) => {
    await ensureTrialActive();
    const res = await fetch(`${cloudOrigin()}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        authorLabel: String(payload?.authorLabel || '桌面端用户').slice(0, 80),
        category: String(payload?.category || 'suggestion'),
        content: String(payload?.content || '').slice(0, 2000),
        contact: String(payload?.contact || '').slice(0, 120),
        appVersion: app.getVersion(),
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `提交失败（HTTP ${res.status}）。`);
    return data;
  });
  allowRenderer('desktop:choose-folder', () => serializeChange(async () => {
    await ensureTrialActive();
    const result = await dialog.showOpenDialog(window, {
      title: isEnUI() ? 'Choose Default Project Save Folder' : '选择默认项目保存位置', defaultPath: preferences.projectParent ?? preferences.folder, properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled) return false;
    return changeProjectFolder(await fs.realpath(result.filePaths[0]));
  }));
  allowRenderer('desktop:reset-folder', () => serializeChange(async () => {
    await ensureTrialActive();
    return changeProjectFolder(defaultProjectFolder);
  }));
  const selectProjectParent = async (title) => {
    const result = await dialog.showOpenDialog(window, {
      title, defaultPath: preferences.projectParent ?? preferences.folder, properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : fs.realpath(result.filePaths[0]);
  };
  allowRenderer('desktop:select-project-parent', async () => {
    await ensureTrialActive();
    return backend.rememberProjectParent(await selectProjectParent(isEnUI() ? 'Choose Project Save Folder' : '选择项目保存位置'));
  });
  allowRenderer('desktop:skp-parent', async (filePath) => {
    await ensureTrialActive();
    if (typeof filePath !== 'string' || !filePath.trim() || !/\.skp$/i.test(filePath)) return null;
    try {
      const info = await fs.stat(filePath);
      if (!info.isFile()) return null;
      return backend.rememberProjectParent(await fs.realpath(path.dirname(filePath)));
    } catch {
      return null;
    }
  });
  allowRenderer('desktop:open-project-folder', async (id) => {
    await ensureTrialActive();
    const error = await shell.openPath(backend.projectFolder(id));
    if (error) throw new Error('无法打开项目文件夹。');
  });
  allowRenderer('desktop:open-project-file', async () => {
    await ensureTrialActive();
    const result = await dialog.showOpenDialog(window, {
      title: isEnUI() ? 'Open 3SI Project File' : '打开 3SI 项目文件', properties: ['openFile'], filters: [{ name: isEnUI() ? '3SI Project' : '3SI 项目', extensions: ['3si'] }],
    });
    return result.canceled ? null : backend.openProjectFile(result.filePaths[0]);
  });
}

async function launch() {
  const dataPath = app.getPath('userData');
  defaultProjectFolder = path.join(dataPath, 'projects');
  await fs.mkdir(dataPath, { recursive: true });
  trial = createTrialClient({
    cloudOrigin: process.env.THREE_SI_TRIAL_CLOUD_ORIGIN || trialConfig.cloudOrigin,
    allowLoopback: !app.isPackaged,
    profile: dataPath,
    async protect(value) {
      if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windows 密钥保护不可用。');
      return safeStorage.encryptStringAsync(value);
    },
    async unprotect(value) {
      return (await safeStorage.decryptStringAsync(value)).result;
    },
    fetchImpl: (url, init) => session.defaultSession.fetch(url, init),
  });
  preferencesFile = path.join(dataPath, 'preferences.json');
  try {
    preferences = JSON.parse(await fs.readFile(preferencesFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    preferences = { folder: defaultProjectFolder, services: {} };
  }
  nativeTheme.themeSource = themeModes.includes(preferences.theme) ? preferences.theme : 'system';
  await fs.access(path.join(staticDir, 'index.html'));
  const token = randomBytes(32).toString('hex');
  const candidate = app.isPackaged ? path.join(process.resourcesPath, 'native-trial', 'threesi-skp.exe')
    : path.resolve(__dirname, '../../outputs/native-trial/threesi-skp.exe');
  if ((await fs.stat(candidate).catch(() => null))?.isFile()) nativeWorker = candidate;
  const mcpScriptPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'apps', 'desktop', 'three-si-mcp.cjs')
    : path.join(__dirname, 'three-si-mcp.cjs');
  const resolveMcpNodeCommand = async () => {
    const pathDirs = (process.env.Path || process.env.PATH || '')
      .split(path.delimiter)
      .map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
      .filter(Boolean);
    const candidates = [
      ...pathDirs.map((d) => path.join(d, 'node.exe')),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'nodejs', 'node.exe'),
      process.env.NVM_SYMLINK && path.join(process.env.NVM_SYMLINK, 'node.exe'),
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe'),
    ].filter(Boolean);
    const codexExe = await locateAgent('codex').then((r) => r?.executable).catch(() => null);
    if (codexExe) candidates.push(path.join(path.dirname(codexExe), 'cua_node', 'bin', 'node.exe'));
    for (const exe of candidates) {
      if ((await fs.stat(exe).catch(() => null))?.isFile()) return exe;
    }
    return 'node';
  };
  const mcpNodeCommand = await resolveMcpNodeCommand();
  const getMcpServerConfig = () => (origin ? {
    name: '3si-studio',
    command: mcpNodeCommand,
    args: [mcpScriptPath],
    env: {
      THREE_SI_MCP_URL: origin,
      THREE_SI_MCP_TOKEN: token,
    },
  } : null);
  if (!commercialMode) {
    codex = codexBridge(path.join(dataPath, 'codex-agent'), {
      resolveProxy: () => session.defaultSession.resolveProxy('https://chatgpt.com'),
      locate: async () => (await locateAgent('codex'))?.executable,
      selectedModel: () => preferences.agentModels?.codex,
      getMcpServerConfig,
      version: app.getVersion(),
    });
    claude = claudeBridge(path.join(dataPath, 'claude-agent'), {
      locate: async () => preferences.agentPrograms?.claude
        ? (await locateAgent('claude'))?.executable : findClaudeExecutables(),
      onStatus(status) {
        if (!preferences.claude) return;
        claudeStatus = status;
        window?.webContents.send('desktop:claude-status', status);
      },
    });
    codeBuddy = codeBuddyBridge(path.join(dataPath, 'codebuddy-agent'), {
      locate: () => locateAgent('codebuddy'), selectedModel: () => preferences.agentModels?.codebuddy, getMcpServerConfig, version: app.getVersion(),
    });
    antigravity = antigravityBridge(path.join(dataPath, 'antigravity-agent'), {
      locate: () => locateAgent('antigravity'), selectedModel: () => preferences.agentModels?.antigravity, getMcpServerConfig, version: app.getVersion(),
      onUsage(usage) {
        if (!preferences.antigravity) return;
        antigravityStatus = { ...antigravityStatus, usage };
        window?.webContents.send('desktop:antigravity-status', {
          ...antigravityStatus,
          enabled: preferences.antigravity === true && antigravityStatus.state === 'connected',
        });
      },
    });
    const restoreStatus = (id, bridge) => preferences[id]
      ? bridge.status(AbortSignal.timeout(12000)).catch(() => ({ state: 'unavailable' }))
      : { state: 'unchecked' };
    [claudeStatus, codeBuddyStatus, antigravityStatus] = await Promise.all([
      restoreStatus('claude', claude), restoreStatus('codebuddy', codeBuddy), restoreStatus('antigravity', antigravity),
    ]);
  }
  const notifyTools = () => {
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('desktop:mcp-changed');
  };
  connectors = createConnectors({
    startUltra,
    async choose(ids) {
      const en = isEnUI();
      const result = await dialog.showMessageBox(window, {
        title:'3SI · Max Ultra MCP', noLink:true, cancelId:0, defaultId:0,
        message: en ? 'Choose a 3ds Max process' : '选择要连接的 3ds Max 进程',
        buttons:[en ? 'Cancel' : '取消', ...ids.map(pid => '3ds Max · PID ' + pid)],
      });
      return ids[result.response - 1];
    },
    read: () => preferences.mcpConnectors || [],
    write: items => savePreferences({ ...preferences, mcpConnectors: items }),
    async protect(text) {
      if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error('Windows 密钥保护不可用，配置没有保存。');
      return (await safeStorage.encryptStringAsync(text)).toString('base64');
    },
    async unprotect(value) { return (await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))).result; },
    async confirm(action, name, data) {
      const start = action === 'connect';
      const en = isEnUI();
      const detail = start
        ? [data.command, JSON.stringify(data.args), 'env: ' + Object.keys(data.env).join(', ')].join('\n')
        : data.tool + '\n' + JSON.stringify(data.params, null, 2);
      const result = await dialog.showMessageBox(window, {
        type: 'warning', title: '3SI · ' + name, noLink: true, defaultId: 0, cancelId: 0,
        message: start ? (en ? 'Start this local MCP program? Only run trusted software.' : '是否启动此本机 MCP 程序？请仅运行可信来源的程序。')
          : (en ? 'Allow this external tool call? It can modify your files or scene.' : '允许本次第三方工具调用？操作可能修改文件或场景。'),
        detail: detail.length > 3500 ? detail.slice(0, 3500) + '\n…' : detail,
        buttons: en ? ['Cancel', start ? 'Connect' : 'Allow once'] : ['取消', start ? '连接' : '仅允许本次'],
      });
      return result.response === 1;
    },
    changed: notifyTools,
  });
  dccBridge = createDccBridge({
    onModelingChange: notifyTools,
    onViewport(seq) {
      if (window && !window.isDestroyed()) window.webContents.send('desktop:dcc-viewport', seq);
    },
    discoveryDir: (!app.isPackaged && process.env.THREE_SI_DCC_BRIDGE_DIR)
      || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), '3SI-Bridge'),
  });
  await dccBridge.start();
  backend = desktopBackend({ folder: preferences.folder, getDefaultProjectParent: () => preferences.projectParent ?? preferences.folder,
    staticDir, token, getService, resolveImageService, sketchup, maxInbox, blenderInbox, dccBridge, nativeWorker, trial,
    commercialMode, requireLoginGate: commercialMode && Boolean(trial),
    runSketchUpPath: createSketchUpPathRunner({ folder: sketchUpInbox, getExecutable: findSketchUpExecutable }),
    getCodex: () => !commercialMode && preferences.codex === true ? codex : null,
    getClaude: () => !commercialMode && preferences.claude === true ? claude : null,
    getCodeBuddy: () => !commercialMode && preferences.codebuddy === true && codeBuddyStatus.state === 'connected' ? codeBuddy : null,
    getAntigravity: () => !commercialMode && preferences.antigravity === true && antigravityStatus.state === 'connected' ? antigravity : null });
  origin = await backend.start();
  registerSettings();
  const maxConverterFolder = app.isPackaged
    ? path.join(app.getPath('userData'), 'components', 'max-converter')
    : path.resolve(__dirname, '../../tools/max-converter');
  async function ensureMaxConverterBootstrap() {
    if (!app.isPackaged) return;
    const bundledDir = path.join(process.resourcesPath, 'max-converter');
    const bootstrapFiles = ['convert.py', 'mesh_repair.py', 'compat_zstd.py', 'install.ps1', 'COPYING', 'README.md', 'THIRD_PARTY_NOTICES.md'];
    try {
      const bundledStat = await fs.stat(bundledDir).catch(() => null);
      if (!bundledStat?.isDirectory()) return;
      await fs.mkdir(maxConverterFolder, { recursive: true });
      for (const file of bootstrapFiles) {
        const src = path.join(bundledDir, file);
        const srcBuf = await fs.readFile(src).catch(() => null);
        if (!srcBuf) continue;
        const dst = path.join(maxConverterFolder, file);
        const dstBuf = await fs.readFile(dst).catch(() => null);
        if (!dstBuf || !dstBuf.equals(srcBuf)) {
          await fs.writeFile(dst, srcBuf);
        }
      }
    } catch {}
  }
  const maxConverter = createMaxConverter({
    folder: maxConverterFolder,
    cache: app.isPackaged ? path.join(app.getPath('temp'),'3si-max-jobs')
      : path.resolve(__dirname,'../../.cache/max-converter'),
    progress: stage => {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('desktop:max-progress',stage);
    },
  });
  let pendingMax;
  function resetMax() {
    pendingMax = undefined;
    maxConverter.cancel();
  }
  app.on('will-quit',resetMax);
  allowRenderer('desktop:max-status', async () => {
    await ensureMaxConverterBootstrap();
    return maxConverter.status();
  });
  allowRenderer('desktop:max-cancel',maxConverter.cancel);
  allowRenderer('desktop:max-install',async()=>{
    if (commercialMode && trial) await trial.requireActive();
    await ensureMaxConverterBootstrap();
    const state=await maxConverter.status();
    if (!state.available || state.ready) return state;
    const en=isEnUI();
    const choice=await dialog.showMessageBox(window,{
      title:'3SI MAX Converter',type:'question',noLink:true,defaultId:0,cancelId:0,
      buttons:en?['Cancel','Download and install']:['取消','下载并安装'],
      message:en?'Install the separate MAX converter?':'安装独立 MAX 转换组件？',
      detail:en?'Download Blender 4.5.18, MaxDrop 1.4.0 and Zstandard (about 385 MB). Models stay on this device.':
        '从 Blender、GitHub 和 PyPI 下载 Blender 4.5.18、MaxDrop 1.4.0 和 Zstandard，约 385 MB。仅本机转换，不上传场景。',
    });
    return choice.response===1 ? maxConverter.install() : state;
  });
  allowRenderer('desktop:max-import',async(file,chooseMaps)=>{
    if (commercialMode && trial) await trial.requireActive();
    await ensureMaxConverterBootstrap();
    let maps;
    if (chooseMaps) {
      const result=await dialog.showOpenDialog(window,{title:isEnUI()?'Choose a texture folder':'选择补充贴图文件夹',properties:['openDirectory']});
      if (result.canceled) return null;
      maps=result.filePaths[0];
    }
    const {bytes,report} = await maxConverter.convert(file,maps);
    const id = randomUUID();
    pendingMax = {id, bytes, name:path.basename(file).replace(/\.max$/i,'').slice(0,100) || 'MAX'};
    return {id,report};
  });
  allowRenderer('desktop:max-release',id=>{
    if (pendingMax?.id === id) pendingMax = undefined;
  });
  allowRenderer('desktop:max-save',async(id,workspace,existingProject)=>{
    if (commercialMode && trial) await trial.requireActive();
    if (!pendingMax || id !== pendingMax.id) throw Error('转换结果已过期，请重新转换。');
    const targetId = existingProject && typeof existingProject.id === 'string' && existingProject.id ? existingProject.id : id;
    const targetName = existingProject && typeof existingProject.name === 'string' && existingProject.name ? existingProject.name : pendingMax.name;
    const createdAt = existingProject && typeof existingProject.createdAt === 'string' ? existingProject.createdAt : undefined;
    const summary = backend.saveMaxProject(targetId, targetName, workspace, pendingMax.bytes, createdAt);
    pendingMax = undefined;
    return summary;
  });
  function detectClipboardImageMime(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
  }
  function isSafeLocalImagePath(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return false;
    if (rawPath.startsWith('\\\\') || rawPath.startsWith('//')) return false;
    const normalized = path.normalize(rawPath.trim());
    if (normalized.startsWith('\\\\') || normalized.startsWith('//')) return false;
    if (process.platform === 'win32') {
      return /^[a-zA-Z]:\\[^<>:"|?*\0]+$/.test(normalized);
    }
    return path.isAbsolute(normalized) && !normalized.includes('\0');
  }
  allowRenderer('desktop:read-clipboard-image', async () => {
    let img = clipboard.readImage();
    if (img && !img.isEmpty()) {
      const sz = img.getSize();
      if (sz.width <= 0 || sz.height <= 0) return null;
      if (sz.width * sz.height > 64_000_000) return null;
      if (sz.width > 4096 || sz.height > 4096) {
        img = sz.width >= sz.height
          ? img.resize({ width: 4096, quality: 'good' })
          : img.resize({ height: 4096, quality: 'good' });
      }
      return img.toDataURL();
    }
    let candidatePath = '';
    try {
      const fnBuf = clipboard.readBuffer('FileNameW');
      if (fnBuf && fnBuf.length >= 4 && fnBuf.length <= 4096) {
        const decoded = fnBuf.toString('utf16le');
        const zeroIdx = decoded.indexOf('\0');
        candidatePath = (zeroIdx >= 0 ? decoded.slice(0, zeroIdx) : decoded).trim();
      }
    } catch {}
    if (!candidatePath) {
      try {
        const uriLine = (clipboard.read('text/uri-list') || '').split(/\r?\n/).find((l) => l.trim().startsWith('file://'));
        if (uriLine) {
          const fileUrl = new URL(uriLine.trim());
          if (!fileUrl.host || fileUrl.host.toLowerCase() === 'localhost') {
            let p = decodeURIComponent(fileUrl.pathname);
            if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
            candidatePath = p;
          }
        }
      } catch {}
    }
    if (candidatePath && isSafeLocalImagePath(candidatePath)) {
      const normalizedPath = path.normalize(candidatePath);
      const ext = path.extname(normalizedPath).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        try {
          const st = await fs.lstat(normalizedPath);
          if (st.isFile() && !st.isSymbolicLink() && st.size >= 12 && st.size <= 30 * 1024 * 1024) {
            const buf = await fs.readFile(normalizedPath);
            const detectedMime = detectClipboardImageMime(buf);
            if (detectedMime && buf.length <= 30 * 1024 * 1024) {
              return `data:${detectedMime};base64,${buf.toString('base64')}`;
            }
          }
        } catch {}
      }
    }
    return null;
  });
  allowRenderer('desktop:write-clipboard-image', async (dataUrl) => {
    if (typeof dataUrl !== 'string' || !/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(dataUrl) || dataUrl.length > 45_000_000) {
      return false;
    }
    let img = nativeImage.createFromDataURL(dataUrl);
    if (!img || img.isEmpty()) return false;
    const sz = img.getSize();
    if (sz.width <= 0 || sz.height <= 0 || sz.width * sz.height > 64_000_000) return false;
    if (sz.width > 4096 || sz.height > 4096) {
      img = sz.width >= sz.height
        ? img.resize({ width: 4096, quality: 'good' })
        : img.resize({ height: 4096, quality: 'good' });
    }
    clipboard.writeImage(img);
    return true;
  });
  allowRenderer('desktop:max-credits',id=>{
    const links = {
      ultra:'https://github.com/maxpkg-dev/max-ultra-mcp/tree/v1.7.1',
      maxdrop:'https://github.com/jsiovn/maxdrop',
      blender:'https://www.blender.org/about/license/',
      zstandard:'https://github.com/indygreg/python-zstandard',
      gpl:'https://www.gnu.org/licenses/gpl-3.0.html',
    };
    if (Object.hasOwn(links,id)) return shell.openExternal(links[id]);
  });
  let isClosing = false;
  let closeApproved = false;
  let closeTimer = null;
  ipcMain.on('desktop:close-ready', async (event, saved) => {
    if (!window || event.sender !== window.webContents || !isClosing) return;
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    isClosing = false;
    if (saved === true) {
      await writeQueue;
      if (!window || event.sender !== window.webContents) return;
      closeApproved = true;
      window.close();
    }
  });

  const appSession = session.fromPartition('persist:yian-desktop');
  appSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const studioAction = permission === 'fullscreen' || permission === 'clipboard-sanitized-write' || permission === 'clipboard-read';
    if (permission === 'media' || (studioAction && contents === window?.webContents)) {
      const url = details?.requestingUrl || contents?.getURL?.() || '';
      try {
        if (origin && new URL(url).origin === origin) return callback(true);
      } catch {}
    }
    callback(false);
  });
  appSession.webRequest.onBeforeSendHeaders({ urls: [`${origin}/*`] }, (details, callback) => {
    if (details.webContentsId === window?.webContents.id && new URL(details.url).origin === origin) {
      details.requestHeaders['X-3SI-Desktop'] = token;
    }
    callback({ requestHeaders: details.requestHeaders });
  });
  function createWindow() {
    const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
    const appIconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'apps', 'desktop', 'assets', iconFile)
      : path.join(__dirname, 'assets', iconFile);
    Menu.setApplicationMenu(null);
    window = new BrowserWindow({
      width: 1440, height: 900, minWidth: 1100, minHeight: 760,
      title: '3SI', icon: appIconPath, backgroundColor: nativeTheme.shouldUseDarkColors ? '#151719' : '#f8f8f4', autoHideMenuBar: true,
      webPreferences: {
        session: appSession, preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        devTools: !app.isPackaged,
      },
    });
    window.setMenu(null);
    if (app.isPackaged) {
      window.webContents.on('before-input-event', (event, input) => {
        const key = String(input.key || '').toLowerCase();
        if (key === 'f12' || ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'))) {
          event.preventDefault();
        }
      });
    } else {
      window.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        const key = String(input.key || '').toLowerCase();
        if (key === 'f12' || ((input.control || input.meta) && input.shift && key === 'i')) {
          event.preventDefault();
          window.webContents.toggleDevTools();
        }
      });
      const devLogFile = path.join(__dirname, '../../logs/desktop-dev-console.log');
      window.webContents.on('console-message', (event, legacyLevel, legacyMessage, legacyLine, legacySource) => {
        const level = typeof event === 'object' && event !== null && 'level' in event ? event.level : legacyLevel;
        const message = typeof event === 'object' && event !== null && 'message' in event ? event.message : legacyMessage;
        const line = typeof event === 'object' && event !== null && 'lineNumber' in event ? event.lineNumber : legacyLine;
        const sourceId = typeof event === 'object' && event !== null && 'sourceId' in event ? event.sourceId : legacySource;
        fs.mkdir(path.dirname(devLogFile), { recursive: true })
          .then(() => fs.appendFile(devLogFile, `[${new Date().toISOString()}][${level}] ${message} (${sourceId}:${line})\n`))
          .catch(() => {});
      });
    }
    window.on('close', (event) => {
      if (closeApproved || window.webContents.isLoadingMainFrame() || window.webContents.isCrashed()) return;
      event.preventDefault();
      if (isClosing) return;
      isClosing = true;
      window.webContents.send('desktop:before-close');
      closeTimer = setTimeout(() => {
        closeTimer = null;
        isClosing = false;
        if (!window || window.isDestroyed()) return;
        closeApproved = true;
        window.close();
      }, 15_000);
      closeTimer.unref();
    });
    window.webContents.on('render-process-gone', () => { resetMax(); connectors?.disconnectAll(); });
    window.on('closed', () => { window = null; resetMax(); connectors?.disconnectAll(); });
    window.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== origin) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.loadURL(`${origin}/3d`).catch((error) => dialog.showErrorBox(isEnUI() ? 'Unable to Open Workbench' : '无法打开工作台', error.message));
  }
  createWindow();
}

app.setAppUserModelId('com.yian.threed');
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  sketchup.add(sketchUpTicket(process.argv));
  app.on('second-instance', (_event, args) => {
    sketchup.add(sketchUpTicket(args));
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(launch).catch((error) => {
    dialog.showErrorBox(isEnUI() ? 'Unable to Launch 3SI' : '无法启动 3SI', error.message);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    connectors?.close();
    void dccBridge?.close();
    backend?.close();
  });
}
