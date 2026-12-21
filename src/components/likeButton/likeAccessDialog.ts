import { subscriptionRoute } from '@/app/paths.ts';
import { Modal } from '@/components/modal/modal.ts';
import { getPost } from '@/modules/api/posts.ts';
import type { Post } from '@/modules/api/posts.types.ts';
import { getSessionVersion } from '@/modules/auth/auth.actions.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import template from './likeAccessDialog.hbs';

/** Открывает окно доступа без изменения лайка. */
export function bindLockedLike(
  button: HTMLButtonElement, id: string, post?: Post, onUnlocked?: (post: Post) => HTMLButtonElement | null,
): void {
  button.addEventListener('click', () => {
    const parent = button.parentElement;
    if (!parent || !button.isConnected || parent.querySelector('.like-access')) {
      return;
    }
    const version = getSessionVersion();
    parent.insertAdjacentHTML('beforeend', template({ loading: !post }));
    const dialog = requireElement<HTMLDialogElement>(parent, '.like-access');
    let focusTarget: HTMLButtonElement | null = button;
    const modal = new Modal(dialog, () => {
      modal.destroy();
      dialog.remove();
      if (focusTarget?.isConnected && !focusTarget.disabled) {
        focusTarget.focus({ preventScroll: true });
      }
    });
    const show = (current?: Post) => {
      if (!dialog.open || !dialog.isConnected) {
        return;
      }
      if (version !== getSessionVersion()) {
        modal.close();
        return;
      }
      if (current?.id === id && !current.locked && current.status === 'published' && onUnlocked && navigator.onLine) {
        modal.close();
        focusTarget = onUnlocked(current);
        return;
      }
      const reason = current?.locked ? current.access_restriction?.reason : undefined;
      const subscribe = reason === 'subscription_required';
      const upgrade = reason === 'upgrade_required';
      const message = requireElement(dialog, '.like-access__message');
      message.textContent = subscribe ? 'Оформите подписку с доступом к посту, чтобы поставить лайк'
        : upgrade ? 'Повысьте уровень подписки, чтобы поставить лайк'
          : reason === 'no_eligible_tier' ? 'Сейчас нет уровня подписки, который открывает доступ к этому посту'
            : 'Чтобы поставить лайк, нужен доступ к посту';
      const link = requireElement<HTMLAnchorElement>(dialog, '[data-like-access-link]');
      if (current && (subscribe || upgrade) && navigator.onLine) {
        link.textContent = subscribe ? 'Посмотреть подписки' : 'Повысить уровень';
        link.href = `${subscriptionRoute(current.author.username)}?${new URLSearchParams({ post_id: current.id })}`;
        link.hidden = false;
      }
      requireElement(dialog, '.like-access__actions').removeAttribute('aria-busy');
    };
    modal.open();
    if (post) {
      show(post);
    } else {
      void getPost(id).then(show, () => show());
    }
  });
}
