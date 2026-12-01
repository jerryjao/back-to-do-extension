// MV3 Service Worker for "Back to do".
// Sole writer to chrome.storage.local; holds zero persistent business state in memory.

import {
  createEmptyState,
  sanitizeState,
  isSupportedUrl,
  releaseAllTabsOnStartup,
  claimForTab,
  onTabUpdatedUrl,
  onTabRemoved,
  toggleNote,
  collapseOrExpandNote,
  saveNoteText,
  cancelEditNote,
  setNotePin,
  hideNote,
  clearNote,
} from "./logic.js";

const STORAGE_KEY = "backToDoState";
const SESSION_BOOT_KEY = "booted";

// In-flight promise chain solely to serialize read-modify-write storage transactions.
let txQueue = Promise.resolve();

function enqueue(task) {
  const previous = txQueue;
  const next = (async () => {
    try {
      await previous;
    } catch {
      // Previous transaction failed; continue processing subsequent transactions.
    }
    return await task();
  })();
  txQueue = next;
  return next;
}

async function readState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return sanitizeState(stored?.[STORAGE_KEY] ?? createEmptyState());
}

async function writeState(state) {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

async function ensureSessionBooted(state, now) {
  if (!chrome.storage?.session) {
    return { state, didBoot: false };
  }
  const sessionData = await chrome.storage.session.get({
    [SESSION_BOOT_KEY]: false,
  });
  if (sessionData[SESSION_BOOT_KEY]) {
    return { state, didBoot: false };
  }
  const released = releaseAllTabsOnStartup(state, now);
  await writeState(released.state);
  await chrome.storage.session.set({ [SESSION_BOOT_KEY]: true });
  return { state: released.state, didBoot: true };
}

async function sendToTab(tabId, message, allowInject = false) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    if (!allowInject || !chrome.scripting?.executeScript) {
      return null;
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["content.js"],
      });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch {
      // Page does not allow script injection (e.g., chrome:// or Web Store).
      return null;
    }
  }
}

