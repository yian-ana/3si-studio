const appShell = document.querySelector("#appShell");
const desktopCanvas = window.parent !== window && location.pathname === "/desktop-canvas/";
let desktopContext = null;
const desktopVideoQueries = new Set();
const projectHome = document.querySelector("#projectHome");
const projectGrid = document.querySelector("#projectGrid");
const projectCount = document.querySelector("#projectCount");
const projectImportInput = document.querySelector("#projectImportInput");
const authDock = document.querySelector("#authDock");
const authDockAvatar = document.querySelector("#authDockAvatar");
const authDockName = document.querySelector("#authDockName");
const authDockHint = document.querySelector("#authDockHint");
const authOverlay = document.querySelector("#authOverlay");
const authForm = document.querySelector("#authForm");
const authUsername = document.querySelector("#authUsername");
const authPassword = document.querySelector("#authPassword");
const authSubmit = document.querySelector("#authSubmit");
const authMessage = document.querySelector("#authMessage");
const threeWorkbenchFrame = document.querySelector(".three-workbench-frame");
const viewport = document.querySelector("#viewport");
const grid = document.querySelector("#grid");
const world = document.querySelector("#world");
const edgeLayer = document.querySelector("#edgeLayer");
const nodeMenu = document.querySelector("#nodeMenu");
const chatInput = document.querySelector("#chatInput");
const autoExecute = document.querySelector("#autoExecute");
const processing = document.querySelector("#processing");
const processingText = document.querySelector("#processingText");
const zoomLabel = document.querySelector("#zoomLabel");
const saveStateLabel = document.querySelector("#saveState");
const projectNameLabel = document.querySelector("#projectName");
const settingsModal = document.querySelector("#settingsModal");
const apiBaseUrlInput = document.querySelector("#apiBaseUrl");
const apiKeyStatusInput = document.querySelector("#apiKeyStatus");
const chatModelInput = document.querySelector("#chatModel");
const imageModelInput = document.querySelector("#imageModel");
const videoModelInput = document.querySelector("#videoModel");
const serviceSettingInputs = {
  chat: {
    baseUrl: document.querySelector("#chatApiBaseUrl"),
    apiKey: document.querySelector("#chatApiKey"),
    keyStatus: document.querySelector("#chatApiKeyStatus"),
    env: document.querySelector("#chatApiEnv"),
  },
  image: {
    baseUrl: document.querySelector("#imageApiBaseUrl"),
    apiKey: document.querySelector("#imageApiKey"),
    keyStatus: document.querySelector("#imageApiKeyStatus"),
    env: document.querySelector("#imageApiEnv"),
  },
  video: {
    baseUrl: document.querySelector("#videoApiBaseUrl"),
    apiKey: document.querySelector("#videoApiKey"),
    keyStatus: document.querySelector("#videoApiKeyStatus"),
    env: document.querySelector("#videoApiEnv"),
  },
};
const polishButton = document.querySelector("#polishButton");
const polishPriceHint = document.querySelector("#polishPriceHint");
const globalThemeStorageKey = "yian.magic.theme"; // 历史存储名，保留以免用户的主题设置丢失

function normalizeGlobalTheme(theme) {
  return theme === "white" ? "white" : "black";
}

function readGlobalTheme() {
  try {
    return normalizeGlobalTheme(localStorage.getItem(globalThemeStorageKey));
  } catch {
    return "black";
  }
}

function applyGlobalTheme(theme, { persist = false } = {}) {
  const nextTheme = normalizeGlobalTheme(theme);
  document.body.classList.toggle("magic-theme-black", nextTheme === "black");
  document.body.classList.toggle("magic-theme-white", nextTheme === "white");
  document.body.classList.toggle("dark", nextTheme === "black");
  if (persist) {
    try {
      localStorage.setItem(globalThemeStorageKey, nextTheme);
    } catch {
      // Theme persistence is best-effort only.
    }
  }
  return nextTheme;
}

function toggleGlobalTheme() {
  return applyGlobalTheme(readGlobalTheme() === "black" ? "white" : "black", { persist: true });
}

applyGlobalTheme(readGlobalTheme());

const contextMenu = document.createElement("div");
contextMenu.className = "context-menu";
contextMenu.hidden = true;
document.body.append(contextMenu);
const marqueeSelection = document.createElement("div");
marqueeSelection.className = "marquee-selection";
marqueeSelection.hidden = true;
document.body.append(marqueeSelection);

const billingDialog = document.createElement("dialog");
billingDialog.className = "billing-dialog";
billingDialog.innerHTML = `
  <div class="billing-shell">
    <div class="billing-head">
      <div>
        <span>当前积分</span>
        <strong id="billingBalance">0</strong>
      </div>
      <button class="icon-button" data-billing-close aria-label="关闭">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </button>
    </div>
    <div class="billing-error" id="billingError" hidden></div>
    <section class="billing-section">
      <h3>积分明细</h3>
      <div class="billing-list" id="billingEntries"></div>
    </section>
    <section class="billing-section">
      <h3>充值订单</h3>
      <div class="billing-list" id="rechargeOrders"></div>
    </section>
  </div>
`;
document.body.append(billingDialog);
const billingBalance = billingDialog.querySelector("#billingBalance");
const billingEntries = billingDialog.querySelector("#billingEntries");
const rechargeOrders = billingDialog.querySelector("#rechargeOrders");
const billingError = billingDialog.querySelector("#billingError");
billingDialog.querySelector("[data-billing-close]").addEventListener("click", () => billingDialog.close());
billingDialog.addEventListener("click", (event) => {
  if (event.target === billingDialog) billingDialog.close();
});

const templatePanel = document.createElement("aside");
templatePanel.className = "template-panel";
templatePanel.hidden = true;
templatePanel.innerHTML = `
  <div class="template-panel-head">
    <div>
      <span class="template-eyebrow">模板库</span>
      <h2>工作流模板</h2>
    </div>
        <button class="icon-button template-close" data-action="close-template-panel" title="关闭" aria-label="关闭">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
    </button>
  </div>
  <div class="template-panel-actions">
    <button class="primary-small" data-action="save-workflow-template">保存当前</button>
    <button class="ghost-small" data-action="export-workflow-json">导出 JSON</button>
  </div>
  <div class="template-drop-zone" id="templateDropZone">
    <strong>拖入 JSON</strong>
    <span>加载工作流</span>
  </div>
  <div class="template-section-title">
    <span>模板分组</span>
    <button data-action="add-template-category">新建分组</button>
  </div>
  <div class="template-categories" id="templateCategories"></div>
  <div class="template-section-title">
    <span id="templateListTitle">模板</span>
  </div>
  <div class="template-list" id="templateList"></div>
`;
document.querySelector(".canvas-area").append(templatePanel);

const templateCategories = templatePanel.querySelector("#templateCategories");
const templateList = templatePanel.querySelector("#templateList");
const templateListTitle = templatePanel.querySelector("#templateListTitle");

const dropOverlay = document.createElement("div");
dropOverlay.className = "drop-overlay";
dropOverlay.hidden = true;
dropOverlay.innerHTML = `<div>释放以导入工作流 JSON</div>`;
document.body.append(dropOverlay);

const imagePreviewDialog = document.createElement("dialog");
imagePreviewDialog.className = "image-preview-dialog";
imagePreviewDialog.innerHTML = `
  <div class="image-preview-shell">
    <div class="image-preview-head">
      <strong class="image-preview-title">图片预览<span class="image-preview-meta"></span></strong>
      <div>
        <button class="ghost-small" data-preview-action="out" aria-label="缩小">−</button>
        <button class="ghost-small" data-preview-action="fit" title="适应窗口">100%</button>
        <button class="ghost-small" data-preview-action="in" aria-label="放大">+</button>
        <button class="ghost-small" data-preview-action="copy">复制图片</button>
        <button class="ghost-small" data-preview-action="save">保存图片</button>
        <button class="icon-button" data-preview-action="close" aria-label="关闭">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </div>
    <div class="image-preview-stage">
      <img alt="图片预览" draggable="false">
    </div>
  </div>
`;
document.body.append(imagePreviewDialog);
const imagePreviewImg = imagePreviewDialog.querySelector("img");
const imagePreviewMeta = imagePreviewDialog.querySelector(".image-preview-meta");

const textPreviewDialog = document.createElement("dialog");
textPreviewDialog.className = "text-preview-dialog";
textPreviewDialog.innerHTML = `
  <div class="text-preview-shell">
    <div class="text-preview-head">
      <strong>文本预览</strong>
      <button class="icon-button" data-text-preview-action="close" aria-label="关闭">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </button>
    </div>
    <textarea aria-label="放大编辑文本"></textarea>
  </div>
`;
document.body.append(textPreviewDialog);
const textPreviewInput = textPreviewDialog.querySelector("textarea");
let textPreviewNodeId = null;

const imageCropDialog = document.createElement("dialog");
imageCropDialog.className = "image-crop-dialog";
imageCropDialog.innerHTML = `
  <div class="image-crop-shell">
    <div class="image-crop-head">
      <strong>裁切图片</strong>
      <div class="crop-mode-tabs" role="group" aria-label="裁切模式">
        <button type="button" class="active" data-crop-mode="free">自由裁切</button>
        <button type="button" data-crop-mode="storyboard">分镜裁切</button>
      </div>
      <div class="crop-grid-controls" id="cropGridControls" hidden>
        <label>行<select id="cropRows">${[1, 2, 3].map((value) => `<option>${value}</option>`).join("")}</select></label>
        <label>列<select id="cropCols">${[1, 2, 3].map((value) => `<option>${value}</option>`).join("")}</select></label>
      </div>
      <div class="crop-actions">
        <button type="button" class="ghost-small" data-crop-action="cancel">取消</button>
        <button type="button" class="send-button" data-crop-action="apply">生成裁切节点</button>
      </div>
    </div>
    <div class="image-crop-stage">
      <div class="crop-frame" id="cropFrame">
        <img id="cropImage" alt="裁切图片">
        <div class="crop-selection" id="cropSelection">
          <div class="crop-grid" id="cropGrid"></div>
          <button type="button" class="crop-handle crop-nw" data-crop-handle="nw" aria-label="左上调整"></button>
          <button type="button" class="crop-handle crop-ne" data-crop-handle="ne" aria-label="右上调整"></button>
          <button type="button" class="crop-handle crop-sw" data-crop-handle="sw" aria-label="左下调整"></button>
          <button type="button" class="crop-handle crop-se" data-crop-handle="se" aria-label="右下调整"></button>
        </div>
      </div>
    </div>
  </div>
`;
document.body.append(imageCropDialog);
const cropFrame = imageCropDialog.querySelector("#cropFrame");
const cropImage = imageCropDialog.querySelector("#cropImage");
const cropSelection = imageCropDialog.querySelector("#cropSelection");
const cropGrid = imageCropDialog.querySelector("#cropGrid");
const cropGridControls = imageCropDialog.querySelector("#cropGridControls");
const cropRowsInput = imageCropDialog.querySelector("#cropRows");
const cropColsInput = imageCropDialog.querySelector("#cropCols");

const projectModeDialog = document.createElement("dialog");
projectModeDialog.className = "project-mode-dialog";
projectModeDialog.innerHTML = `
  <form method="dialog" class="project-mode-shell">
    <div class="project-mode-head">
      <div>
        <strong>新建项目</strong>
        <span>选择项目类型，项目会保存到对应功能区。</span>
      </div>
      <button type="button" class="icon-button" data-project-mode-action="cancel" aria-label="关闭">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </button>
    </div>
    <div class="project-mode-body">
      <label class="project-mode-field">
        <span>项目名称</span>
        <input type="text" maxlength="80" value="未命名项目" data-project-mode-name>
      </label>
      <div class="project-mode-options" role="radiogroup" aria-label="项目模式">
        <button type="button" class="project-mode-option active" data-project-mode="canvas" aria-checked="true" role="radio">
          <strong>画布模式</strong>
          <span>在上方无限画布项目区创建。</span>
        </button>
        <button type="button" class="project-mode-option" data-project-mode="3d" aria-checked="false" role="radio">
          <strong>3D AI 模式</strong>
          <span>在下方 3D AI 项目区创建。</span>
        </button>
      </div>
      <label class="project-mode-field">
        <span>项目类型 API</span>
        <select data-project-api-connection></select>
        <small data-project-api-hint>由管理员在后台按类型统一配置</small>
      </label>
    </div>
    <div class="project-mode-actions">
      <button type="button" class="ghost-small" data-project-mode-action="cancel">取消</button>
      <button type="submit" class="send-button">创建项目</button>
    </div>
  </form>
`;
document.body.append(projectModeDialog);
const projectModeNameInput = projectModeDialog.querySelector("[data-project-mode-name]");
const projectApiConnectionSelect = projectModeDialog.querySelector("[data-project-api-connection]");
const projectApiHint = projectModeDialog.querySelector("[data-project-api-hint]");
const projectApiField = projectModeDialog.querySelector(".project-mode-field");
let pendingProjectMode = "canvas";

const storageKey = "my-infinite-canvas-static:v1";
const templateStorageKey = "my-infinite-canvas-templates:v1";
const modelDefaultsStorageKey = "my-infinite-canvas-model-defaults:v1";
const projectStorageKey = "my-infinite-canvas-projects:v1";

async function logout() {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } finally {
    currentUser = null;
    projectLibrary = { activeProjectId: null, projects: [] };
    threeProjectSummaries = [];
    pricingByKey = new Map();
    pricingLoadFailed = false;
    updateAuthUi();
    updatePricingUi();
    navigateToHome({ persist: false, replace: true });
    showToast("已退出登录");
  }
}

async function apiJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "请求失败");
  return data;
}

async function loadCurrentUser() {
  const data = await apiJson("/api/auth/me");
  currentUser = data.user || null;
  updateAuthUi();
  updatePricingUi();
  return currentUser;
}

function updateAuthUi() {
  document.body.classList.toggle("logged-out", !currentUser);
  document.querySelectorAll("[data-admin-only]").forEach((entry) => {
    entry.hidden = currentUser?.role !== "admin";
  });
  document.querySelectorAll('[data-action="logout"], .points-button').forEach((entry) => {
    entry.hidden = !currentUser;
  });
  updatePointsButtons(currentUser?.balancePoints || 0);
  if (!authDock) return;
  const username = currentUser?.username || "登录";
  authDock.hidden = false;
  authDock.dataset.action = currentUser ? "billing" : "login";
  authDockAvatar.textContent = currentUser ? username.slice(0, 1).toUpperCase() : "";
  authDockName.textContent = username;
  authDockHint.textContent = currentUser ? `积分 ${Number(currentUser.balancePoints || 0)}` : "点击登录账号";
}

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.authMode === authMode);
  });
  authSubmit.textContent = authMode === "login" ? "登录" : "注册";
  authMessage.textContent = pendingAuthMessage;
  authMessage.classList.remove("ok");
}

function openAuthDialog(mode = "login", message = "") {
  pendingAuthMessage = message;
  setAuthMode(mode);
  authOverlay.hidden = false;
  authUsername.focus();
}

function closeAuthDialog() {
  authOverlay.hidden = true;
  pendingAuthMessage = "";
  authMessage.textContent = "";
  authMessage.classList.remove("ok");
}

function requireAuth(message = "登录后才能继续操作") {
  if (desktopCanvas) return true;
  if (currentUser) return true;
  openAuthDialog("login", message);
  return false;
}

async function refreshAuthenticatedWorkspace({ syncRoute = false } = {}) {
  await loadCurrentUser();
  if (!currentUser) return;
  await loadPricing();
  projectLibrary = await loadServerCanvasProjectLibrary();
  threeProjectSummaries = await loadThreeProjectSummaries();
  if (syncRoute) syncRouteToView({ persist: false, replace: true });
}

async function loadPricing() {
  try {
    const data = await apiJson("/api/pricing");
    pricingByKey = new Map((data.pricing || []).map((rule) => [rule.key, Number(rule.pricePoints || 0)]));
    pricingLoadFailed = false;
  } catch {
    pricingByKey = new Map();
    pricingLoadFailed = true;
  }
  updatePricingUi();
}

async function refreshCurrentUserAfterCharge() {
  if (desktopCanvas) return;
  try {
    await loadCurrentUser();
    if (!appShell.hidden) render();
  } catch {
    // Session-level auth handling is already covered by protected routes.
  }
}

async function showBilling() {
  billingError.hidden = true;
  billingError.textContent = "";
  billingBalance.textContent = String(currentUser?.balancePoints || 0);
  billingEntries.innerHTML = `<div class="billing-empty">正在读取积分明细...</div>`;
  rechargeOrders.innerHTML = `<div class="billing-empty">正在读取充值订单...</div>`;
  if (!billingDialog.open) billingDialog.showModal();
  try {
    const data = await apiJson("/api/billing/me");
    currentUser = data.user || currentUser;
    updatePointsButtons(currentUser?.balancePoints || 0);
    updatePricingUi();
    if (!appShell.hidden) render();
    renderBillingDialog(data);
  } catch (error) {
    billingError.textContent = error.message || "账单读取失败";
    billingError.hidden = false;
    billingEntries.innerHTML = `<div class="billing-empty">暂无积分明细</div>`;
    rechargeOrders.innerHTML = `<div class="billing-empty">暂无充值订单</div>`;
  }
}

function priceFor(kind) {
  return pricingByKey.has(kind) ? Number(pricingByKey.get(kind) || 0) : null;
}

function canAfford(kind) {
  if (desktopCanvas) return true;
  const price = priceFor(kind);
  if (price === null) return true;
  if (currentUser?.role === "admin") return true;
  return Number(currentUser?.balancePoints || 0) >= price;
}

function priceHint(kind) {
  if (desktopCanvas) return "";
  const price = priceFor(kind);
  if (pricingLoadFailed) return `<span class="price-hint warning">积分读取失败</span>`;
  if (price === null) return `<span class="price-hint">读取积分...</span>`;
  if (!canAfford(kind)) return `<span class="price-hint danger">余额不足，需 ${price} 积分</span>`;
  return `<span class="price-hint">需 ${price} 积分</span>`;
}

function paidDisabledAttr(kind) {
  return canAfford(kind) ? "" : " disabled";
}

function updatePricingUi() {
  if (polishPriceHint) {
    const price = priceFor("text_polish");
    polishPriceHint.className = `price-hint${pricingLoadFailed ? " warning" : !canAfford("text_polish") ? " danger" : ""}`;
    polishPriceHint.textContent = pricingLoadFailed ? "积分读取失败" : price === null ? "读取积分..." : !canAfford("text_polish") ? `余额不足，需 ${price} 积分` : `需 ${price} 积分`;
  }
  if (polishButton) polishButton.disabled = !canAfford("text_polish");
}

function paidActionKind(action) {
  if (action === "polish" || action === "run-llm") return "text_polish";
  if (action === "generate-image" || action === "replace-image") return "image_generation";
  if (action === "generate-video") return "video_generation";
  return null;
}

function guardPaidAction(kind) {
  if (!kind || canAfford(kind)) return true;
  showToast("积分不足，请联系管理员充值");
  return false;
}

function updatePointsButtons(balancePoints) {
  document.querySelectorAll(".points-button").forEach((button) => {
    button.textContent = `积分 ${Number(balancePoints || 0)}`;
  });
}

function renderBillingDialog(data) {
  const user = data.user || {};
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const orders = entries.filter((entry) => entry.type === "manual" && Number(entry.amountPoints || 0) > 0);
  billingBalance.textContent = String(Number(user.balancePoints || 0));
  billingEntries.innerHTML = entries.length
    ? entries.slice(0, 80).map(renderBillingEntry).join("")
    : `<div class="billing-empty">暂无积分明细</div>`;
  rechargeOrders.innerHTML = orders.length
    ? orders.slice(0, 40).map(renderBillingEntry).join("")
    : `<div class="billing-empty">暂无充值订单</div>`;
}

function renderBillingEntry(entry) {
  const amount = Number(entry.amountPoints || 0);
  const amountClass = amount >= 0 ? "positive" : "negative";
  const amountText = `${amount >= 0 ? "+" : ""}${amount}`;
  return `
    <article class="billing-entry">
      <div>
        <strong>${billingTypeLabel(entry)}</strong>
        <span>${new Date(entry.createdAt).toLocaleString()}</span>
        <p>${entry.description || "无说明"}</p>
      </div>
      <div class="billing-entry-points">
        <strong class="${amountClass}">${amountText}</strong>
        <span>余额 ${Number(entry.balanceAfterPoints || 0)}</span>
      </div>
    </article>
  `;
}

function billingTypeLabel(entry) {
  if (entry.type === "manual") return Number(entry.amountPoints || 0) >= 0 ? "充值" : "管理员扣除";
  if (entry.type === "usage_debit") return "AI 扣费";
  if (entry.type === "usage_refund") return "失败退款";
  return entry.type || "流水";
}

async function loadServerCanvasProjectLibrary() {
  const data = await apiJson("/api/projects?kind=canvas&includeWorkspace=1");
  const projects = (data.projects || []).map((project) => ({
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    workflow: sanitizeWorkflowState(project.workspace || {}, { allowEmpty: true }),
  }));
  return {
    activeProjectId: data.activeProjectId || projects[0]?.id || null,
    projects,
  };
}

async function saveServerCanvasProject(project) {
  if (!project) return null;
  return apiJson(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: "PUT",
    body: JSON.stringify({
      id: project.id,
      kind: "canvas",
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      taskCount: project.workflow?.nodes?.length || 0,
      workspace: project.workflow,
    }),
  });
}

async function deleteServerCanvasProject(projectId) {
  await apiJson(`/api/projects/${encodeURIComponent(projectId)}`, { method: "DELETE" });
}

async function setServerActiveCanvasProject(projectId) {
  await apiJson("/api/projects/active", {
    method: "POST",
    body: JSON.stringify({ kind: "canvas", projectId }),
  });
}
const threeProjectDatabaseName = "yian-camera-workbench"; // 历史数据库名，保留以免本地数据丢失
const threeProjectDatabaseVersion = 1;
const threeProjectsStore = "projects";
const threeAssetsStore = "assets";
const threeMetaStore = "meta";
const threeActiveProjectKey = "active-project-id";
const imageAssetPrefix = "idb-image:";
const transparentPixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const backendOrigin = location.origin;
let imageAssetDbPromise = null;
const imageAssetObjectUrls = new Map();
const backendConfig = {
  baseUrl: "https://api.openai.com/v1",
  configured: false,
  chatModel: "gpt-4o",
  imageModel: "gpt-image-2",
  videoModel: "veo-3.1-fast-generate-preview",
  services: {
    chat: { configured: false, baseUrl: "https://api.openai.com/v1", model: "gpt-4o", apiKeyEnv: "OPENAI_API_KEY", baseUrlEnv: "OPENAI_BASE_URL", modelEnv: "CHAT_MODEL" },
    image: { configured: false, baseUrl: "https://api.openai.com/v1", model: "gpt-image-2", apiKeyEnv: "OPENAI_API_KEY", baseUrlEnv: "OPENAI_BASE_URL", modelEnv: "IMAGE_MODEL" },
    video: { configured: false, baseUrl: "https://api.openai.com/v1", model: "veo-3.1-fast-generate-preview", apiKeyEnv: "OPENAI_API_KEY", baseUrlEnv: "OPENAI_BASE_URL", modelEnv: "VIDEO_MODEL" },
  },
};
const modelCatalog = {
  chat: [
    ["gpt-4o", "GPT-4o"],
    ["gpt-4o-mini", "GPT-4o mini"],
    ["deepseek-reasoner", "DeepSeek Reasoner"],
    ["deepseek-v4-flash", "DeepSeek V4 Flash"],
    ["deepseek-v4-pro", "DeepSeek V4 Pro"],
  ],
  image: [
    ["gemini-3.1-flash-image", "NanoBanana 2"],
    ["gemini-3-pro-image", "NanoBanana Pro"],
    ["gemini-2.5-flash-image", "NanoBanana"],
    ["doubao-seedream-4-5-251128", "Seedream 4.5"],
    ["gpt-image-1", "GPT Image"],
    ["flux-kontext", "Flux Kontext"],
  ],
  video: [
    ["veo-3.1-fast-generate-preview", "Veo 3.1 Fast"],
    ["veo-3.1-generate-preview", "Veo 3.1"],
    ["veo-3.1-lite-generate-preview", "Veo 3.1 Lite"],
  ],
};
const nodeSizes = {
  text: { width: 260, height: 210 },
  llmConfig: { width: 300, height: 260 },
  imageConfig: { width: 300, height: 260 },
  image: { width: 260, height: 350 },
  imageCompare: { width: 560, height: 430 },
  videoConfig: { width: 300, height: 250 },
  video: { width: 300, height: 250 },
  floorplanPanel: { width: 356, height: 510 },
};

let modelDefaults = loadModelDefaults();
let state = loadState();
let selectedNodeId = state.nodes[0]?.id ?? null;
let selectedNodeIds = new Set(selectedNodeId ? [selectedNodeId] : []);
let selectedEdgeId = null;
let drag = null;
let marquee = null;
let pendingConnection = null;
let connectionDrag = null;
let connectionPreviewPoint = null;
let contextMenuState = null;
let undoHistory = [];
let future = [];
let templateLibrary = loadTemplateLibrary();
let projectLibrary = loadProjectLibrary();
let threeProjectSummaries = [];
let pricingByKey = new Map();
let pricingLoadFailed = false;
let threeProjectDbPromise = null;
let currentUser = null;
let authMode = "login";
let pendingAuthMessage = "";
let serverProjectSaveTimer = null;
let externalDragDepth = 0;
let previewImageSource = "";
let cropState = null;
let imageEditorState = null;
let lastCanvasPointerClient = null;
let scheduledSaveTimer = 0;
let transformRaf = 0;
const nodeDomMap = new Map();
const renderedNodeSizeCache = new Map();
const edgeDomMap = new Map();

function defaultState() {
  const textId = makeId();
  const imageConfigId = makeId();
  const imageId = makeId();
  const videoConfigId = makeId();
  const videoId = makeId();

  return {
    view: { x: 260, y: 130, zoom: 1 },
    theme: "light",
    nodes: [
      {
        id: textId,
        type: "text",
        position: { x: 80, y: 120 },
        data: { label: "提示词", content: "一只穿着雨衣的白色小猫，站在霓虹街角，电影感灯光，细节丰富。" },
      },
      {
        id: imageConfigId,
        type: "imageConfig",
        position: { x: 430, y: 110 },
        data: { label: "文生图", model: getDefaultModel("image"), quality: "1K", size: "2048x2048", executed: true },
      },
      {
        id: imageId,
        type: "image",
        position: { x: 810, y: 80 },
        data: { label: "图像生成结果", model: getDefaultModel("image"), url: true, gradient: "linear-gradient(135deg, #22d3ee, #6366f1 45%, #facc15)" },
      },
      {
        id: videoConfigId,
        type: "videoConfig",
        position: { x: 430, y: 430 },
        data: { label: "视频生成", model: getDefaultModel("video"), ratio: "16:9", duration: 5, executed: true },
      },
      {
        id: videoId,
        type: "video",
        position: { x: 810, y: 430 },
        data: { label: "视频生成结果", model: getDefaultModel("video"), url: true, gradient: "linear-gradient(135deg, #111827, #2563eb 55%, #f97316)" },
      },
    ],
    edges: [
      { id: makeId(), source: textId, target: imageConfigId, type: "promptOrder", data: { label: "提示词 1" } },
      { id: makeId(), source: imageConfigId, target: imageId, type: "output", data: { label: "输出" } },
      { id: makeId(), source: textId, target: videoConfigId, type: "promptOrder", data: { label: "提示词" } },
      { id: makeId(), source: imageId, target: videoConfigId, type: "imageRole", data: { label: "首帧" } },
      { id: makeId(), source: videoConfigId, target: videoId, type: "output", data: { label: "输出" } },
    ],
    groups: [],
  };
}

function makeId() {
  return crypto.randomUUID ? crypto.randomUUID() : `node-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadState() {
  try {
    const saved = localStorage.getItem(storageKey);
    const next = saved ? JSON.parse(saved) : defaultState();
    return normalizeState(next);
  } catch {
    return defaultState();
  }
}

function normalizeState(next) {
  return {
    ...next,
    groups: Array.isArray(next.groups) ? next.groups : [],
  };
}

function loadModelDefaults() {
  try {
    const saved = JSON.parse(localStorage.getItem(modelDefaultsStorageKey) || "null");
    return {
      chat: normalizeModelValue("chat", saved?.chat),
      image: normalizeModelValue("image", saved?.image),
      video: normalizeModelValue("video", saved?.video),
    };
  } catch {
    return {};
  }
}

function saveModelDefaults() {
  safeLocalStorageSet(modelDefaultsStorageKey, JSON.stringify(modelDefaults));
}

function getDefaultModel(kind) {
  if (desktopCanvas) return "";
  const backendKey = `${kind}Model`;
  return normalizeModelValue(kind, modelDefaults[kind] || backendConfig.services?.[kind]?.model || backendConfig[backendKey] || modelCatalog[kind]?.[0]?.[0]);
}

function normalizeModelValue(kind, value) {
  if (!value) return "";
  const current = String(value);
  const match = modelCatalog[kind]?.find(([modelValue, label]) => modelValue === current || label === current);
  return match?.[0] || current;
}

function modelOptions(kind, current) {
  if (desktopCanvas) return desktopModelOptions(kind, current);
  const selected = normalizeModelValue(kind, current || getDefaultModel(kind));
  const pairs = [...(modelCatalog[kind] || [])];
  if (selected && !pairs.some(([value, label]) => value === selected || label === selected)) {
    pairs.unshift([selected, selected]);
  }
  return optionPairs(pairs, selected);
}

function setModelDefault(kind, value) {
  modelDefaults = {
    ...modelDefaults,
    [kind]: normalizeModelValue(kind, value),
  };
  saveModelDefaults();
  showToast("默认模型已更新");
}

async function loadBackendStatus() {
  try {
    const projectId = projectLibrary?.activeProjectId || "";
    const response = await fetch(apiUrl(`/api/status${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const next = await response.json();
    Object.assign(backendConfig, next);
    backendConfig.services = {
      ...backendConfig.services,
      ...(next.services || {}),
    };
    syncCanvasImageModelFromBackend();
  } catch {
    backendConfig.configured = false;
  }
}

function canvasImageModelOptions(node, hasReferences) {
  if (desktopCanvas) return desktopModelOptions(hasReferences ? "edit" : "generate", node.data.model);
  const model = normalizeModelValue("image", backendConfig.services?.image?.model) || getDefaultModel("image");
  const catalogItem = modelCatalog.image.find(([value]) => value === model);
  return optionPairs([[model, catalogItem?.[1] || model]], model);
}

function normalizeCanvasImageQuality(value, allowed = null, fallback = "2K") {
  const quality = String(value || "").toUpperCase();
  const normalized = quality === "8K" ? "8K" : quality === "4K" ? "4K" : (quality === "2K" || quality.includes("高清") ? "2K" : "1K");
  if (Array.isArray(allowed) && allowed.length) {
    if (allowed.includes(normalized)) return normalized;
    if (allowed.includes(fallback)) return fallback;
    return allowed[0];
  }
  return normalized;
}

function desktopModelCapabilities(kind, modelKey) {
  const opt = desktopServiceOption(kind, modelKey);
  if (opt?.capabilities) return opt.capabilities;
  return ImageMetadata.getModelCapabilities(opt?.choice?.model || modelKey, opt?.protocol || "", kind === "video" ? "video" : "image");
}

function syncCanvasImageModelFromBackend() {
  const backendModel = normalizeModelValue("image", backendConfig.services?.image?.model || backendConfig.imageModel);
  if (!backendModel) return;

  modelDefaults = { ...modelDefaults, image: backendModel };
  saveModelDefaults();

  state.nodes = state.nodes.map((node) => (
    node.type === "imageConfig"
      ? { ...node, data: { ...node.data, model: backendModel, quality: normalizeCanvasImageQuality(node.data.quality) } }
      : node
  ));
  saveState();
}

function syncApiSettingsForm() {
  apiBaseUrlInput.value = backendConfig.baseUrl;
  apiKeyStatusInput.value = getServiceStatusSummary();
  chatModelInput.innerHTML = modelOptions("chat", getDefaultModel("chat"));
  imageModelInput.innerHTML = modelOptions("image", getDefaultModel("image"));
  videoModelInput.innerHTML = modelOptions("video", getDefaultModel("video"));
  syncAdvancedServiceSettings();
}

function getServiceStatusSummary() {
  const services = ["chat", "image", "video"].map((kind) => backendConfig.services?.[kind]).filter(Boolean);
  const readyCount = services.filter((service) => service.configured).length;
  if (readyCount === services.length) return "文本/图像/视频均已配置";
  if (readyCount > 0) return `已配置 ${readyCount}/${services.length} 个服务`;
  return "后端未配置 API Key";
}

function syncAdvancedServiceSettings() {
  Object.entries(serviceSettingInputs).forEach(([kind, controls]) => {
    const service = backendConfig.services?.[kind] || {};
    if (controls.baseUrl) controls.baseUrl.value = service.baseUrl || backendConfig.baseUrl || "";
    if (controls.apiKey) controls.apiKey.value = "";
    if (controls.keyStatus) controls.keyStatus.value = service.configured ? `已配置${service.apiKeyEnv || "API_KEY"}` : `未配置${service.apiKeyEnv || "API_KEY"}`;
    if (controls.env) controls.env.textContent = `${service.baseUrlEnv || "OPENAI_BASE_URL"} / ${service.apiKeyEnv || "OPENAI_API_KEY"} / ${service.modelEnv || ""}`;
  });
}

async function saveApiSettings() {
  const body = {
    baseUrl: apiBaseUrlInput.value.trim(),
    services: {},
  };

  Object.entries(serviceSettingInputs).forEach(([kind, controls]) => {
    body.services[kind] = {
      baseUrl: controls.baseUrl?.value.trim() || apiBaseUrlInput.value.trim(),
      apiKey: controls.apiKey?.value.trim() || undefined,
      model: getDefaultModel(kind),
    };
  });

  const response = await apiFetch("/api/settings", {
    method: "POST",
    body: JSON.stringify(body),
  });
  Object.assign(backendConfig, response);
  backendConfig.services = {
    ...backendConfig.services,
    ...(response.services || {}),
  };
  syncApiSettingsForm();
  settingsModal.close();
  showToast("API 设置已保存到后端");
}

