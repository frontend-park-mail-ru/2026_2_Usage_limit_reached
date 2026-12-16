import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { Modal } from '@/components/modal/modal.ts';
import type { StatisticsPresetPeriod } from '@/modules/api/statistics.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';

export const DEFAULT_STATISTICS_PERIOD: StatisticsPresetPeriod = '30d';

const PERIOD_LABELS: Record<StatisticsPresetPeriod, string> = {
  '7d': 'За 7 дней',
  '30d': 'За 30 дней',
  year: 'За год',
  all: 'За всё время',
};

export const STATISTICS_PERIOD_MENU = {
  label: PERIOD_LABELS[DEFAULT_STATISTICS_PERIOD],
  options: (Object.keys(PERIOD_LABELS) as StatisticsPresetPeriod[]).map((value) => ({
    value, label: PERIOD_LABELS[value], selected: value === DEFAULT_STATISTICS_PERIOD,
  })),
};

/** Подключает меню готовых периодов к состоянию страницы. */
export function bindStatisticsPeriod(root: HTMLElement, onChange: (value: StatisticsPresetPeriod) => void): () => void {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const mobile = window.matchMedia('(max-width: 720px)');
  const button = requireElement<HTMLButtonElement>(root, '.statistics__period');
  const label = requireElement(root, '[data-period-label]');
  const items = root.querySelectorAll<HTMLButtonElement>('[data-action]');
  const sheet = requireElement<HTMLDialogElement>(root, '.statistics__period-sheet');
  const modal = new Modal(sheet, () => {
    if (mobile.matches && !sheet.open) {
      button.setAttribute('aria-expanded', 'false');
      button.focus({ preventScroll: true });
    }
  });
  let selected = DEFAULT_STATISTICS_PERIOD;
  let menu: ActionMenu | undefined;

  function select(action: string): void {
    const option = STATISTICS_PERIOD_MENU.options.find(({ value }) => value === action);
    if (!option || option.value === selected) {
      return;
    }
    selected = option.value;
    label.textContent = option.label;
    items.forEach((item) => {
      const attribute = item.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed';
      item.setAttribute(attribute, String(item.dataset.action === selected));
    });
    onChange(selected);
  }

  function updatePresentation(): void {
    const wasOpen = button.getAttribute('aria-expanded') === 'true';
    menu?.destroy();
    modal.close();
    menu = mobile.matches ? undefined : new ActionMenu(root, select);
    button.setAttribute('aria-haspopup', menu ? 'menu' : 'dialog');
    button.setAttribute('aria-controls', menu ? 'statistics-period-menu' : sheet.id);
    button.setAttribute('aria-expanded', 'false');
    if (wasOpen) {
      button.focus({ preventScroll: true });
    }
  }

  button.addEventListener('click', () => {
    if (mobile.matches) {
      modal.open();
      button.setAttribute('aria-expanded', 'true');
      sheet.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }
  }, { signal });
  sheet.addEventListener('click', (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-action]') : null;
    if (item) {
      modal.close();
      select(item.dataset.action ?? '');
    }
  }, { signal });
  mobile.addEventListener('change', updatePresentation, { signal });
  updatePresentation();

  return () => {
    lifecycle.abort();
    menu?.destroy();
    modal.destroy();
  };
}
