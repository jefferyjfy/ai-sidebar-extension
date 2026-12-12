const AI_PROVIDERS = [
  { id: "qwen", name: "Qwen", group: "cn", url: "https://chat.qwen.ai/", hosts: ["qwen.ai"] },
  { id: "tongyi", name: "通义", group: "cn", url: "https://www.tongyi.com/qianwen/", hosts: ["tongyi.com", "tongyi.aliyun.com"] },
  { id: "doubao", name: "豆包", group: "cn", url: "https://www.doubao.com/chat/", hosts: ["doubao.com"] },
  { id: "deepseek", name: "DeepSeek", group: "cn", url: "https://chat.deepseek.com/", hosts: ["deepseek.com"] },
  { id: "kimi", name: "Kimi", group: "cn", url: "https://www.kimi.com/", hosts: ["kimi.com", "kimi.moonshot.cn"] },
  { id: "gpt", name: "GPT", group: "us", url: "https://chatgpt.com/", hosts: ["chatgpt.com", "chat.openai.com"] },
  { id: "gemini", name: "Gemini", group: "us", url: "https://gemini.google.com/app", hosts: ["gemini.google.com"] },
  { id: "grok", name: "Grok", group: "us", url: "https://grok.com/", hosts: ["grok.com"] }
];

const LRU_CAPACITY = 2;
const LRU_STORAGE_KEY = "lru_recent_ais";
const DEFAULT_LRU = ["qwen", "gpt"];
const AI_WINDOW_STATE_KEY = "ai_window_state";
const SAVED_MAIN_KEY = "saved_main_window_bounds";
const PREFERRED_WIDTH_KEY = "preferred_popup_width";
const DEFAULT_POPUP_WIDTH = 460;
const WIN_BORDER_OVERLAP = 12;

let syncingUntil = 0;

function setSidePanelBehavior() {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("Failed to set sidePanel behavior:", err));
}

chrome.runtime.onInstalled.addListener(setSidePanelBehavior);
setSidePanelBehavior();

function getProvider(id) {
  return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}

