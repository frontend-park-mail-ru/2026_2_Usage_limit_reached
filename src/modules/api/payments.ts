import { request } from './request.ts';
import type { PaymentResult } from './payments.types.ts';

export function getPayment(orderId: string, signal: AbortSignal): Promise<PaymentResult> {
  const path = `/payments/${encodeURIComponent(orderId)}`;
  return request<PaymentResult>(path, { signal, cache: 'no-store' });
}
