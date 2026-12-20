import { requireElement } from '@/utils/helpers/dom.ts';
import { bindChartTooltip } from './statisticsChartTooltip.ts';
import type { SubscribersChart } from './statisticsSubscribersChart.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Выбирает ближайшую точку графика подписчиков и выделяет её на SVG. */
export function bindSubscribersTooltip(chart: HTMLElement, samples: SubscribersChart['samples']) {
  const plot = requireElement<SVGSVGElement>(chart, '.subscribers-chart__plot');
  const cursor = requireElement<SVGGElement>(plot, '.subscribers-chart__cursor');
  const points = samples.map(({ details }) => details);

  function highlight(index: number | null): void {
    const details = index === null ? undefined : points[index];
    if (!details) {
      cursor.setAttribute('hidden', '');
      return;
    }
    const x = `${details.x}%`;
    const guide = document.createElementNS(SVG_NS, 'line');
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    guide.setAttribute('y2', '100%');
    cursor.replaceChildren(guide);
    for (const { y, color } of details.rows) {
      if (y === null || !color) {
        continue;
      }
      const marker = document.createElementNS(SVG_NS, 'circle');
      marker.setAttribute('cx', x);
      marker.setAttribute('cy', `${y}%`);
      marker.setAttribute('r', '3');
      marker.setAttribute('fill', color);
      cursor.append(marker);
    }
    cursor.removeAttribute('hidden');
  }

  return bindChartTooltip(chart, {
    plot, points, selectIndex: (fraction) => Math.round(fraction * (points.length - 1)), highlight,
  });
}
