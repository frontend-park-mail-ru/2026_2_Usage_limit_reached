import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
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
  const label = requireElement(root, '[data-period-label]');
  const items = root.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
  let selected = DEFAULT_STATISTICS_PERIOD;
  const menu = new ActionMenu(root, (action) => {
    const option = STATISTICS_PERIOD_MENU.options.find(({ value }) => value === action);
    if (!option || option.value === selected) {
      return;
    }
    selected = option.value;
    label.textContent = option.label;
    items.forEach((item) => { item.setAttribute('aria-checked', String(item.dataset.action === selected)); });
    onChange(selected);
  });
  return () => menu.destroy();
}
