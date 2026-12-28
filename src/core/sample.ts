export const WELCOME_MARKDOWN = `---
title: HackMD Local 範例筆記
author: lanss
stage: Phase 2A
---

# 歡迎使用 HackMD Local（Phase 2A） :rocket:

核心在 Docker 容器內開發，現在已補齊 HackMD 常用進階語法、深淺色主題切換與匯出 HTML／PDF。

[TOC]

## 提示區塊（Admonitions）

:::info 開發提醒
本機離線優先：你的筆記直接存成 \`.md\` 檔，無資料庫鎖定風險。
:::

:::warning 注意
Mermaid 語法打錯時會被隔離成錯誤提示卡片，不會讓整頁預覽掛掉。
:::

## 程式碼高亮（highlight.js）

\`\`\`ts
function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

## 數學公式（KaTeX）

行內公式：愛因斯坦質能方程 $E = mc^2$。

$$
\\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

## 圖表（Mermaid）

\`\`\`mermaid
flowchart TD
    A["Docker 內開發（Node 22）"] --> B["Vite + CodeMirror 6 + markdown-it"]
    B --> C["Phase 2A 驗證通過"]
    C --> D["Phase 2B：Tauri v2 包 macOS .app"]
\`\`\`

## 腳註與表格

這裡有一個腳註參考[^hackmd]，以及 Emoji :smile:。

| 快捷鍵 | 功能 |
| --- | --- |
| \`Cmd / Ctrl + S\` | 儲存目前檔案 |
| \`Cmd / Ctrl + B\` | 粗體 |
| \`Cmd / Ctrl + I\` | 斜體 |

- [x] Phase 1 MVP
- [x] Phase 2A 進階語法、主題、匯出 HTML／PDF
- [ ] Phase 2B 宿主機 Tauri v2 原生 \`.app\` 封裝

[^hackmd]: 參考 HackMD / HedgeDoc 的編輯器與預覽架構脈絡。
`;
