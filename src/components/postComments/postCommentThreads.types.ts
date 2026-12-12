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

export interface CommentRows {
  renderPage: (list: Element, items: PostComment[], replyTo?: string) => void;
  showPreview: (list: Element, item: PostComment, replyTo?: string) => void;
}
