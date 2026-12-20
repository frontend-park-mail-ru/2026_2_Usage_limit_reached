import { MINOR_IN_MAJOR } from './money.constants.ts';

/**
 * Смена разменной единицы.
 * @param amount
 */
export const toMinor = (amount: number): number => Math.round(amount * MINOR_IN_MAJOR);

export function parseMoneyMinor(value: string): number | null {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(value)) {
    return null;
  }

  const [whole, fraction = ''] = value.split(/[,.]/);
  const minor = Number(whole) * MINOR_IN_MAJOR + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/**
 * Сумма.
 * @param amountMinor
 * @param currency
 */
export const formatMoney = (amountMinor: number, currency = 'RUB'): string => {
  const amount = amountMinor / MINOR_IN_MAJOR;
  try {
    return new Intl.NumberFormat('ru', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 })
      .format(amount);
  } catch {
    return `${new Intl.NumberFormat('ru', { maximumFractionDigits: 2 }).format(amount)} ${currency}`.trimEnd();
  }
};
