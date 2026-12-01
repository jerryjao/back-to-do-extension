import test from "node:test";
import assert from "node:assert/strict";

import {
  EXPIRY_MS,
  createEmptyState,
  sanitizeState,
  isSupportedUrl,
  normalizeUrl,
  isNoteVisible,
  pruneExpired,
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

test("URL support and normalization reject chrome://, extension, about:, edge://, and Chrome Web Store", () => {
  assert.equal(isSupportedUrl("https://mail.google.com/mail/u/0/#inbox"), true);
  assert.equal(isSupportedUrl("http://localhost:3000/tasks?id=1"), true);

  assert.equal(isSupportedUrl("chrome://newtab"), false);
  assert.equal(isSupportedUrl("chrome://extensions/"), false);
  assert.equal(isSupportedUrl("chrome-extension://abcdef/popup.html"), false);
  assert.equal(isSupportedUrl("about:blank"), false);
  assert.equal(isSupportedUrl("edge://settings"), false);
  assert.equal(isSupportedUrl("https://chromewebstore.google.com/detail/xyz"), false);
  assert.equal(isSupportedUrl("https://CHROMEWEBSTORE.GOOGLE.COM/detail/xyz"), false);
  assert.equal(isSupportedUrl("https://chrome.google.com/webstore/category/extensions"), false);
  assert.equal(isSupportedUrl("https://chrome.google.com/WEBSTORE/detail/abc"), false);
  assert.equal(isSupportedUrl("https://chrome.google.com/WebStore"), false);
  assert.equal(isSupportedUrl("https://chrome.google.com/webstore"), false);
  assert.equal(isSupportedUrl(""), false);
  assert.equal(isSupportedUrl(null), false);

  assert.equal(
    normalizeUrl("HTTPS://Example.COM/path?a=1#"),
    "https://example.com/path?a=1"
  );
  assert.equal(
    normalizeUrl("https://mail.google.com/mail/u/0/#inbox"),
    "https://mail.google.com/mail/u/0/#inbox"
  );
});

test("toggleNote creates new note in autoEdit mode, respects defaultPin, and ignores unsupported URLs", () => {
  const s0 = createEmptyState();
  const unsupported = toggleNote(s0, 1, "chrome://newtab", false, 1000);
  assert.equal(unsupported.ignored, true);
  assert.equal(unsupported.note, null);
  assert.deepEqual(unsupported.state.byTab, {});

  const created = toggleNote(s0, 1, "https://example.com/work", false, 1000);
  assert.equal(created.ignored, false);
  assert.equal(created.autoEdit, true);
  assert.equal(created.note.text, "");
  assert.equal(created.note.open, true);
  assert.equal(created.note.pin, false);
  assert.equal(created.note.hidden, false);
  assert.equal(isNoteVisible(created.note), true);
  // Pure function: original state unchanged
  assert.deepEqual(s0.byTab, {});
});

test("saveNoteText trims whitespace, preserves multiline text, and deletes when saved empty", () => {
  const s0 = createEmptyState();
  const opened = toggleNote(s0, 1, "https://example.com/a", false, 1000);

  const saved = saveNoteText(
    opened.state,
    1,
    "https://example.com/a",
    "  第一行：修 bug\n第二行：跑測試  \n",
    false,
    1100
  );
  assert.equal(saved.deleted, false);
  assert.equal(saved.note.text, "第一行：修 bug\n第二行：跑測試");
  assert.equal(saved.note.open, true);

  const clearedByEmptySave = saveNoteText(
    saved.state,
    1,
    "https://example.com/a",
    "   \n\t  ",
    false,
    1200
  );
  assert.equal(clearedByEmptySave.deleted, true);
  assert.equal(clearedByEmptySave.note, null);
  assert.equal(clearedByEmptySave.state.byTab["1"], undefined);
});

test("cancelEditNote deletes unsaved empty note and preserves previously saved note", () => {
  const s0 = createEmptyState();
  const openedEmpty = toggleNote(s0, 1, "https://example.com/a", false, 1000);
  const cancelledEmpty = cancelEditNote(openedEmpty.state, 1, 1050);
  assert.equal(cancelledEmpty.note, null);
  assert.equal(cancelledEmpty.state.byTab["1"], undefined);

  const saved = saveNoteText(s0, 1, "https://example.com/a", "原本的待辦", false, 1100);
  const cancelledExisting = cancelEditNote(saved.state, 1, 1200);
  assert.equal(cancelledExisting.note.text, "原本的待辦");
});

test("pin vs unpinned collapse, hideNote keeps text, and toggleNote restores in view mode", () => {
  const s0 = createEmptyState();
  const saved = saveNoteText(s0, 1, "https://example.com/a", "第一行標題\n第二行細節", false, 1000);

  // Unpinned collapse hides entire bar while keeping text
  const collapsedUnpinned = toggleNote(saved.state, 1, "https://example.com/a", false, 1100);
  assert.equal(collapsedUnpinned.note.open, false);
  assert.equal(collapsedUnpinned.note.pin, false);
  assert.equal(collapsedUnpinned.note.text, "第一行標題\n第二行細節");
  assert.equal(isNoteVisible(collapsedUnpinned.note), false);

  // Ctrl+Shift+S re-opens hidden/collapsed note in view mode (autoEdit: false)
  const reopened = toggleNote(collapsedUnpinned.state, 1, "https://example.com/a", false, 1200);
  assert.equal(reopened.note.open, true);
  assert.equal(reopened.autoEdit, false);
  assert.equal(isNoteVisible(reopened.note), true);

  // Pinning keeps 1-line titlebar visible when collapsed
  const pinned = setNotePin(reopened.state, 1, true, 1300);
  assert.equal(pinned.note.pin, true);
  const collapsedPinned = collapseOrExpandNote(pinned.state, 1, false, null, 1400);
  assert.equal(collapsedPinned.note.open, false);
  assert.equal(collapsedPinned.note.pin, true);
  assert.equal(isNoteVisible(collapsedPinned.note), true);

  // Hover close (×) hides note completely even if pinned, preserving text (and saving draft)
  const hidden = hideNote(collapsedPinned.state, 1, "更新後第一行\n更新後第二行", 1500);
  assert.equal(hidden.note.hidden, true);
  assert.equal(hidden.note.text, "更新後第一行\n更新後第二行");
  assert.equal(isNoteVisible(hidden.note), false);

  // Ctrl+Shift+S restores hidden note in view mode
  const restored = toggleNote(hidden.state, 1, "https://example.com/a", false, 1600);
  assert.equal(restored.note.hidden, false);
  assert.equal(restored.note.open, true);
  assert.equal(restored.autoEdit, false);
  assert.equal(isNoteVisible(restored.note), true);
});

test("collapsing an empty unsaved note deletes it, and collapsing with draft saves draft", () => {
  const s0 = createEmptyState();
  const opened = toggleNote(s0, 1, "https://example.com/a", false, 1000);
  const collapsedEmpty = toggleNote(opened.state, 1, "https://example.com/a", false, 1100, "   ");
  assert.equal(collapsedEmpty.note, null);
  assert.equal(collapsedEmpty.state.byTab["1"], undefined);

  const opened2 = toggleNote(s0, 2, "https://example.com/b", false, 1000);
  const collapsedWithDraft = toggleNote(
    opened2.state,
    2,
    "https://example.com/b",
    false,
    1100,
    "草稿內容"
  );
  assert.equal(collapsedWithDraft.note.text, "草稿內容");
  assert.equal(collapsedWithDraft.note.open, false);
});

test("clearNote immediately deletes note regardless of pin or text", () => {
  let state = saveNoteText(createEmptyState(), 7, "https://docs.google.com/document/d/1/edit", "寫到一半", true, 1000).state;
  const cleared = clearNote(state, 7, 1100);
  assert.equal(cleared.note, null);
  assert.equal(cleared.state.byTab["7"], undefined);
});

test("onTabUpdatedUrl keeps note bound to tab, updates URL, and never overwrites with unclaimed notes", () => {
  let state = createEmptyState();
  // Create an unclaimed note on URL B
  state = saveNoteText(state, 99, "https://example.com/page-b", "舊分頁 B 的便簽", false, 1000).state;
  state = onTabRemoved(state, 99, 1100).state;
  assert.equal(state.unclaimed.length, 1);

  // Tab 5 has its own note on URL A and navigates to URL B
  state = saveNoteText(state, 5, "https://example.com/page-a", "分頁 5 自己的便簽", false, 1200).state;
  const navigated = onTabUpdatedUrl(state, 5, "https://example.com/page-b", 1300);

  assert.equal(navigated.claimed, false);
  assert.equal(navigated.note.text, "分頁 5 自己的便簽");
  assert.equal(navigated.note.url, "https://example.com/page-b");
  assert.equal(navigated.state.unclaimed.length, 1);
  assert.equal(navigated.state.unclaimed[0].text, "舊分頁 B 的便簽");

  // Unsupported URL navigation on existing tab preserves last valid URL; on empty tab does nothing
  const navUnsupported = onTabUpdatedUrl(navigated.state, 5, "chrome://settings", 1400);
  assert.equal(navUnsupported.state.byTab["5"].url, "https://example.com/page-b");

  const emptyNavUnsupported = onTabUpdatedUrl(navUnsupported.state, 88, "chrome://newtab", 1500);
  assert.equal(emptyNavUnsupported.note, null);
  assert.equal(emptyNavUnsupported.state.byTab["88"], undefined);
});

test("onTabRemoved moves non-empty notes to unclaimed and drops empty notes", () => {
  let state = createEmptyState();
  state = toggleNote(state, 1, "https://example.com/empty", false, 1000).state;
  state = saveNoteText(state, 2, "https://example.com/keep", "記得回信", false, 1000).state;

  const r1 = onTabRemoved(state, 1, 1100);
  assert.equal(r1.movedToUnclaimed, false);
  assert.equal(r1.state.unclaimed.length, 0);

  const r2 = onTabRemoved(r1.state, 2, 1200);
  assert.equal(r2.movedToUnclaimed, true);
  assert.equal(r2.state.byTab["2"], undefined);
  assert.equal(r2.state.unclaimed.length, 1);
  assert.equal(r2.state.unclaimed[0].text, "記得回信");
  assert.equal(r2.state.unclaimed[0].unclaimedAt, 1200);
});

test("30-day TTL retains notes before EXPIRY_MS and purges at/after EXPIRY_MS", () => {
  assert.equal(EXPIRY_MS, 30 * 24 * 60 * 60 * 1000);

  const t0 = 1_700_000_000_000;
  let state = saveNoteText(createEmptyState(), 1, "https://example.com/a", "待認領 A", false, t0).state;
  state = onTabRemoved(state, 1, t0).state;

  // 1 ms before 30 days -> retained
  const beforeExpiry = pruneExpired(state, t0 + EXPIRY_MS - 1);
  assert.equal(beforeExpiry.removedCount, 0);
  assert.equal(beforeExpiry.state.unclaimed.length, 1);

  // Exactly at 30 days -> purged
  const atExpiry = pruneExpired(state, t0 + EXPIRY_MS);
  assert.equal(atExpiry.removedCount, 1);
  assert.equal(atExpiry.state.unclaimed.length, 0);
});

test("releaseAllTabsOnStartup avoids stale tabId collisions and claimForTab awards first-loaded tab (FIFO)", () => {
  const t0 = 10_000;
  let state = createEmptyState();
  // Session 1: tabId 5 had URL A; tabId 6 had empty note; tabId 7 had URL A as well
  state = saveNoteText(state, 5, "https://app.asana.com/0/123/list", "第一張 Asana 便簽", false, t0).state;
  state = toggleNote(state, 6, "https://example.com/blank", false, t0).state;
  state = saveNoteText(state, 7, "https://app.asana.com/0/123/list", "第二張 Asana 便簽", false, t0 + 10).state;

  // Browser restarts -> all non-empty byTab released to unclaimed, empty dropped
  const restarted = releaseAllTabsOnStartup(state, t0 + 1000);
  assert.equal(restarted.releasedCount, 2);
  assert.deepEqual(restarted.state.byTab, {});
  assert.equal(restarted.state.unclaimed.length, 2);

  // New session: tabId 5 is now assigned to a totally different URL B! Must NOT get URL A's note
  const tab5Claim = claimForTab(restarted.state, 5, "https://news.ycombinator.com/", t0 + 2000);
  assert.equal(tab5Claim.claimed, false);
  assert.equal(tab5Claim.note, null);

  // First tab loading URL A claims the first unclaimed note; second tab gets the second; third gets null
  const firstAsana = claimForTab(tab5Claim.state, 20, "https://app.asana.com/0/123/list", t0 + 2100);
  assert.equal(firstAsana.claimed, true);
  assert.equal(firstAsana.note.text, "第一張 Asana 便簽");

  const secondAsana = claimForTab(firstAsana.state, 21, "https://app.asana.com/0/123/list", t0 + 2200);
  assert.equal(secondAsana.claimed, true);
  assert.equal(secondAsana.note.text, "第二張 Asana 便簽");

  const thirdAsana = claimForTab(secondAsana.state, 22, "https://app.asana.com/0/123/list", t0 + 2300);
  assert.equal(thirdAsana.claimed, false);
  assert.equal(thirdAsana.note, null);
});

test("onTabUpdatedUrl with claim:false updates bound tab URL without letting loading tab steal unclaimed notes", () => {
  const urlA = "https://example.com/shared";
  const urlB = "https://example.com/next";
  let state = saveNoteText(createEmptyState(), 10, urlA, "待認領便簽", false, 1000).state;
  state = onTabRemoved(state, 10, 1050).state;
  assert.equal(state.unclaimed.length, 1);

  // Slow tab 30 starts loading (claim: false) -> must NOT steal unclaimed note
  const slowLoading = onTabUpdatedUrl(state, 30, urlA, 1100, { claim: false });
  assert.equal(slowLoading.claimed, false);
  assert.equal(slowLoading.note, null);
  assert.equal(slowLoading.state.byTab["30"], undefined);
  assert.equal(slowLoading.state.unclaimed.length, 1);

  // Fast tab 31 finishes loading first (CONTENT_READY -> claimForTab) -> claims the note
  const fastLoaded = claimForTab(slowLoading.state, 31, urlA, 1200);
  assert.equal(fastLoaded.claimed, true);
  assert.equal(fastLoaded.note.text, "待認領便簽");
  assert.equal(fastLoaded.state.unclaimed.length, 0);

  // Slow tab 30 later finishes (claim: true) -> note already claimed, gets null
  const slowCompleted = onTabUpdatedUrl(fastLoaded.state, 30, urlA, 1300, { claim: true });
  assert.equal(slowCompleted.claimed, false);
  assert.equal(slowCompleted.note, null);

  // Already-bound tab 31 navigating with claim:false still updates its own URL
  const boundNav = onTabUpdatedUrl(slowCompleted.state, 31, urlB, 1400, { claim: false });
  assert.equal(boundNav.claimed, false);
  assert.equal(boundNav.note.text, "待認領便簽");
  assert.equal(boundNav.note.url, urlB);
});

test("sanitizeState and pruneExpired reject NaN and non-finite timestamps", () => {
  const corrupted = {
    byTab: {
      "1": {
        id: "n1",
        url: "https://example.com/",
        text: "保留有效便簽",
        open: true,
        pin: false,
        hidden: false,
        updatedAt: NaN,
      },
    },
    unclaimed: [
      {
        id: "u1",
        url: "https://example.com/a",
        text: "壞掉的時間戳 NaN",
        unclaimedAt: NaN,
      },
      {
        id: "u2",
        url: "https://example.com/b",
        text: "壞掉的時間戳 Infinity",
        unclaimedAt: Infinity,
      },
      {
        id: "u3",
        url: "https://example.com/c",
        text: "壞掉的時間戳 null",
        unclaimedAt: null,
      },
    ],
  };

  const sanitized = sanitizeState(corrupted);
  assert.equal(sanitized.byTab["1"].updatedAt, 0);
  assert.equal(sanitized.unclaimed.length, 0);

  const prunedSmallNow = pruneExpired(corrupted, 10_000);
  assert.equal(prunedSmallNow.state.unclaimed.length, 0);
  assert.equal(prunedSmallNow.removedCount, 3);

  const prunedLargeNow = pruneExpired(corrupted, 1_700_000_000_000);
  assert.equal(prunedLargeNow.state.unclaimed.length, 0);
  assert.equal(prunedLargeNow.removedCount, 3);
});
