/// <reference types="vite/client" />

declare module 'markdown-it-task-lists' {
  import type MarkdownIt from 'markdown-it';
  interface TaskListsOptions {
    enabled?: boolean;
    label?: boolean;
    labelAfter?: boolean;
  }
  const taskLists: MarkdownIt.PluginWithOptions<TaskListsOptions>;
  export default taskLists;
}

declare module 'markdown-it-emoji' {
  import type MarkdownIt from 'markdown-it';
  export interface EmojiOptions {
    defs?: Record<string, string>;
    enabled?: string[];
    shortcuts?: Record<string, string | string[]>;
  }
  export const full: MarkdownIt.PluginWithOptions<EmojiOptions>;
  export const light: MarkdownIt.PluginWithOptions<EmojiOptions>;
  export const bare: MarkdownIt.PluginWithOptions<EmojiOptions>;
}
