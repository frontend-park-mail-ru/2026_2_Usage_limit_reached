import type { PayoutSettings } from '@/modules/api/profile.types.ts';

export interface PayoutRequestData {
  getSettings: () => PayoutSettings | undefined;
  getAvailableMinor: () => number | undefined;
  refresh: () => void;
  reloadSettings: () => void;
}
