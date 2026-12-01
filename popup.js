const COMMAND_META = {
  "toggle-note": {
    label: "開啟／收起便簽",
    suggested: "Ctrl+Shift+S",
    order: 1,
  },
  "clear-note": {
    label: "清空並關閉便簽",
    suggested: "Ctrl+Shift+H",
    order: 2,
  },
};

function renderCommands(commands) {
  const listEl = document.getElementById("command-list");
  const bannerEl = document.getElementById("status-banner");
  if (!listEl || !bannerEl) return;

  const relevant = (commands || [])
    .filter((cmd) => cmd.name in COMMAND_META)
    .sort((a, b) => COMMAND_META[a.name].order - COMMAND_META[b.name].order);

  listEl.textContent = "";

  let missingCount = 0;

  for (const cmd of relevant) {
    const meta = COMMAND_META[cmd.name];
    const shortcut = (cmd.shortcut || "").trim();
    const isBound = shortcut.length > 0;
    if (!isBound) missingCount += 1;

    const row = document.createElement("div");
    row.className = "row";

    const info = document.createElement("div");
    info.className = "row-info";

    const label = document.createElement("div");
    label.className = "row-label";
    label.textContent = meta.label;

    const sub = document.createElement("div");
    sub.className = "row-sub";
    sub.textContent = isBound
      ? `建議值：${meta.suggested}`
      : `未綁定（建議設為 ${meta.suggested}）`;

    info.append(label, sub);

    const kbd = document.createElement("span");
    kbd.className = isBound ? "kbd" : "kbd missing";
    kbd.textContent = isBound ? shortcut : "未設定";

    row.append(info, kbd);
    listEl.append(row);
  }

  if (relevant.length === 0) {
    bannerEl.className = "status-banner warn";
    bannerEl.textContent = "無法讀取快捷鍵狀態，請點下方按鈕至 Chrome 快捷鍵設定頁檢查。";
  } else if (missingCount > 0) {
    bannerEl.className = "status-banner warn";
    bannerEl.textContent = `有 ${missingCount} 組快捷鍵未綁定（可能被其他擴充功能佔用），請點下方按鈕前往設定。`;
  } else {
    bannerEl.className = "status-banner ok";
    bannerEl.textContent = "兩組快捷鍵皆已綁定生效。";
  }
}

async function init() {
  const openBtn = document.getElementById("open-shortcuts-btn");
  if (openBtn) {
    openBtn.addEventListener("click", async () => {
      await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
      window.close();
    });
  }

  try {
    const commands = await chrome.commands.getAll();
    renderCommands(commands);
  } catch {
    renderCommands([]);
  }
}

void init();
