import type { SubscriptionTier } from './tiers.ts';

export interface CurrentSubscription {
  id: string;
  tier: Pick<SubscriptionTier, 'id' | 'name' | 'status'>;
  price_minor: number;
  currency: string;
  period_ends_at: string;
}

export interface SubscriptionOptions {
  current_subscription?: CurrentSubscription | null;
  items: Omit<SubscriptionTier, 'status'>[];
}

interface SubscriptionPurchase {
  tier_id: string;
  expected_price_minor: number;
  post_id?: string;
  request_key: string;
}

interface NewSubscriptionInput extends SubscriptionPurchase {
  action: 'subscribe';
  save_payment_method: boolean;
}

interface UpgradeSubscriptionInput extends SubscriptionPurchase {
  action: 'upgrade';
  expected_subscription_id: string;
  expected_current_tier_id: string;
  save_payment_method: boolean;
}

export type SubscriptionPaymentInput = NewSubscriptionInput | UpgradeSubscriptionInput;
