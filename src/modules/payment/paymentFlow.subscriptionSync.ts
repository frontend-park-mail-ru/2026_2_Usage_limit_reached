import { SUBSCRIPTION_UPGRADE_CHANNEL } from './paymentFlow.constants.ts';
import type { SubscriptionUpgradeNotice } from './paymentFlow.types.ts';

export function notifyPaidUpgrade(notice: SubscriptionUpgradeNotice): void {
  if (!('BroadcastChannel' in globalThis)) {
    return;
  }
  const channel = new BroadcastChannel(SUBSCRIPTION_UPGRADE_CHANNEL);
  channel.postMessage(notice);
  channel.close();
}

export function listenForPaidUpgrade(onUpgrade: (notice: SubscriptionUpgradeNotice) => void): (() => void) | undefined {
  if (!('BroadcastChannel' in globalThis)) {
    return;
  }
  const channel = new BroadcastChannel(SUBSCRIPTION_UPGRADE_CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<Partial<SubscriptionUpgradeNotice> | null>) => {
    if (typeof data?.userId === 'string' && typeof data.authorId === 'string') {
      onUpgrade({ userId: data.userId, authorId: data.authorId });
    }
  };
  return () => channel.close();
}