async function requestTabDraft(tabId) {
  let timerId = null;
  try {
    const responsePromise = Promise.resolve(
      chrome.tabs.sendMessage(tabId, { type: "GET_DRAFT" })
    ).catch(() => null);
    const timeoutPromise = new Promise((resolve) => {
      timerId = setTimeout(() => resolve(null), 300);
    });
    return await Promise.race([responsePromise, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

async function reconcileOpenTabs() {
  await enqueue(async () => {
    const now = Date.now();
    let state = await readState();
    ({ state } = await ensureSessionBooted(state, now));

    const tabs = await chrome.tabs.query({});
    let changed = false;
    const toSync = [];

    for (const tab of tabs) {
      if (!tab?.id || !isSupportedUrl(tab.url)) continue;
      const res = claimForTab(state, tab.id, tab.url, now);
      if (res.claimed) {
        state = res.state;
        changed = true;
      }
      if (res.note) {
        toSync.push({ tabId: tab.id, note: res.note });
      }
    }

    if (changed) {
      await writeState(state);
    }

    for (const item of toSync) {
      await sendToTab(item.tabId, {
        type: "SYNC_NOTE",
        note: item.note,
        autoEdit: false,
      });
    }
  });
}

async function handleCommand(command, commandTab) {
  let tab = commandTab;
  if (!tab?.id) {
    [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
  }
  if (!tab?.id || !isSupportedUrl(tab.url)) return;

  if (command === "toggle-note") {
    await enqueue(async () => {
      let currentTab = tab;
      if (typeof chrome.tabs?.get === "function") {
        try {
          currentTab = await chrome.tabs.get(tab.id);
        } catch {
          return;
        }
      }
      if (!currentTab?.id || !isSupportedUrl(currentTab.url)) return;

      const draftInfo = await requestTabDraft(currentTab.id);

      if (typeof chrome.tabs?.get === "function") {
        try {
          currentTab = await chrome.tabs.get(currentTab.id);
        } catch {
          return;
        }
      }
      if (!currentTab?.id || !isSupportedUrl(currentTab.url)) return;

      const now = Date.now();
      let state = await readState();
      ({ state } = await ensureSessionBooted(state, now));
      const before = JSON.stringify(state);

      const defaultPin = Boolean(draftInfo?.defaultPinned);
      const draftText = draftInfo?.editing ? draftInfo.draft : null;
      const res = toggleNote(
        state,
        currentTab.id,
        currentTab.url,
        defaultPin,
        now,
        draftText
      );

      if (JSON.stringify(res.state) !== before) {
        await writeState(res.state);
      }
      if (!res.ignored) {
        await sendToTab(
          currentTab.id,
          {
            type: "SYNC_NOTE",
            note: res.note,
            autoEdit: res.autoEdit,
          },
          true
        );
      }
    });
    return;
  }

  if (command === "clear-note") {
    await enqueue(async () => {
      const now = Date.now();
      let state = await readState();
      ({ state } = await ensureSessionBooted(state, now));

      const res = clearNote(state, tab.id, now);
      await writeState(res.state);
      await sendToTab(
        tab.id,
        {
          type: "SYNC_NOTE",
          note: null,
          autoEdit: false,
        },
        true
      );
    });
  }
}

async function handleTabUpdated(tabId, changeInfo, tab) {
  if (!changeInfo?.url && changeInfo?.status !== "complete") return;
  const url = changeInfo.url || tab?.url;
  if (!url) return;
  const shouldClaim = changeInfo.status === "complete";

  await enqueue(async () => {
    const now = Date.now();
    let state = await readState();
    ({ state } = await ensureSessionBooted(state, now));

    if (!isSupportedUrl(url) && !state.byTab[String(tabId)]) {
      return;
    }

    const before = JSON.stringify(state);
    const res = onTabUpdatedUrl(state, tabId, url, now, { claim: shouldClaim });
    if (JSON.stringify(res.state) !== before) {
      await writeState(res.state);
    }

    if (res.note && isSupportedUrl(url)) {
      await sendToTab(tabId, {
        type: "SYNC_NOTE",
        note: res.note,
        autoEdit: false,
      });
    }
  });
}

async function handleTabRemoved(tabId) {
  await enqueue(async () => {
    const now = Date.now();
    let state = await readState();
    ({ state } = await ensureSessionBooted(state, now));

    const before = JSON.stringify(state);
    const res = onTabRemoved(state, tabId, now);
    if (JSON.stringify(res.state) !== before) {
      await writeState(res.state);
    }
  });
}

async function handleRuntimeMessage(message, sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) {
    return { ok: false, error: "Missing sender tab" };
  }
  const tabUrl = sender.tab.url || message?.url || "";

  return await enqueue(async () => {
    const now = Date.now();
    let state = await readState();
    ({ state } = await ensureSessionBooted(state, now));
    const before = JSON.stringify(state);

    let result = { note: state.byTab[String(tabId)] ?? null, autoEdit: false };

    switch (message?.type) {
      case "CONTENT_READY": {
        if (!isSupportedUrl(tabUrl)) {
          return { ok: true, note: null, autoEdit: false };
        }
        result = claimForTab(state, tabId, tabUrl, now);
        break;
      }
      case "SAVE_TEXT": {
        result = saveNoteText(
          state,
          tabId,
          tabUrl,
          message.text,
          Boolean(message.defaultPinned),
          now
        );
        break;
      }
      case "CANCEL_NEW_OR_EMPTY": {
        result = cancelEditNote(state, tabId, now);
        break;
      }
      case "SET_PIN": {
        result = setNotePin(state, tabId, Boolean(message.pin), now);
        break;
      }
      case "TOGGLE_COLLAPSE": {
        result = collapseOrExpandNote(
          state,
          tabId,
          Boolean(message.open),
          message.draftText ?? null,
          now
        );
        break;
      }
      case "HIDE_NOTE": {
        result = hideNote(state, tabId, message.draftText ?? null, now);
        break;
      }
      case "CLEAR_NOTE": {
        result = clearNote(state, tabId, now);
        break;
      }
      default:
        return { ok: false, error: `Unknown message type: ${message?.type}` };
    }

    if (JSON.stringify(result.state) !== before) {
      await writeState(result.state);
    }

    return {
      ok: true,
      note: result.note ?? null,
      autoEdit: Boolean(result.autoEdit),
    };
  });
}

async function runSafe(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`Back to do ${label} error:`, err);
  }
}

// Top-level synchronous MV3 event listener registrations
chrome.runtime.onStartup.addListener(() => {
  void runSafe("onStartup", reconcileOpenTabs);
});

chrome.runtime.onInstalled.addListener(() => {
  void runSafe("onInstalled", reconcileOpenTabs);
});

chrome.commands.onCommand.addListener((command, tab) => {
  void runSafe("command", () => handleCommand(command, tab));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void runSafe("tabs.onUpdated", () => handleTabUpdated(tabId, changeInfo, tab));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void runSafe("tabs.onRemoved", () => handleTabRemoved(tabId));
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      const response = await handleRuntimeMessage(message, sender);
      sendResponse(response);
    } catch (err) {
      console.error("Back to do runtime.onMessage error:", err);
      sendResponse({ ok: false, error: err?.message ?? "Unknown error" });
    }
  })();
  return true;
});
