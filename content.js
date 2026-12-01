// ===== 使用者設定常數（修改後請於 chrome://extensions 重新整理擴充功能）=====
const NOTE_COLOR = "#f9e2af";        // 外框與左側圓點顏色（琥珀色）
const NOTE_BG_COLOR = "#fdf8e8";     // 淡琥珀底色
const NOTE_TEXT_COLOR = "#5c430d";   // 深琥珀文字顏色（確保在淡琥珀底色上清楚可讀）
const NOTE_POSITION = "top";         // "top"（頁面頂端）或 "bottom"（頁面底端）
const DEFAULT_PINNED = false;        // 新便簽預設是否釘選（false：收起時整個隱藏）
// =========================================================================

(() => {
  if (globalThis.__backToDoMounted) return;
  globalThis.__backToDoMounted = true;

  const SAFE_COLOR = /^#[0-9a-f]{6}$/i.test(NOTE_COLOR) ? NOTE_COLOR : "#f9e2af";
  const HOST_ID = "back-to-do-extension-host";

  const PIN_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 2.5h5"/><path d="M6.5 2.5v4.2L4 9.5h8L9.5 6.7V2.5z" fill="currentColor"/><path d="M8 9.5V14"/></svg>';
  const PIN_OFF_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(45 8 8)"><path d="M5.5 2.5h5"/><path d="M6.5 2.5v4.2L4 9.5h8L9.5 6.7V2.5"/><path d="M8 9.5V14"/></g></svg>';
  const CLOSE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

  const existingHost = document.getElementById(HOST_ID);
  if (existingHost) existingHost.remove();

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "display: none !important;";

  const shadow = host.attachShadow({ mode: "open" });

  const styleEl = document.createElement("style");
  styleEl.textContent = `
    .btd-wrapper {
      all: initial;
      display: block;
      box-sizing: border-box;
      width: 100%;
      padding: 4px 8px;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Microsoft JhengHei", sans-serif;
      line-height: 1.45;
      text-align: left;
      color: ${NOTE_TEXT_COLOR};
    }
    .btd-frame {
      box-sizing: border-box;
      width: 100%;
      background: ${NOTE_BG_COLOR};
      border: 1px solid ${SAFE_COLOR};
      border-radius: 9px;
      overflow: hidden;
      color: ${NOTE_TEXT_COLOR};
    }
    .btd-titlebar {
      box-sizing: border-box;
      height: 30px;
      padding: 0 11px;
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      cursor: pointer;
      user-select: none;
    }
    .btd-dot {
      width: 7px;
      height: 7px;
      border-radius: 4px;
      flex: none;
      background: ${SAFE_COLOR};
    }
    .btd-title {
      flex: none;
      font-weight: 600;
      color: ${NOTE_TEXT_COLOR};
    }
    .btd-preview {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      opacity: 0.72;
      color: ${NOTE_TEXT_COLOR};
    }
    .btd-btn {
      appearance: none;
      border: 0;
      background: transparent;
      box-sizing: border-box;
      padding: 3px;
      margin: 0;
      border-radius: 4px;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      color: ${NOTE_TEXT_COLOR};
      opacity: 0.65;
    }
    .btd-btn:hover {
      background: rgba(180, 130, 20, 0.14);
      opacity: 1;
    }
    .btd-btn.is-pinned {
      opacity: 1;
      color: #b57c00;
    }
    .btd-close-btn {
      display: none;
    }
    .btd-frame:hover .btd-close-btn,
    .btd-close-btn:focus-visible {
      display: inline-flex;
    }
    .btd-body {
      box-sizing: border-box;
      width: 100%;
      padding: 8px 12px;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      font-size: 13px;
      line-height: 1.45;
      cursor: text;
    }
    .btd-body[hidden] {
      display: none;
    }
    .btd-content {
      flex: 1;
      min-width: 0;
    }
    .btd-text {
      white-space: pre-wrap;
      word-break: break-word;
      min-height: 20px;
    }
    .btd-placeholder {
      opacity: 0.58;
      min-height: 20px;
    }
    .btd-textarea {
      box-sizing: border-box;
      width: 100%;
      min-height: 20px;
      max-height: 40vh;
      overflow-y: hidden;
      resize: none;
      border: none;
      outline: none;
      background: transparent;
      padding: 0;
      margin: 0;
      font-family: inherit;
      font-size: 13px;
      line-height: 1.45;
      color: ${NOTE_TEXT_COLOR};
      display: block;
    }
    .btd-textarea::placeholder {
      color: ${NOTE_TEXT_COLOR};
      opacity: 0.5;
    }
    .btd-hint {
      flex: none;
      height: 20px;
      display: flex;
      align-items: center;
      font-size: 11px;
      opacity: 0.65;
      white-space: nowrap;
      user-select: none;
    }
  `;

  const wrapperEl = document.createElement("div");
  wrapperEl.className = "btd-wrapper";

  const frameEl = document.createElement("div");
  frameEl.className = "btd-frame";

  const titlebarEl = document.createElement("div");
  titlebarEl.className = "btd-titlebar";

  const dotEl = document.createElement("span");
  dotEl.className = "btd-dot";

  const titleEl = document.createElement("span");
  titleEl.className = "btd-title";
  titleEl.textContent = "Back to do";

  const previewEl = document.createElement("span");
  previewEl.className = "btd-preview";

  const pinBtnEl = document.createElement("button");
  pinBtnEl.type = "button";
  pinBtnEl.className = "btd-btn";

  const closeBtnEl = document.createElement("button");
  closeBtnEl.type = "button";
  closeBtnEl.className = "btd-btn btd-close-btn";
  closeBtnEl.title = "隱藏便簽（文字會保留）";
  closeBtnEl.setAttribute("aria-label", "隱藏便簽");
  closeBtnEl.innerHTML = CLOSE_SVG;

  titlebarEl.append(dotEl, titleEl, previewEl, pinBtnEl, closeBtnEl);

  const bodyEl = document.createElement("div");
  bodyEl.className = "btd-body";

  const contentEl = document.createElement("div");
  contentEl.className = "btd-content";

  const viewTextEl = document.createElement("div");
  viewTextEl.className = "btd-text";

  const textareaEl = document.createElement("textarea");
  textareaEl.className = "btd-textarea";
  textareaEl.rows = 1;
  textareaEl.placeholder = "剛剛在做什麼？下一步是什麼？";

  contentEl.append(viewTextEl, textareaEl);

  const hintEl = document.createElement("div");
  hintEl.className = "btd-hint";

  bodyEl.append(contentEl, hintEl);
  frameEl.append(titlebarEl, bodyEl);
  wrapperEl.append(frameEl);
  shadow.append(styleEl, wrapperEl);

  let currentNote = null;
  let isEditing = false;
  let previousActiveElement = null;

  function mountHost() {
    const root = document.documentElement;
    if (!root) return;
    if (NOTE_POSITION === "bottom") {
      if (host.parentNode !== root || root.lastElementChild !== host) {
        root.appendChild(host);
      }
      return;
    }
    const target = document.body || root.firstChild;
    if (host.parentNode !== root || (target && target !== host && host.nextSibling !== target)) {
      root.insertBefore(host, target);
    }
  }

  function isNoteVisible(note) {
    return Boolean(note && !note.hidden && (note.open || note.pin));
  }

  function setHostVisible(visible) {
    if (visible) {
      mountHost();
      host.style.cssText = [
        "display: block !important",
        "width: 100% !important",
        "margin: 0 !important",
        "padding: 0 !important",
        "border: 0 !important",
        "box-sizing: border-box !important",
        "position: relative !important",
        "z-index: 2147483647 !important",
        "background: transparent !important",
      ].join("; ");
    } else {
      host.style.cssText = "display: none !important;";
    }
  }

  function autoSizeTextarea() {
    textareaEl.style.height = "auto";
    const maxPx = Math.max(120, Math.floor(window.innerHeight * 0.4));
    const scrollH = Math.max(textareaEl.scrollHeight, 20);
    if (scrollH > maxPx) {
      textareaEl.style.height = `${maxPx}px`;
      textareaEl.style.overflowY = "auto";
    } else {
      textareaEl.style.height = `${scrollH}px`;
      textareaEl.style.overflowY = "hidden";
    }
  }

  function capturePreviousFocus() {
    const active = document.activeElement;
    if (active && active !== host && !host.contains(active)) {
      previousActiveElement = active;
    }
  }

  function restorePageFocus() {
    textareaEl.blur();
    if (
      previousActiveElement &&
      previousActiveElement.isConnected &&
      typeof previousActiveElement.focus === "function"
    ) {
      try {
        previousActiveElement.focus({ preventScroll: true });
      } catch {
        // Ignore focus errors on non-focusable elements.
      }
    } else if (document.activeElement === host) {
      try {
        host.blur();
      } catch {
        // Ignore blur errors.
      }
    }
    previousActiveElement = null;
  }

  function render() {
    if (!isNoteVisible(currentNote)) {
      setHostVisible(false);
      return;
    }

    setHostVisible(true);

    const open = currentNote.open !== false;
    const pinned = currentNote.pin === true;

    pinBtnEl.classList.toggle("is-pinned", pinned);
    pinBtnEl.innerHTML = pinned ? PIN_SVG : PIN_OFF_SVG;
    pinBtnEl.title = pinned
      ? "已釘選：收起時留下這一列"
      : "未釘選：收起時整個隱藏";
    pinBtnEl.setAttribute("aria-label", pinBtnEl.title);

    if (!open) {
      const firstLine = (currentNote.text || "").split("\n")[0];
      previewEl.textContent = firstLine;
      bodyEl.hidden = true;
      return;
    }

    previewEl.textContent = "";
    bodyEl.hidden = false;

    if (isEditing) {
      viewTextEl.style.display = "none";
      textareaEl.style.display = "block";
      hintEl.textContent = "Enter 保留 · Shift+Enter 換行 · Esc 取消";
      requestAnimationFrame(() => autoSizeTextarea());
    } else {
      textareaEl.style.display = "none";
      viewTextEl.style.display = "block";
      if (currentNote.text) {
        viewTextEl.className = "btd-text";
        viewTextEl.textContent = currentNote.text;
      } else {
        viewTextEl.className = "btd-placeholder";
        viewTextEl.textContent = "點一下開始寫";
      }
      hintEl.textContent = "Ctrl+Shift+S";
    }
  }

  function enterEditMode() {
    if (!currentNote || currentNote.open === false || currentNote.hidden) return;
    capturePreviousFocus();
    isEditing = true;
    textareaEl.value = currentNote.text || "";
    render();
    requestAnimationFrame(() => {
      if (!isEditing) return;
      textareaEl.focus();
      const len = textareaEl.value.length;
      textareaEl.setSelectionRange(len, len);
      autoSizeTextarea();
    });
  }

  function applyNoteState(note, autoEdit = false) {
    const prevNote = currentNote;
    currentNote = note ?? null;

    if (!isNoteVisible(currentNote)) {
      if (isEditing) {
        isEditing = false;
        restorePageFocus();
      }
      render();
      return;
    }

    if (currentNote.open === false) {
      if (isEditing) {
        isEditing = false;
        restorePageFocus();
      }
      render();
      return;
    }

    if (autoEdit) {
      enterEditMode();
      return;
    }

    // Preserve active editing session when only pin metadata changed.
    const sameEditableNote =
      isEditing &&
      prevNote &&
      prevNote.id === currentNote.id &&
      prevNote.text === currentNote.text;

    if (!sameEditableNote) {
      isEditing = false;
    }
    render();
  }

  async function sendAction(payload) {
    try {
      const response = await chrome.runtime.sendMessage(payload);
      if (response?.ok) {
        applyNoteState(response.note ?? null, Boolean(response.autoEdit));
      }
    } catch {
      // Ignore if extension context invalidated after reload.
    }
  }

  async function submitEdit() {
    if (!isEditing) return;
    const value = textareaEl.value;
    isEditing = false;
    restorePageFocus();
    await sendAction({
      type: "SAVE_TEXT",
      url: location.href,
      text: value,
      defaultPinned: DEFAULT_PINNED,
    });
  }

  async function cancelEdit() {
    if (!isEditing) return;
    isEditing = false;
    restorePageFocus();
    await sendAction({
      type: "CANCEL_NEW_OR_EMPTY",
      url: location.href,
    });
  }

  function handleTextareaKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      void submitEdit();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void cancelEdit();
    }
  }

  // Prevent textarea blur race when clicking titlebar controls.
  titlebarEl.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });

  pinBtnEl.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  closeBtnEl.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  titlebarEl.addEventListener("click", () => {
    if (!currentNote) return;
    const nextOpen = currentNote.open === false;
    const draftText = isEditing ? textareaEl.value : null;
    if (!nextOpen && isEditing) {
      isEditing = false;
      restorePageFocus();
    }
    void sendAction({
      type: "TOGGLE_COLLAPSE",
      url: location.href,
      open: nextOpen,
      draftText,
    });
  });

  pinBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!currentNote) return;
    void sendAction({
      type: "SET_PIN",
      url: location.href,
      pin: !currentNote.pin,
    });
  });

  closeBtnEl.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!currentNote) return;
    const draftText = isEditing ? textareaEl.value : null;
    if (isEditing) {
      isEditing = false;
      restorePageFocus();
    }
    void sendAction({
      type: "HIDE_NOTE",
      url: location.href,
      draftText,
    });
  });

  bodyEl.addEventListener("click", () => {
    if (!isEditing && currentNote && currentNote.open !== false) {
      enterEditMode();
    }
  });

  textareaEl.addEventListener("input", () => {
    autoSizeTextarea();
  });

  textareaEl.addEventListener("blur", () => {
    if (!isEditing) return;
    const value = textareaEl.value;
    if (value.trim().length > 0) {
      isEditing = false;
      previousActiveElement = null;
      void sendAction({
        type: "SAVE_TEXT",
        url: location.href,
        text: value,
        defaultPinned: DEFAULT_PINNED,
      });
    }
    // Keep focusability / stay in edit mode when empty.
  });

  // Keyboard isolation:
  // 1) Window capture phase intercepts keystrokes from our Shadow DOM before document capture/bubble
  //    listeners on SPAs (e.g. Gmail, Asana, GitHub) can fire host-page shortcuts.
  // 2) Shadow frame bubble phase adds belt-and-suspenders isolation.
  function isEventFromNote(e) {
    if (!host.isConnected) return false;
    if (e.target === host) return true;
    if (typeof e.composedPath === "function" && e.composedPath().includes(host)) {
      return true;
    }
    return document.activeElement === host && shadow.activeElement != null;
  }

  function handleWindowKeyCapture(e) {
    if (!isEventFromNote(e)) return;
    if (e.type === "keydown" && isEditing && shadow.activeElement === textareaEl) {
      handleTextareaKeyDown(e);
    }
    e.stopPropagation();
  }

  window.addEventListener("keydown", handleWindowKeyCapture, true);
  window.addEventListener("keypress", handleWindowKeyCapture, true);
  window.addEventListener("keyup", handleWindowKeyCapture, true);

  for (const evtName of ["keydown", "keypress", "keyup"]) {
    frameEl.addEventListener(evtName, (e) => {
      e.stopPropagation();
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SYNC_NOTE") {
      applyNoteState(message.note ?? null, Boolean(message.autoEdit));
      sendResponse({ ok: true });
      return;
    }
    if (message?.type === "GET_DRAFT") {
      sendResponse({
        ok: true,
        editing: isEditing,
        draft: isEditing ? textareaEl.value : null,
        defaultPinned: DEFAULT_PINNED,
      });
    }
  });

  mountHost();
  void sendAction({
    type: "CONTENT_READY",
    url: location.href,
    defaultPinned: DEFAULT_PINNED,
  });
})();
