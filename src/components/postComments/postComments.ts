import template from './postComments.hbs';
import commentRows from './commentRows.hbs';
import { bindCommentThreads, repliesLabel } from './postCommentThreads.ts';
import { bindPostCommentActions } from './postCommentActions.ts';
import { bindPostCommentLikes } from './postCommentLikes.ts';
import type { CommentRow, PostCommentActions } from './postCommentActions.types.ts';
import type { CommentContextTarget, CommentPageOrder, ThreadCommentRow } from './postCommentThreads.types.ts';
import { COMMENT_CONTEXT_ERROR, COMMENT_CONTEXT_UNAVAILABLE, COMMENT_DAY_MS, COMMENT_DELETE_ACTION, COMMENT_EDIT_ACTION,
  COMMENT_HOUR_MS, COMMENT_MINUTE_MS, SKELETON_ROWS, SORT_OPTIONS } from './postComments.constants.ts';
import { getPostCommentContext, getPostComments } from '@/modules/api/posts.ts';
import type { Post, PostComment, PostCommentsSort } from '@/modules/api/posts.types.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { SortMenu } from '@/components/sortMenu/sortMenu.ts';
import { bindPostCommentForms } from '@/components/postCommentForm/postCommentForm.ts';
import { publicProfileRoute, ROUTES } from '@/app/paths.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatPostDate } from '@/utils/helpers/posts.ts';
import { formatCompactCount } from '@/utils/helpers/compactCount.ts';
import './postComments.css';

function commentDateLabel(iso: string): string {
  const age = Date.now() - Date.parse(iso);
  if (age < 0 || age >= COMMENT_DAY_MS) {
    return formatPostDate(iso);
  }
  if (age < COMMENT_MINUTE_MS) {
    return 'Только что';
  }
  return age < COMMENT_HOUR_MS ? `${Math.floor(age / COMMENT_MINUTE_MS)} мин. назад`
    : `${Math.floor(age / COMMENT_HOUR_MS)} ч. назад`;
}

export function showCommentContextError(root: HTMLElement, unavailable: boolean): void {
  const message = requireElement<HTMLElement>(root, '[data-comment-context-message]');
  message.textContent = unavailable ? COMMENT_CONTEXT_UNAVAILABLE : COMMENT_CONTEXT_ERROR;
}

