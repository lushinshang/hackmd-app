import { describe, expect, it } from 'vitest';
import { filterFilesByName, findContentMatches } from './search';

describe('filterFilesByName', () => {
  const files = [
    { name: 'README.md', relativePath: 'README.md' },
    { name: 'architecture.md', relativePath: 'docs/architecture.md' },
    { name: 'notes.md', relativePath: 'daily/notes.md' },
  ];

  it('依關鍵字不分大小寫過濾檔名與路徑', () => {
    const hits = filterFilesByName(files, 'DOCS/');
    expect(hits).toHaveLength(1);
    expect(hits[0].relativePath).toBe('docs/architecture.md');
    expect(hits[0].matchType).toBe('filename');
  });

  it('空白關鍵字回傳全部檔案（受 limit 限制）', () => {
    expect(filterFilesByName(files, '', 2)).toHaveLength(2);
  });
});

describe('findContentMatches', () => {
  it('找出內文命中的行號與摘要片段', () => {
    const entry = { name: 'a.md', relativePath: 'docs/a.md' };
    const content = '# 標題\n這行有 Mermaid 圖表\n其他文字\n另一行也有 mermaid';
    const hits = findContentMatches(entry, content, 'mermaid', 3);

    expect(hits).toHaveLength(2);
    expect(hits[0].line).toBe(2);
    expect(hits[0].snippet).toBe('這行有 Mermaid 圖表');
    expect(hits[1].line).toBe(4);
  });
});
