import type { StatisticsPost } from '@/modules/api/statistics.types.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { bindStatisticsPostsList } from './statisticsList.ts';
import template from './statisticsPosts.hbs';
import cardsTemplate from './statisticsPostsCards.hbs';
import rowsTemplate from './statisticsPostsRows.hbs';
import './statisticsPosts.css';

const countFormat = new Intl.NumberFormat('ru');
const plural = new Intl.PluralRules('ru');
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' });
// Пробел перед валютой остаётся неразрывным, перенос возможен между разрядами.
const allowDigitGroupWrap = (value: string) => value.replace(/[\u00A0\u202F](?=\d)/gu, ' ');
const formatCount = (value: number | null) => value === null ? '—' : allowDigitGroupWrap(countFormat.format(value));

function formatMetric(value: number | null, label: string, one: string, few: string, many: string): string {
  if (value === null) {
    return `${label} —`;
  }
  const forms = { one, few, many, other: many, zero: many, two: few };
  return `${formatCount(value)} ${forms[plural.select(value)]}`;
}

function preparePost(post: StatisticsPost, currency: string) {
  const date = new Date(post.published_at);
  const dateFormat = date.getFullYear() === new Date().getFullYear() ? shortDate : fullDate;
  const donations = post.donations_minor === null ? '—' : allowDigitGroupWrap(formatMoney(post.donations_minor, currency));
  return {
    title: post.title,
    publishedAt: post.published_at,
    date: Number.isFinite(date.getTime()) ? dateFormat.format(date) : '—',
    cover: post.cover_url ? getAttachmentUrl(post.cover_url) : null,
    donations,
    donationsLabel: post.donations_minor === null ? 'Пожертвования —' : `${donations} пожертвований`,
    subscribers: formatCount(post.new_subscribers_count),
    views: formatCount(post.views_count),
    likes: formatCount(post.likes_count),
    metrics: [
      formatMetric(post.views_count, 'Просмотры', 'просмотр', 'просмотра', 'просмотров'),
      formatMetric(post.new_subscribers_count, 'Подписчики', 'подписчик', 'подписчика', 'подписчиков'),
      formatMetric(post.likes_count, 'Лайки', 'лайк', 'лайка', 'лайков'),
    ],
  };
}

/** Подключает выдачу постов к панели статистики автора. */
export function bindStatisticsPosts(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  root.innerHTML = template({});
  const loading = requireElement<HTMLElement>(root, '[data-posts-loading]');
  const error = requireElement<HTMLElement>(root, '[data-posts-error]');
  const empty = requireElement<HTMLElement>(root, '[data-posts-empty]');
  const table = requireElement<HTMLElement>(root, '.statistics-posts__table');
  const rows = requireElement(root, 'tbody');
  const cards = requireElement<HTMLElement>(root, '.statistics-posts__cards');
  const sentinel = requireElement<HTMLElement>(root, '[data-posts-next]');
  const errorText = requireElement(error, '[role="alert"]');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const observer = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting && !root.hidden) {
      list.loadMore();
    }
  }, { rootMargin: '0px 0px 160px' });

  const list = bindStatisticsPostsList({ context, onAccessDenied, onChange: ({ page, loading: phase, error: failure }) => {
    const hasRows = Boolean(page?.items.length);
    table.setAttribute('aria-busy', String(Boolean(phase)));
    cards.setAttribute('aria-busy', String(Boolean(phase)));
    loading.hidden = !phase;
    loading.textContent = phase === 'more' ? 'Загружаем ещё посты…' : 'Загружаем посты…';
    error.hidden = !failure;
    errorText.textContent = failure?.portion === 'more' ? 'Не удалось загрузить ещё посты' : 'Не удалось загрузить посты';
    empty.hidden = hasRows || page?.next_cursor !== null;
    table.hidden = !hasRows;
    cards.hidden = !hasRows;
    if (!page) {
      rows.replaceChildren();
      cards.replaceChildren();
    } else if (page.items.length > rows.childElementCount) {
      const items = page.items.slice(rows.childElementCount).map((post) => preparePost(post, page.currency));
      rows.insertAdjacentHTML('beforeend', rowsTemplate({ items }));
      cards.insertAdjacentHTML('beforeend', cardsTemplate({ items }));
    }
    observer.disconnect();
    sentinel.hidden = !page || page.next_cursor === null || Boolean(failure || phase);
    if (!sentinel.hidden) {
      observer.observe(sentinel);
    }
  } });

  root.addEventListener('error', ({ target }) => {
    if (target instanceof HTMLImageElement) {
      target.hidden = true;
    }
  }, { capture: true, signal });
  requireElement(root, '[data-posts-retry]').addEventListener('click', () => {
    root.focus({ preventScroll: true });
    list.retry();
  }, { signal });

  return {
    update: list.update,
    destroy(): void {
      lifecycle.abort();
      observer.disconnect();
      list.destroy();
    },
  };
}
