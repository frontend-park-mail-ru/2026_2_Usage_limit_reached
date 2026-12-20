import { getProfileBalance } from '@/modules/api/profile.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';

export function bindProfileBalance(root: HTMLElement, context: SessionContext): () => void {
  const panel = requireElement<HTMLElement>(root, '[data-profile-balance]');
  const status = requireElement<HTMLElement>(panel, '[data-balance-status]');
  const values = requireElement<HTMLElement>(panel, '[data-balance-values]');
  const available = requireElement<HTMLElement>(values, '[data-balance-available]');
  const withdrawn = requireElement<HTMLElement>(values, '[data-balance-withdrawn]');
  const retry = requireElement<HTMLElement>(panel, '[data-balance-retry]');
  const retryButton = requireElement<HTMLButtonElement>(retry, 'button');
  const controller = new AbortController();
  const isActive = () => !controller.signal.aborted && isSessionCurrent(context);
  const load = async () => {
    if (!isActive()) {
      return;
    }
    retry.hidden = true;
    status.textContent = 'Загрузка…';
    try {
      const balance = await runSessionRequest(context, () => getProfileBalance(controller.signal));
      if (!isActive() || !balance) {
        return;
      }
      available.textContent = formatMoney(balance.available_minor, balance.currency);
      withdrawn.textContent = formatMoney(balance.withdrawn_minor, balance.currency);
      status.textContent = '';
      status.hidden = true;
      values.hidden = false;
    } catch {
      if (isActive()) {
        status.textContent = 'Не удалось загрузить баланс';
        retry.hidden = false;
      }
    }
  };

  retryButton.addEventListener('click', () => { void load(); }, { signal: controller.signal });
  void load();
  return () => controller.abort();
}
