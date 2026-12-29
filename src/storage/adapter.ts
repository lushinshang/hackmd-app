import type { FlatFileEntry } from '../core/fileTree';
import { findContentMatches, type SearchHit } from '../core/search';
import {
  buildAssetFilename,
  buildImageMarkdown,
} from '../core/assets';

export interface MarkdownDocument {
  id: string;
  name: string;
  content: string;
  path?: string;
  handle?: FileSystemFileHandle;
}

export interface WorkspaceFolder {
  name: string;
  rootPath?: string;
  files: FlatFileEntry[];
  dirHandle?: FileSystemDirectoryHandle;
}

export interface StorageAdapter {
  readonly kind: 'browser' | 'tauri';
  confirmDiscard(): Promise<boolean>;
  openFile(): Promise<MarkdownDocument | null>;
  saveFile(doc: MarkdownDocument): Promise<MarkdownDocument | null>;
  saveFileAs(doc: MarkdownDocument): Promise<MarkdownDocument | null>;
  openFolder(): Promise<WorkspaceFolder | null>;
  refreshFolder(folder: WorkspaceFolder): Promise<WorkspaceFolder>;
  readWorkspaceFile(file: FlatFileEntry): Promise<MarkdownDocument>;
  createWorkspaceFile(
    folder: WorkspaceFolder,
    filename: string,
  ): Promise<{ doc: MarkdownDocument; folder: WorkspaceFolder }>;
  searchWorkspace(folder: WorkspaceFolder, query: string): Promise<SearchHit[]>;
  saveImageAsset(
    doc: MarkdownDocument,
    file: File,
  ): Promise<{ markdown: string; savedToDisk: boolean }>;
  resolveImageSrc(doc: MarkdownDocument, relativeSrc: string): Promise<string | null>;
}

const MAX_MARKDOWN_BYTES = 10 * 1024 * 1024;
const INLINE_SIZE_ERROR = '內嵌圖片後筆記會超過 10 MB。請先在桌面版儲存 .md 再貼上，圖片會改存至 assets/。';

// 插入時整批開頭有一個換行，每張圖片語法後各有一個換行。
export function checkInlineImageSize(content: string, markdown: string, previousBytes = 1): number {
  const encoder = new TextEncoder();
  const insertionBytes = previousBytes + encoder.encode(markdown).byteLength + 1;
  if (encoder.encode(content).byteLength + insertionBytes > MAX_MARKDOWN_BYTES) {
    throw new Error(INLINE_SIZE_ERROR);
  }
  return insertionBytes;
}

async function embedImage(doc: MarkdownDocument, file: File) {
  // Base64 本身已超過上限時，避免先把整張圖片讀進記憶體。
  if (Math.ceil(file.size / 3) * 4 > MAX_MARKDOWN_BYTES) throw new Error(INLINE_SIZE_ERROR);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.readAsDataURL(file);
  });
  const alt = file.name.replace(/\.[^.]+$/, '') || 'image';
  const markdown = buildImageMarkdown(alt, dataUrl);
  checkInlineImageSize(doc.content, markdown);
  return { markdown, savedToDisk: false };
}

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'target', '.next']);

export function createDocumentId(): string {
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || 'untitled.md';
}

function isMarkdownName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.srt')
  );
}

function normalizeNewFilename(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    throw new Error('檔名不可空白或包含路徑字元');
  }
  const lower = trimmed.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown')
    ? trimmed
    : `${trimmed}.md`;
}

function hasFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showOpenFilePicker' in window &&
    'showSaveFilePicker' in window
  );
}

function hasDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function scanDirectoryHandle(
  dir: FileSystemDirectoryHandle,
  prefix = '',
): Promise<FlatFileEntry[]> {
  const results: FlatFileEntry[] = [];
  const entries = (dir as unknown as {
    values: () => AsyncIterable<FileSystemHandle>;
  }).values();

  for await (const handle of entries) {
    if (handle.kind === 'directory') {
      if (IGNORED_DIRS.has(handle.name)) continue;
      const subPrefix = prefix ? `${prefix}/${handle.name}` : handle.name;
      const subFiles = await scanDirectoryHandle(
        handle as FileSystemDirectoryHandle,
        subPrefix,
      );
      results.push(...subFiles);
    } else if (handle.kind === 'file' && isMarkdownName(handle.name)) {
      const relativePath = prefix ? `${prefix}/${handle.name}` : handle.name;
      results.push({
        name: handle.name,
        relativePath,
        handle: handle as FileSystemFileHandle,
      });
    }
  }
  return results;
}

/**
 * 瀏覽器端實作（Docker 開發期與 Web/PWA 使用）。
 * 優先採用 File System Access API 直接讀寫本機 .md 檔與資料夾；
 * 不支援時自動降級為 <input type="file"> 與 Blob 下載。
 */
