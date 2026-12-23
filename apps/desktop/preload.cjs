const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function invoke(channel, ...args) {
  const { value, error } = await ipcRenderer.invoke(channel, ...args);
  if (error) throw new Error(error);
  return value;
}

contextBridge.exposeInMainWorld('threesiDesktop', {
  ...(process.argv.includes('--local-survey') ? {
    survey: {
      list: () => invoke('survey:list'),
      load: () => invoke('survey:load'),
      save: note => invoke('survey:note', note),
    },
  } : {}),
  getSettings: () => invoke('desktop:settings'),
  getTrialStatus: () => invoke('desktop:trial-status'),
  getTrialUsage: () => invoke('desktop:trial-usage'),
  chargeTrialFeature: (body) => invoke('desktop:trial-charge-feature', body),
  sendTrialCode: (email) => invoke('desktop:trial-send-code', email),
  connectTrial: (purpose, input) => invoke('desktop:trial-connect', purpose, input),
  disconnectTrial: () => invoke('desktop:trial-disconnect'),
  skpFilePath: (file) => webUtils.getPathForFile(file),
  resolveSkpParent: (file) => invoke('desktop:skp-parent', webUtils.getPathForFile(file)),
  connectCodex: () => invoke('desktop:connect-codex'),
  disconnectCodex: () => invoke('desktop:disconnect-codex'),
  detectClaude: () => invoke('desktop:detect-claude'),
  disconnectClaude: () => invoke('desktop:disconnect-claude'),
  openClaudeUsage: () => invoke('desktop:claude-usage'),
  openCodeBuddyUsage: () => invoke('desktop:codebuddy-usage'),
  connectCodeBuddy: () => invoke('desktop:connect-codebuddy'),
  disconnectCodeBuddy: () => invoke('desktop:disconnect-codebuddy'),
  connectAntigravity: () => invoke('desktop:connect-antigravity'),
  disconnectAntigravity: () => invoke('desktop:disconnect-antigravity'),
  runAgentInstall: (id) => invoke('desktop:agent-install', id),
  openAgentLogin: (id) => invoke('desktop:agent-login', id),
  chooseAgentProgram: (id, reset) => invoke('desktop:agent-program', id, reset),
  setAgentModel: (id, model) => invoke('desktop:agent-model', id, model),
  openOfficialApiKeys: (kind) => invoke('desktop:official-api-keys', kind),
  onClaudeStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('desktop:claude-status', listener);
    return () => ipcRenderer.removeListener('desktop:claude-status', listener);
  },
  onAntigravityStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('desktop:antigravity-status', listener);
    return () => ipcRenderer.removeListener('desktop:antigravity-status', listener);
  },
  nextSketchUp: () => invoke('desktop:next-sketchup'),
  dismissSketchUp: (id, provider) => invoke('desktop:dismiss-sketchup', id, provider),
  chooseSketchUp: () => invoke('desktop:choose-sketchup'),
  setTheme: (theme) => invoke('desktop:set-theme', theme),
  setLocale: (locale) => invoke('desktop:set-locale', locale),
  saveService: (kind, input) => invoke('desktop:save-service', kind, input),
  saveImageService: (id, input) => invoke('desktop:save-image-service', id, input),
  setServiceAssignment: (purpose, choice) => invoke('desktop:set-service-assignment', purpose, choice),
  clearService: (kind) => invoke('desktop:clear-service', kind),
  openFolder: () => invoke('desktop:open-folder'),
  openSkillsFolder: () => invoke('desktop:open-skills-folder'),
  openPluginsFolder: () => invoke('desktop:open-plugins-folder'),
  installDccPlugins: () => invoke('desktop:install-dcc-plugins'),
  uninstallDccPlugins: () => invoke('desktop:uninstall-dcc-plugins'),
  checkForUpdates: () => invoke('desktop:check-updates'),
  downloadAndInstallUpdate: (url) => invoke('desktop:download-and-install-update', url),
  onUpdateProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:update-progress', listener);
    return () => ipcRenderer.removeListener('desktop:update-progress', listener);
  },
  openExternalUrl: (url) => invoke('desktop:open-external', url),
  submitFeedback: (payload) => invoke('desktop:submit-feedback', payload),
  chooseFolder: () => invoke('desktop:choose-folder'),
  resetFolder: () => invoke('desktop:reset-folder'),
  selectProjectParent: () => invoke('desktop:select-project-parent'),
  openProjectFolder: (id) => invoke('desktop:open-project-folder', id),
  openProjectFile: () => invoke('desktop:open-project-file'),
  onBeforeClose: (callback) => {
    const listener = async () => {
      let saved = false;
      try { saved = await callback(); } finally { ipcRenderer.send('desktop:close-ready', saved); }
    };
    ipcRenderer.on('desktop:before-close', listener);
    return () => ipcRenderer.removeListener('desktop:before-close', listener);
  },
});
