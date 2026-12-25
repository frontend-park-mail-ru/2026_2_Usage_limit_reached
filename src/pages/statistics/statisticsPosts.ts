import { Modal } from '@/components/modal/modal.ts';
import { normalizeStatisticsSearch } from '@/modules/api/statistics.ts';
import type { StatisticsPeriodQuery, StatisticsPost, StatisticsPostsSort } from '@/modules/api/statistics.types.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { setFieldError } from '@/modules/validation/bindForm.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { bindStatisticsPostsList } from './statisticsList.ts';
import { bindStatisticsListSkeleton } from './statisticsListSkeleton.ts';
import template from './statisticsPosts.hbs';
import cardsTemplate from './statisticsPostsCards.hbs';
import rowsTemplate from './statisticsPostsRows.hbs';
import './statisticsPosts.css';

const VIEWS_DESCRIPTION = 'Учитывается только первое открытие поста каждым авторизованным пользователем. Ваши просмотры не учитываются.';

const SORT_COLUMNS = {
  published: { label: 'Опубликовано', short: 'Дата', descending: 'new', ascending: 'old' },
  donations: { label: 'Пожертвования', short: 'Сумма', descending: 'donations_desc', ascending: 'donations_asc' },
  views: { label: 'Просмотры', short: 'Просмотры', descending: 'views_desc', ascending: 'views_asc' },
  subscribers: { label: 'Подписчики', short: 'Подписчики', descending: 'subscribers_desc', ascending: 'subscribers_asc' },
  likes: { label: 'Лайки', short: 'Лайки', descending: 'likes_desc', ascending: 'likes_asc' },
} as const satisfies Record<string, { label: string; short: string; descending: StatisticsPostsSort; ascending: StatisticsPostsSort }>;
const { published, donations: donationsColumn, views, subscribers, likes } = SORT_COLUMNS;
const COLUMNS = [published, donationsColumn, subscribers, views, likes];
const SORT_OPTIONS = Object.values(SORT_COLUMNS).flatMap(({ label, short, descending, ascending }) => [
  { value: descending, label: descending === 'new' ? 'Сначала новые' : `${label} по убыванию`, short: `${short} ↓` },
  { value: ascending, label: ascending === 'old' ? 'Сначала старые' : `${label} по возрастанию`, short: `${short} ↑` },
]);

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

function bindViewsTooltip(table: HTMLElement, tooltip: HTMLElement, signal: AbortSignal): () => void {
  const trigger = requireElement<HTMLButtonElement>(table, '[aria-describedby="statistics-posts-views-description"]');
  const close = () => tooltip.hidePopover();

  const show = () => {
    const anchor = trigger.getBoundingClientRect();
    const bounds = table.getBoundingClientRect();
    const left = Math.max(anchor.left, bounds.left, 0);
    const right = Math.min(anchor.right, bounds.right, document.documentElement.clientWidth);
    if (left >= right || !anchor.height) {
      return;
    }

    tooltip.showPopover();
    const { width, height } = tooltip.getBoundingClientRect();
    const inset = 8;
    const maxLeft = document.documentElement.clientWidth - width - inset;
    const bottom = document.documentElement.clientHeight - inset;
    tooltip.style.left = `${Math.max(inset, Math.min(maxLeft, (left + right - width) / 2))}px`;
    tooltip.style.top = `${anchor.bottom + height <= bottom ? anchor.bottom : Math.max(inset, anchor.top - height)}px`;
  };

  const leave = (event: PointerEvent) => {
    if (event.relatedTarget instanceof Node
      && (trigger.contains(event.relatedTarget) || tooltip.contains(event.relatedTarget))) {
      return;
    }
    if (!trigger.matches(':focus-visible')) {
      close();
    }
  };
  trigger.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') {
      show();
    }
  }, { signal });
  trigger.addEventListener('pointerleave', leave, { signal });
  tooltip.addEventListener('pointerleave', leave, { signal });
  trigger.addEventListener('focus', () => {
    if (trigger.matches(':focus-visible')) {
      show();
    }
  }, { signal });
  trigger.addEventListener('blur', () => {
    if (!trigger.matches(':hover') && !tooltip.matches(':hover')) {
      close();
    }
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && tooltip.matches(':popover-open')) {
      close();
    }
  }, { signal });
  window.addEventListener('scroll', close, { signal, capture: true });
  window.addEventListener('resize', close, { signal });
  signal.addEventListener('abort', close, { once: true });
  return close;
}

