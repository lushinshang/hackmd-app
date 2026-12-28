import { useEffect, useMemo, useRef, useState } from 'react';
import type { FlatFileEntry } from '../core/fileTree';
import { filterFilesByName, type SearchHit } from '../core/search';
import type { StorageAdapter, WorkspaceFolder } from '../storage/adapter';

interface CommandPaletteProps {
  open: boolean;
  folder: WorkspaceFolder | null;
  adapter: StorageAdapter;
  onClose: () => void;
  onOpenFolder: () => void;
  onSelectFile: (file: FlatFileEntry) => void;
}

export function CommandPalette({
  open,
  folder,
  adapter,
  onClose,
  onOpenFolder,
  onSelectFile,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [contentHits, setContentHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setContentHits([]);
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filenameHits = useMemo(
    () => (folder ? filterFilesByName(folder.files, query, 20) : []),
    [folder, query],
  );

  useEffect(() => {
    if (!open || !folder || query.trim().length < 2) {
      setContentHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void adapter
        .searchWorkspace(folder, query)
        .then((hits) => {
          if (!cancelled) {
            setContentHits(hits);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setContentHits([]);
            setSearching(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [adapter, folder, open, query]);

  const allHits = useMemo(
    () => [...filenameHits, ...contentHits],
    [filenameHits, contentHits],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, folder]);

  if (!open) return null;

  const chooseHit = (hit: SearchHit) => {
    const entry = hit.entry ?? {
      name: hit.name,
      relativePath: hit.relativePath,
      path: hit.path,
    };
    onSelectFile(entry);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        allHits.length === 0 ? 0 : Math.min(prev + 1, allHits.length - 1),
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && allHits[activeIndex]) {
      e.preventDefault();
      chooseHit(allHits[activeIndex]);
    }
  };

  return (
    <div
      className="palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="快速切換與全文搜尋"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="palette-modal" onKeyDown={handleKeyDown}>
        <div className="palette-input-row">
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            placeholder="輸入檔名快速切換，或至少 2 個字元搜尋內文..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="icon-btn" onClick={onClose}>
            Esc
          </button>
        </div>

        {!folder ? (
          <div className="palette-empty">
            <p>尚未開啟工作區資料夾，開啟後即可快速切換與全文搜尋。</p>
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
          <div className="palette-results">
            {allHits.length === 0 && !searching && (
              <div className="palette-empty">找不到符合「{query}」的檔案或內容</div>
            )}

            {filenameHits.length > 0 && (
              <div className="palette-section">檔名符合</div>
            )}
            {filenameHits.map((hit, idx) => (
              <button
                key={`fn-${hit.relativePath}`}
                type="button"
                className={`palette-item${idx === activeIndex ? ' active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => chooseHit(hit)}
              >
                <span className="palette-item-title">{hit.name}</span>
                <span className="palette-item-path">{hit.relativePath}</span>
              </button>
            ))}

            {query.trim().length >= 2 && (
              <div className="palette-section">
                內文符合 {searching ? '（搜尋中...）' : `（${contentHits.length}）`}
              </div>
            )}
            {contentHits.map((hit, i) => {
              const idx = filenameHits.length + i;
              return (
                <button
                  key={`ct-${hit.relativePath}-${hit.line}-${i}`}
                  type="button"
                  className={`palette-item${idx === activeIndex ? ' active' : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => chooseHit(hit)}
                >
                  <div className="palette-item-head">
                    <span className="palette-item-title">{hit.relativePath}</span>
                    <span className="palette-line-badge">L{hit.line}</span>
                  </div>
                  <span className="palette-snippet">{hit.snippet}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
