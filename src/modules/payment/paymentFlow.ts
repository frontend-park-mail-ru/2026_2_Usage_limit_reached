import { isRoutePath, ROUTES } from '@/app/paths.ts';
import { PAYMENT_HOSTS, PAYMENT_ORDER_PARAM } from '@/pages/paymentReturn/paymentReturn.constants.ts';
import type { PaymentReturnContext } from './paymentFlow.types.ts';

const returnKey = (userId: string, orderId: string): string => `payment-return:${userId}:${orderId}`;

export function getPaymentConfirmationUrl(url?: string): string | undefined {
  const link = url && URL.canParse(url) ? new URL(url) : null;
  return link?.protocol === 'https:' && PAYMENT_HOSTS.has(link.host) && !link.username && !link.password
    ? link.href : undefined;
}

export function openPayment(userId: string, orderId: string, context: PaymentReturnContext, url?: string): void {
  savePaymentReturnContext(userId, orderId, context);
  const returnUrl = `${ROUTES.paymentReturn}?${new URLSearchParams({ [PAYMENT_ORDER_PARAM]: orderId })}`;
  window.location.assign(getPaymentConfirmationUrl(url) ?? returnUrl);
}

function savePaymentReturnContext(userId: string, orderId: string, context: PaymentReturnContext): void {
  try {
    sessionStorage.setItem(returnKey(userId, orderId), JSON.stringify(context));
  } catch {
    return;
  }
}

export function readPaymentReturnContext(userId: string, orderId: string): PaymentReturnContext | null {
  try {
    const saved = sessionStorage.getItem(returnKey(userId, orderId));
    const context = saved ? JSON.parse(saved) as PaymentReturnContext : null;
    const subscription = context?.subscription;
    return context && typeof context.path === 'string' && isRoutePath(context.path)
      && typeof context.label === 'string' && typeof context.authorName === 'string'
      && Number.isSafeInteger(context.amountMinor)
      && (subscription === undefined || (subscription && typeof subscription.authorId === 'string'
        && (subscription.postId === undefined || typeof subscription.postId === 'string')
        && (subscription.upgradeTierId === undefined || typeof subscription.upgradeTierId === 'string')))
      ? context : null;
  } catch {
    return null;
  }
}
