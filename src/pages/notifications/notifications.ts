import { postRoute, publicProfileRoute, ROUTES } from '@/app/paths.ts';
import type { NavigationPath } from '@/app/paths.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { Tabs } from '@/components/tabs/tabs.ts';
import { getNotifications, markNotificationRead, markNotificationsReadAll } from '@/modules/api/notifications.ts';
import { ApiError } from '@/modules/api/request.ts';
import { refreshNotificationUnreadCount } from '@/modules/notifications/notifications.stream.ts';
import { showToast } from '@/components/toast/toast.ts';
import notificationRowsTemplate from '@/components/notificationRows/notificationRows.hbs';
import { requireElement } from '@/utils/helpers/dom.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import notificationsTemplate from './notifications.hbs';
import {
  NOTIFICATION_DATE, NOTIFICATION_DATE_WITH_YEAR, NOTIFICATION_ICONS,
  NOTIFICATION_COUNT_PLURAL, NOTIFICATION_TITLES,
  NOTIFICATIONS_LOAD_MARGIN, NOTIFICATIONS_LOADING_MORE, NOTIFICATIONS_LOAD_MORE_ERROR,
  NOTIFICATIONS_MARK_READ_ERROR, NOTIFICATIONS_MARKED_ALL, NOTIFICATIONS_MARKED_FORMS,
  NOTIFICATION_CATEGORY_OPTIONS, NOTIFICATION_EMPTY_STATES,
} from './notifications.constants.ts';
import type { NotificationFilters, NotificationItem, NotificationReadAllResult, NotificationReadResult } from '@/modules/api/notifications.types.ts';

const savedFilters = new WeakMap<SessionContext, NotificationFilters>();
const pendingReads = new WeakMap<SessionContext, Map<string, Promise<NotificationReadResult | undefined>>>();
const pendingBulkReads = new WeakMap<SessionContext, Promise<NotificationReadAllResult | undefined>>();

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

function getNotificationHref(item: NotificationItem): NavigationPath | undefined {
  if ('post_id' in item.data) {
    const path = postRoute(item.data.post_id);
    if ('comment_id' in item.data) {
      const query = new URLSearchParams({ comment_id: item.data.comment_id });
      return `${path}?${query.toString()}`;
    }
    return path;
  }
  if (item.type === 'subscriber_joined') {
    const username = item.actor?.username;
    return username && username !== '.' && username !== '..' ? publicProfileRoute(username) : undefined;
  }
  return ROUTES.donations;
}

