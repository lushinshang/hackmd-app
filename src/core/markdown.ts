import MarkdownIt, { type PluginSimple, type PluginWithParams } from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import anchor from 'markdown-it-anchor';
import taskLists from 'markdown-it-task-lists';
import container from 'markdown-it-container';
import footnote from 'markdown-it-footnote';
import { full as emoji } from 'markdown-it-emoji';
import hljs from 'highlight.js';
import katex from 'katex';
import DOMPurify from 'dompurify';

export interface FrontmatterResult {
  meta: Record<string, string>;
  body: string;
  lineOffset: number;
}

const ADMONITION_TYPES = ['info', 'success', 'warning', 'danger'] as const;
const ADMONITION_DEFAULT_TITLE: Record<(typeof ADMONITION_TYPES)[number], string> = {
  info: '提示',
  success: '完成',
  warning: '注意',
  danger: '警告',
};

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

export function extractFrontmatter(source: string): FrontmatterResult {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { meta: {}, body: source, lineOffset: 0 };
  }

  const rawYaml = match[1];
  const meta: Record<string, string> = {};
  for (const line of rawYaml.split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      meta[kv[1].trim()] = kv[2].trim().replace(/^['"]|['"]$/g, '');
    }
  }

  const consumedLines = match[0].split(/\r?\n/).length - (match[0].endsWith('\n') ? 1 : 0);
  return {
    meta,
    body: source.slice(match[0].length),
    lineOffset: consumedLines,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderFrontmatterCard(meta: Record<string, string>): string {
  const entries = Object.entries(meta);
  if (entries.length === 0) return '';
  const items = entries
    .map(
      ([key, value]) =>
        `<span class="fm-item"><strong class="fm-key">${escapeHtml(key)}</strong><span class="fm-value">${escapeHtml(value)}</span></span>`,
    )
    .join('');
  return `<div class="frontmatter-card" data-line="0">${items}</div>\n`;
}

function renderMathInline(latex: string): string {
  try {
    return katex.renderToString(latex, {
      displayMode: false,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return `<code class="math-error">${escapeHtml(latex)}</code>`;
  }
}

function renderMathBlock(latex: string): string {
  try {
    return `<div class="math-block">${katex.renderToString(latex, {
      displayMode: true,
      throwOnError: false,
      strict: false,
    })}</div>\n`;
  } catch {
    return `<pre class="math-error"><code>${escapeHtml(latex)}</code></pre>\n`;
  }
}

function registerKatexPlugin(md: MarkdownIt): void {
  // 行內數學公式 $...$
  md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '$') return false;
    // 避免把 $$...$$ 誤判成空的行內公式
    if (state.src[start + 1] === '$') return false;
    const prev = start > 0 ? state.src[start - 1] : '';
    if (prev === '\\') return false;

    let pos = start + 1;
    let found = false;
    while (pos < state.posMax) {
      if (state.src[pos] === '$' && state.src[pos - 1] !== '\\') {
        found = true;
        break;
      }
      pos += 1;
    }
    if (!found || pos === start + 1) return false;

    const content = state.src.slice(start + 1, pos).trim();
    if (!content) return false;

    if (!silent) {
      const token = state.push('math_inline', 'math', 0);
      token.markup = '$';
      token.content = content;
    }
    state.pos = pos + 1;
    return true;
  });

  // 區塊數學公式 $$...$$
  md.block.ruler.after('blockquote', 'math_block', (state, startLine, endLine, silent) => {
    const startPos = state.bMarks[startLine] + state.tShift[startLine];
    const startMax = state.eMarks[startLine];
    const firstLine = state.src.slice(startPos, startMax).trim();
    if (!firstLine.startsWith('$$')) return false;

    if (silent) return true;

    let nextLine = startLine;
    let content = '';

    // 單行 $$...$$
    if (firstLine.length > 2 && firstLine.endsWith('$$')) {
      content = firstLine.slice(2, -2).trim();
      nextLine = startLine + 1;
    } else {
      const lines: string[] = [];
      const firstRest = firstLine.slice(2);
      if (firstRest.trim()) lines.push(firstRest);

      let foundClose = false;
      nextLine = startLine + 1;
      while (nextLine < endLine) {
        const linePos = state.bMarks[nextLine] + state.tShift[nextLine];
        const lineMax = state.eMarks[nextLine];
        const lineText = state.src.slice(linePos, lineMax);
        if (lineText.trim().endsWith('$$')) {
          const beforeClose = lineText.trim().slice(0, -2);
          if (beforeClose.trim()) lines.push(beforeClose);
          foundClose = true;
          nextLine += 1;
          break;
        }
        lines.push(lineText);
        nextLine += 1;
      }
      if (!foundClose) return false;
      content = lines.join('\n').trim();
    }

    const token = state.push('math_block', 'math', 0);
    token.block = true;
    token.content = content;
    token.map = [startLine, nextLine];
    state.line = nextLine;
    return true;
  });

  md.renderer.rules.math_inline = (tokens, idx) => renderMathInline(tokens[idx].content);
  md.renderer.rules.math_block = (tokens, idx) => renderMathBlock(tokens[idx].content);
}

function registerContainers(md: MarkdownIt): void {
  for (const type of ADMONITION_TYPES) {
    md.use(container as unknown as PluginWithParams, type, {
      validate(params: string) {
        return params.trim().startsWith(type);
      },
      render(tokens: Token[], idx: number) {
        const token = tokens[idx];
        if (token.nesting === 1) {
          const rest = token.info.trim().slice(type.length).trim();
          const title = rest || ADMONITION_DEFAULT_TITLE[type];
          const lineAttr = token.map ? ` data-line="${token.map[0]}"` : '';
          return `<div class="admonition admonition-${type}"${lineAttr}><p class="admonition-title">${escapeHtml(title)}</p>\n`;
        }
        return '</div>\n';
      },
    });
  }
}

function injectLineNumbers(md: MarkdownIt): void {
  const defaultRules = [
    'paragraph_open',
    'heading_open',
    'blockquote_open',
    'table_open',
    'bullet_list_open',
    'ordered_list_open',
    'list_item_open',
    'hr',
  ];

  for (const ruleName of defaultRules) {
    const original =
      md.renderer.rules[ruleName] ??
      ((tokens, idx, options, _env, self) =>
        self.renderToken(tokens, idx, options));

    md.renderer.rules[ruleName] = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const lineOffset = typeof env?.lineOffset === 'number' ? env.lineOffset : 0;
      if (token.map && token.level === 0) {
        token.attrSet('data-line', String(token.map[0] + lineOffset));
      }
      return original(tokens, idx, options, env, self);
    };
  }

  const originalFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const lineOffset = typeof env?.lineOffset === 'number' ? env.lineOffset : 0;
    const lineNum = token.map ? token.map[0] + lineOffset : null;
    const lineAttr = lineNum !== null ? ` data-line="${lineNum}"` : '';
    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';

    if (lang === 'mermaid') {
      const code = token.content.trim();
      const encoded = encodeURIComponent(code);
      return `<div class="mermaid-block"${lineAttr} data-mermaid="${encoded}"><pre class="mermaid-source"><code>${escapeHtml(code)}</code></pre></div>\n`;
    }

    const html = originalFence
      ? originalFence(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
    return html.replace('<pre>', `<pre${lineAttr}>`);
  };
}

