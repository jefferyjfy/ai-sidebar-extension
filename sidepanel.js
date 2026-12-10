const AI_PROVIDERS = [
  { id: "qwen", name: "Qwen", url: "https://chat.qwen.ai/" },
  { id: "tongyi", name: "通义", url: "https://www.tongyi.com/qianwen/" },
  { id: "doubao", name: "豆包", url: "https://www.doubao.com/chat/" },
  { id: "deepseek", name: "DeepSeek", url: "https://chat.deepseek.com/" },
  { id: "kimi", name: "Kimi", url: "https://www.kimi.com/" },
  { id: "gpt", name: "GPT", url: "https://chatgpt.com/" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" }
];

const STORAGE_KEY = "last_selected_ai";
const params = new URLSearchParams(window.location.search);
const mode = params.get("mode") || "sidepanel";

const tabsEl = document.getElementById("tabs");
const stageEl = document.getElementById("stage");
const loadingEl = document.getElementById("loading");
const loadingTextEl = document.getElementById("loading-text");
const btnReload = document.getElementById("btn-reload");
const btnOpen = document.getElementById("btn-open");
const btnPopout = document.getElementById("btn-popout");
const btnDrawer = document.getElementById("btn-drawer");

if (mode === "window") {
  btnPopout.textContent = "◫";
  btnPopout.title = "切回 Chrome 原生侧边栏（小窗保留后台不重载）";
  btnDrawer.textContent = "»";
  btnDrawer.title = "收起到后台（保留登录态、不重载，Alt+W 或点右侧 AI 把手秒恢复）";
} else {
  btnPopout.textContent = "⧉";
  btnPopout.title = "切到右贴边独立小窗（保留登录态、收起永不重载，快捷键 Alt+W）";
  btnDrawer.style.display = "none";
}

const frames = new Map();
const loadedState = new Map();
let activeId = "qwen";

function renderTabs() {
  tabsEl.innerHTML = "";
  for (const provider of AI_PROVIDERS) {
    const btn = document.createElement("button");
    btn.className = "tab-btn";
    btn.type = "button";
    btn.role = "tab";
    btn.dataset.id = provider.id;
    btn.textContent = provider.name;
    btn.addEventListener("click", () => selectProvider(provider.id));
    tabsEl.appendChild(btn);
  }
}

function getProvider(id) {
  return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}

function ensureFrame(provider) {
  if (frames.has(provider.id)) {
    return frames.get(provider.id);
  }

  const iframe = document.createElement("iframe");
  iframe.className = "ai-frame";
  iframe.src = provider.url;
  iframe.allow = "clipboard-read; clipboard-write; microphone; camera; fullscreen";
  iframe.referrerPolicy = "strict-origin-when-cross-origin";

  loadedState.set(provider.id, false);
  iframe.addEventListener("load", () => {
    loadedState.set(provider.id, true);
    if (activeId === provider.id) {
      loadingEl.classList.remove("visible");
    }
  });

  stageEl.appendChild(iframe);
  frames.set(provider.id, iframe);
  return iframe;
}

function selectProvider(id) {
  const provider = getProvider(id);
  activeId = provider.id;

  for (const btn of tabsEl.querySelectorAll(".tab-btn")) {
    const isActive = btn.dataset.id === provider.id;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  }

  for (const frame of frames.values()) {
    frame.classList.remove("active");
  }

  const targetFrame = ensureFrame(provider);
  targetFrame.classList.add("active");

  if (!loadedState.get(provider.id)) {
    loadingTextEl.textContent = `正在加载 ${provider.name}...`;
    loadingEl.classList.add("visible");
  } else {
    loadingEl.classList.remove("visible");
  }

  chrome.storage.local.set({ [STORAGE_KEY]: provider.id }).catch(() => {});
}

btnReload.addEventListener("click", () => {
  const provider = getProvider(activeId);
  const frame = frames.get(provider.id);
  if (frame) {
    loadedState.set(provider.id, false);
    loadingTextEl.textContent = `正在刷新 ${provider.name}...`;
    loadingEl.classList.add("visible");
    frame.src = provider.url;
  }
});

btnOpen.addEventListener("click", () => {
  const provider = getProvider(activeId);
  chrome.tabs.create({ url: provider.url });
});

btnPopout.addEventListener("click", () => {
  if (mode === "window") {
    chrome.runtime.sendMessage({ type: "SWITCH_TO_SIDEPANEL" }).catch(() => {});
  } else {
    chrome.runtime.sendMessage({ type: "OPEN_POPUP_WINDOW" }).catch(() => {});
    window.close();
  }
});

btnDrawer.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "MINIMIZE_POPUP_WINDOW" }).catch(() => {});
});

async function init() {
  renderTabs();
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const savedId = data[STORAGE_KEY];
    if (savedId && AI_PROVIDERS.some((p) => p.id === savedId)) {
      activeId = savedId;
    }
  } catch {
    // Fallback to default "qwen"
  }
  selectProvider(activeId);
}

init();
