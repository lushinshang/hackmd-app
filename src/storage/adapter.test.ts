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
