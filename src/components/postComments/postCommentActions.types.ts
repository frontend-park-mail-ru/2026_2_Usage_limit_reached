import type { ListedPostComment, PostComment, PostCommentMutationResult, PostCommentUpdate } from '@/modules/api/posts.types.ts';

export interface PostCommentActions {
  send: (text: string, parentId?: string) => Promise<PostComment | undefined>;
  update: (id: string, data: PostCommentUpdate) => Promise<PostCommentMutationResult | undefined>;
  remove: (id: string) => Promise<boolean | undefined>;
}

export type CommentRow = PostComment & Partial<Pick<ListedPostComment, 'can_edit' | 'can_delete'>>;
