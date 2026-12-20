import type { DonationInput } from '@/modules/api/donations.types.ts';
import type { PendingPayment } from '@/modules/payment/paymentFlow.types.ts';

const pendingKey = (userId: string, authorId: string): string => `donation:${userId}:${authorId}`;

export function readPendingDonation(userId: string, authorId: string): PendingPayment<DonationInput> | null {
  try {
    const saved = sessionStorage.getItem(pendingKey(userId, authorId));
    const pending = saved ? JSON.parse(saved) as PendingPayment<DonationInput> : null;
    const body = pending?.body;
    return body && pending?.context && typeof body.request_key === 'string'
      && Number.isSafeInteger(body.amount_minor) && body.provider === 'yookassa'
      ? pending : null;
  } catch {
    return null;
  }
}

export function writePendingDonation(
  userId: string, authorId: string, pending: PendingPayment<DonationInput> | null,
): void {
  const key = pendingKey(userId, authorId);
  try {
    if (pending) {
      sessionStorage.setItem(key, JSON.stringify(pending));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    return;
  }
}
