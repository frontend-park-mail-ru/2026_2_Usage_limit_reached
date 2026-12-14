import { Tabs } from '@/components/tabs/tabs.ts';
import { ApiError } from '@/modules/api/request.ts';
import { getStatisticsSubscribers } from '@/modules/api/statistics.ts';
import type { StatisticsPeriodQuery, StatisticsSubscribers } from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { bindStatisticsChartLabels } from './statisticsChartLabels.ts';
import subscribersTemplate from './statisticsSubscribers.hbs';
import { buildSubscribersChart } from './statisticsSubscribersChart.ts';

const countFormat = new Intl.NumberFormat('ru');
const changeFormat = new Intl.NumberFormat('ru', { signDisplay: 'exceptZero' });
const TIER_COLORS = ['#C86A50', '#3D405B', '#5C876F', '#356FA2', '#795A9E', '#98691C', '#A04773', '#247F86'];
const MODES = [
  { value: 'total', label: 'Всего', panelId: 'subscribers-panel-total' },
  { value: 'tiers', label: 'По уровням', panelId: 'subscribers-panel-tiers' },
] as const;
type SubscribersMode = typeof MODES[number]['value'];

const formatCount = (value: number | null, format = countFormat): string =>
  value === null ? '—' : format.format(value).replace(/\u00A0/gu, ' ');

function formatTotals({ active_at_end, active_change }: Pick<StatisticsSubscribers, 'active_at_end' | 'active_change'>) {
  return {
    active: formatCount(active_at_end),
    change: formatCount(active_change, changeFormat),
    increasing: active_change !== null && active_change > 0,
    decreasing: active_change !== null && active_change < 0,
  };
}

/** Выводит известные итоги, даже если история за период неполная. */
function renderSubscribers(data: StatisticsSubscribers, mode: SubscribersMode): string {
  const { active_at_end, active_change, new_subscriptions_count } = data;
  const chart = buildSubscribersChart(data);
  const totalEmpty = !chart && [active_at_end, active_change, new_subscriptions_count].every((value) => value === null);
  const tiers = data.tiers.map((tier, index) => ({
    ...tier,
    ...formatTotals(tier),
    archived: tier.status === 'archived',
    color: TIER_COLORS[index] ?? `hsl(${index * 137.5 % 360} 48% 37%)`,
  }));
  const tierChart = buildSubscribersChart(data, tiers);
  const hasTierTotals = tiers.some((tier) => tier.active_at_end !== null || tier.active_change !== null);
  const modes = MODES.map((tab) => ({
    ...tab, selected: tab.value === mode, byTier: tab.value === 'tiers', chart: tab.value === 'tiers' ? tierChart : chart,
  }));
  return subscribersTemplate({
    empty: mode === 'total' && totalEmpty && !tierChart && !hasTierTotals,
    totalEmpty,
    modes,
    totals: { ...formatTotals(data), added: formatCount(new_subscriptions_count) },
    tiers,
    manyTiers: tiers.length > 3,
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
  let mode: SubscribersMode = 'total';
  let disposeViews: (() => void) | undefined;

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
      root.innerHTML = typeof state === 'object' ? renderSubscribers(state, mode) : subscribersTemplate({ error: true });
      const modeTabs = root.querySelector<HTMLElement>('.statistics-subscribers__modes');
      if (modeTabs) {
        const views = root.querySelectorAll<HTMLElement>('[data-subscriber-mode]');
        const tabs = new Tabs(modeTabs, (value) => {
          mode = value === 'tiers' ? 'tiers' : 'total';
          views.forEach((view) => { view.hidden = view.dataset.subscriberMode !== mode; });
        });
        const stopLabels = [...root.querySelectorAll<HTMLElement>('.subscribers-chart__dates')]
          .map((dates) => bindStatisticsChartLabels(dates, 5, true));
        disposeViews = () => {
          tabs.destroy();
          stopLabels.forEach((stop) => stop());
        };
      }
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
        disposeViews?.();
        disposeViews = undefined;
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
      disposeViews?.();
    },
  };
}
