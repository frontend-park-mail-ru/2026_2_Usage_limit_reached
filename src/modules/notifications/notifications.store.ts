import { appDispatcher } from '@/modules/flux/appDispatcher.ts';

let userId: string | undefined;
let hasUnread = false;
const listeners = new Set<() => void>();

function setHasUnread(value: boolean): void {
  if (value !== hasUnread) {
    hasUnread = value;
    for (const listener of listeners) {
      listener();
    }
  }
}

appDispatcher.register((action) => {
  if (action.type === 'notifications/unread') {
    if (action.userId === userId) {
      setHasUnread(action.unreadCount > 0);
    }
    return;
  }
  if (action.type === 'auth/authenticated' || action.type === 'auth/guest' || action.type === 'auth/unknown') {
    const nextUserId = action.type === 'auth/authenticated' ? action.user.id : undefined;
    if (nextUserId !== userId) {
      userId = nextUserId;
      setHasUnread(false);
    }
  }
});

export const notificationsStore = {
  hasUnread: (): boolean => hasUnread,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
