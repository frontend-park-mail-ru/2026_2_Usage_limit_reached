const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthDate = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Форматирует выбранный день или фактические границы группы. */
export function formatSelectedDate(from: Date, to: Date, monthly: boolean, acrossYears: boolean): string {
  if (!monthly) {
    return (acrossYears ? fullDate : shortDate).format(from);
  }
  const endOfMonth = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0));
  if (from.getUTCDate() === 1 && to.getTime() === endOfMonth.getTime()) {
    return monthDate.format(from);
  }
  return from.getTime() === to.getTime() ? fullDate.format(from) : fullDate.formatRange(from, to);
}
