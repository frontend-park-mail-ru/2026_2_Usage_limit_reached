import { setLoadingText, cancelLoading } from '@/utils/helpers/delayedLoading.ts';
import postsListTemplate from '@/components/postsList/postsList.hbs';
import postCardTemplate from '@/components/postCard/postCard.hbs';
import sortMenuTemplate from '@/components/sortMenu/sortMenu.hbs';
import { SortMenu } from '@/components/sortMenu/sortMenu.ts';
import { publicProfileRoute } from '@/app/paths.ts';
import type { Post, PostPreview, PostsQuery, PostsSort } from '@/modules/api/posts.types.ts';
import type { OfflinePostsPage } from '@/modules/offline/offline.pages.ts';
import { bindOfflineRecovery, isBackendUnavailable, watchOfflineExpiry } from '@/modules/offline/offline.recovery.ts';
import { getOfflineDeadline } from '@/modules/offline/offline.deadline.ts';
import { expireOfflinePublications } from '@/modules/offline/offline.storage.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { buildPostCard, postToPreview } from '@/components/postCard/buildPostCard.ts';
import { bindPostCardCovers } from '@/components/postCard/bindPostCardCovers.ts';
import { LIST_LOADING_MESSAGE, POST_SORT_OPTIONS } from './postsList.constants.ts';
import { bindPostsListSkeleton } from './postsListSkeleton.ts';
import type { SetRefreshNotice } from '@/components/refreshNotice/refreshNotice.types.ts';

/**
 * Подключает сортировку и подгрузку опубликованных постов.
 * @param root
 * @param loadPage
 * @param bindLike
 * @param feed
 * @param offlineEnabled
 * @param readOnly
 * @param setRefreshNotice
 * @param onlineOnly Текущая выдача доступна только онлайн.
 */
