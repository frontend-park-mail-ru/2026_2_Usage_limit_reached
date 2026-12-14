import template from './dateRangeCalendar.hbs';
import weeksTemplate from './dateRangeCalendarWeeks.hbs';
import './dateRangeCalendar.css';
import { requireElement } from '@/utils/helpers/dom.ts';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'full', timeZone: 'UTC' });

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

/** Монтирует календарь в выделенный контейнер. */
export function mountDateRangeCalendar(root: HTMLElement): { destroy(): void } {
  const lifecycle = new AbortController();
  const initialDay = today();
  let month = calendarDate(initialDay.getUTCFullYear(), initialDay.getUTCMonth());
  root.innerHTML = template({ weekdays: WEEKDAYS });
  const title = requireElement(root, '.date-range-calendar__title');
  const grid = requireElement(root, '[role="grid"]');
  const weeks = requireElement(root, '.date-range-calendar__weeks');
  const previous = requireElement<HTMLButtonElement>(root, '[data-month="-1"]');
  const next = requireElement<HTMLButtonElement>(root, '[data-month="1"]');

  function render(): void {
    const currentDay = today();
    const year = month.getUTCFullYear();
    const monthIndex = month.getUTCMonth();
    const name = monthFormat.format(month);
    const label = `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
    const offset = (month.getUTCDay() + 6) % 7;
    title.textContent = label;
    grid.setAttribute('aria-label', label);
    previous.setAttribute('aria-disabled', String(year === 1 && monthIndex === 0));
    next.setAttribute('aria-disabled', String(calendarDate(year, monthIndex + 1) > currentDay));
    weeks.innerHTML = weeksTemplate({
      weeks: Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, weekday) => {
        const day = week * 7 + weekday - offset + 1;
        const date = calendarDate(year, monthIndex, day);
        return date.getUTCMonth() === monthIndex && {
          day, date: date.toISOString().slice(0, 10), label: dayFormat.format(date), disabled: date > currentDay,
        };
      })),
    });
  }

  function changeMonth(step: number): void {
    const target = calendarDate(month.getUTCFullYear(), month.getUTCMonth() + step);
    if (target.getUTCFullYear() >= 1 && target <= today()) {
      month = target;
      render();
    }
  }

  previous.addEventListener('click', () => changeMonth(-1), { signal: lifecycle.signal });
  next.addEventListener('click', () => changeMonth(1), { signal: lifecycle.signal });
  render();

  return {
    destroy() {
      lifecycle.abort();
      root.replaceChildren();
    },
  };
}
