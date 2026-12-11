import type { PostComment } from '@/modules/api/posts.types.ts';

export interface CommentRows {
  renderPage: (list: Element, items: PostComment[], replyTo?: string) => void;
  showPreview: (list: Element, item: PostComment, replyTo?: string) => void;
}
