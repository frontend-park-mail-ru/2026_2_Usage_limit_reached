import { PAYOUT_WIDGET_TIMEOUT_MS, PAYOUT_WIDGET_URL } from './payouts.constants.ts';
import type { PayoutWidgetConstructor } from './payoutWidget.types.ts';

let loading: Promise<PayoutWidgetConstructor> | undefined;

export function loadPayoutWidget(): Promise<PayoutWidgetConstructor> {
  const browser = window as Window & { PayoutsData?: PayoutWidgetConstructor };
  if (browser.PayoutsData) {
    return Promise.resolve(browser.PayoutsData);
  }
  loading ??= new Promise<PayoutWidgetConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = PAYOUT_WIDGET_URL;
    const finish = () => {
      window.clearTimeout(timer);
      if (browser.PayoutsData) {
        resolve(browser.PayoutsData);
      } else {
        script.remove();
        reject(new Error('Виджет ЮKassa недоступен'));
      }
    };
    const timer = window.setTimeout(finish, PAYOUT_WIDGET_TIMEOUT_MS);
    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', finish, { once: true });
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
