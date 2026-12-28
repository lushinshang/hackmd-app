export interface FlatFileEntry {
  name: string;
  relativePath: string;
  path?: string;
  handle?: FileSystemFileHandle;
}

export interface FileTreeNode {
  kind: 'dir' | 'file';
  name: string;
  relativePath: string;
  children?: FileTreeNode[];
  entry?: FlatFileEntry;
}

function sortNodes(nodes: FileTreeNode[]): FileTreeNode[] {
  return nodes
    .sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === 'dir' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, 'zh-Hant', { numeric: true });
    })
    .map((node) =>
      node.children ? { ...node, children: sortNodes(node.children) } : node,
    );
}

export function buildFileTree(entries: FlatFileEntry[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  for (const entry of entries) {
    const parts = entry.relativePath.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    let currentLevel = root;
    let accumPath = '';

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const isFile = i === parts.length - 1;
      accumPath = accumPath ? `${accumPath}/${part}` : part;

      if (isFile) {
        currentLevel.push({
          kind: 'file',
          name: part,
          relativePath: accumPath,
          entry,
        });
      } else {
        let dirNode = currentLevel.find(
          (n) => n.kind === 'dir' && n.name === part,
        );
        if (!dirNode) {
          dirNode = {
            kind: 'dir',
            name: part,
            relativePath: accumPath,
            children: [],
          };
          currentLevel.push(dirNode);
        }
        currentLevel = dirNode.children!;
      }
    }
  }

  return sortNodes(root);
}
