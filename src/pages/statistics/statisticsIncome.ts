import { ApiError } from '@/modules/api/request.ts';
import { getStatisticsIncome } from '@/modules/api/statistics.ts';
import type { StatisticsIncome, StatisticsIncomeAmounts, StatisticsPeriodQuery } from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { bindStatisticsChartLabels } from './statisticsChartLabels.ts';
import { bindChartTooltip } from './statisticsChartTooltip.ts';
import { buildIncomeChart, selectIncomeChartIndex } from './statisticsIncomeChart.ts';
import incomeTemplate from './statisticsIncome.hbs';

const BREAKDOWN = [{ kind: 'subscriptions', label: 'Подписки' }, { kind: 'donations', label: 'Пожертвования' }];
const SOURCES = [{ label: 'Из постов' }, { label: 'Из профиля' }];

const hasKnownAmount = ({ subscriptions_minor, donations_minor }: StatisticsIncomeAmounts): boolean =>
  subscriptions_minor !== null || donations_minor !== null;

/** Подставляет итоги из ответа и отдельно проверяет, есть ли данные за период. */
function buildIncomeView(income: StatisticsIncome) {
  const { totals, points, donation_sources, currency } = income;
  const hasChart = points.some(hasKnownAmount);
  if (!hasKnownAmount(totals) && !hasChart) {
    return { empty: true };
  }
  const { subscriptions_minor, donations_minor } = totals;
  // Разряды можно переносить, а пробел перед знаком валюты остаётся неразрывным.
  const money = (minor: number | null) => minor === null ? '—' : formatMoney(minor, currency).replace(/[\u00A0\u202F](?=\d)/gu, ' ');
  const total = subscriptions_minor === null || donations_minor === null ? null : subscriptions_minor + donations_minor;
  const sources = [
    { ...SOURCES[0], amount: money(donation_sources?.posts_minor ?? null) },
    { ...SOURCES[1], amount: money(donation_sources?.profile_minor ?? null) },
  ];
  if (donation_sources && donation_sources.unknown_minor > 0) {
    sources.push({ label: 'Источник неизвестен', amount: money(donation_sources.unknown_minor) });
  }
  return {
    total: money(total),
    breakdown: [
      { ...BREAKDOWN[0], amount: money(subscriptions_minor) },
      { ...BREAKDOWN[1], amount: money(donations_minor) },
    ],
    sources,
    chart: hasChart ? buildIncomeChart(income) : undefined,
  };
}

function bindIncomeTooltip(chart: HTMLElement, data: ReturnType<typeof buildIncomeChart>) {
  const plot = requireElement<SVGSVGElement>(chart, '.income-chart__plot');
  const selection = requireElement<SVGRectElement>(plot, '.income-chart__selection');
  const points = data.bars.map(({ tooltip }) => tooltip);
  return bindChartTooltip(chart, {
    plot, points, selectIndex: (fraction) => selectIncomeChartIndex(fraction, points.length),
    highlight(index) {
      selection.toggleAttribute('hidden', index === null);
      if (index !== null) {
        selection.setAttribute('x', `${data.bars[index].left}%`);
      }
    },
  });
}

/** Сохраняет каркас при переходе от проверки доступа к загрузке дохода. */
export function showIncomeSkeleton(root: HTMLElement): void {
  if (!root.hasAttribute('aria-busy')) {
    root.setAttribute('aria-busy', 'true');
    root.innerHTML = incomeTemplate({ loading: true, breakdown: BREAKDOWN, sources: SOURCES });
  }
}

/** Загружает доход для подтверждённой сессии и обновляет только его панель. */
export function bindStatisticsIncome(root: HTMLElement, context: SessionContext, onAccessDenied: () => void) {
  const lifecycle = new AbortController();
  const version = getSessionVersion();
  const isCurrent = () => !lifecycle.signal.aborted && version === getSessionVersion() && isSessionCurrent(context);
  let period: StatisticsPeriodQuery | undefined;
  let request: AbortController | undefined;
  let stopChartLabels: (() => void) | undefined;
  let tooltip: ReturnType<typeof bindIncomeTooltip> | undefined;

  async function load(value: StatisticsPeriodQuery): Promise<void> {
    if (!isCurrent()) {
      return;
    }
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    const canRender = () => isCurrent() && !signal.aborted;
    showIncomeSkeleton(root);
    try {
      const income = await runSessionRequest(context, () => getStatisticsIncome(value, signal).catch((error: unknown) => {
        signal.throwIfAborted();
        throw error;
      }));
      if (!canRender()) {
        return;
      }
      const view = income && buildIncomeView(income);
      root.innerHTML = incomeTemplate(view ?? { error: true });
      if (view?.chart) {
        tooltip = bindIncomeTooltip(requireElement(root, '.income-chart__body'), view.chart);
      }
      const dates = root.querySelector<HTMLElement>('.income-chart__dates');
      if (dates) {
        stopChartLabels = bindStatisticsChartLabels(dates, 7);
      }
    } catch (error) {
      if (!canRender()) {
        return;
      }
      if (error instanceof ApiError && error.status === 403 && error.code === 'author_required') {
        onAccessDenied();
      } else {
        root.innerHTML = incomeTemplate({ error: true });
      }
    } finally {
      if (canRender()) {
        root.removeAttribute('aria-busy');
      }
    }
  }

  root.addEventListener('click', (event) => {
    if (period && event.target instanceof Element && event.target.closest('[data-income-retry]')) {
      root.focus();
      void load(period);
    }
  }, { signal: lifecycle.signal });

  return {
    update(value: StatisticsPeriodQuery, visible: boolean): void {
      if (!visible) {
        tooltip?.close();
      }
      if (period && (value.period !== period.period || value.from !== period.from || value.to !== period.to)) {
        request?.abort();
        request = undefined;
        stopChartLabels?.();
        stopChartLabels = undefined;
        tooltip?.destroy();
        tooltip = undefined;
        root.removeAttribute('aria-busy');
        root.replaceChildren();
      }
      period = value;
      if (visible && !request) {
        void load(value);
      }
    },
    destroy(): void {
      lifecycle.abort();
      request?.abort();
      stopChartLabels?.();
      tooltip?.destroy();
    },
  };
}