export function bindPostComments(
  root: HTMLElement,
  post: Pick<Post, 'id' | 'author'>,
  viewerId: string | undefined,
  actions: PostCommentActions,
  contextTarget?: CommentContextTarget,
): () => void {
  const mount = requireElement<HTMLElement>(root, '[data-post-comments]');
  const postId = post.id;
  const canComment = viewerId !== undefined;
  const loginHref = `${ROUTES.login}?${new URLSearchParams({ comment_post: postId })}`;
  mount.innerHTML = template({
    currentLabel: SORT_OPTIONS[0].label, options: SORT_OPTIONS, skeletonRows: SKELETON_ROWS,
    canComment, loginHref,
  });
  const formHome = requireElement<HTMLElement>(mount, '[data-comment-form-home]');
  const formSkeleton = requireElement<HTMLElement>(mount, '[data-comments-form-skeleton]');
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
  let currentRequest: AbortController | undefined;
  let retryRefresh = false;
  const contextRequest = contextTarget ? new AbortController() : undefined;

  const reopen = new Map<string, number>();
  const renderRows = (items: (CommentRow & ThreadCommentRow)[]) => commentRows({
    canComment, loginHref,
    comments: items.map((item) => ({
      ...item,
      likesCountLabel: formatCompactCount(item.likes_count),
      repliesLabel: repliesLabel(item.thread_replies_count ?? 0),
      menuId: `comment-menu-${item.id}`,
      menuItems: canComment ? [
        ...(item.can_edit === true ? [COMMENT_EDIT_ACTION] : []),
        ...(item.can_delete === true ? [COMMENT_DELETE_ACTION] : []),
      ] : [],
      avatarUrl: item.author?.avatar_url ?? AVATAR_PLACEHOLDER,
      authorHref: item.author && (item.author.id === viewerId ? ROUTES.profile : publicProfileRoute(item.author.username)),
      isPostAuthor: item.author?.id === post.author.id,
      dateLabel: item.deleted ? '' : commentDateLabel(item.created_at),
    })),
  });

  const renderPage = (target: Element, items: ThreadCommentRow[], readStarted: number, order: CommentPageOrder = 'append') => {
    const focused = document.activeElement;
    const existing = new Map([...target.querySelectorAll<HTMLElement>(':scope > [data-comment-id]')]
      .map((row) => [row.dataset.commentId, row]));
    const anchor = order === 'append' || order === 'context' ? undefined
      : [...existing.values()].find((row) => row.getBoundingClientRect().bottom > 0);
    const anchorTop = anchor?.getBoundingClientRect().top;
    const pendingSelector = ':is([data-comment-preview], [data-comment-context])';
    const pending = target.querySelectorAll<HTMLElement>(`:scope > ${pendingSelector}`);
    const unique = new Map(items.map((item) => [item.id, item]));
    const incoming = [...unique.values()].map((item) => {
      const row = existing.get(item.id);
      const like = item.deleted ? undefined : likes.after(item.id, readStarted);
      const version = row?.dataset.commentUpdatedAt ?? '';
      const text = row?.querySelector(':scope > .post-comments__comment > [data-comment-text]')?.textContent;
      if (!item.deleted && typeof text === 'string' && Date.parse(version) > Date.parse(item.updated_at)) {
        return { ...item, ...like, text, updated_at: version };
      }
      return { ...item, ...like };
    });
    const ordered: HTMLElement[] = [];
    let appended = false;
    const fragment = document.createElement('template');
    fragment.innerHTML = renderRows(incoming);
    for (const fresh of fragment.content.querySelectorAll<HTMLElement>('[data-comment-id]')) {
      const row = existing.get(fresh.dataset.commentId);
      if (!row) {
        if (order === 'context') {
          fresh.setAttribute('data-comment-context', '');
        }
        target.append(fresh);
        ordered.push(fresh);
        appended = true;
        continue;
      }
      if (order === 'context') {
        continue;
      }
      const branch = row.querySelector<HTMLElement>(':scope > [data-replies-branch]');
      const toggle = fresh.querySelector<HTMLButtonElement>(':scope > [data-replies-toggle]');
      if (branch && toggle) {
        branch.hidden ||= toggle.hidden;
        toggle.setAttribute('aria-expanded', String(!branch.hidden));
        if (!branch.hidden) {
          toggle.textContent = repliesLabel(Number(fresh.dataset.threadRepliesCount), true);
        }
        requireElement(fresh, ':scope > [data-replies-branch]').replaceWith(branch);
      }
      for (const { name, value } of fresh.attributes) {
        row.setAttribute(name, value);
      }
      row.replaceChildren(...fresh.children);
      ordered.push(row);
      if (row.matches(pendingSelector)) {
        row.removeAttribute('data-comment-preview');
        row.removeAttribute('data-comment-context');
        target.append(row);
        appended = true;
      }
    }
    for (const row of pending) {
      if (order !== 'context' && row.matches(pendingSelector)) {
        target.append(row);
      }
    }
    if (order === 'front') {
      target.prepend(...ordered);
    } else if (order === 'replace') {
      target.replaceChildren(...ordered, ...[...pending].filter((row) => row.hasAttribute('data-comment-preview')));
    }
    commentForm?.restore(target);
    if (focused instanceof HTMLElement && target.contains(focused) && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
    }
    if (anchor?.isConnected && anchorTop !== undefined) {
      window.scrollBy(0, anchor.getBoundingClientRect().top - anchorTop);
    }
    return appended;
  };
  const showPreview = (target: Element, comment: ThreadCommentRow) => {
    target.insertAdjacentHTML('beforeend', renderRows([comment]));
    requireElement(target, ':scope > li:last-child').setAttribute('data-comment-preview', '');
  };

  const load = async (refresh = false): Promise<void> => {
    currentRequest?.abort();
    const request = new AbortController();
    currentRequest = request;
    retryRefresh = refresh;
    const position = refresh ? null : cursor;
    formSkeleton.hidden = !formHome.hidden;
    skeleton.hidden = position !== null || list.childElementCount > 0;
    empty.hidden = error.hidden = true;
    more.hidden = cursor === null;
    more.disabled = true;
    content.setAttribute('aria-busy', 'true');
    try {
      const readStarted = performance.now();
      const page = await getPostComments(postId, sort, position, request.signal);
      if (request.signal.aborted) {
        return;
      }
      if (!Array.isArray(page?.items) || !Number.isSafeInteger(page.total_count)
        || page.total_count < 0 || (page.next_cursor !== null && (typeof page.next_cursor !== 'string'
          || !page.next_cursor || page.next_cursor === position))) {
        throw new Error('Invalid comments page');
      }
      const appended = renderPage(list, page.items, readStarted, refresh ? 'front' : 'append');
      for (const row of list.querySelectorAll<HTMLElement>(':scope > [data-thread-replies-count]')) {
        const id = row.dataset.commentId ?? '';
        const pages = reopen.get(id);
        if (pages !== undefined && !row.hasAttribute('data-comment-preview')) {
          reopen.delete(id);
          threads.restore(row, pages);
        }
      }
      formHome.hidden = false;
      cursor = page.next_cursor;
      const hasRows = list.childElementCount > 0;
      count.textContent = String(page.total_count);
      count.hidden = sorter.hidden = !hasRows;
      empty.hidden = hasRows || cursor !== null;
      more.hidden = cursor === null;
      if (!refresh && position !== null && cursor && !appended) {
        void load();
      }
    } catch {
      if (!request.signal.aborted) {
        error.hidden = false;
        more.hidden = true;
      }
    } finally {
      if (!request.signal.aborted) {
        formSkeleton.hidden = true;
        skeleton.hidden = true;
        more.disabled = false;
        content.setAttribute('aria-busy', 'false');
      }
    }
  };

  const reload = () => {
    contextRequest?.abort();
    cursor = null;
    reopen.clear();
    for (const row of list.querySelectorAll<HTMLElement>(':scope > [data-comment-id]')) {
      const count = threads.openPages(row);
      if (count > 0 && row.dataset.commentId) {
        reopen.set(row.dataset.commentId, count);
      }
    }
    threads.reset();
    list.replaceChildren(...list.querySelectorAll(':scope > [data-comment-preview]'));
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
  const threads = bindCommentThreads(mount, postId, { renderPage, showPreview }, () => sort,
    (parent) => commentForm?.reply(parent));
  const branchRoot = (row: HTMLElement) => row.parentElement?.closest<HTMLElement>('[data-comment-id]') ?? row;
  const changeReplies = (row: HTMLElement, delta: number) => {
    row.dataset.threadRepliesCount = String(Math.max(0, Number(row.dataset.threadRepliesCount) + delta));
  };
  const onPosted = (comment: PostComment, parent?: HTMLElement) => {
    if (parent && mount.contains(parent)) {
      const root = branchRoot(parent);
      changeReplies(root, 1);
      parent.dataset.directRepliesCount = String(Number(parent.dataset.directRepliesCount) + 1);
      threads.refresh(root, parent, comment);
    } else if (!parent) {
      showPreview(list, comment);
    }
    void load(true);
  };
  const refreshAfterDelete = (row: HTMLElement) => {
    if (mount.contains(row) && row.parentElement) {
      const root = branchRoot(row);
      const isRoot = root === row;
      const count = Number(row.dataset.directRepliesCount);
      if (count > 0) {
        const depth = row.dataset.commentDepth === '1' ? 1 : row.dataset.commentDepth === '2' ? 2 : undefined;
        renderPage(row.parentElement, [{
          id: row.dataset.commentId ?? '', parent_id: row.dataset.commentParentId || null,
          author: null, text: '', created_at: '', updated_at: row.dataset.commentUpdatedAt ?? '',
          deleted: true, has_replies: true, replies_count: count, likes_count: 0, liked_by_me: false, depth,
          thread_replies_count: isRoot ? Number(row.dataset.threadRepliesCount) : undefined,
        }], performance.now());
      } else {
        row.remove();
      }
      if (!isRoot) {
        changeReplies(root, -1);
      }
      if (mount.contains(root)) {
        threads.refresh(root);
        if (root.dataset.commentDeleted === 'true' && Number(root.dataset.threadRepliesCount) === 0) {
          root.remove();
        }
      }
    }
    void load(true);
  };
  const onParentDeleted = (parent: HTMLElement, text: string) => {
    const source = requireElement<HTMLTemplateElement>(mount, '[data-comment-recovery-template]');
    const recovered = requireElement<HTMLElement>(source.content, '[data-comment-recovery-draft]').cloneNode(true) as HTMLElement;
    const input = requireElement<HTMLTextAreaElement>(recovered, 'textarea');
    input.value = text;
    requireElement<HTMLButtonElement>(recovered, '[data-comment-recovery-close]').onclick = () => recovered.remove();
    requireElement(mount, '[data-comment-recovery]').append(recovered);
    refreshAfterDelete(parent);
    input.focus();
  };
  const commentForm = canComment
    ? bindPostCommentForms(formHome, sorter, actions, onPosted, onParentDeleted)
    : undefined;
  const stopActions = commentForm && bindPostCommentActions(mount, actions.remove, commentForm.edit, refreshAfterDelete);
  const likes = bindPostCommentLikes(mount, actions.like);
  const openContext = async () => {
    if (!contextTarget || !contextRequest || contextRequest.signal.aborted) {
      return;
    }
    const selector = `[data-comment-id="${CSS.escape(contextTarget.id)}"]`;
    const loaded = list.querySelector<HTMLElement>(selector);
    if (loaded && loaded.dataset.commentDeleted !== 'true') {
      const rootRow = branchRoot(loaded);
      if (rootRow !== loaded) {
        threads.restore(rootRow, 1);
      }
      contextTarget.onReady(loaded);
      return;
    }
    try {
      const readStarted = performance.now();
      const context = await getPostCommentContext(postId, contextTarget.id, contextRequest.signal);
      if (contextRequest.signal.aborted) {
        return;
      }
      if (!context?.root?.id || !Array.isArray(context.ancestors) || context.comment?.id !== contextTarget.id
        || context.comment.deleted || !Number.isSafeInteger(context.depth) || context.depth < 0) {
        throw new Error('Invalid comment context');
      }
      renderPage(list, [context.root], readStarted, 'context');
      empty.hidden = true;
      if (context.comment.id !== context.root.id) {
        const rootRow = requireElement<HTMLElement>(list, `[data-comment-id="${CSS.escape(context.root.id)}"]`);
        await threads.showContext(rootRow, context, readStarted);
      }
      if (!contextRequest.signal.aborted) {
        contextTarget.onReady(requireElement<HTMLElement>(list, selector));
      }
    } catch (error) {
      if (!contextRequest.signal.aborted) {
        contextTarget.onError(error);
      }
    }
  };
  more.onclick = () => { void load(); };
  retry.onclick = () => { void load(retryRefresh); };
  void (contextTarget ? load().then(openContext) : load());
  return () => {
    contextRequest?.abort();
    currentRequest?.abort();
    threads.destroy();
    menu.destroy();
    stopActions?.();
    likes.destroy();
    commentForm?.destroy();
    more.onclick = retry.onclick = null;
  };
}
