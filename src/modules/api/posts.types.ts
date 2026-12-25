import type { AttachmentType, PostAttachment } from './attachments.ts';

export type PostStatus = 'draft' | 'published' | 'archived';

export type PostsSort = 'new' | 'old' | 'popular';

export interface PostAuthor {
  id: string;
  username: string;
  nickname: string;
  avatar_url?: string | null;
}

export interface PostAccessRestriction {
  reason: 'subscription_required' | 'upgrade_required' | 'no_eligible_tier';
  required_tier: { id: string; name: string; status: 'open' | 'archived' };
  current_tier: { id: string; name: string } | null;
  lowest_available_price_minor: number | null;
  currency: string;
}

export interface PostPreview {
  id: string;
  author: PostAuthor;
  locked: boolean;
  title: string;
  body_preview: string;
  offline_cache_until?: string | null;
  cover_url?: string | null;
  likes_count: number;
  comments_count?: number;
  liked_by_user: boolean;
  published_or_updated_at: string | null;
}

export interface PostsPage {
  items: PostPreview[];
  next_cursor: string | null;
}

export type PostCommentsSort = 'popular' | 'new' | 'old';

export interface PostCommentLikes {
  likes_count: number;
  liked_by_me: boolean;
}

export interface PostComment extends PostCommentLikes {
  id: string;
  parent_id: string | null;
  author: PostAuthor | null;
  text: string;
  created_at: string;
  updated_at: string;
  deleted: boolean;
  has_replies: boolean;
  replies_count: number;
}

export interface ListedPostComment extends PostComment {
  can_edit: boolean;
  can_delete: boolean;
}

export interface PostCommentListPage {
  items: ListedPostComment[];
  next_cursor: string | null;
}

export interface ListedRootComment extends ListedPostComment {
  parent_id: null;
  thread_replies_count: number;
}

export interface PostCommentsPage extends PostCommentListPage {
  items: ListedRootComment[];
  total_count: number;
}

export interface PostCommentContext {
  root: ListedRootComment;
  ancestors: ListedPostComment[];
  comment: ListedPostComment;
  depth: number;
  reply_to: { author: Pick<PostAuthor, 'nickname'> | null } | null;
}

export interface PostCommentInput {
  text: string;
  parent_id?: string | null;
}

export interface PostCommentUpdate {
  text: string;
  last_updated_at: string;
}

export interface PostCommentMutationResult {
  id: string;
  post_id: string;
  user_id: string;
  parent_id: string | null;
  text: string;
  created_at: string;
  updated_at: string;
}

export interface PostsQuery {
  sort: PostsSort;
  cursor?: string | null;
}

export interface FeedQuery extends PostsQuery {
  q?: string;
  tag?: string;
  attachment_type?: 'any' | AttachmentType;
  accessible_only?: boolean;
}

export interface PostAccessStage {
  starts_at: string;
  min_tier_id: string | null;
}

export interface Post {
  id: string;
  author: PostAuthor;
  title: string;
  body: string;
  offline_cache_until?: string | null;
  attachments?: PostAttachment[];
  cover_url?: string | null;
  min_tier_id?: string | null;
  access_schedule?: PostAccessStage[];
  publication_ends_at?: string | null;
  status: PostStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  locked: boolean;
  access_restriction?: PostAccessRestriction | null;
  likes_count: number;
  liked_by_user: boolean;
}

export interface PostResponse extends Post {
  author_access?: Required<Pick<Post, 'min_tier_id' | 'access_schedule' | 'publication_ends_at'>>;
}

export interface PostInput {
  title: string;
  body: string;
  status: PostStatus;
  cover_id?: string | null;
  min_tier_id?: string | null;
  access_schedule?: PostAccessStage[];
  publication_ends_at?: string | null;
}

export interface PostUpdate extends PostInput {
  last_updated_at: string;
}

export interface CreatedPost {
  id: string;
}

export interface PostLikes {
  likes_count: number;
  liked_by_user: boolean;
}
