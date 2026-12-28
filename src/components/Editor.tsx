import { useEffect, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  drawSelection,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
} from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { oneDark } from '@codemirror/theme-one-dark';

interface EditorProps {
  value: string;
  theme: 'light' | 'dark';
  onChange: (nextValue: string) => void;
  onSave: () => void;
  onViewReady?: (view: EditorView | null) => void;
  onScroll?: () => void;
}

function wrapSelection(view: EditorView, marker: string): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const replacement = `${marker}${selected}${marker}`;
  view.dispatch({
    changes: { from, to, insert: replacement },
    selection: {
      anchor: from + marker.length,
      head: to + marker.length,
    },
  });
  return true;
}

const lightThemeExtension = EditorView.theme({
  '&': { height: '100%', fontSize: '15px', backgroundColor: '#ffffff', color: '#1e293b' },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily:
      '"JetBrains Mono", "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
    lineHeight: '1.65',
  },
  '.cm-content': { padding: '18px 0 40vh 0' },
  '.cm-gutters': {
    backgroundColor: '#f8fafc',
    borderRight: '1px solid #e2e8f0',
    color: '#94a3b8',
  },
});

const darkBaseExtension = [
  oneDark,
  EditorView.theme({
    '&': { height: '100%', fontSize: '15px' },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily:
        '"JetBrains Mono", "SFMono-Regular", Menlo, Monaco, Consolas, monospace',
      lineHeight: '1.65',
    },
    '.cm-content': { padding: '18px 0 40vh 0' },
  }),
];

export function Editor({
  value,
  theme,
  onChange,
  onSave,
  onViewReady,
  onScroll,
}: EditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onScrollRef = useRef(onScroll);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onScrollRef.current = onScroll;

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        indentOnInput(),
        bracketMatching(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        EditorView.lineWrapping,
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          {
            key: 'Mod-b',
            preventDefault: true,
            run: (view) => wrapSelection(view, '**'),
          },
          {
            key: 'Mod-i',
            preventDefault: true,
            run: (view) => wrapSelection(view, '*'),
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        themeCompartmentRef.current.of(
          theme === 'dark' ? darkBaseExtension : lightThemeExtension,
        ),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;
    onViewReady?.(view);

    const handleScroll = () => onScrollRef.current?.();
    view.scrollDOM.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      view.scrollDOM.removeEventListener('scroll', handleScroll);
      onViewReady?.(null);
      view.destroy();
      viewRef.current = null;
    };
    // 僅在元件掛載時建立一次 EditorView，外部文字與主題變更由下方 effect 同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        theme === 'dark' ? darkBaseExtension : lightThemeExtension,
      ),
    });
  }, [theme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={hostRef} className="editor-host" />;
}