function saveState() {
  if (scheduledSaveTimer) {
    clearTimeout(scheduledSaveTimer);
    scheduledSaveTimer = 0;
  }
  if (desktopCanvas) {
    desktopContext?.save({ ...state, templates: templateLibrary });
    return;
  }
  const stateSaved = safeLocalStorageSet(storageKey, JSON.stringify(state));
  const projectSaved = saveActiveProjectState();
  saveStateLabel.textContent = stateSaved && projectSaved !== false ? "本地已保存" : "本地保存失败";
}

function scheduleSaveState(delayMs = 240) {
  if (scheduledSaveTimer) clearTimeout(scheduledSaveTimer);
  scheduledSaveTimer = setTimeout(() => {
    scheduledSaveTimer = 0;
    saveState();
  }, delayMs);
}

function flushScheduledSaveState() {
  if (!scheduledSaveTimer) return;
  clearTimeout(scheduledSaveTimer);
  scheduledSaveTimer = 0;
  saveState();
}

window.addEventListener("pagehide", flushScheduledSaveState);
window.addEventListener("blur", flushScheduledSaveState);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushScheduledSaveState();
});

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn(`Failed to save ${key}`, error);
    return false;
  }
}

function snapshot() {
  return JSON.stringify({ nodes: state.nodes, edges: state.edges, groups: state.groups, view: state.view, theme: state.theme });
}

function commitHistory() {
  undoHistory.push(snapshot());
  if (undoHistory.length > 60) undoHistory.shift();
  future = [];
}

function restore(serialized) {
  const next = JSON.parse(serialized);
  state = { ...state, ...next };
  setSelectedNodes(state.nodes[0]?.id ? [state.nodes[0].id] : []);
  applyTheme();
  saveState();
  render();
}

function loadTemplateLibrary() {
  try {
    return normalizeTemplateLibrary(JSON.parse(localStorage.getItem(templateStorageKey) || "null"));
  } catch {
    return normalizeTemplateLibrary(null);
  }
}

function normalizeTemplateLibrary(next) {
  const fallbackId = "general";
  const categories = Array.isArray(next?.categories) && next.categories.length
    ? next.categories
    : [{ id: fallbackId, name: "通用模板" }];
  const normalizedCategories = categories.map((category) => ({
    id: category.id || makeId(),
    name: category.name || "未命名分组",
  }));
  const categoryIds = new Set(normalizedCategories.map((category) => category.id));
  const firstCategoryId = normalizedCategories[0].id;
  const templates = Array.isArray(next?.templates)
    ? next.templates
        .filter((template) => template?.workflow)
        .map((template) => ({
          id: template.id || makeId(),
          name: template.name || "未命名模板",
          categoryId: categoryIds.has(template.categoryId) ? template.categoryId : firstCategoryId,
          createdAt: template.createdAt || new Date().toISOString(),
          updatedAt: template.updatedAt || template.createdAt || new Date().toISOString(),
          workflow: sanitizeWorkflowState(template.workflow, { allowEmpty: true }),
        }))
    : [];

  return {
    activeCategoryId: categoryIds.has(next?.activeCategoryId) ? next.activeCategoryId : firstCategoryId,
    categories: normalizedCategories,
    templates,
  };
}

function saveTemplateLibrary() {
  if (desktopCanvas) { saveState(); return true; }
  return safeLocalStorageSet(templateStorageKey, JSON.stringify(templateLibrary));
}

function getActiveTemplateCategory() {
  return templateLibrary.categories.find((category) => category.id === templateLibrary.activeCategoryId) || templateLibrary.categories[0];
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function cloneWorkflowState() {
  return cloneJson({
    nodes: state.nodes,
    edges: state.edges,
    groups: state.groups,
    view: state.view,
    theme: state.theme,
  });
}

function sanitizeWorkflowState(workflow, options = {}) {
  const source = workflow || {};
  const nodes = Array.isArray(source.nodes)
    ? source.nodes
        .filter((node) => node?.id && nodeSizes[node.type])
        .map((node) => ({
          id: String(node.id),
          type: node.type,
          position: {
            x: Number.isFinite(Number(node.position?.x)) ? Number(node.position.x) : 80,
            y: Number.isFinite(Number(node.position?.y)) ? Number(node.position.y) : 80,
          },
          data: typeof node.data === "object" && node.data ? cloneJson(node.data) : {},
        }))
    : [];

  if (!nodes.length && !options.allowEmpty) throw new Error("JSON 中没有可加载的节点");

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = Array.isArray(source.edges)
    ? source.edges
        .flatMap((edge) => {
          const sourceId = String(edge?.source || "");
          const targetId = String(edge?.target || "");
          if (!sourceId || !targetId || !nodeIds.has(sourceId) || !nodeIds.has(targetId)) return [];
          return [{
            id: edge.id || makeId(),
            source: sourceId,
            target: targetId,
            type: edge.type || "default",
            data: typeof edge.data === "object" && edge.data ? cloneJson(edge.data) : {},
          }];
        })
    : [];
  const groups = Array.isArray(source.groups)
    ? source.groups
        .map((group) => ({
          id: group.id || makeId(),
          label: group.label || "未命名群组",
          nodeIds: Array.isArray(group.nodeIds) ? group.nodeIds.map(String).filter((id) => nodeIds.has(id)) : [],
        }))
        .filter((group) => group.nodeIds.length > 1)
    : [];
  const view = source.view && Number.isFinite(Number(source.view.zoom))
    ? {
        x: Number(source.view.x) || 0,
        y: Number(source.view.y) || 0,
        zoom: clamp(Number(source.view.zoom), 0.12, 2.2),
      }
    : { x: 160, y: 120, zoom: 1 };

  return {
    nodes,
    edges,
    groups,
    view,
    theme: source.theme === "dark" ? "dark" : "light",
  };
}

function loadProjectLibrary() {
  try {
    return normalizeProjectLibrary(JSON.parse(localStorage.getItem(projectStorageKey) || "null"));
  } catch {
    return normalizeProjectLibrary(null);
  }
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function transactionToPromise(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
  });
}

function openThreeProjectDatabase() {
  if (threeProjectDbPromise) return threeProjectDbPromise;
  threeProjectDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(threeProjectDatabaseName, threeProjectDatabaseVersion);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(threeProjectsStore)) database.createObjectStore(threeProjectsStore, { keyPath: "id" });
      if (!database.objectStoreNames.contains(threeAssetsStore)) {
        const assets = database.createObjectStore(threeAssetsStore, { keyPath: "id" });
        assets.createIndex("projectId", "projectId");
      }
      if (!database.objectStoreNames.contains(threeMetaStore)) database.createObjectStore(threeMetaStore, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to open 3D project database"));
  });
  return threeProjectDbPromise;
}

async function loadThreeProjectSummaries() {
  try {
    const data = await apiJson("/api/projects?kind=3d");
    return (data.projects || []).map((project) => ({
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      taskCount: project.taskCount || 0,
      cameraCount: project.cameraCount || 0,
      materialCount: project.materialCount || 0,
      isActive: project.isActive,
    }));
  } catch (error) {
    console.warn("Failed to load 3D projects", error);
    return [];
  }
}

async function refreshThreeProjectSummaries() {
  if (!currentUser) {
    threeProjectSummaries = [];
    return;
  }
  threeProjectSummaries = await loadThreeProjectSummaries();
}

async function renameThreeProject(projectId) {
  const project = threeProjectSummaries.find((item) => item.id === projectId);
  if (!project) return;
  const name = window.prompt("重命名项目", project.name);
  if (name === null) return;
  const nextName = name.trim();
  if (!nextName) return;
  try {
    const database = await openThreeProjectDatabase();
    const transaction = database.transaction(threeProjectsStore, "readwrite");
    const store = transaction.objectStore(threeProjectsStore);
    const stored = await requestToPromise(store.get(projectId));
    if (!stored) throw new Error("项目不存在");
    store.put({ ...stored, name: nextName, updatedAt: new Date().toISOString() });
    await transactionToPromise(transaction);
    await refreshThreeProjectSummaries();
  } catch (error) {
    showToast(`重命名失败：${error.message}`);
  }
}

async function deleteThreeProject(projectId) {
  const project = threeProjectSummaries.find((item) => item.id === projectId);
  if (!project) return;
  if (!window.confirm(`删除 3D 项目「${project.name}」？本地保存的 GLB、图片和生成历史也会删除。`)) return;
  try {
    const database = await openThreeProjectDatabase();
    const transaction = database.transaction([threeProjectsStore, threeAssetsStore, threeMetaStore], "readwrite");
    transaction.objectStore(threeProjectsStore).delete(projectId);
    const assets = transaction.objectStore(threeAssetsStore);
    const projectAssets = await requestToPromise(assets.index("projectId").getAll(projectId));
    projectAssets.forEach((asset) => assets.delete(asset.id));
    const meta = transaction.objectStore(threeMetaStore);
    const active = await requestToPromise(meta.get(threeActiveProjectKey));
    if (active?.value === projectId) meta.put({ key: threeActiveProjectKey, value: null });
    await transactionToPromise(transaction);
    await refreshThreeProjectSummaries();
    showToast("3D 项目已删除");
  } catch (error) {
    showToast(`删除失败：${error.message}`);
  }
}

function normalizeProjectLibrary(next) {
  const projects = Array.isArray(next?.projects)
    ? next.projects
        .filter((project) => project?.workflow)
        .map((project) => ({
          id: project.id || makeId(),
          name: project.name || "未命名项目",
          createdAt: project.createdAt || new Date().toISOString(),
          updatedAt: project.updatedAt || project.createdAt || new Date().toISOString(),
          workflow: sanitizeWorkflowState(project.workflow, { allowEmpty: true }),
        }))
    : [];
  const activeProjectId = projects.some((project) => project.id === next?.activeProjectId)
    ? next.activeProjectId
    : projects[0]?.id || null;
  return { activeProjectId, projects };
}

async function initializeProjectManager() {
  await loadCurrentUser();
  if (currentUser) {
    await loadPricing();
    projectLibrary = await loadServerCanvasProjectLibrary();
    const active = getActiveProject();
    if (active?.workflow?.nodes?.length) {
      state = sanitizeWorkflowState(active.workflow);
      safeLocalStorageSet(storageKey, JSON.stringify(state));
    }
  } else {
    projectLibrary = { activeProjectId: null, projects: [] };
    threeProjectSummaries = [];
  }
  applyTheme();
  syncProjectName();
  if (currentUser) {
    await refreshThreeProjectSummaries();
    syncRouteToView({ persist: false, replace: true });
  } else {
    if (getRouteProjectId()) openAuthDialog("login", "登录后才能打开项目");
    else redirectToMagicCanvas({ persist: false, replace: true });
  }
}

function saveProjectLibrary() {
  if (!currentUser) {
    openAuthDialog("login", "登录后才能保存项目");
    return false;
  }
  safeLocalStorageSet(projectStorageKey, JSON.stringify(projectLibrary));
  if (serverProjectSaveTimer) window.clearTimeout(serverProjectSaveTimer);
  serverProjectSaveTimer = window.setTimeout(() => {
    saveServerCanvasProject(getActiveProject()).catch((error) => {
      showToast(`保存项目失败：${error.message}`);
    });
  }, 600);
  return true;
}

function getProject(projectId) {
  return projectLibrary.projects.find((project) => project.id === projectId);
}

function getActiveProject() {
  return getProject(projectLibrary.activeProjectId);
}

function getRouteProjectId() {
  return new URLSearchParams(window.location.search).get("projectId") || "";
}

function magicCanvasUrl() {
  return "/magic?view=canvas";
}

function redirectToMagicCanvas(options = {}) {
  if (options.persist !== false) saveActiveProjectState();
  if (options.replace) window.location.replace(magicCanvasUrl());
  else window.location.href = magicCanvasUrl();
}

function setRouteProject(projectId, options = {}) {
  const url = new URL(window.location.href);
  url.pathname = options.path || "/canvas";
  if (projectId) url.searchParams.set("projectId", projectId);
  else url.searchParams.delete("projectId");

  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl && !options.force) return;

  const method = options.replace ? "replaceState" : "pushState";
  window.history[method]({ projectId: projectId || null }, "", nextUrl);
}

function navigateToProject(projectId, options = {}) {
  if (!getProject(projectId)) {
    redirectToMagicCanvas({ persist: options.persist, replace: true });
    return false;
  }
  setRouteProject(projectId, { replace: options.replace, path: "/canvas" });
  openProject(projectId, { persist: options.persist });
  return true;
}

function navigateToThreeProject(projectId) {
  if (!projectId) return;
  window.location.href = `/3d?projectId=${encodeURIComponent(projectId)}`;
}

function navigateToHome(options = {}) {
  redirectToMagicCanvas({ persist: options.persist, replace: options.replace });
}

function syncRouteToView(options = {}) {
  if (!currentUser) {
    if (getRouteProjectId()) {
      openAuthDialog("login", "登录后才能打开项目");
      return;
    }
    redirectToMagicCanvas({ persist: false, replace: true });
    return;
  }
  const projectId = getRouteProjectId();
  if (projectId && window.location.pathname === "/") {
    navigateToProject(projectId, { replace: true, persist: options.persist });
    return;
  }
  if (window.location.pathname === "/canvas" && projectId) {
    if (getProject(projectId)) {
      setRouteProject(projectId, { replace: options.replace, force: options.replace, path: "/canvas" });
      openProject(projectId, { persist: options.persist });
      return;
    }
    redirectToMagicCanvas({ persist: false, replace: true });
    return;
  }
  redirectToMagicCanvas({ persist: options.persist, replace: true });
}

function saveActiveProjectState() {
  if (!currentUser) return true;
  if (!projectLibrary?.projects?.length || !projectLibrary.activeProjectId) return true;
  const now = new Date().toISOString();
  projectLibrary.projects = projectLibrary.projects.map((project) => (
    project.id === projectLibrary.activeProjectId
      ? { ...project, workflow: cloneWorkflowState(), updatedAt: now }
      : project
  ));
  return saveProjectLibrary();
}

function syncProjectName() {
  const project = getActiveProject();
  if (projectNameLabel) projectNameLabel.textContent = project?.name || "未命名项目";
}

function showProjectHome(options = {}) {
  redirectToMagicCanvas({ persist: options.persist, replace: options.replace });
}

function showEditor() {
  projectHome.hidden = true;
  appShell.hidden = false;
  syncProjectName();
  applyTheme();
  render();
}

function openProject(projectId, options = {}) {
  if (!requireAuth("登录后才能打开项目")) return false;
  const project = getProject(projectId);
  if (!project) return false;
  if (options.persist !== false) saveActiveProjectState();
  projectLibrary.activeProjectId = project.id;
  void setServerActiveCanvasProject(project.id);
  state = sanitizeWorkflowState(project.workflow, { allowEmpty: true });
  undoHistory = [];
  future = [];
  setSelectedNodes(state.nodes[0]?.id ? [state.nodes[0].id] : []);
  safeLocalStorageSet(storageKey, JSON.stringify(state));
  void saveServerCanvasProject(getProject(projectId));
  showEditor();
  return true;
}

function createProject() {
  if (!requireAuth("登录后才能新建项目")) return;
  openProjectModeDialog();
}

function openProjectModeDialog() {
  pendingProjectMode = "canvas";
  projectModeNameInput.value = "未命名项目";
  syncProjectModeDialog();
  enhanceCustomSelects(projectModeDialog);
  if (typeof projectModeDialog.showModal === "function") projectModeDialog.showModal();
  else projectModeDialog.setAttribute("open", "");
  projectModeNameInput.focus();
  projectModeNameInput.select();
}

function syncProjectModeDialog() {
  projectModeDialog.querySelectorAll("[data-project-mode]").forEach((button) => {
    const active = button.dataset.projectMode === pendingProjectMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-checked", active ? "true" : "false");
  });
  projectApiField.hidden = true;
  projectApiConnectionSelect.required = false;
  projectApiHint.textContent = "由管理员在后台按类型统一配置";
}

function submitProjectModeDialog() {
  const projectName = projectModeNameInput.value.trim();
  if (!projectName) return;
  projectModeDialog.close();
  if (pendingProjectMode === "3d") {
    createThreeProject(projectName);
    return;
  }
  void createCanvasProject(projectName);
}

async function createCanvasProject(projectName) {
  const now = new Date().toISOString();
  const project = {
    id: makeId(),
    name: projectName,
    createdAt: now,
    updatedAt: now,
    workflow: sanitizeWorkflowState(defaultState()),
  };
  projectLibrary.projects = [project, ...projectLibrary.projects];
  projectLibrary.activeProjectId = project.id;
  await saveServerCanvasProject(project);
  await setServerActiveCanvasProject(project.id);
  navigateToProject(project.id);
}

function createThreeProject(projectName) {
  window.location.href = `/3d?newProjectName=${encodeURIComponent(projectName)}`;
  return;
  const targetWindow = threeWorkbenchFrame?.contentWindow;
  if (!targetWindow) {
    showToast("3D AI 项目区还未加载完成");
    return;
  }
  targetWindow.postMessage({
    type: "threesi:create-3d-project",
    name: projectName,
  }, window.location.origin);
  showToast(`已在下方创建 3D AI 项目：${projectName}`);
}

async function renameProject(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  const name = window.prompt("重命名项目", project.name);
  if (name === null) return;
  const nextName = name.trim();
  if (!nextName) return;
  projectLibrary.projects = projectLibrary.projects.map((item) => (
    item.id === projectId ? { ...item, name: nextName, updatedAt: new Date().toISOString() } : item
  ));
  await saveServerCanvasProject(copy);
  syncProjectName();
  renderProjectHome();
}

async function duplicateProject(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  const now = new Date().toISOString();
  const copy = {
    id: makeId(),
    name: `${project.name} 副本`,
    createdAt: now,
    updatedAt: now,
    workflow: cloneJson(project.workflow),
  };
  projectLibrary.projects = [copy, ...projectLibrary.projects];
  saveProjectLibrary();
  renderProjectHome();
  showToast("项目已复制");
}

async function deleteProject(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  if (!window.confirm(`删除项目「${project.name}」？此操作只会删除本地项目记录。`)) return;
  const deletingActiveProject = projectLibrary.activeProjectId === projectId;
  const deletingRoutedProject = getRouteProjectId() === projectId;
  await deleteServerCanvasProject(projectId);
  projectLibrary.projects = projectLibrary.projects.filter((item) => item.id !== projectId);
  if (deletingActiveProject) {
    projectLibrary.activeProjectId = projectLibrary.projects[0]?.id || null;
    const nextActive = getActiveProject();
    state = nextActive?.workflow ? sanitizeWorkflowState(nextActive.workflow) : defaultState();
    safeLocalStorageSet(storageKey, JSON.stringify(state));
  }
  safeLocalStorageSet(projectStorageKey, JSON.stringify(projectLibrary));
  if (deletingActiveProject || deletingRoutedProject) navigateToHome({ persist: false, replace: true });
  else renderProjectHome();
  showToast("项目已删除");
}

function buildProjectExportPayload(project) {
  return {
    app: "huobao-canvas",
    schema: "canvas-project",
    version: 1,
    exportedAt: new Date().toISOString(),
    project: {
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      workflow: project.workflow,
    },
  };
}

function exportProject(projectId) {
  const project = getProject(projectId);
  if (!project) return;
  downloadJson(`${safeFileName(project.name)}.project.json`, buildProjectExportPayload(project));
  showToast("项目 JSON 已导出");
}

async function importProjectFile(file) {
  if (!file) {
    showToast("请选择 JSON 文件");
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    const workflow = getWorkflowFromPayload(payload);
    const now = new Date().toISOString();
    const project = {
      id: makeId(),
      name: payload?.project?.name || payload?.template?.name || payload?.name || file.name.replace(/\.json$/i, ""),
      createdAt: now,
      updatedAt: now,
      workflow,
    };
    projectLibrary.projects = [project, ...projectLibrary.projects];
    projectLibrary.activeProjectId = project.id;
    await saveServerCanvasProject(project);
    await setServerActiveCanvasProject(project.id);
    navigateToProject(project.id);
    showToast("项目已导入");
  } catch (error) {
    showToast(`导入失败：${error.message}`);
  } finally {
    projectImportInput.value = "";
  }
}

function renderProjectHome() {
  redirectToMagicCanvas({ persist: false, replace: true });
}

async function handleProjectAction(action, projectId, projectKind = "canvas") {
  if (!requireAuth("登录后才能管理项目")) return;
  if (projectKind === "3d") {
    if (action === "open") navigateToThreeProject(projectId);
    if (action === "rename") await renameThreeProject(projectId);
    if (action === "delete") await deleteThreeProject(projectId);
    return;
  }
  if (action === "open") navigateToProject(projectId);
  if (action === "rename") await renameProject(projectId);
  if (action === "duplicate") await duplicateProject(projectId);
  if (action === "export") exportProject(projectId);
  if (action === "delete") await deleteProject(projectId);
}

function getWorkflowFromPayload(payload) {
  const workflow = payload?.project?.workflow || payload?.template?.workflow || payload?.workflow || payload?.state || payload;
  return sanitizeWorkflowState(workflow);
}

function buildWorkflowExportPayload(name = "当前工作流") {
  return {
    app: "huobao-canvas",
    schema: "workflow",
    version: 1,
    name,
    exportedAt: new Date().toISOString(),
    workflow: cloneWorkflowState(),
  };
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function safeFileName(name) {
  return String(name || "workflow").trim().replace(/[\\/:*?"<>|]+/g, "-").slice(0, 64) || "workflow";
}

function exportCurrentWorkflowJson() {
  const name = document.querySelector("#projectName")?.textContent?.trim() || "workflow";
  downloadJson(`${safeFileName(name)}.workflow.json`, buildWorkflowExportPayload(name));
  showToast("已导出工作流 JSON");
}

function applyWorkflowState(workflow, toastText = "已加载工作流") {
  commitHistory();
  state = sanitizeWorkflowState(workflow);
  setSelectedNodes([]);
  applyTheme();
  saveState();
  render();
  showToast(toastText);
}

async function importWorkflowFile(file) {
  if (!file) {
    showToast("请拖入 JSON 文件");
    return;
  }
  if (!/\.json$/i.test(file.name) && !String(file.type).includes("json")) {
    showToast("请拖入 JSON 文件");
    return;
  }
  try {
    applyWorkflowState(getWorkflowFromPayload(JSON.parse(await file.text())), "已导入工作流");
  } catch (error) {
    showToast(`导入失败：${error.message}`);
  }
}

async function createImageSourceFromFile(file) {
  if (desktopCanvas) return storeDesktopCanvasImage(await blobToDataUrl(file));
  try {
    const id = makeId();
    const blob = file.slice(0, file.size, file.type || "image/png");
    await putImageAsset({ id, blob, type: blob.type || "image/png", name: file.name, createdAt: new Date().toISOString() });
    imageAssetObjectUrls.set(id, URL.createObjectURL(blob));
    return `${imageAssetPrefix}${id}`;
  } catch (error) {
    console.warn("Failed to store dropped image in IndexedDB", error);
    return blobToDataUrl(file);
  }
}

async function addImageFilesAt(files, origin) {
  const imageFiles = files.filter(isImageFile);
  if (!imageFiles.length) {
    showToast("没有可用的图片");
    return;
  }

  for (const [index, file] of imageFiles.entries()) {
    const source = await createImageSourceFromFile(file);
    addNode("image", { x: origin.x + index * 36, y: origin.y + index * 36 }, {
      label: file.name.replace(/\.[^.]+$/, "") || "图片节点",
      url: source,
    });
  }
  return imageFiles.length;
}

async function importImageFiles(files, event) {
  const imageFiles = files.filter(isImageFile);
  if (!imageFiles.length) {
    showToast("请拖入图片文件");
    return;
  }

  const count = await addImageFilesAt(imageFiles, screenToWorld(event.clientX, event.clientY));
  showToast(`已添加 ${count} 张图片`);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取本地文件失败"));
    reader.readAsDataURL(file);
  });
}

async function persistVideoFile(file) {
  if (file.size > 80 * 1024 * 1024) {
    throw new Error("单个视频不能超过 80 MB");
  }
  if (desktopCanvas && desktopContext.projectId) {
    const dataUrl = await readFileAsDataUrl(file);
    const saved = await apiFetch("/api/3d/motion-video/save", {
      method: "POST",
      body: JSON.stringify({ projectId: desktopContext.projectId, videoDataUrl: dataUrl }),
    });
    if (!saved?.videoUrl) throw new Error("保存本地视频失败");
    return saved.videoUrl;
  }
  return URL.createObjectURL(file);
}

async function importVideoFiles(files, event) {
  const videoFiles = files.filter(isVideoFile);
  if (!videoFiles.length) return;
  const origin = event ? screenToWorld(event.clientX, event.clientY) : getViewportCenter();
  let added = 0;
  showProcessing("正在导入本地视频...");
  try {
    for (let i = 0; i < videoFiles.length; i += 1) {
      const file = videoFiles[i];
      const videoUrl = await persistVideoFile(file);
      const label = (file.name || `视频 ${i + 1}`).replace(/\.[^.]+$/, "").slice(0, 40) || "本地视频";
      addNode("video", { x: origin.x + i * 320, y: origin.y }, { label, url: videoUrl, loading: false, error: "" });
      added += 1;
    }
    hideProcessing(added ? `已导入 ${added} 个视频节点` : "");
  } catch (error) {
    processing.hidden = true;
    showToast(`视频导入失败：${error.message}`);
  }
}

async function uploadVideoToNode(nodeId) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    updateNode(nodeId, { loading: true, error: "" });
    showProcessing("正在导入本地视频...");
    try {
      const videoUrl = await persistVideoFile(file);
      const label = (file.name || "本地视频").replace(/\.[^.]+$/, "").slice(0, 40) || "本地视频";
      updateNode(nodeId, { label, url: videoUrl, loading: false, error: "" });
      hideProcessing("视频已导入");
    } catch (error) {
      updateNode(nodeId, { loading: false, error: error.message });
      processing.hidden = true;
      showToast(`视频导入失败：${error.message}`);
    }
  };
  input.click();
}

function renderTemplateLibrary() {
  const activeCategory = getActiveTemplateCategory();
  templateCategories.innerHTML = templateLibrary.categories.map((category) => {
    const count = templateLibrary.templates.filter((template) => template.categoryId === category.id).length;
    return `
      <button class="${category.id === activeCategory.id ? "active" : ""}" data-template-category="${escapeHtml(category.id)}">
        <span>${escapeHtml(category.name)}</span>
        <strong>${count}</strong>
      </button>
    `;
  }).join("");

  templateListTitle.textContent = activeCategory?.name || "模板";
  const templates = templateLibrary.templates.filter((template) => template.categoryId === activeCategory?.id);
  templateList.innerHTML = templates.length
    ? templates.map(renderTemplateCard).join("")
    : `<div class="template-empty">暂无模板</div>`;
}

function renderTemplateCard(template) {
  const updatedAt = new Date(template.updatedAt || template.createdAt).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `
    <article class="template-card">
      <div class="template-card-main">
        <strong>${escapeHtml(template.name)}</strong>
        <span>${updatedAt}</span>
      </div>
      <div class="template-card-actions">
        <button data-template-action="load" data-template-id="${escapeHtml(template.id)}">加载</button>
        <button data-template-action="export" data-template-id="${escapeHtml(template.id)}">导出</button>
        <button class="danger" data-template-action="delete" data-template-id="${escapeHtml(template.id)}">删除</button>
      </div>
    </article>
  `;
}

function createTemplateCategory() {
  const name = window.prompt("新建模板分组", "文生图工作流");
  if (name === null) return;
  const nextName = name.trim();
  if (!nextName) return;
  const category = { id: makeId(), name: nextName };
  templateLibrary.categories = [...templateLibrary.categories, category];
  templateLibrary.activeCategoryId = category.id;
  saveTemplateLibrary();
  renderTemplateLibrary();
}

function setActiveTemplateCategory(categoryId) {
  if (!templateLibrary.categories.some((category) => category.id === categoryId)) return;
  templateLibrary.activeCategoryId = categoryId;
  saveTemplateLibrary();
  renderTemplateLibrary();
}

function saveCurrentWorkflowAsTemplate() {
  const category = getActiveTemplateCategory();
  const name = window.prompt("模板名称", `${category.name}模板`);
  if (name === null) return;
  const nextName = name.trim();
  if (!nextName) return;
  const now = new Date().toISOString();
  templateLibrary.templates = [
    {
      id: makeId(),
      name: nextName,
      categoryId: category.id,
      createdAt: now,
      updatedAt: now,
      workflow: cloneWorkflowState(),
    },
    ...templateLibrary.templates,
  ];
  saveTemplateLibrary();
  renderTemplateLibrary();
  showToast("已保存为模板");
}

function handleTemplateAction(action, templateId) {
  const template = templateLibrary.templates.find((item) => item.id === templateId);
  if (!template) return;
  if (action === "load") {
    applyWorkflowState(template.workflow, "已加载模板");
    return;
  }
  if (action === "export") {
    downloadJson(`${safeFileName(template.name)}.template.json`, {
      app: "huobao-canvas",
      schema: "workflow-template",
      version: 1,
      exportedAt: new Date().toISOString(),
      template,
    });
    showToast("已导出模板 JSON");
    return;
  }
  if (action === "delete" && window.confirm("删除这个模板？")) {
    templateLibrary.templates = templateLibrary.templates.filter((item) => item.id !== templateId);
    saveTemplateLibrary();
    renderTemplateLibrary();
    showToast("模板已删除");
  }
}

function hasExternalFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

function getTransferFiles(event) {
  return Array.from(event.dataTransfer?.files || []);
}

function isJsonFile(file) {
  return /\.json$/i.test(file?.name || "") || String(file?.type || "").includes("json");
}

function isImageFile(file) {
  return String(file?.type || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file?.name || "");
}

function isVideoFile(file) {
  return String(file?.type || "").startsWith("video/") || /\.(mp4|webm|mov|m4v)$/i.test(file?.name || "");
}

function getClipboardImageFiles(event) {
  const files = [];
  const seen = new Set();
  Array.from(event.clipboardData?.items || []).forEach((item, index) => {
    if (!String(item.type || "").startsWith("image/")) return;
    const file = item.getAsFile?.();
    if (!file) return;
    const key = `${file.name}-${file.size}-${file.lastModified}-${index}`;
    seen.add(key);
    files.push(file.name ? file : new File([file], `clipboard-image-${index + 1}.${file.type?.split("/")[1] || "png"}`, { type: file.type || "image/png" }));
  });
  Array.from(event.clipboardData?.files || []).forEach((file, index) => {
    if (!isImageFile(file)) return;
    const key = `${file.name}-${file.size}-${file.lastModified}-${index}`;
    if (seen.has(key)) return;
    files.push(file);
  });
  return files;
}

function hasExternalImageItems(event) {
  return Array.from(event.dataTransfer?.items || []).some((item) => String(item.type || "").startsWith("image/"));
}

function hasExternalVideoItems(event) {
  return Array.from(event.dataTransfer?.items || []).some((item) => String(item.type || "").startsWith("video/"));
}

function showDropOverlay(event) {
  const message = projectHome.hidden && hasExternalVideoItems(event)
    ? "释放以添加视频节点"
    : projectHome.hidden && hasExternalImageItems(event)
      ? "释放以添加图片节点"
      : projectHome.hidden
        ? "释放以导入工作流 JSON"
        : "释放以导入项目 JSON";
  dropOverlay.firstElementChild.textContent = message;
  dropOverlay.hidden = false;
  templatePanel.classList.add("is-drop-target");
}

function hideDropOverlay() {
  externalDragDepth = 0;
  dropOverlay.hidden = true;
  templatePanel.classList.remove("is-drop-target");
}

async function pasteClipboardImages(event) {
  if (isTypingTarget(event.target) || !projectHome.hidden) return;
  const imageFiles = getClipboardImageFiles(event);
  if (!imageFiles.length) return;
  event.preventDefault();
  const origin = lastCanvasPointerClient
    ? screenToWorld(lastCanvasPointerClient.x, lastCanvasPointerClient.y)
    : getViewportCenter();
  const count = await addImageFilesAt(imageFiles, origin);
  if (count) showToast(`已粘贴 ${count} 张图片`);
}

function setView(nextView, { immediateSave = false } = {}) {
  state.view = {
    x: nextView.x,
    y: nextView.y,
    zoom: clamp(nextView.zoom, 0.12, 2.2),
  };
  scheduleTransformRender();
  if (immediateSave) saveState();
  else scheduleSaveState(260);
}

function scheduleTransformRender() {
  if (transformRaf) return;
  transformRaf = requestAnimationFrame(() => {
    transformRaf = 0;
    renderTransforms();
  });
}

function render() {
  world.innerHTML = "";
  nodeDomMap.clear();
  renderedNodeSizeCache.clear();
  state.groups.forEach((group) => world.append(renderGroup(group)));
  state.nodes.forEach((node) => {
    const el = renderNode(node);
    nodeDomMap.set(node.id, el);
    world.append(el);
  });
  enhanceCustomSelects(world);
  renderTransforms();
  renderEdges();
  hydrateAssetImages();
  zoomLabel.textContent = `${Math.round(state.view.zoom * 100)}%`;
}

function enhanceCustomSelects(root = document) {
  root.querySelectorAll("select").forEach((select) => {
    let customSelect = select.nextElementSibling;
    if (!customSelect?.classList?.contains("custom-select")) {
      customSelect = document.createElement("div");
      customSelect.className = "custom-select";
      customSelect.dataset.customSelect = "";
      select.after(customSelect);
    }
    select.classList.add("custom-select-source");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    syncCustomSelect(select);
  });
}

