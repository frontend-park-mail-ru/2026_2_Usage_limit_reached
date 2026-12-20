import { ROUTES } from '@/app/paths.ts';
import { checkSession, getSessionContext } from '@/modules/auth/auth.actions.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import profileBalanceTemplate from '@/pages/profile/profileBalance.hbs';
import { bindProfileBalance } from '@/pages/profile/profileBalance.ts';
import payoutsTemplate from './payouts.hbs';
import { initPayoutHistory } from './payoutHistory.ts';
import './payoutHistory.css';

export function renderPayouts(): string {
  return payoutsTemplate({ profilePath: ROUTES.profile, balanceHtml: profileBalanceTemplate({}) });
}

export function initPayouts(root: HTMLElement): () => void {
  const access = requireElement<HTMLElement>(root, '[data-payouts-access]');
  const author = requireElement<HTMLElement>(root, '[data-payouts-author]');
  const status = requireElement<HTMLElement>(root, '[data-payouts-status]');
  const retry = requireElement<HTMLElement>(root, '[data-payouts-retry]');
  const retryButton = requireElement<HTMLButtonElement>(retry, 'button');
  const lifecycle = new AbortController();
  const load = async () => {
    retry.hidden = true;
    status.textContent = 'Загрузка…';
    try {
      const profile = await checkSession();
      const context = getSessionContext();
      if (lifecycle.signal.aborted || !profile || context?.userId !== profile.user.id) {
        return;
      }
      if (!profile.author) {
        status.textContent = 'Выплаты доступны авторам';
        return;
      }
      access.hidden = true;
      author.hidden = false;
      const balance = bindProfileBalance(author, context);
      lifecycle.signal.addEventListener('abort', balance.dispose, { once: true });
      initPayoutHistory(author, context, lifecycle.signal, balance.refresh);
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
