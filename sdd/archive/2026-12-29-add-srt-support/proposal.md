# 提案：新增 `.srt` 字幕檔支援（`add-srt-support`）

- **分類**：新功能
- **日期**：2026-12-29
- **狀態**：提案待確認（尚未實作）

## 為什麼做

目前 HackMD Local 的文字檔案白名單僅包含 `.md`、`.markdown`、`.txt`，若要直接開啟或瀏覽影片字幕檔 `.srt`（SubRip Subtitle），會被後端與前端過濾器擋下，必須手動改副檔名才能編輯。將 `.srt` 納入純文字支援範圍，可直接用同一套編輯器、搜尋與寫回機制管理逐字稿／字幕檔。

## 要改什麼

- **後端白名單（Rust / Tauri）**：
  - `is_markdown_ext()` 納入 `"srt"`，更新錯誤訊息為 `僅支援 .md / .markdown / .txt / .srt 檔案`。
  - `open_markdown_dialog` 開檔對話框過濾器加入 `"srt"`。
  - `save_markdown_dialog` 維持預設 `.md`（或保留既有副檔名，待實作時確認是否加 `"srt"`）。
  - 保留原有 `AuthorizedScope`、symlink 防護與 **10 MB** 單檔上限不變。
- **前端支援（Browser / 顯示）**：
  - `src/storage/adapter.ts` 的 `isMarkdownFilename()` 與開檔 `accept` 屬性加入 `.srt`。
  - `src/App.tsx`、`src/core/book.ts`、`src/core/exportHtml.ts` 去除副檔名的正規表示式納入 `srt`（例如匯出 `demo.srt` → `demo.html`）。
- **macOS 檔案關聯（已確認納入）**：
  - 在 `src-tauri/tauri.conf.json` 的 `fileAssociations` 新增 `.srt`（支援 Finder 雙擊／右鍵「打開檔案的應用程式」以 HackMD Local 開啟；**不修改**系統預設 `.srt` 開啟程式設定）。
- **測試與文件**：
  - 補上前端與 Rust 單元測試驗證 `.srt` 白名單與讀取／掃描／匯出檔名行為。
  - 同步更新 `README.md` 與 `docs/user-guide.html` 的支援副檔名清單。

## 影響範圍

### 要修改的檔案
- `src-tauri/src/lib.rs`（`is_markdown_ext`、錯誤訊息、`open_markdown_dialog` 過濾器）
- `src-tauri/src/tests.rs`（新增 `.srt` 授權／讀寫／掃描測試）
- `src/storage/adapter.ts`（`isMarkdownFilename`、開檔 `accept`）
- `src/storage/adapter.test.ts`（新增 `.srt` 測試）
- `src/App.tsx`、`src/core/book.ts`、`src/core/exportHtml.ts`（副檔名去除規則納入 `srt`）
- `src-tauri/tauri.conf.json`（在 `fileAssociations` 加入 `.srt`，支援 Finder 開啟）
- `README.md`、`docs/user-guide.html`（補充支援 `.srt` 說明）

### 新增檔案
- `sdd/add-srt-support/proposal.md`
- `sdd/add-srt-support/tasks.md`

### 不在本次範圍內（Out of Scope）
- 字幕時間軸專屬編輯器／影片同步播放器／SRT 格式語法檢查。
- 搶佔 macOS 預設 `.srt` 開啟程式設定。

### 環境前提提醒
- 先前清理已移除宿主機 Rust 工具鏈與 Docker 映像；進入「實作」後若要驗證 Rust 測試並重包 `/Applications/HackMD Local.app`，需先裝回 Rust（`rustup`）與啟動 Docker。
