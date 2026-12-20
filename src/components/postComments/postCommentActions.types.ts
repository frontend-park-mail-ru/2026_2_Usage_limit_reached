import type { ListedPostComment, PostComment, PostCommentLikes, PostCommentMutationResult, PostCommentUpdate } from '@/modules/api/posts.types.ts';

export interface PostCommentActions {
  recheckAccess: (draft: string) => Promise<boolean | undefined>;
  send: (text: string, parentId?: string) => Promise<PostComment | undefined>;
  update: (id: string, data: PostCommentUpdate) => Promise<PostCommentMutationResult | undefined>;
  remove: (id: string) => Promise<boolean | undefined>;
  like: (id: string, liked: boolean) => Promise<PostCommentLikes | undefined>;
}

export type CommentRow = PostComment & Partial<Pick<ListedPostComment, 'can_edit' | 'can_delete'>>;
