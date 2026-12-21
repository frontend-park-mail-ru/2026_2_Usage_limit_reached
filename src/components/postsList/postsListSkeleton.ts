import { LOADING_DELAY } from '@/utils/helpers/delayedLoading.ts';
import { FEED_SKELETON_CARDS, LIST_LOADING_MESSAGE } from './postsList.constants.ts';
import postsListTemplate from './postsList.hbs';

const MORE_SKELETON_CARDS = FEED_SKELETON_CARDS.slice(0, 3);

/** Управляет заменой выдачи и отложенным показом следующего ряда. */
export function bindPostsListSkeleton(panel: HTMLElement, hideSkeletonAuthor: boolean) {
  let timer: number | undefined;
  let status: HTMLElement | undefined;

  function cancel(): void {
    window.clearTimeout(timer);
    panel.inert = false;
    if (status) {
      panel.querySelector('[data-loading-more]')?.remove();
      status.classList.remove('skeleton-status');
      if (status.textContent === LIST_LOADING_MESSAGE) {
        status.textContent = '';
      }
      status = undefined;
    }
  }

  function show(delayed = false): void {
    cancel();
    if (panel.querySelector('.posts-list__skeletons')) {
      return;
    }
    const render = () => {
      panel.innerHTML = postsListTemplate({ skeletonCards: FEED_SKELETON_CARDS, hideSkeletonAuthor });
      panel.inert = false;
    };
    if (delayed && panel.firstElementChild) {
      panel.inert = true;
      timer = window.setTimeout(render, LOADING_DELAY);
    } else {
      render();
    }
  }

  function showMore(text: HTMLElement): void {
    cancel();
    status = text;
    text.classList.add('skeleton-status');
    text.textContent = LIST_LOADING_MESSAGE;
    timer = window.setTimeout(() => {
      panel.querySelector('[data-posts-more]')?.insertAdjacentHTML('beforebegin', postsListTemplate({
        skeletonCards: MORE_SKELETON_CARDS, hideSkeletonAuthor, loadingMore: true,
      }));
    }, LOADING_DELAY);
  }

  return { show, showMore, cancel };
}