export function bindPublicPosts(
  root: HTMLElement,
  loadPage: (query: PostsQuery, isCurrent: () => boolean) => Promise<OfflinePostsPage>,
  bindLike?: (button: HTMLButtonElement, item: PostPreview, unlock: (post: Post) => HTMLButtonElement | null) => void,
  feed = false,
  offlineEnabled = feed,
  readOnly = false,
  setRefreshNotice: SetRefreshNotice = () => {},
  onlineOnly = () => false,
) {
  const panel = requireElement<HTMLElement>(root, '[data-public-posts]');
  const feedStatus = root.querySelector<HTMLElement>('[data-feed-loading-status]');
  const profilePosts = panel.hasAttribute('data-profile-posts');
  const retainedOffline = profilePosts && !!panel.querySelector('[data-posts-grid] > *');
  const unbindCovers = bindPostCardCovers(panel);
  const sortRoot = requireElement<HTMLElement>(root, '[data-public-sort]');
  const options = POST_SORT_OPTIONS.map((option) => ({
    ...option,
    selected: option.value === 'new',
    shortLabel: feed && option.value === 'popular' ? 'Популярные' : undefined,
  }));
  sortRoot.innerHTML = sortMenuTemplate({ id: feed ? 'feed-sort' : 'public-profile-sort', currentLabel: options[0].label, options });
  let sort: PostsSort = 'new';
  let cursor: string | null = null;
  let request = 0;
  let busy = false;
  let active = true;
  let offline = readOnly || retainedOffline;
  let unavailable = false;
  let recoverAfterLoad = false;
  let retryAction: (() => void) | undefined;
  const skeleton = bindPostsListSkeleton(panel, !feed);
  const expiry = watchOfflineExpiry(() => {
    if (!offline) {
      return undefined;
    }
    let next = Infinity;
    let expired = false;
    panel.querySelectorAll<HTMLElement>('[data-offline-preview]').forEach((element) => {
      const deadline = getOfflineDeadline(element.dataset.offlinePreview);
      if (deadline === undefined) {
        element.textContent = '';
        delete element.dataset.offlinePreview;
        expired = true;
      } else {
        next = Math.min(next, deadline);
      }
    });
    if (expired) {
      void expireOfflinePublications(() => active);
    }
    return Number.isFinite(next) ? next : undefined;
  });

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      void load(true);
    }
  }, { rootMargin: '200px' });

  async function load(append = false, mode: 'replace' | 'refresh' | 'offline' = 'replace'): Promise<void> {
    if (!active || (append && (busy || cursor === null))) {
      return;
    }
    const id = ++request;
    const next = append ? cursor : null;
    const keepCards = mode !== 'replace' && !!panel.querySelector('[data-posts-grid] > *');
    busy = true;
    observer.disconnect();
    if (retryAction && mode === 'refresh') {
      retryAction = undefined;
      setRefreshNotice(null);
    } else if (retryAction) {
      setRefreshNotice({ pending: true }, retryAction);
    }
    if (!append) {
      cancelLoading(panel);
      panel.querySelector('[data-posts-grid][aria-busy]')?.removeAttribute('aria-busy');
      cursor = null;
      if (!keepCards) {
        offline = readOnly;
      }
      if (mode === 'offline' && keepCards) {
        skeleton.cancel();
      } else {
        skeleton.show(mode === 'refresh');
      }
      if (feedStatus) {
        feedStatus.textContent = mode === 'refresh' || keepCards ? 'Обновляем ленту…' : LIST_LOADING_MESSAGE;
      }
    }
    const moreText = append ? panel.querySelector<HTMLElement>('[data-posts-more-text]') : null;
    const moreRetry = panel.querySelector<HTMLButtonElement>('[data-feed-retry]');
    if (moreRetry) {
      moreRetry.hidden = true;
    }
    const busyRegion = append ? panel.querySelector('[data-posts-grid]') : panel;
    busyRegion?.setAttribute('aria-busy', 'true');
    const stopLoading = moreText ? setLoadingText(moreText, LIST_LOADING_MESSAGE) : undefined;
    try {
      const page = await loadPage({ sort, cursor: next }, () => active && id === request);
      if (!active || id !== request) {
        return;
      }
      cursor = page.next_cursor;
      unavailable = page.savedAt !== undefined;
      offline = page.savedAt !== undefined || (keepCards ? readOnly || !navigator.onLine : offline);
      if (page.savedAt !== undefined) {
        panel.querySelectorAll<HTMLButtonElement>('.like-button').forEach((button) => { button.disabled = true; });
      }
      const buildCard = (item: PostPreview & { hasLikesCount?: boolean }) => ({
        ...buildPostCard(item),
        offlineDeadline: item.body_preview ? item.offline_cache_until ?? 'invalid' : undefined,
        hasLikesCount: item.hasLikesCount ?? item.likes_count !== undefined,
        locked: item.locked,
        offline,
        canLike: !offline && !!bindLike,
        liked: item.liked_by_user,
        feedAuthor: feed ? {
          name: item.author.nickname, avatarUrl: item.author.avatar_url ?? AVATAR_PLACEHOLDER, href: publicProfileRoute(item.author.username),
        } : undefined,
      });
      const cards = page.items.map(buildCard);
      let previousCount = 0;
      if (append) {
        const grid = requireElement(panel, '[data-posts-grid]');
        previousCount = grid.children.length;
        grid.insertAdjacentHTML(
          'beforeend', cards.map((card) => postCardTemplate(card)).join('')
        );
        if (moreText) {
          moreText.textContent = '';
        }
      } else {
        const isEmpty = cards.length === 0 && cursor === null;
        const filteredEmpty = isEmpty && onlineOnly();
        panel.innerHTML = postsListTemplate({
          publicProfile: !feed, feed, cards, isEmpty, hasMore: cursor !== null,
          feedStatus: filteredEmpty ? 'Посты не найдены' : undefined,
          feedStatusDetail: filteredEmpty ? 'Попробуйте изменить запрос, тему или фильтры' : undefined,
          feedStatusMobileDetail: filteredEmpty ? 'Попробуйте изменить запрос или фильтры' : undefined,
        });
      }
      if (!offline && bindLike && cards.length > 0) {
        const grid = requireElement(panel, '[data-posts-grid]');
        const bindCard = (card: Element, item: PostPreview): HTMLButtonElement | null => {
          const button = card.querySelector<HTMLButtonElement>('.post-card__like');
          if (button) {
            bindLike(button, item, (post) => {
              if (!active || offline || !card.isConnected) {
                return null;
              }
              const fresh = postToPreview(post, item.comments_count);
              card.insertAdjacentHTML('beforebegin', postCardTemplate(buildCard(fresh)));
              const replacement = card.previousElementSibling!;
              card.remove();
              expiry.refresh();
              return bindCard(replacement, fresh);
            });
          }
          return button;
        };
        page.items.forEach((item, index) => bindCard(grid.children[previousCount + index], item));
      }
      expiry.refresh();
      const more = panel.querySelector<HTMLElement>('[data-posts-more]');
      retryAction = offline ? () => { void load(false, 'offline'); } : undefined;
      if (more) {
        more.hidden = cursor === null;
        if (cursor !== null) {
          observer.observe(more);
        }
      }
    } catch (error) {
      if (!active || id !== request) {
        return;
      }
      unavailable = isBackendUnavailable(error) && (!onlineOnly() || !navigator.onLine);
      const keepOfflineCards = keepCards && mode === 'offline' && offline && !onlineOnly() && (!profilePosts || unavailable);
      if (profilePosts && !unavailable && !append) {
        offline = false;
      }
      offline ||= !onlineOnly() && offlineEnabled && unavailable;
      if (offline) {
        panel.querySelectorAll<HTMLButtonElement>('.like-button').forEach((button) => { button.disabled = true; });
        expiry.refresh();
      }
      const filteredOffline = onlineOnly() && !navigator.onLine;
      const message = append ? 'Не удалось загрузить ещё публикации' : 'Не удалось загрузить публикации';
      if (moreText) {
        moreText.textContent = message;
      } else if (!keepOfflineCards) {
        panel.innerHTML = postsListTemplate(feed ? {
          feedStatus: filteredOffline ? 'Результаты недоступны без интернета' : 'Не удалось загрузить посты',
          feedStatusDetail: onlineOnly() && !filteredOffline ? 'Запрос и фильтры сохранены' : undefined,
          isError: true,
        } : { message, isError: true });
      }
      const retry = () => { void load(append && (feed || !offline), keepOfflineCards ? 'offline' : 'replace'); };
      const button = keepOfflineCards ? null : panel.querySelector<HTMLButtonElement>('[data-feed-retry]');
      if (button) {
        button.hidden = false;
        button.onclick = retry;
      }
      retryAction = button ? undefined : retry;
    } finally {
      stopLoading?.();
      if (active && id === request) {
        skeleton.cancel();
        if (feedStatus) {
          feedStatus.textContent = '';
        }
        busyRegion?.setAttribute('aria-busy', 'false');
        busy = false;
        setRefreshNotice(retryAction ? { pending: false } : null, retryAction);
        if (recoverAfterLoad) {
          recoverAfterLoad = false;
          if (active && (unavailable || offline)) {
            void load(false, 'offline');
          }
        }
      }
    }
  }

  const sortMenu = new SortMenu(requireElement(sortRoot, '.sort-menu'), (value) => {
    const option = POST_SORT_OPTIONS.find((item) => item.value === value);
    if (option) {
      sort = option.value;
      void load(false, 'refresh');
    }
  });
  const unbindRecovery = bindOfflineRecovery(() => {
    if (busy) {
      recoverAfterLoad = true;
    } else {
      void load(false, 'offline');
    }
  }, () => offlineEnabled && active && unavailable);
  const handleOffline = () => {
    if (offlineEnabled && active) {
      if (onlineOnly()) {
        void load();
        return;
      }
      unavailable = true;
      offline = true;
      panel.querySelectorAll<HTMLButtonElement>('.like-button').forEach((button) => { button.disabled = true; });
      expiry.refresh();
      if (!busy) {
        void load(false, 'offline');
      }
    }
  };
  window.addEventListener('offline', handleOffline);
  if (retainedOffline) {
    expiry.refresh();
  }
  void load(false, retainedOffline ? 'offline' : 'replace');
  return {
    reload: (refresh = false) => { void load(false, refresh ? 'refresh' : 'replace'); },
    destroy: () => {
      skeleton.cancel();
      cancelLoading(panel);
      active = false;
      setRefreshNotice(null);
      window.removeEventListener('offline', handleOffline);
      unbindRecovery();
      expiry.destroy();
      unbindCovers();
      observer.disconnect();
      sortMenu.destroy();
    },
  };
}
