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
  const cursors = new WeakMap<HTMLElement, string | null>();
  let request = new AbortController();

  const load = async (parent: HTMLElement, panel: HTMLElement) => {
    const loading = requireElement<HTMLElement>(panel, ':scope > [data-replies-loading]');
    if (!loading.hidden) {
      return;
    }
    const error = requireElement<HTMLElement>(panel, ':scope > [data-replies-error]');
    const more = requireElement<HTMLButtonElement>(panel, ':scope > [data-replies-more]');
    const cursor = cursors.get(panel) ?? null;
    const { signal } = request;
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
      cursors.set(panel, page.next_cursor);
      more.hidden = page.next_cursor === null;
    } catch {
      error.hidden = signal.aborted;
    } finally {
      loading.hidden = true;
    }
  };

  const toggle = (parent: HTMLElement, show: boolean, comment?: PostComment) => {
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
      void load(parent, panel);
    }
  };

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
    reset() {
      request.abort();
      request = new AbortController();
    },
    destroy() {
      request.abort();
      mount.onclick = null;
    },
  };
}
