import { requireElement } from '@/utils/helpers/dom.ts';
import tooltipTemplate from './statisticsChartTooltip.hbs';
import './statisticsChartTooltip.css';

const TOOLTIP_GAP = 16;
const TAP_TOLERANCE = 10;

export interface ChartTooltipPoint {
  /** Положение указателя в процентах ширины области построения. */
  x: number;
  date: string;
  dense?: boolean;
  rows: readonly { name: string; color?: string; count: string }[];
  total?: string;
}

interface ChartTooltipOptions {
  plot: SVGSVGElement;
  points: readonly (ChartTooltipPoint | undefined)[];
  /** Выбирает группу по доле ширины области построения от 0 до 1. */
  selectIndex: (fraction: number) => number;
  highlight: (index: number | null) => void;
}

/** Подключает управление подсказкой и позиционирует её около выбранной группы. */
export function bindChartTooltip(chart: HTMLElement, { plot, points, selectIndex, highlight }: ChartTooltipOptions) {
  const tooltip = requireElement<HTMLElement>(chart, '.statistics-chart-tooltip');
  const status = requireElement<HTMLElement>(chart, '[role="status"]');
  const controller = new AbortController();
  const { signal } = controller;
  let selected = -1;
  let selectedWidth = 0;
  let keyboard = false;
  let touchStart: PointerEvent | undefined;

  function close(): void {
    selected = -1;
    keyboard = false;
    touchStart = undefined;
    highlight(null);
    tooltip.hidden = true;
    status.textContent = '';
  }

  function show(index: number, plotBox: DOMRect, announce = keyboard): void {
    const details = points[index];
    if (!details || index === selected) {
      return;
    }
    selected = index;
    selectedWidth = plotBox.width;
    highlight(index);
    tooltip.innerHTML = tooltipTemplate(details);
    if (announce) {
      const values = details.rows.map(({ name, count }) => `${name}: ${count}`);
      if (details.total !== undefined) {
        values.push(`Итого: ${details.total}`);
      }
      status.textContent = `${details.date}. ${values.join('. ') || 'Нет данных за этот период'}`;
    }
    tooltip.hidden = false;
    tooltip.scrollTop = 0;
    tooltip.toggleAttribute('data-scrollable', tooltip.scrollHeight > tooltip.clientHeight);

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

  function indexAt(clientX: number, box: DOMRect): number {
    const fraction = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return selectIndex(fraction);
  }

  plot.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse' && !keyboard) {
      const box = plot.getBoundingClientRect();
      show(indexAt(event.clientX, box), box);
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
  plot.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse' && !keyboard) {
      close();
    }
  }, { signal });
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' && event.isPrimary && event.target instanceof Node) {
      touchStart = plot.contains(event.target) || tooltip.contains(event.target) ? event : undefined;
      if (!touchStart) {
        close();
      }
    }
  }, { signal });
  chart.addEventListener('pointercancel', () => { touchStart = undefined; }, { signal });
  chart.addEventListener('pointerup', (event) => {
    const start = touchStart;
    touchStart = undefined;
    if (start?.pointerId !== event.pointerId
      || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > TAP_TOLERANCE) {
      return;
    }
    const box = plot.getBoundingClientRect();
    if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) {
      return;
    }
    keyboard = false;
    const index = indexAt(event.clientX, box);
    if (index === selected) {
      close();
    } else {
      show(index, box, true);
    }
  }, { signal });
  tooltip.addEventListener('mousedown', (event) => { event.preventDefault(); }, { signal });

  chart.addEventListener('focus', () => {
    if (chart.matches(':focus-visible')) {
      close();
      keyboard = true;
      show(points.length - 1, plot.getBoundingClientRect());
    }
  }, { signal });
  chart.addEventListener('blur', close, { signal });
  chart.addEventListener('keydown', (event) => {
    const last = points.length - 1;
    const current = selected < 0 ? last : selected;
    const index = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last }[event.key];
    if (index !== undefined) {
      event.preventDefault();
      if (!keyboard) {
        close();
        keyboard = true;
      }
      show(Math.min(last, Math.max(0, index)), plot.getBoundingClientRect());
    } else if (selected !== -1 && (event.key === 'PageDown' || event.key === 'PageUp')
      && tooltip.scrollHeight > tooltip.clientHeight) {
      event.preventDefault();
      tooltip.scrollTop += tooltip.clientHeight * (event.key === 'PageDown' ? 1 : -1);
    }
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && selected !== -1) {
      close();
    }
  }, { signal });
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