function syncCustomSelect(select) {
  const customSelect = select.nextElementSibling;
  if (!customSelect?.classList?.contains("custom-select")) return;
  const selectedOption = select.selectedOptions?.[0] || select.options[0];
  const selectedText = selectedOption?.textContent?.trim() || "";
  const renderOption = (option) => `
    <button class="custom-select-option${option.selected ? " selected" : ""}" type="button" role="option" data-value="${escapeHtml(option.value)}" aria-selected="${option.selected ? "true" : "false"}" ${option.disabled ? "disabled" : ""}>
      <span title="${escapeHtml(option.textContent || option.value)}">${escapeHtml(option.textContent || option.value)}</span>
    </button>
  `;
  const selectedGroup = selectedOption?.closest("optgroup");
  const buttonText = selectedGroup ? `${selectedGroup.label} · ${selectedText}` : selectedText;
  customSelect.classList.toggle("disabled", select.disabled);
  customSelect.innerHTML = `
    <button class="custom-select-button" type="button" ${select.disabled ? "disabled" : ""} aria-haspopup="listbox" aria-expanded="false">
      <span title="${escapeHtml(buttonText)}">${escapeHtml(buttonText)}</span>
      <span class="custom-select-arrow">⌄</span>
    </button>
    <div class="custom-select-menu" role="listbox" hidden>
      ${Array.from(select.children).map(item => item.tagName === "OPTGROUP"
        ? `<div class="custom-select-group" role="group" aria-label="${escapeHtml(item.label)}">
            <div class="custom-select-group-label" aria-hidden="true">${escapeHtml(item.label)}</div>
            ${Array.from(item.children).map(renderOption).join("")}</div>`
        : renderOption(item)).join("")}
    </div>
  `;
}

function closeCustomSelects(except = null) {
  document.querySelectorAll(".custom-select.open").forEach((customSelect) => {
    if (customSelect === except) return;
    setCustomSelectOpen(customSelect, false);
  });
}

function setCustomSelectOpen(customSelect, isOpen) {
  const menu = customSelect.querySelector(".custom-select-menu");
  const button = customSelect.querySelector(".custom-select-button");
  if (!menu || !button) return;
  customSelect.classList.toggle("open", isOpen);
  customSelect.closest(".node-card")?.classList.toggle("custom-select-open", isOpen);
  menu.hidden = !isOpen;
  button.setAttribute("aria-expanded", isOpen ? "true" : "false");
  if (isOpen) {
    const selected = customSelect.querySelector(".custom-select-option.selected:not(:disabled)") || customSelect.querySelector(".custom-select-option:not(:disabled)");
    setCustomSelectHighlight(customSelect, selected);
  }
}

function setCustomSelectHighlight(customSelect, targetOption) {
  customSelect.querySelectorAll(".custom-select-option").forEach((option) => {
    option.classList.toggle("highlighted", option === targetOption);
  });
  targetOption?.scrollIntoView?.({ block: "nearest" });
}

function moveCustomSelectHighlight(customSelect, step) {
  const options = Array.from(customSelect.querySelectorAll(".custom-select-option:not(:disabled)"));
  if (!options.length) return;
  const currentIndex = Math.max(0, options.findIndex((option) => option.classList.contains("highlighted")));
  const nextIndex = (currentIndex + step + options.length) % options.length;
  setCustomSelectHighlight(customSelect, options[nextIndex]);
}

function commitCustomSelectOption(customSelect, optionButton) {
  const select = customSelect.previousElementSibling;
  if (!(select instanceof HTMLSelectElement) || !optionButton || optionButton.disabled) return;
  select.value = optionButton.dataset.value ?? "";
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
  syncCustomSelect(select);
  setCustomSelectOpen(customSelect, false);
  customSelect.querySelector(".custom-select-button")?.focus();
}

function renderTransforms() {
  const { x, y, zoom } = state.view;
  const transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  world.style.transform = transform;
  edgeLayer.style.transform = transform;
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
}

function renderEdges() {
  edgeLayer.innerHTML = "";
  edgeDomMap.clear();

  state.edges.forEach((edge) => {
    const source = getNode(edge.source);
    const target = getNode(edge.target);
    if (!source || !target) return;

    const sourceSize = getRenderedNodeSize(source);
    const targetSize = getRenderedNodeSize(target);
    const sx = source.position.x + sourceSize.width + 0.5;
    const sy = source.position.y + sourceSize.height / 2;
    const tx = target.position.x + 0.5;
    const ty = target.position.y + targetSize.height / 2;
    appendInteractiveEdge(edge, sx, sy, tx, ty);
  });

  renderConnectionPreview();
}

function updateEdgesInPlace() {
  if (edgeDomMap.size !== state.edges.length || pendingConnection) {
    renderEdges();
    return;
  }
  for (let i = 0; i < state.edges.length; i += 1) {
    const edge = state.edges[i];
    const dom = edgeDomMap.get(edge.id);
    const source = getNode(edge.source);
    const target = getNode(edge.target);
    if (!dom || !source || !target) {
      renderEdges();
      return;
    }
    const sourceSize = getRenderedNodeSize(source);
    const targetSize = getRenderedNodeSize(target);
    const sx = source.position.x + sourceSize.width + 0.5;
    const sy = source.position.y + sourceSize.height / 2;
    const tx = target.position.x + 0.5;
    const ty = target.position.y + targetSize.height / 2;
    const d = getEdgePathD(sx, sy, tx, ty);
    dom.pathEl.setAttribute("d", d);
    dom.hitEl.setAttribute("d", d);
    if (dom.delBtn) {
      dom.delBtn.setAttribute("transform", `translate(${(sx + tx) / 2} ${(sy + ty) / 2})`);
    }
  }
}

function getRenderedNodeSize(node) {
  const cached = renderedNodeSizeCache.get(node.id);
  if (cached) return cached;
  const stored = getNodeSize(node);
  if (!["imageConfig", "videoConfig"].includes(node.type)) {
    renderedNodeSizeCache.set(node.id, stored);
    return stored;
  }
  const element = nodeDomMap.get(node.id) || world.querySelector(`.node[data-id="${CSS.escape(node.id)}"]`);
  const card = element?.querySelector(".node-card");
  const measured = {
    width: card?.offsetWidth || stored.width,
    height: card?.offsetHeight || stored.height,
  };
  renderedNodeSizeCache.set(node.id, measured);
  return measured;
}

