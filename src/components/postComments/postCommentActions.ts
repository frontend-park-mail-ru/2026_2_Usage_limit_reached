import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { PostCommentActions } from './postCommentActions.types.ts';

export function bindPostCommentActions(
  mount: HTMLElement,
  remove: PostCommentActions['remove'],
  edit: (row: HTMLElement) => void,
  onDeleted: (row: HTMLElement) => void,
) {
  const dialog = new ConfirmDialog(requireElement<HTMLDialogElement>(mount, '#post-comment-delete-dialog'), true);
  let current: HTMLElement | undefined;
  let menu: ActionMenu | undefined;
  let active = true;
  const pending = new Set<string>();
  const deleteComment = async (row: HTMLElement) => {
    const id = row.dataset.commentId;
    if (!id || pending.has(id)) {
      return null;
    }
    const feedback = requireElement<HTMLElement>(row, ':scope > [data-comment-delete-error]');
    const retry = requireElement<HTMLButtonElement>(feedback, '[data-comment-delete-retry]');
    pending.add(id);
    retry.disabled = true;
    const removed = await remove(id).catch(() => false);
    pending.delete(id);
    retry.disabled = false;
    if (active && removed) {
      onDeleted(row);
    } else if (active && mount.contains(row)) {
      feedback.hidden = false;
    }
    return null;
  };
  const click = (event: MouseEvent) => {
    const retry = event.target instanceof Element ? event.target.closest('[data-comment-delete-retry]') : null;
    const retryRow = retry?.closest<HTMLElement>('[data-comment-id]');
    if (retryRow && !mount.querySelector('[data-post-comment-form][aria-busy="true"]')) {
      void deleteComment(retryRow);
      return;
    }
    const button = event.target instanceof Element ? event.target.closest('.action-menu__button') : null;
    const target = button?.closest<HTMLElement>('.post-comments__menu');
    const row = target?.closest<HTMLElement>('[data-comment-id]');
    if (!target || !row || target === current) {
      return;
    }
    menu?.destroy();
    current = target;
    menu = new ActionMenu(target, (action) => {
      if (mount.querySelector('[data-post-comment-form][aria-busy="true"]')) {
        return;
      }
      if (action === 'edit') {
        edit(row);
      } else if (action === 'delete') {
        dialog.open(null, () => deleteComment(row));
      }
    });
  };
  mount.addEventListener('click', click, true);
  return () => {
    active = false;
    mount.removeEventListener('click', click, true);
    menu?.destroy();
    dialog.destroy();
  };
}
