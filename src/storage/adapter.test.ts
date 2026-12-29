import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { BrowserStorageAdapter, TauriStorageAdapter } from './adapter';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const doc = { id: '1', name: 'note.md', content: '未儲存的變更' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('儲存筆記', () => {
  it('瀏覽器取消選擇儲存位置時回傳 null', async () => {
    vi.stubGlobal('showOpenFilePicker', vi.fn());
    vi.stubGlobal('showSaveFilePicker', vi.fn().mockRejectedValue(new DOMException('', 'AbortError')));
    await expect(new BrowserStorageAdapter().saveFile(doc)).resolves.toBeNull();
  });

  it('桌面版取消另存時不會再送出寫入命令', async () => {
    vi.mocked(invoke).mockResolvedValueOnce(null);
    await expect(new TauriStorageAdapter().saveFile(doc)).resolves.toBeNull();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('save_markdown_dialog', {
      name: doc.name, content: doc.content,
    });
  });

  it('桌面版另存成功後沿用文件識別碼，後續儲存使用同一路徑', async () => {
    const adapter = new TauriStorageAdapter();
    vi.mocked(invoke).mockResolvedValueOnce('/notes/new.md');
    const saved = await adapter.saveFile(doc);
    expect(saved).toEqual({ ...doc, name: 'new.md', path: '/notes/new.md' });
    await adapter.saveFile(saved!);
    expect(invoke).toHaveBeenLastCalledWith('save_markdown_file', {
      path: '/notes/new.md', content: doc.content,
    });
  });
});

describe('確認捨棄變更', () => {
  it('桌面版等待原生對話框回傳，瀏覽器版使用 window.confirm', async () => {
    const confirm = vi.fn().mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    vi.mocked(invoke).mockResolvedValueOnce(false);
    await expect(new TauriStorageAdapter().confirmDiscard()).resolves.toBe(false);
    expect(invoke).toHaveBeenCalledWith('confirm_discard_unsaved');
    expect(confirm).not.toHaveBeenCalled();
    await expect(new BrowserStorageAdapter().confirmDiscard()).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
  });
});

describe('瀏覽器工作區新建檔案', () => {
  function setup() {
    const getFileHandle = vi.fn();
    const dirHandle = { getFileHandle, async *values() {} } as unknown as FileSystemDirectoryHandle;
    const folder = { name: 'notes', files: [], dirHandle };
    const create = () => new BrowserStorageAdapter().createWorkspaceFile(folder, ' 筆記 ');
    return { getFileHandle, create };
  }

  it('補上副檔名後若已存在，不開啟寫入串流', async () => {
    const { getFileHandle, create } = setup();
    const createWritable = vi.fn();
    getFileHandle.mockResolvedValue({ createWritable });
    await expect(create()).rejects.toThrow('同名檔案已存在');
    expect(getFileHandle).toHaveBeenCalledOnce();
    expect(getFileHandle).toHaveBeenCalledWith('筆記.md', { create: false });
    expect(createWritable).not.toHaveBeenCalled();
  });

  it('權限不足時保留原始錯誤，不嘗試建立', async () => {
    const { getFileHandle, create } = setup();
    const error = new DOMException('無讀取權限', 'NotAllowedError');
    getFileHandle.mockRejectedValue(error);
    await expect(create()).rejects.toBe(error);
    expect(getFileHandle).toHaveBeenCalledOnce();
  });

  it('只在 NotFoundError 時建立並寫入初始內容', async () => {
    const { getFileHandle, create } = setup();
    const writable = { write: vi.fn(), close: vi.fn() };
    getFileHandle.mockRejectedValueOnce(new DOMException('', 'NotFoundError'))
      .mockResolvedValueOnce({ createWritable: async () => writable });
    const { doc: created } = await create();
    expect(getFileHandle.mock.calls).toEqual([
      ['筆記.md', { create: false }], ['筆記.md', { create: true }],
    ]);
    expect(created.name).toBe('筆記.md');
    expect(writable.write).toHaveBeenCalledWith('# 筆記\n\n');
    expect(writable.close).toHaveBeenCalledOnce();
  });
});

describe('內嵌圖片的 UTF-8 位元組上限', () => {
  const file = new File(['abc'], '圖.png', { type: 'image/png' });
  it.each([new BrowserStorageAdapter(), new TauriStorageAdapter()])(
    '$kind 計入中文、圖片語法與換行，剛好 10 MB 可插入，多 1 位元組就拒絕',
    async (adapter) => {
      const markdown = '![圖](data:image/png;base64,YWJj)';
      const remaining = 10 * 1024 * 1024 - new TextEncoder().encode(`字\n${markdown}\n`).length;
      const content = '字' + 'a'.repeat(remaining);
      await expect(adapter.saveImageAsset({ ...doc, content }, file))
        .resolves.toEqual({ markdown, savedToDisk: false });
      await expect(adapter.saveImageAsset({ ...doc, content: content + 'x' }, file))
        .rejects.toThrow(/10 MB.*\.md.*assets\//);
    },
  );
});

describe('.srt 字幕檔支援', () => {
  it('瀏覽器版開檔接受 .srt 並能載入內容', async () => {
    const srtContent = '1\n00:00:01,000 --> 00:00:03,000\n你好世界\n';
    const showOpenFilePicker = vi.fn().mockResolvedValue([
      { getFile: async () => ({ name: 'demo.srt', text: async () => srtContent }) },
    ]);
    vi.stubGlobal('showOpenFilePicker', showOpenFilePicker);
    vi.stubGlobal('showSaveFilePicker', vi.fn());
    const opened = await new BrowserStorageAdapter().openFile();
    expect(showOpenFilePicker).toHaveBeenCalledWith(
      expect.objectContaining({
        types: [
          expect.objectContaining({
            accept: { 'text/markdown': ['.md', '.markdown', '.txt', '.srt'] },
          }),
        ],
      }),
    );
    expect(opened?.name).toBe('demo.srt');
    expect(opened?.content).toBe(srtContent);
  });
});
