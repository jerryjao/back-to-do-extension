// Pure ESM state machine and URL-claiming logic for "Back to do".
// Zero Chrome API dependencies; shared by background.js and test.mjs.

export const EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export function createEmptyState() {
  return {
    byTab: {},
    unclaimed: [],
  };
}

function generateId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function sanitizeState(rawState) {
  const byTab = {};
  if (rawState && typeof rawState.byTab === "object" && rawState.byTab !== null) {
    for (const [tabKey, note] of Object.entries(rawState.byTab)) {
      if (note && typeof note === "object") {
        byTab[String(tabKey)] = {
          id: typeof note.id === "string" && note.id ? note.id : generateId(),
          url: typeof note.url === "string" ? note.url : "",
          text: typeof note.text === "string" ? note.text : "",
          open: note.open !== false,
          pin: Boolean(note.pin),
          hidden: Boolean(note.hidden),
          updatedAt: Number.isFinite(note.updatedAt) ? note.updatedAt : 0,
        };
      }
    }
  }

  const unclaimed = [];
  if (rawState && Array.isArray(rawState.unclaimed)) {
    for (const item of rawState.unclaimed) {
      if (item && typeof item === "object" && Number.isFinite(item.unclaimedAt)) {
        unclaimed.push({
          id: typeof item.id === "string" && item.id ? item.id : generateId(),
          url: typeof item.url === "string" ? item.url : "",
          text: typeof item.text === "string" ? item.text : "",
          open: item.open !== false,
          pin: Boolean(item.pin),
          hidden: Boolean(item.hidden),
          updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
          unclaimedAt: item.unclaimedAt,
        });
      }
    }
  }

  return { byTab, unclaimed };
}

export function isSupportedUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "chromewebstore.google.com") {
    return false;
  }
  const pathname = parsed.pathname.toLowerCase();
  if (
    host === "chrome.google.com" &&
    (pathname === "/webstore" || pathname.startsWith("/webstore/"))
  ) {
    return false;
  }
  return true;
}

export function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    let href = parsed.href;
    if (parsed.hash === "" && href.endsWith("#")) {
      href = href.slice(0, -1);
    }
    return href;
  } catch {
    return url.trim();
  }
}

export function isNoteVisible(note) {
  return Boolean(note && !note.hidden && (note.open || note.pin));
}

export function pruneExpired(state, now = Date.now()) {
  const effectiveNow = Number.isFinite(now) ? now : Date.now();
  const rawUnclaimedCount = Array.isArray(state?.unclaimed)
    ? state.unclaimed.filter((item) => item && typeof item === "object").length
    : 0;
  const clean = sanitizeState(state);
  const kept = [];
  let removedCount = Math.max(0, rawUnclaimedCount - clean.unclaimed.length);

  for (const item of clean.unclaimed) {
    const hasText = typeof item.text === "string" && item.text.trim().length > 0;
    const validUrl = isSupportedUrl(item.url);
    const expired = effectiveNow - item.unclaimedAt >= EXPIRY_MS;
    if (hasText && validUrl && !expired) {
      kept.push({ ...item, url: normalizeUrl(item.url) });
    } else {
      removedCount += 1;
    }
  }

  return {
    state: {
      byTab: clean.byTab,
      unclaimed: kept,
    },
    removedCount,
  };
}

export function releaseAllTabsOnStartup(state, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const nextUnclaimed = [...pruned.unclaimed];
  let releasedCount = 0;

  for (const note of Object.values(pruned.byTab)) {
    const hasText = typeof note.text === "string" && note.text.trim().length > 0;
    if (hasText && isSupportedUrl(note.url)) {
      nextUnclaimed.push({
        id: note.id,
        url: normalizeUrl(note.url),
        text: note.text,
        open: note.open !== false,
        pin: Boolean(note.pin),
        hidden: Boolean(note.hidden),
        updatedAt: note.updatedAt,
        unclaimedAt: now,
      });
      releasedCount += 1;
    }
  }

  return {
    state: {
      byTab: {},
      unclaimed: nextUnclaimed,
    },
    releasedCount,
  };
}

