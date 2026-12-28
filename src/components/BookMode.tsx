import { useEffect, useRef, useState } from 'react';
import { Preview } from './Preview';
import {
  buildBookChaptersFromFiles,
  parseSummaryMarkdown,
  type BookChapter,
} from '../core/book';
import type {
  MarkdownDocument,
  StorageAdapter,
  WorkspaceFolder,
} from '../storage/adapter';

interface BookModeProps {
  open: boolean;
  folder: WorkspaceFolder | null;
  adapter: StorageAdapter;
  theme: 'light' | 'dark';
  onClose: () => void;
  onOpenFolder: () => void;
}

export function BookMode({
  open,
  folder,
  adapter,
  theme,
  onClose,
  onOpenFolder,
}: BookModeProps) {
  const [chapters, setChapters] = useState<BookChapter[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [chapterDoc, setChapterDoc] = useState<MarkdownDocument | null>(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !folder) {
      setChapters([]);
      setChapterDoc(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      const summaryEntry = folder.files.find(
        (f) => f.relativePath.toLowerCase() === 'summary.md',
      );
      if (summaryEntry) {
        try {
          const summaryDoc = await adapter.readWorkspaceFile(summaryEntry);
          const parsed = parseSummaryMarkdown(summaryDoc.content, folder.files);
          if (!cancelled && parsed.length > 0) {
            setChapters(parsed);
            setSourceLabel('依據 SUMMARY.md');
            setActiveIndex(0);
            return;
          }
        } catch {
          // fallback below
        }
      }
      if (!cancelled) {
        setChapters(buildBookChaptersFromFiles(folder.files));
        setSourceLabel('自動依資料夾排序');
        setActiveIndex(0);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [adapter, folder, open]);

  useEffect(() => {
    if (!open) return;
    const target = chapters[activeIndex];
    if (!target?.entry) {
      setChapterDoc(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void adapter
      .readWorkspaceFile(target.entry)
      .then((doc) => {
        if (!cancelled) {
          setChapterDoc(doc);
          setLoading(false);
          if (previewRef.current) {
            previewRef.current.scrollTop = 0;
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChapterDoc(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeIndex, adapter, chapters, open]);

  if (!open) return null;

  const activeChapter = chapters[activeIndex];

  return (
    <div className="book-overlay" role="dialog" aria-modal="true" aria-label="書本模式">
      <div className="slide-topbar">
        <span className="slide-doc-title">
          {folder ? `書本模式：${folder.name}（${sourceLabel}）` : '書本模式'}
        </span>
        <button type="button" onClick={onClose}>
          離開書本（Esc）
        </button>
      </div>

      {!folder ? (
        <div className="book-empty-state">
          <p>請先開啟一個筆記資料夾，即可用書本模式閱讀多個 `.md` 章節。</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              onClose();
              onOpenFolder();
            }}
          >
            開啟資料夾
          </button>
        </div>
      ) : (
        <div className="book-layout">
          <nav className="book-sidebar" aria-label="章節目錄">
            {chapters.length === 0 ? (
              <div className="sidebar-empty">資料夾內沒有可閱讀的章節。</div>
            ) : (
              <ul className="tree-list">
                {chapters.map((ch, idx) => (
                  <li key={`${ch.relativePath}-${idx}`}>
                    <button
                      type="button"
                      className={`tree-row tree-file${idx === activeIndex ? ' active' : ''}`}
                      onClick={() => setActiveIndex(idx)}
                      title={ch.relativePath}
                    >
                      <span className="tree-label">{ch.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </nav>

          <div className="book-content">
            {loading ? (
              <div className="book-empty-state">載入章節中...</div>
            ) : chapterDoc ? (
              <Preview
                source={chapterDoc.content}
                doc={chapterDoc}
                adapter={adapter}
                previewRef={previewRef}
                theme={theme}
              />
            ) : (
              <div className="book-empty-state">
                {activeChapter
                  ? `找不到檔案：${activeChapter.relativePath}`
                  : '請從左側選擇章節開始閱讀'}
              </div>
            )}

            {chapters.length > 0 && (
              <div className="book-pager">
                <button
                  type="button"
                  disabled={activeIndex === 0}
                  onClick={() => setActiveIndex((prev) => Math.max(prev - 1, 0))}
                >
                  ← 上一章
                </button>
                <span className="slide-counter">
                  {activeIndex + 1} / {chapters.length}
                </span>
                <button
                  type="button"
                  disabled={activeIndex >= chapters.length - 1}
                  onClick={() =>
                    setActiveIndex((prev) => Math.min(prev + 1, chapters.length - 1))
                  }
                >
                  下一章 →
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
