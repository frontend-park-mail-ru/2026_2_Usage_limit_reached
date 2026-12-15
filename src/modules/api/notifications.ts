import { request } from './request.ts';
import type { NotificationsPage } from './notifications.types.ts';

/** @throws {ApiError} */
export function getNotifications(cursor: string | null, signal: AbortSignal): Promise<NotificationsPage> {
  const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  return request<NotificationsPage>(`/notifications${query}`, { signal });
}
