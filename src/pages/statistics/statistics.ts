import { ROUTES } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import { checkSession, getSessionContext, getSessionVersion } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import statisticsTemplate from './statistics.hbs';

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

  async function checkAccess(): Promise<void> {
    const id = ++checkId;
    root.innerHTML = renderStatistics();
    const profile = await checkSession().catch(() => undefined);
    if (lifecycle.signal.aborted || id !== checkId) {
      return;
    }
    if (!profile || getSessionContext()?.userId !== profile.user.id) {
      root.innerHTML = statisticsTemplate({ error: true });
    } else if (!profile.author) {
      navigate(ROUTES.profile, { replace: true });
    } else {
      root.innerHTML = statisticsTemplate({});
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
  };
}
