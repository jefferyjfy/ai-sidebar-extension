const POPUP_URL = chrome.runtime.getURL("sidepanel.html?mode=window");
const DEFAULT_POPUP_WIDTH = 450;
const SAVED_MAIN_KEY = "saved_main_window_bounds";
const PREFERRED_WIDTH_KEY = "preferred_popup_width";
const WIN_BORDER_OVERLAP = 12;

let popupWindowId = null;
let syncingUntil = 0;

// Clicking the top toolbar AI icon controls the SAME cached split-screen window (never loses cache!)
function disableAutoSidePanelOnActionClick() {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch((err) => console.error("Failed to set sidePanel behavior:", err));
}

async function reinjectEdgeHandleIntoOpenTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: false },
        files: ["content.js"]
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

chrome.runtime.onInstalled.addListener(() => {
  disableAutoSidePanelOnActionClick();
  reinjectEdgeHandleIntoOpenTabs();
});

disableAutoSidePanelOnActionClick();

chrome.action.onClicked.addListener(() => {
  openOrTogglePopupWindow(true).catch((err) => console.error(err));
});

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
    if (win.tabs && win.tabs.some((t) => (t.url || t.pendingUrl || "").startsWith(POPUP_URL))) {
      popupWindowId = win.id;
      return win;
    }
  }
  return null;
}

async function getTargetNormalWindow() {
  const normalWindows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  return normalWindows.find((w) => w.focused && w.state !== "minimized")
    || normalWindows.find((w) => w.state !== "minimized")
    || normalWindows[0]
    || null;
}

async function getDisplayWorkAreaForWindow(win) {
  try {
    const displays = await chrome.system.display.getInfo();
    if (displays && displays.length > 0) {
      const cx = (win.left || 0) + Math.floor((win.width || 800) / 2);
      const cy = (win.top || 0) + Math.floor((win.height || 600) / 2);
      const matched = displays.find((d) => {
        const b = d.bounds;
        return cx >= b.left && cx < b.left + b.width && cy >= b.top && cy < b.top + b.height;
      }) || displays.find((d) => d.isPrimary) || displays[0];
      if (matched && matched.workArea) {
        return {
          workLeft: matched.workArea.left,
          workTop: matched.workArea.top,
          workWidth: matched.workArea.width,
          workHeight: matched.workArea.height
        };
      }
    }
  } catch {
    // Fallback below
  }

  const wasMaximized = win.state === "maximized";
  const offsetX = wasMaximized && win.left < 0 ? Math.abs(win.left) : 0;
  const offsetY = wasMaximized && win.top < 0 ? Math.abs(win.top) : 0;
  return {
    workLeft: (win.left || 0) + offsetX,
    workTop: (win.top || 0) + offsetY,
    workWidth: (win.width || 1280) - offsetX * 2,
    workHeight: Math.max(500, (win.height || 760) - offsetY * 2 - 48)
  };
}

async function splitMainAndComputePopupBounds() {
  const refWin = await getTargetNormalWindow();
  if (!refWin || typeof refWin.width !== "number") {
    return { width: DEFAULT_POPUP_WIDTH, height: 740 };
  }

  let saved = await getSavedMainWindow();
  if (!saved || saved.id !== refWin.id) {
    const wasMaximized = refWin.state === "maximized";
    const area = await getDisplayWorkAreaForWindow(refWin);

    saved = {
      id: refWin.id,
      wasMaximized,
      left: refWin.left,
      top: refWin.top,
      width: refWin.width,
      height: refWin.height,
      ...area
    };
    await setSavedMainWindow(saved);
  }

  const preferred = await getPreferredPopupWidth();
  const popupWidth = Math.min(preferred, Math.max(340, Math.floor(saved.workWidth * 0.5)));
  const mainWidth = Math.max(420, saved.workWidth - popupWidth + WIN_BORDER_OVERLAP);

  syncingUntil = Date.now() + 600;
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
    left: Math.round(saved.workLeft + saved.workWidth - popupWidth),
    top: Math.round(saved.workTop),
    width: Math.round(popupWidth),
    height: Math.round(saved.workHeight)
  };
}