export class BrowserStorageAdapter implements StorageAdapter {
  readonly kind = 'browser' as const;

  async confirmDiscard(): Promise<boolean> {
    return window.confirm('目前筆記尚有未儲存的變更，確定要捨棄並繼續嗎？');
  }

  async openFile(): Promise<MarkdownDocument | null> {
    if (hasFileSystemAccess()) {
      try {
        const [handle] = await (window as unknown as {
          showOpenFilePicker: (options: unknown) => Promise<FileSystemFileHandle[]>;
        }).showOpenFilePicker({
          multiple: false,
          types: [
            {
              description: 'Markdown / 文字 / SRT 檔案',
              accept: { 'text/markdown': ['.md', '.markdown', '.txt', '.srt'] },
            },
          ],
        });
        const file = await handle.getFile();
        const content = await file.text();
        return {
          id: createDocumentId(),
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
      input.accept = '.md,.markdown,.txt,.srt,text/markdown,text/plain,application/x-subrip';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const content = await file.text();
        resolve({
          id: createDocumentId(),
          name: file.name,
          content,
        });
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }

  async saveFile(doc: MarkdownDocument): Promise<MarkdownDocument | null> {
    if (doc.handle) {
      const writable = await doc.handle.createWritable();
      await writable.write(doc.content);
      await writable.close();
      return doc;
    }

    return this.saveFileAs(doc);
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

  async openFolder(): Promise<WorkspaceFolder | null> {
    if (!hasDirectoryPicker()) {
      throw new Error('此瀏覽器不支援開啟資料夾，請改用 Chrome / Edge 或 macOS 桌面版');
    }
    try {
      const dirHandle = await (window as unknown as {
        showDirectoryPicker: (options?: unknown) => Promise<FileSystemDirectoryHandle>;
      }).showDirectoryPicker({ mode: 'readwrite' });
      const files = await scanDirectoryHandle(dirHandle);
      return {
        name: dirHandle.name,
        files,
        dirHandle,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      throw err;
    }
  }

  async refreshFolder(folder: WorkspaceFolder): Promise<WorkspaceFolder> {
    if (!folder.dirHandle) return folder;
    const files = await scanDirectoryHandle(folder.dirHandle);
    return { ...folder, files };
  }

  async readWorkspaceFile(file: FlatFileEntry): Promise<MarkdownDocument> {
    if (!file.handle) {
      throw new Error('找不到檔案控制項');
    }
    const f = await file.handle.getFile();
    const content = await f.text();
    return {
      id: createDocumentId(),
      name: f.name,
      content,
      handle: file.handle,
    };
  }

  async createWorkspaceFile(
    folder: WorkspaceFolder,
    filename: string,
  ): Promise<{ doc: MarkdownDocument; folder: WorkspaceFolder }> {
    if (!folder.dirHandle) {
      throw new Error('尚未開啟資料夾');
    }
    const finalName = normalizeNewFilename(filename);
    try {
      await folder.dirHandle.getFileHandle(finalName, { create: false });
      throw new Error('同名檔案已存在，請更換檔名');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'NotFoundError')) throw err;
    }
    const fileHandle = await folder.dirHandle.getFileHandle(finalName, {
      create: true,
    });
    const title = finalName.replace(/\.(md|markdown)$/i, '');
    const initialContent = `# ${title}\n\n`;
    const writable = await fileHandle.createWritable();
    await writable.write(initialContent);
    await writable.close();

    const updatedFolder = await this.refreshFolder(folder);
    return {
      doc: {
        id: createDocumentId(),
        name: finalName,
        content: initialContent,
        handle: fileHandle,
      },
      folder: updatedFolder,
    };
  }

  async searchWorkspace(
    folder: WorkspaceFolder,
    query: string,
  ): Promise<SearchHit[]> {
    const q = query.trim();
    if (!q) return [];
    const results: SearchHit[] = [];
    for (const file of folder.files) {
      if (!file.handle) continue;
      try {
        const f = await file.handle.getFile();
        const content = await f.text();
        results.push(...findContentMatches(file, content, q, 3));
        if (results.length >= 50) break;
      } catch {
        // 略過無法讀取的單一檔案
      }
    }
    return results.slice(0, 50);
  }

  async saveImageAsset(
    doc: MarkdownDocument,
    file: File,
  ): Promise<{ markdown: string; savedToDisk: boolean }> {
    return embedImage(doc, file);
  }

  async resolveImageSrc(): Promise<string | null> {
    return null;
  }
}

/**
 * Tauri v2 桌面端實作（macOS 原生 .app 使用）。
 */
export class TauriStorageAdapter implements StorageAdapter {
  readonly kind = 'tauri' as const;

  async confirmDiscard(): Promise<boolean> {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<boolean>('confirm_discard_unsaved');
  }

  async openFile(): Promise<MarkdownDocument | null> {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      path: string;
      name: string;
      content: string;
    } | null>('open_markdown_dialog');
    return payload ? { ...payload, id: createDocumentId() } : null;
  }

  async saveFile(doc: MarkdownDocument): Promise<MarkdownDocument | null> {
    if (doc.path) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('save_markdown_file', {
        path: doc.path,
        content: doc.content,
      });
      return doc;
    }

    return this.saveFileAs(doc);
  }

  async saveFileAs(doc: MarkdownDocument): Promise<MarkdownDocument | null> {
    const { invoke } = await import('@tauri-apps/api/core');
    const targetPath = await invoke<string | null>('save_markdown_dialog', {
      name: doc.name || 'untitled.md',
      content: doc.content,
    });
    if (!targetPath) return null;

    return {
      ...doc,
      name: extractFileName(targetPath),
      path: targetPath,
    };
  }

  async openFolder(): Promise<WorkspaceFolder | null> {
    const { invoke } = await import('@tauri-apps/api/core');
    const selected = await invoke<string | null>('open_workspace_dialog');
    if (!selected) return null;

    const files = await invoke<FlatFileEntry[]>('list_markdown_files', {
      root: selected,
    });

    return {
      name: extractFileName(selected),
      rootPath: selected,
      files,
    };
  }

  async refreshFolder(folder: WorkspaceFolder): Promise<WorkspaceFolder> {
    if (!folder.rootPath) return folder;
    const { invoke } = await import('@tauri-apps/api/core');
    const files = await invoke<FlatFileEntry[]>('list_markdown_files', {
      root: folder.rootPath,
    });
    return { ...folder, files };
  }

  async readWorkspaceFile(file: FlatFileEntry): Promise<MarkdownDocument> {
    if (!file.path) {
      throw new Error('找不到檔案路徑');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      path: string;
      name: string;
      content: string;
    }>('read_markdown_file', { path: file.path });

    return {
      id: createDocumentId(),
      name: payload.name,
      content: payload.content,
      path: payload.path,
    };
  }

  async createWorkspaceFile(
    folder: WorkspaceFolder,
    filename: string,
  ): Promise<{ doc: MarkdownDocument; folder: WorkspaceFolder }> {
    if (!folder.rootPath) {
      throw new Error('尚未開啟資料夾');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      path: string;
      name: string;
      content: string;
    }>('create_markdown_file', {
      root: folder.rootPath,
      filename,
    });

    const updatedFolder = await this.refreshFolder(folder);
    return {
      doc: {
        id: createDocumentId(),
        name: payload.name,
        content: payload.content,
        path: payload.path,
      },
      folder: updatedFolder,
    };
  }

  async searchWorkspace(
    folder: WorkspaceFolder,
    query: string,
  ): Promise<SearchHit[]> {
    if (!folder.rootPath || !query.trim()) return [];
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<
      Array<{
        name: string;
        relativePath: string;
        path: string;
        line: number;
        snippet: string;
      }>
    >('search_markdown_files', {
      root: folder.rootPath,
      query,
      maxResults: 50,
    });

    return raw.map((item) => ({
      name: item.name,
      relativePath: item.relativePath,
      path: item.path,
      line: item.line,
      snippet: item.snippet,
      matchType: 'content',
      entry: {
        name: item.name,
        relativePath: item.relativePath,
        path: item.path,
      },
    }));
  }

  async saveImageAsset(
    doc: MarkdownDocument,
    file: File,
  ): Promise<{ markdown: string; savedToDisk: boolean }> {
    if (!doc.path) return embedImage(doc, file);
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('圖片大小不可超過 10 MB');
    }
    const alt = file.name.replace(/\.[^.]+$/, '') || 'image';
    const filename = buildAssetFilename(file.name, file.type);
    const buffer = await file.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buffer));
    const { invoke } = await import('@tauri-apps/api/core');
    const relPath = await invoke<string>('save_image_asset', {
      docPath: doc.path,
      filename,
      bytes,
    });
    return {
      markdown: buildImageMarkdown(alt, relPath),
      savedToDisk: true,
    };
  }

  async resolveImageSrc(
    doc: MarkdownDocument,
    relativeSrc: string,
  ): Promise<string | null> {
    if (!doc.path) return null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('read_image_data_url', {
        docPath: doc.path,
        relativePath: relativeSrc,
      });
    } catch {
      return null;
    }
  }
}

export function createStorageAdapter(): StorageAdapter {
  if (isTauriRuntime()) {
    return new TauriStorageAdapter();
  }
  return new BrowserStorageAdapter();
}
