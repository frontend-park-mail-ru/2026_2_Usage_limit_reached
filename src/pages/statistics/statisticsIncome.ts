import { ApiError } from '@/modules/api/request.ts';
import { getStatisticsIncome } from '@/modules/api/statistics.ts';
import type { StatisticsIncome, StatisticsIncomeAmounts } from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import incomeTemplate from './statisticsIncome.hbs';

const hasKnownAmount = ({ subscriptions_minor, donations_minor }: StatisticsIncomeAmounts): boolean =>
  subscriptions_minor !== null || donations_minor !== null;

/** Подставляет итоги из ответа и отдельно проверяет, есть ли данные за период. */
function renderIncome({ totals, points, donation_sources, currency }: StatisticsIncome): string {
  if (!hasKnownAmount(totals) && !points.some(hasKnownAmount)) {
    return incomeTemplate({ empty: true });
  }
  const { subscriptions_minor, donations_minor } = totals;
  // Разряды можно переносить, а пробел перед знаком валюты остаётся неразрывным.
  const money = (minor: number | null) => minor === null ? '—' : formatMoney(minor, currency).replace(/[\u00A0\u202F](?=\d)/gu, ' ');
  const total = subscriptions_minor === null || donations_minor === null ? null : subscriptions_minor + donations_minor;
  const sources = [
    { label: 'Из постов', amount: money(donation_sources?.posts_minor ?? null) },
    { label: 'Из профиля', amount: money(donation_sources?.profile_minor ?? null) },
  ];
  if (donation_sources && donation_sources.unknown_minor > 0) {
    sources.push({ label: 'Источник неизвестен', amount: money(donation_sources.unknown_minor) });
  }
  return incomeTemplate({
    total: money(total),
    breakdown: [
      { kind: 'subscriptions', label: 'Подписки', amount: money(subscriptions_minor) },
      { kind: 'donations', label: 'Пожертвования', amount: money(donations_minor) },
    ],
    sources,
  });
}

/** Загружает доход для подтверждённой сессии и обновляет только его панель. */
export function bindStatisticsIncome(root: HTMLElement, context: SessionContext, onAccessDenied: () => void): () => void {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const version = getSessionVersion();
  const isCurrent = () => !signal.aborted && version === getSessionVersion() && isSessionCurrent(context);
  let loading = false;

  async function load(): Promise<void> {
    if (loading || !isCurrent()) {
      return;
    }
    loading = true;
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = incomeTemplate({ loading: true });
    try {
      const income = await runSessionRequest(context, () => getStatisticsIncome(undefined, signal));
      if (!isCurrent()) {
        return;
      }
      root.innerHTML = income ? renderIncome(income) : incomeTemplate({ error: true });
    } catch (error) {
      if (!isCurrent()) {
        return;
      }
      if (error instanceof ApiError && error.status === 403 && error.code === 'author_required') {
        onAccessDenied();
      } else {
        root.innerHTML = incomeTemplate({ error: true });
      }
    } finally {
      loading = false;
      root.removeAttribute('aria-busy');
    }
  }

  root.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-income-retry]')) {
      root.focus();
      void load();
    }
  }, { signal });
  void load();
  return () => lifecycle.abort();
}
