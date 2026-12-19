import searchTemplate from './search.hbs';
import authorResultTemplate from './authorResult.hbs';
import { bindChipRow } from '@/components/chipRow/chipRow.ts';
import { publicProfileRoute } from '@/app/paths.ts';
import { searchAuthors } from '@/modules/api/authors.ts';
import { checkSession } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { setFieldError } from '@/modules/validation/bindForm.ts';
import { PROFILE_CATEGORIES } from '@/pages/settings/settings.constants.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { bindPaginationSkeleton } from '@/utils/helpers/delayedLoading.ts';

const MAX_CATEGORIES = 5;

/** Показывает форму поиска авторов. */
export function renderSearch(): string {
  return searchTemplate({ categories: PROFILE_CATEGORIES, maxCategories: MAX_CATEGORIES });
}

/** Подключает поиск и отключает его при уходе со страницы. */
export function initSearch(root: HTMLElement): () => void {
  const form = requireElement<HTMLFormElement>(root, '.author-search__form');
  const input = requireElement<HTMLInputElement>(form, '#author-query');
  const status = requireElement<HTMLElement>(root, '[data-search-status]');
  const results = requireElement<HTMLUListElement>(root, '[data-search-results]');
  const skeleton = requireElement<HTMLTemplateElement>(root, '[data-search-skeleton]');
  const pagination = bindPaginationSkeleton(results, requireElement(skeleton.content, '.author-search__result'));
  const retry = requireElement<HTMLElement>(root, '[data-search-retry]');
  const events = new AbortController();
  const { signal } = events;
  bindChipRow(root, signal);
  const filter = requireElement(form, '.author-search__filter');
  const trigger = requireElement<HTMLButtonElement>(filter, '.author-search__categories');
  const panel = requireElement<HTMLDialogElement>(filter, '#author-categories');
  const chips = requireElement<HTMLElement>(root, '.author-search__chips');
  const options = [...panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const mobile = window.matchMedia('(max-width: 720px)');
  let tags: string[] = [];
  let q = '';
  let version = 0;
  let cursor: string | null = null;

  function updateCategoryOptions(): void {
    const atLimit = options.filter((option) => option.checked).length >= MAX_CATEGORIES;
    options.forEach((option) => { option.disabled = atLimit && !option.checked; });
  }

  const observer = new IntersectionObserver((entries) => {
    if (retry.hidden && entries.some((entry) => entry.isIntersecting)) {
      loadMore();
    }
  }, { rootMargin: '200px' });

  function loadMore(): void {
    if (cursor !== null) {
      void load(cursor);
    }
  }

  function applyTags(next: string[]): void {
    tags = next;
    trigger.textContent = tags.length ? `Категории · ${tags.length}` : 'Категории';
    chips.hidden = tags.length === 0;
    chips.querySelectorAll<HTMLButtonElement>('[data-tag]').forEach((chip) => {
      chip.hidden = !tags.includes(chip.dataset.tag ?? '');
    });
    search();
  }

  function updateQuery(): boolean {
    const query = input.value.trim();
    const length = [...query].length;
    if (length === 1 || length > 64) {
      setFieldError(form, 'q', 'Введите от 2 до 64 символов');
      input.focus();
      return false;
    }
    q = query;
    return true;
  }

  input.addEventListener('input', () => setFieldError(form, 'q', null), { signal });

  trigger.addEventListener('click', () => {
    if (panel.open) {
      panel.close();
      return;
    }
    options.forEach((option) => { option.checked = tags.includes(option.value); });
    updateCategoryOptions();
    if (mobile.matches) {
      panel.showModal();
    } else {
      panel.show();
    }
    trigger.setAttribute('aria-expanded', 'true');
  }, { signal });
  panel.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', String(panel.open));
  }, { signal });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      panel.close();
      trigger.focus();
    }
  }, { signal });
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && (event.target === panel || !filter.contains(event.target))) {
      panel.close();
    }
  }, { signal });
  mobile.addEventListener('change', () => panel.close(), { signal });
  panel.addEventListener('change', updateCategoryOptions, { signal });
  requireElement(panel, '[data-category-reset]').addEventListener('click', () => {
    options.forEach((option) => { option.checked = false; });
    updateCategoryOptions();
  }, { signal });
  requireElement(panel, '[data-category-apply]').addEventListener('click', () => {
    panel.close();
    if (!updateQuery()) {
      return;
    }
    trigger.focus();
    applyTags(options.filter((option) => option.checked).map((option) => option.value));
  }, { signal });
  chips.addEventListener('click', (event) => {
    const chip = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-tag]') : null;
    if (chip) {
      trigger.focus();
      applyTags(tags.filter((tag) => tag !== chip.dataset.tag));
    }
  }, { signal });

  results.addEventListener('error', (event) => {
    if (event.target instanceof HTMLImageElement) {
      event.target.remove();
    }
  }, { capture: true, signal });

  function search(): void {
    version += 1;
    void load(null);
  }

  async function load(next: string | null): Promise<void> {
    const submitted = version;
    observer.disconnect();
    pagination.cancel();
    cursor = null;
    retry.hidden = true;
    if (!q && tags.length === 0) {
      results.replaceChildren();
      results.hidden = true;
      results.removeAttribute('aria-busy');
      status.textContent = '';
      return;
    }
    results.setAttribute('aria-busy', 'true');
    if (next === null) {
      results.replaceChildren(...Array.from({ length: 7 }, () => skeleton.content.cloneNode(true)));
    } else {
      pagination.show();
    }
    results.hidden = false;
    status.textContent = next === null ? 'Ищем авторов…' : 'Загружаем ещё авторов…';

    try {
      const page = await searchAuthors(q, tags, next);
      if (version !== submitted) {
        return;
      }
      pagination.cancel();
      if (next === null) {
        results.replaceChildren();
      }
      results.insertAdjacentHTML('beforeend', page.items.map((author) => authorResultTemplate({
        ...author,
        href: publicProfileRoute(author.username),
        initials: author.nickname.trim().split(/\s+/u).slice(0, 2)
          .map((part) => [...part][0] ?? '').join('').toUpperCase(),
      })).join(''));
      results.hidden = results.childElementCount === 0;
      cursor = page.next_cursor;
      status.textContent = results.hidden && cursor === null ? 'Авторы не найдены' : '';
      if (cursor !== null) {
        observer.observe(status);
      }
    } catch {
      if (version === submitted) {
        pagination.cancel();
        if (next === null) {
          results.replaceChildren();
          results.hidden = true;
        }
        cursor = next;
        retry.hidden = next === null;
        status.textContent = next === null
          ? 'Не удалось найти авторов. Попробуйте ещё раз'
          : 'Не удалось загрузить ещё авторов';
      }
    } finally {
      if (version === submitted) {
        results.removeAttribute('aria-busy');
      }
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (updateQuery()) {
      search();
    }
  }, { signal });
  retry.addEventListener('click', loadMore, { signal });

  if (authStore.getState().status === 'unknown') {
    void checkSession().catch(() => {});
  }
  return () => {
    version += 1;
    pagination.cancel();
    observer.disconnect();
    events.abort();
  };
}
