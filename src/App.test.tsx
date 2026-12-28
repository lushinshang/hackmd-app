import { EditorView } from '@codemirror/view';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { BrowserStorageAdapter, TauriStorageAdapter, type MarkdownDocument } from './storage/adapter';
import App from './App';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('./components/Preview', () => ({ Preview: () => null }));
vi.mock('./core/sample', () => ({ WELCOME_MARKDOWN: '' }));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem: vi.fn() });
  // jsdom 沒有排版引擎，補上 CodeMirror 測量游標位置所用的 API。
  vi.spyOn(document, 'createRange').mockImplementation(() =>
    Object.assign(new Range(), { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() }),
  );
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const mount = () => act(async () => { root.render(<App />); });
const editor = () => EditorView.findFromDOM(host.querySelector('.cm-content')!)!;
const name = () => host.querySelector('.doc-name')!.textContent;
const edit = (insert: string) => act(() => {
  editor().dispatch({ changes: { from: editor().state.doc.length, insert } });
});
const click = (label: string) => act(async () => {
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label)!.click();
});

it.each(['新建', '開啟', 'other.md', '＋'])('%s 會等待確認，取消時保留未儲存的內容', async (label) => {
  const adapter = BrowserStorageAdapter.prototype;
  const answer = deferred<boolean>();
  const confirm = vi.spyOn(adapter, 'confirmDiscard').mockReturnValue(answer.promise);
  const open = vi.spyOn(adapter, 'openFile').mockResolvedValue(null);
  const read = vi.spyOn(adapter, 'readWorkspaceFile');
  const prompt = vi.spyOn(window, 'prompt').mockReturnValue(null);
  vi.spyOn(adapter, 'openFolder').mockResolvedValue({
    name: 'notes', files: [{ name: 'other.md', relativePath: 'other.md' }],
  });
  await mount();
  await click('資料夾');
  edit('草稿');
  await click(label);
  expect(confirm).toHaveBeenCalledOnce();
  expect(name()).toBe('welcome.md •');
  await act(async () => answer.resolve(false));
  expect(open).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(prompt).not.toHaveBeenCalled();
  expect(editor().state.doc.toString()).toBe('草稿');
  expect(name()).toBe('welcome.md •');
});

it('捨棄確認失敗時不會切換文件', async () => {
  vi.spyOn(BrowserStorageAdapter.prototype, 'confirmDiscard').mockRejectedValue(new Error('對話框失敗'));
  await mount();
  edit('草稿');
  await click('新建');
  expect(name()).toBe('welcome.md •');
  expect(host.querySelector('.statusbar')!.textContent).toContain('對話框失敗');
});

it.each(['saveFile', 'saveFileAs'] as const)('%s 完成時保留後續編輯，下一次儲存沿用新位置', async (method) => {
  const result = deferred<MarkdownDocument>();
  const save = vi.spyOn(BrowserStorageAdapter.prototype, 'saveFile').mockImplementation(async (doc) => doc);
  const start = method === 'saveFile' ? save : vi.spyOn(BrowserStorageAdapter.prototype, method);
  start.mockReturnValueOnce(result.promise);
  await mount();
  edit('初稿');
  await click(method === 'saveFile' ? '儲存' : '另存');
  const snapshot = start.mock.calls[0][0];
  expect(snapshot.content).toBe('初稿');
  edit('續寫');
  const handle = { name: 'new.md' } as FileSystemFileHandle;
  const saved = { ...snapshot, name: handle.name, handle, path: '/notes/new.md' };
  await act(async () => result.resolve(saved));
  expect(name()).toBe('new.md •');
  expect(editor().state.doc.toString()).toBe('初稿續寫');
  await click('儲存');
  expect(save).toHaveBeenLastCalledWith({ ...saved, content: '初稿續寫' });
  expect(name()).toBe('new.md');
});

it.each(['saveFile', 'saveFileAs'] as const)('%s 完成時已切換文件，忽略舊結果', async (method) => {
  const result = deferred<MarkdownDocument>();
  const save = vi.spyOn(BrowserStorageAdapter.prototype, method).mockReturnValue(result.promise);
  vi.spyOn(BrowserStorageAdapter.prototype, 'confirmDiscard').mockResolvedValue(true);
  await mount();
  edit('舊文件');
  await click(method === 'saveFile' ? '儲存' : '另存');
  await click('新建');
  edit('新內容');
  await act(async () => result.resolve({ ...save.mock.calls[0][0], name: 'old.md' }));
  expect(name()).toBe('untitled.md •');
  expect(editor().state.doc.toString()).toContain('新內容');
  expect(host.querySelector('.statusbar')!.textContent).not.toContain('old.md');
});

it('Finder 啟動與通知都取走待開檔案，取消後不會重播', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  vi.mocked(listen).mockResolvedValue(vi.fn());
  const payload = { path: '/notes/a.md', name: 'a.md', content: '原文' };
  vi.mocked(invoke).mockResolvedValueOnce(payload).mockResolvedValue(null);
  const answer = deferred<boolean>();
  const confirm = vi.spyOn(TauriStorageAdapter.prototype, 'confirmDiscard').mockReturnValue(answer.promise);
  await mount();
  await vi.waitFor(() => expect(name()).toBe('a.md'));
  expect(listen).toHaveBeenCalledWith('open-file', expect.any(Function), { target: 'main' });
  expect(vi.mocked(listen).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(invoke).mock.invocationCallOrder[0]);
  const notify = () => act(async () => {
    vi.mocked(listen).mock.calls[0][1]({ event: 'open-file', id: 1, payload: null });
  });
  edit('修改');
  vi.mocked(invoke).mockResolvedValueOnce({ ...payload, name: 'b.md' });
  await notify();
  expect(confirm).toHaveBeenCalledOnce();
  expect(name()).toBe('a.md •');
  await act(async () => answer.resolve(false));
  await notify();
  expect(vi.mocked(invoke).mock.calls).toEqual(Array(3).fill(['take_pending_open_file']));
  expect(confirm).toHaveBeenCalledOnce();
  expect(editor().state.doc.toString()).toBe('原文修改');
  confirm.mockResolvedValueOnce(true);
  vi.mocked(invoke).mockResolvedValueOnce({ ...payload, name: 'c.md', content: '下一份' });
  await notify();
  expect(name()).toBe('c.md');
  expect(editor().state.doc.toString()).toBe('下一份');
});

it('多張內嵌圖片合計超過 10 MB 時整批拒絕', async () => {
  vi.spyOn(BrowserStorageAdapter.prototype, 'saveImageAsset').mockResolvedValue({
    markdown: '![圖](data:image/png;base64,' + 'x'.repeat(5 * 1024 * 1024) + ')',
    savedToDisk: false,
  });
  await mount();
  const files = ['a.png', 'b.png'].map((n) => new File(['abc'], n, { type: 'image/png' }));
  const paste = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { files } });
  await act(async () => { editor().contentDOM.dispatchEvent(paste); });
  expect(editor().state.doc.length).toBe(0);
  expect(name()).toBe('welcome.md');
  expect(host.querySelector('.statusbar')!.textContent).toMatch(/10 MB.*assets\//);
});
