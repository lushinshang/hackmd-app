import { undo, undoDepth, redoDepth } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Editor } from './Editor';

it('編輯時保留歷史紀錄，切換到內容相同的其他筆記也要清除復原與重做紀錄', () => {
  const root = createRoot(document.createElement('div'));
  let view!: EditorView;
  const onChange = vi.fn();
  const render = (docId: string, value: string) => flushSync(() => {
    root.render(
      <Editor
        docId={docId}
        value={value}
        theme="light"
        onChange={onChange}
        onSave={() => {}}
        onViewReady={(v) => { if (v) view = v; }}
      />
    );
  });
  try {
    render('a', '原文');
    view.dispatch({ changes: { from: 0, insert: '新' } });
    render('a', '新原文');
    expect(undoDepth(view.state)).toBe(1);
    render('b', '新原文');
    expect(undo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe('新原文');
    expect(onChange).toHaveBeenCalledTimes(1);
    view.dispatch({ changes: { from: 0, insert: '再' } });
    expect(undo(view)).toBe(true);
    expect(redoDepth(view.state)).toBe(1);
    render('c', '另一篇');
    expect(redoDepth(view.state)).toBe(0);
  } finally {
    root.unmount();
  }
});

it('貼上圖片只會傳遞白名單中的格式', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const onImageFiles = vi.fn();
  try {
    flushSync(() => {
      root.render(
        <Editor
          docId="a"
          value=""
          theme="light"
          onChange={() => {}}
          onSave={() => {}}
          onImageFiles={onImageFiles}
        />
      );
    });
    const png = new File(['png'], 'test.png', { type: 'image/png' });
    const svg = new File(['svg'], 'test.svg', { type: 'image/svg+xml' });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { files: [svg, png] } });
    host.querySelector('.cm-content')!.dispatchEvent(paste);
    expect(onImageFiles).toHaveBeenCalledWith([png]);
  } finally {
    root.unmount();
  }
});
