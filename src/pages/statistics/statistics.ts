import { ROUTES } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import { Tabs } from '@/components/tabs/tabs.ts';
import type { StatisticsPeriodQuery } from '@/modules/api/statistics.types.ts';
import { checkSession, getSessionContext, getSessionVersion } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { bindActiveSubscribers } from './statisticsActiveSubscribers.ts';
import { bindStatisticsIncome, showIncomeSkeleton } from './statisticsIncome.ts';
import { bindStatisticsPeriod, DEFAULT_STATISTICS_PERIOD, STATISTICS_PERIOD_MENU } from './statisticsPeriod.ts';
import { bindStatisticsPosts } from './statisticsPosts.ts';
import { bindStatisticsSubscribers } from './statisticsSubscribers.ts';
import statisticsTemplate from './statistics.hbs';

const STATISTICS_TABS = [
  { value: 'income', label: 'Доход', selected: true },
  { value: 'posts', label: 'Посты' },
  { value: 'subscribers', label: 'Подписчики' },
].map((tab) => ({ ...tab, panelId: `statistics-panel-${tab.value}` }));

/** Показывает страницу на время проверки доступа. */
export function renderStatistics(): string {
  return statisticsTemplate({ loading: true, tabs: STATISTICS_TABS, period: STATISTICS_PERIOD_MENU });
}

/** Проверяет профиль автора и обновляет страницу при смене сессии. */
export function initStatistics(root: HTMLElement, navigate: Navigate): () => void {
  const lifecycle = new AbortController();
  let checkId = 0;
  let viewer = authStore.getState();
  let sessionVersion = getSessionVersion();
  let tabs: Tabs | undefined;
  let disposeIncome: (() => void) | undefined;
  let disposePeriod: (() => void) | undefined;
  let disposePosts: (() => void) | undefined;
  let disposeSubscribers: (() => void) | undefined;

  async function checkAccess(): Promise<void> {
    const id = ++checkId;
    tabs?.destroy();
    tabs = undefined;
    disposeIncome?.();
    disposeIncome = undefined;
    disposePeriod?.();
    disposePeriod = undefined;
    disposePosts?.();
    disposePosts = undefined;
    disposeSubscribers?.();
    disposeSubscribers = undefined;
    if (!root.querySelector('[data-statistics-access]')) {
      root.innerHTML = renderStatistics();
    }
    const incomePanel = requireElement<HTMLElement>(root, '#statistics-panel-income');
    showIncomeSkeleton(incomePanel);
    const profile = await checkSession().catch(() => undefined);
    if (lifecycle.signal.aborted || id !== checkId) {
      return;
    }
    const context = getSessionContext();
    if (!profile || !context || context.userId !== profile.user.id) {
      root.innerHTML = statisticsTemplate({ error: true });
    } else if (!profile.author) {
      navigate(ROUTES.profile, { replace: true });
    } else {
      requireElement(root, '[data-statistics-access]').remove();
      requireElement<HTMLElement>(root, '.statistics__body').inert = false;
      let activeTab = 'income';
      let period: StatisticsPeriodQuery = { period: DEFAULT_STATISTICS_PERIOD };
      const panels = root.querySelectorAll<HTMLElement>('[data-statistics-panel]');
      const onAccessDenied = () => {
        navigate(ROUTES.profile, { replace: true });
      };
      const income = bindStatisticsIncome(incomePanel, context, onAccessDenied);
      const posts = bindStatisticsPosts(requireElement(root, '#statistics-panel-posts'), context, onAccessDenied);
      const subscriberPanel = requireElement(root, '#statistics-panel-subscribers');
      subscriberPanel.innerHTML = '<div data-subscribers-trends tabindex="-1"></div><div data-active-subscribers tabindex="-1"></div>';
      const subscribers = bindStatisticsSubscribers(requireElement(subscriberPanel, '[data-subscribers-trends]'), context, onAccessDenied);
      const activeSubscribers = bindActiveSubscribers(requireElement(subscriberPanel, '[data-active-subscribers]'), context, onAccessDenied);
      const updatePanels = () => {
        income.update(period, activeTab === 'income');
        posts.update(period, activeTab === 'posts');
        subscribers.update(period, activeTab === 'subscribers');
      };
      tabs = new Tabs(requireElement(root, '.statistics__tabs'), (value) => {
        activeTab = value;
        panels.forEach((panel) => { panel.hidden = panel.dataset.statisticsPanel !== value; });
        updatePanels();
        activeSubscribers.update(activeTab === 'subscribers');
      });
      disposeIncome = income.destroy;
      disposePosts = posts.destroy;
      disposeSubscribers = () => {
        subscribers.destroy();
        activeSubscribers.destroy();
      };
      disposePeriod = bindStatisticsPeriod(requireElement(root, '.statistics__period-menu'), (value) => {
        period = value;
        updatePanels();
      });
      updatePanels();
    }
  }

  const unsubscribe = authStore.subscribe(() => {
    const next = authStore.getState();
    const version = getSessionVersion();
    const changed = version !== sessionVersion || next.status !== viewer.status || next.user?.id !== viewer.user?.id
      || next.user?.isAuthor !== viewer.user?.isAuthor;
    viewer = next;
    sessionVersion = version;
    if (changed) {
      void checkAccess();
    }
  });
  root.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-statistics-retry]')) {
      void checkAccess();
    }
  }, { signal: lifecycle.signal });
  void checkAccess();

  return () => {
    lifecycle.abort();
    unsubscribe();
    tabs?.destroy();
    disposeIncome?.();
    disposePeriod?.();
    disposePosts?.();
    disposeSubscribers?.();
  };
}
