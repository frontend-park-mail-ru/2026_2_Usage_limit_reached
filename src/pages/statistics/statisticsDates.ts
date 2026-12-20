import { mountDateRangeCalendar } from '@/components/dateRangeCalendar/dateRangeCalendar.ts';
import type { CalendarDates } from '@/components/dateRangeCalendar/dateRangeCalendar.ts';
import type { StatisticsDateRange } from '@/modules/api/statistics.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import template from './statisticsDates.hbs';
import './statisticsDates.css';

export const formatStatisticsDate = (date: string): string => date.split('-').reverse().join('.');

function parseDate(value: string): string | undefined {
  const match = /^(\d{2})\.(\d{2})\.(?!0000)(\d{4})$/.exec(value);
  if (!match) {
    return undefined;
  }
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${iso}T`) ? iso : undefined;
}

/** Подключает поля и календарь к общему черновику диапазона. */
export function mountStatisticsDates(root: HTMLElement, onApply: (range: StatisticsDateRange) => void) {
  root.insertAdjacentHTML('beforeend', template({}));
  const dialog = requireElement<HTMLDialogElement>(root, '#statistics-dates');
  const form = requireElement<HTMLFormElement>(dialog, 'form');
  const from = requireElement<HTMLInputElement>(form, '#statistics-from');
  const to = requireElement<HTMLInputElement>(form, '#statistics-to');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  function showError(field: HTMLInputElement, message: string): void {
    requireElement(form, `#${field.id}-error`).textContent = message;
    field.classList.toggle('form-field__input_invalid', Boolean(message));
    field.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function fill(dates: CalendarDates): void {
    from.value = dates.from ? formatStatisticsDate(dates.from) : '';
    to.value = dates.to ? formatStatisticsDate(dates.to) : '';
    showError(from, '');
    showError(to, '');
  }

  const calendar = mountDateRangeCalendar(requireElement(form, '[data-statistics-calendar]'), {}, fill);

  function read(field: HTMLInputElement) {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
    const value = field.value.trim();
    const date = parseDate(value);
    if (!date) {
      return { message: value ? 'Введите существующую дату в формате ДД.ММ.ГГГГ' : 'Введите дату' };
    }
    return date > today ? { message: 'Дата не может быть в будущем' } : { date, message: '' };
  }

  form.addEventListener('input', ({ target }) => {
    if (target instanceof HTMLInputElement && /^\d{8}$/.test(target.value)) {
      target.value = target.value.replace(/^(\d{2})(\d{2})(\d{4})$/, '$1.$2.$3');
    }
    showError(from, '');
    showError(to, '');
    const start = read(from).date;
    const end = read(to).date;
    calendar.setDates({ from: start, to: start && end && start > end ? undefined : end });
  }, { signal });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const start = read(from);
    const end = read(to);
    const reversed = start.date && end.date && start.date > end.date;
    showError(from, start.message);
    showError(to, reversed ? 'Конец периода должен быть не раньше начала' : end.message);
    if (start.date && end.date && !reversed) {
      onApply({ from: start.date, to: end.date });
    } else {
      (start.message ? from : to).focus();
    }
  }, { signal });

  return {
    dialog,
    reset(dates: CalendarDates = {}): void {
      fill(dates);
      calendar.setDates(dates);
    },
    destroy(): void {
      lifecycle.abort();
      calendar.destroy();
      dialog.remove();
    },
  };
}
