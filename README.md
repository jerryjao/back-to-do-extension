# Back to do (Chrome Extension MV3)

個人日常自用的 Chrome Extension（Manifest V3）。讓你在離開某個分頁前，用快捷鍵於頁面頂端寫下「剛剛在做什麼、下一步是什麼」，回到該分頁（甚至關閉重開分頁或重開 Chrome）時直接在頁面頂端提醒。

## 檔案架構

本專案為純原生 JavaScript（無建置流程、無第三方套件、無圖示檔），共 8 個檔案：

| 檔案 | 說明 |
|------|------|
| `manifest.json` | Manifest V3 設定檔（`storage` / `tabs` / `scripting` 權限、工具列 popup、ES module service worker、排除 `chrome://` 與 Chrome Web Store、`Ctrl+Shift+S` / `Ctrl+Shift+H` 指令） |
| `logic.js` | 純 ESM 狀態機與網址認領邏輯（零 Chrome API 相依），供 `background.js` 與 `test.mjs` 共用 |
| `background.js` | MV3 Service Worker；唯一寫入 `chrome.storage.local` 的位置，記憶體不留業務狀態，並以 async queue 序列化所有狀態交易 |
| `content.js` | 頁面頂端 Shadow DOM UI 與鍵盤事件隔離器，只負責繪製畫面與回報使用者動作 |
| `popup.html` / `popup.js` | 點擊工具列 `B` 圖示的彈出視窗：即時顯示兩組快捷鍵的實際綁定狀態（含衝突未綁定警示）與一鍵開啟 `chrome://extensions/shortcuts` |
| `test.mjs` | 使用 Node 內建 `node:test` 與 `node:assert/strict` 驗證 `logic.js` 狀態轉換與認領規則 |
| `README.md` | 安裝教學、常數設定、已知限制與手動驗證清單 |

## 安裝方式（載入未封裝擴充功能）

1. 開啟 Chrome 並前往 `chrome://extensions`。
2. 開啟右上角的 **開發人員模式（Developer mode）**。
3. 點選左上角 **載入未封裝項目（Load unpacked）**。
4. 選擇資料夾 `C:\dev\Back_Chrome_Extension`。

## 自訂外觀與預設行為（無設定頁）

本擴充功能刻意不做設定頁，所有偏好直接寫在 `content.js` 最上方：

- `NOTE_COLOR`：外框與左側圓點顏色（預設 `"#f9e2af"` 琥珀色）
- `NOTE_BG_COLOR`：淡琥珀底色（預設 `"#fdf8e8"`）
- `NOTE_TEXT_COLOR`：文字顏色（預設 `"#5c430d"`）
- `NOTE_POSITION`：`"top"`（頁面頂端）或 `"bottom"`（頁面底端）
- `DEFAULT_PINNED`：新便簽預設是否釘選（預設 `false`，未釘選時收起會整個隱藏）

修改後請到 `chrome://extensions` 點擊本擴充功能的「重新整理」圖示，並重新載入網頁即可生效。

## 快捷鍵與已知限制

### 1. 快捷鍵設定（`Ctrl+Shift+S` / `Ctrl+Shift+H`）
- `Ctrl+Shift+S`：開啟、收起或展開目前分頁的便簽。
- `Ctrl+Shift+H`：清空並關閉目前分頁的便簽（原規格 `Ctrl+Shift+D` 會與 Chrome 內建「將所有分頁加入書籤」衝突，因此與 Herdr 同步改為兩邊皆無衝突的 `Ctrl+Shift+H`）。

若日後仍想自訂按鍵，可前往 `chrome://extensions/shortcuts` → 找到 **Back to do** 修改。

### 2. 滿版網頁（Gmail、Asana、Google Docs 等）版面說明
便簽採標準文件流頂端整列（位於 `<html>` 最前方，將網頁內容往下推而不覆蓋）。對於使用 `100vh` 或 `position: fixed; top: 0` 固定頂欄的滿版單頁應用（SPA），頂端推擠可能會造成局部版面擠壓或捲軸微調，屬於預期內的結構限制。

### 3. 不支援的頁面
基於瀏覽器安全限制與設計範圍，本擴充功能不會在 `chrome://`（含新分頁）、`chrome-extension://`、`about:`、`edge://` 及 Chrome Web Store 頁面執行或記錄便簽。

