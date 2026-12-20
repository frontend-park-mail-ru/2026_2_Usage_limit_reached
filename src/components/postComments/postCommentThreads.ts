import { getPostCommentReplies } from '@/modules/api/posts.ts';
import type { PostComment, PostCommentContext, PostCommentsSort } from '@/modules/api/posts.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { CommentRows, ThreadCommentRow, ThreadParent, ThreadReplyLayout } from './postCommentThreads.types.ts';

export function repliesLabel(count: number, expanded = false): string {
  const forms = { one: 'ответ', few: 'ответа', many: 'ответов', other: 'ответа' };
  const form = new Intl.PluralRules('ru').select(count) as keyof typeof forms;
  return expanded ? 'Скрыть ответы' : `Показать ${count} ${forms[form]}`;
}

function replyLayout(parent: ThreadParent): ThreadReplyLayout {
  const depth = parent.depth === 0 ? 1 : 2;
  const replyTo = parent.deleted ? 'Удалённый комментарий' : depth === 2 ? parent.name : undefined;
  return { depth, replyTo };
}

function rowParent(row: HTMLElement): ThreadParent {
  return {
    depth: row.dataset.commentDepth === '2' ? 2 : row.dataset.commentDepth === '1' ? 1 : 0,
    name: row.dataset.commentAuthor ?? '',
    deleted: row.dataset.commentDeleted === 'true',
  };
}

