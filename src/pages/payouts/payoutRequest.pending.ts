import type { PayoutRequestInput } from '@/modules/api/profile.types.ts';

const pendingKey = (userId: string): string => `payout-request:${userId}`;

export function readPendingPayout(userId: string): PayoutRequestInput | undefined {
  const saved = sessionStorage.getItem(pendingKey(userId));
  if (saved === null) {
    return undefined;
  }
  const body = JSON.parse(saved) as Partial<PayoutRequestInput> | null;
  if (typeof body?.request_key !== 'string' || !body.request_key
    || typeof body.amount_minor !== 'number' || !Number.isSafeInteger(body.amount_minor) || body.amount_minor <= 0) {
    throw new Error('Invalid pending payout');
  }
  return { amount_minor: body.amount_minor, request_key: body.request_key };
}

export function savePendingPayout(userId: string, body?: PayoutRequestInput): void {
  if (body) {
    sessionStorage.setItem(pendingKey(userId), JSON.stringify(body));
  } else {
    sessionStorage.removeItem(pendingKey(userId));
  }
}