function getEdgePathD(sx, sy, tx, ty) {
  const dx = Math.max(80, Math.abs(tx - sx) * 0.45);
  return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`;
}

function createEdgePath(d, className) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("class", className);
  path.setAttribute("d", d);
  return path;
}

function appendInteractiveEdge(edge, sx, sy, tx, ty) {
  const d = getEdgePathD(sx, sy, tx, ty);
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  const selected = edge.id === selectedEdgeId;
  group.setAttribute("class", `edge-link${selected ? " selected" : ""}`);
  group.dataset.edgeId = edge.id;
  const pathEl = createEdgePath(d, "edge-path");
  const hitEl = createEdgePath(d, "edge-hit");
  const delBtn = selected ? createEdgeDeleteButton(edge.id, (sx + tx) / 2, (sy + ty) / 2) : null;
  group.append(pathEl, hitEl);
  if (delBtn) group.append(delBtn);
  edgeLayer.append(group);
  edgeDomMap.set(edge.id, { group, pathEl, hitEl, delBtn });
}

function createEdgeDeleteButton(edgeId, x, y) {
  const button = document.createElementNS("http://www.w3.org/2000/svg", "g");
  button.setAttribute("class", "edge-delete-button");
  button.setAttribute("transform", `translate(${x} ${y})`);
  button.setAttribute("role", "button");
  button.setAttribute("aria-label", "删除连接线");
  button.setAttribute("tabindex", "0");
  button.dataset.edgeDelete = edgeId;

  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("r", "14");
  const first = document.createElementNS("http://www.w3.org/2000/svg", "path");
  first.setAttribute("d", "M -4 -4 L 4 4");
  const second = document.createElementNS("http://www.w3.org/2000/svg", "path");
  second.setAttribute("d", "M 4 -4 L -4 4");
  button.append(circle, first, second);
  return button;
}

function appendEdgePath(sx, sy, tx, ty, className = "edge-path") {
  const path = createEdgePath(getEdgePathD(sx, sy, tx, ty), className);
  edgeLayer.append(path);
}

function renderConnectionPreview() {
  let previewEl = edgeLayer.querySelector("path.edge-preview");
  if (!pendingConnection || !connectionPreviewPoint) {
    previewEl?.remove();
    return;
  }
  const source = getNode(pendingConnection);
  if (!source) {
    previewEl?.remove();
    return;
  }

  const sourceSize = getRenderedNodeSize(source);
  const sx = source.position.x + sourceSize.width + 0.5;
  const sy = source.position.y + sourceSize.height / 2;
  const d = getEdgePathD(sx, sy, connectionPreviewPoint.x, connectionPreviewPoint.y);
  if (!previewEl) {
    previewEl = createEdgePath(d, "edge-path edge-preview");
    edgeLayer.append(previewEl);
  } else {
    previewEl.setAttribute("d", d);
  }
}

function renderGroup(group) {
  const bounds = getGroupBounds(group.nodeIds);
  const element = document.createElement("section");
  element.className = "node-group";
  element.dataset.groupId = group.id;
  if (!bounds) {
    element.hidden = true;
    return element;
  }

  element.style.setProperty("--x", `${bounds.x}px`);
  element.style.setProperty("--y", `${bounds.y}px`);
  element.style.setProperty("--w", `${bounds.width}px`);
  element.style.setProperty("--h", `${bounds.height}px`);
  element.innerHTML = `<div class="node-group-title">${escapeHtml(group.label || "未命名群组")}</div>`;
  return element;
}

function getGroupBounds(nodeIds = []) {
  const nodes = nodeIds.map(getNode).filter(Boolean);
  if (!nodes.length) return null;
  const padding = 26;
  const titleSpace = 84;
  const bounds = nodes.reduce((acc, node) => {
    const size = getNodeSize(node);
    return {
      minX: Math.min(acc.minX, node.position.x),
      minY: Math.min(acc.minY, node.position.y),
      maxX: Math.max(acc.maxX, node.position.x + size.width),
      maxY: Math.max(acc.maxY, node.position.y + size.height),
    };
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

  return {
    x: bounds.minX - padding,
    y: bounds.minY - titleSpace,
    width: bounds.maxX - bounds.minX + padding * 2,
    height: bounds.maxY - bounds.minY + padding + titleSpace,
  };
}

function getGroupAtPoint(point) {
  return [...state.groups].reverse().find((group) => {
    const bounds = getGroupBounds(group.nodeIds);
    if (!bounds) return false;
    return point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
  });
}

function getNodeSize(node) {
  const fallback = nodeSizes[node?.type] || { width: 260, height: 220 };
  if (node?.type === "image") {
    return getImageNodeSize(node, fallback);
  }
  if (node?.type === "video") {
    return getVideoNodeSize(node, fallback);
  }
  return {
    width: clamp(Number(node?.data?.width) || fallback.width, getMinNodeSize(node?.type).width, 900),
    height: clamp(Number(node?.data?.height) || fallback.height, getMinNodeSize(node?.type).height, 900),
  };
}

function getVideoNodeSize(node, fallback = nodeSizes.video) {
  const rawRatio = Number(node?.data?.aspectRatio);
  const ratio = Number.isFinite(rawRatio) && rawRatio > 0 ? clamp(rawRatio, 0.25, 4) : (16 / 9);
  const min = { width: 180, height: 140 };
  const max = 900;
  let width = clamp(Number(node?.data?.width) || (ratio < 0.85 ? 240 : fallback.width), min.width, max);
  let height = width / ratio;
  if (height < min.height) {
    height = min.height;
    width = height * ratio;
  }
  if (height > max) {
    height = max;
    width = height * ratio;
  }
  if (width > max) {
    width = max;
    height = width / ratio;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function formatVideoTime(seconds) {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function syncVideoNodeMetrics(nodeId, video) {
  const node = getNode(nodeId);
  if (!node || node.type !== "video" || !video?.videoWidth || !video?.videoHeight) return;
  const ratio = video.videoWidth / video.videoHeight;
  const changed = Math.abs(Number(node.data.aspectRatio || 0) - ratio) > 0.001
    || node.data.naturalWidth !== video.videoWidth
    || node.data.naturalHeight !== video.videoHeight;
  if (!changed) return;
  node.data.aspectRatio = ratio;
  node.data.naturalWidth = video.videoWidth;
  node.data.naturalHeight = video.videoHeight;
  if (ratio < 0.85 && (!node.data.width || node.data.width >= 300)) {
    node.data.width = 240;
  }
  saveState();
  render();
}

function getImageAspectRatio(node) {
  const ratio = Number(node?.data?.aspectRatio);
  if (Number.isFinite(ratio) && ratio > 0) return clamp(ratio, 0.15, 8);
  return node?.type === "video" ? (16 / 9) : 1;
}

function getImageNodeSize(node, fallback = nodeSizes.image) {
  const ratio = getImageAspectRatio(node);
  const min = getMinNodeSize("image");
  const max = 900;
  let width = clamp(Number(node?.data?.width) || fallback.width, min.width, max);
  let height = width / ratio;
  if (height < min.height) {
    height = min.height;
    width = height * ratio;
  }
  if (height > max) {
    height = max;
    width = height * ratio;
  }
  if (width > max) {
    width = max;
    height = width / ratio;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function getMinNodeSize(type) {
  const mins = {
    text: { width: 220, height: 140 },
    llmConfig: { width: 280, height: 260 },
    imageConfig: { width: 300, height: 260 },
    videoConfig: { width: 300, height: 250 },
    floorplanPanel: { width: 340, height: 470 },
    image: { width: 160, height: 120 },
    video: { width: 240, height: 180 },
    imageCompare: { width: 320, height: 240 },
  };
  return mins[type] || { width: 220, height: 180 };
}

const cachedVideoElements = new Map();

function getCachedVideoElement(nodeId, url) {
  const key = `${nodeId}::${url}`;
  let video = cachedVideoElements.get(key);
  if (!video) {
    // Evict stale entries for the same node if its URL changed
    for (const k of cachedVideoElements.keys()) {
      if (k.startsWith(`${nodeId}::`)) cachedVideoElements.delete(k);
    }
    video = document.createElement("video");
    video.src = url;
    video.controls = false;
    video.preload = "auto";
    video.playsInline = true;
    video.loop = true;
    video.addEventListener("loadedmetadata", () => syncVideoNodeMetrics(nodeId, video));
    cachedVideoElements.set(key, video);
  }
  if (video.videoWidth && video.videoHeight) {
    queueMicrotask(() => syncVideoNodeMetrics(nodeId, video));
  }
  return video;
}

function attachVideoOverlayControls(slot, video, node) {
  const controls = document.createElement("div");
  controls.className = "video-overlay-controls";
  controls.innerHTML = `
    <button type="button" class="video-ctrl-btn" data-video-toggle title="播放 / 暂停" aria-label="播放 / 暂停">
      <svg viewBox="0 0 24 24" class="icon-play"><polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none"/></svg>
      <svg viewBox="0 0 24 24" class="icon-pause" style="display:none"><rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"/></svg>
    </button>
    <span class="video-time" data-video-cur>0:00</span>
    <input type="range" class="video-seek" min="0" max="1000" value="0" aria-label="播放进度" />
    <span class="video-time" data-video-dur>0:00</span>
    <button type="button" class="video-ctrl-btn" data-video-fullscreen title="全屏播放" aria-label="全屏播放">
      <svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
    </button>
  `;
  const toggleBtn = controls.querySelector("[data-video-toggle]");
  const playIcon = controls.querySelector(".icon-play");
  const pauseIcon = controls.querySelector(".icon-pause");
  const curEl = controls.querySelector("[data-video-cur]");
  const durEl = controls.querySelector("[data-video-dur]");
  const seekEl = controls.querySelector(".video-seek");
  const fsBtn = controls.querySelector("[data-video-fullscreen]");

  const fallbackDurFromNode = (() => {
    const explicit = Number(node?.data?.duration || node?.data?.durationSec);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    const labelMatch = /\((\d+(?:\.\d+)?)s\)/i.exec(String(node?.data?.label || ""));
    if (labelMatch) {
      const parsed = Number(labelMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  })();

  const resolveDuration = () => {
    if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
    try {
      if (video.seekable && video.seekable.length > 0) {
        const end = video.seekable.end(video.seekable.length - 1);
        if (Number.isFinite(end) && end > 0) return end;
      }
    } catch {}
    return fallbackDurFromNode;
  };

  const syncUi = () => {
    const playing = !video.paused && !video.ended;
    playIcon.style.display = playing ? "none" : "block";
    pauseIcon.style.display = playing ? "block" : "none";
    const dur = resolveDuration();
    const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    curEl.textContent = formatVideoTime(cur);
    durEl.textContent = formatVideoTime(dur);
    if (dur > 0 && document.activeElement !== seekEl) {
      seekEl.value = String(Math.min(1000, Math.max(0, Math.round((cur / dur) * 1000))));
    }
  };

  const togglePlay = (e) => {
    e.stopPropagation();
    if (video.paused || video.ended) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };
  toggleBtn.addEventListener("click", togglePlay);
  video.onclick = (e) => {
    if (e.detail === 1) togglePlay(e);
  };
  seekEl.addEventListener("input", (e) => {
    e.stopPropagation();
    const dur = resolveDuration();
    if (dur > 0) {
      video.currentTime = (Number(seekEl.value) / 1000) * dur;
      curEl.textContent = formatVideoTime(video.currentTime);
    }
  });
  fsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
  });

  if (video._threesiControlsCleanup) video._threesiControlsCleanup();
  const events = ["play", "pause", "timeupdate", "loadedmetadata", "durationchange", "ended"];
  events.forEach((ev) => video.addEventListener(ev, syncUi));
  video._threesiControlsCleanup = () => events.forEach((ev) => video.removeEventListener(ev, syncUi));
  syncUi();
  slot.appendChild(controls);
}

function renderNode(node) {
  const wrap = document.createElement("section");
  const size = getNodeSize(node);
  const isImageNode = node.type === "image";
  const isVideoNode = node.type === "video";
  const isMediaCanvasNode = isImageNode || isVideoNode;
  wrap.className = "node";
  wrap.classList.toggle("selected", selectedNodeIds.has(node.id));
  wrap.dataset.id = node.id;
  wrap.dataset.type = node.type;
  wrap.style.setProperty("--x", `${node.position.x}px`);
  wrap.style.setProperty("--y", `${node.position.y}px`);
  wrap.style.setProperty("--node-width", `${size.width}px`);
  wrap.style.setProperty("--node-height", `${size.height}px`);

  const card = document.createElement("div");
  card.className = "node-card";
  card.classList.toggle("selected", selectedNodeIds.has(node.id));
  const nodeActions = isMediaCanvasNode
    ? ""
    : `
      <div class="node-actions">
        <button class="node-action" data-node-action="duplicate" title="复制"><svg viewBox="0 0 24 24"><path d="M8 8h10v10H8z"/><path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
        <button class="node-action" data-node-action="delete" title="删除"><svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg></button>
      </div>
    `;
  card.innerHTML = isMediaCanvasNode
    ? `<div class="node-body">${renderNodeBody(node)}</div>`
    : `
      <div class="node-head">
        <span class="node-title">${escapeHtml(node.data.label || node.type)}</span>
        ${nodeActions}
      </div>
      <div class="node-body">${renderNodeBody(node)}</div>
    `;

  if (isVideoNode && !node.data.loading && typeof node.data.url === "string" && node.data.url) {
    const slot = card.querySelector('[data-video-slot="1"]');
    if (slot) {
      const videoEl = getCachedVideoElement(node.id, node.data.url);
      slot.appendChild(videoEl);
      attachVideoOverlayControls(slot, videoEl, node);
    }
  }

  const resizable = !["imageConfig", "videoConfig"].includes(node.type);
  const resizeCorners = resizable ? ["se"] : [];
  const resizeHandles = resizeCorners.map((corner) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `node-resize-handle resize-${corner}`;
    button.dataset.nodeResize = corner;
    button.title = "拖拽调整节点尺寸";
    button.setAttribute("aria-label", "调整节点尺寸");
    return button;
  });

  if (isImageNode) {
    const imageTitle = document.createElement("div");
    imageTitle.className = "image-node-title";
    imageTitle.textContent = node.data.label || node.type;

    const actionTemplate = document.createElement("template");
    actionTemplate.innerHTML = renderImageActionBar().trim();
    const imageActionBar = actionTemplate.content.firstElementChild;

    const imageFooter = document.createElement("div");
    imageFooter.className = "media-toolbar image-node-footer";
    imageFooter.innerHTML = `
      <button data-node-action="image-to-image">图生图</button>
      <button data-node-action="image-to-video">图生视频</button>
      ${desktopCanvas ? '<button data-node-action="decompose-layers" title="一键拆成 3-6 张透明 PNG 图层">拆图层</button>' : ""}
    `;

    wrap.append(createNodePort("input"), imageTitle, imageActionBar, card, imageFooter, createNodePort("output"), ...resizeHandles);
    return wrap;
  }

  if (isVideoNode) {
    const videoHeader = document.createElement("div");
    videoHeader.className = "video-node-header";
    const dimsText = node.data.naturalWidth && node.data.naturalHeight
      ? `${node.data.naturalWidth} × ${node.data.naturalHeight}`
      : "";
    videoHeader.innerHTML = `
      <span class="video-node-title-text"><svg viewBox="0 0 24 24" class="video-title-icon"><polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none"/></svg>${escapeHtml(node.data.label || "生成视频")}</span>
      ${dimsText ? `<span class="video-node-dims">${escapeHtml(dimsText)}</span>` : ""}
    `;
    wrap.append(createNodePort("input"), videoHeader, card, createNodePort("output"), ...resizeHandles);
    return wrap;
  }

  wrap.append(createNodePort("input"), card, createNodePort("output"), ...resizeHandles);
  return wrap;
}

function createNodePort(type) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `node-port ${type}`;
  button.dataset.port = type;
  button.setAttribute("aria-label", type === "input" ? "输入连接点" : "输出连接点");
  button.title = type === "input" ? "连接到这里" : "从这里连线";
  return button;
}

function renderNodeBody(node) {
  if (node.type === "text") {
    return `<textarea data-field="content">${escapeHtml(node.data.content || "")}</textarea>`;
  }

  if (node.type === "llmConfig") {
    const isFloorplan = node.data.mode === "floorplan_analyze";
    const connectedImages = incomingNodes(node.id, ["image"]).filter((n) => n.data?.url).length;
    const reasoning = String(node.data.reasoning || "").trim();
    const reasoningPanel = node.data.thinking
      ? `
        <details class="reasoning-panel thinking" open>
          <summary><span class="mini-spinner"></span>思考中...</summary>
          <div>正在等待模型返回 reasoning_content。</div>
        </details>
      `
      : reasoning
        ? `
          <details class="reasoning-panel">
            <summary>思考过程</summary>
            <div>${escapeHtml(reasoning)}</div>
          </details>
        `
        : "";
    const placeholder = isFloorplan
      ? "点击下方按钮分析两张参考图，将在此生成可编辑的彩平 JSON 参数…"
      : "等待执行后输出优化后的提示词（可直接编辑）。";
    return `
      <div class="node-row"><span>模型</span><select data-field="model">${modelOptions("chat", node.data.model)}</select></div>
      ${(isFloorplan || connectedImages > 0) ? `<div class="node-indicators"><span class="indicator ${connectedImages >= (isFloorplan ? 2 : 1) ? "ready" : ""}">已连图片 ${connectedImages}${isFloorplan ? "/2" : ""}</span></div>` : ""}
      ${reasoningPanel}
      <textarea data-field="output" placeholder="${escapeHtml(placeholder)}">${escapeHtml(node.data.output || "")}</textarea>
      <button class="node-button" data-node-action="run-llm"${desktopCanvas && !chatModelAvailable(node.data.model) ? " disabled" : paidDisabledAttr("text_polish")}>${isFloorplan ? "分析并生成 JSON" : "生成文本"}</button>
      ${priceHint("text_polish")}
    `;
  }

  if (node.type === "imageConfig") {
    const prompts = incomingNodes(node.id, ["text", "llmConfig"]).length;
    const refNodes = incomingNodes(node.id, ["image"]);
    const refs = refNodes.length;
    const op = refs || node.data.imageMode === "edit" ? "edit" : "generate";
    const ready = (!desktopCanvas || desktopServiceOption(op, node.data.model))
      && (op !== "edit" || refs > 0) && refNodes.every(n => typeof n.data.url === "string" && n.data.url);
    const model = normalizeModelValue("image", node.data.model) || getDefaultModel("image");
    const caps = desktopCanvas ? desktopModelCapabilities(op, node.data.model) : null;
    const qualityChoices = caps?.resolutions?.length ? caps.resolutions : ["1K", "2K"];
    const currentQuality = normalizeCanvasImageQuality(node.data.quality, qualityChoices, caps?.defaultResolution || "2K");
    const maxRefs = caps?.maxReferences || 14;
    const estPts = desktopCanvas ? desktopEstimatedPoints(op, node.data.model, { quality: currentQuality }) : 0;
    const ptsTag = estPts > 0 ? ` · ${estPts} 积分` : "";
    return `
      <div class="node-row"><span>模型</span><select data-field="model">${canvasImageModelOptions(node, op === "edit")}</select></div>
      <div class="node-row"><span>画质</span><select data-field="quality">${options(qualityChoices, currentQuality)}</select></div>
      <div class="node-row"><span>尺寸</span><select data-field="size">${desktopCanvas
        ? desktopImageSizeOptions(node, op)
        : options(imageSizeOptions(model), getImageSizeValue(model, node.data.size))}</select></div>
      <div class="node-indicators">
        <span class="indicator ${prompts ? "ready" : ""}">提示词 ${prompts || "-"}</span>
        <span class="indicator ${refs ? "ready" : ""}">参考图 ${refs || "-"}</span>
        <span class="indicator ${refs ? "ready" : ""}">${op === "edit" && !refs ? "请连接参考图" : `已连接参考图：${refs}/${maxRefs}`}</span>
      </div>
      ${renderReferenceThumbs(refNodes)}
      <div class="node-split">
        <button class="node-button" data-node-action="generate-image"${ready ? paidDisabledAttr("image_generation") : " disabled"}>生成图片${ptsTag}</button>
        <button class="node-secondary-button" data-node-action="replace-image"${ready ? paidDisabledAttr("image_generation") : " disabled"}>重新生成${ptsTag}</button>
      </div>
      ${priceHint("image_generation")}
    `;
  }

  if (node.type === "floorplanPanel") {
    if (desktopCanvas && typeof node.data.model === "string" && node.data.model.includes("::")) {
      node.data.model = "";
    }
    const { planUrl, refUrl } = getFloorplanSlotImages(node);
    const caps = desktopCanvas ? desktopModelCapabilities("edit", node.data.model) : null;
    const qualityChoices = caps?.resolutions?.length ? caps.resolutions : ["1K", "2K", "4K"];
    const currentQuality = normalizeCanvasImageQuality(node.data.quality, qualityChoices, caps?.defaultResolution || "2K");
    const estPts = desktopCanvas ? desktopEstimatedPoints("edit", node.data.model, { quality: currentQuality }) : 0;
    const ptsTag = estPts > 0 ? ` · ${estPts} 积分` : "";
    const planDisplay = planUrl ? imageDisplaySource(planUrl) : "";
    const refDisplay = refUrl ? imageDisplaySource(refUrl) : "";
    const analyzing = Boolean(node.data.analyzing);
    const generating = Boolean(node.data.generating);
    return `
      <div class="fp-slots">
        <div class="fp-slot ${planUrl ? "has-img" : ""}" data-fp-slot="plan" data-node-action="fp-pick-plan" title="点击或拖入平面布局图">
          ${planUrl
            ? `<img src="${escapeHtml(planDisplay)}" alt="平面布局图" draggable="false"><span class="fp-slot-badge">平面图</span><button type="button" class="fp-slot-clear" data-node-action="fp-clear-plan" title="清除">×</button>`
            : `<span class="fp-slot-hint">+ 平面布局图</span><span class="fp-slot-sub">点击或拖入（锁结构）</span>`}
        </div>
        <div class="fp-slot ${refUrl ? "has-img" : ""}" data-fp-slot="ref" data-node-action="fp-pick-ref" title="点击或拖入风格参考图">
          ${refUrl
            ? `<img src="${escapeHtml(refDisplay)}" alt="风格参考图" draggable="false"><span class="fp-slot-badge">参考图</span><button type="button" class="fp-slot-clear" data-node-action="fp-clear-ref" title="清除">×</button>`
            : `<span class="fp-slot-hint">+ 风格参考图</span><span class="fp-slot-sub">点击或拖入（提风格）</span>`}
        </div>
      </div>
      <input class="fp-note-input" type="text" data-field="note" value="${escapeHtml(node.data.note || "")}" placeholder="补充要求（可选，如：客厅偏暖木、去掉浴缸）" />
      <button class="node-button" data-node-action="fp-analyze"${analyzing ? " disabled" : ""}${paidDisabledAttr("text_polish")}>${analyzing ? "分析中..." : "① 分析生成提示词"}</button>
      <textarea class="fp-prompt-box" data-field="prompt" placeholder="点击上方「① 分析生成提示词」后，可在此检查或微调再出图…">${escapeHtml(node.data.prompt || "")}</textarea>
      <div class="node-row"><span>生图模型</span><select data-field="model">${canvasImageModelOptions(node, true)}</select></div>
      <div class="node-row"><span>画质</span><select data-field="quality">${options(qualityChoices, currentQuality)}</select></div>
      <button class="node-button" data-node-action="fp-generate"${generating || (desktopCanvas && !desktopServiceOption("edit", node.data.model)) ? " disabled" : ""}${paidDisabledAttr("image_generation")}>${generating ? "生成中..." : `② 生成彩平图${ptsTag}`}</button>
      ${node.data.statusText ? `<div class="fp-status-line">${escapeHtml(node.data.statusText)}</div>` : ""}
    `;
  }

  if (node.type === "image") {
    return renderImageMedia(node);
  }

  if (node.type === "imageCompare") {
    return renderImageComparison(node);
  }

  if (node.type === "videoConfig") {
    const videoMode = getVideoNodeMode(node);
    const isOmni = videoMode === "omni_reference";
    const prompt = incomingNodes(node.id, ["text", "llmConfig"]).length;
    const imageNodes = incomingNodes(node.id, ["image"]);
    const firstFrame = imageNodes.length;
    const refVideo = incomingNodes(node.id, ["video"]).length;
    const opt = desktopCanvas ? desktopServiceOption("video", node.data.model) : null;
    const available = !desktopCanvas || (opt && videoChoiceAllowed(opt, isOmni));
    const protocol = opt?.protocol;
    const caps = desktopCanvas ? desktopModelCapabilities("video", node.data.model) : null;
    const supportsTail = caps ? Boolean(caps.supportsLastFrame) : supportsVideoTail(protocol);
    const ratioList = caps?.aspectRatios?.length ? caps.aspectRatios : (protocol === "magi" ? ["auto", ...ImageMetadata.magiVideoRatios] : ["16:9", "9:16", "1:1"]);
    const ratio = ratioList.includes(node.data.ratio) ? node.data.ratio : (caps?.defaultAspectRatio || videoRatio(protocol, node.data.ratio));
    const autoRatioLabel = isOmni ? "自动" : "跟随首帧";
    const ratioOptions = optionPairs(ratioList.map(value => [value, value === "auto" ? autoRatioLabel : value]), ratio);
    const resList = caps?.resolutions?.length ? caps.resolutions : (protocol === "magi" ? ["1080p"] : ["720p", "1080p"]);
    const currentRes = resList.includes(String(node.data.resolution || "").toLowerCase())
      ? String(node.data.resolution).toLowerCase()
      : (caps?.defaultResolution || resList[0]);
    const durations = videoDurations(caps, protocol, isOmni && refVideo).map(String);
    const currentDuration = durations.includes(String(node.data.duration)) ? String(node.data.duration) : durations.includes(String(caps?.defaultDuration)) ? String(caps.defaultDuration) : durations[0];
    const followsSource = caps?.isUpscale || (caps?.videoEdit && refVideo && isOmni);
    const estVideoPts = followsSource
      ? (caps?.isUpscale && !caps?.quoteRequired && desktopCanvas ? desktopEstimatedPoints("video", node.data.model, { duration: Number(currentDuration) || 5 }) : 0)
      : caps?.quoteRequired
        ? videoPointPreview(caps, currentRes, Number(currentDuration), !!refVideo)
        : desktopCanvas ? desktopEstimatedPoints("video", node.data.model, { duration: Number(currentDuration) }) : 0;
    const videoPtsTag = estVideoPts > 0 ? " · " + (caps?.quoteRequired ? "约 " : "") + estVideoPts + " 积分" : "";
    const actionLabel = !available ? "请选择适用模型" : caps?.quoteRequired ? "获取报价" : "生成视频";
    const indicatorsHtml = isOmni
      ? `
        <span class="indicator ${prompt ? "ready" : ""}">提示词 ${prompt ? "✓" : "可选"}</span>
        <span class="indicator ${firstFrame ? "ready" : ""}">参考图 ${Math.min(firstFrame, 4)}/4</span>
        <span class="indicator ${refVideo ? "ready" : ""}">白模/参考视频 ${refVideo ? "✓" : "可选"}</span>
      `
      : `
        <span class="indicator ${prompt ? "ready" : ""}">提示词 ${prompt ? "✓" : "-"}</span>
        <span class="indicator ${firstFrame ? "ready" : ""}">首帧 ${firstFrame ? "✓" : "-"}</span>
        ${supportsTail ? `<span class="indicator ${firstFrame === 2 ? "ready" : ""}">尾帧 ${firstFrame === 2 ? "✓" : "可选"}</span>` : '<span class="indicator">尾帧 -</span>'}
      `;
    return `
      <div class="node-row"><span>模式</span><select data-field="videoMode">${optionPairs([["first_last_frame", "首尾帧"], ["omni_reference", "全能参考"]], videoMode)}</select></div>
      <div class="node-row"><span>模型</span><select data-field="model">${desktopCanvas ? desktopModelOptions("video", node.data.model, isOmni) : modelOptions("video", node.data.model)}</select></div>
      <div class="node-row"><span>比例</span>${ratioList.length === 1 && ratioList[0] === "auto" ? `<span>${autoRatioLabel}</span>` : `<select data-field="ratio">${ratioOptions}</select>`}</div>
      <div class="node-row"><span>分辨率</span>${resList.length === 1 ? `<span>${escapeHtml(resList[0].toUpperCase())}</span>` : `<select data-field="resolution">${optionPairs(resList.map(r => [r, r.toUpperCase()]), currentRes)}</select>`}</div>
      ${followsSource ? `<div class="node-row"><span>时长</span>${caps.videoEdit ? "编辑原视频 · 限 4/6/8/10 秒" : (!caps.quoteRequired ? "跟随源视频 · 限 30 秒内" : "跟随源视频")}</div>` : `<div class="node-row"><span>时长</span>${!available || !durations.length ? '<span>—</span>' : `<label class="duration-slider"><input type="range" aria-label="视频时长" data-field="duration" data-seconds="${durations.join(",")}" min="0" max="${durations.length - 1}" value="${Math.max(0, durations.indexOf(currentDuration))}"${durations.length === 1 ? " disabled" : ""}><output>${currentDuration}s</output></label>`}</div>`}
      <div class="node-indicators">${indicatorsHtml}</div>
      ${isOmni && imageNodes.length ? renderReferenceThumbs(imageNodes.slice(0, 4)) : ""}
      <button class="node-button" data-node-action="generate-video"${available ? paidDisabledAttr("video_generation") : " disabled"}>${actionLabel}${available ? videoPtsTag : ""}</button>
      ${priceHint("video_generation")}
    `;
  }

  if (node.type === "video") {
    const cornerActions = `
      <div class="video-corner-actions">
        ${node.data.url && desktopCanvas ? '<button type="button" class="video-corner-btn" data-node-action="save-video" title="下载视频" aria-label="下载视频"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg></button>' : ""}
        <button type="button" class="video-corner-btn" data-node-action="duplicate" title="复制" aria-label="复制"><svg viewBox="0 0 24 24"><path d="M8 8h10v10H8z"/><path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>
        <button type="button" class="video-corner-btn" data-node-action="delete" title="删除" aria-label="删除"><svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg></button>
      </div>
    `;
    const media = node.data.loading
      ? `<div class="video-preview loading-card" style="--preview-bg:${node.data.gradient || ""}">生成中</div>`
      : node.data.url
        ? `<div class="video-preview has-video" data-video-slot="1" style="--preview-bg:${node.data.gradient || ""}">${cornerActions}</div>`
        : `<div class="empty-media video-empty-media">
            ${cornerActions}
            <span class="empty-media-text">等待视频输出</span>
            ${desktopCanvas && node.data.taskId && node.data.serviceChoice
              ? '<button type="button" class="video-empty-action" data-node-action="refresh">继续查询</button>'
              : desktopCanvas
                ? '<button type="button" class="video-empty-action" data-node-action="upload-video">上传本地视频</button>'
                : ""}
          </div>`;
    return `
      ${media}
      ${node.data.error ? `<div class="video-node-error" title="${escapeHtml(node.data.error)}">${escapeHtml(node.data.error)}</div>` : ""}
    `;
  }

  return "";
}

function renderImageComparison(node) {
  const images = incomingNodes(node.id, ["image"]).slice(0, 2);
  const storedSplit = Number(node.data.split);
  const split = clamp(Number.isFinite(storedSplit) ? storedSplit : 50, 0, 100);
  const panX = Number(node.data.comparePanX) || 0;
  const panY = Number(node.data.comparePanY) || 0;
  const imageMarkup = (imageNode, side) => {
    const source = typeof imageNode?.data?.url === "string" ? imageNode.data.url : "";
    const displaySource = source ? imageDisplaySource(source) : "";
    const label = imageNode?.data?.label || `图片 ${side}`;
    return source
      ? `<img class="comparison-image generated-image" src="${escapeHtml(displaySource || transparentPixel)}" data-asset-url="${escapeHtml(source)}" alt="${escapeHtml(label)}" draggable="false" style="transform:translate(${panX}px, ${panY}px)">`
      : `<div class="comparison-empty">连接图片 ${side}</div>`;
  };
  const left = imageMarkup(images[0], "A");
  const right = imageMarkup(images[1], "B");
  return `
    <div class="comparison-controls">
      <button type="button" data-node-action="compare-swap" title="交换图片 A/B">交换</button>
      <button type="button" data-node-action="compare-reset" title="重置位置与分界线">重置</button>
    </div>
    <div class="comparison-stage slider-mode" data-compare-stage>
      <div class="comparison-layer comparison-base">${left}</div>
      <div class="comparison-layer comparison-overlay" style="clip-path:inset(0 ${100 - split}% 0 0)">${right}</div>
      <div class="comparison-divider" data-compare-divider style="left:${split}%" role="slider" aria-label="对比分界线" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${split}"><span></span></div>
    </div>
    <div class="comparison-labels"><span>A · ${escapeHtml(images[0]?.data?.label || "等待连接")}</span><span>B · ${escapeHtml(images[1]?.data?.label || "等待连接")}</span></div>
    <div class="node-tip">拖动中间分界线直接对比；拖动画面可同步移动两张图。</div>
  `;
}

function resetComparisonView(nodeId) {
  const node = getNode(nodeId);
  if (node?.type !== "imageCompare") return;
  updateNode(nodeId, { comparePanX: 0, comparePanY: 0, split: 50 });
}

function swapComparisonImages(nodeId) {
  const indexes = state.edges
    .map((edge, index) => ({ edge, index }))
    .filter(({ edge }) => edge.target === nodeId && getNode(edge.source)?.type === "image")
    .slice(0, 2);
  if (indexes.length < 2) {
    showToast("连接两张图片后才能交换");
    return;
  }
  commitHistory();
  const first = state.edges[indexes[0].index];
  state.edges[indexes[0].index] = state.edges[indexes[1].index];
  state.edges[indexes[1].index] = first;
  state.edges[indexes[0].index].data = { ...state.edges[indexes[0].index].data, label: "图片 A" };
  state.edges[indexes[1].index].data = { ...state.edges[indexes[1].index].data, label: "图片 B" };
  saveState();
  render();
}

function renderReferenceThumbs(refNodes = []) {
  if (!refNodes.length) {
    return `<div class="reference-thumbs empty">暂无参考图</div>`;
  }
  return `
    <div class="reference-thumbs" aria-label="已连接参考图">
      ${refNodes.map((node, index) => {
        const source = typeof node.data.url === "string" ? node.data.url : "";
        const displaySource = source ? imageDisplaySource(source) : "";
        return `
          <div class="reference-thumb" title="${escapeHtml(node.data.label || `参考图 ${index + 1}`)}">
            ${displaySource
              ? `<img src="${escapeHtml(displaySource || transparentPixel)}" data-asset-url="${escapeHtml(source)}" alt="${escapeHtml(node.data.label || `参考图 ${index + 1}`)}" loading="lazy" referrerpolicy="no-referrer">`
              : `<span>${index + 1}</span>`}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderImageMedia(node) {
  if (node.data.loading) {
    return `<div class="image-preview loading-card" style="--preview-bg:${node.data.gradient || ""}">创作中</div>`;
  }

  if (typeof node.data.url === "string" && node.data.url) {
    const source = node.data.url;
    const displaySource = imageDisplaySource(source);
    const url = escapeHtml(source);
    const displayUrl = escapeHtml(displaySource || transparentPixel);
    const originalLink = isIndexedImageSource(source)
      ? ""
      : `<a href="${url}" target="_blank" rel="noreferrer">打开原图</a>`;
    const metadata = window.ImageMetadata?.formatImageMetadata(node.data.naturalWidth, node.data.naturalHeight) || "";
    const metadataBadge = metadata ? `<div class="image-metadata-badge">${escapeHtml(metadata)}</div>` : "";
    const generationError = node.data.error
      ? `<div class="image-generation-error" title="${escapeHtml(node.data.error)}">生成失败：${escapeHtml(node.data.error)}</div>`
      : "";
    return `
      <div class="image-preview has-image" style="--preview-bg:${node.data.gradient || ""}">
        <img class="generated-image" src="${displayUrl}" data-asset-url="${escapeHtml(source)}" alt="${escapeHtml(node.data.label || "生成图片")}" loading="lazy" referrerpolicy="no-referrer">
        ${metadataBadge}
        ${generationError}
        <div class="image-load-error">
          <strong>图片加载失败</strong>
          ${originalLink}
        </div>
      </div>
    `;
  }

  if (node.data.url) {
    return `<div class="image-preview simulated-preview" style="--preview-bg:${node.data.gradient || ""}"><span>模拟结果</span></div>`;
  }

  if (node.data.error) {
    return `<div class="empty-media error-media">${escapeHtml(node.data.error)}</div>`;
  }

  return `<div class="empty-media">等待图片输出</div>`;
}

function renderImageActionBar() {
  return `
    <div class="image-action-bar" aria-label="图片工具">
      <button type="button" class="image-action-button" data-node-action="preview-image" title="全屏" aria-label="全屏">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
      </button>
      <button type="button" class="image-action-button" data-node-action="copy-image" title="复制图片" aria-label="复制图片">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/></svg>
      </button>
      <button type="button" class="image-action-button" data-node-action="edit-image" title="编辑图片" aria-label="编辑图片">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>
      </button>
      <button type="button" class="image-action-button" data-node-action="crop-image" title="裁切" aria-label="裁切">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3v15h15"/><path d="M3 6h15v15"/></svg>
      </button>
      <button type="button" class="image-action-button danger" data-node-action="delete" title="删除" aria-label="删除">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg>
      </button>
    </div>
  `;
}

function imageDisplaySource(source) {
  const assetId = getIndexedImageId(source);
  if (assetId) return imageAssetObjectUrls.get(assetId) || "";
  if (/^https?:\/\//i.test(source)) {
    return apiUrl(`/api/image-proxy?url=${encodeURIComponent(source)}`);
  }
  return source;
}

function isIndexedImageSource(source) {
  return Boolean(getIndexedImageId(source));
}

function getIndexedImageId(source) {
  const text = String(source || "");
  return text.startsWith(imageAssetPrefix) ? text.slice(imageAssetPrefix.length) : "";
}

function openImageAssetDb() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB unavailable"));
  if (imageAssetDbPromise) return imageAssetDbPromise;
  imageAssetDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("huobao-canvas-assets", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("images", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
  return imageAssetDbPromise;
}

async function putImageAsset(record) {
  const db = await openImageAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("images", "readwrite");
    tx.objectStore("images").put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
  });
}

async function getImageAsset(assetId) {
  const db = await openImageAssetDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("images", "readonly").objectStore("images").get(assetId);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("IndexedDB read failed"));
  });
}

function shouldPersistImageSource(source) {
  return /^data:image\//i.test(String(source || "")) && String(source).length > 120000;
}

async function persistImageSource(source) {
  if (desktopCanvas && /^data:image\//i.test(source)) return storeDesktopCanvasImage(source);
  if (!shouldPersistImageSource(source)) return source;
  try {
    const blob = await (await fetch(source)).blob();
    const id = makeId();
    await putImageAsset({ id, blob, type: blob.type || "image/png", createdAt: new Date().toISOString() });
    imageAssetObjectUrls.set(id, URL.createObjectURL(blob));
    return `${imageAssetPrefix}${id}`;
  } catch (error) {
    console.warn("Failed to persist image asset", error);
    return source;
  }
}

async function loadImageAssetObjectUrl(assetId) {
  if (!assetId) return "";
  if (imageAssetObjectUrls.has(assetId)) return imageAssetObjectUrls.get(assetId);
  const record = await getImageAsset(assetId);
  if (!record?.blob) return "";
  const objectUrl = URL.createObjectURL(record.blob);
  imageAssetObjectUrls.set(assetId, objectUrl);
  return objectUrl;
}

async function resolveImageForApi(source) {
  if (desktopCanvas && typeof source === "string" && source.startsWith("/api/project-assets/")) {
    const reply = await fetch(source);
    if (!reply.ok) throw new Error("无法读取参考图片。");
    return compressImageBlob(await reply.blob());
  }
  const assetId = getIndexedImageId(source);
  if (!assetId) {
    if (!/^data:image\//i.test(String(source || ""))) return typeof source === "string" ? source : "";
    return compressImageDataUrl(source);
  }
  const record = await getImageAsset(assetId);
  if (!record?.blob) return "";
  return compressImageBlob(record.blob);
}

async function resolveVideoForApi(source) {
  if (!source || typeof source !== "string") return "";
  if (/^data:video\//i.test(source)) return source;
  if (source.startsWith("/api/project-assets/") || source.startsWith("blob:")) {
    const reply = await fetch(source);
    if (!reply.ok) throw new Error("无法读取参考视频。");
    const blob = await reply.blob();
    if (!/^video\/(mp4|webm)$/i.test(blob.type)) throw new Error("参考视频仅支持 MP4 或 WebM，请先转码。");
    if (blob.size * 4 / 3 >= 64_000_000) throw new Error("参考视频过大，请压缩至 45 MiB 以下，连接图片时还需预留空间。");
    return blobToDataUrl(blob);
  }
  return "";
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Blob read failed"));
    reader.readAsDataURL(blob);
  });
}

async function compressImageBlob(blob) {
  if (!blob || blob.size < 1_500_000) return blobToDataUrl(blob);
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return blobToDataUrl(blob);
  }
  try {
    return canvasImageToDataUrl(bitmap, blob.type);
  } finally {
    bitmap.close?.();
  }
}

async function compressImageDataUrl(source) {
  if (String(source || "").length < 2_000_000) return source;
  const blob = await (await fetch(source)).blob();
  return compressImageBlob(blob);
}

function canvasImageToDataUrl(image, sourceType = "image/jpeg") {
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, width, height);
  const type = sourceType === "image/png" && width * height < 1_000_000 ? "image/png" : "image/jpeg";
  return canvas.toDataURL(type, type === "image/jpeg" ? 0.86 : undefined);
}

function syncImageNodeMetrics(img) {
  const node = getNode(img.closest(".node")?.dataset.id);
  if (!node || node.type !== "image" || !img.naturalWidth || !img.naturalHeight) return;
  const ratio = img.naturalWidth / img.naturalHeight;
  const changed = Math.abs(Number(node.data.aspectRatio || 0) - ratio) > 0.001
    || node.data.naturalWidth !== img.naturalWidth
    || node.data.naturalHeight !== img.naturalHeight;
  if (!changed) return;
  node.data.aspectRatio = ratio;
  node.data.naturalWidth = img.naturalWidth;
  node.data.naturalHeight = img.naturalHeight;
  saveState();
  render();
}

function hydrateAssetImages() {
  document.querySelectorAll(".generated-image[data-asset-url]").forEach((img) => {
    if (img.complete) syncImageNodeMetrics(img);
    const assetId = getIndexedImageId(img.dataset.assetUrl);
    if (!assetId || img.dataset.assetLoading === "1") return;
    if (imageAssetObjectUrls.has(assetId)) {
      img.src = imageAssetObjectUrls.get(assetId);
      return;
    }
    img.dataset.assetLoading = "1";
    loadImageAssetObjectUrl(assetId)
      .then((objectUrl) => {
        if (objectUrl && img.isConnected) img.src = objectUrl;
      })
      .catch(() => img.closest(".image-preview")?.classList.add("image-load-failed"))
      .finally(() => {
        delete img.dataset.assetLoading;
      });
  });
}

function options(values, current) {
  return values.map((value) => `<option ${value === current ? "selected" : ""}>${escapeHtml(value)}</option>`).join("");
}

function optionPairs(pairs, current) {
  return pairs.map(([value, label]) => {
    const selected = value === current || label === current ? "selected" : "";
    return `<option value="${escapeHtml(value)}" ${selected}>${escapeHtml(label)}</option>`;
  }).join("");
}

function getNode(id) {
  return state.nodes.find((node) => node.id === id);
}

function incomingNodes(targetId, types) {
  return state.edges
    .filter((edge) => edge.target === targetId)
    .map((edge) => getNode(edge.source))
    .filter((node) => node && types.includes(node.type));
}

function getGroup(id) {
  return state.groups.find((group) => group.id === id);
}

function findGroupByNodeId(nodeId) {
  return state.groups.find((group) => group.nodeIds.includes(nodeId));
}

function findExactGroup(nodeIds) {
  const selected = [...nodeIds].sort().join("|");
  return state.groups.find((group) => group.nodeIds.length === nodeIds.length && [...group.nodeIds].sort().join("|") === selected);
}

function setSelectedNodes(ids = []) {
  const valid = ids.filter((id) => getNode(id));
  selectedNodeIds = new Set(valid);
  selectedNodeId = valid[0] || null;
  if (desktopCanvas) desktopContext?.selected(valid.length === 1 ? selectedNodeId : null);
  selectedEdgeId = null;
  updateNodeSelectionClasses();
  renderEdges();
}

function updateNodeSelectionClasses() {
  document.querySelectorAll(".node").forEach((element) => {
    const selected = selectedNodeIds.has(element.dataset.id);
    element.classList.toggle("selected", selected);
    element.querySelector(".node-card")?.classList.toggle("selected", selected);
  });
}

function cleanGroups() {
  const existingIds = new Set(state.nodes.map((node) => node.id));
  state.groups = state.groups
    .map((group) => ({
      ...group,
      nodeIds: group.nodeIds.filter((id) => existingIds.has(id)),
    }))
    .filter((group) => group.nodeIds.length > 1);
}

function updateNode(id, patch) {
  state.nodes = state.nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...patch } } : node));
  saveState();
  render();
}

function nextNodePosition(type) {
  const { width, height } = nodeSizes[type];
  const center = getViewportCenter();
  const columns = Math.max(1, Math.floor((viewport.clientWidth - 128) / state.view.zoom / (width + 32)));
  const start = Math.floor((columns - 1) / 2);
  const boxes = state.nodes.map(n => ({ ...n.position, ...getRenderedNodeSize(n) }));
  for (let row = 0; row <= boxes.length + 2; row++) {
    for (let i = 0; i < columns; i++) {
      const x = Math.round(center.x - width / 2 + (((start + i) % columns) - (columns - 1) / 2) * (width + 32));
      const y = Math.round(center.y - height / 2 + row * (Math.max(height, 360) + 56));
      if (!boxes.some(b => x < b.x + b.width + 16 && x + width + 16 > b.x
        && y < b.y + Math.max(b.height, 360) + 16 && y + Math.max(height, 360) + 16 > b.y)) return { x, y };
    }
  }
  return center;
}

function addNode(type, position, data = {}) {
  commitHistory();
  if (!position) {
    position = nextNodePosition(type);
    if (position.y * state.view.zoom + state.view.y > viewport.clientHeight - 120) {
      state.view.y = viewport.clientHeight / 2 - (position.y + nodeSizes[type].height / 2) * state.view.zoom;
    }
  }
  const defaults = {
    text: { label: "文本节点", content: "" },
    llmConfig: { label: "LLM 文本生成", model: getDefaultModel("chat") },
    imageConfig: { label: "文生图", model: getDefaultModel("image"), quality: "1K", size: getImageSizeValue(getDefaultModel("image"), "2048x2048") },
    image: { label: "图片节点", url: false },
    imageCompare: { label: "图片对比", split: 50, comparePanX: 0, comparePanY: 0 },
    videoConfig: { label: "视频生成", videoMode: "first_last_frame", model: getDefaultModel("video"), ratio: desktopCanvas ? "auto" : "16:9", duration: 5 },
    video: { label: "视频节点", url: false },
    floorplanPanel: {
      label: "彩平图工作流",
      model: getDefaultModel("image"),
      quality: "2K",
      size: "auto",
      planUrl: "",
      refUrl: "",
      note: "",
      prompt: "",
      statusText: "",
    },
  };
  const node = {
    id: makeId(),
    type,
    position: { x: position.x, y: position.y },
    data: { ...defaults[type], ...data },
  };
  state.nodes = [...state.nodes, node];
  setSelectedNodes([node.id]);
  nodeMenu.hidden = true;
  saveState();
  render();
  return node.id;
}

function addEdge(source, target, type = "default", data = {}) {
  if (source === target || state.edges.some((edge) => edge.source === source && edge.target === target)) return false;
  commitHistory();
  state.edges = [...state.edges, { id: makeId(), source, target, type, data }];
  saveState();
  render();
  return true;
}

function removeEdge(edgeId) {
  if (!state.edges.some((edge) => edge.id === edgeId)) return false;
  commitHistory();
  state.edges = state.edges.filter((edge) => edge.id !== edgeId);
  if (selectedEdgeId === edgeId) selectedEdgeId = null;
  saveState();
  render();
  return true;
}

function removeNode(id) {
  removeNodes([id]);
}

function removeNodes(ids) {
  const targets = new Set(ids);
  if (!targets.size) return;
  commitHistory();
  state.nodes = state.nodes.filter((node) => !targets.has(node.id));
  state.edges = state.edges.filter((edge) => !targets.has(edge.source) && !targets.has(edge.target));
  cleanGroups();
  setSelectedNodes([]);
  saveState();
  render();
}

function duplicateNode(id) {
  const node = getNode(id);
  if (!node) return;
  return addNode(node.type, { x: node.position.x + 36, y: node.position.y + 36 }, { ...node.data, label: `${node.data.label} copy` });
}

function createGroupFromSelection() {
  const ids = [...selectedNodeIds].filter((id) => getNode(id));
  if (ids.length < 2) {
    showToast("至少选择两个节点才能群组化");
    return;
  }
  commitHistory();
  const id = makeId();
  state.groups = [
    ...state.groups.filter((group) => !ids.every((nodeId) => group.nodeIds.includes(nodeId))),
    { id, label: `群组 ${state.groups.length + 1}`, nodeIds: ids },
  ];
  saveState();
  render();
  showToast("已创建群组");
}

function renameGroup(groupId) {
  const group = getGroup(groupId);
  if (!group) return;
  const label = window.prompt("重命名群组", group.label || "未命名群组");
  if (label === null) return;
  const nextLabel = label.trim();
  if (!nextLabel) return;
  commitHistory();
  state.groups = state.groups.map((item) => (item.id === groupId ? { ...item, label: nextLabel } : item));
  saveState();
  render();
}

function dissolveGroup(groupId) {
  if (!getGroup(groupId)) return;
  commitHistory();
  state.groups = state.groups.filter((group) => group.id !== groupId);
  saveState();
  render();
  showToast("群组已解散");
}

function refreshGroup(groupId) {
  const group = getGroup(groupId);
  if (!group) return;
  group.nodeIds.forEach((id) => refreshNode(id));
}

function hasApiKey(kind = "chat") {
  if (backendConfig.services?.[kind]) return Boolean(backendConfig.services[kind].configured);
  return Boolean(backendConfig.configured);
}

async function apiFetch(path, options = {}) {
  let response;
  try {
    response = await fetch(apiUrl(path), {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (error) {
    throw new Error(`无法连接本地后端服务，请确认 ${backendOrigin} 正在运行。原始错误：${error.message}`);
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const message = (typeof data?.error === "string" ? data.error : data?.error?.message) || data?.message || data?.raw || `HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}

function apiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${backendOrigin}${path.startsWith("/") ? path : `/${path}`}`;
}

function backendResourceUrl(url) {
  const value = String(url || "");
  return value.startsWith("/api/") ? apiUrl(value) : value;
}

const seedreamImageSizes = ["1024x1024", "1536x1024", "2048x2048", "4096x2160"];
const gptImageSizes = ["1024x1024", "1024x1536", "1536x1024"];
const fluxImageRatios = ["1:1", "16:9", "9:16", "21:9", "3:2", "2:3"];
const geminiImageRatios = ["1:1", "16:9", "9:16", "21:9", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "4:1", "1:4", "8:1", "1:8"];

function isGptImageModel(model) {
  return normalizeModelValue("image", model) === "gpt-image-1";
}

function isFluxImageModel(model) {
  return normalizeModelValue("image", model).toLowerCase().includes("flux");
}

function isGeminiImageModel(model) {
  return normalizeModelValue("image", model).toLowerCase().startsWith("gemini-");
}

function imageSizeOptions(model) {
  if (desktopCanvas) return ImageMetadata.cameraImageRatios;
  if (isGeminiImageModel(model)) return geminiImageRatios;
  if (isGptImageModel(model)) return gptImageSizes;
  if (isFluxImageModel(model)) return fluxImageRatios;
  return seedreamImageSizes;
}

function getImageSizeValue(model, size) {
  if (desktopCanvas) return desktopImageRatio(size);
  const value = String(size || "");
  const choices = imageSizeOptions(model);
  if (choices.includes(value)) return value;
  if (isGeminiImageModel(model)) return "1:1";
  if (isGptImageModel(model)) return "1024x1024";
  if (isFluxImageModel(model)) return "1:1";
  return "2048x2048";
}

function normalizeImageSize(size) {
  if (!size) return "2K";
  if (String(size).includes("4096")) return "4K";
  if (String(size).includes("2048")) return "2K";
  return String(size);
}

function getNodePrompt(targetId) {
  return incomingNodes(targetId, ["text", "llmConfig"])
    .map((node) => node.data.output || node.data.content || "")
    .filter(Boolean)
    .join("\n\n");
}

async function polishWithApi(text, model = getDefaultModel("chat")) {
  const result = await polishResultWithApi(text, model);
  return result.text || text;
}

async function polishResultWithApi(text, model = getDefaultModel("chat"), extra = {}) {
  if (desktopCanvas) return desktopCanvasRequest("polish", "chat", { text, ...extra, ...(model ? { textModel: model } : {}) });
  const data = await apiFetch("/api/chat/polish", {
    method: "POST",
    body: JSON.stringify({
      projectId: projectLibrary.activeProjectId,
      model: normalizeModelValue("chat", model) || getDefaultModel("chat"),
      text,
    }),
  });
  return {
    text: data?.text || text,
    reasoning: data?.reasoning_content || data?.reasoning || "",
  };
}

async function requestImageGeneration(configNode, prompt, refImages = []) {
  if (desktopCanvas) {
    const operation = refImages.length ? "edit" : "generate";
    const caps = desktopModelCapabilities(operation, configNode.data.model);
    const rawRatio = configNode.data.size === "auto" ? "auto" : desktopImageRatio(configNode.data.size);
    const aspectRatio = caps?.aspectRatios?.includes(rawRatio) ? rawRatio : (caps?.defaultAspectRatio || rawRatio);
    const quality = normalizeCanvasImageQuality(configNode.data.quality, caps?.resolutions, caps?.defaultResolution || "2K");
    const data = await desktopCanvasRequest("images", operation, {
      operation, prompt, aspectRatio, quality, referenceImages: refImages,
      requestId: crypto.randomUUID(),
    }, configNode.data.model);
    if (Array.isArray(data.images) && data.images.length > 1) {
      const persisted = [];
      for (const rawImg of data.images) {
        persisted.push(await persistImageSource(rawImg));
      }
      return { url: persisted[0], images: persisted };
    }
    return persistImageSource(data.image);
  }
  const body = buildImageGenerationBody(configNode, prompt, refImages);
  body.projectId = projectLibrary.activeProjectId;

  const data = await apiFetch("/api/images/generations", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const source = extractImageSource(data);
  if (!source) throw new Error("图像接口未返回可显示的图片地址或 base64 数据");
  return persistImageSource(source);
}

function buildImageGenerationBody(configNode, prompt, refImages = []) {
  const model = normalizeModelValue("image", configNode.data.model) || getDefaultModel("image");
  const size = getImageSizeValue(model, configNode.data.size);

  if (isGptImageModel(model)) {
    return {
      model,
      prompt,
      size,
      n: 1,
    };
  }

  if (isFluxImageModel(model)) {
    return {
      model,
      prompt,
      aspect_ratio: size,
      n: 1,
    };
  }

  if (isGeminiImageModel(model)) {
    const body = {
      model,
      prompt,
      size,
      quality: configNode.data.quality,
      n: 1,
    };
    if (refImages.length) body.image = refImages;
    return body;
  }

  const body = {
    model,
    prompt,
    sequential_image_generation: "disabled",
    size: normalizeImageSize(size),
    watermark: false,
  };
  if (refImages.length) body.image = refImages;
  return body;
}

function extractImageSource(payload) {
  const visited = new Set();
  const preferredKeys = ["url", "image_url", "imageUrl", "output_url", "outputUrl", "b64_json", "base64", "image_base64"];
  const containerKeys = ["data", "images", "image", "output", "result", "results"];

  const scan = (value, hint = "") => {
    if (!value) return "";
    if (typeof value === "string") return normalizeImageSource(value, hint);
    if (typeof value !== "object") return "";
    if (visited.has(value)) return "";
    visited.add(value);

    if (Array.isArray(value)) {
      for (const item of value) {
        const found = scan(item, hint);
        if (found) return found;
      }
      return "";
    }

    for (const key of preferredKeys) {
      if (key in value) {
        const found = scan(value[key], key);
        if (found) return found;
      }
    }

    for (const key of containerKeys) {
      if (key in value) {
        const found = scan(value[key], key);
        if (found) return found;
      }
    }

    for (const item of Object.values(value)) {
      const found = scan(item, hint);
      if (found) return found;
    }
    return "";
  };

  return scan(payload);
}

function normalizeImageSource(value, hint = "") {
  const source = String(value || "").trim();
  if (!source) return "";
  if (/^(https?:\/\/|data:image\/|blob:)/i.test(source)) return source;
  const looksBase64 = /^[A-Za-z0-9+/=\s]+$/.test(source) && (source.length > 200 || /b64|base64/i.test(hint));
  if (looksBase64) return `data:image/png;base64,${source.replace(/\s/g, "")}`;
  return "";
}

function getVideoNodeMode(node) {
  return node?.data?.videoMode === "omni_reference" ? "omni_reference" : "first_last_frame";
}

function syncVideoConfigEdgeLabels(configId) {
  const config = getNode(configId);
  if (!config || config.type !== "videoConfig") return;
  const isOmni = getVideoNodeMode(config) === "omni_reference";
  const protocol = desktopCanvas && desktopServiceOption("video", config.data.model)?.protocol;
  const caps = desktopCanvas ? desktopModelCapabilities("video", config.data.model) : null;
  const supportsTail = Boolean(caps?.supportsLastFrame) || supportsVideoTail(protocol);
  let imageIndex = 0;
  state.edges = state.edges.map((edge) => {
    if (edge.target !== configId) return edge;
    const source = getNode(edge.source);
    if (source?.type !== "image") return edge;
    imageIndex += 1;
    const label = isOmni ? `参考图 ${imageIndex}` : (supportsTail && imageIndex > 1 ? "尾帧" : "首帧");
    return { ...edge, type: "imageRole", data: { ...(edge.data || {}), label } };
  });
}

function buildOmniVideoPrompt(rawPrompt, imageCount, hasRefVideo) {
  const trimmed = String(rawPrompt || "").trim();
  if (hasRefVideo) {
    if (/@Video\s*1/i.test(trimmed)) return trimmed;
    let directive = "";
    if (imageCount > 1) {
      directive = `严格按照 @Video 1 白模视频的起始相机角度、空间透视关系与全程运镜轨迹生成写实视频；@Image 1 至 @Image ${imageCount} 仅作为该空间的真实材质、软装、灯光与色彩参考，切勿将参考图构图直接作为视频首帧。`;
    } else if (imageCount === 1) {
      directive = "严格按照 @Video 1 白模视频的起始相机角度、空间透视关系与全程运镜轨迹生成写实视频；@Image 1 仅作为该空间的真实材质、软装、灯光与色彩参考，切勿将 @Image 1 的构图直接作为视频首帧。";
    } else {
      directive = "严格按照 @Video 1 的起始相机角度、空间透视关系与全程运镜轨迹生成写实视频。";
    }
    return trimmed ? `${directive} ${trimmed}` : directive;
  }
  return trimmed || "保持参考图空间的真实材质、软装与光影一致，镜头平稳推进，自然呈现空间纵深。";
}

function supportsVideoTail(protocol) {
  return protocol === "seedance" || protocol === "magi";
}

function videoRatio(protocol, storedRatio) {
  if (protocol === "seedance") return "auto";
  if (protocol === "magi") return ImageMetadata.magiVideoRatios.includes(storedRatio) ? storedRatio : "auto";
  return ["16:9", "9:16", "1:1"].includes(storedRatio) ? storedRatio : "16:9";
}

function videoDurations(caps, protocol, reference) {
  const defaults = protocol === "magi" ? Array.from({ length: 27 }, (_, i) => i + 4) : [5, 8, 10];
  return (caps?.durations?.length ? caps.durations : defaults)
    .filter(d => !reference || !caps?.referenceMaxDuration || d <= caps.referenceMaxDuration);
}

function videoPointPreview(caps, resolution, duration, video) {
  if (caps.isUpscale || !Array.isArray(caps.previewRates)) return 0;
  const matching = caps.previewRates.filter(r => (!r.resolution || r.resolution === resolution)
    && (!r.duration || Number(r.duration) === duration));
  let candidates = matching.filter(r => !r.reference || (video ? r.reference === "video" : r.reference === "image" || r.reference === "none"));
  let multiplier = 1;
  // Domestic HappyWan reference generation. Prefer an explicit video price if provided.
  if (video && caps.videoReferenceMultiplier && !matching.some(r => r.reference === "video")) {
    candidates = matching.filter(r => !r.reference || r.reference === "image" || r.reference === "none");
    multiplier = caps.videoReferenceMultiplier;
  }
  if (!candidates.length) return 0;
  const rate = Math.max(...candidates.map(r => r.points)) * multiplier;
  const seconds = Math.max(duration, caps.minBillableSeconds || 0);
  return Math.ceil(Number((rate * (caps.rateUnit === "second" ? seconds : 1)).toFixed(6)));
}

async function referenceVideoSeconds(src) {
  // Some WebM recordings have no duration until transcoded. The provider measures the uploaded clip.
  return new Promise(resolve => {
    const media = document.createElement("video");
    const finish = () => {
      clearTimeout(timer);
      const seconds = media.duration;
      media.onloadedmetadata = media.onerror = null;
      media.removeAttribute("src");
      media.load();
      resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : undefined);
    };
    const timer = setTimeout(finish, 4000);
    media.preload = "metadata";
    media.onloadedmetadata = media.onerror = finish;
    media.src = src;
  });
}

async function requestVideoCreate(configNode, prompt, images, firstFrame, referenceVideo = "") {
  const videoMode = getVideoNodeMode(configNode);
  const isOmni = videoMode === "omni_reference";
  if (desktopCanvas) {
    if (!images[0] && !(isOmni && referenceVideo)) {
      throw new Error(isOmni ? "请先连接参考图或白模/参考视频。" : "请先连接一张图片作为首帧。");
    }
    const selected = desktopServiceOption("video", configNode.data.model);
    const protocol = selected?.protocol;
    const caps = desktopModelCapabilities("video", configNode.data.model);
    const supportsTail = Boolean(caps?.supportsLastFrame) || supportsVideoTail(protocol);
    if (!selected || !videoChoiceAllowed(selected, isOmni)) throw new Error("请选择与当前模式匹配的视频模型。");
    if (caps?.isUpscale && (!referenceVideo || images.length)) throw new Error("视频超分仅需一段视频。");
    if (isOmni) {
      if (images.length > 4) throw new Error("全能参考模式最多连接 4 张参考图。");
    } else if (images.length > (supportsTail ? 2 : 1)) {
      throw new Error("请连接一张首帧，或各连接一张首帧和尾帧。");
    }
    const allowedRatios = caps?.aspectRatios?.length ? caps.aspectRatios : ["16:9", "9:16", "1:1"];
    let aspectRatio = allowedRatios.includes(configNode.data.ratio) ? configNode.data.ratio : (caps?.defaultAspectRatio || videoRatio(protocol, configNode.data.ratio));
    if (protocol === "magi" && aspectRatio === "auto" && images[0]) {
      const dimensions = firstFrame?.naturalWidth && firstFrame?.naturalHeight
        ? firstFrame : await loadImageFromUrl(images[0]);
      aspectRatio = ImageMetadata.formatAspectRatio(dimensions.naturalWidth, dimensions.naturalHeight);
      if (!ImageMetadata.magiVideoRatios.includes(aspectRatio)) {
        throw new Error("MAGI-2 不支持首帧的画幅，请手动选择视频比例。");
      }
    }
    const allowedDurations = videoDurations(caps, protocol, referenceVideo);
    const requestedDur = Number(configNode.data.duration);
    if (!allowedDurations.length) throw new Error("当前模型不支持此参考视频时长");
    const duration = allowedDurations.includes(requestedDur) ? requestedDur
      : allowedDurations.includes(caps?.defaultDuration) ? caps.defaultDuration : allowedDurations[0];
    const allowedRes = caps?.resolutions?.length ? caps.resolutions : ["1080p"];
    const requestedRes = String(configNode.data.resolution || "").toLowerCase();
    const resolution = allowedRes.includes(requestedRes) ? requestedRes : (caps?.defaultResolution || allowedRes[0]);
    let referenceSeconds;
    if (referenceVideo) {
      if (!/^data:video\/(?:mp4|webm);base64,/i.test(referenceVideo)) throw new Error("参考视频仅支持 MP4 或 WebM，请先转码。");
      const seconds = await referenceVideoSeconds(referenceVideo);
      if (!seconds) throw new Error("无法识别参考视频时长，请重导出为带时长的 MP4 或 WebM。");
      if (caps?.isUpscale && !caps?.quoteRequired && seconds > 30.05) {
        throw new Error("当前视频超分仅支持 30 秒以内的源视频，请裁剪后重试。");
      }
      if ((caps.minReferenceSeconds && seconds < caps.minReferenceSeconds - 0.05) ||
          (caps.maxReferenceSeconds && seconds > caps.maxReferenceSeconds + 0.05) ||
          (caps.videoEdit && ![4,6,8,10].some(s => Math.abs(s - seconds) <= 0.05))) {
        throw new Error("参考视频时长超出当前模型允许范围，请裁剪后重试。");
      }
      if (caps.quoteRequired) referenceSeconds = seconds;
    }
    const request = {
      videoMode, prompt, aspectRatio, duration, resolution,
      ...(isOmni ? { referenceImages: images } : { referenceImage: images[0], ...(images[1] ? { lastFrameImage: images[1] } : {}) }),
      ...(isOmni && referenceVideo ? { referenceVideo, referenceSeconds } : {}),
    };
    const send = payload => desktopCanvasRequest("videos/create", "video", payload, selected.key);
    let data;
    if (caps?.quoteRequired) {
      const quote = await send({ ...request, quoteOnly: true });
      if (!quote.quoteId || !Number.isSafeInteger(quote.maxPoints) || quote.maxPoints <= 0) throw new Error("视频报价无效，未提交。");
      const label = selected.label || "视频生成";
      const detail = [resolution.toUpperCase(), caps.isUpscale || (caps.videoEdit && referenceVideo) ? "按源视频时长" : duration + " 秒",
        images.length + " 张图", referenceSeconds ? "参考视频 " + referenceSeconds.toFixed(1) + " 秒" : referenceVideo ? "含视频" : "无视频"].join(" · ");
      const message = label + "\n" + detail + "\n预计 " + quote.points + " 积分，最多预扣 " + quote.maxPoints + " 积分。\n按实际费用结算，未返回实扣时按报价结算。多退不补，失败退回。确认生成？";
      if (!window.confirm(message)) throw Object.assign(new Error("已取消生成，未扣积分。"), { cancelled: true });
      data = await send({ quoteId: quote.quoteId });
    } else {
      data = await send(request);
    }
    return { id: data.jobId, choice: selected?.choice };
  }
  return apiFetch("/api/video/create", {
    method: "POST",
    body: JSON.stringify({
      projectId: projectLibrary.activeProjectId,
      enable_upsample: true,
      enhance_prompt: true,
      videoMode,
      model: normalizeModelValue("video", configNode.data.model) || getDefaultModel("video"),
      prompt,
      aspect_ratio: configNode.data.ratio || "16:9",
      ...(images.length ? { images } : {}),
    }),
  });
}

async function requestVideoQuery(taskId) {
  return apiFetch(`/api/video/query?id=${encodeURIComponent(taskId)}&projectId=${encodeURIComponent(projectLibrary.activeProjectId || "")}`, { method: "GET" });
}

function generateGradient(seed = "") {
  const gradients = [
    "linear-gradient(135deg, #22d3ee, #6366f1 45%, #facc15)",
    "linear-gradient(135deg, #0f172a, #7c3aed 48%, #f97316)",
    "linear-gradient(135deg, #14b8a6, #84cc16 45%, #f59e0b)",
    "linear-gradient(135deg, #f472b6, #8b5cf6 48%, #38bdf8)",
  ];
  const index = Math.abs([...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0)) % gradients.length;
  return gradients[index];
}

function canvasInputError(error) {
  showToast(error);
  return { ok: false, error };
}

async function generateImage(configId) {
  if (!guardPaidAction("image_generation")) return { ok: false, error: "未获得图片生成权限。" };
  const config = getNode(configId);
  if (!config) return { ok: false, error: "未找到图片配置节点。" };
  let prompt = getNodePrompt(configId) || (window.__3siCanvasI18n?.getLocale?.() === "en" ? "High-quality photorealistic AI image" : "高质量 AI 生成图片");
  if (config.data.floorplanMode) {
    prompt = `图一为原始平面布局图（严格锁定墙体、门窗、房间边界、家具位置、尺寸线、数字和中文文字，禁止改变户型结构），图二为风格参考图（仅提取视觉风格、色彩比例、材质与光影表现，禁止复制图二户型与家具）。请严格按照以下 JSON 参数生成高清俯视 2D 彩色平面图：\n\n${prompt}`;
  }
  const refImageNodes = incomingNodes(configId, ["image"]);
  if (config.data.imageMode === "edit" && !refImageNodes.length) return canvasInputError("请先连接参考图");
  if (refImageNodes.some(n => typeof n.data.url !== "string" || !n.data.url)) return canvasInputError("请先加载参考图");
  if (desktopCanvas && !desktopServiceOption(refImageNodes.length ? "edit" : "generate", config.data.model)) return canvasInputError("请先选择生图模型");
  const existing = findOutputImageNode(configId);

  let imageId = existing?.id || null;
  if (!imageId) {
    imageId = addNode("image", { x: config.position.x + 390, y: config.position.y }, { label: "图像生成结果", loading: true, model: config.data.model });
    addEdge(configId, imageId, "output", { label: "输出" });
  } else {
    updateNode(imageId, { loading: true, error: "" });
  }

  showProcessing("正在调用项目图像 API...");

  try {
    const refImages = (await Promise.all(refImageNodes.map((node) => resolveImageForApi(node.data.url)))).filter(Boolean);
    if (refImages.length !== refImageNodes.length) throw new Error("参考图加载失败");
    const genResult = await requestImageGeneration(config, prompt, refImages);
    const isMulti = genResult && typeof genResult === "object" && Array.isArray(genResult.images);
    const url = isMulti ? genResult.url : genResult;
    if (!url) throw new Error("图片接口未返回有效结果。");
    const extraImages = isMulti ? genResult.images.slice(1) : [];
    updateNode(imageId, {
      loading: false,
      url,
      label: extraImages.length ? "图层 1 · 背景" : (getNode(imageId)?.data?.label || "图像生成结果"),
      model: config.data.model,
      gradient: generateGradient(prompt || config.data.model),
      error: "",
      naturalWidth: null,
      naturalHeight: null,
      aspectRatio: null,
    });
    if (extraImages.length) {
      const basePos = getNode(imageId)?.position || { x: config.position.x + 390, y: config.position.y };
      extraImages.forEach((layerUrl, idx) => {
        const layerNodeId = addNode("image", {
          x: basePos.x + ((idx + 1) % 3) * 320,
          y: basePos.y + Math.floor((idx + 1) / 3) * 300,
        }, {
          label: `图层 ${idx + 2}`,
          url: layerUrl,
          model: config.data.model,
        });
        addEdge(configId, layerNodeId, "output", { label: `图层 ${idx + 2}` });
      });
    }
    updateNode(configId, { executed: true });
    hideProcessing(extraImages.length ? `已拆出 ${extraImages.length + 1} 张透明 PNG 图层` : "图片生成成功");
    return { ok: true, nodeId: configId, outputNodeId: imageId };
  } catch (error) {
    updateNode(imageId, { loading: false, url: false, error: error.message });
    processing.hidden = true;
    showToast(`图片生成失败：${error.message}`);
    return { ok: false, error: error.message };
  }
}

async function decomposeImageLayers(sourceId) {
  if (!desktopCanvas) return;
  if (!guardPaidAction("image_generation")) return;
  const source = getNode(sourceId);
  if (!source || source.type !== "image" || !source.data?.url) {
    showToast("请先等待图片加载完成再拆图层");
    return;
  }
  const editOptions = desktopOptions("edit");
  const layerOpt = editOptions.find((opt) => /layer-decomposition.*lowprice/i.test(String(opt.choice?.model || opt.label || "")))
    || editOptions.find((opt) => /layer-decomposition/i.test(String(opt.choice?.model || opt.label || "")));
  if (!layerOpt) {
    showToast("尚未启用图层拆分模型：请在 AI 服务或 3SI Cloud 中启用 Nano Banana 3 一键拆透明图层模型");
    return;
  }

  const baseLabel = String(source.data.label || "图片").replace(/\s*·\s*图层\s*\d+.*$/, "").slice(0, 18);
  const startX = source.position.x + (source.size?.width || 280) + 110;
  const startY = source.position.y;
  const placeholderId = addNode("image", { x: startX, y: startY }, {
    label: `${baseLabel} · 拆图层中`,
    loading: true,
    model: layerOpt.value,
  });
  addEdge(sourceId, placeholderId, "output", { label: "拆图层" });
  showProcessing("正在使用 Nano Banana 3 拆分透明 PNG 图层...");

  try {
    const refImg = await resolveImageForApi(source.data.url);
    if (!refImg) throw new Error("无法读取原图数据");
    const data = await desktopCanvasRequest("images", "edit", {
      operation: "edit",
      prompt: "decompose image into aligned transparent PNG layers",
      aspectRatio: "auto",
      quality: "2K",
      referenceImages: [refImg],
      requestId: crypto.randomUUID(),
    }, layerOpt.value);
    const rawLayers = Array.isArray(data.images) && data.images.length
      ? data.images
      : (data.image ? [data.image] : []);
    if (!rawLayers.length) throw new Error("模型未返回任何图层图片");

    const savedUrls = [];
    for (const raw of rawLayers) {
      savedUrls.push(await persistImageSource(raw));
    }
    updateNode(placeholderId, {
      loading: false,
      url: savedUrls[0],
      label: `${baseLabel} · 图层 1 (背景)`,
      error: "",
      naturalWidth: null,
      naturalHeight: null,
      aspectRatio: null,
    });
    for (let i = 1; i < savedUrls.length; i += 1) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const layerId = addNode("image", {
        x: startX + col * 320,
        y: startY + row * 300,
      }, {
        label: `${baseLabel} · 图层 ${i + 1}`,
        url: savedUrls[i],
        model: layerOpt.value,
      });
      addEdge(sourceId, layerId, "output", { label: `图层 ${i + 1}` });
    }
    hideProcessing(`已拆出 ${savedUrls.length} 张对齐透明 PNG 图层`);
  } catch (error) {
    updateNode(placeholderId, { loading: false, url: false, error: error.message });
    processing.hidden = true;
    showToast(`拆图层失败：${error.message}`);
  }
}

function findOutputImageNode(configId) {
  return state.edges
    .filter((edge) => edge.source === configId)
    .map((edge) => getNode(edge.target))
    .find((node) => node?.type === "image");
}

function startConnection(sourceId, sourcePort) {
  pendingConnection = sourceId;
  connectionPreviewPoint = getPortWorldPoint(sourcePort) || getNodeOutputPoint(sourceId);
  document.querySelectorAll(".node-port").forEach((item) => {
    item.classList.remove("active", "connect-target");
  });
  sourcePort?.classList.add("active");
  document.querySelectorAll(".node-port.input").forEach((item) => {
    const nodeId = item.closest(".node")?.dataset.id;
    if (nodeId && nodeId !== sourceId) item.classList.add("connect-target");
  });
  viewport.classList.add("connecting");
  renderEdges();
}

function clearPendingConnection() {
  pendingConnection = null;
  connectionDrag = null;
  connectionPreviewPoint = null;
  viewport.classList.remove("connecting");
  document.querySelectorAll(".node-port").forEach((item) => {
    item.classList.remove("active", "connect-target");
  });
  renderEdges();
}

function finishConnection(targetId) {
  if (!pendingConnection) return false;
  const sourceId = pendingConnection;
  const source = getNode(sourceId);
  const target = getNode(targetId);
  if (target?.type === "imageCompare") {
    const connectedImages = incomingNodes(targetId, ["image"]);
    if (source?.type !== "image") {
      clearPendingConnection();
      showToast("对比节点只能连接图片节点");
      return false;
    }
    if (connectedImages.length >= 2) {
      clearPendingConnection();
      showToast("对比节点最多连接两张图片");
      return false;
    }
  }
  if (target?.type === "videoConfig" && source?.type === "video" && getVideoNodeMode(target) !== "omni_reference") {
    clearPendingConnection();
    showToast("首尾帧模式不支持连接视频，请先切换为「全能参考」模式");
    return false;
  }
  if (target?.type === "videoConfig" && source?.type === "video" && incomingNodes(targetId, ["video"]).length) {
    clearPendingConnection();
    showToast("全能参考最多连接一段视频");
    return false;
  }
  const connection = inferConnection(sourceId, targetId);
  clearPendingConnection();
  const added = addEdge(sourceId, targetId, connection.type, { label: connection.label });
  showToast(added ? "已连接节点" : "这两个节点已经连接过了");
  return added;
}

function inferConnection(sourceId, targetId) {
  const source = getNode(sourceId);
  const target = getNode(targetId);
  if (source?.type === "imageConfig" && target?.type === "image") return { type: "output", label: "输出" };
  if (source?.type === "floorplanPanel" && target?.type === "image") return { type: "output", label: "输出" };
  if (source?.type === "videoConfig" && target?.type === "video") return { type: "output", label: "输出" };
  if (target?.type === "floorplanPanel" && source?.type === "image") {
    const existing = incomingNodes(targetId, ["image"]).length;
    return { type: "imageOrder", label: existing === 0 ? "平面图" : "风格参考图" };
  }
  if (target?.type === "imageConfig" && ["text", "llmConfig"].includes(source?.type)) return { type: "promptOrder", label: "提示词" };
  if (target?.type === "imageConfig" && source?.type === "image") return { type: "imageOrder", label: "参考图" };
  if (target?.type === "videoConfig" && ["text", "llmConfig"].includes(source?.type)) return { type: "promptOrder", label: "提示词" };
  if (target?.type === "videoConfig" && source?.type === "image") {
    if (getVideoNodeMode(target) === "omni_reference") {
      const nextIndex = incomingNodes(targetId, ["image"]).length + 1;
      return { type: "imageRole", label: `参考图 ${nextIndex}` };
    }
    const protocol = desktopCanvas && desktopServiceOption("video", target.data.model)?.protocol;
    const caps = desktopCanvas ? desktopModelCapabilities("video", target.data.model) : null;
    const supportsTail = Boolean(caps?.supportsLastFrame) || supportsVideoTail(protocol);
    return { type: "imageRole", label: supportsTail && incomingNodes(targetId, ["image"]).length ? "尾帧" : "首帧" };
  }
  if (target?.type === "videoConfig" && source?.type === "video") {
    return { type: "videoRole", label: "运镜参考" };
  }
  if (target?.type === "imageCompare" && source?.type === "image") {
    return { type: "comparison", label: incomingNodes(targetId, ["image"]).length ? "图片 B" : "图片 A" };
  }
  return { type: "default", label: "连接" };
}

async function refreshNode(id) {
  const node = getNode(id);
  if (!node) return;

  if (node.type === "llmConfig") {
    await runLlmNode(id);
    return;
  }
  if (node.type === "imageConfig") {
    generateImage(id);
    return;
  }
  if (node.type === "videoConfig") {
    generateVideo(id);
    return;
  }
  if (node.type === "floorplanPanel") {
    await generateFloorplanPanel(id);
    return;
  }
  if (node.type === "image") {
    const config = incomingNodes(id, ["imageConfig"])[0];
    if (config) generateImage(config.id);
    else showToast("图片节点没有上游生成配置");
    return;
  }
  if (node.type === "video") {
    if (desktopCanvas && node.data.taskId && node.data.serviceChoice && !node.data.url) {
      updateNode(id, { loading: true, error: "" });
      await pollDesktopCanvasVideo(id, node.data.taskId);
      return;
    }
    const config = incomingNodes(id, ["videoConfig"])[0];
    if (config) generateVideo(config.id);
    else showToast("视频节点没有上游生成配置");
    return;
  }

  showToast("文本节点无需刷新");
}

async function runLlmNode(id) {
  if (!guardPaidAction("text_polish")) return { ok: false, error: "未获得文本生成权限。" };
  const node = getNode(id);
  if (desktopCanvas && !chatModelAvailable(node?.data.model)) return canvasInputError("请先选择文本模型");
  const mode = node?.data?.mode || "polish";
  const imageNodes = incomingNodes(id, ["image"]).filter((n) => n.data?.url);
  if (mode === "floorplan_analyze" && imageNodes.length < 2) {
    showToast("请先在左侧两张图片节点中分别放入「平面布局图」和「风格参考图」");
    return { ok: false, error: "缺少平面布局图或风格参考图。" };
  }
  const source = incomingNodes(id, ["text"]).map((n) => n.data.content).filter(Boolean).join("\n")
    || (mode === "floorplan_analyze" ? "" : (chatInput.value || "创意提示词"));
  showProcessing(mode === "floorplan_analyze" ? "正在分析平面图与参考图风格..." : "正在调用项目文本 API...");
  try {
    updateNode(id, { thinking: true, reasoning: "", output: "" });
    const images = imageNodes.length
      ? (await Promise.all(imageNodes.slice(0, 2).map((n) => resolveImageForApi(n.data.url)))).filter(Boolean)
      : [];
    const result = await polishResultWithApi(source, node?.data.model, { mode, images });
    if (!result?.text?.trim()) throw new Error("文本接口未返回有效结果。");
    updateNode(id, { output: result.text, reasoning: result.reasoning, thinking: false });
    hideProcessing(mode === "floorplan_analyze" ? "彩平 JSON 参数已生成，可检查微调后出图" : "文本生成完成");
    return { ok: true, nodeId: id };
  } catch (error) {
    updateNode(id, { thinking: false });
    processing.hidden = true;
    showToast(`文本生成失败：${error.message}`);
    return { ok: false, error: error.message };
  }
}

function getPortWorldPoint(port) {
  if (!port) return null;
  const rect = port.getBoundingClientRect();
  return screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function getNodeOutputPoint(nodeId) {
  const node = getNode(nodeId);
  if (!node) return null;
  const size = getRenderedNodeSize(node);
  return {
    x: node.position.x + size.width + 0.5,
    y: node.position.y + size.height / 2,
  };
}

let connectionPreviewRaf = 0;
function updateConnectionPreview(clientX, clientY) {
  if (!pendingConnection) return;
  connectionPreviewPoint = screenToWorld(clientX, clientY);
  if (connectionPreviewRaf) return;
  connectionPreviewRaf = requestAnimationFrame(() => {
    connectionPreviewRaf = 0;
    renderConnectionPreview();
  });
}

async function generateVideo(configId) {
  if (!guardPaidAction("video_generation")) return { ok: false, error: "未获得视频生成权限。" };
  const config = getNode(configId);
  if (!config) return { ok: false, error: "未找到视频配置节点。" };
  const selected = desktopCanvas && desktopServiceOption("video", config.data.model);
  if (desktopCanvas && (!selected || !videoChoiceAllowed(selected, getVideoNodeMode(config) === "omni_reference"))) return canvasInputError("请先选择视频模型");
  if (desktopCanvas && state.edges.some(edge => edge.source === configId && getNode(edge.target)?.type === "video" && getNode(edge.target).data.loading)) {
    return { ok: false, error: "已有视频生成任务进行中。" };
  }
  const videoId = addNode("video", { x: config.position.x + 370, y: config.position.y }, { label: "视频生成中...", loading: true, model: config.data.model, taskId: `task_${Date.now()}` });
  addEdge(configId, videoId, "output", { label: "输出" });
  const videoMode = getVideoNodeMode(config);
  const isOmni = videoMode === "omni_reference";
  const rawPrompt = getNodePrompt(configId);
  const imageNodes = incomingNodes(configId, ["image"]);
  const videoNodes = incomingNodes(configId, ["video"]);

  showProcessing("正在调用项目视频 API...");

  let submitting = desktopCanvas;
  if (submitting) desktopContext.submitting(true);
  try {
    if (videoNodes.length > 1 || (!isOmni && videoNodes.length)) throw new Error("全能参考最多一段视频，首尾帧模式请断开视频。");
    if (isOmni && imageNodes.length > 4) {
      throw new Error("全能参考模式最多连接 4 张参考图。");
    }
    const resolved = await Promise.all(imageNodes.map((node) => resolveImageForApi(node.data.url)));
    const referenceVideo = isOmni && videoNodes[0]?.data?.url ? await resolveVideoForApi(videoNodes[0].data.url) : "";
    if (videoNodes.length && !referenceVideo) throw new Error("无法读取参考视频，请重新连接。");
    if (resolved.some(image => !image)) {
      throw new Error(isOmni ? "无法读取已连接的参考图，请重新连接图片。" : "无法读取首帧或尾帧，请重新连接图片。");
    }
    const images = resolved.filter(Boolean);
    const prompt = isOmni
      ? buildOmniVideoPrompt(rawPrompt, images.length, Boolean(referenceVideo))
      : (rawPrompt || "make animate");
    const created = await requestVideoCreate(config, prompt, images, imageNodes[0]?.data, referenceVideo);
    const taskId = created?.id;
    if (!taskId) throw new Error("视频接口未返回任务 ID");
    updateNode(videoId, { taskId, label: "视频生成中...", loading: true, ...(desktopCanvas ? { serviceChoice: created.choice } : {}) });
    if (submitting) {
      desktopContext.submitting(false);
      submitting = false;
    }
    await pollVideoTask(videoId, taskId);
    if (desktopCanvas && !getNode(videoId)?.data.url) {
      processing.hidden = true;
      return { ok: false, error: getNode(videoId)?.data.error || "未能确认视频结果，请先核对已提交的任务。", taskId };
    }
    updateNode(configId, { executed: true });
    hideProcessing("视频任务已完成");
    return { ok: true, nodeId: configId, outputNodeId: videoId, taskId };
  } catch (error) {
    if (error.cancelled) {
      updateNode(videoId, { label: "已取消", loading: false, taskId: "", error: "" });
      processing.hidden = true;
      showToast(error.message);
      return { ok: false, error: error.message };
    }
    updateNode(videoId, { label: "生成失败", loading: false, taskId: "", error: error.message });
    processing.hidden = true;
    showToast(`视频生成失败：${error.message}`);
    return { ok: false, error: error.message };
  } finally {
    if (submitting) desktopContext.submitting(false);
  }
}

async function pollVideoTask(videoId, taskId) {
  if (desktopCanvas) return pollDesktopCanvasVideo(videoId, taskId);
  for (let attempt = 0; attempt < 24; attempt += 1) {
    processingText.textContent = `视频生成中，正在查询任务... ${attempt + 1}/24`;
    const result = await requestVideoQuery(taskId);
    if (result?.video_url) {
      updateNode(videoId, { label: "视频生成结果", loading: false, url: backendResourceUrl(result.video_url), taskId, gradient: generateGradient(taskId) });
      return;
    }
    if (["failed", "error", "canceled"].includes(String(result?.status || "").toLowerCase())) {
      throw new Error(result?.error || `任务状态：${result.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  updateNode(videoId, { label: "视频生成中...", loading: true, taskId });
  throw new Error("任务仍在生成中，请稍后通过任务 ID 查询");
}

function createImageToImage(imageId) {
  const image = getNode(imageId);
  if (!image) return;
  const textId = addNode("text", { x: image.position.x + 320, y: image.position.y - 100 }, { label: "提示词", content: "保持主体一致，改成更强的电影光影。" });
  const size = desktopCanvas && image.data.naturalWidth && image.data.naturalHeight
    ? desktopImageRatio(`${image.data.naturalWidth}x${image.data.naturalHeight}`) : undefined;
  const configId = addNode("imageConfig", { x: image.position.x + 650, y: image.position.y }, {
    label: "图生图配置", imageMode: "edit", ...(size ? { size } : {}),
  });
  addEdge(imageId, configId, "imageOrder", { label: "参考图 1" });
  addEdge(textId, configId, "promptOrder", { label: "提示词 1" });
  showToast("已创建图生图工作流");
}

function createImageToVideo(imageId) {
  const image = getNode(imageId);
  if (!image) return;
  const textId = addNode("text", { x: image.position.x + 300, y: image.position.y - 100 }, { label: "提示词", content: "镜头缓慢推进，主体轻微动作，背景有空间纵深。" });
  const configId = addNode("videoConfig", { x: image.position.x + 620, y: image.position.y }, { label: "视频生成" });
  addEdge(imageId, configId, "imageRole", { label: "首帧" });
  addEdge(textId, configId, "promptOrder", { label: "提示词" });
  showToast("已创建视频生成工作流");
}

function sendMessage() {
  const content = chatInput.value.trim();
  if (!content) return;
  commitHistory();
  showProcessing(autoExecute.checked ? "正在分析并自动编排工作流..." : "正在创建节点...");
  const center = getViewportCenter();

  setTimeout(() => {
    if (autoExecute.checked) {
      createAutoWorkflow(content, center);
    } else {
      const textId = addNode("text", { x: center.x - 320, y: center.y - 120 }, { label: "提示词", content });
      const configId = addNode("imageConfig", { x: center.x + 20, y: center.y - 130 }, { label: "文生图" });
      addEdge(textId, configId, "promptOrder", { label: "提示词 1" });
    }
    chatInput.value = "";
    hideProcessing(autoExecute.checked ? "工作流已自动创建" : "节点已创建");
  }, 520);
}

function createAutoWorkflow(content, center) {
  const textId = addNode("text", { x: center.x - 460, y: center.y - 120 }, { label: "用户输入", content });
  const llmId = addNode("llmConfig", { x: center.x - 130, y: center.y - 140 }, { label: "AI 提示词润色", output: polishText(content) });
  const imageConfigId = addNode("imageConfig", { x: center.x + 240, y: center.y - 150 }, { label: "文生图配置" });
  const videoConfigId = addNode("videoConfig", { x: center.x + 240, y: center.y + 190 }, { label: "图生视频配置" });
  addEdge(textId, llmId, "promptOrder", { label: "输入" });
  addEdge(llmId, imageConfigId, "promptOrder", { label: "润色提示词" });
  addEdge(llmId, videoConfigId, "promptOrder", { label: "运动提示词" });
  if (desktopCanvas) return;
  generateImage(imageConfigId);
  setTimeout(() => {
    const imageEdge = state.edges.find((edge) => edge.source === imageConfigId);
    if (imageEdge) addEdge(imageEdge.target, videoConfigId, "imageRole", { label: "首帧" });
  }, 930);
}

function polishText(text) {
  return window.__3siCanvasI18n?.getLocale?.() === "en"
    ? `${text}, high-resolution detail, clear focal subject, coherent lighting and style.`
    : `${text}，高质量细节，清晰主体，统一风格，适合 AI 图像/视频生成。`;
}

function getViewportCenter() {
  return {
    x: (viewport.clientWidth / 2 - state.view.x) / state.view.zoom,
    y: (viewport.clientHeight / 2 - state.view.y) / state.view.zoom,
  };
}

function fitView() {
  if (!state.nodes.length) return;
  const bounds = state.nodes.reduce((acc, node) => {
    const size = getRenderedNodeSize(node);
    return {
      minX: Math.min(acc.minX, node.position.x),
      minY: Math.min(acc.minY, node.position.y),
      maxX: Math.max(acc.maxX, node.position.x + size.width),
      maxY: Math.max(acc.maxY, node.position.y + size.height),
    };
  }, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
  const zoom = clamp(Math.min((viewport.clientWidth - 180) / (bounds.maxX - bounds.minX), (viewport.clientHeight - 240) / (bounds.maxY - bounds.minY)), 0.25, 1.2);
  setView({
    zoom,
    x: viewport.clientWidth / 2 - ((bounds.minX + bounds.maxX) / 2) * zoom,
    y: viewport.clientHeight / 2 - ((bounds.minY + bounds.maxY) / 2) * zoom,
  });
}

function showProcessing(text) {
  processing.hidden = false;
  processingText.textContent = text;
}

function hideProcessing(text) {
  processing.hidden = true;
  showToast(text);
}

function showToast(text) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.append(toast);
  setTimeout(() => toast.remove(), 1800);
}

function showContextMenu(event) {
  if (!event.target.closest(".app-shell")) return;
  event.preventDefault();

  const inViewport = event.target.closest("#viewport");
  if (!inViewport || isTypingTarget(event.target)) {
    hideContextMenu();
    return;
  }

  clearPendingConnection();
  const nodeId = event.target.closest(".node")?.dataset.id || null;
  const node = nodeId ? getNode(nodeId) : null;
  const imageTarget = event.target.closest(".generated-image, .image-preview.has-image");
  const imageSource = node?.type === "image" && imageTarget && typeof node.data.url === "string" ? node.data.url : "";
  const worldPoint = screenToWorld(event.clientX, event.clientY);
  const targetGroupId = event.target.closest(".node-group")?.dataset.groupId || (!nodeId ? getGroupAtPoint(worldPoint)?.id : null);
  const selectionIds = [...selectedNodeIds].filter((id) => getNode(id));
  const nodeIsSelected = nodeId && selectedNodeIds.has(nodeId);
  let groupId = targetGroupId || null;
  let contextType = "blank";

  if (imageSource) {
    contextType = "imageMedia";
    setSelectedNodes([nodeId]);
  } else if (selectionIds.length > 1 && (!nodeId || nodeIsSelected)) {
    contextType = "selection";
    groupId = findExactGroup(selectionIds)?.id || null;
  } else if (groupId || (nodeId && findGroupByNodeId(nodeId))) {
    const group = groupId ? getGroup(groupId) : findGroupByNodeId(nodeId);
    groupId = group?.id || null;
    contextType = group ? "group" : "node";
    if (group) setSelectedNodes(group.nodeIds);
  } else if (nodeId) {
    contextType = "node";
    setSelectedNodes([nodeId]);
  } else {
    setSelectedNodes([]);
  }

  contextMenuState = { contextType, nodeId, groupId, selectedIds: [...selectedNodeIds], worldPoint, imageSource };
  render();

  contextMenu.innerHTML = renderContextMenu();
  contextMenu.hidden = false;
  contextMenu.style.visibility = "hidden";
  contextMenu.style.left = "0px";
  contextMenu.style.top = "0px";

  const rect = contextMenu.getBoundingClientRect();
  const left = clamp(event.clientX, 8, window.innerWidth - rect.width - 8);
  const top = clamp(event.clientY, 8, window.innerHeight - rect.height - 8);
  contextMenu.style.left = `${left}px`;
  contextMenu.style.top = `${top}px`;
  contextMenu.style.visibility = "";
}

function hideContextMenu() {
  contextMenu.hidden = true;
  contextMenuState = null;
}

function renderContextMenu() {
  const { contextType, nodeId, groupId, selectedIds = [] } = contextMenuState || {};
  const node = nodeId ? getNode(nodeId) : null;
  const group = groupId ? getGroup(groupId) : null;
  const items = [];

  if (contextType === "imageMedia" && node) {
    items.push({ kind: "title", label: node.data.label || "图片" });
    items.push({ action: "preview-image", label: "预览图片" });
    items.push({ action: "copy-image", label: "复制图片" });
    items.push({ action: "save-image", label: "保存图片" });
    if (desktopCanvas && node.type === "image") items.push({ action: "use-style-reference", label: "设为 3D 风格参考图" });
    items.push({ kind: "separator" });
    items.push({ action: "image-to-image", label: "创建图生图" });
    items.push({ action: "image-to-video", label: "创建生视频" });
    if (desktopCanvas && node.type === "image") items.push({ action: "decompose-layers", label: "一键拆透明图层 (PNG)" });
    return items.map(renderContextMenuItem).join("");
  }

  if (contextType === "selection") {
    items.push({ kind: "title", label: group ? group.label : `已选 ${selectedIds.length} 个节点` });
    if (group) {
      items.push({ action: "refresh-group", label: "刷新群组节点" });
      items.push({ action: "rename-group", label: "重命名群组" });
      items.push({ action: "dissolve-group", label: "解散群组" });
    } else {
      items.push({ action: "group-selection", label: "群组化" });
    }
    items.push({ kind: "separator" });
    items.push({ action: "delete-selection", label: "删除所选节点", danger: true });
    items.push({ action: "clear-selection", label: "取消选择" });
    return items.map(renderContextMenuItem).join("");
  }

  if (contextType === "group" && group) {
    items.push({ kind: "title", label: group.label || "未命名群组" });
    items.push({ action: "refresh-group", label: "刷新群组节点" });
    items.push({ action: "rename-group", label: "重命名群组" });
    items.push({ action: "dissolve-group", label: "解散群组" });
    items.push({ kind: "separator" });
    items.push({ action: "delete-selection", label: "删除群组节点", danger: true });
    return items.map(renderContextMenuItem).join("");
  }

  if (node) {
    items.push({ kind: "title", label: node.data.label || node.type });
    items.push({ action: "refresh-node", label: "刷新节点" });
    items.push({ action: "duplicate-node", label: "复制节点" });
    if (node.type === "image") {
      items.push({ action: "edit-image", label: "编辑图片" });
      items.push({ action: "image-to-image", label: "创建图生图" });
      items.push({ action: "image-to-video", label: "创建生视频" });
    }
    items.push({ kind: "separator" });
    items.push({ action: "delete-node", label: "删除节点", danger: true });
    items.push({ kind: "separator" });
  } else {
    items.push({ kind: "title", label: "新建节点" });
  }

  items.push({ action: "add-text", label: "文本节点" });
  items.push({ action: "add-llm", label: "LLM 文本生成" });
  items.push({ action: "add-image-config", label: "文生图配置" });
  items.push({ action: "add-edit-config", label: "图生图配置" });
  items.push({ action: "add-video-config", label: "视频生成配置" });
  items.push({ action: "add-image", label: "图片节点" });
  items.push({ action: "add-image-compare", label: "图片对比" });
  items.push({ action: "add-video", label: "视频节点" });
  items.push({ kind: "separator" });
  items.push({ action: "fit-view", label: "适配视图" });

  return items.map(renderContextMenuItem).join("");
}

function renderContextMenuItem(item) {
  if (item.kind === "title") return `<div class="context-menu-title">${escapeHtml(item.label)}</div>`;
  if (item.kind === "separator") return `<div class="context-menu-separator"></div>`;
  return `<button class="${item.danger ? "danger" : ""}" data-context-action="${escapeHtml(item.action)}">${escapeHtml(item.label)}</button>`;
}

function handleContextAction(action) {
  const menuState = contextMenuState;
  if (!menuState) return;
  hideContextMenu();

  const { nodeId, groupId, selectedIds = [], worldPoint, imageSource } = menuState;
  if (action === "refresh-node" && nodeId) refreshNode(nodeId);
  if (action === "duplicate-node" && nodeId) duplicateNode(nodeId);
  if (action === "delete-node" && nodeId) removeNode(nodeId);
  if (action === "image-to-image" && nodeId) createImageToImage(nodeId);
  if (action === "edit-image" && nodeId) openImageEditor(nodeId);
  if (action === "image-to-video" && nodeId) createImageToVideo(nodeId);
  if (action === "decompose-layers" && nodeId) void decomposeImageLayers(nodeId);
  if (action === "preview-image" && imageSource) openImagePreview(imageSource);
  if (action === "copy-image" && imageSource) void copyImageSourceToClipboard(imageSource);
  if (action === "save-image" && imageSource) saveImageSource(imageSource);
  if (action === "use-style-reference" && imageSource) void useCanvasStyleReference(nodeId, imageSource);
  if (action === "group-selection") createGroupFromSelection();
  if (action === "rename-group" && groupId) renameGroup(groupId);
  if (action === "dissolve-group" && groupId) dissolveGroup(groupId);
  if (action === "refresh-group" && groupId) refreshGroup(groupId);
  if (action === "delete-selection") removeNodes(selectedIds);
  if (action === "clear-selection") {
    setSelectedNodes([]);
    render();
  }
  if (action === "fit-view") fitView();

  const typeByAction = {
    "add-text": "text",
    "add-llm": "llmConfig",
    "add-image-config": "imageConfig",
    "add-video-config": "videoConfig",
    "add-image": "image",
    "add-image-compare": "imageCompare",
    "add-video": "video",
  };
  if (action === "add-edit-config") addNode("imageConfig", worldPoint, { label: "图生图配置", imageMode: "edit" });
  if (typeByAction[action]) addNode(typeByAction[action], worldPoint);
}

function applyTheme() {
  if (desktopCanvas) return;
  applyGlobalTheme(readGlobalTheme());
}

async function openImageEditor(nodeId) {
  const node = getNode(nodeId);
  if (node?.type !== "image" || typeof node.data.url !== "string") return;
  try {
    const image = await createImageBitmap(await getImageSourceBlob(node.data.url));
    const dialog = ensureImageEditorDialog();
    try {
      const canvas = dialog.querySelector(".image-editor-canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      dialog.querySelector("[data-editor-size]").textContent = `${canvas.width} × ${canvas.height}`;
      imageEditorState = {
        nodeId,
        dialog,
        canvas,
        mode: "pen",
        color: "#22c55e",
        history: [],
        drawing: null,
      };
      dialog.querySelector('[data-editor-action="save"]').disabled = false;
      syncImageEditorToolbar();
      if (!dialog.open) dialog.showModal();
    } finally {
      image.close();
    }
  } catch (error) {
    showToast(error.message || "图片加载失败，无法编辑");
  }
}

function ensureImageEditorDialog() {
  let dialog = document.querySelector("#imageEditorDialog");
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.id = "imageEditorDialog";
  dialog.className = "image-editor-dialog";
  dialog.innerHTML = `
    <div class="image-editor-shell">
      <div class="image-editor-toolbar" aria-label="图片编辑工具">
        <button data-editor-mode="pen" title="画笔">✎</button>
        <button data-editor-mode="line" title="直线">／</button>
        <button data-editor-mode="rect" title="矩形">□</button>
        <button data-editor-mode="circle" title="圆形">○</button>
        <button data-editor-mode="arrow" title="箭头">↗</button>
        <button data-editor-mode="mosaic" title="马赛克">▦</button>
        <button data-editor-mode="text" title="文字">T</button>
        <span class="image-editor-separator"></span>
        <button data-editor-action="undo" title="撤销">↶</button>
        <button data-editor-action="save" title="保存为新图片">⇩</button>
        <button data-editor-action="close" title="关闭">×</button>
      </div>
      <div class="image-editor-colors" aria-label="颜色">
        ${["#111827", "#22c55e", "#3b82f6", "#facc15", "#f97316", "#ffffff", "#ef4444"].map((color) => `<button data-editor-color="${color}" style="--editor-color:${color}" title="${color}"></button>`).join("")}
      </div>
      <div class="image-editor-stage"><canvas class="image-editor-canvas"></canvas></div>
      <div class="image-editor-hint">原图 <span data-editor-size></span> · 保存为相同尺寸的新图片</div>
    </div>`;
  document.body.append(dialog);
  dialog.addEventListener("click", handleImageEditorClick);
  const canvas = dialog.querySelector(".image-editor-canvas");
  canvas.addEventListener("pointerdown", beginImageEditorDraw);
  canvas.addEventListener("pointermove", updateImageEditorDraw);
  canvas.addEventListener("pointerup", finishImageEditorDraw);
  canvas.addEventListener("pointercancel", finishImageEditorDraw);
  dialog.addEventListener("close", () => { imageEditorState = null; });
  return dialog;
}

function syncImageEditorToolbar() {
  if (!imageEditorState) return;
  imageEditorState.dialog.querySelectorAll("[data-editor-mode]").forEach((button) => button.classList.toggle("active", button.dataset.editorMode === imageEditorState.mode));
  imageEditorState.dialog.querySelectorAll("[data-editor-color]").forEach((button) => button.classList.toggle("active", button.dataset.editorColor === imageEditorState.color));
}

async function handleImageEditorClick(event) {
  if (!imageEditorState) return;
  const mode = event.target.closest("[data-editor-mode]")?.dataset.editorMode;
  const color = event.target.closest("[data-editor-color]")?.dataset.editorColor;
  const action = event.target.closest("[data-editor-action]")?.dataset.editorAction;
  if (mode) imageEditorState.mode = mode;
  if (color) imageEditorState.color = color;
  if (mode || color) syncImageEditorToolbar();
  if (action === "close") imageEditorState.dialog.close();
  if (action === "undo") await undoImageEditor();
  if (action === "save") await saveImageEditorResult();
}

function imageEditorPoint(event) {
  const canvas = imageEditorState.canvas;
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp((event.clientX - rect.left) * canvas.width / rect.width, 0, canvas.width),
    y: clamp((event.clientY - rect.top) * canvas.height / rect.height, 0, canvas.height),
  };
}

function pushImageEditorHistory() {
  const state = imageEditorState;
  state.history.push(state.canvas.toDataURL("image/png"));
  if (state.history.length > 20) state.history.shift();
}

function makeImageEditorBase() {
  const state = imageEditorState;
  const base = document.createElement("canvas");
  base.width = state.canvas.width;
  base.height = state.canvas.height;
  base.getContext("2d").drawImage(state.canvas, 0, 0);
  return base;
}

function beginImageEditorDraw(event) {
  const state = imageEditorState;
  if (!state || event.button !== 0) return;
  event.preventDefault();
  const point = imageEditorPoint(event);
  pushImageEditorHistory();
  const ctx = state.canvas.getContext("2d");
  const size = Math.max(state.canvas.width, state.canvas.height);
  ctx.strokeStyle = state.color;
  ctx.fillStyle = state.color;
  ctx.lineWidth = Math.max(3, size * 0.004);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (state.mode === "text") {
    const value = window.prompt("输入文字", "文字");
    if (value) {
      ctx.font = `bold ${Math.max(24, size * 0.045)}px sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillText(value, point.x, point.y);
    } else {
      state.history.pop();
    }
    return;
  }

  state.drawing = { pointerId: event.pointerId, start: point, last: point, base: makeImageEditorBase() };
  state.canvas.setPointerCapture(event.pointerId);
  if (state.mode === "pen") {
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
  }
}

function updateImageEditorDraw(event) {
  const state = imageEditorState;
  const drawing = state?.drawing;
  if (!drawing || drawing.pointerId !== event.pointerId) return;
  const point = imageEditorPoint(event);
  const ctx = state.canvas.getContext("2d");
  if (state.mode === "pen") {
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  } else if (state.mode === "mosaic") {
    applyImageEditorMosaic(drawing.base, point);
  } else {
    ctx.clearRect(0, 0, state.canvas.width, state.canvas.height);
    ctx.drawImage(drawing.base, 0, 0);
    drawImageEditorShape(ctx, state.mode, drawing.start, point, state.color, state.canvas);
  }
  drawing.last = point;
}

function drawImageEditorShape(ctx, mode, start, end, color, canvas) {
  const width = end.x - start.x;
  const height = end.y - start.y;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, Math.max(canvas.width, canvas.height) * 0.004);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  if (mode === "rect") ctx.rect(start.x, start.y, width, height);
  if (mode === "circle") ctx.ellipse(start.x + width / 2, start.y + height / 2, Math.abs(width / 2), Math.abs(height / 2), 0, 0, Math.PI * 2);
  if (mode === "line" || mode === "arrow") {
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    if (mode === "arrow") {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const head = Math.max(16, Math.max(canvas.width, canvas.height) * 0.025);
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
    }
  }
  ctx.stroke();
}

function applyImageEditorMosaic(base, point) {
  const state = imageEditorState;
  const ctx = state.canvas.getContext("2d");
  const block = Math.max(12, Math.round(Math.max(state.canvas.width, state.canvas.height) * 0.015));
  const radius = block * 2;
  const x = clamp(Math.round(point.x - radius), 0, state.canvas.width - 1);
  const y = clamp(Math.round(point.y - radius), 0, state.canvas.height - 1);
  const width = Math.min(radius * 2, state.canvas.width - x);
  const height = Math.min(radius * 2, state.canvas.height - y);
  const sample = document.createElement("canvas");
  sample.width = Math.max(1, Math.ceil(width / block));
  sample.height = Math.max(1, Math.ceil(height / block));
  sample.getContext("2d").drawImage(base, x, y, width, height, 0, 0, sample.width, sample.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sample, 0, 0, sample.width, sample.height, x, y, width, height);
  ctx.imageSmoothingEnabled = true;
}

function finishImageEditorDraw(event) {
  const state = imageEditorState;
  const drawing = state?.drawing;
  if (!drawing || drawing.pointerId !== event.pointerId) return;
  state.drawing = null;
  try { state.canvas.releasePointerCapture(event.pointerId); } catch {}
}

async function undoImageEditor() {
  const state = imageEditorState;
  const source = state?.history.pop();
  if (!source) return;
  const image = new Image();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = source; });
  state.canvas.width = image.naturalWidth;
  state.canvas.height = image.naturalHeight;
  state.canvas.getContext("2d").drawImage(image, 0, 0);
}

async function saveImageEditorResult() {
  const state = imageEditorState;
  if (!state || state.saving) return;
  const original = getNode(state.nodeId);
  if (!original) return;
  const { width, height } = state.canvas;
  const button = state.dialog.querySelector('[data-editor-action="save"]');
  state.saving = button.disabled = true;
  try {
    const png = state.canvas.toDataURL("image/png");
    if (png === "data:,") throw new Error("当前图形环境无法导出此尺寸的图片。");
    const source = await persistImageSource(png);
    addNode("image", { x: original.position.x + 320, y: original.position.y }, {
      label: `${original.data.label || "图片"}（已编辑）`,
      url: source,
      naturalWidth: width,
      naturalHeight: height,
      aspectRatio: width / height,
    });
    if (imageEditorState === state) state.dialog.close();
    showToast(`已保存 ${width} × ${height} 的新图片`);
  } catch (error) {
    showToast(error.message || "保存失败，请重试。");
  } finally {
    state.saving = button.disabled = false;
  }
}

function screenToWorld(clientX, clientY) {
  const rect = viewport.getBoundingClientRect();
  return {
    x: (clientX - rect.left - state.view.x) / state.view.zoom,
    y: (clientY - rect.top - state.view.y) / state.view.zoom,
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

async function getDisplayImageUrl(source) {
  const assetId = getIndexedImageId(source);
  if (assetId) return loadImageAssetObjectUrl(assetId);
  return imageDisplaySource(source);
}

const previewStage = imagePreviewDialog.querySelector(".image-preview-stage");
const previewScaleButton = imagePreviewDialog.querySelector('[data-preview-action="fit"]');
let previewScale = 1, previewX = 0, previewY = 0, previewDrag = null;
let previewOwnsFullscreen = false;

function setPreviewScale(scale, pointer) {
  const next = clamp(scale, 0.25, 16);
  const rect = previewStage.getBoundingClientRect();
  const x = pointer ? pointer.clientX - rect.left - rect.width / 2 : 0;
  const y = pointer ? pointer.clientY - rect.top - rect.height / 2 : 0;
  const maxX = Math.max(0, (imagePreviewImg.offsetWidth * next - rect.width) / 2);
  const maxY = Math.max(0, (imagePreviewImg.offsetHeight * next - rect.height) / 2);
  previewX = clamp(x + (previewX - x) * next / previewScale, -maxX, maxX);
  previewY = clamp(y + (previewY - y) * next / previewScale, -maxY, maxY);
  previewScale = next;
  imagePreviewImg.style.transform = `translate(${previewX}px, ${previewY}px) scale(${next})`;
  previewScaleButton.textContent = Math.round(next * 100) + "%";
  previewStage.style.cursor = maxX || maxY ? "grab" : "zoom-in";
}

previewStage.addEventListener("wheel", event => {
  event.preventDefault();
  event.stopPropagation();
  setPreviewScale(previewScale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event);
}, { passive: false });
previewStage.addEventListener("dblclick", event => setPreviewScale(previewScale > 1 ? 1 : 2, event));
previewStage.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  previewDrag = { x: event.clientX - previewX, y: event.clientY - previewY };
  previewStage.setPointerCapture(event.pointerId);
});
previewStage.addEventListener("pointermove", event => {
  if (!previewDrag || !previewStage.hasPointerCapture(event.pointerId)) return;
  previewX = event.clientX - previewDrag.x;
  previewY = event.clientY - previewDrag.y;
  setPreviewScale(previewScale);
});
previewStage.addEventListener("lostpointercapture", () => { previewDrag = null; });
new ResizeObserver(() => {
  if (imagePreviewDialog.open) setPreviewScale(previewScale);
}).observe(previewStage);

function exitImageFullscreen() {
  if (previewOwnsFullscreen && document.fullscreenElement === document.documentElement) {
    document.exitFullscreen().catch(() => {});
  }
  previewOwnsFullscreen = false;
}
imagePreviewDialog.addEventListener("close", () => {
  exitImageFullscreen();
  previewImageSource = "";
  imagePreviewImg.removeAttribute("src");
});
document.addEventListener("fullscreenchange", () => {
  if (previewOwnsFullscreen && !document.fullscreenElement) imagePreviewDialog.close();
});

async function openImagePreview(source) {
  previewImageSource = source;
  imagePreviewMeta.textContent = "";
  if (!imagePreviewDialog.open) imagePreviewDialog.showModal();
  setPreviewScale(1);
  // Request while the click is active. The dialog still fills the frame if fullscreen is denied.
  if (!document.fullscreenElement && document.fullscreenEnabled) {
    document.documentElement.requestFullscreen().then(() => {
      previewOwnsFullscreen = true;
      if (!imagePreviewDialog.open) exitImageFullscreen();
    }).catch(() => {});
  }
  const displayUrl = await getDisplayImageUrl(source).catch(() => "");
  if (!imagePreviewDialog.open || previewImageSource !== source) return;
  if (!displayUrl) {
    imagePreviewDialog.close();
    showToast("图片资源不可用");
    return;
  }
  imagePreviewImg.src = displayUrl;
  if (imagePreviewImg.complete) syncImagePreviewMeta();
}

function syncImagePreviewMeta() {
  const { naturalWidth, naturalHeight } = imagePreviewImg;
  imagePreviewMeta.textContent = naturalWidth && naturalHeight ? ` · ${naturalWidth} × ${naturalHeight}` : "";
}

function openTextPreview(nodeId) {
  const node = getNode(nodeId);
  if (!node || node.type !== "text") return;
  textPreviewNodeId = nodeId;
  textPreviewInput.value = node.data.content || "";
  if (!textPreviewDialog.open) textPreviewDialog.showModal();
  requestAnimationFrame(() => textPreviewInput.focus());
}

async function saveImageSource(source) {
  try {
    let href = "";
    if (getIndexedImageId(source)) {
      href = await loadImageAssetObjectUrl(getIndexedImageId(source));
    } else if (/^https?:\/\//i.test(source)) {
      const response = await fetch(imageDisplaySource(source));
      if (!response.ok) throw new Error("图片下载失败");
      href = URL.createObjectURL(await response.blob());
    } else {
      href = source;
    }
    if (!href) throw new Error("图片资源不可用");
    const link = document.createElement("a");
    link.href = href;
    link.download = `huobao-image-${Date.now()}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    if (href.startsWith("blob:") && ![...imageAssetObjectUrls.values()].includes(href)) {
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
  } catch (error) {
    showToast(error.message || "保存图片失败");
  }
}

async function getImageSourceBlob(source) {
  if (getIndexedImageId(source)) {
    const record = await getImageAsset(getIndexedImageId(source));
    if (record?.blob) return record.blob;
    throw new Error("图片资源不可用");
  }
  const response = await fetch(/^https?:\/\//i.test(source) ? imageDisplaySource(source) : source);
  if (!response.ok) throw new Error("图片读取失败");
  return response.blob();
}

async function useCanvasStyleReference(nodeId, source) {
  const context = desktopContext;
  try {
    const title = getNode(nodeId)?.data.label || "画布图片";
    const image = await getImageSourceBlob(source);
    await context.useStyleReference(new File([image], title, { type: image.type }));
  } catch (error) {
    showToast(error.message || "无法设为风格参考图");
  }
}

async function copyImageSourceToClipboard(source) {
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) {
      throw new Error("当前浏览器不支持复制图片到剪贴板");
    }
    const sourceBlob = await getImageSourceBlob(source);
    const type = sourceBlob.type || "image/png";
    const blob = type === "image/png" ? sourceBlob : await convertBlobToPng(sourceBlob);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    showToast("图片已复制");
    return true;
  } catch (error) {
    showToast(error.message || "复制图片失败");
    return false;
  }
}

async function convertBlobToPng(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageFromUrl(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    canvas.getContext("2d").drawImage(img, 0, 0);
    return canvasToBlob(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("图片导出失败"));
    }, "image/png");
  });
}

function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = url;
  });
}

