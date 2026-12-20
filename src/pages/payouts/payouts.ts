import { ROUTES } from '@/app/paths.ts';
import { checkSession } from '@/modules/auth/auth.actions.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import payoutsTemplate from './payouts.hbs';

export function renderPayouts(): string {
  return payoutsTemplate({ profilePath: ROUTES.profile });
}

export function initPayouts(root: HTMLElement): () => void {
  const status = requireElement<HTMLElement>(root, '[data-payouts-status]');
  const retry = requireElement<HTMLElement>(root, '[data-payouts-retry]');
  const retryButton = requireElement<HTMLButtonElement>(retry, 'button');
  const lifecycle = new AbortController();
  const load = async () => {
    retry.hidden = true;
    status.textContent = 'Загрузка…';
    try {
      const profile = await checkSession();
      if (lifecycle.signal.aborted || !profile) {
        return;
      }
      status.textContent = profile.author
        ? 'Настройка выплат пока недоступна'
        : 'Выплаты доступны авторам';
    } catch {
      if (!lifecycle.signal.aborted) {
        status.textContent = 'Не удалось проверить доступ к выплатам';
        retry.hidden = false;
      }
    }
  };

  retryButton.addEventListener('click', () => { void load(); }, { signal: lifecycle.signal });
  void load();
  return () => lifecycle.abort();
}
