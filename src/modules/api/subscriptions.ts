import type { PaymentResult } from './payments.types.ts';
import { request } from './request.ts';
import type { CurrentSubscription, NewSubscriptionInput, SubscriptionConfirmation, SubscriptionOptions } from './subscriptions.types.ts';
import { loadTierPages } from './tierPages.ts';

export function loadSubscriptionOptions(authorId: string, signal: AbortSignal, postId?: string): Promise<SubscriptionOptions> {
  const query = new URLSearchParams(postId ? { post_id: postId } : {});
  return loadTierPages<SubscriptionOptions>(`/authors/${encodeURIComponent(authorId)}/subscription-options`, signal, query);
}

export function confirmSubscription(authorId: string, data: SubscriptionConfirmation) {
  return request<{ current_subscription: CurrentSubscription }>(
    `/authors/${encodeURIComponent(authorId)}/subscriptions`, { method: 'POST', data });
}

export function createSubscriptionPayment(authorId: string, data: NewSubscriptionInput): Promise<PaymentResult> {
  return request<PaymentResult>(`/authors/${encodeURIComponent(authorId)}/subscriptions`, { method: 'POST', data });
}
