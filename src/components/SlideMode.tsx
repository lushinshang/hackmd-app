import { useEffect, useMemo, useRef, useState } from 'react';
import { Preview } from './Preview';
import { splitSlides } from '../core/slides';
import type { MarkdownDocument, StorageAdapter } from '../storage/adapter';

interface SlideModeProps {
  open: boolean;
  doc: MarkdownDocument;
  adapter: StorageAdapter;
  theme: 'light' | 'dark';
  onClose: () => void;
}

export function SlideMode({
  open,
  doc,
  adapter,
  theme,
  onClose,
}: SlideModeProps) {
  const slides = useMemo(() => splitSlides(doc.content), [doc.content]);
  const [index, setIndex] = useState(0);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setIndex((prev) => Math.min(prev, Math.max(0, slides.length - 1)));
    }
  }, [open, slides.length]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === 'PageDown' ||
        e.key === ' '
      ) {
        e.preventDefault();
        setIndex((prev) => Math.min(prev + 1, slides.length - 1));
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowUp' ||
        e.key === 'PageUp'
      ) {
        e.preventDefault();
        setIndex((prev) => Math.max(prev - 1, 0));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIndex(slides.length - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, slides.length]);

  useEffect(() => {
    if (previewRef.current) {
      previewRef.current.scrollTop = 0;
    }
  }, [index]);

  if (!open) return null;

  const currentSlide = slides[index] ?? '';
  const progress = slides.length > 0 ? ((index + 1) / slides.length) * 100 : 0;

  return (
    <div className="slide-overlay" role="dialog" aria-modal="true" aria-label="簡報模式">
      <div className="slide-topbar">
        <span className="slide-doc-title">{doc.name}</span>
        <button type="button" onClick={onClose}>
          離開簡報（Esc）
        </button>
      </div>

      <div className="slide-stage">
        <div className="slide-card">
          <Preview
            source={currentSlide}
            doc={doc}
            adapter={adapter}
            previewRef={previewRef}
            theme={theme}
          />
        </div>
      </div>

      <div className="slide-controls">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => setIndex((prev) => Math.max(prev - 1, 0))}
        >
          ← 上一頁
        </button>
        <span className="slide-counter">
          {index + 1} / {slides.length}
        </span>
        <button
          type="button"
          disabled={index >= slides.length - 1}
          onClick={() => setIndex((prev) => Math.min(prev + 1, slides.length - 1))}
        >
          下一頁 →
        </button>
      </div>

      <div className="slide-progress-track">
        <div className="slide-progress-bar" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}
