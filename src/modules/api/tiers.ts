import { request } from './request.ts';
import { loadTierPages } from './tierPages.ts';

export interface SubscriptionTier {
  id: string;
  name: string;
  description: string;
  price_minor: number;
  currency: string;
  status: 'open' | 'archived';
}

export type TierInput = Pick<SubscriptionTier, 'name' | 'description' | 'price_minor'>;
export type TierUpdate = (TierInput & { status: 'open' }) | { status: 'archived' };

/** Создаёт открытый уровень подписки автора. */
export const createTier = (data: TierInput) =>
  request<SubscriptionTier>('/profile/me/tiers', { method: 'POST', data });

/** Обновляет открытый уровень целиком или архивирует его. */
export const updateTier = (id: string, data: TierUpdate) =>
  request<SubscriptionTier>(`/profile/me/tiers/${encodeURIComponent(id)}`, { method: 'PATCH', data });

/** Загружает все уровни автора. */
export const getMyTiers = (signal: AbortSignal) =>
  loadTierPages<{ items: SubscriptionTier[] }>('/profile/me/tiers', signal);
