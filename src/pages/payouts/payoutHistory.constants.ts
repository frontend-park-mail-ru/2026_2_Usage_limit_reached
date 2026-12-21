import type { PayoutStatus } from '@/modules/api/profile.types.ts';

export const PAYOUT_HISTORY_POLL_MS = 15_000;

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  pending: 'В ожидании',
  processing: 'В ожидании',
  succeeded: 'Выполнено',
  canceled: 'Отменено',
};
