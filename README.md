# HackMD Local (`hackmd-app`)

本機離線優先的 Markdown 編輯器，比照 HackMD 核心寫作與預覽體驗。採用「**核心進容器、外殼留宿主機**」架構：日常前端開發、單元測試與建置在 Docker（Node 22 LTS）內完成；macOS 原生 `.app` / `.dmg` 在 Apple Silicon 宿主機以 **Tauri v2** 封裝，打包體積約 **15 MB**。

## 線上文件（GitHub Pages）

- [文件總覽入口](https://lushinshang.github.io/hackmd-app/)（[docs/index.html](docs/index.html)）
- [產品需求文件 PRD](https://lushinshang.github.io/hackmd-app/prd.html)（[docs/prd.html](docs/prd.html)）
- [系統設計文件 SDD](https://lushinshang.github.io/hackmd-app/sdd.html)（[docs/sdd.html](docs/sdd.html)）
- [操作手冊](https://lushinshang.github.io/hackmd-app/user-guide.html)（[docs/user-guide.html](docs/user-guide.html)）
- [資安檢測與修補報告](https://lushinshang.github.io/hackmd-app/security-report.html)（[docs/security-report.html](docs/security-report.html)）

## 核心功能

### 編輯與預覽
- **CodeMirror 6 編輯器**：Markdown 語法高亮、行號、括號配對、自動縮排、快捷鍵（`Cmd/Ctrl+S` 儲存、`Cmd/Ctrl+B` 粗體、`Cmd/Ctrl+I` 斜體）
- **三模式切換**：編輯 / 雙欄 / 預覽，搭配基礎雙欄同步捲動（`data-line` 行號對齊）
- **切換文件重置編輯歷史**：透過 `docId` 重建 `EditorState`，隔離不同筆記的 undo/redo 紀錄
- **深淺色主題切換**：編輯器、預覽區與 Mermaid 主題同步切換，偏好寫入 `localStorage`

### HackMD 進階語法
- GFM 表格、Task List 核取方塊、標題錨點、自動連結
- `highlight.js` 程式碼高亮
- `KaTeX` 數學公式（行內 `$...$` 與區塊 `$$...$$`）
- `Mermaid` 圖表渲染（`securityLevel: 'strict'`，單一圖表錯誤隔離不炸整頁）
- 提示區塊（`:::info` / `:::success` / `:::warning` / `:::danger`）
- `[TOC]` 自動目錄、腳註（`[^1]`）、Emoji（`:rocket:`）
- YAML Frontmatter 摘要卡片（自動保留 `data-line` 行號偏移）

### 桌面與工作區整合
- **Storage Adapter 自動切換**：瀏覽器／Docker 環境用 `BrowserStorageAdapter`，macOS 原生 App 自動啟用 `TauriStorageAdapter`
- **macOS 檔案關聯**：支援 Finder 雙擊 `.md` / `.markdown` / `.srt` 檔直接以 `HackMD Local` 開啟並安全寫回（含冷啟動與熱啟動 `open-file` 通知；對話框亦支援開啟 `.txt`）
- **左側資料夾工作區（Phase 3-1）**：樹狀目錄、摺疊／展開、反白目前開啟檔、重新整理、新建筆記
- **快速切換與全文搜尋（Phase 3-2）**：`Cmd/Ctrl + K` / `Cmd/Ctrl + P` 彈出 Command Palette，支援檔名即時篩選與防抖全文搜尋（顯示命中行號與摘要）
- **剪貼簿貼圖／拖曳插圖（Phase 3-3）**：自動寫入筆記旁的 `assets/` 資料夾（`png`/`jpg`/`jpeg`/`webp`/`gif`/`bmp`/`tiff`），預覽區離線轉成 Base64 `data:` URL 顯示
- **簡報模式（Phase 3-4）**：零額外依賴，依 `---` 分頁（保護程式碼區塊與 Frontmatter），鍵盤方向鍵／空白鍵翻頁與進度條
- **書本模式（Phase 3-5）**：優先解析 `SUMMARY.md`，無則依工作區 `.md` 檔自動排序，提供章節目錄與上一章／下一章切換
- **匯出**：匯出獨立 HTML 檔、列印／匯出 PDF（`@media print` 自動隱藏工具列、側欄與編輯區）

## 安全設計摘要

本專案經過 **Codex（`gpt-6.3-astra`）** 與 **Claude Code（`2.1.358`）** 兩輪唯讀防禦性資安審查，並完成所有高／中風險修補：

- **後端授權邊界（`AuthorizedScope`）**：所有讀寫、掃描、搜尋、存圖與讀圖 Rust Command 均強制驗證路徑是否落在原生對話框或 macOS `RunEvent::Opened` 授權的範圍內
- **Symlink 防護**：遞迴掃描跳過 symlink 目錄與檔案，macOS 開檔額外使用 `O_NOFOLLOW_ANY`，讀寫前驗證 `canonicalize()` 邊界
- **防覆寫與大小上限**：`create_markdown_file` 與 `save_image_asset` 使用 `create_new(true)`；瀏覽器新建檔先以 `create: false` 檢查；Markdown 與圖片皆限制 10 MB；掃描與搜尋限制深度 12 層、2,000 個檔案、10,000 走訪項目、100 MB 總讀取上限
- **CSP 與 XSS 縱深防禦**：啟用明確 CSP（`img-src` 移除明文 `http:`）、DOMPurify 禁止 `<style>` 標籤、`.preview-pane` 加上 `contain: paint;`、`on_navigation` 限制主視窗導覽來源
- **資料一致性**：原生 `confirm_discard_unsaved` 非同步確認（修復 `plugin-dialog` 覆寫 `window.confirm` 的問題）、儲存／另存快照比對避免競態

完整發現與驗證細節請見 [docs/security-report.html](docs/security-report.html)。

## 目錄結構

```text
hackmd-app/
├── Dockerfile                  # Node 22 LTS 開發容器
├── docker-compose.yml          # 本機 127.0.0.1:5175 -> 5173 熱重載
├── docs/                       # 獨立單頁 HTML 專案文件（GitHub Pages）
│   ├── index.html
│   ├── prd.html
│   ├── sdd.html
│   ├── user-guide.html
│   └── security-report.html
├── src/
│   ├── App.tsx                 # 主應用程式、快捷鍵、工具列與競態保護
│   ├── App.test.tsx            # React 整合測試（未存確認、存檔競態）
│   ├── components/
│   │   ├── Editor.tsx          # CodeMirror 6、貼圖／拖曳、docId 重置
│   │   ├── Preview.tsx         # DOMPurify HTML 預覽、Mermaid、離線圖片解析
│   │   ├── Sidebar.tsx         # 左側樹狀資料夾工作區
│   │   ├── CommandPalette.tsx  # Cmd+K / Cmd+P 快速切換與全文搜尋
│   │   ├── SlideMode.tsx       # 簡報模式
│   │   └── BookMode.tsx        # 書本模式
│   ├── core/
│   │   ├── markdown.ts         # markdown-it + GFM + KaTeX + highlight.js + TOC
│   │   ├── assets.ts           # 圖片白名單、安全檔名與路徑判斷
│   │   ├── fileTree.ts         # 檔案樹建置與自然排序
│   │   ├── search.ts           # 檔名過濾與內文搜尋匹配
│   │   ├── slides.ts           # 簡報分頁解析
│   │   ├── book.ts             # SUMMARY.md 與章節清單解析
│   │   └── exportHtml.ts       # 獨立 HTML 匯出樣板
│   └── storage/
│       └── adapter.ts          # Browser / Tauri StorageAdapter 介面
└── src-tauri/
    ├── tauri.conf.json         # App 設定、CSP、檔案關聯
    ├── capabilities/default.json
    └── src/
        ├── lib.rs              # AuthorizedScope、IPC Commands、導覽限制
        └── tests.rs            # Rust 資安與邊界單元測試
```

## 目前本機狀態與環境還原

- **日常使用**：已安裝至 `/Applications/HackMD Local.app`，並設為 macOS `.md` 預設開啟程式（離線獨立運作，不依賴 Docker 或 Rust）。
- **環境清理**：開發與打包完成後，已清除本機過程產物（`src-tauri/target/`、`node_modules/`、`dist/`）、Docker 容器／映像檔與 Rust 工具鏈（`~/.rustup`、`~/.cargo`），共釋放約 5.0 GB 空間，專案本體僅約 3.1 MB。
- **需要重新開發或重包 `.app` 時**：先執行 `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh` 裝回 Rust，再執行下方 Docker 與 Tauri 指令即可完整還原。

## 開發與打包指令

### 1. 在 Docker 內開發、測試與建置前端

```bash
# 啟動開發伺服器（http://localhost:5175）
docker compose up -d --build

# 臨時指定其他宿主機埠號
HOST_PORT=5180 docker compose up -d

# 執行前端單元測試（Vitest）
docker compose exec web npm test

# 型別檢查與正式建置（輸出 dist/）
docker compose exec web npm run build
```

### 2. 在 Apple Silicon MacBook Pro 宿主機驗證與打包 `.app`

前置條件：已安裝 Xcode Command Line Tools 與 Rust（`rustup`）。

```bash
# 執行 Rust 單元測試
cargo test --locked --offline --manifest-path src-tauri/Cargo.toml

# 打包原生 .app 與 .dmg
export PATH="$HOME/.cargo/bin:$PATH"
npx --yes @tauri-apps/cli@2 build --bundles app,dmg
```

產物位置：
- `src-tauri/target/release/bundle/macos/HackMD Local.app`
- `src-tauri/target/release/bundle/dmg/HackMD Local_0.2.0_aarch64.dmg`

## 測試結果總覽

| 層級 | 指令 | 結果 |
|---|---|---|
| 前端單元／整合測試 | `docker compose exec web npm test` | **9 個測試檔、44 項通過** |
| 前端型別檢查與建置 | `docker compose exec web npm run build` | **通過** |
| Rust 後端單元測試 | `cargo test --locked --offline` | **10 項通過** |

## 授權與定位

本專案為個人本機離線優先的學習與生產力工具，目前不內建多人即時協作或帳號伺服器。
