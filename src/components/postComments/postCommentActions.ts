import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { COMMENT_DELETE_ERROR } from './postComments.constants.ts';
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
  const click = (event: MouseEvent) => {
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
        dialog.open(null, async () => {
          if (!await remove(row.dataset.commentId ?? '')) {
            return COMMENT_DELETE_ERROR;
          }
          if (active) {
            onDeleted(row);
          }
          return null;
        });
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
