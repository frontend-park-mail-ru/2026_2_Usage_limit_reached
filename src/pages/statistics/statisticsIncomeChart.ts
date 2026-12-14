import type { StatisticsIncome } from '@/modules/api/statistics.types.ts';
import { MINOR_IN_MAJOR } from '@/utils/helpers/money.constants.ts';
import './statisticsIncomeChart.css';

const INTERVALS = 3;
const axisNumber = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });

/** Подготавливает шкалу и геометрию по точкам в порядке ответа API. */
export function buildIncomeChart({ points, group_by }: StatisticsIncome) {
  const maximum = points.reduce((max, point) =>
    Math.max(max, (point.subscriptions_minor ?? 0) + (point.donations_minor ?? 0)), 0);
  const rawStep = Math.max(1, maximum / INTERVALS);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = maximum === 0 ? MINOR_IN_MAJOR : Math.ceil(rawStep / magnitude) * magnitude;
  const ceiling = step * INTERVALS;
  const slot = 100 / points.length;
  const percent = (minor: number) => minor / ceiling * 100;

  return {
    title: group_by === 'day' ? 'Доход по дням' : 'Доход по месяцам',
    ticks: Array.from({ length: INTERVALS + 1 }, (_, index) => ({
      position: index / INTERVALS * 100,
      label: axisNumber.format((INTERVALS - index) * step / MINOR_IN_MAJOR),
    })),
    slot,
    bars: points.map(({ subscriptions_minor, donations_minor }, index) => {
      const subscriptions = percent(subscriptions_minor ?? 0);
      const donations = percent(donations_minor ?? 0);
      return {
        left: index * slot,
        subscriptions, donations,
        subscriptionsTop: 100 - subscriptions,
        donationsTop: Math.max(0, 100 - subscriptions - donations),
      };
    }),
  };
}