export function claimForTab(state, tabId, url, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!isSupportedUrl(url)) {
    return {
      state: pruned,
      note: existing,
      claimed: false,
    };
  }

  const normUrl = normalizeUrl(url);

  if (existing) {
    if (existing.url !== normUrl) {
      pruned.byTab[key] = { ...existing, url: normUrl };
    }
    return {
      state: pruned,
      note: pruned.byTab[key],
      claimed: false,
    };
  }

  const matchIdx = pruned.unclaimed.findIndex(
    (item) => normalizeUrl(item.url) === normUrl
  );
  if (matchIdx === -1) {
    return {
      state: pruned,
      note: null,
      claimed: false,
    };
  }

  const [matched] = pruned.unclaimed.splice(matchIdx, 1);
  const claimedNote = {
    id: matched.id,
    url: normUrl,
    text: matched.text,
    open: matched.open !== false,
    pin: Boolean(matched.pin),
    hidden: Boolean(matched.hidden),
    updatedAt: matched.updatedAt || now,
  };
  pruned.byTab[key] = claimedNote;

  return {
    state: pruned,
    note: claimedNote,
    claimed: true,
  };
}

export function onTabUpdatedUrl(state, tabId, url, now = Date.now(), options = {}) {
  const { claim = true } = options ?? {};
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!isSupportedUrl(url)) {
    return {
      state: pruned,
      note: existing,
      claimed: false,
    };
  }

  const normUrl = normalizeUrl(url);

  if (existing) {
    pruned.byTab[key] = {
      ...existing,
      url: normUrl,
      updatedAt: existing.url === normUrl ? existing.updatedAt : now,
    };
    return {
      state: pruned,
      note: pruned.byTab[key],
      claimed: false,
    };
  }

  if (claim === false) {
    return {
      state: pruned,
      note: null,
      claimed: false,
    };
  }

  return claimForTab(pruned, tabId, normUrl, now);
}

export function onTabRemoved(state, tabId, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key];

  if (!existing) {
    return {
      state: pruned,
      movedToUnclaimed: false,
    };
  }

  delete pruned.byTab[key];
  const hasText = typeof existing.text === "string" && existing.text.trim().length > 0;

  if (hasText && isSupportedUrl(existing.url)) {
    pruned.unclaimed.push({
      id: existing.id,
      url: normalizeUrl(existing.url),
      text: existing.text,
      open: existing.open !== false,
      pin: Boolean(existing.pin),
      hidden: Boolean(existing.hidden),
      updatedAt: existing.updatedAt,
      unclaimedAt: now,
    });
    return {
      state: pruned,
      movedToUnclaimed: true,
    };
  }

  return {
    state: pruned,
    movedToUnclaimed: false,
  };
}

export function toggleNote(
  state,
  tabId,
  url,
  defaultPin = false,
  now = Date.now(),
  draftText = null
) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!existing) {
    if (!isSupportedUrl(url)) {
      return {
        state: pruned,
        note: null,
        autoEdit: false,
        ignored: true,
      };
    }
    const created = {
      id: generateId(),
      url: normalizeUrl(url),
      text: "",
      open: true,
      pin: Boolean(defaultPin),
      hidden: false,
      updatedAt: now,
    };
    pruned.byTab[key] = created;
    return {
      state: pruned,
      note: created,
      autoEdit: true,
      ignored: false,
    };
  }

  // If currently hidden or collapsed-while-unpinned (invisible), show and expand.
  if (existing.hidden || (!existing.open && !existing.pin)) {
    const updated = {
      ...existing,
      url: isSupportedUrl(url) ? normalizeUrl(url) : existing.url,
      open: true,
      hidden: false,
      updatedAt: now,
    };
    pruned.byTab[key] = updated;
    return {
      state: pruned,
      note: updated,
      autoEdit: !updated.text.trim(),
      ignored: false,
    };
  }

  // If currently collapsed while pinned (1-line bar visible), expand.
  if (!existing.open) {
    const updated = {
      ...existing,
      url: isSupportedUrl(url) ? normalizeUrl(url) : existing.url,
      open: true,
      updatedAt: now,
    };
    pruned.byTab[key] = updated;
    return {
      state: pruned,
      note: updated,
      autoEdit: !updated.text.trim(),
      ignored: false,
    };
  }

  // Currently open & visible -> collapse (saving any non-empty draft, or deleting if empty).
  const draftTrimmed = typeof draftText === "string" ? draftText.trim() : "";
  const finalText = draftTrimmed || existing.text.trim();
  if (!finalText) {
    delete pruned.byTab[key];
    return {
      state: pruned,
      note: null,
      autoEdit: false,
      ignored: false,
    };
  }

  const collapsed = {
    ...existing,
    url: isSupportedUrl(url) ? normalizeUrl(url) : existing.url,
    text: finalText,
    open: false,
    updatedAt: now,
  };
  pruned.byTab[key] = collapsed;
  return {
    state: pruned,
    note: collapsed,
    autoEdit: false,
    ignored: false,
  };
}

