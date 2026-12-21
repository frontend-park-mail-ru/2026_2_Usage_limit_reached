import type { Post, PostPreview } from '@/modules/api/posts.types.ts';
import type { NavigationPath } from '@/app/paths.ts';
import { formatDraftDate, formatPostDate } from '@/utils/helpers/posts.ts';
import { formatCompactCount } from '@/utils/helpers/compactCount.ts';
import { htmlToText } from '@/modules/sanitize/sanitize.ts';
import { DRAFT_MENU_ITEMS } from './postCard.constants.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';

/** Собирает данные карточки из свежего ответа страницы поста. */
export function postToPreview(post: Post, commentsCount: number | undefined): PostPreview {
  return {
    ...post,
    body_preview: post.body,
    published_or_updated_at: post.published_at,
    comments_count: commentsCount,
  };
}

/**
 * Данные карточки поста или черновика.
 * @param item
 * @param href Адрес открытия карточки.
 * @param isDraft
 */
export function buildPostCard(item: PostPreview, href: NavigationPath, isDraft = false) {
  const date = item.published_or_updated_at ?? '';
  return {
    id: item.id,
    href,
    preview: item.locked ? '' : htmlToText(item.body_preview),
    coverUrl: item.cover_url ? getAttachmentUrl(item.cover_url) : null,
    title: item.title,
    locked: item.locked,
    isDraft,
    likesCount: item.likes_count,
    likesCountLabel: formatCompactCount(item.likes_count ?? 0),
    liked: item.liked_by_user,
    hasLikesCount: item.likes_count !== undefined,
    commentsCount: item.comments_count,
    hasCommentsCount: item.comments_count !== undefined,
    date,
    dateLabel: date ? (isDraft ? formatDraftDate(date) : formatPostDate(date)) : '',
    menuId: `draft-menu-${item.id}`,
    menuItems: DRAFT_MENU_ITEMS,
  };
}
