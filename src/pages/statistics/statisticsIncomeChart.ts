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

