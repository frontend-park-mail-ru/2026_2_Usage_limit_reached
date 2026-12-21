export type DonationCurrency = 'RUB';

export type DonationStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'canceled';

export type DonationsDirection = 'received' | 'sent';

export interface DonationInput {
  request_key: string;
  post_id: string | null;
  amount_minor: number;
  currency: DonationCurrency;
  provider: 'yookassa';
  save_payment_method: false;
  message: string | null;
  is_anonymous: boolean;
}

export interface DonationResult {
  id: string;
  status: DonationStatus;
  confirmation_url?: string;
}

export interface DonationUser {
  username: string;
  nickname: string;
  avatar_url: string | null;
}

export interface Donation {
  id: string;
  message: string | null;
  is_anonymous: boolean;
  amount_minor: number;
  currency: string;
  status: string;
  created_at: string;
  user: DonationUser | null;
}

export interface DonationsPage {
  items: Donation[];
  next_cursor: string | null;
}
