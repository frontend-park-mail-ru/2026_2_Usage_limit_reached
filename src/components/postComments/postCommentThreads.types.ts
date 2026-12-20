import type { PostComment } from '@/modules/api/posts.types.ts';

export interface ThreadReplyLayout {
  depth: 1 | 2;
  replyTo?: string;
}

export interface ThreadParent {
  depth: 0 | 1 | 2;
  name: string;
  deleted: boolean;
}

export interface ThreadCommentRow extends PostComment, Partial<ThreadReplyLayout> {
  thread_replies_count?: number;
}

export type CommentPageOrder = 'append' | 'front' | 'replace' | 'context';

export interface CommentContextTarget {
  id: string;
  onReady: (row: HTMLElement) => void;
  onError: (error: unknown) => void;
}

export interface CommentRows {
  renderPage: (list: Element, items: ThreadCommentRow[], readStarted: number, order?: CommentPageOrder) => boolean;
  showPreview: (list: Element, item: ThreadCommentRow) => void;
}