async function restoreMainWindow() {
  const saved = await getSavedMainWindow();
  if (!saved) return;
  await setSavedMainWindow(null);

  syncingUntil = Date.now() + 600;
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

// Safely restore a minimized/maximized popup window in TWO steps (Chromium rejects state + bounds together on minimized windows!)
async function restoreAndPositionPopupWindow(windowId, bounds) {
  syncingUntil = Date.now() + 600;
  await chrome.windows.update(windowId, {
    state: "normal",
    focused: true
  });
  try {
    await chrome.windows.update(windowId, {
      focused: true,
      ...bounds
    });
  } catch (err) {
    console.warn("Bounds update skipped:", err);
  }
}

async function openOrTogglePopupWindow(toggleMinimizeIfVisible = false) {
  const existing = await findExistingPopupWindow();
  if (existing) {
    const saved = await getSavedMainWindow();
    const mainWin = await getTargetNormalWindow();
    // Only collapse if popup is NOT minimized AND we are actually in side-by-side split mode
    // (If user maximized main Chrome over the popup, popup is hidden behind Chrome, so bring it to front instead of minimizing!)
    const mainCoversPopup = mainWin && (mainWin.state === "maximized" || mainWin.state === "fullscreen");
    const isActivelyVisibleSplit = existing.state !== "minimized" && !mainCoversPopup && (saved !== null || existing.focused);

    if (toggleMinimizeIfVisible && isActivelyVisibleSplit) {
      syncingUntil = Date.now() + 600;
      await chrome.windows.update(existing.id, { state: "minimized" });
      await restoreMainWindow();
      return;
    }

    const bounds = await splitMainAndComputePopupBounds();
    await restoreAndPositionPopupWindow(existing.id, bounds);
    return;
  }

  const bounds = await splitMainAndComputePopupBounds();
  syncingUntil = Date.now() + 600;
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
    syncingUntil = Date.now() + 600;
    await chrome.windows.update(targetId, { state: "minimized" }).catch(() => {});
  }
  await restoreMainWindow();
}

async function switchToNativeSidePanel(senderWindowId) {
  await restoreMainWindow();
  const targetWin = await getTargetNormalWindow();
  if (targetWin) {
    await chrome.windows.update(targetWin.id, { focused: true });
    await chrome.sidePanel.open({ windowId: targetWin.id });
  }
  if (senderWindowId) {
    syncingUntil = Date.now() + 600;
    await chrome.windows.update(senderWindowId, { state: "minimized" }).catch(() => {});
  }
}

// Real-time magnetic sync: dragging either window's shared border resizes the other seamlessly
chrome.windows.onBoundsChanged.addListener(async (changedWin) => {
  if (Date.now() < syncingUntil) return;
  if (changedWin.state !== "normal") return;

  const saved = await getSavedMainWindow();
  if (!saved) return;

  const popupWin = await findExistingPopupWindow();
  if (!popupWin || popupWin.state !== "normal") return;

  const workRight = saved.workLeft + saved.workWidth;

  if (changedWin.id === popupWin.id) {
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
    const newPopupLeft = Math.round(changedWin.left + changedWin.width - WIN_BORDER_OVERLAP);
    const newPopupWidth = Math.max(340, Math.round(workRight - newPopupLeft));
    syncingUntil = Date.now() + 250;
    await chrome.windows.update(popupWin.id, {
      left: newPopupLeft,
      top: Math.round(saved.workTop),
      width: newPopupWidth,
      height: Math.round(saved.workHeight)
    }).catch(() => {});

    chrome.storage.local.set({ [PREFERRED_WIDTH_KEY]: newPopupWidth }).catch(() => {});
  }
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === popupWindowId) {
    popupWindowId = null;
    restoreMainWindow().catch(() => {});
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

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "open_standalone_window") {
    openOrTogglePopupWindow(true).catch((err) => console.error(err));
  } else if (command === "open_native_sidepanel") {
    const targetWin = await getTargetNormalWindow();
    if (targetWin) {
      chrome.sidePanel.open({ windowId: targetWin.id }).catch(() => {});
    }
  }
});
