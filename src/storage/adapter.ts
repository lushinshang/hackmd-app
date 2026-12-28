export interface MarkdownDocument {
  id: string;
  name: string;
  content: string;
  path?: string;
  handle?: FileSystemFileHandle;
}

export interface StorageAdapter {
  readonly kind: 'browser' | 'tauri';
  openFile(): Promise<MarkdownDocument | null>;
  saveFile(doc: MarkdownDocument): Promise<MarkdownDocument>;
  saveFileAs(doc: MarkdownDocument): Promise<MarkdownDocument | null>;
}

function createId(): string {
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || 'untitled.md';
}

function hasFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showOpenFilePicker' in window &&
    'showSaveFilePicker' in window
  );
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * 瀏覽器端實作（Docker 開發期與 Web/PWA 使用）。
 * 優先採用 File System Access API 直接讀寫本機 .md 檔；
 * 不支援時自動降級為 <input type="file"> 與 Blob 下載。
 */
export class BrowserStorageAdapter implements StorageAdapter {
  readonly kind = 'browser' as const;

  async openFile(): Promise<MarkdownDocument | null> {
    if (hasFileSystemAccess()) {
      try {
        const [handle] = await (window as unknown as {
          showOpenFilePicker: (options: unknown) => Promise<FileSystemFileHandle[]>;
        }).showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Markdown 檔案',
              accept: { 'text/markdown': ['.md', '.markdown', '.txt'] },
            },
          ],
        });
        const file = await handle.getFile();
        const content = await file.text();
        return {
          id: createId(),
          name: file.name,
          content,
          handle,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        throw err;
      }
    }

    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.md,.markdown,.txt,text/markdown,text/plain';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const content = await file.text();
        resolve({
          id: createId(),
          name: file.name,
          content,
        });
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }

  async saveFile(doc: MarkdownDocument): Promise<MarkdownDocument> {
    if (doc.handle) {
      const writable = await doc.handle.createWritable();
      await writable.write(doc.content);
      await writable.close();
      return doc;
    }

    const saved = await this.saveFileAs(doc);
    return saved ?? doc;
  }

  async saveFileAs(doc: MarkdownDocument): Promise<MarkdownDocument | null> {
    if (hasFileSystemAccess()) {
      try {
        const handle = await (window as unknown as {
          showSaveFilePicker: (options: unknown) => Promise<FileSystemFileHandle>;
        }).showSaveFilePicker({
          suggestedName: doc.name || 'untitled.md',
          types: [
            {
              description: 'Markdown 檔案',
              accept: { 'text/markdown': ['.md'] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(doc.content);
        await writable.close();
        return {
          ...doc,
          name: handle.name,
          handle,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        throw err;
      }
    }

    const blob = new Blob([doc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = doc.name.endsWith('.md') ? doc.name : `${doc.name || 'untitled'}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return doc;
  }
}

/**
 * Tauri v2 桌面端實作（macOS 原生 .app 使用）。
 * 透過動態 import 避免在純瀏覽器 / Docker 開發環境耦合原生套件。
 */
export class TauriStorageAdapter implements StorageAdapter {
  readonly kind = 'tauri' as const;

  async openFile(): Promise<MarkdownDocument | null> {
    const [{ open }, { readTextFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);

    const selected = await open({
      multiple: false,
      directory: false,
      filters: [
        { name: 'Markdown', extensions: ['md', 'markdown', 'txt'] },
      ],
    });
    if (!selected || Array.isArray(selected)) return null;

    const content = await readTextFile(selected);
    return {
      id: createId(),
      name: extractFileName(selected),
      content,
      path: selected,
    };
  }

  async saveFile(doc: MarkdownDocument): Promise<MarkdownDocument> {
    if (doc.path) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('save_markdown_file', {
        path: doc.path,
        content: doc.content,
      });
      return doc;
    }

    const saved = await this.saveFileAs(doc);
    return saved ?? doc;
  }

  async saveFileAs(doc: MarkdownDocument): Promise<MarkdownDocument | null> {
    const [{ save }, { writeTextFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);

    const targetPath = await save({
      defaultPath: doc.name || 'untitled.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (!targetPath) return null;

    await writeTextFile(targetPath, doc.content);
    return {
      ...doc,
      name: extractFileName(targetPath),
      path: targetPath,
    };
  }
}

export function createStorageAdapter(): StorageAdapter {
  if (isTauriRuntime()) {
    return new TauriStorageAdapter();
  }
  return new BrowserStorageAdapter();
}
