const COUNT_UNITS = ['', 'K', 'M', 'B'] as const;

/** Форматирует целый счётчик для отображения без округления вверх. */
export function formatCompactCount(count: number): string {
  let unit = 0;
  let divisor = 1;
  while (count >= divisor * 1000 && unit < COUNT_UNITS.length - 1) {
    divisor *= 1000;
    unit += 1;
  }
  if (unit === 0) {
    return String(count);
  }

  const whole = Math.floor(count / divisor);
  const tenth = Math.floor(count / (divisor / 10)) % 10;
  const fraction = whole < 10 && tenth > 0 ? `,${tenth}` : '';
  return `${whole}${fraction}${COUNT_UNITS[unit]}`;
}