function buildTocHtml(tokens: Token[]): string {
  const headings: Array<{ level: number; text: string; slug: string }> = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type === 'heading_open') {
      const level = Number(token.tag.slice(1));
      const inlineToken = tokens[i + 1];
      if (inlineToken && inlineToken.type === 'inline') {
        const text = inlineToken.content.trim();
        if (text) {
          headings.push({ level, text, slug: slugifyHeading(text) });
        }
      }
    }
  }

  if (headings.length === 0) {
    return '<nav class="toc-block"><p class="toc-empty">（尚無標題可建立目錄）</p></nav>';
  }

  const items = headings
    .map(
      (h) =>
        `<li class="toc-item toc-level-${h.level}"><a href="#${escapeHtml(h.slug)}">${escapeHtml(h.text)}</a></li>`,
    )
    .join('');
  return `<nav class="toc-block" aria-label="目錄"><p class="toc-title">目錄</p><ul class="toc-list">${items}</ul></nav>`;
}

function createMarkdownInstance(): MarkdownIt {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    breaks: true,
    typographer: false,
    highlight(str: string, lang: string): string {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return `<code class="hljs language-${escapeHtml(lang)}">${hljs.highlight(str, { language: lang, ignoreIllegals: true }).value}</code>`;
        } catch {
          // fallback below
        }
      }
      return `<code class="hljs">${escapeHtml(str)}</code>`;
    },
  });

  md.use(anchor, {
    slugify: slugifyHeading,
  });
  md.use(taskLists, { enabled: true, label: true });
  md.use(footnote as unknown as PluginSimple);
  md.use(emoji);
  registerKatexPlugin(md);
  registerContainers(md);
  injectLineNumbers(md);

  return md;
}

const mdInstance = createMarkdownInstance();

export function renderMarkdown(source: string): string {
  const { meta, body, lineOffset } = extractFrontmatter(source);
  const env = { lineOffset };
  const tokens = mdInstance.parse(body, env);
  const rawBody = mdInstance.renderer.render(tokens, mdInstance.options, env);

  const withToc = rawBody.replace(
    /<p([^>]*)>\s*\[TOC\]\s*<\/p>/gi,
    (_m, attrs: string) => buildTocHtml(tokens).replace('<nav ', `<nav${attrs} `),
  );

  const fullHtml = renderFrontmatterCard(meta) + withToc;

  return DOMPurify.sanitize(fullHtml, {
    FORBID_TAGS: ['style'],
    ADD_TAGS: [
      'math',
      'semantics',
      'mrow',
      'mi',
      'mo',
      'mn',
      'msup',
      'msub',
      'msubsup',
      'mfrac',
      'msqrt',
      'mroot',
      'mover',
      'munder',
      'munderover',
      'mtable',
      'mtr',
      'mtd',
      'mtext',
      'mspace',
      'annotation',
      'svg',
      'path',
      'line',
    ],
    ADD_ATTR: [
      'data-line',
      'data-mermaid',
      'target',
      'rel',
      'checked',
      'disabled',
      'aria-hidden',
      'aria-label',
      'role',
      'xmlns',
      'viewBox',
      'preserveAspectRatio',
      'd',
      'fill',
      'stroke',
      'stroke-width',
      'style',
      'encoding',
      'mathvariant',
      'accent',
      'accentunder',
      'stretchy',
      'fence',
      'separator',
      'lspace',
      'rspace',
      'columnalign',
      'rowalign',
    ],
  });
}
