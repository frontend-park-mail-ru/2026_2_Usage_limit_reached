import { ApiError } from '@/modules/api/request.ts';
import { getStatisticsSubscribers } from '@/modules/api/statistics.ts';
import type { StatisticsPeriodQuery, StatisticsSubscribers } from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import subscribersTemplate from './statisticsSubscribers.hbs';

const countFormat = new Intl.NumberFormat('ru');
const changeFormat = new Intl.NumberFormat('ru', { signDisplay: 'exceptZero' });
const formatCount = (value: number | null, format = countFormat): string =>
  value === null ? '—' : format.format(value).replace(/\u00A0/gu, ' ');

/** Выводит известные итоги, даже если история за период неполная. */
function renderSubscribers(data: StatisticsSubscribers): string {
  const { active_at_end, active_change, new_subscriptions_count, points } = data;
  const empty = [active_at_end, active_change, new_subscriptions_count].every((value) => value === null)
    && !points.some((point) => point.active_count !== null);
  return subscribersTemplate({
    empty,
    active: formatCount(active_at_end),
    change: formatCount(active_change, changeFormat),
    increasing: active_change !== null && active_change > 0,
    decreasing: active_change !== null && active_change < 0,
    added: formatCount(new_subscriptions_count),
  });
}

/** Загружает и сохраняет полный ответ за выбранный период. */
export function bindStatisticsSubscribers(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  const lifecycle = new AbortController();
  const version = getSessionVersion();
  const isCurrent = () => !lifecycle.signal.aborted && version === getSessionVersion() && isSessionCurrent(context);
  let period: StatisticsPeriodQuery | undefined;
  let request: AbortController | undefined;
  let state: StatisticsSubscribers | 'loading' | 'error' | undefined;

  async function load(value: StatisticsPeriodQuery): Promise<void> {
    if (!isCurrent()) {
      return;
    }
    request = new AbortController();
    const { signal } = request;
    const canRender = () => isCurrent() && !signal.aborted;
    state = 'loading';
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = subscribersTemplate({ loading: true });
    try {
      const data = await runSessionRequest(context, () => getStatisticsSubscribers(value, signal).catch((error: unknown) => {
        signal.throwIfAborted();
        throw error;
      }));
      if (!canRender()) {
        return;
      }
      state = data ?? 'error';
    } catch (error) {
      if (!canRender()) {
        return;
      }
      if (error instanceof ApiError && error.status === 403 && error.code === 'author_required') {
        onAccessDenied();
        return;
      }
      state = 'error';
    } finally {
      if (canRender()) {
        root.removeAttribute('aria-busy');
      }
    }
    if (canRender()) {
      root.innerHTML = typeof state === 'object' ? renderSubscribers(state) : subscribersTemplate({ error: true });
    }
  }

  root.addEventListener('click', (event) => {
    if (period && state === 'error' && event.target instanceof Element && event.target.closest('[data-subscribers-retry]')) {
      root.focus();
      void load(period);
    }
  }, { signal: lifecycle.signal });

  return {
    update(value: StatisticsPeriodQuery, visible: boolean): void {
      if (!period || value.period !== period.period || value.from !== period.from || value.to !== period.to) {
        request?.abort();
        period = value;
        state = undefined;
        root.removeAttribute('aria-busy');
        root.replaceChildren();
      }
      if (visible && state === undefined) {
        void load(value);
      }
    },
    destroy(): void {
      lifecycle.abort();
      request?.abort();
    },
  };
}
