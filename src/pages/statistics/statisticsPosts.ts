import type { StatisticsPost } from '@/modules/api/statistics.types.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { bindStatisticsPostsList } from './statisticsList.ts';
import template from './statisticsPosts.hbs';
import rowsTemplate from './statisticsPostsRows.hbs';
import './statisticsPosts.css';

const countFormat = new Intl.NumberFormat('ru');
const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' });
const formatCount = (value: number | null) => value === null ? '—' : countFormat.format(value);

function preparePost(post: StatisticsPost, currency: string) {
  const date = new Date(post.published_at);
  const dateFormat = date.getFullYear() === new Date().getFullYear() ? shortDate : fullDate;
  return {
    title: post.title,
    publishedAt: post.published_at,
    date: Number.isFinite(date.getTime()) ? dateFormat.format(date) : '—',
    cover: post.cover_url ? getAttachmentUrl(post.cover_url) : null,
    donations: post.donations_minor === null ? '—' : formatMoney(post.donations_minor, currency),
    subscribers: formatCount(post.new_subscribers_count),
    views: formatCount(post.views_count),
    likes: formatCount(post.likes_count),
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
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  const list = bindStatisticsPostsList({ context, onAccessDenied, onChange: ({ page, loading: phase, error: failure }) => {
    const hasRows = Boolean(page?.items.length);
    table.setAttribute('aria-busy', String(Boolean(phase)));
    loading.hidden = phase !== 'initial';
    error.hidden = failure?.portion !== 'initial';
    empty.hidden = hasRows || page?.next_cursor !== null;
    table.hidden = !hasRows;
    rows.innerHTML = page && hasRows ? rowsTemplate({ items: page.items.map((post) => preparePost(post, page.currency)) }) : '';
  } });

  root.addEventListener('error', ({ target }) => {
    if (target instanceof HTMLImageElement) {
      target.hidden = true;
    }
  }, { capture: true, signal });
  requireElement(root, '[data-posts-retry]').addEventListener('click', () => {
    root.focus();
    list.retry();
  }, { signal });

  return {
    update: list.update,
    destroy(): void {
      lifecycle.abort();
      list.destroy();
    },
  };
}
