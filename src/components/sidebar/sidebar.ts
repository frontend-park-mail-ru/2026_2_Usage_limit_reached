import sidebarTemplate from './sidebar.hbs';
import { ProfileMenu } from '@/components/profileMenu/profileMenu.ts';
import { ROUTES } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { notificationsStore } from '@/modules/notifications/notifications.store.ts';
import { bindLinks } from '@/utils/helpers/bindLinks.ts';
import { requireElement } from '@/utils/helpers/dom.ts';

let profileMenu: ProfileMenu | null = null;
let unsubscribeAvatar: (() => void) | null = null;
let unsubscribeNotifications: (() => void) | undefined;
let unbindSidebarLinks: (() => void) | undefined;
let hintController: AbortController | undefined;

/** Аватар из store. */
function getAvatarUrl(): string | undefined {
  return authStore.getState().user?.avatar_url;
}

/** Возвращает HTML сайдбара. */
export function renderSidebar(): string {
  const { status } = authStore.getState();
  return sidebarTemplate({
    avatarUrl: getAvatarUrl(),
    isGuest: status === 'guest',
    isAuthenticated: status === 'authenticated',
    feedHref: ROUTES.feed,
    searchHref: ROUTES.search,
    loginHref: ROUTES.login,
    profileHref: ROUTES.profile,
    notificationsHref: ROUTES.notifications,
    statisticsHref: ROUTES.statistics,
  });
}

/** Закрывает меню профиля. */
export function closeSidebarProfileMenu(): void {
  profileMenu?.close();
  profileMenu?.closeLogoutConfirmation();
}

function updateSidebarMenu(sidebar: HTMLElement): void {
  const { status, user } = authStore.getState();
  const isGuest = status === 'guest';
  sidebar.toggleAttribute('data-mobile-guest', isGuest);
  sidebar.toggleAttribute('data-mobile-profile', status === 'authenticated');
  const statistics = sidebar.querySelector<HTMLElement>('.sidebar__statistics');
  if (statistics) {
    statistics.hidden = status !== 'authenticated' || !user?.isAuthor;
  }
  sidebar.querySelectorAll<HTMLElement>('[data-auth]').forEach((item) => {
    item.hidden = (item.dataset.auth === 'guest') !== isGuest;
  });
}

/**
 * Подключает меню профиля и аватар.
 * @param navigate
 */
export function initSidebar(navigate: Navigate): void {
  const sidebar = requireElement<HTMLElement>(document, '.sidebar');
  const bell = requireElement<HTMLAnchorElement>(sidebar, '[data-notifications-bell]');
  const description = requireElement<HTMLElement>(bell, '#sidebar-notifications-unread');
  const updateBell = () => {
    const hasUnread = notificationsStore.hasUnread();
    bell.toggleAttribute('data-unread', hasUnread);
    if (hasUnread) {
      bell.setAttribute('aria-describedby', description.id);
    } else {
      bell.removeAttribute('aria-describedby');
    }
  };
  unsubscribeNotifications = notificationsStore.subscribe(updateBell);
  updateBell();

  hintController = new AbortController();
  const { signal } = hintController;
  const icon = requireElement<HTMLElement>(sidebar, '.sidebar__profile-icon');
  const avatar = requireElement<HTMLImageElement>(sidebar, '.sidebar__avatar');
  const syncAvatarVisibility = () => {
    const showAvatar = avatar.hasAttribute('src') && (!avatar.complete || avatar.naturalWidth > 0);
    avatar.hidden = !showAvatar;
    icon.hidden = showAvatar;
  };
  const syncAvatar = () => {
    const url = getAvatarUrl();
    if (url) {
      avatar.src = url;
    } else {
      avatar.removeAttribute('src');
    }
    syncAvatarVisibility();
  };
  avatar.addEventListener('load', syncAvatarVisibility, { signal });
  avatar.addEventListener('error', syncAvatarVisibility, { signal });
  syncAvatarVisibility();
  const hideHints = () => document.querySelectorAll<HTMLElement>('.sidebar__hint').forEach((hint) => {
    hint.hidden = true;
  });
  document.querySelectorAll<HTMLElement>('.sidebar__unavailable').forEach((item) => {
    const hint = requireElement<HTMLElement>(item, '.sidebar__hint');
    const showHint = () => {
      hideHints();
      const rect = item.getBoundingClientRect();
      hint.hidden = false;
      const sidebarRect = sidebar.getBoundingClientRect();
      const sidebarStyle = getComputedStyle(sidebar);
      if (sidebarStyle.getPropertyValue('--mobile-nav-height')) {
        const minLeft = sidebarRect.left + Number.parseFloat(sidebarStyle.paddingLeft) + 8;
        const maxLeft = sidebarRect.right - Number.parseFloat(sidebarStyle.paddingRight) - hint.offsetWidth - 8;
        const centeredLeft = rect.left + (rect.width - hint.offsetWidth) / 2;
        hint.style.left = `${Math.max(minLeft, Math.min(centeredLeft, maxLeft))}px`;
        hint.style.top = `${Math.max(8, sidebarRect.top - hint.offsetHeight - 8)}px`;
        return;
      }
      hint.style.left = `${sidebarRect.right + 8}px`;
      hint.style.top = `${Math.max(8, Math.min(rect.top + (rect.height - hint.offsetHeight) / 2, window.innerHeight - hint.offsetHeight - 8))}px`;
    };
    item.addEventListener('mouseenter', showHint, { signal });
    item.addEventListener('focusin', showHint, { signal });
    item.addEventListener('click', showHint, { signal });
    item.addEventListener('mouseleave', hideHints, { signal });
    item.addEventListener('focusout', hideHints, { signal });
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element && !event.target.closest('.sidebar__unavailable')) {
      hideHints();
    }
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      hideHints();
    }
  }, { signal });
  window.addEventListener('resize', hideHints, { signal });
  document.addEventListener('scroll', hideHints, { signal, capture: true });
  profileMenu = new ProfileMenu(navigate);
  unbindSidebarLinks = bindLinks(sidebar, navigate);
  updateSidebarMenu(sidebar);
  unsubscribeAvatar = authStore.subscribe(() => {
    syncAvatar();
    updateSidebarMenu(sidebar);
  });
}

/** Снимает обработчики сайдбара. */
export function destroySidebar(): void {
  hintController?.abort();
  hintController = undefined;
  unbindSidebarLinks?.();
  unbindSidebarLinks = undefined;
  profileMenu?.destroy();
  profileMenu = null;
  unsubscribeAvatar?.();
  unsubscribeAvatar = null;
  unsubscribeNotifications?.();
  unsubscribeNotifications = undefined;
}

/**
 * Отмечает текущую страницу в сайдбаре.
 * @param path
 */
export function updateSidebarCurrentPage(path: string): void {
  const current = path === ROUTES.home ? ROUTES.feed
    : path === ROUTES.notificationSettings ? ROUTES.notifications : path;
  document.querySelectorAll<HTMLAnchorElement>('.sidebar__item-link').forEach((link) => {
    if (link.pathname === current) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
  const profileButton = document.querySelector('.sidebar__item-profile');
  if (!profileButton) {
    return;
  }
  if (path === ROUTES.profile) {
    profileButton.setAttribute('aria-current', 'page');
  } else {
    profileButton.removeAttribute('aria-current');
  }
}
