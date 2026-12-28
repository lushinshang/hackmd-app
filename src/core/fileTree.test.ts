import { describe, expect, it } from 'vitest';
import { buildFileTree } from './fileTree';

describe('buildFileTree', () => {
  it('會將平坦路徑轉為排序後的樹狀結構（資料夾優先）', () => {
    const tree = buildFileTree([
      { name: 'z.md', relativePath: 'z.md' },
      { name: 'a.md', relativePath: 'docs/a.md' },
      { name: 'b.md', relativePath: 'docs/sub/b.md' },
      { name: 'a.md', relativePath: 'a.md' },
    ]);

    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:docs',
      'file:a.md',
      'file:z.md',
    ]);

    const docs = tree[0];
    expect(docs.children?.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:sub',
      'file:a.md',
    ]);
    expect(docs.children?.[0].children?.[0].name).toBe('b.md');
  });

  it('空清單回傳空陣列', () => {
    expect(buildFileTree([])).toEqual([]);
  });
});
