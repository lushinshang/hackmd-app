import { useMemo, useState } from 'react';
import {
  buildFileTree,
  type FileTreeNode,
  type FlatFileEntry,
} from '../core/fileTree';
import type { WorkspaceFolder } from '../storage/adapter';

interface SidebarProps {
  folder: WorkspaceFolder | null;
  activePath?: string;
  activeName: string;
  onOpenFolder: () => void;
  onRefreshFolder: () => void;
  onCreateFile: () => void;
  onSelectFile: (file: FlatFileEntry) => void;
}

interface TreeBranchProps {
  nodes: FileTreeNode[];
  depth: number;
  expanded: Set<string>;
  onToggleDir: (relPath: string) => void;
  activePath?: string;
  activeName: string;
  onSelectFile: (file: FlatFileEntry) => void;
}

function TreeBranch({
  nodes,
  depth,
  expanded,
  onToggleDir,
  activePath,
  activeName,
  onSelectFile,
}: TreeBranchProps) {
  return (
    <ul className="tree-list">
      {nodes.map((node) => {
        const paddingLeft = 10 + depth * 14;
        if (node.kind === 'dir') {
          const isOpen = expanded.has(node.relativePath);
          return (
            <li key={node.relativePath}>
              <button
                type="button"
                className="tree-row tree-dir"
                style={{ paddingLeft }}
                onClick={() => onToggleDir(node.relativePath)}
              >
                <span className="tree-caret">{isOpen ? '▾' : '▸'}</span>
                <span className="tree-label">{node.name}</span>
              </button>
              {isOpen && node.children && node.children.length > 0 && (
                <TreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  expanded={expanded}
                  onToggleDir={onToggleDir}
                  activePath={activePath}
                  activeName={activeName}
                  onSelectFile={onSelectFile}
                />
              )}
            </li>
          );
        }

        const isActive = Boolean(
          node.entry &&
            ((activePath && node.entry.path === activePath) ||
              (!activePath && node.entry.name === activeName)),
        );

        return (
          <li key={node.relativePath}>
            <button
              type="button"
              className={`tree-row tree-file${isActive ? ' active' : ''}`}
              style={{ paddingLeft: paddingLeft + 14 }}
              onClick={() => node.entry && onSelectFile(node.entry)}
              title={node.relativePath}
            >
              <span className="tree-label">{node.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Sidebar({
  folder,
  activePath,
  activeName,
  onOpenFolder,
  onRefreshFolder,
  onCreateFile,
  onSelectFile,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const tree = useMemo(
    () => (folder ? buildFileTree(folder.files) : []),
    [folder],
  );

  const handleToggleDir = (relPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) {
        next.delete(relPath);
      } else {
        next.add(relPath);
      }
      return next;
    });
  };

  return (
    <aside className="sidebar" aria-label="資料夾工作區">
      <div className="sidebar-header">
        <span className="sidebar-title" title={folder?.rootPath ?? folder?.name}>
          {folder ? folder.name : '尚未開啟資料夾'}
        </span>
        {folder && (
          <div className="sidebar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={onCreateFile}
              title="在資料夾內新建筆記"
            >
              ＋
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onRefreshFolder}
              title="重新整理清單"
            >
              ↻
            </button>
          </div>
        )}
      </div>

      {!folder ? (
        <div className="sidebar-empty">
          <p>開啟本機筆記資料夾，即可快速切換多個 `.md` 檔。</p>
          <button type="button" className="primary" onClick={onOpenFolder}>
            開啟資料夾
          </button>
        </div>
      ) : tree.length === 0 ? (
        <div className="sidebar-empty">
          <p>此資料夾內目前沒有 Markdown 檔案。</p>
          <button type="button" onClick={onCreateFile}>
            建立第一篇筆記
          </button>
        </div>
      ) : (
        <div className="sidebar-scroll">
          <TreeBranch
            nodes={tree}
            depth={0}
            expanded={expanded}
            onToggleDir={handleToggleDir}
            activePath={activePath}
            activeName={activeName}
            onSelectFile={onSelectFile}
          />
        </div>
      )}
    </aside>
  );
}
