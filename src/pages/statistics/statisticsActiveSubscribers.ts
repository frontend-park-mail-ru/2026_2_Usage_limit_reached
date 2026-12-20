import { Modal } from '@/components/modal/modal.ts';
import { normalizeStatisticsSearch } from '@/modules/api/statistics.ts';
import type { StatisticsActiveSubscribersSort } from '@/modules/api/statistics.types.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { setFieldError } from '@/modules/validation/bindForm.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import template from './statisticsActiveSubscribers.hbs';
import rowsTemplate from './statisticsActiveSubscribersRows.hbs';
import { bindStatisticsActiveSubscribersList } from './statisticsList.ts';
import { bindStatisticsListSkeleton } from './statisticsListSkeleton.ts';
import './statisticsActiveSubscribers.css';

const localDate = new Intl.DateTimeFormat('ru', { day: '2-digit', month: '2-digit', year: 'numeric' });
const SORT_LABELS = {
  new: 'Сначала новые', old: 'Сначала старые',
  tier_asc: 'Уровни по возрастанию', tier_desc: 'Уровни по убыванию',
} satisfies Record<StatisticsActiveSubscribersSort, string>;

/** Подключает список активных подписчиков независимо от периода графика. */
export function bindActiveSubscribers(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  root.innerHTML = template({ sortLabels: SORT_LABELS, skeletonRows: Array(4).fill(null) });
  const rows = requireElement(root, 'tbody');
  const skeletonRows = requireElement<HTMLElement>(root, '[data-active-skeleton]');
  const table = requireElement<HTMLTableElement>(root, 'table');
  const empty = requireElement<HTMLElement>(root, '[data-active-empty]');
  const searchEmpty = requireElement<HTMLElement>(root, '[data-active-search-empty]');
  const form = requireElement<HTMLFormElement>(root, 'form');
  const input = requireElement<HTMLInputElement>(form, '[name="q"]');
  const trigger = requireElement<HTMLButtonElement>(root, '[data-active-sort-trigger]');
  const sheet = requireElement<HTMLDialogElement>(root, '#active-subscribers-sort');
  const options = [...sheet.querySelectorAll<HTMLButtonElement>('[data-active-sort-option]')];
  const tierSort = requireElement<HTMLButtonElement>(table, '[data-active-tier-sort]');
  const dateSort = requireElement<HTMLButtonElement>(table, '[data-active-date-sort]');
  const loading = requireElement<HTMLElement>(root, '[data-active-loading]');
  const error = requireElement<HTMLElement>(root, '[data-active-error]');
  const errorText = requireElement(error, '[role="alert"]');
  const sentinel = requireElement<HTMLElement>(root, '[data-active-next]');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const skeleton = bindStatisticsListSkeleton(signal, skeletonRows);
  let visible = false;
  let sort: StatisticsActiveSubscribersSort = 'new';
  let q: string | undefined;
  const compact = () => getComputedStyle(trigger).display !== 'none';
  const modal = new Modal(sheet, () => {
    trigger.setAttribute('aria-expanded', 'false');
    if (visible && !sheet.open) {
      (compact() ? trigger : table.querySelector<HTMLButtonElement>('th[aria-sort] button') ?? input).focus({ preventScroll: true });
    }
  });
  const layout = new ResizeObserver(() => {
    if (sheet.open && !compact()) {
      modal.close();
    }
  });
  layout.observe(requireElement(root, '.active-subscribers'));
  const observer = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting) {
      list.loadMore();
    }
  }, { rootMargin: '0px 0px 160px' });

  const list = bindStatisticsActiveSubscribersList({ context, onAccessDenied, onChange: ({ page, loading: phase, error: failure }) => {
    const hasRows = Boolean(page?.items.length);
    const showTable = hasRows || phase === 'initial';
    skeleton.update(phase);
    if (!showTable && (table.contains(document.activeElement) || document.activeElement === trigger)) {
      input.focus({ preventScroll: true });
    }
    table.hidden = !showTable;
    trigger.hidden = !showTable;
    table.setAttribute('aria-busy', String(Boolean(phase)));
    const isEmpty = !hasRows && page?.next_cursor === null && !phase && !failure;
    empty.hidden = !isEmpty || Boolean(q);
    searchEmpty.hidden = !isEmpty || !q;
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

  function refresh(): void {
    list.update({ sort, q }, visible);
  }

  function setSort(next: StatisticsActiveSubscribersSort): void {
    sort = next;
    const byDate = sort === 'new' || sort === 'old';
    const active = byDate ? dateSort : tierSort;
    (byDate ? tierSort : dateSort).closest('th')?.removeAttribute('aria-sort');
    active.closest('th')?.setAttribute('aria-sort', sort === 'old' || sort === 'tier_asc' ? 'ascending' : 'descending');
    trigger.textContent = SORT_LABELS[sort];
    options.forEach((button) => { button.setAttribute('aria-pressed', String(button.dataset.activeSortOption === sort)); });
    refresh();
  }

  setSort(sort);
  tierSort.addEventListener('click', () => setSort(sort === 'tier_asc' ? 'tier_desc' : 'tier_asc'), { signal });
  dateSort.addEventListener('click', () => setSort(sort === 'new' ? 'old' : 'new'), { signal });
  trigger.addEventListener('click', () => {
    modal.open();
    trigger.setAttribute('aria-expanded', 'true');
    options.find((button) => button.dataset.activeSortOption === sort)?.focus();
  }, { signal });
  options.forEach((button) => button.addEventListener('click', () => {
    modal.close();
    setSort(button.dataset.activeSortOption as StatisticsActiveSubscribersSort);
  }, { signal }));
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
  requireElement(root, '[data-active-clear]').addEventListener('click', () => {
    input.value = '';
    input.focus({ preventScroll: true });
    form.requestSubmit();
  }, { signal });

  requireElement(root, '[data-active-retry]').addEventListener('click', () => {
    root.focus({ preventScroll: true });
    list.retry();
  }, { signal });

  return {
    update(isVisible: boolean): void {
      visible = isVisible;
      skeleton.setVisible(isVisible);
      if (!visible && sheet.open) {
        modal.close();
      }
      refresh();
    },
    destroy(): void {
      lifecycle.abort();
      modal.destroy();
      layout.disconnect();
      observer.disconnect();
      list.destroy();
    },
  };
}
