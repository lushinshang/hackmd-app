# HackMD Local (`hackmd-app`)

本機離線優先的 Markdown 編輯器（比照 HackMD 核心體驗），採用「**核心進容器、外殼留宿主機**」架構：

- **Docker 容器（Node 22 LTS）**：日常開發、熱重載、Markdown 引擎與單元測試。
- **MacBook Pro 宿主機（Phase 2）**：裝上 Rust/Cargo 後，以 **Tauri v2** 封裝為原生 macOS `.app`。

## Phase 1 目前範圍（MVP）

- CodeMirror 6 編輯器（Markdown 語法高亮、行號、自動縮排、括號配對、快捷鍵）
- `markdown-it` + GFM（表格、Task List、標題錨點、自動連結）+ DOMPurify XSS 防護
- 編輯 / 雙欄 / 預覽 三模式切換與基礎雙欄同步捲動（`data-line` 行號對齊）
- Storage Adapter 介面（瀏覽器 File System Access API / 下載降級；預留 Tauri v2 實作）
- 新建、開啟、儲存 `.md` 檔與未存檔變更防呆提醒

## 在 Docker 內開發

```bash
# 啟動開發伺服器（http://localhost:5175）
docker compose up --build

# 執行單元測試
docker compose run --rm web npm test

# 型別檢查與正式建置
docker compose run --rm web npm run build
```
