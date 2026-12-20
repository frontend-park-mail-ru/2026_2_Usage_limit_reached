import { getNotificationUnreadCount, openNotificationsStream } from '@/modules/api/notifications.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { appDispatcher } from '@/modules/flux/appDispatcher.ts';
import { NOTIFICATIONS_CHANGED_EVENT, NOTIFICATIONS_REFRESH_DELAY } from './notifications.constants.ts';
import './notifications.store.ts';

let connection: ReturnType<typeof connect> | undefined;

function connect(userId: string) {
  const stream = openNotificationsStream();
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let timer: number | undefined;
  let refreshing = false;
  let pending = false;

  async function refresh(): Promise<void> {
    timer = undefined;
    const context = getSessionContext();
    if (signal.aborted || context?.userId !== userId) {
      return;
    }
    pending = false;
    refreshing = true;
    const result = await runSessionRequest(context, () => getNotificationUnreadCount(signal)).catch(() => undefined);
    refreshing = false;
    if (result && !signal.aborted && isSessionCurrent(context)) {
      appDispatcher.dispatch({ type: 'notifications/unread', userId, unreadCount: result.unread_count });
    }
    const current = getSessionContext();
    if (pending || (current?.userId === userId && current !== context)) {
      scheduleRefresh();
    }
  }

  function scheduleRefresh(): void {
    if (signal.aborted) {
      return;
    }
    pending = true;
    if (!refreshing && timer === undefined) {
      timer = window.setTimeout(() => { void refresh(); }, NOTIFICATIONS_REFRESH_DELAY);
    }
  }

  stream.addEventListener('open', scheduleRefresh, { signal });
  stream.addEventListener(NOTIFICATIONS_CHANGED_EVENT, scheduleRefresh, { signal });
  scheduleRefresh();

  return {
    userId,
    scheduleRefresh,
    close(): void {
      lifetime.abort();
      window.clearTimeout(timer);
      stream.close();
    },
  };
}

export function refreshNotificationUnreadCount(): void {
  connection?.scheduleRefresh();
}

export function initNotificationStream(): () => void {
  const syncSession = () => {
    const userId = getSessionContext()?.userId;
    if (connection?.userId !== userId) {
      connection?.close();
      connection = userId ? connect(userId) : undefined;
    }
    if (!userId && authStore.getState().status !== 'guest') {
      void checkSession().catch(() => undefined);
    }
  };
  const unsubscribe = authStore.subscribe(syncSession);
  syncSession();

  return () => {
    unsubscribe();
    connection?.close();
    connection = undefined;
  };
}