## 自動化測試

於 `C:\dev\Back_Chrome_Extension` 執行：

```bash
node test.mjs
```

---

## 手動驗證清單（請於 Chrome 實機測試）

### 基本操作與編輯行為
- [ ] **開**：在一般網頁按下 `Ctrl+Shift+S`，頁面頂端出現琥珀色 `#f9e2af` 便簽條（把網頁往下推，不蓋住網頁），並自動對焦於輸入框（提示字：`剛剛在做什麼？下一步是什麼？`）。
- [ ] **寫（輸入與保留）**：輸入繁體中文（測試注音/倉頡 IME 組字期間按 `Enter`/`Esc` 不會誤送出或取消）；按 `Shift+Enter` 可正常換行且高度隨行數自動長高；按 `Enter` 保留文字、退出編輯並將焦點還給網頁。
- [ ] **空白保護與取消**：
  - [ ] 尚未輸入任何字時按 `Enter`：便簽自動刪除並關閉。
  - [ ] 尚未存過字的新便簽按 `Esc`：便簽直接消失。
  - [ ] 已有舊文字的便簽點內文編輯、修改後按 `Esc`：放棄修改並還原原本文字。
  - [ ] 點到網頁別處（`blur`）：有字時自動保留並退出編輯；空白時停留在輸入框不關閉。
- [ ] **網頁快捷鍵隔離**：在 Gmail 或 GitHub 等有單鍵快捷鍵的網站，於便簽輸入框打字（如 `j`、`k`、`c`、`/`）不會觸發網站快捷鍵。

### 收起、釘選與清除
- [ ] **未釘選收起**：新便簽預設未釘選（圖釘呈 45° 斜放空心）；點擊標題列或按 `Ctrl+Shift+S` 收起時整條隱藏，再按 `Ctrl+Shift+S` 可叫回原文字（停在檢視模式）。
- [ ] **釘選與收起**：點擊右側圖釘切換為釘選（正立實心）；此時點標題列或按 `Ctrl+Shift+S` 收起，會留下 `30px` 單列標題列並顯示第一行文字預覽；再次點擊標題列或按 `Ctrl+Shift+S` 展開。
- [ ] **懸停關閉鈕 `×`**：滑鼠移到便簽上才顯示右側 `×`；點擊 `×` 隱藏整條便簽但文字留存，之後按 `Ctrl+Shift+S` 仍可叫回原內容。
- [ ] **清除**：按 `Ctrl+Shift+H`，便簽立即清空並消失；再按 `Ctrl+Shift+S` 時應開出一張全新空白便簽。

### 分頁生命週期與重開認領
- [ ] **重新整理**：寫好便簽後按 `F5` / `Ctrl+R` 重新整理頁面，便簽仍留在該分頁頂端。
- [ ] **切分頁**：開兩個分頁 A、B，各自寫不同便簽，切換分頁確認 1 分頁 1 便簽互不干擾；在分頁 A 內點連結換網址，原本的便簽仍跟著分頁 A。
- [ ] **關掉再開分頁**：關掉寫有便簽的分頁 A（文字轉為待認領），重新開啟相同網址的分頁，便簽自動回到頂端；若同時開兩個相同網址的分頁，僅先載入的那個分頁會認領到該便簽。
- [ ] **重開 Chrome**：保留分頁關閉整個 Chrome 再重新開啟（啟動時還原分頁），原有便簽依網址重新認領回來，且不會誤貼到不同網址的分頁。
- [ ] **不支援頁面**：在 `chrome://newtab`、`chrome://extensions` 與 Chrome Web Store 按 `Ctrl+Shift+S` 不會有任何動作。

### 滿版網站版面檢查
- [ ] **Gmail**（`https://mail.google.com`）：開啟/收起便簽，觀察頂端版面與快捷鍵隔離表現並記錄有無擠壞版面。
- [ ] **Asana**（`https://app.asana.com`）：開啟/收起便簽，觀察頂端導覽列與捲軸表現並記錄有無擠壞版面。
- [ ] **Google Docs**（`https://docs.google.com`）：開啟/收起便簽，觀察工具列與文件編輯區推擠表現並記錄有無擠壞版面。
