import { useEffect, useMemo } from 'react';
import mermaid from 'mermaid';
import { renderMarkdown } from '../core/markdown';
import { isRelativeLocalImageSrc } from '../core/assets';
import type { MarkdownDocument, StorageAdapter } from '../storage/adapter';

interface PreviewProps {
  source: string;
  doc: MarkdownDocument;
  adapter: StorageAdapter;
  previewRef: React.RefObject<HTMLDivElement>;
  theme: 'light' | 'dark';
  onScroll?: () => void;
}

let renderSeq = 0;

export function Preview({
  source,
  doc,
  adapter,
  previewRef,
  theme,
  onScroll,
}: PreviewProps) {
  const html = useMemo(() => renderMarkdown(source), [source]);

  useEffect(() => {
    const container = previewRef.current;
    if (!container || !doc.path) return;

    const images = Array.from(container.querySelectorAll<HTMLImageElement>('img[src]'));
    let cancelled = false;

    for (const img of images) {
      const rawSrc = img.getAttribute('src') ?? '';
      if (!isRelativeLocalImageSrc(rawSrc)) continue;
      void adapter.resolveImageSrc(doc, rawSrc).then((dataUrl) => {
        if (!cancelled && dataUrl) {
          img.setAttribute('src', dataUrl);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [adapter, doc, html, previewRef]);

  useEffect(() => {
    const container = previewRef.current;
    if (!container) return;

    const blocks = Array.from(
      container.querySelectorAll<HTMLElement>('.mermaid-block[data-mermaid]'),
    );
    if (blocks.length === 0) return;

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: theme === 'dark' ? 'dark' : 'default',
    });

    let cancelled = false;

    const renderBlocks = async () => {
      for (const block of blocks) {
        if (cancelled) return;
        const encoded = block.dataset.mermaid;
        if (!encoded) continue;

        const id = `mermaid-svg-${++renderSeq}`;
        try {
          const code = decodeURIComponent(encoded);
          const { svg } = await mermaid.render(id, code);
          if (!cancelled) {
            block.classList.remove('mermaid-error-box');
            block.innerHTML = svg;
          }
        } catch (err) {
          if (!cancelled) {
            const msg = err instanceof Error ? err.message : String(err);
            block.classList.add('mermaid-error-box');
            block.innerHTML = '';
            const title = document.createElement('p');
            title.className = 'mermaid-error-title';
            title.textContent = 'Mermaid 語法錯誤（不影響其他內容）';
            const detail = document.createElement('pre');
            detail.className = 'mermaid-error-detail';
            detail.textContent = msg;
            block.append(title, detail);
          }
          const stale = document.getElementById(`d${id}`);
          stale?.remove();
        }
      }
    };

    void renderBlocks();

    return () => {
      cancelled = true;
    };
  }, [html, previewRef, theme]);

  return (
    <div ref={previewRef} className="preview-pane" onScroll={onScroll}>
      <article
        className="markdown-body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
