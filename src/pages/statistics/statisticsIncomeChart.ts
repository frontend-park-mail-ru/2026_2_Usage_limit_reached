import type { StatisticsDateRange, StatisticsIncome } from '@/modules/api/statistics.types.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { MINOR_IN_MAJOR } from '@/utils/helpers/money.constants.ts';
import './statisticsIncomeChart.css';

const INTERVALS = 3;
const axisNumber = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
const dateFormat = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ru', { ...options, timeZone: 'UTC' });
const date = (iso: string) => new Date(`${iso}T00:00:00Z`);
const shortDay = dateFormat({ day: 'numeric', month: 'short' });
const fullDay = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });

function formatRange({ from, to }: StatisticsDateRange, format: Intl.DateTimeFormat): string {
  const start = format.format(date(from));
  return from === to ? start : `${start} — ${format.format(date(to))}`;
}

/** Подготавливает шкалу и геометрию по точкам в порядке ответа API. */
export function buildIncomeChart({ points, group_by, period, currency }: StatisticsIncome) {
  const maximum = points.reduce((max, point) =>
    Math.max(max, (point.subscriptions_minor ?? 0) + (point.donations_minor ?? 0)), 0);
  const rawStep = Math.max(1, maximum / INTERVALS);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = maximum === 0 ? MINOR_IN_MAJOR : Math.ceil(rawStep / magnitude) * magnitude;
  const ceiling = step * INTERVALS;
  const slot = 100 / points.length;
  const percent = (minor: number) => minor / ceiling * 100;
  const acrossYears = period.from.slice(0, 4) !== period.to.slice(0, 4);
  const year = acrossYears || period.from === period.to ? 'numeric' : undefined;
  const pointFormat = group_by === 'day' ? shortDay : dateFormat({ month: 'short', year: acrossYears ? 'numeric' : undefined });
  const amount = (minor: number | null) => minor === null ? 'Нет данных' : formatMoney(minor, currency);

  return {
    title: group_by === 'day' ? 'Доход по дням' : 'Доход по месяцам',
    periodLong: formatRange(period, dateFormat({ day: 'numeric', month: 'long', year })),
    periodShort: formatRange(period, dateFormat({ day: 'numeric', month: 'short', year })),
    ticks: Array.from({ length: INTERVALS + 1 }, (_, index) => ({
      position: index / INTERVALS * 100,
      label: axisNumber.format((INTERVALS - index) * step / MINOR_IN_MAJOR),
    })),
    slot,
    bars: points.map((point, index) => {
      const { from, subscriptions_minor, donations_minor } = point;
      const subscriptions = percent(subscriptions_minor ?? 0);
      const donations = percent(donations_minor ?? 0);
      return {
        left: index * slot,
        subscriptions, donations,
        subscriptionsTop: 100 - subscriptions,
        donationsTop: Math.max(0, 100 - subscriptions - donations),
        label: pointFormat.format(date(from)),
        dates: formatRange(point, fullDay),
        subscriptionsAmount: amount(subscriptions_minor),
        donationsAmount: amount(donations_minor),
      };
    }),
  };
}

/** Подбирает подписи по ширине текста и удерживает их возле своих столбцов. */
export function bindIncomeChartLabels(row: HTMLElement): () => void {
  const labels = [...row.querySelectorAll<HTMLElement>('.income-chart__date')];
  const mobile = window.matchMedia('(max-width: 720px)');
  let active = true;

  function layout(): void {
    const width = row.getBoundingClientRect().width;
    if (!active || width === 0) {
      return;
    }
    const measured = labels.map((label, index) => {
      const size = label.getBoundingClientRect().width;
      const center = (index + 0.5) * width / labels.length;
      const left = Math.max(0, Math.min(center - size / 2, width - size));
      return { label, size, left };
    });
    labels.forEach((label) => { label.removeAttribute('data-shown'); });
    const maxCount = Math.min(labels.length, mobile.matches ? 3 : 7);
    for (let count = maxCount; count > 0; count -= 1) {
      const shown = Array.from({ length: count }, (_, index) =>
        measured[Math.round(index * (labels.length - 1) / Math.max(1, count - 1))]);
      if (shown.every(({ left, size }, index) => size <= width
        && (index === 0 || left >= shown[index - 1].left + shown[index - 1].size + 8))) {
        shown.forEach(({ label, left }) => {
          label.style.left = `${left}px`;
          label.setAttribute('data-shown', '');
        });
        break;
      }
    }
  }

  const observer = new ResizeObserver(layout);
  observer.observe(row);
  void document.fonts.ready.then(layout);
  return () => {
    active = false;
    observer.disconnect();
  };
}
