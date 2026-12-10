import { getPostCommentReplies } from '@/modules/api/posts.ts';
import type { PostComment, PostCommentsSort } from '@/modules/api/posts.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { CommentRows } from './postCommentThreads.types.ts';

export function repliesLabel(count: number, expanded = false): string {
  const forms = { one: 'ответ', few: 'ответа', many: 'ответов', other: 'ответа' };
  const form = new Intl.PluralRules('ru').select(count) as keyof typeof forms;
  return expanded ? `Скрыть ответы (${count})` : `Показать ${count} ${forms[form]}`;
}

export function bindCommentThreads(
  mount: HTMLElement,
  postId: string,
  rows: CommentRows,
  getSort: () => PostCommentsSort,
  onReply: (parent: HTMLElement) => void,
) {
  const cursors = new WeakMap<HTMLElement, { cursor: string | null; pages: number }>();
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
      const page = await getPostCommentReplies(postId, parent.dataset.commentId ?? '', getSort(), cursor, signal);
      if (signal.aborted) {
        return;
      }
      if (!Array.isArray(page?.items) || (page.next_cursor !== null && (typeof page.next_cursor !== 'string'
        || !page.next_cursor || page.next_cursor === cursor))) {
        throw new Error('Invalid replies page');
      }
      rows.renderPage(requireElement(panel, ':scope > [data-replies-list]'), page.items, parent.dataset.commentAuthor);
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

  const toggle = (parent: HTMLElement, show: boolean, comment?: PostComment, pages = 1) => {
    const panel = requireElement<HTMLElement>(parent, ':scope > [data-replies-branch]');
    const button = requireElement<HTMLButtonElement>(parent, ':scope > [data-replies-toggle]');
    panel.hidden = !show;
    button.setAttribute('aria-expanded', String(show));
    if (comment) {
      const list = requireElement(panel, ':scope > [data-replies-list]');
      parent.dataset.repliesCount = String(Number(parent.dataset.repliesCount) + 1);
      button.hidden = false;
      rows.showPreview(list, comment, parent.dataset.commentAuthor);
    }
    button.textContent = repliesLabel(Number(parent.dataset.repliesCount), show);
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
    add: (parent: HTMLElement, comment: PostComment) => toggle(parent, true, comment),
    reload(parent: HTMLElement, removed: HTMLElement) {
      const panel = requireElement<HTMLElement>(parent, ':scope > [data-replies-branch]');
      const list = requireElement(panel, ':scope > [data-replies-list]');
      panelRequests.get(panel)?.abort();
      const pages = cursors.get(panel)?.pages ?? 1;
      cursors.delete(panel);
      requireElement<HTMLElement>(panel, ':scope > [data-replies-loading]').hidden = true;
      list.replaceChildren(...list.querySelectorAll(':scope > [data-comment-preview]'));
      if (Number(removed.dataset.repliesCount) === 0) {
        parent.dataset.repliesCount = String(Math.max(0, Number(parent.dataset.repliesCount) - 1));
      }
      const hasReplies = Number(parent.dataset.repliesCount) > 0;
      requireElement<HTMLButtonElement>(parent, ':scope > [data-replies-toggle]').hidden = !hasReplies;
      toggle(parent, hasReplies, undefined, pages);
      return hasReplies;
    },
    reset,
    destroy() {
      reset();
      mount.onclick = null;
    },
  };
}
