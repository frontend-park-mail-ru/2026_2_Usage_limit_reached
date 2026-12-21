import { getPayoutHistory } from '@/modules/api/profile.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { formatPostDate } from '@/utils/helpers/posts.ts';
import { PAYOUT_HISTORY_POLL_MS, PAYOUT_STATUS_LABELS } from './payoutHistory.constants.ts';
import payoutHistoryTemplate from './payoutHistory.hbs';

export function initPayoutHistory(
  root: HTMLElement,
  context: SessionContext,
  signal: AbortSignal,
  refreshBalance: () => Promise<void>
): () => void {
  const status = requireElement<HTMLElement>(root, '[data-payout-history-status]');
  const list = requireElement<HTMLElement>(root, '[data-payout-history-list]');
  const retry = requireElement<HTMLElement>(root, '[data-payout-history-retry]');
  const retryButton = requireElement<HTMLButtonElement>(retry, 'button');
  const isActive = () => !signal.aborted && isSessionCurrent(context);
  let snapshot: string | undefined;
  let timer: number | undefined;
  let loading = false;
  let reloadAfterCurrent = false;

  async function load(): Promise<void> {
    if (loading || document.hidden || !isActive()) {
      return;
    }
    window.clearTimeout(timer);
    loading = true;
    retryButton.disabled = true;
    try {
      const history = await runSessionRequest(context, () => getPayoutHistory(signal));
      if (!history || !isActive()) {
        return;
      }
      const { items } = history;
      const nextSnapshot = JSON.stringify(items.map(({ id, status: state }) => [id, state]));
      if (snapshot !== undefined && snapshot !== nextSnapshot) {
        void refreshBalance();
      }
      if (snapshot !== nextSnapshot) {
        list.innerHTML = items.length ? payoutHistoryTemplate({
          items: items.map((item) => ({
            amount: formatMoney(item.amount_minor, item.currency),
            date: formatPostDate(item.created_at),
            dateTime: item.created_at,
            state: PAYOUT_STATUS_LABELS[item.status],
          })),
        }) : '';
        list.hidden = items.length === 0;
        snapshot = nextSnapshot;
      }
      status.textContent = items.length ? '' : 'Выплат пока нет';
      status.hidden = items.length > 0;
      retry.hidden = true;
      if (!document.hidden && items.some((item) => item.status === 'pending' || item.status === 'processing')) {
        timer = window.setTimeout(() => { void load(); }, PAYOUT_HISTORY_POLL_MS);
      }
    } catch {
      if (isActive()) {
        status.hidden = false;
        status.textContent = 'Не удалось загрузить историю выплат';
        retry.hidden = false;
      }
    } finally {
      loading = false;
      retryButton.disabled = false;
      if (reloadAfterCurrent) {
        reloadAfterCurrent = false;
        void load();
      }
    }
  }

  retryButton.addEventListener('click', () => { void load(); }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      window.clearTimeout(timer);
    } else {
      void load();
    }
  }, { signal });
  signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  void load();
  return () => {
    if (loading) {
      reloadAfterCurrent = true;
    } else {
      void load();
    }
  };
}
