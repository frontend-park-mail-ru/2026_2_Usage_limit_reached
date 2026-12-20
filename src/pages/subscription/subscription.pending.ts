import type { SubscriptionPaymentInput } from '@/modules/api/subscriptions.types.ts';
import type { PendingPayment } from '@/modules/payment/paymentFlow.types.ts';

const pendingKey = (userId: string, authorId: string): string => `subscription-payment:${userId}:${authorId}`;
const pendingPayments = new Map<string, PendingPayment<SubscriptionPaymentInput> | null>();

export function readPendingSubscription(userId: string, authorId: string): PendingPayment<SubscriptionPaymentInput> | null {
  const key = pendingKey(userId, authorId);
  if (pendingPayments.has(key)) {
    return pendingPayments.get(key) ?? null;
  }
  try {
    const pending = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingPayment<SubscriptionPaymentInput> | null;
    const body = pending?.body;
    return pending?.context?.subscription?.authorId === authorId && (body?.action === 'subscribe'
      || (body?.action === 'upgrade' && typeof body.expected_subscription_id === 'string'
        && typeof body.expected_current_tier_id === 'string'))
      && typeof body.tier_id === 'string' && typeof body.request_key === 'string'
      && Number.isSafeInteger(body.expected_price_minor) && typeof body.save_payment_method === 'boolean'
      && (body.post_id === undefined || typeof body.post_id === 'string')
      ? pending : null;
  } catch {
    return null;
  }
}

export function writePendingSubscription(
  userId: string, authorId: string, payment: PendingPayment<SubscriptionPaymentInput> | null,
): void {
  const key = pendingKey(userId, authorId);
  pendingPayments.set(key, payment);
  try {
    sessionStorage.setItem(key, JSON.stringify(payment));
  } catch {
    return;
  }
}