export function bindCommentThreads(
  mount: HTMLElement,
  postId: string,
  rows: CommentRows,
  getSort: () => PostCommentsSort,
  onReply: (parent: HTMLElement) => void,
) {
  const cursors = new WeakMap<HTMLElement, { cursor: string | null; pages: number }>();
  const parents = new WeakMap<HTMLElement, Map<string, ThreadParent>>();
  const panelRequests = new Map<HTMLElement, AbortController>();
  const refreshPages = new WeakMap<HTMLElement, number>();

  const load = async (parent: HTMLElement, panel: HTMLElement, remaining = 1) => {
    const loading = requireElement<HTMLElement>(panel, ':scope > [data-replies-loading]');
    if (!loading.hidden) {
      return;
    }
    const error = requireElement<HTMLElement>(panel, ':scope > [data-replies-error]');
    const more = requireElement<HTMLButtonElement>(panel, ':scope > [data-replies-more]');
    const refreshing = refreshPages.get(panel);
    const loaded = refreshing ? undefined : cursors.get(panel);
    let cursor = loaded?.cursor ?? null;
    const current = new AbortController();
    panelRequests.set(panel, current);
    const { signal } = current;
    loading.hidden = false;
    error.hidden = more.hidden = true;
    try {
      const readStarted = performance.now();
      const index = new Map(refreshing ? undefined : parents.get(panel));
      index.set(parent.dataset.commentId ?? '', rowParent(parent));
      const items: ThreadCommentRow[] = [];
      let pages = loaded?.pages ?? 0;
      let left = refreshing ?? remaining;
      do {
        const page = await getPostCommentReplies(postId, parent.dataset.commentId ?? '', getSort(), cursor, signal);
        if (signal.aborted) {
          return;
        }
        if (!Array.isArray(page?.items) || (page.next_cursor !== null && (typeof page.next_cursor !== 'string'
          || !page.next_cursor || page.next_cursor === cursor))) {
          throw new Error('Invalid replies page');
        }
        for (const item of page.items) {
          const replyParent = index.get(item.parent_id ?? '');
          if (!replyParent) {
            throw new Error('Reply parent is absent from the branch');
          }
          const layout = replyLayout(replyParent);
          index.set(item.id, { depth: layout.depth, name: item.author?.nickname ?? '', deleted: item.deleted });
          items.push({ ...item, ...layout });
        }
        cursor = page.next_cursor;
        pages += 1;
        left -= 1;
      } while (cursor && left > 0);
      rows.renderPage(requireElement(panel, ':scope > [data-replies-list]'), items, readStarted, refreshing ? 'replace' : 'append');
      parents.set(panel, index);
      cursors.set(panel, { cursor, pages });
      refreshPages.delete(panel);
      more.hidden = cursor === null;
    } catch {
      if (!signal.aborted) {
        error.hidden = false;
      }
    } finally {
      if (panelRequests.get(panel) === current) {
        panelRequests.delete(panel);
        loading.hidden = true;
      }
    }
  };

  const toggle = (parent: HTMLElement, show: boolean, pages = 1) => {
    const panel = requireElement<HTMLElement>(parent, ':scope > [data-replies-branch]');
    const button = requireElement<HTMLButtonElement>(parent, ':scope > [data-replies-toggle]');
    panel.hidden = !show;
    button.setAttribute('aria-expanded', String(show));
    button.textContent = repliesLabel(Number(parent.dataset.threadRepliesCount), show);
    if (show && (!cursors.has(panel) || refreshPages.has(panel))) {
      return load(parent, panel, pages);
    }
  };

  const reset = () => panelRequests.forEach((current) => current.abort());
  mount.onclick = (event) => {
    const button = (event.target as Element).closest('button');
    const parent = button?.closest<HTMLElement>('[data-comment-id]');
    if (!button || !parent) {
      return;
    }
    if (button.hasAttribute('data-comment-reply')) {
      onReply(parent);
    } else if (button.hasAttribute('data-replies-toggle')) {
      toggle(parent, button.getAttribute('aria-expanded') !== 'true');
    } else if (button.matches('[data-replies-more], [data-replies-retry]')) {
      void load(parent, requireElement(parent, ':scope > [data-replies-branch]'));
    }
  };
  return {
    async showContext(root: HTMLElement, context: PostCommentContext, readStarted: number) {
      const panel = requireElement(root, ':scope > [data-replies-branch]');
      const list = requireElement(panel, ':scope > [data-replies-list]');
      let previous: PostComment = context.root;
      const ancestors = context.ancestors.map((item, index): ThreadCommentRow => {
        const depth = context.depth - context.ancestors.length + index === 1 ? 1 : 2;
        const parent = previous;
        previous = item;
        const layout: ThreadReplyLayout = item.parent_id === parent.id
          ? replyLayout({ depth: depth === 1 ? 0 : 1, name: parent.author?.nickname ?? '', deleted: parent.deleted })
          : { depth };
        return { ...item, ...layout };
      });
      const depth = context.depth === 1 ? 1 : 2;
      const author = context.reply_to?.author;
      const replyTo = author === null ? 'Удалённый комментарий' : depth === 2 ? author?.nickname : undefined;
      rows.renderPage(list, [...ancestors, { ...context.comment, depth, replyTo }], readStarted, 'context');
      await toggle(root, true);
    },
    openPages(parent: HTMLElement) {
      const panel = requireElement<HTMLElement>(parent, ':scope > [data-replies-branch]');
      return panel.hidden ? 0 : cursors.get(panel)?.pages ?? 1;
    },
    refresh(root: HTMLElement, parent?: HTMLElement, comment?: PostComment) {
      const panel = requireElement<HTMLElement>(root, ':scope > [data-replies-branch]');
      const button = requireElement<HTMLButtonElement>(root, ':scope > [data-replies-toggle]');
      const list = requireElement(panel, ':scope > [data-replies-list]');
      panelRequests.get(panel)?.abort();
      requireElement<HTMLElement>(panel, ':scope > [data-replies-loading]').hidden = true;
      const count = Number(root.dataset.threadRepliesCount);
      button.hidden = count === 0;
      if (count === 0) {
        list.replaceChildren();
        cursors.delete(panel);
        parents.delete(panel);
        refreshPages.delete(panel);
        toggle(root, false);
        return;
      }
      refreshPages.set(panel, cursors.get(panel)?.pages ?? 1);
      if (parent && comment) {
        rows.showPreview(list, { ...comment, ...replyLayout(rowParent(parent)) });
      }
      toggle(root, !!comment || !panel.hidden);
    },
    restore(parent: HTMLElement, pages: number) {
      if (Number(parent.dataset.threadRepliesCount) > 0) {
        toggle(parent, true, pages);
      }
    },
    reset,
    destroy() {
      reset();
      mount.onclick = null;
    },
  };
}