async function openImageCrop(nodeId) {
  const node = getNode(nodeId);
  if (!node || node.type !== "image" || typeof node.data.url !== "string") return;
  const displayUrl = await getDisplayImageUrl(node.data.url);
  if (!displayUrl) {
    showToast("图片资源不可用");
    return;
  }
  cropState = {
    nodeId,
    source: node.data.url,
    mode: "free",
    rows: 1,
    cols: 1,
    selection: { x: 0, y: 0, width: 1, height: 1 },
    drag: null,
  };
  imageCropDialog.querySelectorAll("[data-crop-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.cropMode === "free");
  });
  cropGridControls.hidden = true;
  cropRowsInput.value = "1";
  cropColsInput.value = "1";
  enhanceCustomSelects(imageCropDialog);
  cropImage.onload = () => {
    const rect = cropImage.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    cropState.selection = {
      x: Math.round(width * 0.08),
      y: Math.round(height * 0.08),
      width: Math.round(width * 0.84),
      height: Math.round(height * 0.84),
    };
    renderCropSelection();
  };
  cropImage.src = displayUrl;
  if (!imageCropDialog.open) imageCropDialog.showModal();
  if (cropImage.complete) setTimeout(() => cropImage.onload?.(), 0);
}

function getCropFrameSize() {
  const rect = cropImage.getBoundingClientRect();
  return { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
}

function renderCropSelection() {
  if (!cropState) return;
  const { x, y, width, height } = cropState.selection;
  cropSelection.style.left = `${x}px`;
  cropSelection.style.top = `${y}px`;
  cropSelection.style.width = `${width}px`;
  cropSelection.style.height = `${height}px`;
  cropGrid.style.setProperty("--crop-rows", cropState.mode === "storyboard" ? cropState.rows : 1);
  cropGrid.style.setProperty("--crop-cols", cropState.mode === "storyboard" ? cropState.cols : 1);
}

function getCropPoint(event) {
  const rect = cropImage.getBoundingClientRect();
  return {
    x: clamp(event.clientX - rect.left, 0, rect.width),
    y: clamp(event.clientY - rect.top, 0, rect.height),
  };
}

function beginCropDrag(event, mode, handle = "se") {
  if (!cropState) return;
  event.preventDefault();
  event.stopPropagation();
  const point = getCropPoint(event);
  cropState.drag = {
    mode,
    handle,
    pointerId: event.pointerId,
    startPoint: point,
    startSelection: { ...cropState.selection },
  };
  try { cropSelection.setPointerCapture(event.pointerId); } catch {}
}

function updateCropDrag(event) {
  if (!cropState?.drag || cropState.drag.pointerId !== event.pointerId) return;
  const point = getCropPoint(event);
  const frame = getCropFrameSize();
  const start = cropState.drag.startSelection;
  const minSize = 24;

  if (cropState.drag.mode === "move") {
    const dx = point.x - cropState.drag.startPoint.x;
    const dy = point.y - cropState.drag.startPoint.y;
    cropState.selection = {
      ...start,
      x: Math.round(clamp(start.x + dx, 0, frame.width - start.width)),
      y: Math.round(clamp(start.y + dy, 0, frame.height - start.height)),
    };
    renderCropSelection();
    return;
  }

  const west = cropState.drag.handle.includes("w");
  const north = cropState.drag.handle.includes("n");
  const left = west ? clamp(point.x, 0, start.x + start.width - minSize) : start.x;
  const top = north ? clamp(point.y, 0, start.y + start.height - minSize) : start.y;
  const right = west ? start.x + start.width : clamp(point.x, start.x + minSize, frame.width);
  const bottom = north ? start.y + start.height : clamp(point.y, start.y + minSize, frame.height);
  cropState.selection = {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
  renderCropSelection();
}

function finishCropDrag(event) {
  if (!cropState?.drag || cropState.drag.pointerId !== event.pointerId) return;
  cropState.drag = null;
  try { cropSelection.releasePointerCapture(event.pointerId); } catch {}
}

async function applyImageCrop() {
  if (!cropState) return;
  const node = getNode(cropState.nodeId);
  if (!node) return;
  try {
    const crop = cropState;
    const owner = desktopContext?.projectId;
    const sourceBlob = await getImageSourceBlob(crop.source);
    if (crop !== cropState || owner !== desktopContext?.projectId) return;
    const imageUrl = URL.createObjectURL(sourceBlob);
    let img;
    try {
      img = await loadImageFromUrl(imageUrl);
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
    const frame = getCropFrameSize();
    const selection = cropState.selection;
    const scaleX = (img.naturalWidth || img.width) / frame.width;
    const scaleY = (img.naturalHeight || img.height) / frame.height;
    const sx = Math.round(selection.x * scaleX);
    const sy = Math.round(selection.y * scaleY);
    const sw = Math.max(1, Math.round(selection.width * scaleX));
    const sh = Math.max(1, Math.round(selection.height * scaleY));
    const rows = cropState.mode === "storyboard" ? cropState.rows : 1;
    const cols = cropState.mode === "storyboard" ? cropState.cols : 1;
    const created = [];
    const sourceSize = getNodeSize(node);
    const baseX = node.position.x + sourceSize.width + 42;
    const baseY = node.position.y;
    const gap = 24;

    commitHistory();
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const cellX = sx + Math.round((sw / cols) * col);
        const cellY = sy + Math.round((sh / rows) * row);
        const cellW = Math.round(sw / cols);
        const cellH = Math.round(sh / rows);
        const canvas = document.createElement("canvas");
        canvas.width = cellW;
        canvas.height = cellH;
        canvas.getContext("2d").drawImage(img, cellX, cellY, cellW, cellH, 0, 0, cellW, cellH);
        const blob = await canvasToBlob(canvas);
        const png = await blobToDataUrl(blob);
        if (crop !== cropState || owner !== desktopContext?.projectId) return;
        const url = await persistImageSource(png);
        if (crop !== cropState || owner !== desktopContext?.projectId) return;
        const aspectRatio = cellW / cellH;
        const width = Math.round(clamp(sourceSize.width / Math.max(1, cols), 180, 320));
        const height = Math.round(width / aspectRatio);
        const index = row * cols + col + 1;
        const id = makeId();
        created.push({
          id,
          type: "image",
          position: { x: Math.round(baseX + col * (width + gap)), y: Math.round(baseY + row * (height + gap)) },
          data: {
            label: rows * cols === 1 ? `${node.data.label || "图片"} 裁切` : `${node.data.label || "图片"} 分镜 ${index}`,
            url,
            width,
            height,
            aspectRatio,
            naturalWidth: cellW,
            naturalHeight: cellH,
          },
        });
      }
    }
    state.nodes = [...state.nodes, ...created];
    setSelectedNodes(created.map((item) => item.id));
    saveState();
    render();
    imageCropDialog.close();
    cropState = null;
    showToast(`已生成 ${created.length} 个裁切节点`);
  } catch (error) {
    showToast(error.message || "裁切失败");
  }
}

function beginMarqueeSelection(event) {
  hideContextMenu();
  clearPendingConnection();
  marquee = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    currentX: event.clientX,
    currentY: event.clientY,
  };
  setSelectedNodes([]);
  updateMarqueeSelection(event.clientX, event.clientY);
  marqueeSelection.hidden = false;
  viewport.classList.add("selecting");
  try { viewport.setPointerCapture(event.pointerId); } catch {}
}

