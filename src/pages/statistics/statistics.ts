import { ROUTES } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import { Tabs } from '@/components/tabs/tabs.ts';
import { checkSession, getSessionContext, getSessionVersion } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { bindStatisticsIncome } from './statisticsIncome.ts';
import statisticsTemplate from './statistics.hbs';

const STATISTICS_TABS = [
  { value: 'income', label: 'Доход', selected: true },
  { value: 'posts', label: 'Посты' },
  { value: 'subscribers', label: 'Подписчики' },
].map((tab) => ({ ...tab, panelId: `statistics-panel-${tab.value}` }));

/** Показывает страницу на время проверки доступа. */
export function renderStatistics(): string {
  return statisticsTemplate({ loading: true });
}

/** Проверяет профиль автора и обновляет страницу при смене сессии. */
export function initStatistics(root: HTMLElement, navigate: Navigate): () => void {
  const lifecycle = new AbortController();
  let checkId = 0;
  let viewer = authStore.getState();
  let sessionVersion = getSessionVersion();
  let tabs: Tabs | undefined;
  let disposeIncome: (() => void) | undefined;

  async function checkAccess(): Promise<void> {
    const id = ++checkId;
    tabs?.destroy();
    tabs = undefined;
    disposeIncome?.();
    disposeIncome = undefined;
    root.innerHTML = renderStatistics();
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
      root.innerHTML = statisticsTemplate({ tabs: STATISTICS_TABS });
      const panels = root.querySelectorAll<HTMLElement>('[data-statistics-panel]');
      tabs = new Tabs(requireElement(root, '.statistics__tabs'), (value) => {
        panels.forEach((panel) => { panel.hidden = panel.dataset.statisticsPanel !== value; });
      });
      disposeIncome = bindStatisticsIncome(requireElement(root, '#statistics-panel-income'), context, () => {
        navigate(ROUTES.profile, { replace: true });
      });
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
  };
}
