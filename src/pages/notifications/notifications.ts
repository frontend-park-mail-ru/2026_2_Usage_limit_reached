import { checkSession } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import notificationsTemplate from './notifications.hbs';
import {
  NOTIFICATION_DATE, NOTIFICATION_DATE_WITH_YEAR, NOTIFICATION_ICONS,
  NOTIFICATION_PEOPLE_PLURAL, NOTIFICATION_TITLES,
} from './notifications.constants.ts';
import type { NotificationItem } from '@/modules/api/notifications.types.ts';

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
    if (minutes < 1) {
      return 'Только что';
    }
    return minutes < 60 ? `${minutes} мин. назад` : `${Math.floor(minutes / 60)} ч. назад`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return 'Вчера';
  }
  const formatter = date.getFullYear() === now.getFullYear() ? NOTIFICATION_DATE : NOTIFICATION_DATE_WITH_YEAR;
  return formatter.format(date);
}

function buildRow(item: NotificationItem) {
  let title: string;
  let additionalActors = '';
  if (item.type === 'post_liked' || item.type === 'comment_liked') {
    const others = item.data.likes_count - 1;
    const target = item.type === 'post_liked' ? 'посте' : 'комментарии';
    title = `${others > 0 ? 'Лайки' : 'Лайк'} на вашем ${target}`;
    if (others > 0) {
      const people = NOTIFICATION_PEOPLE_PLURAL.select(others) === 'few' ? 'человека' : 'человек';
      additionalActors = ` и ещё ${others} ${people}`;
    }
  } else if (item.type === 'donation_received') {
    title = `Пожертвование ${formatMoney(item.data.amount_minor, item.data.currency)}`;
  } else {
    title = NOTIFICATION_TITLES[item.type];
  }

  const postTitle = 'post_title' in item.data ? item.data.post_title : null;
  const tierName = item.type === 'subscriber_joined' ? item.data.tier_name : null;
  const locked = item.type === 'post_published' && item.data.locked;
  return {
    id: item.id,
    title,
    actorLabel: (item.actor?.nickname || item.actor?.username
      || (item.type === 'donation_received' ? 'Аноним' : 'Пользователь недоступен')) + additionalActors,
    avatarUrl: item.actor?.avatar_url || AVATAR_PLACEHOLDER,
    context: postTitle ? `«${postTitle}»` : tierName ? `уровень «${tierName}»` : '',
    iconUrl: NOTIFICATION_ICONS[item.type],
    accessLabel: locked ? item.data.required_tier_name ? `С уровня «${item.data.required_tier_name}»` : 'Доступ ограничен' : '',
    unread: item.read_at === null,
    createdAt: item.created_at,
    dateLabel: formatNotificationDate(item.created_at),
  };
}

export const renderNotifications = (items: readonly NotificationItem[] = []): string =>
  notificationsTemplate({
    rows: items.map(buildRow),
    skeletonRows: [1, 2, 3, 4, 5, 6],
  });

export function initNotifications(): void {
  if (authStore.getState().status === 'unknown') {
    void checkSession().catch(() => undefined);
  }
}
