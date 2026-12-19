export interface SubscriptionOption {
  id: string;
  name: string;
  description: string;
  price_minor: number;
  currency: string;
}

export interface CurrentSubscription {
  id: string;
  tier: { id: string; name: string; status: 'open' | 'archived' };
  price_minor: number;
  currency: string;
  period_ends_at: string;
}

export interface SubscriptionOptions {
  current_subscription?: CurrentSubscription | null;
  items: SubscriptionOption[];
}

interface SubscriptionPurchase {
  tier_id: string;
  expected_price_minor: number;
  post_id?: string;
  request_key: string;
}

export interface SubscriptionConfirmation extends SubscriptionPurchase {
  action: 'subscribe' | 'upgrade';
  expected_subscription_id: string | null;
  expected_current_tier_id: string | null;
}

export interface NewSubscriptionInput extends SubscriptionPurchase {
  action: 'subscribe';
  save_payment_method: boolean;
}
