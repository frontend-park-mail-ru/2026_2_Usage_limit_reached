import { requireElement } from '@/utils/helpers/dom.ts';
import type { SubscribersChart } from './statisticsSubscribersChart.ts';
import tooltipTemplate from './statisticsSubscribersTooltip.hbs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TOOLTIP_GAP = 16;

/** Показывает значения уровней для ближайшей даты на графике. */
export function bindSubscribersTooltip(chart: HTMLElement, samples: SubscribersChart['samples']) {
  const plot = requireElement<SVGSVGElement>(chart, '.subscribers-chart__plot');
  const cursor = requireElement<SVGGElement>(plot, '.subscribers-chart__cursor');
  const tooltip = requireElement<HTMLElement>(chart, '.subscribers-chart__tooltip');
  const controller = new AbortController();
  const { signal } = controller;
  let selected = -1;
  let selectedWidth = 0;

  function close(): void {
    selected = -1;
    cursor.setAttribute('hidden', '');
    tooltip.hidden = true;
  }

  function show(index: number, plotBox: DOMRect): void {
    const details = samples[index]?.details;
    if (!details || index === selected) {
      return;
    }
    selected = index;
    selectedWidth = plotBox.width;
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
    tooltip.innerHTML = tooltipTemplate(details);
    cursor.removeAttribute('hidden');
    tooltip.hidden = false;
    tooltip.scrollTop = 0;

    const chartBox = chart.getBoundingClientRect();
    const { width, height } = tooltip.getBoundingClientRect();
    const rightEdge = Math.min(chartBox.right, document.documentElement.clientWidth - 8);
    const anchor = plotBox.left + plotBox.width * details.x / 100;
    let left = anchor + TOOLTIP_GAP;
    if (window.matchMedia('(max-width: 720px)').matches) {
      left = rightEdge - width;
    } else if (left + width > rightEdge) {
      left = anchor - TOOLTIP_GAP - width;
    }
    tooltip.style.left = `${Math.max(0, Math.min(left, rightEdge - width) - chartBox.left)}px`;
    const viewportBottom = document.documentElement.clientHeight - 8;
    const top = Math.max(8, Math.min(plotBox.top, viewportBottom - height));
    tooltip.style.top = `${top - chartBox.top}px`;
  }

  plot.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') {
      const box = plot.getBoundingClientRect();
      const fraction = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
      show(Math.round(fraction * (samples.length - 1)), box);
    }
  }, { signal });
  plot.addEventListener('wheel', (event) => {
    if (selected === -1 || tooltip.scrollHeight === tooltip.clientHeight) {
      return;
    }
    // Длинный список прокручивается над графиком, не перехватывая наведение.
    const previous = tooltip.scrollTop;
    tooltip.scrollTop += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1);
    if (tooltip.scrollTop !== previous) {
      event.preventDefault();
    }
  }, { signal, passive: false });
  plot.addEventListener('pointerleave', close, { signal });
  window.addEventListener('resize', close, { signal });
  const observer = new ResizeObserver((entries) => {
    if (selected !== -1 && entries[0].contentRect.width !== selectedWidth) {
      close();
    }
  });
  observer.observe(plot);

  return {
    close,
    destroy(): void {
      close();
      controller.abort();
      observer.disconnect();
    },
  };
}
