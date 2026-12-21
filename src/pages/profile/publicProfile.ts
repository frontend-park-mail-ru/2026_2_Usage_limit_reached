import profileTemplate from './publicProfile.hbs';
import { bindProfileBio } from '@/components/profileBio/profileBio.ts';
import { DonateDialog } from '@/components/donateDialog/donateDialog.ts';
import { showToast } from '@/components/toast/toast.ts';
import { checkSession, getSessionContext, getSessionVersion } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { loadOfflinePublicProfile } from '@/modules/offline/offline.pages.ts';
import { bindOfflineRecovery } from '@/modules/offline/offline.recovery.ts';
import { getPublicProfile } from '@/modules/api/profile.ts';
import { getPublicPosts } from '@/modules/api/posts.ts';
import { ApiError } from '@/modules/api/request.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { isRoutePath, publicProfileRoute, ROUTES, subscriptionRoute } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import type { RouteParams } from '@/app/router.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { LOAD_ERROR, LOADING_MESSAGE } from './profile.constants.ts';
import { FEED_SKELETON_CARDS } from '@/components/postsList/postsList.constants.ts';
import { bindLikedPosts } from '@/components/postsList/bindLikedPosts.ts';
import type { SetRefreshNotice } from '@/components/refreshNotice/refreshNotice.types.ts';

/** Определяет адрес возврата для публичного профиля. */
function getPublicProfileBackHref(): string {
  const from: unknown = history.state?.from;
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) {
    return ROUTES.feed;
  }
  try {
    const url = new URL(from, window.location.origin);
    const path = url.pathname + url.search;
    const current = window.location.pathname + window.location.search;
    return url.origin === window.location.origin && !url.hash && isRoutePath(url.pathname) && path !== current
      ? path
      : ROUTES.feed;
  } catch {
    return ROUTES.feed;
  }
}

/** Показывает нейтральный каркас публичного профиля. */
export function renderPublicProfile(): string {
  const isAuthor = history.state?.authorProfilePath === window.location.pathname + window.location.search;
  return profileTemplate({
    message: LOADING_MESSAGE, loading: true, backHref: getPublicProfileBackHref(), isAuthor,
    skeletonCards: isAuthor ? FEED_SKELETON_CARDS : undefined,
  });
}

/**
 * Показывает профиль и подключает действия посетителя.
 * @param root
 * @param navigate
 * @param params
 */
