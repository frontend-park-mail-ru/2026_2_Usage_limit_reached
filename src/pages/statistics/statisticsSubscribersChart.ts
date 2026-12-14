import type { StatisticsSubscribers } from '@/modules/api/statistics.types.ts';
import './statisticsSubscribersChart.css';

const formatNumber = new Intl.NumberFormat('ru');
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const calendarDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Готовит шкалу и отдельные участки линии между неизвестными точками. */
export function buildSubscribersChart({ points, group_by, period }: StatisticsSubscribers) {
  let minimum = Infinity;
  let maximum = 0;
  for (const { active_count } of points) {
    if (active_count !== null) {
      minimum = Math.min(minimum, active_count);
      maximum = Math.max(maximum, active_count);
    }
  }
  if (!Number.isFinite(minimum)) {
    return undefined;
  }

  // Запас по высоте делает небольшие колебания различимыми.
  const rawStep = Math.max(1, (maximum - minimum) * 0.75);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.ceil(rawStep / magnitude) * magnitude;
  const bottom = Math.max(0, Math.floor(minimum / step) * step - (minimum === maximum ? step : 0));
  const top = Math.max(bottom + 2 * step, Math.ceil(maximum / step) * step);
  const intervals = Math.round((top - bottom) / step);
  const labels = new Intl.DateTimeFormat('ru', {
    day: group_by === 'day' ? 'numeric' : undefined,
    month: 'short',
    year: period.from.slice(0, 4) === period.to.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  });

  const segments: { x: number; y: number }[][] = [];
  let segment: { x: number; y: number }[] = [];
  const samples = points.map(({ from, to, active_count }, index) => {
    let position;
    if (active_count === null) {
      segment = [];
    } else {
      const x = points.length === 1 ? 50 : index / (points.length - 1) * 100;
      const y = (top - active_count) / (top - bottom) * 100;
      position = { x, y };
      if (!segment.length) {
        segments.push(segment);
      }
      segment.push(position);
    }
    const start = fullDate.format(calendarDate(from));
    return {
      position,
      label: labels.format(calendarDate(from)),
      dates: from === to ? start : `${start} — ${fullDate.format(calendarDate(to))}`,
      count: active_count === null ? 'Нет данных' : formatNumber.format(active_count),
    };
  });
  return {
    samples,
    ticks: Array.from({ length: intervals + 1 }, (_, index) => ({
      position: index / intervals * 100,
      label: formatNumber.format(top - index * step),
    })),
    paths: segments.filter((part) => part.length > 1).map((part) => {
      const line = `M ${part.map(({ x, y }) => `${x} ${y}`).join(' L ')}`;
      return { line, area: `${line} L ${part[part.length - 1].x} 100 L ${part[0].x} 100 Z` };
    }),
  };
}
