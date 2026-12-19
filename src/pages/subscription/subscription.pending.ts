import type { NewSubscriptionInput } from '@/modules/api/subscriptions.types.ts';
import type { PendingPayment } from '@/modules/payment/paymentFlow.types.ts';

const pendingKey = (userId: string, authorId: string): string => `subscription-payment:${userId}:${authorId}`;
const pendingPayments = new Map<string, PendingPayment<NewSubscriptionInput> | null>();

export function readPendingSubscription(userId: string, authorId: string): PendingPayment<NewSubscriptionInput> | null {
  const key = pendingKey(userId, authorId);
  if (pendingPayments.has(key)) {
    return pendingPayments.get(key) ?? null;
  }
  try {
    const saved = sessionStorage.getItem(key);
    const pending = saved ? JSON.parse(saved) as PendingPayment<NewSubscriptionInput> : null;
    const body = pending?.body;
    return pending?.context?.subscription?.authorId === authorId && body?.action === 'subscribe'
      && typeof body.tier_id === 'string' && typeof body.request_key === 'string'
      && Number.isSafeInteger(body.expected_price_minor) && typeof body.save_payment_method === 'boolean'
      && (body.post_id === undefined || typeof body.post_id === 'string')
      ? pending : null;
  } catch {
    return null;
  }
}

export function writePendingSubscription(
  userId: string, authorId: string, payment: PendingPayment<NewSubscriptionInput> | null,
): void {
  const key = pendingKey(userId, authorId);
  pendingPayments.set(key, payment);
  try {
    if (payment) {
      sessionStorage.setItem(key, JSON.stringify(payment));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    return;
  }
}
