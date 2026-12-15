import { checkSession } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import notificationsTemplate from './notifications.hbs';

export const renderNotifications = (): string => notificationsTemplate();

export function initNotifications(): void {
  if (authStore.getState().status === 'unknown') {
    void checkSession().catch(() => undefined);
  }
}