/** Подключает выдачу постов к панели статистики автора. */
export function bindStatisticsPosts(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  root.innerHTML = template({
    columns: COLUMNS.map((column) => ({ ...column, describeViews: column === views })),
    viewsDescription: VIEWS_DESCRIPTION,
    sortOptions: SORT_OPTIONS, skeletonRows: Array(9).fill(null), skeletonCards: Array(3).fill(null),
  });
  const loading = requireElement<HTMLElement>(root, '[data-posts-loading]');
  const error = requireElement<HTMLElement>(root, '[data-posts-error]');
  const empty = requireElement<HTMLElement>(root, '[data-posts-empty]');
  const searchEmpty = requireElement<HTMLElement>(root, '[data-posts-search-empty]');
  const form = requireElement<HTMLFormElement>(root, '.statistics-posts__search');
  const input = requireElement<HTMLInputElement>(form, '[name="q"]');
  const table = requireElement<HTMLElement>(root, '.statistics-posts__table');
  const rows = requireElement(root, 'tbody');
  const cards = requireElement<HTMLElement>(root, '.statistics-posts__cards');
  const skeletonRows = requireElement<HTMLElement>(root, '[data-posts-skeleton-rows]');
  const skeletonCards = requireElement<HTMLElement>(root, '[data-posts-skeleton-cards]');
  const sentinel = requireElement<HTMLElement>(root, '[data-posts-next]');
  const errorText = requireElement(error, '[role="alert"]');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const viewsDetails = requireElement<HTMLDetailsElement>(root, '.statistics-posts__views-details');
  const closeViewsTooltip = bindViewsTooltip(table, requireElement(root, '.statistics-posts__views-tooltip'), signal);
  const skeleton = bindStatisticsListSkeleton(signal, skeletonRows, skeletonCards);
  let period: StatisticsPeriodQuery = {};
  let visible = false;
  let q: string | undefined;
  let sort: StatisticsPostsSort = donationsColumn.descending;
  const sortControls = COLUMNS.map(({ descending, ascending }) => {
    const header = requireElement(root, `[data-posts-sort="${descending}"]`);
    const column = requireElement(root, `[data-posts-column="${descending}"]`);
    const button = requireElement<HTMLButtonElement>(header, 'button');
    return { header, column, button, descending, ascending };
  });
  const sortTrigger = requireElement<HTMLButtonElement>(root, '[data-posts-sort-trigger]');
  const sortSheet = requireElement<HTMLDialogElement>(root, '#statistics-posts-sort');
  const sheetOptions = [...sortSheet.querySelectorAll<HTMLButtonElement>('[data-posts-sort-option]')];
  const isCompact = () => getComputedStyle(form).getPropertyValue('--posts-compact') === '1';
  const sortModal = new Modal(sortSheet, () => {
    if (sortSheet.open) {
      return;
    }
    sortTrigger.setAttribute('aria-expanded', 'false');
    if (visible && !root.hidden) {
      const activeHeader = sortControls.find(({ header }) => header.hasAttribute('aria-sort'))?.button;
      const focus = isCompact() ? sortTrigger : (table.hidden ? input : activeHeader ?? input);
      focus.focus({ preventScroll: true });
    }
  });
  const layoutObserver = new ResizeObserver(() => {
    const compact = isCompact();
    input.placeholder = compact ? 'Найти пост' : 'Поиск по постам';
    closeViewsTooltip();
    if (viewsDetails.open && getComputedStyle(viewsDetails).display === 'none') {
      viewsDetails.open = false;
    }
    if (!compact && sortSheet.open) {
      sortModal.close();
    }
  });
  layoutObserver.observe(requireElement(root, '.statistics-posts__header'));
  const observer = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting && !root.hidden) {
      list.loadMore();
    }
  }, { rootMargin: '0px 0px 160px' });

  const list = bindStatisticsPostsList({ context, onAccessDenied, onChange: ({ page, loading: phase, error: failure }) => {
    const hasRows = Boolean(page?.items.length);
    skeleton.update(phase);
    rows.setAttribute('aria-busy', String(Boolean(phase)));
    cards.setAttribute('aria-busy', String(Boolean(phase)));
    loading.hidden = !phase;
    loading.textContent = phase === 'more' ? 'Загружаем ещё посты…' : 'Загружаем посты…';
    error.hidden = !failure;
    errorText.textContent = failure?.portion === 'more' ? 'Не удалось загрузить ещё посты' : 'Не удалось загрузить посты';
    const isEmpty = !hasRows && page?.next_cursor === null && !failure && !phase;
    empty.hidden = !isEmpty || Boolean(q);
    searchEmpty.hidden = !isEmpty || !q;
    const showTable = hasRows || phase === 'initial';
    if (!showTable && table.contains(document.activeElement)) {
      input.focus({ preventScroll: true });
    }
    table.hidden = !showTable;
    if (!showTable) {
      closeViewsTooltip();
    }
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

  function refresh(): void {
    list.update({ ...period, q, sort }, visible);
  }

  function renderSort(): void {
    for (const [index, option] of SORT_OPTIONS.entries()) {
      const selected = sort === option.value;
      sheetOptions[index].setAttribute('aria-pressed', String(selected));
      if (selected) {
        sortTrigger.textContent = option.short;
        sortTrigger.setAttribute('aria-label', `Сортировка: ${option.label}`);
      }
    }
    for (const { header, column, descending, ascending } of sortControls) {
      const active = sort === descending || sort === ascending;
      column.toggleAttribute('data-posts-active', active);
      if (active) {
        header.setAttribute('aria-sort', sort === descending ? 'descending' : 'ascending');
      } else {
        header.removeAttribute('aria-sort');
      }
    }
  }

  function applySort(next: StatisticsPostsSort): void {
    if (next !== sort) {
      sort = next;
      renderSort();
      refresh();
    }
  }

  for (const { button, descending, ascending } of sortControls) {
    button.addEventListener('click', () => applySort(sort === descending ? ascending : descending), { signal });
  }
  sortTrigger.addEventListener('click', () => {
    sortModal.open();
    sortTrigger.setAttribute('aria-expanded', 'true');
    sheetOptions.find((option) => option.getAttribute('aria-pressed') === 'true')?.focus();
  }, { signal });
  sheetOptions.forEach((button, index) => button.addEventListener('click', () => {
    sortModal.close();
    applySort(SORT_OPTIONS[index].value);
  }, { signal }));
  renderSort();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = normalizeStatisticsSearch(input.value);
    const length = query ? [...query].length : 0;
    if (length === 1 || length > 64) {
      setFieldError(form, 'q', 'Введите от 2 до 64 символов');
      input.focus();
      return;
    }
    setFieldError(form, 'q', null);
    q = query;
    refresh();
  }, { signal });
  input.addEventListener('input', () => setFieldError(form, 'q', null), { signal });
  requireElement(root, '[data-posts-clear]').addEventListener('click', () => {
    input.value = '';
    setFieldError(form, 'q', null);
    input.focus({ preventScroll: true });
    q = undefined;
    refresh();
  }, { signal });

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
    update(value: StatisticsPeriodQuery, isVisible: boolean): void {
      closeViewsTooltip();
      if (!isVisible) {
        viewsDetails.open = false;
      }
      period = value;
      visible = isVisible;
      skeleton.setVisible(isVisible);
      if (!visible && sortSheet.open) {
        sortModal.close();
      }
      refresh();
    },
    destroy(): void {
      lifecycle.abort();
      observer.disconnect();
      layoutObserver.disconnect();
      sortModal.destroy();
      list.destroy();
    },
  };
}
