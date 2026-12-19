import { LOADING_DELAY } from '@/utils/helpers/delayedLoading.ts';
import { FEED_SKELETON_CARDS } from './postsList.constants.ts';
import postsListTemplate from './postsList.hbs';

/** При смене условий блокирует прежнюю выдачу до ответа или показа скелетонов. */
export function bindPostsListSkeleton(panel: HTMLElement, hideSkeletonAuthor: boolean) {
  let timer: number | undefined;

  function cancel(): void {
    window.clearTimeout(timer);
    panel.inert = false;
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

  return { show, cancel };
}