function matchProviderByUrl(url) {
  if (!url) return null;
  try {
    const hostname = new URL(url).hostname;
    return AI_PROVIDERS.find((p) =>
      p.hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`))
    ) || null;
  } catch {
    return null;
  }
}

async function getLruIds() {
  try {
    const data = await chrome.storage.local.get(LRU_STORAGE_KEY);
    const list = Array.isArray(data[LRU_STORAGE_KEY]) ? data[LRU_STORAGE_KEY] : [];
    const valid = list.filter((id, idx) =>
      AI_PROVIDERS.some((p) => p.id === id) && list.indexOf(id) === idx
    );
    if (valid.length >= LRU_CAPACITY) return valid.slice(0, LRU_CAPACITY);
    for (const fallback of DEFAULT_LRU) {
      if (valid.length < LRU_CAPACITY && !valid.includes(fallback)) {
        valid.push(fallback);
      }
    }
    return valid;
  } catch {
    return [...DEFAULT_LRU];
  }
}

async function touchLru(id) {
  const current = await getLruIds();
  const next = [id, ...current.filter((item) => item !== id)];
  let evictedId = null;
  if (next.length > LRU_CAPACITY) {
    evictedId = next.pop();
  }
  await chrome.storage.local.set({ [LRU_STORAGE_KEY]: next }).catch(() => {});
  return { lru: next, evictedId };
}

async function getAiWindowState() {
  try {
    const data = await chrome.storage.session.get(AI_WINDOW_STATE_KEY);
    const state = data[AI_WINDOW_STATE_KEY];
    if (!state || typeof state.windowId !== "number") return null;

    const win = await chrome.windows.get(state.windowId, { populate: true });
    if (!win) {
      await chrome.storage.session.remove(AI_WINDOW_STATE_KEY);
      return null;
    }

    const liveTabIds = new Set((win.tabs || []).map((t) => t.id));
    const tabMap = {};
    for (const [pid, tid] of Object.entries(state.tabMap || {})) {
      if (liveTabIds.has(tid)) {
        tabMap[pid] = tid;
      }
    }

    // Reconcile any tabs in this window by URL if missing from tabMap
    for (const tab of win.tabs || []) {
      const alreadyTracked = Object.values(tabMap).includes(tab.id);
      if (!alreadyTracked) {
        const matched = matchProviderByUrl(tab.url || tab.pendingUrl);
        if (matched && !tabMap[matched.id]) {
          tabMap[matched.id] = tab.id;
        }
      }
    }

    return { windowId: win.id, window: win, tabMap };
  } catch {
    await chrome.storage.session.remove(AI_WINDOW_STATE_KEY).catch(() => {});
    return null;
  }
}

async function saveAiWindowState(windowId, tabMap) {
  if (!windowId) {
    await chrome.storage.session.remove(AI_WINDOW_STATE_KEY).catch(() => {});
    return;
  }
  await chrome.storage.session.set({
    [AI_WINDOW_STATE_KEY]: { windowId, tabMap }
  }).catch(() => {});
}

async function getSavedMainWindow() {
  try {
    const data = await chrome.storage.session.get(SAVED_MAIN_KEY);
    return data[SAVED_MAIN_KEY] || null;
  } catch {
    return null;
  }
}

async function setSavedMainWindow(info) {
  try {
    if (info) {
      await chrome.storage.session.set({ [SAVED_MAIN_KEY]: info });
    } else {
      await chrome.storage.session.remove(SAVED_MAIN_KEY);
    }
  } catch {
    // ignore
  }
}

async function getPreferredPopupWidth() {
  try {
    const data = await chrome.storage.local.get(PREFERRED_WIDTH_KEY);
    if (typeof data[PREFERRED_WIDTH_KEY] === "number" && data[PREFERRED_WIDTH_KEY] >= 340) {
      return data[PREFERRED_WIDTH_KEY];
    }
  } catch {
    // ignore
  }
  return DEFAULT_POPUP_WIDTH;
}

async function getTargetNormalWindow(excludeWindowId = null) {
  const normalWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const candidates = normalWindows.filter((w) => w.id !== excludeWindowId);
  return candidates.find((w) => w.focused && w.state !== "minimized")
    || candidates.find((w) => w.state !== "minimized")
    || candidates[0]
    || null;
}

async function splitMainAndComputeAiBounds(excludeAiWindowId = null) {
  const refWin = await getTargetNormalWindow(excludeAiWindowId);
  if (!refWin || typeof refWin.width !== "number") {
    return { width: DEFAULT_POPUP_WIDTH, height: 780 };
  }

  let saved = await getSavedMainWindow();
  if (!saved || saved.id !== refWin.id) {
    const wasMaximized = refWin.state === "maximized";
    const offsetX = wasMaximized && refWin.left < 0 ? Math.abs(refWin.left) : 0;
    const offsetY = wasMaximized && refWin.top < 0 ? Math.abs(refWin.top) : 0;
    const workLeft = (refWin.left || 0) + offsetX;
    const workTop = (refWin.top || 0) + offsetY;
    const workWidth = refWin.width - offsetX * 2;
    const workHeight = (refWin.height || 780) - offsetY * 2;

    saved = {
      id: refWin.id,
      wasMaximized,
      left: refWin.left,
      top: refWin.top,
      width: refWin.width,
      height: refWin.height,
      workLeft,
      workTop,
      workWidth,
      workHeight
    };
    await setSavedMainWindow(saved);
  }

  const preferred = await getPreferredPopupWidth();
  const aiWidth = Math.min(preferred, Math.max(360, Math.floor(saved.workWidth * 0.5)));
  const mainWidth = Math.max(420, saved.workWidth - aiWidth + WIN_BORDER_OVERLAP);

  syncingUntil = Date.now() + 500;
  if (refWin.state === "maximized" || refWin.state === "fullscreen") {
    await chrome.windows.update(refWin.id, { state: "normal" });
  }
  await chrome.windows.update(refWin.id, {
    left: Math.round(saved.workLeft),
    top: Math.round(saved.workTop),
    width: Math.round(mainWidth),
    height: Math.round(saved.workHeight)
  });

  return {
    left: Math.round(saved.workLeft + saved.workWidth - aiWidth),
    top: Math.round(saved.workTop),
    width: Math.round(aiWidth),
    height: Math.round(saved.workHeight)
  };
}

async function restoreMainWindow() {
  const saved = await getSavedMainWindow();
  if (!saved) return;
  await setSavedMainWindow(null);

  syncingUntil = Date.now() + 500;
  try {
    if (saved.wasMaximized) {
      await chrome.windows.update(saved.id, { state: "maximized", focused: true });
    } else {
      await chrome.windows.update(saved.id, {
        state: "normal",
        left: saved.left,
        top: saved.top,
        width: saved.width,
        height: saved.height,
        focused: true
      });
    }
  } catch {
    // ignore
  }
}

async function broadcastLruToAiWindow(windowId, lru, activeId) {
  try {
    const tabs = await chrome.tabs.query({ windowId });
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, {
          type: "LRU_UPDATED",
          lru,
          activeId
        }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

async function openOrToggleAiWindow(toggleMinimizeIfVisible = false, preferredProviderId = null) {
  const existing = await getAiWindowState();
  if (existing) {
    if (toggleMinimizeIfVisible && existing.window.state !== "minimized") {
      syncingUntil = Date.now() + 500;
      await chrome.windows.update(existing.windowId, { state: "minimized" });
      await restoreMainWindow();
      return;
    }
    const bounds = await splitMainAndComputeAiBounds(existing.windowId);
    syncingUntil = Date.now() + 500;
    await chrome.windows.update(existing.windowId, {
      state: "normal",
      focused: true,
      ...bounds
    });
    if (preferredProviderId) {
      await switchAiInWindow(preferredProviderId);
    }
    return;
  }

  let lru = await getLruIds();
  if (preferredProviderId && AI_PROVIDERS.some((p) => p.id === preferredProviderId)) {
    const updated = await touchLru(preferredProviderId);
    lru = updated.lru;
  }

  const urls = lru.map((id) => getProvider(id).url);
  const bounds = await splitMainAndComputeAiBounds(null);
  syncingUntil = Date.now() + 600;
  const created = await chrome.windows.create({
    url: urls,
    type: "normal",
    focused: true,
    ...bounds
  });

  const tabMap = {};
  (created.tabs || []).forEach((tab, idx) => {
    if (lru[idx] && tab.id) {
      tabMap[lru[idx]] = tab.id;
    }
  });
  await saveAiWindowState(created.id, tabMap);
}

async function switchAiInWindow(providerId) {
  const provider = getProvider(providerId);
  let state = await getAiWindowState();
  if (!state) {
    await openOrToggleAiWindow(false, provider.id);
    return;
  }

  const { windowId, tabMap } = state;
  const { lru, evictedId } = await touchLru(provider.id);

  // Cache HIT: already one of the live tabs in AI window
  if (tabMap[provider.id]) {
    await chrome.tabs.update(tabMap[provider.id], { active: true });
    await chrome.windows.update(windowId, { focused: true, state: "normal" }).catch(() => {});
    await saveAiWindowState(windowId, tabMap);
    await broadcastLruToAiWindow(windowId, lru, provider.id);
    return;
  }

  // Cache MISS: open new native tab and evict LRU tab so at most 2 live AI tabs exist
  const newTab = await chrome.tabs.create({
    windowId,
    url: provider.url,
    active: true
  });
  tabMap[provider.id] = newTab.id;

  const toEvictIds = new Set();
  if (evictedId && tabMap[evictedId] && tabMap[evictedId] !== newTab.id) {
    toEvictIds.add(evictedId);
  }
  for (const pid of Object.keys(tabMap)) {
    if (!lru.includes(pid) && tabMap[pid] !== newTab.id) {
      toEvictIds.add(pid);
    }
  }

  for (const pid of toEvictIds) {
    const tid = tabMap[pid];
    delete tabMap[pid];
    await chrome.tabs.remove(tid).catch(() => {});
  }

  await saveAiWindowState(windowId, tabMap);
  await broadcastLruToAiWindow(windowId, lru, provider.id);
}

async function minimizeAiWindow(senderWindowId) {
  const state = await getAiWindowState();
  const targetId = state?.windowId || senderWindowId;
  if (targetId) {
    syncingUntil = Date.now() + 500;
    await chrome.windows.update(targetId, { state: "minimized" }).catch(() => {});
  }
  await restoreMainWindow();
}

async function switchToNativeSidePanel(senderWindowId) {
  const state = await getAiWindowState();
  const aiWinId = state?.windowId || senderWindowId;
  await restoreMainWindow();
  const targetWin = await getTargetNormalWindow(aiWinId);
  if (targetWin) {
    await chrome.windows.update(targetWin.id, { focused: true });
    await chrome.sidePanel.open({ windowId: targetWin.id });
  }
  if (aiWinId) {
    syncingUntil = Date.now() + 500;
    await chrome.windows.update(aiWinId, { state: "minimized" }).catch(() => {});
  }
}

// Keep LRU in sync when user clicks native Chrome tabs inside the AI window
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const state = await getAiWindowState();
  if (!state || state.windowId !== windowId) return;

  let providerId = Object.keys(state.tabMap).find((pid) => state.tabMap[pid] === tabId);
  if (!providerId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      const matched = matchProviderByUrl(tab.url || tab.pendingUrl);
      if (matched) {
        providerId = matched.id;
        state.tabMap[providerId] = tabId;
        await saveAiWindowState(windowId, state.tabMap);
      }
    } catch {
      return;
    }
  }

  if (providerId) {
    const { lru } = await touchLru(providerId);
    await broadcastLruToAiWindow(windowId, lru, providerId);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  if (removeInfo.isWindowClosing) return;
  const state = await getAiWindowState();
  if (!state || state.windowId !== removeInfo.windowId) return;
  for (const [pid, tid] of Object.entries(state.tabMap)) {
    if (tid === tabId) {
      delete state.tabMap[pid];
      await saveAiWindowState(state.windowId, state.tabMap);
      break;
    }
  }
});

// Magnetic border resize sync between main Chrome window and right-side AI window
chrome.windows.onBoundsChanged.addListener(async (changedWin) => {
  if (Date.now() < syncingUntil) return;
  if (changedWin.state !== "normal") return;

  const saved = await getSavedMainWindow();
  if (!saved) return;

  const aiState = await getAiWindowState();
  if (!aiState || aiState.window.state !== "normal") return;

  const workRight = saved.workLeft + saved.workWidth;

  if (changedWin.id === aiState.windowId) {
    const newMainWidth = Math.max(400, changedWin.left - saved.workLeft + WIN_BORDER_OVERLAP);
    syncingUntil = Date.now() + 250;
    await chrome.windows.update(saved.id, {
      left: Math.round(saved.workLeft),
      top: Math.round(saved.workTop),
      width: Math.round(newMainWidth),
      height: Math.round(saved.workHeight)
    }).catch(() => {});

    if (typeof changedWin.width === "number" && changedWin.width >= 340) {
      chrome.storage.local.set({ [PREFERRED_WIDTH_KEY]: changedWin.width }).catch(() => {});
    }
  } else if (changedWin.id === saved.id) {
    const newAiLeft = Math.round(changedWin.left + changedWin.width - WIN_BORDER_OVERLAP);
    const newAiWidth = Math.max(340, Math.round(workRight - newAiLeft));
    syncingUntil = Date.now() + 250;
    await chrome.windows.update(aiState.windowId, {
      left: newAiLeft,
      top: Math.round(saved.workTop),
      width: newAiWidth,
      height: Math.round(saved.workHeight)
    }).catch(() => {});

    chrome.storage.local.set({ [PREFERRED_WIDTH_KEY]: newAiWidth }).catch(() => {});
  }
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const data = await chrome.storage.session.get(AI_WINDOW_STATE_KEY).catch(() => ({}));
  if (data[AI_WINDOW_STATE_KEY]?.windowId === windowId) {
    await saveAiWindowState(null, null);
    await restoreMainWindow();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "GET_WINDOW_ROLE") {
    (async () => {
      const state = await getAiWindowState();
      const lru = await getLruIds();
      if (state && sender.tab && sender.tab.windowId === state.windowId) {
        const activeId =
          Object.keys(state.tabMap).find((pid) => state.tabMap[pid] === sender.tab.id)
          || matchProviderByUrl(sender.tab.url)?.id
          || lru[0];
        sendResponse({ role: "ai_window", lru, activeId });
      } else {
        sendResponse({ role: "main_window", lru });
      }
    })().catch(() => sendResponse({ role: "main_window", lru: DEFAULT_LRU }));
    return true;
  }

  if (message.type === "OPEN_POPUP_WINDOW") {
    openOrToggleAiWindow(false, message.providerId || null)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "TOGGLE_POPUP_WINDOW") {
    openOrToggleAiWindow(true)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "SWITCH_AI_TAB" && message.providerId) {
    switchAiInWindow(message.providerId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "MINIMIZE_POPUP_WINDOW") {
    minimizeAiWindow(sender.tab?.windowId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "SWITCH_TO_SIDEPANEL") {
    switchToNativeSidePanel(sender.tab?.windowId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open_standalone_window") {
    openOrToggleAiWindow(true).catch((err) => console.error(err));
  }
});
