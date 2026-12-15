import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import template from './statisticsActiveSubscribers.hbs';
import rowsTemplate from './statisticsActiveSubscribersRows.hbs';
import { bindStatisticsActiveSubscribersList } from './statisticsList.ts';
import './statisticsActiveSubscribers.css';

const localDate = new Intl.DateTimeFormat('ru', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Подключает список активных подписчиков независимо от периода графика. */
export function bindActiveSubscribers(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  root.innerHTML = template({});
  const rows = requireElement(root, 'tbody');
  const table = requireElement<HTMLTableElement>(root, 'table');
  const empty = requireElement<HTMLElement>(root, '[data-active-empty]');
  const loading = requireElement<HTMLElement>(root, '[data-active-loading]');
  const error = requireElement<HTMLElement>(root, '[data-active-error]');
  const errorText = requireElement(error, '[role="alert"]');
  const sentinel = requireElement<HTMLElement>(root, '[data-active-next]');
  const lifecycle = new AbortController();
  const observer = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting) {
      list.loadMore();
    }
  }, { rootMargin: '0px 0px 160px' });

  const list = bindStatisticsActiveSubscribersList({ context, onAccessDenied, onChange: ({ page, loading: phase, error: failure }) => {
    const hasRows = Boolean(page?.items.length);
    table.hidden = !hasRows;
    table.setAttribute('aria-busy', String(Boolean(phase)));
    empty.hidden = hasRows || page?.next_cursor !== null || Boolean(phase || failure);
    loading.hidden = !phase;
    loading.textContent = phase === 'more' ? 'Загружаем ещё подписчиков…' : 'Загружаем подписчиков…';
    error.hidden = !failure;
    errorText.textContent = failure?.portion === 'more' ? 'Не удалось загрузить ещё подписчиков' : 'Не удалось загрузить подписчиков';
    if (!page) {
      rows.replaceChildren();
    } else {
      const items = page.items.slice(rows.childElementCount).map(({ user, tier, subscribed_at }) => ({
        user, tier, subscribed_at, archived: tier.status === 'archived', date: localDate.format(new Date(subscribed_at)),
      }));
      if (items.length) {
        rows.insertAdjacentHTML('beforeend', rowsTemplate({ items }));
      }
    }
    observer.disconnect();
    sentinel.hidden = !page || page.next_cursor === null || Boolean(phase || failure);
    if (!sentinel.hidden) {
      observer.observe(sentinel);
    }
  } });

  requireElement(root, '[data-active-retry]').addEventListener('click', () => {
    root.focus({ preventScroll: true });
    list.retry();
  }, { signal: lifecycle.signal });

  return {
    update(visible: boolean): void {
      list.update({}, visible);
    },
    destroy(): void {
      lifecycle.abort();
      observer.disconnect();
      list.destroy();
    },
  };
}
