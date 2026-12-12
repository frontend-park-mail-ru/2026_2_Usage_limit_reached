import { getPostCommentReplies } from '@/modules/api/posts.ts';
import type { PostComment, PostCommentsSort } from '@/modules/api/posts.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { CommentRows, ThreadParent, ThreadReplyLayout, ThreadReplyPreview } from './postCommentThreads.types.ts';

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

  const load = async (parent: HTMLElement, panel: HTMLElement, remaining = 1) => {
    const loading = requireElement<HTMLElement>(panel, ':scope > [data-replies-loading]');
    if (!loading.hidden) {
      return;
    }
    const error = requireElement<HTMLElement>(panel, ':scope > [data-replies-error]');
    const more = requireElement<HTMLButtonElement>(panel, ':scope > [data-replies-more]');
    const loaded = cursors.get(panel);
    const cursor = loaded?.cursor ?? null;
    const current = new AbortController();
    panelRequests.set(panel, current);
    const { signal } = current;
    loading.hidden = false;
    error.hidden = more.hidden = true;
    try {
      const readStarted = performance.now();
      const page = await getPostCommentReplies(postId, parent.dataset.commentId ?? '', getSort(), cursor, signal);
      if (signal.aborted) {
        return;
      }
      if (!Array.isArray(page?.items) || (page.next_cursor !== null && (typeof page.next_cursor !== 'string'
        || !page.next_cursor || page.next_cursor === cursor))) {
        throw new Error('Invalid replies page');
      }
      const index = new Map(parents.get(panel));
      index.set(parent.dataset.commentId ?? '', rowParent(parent));
      const items = page.items.map((item) => {
        const replyParent = index.get(item.parent_id ?? '');
        if (!replyParent) {
          throw new Error('Reply parent is absent from the branch');
        }
        const layout = replyLayout(replyParent);
        index.set(item.id, { depth: layout.depth, name: item.author?.nickname ?? '', deleted: item.deleted });
        return { ...item, ...layout };
      });
      rows.renderPage(requireElement(panel, ':scope > [data-replies-list]'), items, readStarted);
      parents.set(panel, index);
      cursors.set(panel, { cursor: page.next_cursor, pages: (loaded?.pages ?? 0) + 1 });
      more.hidden = page.next_cursor === null;
      if (page.next_cursor && remaining > 1) {
        loading.hidden = true;
        void load(parent, panel, remaining - 1);
      }
    } catch {
      error.hidden = signal.aborted;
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
    if (show && !cursors.has(panel)) {
      void load(parent, panel, pages);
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
    openPages(parent: HTMLElement) {
      const panel = requireElement<HTMLElement>(parent, ':scope > [data-replies-branch]');
      return panel.hidden ? 0 : cursors.get(panel)?.pages ?? 1;
    },
    preview(parent: HTMLElement, comment: PostComment): ThreadReplyPreview {
      const root = parent.parentElement?.closest<HTMLElement>('[data-comment-id]') ?? parent;
      return { rootId: root.dataset.commentId ?? '', item: { ...comment, ...replyLayout(rowParent(parent)) } };
    },
    restore(parent: HTMLElement, pages: number, preview?: ThreadReplyPreview) {
      if (preview) {
        const panel = requireElement(parent, ':scope > [data-replies-branch]');
        rows.showPreview(requireElement(panel, ':scope > [data-replies-list]'), preview.item);
      }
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
