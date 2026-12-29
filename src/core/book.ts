import type { FlatFileEntry } from './fileTree';

export interface BookChapter {
  title: string;
  relativePath: string;
  entry?: FlatFileEntry;
}

function normalizeRelativePath(raw: string): string {
  return raw.trim().replace(/^\.\//, '').replace(/\\/g, '/');
}

export function buildBookChaptersFromFiles(
  files: FlatFileEntry[],
): BookChapter[] {
  return [...files]
    .filter((f) => f.name.toLowerCase() !== 'summary.md')
    .sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath, 'zh-Hant', { numeric: true }),
    )
    .map((entry) => ({
      title: entry.name.replace(/\.(md|markdown|txt|srt)$/i, ''),
      relativePath: entry.relativePath,
      entry,
    }));
}

export function parseSummaryMarkdown(
  summaryContent: string,
  files: FlatFileEntry[],
): BookChapter[] {
  const byPath = new Map<string, FlatFileEntry>();
  for (const file of files) {
    byPath.set(normalizeRelativePath(file.relativePath), file);
  }

  const chapters: BookChapter[] = [];
  const linkRegex = /\[([^\]]+)\]\(([^)\s]+)\)/g;

  for (const line of summaryContent.split(/\r?\n/)) {
    if (!/^\s*[-*+]\s+/.test(line)) continue;
    let match: RegExpExecArray | null;
    linkRegex.lastIndex = 0;
    while ((match = linkRegex.exec(line)) !== null) {
      const title = match[1].trim();
      const rawTarget = match[2].trim();
      if (/^(https?:|mailto:|#)/i.test(rawTarget)) continue;
      const cleanPath = normalizeRelativePath(rawTarget.split('#')[0]);
      if (!cleanPath || cleanPath.includes('..')) continue;
      chapters.push({
        title,
        relativePath: cleanPath,
        entry: byPath.get(cleanPath),
      });
    }
  }

  return chapters;
}
