(() => {
  if (window.top !== window) return;
  if (document.getElementById("ai-floating-sidebar-host")) return;

  const TOP_KEY = "ai_handle_top_pct";
  const DEFAULT_TOP_PCT = 45;

  const host = document.createElement("div");
  host.id = "ai-floating-sidebar-host";
  host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; top: 0; right: 0; width: 0; height: 0; pointer-events: none;";
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }

    .edge-handle {
      position: fixed;
      right: 0;
      top: ${DEFAULT_TOP_PCT}%;
      transform: translateY(-50%);
      width: 24px;
      height: 60px;
      border-radius: 10px 0 0 10px;
      background: linear-gradient(135deg, #3b82f6, #8b5cf6);
      border: 1px solid rgba(255, 255, 255, 0.25);
      border-right: none;
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      pointer-events: auto;
      user-select: none;
      box-shadow: -2px 2px 12px rgba(59, 130, 246, 0.45);
      transition: width 0.15s ease, opacity 0.15s ease;
      opacity: 0.9;
      z-index: 2147483647;
    }

    .edge-handle:hover {
      width: 32px;
      opacity: 1;
    }

    .edge-handle .label {
      writing-mode: vertical-rl;
      letter-spacing: 1px;
      line-height: 1;
    }
  `;

  const edgeHandle = document.createElement("div");
  edgeHandle.className = "edge-handle";
  edgeHandle.title = "点击呼出/收起 AI 贴边小窗（保留登录态不重载，可上下拖动，快捷键 Alt+S / Alt+W）";
  edgeHandle.innerHTML = `<span class="label">AI</span>`;

  shadow.appendChild(style);
  shadow.appendChild(edgeHandle);

  chrome.storage.local.get([TOP_KEY], (data) => {
    if (typeof data[TOP_KEY] === "number" && data[TOP_KEY] >= 8 && data[TOP_KEY] <= 92) {
      edgeHandle.style.top = `${data[TOP_KEY]}%`;
    }
  });

  function toggleWindow() {
    chrome.runtime.sendMessage({ type: "TOGGLE_POPUP_WINDOW" }).catch(() => {});
  }

  let draggingHandle = false;
  let handleMoved = false;
  let startY = 0;

  edgeHandle.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    draggingHandle = true;
    handleMoved = false;
    startY = e.clientY;
    e.preventDefault();
  });

  window.addEventListener("mousemove", (e) => {
    if (!draggingHandle) return;
    if (Math.abs(e.clientY - startY) > 5) {
      handleMoved = true;
    }
    if (handleMoved) {
      const pct = Math.max(8, Math.min(92, (e.clientY / window.innerHeight) * 100));
      edgeHandle.style.top = `${pct}%`;
    }
  });

  window.addEventListener("mouseup", () => {
    if (!draggingHandle) return;
    draggingHandle = false;
    if (handleMoved) {
      const pct = parseFloat(edgeHandle.style.top) || DEFAULT_TOP_PCT;
      chrome.storage.local.set({ [TOP_KEY]: pct }).catch(() => {});
    } else {
      toggleWindow();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      toggleWindow();
    }
  });
})();
