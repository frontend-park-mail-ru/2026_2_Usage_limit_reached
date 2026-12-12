import template from './postComments.hbs';
import commentRows from './commentRows.hbs';
import { bindCommentThreads, repliesLabel } from './postCommentThreads.ts';
import { bindPostCommentActions } from './postCommentActions.ts';
import { bindPostCommentLikes } from './postCommentLikes.ts';
import type { CommentRow, PostCommentActions } from './postCommentActions.types.ts';
import type { ThreadCommentRow, ThreadReplyPreview } from './postCommentThreads.types.ts';
import { COMMENT_DELETE_ACTION, COMMENT_EDIT_ACTION, SKELETON_ROWS, SORT_OPTIONS } from './postComments.constants.ts';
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
  actions: PostCommentActions,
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

  let sort: PostCommentsSort = SORT_OPTIONS[0].value;
  let cursor: string | null = null;
  let loadedPages = 0;
  let currentRequest: AbortController | undefined;

  const reopen = new Map<string, number>();
  let replyPreview: ThreadReplyPreview | undefined;
  const renderRows = (items: (CommentRow & ThreadCommentRow)[]) => commentRows({
    canComment,
    comments: items.map((item) => ({
      ...item,
      repliesLabel: repliesLabel(item.thread_replies_count ?? 0),
      menuId: `comment-menu-${item.id}`,
      menuItems: canComment ? [
        ...(item.can_edit === true ? [COMMENT_EDIT_ACTION] : []),
        ...(item.can_delete === true ? [COMMENT_DELETE_ACTION] : []),
      ] : [],
      avatarUrl: item.author?.avatar_url ?? AVATAR_PLACEHOLDER,
      dateLabel: formatPostDate(item.created_at),
    })),
  });

  const renderPage = (target: Element, items: ThreadCommentRow[]) => {
    const ids = new Set([...target.children].map((row) => row.getAttribute('data-comment-id')));
    const previews = target.querySelectorAll<HTMLElement>(':scope > [data-comment-preview]');
    previews.forEach((row) => ids.delete(row.getAttribute('data-comment-id')));
    const uniqueItems = new Map(items.map((item) => [item.id, item]));
    const comments = [...uniqueItems.values()].filter(({ id }) => !ids.has(id));
    const start = target.childElementCount;
    target.insertAdjacentHTML('beforeend', renderRows(comments));
    const appended = [...target.children].slice(start);
    for (const row of previews) {
      const confirmed = appended.find((item) => item.getAttribute('data-comment-id') === row.dataset.commentId);
      if (confirmed) {
        const header = confirmed.querySelector(':scope > .post-comments__comment > .post-comments__comment-header');
        if (!header) {
          if (row.querySelector('[data-post-comment-form]')) {
            commentForm?.reset();
          }
          row.remove();
          continue;
        }
        row.querySelector(':scope > .post-comments__comment > .post-comments__comment-header')?.replaceWith(header);
        row.removeAttribute('data-comment-preview');
        confirmed.replaceWith(row);
      } else {
        target.append(row);
      }
    }
  };
  const showPreview = (target: Element, comment: ThreadCommentRow) => {
    target.insertAdjacentHTML('beforeend', renderRows([comment]));
    requireElement(target, ':scope > li:last-child').setAttribute('data-comment-preview', '');
  };

  const load = async (remaining = 1) => {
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
      renderPage(list, page.items);
      for (const row of list.querySelectorAll<HTMLElement>(':scope > [data-thread-replies-count]')) {
        const id = row.dataset.commentId ?? '';
        const pages = reopen.get(id);
        const preview = replyPreview?.rootId === id ? replyPreview : undefined;
        if (row.hasAttribute('data-comment-preview') || (pages === undefined && !preview)) {
          continue;
        }
        reopen.delete(id);
        if (preview) {
          replyPreview = undefined;
        }
        threads.restore(row, pages ?? 1, preview);
      }
      cursor = page.next_cursor;
      const hasRows = list.childElementCount > 0;
      count.textContent = String(page.total_count);
      count.hidden = sorter.hidden = !hasRows;
      empty.hidden = hasRows || cursor !== null;
      more.hidden = cursor === null;
      loadedPages += 1;
      if (cursor && remaining > 1) {
        void load(remaining - 1);
      }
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

  const reload = (pages = 1, preserveThreads = false) => {
    cursor = null;
    loadedPages = 0;
    reopen.clear();
    if (preserveThreads) {
      for (const row of list.querySelectorAll<HTMLElement>(':scope > [data-comment-id]')) {
        const count = threads.openPages(row);
        if (count > 0 && row.dataset.commentId) {
          reopen.set(row.dataset.commentId, count);
        }
      }
    } else {
      replyPreview = undefined;
    }
    threads.reset();
    commentForm?.reset();
    list.replaceChildren(...list.querySelectorAll(':scope > [data-comment-preview]'));
    void load(Math.max(1, pages));
  };
  const menu = new SortMenu(requireElement(mount, '.sort-menu'), (selected) => {
    const option = SORT_OPTIONS.find(({ value }) => value === selected);
    if (!option) {
      return;
    }
    sort = option.value;
    reload();
  });
  const threads = bindCommentThreads(mount, postId, { renderPage, showPreview }, () => sort,
    (parent) => commentForm?.reply(parent));
  const onPosted = (comment: PostComment, parent?: HTMLElement) => {
    if (!parent) {
      showPreview(list, comment);
      reload(loadedPages, true);
      return;
    }
    replyPreview = threads.preview(parent, comment);
    reload(loadedPages, true);
  };
  const commentForm = canComment
    ? bindPostCommentForm(requireElement(mount, '[data-comment-form-home]'), sorter, actions, onPosted)
    : undefined;
  const refreshAfterDelete = (row: HTMLElement) => {
    row.removeAttribute('data-comment-preview');
    reload(loadedPages, true);
  };
  const stopActions = commentForm && bindPostCommentActions(mount, actions.remove, commentForm.edit, refreshAfterDelete);
  const stopLikes = bindPostCommentLikes(mount, actions.like);
  more.onclick = retry.onclick = () => { void load(); };
  void load();
  return () => {
    currentRequest?.abort();
    threads.destroy();
    menu.destroy();
    stopActions?.();
    stopLikes();
    commentForm?.destroy();
    more.onclick = retry.onclick = null;
  };
}
