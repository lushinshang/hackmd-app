import { describe, expect, it } from 'vitest';
import {
  buildBookChaptersFromFiles,
  parseSummaryMarkdown,
} from './book';

describe('book helpers', () => {
  const files = [
    { name: 'SUMMARY.md', relativePath: 'SUMMARY.md' },
    { name: 'intro.md', relativePath: 'intro.md' },
    { name: 'ch1.md', relativePath: 'chapters/ch1.md' },
    { name: 'ch2.md', relativePath: 'chapters/ch2.md' },
  ];

  it('從 SUMMARY.md 解析章節連結並略過外部網址', () => {
    const summary = [
      '# 目錄',
      '',
      '- [導讀](./intro.md)',
      '- [第一章](chapters/ch1.md)',
      '  - [第二章](chapters/ch2.md)',
      '- [外部連結](https://example.com)',
    ].join('\n');

    const chapters = parseSummaryMarkdown(summary, files);
    expect(chapters.map((c) => c.title)).toEqual(['導讀', '第一章', '第二章']);
    expect(chapters[0].entry?.relativePath).toBe('intro.md');
    expect(chapters[2].entry?.relativePath).toBe('chapters/ch2.md');
  });

  it('沒有 SUMMARY.md 時會排除 SUMMARY.md 並依路徑排序產生章節', () => {
    const chapters = buildBookChaptersFromFiles(files);
    expect(chapters.map((c) => c.relativePath)).toEqual([
      'chapters/ch1.md',
      'chapters/ch2.md',
      'intro.md',
    ]);
  });
});