function buildRow(item: NotificationItem) {
  let title: string;
  let additionalActors = '';
  if (item.type === 'post_liked' || item.type === 'comment_liked') {
    const others = item.data.likes_count - 1;
    const target = item.type === 'post_liked' ? 'посте' : 'комментарии';
    title = `${others > 0 ? 'Лайки' : 'Лайк'} на вашем ${target}`;
    if (others > 0) {
      const people = NOTIFICATION_COUNT_PLURAL.select(others) === 'few' ? 'человека' : 'человек';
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
    href: getNotificationHref(item),
    title,
    actorLabel: actorName + additionalActors,
    avatarUrl: actor?.avatar_url || AVATAR_PLACEHOLDER,
    context: postTitle ? `«${postTitle}»` : tierName ? `уровень «${tierName}»` : '',
    iconUrl: NOTIFICATION_ICONS[item.type],
    accessLabel: locked ? item.data.required_tier_name ? `С уровня «${item.data.required_tier_name}»` : 'Доступ ограничен' : '',
    unread: item.read_at === null,
    readAt: item.read_at,
    createdAt: item.created_at,
    dateLabel: formatNotificationDate(item.created_at),
  };
}

export const renderNotifications = (items: readonly NotificationItem[] = []): string =>
  notificationsTemplate({
    rows: items.map(buildRow),
    skeletonRows: [1, 2, 3, 4, 5, 6],
    categoryOptions: NOTIFICATION_CATEGORY_OPTIONS,
    settingsHref: ROUTES.notificationSettings,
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
  const toolbar = requireElement<HTMLElement>(root, '[data-notifications-toolbar]');
  const tablist = requireElement<HTMLElement>(toolbar, '.tabs');
  const results = requireElement<HTMLElement>(root, '#notifications-results');
  const categoryMenu = requireElement<HTMLElement>(toolbar, '[data-notifications-category]');
  const sheet = requireElement<HTMLDialogElement>(toolbar, '#notifications-type-sheet');
  const sheetTrigger = requireElement<HTMLButtonElement>(toolbar, '[data-notifications-sheet-trigger]');
  const unreadCount = requireElement<HTMLElement>(toolbar, '[data-notifications-unread-count]');
  const markAll = requireElement<HTMLButtonElement>(root, '[data-notifications-mark-all]');
  const markError = requireElement<HTMLElement>(root, '[data-notifications-mark-error]');
  const markRetry = requireElement<HTMLButtonElement>(root, '[data-notifications-mark-retry]');
  const emptyTitle = requireElement(empty, '[data-notifications-empty-title]');
  const emptyDescription = requireElement(empty, '[data-notifications-empty-description]');
  const reset = requireElement<HTMLButtonElement>(empty, '[data-notifications-reset]');
  const lifetime = new AbortController();
  const listenerOptions = { signal: lifetime.signal };
  const ids = new Set<string>();
  let session = getSessionContext();
  let filters: NotificationFilters = (session && savedFilters.get(session)) ?? { status: 'all' };
  let request: AbortController | undefined;
  let unread = 0;
  let first = true;
  let cursor: string | null = null;

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      void loadPage();
    }
  }, { rootMargin: NOTIFICATIONS_LOAD_MARGIN });

  function syncMarkControls(): void {
    const disabled = !session || unread === 0 || pendingBulkReads.has(session);
    markAll.disabled = markRetry.disabled = disabled;
  }

  function setUnreadCount(value: number): void {
    unread = value;
    unreadCount.textContent = String(value);
    unreadCount.hidden = value === 0;
    syncMarkControls();
  }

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
      if (initial) {
        const reads = pendingReads.get(context);
        await Promise.allSettled([...(reads?.values() ?? []), pendingBulkReads.get(context)]);
      }
      if (controller.signal.aborted) {
        return;
      }
      const page = await runSessionRequest(context, () => getNotifications(cursor, controller.signal, filters));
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
      setUnreadCount(page.unread_count);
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

  async function readRow(event: MouseEvent): Promise<void> {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || !(event.target instanceof Element)) {
      return;
    }
    const action = event.target.closest<HTMLElement>('[data-notification-action]');
    const row = action?.closest<HTMLElement>('[data-notification-id]');
    const id = row?.dataset.notificationId;
    const context = getSessionContext();
    if (!row || !id || row.dataset.notificationReadAt || !context) {
      return;
    }
    const reads = pendingReads.get(context) ?? new Map<string, Promise<NotificationReadResult | undefined>>();
    if (reads.has(id)) {
      return;
    }
    const viewFilters = filters;
    const isCurrent = () => !lifetime.signal.aborted && row.isConnected && filters === viewFilters && isSessionCurrent(context);
    const button = action instanceof HTMLButtonElement ? action : undefined;
    if (button) {
      button.disabled = true;
    }
    const read = Promise.allSettled([...reads.values(), pendingBulkReads.get(context)]).then(() =>
      runSessionRequest(context, () => markNotificationRead(id, viewFilters.category)));
    pendingReads.set(context, reads);
    reads.set(id, read);
    try {
      const result = await read;
      if (result && isSessionCurrent(context)) {
        refreshNotificationUnreadCount();
      }
      if (!result || !isCurrent()) {
        return;
      }
      row.dataset.notificationReadAt = result.read_at;
      setUnreadCount(result.unread_count);
      if (button === document.activeElement) {
        results.focus({ preventScroll: true });
      }
      if (filters.status === 'unread' || request) {
        restart();
      } else {
        row.classList.remove('notifications__row_unread');
        row.querySelector('.notifications__unread-dot')?.remove();
        button?.remove();
      }
    } catch (error) {
      if (isCurrent()) {
        if (error instanceof ApiError && error.status === 404 && error.code === 'notification_not_found') {
          restart();
        } else {
          showToast(NOTIFICATIONS_MARK_READ_ERROR, 'error');
        }
      }
    } finally {
      reads.delete(id);
      if (button) {
        button.disabled = false;
      }
    }
  }

  async function readAll(): Promise<void> {
    const context = session;
    if (!context || !isSessionCurrent(context) || unread === 0 || pendingBulkReads.has(context)) {
      return;
    }
    const { category } = filters;
    const isCurrent = () => !lifetime.signal.aborted && isSessionCurrent(context);
    const reads = pendingReads.get(context);
    const mark = Promise.allSettled(reads?.values() ?? []).then(() =>
      runSessionRequest(context, () => markNotificationsReadAll(category)));
    pendingBulkReads.set(context, mark);
    markError.hidden = true;
    syncMarkControls();
    try {
      const result = await mark;
      if (result && isSessionCurrent(context)) {
        refreshNotificationUnreadCount();
      }
      if (!result || !isCurrent()) {
        return;
      }
      if (filters.category === category) {
        setUnreadCount(result.unread_count);
      }
      restart();
      if (result.marked_count > 0) {
        const form = NOTIFICATION_COUNT_PLURAL.select(result.marked_count);
        const label = NOTIFICATIONS_MARKED_FORMS[form === 'one' || form === 'few' ? form : 'many'];
        showToast(category === undefined ? NOTIFICATIONS_MARKED_ALL : `${result.marked_count} ${label}`);
      }
    } catch {
      if (isCurrent() && filters.category === category) {
        markError.hidden = false;
      }
    } finally {
      pendingBulkReads.delete(context);
      if (isCurrent()) {
        syncMarkControls();
      }
    }
  }

  const markCategoryRead = () => { void readAll(); };
  markAll.addEventListener('click', markCategoryRead, listenerOptions);
  markRetry.addEventListener('click', markCategoryRead, listenerOptions);
  list.addEventListener('click', (event) => { void readRow(event); }, listenerOptions);
  const retryPage = () => { void loadPage(); };
  retry.addEventListener('click', retryPage, { signal: lifetime.signal });
  moreRetry.addEventListener('click', retryPage, { signal: lifetime.signal });
  function syncControls(): void {
    const { status, category } = filters;
    const option = NOTIFICATION_CATEGORY_OPTIONS.find(({ value }) => value === category) ?? NOTIFICATION_CATEGORY_OPTIONS[0];
    toolbar.inert = !session;
    results.setAttribute('aria-labelledby', `notifications-tab-${status}`);
    for (const tab of tablist.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      const selected = tab.dataset.tab === status;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const label of toolbar.querySelectorAll('[data-notifications-category-label]')) {
      label.textContent = option.label;
    }
    for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      const attribute = button.hasAttribute('aria-pressed') ? 'aria-pressed' : 'aria-checked';
      button.setAttribute(attribute, String(button.dataset.action === option.value));
    }
    const state = category ? NOTIFICATION_EMPTY_STATES.category : NOTIFICATION_EMPTY_STATES[status];
    const title = status === 'unread' ? NOTIFICATION_EMPTY_STATES.unread.title : state.title;
    emptyTitle.textContent = option.subject ? `${title} ${option.subject}` : title;
    emptyDescription.textContent = state.description;
    reset.hidden = !category;
  }

  function restart(): void {
    request?.abort();
    request = undefined;
    first = true;
    cursor = null;
    ids.clear();
    list.replaceChildren();
    list.hidden = true;
    empty.hidden = true;
    syncControls();
    if (authStore.getState().status !== 'guest') {
      void loadPage();
    }
  }

  function applyFilters(next: NotificationFilters): void {
    if (filters.status === next.status && filters.category === next.category) {
      return;
    }
    if (filters.category !== next.category) {
      setUnreadCount(0);
      markError.hidden = true;
    }
    filters = next;
    if (session) {
      savedFilters.set(session, filters);
    }
    restart();
  }

  function selectCategory(value: string): void {
    const option = NOTIFICATION_CATEGORY_OPTIONS.find((item) => item.value === value);
    if (option) {
      applyFilters({ ...filters, category: option.value === 'all' ? undefined : option.value });
    }
  }

  const tabs = new Tabs(tablist, (status) => {
    if (status === 'all' || status === 'unread') {
      applyFilters({ ...filters, status });
    }
  });
  const menu = new ActionMenu(categoryMenu, selectCategory);
  sheetTrigger.addEventListener('click', () => sheet.showModal(), listenerOptions);
  sheet.addEventListener('click', (event) => {
    if (event.target instanceof HTMLButtonElement && event.target.dataset.action) {
      selectCategory(event.target.dataset.action);
      sheet.close();
    }
  }, listenerOptions);
  sheet.addEventListener('close', () => sheetTrigger.focus(), listenerOptions);
  reset.addEventListener('click', () => {
    selectCategory('all');
    const trigger = sheetTrigger.offsetWidth ? sheetTrigger : requireElement<HTMLButtonElement>(categoryMenu, 'button');
    trigger.focus();
  }, listenerOptions);
  const unsubscribe = authStore.subscribe(() => {
    const nextSession = getSessionContext();
    if (nextSession === session) {
      return;
    }
    session = nextSession;
    filters = (session && savedFilters.get(session)) ?? { status: 'all' };
    setUnreadCount(0);
    markError.hidden = true;
    sheet.close();
    restart();
  });

  syncControls();
  void loadPage();
  return () => {
    lifetime.abort();
    request?.abort();
    observer.disconnect();
    unsubscribe();
    tabs.destroy();
    menu.destroy();
    sheet.close();
  };
}
