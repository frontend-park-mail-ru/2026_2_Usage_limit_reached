import type { SubscriptionTier } from '@/modules/api/tiers.ts';
import { tierEditRoute } from '@/app/paths.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import subscriptionTiersTemplate from './subscriptionTiers.hbs';

export const TIER_SKELETON_CARDS = [1, 2, 3, 4];

/** Загружает уровни и подключает повторный запрос в пределах списка. */
export function bindSubscriptionTiers(
  panel: HTMLElement,
  fetchTiers: (signal: AbortSignal) => Promise<SubscriptionTier[] | undefined>,
  emptyMessage: string,
  isCurrent: () => boolean,
): () => void {
  const lifecycle = new AbortController();
  const current = () => !lifecycle.signal.aborted && isCurrent();
  let busy = false;

  async function load(): Promise<void> {
    if (busy || !current()) {
      return;
    }
    busy = true;
    if (!panel.querySelector('[data-tiers-loading]')) {
      panel.innerHTML = subscriptionTiersTemplate({ skeletonCards: TIER_SKELETON_CARDS });
    }
    try {
      const tiers = await fetchTiers(lifecycle.signal);
      if (tiers && current()) {
        panel.innerHTML = subscriptionTiersTemplate({
          message: tiers.length ? undefined : emptyMessage,
          tiers: tiers.map((tier) => ({
            ...tier,
            price: formatMoney(tier.price_minor, tier.currency),
            archived: tier.status === 'archived',
            editHref: tier.status === 'open' ? tierEditRoute(tier.id) : undefined,
          })),
        });
      }
    } catch {
      if (current()) {
        panel.innerHTML = subscriptionTiersTemplate({ error: true });
      }
    } finally {
      if (current()) {
        panel.querySelector('[data-tiers-loading]')?.remove();
      }
      busy = false;
    }
  }

  panel.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-tiers-retry]')) {
      void load();
    }
  }, { signal: lifecycle.signal });
  void load();
  return () => lifecycle.abort();
}
