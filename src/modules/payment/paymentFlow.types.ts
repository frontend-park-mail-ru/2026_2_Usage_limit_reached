import type { RoutePath } from '@/app/paths.ts';

export interface PaymentReturnContext {
  path: RoutePath;
  label: string;
  authorName: string;
  amountMinor: number;
  subscription?: { authorId: string; postId?: string; upgradeTierId?: string };
}

export interface SubscriptionUpgradeNotice {
  userId: string;
  authorId: string;
}

export interface PendingPayment<T> {
  body: T;
  context: PaymentReturnContext;
  conflicted?: boolean;
}
