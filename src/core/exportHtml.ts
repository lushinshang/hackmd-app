import type { ThemeMode } from '../App';

function escapeTitle(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildStandaloneHtml(
  docName: string,
  renderedBodyHtml: string,
  theme: ThemeMode,
): string {
  const isDark = theme === 'dark';
  const title = escapeTitle(docName.replace(/\.(md|markdown|txt|srt)$/i, '') || 'HackMD Note');

  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    :root {
      color-scheme: ${isDark ? 'dark' : 'light'};
      --bg: ${isDark ? '#0f172a' : '#ffffff'};
      --bg-subtle: ${isDark ? '#1e293b' : '#f8fafc'};
      --border: ${isDark ? '#334155' : '#e2e8f0'};
      --text: ${isDark ? '#e2e8f0' : '#1e293b'};
      --text-muted: ${isDark ? '#94a3b8' : '#64748b'};
      --accent: #3b82f6;
    }
    body {
      margin: 0;
      padding: 36px 24px 64px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", sans-serif;
      line-height: 1.75;
    }
    .markdown-body { max-width: 800px; margin: 0 auto; word-wrap: break-word; }
    h1, h2, h3 { margin-top: 1.5em; margin-bottom: 0.6em; line-height: 1.3; }
    h1, h2 { padding-bottom: 0.25em; border-bottom: 1px solid var(--border); }
    pre { background: #0f172a; color: #e2e8f0; padding: 14px 16px; border-radius: 6px; overflow-x: auto; font-size: 13.5px; }
    code { font-family: "JetBrains Mono", "SFMono-Regular", Menlo, Monaco, Consolas, monospace; background: ${isDark ? '#1e293b' : '#f1f5f9'}; padding: 0.15em 0.4em; border-radius: 4px; font-size: 0.9em; }
    pre code { background: transparent; padding: 0; }
    blockquote { margin: 1em 0; padding: 0.4em 1em; border-left: 4px solid var(--border); background: var(--bg-subtle); color: var(--text-muted); }
    table { border-collapse: collapse; width: 100%; margin: 1em 0; }
    th, td { border: 1px solid var(--border); padding: 8px 12px; text-align: left; }
    th { background: var(--bg-subtle); }
    .frontmatter-card { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 14px; margin-bottom: 20px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-subtle); font-size: 13px; }
    .fm-item { display: inline-flex; gap: 6px; align-items: center; }
    .fm-key { color: var(--text-muted); }
    .toc-block { padding: 12px 16px; margin: 16px 0; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-subtle); }
    .toc-title { margin: 0 0 6px; font-weight: 700; font-size: 14px; }
    .toc-list { margin: 0; padding-left: 18px; }
    .toc-level-3 { margin-left: 14px; }
    .admonition { padding: 12px 16px; margin: 14px 0; border-radius: 6px; border-left: 4px solid #3b82f6; background: var(--bg-subtle); }
    .admonition-title { margin: 0 0 6px; font-weight: 700; }
    .admonition-info { border-left-color: #3b82f6; }
    .admonition-success { border-left-color: #10b981; }
    .admonition-warning { border-left-color: #f59e0b; }
    .admonition-danger { border-left-color: #ef4444; }
    .task-list-item { list-style: none; margin-left: -1.4em; }
    .mermaid-block svg { max-width: 100%; height: auto; }
    @media print {
      body { padding: 0; background: #ffffff; color: #111827; }
      pre { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <article class="markdown-body">
    ${renderedBodyHtml}
  </article>
</body>
</html>
`;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/html;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
