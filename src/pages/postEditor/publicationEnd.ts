import { requireElement } from '@/utils/helpers/dom.ts';
import { FUTURE_DATE_ERROR, isFutureMinute, toLocalMinute } from './postDate.ts';

const dateLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const zoneLabel = new Intl.DateTimeFormat('en', { timeZoneName: 'shortOffset' });
const emptyHint = 'Пост вернётся в черновики в выбранное время';

/** Подключает поля и проверку даты снятия с публикации. */
export function bindPublicationEnd(
  form: HTMLFormElement, savedEnd: string | null, signal: AbortSignal,
  hasStageAtOrAfter: (end: string) => boolean,
) {
  const panel = requireElement(form, '[data-publication-end]');
  const details = requireElement<HTMLDetailsElement>(panel, 'details');
  const summary = requireElement<HTMLElement>(details, 'summary');
  const hint = requireElement(summary, '[data-end-hint]');
  const date = requireElement<HTMLInputElement>(details, 'input[type="date"]');
  const time = requireElement<HTMLInputElement>(details, 'input[type="time"]');
  const error = requireElement(details, '[data-publication-end-error]');
  const done = requireElement<HTMLButtonElement>(details, '[data-end-done]');
  const clear = requireElement<HTMLButtonElement>(details, '[data-end-clear]');
  let appliedEnd = savedEnd;

  const localMinute = (end: string | null) => {
    const moment = end ? new Date(end) : null;
    return moment && Number.isFinite(+moment) ? toLocalMinute(moment) : '';
  };
  const enteredMinute = () => date.value || time.value ? `${date.value}T${time.value}` : '';
  const hasPendingInput = () => date.validity.badInput || time.validity.badInput
    || enteredMinute() !== localMinute(appliedEnd);

  const resetFields = () => {
    [date.value, time.value = ''] = localMinute(appliedEnd).split('T');
    error.textContent = '';
  };
  const render = () => {
    const minute = localMinute(appliedEnd);
    if (minute && appliedEnd) {
      const moment = new Date(appliedEnd);
      const offset = zoneLabel.formatToParts(moment).find(({ type }) => type === 'timeZoneName')?.value ?? 'GMT';
      hint.textContent = `${dateLabel.format(moment)}, ${minute.slice(11)} · ${offset.replace('GMT', 'UTC')}`;
    } else {
      hint.textContent = emptyHint;
    }
    clear.textContent = appliedEnd ? 'Убрать дату' : 'Отмена';
    resetFields();
  };
  const showError = (message: string, field: HTMLElement = date) => {
    details.open = true;
    error.textContent = message;
    const reveal = () => {
      if (!signal.aborted) {
        field.focus();
        error.scrollIntoView({ block: 'nearest' });
      }
    };
    if (form.inert) {
      // Ответ сервера приходит до снятия блокировки формы.
      queueMicrotask(reveal);
    } else {
      reveal();
    }
  };
  const readEnd = (): string | undefined => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) {
      showError(date.value ? 'Укажите дату с четырёхзначным годом' : 'Укажите дату снятия с публикации');
      return;
    }
    if (!time.value || time.validity.badInput) {
      showError('Укажите время снятия с публикации', time);
      return;
    }
    const minute = enteredMinute();
    // Сохраняем исходную точность и смещение в двусмысленную минуту перевода часов.
    if (appliedEnd && minute === localMinute(appliedEnd)) {
      return appliedEnd;
    }
    if (savedEnd && minute === localMinute(savedEnd)) {
      return savedEnd;
    }
    const moment = new Date(minute);
    if (!Number.isFinite(+moment) || moment.getUTCFullYear() < 1 || moment.getUTCFullYear() > 9999
      || toLocalMinute(moment) !== minute) {
      showError('Укажите другую дату или время снятия с публикации', time);
      return;
    }
    return moment.toISOString();
  };
  const validateEnd = (end: string, requireFuture: boolean) => {
    if (requireFuture && !isFutureMinute(end)) {
      showError(FUTURE_DATE_ERROR, time);
      return false;
    }
    if (hasStageAtOrAfter(end)) {
      showError('Пост должен быть снят с публикации позже последнего изменения доступа', time);
      return false;
    }
    return true;
  };
  const apply = (end: string | null) => {
    appliedEnd = end;
    render();
    details.open = false;
    summary.focus();
    form.dispatchEvent(new Event('input', { bubbles: true }));
  };

  summary.addEventListener('click', () => {
    if (details.open) {
      resetFields();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, { signal });
  details.addEventListener('input', () => { error.textContent = ''; }, { signal });
  done.addEventListener('click', () => {
    const end = readEnd();
    if (end && validateEnd(end, end !== savedEnd)) {
      apply(end);
    }
  }, { signal });
  clear.addEventListener('click', () => apply(null), { signal });
  render();

  return {
    validate(publishing: boolean) {
      if (!hasPendingInput()) {
        if (appliedEnd && (publishing || appliedEnd !== savedEnd) && !isFutureMinute(appliedEnd)) {
          showError(FUTURE_DATE_ERROR, time);
          return false;
        }
        return true;
      }
      const end = readEnd();
      if (end && validateEnd(end, publishing || end !== savedEnd)) {
        showError('Нажмите «Готово», чтобы применить дату и время', done);
      }
      return false;
    },
    showError,
    getAppliedEnd: () => appliedEnd,
    hasChanges: () => appliedEnd !== savedEnd || hasPendingInput(),
    getChange: () => appliedEnd === savedEnd ? undefined : appliedEnd,
    markSaved(change: string | null | undefined) {
      if (change !== undefined) {
        savedEnd = change;
      }
    },
  };
}