function cancelMarqueeSelection(event) {
  if (!marquee) return;
  marquee = null;
  marqueeSelection.hidden = true;
  viewport.classList.remove("selecting");
  try { viewport.releasePointerCapture(event?.pointerId); } catch {}
  render();
}

function updateMarqueeSelection(clientX, clientY) {
  if (!marquee) return;
  marquee.currentX = clientX;
  marquee.currentY = clientY;
  const rect = getMarqueeRect();
  marqueeSelection.style.left = `${rect.left}px`;
  marqueeSelection.style.top = `${rect.top}px`;
  marqueeSelection.style.width = `${rect.width}px`;
  marqueeSelection.style.height = `${rect.height}px`;

  const selected = [...document.querySelectorAll(".node")]
    .filter((element) => intersects(rect, element.getBoundingClientRect()))
    .map((element) => element.dataset.id);
  setSelectedNodes(selected);
}

function finishMarqueeSelection(event) {
  if (!marquee) return;
  updateMarqueeSelection(event.clientX, event.clientY);
  marquee = null;
  marqueeSelection.hidden = true;
  viewport.classList.remove("selecting");
  try { viewport.releasePointerCapture(event.pointerId); } catch {}
  render();
}

let dragEdgeFrame = 0;

function scheduleDragVisualUpdate() {
  if (dragEdgeFrame) return;
  dragEdgeFrame = requestAnimationFrame(() => {
    dragEdgeFrame = 0;
    if (state.groups.length) {
      world.querySelectorAll(".node-group[data-group-id]").forEach((el) => {
        const group = state.groups.find((g) => g.id === el.dataset.groupId);
        if (!group) return;
        const bounds = getGroupBounds(group.nodeIds);
        if (!bounds) return;
        el.style.setProperty("--x", `${bounds.x}px`);
        el.style.setProperty("--y", `${bounds.y}px`);
        el.style.setProperty("--w", `${bounds.width}px`);
        el.style.setProperty("--h", `${bounds.height}px`);
      });
    }
    updateEdgesInPlace();
  });
}

