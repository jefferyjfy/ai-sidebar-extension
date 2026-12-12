(() => {
  if (window.top !== window) return;
  if (document.getElementById("ai-floating-sidebar-host")) return;

  const AI_PROVIDERS = [
    { id: "qwen", name: "Qwen", group: "cn" },
    { id: "tongyi", name: "通义", group: "cn" },
    { id: "doubao", name: "豆包", group: "cn" },
    { id: "deepseek", name: "DeepSeek", group: "cn" },
    { id: "kimi", name: "Kimi", group: "cn" },
    { id: "gpt", name: "GPT", group: "us" },
    { id: "gemini", name: "Gemini", group: "us" },
    { id: "grok", name: "Grok", group: "us" }
  ];

  function mountMainEdgeHandle() {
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
    edgeHandle.title = "点击呼出/收起 AI 分屏小窗（LRU 缓存 2 个、保留登录态，快捷键 Alt+S / Alt+W）";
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

    let dragging = false;
    let moved = false;
    let startY = 0;

    edgeHandle.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      if (Math.abs(e.clientY - startY) > 5) moved = true;
      if (moved) {
        const pct = Math.max(8, Math.min(92, (e.clientY / window.innerHeight) * 100));
        edgeHandle.style.top = `${pct}%`;
      }
    });

    window.addEventListener("mouseup", () => {
      if (!dragging) return;
      dragging = false;
      if (moved) {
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
  }

  function mountAiWindowCapsule(initialLru, initialActiveId) {
    let currentLru = initialLru || ["qwen", "gpt"];
    let currentActiveId = initialActiveId || currentLru[0];
    let pinnedOpen = false;

    const host = document.createElement("div");
    host.id = "ai-floating-sidebar-host";
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; top: 0; right: 0; width: 0; height: 0; pointer-events: none;";
    document.documentElement.appendChild(host);

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      .wrap {
        position: fixed;
        top: 10px;
        right: 12px;
        pointer-events: auto;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
      }
      .capsule {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 8px;
        border-radius: 999px;
        background: rgba(30, 31, 34, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(10px);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        color: #f3f4f6;
        font-size: 12px;
        user-select: none;
      }
      .cap-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: #e5e7eb;
        font-size: 12px;
        font-weight: 600;
        padding: 2px 6px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .cap-btn:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #ffffff;
      }
      .cap-sep {
        width: 1px;
        height: 12px;
        background: rgba(255, 255, 255, 0.18);
      }
      .panel {
        display: none;
        flex-direction: column;
        gap: 6px;
        padding: 8px 10px;
        border-radius: 12px;
        background: rgba(30, 31, 34, 0.94);
        border: 1px solid rgba(255, 255, 255, 0.15);
        backdrop-filter: blur(12px);
        box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
        min-width: 260px;
        max-width: calc(100vw - 24px);
      }
      .wrap:hover .panel,
      .wrap.open .panel {
        display: flex;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }
      .badge {
        font-size: 10px;
        font-weight: 600;
        padding: 2px 5px;
        border-radius: 4px;
        flex-shrink: 0;
      }
      .badge.cn {
        background: rgba(239, 68, 68, 0.2);
        color: #fca5a5;
      }
      .badge.us {
        background: rgba(59, 130, 246, 0.22);
        color: #93c5fd;
      }
      .ai-btn {
        appearance: none;
        border: none;
        background: rgba(255, 255, 255, 0.06);
        color: #d1d5db;
        font-size: 12px;
        font-weight: 500;
        padding: 4px 8px;
        border-radius: 6px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        transition: background-color 0.15s ease, color 0.15s ease;
      }
      .ai-btn:hover {
        background: rgba(255, 255, 255, 0.16);
        color: #ffffff;
      }
      .ai-btn.active {
        background: #3b82f6;
        color: #ffffff;
      }
      .dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #22c55e;
        display: none;
      }
      .ai-btn.cached .dot {
        display: inline-block;
      }
      .ai-btn.active .dot {
        background: #bbf7d0;
      }
      .hint {
        font-size: 10px;
        color: #9ca3af;
        padding-top: 2px;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }
    `;

    const wrap = document.createElement("div");
    wrap.className = "wrap";

    const capsule = document.createElement("div");
    capsule.className = "capsule";

    const btnToggle = document.createElement("button");
    btnToggle.className = "cap-btn";
    btnToggle.type = "button";
    btnToggle.title = "悬停或点击切换 AI（绿点=LRU 缓存中秒切）";
    btnToggle.textContent = "AI 切换 ▾";

    const sep = document.createElement("span");
    sep.className = "cap-sep";

    const btnMin = document.createElement("button");
    btnMin.className = "cap-btn";
    btnMin.type = "button";
    btnMin.title = "收起到后台（保留登录态不重载，主屏恢复全屏，快捷键 Alt+W）";
    btnMin.textContent = "»";

    capsule.appendChild(btnToggle);
    capsule.appendChild(sep);
    capsule.appendChild(btnMin);

    const panel = document.createElement("div");
    panel.className = "panel";

    const rowCn = document.createElement("div");
    rowCn.className = "row";
    rowCn.innerHTML = `<span class="badge cn">中国</span>`;

    const rowUs = document.createElement("div");
    rowUs.className = "row";
    rowUs.innerHTML = `<span class="badge us">美国</span>`;

    const btnMap = new Map();
    for (const provider of AI_PROVIDERS) {
      const btn = document.createElement("button");
      btn.className = "ai-btn";
      btn.type = "button";
      btn.dataset.id = provider.id;
      btn.innerHTML = `<span class="dot"></span><span>${provider.name}</span>`;
      btn.addEventListener("click", () => {
        pinnedOpen = false;
        wrap.classList.remove("open");
        chrome.runtime.sendMessage({ type: "SWITCH_AI_TAB", providerId: provider.id }).catch(() => {});
      });
      btnMap.set(provider.id, btn);
      if (provider.group === "us") {
        rowUs.appendChild(btn);
      } else {
        rowCn.appendChild(btn);
      }
    }

    const hint = document.createElement("div");
    hint.className = "hint";
    hint.innerHTML = `<span>● 绿点 = LRU 缓存(最多2个)</span><span>Alt+W 收起</span>`;

    panel.appendChild(rowCn);
    panel.appendChild(rowUs);
    panel.appendChild(hint);

    wrap.appendChild(capsule);
    wrap.appendChild(panel);
    shadow.appendChild(style);
    shadow.appendChild(wrap);

    function renderState() {
      for (const [id, btn] of btnMap.entries()) {
        btn.classList.toggle("cached", currentLru.includes(id));
        btn.classList.toggle("active", id === currentActiveId);
      }
    }
    renderState();

    btnToggle.addEventListener("click", () => {
      pinnedOpen = !pinnedOpen;
      wrap.classList.toggle("open", pinnedOpen);
    });

    btnMin.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "MINIMIZE_POPUP_WINDOW" }).catch(() => {});
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message && message.type === "LRU_UPDATED") {
        if (Array.isArray(message.lru)) currentLru = message.lru;
        if (message.activeId) currentActiveId = message.activeId;
        renderState();
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        chrome.runtime.sendMessage({ type: "MINIMIZE_POPUP_WINDOW" }).catch(() => {});
      }
    });
  }

  chrome.runtime.sendMessage({ type: "GET_WINDOW_ROLE" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      mountMainEdgeHandle();
      return;
    }
    if (res.role === "ai_window") {
      mountAiWindowCapsule(res.lru, res.activeId);
    } else {
      mountMainEdgeHandle();
    }
  });
})();
