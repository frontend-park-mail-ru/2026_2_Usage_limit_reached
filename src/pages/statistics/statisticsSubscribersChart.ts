import type { StatisticsSubscribers, StatisticsTierActivity } from '@/modules/api/statistics.types.ts';
import './statisticsSubscribersChart.css';

const formatNumber = new Intl.NumberFormat('ru');
const compactNumber = new Intl.NumberFormat('ru', { notation: 'compact', maximumFractionDigits: 1 });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const calendarDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

type ChartTier = Pick<StatisticsTierActivity, 'id' | 'name'> & { color: string };

function buildSeries(values: (number | null)[], top: number, bottom: number) {
  const segments: { x: number; y: number }[][] = [];
  let segment: { x: number; y: number }[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      segment = [];
    } else {
      if (!segment.length) {
        segments.push(segment);
      }
      const x = values.length === 1 ? 50 : index / (values.length - 1) * 100;
      segment.push({ x, y: (top - value) / (top - bottom) * 100 });
    }
  });
  return {
    dots: segments.flatMap((part) => part.map((position) => ({ ...position, isolated: part.length === 1 }))),
    paths: segments.filter((part) => part.length > 1).map((part) => {
      const line = `M ${part.map(({ x, y }) => `${x} ${y}`).join(' L ')}`;
      return { line, area: `${line} L ${part[part.length - 1].x} 100 L ${part[0].x} 100 Z` };
    }),
  };
}

/** Готовит шкалу и отдельные участки линии между неизвестными точками. */
export function buildSubscribersChart({ points, group_by, period }: StatisticsSubscribers, tiers?: ChartTier[]) {
  const series = tiers
    ? tiers.map(({ id, name, color }) => ({ id, name, color, values: points.map((point) => point.by_tier?.[id] ?? null) }))
    : [{ name: 'Активные подписчики', values: points.map((point) => point.active_count) }];
  let minimum = Infinity;
  let maximum = 0;
  for (const { values } of series) {
    for (const value of values) {
      if (value !== null) {
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
    }
  }
  if (!Number.isFinite(minimum)) {
    return undefined;
  }

  // Запас по высоте делает небольшие колебания различимыми.
  const rawStep = Math.max(1, tiers ? maximum / 2 : (maximum - minimum) * 0.75);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.ceil(rawStep / magnitude) * magnitude;
  const bottom = tiers ? 0 : Math.max(0, Math.floor(minimum / step) * step - (minimum === maximum ? step : 0));
  const top = Math.max(bottom + 2 * step, Math.ceil(maximum / step) * step);
  const intervals = Math.round((top - bottom) / step);
  const axisNumber = tiers && top >= 1_000_000 ? compactNumber : formatNumber;
  const labels = new Intl.DateTimeFormat('ru', {
    day: group_by === 'day' ? 'numeric' : undefined,
    month: 'short',
    year: period.from.slice(0, 4) === period.to.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  });

  const samples = points.map(({ from, to }, index) => {
    const start = fullDate.format(calendarDate(from));
    return {
      label: labels.format(calendarDate(from)),
      dates: from === to ? start : `${start} — ${fullDate.format(calendarDate(to))}`,
      counts: series.map(({ values }) => values[index] === null ? 'Нет данных' : formatNumber.format(values[index])),
    };
  });
  return {
    samples,
    ticks: Array.from({ length: intervals + 1 }, (_, index) => ({
      position: index / intervals * 100,
      label: axisNumber.format(top - index * step),
    })),
    series: series.map(({ values, ...legend }) => ({ ...legend, ...buildSeries(values, top, bottom) })),
  };
}