function finishCanvasDrag(event) {
  if (!drag) return;
  if (event?.pointerId !== undefined && drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
  if (dragEdgeFrame) {
    cancelAnimationFrame(dragEdgeFrame);
    dragEdgeFrame = 0;
  }
  const finishedType = drag.type;
  drag = null;
  viewport.classList.remove("dragging");
  viewport.classList.remove("resizing");
  try { viewport.releasePointerCapture(event?.pointerId); } catch {}
  if (finishedType === "node" || finishedType === "group" || finishedType === "resize") {
    updateEdgesInPlace();
    saveState();
    commitHistory();
  } else if (finishedType === "pan" || finishedType === "compare-pan" || finishedType === "compare-split") {
    saveState();
  }
}

function cancelCanvasDrag(event) {
  if (!drag) return;
  if (event?.pointerId !== undefined && drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
  drag = null;
  viewport.classList.remove("dragging");
  viewport.classList.remove("resizing");
  try { viewport.releasePointerCapture(event?.pointerId); } catch {}
}

function primaryButtonReleased(event) {
  return event.pointerType === "mouse" && (event.buttons & 1) === 0;
}

function pointerButtonReleased(event, button = 0) {
  if (event.pointerType !== "mouse") return false;
  const buttonMask = button === 1 ? 4 : button === 2 ? 2 : 1;
  return (event.buttons & buttonMask) === 0;
}

function getMarqueeRect() {
  const left = Math.min(marquee.startX, marquee.currentX);
  const top = Math.min(marquee.startY, marquee.currentY);
  return {
    left,
    top,
    right: Math.max(marquee.startX, marquee.currentX),
    bottom: Math.max(marquee.startY, marquee.currentY),
    width: Math.abs(marquee.currentX - marquee.startX),
    height: Math.abs(marquee.currentY - marquee.startY),
  };
}

function intersects(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

viewport.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 && event.button !== 1) return;

  const interactive = event.target.closest("button, input, textarea, select, a, .custom-select, [data-custom-select], .video-overlay-controls, .video-corner-actions");
  if (event.button === 1) {
    event.preventDefault();
    drag = { type: "pan", button: event.button, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, viewX: state.view.x, viewY: state.view.y };
    viewport.classList.add("dragging");
    try { viewport.setPointerCapture(event.pointerId); } catch {}
    return;
  }

  const resizeHandle = event.target.closest(".node-resize-handle");
  if (resizeHandle) {
    event.preventDefault();
    const nodeEl = resizeHandle.closest(".node");
    const node = getNode(nodeEl?.dataset.id);
    if (!node) return;
    commitHistory();
    setSelectedNodes([node.id]);
    const size = getNodeSize(node);
    drag = {
      type: "resize",
      button: event.button,
      pointerId: event.pointerId,
      id: node.id,
      corner: resizeHandle.dataset.nodeResize || "se",
      startX: event.clientX,
      startY: event.clientY,
      nodeX: node.position.x,
      nodeY: node.position.y,
      width: size.width,
      height: size.height,
    };
    viewport.classList.add("resizing");
    try { viewport.setPointerCapture(event.pointerId); } catch {}
    render();
    return;
  }
  const comparisonDivider = event.target.closest("[data-compare-divider]");
  if (comparisonDivider) {
    const comparisonStage = comparisonDivider.closest("[data-compare-stage]");
    const node = getNode(comparisonDivider.closest(".node")?.dataset.id);
    if (!node || !comparisonStage) return;
    event.preventDefault();
    event.stopPropagation();
    commitHistory();
    setSelectedNodes([node.id]);
    const rect = comparisonStage.getBoundingClientRect();
    drag = {
      type: "compare-split",
      button: event.button,
      pointerId: event.pointerId,
      id: node.id,
      stageLeft: rect.left,
      stageWidth: rect.width,
    };
    try { viewport.setPointerCapture(event.pointerId); } catch {}
    return;
  }
  const comparisonStage = event.target.closest("[data-compare-stage]");
  if (comparisonStage) {
    const node = getNode(comparisonStage.closest(".node")?.dataset.id);
    if (!node || node.type !== "imageCompare") return;
    event.preventDefault();
    commitHistory();
    setSelectedNodes([node.id]);
    drag = {
      type: "compare-pan",
      button: event.button,
      pointerId: event.pointerId,
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      panX: Number(node.data.comparePanX) || 0,
      panY: Number(node.data.comparePanY) || 0,
    };
    try { viewport.setPointerCapture(event.pointerId); } catch {}
    return;
  }
  if (event.target.closest(".edge-link")) {
    event.preventDefault();
    return;
  }
  if (event.ctrlKey && !interactive) {
    event.preventDefault();
    beginMarqueeSelection(event);
    return;
  }

  const port = event.target.closest(".node-port");
  if (port) {
    event.preventDefault();
    const nodeId = port.closest(".node")?.dataset.id;
    if (nodeId && port.dataset.port === "output") {
      startConnection(nodeId, port);
      connectionDrag = {
        source: nodeId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
      try { viewport.setPointerCapture(event.pointerId); } catch {}
    }
    return;
  }

  const nodeEl = event.target.closest(".node");
  const groupEl = event.target.closest(".node-group");
  const node = getNode(nodeEl?.dataset.id);

  if (
    node?.type === "image" &&
    event.detail >= 2 &&
    typeof node.data.url === "string" &&
    !event.target.closest(".image-action-bar, .media-toolbar, .node-resize-handle, .node-port, button, a")
  ) {
    event.preventDefault();
    openImagePreview(node.data.url);
    return;
  }

  if (nodeEl && event.shiftKey && !event.target.closest("button, a, .node-port, .node-resize-handle")) {
    event.preventDefault();
    duplicateNode(nodeEl.dataset.id);
    return;
  }

  if (nodeEl && !interactive) {
    event.preventDefault();
    window.focus();
    if (document.activeElement && isTypingTarget(document.activeElement)) document.activeElement.blur();
    if (!node) return;
    if (!selectedNodeIds.has(node.id)) setSelectedNodes([node.id]);
    const start = screenToWorld(event.clientX, event.clientY);
    const ids = selectedNodeIds.has(node.id) ? [...selectedNodeIds] : [node.id];
    drag = {
      type: "node",
      button: event.button,
      pointerId: event.pointerId,
      ids,
      startX: start.x,
      startY: start.y,
      positions: Object.fromEntries(ids.map((id) => {
        const item = getNode(id);
        return [id, { x: item.position.x, y: item.position.y }];
      })),
    };
    viewport.classList.add("dragging");
    try { viewport.setPointerCapture(event.pointerId); } catch {}
    updateNodeSelectionClasses();
    return;
  }

  if (groupEl && event.target.closest(".node-group-title")) {
    const group = getGroup(groupEl.dataset.groupId);
    if (group) {
      event.preventDefault();
      setSelectedNodes(group.nodeIds);
      const start = screenToWorld(event.clientX, event.clientY);
      const ids = group.nodeIds.filter((id) => getNode(id));
      drag = {
        type: "group",
        button: event.button,
        pointerId: event.pointerId,
        groupId: group.id,
        ids,
        startX: start.x,
        startY: start.y,
        positions: Object.fromEntries(ids.map((id) => {
          const item = getNode(id);
          return [id, { x: item.position.x, y: item.position.y }];
        })),
      };
      viewport.classList.add("dragging");
      try { viewport.setPointerCapture(event.pointerId); } catch {}
      updateNodeSelectionClasses();
      return;
    }
  }

  if (!nodeEl && !groupEl) {
    event.preventDefault();
    window.focus();
    if (document.activeElement && isTypingTarget(document.activeElement)) document.activeElement.blur();
    beginMarqueeSelection(event);
  }
});

viewport.addEventListener("auxclick", (event) => {
  if (event.button === 1) event.preventDefault();
});

function resizeFreeNode(node, event) {
  const min = getMinNodeSize(node.type);
  const dx = (event.clientX - drag.startX) / state.view.zoom;
  const dy = (event.clientY - drag.startY) / state.view.zoom;
  const west = drag.corner.includes("w");
  const north = drag.corner.includes("n");
  const width = Math.round(clamp(drag.width + (west ? -dx : dx), min.width, 900));
  const height = Math.round(clamp(drag.height + (north ? -dy : dy), min.height, 900));
  node.data.width = width;
  node.data.height = height;
  node.position.x = Math.round(drag.nodeX + (west ? drag.width - width : 0));
  node.position.y = Math.round(drag.nodeY + (north ? drag.height - height : 0));
}

function resizeImageNode(node, event) {
  const ratio = getImageAspectRatio(node);
  const min = getMinNodeSize("image");
  const point = screenToWorld(event.clientX, event.clientY);
  const east = drag.corner.includes("e");
  const south = drag.corner.includes("s");
  const anchorX = east ? drag.nodeX : drag.nodeX + drag.width;
  const anchorY = south ? drag.nodeY : drag.nodeY + drag.height;
  const rawWidth = Math.abs(point.x - anchorX);
  const rawHeight = Math.abs(point.y - anchorY);
  let width = Math.max(rawWidth, rawHeight * ratio, min.width);
  let height = width / ratio;
  if (height < min.height) {
    height = min.height;
    width = height * ratio;
  }
  if (height > 900) {
    height = 900;
    width = height * ratio;
  }
  if (width > 900) {
    width = 900;
    height = width / ratio;
  }
  width = Math.round(width);
  height = Math.round(height);
  node.data.width = width;
  node.data.height = height;
  node.position.x = Math.round(east ? anchorX : anchorX - width);
  node.position.y = Math.round(south ? anchorY : anchorY - height);
}

viewport.addEventListener("pointermove", (event) => {
  lastCanvasPointerClient = { x: event.clientX, y: event.clientY };

  if (marquee) {
    if (primaryButtonReleased(event)) {
      cancelMarqueeSelection(event);
      return;
    }
    updateMarqueeSelection(event.clientX, event.clientY);
    return;
  }

  if (pendingConnection) {
    return;
  }

  if (!drag) return;
  if (pointerButtonReleased(event, drag.button)) {
    finishCanvasDrag(event);
    return;
  }

  if (drag.type === "pan") {
    state.view = {
      ...state.view,
      x: drag.viewX + event.clientX - drag.startX,
      y: drag.viewY + event.clientY - drag.startY,
    };
    scheduleTransformRender();
    return;
  }
  if (drag.type === "resize") {
    const node = getNode(drag.id);
    if (!node) return;
    if (node.type === "image" || node.type === "video") resizeImageNode(node, event);
    else resizeFreeNode(node, event);
    const size = getNodeSize(node);
    renderedNodeSizeCache.set(node.id, size);
    const el = drag.nodeEl || (drag.nodeEl = nodeDomMap.get(node.id) || world.querySelector(`.node[data-id="${CSS.escape(node.id)}"]`));
    if (el) {
      el.style.setProperty("--x", `${node.position.x}px`);
      el.style.setProperty("--y", `${node.position.y}px`);
      el.style.setProperty("--node-width", `${size.width}px`);
      el.style.setProperty("--node-height", `${size.height}px`);
    }
    scheduleDragVisualUpdate();
    return;
  }
  if (drag.type === "compare-pan") {
    const node = getNode(drag.id);
    if (!node) return;
    node.data.comparePanX = Math.round(drag.panX + (event.clientX - drag.startX) / state.view.zoom);
    node.data.comparePanY = Math.round(drag.panY + (event.clientY - drag.startY) / state.view.zoom);
    const el = drag.nodeEl || (drag.nodeEl = nodeDomMap.get(node.id) || world.querySelector(`.node[data-id="${CSS.escape(node.id)}"]`));
    el?.querySelectorAll(".comparison-image").forEach((imgEl) => {
      imgEl.style.transform = `translate(${node.data.comparePanX}px, ${node.data.comparePanY}px)`;
    });
    return;
  }
  if (drag.type === "compare-split") {
    const node = getNode(drag.id);
    if (!node) return;
    const split = clamp(((event.clientX - drag.stageLeft) / drag.stageWidth) * 100, 0, 100);
    node.data.split = split;
    const el = drag.nodeEl || (drag.nodeEl = nodeDomMap.get(node.id) || world.querySelector(`.node[data-id="${CSS.escape(node.id)}"]`));
    if (el) {
      el.querySelector(".comparison-overlay")?.style.setProperty("clip-path", `inset(0 ${100 - split}% 0 0)`);
      const divider = el.querySelector(".comparison-divider");
      if (divider) {
        divider.style.left = `${split}%`;
        divider.setAttribute("aria-valuenow", String(Math.round(split)));
      }
    }
    return;
  }
  const point = screenToWorld(event.clientX, event.clientY);
  if (!drag.nodeEls) {
    drag.nodeEls = new Map();
    drag.ids.forEach((id) => {
      const el = nodeDomMap.get(id) || world.querySelector(`.node[data-id="${CSS.escape(id)}"]`);
      if (el) drag.nodeEls.set(id, el);
    });
  }
  drag.ids.forEach((id) => {
    const node = getNode(id);
    const origin = drag.positions[id];
    if (!node || !origin) return;
    node.position.x = origin.x + point.x - drag.startX;
    node.position.y = origin.y + point.y - drag.startY;
    const el = drag.nodeEls.get(id);
    if (el) {
      el.style.setProperty("--x", `${node.position.x}px`);
      el.style.setProperty("--y", `${node.position.y}px`);
    }
  });
  scheduleDragVisualUpdate();
});

viewport.addEventListener("pointerup", (event) => {
  if (marquee) {
    finishMarqueeSelection(event);
    return;
  }

  finishCanvasDrag(event);
});

viewport.addEventListener("pointercancel", cancelCanvasDrag);
viewport.addEventListener("lostpointercapture", (event) => {
  if (drag?.pointerId === event.pointerId) cancelCanvasDrag(event);
});

viewport.addEventListener("dragstart", (event) => {
  event.preventDefault();
});

document.addEventListener("load", (event) => {
  if (event.target?.classList?.contains("generated-image")) syncImageNodeMetrics(event.target);
}, true);

edgeLayer.addEventListener("dblclick", (event) => {
  const edgeEl = event.target.closest(".edge-link");
  if (!edgeEl) return;
  event.preventDefault();
  event.stopPropagation();
  clearPendingConnection();
  if (removeEdge(edgeEl.dataset.edgeId)) showToast("连线已断开");
});

edgeLayer.addEventListener("click", (event) => {
  const deleteButton = event.target.closest("[data-edge-delete]");
  if (deleteButton) {
    event.preventDefault();
    event.stopPropagation();
    if (removeEdge(deleteButton.dataset.edgeDelete)) showToast("连线已删除");
    return;
  }
  const edgeEl = event.target.closest(".edge-link");
  if (!edgeEl) return;
  event.preventDefault();
  event.stopPropagation();
  clearPendingConnection();
  selectedNodeIds = new Set();
  selectedNodeId = null;
  selectedEdgeId = edgeEl.dataset.edgeId;
  updateNodeSelectionClasses();
  renderEdges();
});

viewport.addEventListener("dblclick", (event) => {
  if (event.target.closest(".image-action-bar, .media-toolbar, .node-resize-handle, .node-port, button, a")) return;
  const nodeEl = event.target.closest(".node");
  const node = getNode(nodeEl?.dataset.id);
  if (!node) return;

  if (node.type === "text") {
    event.preventDefault();
    openTextPreview(node.id);
    return;
  }

  if (node.type !== "image" || typeof node.data.url !== "string") return;
  event.preventDefault();
  openImagePreview(node.data.url);
});

document.addEventListener("pointerup", (event) => {
  if (!connectionDrag) return;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".node-port.input");
  const targetId = target?.closest(".node")?.dataset.id;
  const shouldClear = connectionDrag.moved;
  try { viewport.releasePointerCapture(event.pointerId); } catch {}

  if (targetId) {
    finishConnection(targetId);
    return;
  }

  if (shouldClear) clearPendingConnection();
  else connectionDrag = null;
});

document.addEventListener("pointermove", (event) => {
  if (!pendingConnection) return;
  if (connectionDrag) {
    const dx = event.clientX - connectionDrag.startX;
    const dy = event.clientY - connectionDrag.startY;
    if (Math.hypot(dx, dy) > 4) connectionDrag.moved = true;
  }
  updateConnectionPreview(event.clientX, event.clientY);
});

viewport.addEventListener("wheel", (event) => {
  hideContextMenu();
  event.preventDefault();
  const point = screenToWorld(event.clientX, event.clientY);
  const rect = viewport.getBoundingClientRect();
  const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
  const zoom = clamp(state.view.zoom * Math.exp(-delta * 0.0012), 0.12, 2.2);
  setView({
    zoom,
    x: event.clientX - rect.left - point.x * zoom,
    y: event.clientY - rect.top - point.y * zoom,
  });
}, { passive: false });

document.addEventListener("dragenter", (event) => {
  if (!hasExternalFiles(event)) return;
  event.preventDefault();
  externalDragDepth += 1;
  showDropOverlay(event);
});

document.addEventListener("dragover", (event) => {
  if (!hasExternalFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  showDropOverlay(event);
});

document.addEventListener("dragleave", (event) => {
  if (!hasExternalFiles(event)) return;
  externalDragDepth = Math.max(0, externalDragDepth - 1);
  if (!externalDragDepth || event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight) {
    hideDropOverlay();
  }
});

document.addEventListener("drop", async (event) => {
  if (!hasExternalFiles(event)) return;
  event.preventDefault();
  if (!requireAuth("登录后才能导入项目或素材")) {
    hideDropOverlay();
    return;
  }
  const files = getTransferFiles(event);
  const imageFiles = files.filter(isImageFile);
  const videoFiles = files.filter(isVideoFile);
  const file = files.find(isJsonFile);
  hideDropOverlay();
  if (projectHome.hidden && (imageFiles.length || videoFiles.length)) {
    if (imageFiles.length) await importImageFiles(imageFiles, event);
    if (videoFiles.length) await importVideoFiles(videoFiles, event);
    return;
  }
  if (projectHome.hidden) await importWorkflowFile(file);
  else await importProjectFile(file);
});

document.addEventListener("paste", (event) => {
  pasteClipboardImages(event);
});

document.addEventListener("contextmenu", showContextMenu);

contextMenu.addEventListener("click", (event) => {
  const button = event.target.closest("[data-context-action]");
  if (!button) return;
  event.stopPropagation();
  handleContextAction(button.dataset.contextAction);
});

imagePreviewDialog.addEventListener("click", (event) => {
  const action = event.target.closest("[data-preview-action]")?.dataset.previewAction;
  if (action === "close") imagePreviewDialog.close();
  if (action === "copy" && previewImageSource) {
    const button = event.target.closest("button");
    copyImageSourceToClipboard(previewImageSource).then(ok => {
      button.textContent = ok ? "已复制" : "复制失败";
      setTimeout(() => { button.textContent = "复制图片"; }, 1600);
    });
  }
  if (action === "in") setPreviewScale(previewScale * 1.25);
  if (action === "out") setPreviewScale(previewScale / 1.25);
  if (action === "fit") setPreviewScale(1);
  if (action === "save" && previewImageSource) saveImageSource(previewImageSource);
  if (event.target === imagePreviewDialog) imagePreviewDialog.close();
});

imagePreviewImg.addEventListener("load", syncImagePreviewMeta);
imagePreviewImg.addEventListener("error", () => {
  imagePreviewMeta.textContent = "";
});

textPreviewDialog.addEventListener("click", (event) => {
  const action = event.target.closest("[data-text-preview-action]")?.dataset.textPreviewAction;
  if (action === "close" || event.target === textPreviewDialog) textPreviewDialog.close();
});

textPreviewDialog.addEventListener("close", () => {
  textPreviewNodeId = null;
});

textPreviewInput.addEventListener("input", () => {
  const node = getNode(textPreviewNodeId);
  if (!node) return;
  node.data.content = textPreviewInput.value;
  saveState();
  const textarea = document.querySelector(`.node[data-id="${CSS.escape(node.id)}"] textarea[data-field="content"]`);
  if (textarea) textarea.value = textPreviewInput.value;
});

imageCropDialog.addEventListener("click", async (event) => {
  const mode = event.target.closest("[data-crop-mode]")?.dataset.cropMode;
  if (mode && cropState) {
    cropState.mode = mode;
    if (mode === "free") {
      cropState.rows = 1;
      cropState.cols = 1;
    } else {
      cropState.rows = Number(cropRowsInput.value) || 1;
      cropState.cols = Number(cropColsInput.value) || 1;
    }
    imageCropDialog.querySelectorAll("[data-crop-mode]").forEach((button) => button.classList.toggle("active", button.dataset.cropMode === mode));
    cropGridControls.hidden = mode !== "storyboard";
    renderCropSelection();
    return;
  }
  const action = event.target.closest("[data-crop-action]")?.dataset.cropAction;
  if (action === "cancel" || event.target === imageCropDialog) {
    cropState = null;
    imageCropDialog.close();
  }
  if (action === "apply") await applyImageCrop();
});

projectModeDialog.addEventListener("click", (event) => {
  const option = event.target.closest("[data-project-mode]");
  if (option) {
    pendingProjectMode = option.dataset.projectMode;
    syncProjectModeDialog();
    return;
  }
  const action = event.target.closest("[data-project-mode-action]")?.dataset.projectModeAction;
  if (action === "cancel" || event.target === projectModeDialog) projectModeDialog.close();
});

projectModeDialog.addEventListener("submit", (event) => {
  event.preventDefault();
  submitProjectModeDialog();
});

cropRowsInput.addEventListener("change", () => {
  if (!cropState) return;
  cropState.rows = clamp(Number(cropRowsInput.value) || 1, 1, 3);
  renderCropSelection();
});

cropColsInput.addEventListener("change", () => {
  if (!cropState) return;
  cropState.cols = clamp(Number(cropColsInput.value) || 1, 1, 3);
  renderCropSelection();
});

cropFrame.addEventListener("pointerdown", (event) => {
  if (!cropState || event.target.closest(".crop-selection")) return;
  const point = getCropPoint(event);
  cropState.selection = { x: point.x, y: point.y, width: 24, height: 24 };
  renderCropSelection();
  beginCropDrag(event, "resize", "se");
});

cropSelection.addEventListener("pointerdown", (event) => {
  if (!cropState) return;
  const handle = event.target.closest("[data-crop-handle]")?.dataset.cropHandle;
  beginCropDrag(event, handle ? "resize" : "move", handle || "se");
});

cropSelection.addEventListener("pointermove", updateCropDrag);
cropSelection.addEventListener("pointerup", finishCropDrag);
cropSelection.addEventListener("pointercancel", finishCropDrag);
document.addEventListener("pointermove", updateCropDrag);
document.addEventListener("pointerup", finishCropDrag);

document.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || contextMenu.hidden || contextMenu.contains(event.target)) return;
  hideContextMenu();
}, true);

document.addEventListener("click", (event) => {
  const modeButton = event.target.closest("[data-auth-mode]");
  if (modeButton) {
    pendingAuthMessage = "";
    setAuthMode(modeButton.dataset.authMode);
    return;
  }
  if (event.target.closest("[data-auth-close]")) {
    closeAuthDialog();
    return;
  }
  if (event.target === authOverlay) closeAuthDialog();
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authSubmit.disabled = true;
  authMessage.textContent = "";
  authMessage.classList.remove("ok");
  try {
    const response = await fetch(authMode === "login" ? "/api/auth/login" : "/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: authUsername.value,
        password: authPassword.value,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "请求失败");
    if (authMode === "register") {
      authMessage.textContent = "注册成功，请等待管理员启用并充值。";
      authMessage.classList.add("ok");
      pendingAuthMessage = "";
      setAuthMode("login");
      return;
    }
    currentUser = data.user || null;
    closeAuthDialog();
    await refreshAuthenticatedWorkspace({ syncRoute: true });
    showToast("已登录");
  } catch (error) {
    authMessage.textContent = error instanceof Error ? error.message : "请求失败";
  } finally {
    authSubmit.disabled = false;
  }
});

document.addEventListener("click", async (event) => {
  const customOption = event.target.closest(".custom-select-option");
  if (customOption) {
    event.preventDefault();
    event.stopPropagation();
    commitCustomSelectOption(customOption.closest(".custom-select"), customOption);
    return;
  }

  const customButton = event.target.closest(".custom-select-button");
  if (customButton) {
    event.preventDefault();
    event.stopPropagation();
    const customSelect = customButton.closest(".custom-select");
    const willOpen = !customSelect.classList.contains("open");
    closeCustomSelects(customSelect);
    setCustomSelectOpen(customSelect, willOpen);
    return;
  }

  if (!event.target.closest(".custom-select")) closeCustomSelects();

  const port = event.target.closest(".node-port");
  if (port) {
    const nodeId = port.closest(".node").dataset.id;
    event.preventDefault();
    if (port.dataset.port === "output") {
      startConnection(nodeId, port);
    } else if (pendingConnection) {
      finishConnection(nodeId);
    }
    return;
  }

  if (pendingConnection && !event.target.closest(".node")) {
    clearPendingConnection();
  }

  const action = event.target.closest("[data-action]")?.dataset.action;
  const nodeAction = event.target.closest("[data-node-action]")?.dataset.nodeAction;
  const nodeEl = event.target.closest(".node");

  if (nodeAction && nodeEl) {
    const id = nodeEl.dataset.id;
    const node = getNode(id);
    const paidKind = paidActionKind(nodeAction);
    if (paidKind && !desktopCanvas && !requireAuth("登录后才能调用 AI 服务")) return;
    if (!guardPaidAction(paidKind)) return;
    if (nodeAction === "delete") removeNode(id);
    if (desktopCanvas && nodeAction === "refresh") await refreshNode(id);
    if (desktopCanvas && nodeAction === "save-video" && node?.data.url) {
      const response = await fetch(node.data.url);
      if (!response.ok) { showToast("视频文件暂时无法下载"); return; }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = blob.type === "video/webm" ? "生成视频.webm" : "生成视频.mp4";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    if (nodeAction === "duplicate") duplicateNode(id);
    if (nodeAction === "copy-image" && node?.type === "image" && typeof node.data.url === "string") await copyImageSourceToClipboard(node.data.url);
    if (nodeAction === "preview-image" && node?.type === "image" && typeof node.data.url === "string") openImagePreview(node.data.url);
    if (nodeAction === "copy-image" && node?.type === "image" && typeof node.data.url === "string") await copyImageSourceToClipboard(node.data.url);
    if (nodeAction === "crop-image" && node?.type === "image" && typeof node.data.url === "string") await openImageCrop(id);
    if (nodeAction === "edit-image" && node?.type === "image" && typeof node.data.url === "string") await openImageEditor(id);
    if (nodeAction === "generate-image") await generateImage(id);
    if (nodeAction === "replace-image") await generateImage(id);
    if (nodeAction === "generate-video") await generateVideo(id);
    if (nodeAction === "upload-video") await uploadVideoToNode(id);
    if (nodeAction === "image-to-image") createImageToImage(id);
    if (nodeAction === "image-to-video") createImageToVideo(id);
    if (nodeAction === "decompose-layers") await decomposeImageLayers(id);
    if (nodeAction === "compare-swap") swapComparisonImages(id);
    if (nodeAction === "compare-reset") resetComparisonView(id);
    if (nodeAction === "run-llm") {
      await runLlmNode(id);
    }
    if (nodeAction === "fp-clear-plan") {
      event.stopPropagation();
      updateNode(id, { planUrl: "" });
      return;
    }
    if (nodeAction === "fp-clear-ref") {
      event.stopPropagation();
      updateNode(id, { refUrl: "" });
      return;
    }
    if (nodeAction === "fp-pick-plan") {
      pickFloorplanSlotImage(id, "plan");
      return;
    }
    if (nodeAction === "fp-pick-ref") {
      pickFloorplanSlotImage(id, "ref");
      return;
    }
    if (nodeAction === "fp-analyze") {
      await analyzeFloorplanPanel(id);
      return;
    }
    if (nodeAction === "fp-generate") {
      await generateFloorplanPanel(id);
      return;
    }
    if (paidKind) await refreshCurrentUserAfterCharge();
    return;
  }

  const projectAction = event.target.closest("[data-project-action]");
  if (projectAction) {
    await handleProjectAction(projectAction.dataset.projectAction, projectAction.dataset.projectId, projectAction.dataset.projectKind);
    return;
  }

  const templateCategory = event.target.closest("[data-template-category]");
  if (templateCategory) {
    setActiveTemplateCategory(templateCategory.dataset.templateCategory);
    return;
  }

  const templateAction = event.target.closest("[data-template-action]");
  if (templateAction) {
    handleTemplateAction(templateAction.dataset.templateAction, templateAction.dataset.templateId);
    return;
  }

  if (!action) return;
  if (event.target.closest("[data-admin-only]") && currentUser?.role !== "admin") return;
  if (action === "login") {
    openAuthDialog("login");
    return;
  }
  if (["billing", "admin", "new-project", "import-project", "send", "polish"].includes(action) && !requireAuth("登录后才能继续操作")) {
    return;
  }
  const paidKind = paidActionKind(action);
  if (paidKind && !requireAuth("登录后才能调用 AI 服务")) return;
  if (!guardPaidAction(paidKind)) return;
  if (action === "logout") {
    await logout();
    return;
  }
  if (action === "billing") {
    await showBilling();
    return;
  }
  if (action === "admin") {
    window.location.href = "/admin";
    return;
  }
  if (action === "home") {
    if (desktopCanvas) { desktopContext?.back(); return; }
    navigateToHome();
    return;
  }
  if (action === "new-project") {
    createProject();
    return;
  }
  if (action === "import-project") {
    if (currentUser?.role !== "admin") return;
    projectImportInput.click();
    return;
  }
  if (action === "project-menu") {
    if (desktopCanvas) return;
    const project = getActiveProject();
    if (project) renameProject(project.id);
    return;
  }
  if (action === "toggle-node-menu") nodeMenu.hidden = !nodeMenu.hidden;
  if (action === "add-text") addNode("text");
  if (action === "add-llm") addNode("llmConfig");
  if (action === "add-image") addNode("image");
  if (action === "add-image-compare") addNode("imageCompare");
  if (action === "add-video") addNode("video");
  if (action === "add-image-config") addNode("imageConfig");
  if (action === "add-edit-config") addNode("imageConfig", undefined, { label: "图生图配置", imageMode: "edit" });
  if (action === "add-video-config") addNode("videoConfig");
  if (action === "zoom-in") setView({ ...state.view, zoom: state.view.zoom * 1.18 });
  if (action === "zoom-out") setView({ ...state.view, zoom: state.view.zoom / 1.18 });
  if (action === "fit-view") fitView();
  if (action === "send") sendMessage();
  if (desktopCanvas && action === "toggle-ai-input") {
    desktopContext?.toggleAgent?.();
    return;
  }
  if (desktopCanvas && action === "toggle-sidebar") {
    desktopContext?.toggleSidebar?.();
    return;
  }
  if (desktopCanvas && action === "open-community") {
    desktopContext?.openCommunity?.();
    return;
  }
  if (desktopCanvas && action === "open-library") {
    desktopContext?.openLibrary?.();
    return;
  }
  if (action === "polish") {
    const source = chatInput.value.trim() || "一个高质量 AI 创作提示词";
    showProcessing("正在调用项目文本 API 润色提示词...");
    try {
      chatInput.value = await polishWithApi(source);
      hideProcessing("提示词已润色");
    } catch (error) {
      processing.hidden = true;
      showToast(`润色失败：${error.message}`);
    }
    await refreshCurrentUserAfterCharge();
  }
  if (action === "theme") {
    if (desktopCanvas) { desktopContext?.settings("general"); return; }
    toggleGlobalTheme();
  }
  if (action === "settings") {
    if (desktopCanvas) { desktopContext?.settings("image-services"); return; }
    window.location.href = "/admin";
  }
  if (action === "save-api-settings") {
    try {
      await saveApiSettings();
    } catch (error) {
      showToast(`保存失败：${error.message}`);
    }
  }
  if (action === "workflow-panel" && !desktopCanvas) {
    templatePanel.hidden = !templatePanel.hidden;
    renderTemplateLibrary();
  }
  if (action === "close-template-panel") templatePanel.hidden = true;
  if (action === "save-workflow-template") saveCurrentWorkflowAsTemplate();
  if (action === "export-workflow-json" || action === "download") exportCurrentWorkflowJson();
  if (action === "add-template-category") {
    templatePanel.hidden = false;
    createTemplateCategory();
  }
  if (action === "undo" && undoHistory.length) {
    future.push(snapshot());
    restore(undoHistory.pop());
  }
  if (action === "redo" && future.length) {
    undoHistory.push(snapshot());
    restore(future.pop());
  }
});

document.addEventListener("error", (event) => {
  if (!event.target?.classList?.contains("generated-image")) return;
  event.target.closest(".image-preview")?.classList.add("image-load-failed");
}, true);

function syncNodeFieldControl(control) {
  const field = control?.dataset?.field;
  const nodeEl = control?.closest?.(".node");
  if (!field || !nodeEl) return false;
  const node = getNode(nodeEl.dataset.id);
  if (!node) return false;
  const value = control.dataset.seconds ? Number(control.dataset.seconds.split(",")[control.value])
    : control.type === "checkbox" ? control.checked : control.value;
  node.data[field] = field === "model" ? normalizeNodeModelValue(node.type, value) : value;
  if (field === "model" && (node.type === "imageConfig" || node.type === "floorplanPanel")) {
    if (desktopCanvas) {
      const refs = node.type === "floorplanPanel" ? 2 : incomingNodes(node.id, ["image"]).length;
      const caps = desktopModelCapabilities(refs || node.data.imageMode === "edit" ? "edit" : "generate", node.data.model);
      node.data.quality = normalizeCanvasImageQuality(node.data.quality, caps?.resolutions, caps?.defaultResolution || "2K");
      if (node.type === "imageConfig") {
        const currentRatio = desktopImageRatio(node.data.size);
        if (caps?.aspectRatios?.length && !caps.aspectRatios.includes(currentRatio)) {
          node.data.size = caps.defaultAspectRatio || caps.aspectRatios[0];
        }
      }
    } else if (node.type === "imageConfig") {
      node.data.size = getImageSizeValue(node.data.model, node.data.size);
    }
  }
  if (field === "videoMode" && node.type === "videoConfig") {
    if (desktopCanvas && !videoChoiceAllowed(desktopServiceOption("video", node.data.model), getVideoNodeMode(node) === "omni_reference")) node.data.model = "";
    syncVideoConfigEdgeLabels(node.id);
  }
  if (field === "model" && node.type === "videoConfig" && desktopCanvas) {
    const caps = desktopModelCapabilities("video", node.data.model);
    if (caps?.aspectRatios?.length && !caps.aspectRatios.includes(node.data.ratio)) {
      node.data.ratio = caps.defaultAspectRatio || caps.aspectRatios[0];
    }
    if (caps?.resolutions?.length && !caps.resolutions.includes(String(node.data.resolution || "").toLowerCase())) {
      node.data.resolution = caps.defaultResolution || caps.resolutions[0];
    }
    if (caps?.durations?.length && !caps.durations.includes(Number(node.data.duration))) {
      node.data.duration = caps.defaultDuration || caps.durations[0];
    }
  }
  const isTextTypingField = ["content", "note", "prompt", "output"].includes(field);
  if (isTextTypingField || field === "split") scheduleSaveState(240);
  else saveState();
  if (field === "split" && node.type === "imageCompare") {
    const split = clamp(Number(value) || 50, 0, 100);
    nodeEl.querySelector(".comparison-overlay")?.style.setProperty("clip-path", `inset(0 ${100 - split}% 0 0)`);
    nodeEl.querySelector(".comparison-divider")?.style.setProperty("left", `${split}%`);
    return true;
  }
  if (!isTextTypingField) render();
  return true;
}

function normalizeNodeModelValue(nodeType, value) {
  if (desktopCanvas) return value;
  if (nodeType === "llmConfig") return normalizeModelValue("chat", value);
  if (nodeType === "imageConfig" || nodeType === "floorplanPanel") return normalizeModelValue("image", value);
  if (nodeType === "videoConfig") return normalizeModelValue("video", value);
  return value;
}

function handleSettingsModelChange(control) {
  const kindById = {
    chatModel: "chat",
    imageModel: "image",
    videoModel: "video",
  };
  const kind = kindById[control?.id];
  if (!kind) return false;
  setModelDefault(kind, control.value);
  syncApiSettingsForm();
  return true;
}

document.addEventListener("input", (event) => {
  if (event.target.matches("select")) return;
  if (event.target.dataset.seconds) {
    event.target.nextElementSibling.value = event.target.dataset.seconds.split(",")[event.target.value] + "s";
    return;
  }
  syncNodeFieldControl(event.target);
});

document.addEventListener("change", (event) => {
  if (handleSettingsModelChange(event.target)) return;
  syncNodeFieldControl(event.target);
});

apiBaseUrlInput.addEventListener("input", () => {
  Object.values(serviceSettingInputs).forEach((controls) => {
    if (controls.baseUrl) controls.baseUrl.value = apiBaseUrlInput.value;
  });
});

document.querySelectorAll("[data-suggestion]").forEach((button) => {
  button.addEventListener("click", () => {
    chatInput.value = button.dataset.suggestion;
    chatInput.focus();
  });
});

projectImportInput.addEventListener("change", async () => {
  await importProjectFile(projectImportInput.files?.[0]);
});

document.addEventListener("keydown", (event) => {
  if (imagePreviewDialog.open) {
    if (event.key === "Escape") imagePreviewDialog.close();
    if (event.key === "+" || event.key === "=") setPreviewScale(previewScale * 1.25);
    if (event.key === "-") setPreviewScale(previewScale / 1.25);
    if (event.key === "0") setPreviewScale(1);
    return;
  }
  const customSelect = event.target.closest?.(".custom-select");
  if (customSelect) {
    if (event.key === "Escape") {
      event.preventDefault();
      setCustomSelectOpen(customSelect, false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!customSelect.classList.contains("open")) {
        closeCustomSelects(customSelect);
        setCustomSelectOpen(customSelect, true);
      } else {
        moveCustomSelectHighlight(customSelect, event.key === "ArrowDown" ? 1 : -1);
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!customSelect.classList.contains("open")) {
        closeCustomSelects(customSelect);
        setCustomSelectOpen(customSelect, true);
      } else {
        commitCustomSelectOption(customSelect, customSelect.querySelector(".custom-select-option.highlighted"));
      }
      return;
    }
  }

  if (event.key === "Escape" && !contextMenu.hidden) {
    event.preventDefault();
    hideContextMenu();
    return;
  }

  if ((event.key === "Delete" || event.key === "Backspace") && selectedEdgeId && !isTypingTarget(event.target)) {
    event.preventDefault();
    if (removeEdge(selectedEdgeId)) showToast("连线已删除");
    return;
  }

  if ((event.key === "Delete" || event.key === "Backspace") && selectedNodeIds.size && !isTypingTarget(event.target)) {
    event.preventDefault();
    removeNodes([...selectedNodeIds]);
    return;
  }

  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a" && !isTypingTarget(event.target)) {
    event.preventDefault();
    if (state.nodes.length) {
      setSelectedNodes(state.nodes.map((n) => n.id));
      render();
      showToast(`已全选 ${state.nodes.length} 个节点`);
    }
    return;
  }

  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    sendMessage();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
    event.preventDefault();
    if (undoHistory.length) {
      future.push(snapshot());
      restore(undoHistory.pop());
    }
  }
});

