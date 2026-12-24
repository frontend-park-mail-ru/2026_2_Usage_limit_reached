import { getSessionVersion, logout } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { ApiError } from '@/modules/api/request.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';

export function bindLogoutConfirmation(button: HTMLButtonElement, element: HTMLDialogElement, beforeOpen?: () => void) {
  const dialog = new ConfirmDialog(element, true);
  let pending = false;
  let destroyed = false;
  const canLogout = () => !pending && !destroyed && authStore.getState().status === 'authenticated';

  const submit = async (): Promise<string | null> => {
    pending = true;
    button.disabled = true;
    const request = logout();
    const version = getSessionVersion();
    try {
      await request;
      return null;
    } catch (error) {
      if (destroyed || version !== getSessionVersion() || (error instanceof ApiError && error.isUnauthorized)) {
        return null;
      }
      return error instanceof ApiError ? error.text : 'Не удалось выйти. Попробуйте позже';
    } finally {
      pending = false;
      button.disabled = false;
    }
  };

  const open = () => {
    if (!canLogout()) {
      return;
    }
    let version = getSessionVersion();
    button.focus();
    beforeOpen?.();
    dialog.open(null, () => {
      if (!canLogout() || version !== getSessionVersion()) {
        return Promise.resolve(null);
      }
      const request = submit();
      version = getSessionVersion();
      return request;
    });
  };
  button.addEventListener('click', open);

  return {
    close: () => dialog.close(),
    destroy: () => {
      destroyed = true;
      button.removeEventListener('click', open);
      dialog.destroy();
    },
  };
}
