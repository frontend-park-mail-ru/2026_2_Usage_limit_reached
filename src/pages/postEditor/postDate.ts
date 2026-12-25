export const FUTURE_DATE_ERROR = 'Выберите дату и время в будущем';

/** Поля редактора задают время с точностью до минуты. */
export function isFutureMinute(value: string): boolean {
  const minute = 60_000;
  return Math.floor(Date.parse(value) / minute) > Math.floor(Date.now() / minute);
}

/** Форматирует момент в местном часовом поясе для полей даты и времени. */
export function toLocalMinute(date: Date): string {
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
