import { API_BASE_URL } from './config.ts';
import { request } from './request.ts';
import type {
  NotificationCategory, NotificationFilters, NotificationReadAllResult, NotificationReadResult,
  NotificationSettings, NotificationsPage, NotificationUnreadCount,
} from './notifications.types.ts';

const categoryQuery = (category?: NotificationCategory): string =>
  category === undefined ? '' : `?${new URLSearchParams({ category }).toString()}`;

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
export function getNotificationUnreadCount(signal: AbortSignal): Promise<NotificationUnreadCount> {
  return request<NotificationUnreadCount>('/notifications/unread-count', { signal });
}

export function openNotificationsStream(): EventSource {
  return new EventSource(`${API_BASE_URL}/notifications/stream`);
}

/** @throws {ApiError} */
export function markNotificationRead(id: string, category?: NotificationCategory): Promise<NotificationReadResult> {
  const query = categoryQuery(category);
  return request<NotificationReadResult>(`/notifications/${encodeURIComponent(id)}/read${query}`, { method: 'POST' });
}

/** @throws {ApiError} */
export function markNotificationsReadAll(category?: NotificationCategory): Promise<NotificationReadAllResult> {
  const query = categoryQuery(category);
  return request<NotificationReadAllResult>(`/notifications/read-all${query}`, { method: 'POST' });
}

/** @throws {ApiError} */
export function getNotificationSettings(signal?: AbortSignal): Promise<NotificationSettings> {
  return request<NotificationSettings>('/notifications/settings', { signal });
}

/** @throws {ApiError} */
export function updateNotificationSettings(data: NotificationSettings): Promise<NotificationSettings> {
  return request<NotificationSettings>('/notifications/settings', { method: 'PUT', data });
}