window.addEventListener("popstate", () => {
  syncRouteToView();
});

window.addEventListener("blur", () => {
  cancelCanvasDrag();
  cancelMarqueeSelection();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancelCanvasDrag();
    cancelMarqueeSelection();
  }
});

function isTypingTarget(target) {
  return Boolean(target?.closest?.("input, textarea, select, .custom-select, [data-custom-select], [contenteditable='true'], dialog"));
}

const LEGACY_CLOUD_OMNI_MODELS = new Set([
  "a6876622-92cb-4d11-9b16-b83a008f719a",
  "f2d24340-20e5-4a6b-99c2-56d931b9e293",
  "596e018b-705c-4de1-ba2c-ea6bf88e0931",
]);

function videoChoiceAllowed(item, omni) {
  const caps = item?.capabilities;
  const legacyOmni = item?.choice?.serviceId === "3si-cloud"
    && !caps?.quoteRequired
    && caps?.supportsReferenceVideo === undefined
    && caps?.videoEdit === undefined
    && LEGACY_CLOUD_OMNI_MODELS.has(item?.choice?.model);
  if (omni) return !!(caps?.supportsReferenceVideo || caps?.isUpscale || caps?.videoEdit || legacyOmni);
  return caps?.supportsFirstFrame !== false && !caps?.isUpscale;
}

function chatModelAvailable(model) {
  if (!model) return false;
  return desktopContext?.chatModels?.length
    ? desktopContext.chatModels.some(item => item.id === model)
    : model === desktopContext?.textModel;
}

function desktopModelOptions(kind, current, omni = null) {
  if (kind === "chat") {
    const chatModels = Array.isArray(desktopContext?.chatModels) ? desktopContext.chatModels : [];
    if (chatModels.length) {
      const selected = chatModels.some((m) => m.id === current) ? current : "";
      return optionPairs([["", "请选择模型"], ...chatModels.map((m) => [m.id, m.name])], selected);
    }
    const name = desktopContext?.textModel;
    return optionPairs(name ? [["", "请选择模型"], [name, name]] : [["", "配置文本模型"]], current || "");
  }
  const available = (desktopContext?.models[kind] || []).filter(item => omni === null || videoChoiceAllowed(item, omni));
  const selected = available.find(item => item.key === current || item.choice.model === current)?.key ?? (current || "");
  const groups = Map.groupBy(available, item => item.choice.serviceId);
  const placeholder = "请选择模型";
  const missing = current && !available.some(item => item.key === selected);
  return optionPairs([["", placeholder]], selected)
    + (missing ? `<option value="${escapeHtml(current)}" selected disabled>原模型不可用</option>` : "")
    + Array.from(groups.values()).map(items => `<optgroup label="${escapeHtml(items[0].serviceName)}">${optionPairs(
      items.map(item => [
        item.key,
        item.label && item.label.startsWith(`${item.serviceName} · `)
          ? item.label.slice(item.serviceName.length + 3)
          : (item.label || item.choice.model),
      ]), selected,
    )}</optgroup>`).join("");
}

function desktopServiceOption(kind, key) {
  if (!key) return undefined;
  return desktopContext?.models[kind]?.find(item => item.key === key || item.choice.model === key);
}

function desktopEstimatedPoints(kind, key, { quality = "2K", duration = 5 } = {}) {
  const opt = desktopServiceOption(kind, key);
  const p = opt?.pricing;
  if (!p) return 0;
  if (p.pricingMode === "per_second") {
    return Math.max(1, Math.ceil(Number(p.costPointsPerSecond || 0) * Math.max(1, Number(duration) || 5)));
  }
  const q = String(quality || "2K").toUpperCase();
  if (q === "1K" && p.costPoints1k != null) return Number(p.costPoints1k) || 0;
  if (q === "8K") return Math.ceil((Number(p.costPoints) || 0) * 1.8);
  if (q === "4K") return Math.max(Number(p.costPoints) || 0, Math.ceil((Number(p.costPoints) || 0) * 1.35));
  return Number(p.costPoints) || 0;
}

function desktopServiceChoice(kind, key) {
  return desktopServiceOption(kind, key)?.choice;
}

function desktopImageRatio(size) {
  if (ImageMetadata.cameraImageRatios.includes(size)) return size;
  const [width, height] = String(size).split(/[x×:]/i).map(Number);
  const ratio = ImageMetadata.formatAspectRatio(width, height);
  if (ImageMetadata.cameraImageRatios.includes(ratio)) return ratio;
  return width > height ? "16:9" : width < height ? "9:16" : "1:1";
}

function desktopImageSizeOptions(node, operation) {
  const caps = desktopModelCapabilities(operation, node.data.model);
  const ratioList = caps?.aspectRatios?.length ? caps.aspectRatios : ImageMetadata.cameraImageRatios;
  const rawCurrent = node.data.size === "auto" ? "auto" : desktopImageRatio(node.data.size);
  const current = ratioList.includes(rawCurrent) ? rawCurrent : (caps?.defaultAspectRatio || ratioList[0]);
  return ratioList.map(ratio => {
    const label = ratio === "auto" ? "跟随原图" : ratio;
    return `<option value="${ratio}" ${ratio === current ? "selected" : ""}>${label}</option>`;
  }).join("");
}

async function desktopCanvasRequest(path, purpose, payload, model) {
  const serviceChoice = desktopServiceChoice(purpose, model);
  if (purpose === "chat" ? !desktopContext.textModel : !serviceChoice) {
    desktopContext.settings(purpose === "chat" ? "agent" : `service-${purpose}`);
    throw new Error("请先配置并选择模型。");
  }
  const body = JSON.stringify({ projectId: desktopContext.projectId, serviceChoice, ...payload });
  // Leave space for the signed relay envelope as well as the selected model ID.
  if (path === "videos/create" && new Blob([body]).size > 64_000_000 - 16_384) {
    throw new Error("视频和图片编码后合计超过请求上限，请压缩视频或减少参考图片。");
  }
  return apiFetch(`/api/3d/canvas/${path}`, { method: "POST", body });
}

async function storeDesktopCanvasImage(data) {
  const mimeType = /^data:([^;,]+)/.exec(data)?.[1];
  const asset = await apiFetch("/api/project-assets", {
    method: "POST", body: JSON.stringify({ data, mimeType, projectId: desktopContext.projectId }),
  });
  return `/api/project-assets/${asset.id}`;
}

async function pollDesktopCanvasVideo(nodeId, taskId) {
  if (desktopVideoQueries.has(nodeId)) return;
  desktopVideoQueries.add(nodeId);
  try {
    while (getNode(nodeId)?.data.taskId === taskId) {
      const serviceChoice = getNode(nodeId).data.serviceChoice;
      const data = await desktopCanvasRequest("videos/query", "video", { jobId: taskId, serviceChoice },
        JSON.stringify([serviceChoice?.serviceId, serviceChoice?.model]));
      if (getNode(nodeId)?.data.taskId !== taskId) return;
      if (data.status === "failed") {
        updateNode(nodeId, { taskId: "", label: "生成失败", loading: false, error: data.error });
        return;
      }
      if (data.videoUrl) {
        const fee = Number.isSafeInteger(data.costPoints) ? " · " + data.costPoints + " 积分" : "";
        updateNode(nodeId, { label: "视频生成结果" + fee, loading: false, url: data.videoUrl, error: "" });
        return;
      }
      await new Promise(resolve => setTimeout(resolve, serviceChoice?.serviceId === "magi" ? 10000 : 4000));
    }
  } catch (error) {
    if (getNode(nodeId)?.data.taskId === taskId) {
      updateNode(nodeId, { label: "查询暂停", loading: false, error: error.message });
      showToast(`查询暂停：${error.message}`);
    }
  } finally {
    desktopVideoQueries.delete(nodeId);
  }
}

function getFloorplanSlotImages(node) {
  const incoming = incomingNodes(node.id, ["image"]).filter((n) => typeof n.data?.url === "string" && n.data.url);
  const planUrl = (typeof node.data?.planUrl === "string" && node.data.planUrl) || incoming[0]?.data?.url || "";
  const refUrl = (typeof node.data?.refUrl === "string" && node.data.refUrl) || (incoming[0]?.data?.url === planUrl ? incoming[1]?.data?.url : incoming[0]?.data?.url) || "";
  return { planUrl, refUrl };
}

function pickFloorplanSlotImage(nodeId, slot) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("无法读取图片"));
        reader.readAsDataURL(file);
      });
      const persisted = await persistImageSource(dataUrl);
      updateNode(nodeId, slot === "plan" ? { planUrl: persisted } : { refUrl: persisted });
    } catch (err) {
      showToast(`读取图片失败：${err.message || ""}`);
    }
  };
  input.click();
}

async function analyzeFloorplanPanel(nodeId) {
  if (!guardPaidAction("text_polish")) return { ok: false, error: "当前未开通文本分析权限。" };
  const node = getNode(nodeId);
  if (!node || node.type !== "floorplanPanel") return { ok: false, error: "未找到彩平图工作流面板。" };
  const { planUrl, refUrl } = getFloorplanSlotImages(node);
  if (!planUrl || !refUrl) {
    const msg = !planUrl && !refUrl ? "请先放入「平面布局图」和「风格参考图」" : !planUrl ? "请先放入「平面布局图」" : "请先放入「风格参考图」";
    showToast(msg);
    return { ok: false, error: msg };
  }
  showProcessing("正在分析平面布局与参考图风格...");
  updateNode(nodeId, { analyzing: true, statusText: "正在分析平面结构与参考图风格..." });
  try {
    const [planApi, refApi] = await Promise.all([resolveImageForApi(planUrl), resolveImageForApi(refUrl)]);
    if (!planApi || !refApi) throw new Error("无法读取已放入的参考图，请重新拖入图片。");
    const result = await polishResultWithApi(String(node.data.note || "").trim(), getDefaultModel("chat"), {
      mode: "floorplan_analyze",
      images: [planApi, refApi],
    });
    const promptText = String(result?.text || "").trim();
    updateNode(nodeId, {
      analyzing: false,
      prompt: promptText,
      statusText: "提示词已生成，请检查或微调后点击「生成彩平图」",
    });
    hideProcessing("彩平提示词已生成，请检查后点击生成");
    return { ok: true, nodeId, prompt: promptText };
  } catch (error) {
    updateNode(nodeId, { analyzing: false, statusText: `分析失败：${error.message}` });
    processing.hidden = true;
    showToast(`分析失败：${error.message}`);
    return { ok: false, error: error.message };
  }
}

async function generateFloorplanPanel(nodeId) {
  if (!guardPaidAction("image_generation")) return { ok: false, error: "当前未开通生图权限。" };
  const node = getNode(nodeId);
  if (!node || node.type !== "floorplanPanel") return { ok: false, error: "未找到彩平图工作流面板。" };
  const { planUrl, refUrl } = getFloorplanSlotImages(node);
  if (!planUrl || !refUrl) {
    const msg = !planUrl ? "请先放入「平面布局图」" : "请先放入「风格参考图」";
    showToast(msg);
    return { ok: false, error: msg };
  }
  if (desktopCanvas && !desktopServiceOption("edit", node.data.model)) return canvasInputError("请先选择生图模型");
  const promptText = String(node.data.prompt || "").trim();
  if (!promptText) {
    const msg = "请先点击「① 分析生成提示词」检查提示词后再生成彩平图。";
    showToast(msg);
    return { ok: false, error: msg };
  }
  const outputId = addNode("image", { x: node.position.x + 410, y: node.position.y + 40 }, {
    label: "彩平图成品",
    loading: true,
    model: node.data.model,
    url: false,
  });
  addEdge(nodeId, outputId, "output", { label: "输出" });
  updateNode(nodeId, { generating: true, statusText: "正在按您配置的图生图服务生成彩平图..." });
  showProcessing("正在生成彩平图...");
  let submitting = desktopCanvas;
  if (submitting) desktopContext.submitting(true);
  try {
    const [planApi, refApi] = await Promise.all([resolveImageForApi(planUrl), resolveImageForApi(refUrl)]);
    if (!planApi || !refApi) throw new Error("无法读取参考图，请重新拖入。");
    const finalPrompt = `严格保持图一（平面布局图）的墙体、门窗、功能分区、家具摆放位置与正投影俯视比例 100% 不变；仅参考图二的色彩、材质、光影与表现技法来上色渲染。\n\n${promptText}`;
    const url = await requestImageGeneration(node, finalPrompt, [planApi, refApi]);
    updateNode(outputId, { url, loading: false, label: "彩平图成品" });
    updateNode(nodeId, { generating: false, statusText: "彩平图已生成至右侧节点" });
    hideProcessing("彩平图生成完成");
    return { ok: true, nodeId, outputNodeId: outputId };
  } catch (error) {
    updateNode(outputId, { loading: false, label: "生成失败", error: error.message });
    updateNode(nodeId, { generating: false, statusText: `生成失败：${error.message}` });
    processing.hidden = true;
    showToast(`彩平图生成失败：${error.message}`);
    return { ok: false, error: error.message };
  } finally {
    if (submitting) desktopContext.submitting(false);
  }
}

async function spawnFloorPlanWorkflowOnCanvas(opts = {}) {
  const center = getViewportCenter();
  const x = Math.round(center.x - 178);
  const y = Math.round(center.y - 255);
  const planUrl = opts.planUrl ? await persistImageSource(opts.planUrl) : "";
  const refUrl = opts.refUrl ? await persistImageSource(opts.refUrl) : "";
  const nodeId = addNode("floorplanPanel", { x, y }, {
    label: opts.label || "彩平图工作流",
    model: getDefaultModel("image"),
    quality: opts.quality || "2K",
    size: "auto",
    planUrl,
    refUrl,
    note: typeof opts.note === "string" ? opts.note : "",
    prompt: typeof opts.prompt === "string" ? opts.prompt : "",
    statusText: "",
  });
  setSelectedNodes([nodeId]);
  showToast("已添加「彩平图工作流」面板");
  return { ok: true, nodeId };
}

document.addEventListener("dragover", (event) => {
  const slot = event.target?.closest?.(".fp-slot");
  if (!slot) return;
  event.preventDefault();
  slot.classList.add("drag-over");
});

document.addEventListener("dragleave", (event) => {
  const slot = event.target?.closest?.(".fp-slot");
  if (slot) slot.classList.remove("drag-over");
});

document.addEventListener("drop", async (event) => {
  const slot = event.target?.closest?.(".fp-slot");
  if (!slot) return;
  event.preventDefault();
  event.stopPropagation();
  slot.classList.remove("drag-over");
  const nodeId = slot.closest(".node")?.dataset?.id;
  const kind = slot.dataset.fpSlot;
  const file = Array.from(event.dataTransfer?.files || []).find((f) => /^image\//i.test(f.type));
  if (!nodeId || !file) return;
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("无法读取图片"));
      reader.readAsDataURL(file);
    });
    const persisted = await persistImageSource(dataUrl);
    updateNode(nodeId, kind === "plan" ? { planUrl: persisted } : { refUrl: persisted });
  } catch (err) {
    showToast(`拖入图片失败：${err.message || ""}`);
  }
});

if (desktopCanvas) {
  appShell.hidden = false;
  document.querySelector('button[data-action="theme"]')?.setAttribute("hidden", "");
  window.threesiWebCanvas = {
    flushSave() {
      flushScheduledSaveState();
    },
    sync(context, workflow, focusId) {
      const modelsChanged = context.models !== desktopContext?.models || context.defaults !== desktopContext?.defaults || context.textModel !== desktopContext?.textModel || context.locale !== desktopContext?.locale;
      desktopContext = context;
      if (context.locale && window.__3siCanvasI18n) {
        window.__3siCanvasI18n.setLocale(context.locale, { silentParent: true });
      }
      applyGlobalTheme(context.theme);
      projectNameLabel.textContent = context.name;
      if (window.__desktopCenterTitle) {
        window.__desktopCenterTitle.textContent = `3SI Studio · ${context.name || "未命名项目"}`;
      }
      saveStateLabel.textContent = context.saveStatus;
      if (workflow) {
        const selected = [...selectedNodeIds];
        state = sanitizeWorkflowState(workflow, { allowEmpty: true });
        if (workflow.templates) {
          templateLibrary = normalizeTemplateLibrary(workflow.templates);
          renderTemplateLibrary();
        }
        setSelectedNodes(selected.filter(id => getNode(id)));
      }
      appShell.hidden = false;
      const node = focusId && getNode(focusId);
      if (node) {
        setSelectedNodes([node.id]);
        const size = getNodeSize(node);
        setView({
          ...state.view, x: viewport.clientWidth / 2 - (node.position.x + size.width / 2) * state.view.zoom,
          y: viewport.clientHeight / 2 - (node.position.y + size.height / 2) * state.view.zoom,
        });
        context.focused();
      }
      if (workflow || node || modelsChanged) render();
      if (workflow) for (const item of state.nodes) {
        if (item.type === "video" && item.data.loading && item.data.taskId && item.data.serviceChoice && !item.data.legacyTask) {
          void pollDesktopCanvasVideo(item.id, item.data.taskId);
        }
      }
    },
    spawnFloorplanPanel(opts = {}) {
      return spawnFloorPlanWorkflowOnCanvas(opts);
    },
    async updateFloorplanPanel(nodeId, patch = {}) {
      const target = nodeId ? getNode(nodeId) : [...state.nodes].reverse().find((n) => n.type === "floorplanPanel");
      if (!target || target.type !== "floorplanPanel") return { ok: false, error: "画布中暂无彩平图工作流面板。" };
      const next = {};
      if (typeof patch.planUrl === "string" && patch.planUrl) next.planUrl = await persistImageSource(patch.planUrl);
      if (typeof patch.refUrl === "string" && patch.refUrl) next.refUrl = await persistImageSource(patch.refUrl);
      if (typeof patch.note === "string") next.note = patch.note;
      if (typeof patch.prompt === "string") next.prompt = patch.prompt;
      if (typeof patch.quality === "string") next.quality = patch.quality;
      updateNode(target.id, next);
      const { planUrl, refUrl } = getFloorplanSlotImages(getNode(target.id));
      return { ok: true, nodeId: target.id, hasPlan: Boolean(planUrl), hasRef: Boolean(refUrl), hasPrompt: Boolean(getNode(target.id)?.data?.prompt) };
    },
    async analyzeFloorplanPanel(nodeId) {
      const target = nodeId ? getNode(nodeId) : [...state.nodes].reverse().find((n) => n.type === "floorplanPanel");
      if (!target || target.type !== "floorplanPanel") return { ok: false, error: "画布中暂无彩平图工作流面板。" };
      return analyzeFloorplanPanel(target.id);
    },
    async generateFloorplanPanel(nodeId) {
      const target = nodeId ? getNode(nodeId) : [...state.nodes].reverse().find((n) => n.type === "floorplanPanel");
      if (!target || target.type !== "floorplanPanel") return { ok: false, error: "画布中暂无彩平图工作流面板。" };
      return generateFloorplanPanel(target.id);
    },
    getCanvasStateSummary() {
      const panels = state.nodes.filter((n) => n.type === "floorplanPanel").map((n) => {
        const { planUrl, refUrl } = getFloorplanSlotImages(n);
        return { id: n.id, label: n.data.label, hasPlan: Boolean(planUrl), hasRef: Boolean(refUrl), hasPrompt: Boolean(n.data.prompt), note: n.data.note || "" };
      });
      const images = state.nodes.filter((n) => n.type === "image" && n.data?.url).slice(-20).map((n) => ({
        id: n.id, label: n.data.label || "图片", selected: selectedNodeIds.has(n.id),
      }));
      const videos = state.nodes.filter((n) => n.type === "video" && n.data?.url).slice(-16).map((n) => ({
        id: n.id, label: n.data.label || "视频", selected: selectedNodeIds.has(n.id),
      }));
      const nodes = state.nodes.slice(-32).map((n) => ({
        id: n.id,
        type: n.type,
        label: n.data.label || n.type,
        selected: selectedNodeIds.has(n.id),
        ...(n.type === "text" ? { content: String(n.data.content || "").slice(0, 300) } : {}),
        ...(n.type === "videoConfig" ? { videoMode: getVideoNodeMode(n), duration: n.data.duration, ratio: n.data.ratio, resolution: n.data.resolution } : {}),
        ...(n.type === "imageConfig" ? { quality: n.data.quality, size: n.data.size } : {}),
      }));
      const edges = state.edges.slice(-40).map((e) => ({
        id: e.id, source: e.source, target: e.target, label: e.data?.label || "",
      }));
      return { floorplanPanels: panels, images, videos, nodes, edges };
    },
    async manageCanvas(payload = {}) {
      const op = String(payload.operation || "");
      const resolveCanvasNode = (rawRef) => {
        const ref = String(rawRef || "").trim();
        if (!ref) return null;
        const exact = getNode(ref);
        if (exact) return exact;
        const lower = ref.toLowerCase();
        if (lower === "selected" || lower === "current" || ref === "当前选中" || ref === "选中节点") {
          const selIds = [...selectedNodeIds];
          for (let i = selIds.length - 1; i >= 0; i -= 1) {
            const hit = getNode(selIds[i]);
            if (hit) return hit;
          }
        }
        for (let i = state.nodes.length - 1; i >= 0; i -= 1) {
          const n = state.nodes[i];
          const lbl = String(n.data?.label || "").trim().toLowerCase();
          if (lbl && lbl === lower) return n;
        }
        for (let i = state.nodes.length - 1; i >= 0; i -= 1) {
          const n = state.nodes[i];
          const lbl = String(n.data?.label || "").trim().toLowerCase();
          if (n.type.toLowerCase() === lower || (lbl && (lbl.includes(lower) || lower.includes(lbl)))) return n;
        }
        return null;
      };
      const listAvailableNodes = () => state.nodes.slice(-15).map((n) => ({
        id: n.id,
        type: n.type,
        label: n.data?.label || n.type,
        selected: selectedNodeIds.has(n.id),
      }));

      if (op === "create_node") {
        const nodeType = String(payload.nodeType || "");
        if (!nodeSizes[nodeType]) return { ok: false, error: `不支持的画布节点类型：${nodeType}` };
        const center = getViewportCenter();
        const pos = payload.x !== undefined && payload.y !== undefined
          ? { x: Number(payload.x), y: Number(payload.y) }
          : { x: Math.round(center.x - 140), y: Math.round(center.y - 120) };
        const initData = { ...(payload.data || {}) };
        if (typeof initData.url === "string" && initData.url.startsWith("data:")) {
          initData.url = await persistImageSource(initData.url);
        }
        const id = addNode(nodeType, pos, initData);
        const created = getNode(id);
        return { ok: true, nodeId: id, nodeType, label: created?.data?.label || nodeType };
      }
      if (op === "update_node") {
        const node = resolveCanvasNode(payload.nodeId ?? payload.id ?? payload.targetId);
        if (!node) return { ok: false, error: "未找到对应画布节点。", availableNodes: listAvailableNodes() };
        const patch = { ...(payload.data || {}) };
        if (typeof patch.url === "string" && patch.url.startsWith("data:")) {
          patch.url = await persistImageSource(patch.url);
        }
        updateNode(node.id, patch);
        if (node.type === "videoConfig" && patch.videoMode) syncVideoConfigEdgeLabels(node.id);
        return { ok: true, nodeId: node.id };
      }
      if (op === "delete_node") {
        const node = resolveCanvasNode(payload.nodeId ?? payload.id);
        if (!node) return { ok: false, error: "未找到要删除的画布节点。", availableNodes: listAvailableNodes() };
        removeNode(node.id);
        return { ok: true, deletedId: node.id };
      }
      if (op === "connect_nodes") {
        const rawSrc = payload.sourceId ?? payload.source ?? payload.from ?? payload.fromId ?? payload.sourceNodeId;
        const rawDst = payload.targetId ?? payload.target ?? payload.to ?? payload.toId ?? payload.targetNodeId;
        const src = resolveCanvasNode(rawSrc);
        const dst = resolveCanvasNode(rawDst);
        if (!src || !dst) {
          return {
            ok: false,
            error: "连线的起点或终点节点不存在。",
            missing: { source: !src ? rawSrc : undefined, target: !dst ? rawDst : undefined },
            availableNodes: listAvailableNodes(),
          };
        }
        if (dst.type === "videoConfig" && src.type === "video" && getVideoNodeMode(dst) !== "omni_reference") {
          updateNode(dst.id, { videoMode: "omni_reference" });
        }
        const conn = inferConnection(src.id, dst.id);
        const added = addEdge(src.id, dst.id, conn.type, { label: conn.label });
        if (dst.type === "videoConfig") syncVideoConfigEdgeLabels(dst.id);
        render();
        return { ok: true, added, sourceId: src.id, targetId: dst.id, label: conn.label };
      }
      if (op === "disconnect_nodes") {
        const src = resolveCanvasNode(payload.sourceId ?? payload.source ?? payload.from ?? payload.fromId);
        const dst = resolveCanvasNode(payload.targetId ?? payload.target ?? payload.to ?? payload.toId);
        const srcId = src?.id ?? payload.sourceId;
        const dstId = dst?.id ?? payload.targetId;
        const before = state.edges.length;
        state.edges = state.edges.filter((e) => !(e.source === srcId && e.target === dstId));
        if (dstId) syncVideoConfigEdgeLabels(dstId);
        saveState();
        render();
        return { ok: true, removed: before - state.edges.length };
      }
      if (op === "select_node") {
        const rawId = payload.nodeId ?? payload.id;
        if (!rawId) { setSelectedNodes([]); return { ok: true }; }
        const node = resolveCanvasNode(rawId);
        if (!node) return { ok: false, error: "节点不存在。", availableNodes: listAvailableNodes() };
        setSelectedNodes([node.id]);
        render();
        return { ok: true, selectedId: node.id };
      }
      if (op === "fit_view") {
        fitView();
        return { ok: true };
      }
      if (op === "run_node") {
        const node = resolveCanvasNode(payload.nodeId ?? payload.id);
        if (!node) return { ok: false, error: "未找到要执行的画布节点。", availableNodes: listAvailableNodes() };
        if (node.type === "imageConfig") return generateImage(node.id);
        if (node.type === "videoConfig") return generateVideo(node.id);
        if (node.type === "llmConfig") return runLlmNode(node.id);
        if (node.type === "floorplanPanel") return generateFloorplanPanel(node.id);
        return { ok: false, error: `节点类型 ${node.type} 不支持直接执行生成。` };
      }
      if (op === "build_roam_video") {
        const videoMode = payload.videoMode === "first_last_frame" ? "first_last_frame" : "omni_reference";
        const allImages = state.nodes.filter((n) => n.type === "image" && n.data?.url);
        const allVideos = state.nodes.filter((n) => n.type === "video" && n.data?.url);
        let pickedImageIds = Array.isArray(payload.imageNodeIds) && payload.imageNodeIds.length
          ? payload.imageNodeIds.filter((id) => getNode(id)?.type === "image")
          : (allImages.length ? [allImages[allImages.length - 1].id] : []);
        if (pickedImageIds.length > (videoMode === "omni_reference" ? 4 : 2)) return { ok: false, error: "连接图片数量超过当前模式上限。" };
        const pickedVideoId = payload.motionVideoNodeId && getNode(payload.motionVideoNodeId)?.type === "video"
          ? payload.motionVideoNodeId
          : (videoMode === "omni_reference" && allVideos.length ? allVideos[allVideos.length - 1].id : "");
        if (!pickedImageIds.length && !pickedVideoId) {
          return { ok: false, error: "画布中暂无可用的效果图或运镜参考视频节点。" };
        }
        const anchorNode = getNode(pickedVideoId || pickedImageIds[0]);
        const baseX = anchorNode ? anchorNode.position.x + 360 : Math.round(getViewportCenter().x);
        const baseY = anchorNode ? anchorNode.position.y : Math.round(getViewportCenter().y);
        let promptNodeId = "";
        if (typeof payload.prompt === "string" && payload.prompt.trim()) {
          promptNodeId = addNode("text", { x: baseX - 340, y: baseY + 290 }, { label: "漫游运镜提示词", content: payload.prompt.trim() });
        }
        const cfgId = addNode("videoConfig", { x: baseX, y: baseY }, {
          label: videoMode === "omni_reference" ? "漫游视频（全能参考）" : "漫游视频（首尾帧）",
          videoMode,
          ...(payload.duration ? { duration: Number(payload.duration) } : {}),
          ...(payload.ratio ? { ratio: String(payload.ratio) } : {}),
          ...(payload.resolution ? { resolution: String(payload.resolution).toLowerCase() } : {}),
        });
        if (promptNodeId) addEdge(promptNodeId, cfgId, "promptOrder", { label: "提示词" });
        for (const imgId of pickedImageIds) {
          const conn = inferConnection(imgId, cfgId);
          addEdge(imgId, cfgId, conn.type, { label: conn.label });
        }
        if (pickedVideoId && videoMode === "omni_reference") {
          addEdge(pickedVideoId, cfgId, "videoRole", { label: "运镜参考" });
        }
        syncVideoConfigEdgeLabels(cfgId);
        setSelectedNodes([cfgId]);
        render();
        if (payload.autoGenerate) {
          const result = await generateVideo(cfgId);
          if (!result.ok) return { ...result, videoConfigNodeId: cfgId };
        }
        return {
          ok: true,
          videoConfigNodeId: cfgId,
          videoMode,
          connectedImageIds: pickedImageIds,
          connectedMotionVideoId: pickedVideoId || null,
          startedGeneration: Boolean(payload.autoGenerate),
        };
      }
      return { ok: false, error: `未知的画布操作：${op}` };
    },
  };
  authDock.hidden = true;
  polishPriceHint.hidden = true;
  const legacyDock = chatInput.closest(".chat-dock");
  if (legacyDock) legacyDock.style.display = "none";
  const desktopSettings = document.querySelector("#editorPointsButton");
  const headerCenter = document.querySelector(".header-center");
  const saveDot = headerCenter?.querySelector(".status-dot");
  const savePill = document.createElement("div");
  savePill.style.cssText = "display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary);padding:0 6px;";
  if (saveDot) savePill.append(saveDot);
  savePill.append(saveStateLabel);
  if (headerCenter) {
    headerCenter.textContent = "";
    const centerTitle = document.createElement("span");
    centerTitle.style.cssText = "font-size:12px;font-weight:600;color:var(--text-secondary);";
    centerTitle.textContent = "3SI Studio";
    headerCenter.append(centerTitle);
    window.__desktopCenterTitle = centerTitle;
  }
  const langToggle = document.createElement("button");
  langToggle.type = "button";
  langToggle.id = "canvasLangToggle";
  langToggle.className = "ghost-button";
  langToggle.style.cssText = "display:inline-flex;align-items:center;gap:5px;padding:6px 10px;font-size:12px;";
  langToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:14px;height:14px;stroke:currentColor;stroke-width:1.8;fill:none;"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><span data-lang-label>EN</span>';
  if (window.__3siCanvasI18n) window.__3siCanvasI18n.updateButton(langToggle);
  langToggle.addEventListener("click", () => {
    if (!window.__3siCanvasI18n) return;
    const next = window.__3siCanvasI18n.toggleLocale();
    if (desktopContext && typeof desktopContext.setLocale === "function") {
      desktopContext.setLocale(next);
    }
  });
  const aiInput = document.createElement("button");
  aiInput.type = "button";
  aiInput.className = "ghost-button";
  aiInput.dataset.action = "toggle-ai-input";
  aiInput.textContent = "Ask 3SI";
  desktopSettings.before(savePill, langToggle, aiInput);
  desktopSettings.textContent = "服务设置";
  desktopSettings.dataset.action = "settings";
  const backBtn = document.querySelector('[data-action="home"].icon-button');
  backBtn.setAttribute("aria-label", "返回 3D 视口");
  backBtn.title = "返回 3D 视口";
  const projMenuBtn = document.querySelector('[data-action="project-menu"]');
  if (projMenuBtn) projMenuBtn.hidden = true;
  const floatingToolbar = document.querySelector(".floating-toolbar");
  if (floatingToolbar) {
    const sep = document.createElement("span");
    sep.className = "toolbar-separator";
    const communityTool = document.createElement("button");
    communityTool.type = "button";
    communityTool.className = "tool-button";
    communityTool.dataset.action = "open-community";
    communityTool.title = "公社";
    communityTool.setAttribute("aria-label", "公社");
    communityTool.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
    const libraryTool = document.createElement("button");
    libraryTool.type = "button";
    libraryTool.className = "tool-button";
    libraryTool.dataset.action = "open-library";
    libraryTool.title = "资源库";
    libraryTool.setAttribute("aria-label", "资源库");
    libraryTool.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
    floatingToolbar.append(sep, communityTool, libraryTool);
  }
  try {
    window.parent?.dispatchEvent(new Event("3si-canvas-ready"));
  } catch {}
}

renderTemplateLibrary();
applyTheme();
enhanceCustomSelects(document);
if (!desktopCanvas) initializeProjectManager()
  .then(() => loadBackendStatus())
  .then(() => {
    if (!appShell.hidden) render();
  })
  .catch((error) => {
    showToast(`初始化失败：${error.message}`);
  });