export function initPublicProfile(root: HTMLElement, navigate: Navigate, params: RouteParams, setRefreshNotice: SetRefreshNotice): () => void {
  const backHref = getPublicProfileBackHref();
  const handleBack = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
      || !(event.target instanceof Element) || !event.target.closest('.profile__back')
      || history.state?.from !== backHref || history.length < 2) {
      return;
    }
    event.preventDefault();
    history.back();
  };
  root.addEventListener('click', handleBack, true);

  let active = true;
  let request = 0;
  let busy = false;
  let offline = false;
  let needsRetry = false;
  let recoverAfterLoad = false;
  let disposePosts: (() => void) | undefined;
  let dialog: DonateDialog | undefined;
  let disposeBio: (() => void) | undefined;

  async function load(refresh = false): Promise<void> {
    const id = ++request;
    let version = getSessionVersion();
    const isCurrent = () => active && id === request && version === getSessionVersion();
    const previousVersion = version;
    const retained = refresh && offline ? root.querySelector('[data-public-posts]:has([data-posts-grid] > *)') : null;
    busy = true;
    const disposeView = () => {
      disposePosts?.();
      disposeBio?.();
      dialog?.destroy();
      disposePosts = disposeBio = undefined;
      dialog = undefined;
    };
    if (!retained) {
      disposeView();
      if (!root.querySelector('[data-profile-loading]')) {
        root.innerHTML = renderPublicProfile();
      }
    }
    setRefreshNotice(needsRetry ? { pending: true } : null, () => { void load(true); });
    try {
      if (authStore.getState().status === 'unknown' || offline) {
        await checkSession().catch(() => {});
      }
      version = getSessionVersion();
      if (!isCurrent()) {
        return;
      }
      const { user, author, savedAt } = await loadOfflinePublicProfile(params.username,
        () => getPublicProfile(params.username), isCurrent);
      if (!isCurrent()) {
        return;
      }
      if (getSessionContext()?.userId === user.id) {
        navigate(ROUTES.profile, { replace: true });
        return;
      }
      offline = savedAt !== undefined || !navigator.onLine;
      needsRetry = offline;
      document.title = user.nickname;
      disposeView();
      root.innerHTML = profileTemplate({
        name: user.nickname, username: `@${user.username}`, avatarUrl: user.avatar_url ?? AVATAR_PLACEHOLDER,
        bio: author?.bio, isAuthor: !!author,
        subscribeHref: author && getSessionContext()?.userId !== user.id ? subscriptionRoute(user.username) : undefined,
        offline,
        backHref,
      });
      disposeBio = bindProfileBio(root);
      if (author) {
        if (retained && previousVersion === version) {
          requireElement(root, '[data-public-posts]').replaceChildren(...retained.childNodes);
        }
        disposePosts = bindLikedPosts(root, (query) => getPublicPosts(params.username, query), navigate, false, params.username, offline,
          (state, retry) => { if (!needsRetry) { setRefreshNotice(state, retry); } }).destroy;
        const donate = requireElement<HTMLButtonElement>(root, '[data-donate]');
        donate.disabled = offline;
        root.querySelector('[data-subscribe]')?.addEventListener('click', (event) => {
          if (offline || !navigator.onLine) {
            event.preventDefault();
          }
        });
        const donateDialog = new DonateDialog(requireElement(root, '.donate-dialog'), isCurrent);
        donateDialog.setReadOnly(offline);
        dialog = donateDialog;
        const updateDonate = () => { donate.hidden = getSessionContext()?.userId === user.id; };
        updateDonate();
        donate.addEventListener('click', async () => {
          if (offline || !isCurrent()) {
            return;
          }
          if (authStore.getState().status === 'guest') {
            navigate(ROUTES.login);
            return;
          }
          donate.disabled = true;
          try {
            const viewer = await checkSession();
            if (!isCurrent()) {
              return;
            }
            if (!viewer) {
              navigate(ROUTES.login);
            } else if (viewer.user.id !== user.id) {
              donateDialog.open(user, null, publicProfileRoute(user.username), 'Вернуться к профилю');
            }
            updateDonate();
          } catch (error) {
            if (isCurrent()) {
              if (error instanceof ApiError && error.isUnauthorized) {
                navigate(ROUTES.login);
              } else {
                showToast(error instanceof ApiError ? error.text : LOAD_ERROR, 'error');
              }
            }
          } finally {
            donate.disabled = offline;
          }
        });
      }
    } catch (error) {
      if (isCurrent()) {
        needsRetry = !(error instanceof ApiError && [401, 403, 404].includes(error.status));
        if (!retained || !needsRetry || previousVersion !== version) {
          disposeView();
          const missing = error instanceof ApiError && error.status === 404;
          root.innerHTML = profileTemplate({
            backHref,
            message: missing ? 'Профиль не найден' : 'Не удалось загрузить профиль', isError: true,
          });
        }
      }
    } finally {
      if (active && id === request) {
        busy = false;
        if (needsRetry) {
          setRefreshNotice({ pending: false }, () => { void load(true); });
        } else if (!disposePosts) {
          setRefreshNotice(null);
        }
        if (recoverAfterLoad) {
          recoverAfterLoad = false;
          if (active && needsRetry) {
            void load(true);
          }
        }
      }
    }
  }
  const unbindRecovery = bindOfflineRecovery(() => {
    if (busy) {
      recoverAfterLoad = true;
    } else {
      void load(true);
    }
  }, () => active && (needsRetry || busy) && !root.querySelector('dialog[open]'));
  const handleOffline = () => {
    offline = true;
    needsRetry = true;
    dialog?.setReadOnly(true);
    const donate = root.querySelector<HTMLButtonElement>('[data-donate]');
    if (donate) {
      donate.disabled = true;
    }
    const subscribe = root.querySelector('[data-subscribe]');
    if (subscribe) {
      subscribe.setAttribute('role', 'link');
      subscribe.setAttribute('aria-disabled', 'true');
      subscribe.removeAttribute('href');
    }
    setRefreshNotice({ pending: busy }, () => { void load(true); });
  };
  window.addEventListener('offline', handleOffline);
  let previous = authStore.getState();
  const unsubscribe = authStore.subscribe(() => {
    const current = authStore.getState();
    const changed = current.status === 'unknown' || (previous.status !== 'unknown'
      && (current.status !== previous.status || current.user?.id !== previous.user?.id));
    previous = current;
    if (changed) {
      void load();
    }
  });
  void load();
  return () => {
    active = false;
    root.removeEventListener('click', handleBack, true);
    unsubscribe();
    unbindRecovery();
    window.removeEventListener('offline', handleOffline);
    disposeBio?.();
    disposePosts?.();
    dialog?.destroy();
    setRefreshNotice(null);
  };
}
