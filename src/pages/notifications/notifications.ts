import { checkSession, getSessionContext, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { getNotifications } from '@/modules/api/notifications.ts';
import notificationRowsTemplate from '@/components/notificationRows/notificationRows.hbs';
import { requireElement } from '@/utils/helpers/dom.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import notificationsTemplate from './notifications.hbs';
import {
  NOTIFICATION_DATE, NOTIFICATION_DATE_WITH_YEAR, NOTIFICATION_ICONS,
  NOTIFICATION_PEOPLE_PLURAL, NOTIFICATION_TITLES,
  NOTIFICATIONS_LOAD_MARGIN, NOTIFICATIONS_LOADING_MORE, NOTIFICATIONS_LOAD_MORE_ERROR,
  NOTIFICATION_CATEGORY_OPTIONS, NOTIFICATION_EMPTY_STATES,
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
  const isAnonymous = item.type === 'donation_received' && item.data.is_anonymous;
  const actor = isAnonymous ? null : item.actor;
  const actorName = isAnonymous ? 'Аноним' : actor?.nickname || actor?.username || 'Пользователь недоступен';
  return {
    id: item.id,
    title,
    actorLabel: actorName + additionalActors,
    avatarUrl: actor?.avatar_url || AVATAR_PLACEHOLDER,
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
    categoryOptions: NOTIFICATION_CATEGORY_OPTIONS,
    emptyState: NOTIFICATION_EMPTY_STATES.all,
  });

export function initNotifications(root: HTMLElement): () => void {
  const loading = requireElement<HTMLElement>(root, '[data-notifications-loading]');
  const list = requireElement<HTMLUListElement>(root, '[data-notifications-rows]');
  const empty = requireElement<HTMLElement>(root, '[data-notifications-empty]');
  const error = requireElement<HTMLElement>(root, '[data-notifications-error]');
  const retry = requireElement<HTMLButtonElement>(root, '[data-notifications-retry]');
  const more = requireElement<HTMLElement>(root, '[data-notifications-more]');
  const moreStatus = requireElement<HTMLElement>(root, '[data-notifications-more-status]');
  const moreRetry = requireElement<HTMLButtonElement>(root, '[data-notifications-more-retry]');
  const end = requireElement<HTMLElement>(root, '[data-notifications-end]');
  const lifetime = new AbortController();
  const ids = new Set<string>();
  let session = getSessionContext();
  let request: AbortController | undefined;
  let first = true;
  let cursor: string | null = null;

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      void loadPage();
    }
  }, { rootMargin: NOTIFICATIONS_LOAD_MARGIN });

  async function loadPage(): Promise<void> {
    if (lifetime.signal.aborted || request || (!first && cursor === null)) {
      return;
    }
    const controller = new AbortController();
    request = controller;
    const initial = first;
    observer.unobserve(end);
    end.hidden = true;
    error.hidden = true;
    loading.hidden = !initial;
    more.hidden = initial;
    moreRetry.hidden = true;
    moreStatus.textContent = initial ? '' : NOTIFICATIONS_LOADING_MORE;

    try {
      if (!getSessionContext()) {
        await checkSession();
      }
      if (controller.signal.aborted) {
        return;
      }
      const context = getSessionContext();
      if (!context) {
        throw new Error('Notification session is unavailable');
      }
      const page = await runSessionRequest(context, () => getNotifications(cursor, controller.signal));
      if (controller.signal.aborted) {
        return;
      }
      if (!page) {
        throw new Error('Notification response is unavailable');
      }
      const unique = new Map<string, NotificationItem>();
      for (const item of page.items) {
        if (!ids.has(item.id) && !unique.has(item.id)) {
          unique.set(item.id, item);
        }
      }
      list.insertAdjacentHTML('beforeend', notificationRowsTemplate({ rows: Array.from(unique.values(), buildRow) }));
      for (const id of unique.keys()) {
        ids.add(id);
      }
      first = false;
      cursor = page.next_cursor;
      loading.hidden = true;
      more.hidden = true;
      list.hidden = ids.size === 0;
      empty.hidden = ids.size !== 0 || cursor !== null;
      end.hidden = cursor === null;
      if (!end.hidden) {
        observer.observe(end);
      }
    } catch {
      if (!controller.signal.aborted) {
        loading.hidden = true;
        error.hidden = !initial;
        more.hidden = initial;
        moreStatus.textContent = initial ? '' : NOTIFICATIONS_LOAD_MORE_ERROR;
        moreRetry.hidden = initial;
      }
    } finally {
      if (request === controller) {
        request = undefined;
      }
    }
  }

  const retryPage = () => { void loadPage(); };
  retry.addEventListener('click', retryPage, { signal: lifetime.signal });
  moreRetry.addEventListener('click', retryPage, { signal: lifetime.signal });
  const unsubscribe = authStore.subscribe(() => {
    const nextSession = getSessionContext();
    if (nextSession === session) {
      return;
    }
    session = nextSession;
    request?.abort();
    request = undefined;
    first = true;
    cursor = null;
    ids.clear();
    list.replaceChildren();
    list.hidden = true;
    empty.hidden = true;
    if (authStore.getState().status !== 'guest') {
      void loadPage();
    }
  });

  void loadPage();
  return () => {
    lifetime.abort();
    request?.abort();
    observer.disconnect();
    unsubscribe();
  };
}
