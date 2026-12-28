import type { FlatFileEntry } from './fileTree';

export interface SearchHit {
  name: string;
  relativePath: string;
  path?: string;
  line?: number;
  snippet?: string;
  matchType: 'filename' | 'content';
  entry?: FlatFileEntry;
}

export function filterFilesByName(
  files: FlatFileEntry[],
  query: string,
  limit = 30,
): SearchHit[] {
  const q = query.trim().toLowerCase();
  const matched = q
    ? files.filter((f) => f.relativePath.toLowerCase().includes(q))
    : files;

  return matched.slice(0, limit).map((entry) => ({
    name: entry.name,
    relativePath: entry.relativePath,
    path: entry.path,
    matchType: 'filename',
    entry,
  }));
}

export function findContentMatches(
  entry: FlatFileEntry,
  content: string,
  query: string,
  maxPerFile = 3,
): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const hits: SearchHit[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.toLowerCase().includes(q)) {
      hits.push({
        name: entry.name,
        relativePath: entry.relativePath,
        path: entry.path,
        line: i + 1,
        snippet: line.trim().slice(0, 120),
        matchType: 'content',
        entry,
      });
      if (hits.length >= maxPerFile) break;
    }
  }
  return hits;
}
