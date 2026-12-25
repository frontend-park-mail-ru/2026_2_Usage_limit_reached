import { request } from './request.ts';
import type {
  CreatedPost, FeedQuery, Post, PostCommentContext, PostCommentInput, PostCommentLikes,
  PostCommentListPage, PostCommentMutationResult, PostCommentsPage, PostCommentsSort, PostCommentUpdate,
  PostInput, PostLikes, PostResponse, PostsPage, PostsQuery, PostUpdate,
} from './posts.types.ts';

/**
 * Собирает параметры списка постов.
 * @param query
 */
const buildPostsQuery = ({ sort, cursor }: PostsQuery): URLSearchParams => {
  const params = new URLSearchParams({ sort });
  if (cursor !== null && cursor !== undefined) {
    params.set('cursor', cursor);
  }
  return params;
};

/**
 * Адрес одного поста.
 * @param id
 */
const postPath = (id: string): string => `/posts/${encodeURIComponent(id)}`;
const commentPath = (id: string): string => `/comments/${encodeURIComponent(id)}`;

/**
 * Получает страницу опубликованных постов текущего пользователя.
 * @param query
 * @throws {ApiError}
 */
export const getMyPosts = (query: PostsQuery) => request<PostsPage>(`/profile/me/posts?${buildPostsQuery(query)}`);

/**
 * Получает страницу общей ленты опубликованных постов.
 * @param query Сортировка, курсор, поиск и фильтры.
 * @throws {ApiError}
 */
export function getFeed(query: FeedQuery) {
  const params = buildPostsQuery(query);
  if (query.q) {
    params.set('q', query.q);
  }
  if (query.tag) {
    params.set('tag', query.tag);
  }
  if (query.attachment_type) {
    params.set('attachment_type', query.attachment_type);
  }
  if (query.accessible_only) {
    params.set('accessible_only', 'true');
  }
  return request<PostsPage>(`/feed?${params}`);
}

/** Получает опубликованные посты пользователя для публичного профиля. */
export const getPublicPosts = (username: string, query: PostsQuery) =>
  request<PostsPage>(`/users/${encodeURIComponent(username)}/posts?${buildPostsQuery(query)}`);

/**
 * Получает страницу черновиков текущего пользователя.
 * @param query
 * @throws {ApiError}
 */
export const getMyDrafts = (query: PostsQuery) => request<PostsPage>(`/profile/me/drafts?${buildPostsQuery(query)}`);

/**
 * Получает пост целиком.
 * @param id
 * @throws {ApiError}
 */
export async function getPost(id: string): Promise<Post> {
  const { author_access, ...post } = await request<PostResponse>(postPath(id));
  if (!author_access) {
    return post;
  }
  const { min_tier_id, access_schedule, publication_ends_at } = author_access;
  return { ...post, min_tier_id, access_schedule, publication_ends_at };
}

/** Записывает просмотр опубликованного поста текущим читателем. */
export const recordPostView = (id: string, signal: AbortSignal) =>
  request<void>(`${postPath(id)}/views`, { method: 'POST', responseType: 'empty', signal });

/** @throws {ApiError} */
export const getPostComments = (
  id: string,
  sort: PostCommentsSort,
  cursor: string | null,
  signal: AbortSignal,
) => request<PostCommentsPage>(
  `${postPath(id)}/comments?${buildPostsQuery({ sort, cursor })}`,
  { signal },
);

/** @throws {ApiError} */
export const getPostCommentReplies = (
  postId: string,
  rootCommentId: string,
  sort: PostCommentsSort,
  cursor: string | null,
  signal: AbortSignal,
) => request<PostCommentListPage>(
  `${postPath(postId)}/comments/${encodeURIComponent(rootCommentId)}/replies?${buildPostsQuery({ sort, cursor })}&limit=50`,
  { signal },
);

/** @throws {ApiError} */
export const getPostCommentContext = (
  postId: string,
  commentId: string,
  signal: AbortSignal,
) => request<PostCommentContext>(
  `${postPath(postId)}/comments/${encodeURIComponent(commentId)}/context`,
  { signal },
);

/** @throws {ApiError} */
export const createPostComment = (id: string, data: PostCommentInput) =>
  request<PostCommentMutationResult>(`${postPath(id)}/comments`, { method: 'POST', data });

/** @throws {ApiError} */
export const updatePostComment = (id: string, data: PostCommentUpdate) =>
  request<PostCommentMutationResult>(commentPath(id), { method: 'PUT', data });

/** @throws {ApiError} */
export const deletePostComment = (id: string) =>
  request<void>(commentPath(id), { method: 'DELETE', responseType: 'empty' });

/** @throws {ApiError} */
export const setPostCommentLike = (id: string, liked: boolean) =>
  request<PostCommentLikes>(`${commentPath(id)}/like`, { method: liked ? 'POST' : 'DELETE' });

/**
 * Создаёт пост.
 * @param data
 * @throws {ApiError}
 */
export const createPost = (data: PostInput) => request<CreatedPost>('/posts', { method: 'POST', data });

/**
 * Сохраняет изменения поста.
 * @param id
 * @param data
 * @throws {ApiError}
 */
export const updatePost = (id: string, data: PostUpdate) =>
  request<void>(postPath(id), { method: 'PUT', data, responseType: 'empty' });

/**
 * Удаляет пост.
 * @param id
 * @throws {ApiError}
 */
export const deletePost = (id: string) => request<void>(postPath(id), { method: 'DELETE', responseType: 'empty' });

/**
 * Ставит или снимает лайк.
 * @param id
 * @param liked
 * @throws {ApiError}
 */
export const setPostLike = (id: string, liked: boolean) =>
  request<PostLikes>(`${postPath(id)}/like`, { method: liked ? 'POST' : 'DELETE' });
