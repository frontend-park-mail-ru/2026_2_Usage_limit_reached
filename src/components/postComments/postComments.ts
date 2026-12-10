import template from './postComments.hbs';
import commentRows from './commentRows.hbs';
import { SKELETON_ROWS, SORT_OPTIONS } from './postComments.constants.ts';
import { getPostComments } from '@/modules/api/posts.ts';
import type { PostComment, PostCommentsSort } from '@/modules/api/posts.types.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { SortMenu } from '@/components/sortMenu/sortMenu.ts';
import { bindPostCommentForm } from '@/components/postCommentForm/postCommentForm.ts';
import { ROUTES } from '@/app/paths.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatPostDate } from '@/utils/helpers/posts.ts';
import './postComments.css';

export function bindPostComments(
  root: HTMLElement,
  postId: string,
  canComment: boolean,
  sendComment: (text: string) => Promise<PostComment | undefined>,
): () => void {
  const mount = requireElement<HTMLElement>(root, '[data-post-comments]');
  const loginHref = `${ROUTES.login}?${new URLSearchParams({ comment_post: postId })}`;
  mount.innerHTML = template({
    currentLabel: SORT_OPTIONS[0].label, options: SORT_OPTIONS, skeletonRows: SKELETON_ROWS,
    canComment, loginHref,
  });
  const content = requireElement(mount, '[data-comments-content]');
  const list = requireElement(mount, '[data-comments-list]');
  const count = requireElement<HTMLElement>(mount, '[data-comments-count]');
  const sorter = requireElement<HTMLElement>(mount, '[data-comments-sort]');
  const skeleton = requireElement<HTMLElement>(mount, '[data-comments-skeleton]');
  const empty = requireElement<HTMLElement>(mount, '[data-comments-empty]');
  const error = requireElement<HTMLElement>(mount, '[data-comments-error]');
  const more = requireElement<HTMLButtonElement>(mount, '[data-comments-more]');
  const retry = requireElement<HTMLButtonElement>(mount, '[data-comments-retry]');
  const seen = new Set<string>();
  const postedRows = new Map<string, HTMLElement>();
  let sort: PostCommentsSort = SORT_OPTIONS[0].value;
  let cursor: string | null = null;
  let currentRequest: AbortController | undefined;

  const renderRows = (items: PostComment[]) => commentRows({
    comments: items.map((item) => ({
      ...item,
      avatarUrl: item.author?.avatar_url ?? AVATAR_PLACEHOLDER,
      dateLabel: formatPostDate(item.created_at),
    })),
  });

  const load = async () => {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    skeleton.hidden = cursor !== null;
    empty.hidden = error.hidden = true;
    more.hidden = cursor === null;
    more.disabled = true;
    content.setAttribute('aria-busy', 'true');
    try {
      const page = await getPostComments(postId, sort, cursor, request.signal);
      if (request.signal.aborted) {
        return;
      }
      if (!Array.isArray(page?.items) || !Number.isSafeInteger(page.total_count)
        || page.total_count < 0 || (page.next_cursor !== null && (typeof page.next_cursor !== 'string'
          || !page.next_cursor || page.next_cursor === cursor))) {
        throw new Error('Invalid comments page');
      }
      const uniqueItems = new Map(page.items.map((item) => [item.id, item]));
      const comments = [...uniqueItems.values()].filter(({ id }) => !seen.has(id));
      list.insertAdjacentHTML('beforeend', renderRows(comments));
      comments.forEach(({ id }) => {
        seen.add(id);
        postedRows.get(id)?.remove();
        postedRows.delete(id);
      });
      list.append(...postedRows.values());
      cursor = page.next_cursor;
      const hasRows = list.childElementCount > 0;
      count.textContent = String(page.total_count);
      count.hidden = sorter.hidden = !hasRows;
      empty.hidden = hasRows || cursor !== null;
      more.hidden = cursor === null;
    } catch {
      if (!request.signal.aborted) {
        error.hidden = false;
        more.hidden = true;
      }
    } finally {
      if (!request.signal.aborted) {
        skeleton.hidden = true;
        more.disabled = false;
        content.setAttribute('aria-busy', 'false');
      }
    }
  };

  const reload = () => {
    cursor = null;
    seen.clear();
    list.replaceChildren(...postedRows.values());
    void load();
  };
  const menu = new SortMenu(requireElement(mount, '.sort-menu'), (selected) => {
    const option = SORT_OPTIONS.find(({ value }) => value === selected);
    if (!option) {
      return;
    }
    sort = option.value;
    reload();
  });
  const onPosted = (comment: PostComment) => {
    list.insertAdjacentHTML('beforeend', renderRows([comment]));
    postedRows.set(comment.id, requireElement<HTMLElement>(list, ':scope > li:last-child'));
    reload();
  };
  const unbindForm = canComment
    ? bindPostCommentForm(requireElement<HTMLFormElement>(mount, '[data-post-comment-form]'), sendComment, onPosted)
    : undefined;
  more.onclick = retry.onclick = () => { void load(); };
  void load();
  return () => {
    currentRequest?.abort();
    menu.destroy();
    unbindForm?.();
    more.onclick = retry.onclick = null;
  };
}
