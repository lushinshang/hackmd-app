const ALLOWED_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif']);

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
};

export function getImageExtension(name: string, mimeType = ''): string | null {
  const fromName = name.split('.').pop()?.toLowerCase();
  if (fromName && name.includes('.') && ALLOWED_EXTS.has(fromName)) {
    return fromName;
  }
  const fromMime = MIME_TO_EXT[mimeType.toLowerCase()];
  if (fromMime && ALLOWED_EXTS.has(fromMime)) {
    return fromMime;
  }
  return null;
}

export function isSupportedImageFile(name: string, mimeType = ''): boolean {
  return getImageExtension(name, mimeType) !== null;
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
    '-',
    String(date.getMilliseconds()).padStart(3, '0'),
  ].join('');
}

export function buildAssetFilename(
  originalName: string,
  mimeType = '',
  date: Date = new Date(),
): string {
  const ext = getImageExtension(originalName, mimeType) ?? 'png';
  const baseName = originalName
    .split(/[/\\]/)
    .pop()
    ?.replace(/\.[^.]+$/, '') ?? 'image';
  const safeBase =
    baseName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'image';

  return `${formatTimestamp(date)}-${safeBase}.${ext}`;
}

export function isRelativeLocalImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^(https?:|data:|blob:|asset:|\/\/|\/)/i.test(trimmed)) return false;
  if (trimmed.includes('..')) return false;
  const clean = trimmed.split('?')[0].split('#')[0];
  const ext = clean.split('.').pop()?.toLowerCase() ?? '';
  return ALLOWED_EXTS.has(ext);
}

export function buildImageMarkdown(alt: string, src: string): string {
  const safeAlt = alt.replace(/[\[\]]/g, '').trim() || 'image';
  return `![${safeAlt}](${src})`;
}
