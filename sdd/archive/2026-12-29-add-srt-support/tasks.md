# 任務清單：`add-srt-support`

- [x] 1. 在 `src-tauri/src/lib.rs` 將 `srt` 加入 `is_markdown_ext()`、開檔過濾器與對應錯誤訊息
- [x] 2. 在 `src/storage/adapter.ts` 將 `.srt` 加入 `isMarkdownFilename()` 與瀏覽器開檔 `accept` 清單
- [x] 3. 在 `src/App.tsx`、`src/core/book.ts`、`src/core/exportHtml.ts` 的去副檔名 regex 納入 `srt`
- [x] 4. 在 `src-tauri/tauri.conf.json` 的 `fileAssociations` 加入 `.srt`（支援 Finder 雙擊／右鍵開啟，不改系統預設）
- [x] 5. 補齊 `src/storage/adapter.test.ts` 與 `src-tauri/src/tests.rs` 的 `.srt` 單元測試
- [x] 6. 執行測試與建置驗證（還原 Docker／Rust 環境後跑 `npm test`、`npm run build`、`cargo test`）
- [x] 7. 更新 `README.md` 與 `docs/user-guide.html` 的支援格式說明（並視需要重包 `.app`）

## 驗收條件

- 情境：當使用者在桌面版點「開啟」選擇 `demo.srt`（小於 10 MB、非 symlink），就正常載入文字內容並可儲存寫回原檔
- 情境：當使用者開啟包含 `.srt` 檔案的工作區資料夾，就在左側樹狀目錄與 `Cmd+K/P` 搜尋結果看得到該 `.srt` 檔案
- 情境：當使用者在瀏覽器版點「開啟」，檔案選擇器允許選取 `.srt` 並正常載入
- 情境：當使用者將 `demo.srt` 匯出為 HTML，輸出的預設檔名為 `demo.html`
- 情境：當 `.srt` 檔案超過 10 MB 或為 symlink，後端就比照 `.md` 一樣拒絕並顯示錯誤訊息
- 情境：當使用者在 Finder 對 `demo.srt` 雙擊或右鍵選擇以 HackMD Local 開啟，就能透過 `RunEvent::Opened` 正常載入
- 情境：既有 `.md`、`.markdown`、`.txt` 與圖片格式行為不受影響，前端與 Rust 測試全數通過
