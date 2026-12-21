import type { PayoutMethodInput } from '@/modules/api/profile.types.ts';

export interface PayoutWidget {
  render(id: string): Promise<void>;
  clearListeners(): void;
}

export interface PayoutWidgetOptions {
  type: 'payout';
  account_id: string;
  success_callback: (data: Omit<PayoutMethodInput, 'consent'>) => void;
  error_callback: () => void;
}

export type PayoutWidgetConstructor = new (options: PayoutWidgetOptions) => PayoutWidget;
