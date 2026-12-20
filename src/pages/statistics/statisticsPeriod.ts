import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { Modal } from '@/components/modal/modal.ts';
import type { StatisticsPeriodQuery, StatisticsPresetPeriod } from '@/modules/api/statistics.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatStatisticsDate, mountStatisticsDates } from './statisticsDates.ts';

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

/** Подключает меню периода и панель выбора дат к состоянию страницы. */
export function bindStatisticsPeriod(root: HTMLElement, onChange: (value: StatisticsPeriodQuery) => void): () => void {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const mobile = window.matchMedia('(max-width: 720px)');
  const button = requireElement<HTMLButtonElement>(root, '.statistics__period');
  const label = requireElement(root, '[data-period-label]');
  const items = root.querySelectorAll<HTMLButtonElement>('[aria-checked], [aria-pressed]');
  const sheet = requireElement<HTMLDialogElement>(root, '.statistics__period-sheet');
  const modal = new Modal(sheet, () => {
    if (mobile.matches && !sheet.open && button.getAttribute('aria-controls') === sheet.id) {
      button.setAttribute('aria-expanded', 'false');
      button.focus({ preventScroll: true });
    }
  });
  let selected: StatisticsPeriodQuery = { period: DEFAULT_STATISTICS_PERIOD };
  let menu: ActionMenu | undefined;
  const viewport = window.visualViewport;
  const picker = mountStatisticsDates(root, (range) => {
    pickerModal.close();
    applyPeriod(range);
  });
  const { dialog } = picker;
  const pickerModal = new Modal(dialog, () => {
    if (!dialog.open && button.getAttribute('aria-controls') === dialog.id) {
      syncTrigger();
      if (document.activeElement === document.body || root.contains(document.activeElement)) {
        button.focus({ preventScroll: true });
      }
    }
  });

  function applyPeriod(value: StatisticsPeriodQuery): void {
    selected = value;
    const { period, from, to } = value;
    if (from && to) {
      label.textContent = from === to ? formatStatisticsDate(to) : `${formatStatisticsDate(from)}–${formatStatisticsDate(to)}`;
    } else {
      label.textContent = PERIOD_LABELS[period ?? DEFAULT_STATISTICS_PERIOD];
    }
    button.toggleAttribute('data-custom', Boolean(from));
    items.forEach((item) => {
      const attribute = item.hasAttribute('aria-checked') ? 'aria-checked' : 'aria-pressed';
      item.setAttribute(attribute, String(item.dataset.action === period));
    });
    onChange(selected);
  }

  function positionPicker(event?: Event): void {
    if (!dialog.open || (event?.target instanceof Node && dialog.contains(event.target))) {
      return;
    }
    if (mobile.matches) {
      const height = viewport?.height ?? window.innerHeight;
      dialog.style.setProperty('--dates-height', `${height}px`);
      dialog.style.setProperty('--dates-keyboard', `${Math.max(0, window.innerHeight - height - (viewport?.offsetTop ?? 0))}px`);
    } else {
      const anchor = button.getBoundingClientRect();
      if (anchor.bottom <= 0 || anchor.top >= window.innerHeight) {
        pickerModal.close();
        return;
      }
      const below = window.innerHeight - anchor.bottom - 16;
      const above = anchor.top - 16;
      const upwards = dialog.scrollHeight > below && above > below;
      dialog.style.setProperty('--dates-height', `${Math.max(0, upwards ? above : below)}px`);
      dialog.style.setProperty('--dates-top', `${upwards ? anchor.top - dialog.offsetHeight - 8 : anchor.bottom + 8}px`);
      dialog.style.setProperty('--dates-right', `${Math.max(8, Math.min(window.innerWidth - anchor.right, window.innerWidth - dialog.offsetWidth - 8))}px`);
    }
  }

  function select(action: string): void {
    if (action === 'custom') {
      picker.reset(selected);
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', dialog.id);
      button.setAttribute('aria-expanded', 'true');
      if (mobile.matches) {
        pickerModal.open();
      } else {
        dialog.show();
      }
      positionPicker();
      dialog.scrollTop = 0;
      requireElement<HTMLElement>(dialog, 'h2').focus({ preventScroll: true });
      return;
    }
    const option = STATISTICS_PERIOD_MENU.options.find(({ value }) => value === action);
    if (option && option.value !== selected.period) {
      applyPeriod({ period: option.value });
    }
  }

  function syncTrigger(): void {
    button.setAttribute('aria-haspopup', menu ? 'menu' : 'dialog');
    button.setAttribute('aria-controls', menu ? 'statistics-period-menu' : sheet.id);
    button.setAttribute('aria-expanded', 'false');
  }

  function updatePresentation(): void {
    const wasOpen = button.getAttribute('aria-expanded') === 'true';
    menu?.destroy();
    modal.close();
    pickerModal.close();
    menu = mobile.matches ? undefined : new ActionMenu(root, select);
    syncTrigger();
    if (wasOpen) {
      button.focus({ preventScroll: true });
    }
  }

  button.addEventListener('click', (event) => {
    if (dialog.open) {
      event.stopImmediatePropagation();
      pickerModal.close();
      return;
    }
    if (button.getAttribute('aria-controls') === dialog.id) {
      syncTrigger();
    }
    if (mobile.matches) {
      modal.open();
      button.setAttribute('aria-expanded', 'true');
      const current = sheet.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      (current ?? requireElement<HTMLButtonElement>(sheet, '[data-action="custom"]')).focus();
    }
  }, { capture: true, signal });
  sheet.addEventListener('click', (event) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-action]') : null;
    if (item) {
      modal.close();
      select(item.dataset.action ?? '');
    }
  }, { signal });
  document.addEventListener('pointerdown', (event) => {
    if (!mobile.matches && dialog.open && event.target instanceof Node && !dialog.contains(event.target) && !button.contains(event.target)) {
      pickerModal.close();
    }
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (!mobile.matches && dialog.open && event.key === 'Escape') {
      event.preventDefault();
      pickerModal.close();
    }
  }, { signal });
  document.addEventListener('scroll', positionPicker, { capture: true, signal });
  window.addEventListener('resize', positionPicker, { signal });
  viewport?.addEventListener('resize', positionPicker, { signal });
  viewport?.addEventListener('scroll', positionPicker, { signal });
  mobile.addEventListener('change', updatePresentation, { signal });
  updatePresentation();

  return () => {
    lifecycle.abort();
    menu?.destroy();
    modal.destroy();
    pickerModal.destroy();
    picker.destroy();
  };
}
