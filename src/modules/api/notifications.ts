import { request } from './request.ts';
import type { NotificationCategory, NotificationFilters, NotificationReadResult, NotificationsPage } from './notifications.types.ts';

/** @throws {ApiError} */
export function getNotifications(
  cursor: string | null,
  signal: AbortSignal,
  filters?: NotificationFilters,
): Promise<NotificationsPage> {
  const params = new URLSearchParams();
  if (filters) {
    params.set('status', filters.status);
    if (filters.category) {
      params.set('category', filters.category);
    }
  }
  if (cursor !== null) {
    params.set('cursor', cursor);
  }
  const query = params.size > 0 ? `?${params.toString()}` : '';
  return request<NotificationsPage>(`/notifications${query}`, { signal });
}

/** @throws {ApiError} */
export function markNotificationRead(id: string, category?: NotificationCategory): Promise<NotificationReadResult> {
  const query = category === undefined ? '' : `?${new URLSearchParams({ category }).toString()}`;
  return request<NotificationReadResult>(`/notifications/${encodeURIComponent(id)}/read${query}`, { method: 'POST' });
}