export function collapseOrExpandNote(
  state,
  tabId,
  open,
  draftText = null,
  now = Date.now()
) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!existing) {
    return { state: pruned, note: null, autoEdit: false };
  }

  if (open) {
    const updated = {
      ...existing,
      open: true,
      hidden: false,
      updatedAt: now,
    };
    pruned.byTab[key] = updated;
    return {
      state: pruned,
      note: updated,
      autoEdit: !updated.text.trim(),
    };
  }

  const draftTrimmed = typeof draftText === "string" ? draftText.trim() : "";
  const finalText = draftTrimmed || existing.text.trim();
  if (!finalText) {
    delete pruned.byTab[key];
    return { state: pruned, note: null, autoEdit: false };
  }

  const collapsed = {
    ...existing,
    text: finalText,
    open: false,
    updatedAt: now,
  };
  pruned.byTab[key] = collapsed;
  return {
    state: pruned,
    note: collapsed,
    autoEdit: false,
  };
}

export function saveNoteText(
  state,
  tabId,
  url,
  rawText,
  defaultPin = false,
  now = Date.now()
) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;
  const trimmed = typeof rawText === "string" ? rawText.trim() : "";

  if (!trimmed) {
    delete pruned.byTab[key];
    return {
      state: pruned,
      note: null,
      deleted: true,
    };
  }

  if (existing) {
    const updated = {
      ...existing,
      url: isSupportedUrl(url) ? normalizeUrl(url) : existing.url,
      text: trimmed,
      open: true,
      hidden: false,
      updatedAt: now,
    };
    pruned.byTab[key] = updated;
    return {
      state: pruned,
      note: updated,
      deleted: false,
    };
  }

  if (!isSupportedUrl(url)) {
    return {
      state: pruned,
      note: null,
      deleted: false,
    };
  }

  const created = {
    id: generateId(),
    url: normalizeUrl(url),
    text: trimmed,
    open: true,
    pin: Boolean(defaultPin),
    hidden: false,
    updatedAt: now,
  };
  pruned.byTab[key] = created;
  return {
    state: pruned,
    note: created,
    deleted: false,
  };
}

export function cancelEditNote(state, tabId, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!existing) {
    return { state: pruned, note: null };
  }

  if (!existing.text.trim()) {
    delete pruned.byTab[key];
    return { state: pruned, note: null };
  }

  return { state: pruned, note: existing };
}

export function setNotePin(state, tabId, pin, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!existing) {
    return { state: pruned, note: null };
  }

  const nextPin = Boolean(pin);
  if (!existing.open && !nextPin && !existing.text.trim()) {
    delete pruned.byTab[key];
    return { state: pruned, note: null };
  }

  const updated = {
    ...existing,
    pin: nextPin,
    updatedAt: now,
  };
  pruned.byTab[key] = updated;
  return { state: pruned, note: updated };
}

export function hideNote(state, tabId, draftText = null, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  const existing = pruned.byTab[key] ?? null;

  if (!existing) {
    return { state: pruned, note: null };
  }

  const draftTrimmed = typeof draftText === "string" ? draftText.trim() : "";
  const finalText = draftTrimmed || existing.text.trim();

  if (!finalText) {
    delete pruned.byTab[key];
    return { state: pruned, note: null };
  }

  const updated = {
    ...existing,
    text: finalText,
    hidden: true,
    updatedAt: now,
  };
  pruned.byTab[key] = updated;
  return { state: pruned, note: updated };
}

export function clearNote(state, tabId, now = Date.now()) {
  const { state: pruned } = pruneExpired(state, now);
  const key = String(tabId);
  delete pruned.byTab[key];
  return { state: pruned, note: null };
}
