import { extractFrontmatter } from './markdown';

export function splitSlides(source: string): string[] {
  const { body } = extractFrontmatter(source);
  const lines = body.split(/\r?\n/);
  const slides: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let fenceMarker = '';

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      current.push(line);
      continue;
    }

    if (!inFence && /^\s*---\s*$/.test(line)) {
      const content = current.join('\n').trim();
      if (content) {
        slides.push(content);
      }
      current = [];
      continue;
    }

    current.push(line);
  }

  const tail = current.join('\n').trim();
  if (tail) {
    slides.push(tail);
  }

  return slides.length > 0 ? slides : [''];
}
