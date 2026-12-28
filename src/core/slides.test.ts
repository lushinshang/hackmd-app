import { describe, expect, it } from 'vitest';
import { splitSlides } from './slides';

describe('splitSlides', () => {
  it('會剝離 Frontmatter 並依 --- 切分投影片', () => {
    const md = [
      '---',
      'title: 簡報測試',
      '---',
      '',
      '# 第一頁',
      '內容 A',
      '',
      '---',
      '',
      '# 第二頁',
      '內容 B',
    ].join('\n');

    const slides = splitSlides(md);
    expect(slides).toHaveLength(2);
    expect(slides[0]).toContain('# 第一頁');
    expect(slides[1]).toContain('# 第二頁');
  });

  it('不會誤切程式碼區塊內的 ---', () => {
    const md = [
      '# 程式碼範例',
      '```yaml',
      '---',
      'key: value',
      '```',
      '---',
      '# 下一頁',
    ].join('\n');

    const slides = splitSlides(md);
    expect(slides).toHaveLength(2);
    expect(slides[0]).toContain('key: value');
    expect(slides[1]).toBe('# 下一頁');
  });

  it('空文件至少回傳一張空白投影片', () => {
    expect(splitSlides('')).toEqual(['']);
  });
});
