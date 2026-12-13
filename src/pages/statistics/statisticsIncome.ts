import { ApiError } from '@/modules/api/request.ts';
import { getStatisticsIncome } from '@/modules/api/statistics.ts';
import type { StatisticsIncomeAmounts } from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import incomeTemplate from './statisticsIncome.hbs';

const hasKnownAmount = ({ subscriptions_minor, donations_minor }: StatisticsIncomeAmounts): boolean =>
  subscriptions_minor !== null || donations_minor !== null;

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
      root.innerHTML = income
        ? incomeTemplate({ empty: !hasKnownAmount(income.totals) && !income.points.some(hasKnownAmount) })
        : incomeTemplate({ error: true });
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
