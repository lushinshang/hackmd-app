import { describe, expect, it } from 'vitest';
import { extractFrontmatter, renderMarkdown } from './markdown';

describe('extractFrontmatter', () => {
  it('會擷取 YAML Frontmatter 並回傳行號偏移量', () => {
    const src = '---\ntitle: 測試\nauthor: lanss\n---\n\n# 標題';
    const result = extractFrontmatter(src);
    expect(result.meta).toEqual({ title: '測試', author: 'lanss' });
    expect(result.body).toBe('\n# 標題');
    expect(result.lineOffset).toBe(4);
  });
});

describe('renderMarkdown', () => {
  it('會將標題與段落渲染並注入 data-line', () => {
    const html = renderMarkdown('# 標題一\n\n這是內文。');
    expect(html).toContain('<h1');
    expect(html).toContain('data-line="0"');
    expect(html).toContain('data-line="2"');
    expect(html).toContain('這是內文。');
  });

  it('支援 GFM 表格與 Task List', () => {
    const md = [
      '| 項目 | 狀態 |',
      '| --- | --- |',
      '| MVP | 完成 |',
      '',
      '- [x] 已完成項目',
      '- [ ] 待辦項目',
    ].join('\n');

    const html = renderMarkdown(md);
    expect(html).toContain('<table');
    expect(html).toContain('MVP');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('checked');
  });

  it('支援 highlight.js 程式碼高亮與 Mermaid 佔位區塊', () => {
    const md = [
      '```ts',
      'const answer: number = 42;',
      '```',
      '',
      '```mermaid',
      'flowchart TD',
      '  A --> B',
      '```',
    ].join('\n');

    const html = renderMarkdown(md);
    expect(html).toContain('class="hljs language-ts"');
    expect(html).toContain('class="mermaid-block"');
    expect(html).toContain('data-mermaid=');
  });

  it('支援 KaTeX 數學公式、提示區塊、[TOC]、腳註與 Emoji', () => {
    const md = [
      '[TOC]',
      '',
      '# 第一章',
      '',
      '公式 $E = mc^2$ 與表情 :rocket:',
      '',
      ':::warning 小心',
      '這裡是警告內容。',
      ':::',
      '',
      '參考說明[^1]',
      '',
      '[^1]: 這是腳註內容。',
    ].join('\n');

    const html = renderMarkdown(md);
    expect(html).toContain('class="toc-block"');
    expect(html).toContain('katex');
    expect(html).toContain('admonition-warning');
    expect(html).toContain('小心');
    expect(html).toContain('footnotes');
    expect(html).toContain('🚀');
  });

  it('移除筆記中的 style 標籤，保留 KaTeX 所需的行內樣式', () => {
    const html = renderMarkdown('段落\n\n<style>.toolbar { display: none }</style>\n\n公式 $x^2$');
    const body = new DOMParser().parseFromString(html, 'text/html');
    expect(body.querySelector('style')).toBeNull();
    expect(html).not.toContain('.toolbar');
    expect(body.querySelector('.katex [style]')).not.toBeNull();
  });

  it('會透過 DOMPurify 過濾 XSS 腳本與危險事件屬性', () => {
    const md = '安全文字\n\n<script>alert("xss")</script>\n<img src="x" onerror="alert(1)" />';
    const html = renderMarkdown(md);
    expect(html).toContain('安全文字');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
  });
});
