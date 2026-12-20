import template from './dateRangeCalendar.hbs';
import weeksTemplate from './dateRangeCalendarWeeks.hbs';
import './dateRangeCalendar.css';
import { requireElement } from '@/utils/helpers/dom.ts';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'full', timeZone: 'UTC' });
const DAY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** Черновик диапазона с независимыми границами в формате YYYY-MM-DD. */
export interface CalendarDates {
  from?: string;
  to?: string;
}

interface DateRangeCalendar {
  /** Показывает переданные границы. Вызов без аргумента очищает выбор. */
  setDates(dates?: CalendarDates): void;
  destroy(): void;
}

// UTC здесь хранит поля календарной даты, а не время события.
function calendarDate(year: number, month: number, day = 1): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function today(): Date {
  const now = new Date();
  return calendarDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function readDate(value?: string): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return date >= calendarDate(1, 0) && date <= today() && dateKey(date) === value ? date : undefined;
}

/** Монтирует календарь. onChange сообщает только о выборе пользователя. */
export function mountDateRangeCalendar(
  root: HTMLElement,
  initialDates: CalendarDates = {},
  onChange?: (dates: CalendarDates) => void,
): DateRangeCalendar {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let dates: CalendarDates = {};
  let activeDate: Date;
  root.innerHTML = template({ weekdays: WEEKDAYS });
  const calendar = requireElement(root, '.date-range-calendar');
  const title = requireElement(root, '.date-range-calendar__title');
  const grid = requireElement(root, '[role="grid"]');
  const weeks = requireElement<HTMLElement>(root, '.date-range-calendar__weeks');
  const previous = requireElement<HTMLButtonElement>(root, '[data-month="-1"]');
  const next = requireElement<HTMLButtonElement>(root, '[data-month="1"]');

  function render(): void {
    const currentDay = today();
    const year = activeDate.getUTCFullYear();
    const monthIndex = activeDate.getUTCMonth();
    const month = calendarDate(year, monthIndex);
    const name = monthFormat.format(month);
    const label = `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
    const offset = (month.getUTCDay() + 6) % 7;
    const activeKey = dateKey(activeDate);
    const { from, to } = dates;
    const restoreFocus = weeks.contains(document.activeElement);
    if (title.textContent !== label) {
      title.textContent = label;
      grid.setAttribute('aria-label', label);
    }
    previous.setAttribute('aria-disabled', String(year === 1 && monthIndex === 0));
    next.setAttribute('aria-disabled', String(calendarDate(year, monthIndex + 1) > currentDay));
    weeks.innerHTML = weeksTemplate({
      weeks: Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, weekday) => {
        const day = week * 7 + weekday - offset + 1;
        const date = calendarDate(year, monthIndex, day);
        const key = dateKey(date);
        const edge = key === from || key === to;
        const inRange = Boolean(from && to && from < to && key >= from && key <= to);
        return date.getUTCMonth() === monthIndex && {
          day, date: key, label: dayFormat.format(date), disabled: date > currentDay,
          tabIndex: key === activeKey ? 0 : -1, edge, selected: edge || inRange, today: date.getTime() === currentDay.getTime(),
          rangeStart: inRange && key === from, rangeEnd: inRange && key === to, inRange,
        };
      })),
    });
    if (restoreFocus) {
      weeks.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
    }
  }

  function changeMonth(step: number): void {
    const target = calendarDate(activeDate.getUTCFullYear(), activeDate.getUTCMonth() + step);
    if (target.getUTCFullYear() >= 1 && target <= today()) {
      activeDate = target;
      render();
    }
  }

  function setDates({ from, to }: CalendarDates = {}): void {
    let start = readDate(from);
    let end = readDate(to);
    if (start && end && start > end) {
      [start, end] = [end, start];
    }
    dates = { from: start && dateKey(start), to: end && dateKey(end) };
    activeDate = start ?? end ?? today();
    render();
  }

  previous.addEventListener('click', () => changeMonth(-1), { signal });
  next.addEventListener('click', () => changeMonth(1), { signal });
  weeks.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-date]') : null;
    const date = readDate(button?.dataset.date);
    if (!date) {
      return;
    }
    const key = dateKey(date);
    const anchor = dates.from && dates.to ? undefined : dates.from ?? dates.to;
    if (!anchor) {
      dates = { from: key };
    } else if (key < anchor) {
      dates = { from: key, to: anchor };
    } else {
      dates = { from: anchor, to: key };
    }
    activeDate = date;
    render();
    onChange?.({ ...dates });
  }, { signal });
  weeks.addEventListener('keydown', (event) => {
    const step = DAY_STEPS[event.key];
    const date = event.target instanceof HTMLButtonElement && readDate(event.target.dataset.date);
    if (step && date) {
      event.preventDefault();
      date.setUTCDate(date.getUTCDate() + step);
      if (date.getUTCFullYear() >= 1 && date <= today()) {
        activeDate = date;
        render();
      }
    }
  }, { signal });
  setDates(initialDates);

  return {
    setDates,
    destroy() {
      lifecycle.abort();
      calendar.remove();
    },
  };
}
