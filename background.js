const POPUP_URL = chrome.runtime.getURL("sidepanel.html?mode=window");
const DEFAULT_WIDTH = 460;
let popupWindowId = null;

function setSidePanelBehavior() {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("Failed to set sidePanel behavior:", err));
}

chrome.runtime.onInstalled.addListener(setSidePanelBehavior);
setSidePanelBehavior();

async function findExistingPopupWindow() {
  if (popupWindowId !== null) {
    try {
      const existing = await chrome.windows.get(popupWindowId);
      if (existing) return existing;
    } catch {
      popupWindowId = null;
    }
  }

  const allWindows = await chrome.windows.getAll({ populate: true, windowTypes: ["popup"] });
  for (const win of allWindows) {
    if (win.tabs && win.tabs.some((t) => t.url && t.url.startsWith(POPUP_URL))) {
      popupWindowId = win.id;
      return win;
    }
  }
  return null;
}

async function getRightDockedBounds() {
  const normalWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const refWin = normalWindows.find((w) => w.focused) || normalWindows[0];
  if (!refWin || typeof refWin.left !== "number" || typeof refWin.width !== "number") {
    return { width: DEFAULT_WIDTH, height: 780 };
  }
  const width = Math.min(DEFAULT_WIDTH, Math.max(360, Math.floor(refWin.width * 0.45)));
  const height = Math.max(520, refWin.height || 780);
  const left = Math.max(0, refWin.left + refWin.width - width);
  const top = Math.max(0, refWin.top || 0);
  return { width, height, left, top };
}

async function openOrTogglePopupWindow(toggleMinimizeIfVisible = false) {
  const existing = await findExistingPopupWindow();
  if (existing) {
    if (toggleMinimizeIfVisible && existing.state !== "minimized") {
      await chrome.windows.update(existing.id, { state: "minimized" });
      return;
    }
    await chrome.windows.update(existing.id, {
      focused: true,
      state: existing.state === "minimized" ? "normal" : existing.state
    });
    return;
  }

  const bounds = await getRightDockedBounds();
  const created = await chrome.windows.create({
    url: POPUP_URL,
    type: "popup",
    focused: true,
    ...bounds
  });
  popupWindowId = created.id;
}

async function minimizePopupWindow(senderWindowId) {
  const targetId = senderWindowId || (await findExistingPopupWindow())?.id;
  if (targetId) {
    await chrome.windows.update(targetId, { state: "minimized" });
  }
}

async function switchToNativeSidePanel(senderWindowId) {
  const normalWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const targetWin = normalWindows.find((w) => w.focused) || normalWindows[0];
  if (targetWin) {
    await chrome.windows.update(targetWin.id, { focused: true });
    await chrome.sidePanel.open({ windowId: targetWin.id });
  }
  if (senderWindowId) {
    await chrome.windows.update(senderWindowId, { state: "minimized" }).catch(() => {});
  }
}

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === popupWindowId) {
    popupWindowId = null;
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "OPEN_POPUP_WINDOW") {
    openOrTogglePopupWindow(false)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "TOGGLE_POPUP_WINDOW") {
    openOrTogglePopupWindow(true)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "MINIMIZE_POPUP_WINDOW") {
    minimizePopupWindow(sender.tab?.windowId)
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
    openOrTogglePopupWindow(true).catch((err) => console.error(err));
  }
});
