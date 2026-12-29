import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { Editor } from './components/Editor';
import { Preview } from './components/Preview';
import { Sidebar } from './components/Sidebar';
import { CommandPalette } from './components/CommandPalette';
import { SlideMode } from './components/SlideMode';
import { BookMode } from './components/BookMode';
import { WELCOME_MARKDOWN } from './core/sample';
import { renderMarkdown } from './core/markdown';
import type { FlatFileEntry } from './core/fileTree';
import { buildStandaloneHtml, downloadTextFile } from './core/exportHtml';
import {
  checkInlineImageSize,
  createDocumentId,
  createStorageAdapter,
  type MarkdownDocument,
  type WorkspaceFolder,
} from './storage/adapter';

type ViewMode = 'edit' | 'split' | 'preview';
export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'hackmd-app-theme';

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return 'light';
}

export function App() {
  const adapter = useMemo(() => createStorageAdapter(), []);
  const [note, setNote] = useState<{ doc: MarkdownDocument; isDirty: boolean }>({
    doc: { id: 'welcome', name: 'welcome.md', content: WELCOME_MARKDOWN },
    isDirty: false,
  });
  const { doc, isDirty } = note;
  // 非同步作業完成時須能讀到最新編輯，包括 React 尚未重新渲染的變更。
  const noteRef = useRef(note);
  const updateNote = useCallback((next: MarkdownDocument, dirty = false) => {
    noteRef.current = { doc: next, isDirty: dirty };
    setNote(noteRef.current);
  }, []);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [folder, setFolder] = useState<WorkspaceFolder | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [slideOpen, setSlideOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('就緒（Phase 3-5）');

  const editorViewRef = useRef<EditorView | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const syncLockRef = useRef<'editor' | 'preview' | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const confirmDiscardIfDirty = useCallback(async () => {
    const current = noteRef.current;
    if (!current.isDirty) return true;
    try {
      return (await adapter.confirmDiscard()) && noteRef.current === current;
    } catch (err) {
      setStatusMessage(`無法確認捨棄變更：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }, [adapter]);

  useEffect(() => {
    if (adapter.kind !== 'tauri') return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const reportError = (err: unknown) => {
      if (!cancelled) setStatusMessage(`開啟失敗：${err instanceof Error ? err.message : String(err)}`);
    };

    void (async () => {
      const [{ invoke }, { listen }] = await Promise.all([
        import('@tauri-apps/api/core'),
        import('@tauri-apps/api/event'),
      ]);
      if (cancelled) return;

      const takePending = async () => {
        if (cancelled) return;
        const pending = await invoke<Pick<MarkdownDocument, 'name' | 'path' | 'content'> | null>(
          'take_pending_open_file',
        );
        if (!pending || cancelled) return;
        if (!(await confirmDiscardIfDirty()) || cancelled) return;
        updateNote({ ...pending, id: createDocumentId() });
        setStatusMessage(`已開啟 ${pending.name}`);
      };

      // 先監聽再取啟動時的檔案，避免兩者之間漏接 Finder 通知。
      unlisten = await listen('open-file', () => {
        void takePending().catch(reportError);
      }, { target: 'main' });
      if (cancelled) {
        unlisten();
        return;
      }
      await takePending();
    })().catch(reportError);

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [adapter.kind, confirmDiscardIfDirty, updateNote]);

  const handleChange = useCallback((nextContent: string) => {
    updateNote({ ...noteRef.current.doc, content: nextContent }, true);
  }, [updateNote]);

  const handleNew = useCallback(async () => {
    if (!(await confirmDiscardIfDirty())) return;
    updateNote({
      id: createDocumentId(),
      name: 'untitled.md',
      content: '# 新筆記\n\n',
    });
    setStatusMessage('已建立新筆記');
  }, [confirmDiscardIfDirty, updateNote]);

  const handleOpen = useCallback(async () => {
    if (!(await confirmDiscardIfDirty())) return;
    const beforeOpen = noteRef.current;
    try {
      const opened = await adapter.openFile();
      if (!opened || beforeOpen !== noteRef.current) return;
      updateNote(opened);
      setStatusMessage(`已開啟 ${opened.name}`);
    } catch (err) {
      setStatusMessage(`開啟失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter, confirmDiscardIfDirty, updateNote]);

  const saveNote = useCallback(async (saveAs: boolean) => {
    const snapshot = noteRef.current.doc;
    const { id: snapshotId, content: snapshotContent } = snapshot;
    try {
      const saved = saveAs ? await adapter.saveFileAs(snapshot) : await adapter.saveFile(snapshot);
      const current = noteRef.current.doc;
      if (current.id !== snapshotId) return;
      if (!saved) {
        setStatusMessage('已取消儲存');
        return;
      }
      const changed = current.content !== snapshotContent;
      updateNote({ ...current, name: saved.name, path: saved.path, handle: saved.handle }, changed);
      const message = saveAs ? `已另存為 ${saved.name}` : `已儲存 ${saved.name}`;
      setStatusMessage(changed ? `${message}，仍有未儲存的變更` : message);
    } catch (err) {
      if (noteRef.current.doc.id !== snapshotId) return;
      setStatusMessage(`${saveAs ? '另存' : '儲存'}失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter, updateNote]);

  const handleSave = useCallback(() => saveNote(false), [saveNote]);
  const handleSaveAs = useCallback(() => saveNote(true), [saveNote]);

  const handleOpenFolder = useCallback(async () => {
    try {
      const opened = await adapter.openFolder();
      if (!opened) return;
      setFolder(opened);
      setSidebarOpen(true);
      setStatusMessage(`已開啟資料夾「${opened.name}」（${opened.files.length} 個檔案）`);
    } catch (err) {
      setStatusMessage(`開啟資料夾失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter]);

  const handleRefreshFolder = useCallback(async () => {
    if (!folder) return;
    try {
      const refreshed = await adapter.refreshFolder(folder);
      setFolder(refreshed);
      setStatusMessage(`已重新整理（${refreshed.files.length} 個檔案）`);
    } catch (err) {
      setStatusMessage(`重新整理失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter, folder]);

  const handleSelectWorkspaceFile = useCallback(
    async (file: FlatFileEntry) => {
      if (!(await confirmDiscardIfDirty())) return;
      try {
        const beforeOpen = noteRef.current;
        const opened = await adapter.readWorkspaceFile(file);
        if (beforeOpen !== noteRef.current) return;
        updateNote(opened);
        setStatusMessage(`已開啟 ${file.relativePath}`);
      } catch (err) {
        setStatusMessage(`開啟失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [adapter, confirmDiscardIfDirty, updateNote],
  );

  const handleCreateWorkspaceFile = useCallback(async () => {
    if (!folder) return;
    if (!(await confirmDiscardIfDirty())) return;
    const filename = window.prompt('請輸入新筆記檔名（會自動補上 .md）：', 'note.md');
    if (!filename) return;
    try {
      const beforeCreate = noteRef.current;
      const result = await adapter.createWorkspaceFile(folder, filename);
      setFolder(result.folder);
      if (beforeCreate !== noteRef.current) return;
      updateNote(result.doc);
      setStatusMessage(`已建立 ${result.doc.name}`);
    } catch (err) {
      setStatusMessage(`建立失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter, confirmDiscardIfDirty, folder, updateNote]);

  const handleImageFiles = useCallback(
    async (files: File[]) => {
      const view = editorViewRef.current;
      if (!view) return;
      try {
        const snippets: string[] = [];
        let savedCount = 0;
        let inlineBytes: number | undefined;
        for (const file of files) {
          const result = await adapter.saveImageAsset(doc, file);
          if (editorViewRef.current !== view || noteRef.current.doc.id !== doc.id) return;
          if (result.savedToDisk) {
            savedCount += 1;
          } else {
            // 逐張累計並重讀目前內容，超限時立即停止，整批都不插入。
            inlineBytes = checkInlineImageSize(view.state.doc.toString(), result.markdown, inlineBytes);
          }
          snippets.push(result.markdown);
        }
        const insertText = `\n${snippets.join('\n')}\n`;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: insertText },
          selection: { anchor: from + insertText.length },
        });
        view.focus();
        setStatusMessage(
          savedCount > 0
            ? `已儲存 ${savedCount} 張圖片至 assets/ 並插入連結`
            : `已內嵌 ${files.length} 張圖片預覽（桌面版先儲存 .md 可改存至 assets/）`,
        );
      } catch (err) {
        setStatusMessage(`插入圖片失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [adapter, doc],
  );

  const handleExportHtml = useCallback(() => {
    const bodyHtml =
      previewRef.current?.querySelector('.markdown-body')?.innerHTML ??
      renderMarkdown(doc.content);
    const fullHtml = buildStandaloneHtml(doc.name, bodyHtml, theme);
    const exportName = `${doc.name.replace(/\.(md|markdown|txt|srt)$/i, '') || 'note'}.html`;
    downloadTextFile(exportName, fullHtml, 'text/html;charset=utf-8');
    setStatusMessage(`已匯出 ${exportName}`);
  }, [doc.content, doc.name, theme]);

  const handlePrintPdf = useCallback(() => {
    window.print();
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const releaseSyncLockSoon = useCallback(() => {
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
    }, 60);
  }, []);

  const handleEditorScroll = useCallback(() => {
    if (viewMode !== 'split' || syncLockRef.current === 'preview') return;
    const view = editorViewRef.current;
    const preview = previewRef.current;
    if (!view || !preview) return;

    syncLockRef.current = 'editor';
    const scroller = view.scrollDOM;
    const maxEditorScroll = scroller.scrollHeight - scroller.clientHeight;
    const ratio = maxEditorScroll > 0 ? scroller.scrollTop / maxEditorScroll : 0;

    const topBlock = view.lineBlockAtHeight(scroller.scrollTop);
    const lineNumber = view.state.doc.lineAt(topBlock.from).number - 1;
    const anchors = Array.from(
      preview.querySelectorAll<HTMLElement>('[data-line]'),
    );
    const target = anchors.find((el) => Number(el.dataset.line) >= lineNumber);

    if (target) {
      preview.scrollTop = Math.max(0, target.offsetTop - 24);
    } else {
      const maxPreviewScroll = preview.scrollHeight - preview.clientHeight;
      preview.scrollTop = ratio * Math.max(0, maxPreviewScroll);
    }
    releaseSyncLockSoon();
  }, [viewMode, releaseSyncLockSoon]);

  const handlePreviewScroll = useCallback(() => {
    if (viewMode !== 'split' || syncLockRef.current === 'editor') return;
    const view = editorViewRef.current;
    const preview = previewRef.current;
    if (!view || !preview) return;

    syncLockRef.current = 'preview';
    const maxPreviewScroll = preview.scrollHeight - preview.clientHeight;
    const ratio =
      maxPreviewScroll > 0 ? preview.scrollTop / maxPreviewScroll : 0;
    const scroller = view.scrollDOM;
    const maxEditorScroll = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop = ratio * Math.max(0, maxEditorScroll);
    releaseSyncLockSoon();
  }, [viewMode, releaseSyncLockSoon]);

  const lineCount = useMemo(() => doc.content.split('\n').length, [doc.content]);
  const charCount = doc.content.length;

  return (
    <div className="app-shell">
      <header className="toolbar">
        <div className="toolbar-group">
          <button
            type="button"
            className={sidebarOpen ? 'active-subtle' : ''}
            onClick={() => setSidebarOpen((prev) => !prev)}
            title="顯示／隱藏側欄"
          >
            側欄
          </button>
          <span className="brand">HackMD Local</span>
          <span className="doc-name" title={doc.name}>
            {doc.name}
            {isDirty ? ' •' : ''}
          </span>
        </div>

        <div className="toolbar-group">
          <button type="button" onClick={handleOpenFolder}>
            資料夾
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="快速切換與全文搜尋（Cmd/Ctrl + K）"
          >
            搜尋
          </button>
          <button type="button" onClick={handleNew}>
            新建
          </button>
          <button type="button" onClick={handleOpen}>
            開啟
          </button>
          <button type="button" className="primary" onClick={handleSave}>
            儲存
          </button>
          <button type="button" onClick={handleSaveAs}>
            另存
          </button>
          <button type="button" onClick={handleExportHtml}>
            匯出 HTML
          </button>
          <button type="button" onClick={handlePrintPdf}>
            列印 / PDF
          </button>
          <button
            type="button"
            onClick={() => setSlideOpen(true)}
            title="依 --- 分頁進入簡報模式"
          >
            簡報
          </button>
          <button
            type="button"
            onClick={() => setBookOpen(true)}
            title="以多檔書本模式閱讀工作區"
          >
            書本
          </button>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="切換深淺色主題"
            title="切換深淺色主題"
          >
            {theme === 'light' ? '深色' : '淺色'}
          </button>
          <div className="mode-switch" role="group" aria-label="檢視模式">
            <button
              type="button"
              className={viewMode === 'edit' ? 'active' : ''}
              onClick={() => setViewMode('edit')}
            >
              編輯
            </button>
            <button
              type="button"
              className={viewMode === 'split' ? 'active' : ''}
              onClick={() => setViewMode('split')}
            >
              雙欄
            </button>
            <button
              type="button"
              className={viewMode === 'preview' ? 'active' : ''}
              onClick={() => setViewMode('preview')}
            >
              預覽
            </button>
          </div>
        </div>
      </header>

      <div className="workspace-container">
        {sidebarOpen && (
          <Sidebar
            folder={folder}
            activePath={doc.path}
            activeName={doc.name}
            onOpenFolder={handleOpenFolder}
            onRefreshFolder={handleRefreshFolder}
            onCreateFile={handleCreateWorkspaceFile}
            onSelectFile={handleSelectWorkspaceFile}
          />
        )}

        <main className={`workspace mode-${viewMode}`}>
          <section
            className="pane editor-pane"
            aria-label="Markdown 編輯區"
            style={{ display: viewMode === 'preview' ? 'none' : 'flex' }}
          >
            <Editor
              docId={doc.id}
              value={doc.content}
              theme={theme}
              onChange={handleChange}
              onSave={handleSave}
              onImageFiles={(files) => void handleImageFiles(files)}
              onViewReady={(v) => {
                editorViewRef.current = v;
              }}
              onScroll={handleEditorScroll}
            />
          </section>

          <section
            className="pane preview-wrapper"
            aria-label="Markdown 預覽區"
            style={{ display: viewMode === 'edit' ? 'none' : 'flex' }}
          >
            <Preview
              source={doc.content}
              doc={doc}
              adapter={adapter}
              previewRef={previewRef}
              theme={theme}
              onScroll={handlePreviewScroll}
            />
          </section>
        </main>
      </div>

      <footer className="statusbar">
        <span>{statusMessage}</span>
        <span>
          {lineCount} 行 · {charCount} 字元 · {theme === 'light' ? '淺色' : '深色'} · Adapter: {adapter.kind}
        </span>
      </footer>

      <CommandPalette
        open={paletteOpen}
        folder={folder}
        adapter={adapter}
        onClose={() => setPaletteOpen(false)}
        onOpenFolder={handleOpenFolder}
        onSelectFile={handleSelectWorkspaceFile}
      />

      <SlideMode
        open={slideOpen}
        doc={doc}
        adapter={adapter}
        theme={theme}
        onClose={() => setSlideOpen(false)}
      />

      <BookMode
        open={bookOpen}
        folder={folder}
        adapter={adapter}
        theme={theme}
        onClose={() => setBookOpen(false)}
        onOpenFolder={handleOpenFolder}
      />
    </div>
  );
}

export default App;
