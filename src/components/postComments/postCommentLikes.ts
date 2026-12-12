import { showToast } from '@/components/toast/toast.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { PostCommentActions } from './postCommentActions.types.ts';

export function bindPostCommentLikes(mount: HTMLElement, like: PostCommentActions['like']): () => void {
  const lifecycle = new AbortController();
  const pending = new Set<string>();
  const getButton = (id: string) => mount.querySelector<HTMLButtonElement>(
    `[data-comment-id="${CSS.escape(id)}"] > .post-comments__comment > .post-comments__row-actions > button.post-comments__like`,
  );

  const toggle = async (id: string, button: HTMLButtonElement) => {
    pending.add(id);
    button.setAttribute('aria-disabled', 'true');
    try {
      const result = await like(id, button.getAttribute('aria-pressed') !== 'true');
      if (!result || lifecycle.signal.aborted) {
        return;
      }
      const current = getButton(id);
      if (current) {
        const actions = requireElement<HTMLElement>(current.parentElement!, '.like-button__count');
        current.parentElement!.dataset.likeCount = String(result.likes_count);
        current.classList.toggle('like-button_liked', result.liked_by_me);
        current.setAttribute('aria-pressed', String(result.liked_by_me));
        current.setAttribute('aria-label', `Нравится. Лайков: ${result.likes_count}`);
        actions.textContent = String(result.likes_count);
      }
    } catch {
      if (!lifecycle.signal.aborted) {
        showToast('Не удалось сохранить лайк. Попробуйте ещё раз', 'error');
      }
    } finally {
      pending.delete(id);
      if (!lifecycle.signal.aborted) {
        getButton(id)?.removeAttribute('aria-disabled');
      }
    }
  };

  mount.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) {
      return;
    }
    const button = event.target.closest<HTMLButtonElement>('button.post-comments__like');
    const id = button?.closest<HTMLElement>('[data-comment-id]')?.dataset.commentId;
    if (button && id && !pending.has(id)) {
      void toggle(id, button);
    }
  }, { signal: lifecycle.signal });

  return () => lifecycle.abort();
}
