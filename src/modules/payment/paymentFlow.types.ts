import type { RoutePath } from '@/app/paths.ts';

export interface PaymentReturnContext {
  path: RoutePath;
  label: string;
  authorName: string;
  amountMinor: number;
}

export interface PendingPayment<T> {
  body: T;
  context: PaymentReturnContext;
  conflicted?: boolean;
}
