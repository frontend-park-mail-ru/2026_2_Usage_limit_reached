export interface ProfileUser {
  id: string;
  username: string;
  nickname: string;
  email: string;
  avatar_url?: string;
  created_at: string;
}

export interface ProfileAuthor {
  bio: string;
  category?: string | null;
  payout_provider?: string | null;
  payout_account_id?: string | null;
}

export interface Profile {
  user: ProfileUser;
  author?: ProfileAuthor;
}

export interface ProfileBalance {
  available_minor: number;
  withdrawn_minor: number;
  currency: string;
}

export interface PayoutSettings {
  account_id?: string;
  method_ready: boolean;
  last4?: string;
  card_type?: string;
  consent_at?: string;
  min_withdrawal_minor: number;
  max_withdrawal_minor: number;
  min_subscription_price_minor: number;
  commission_bps: number;
  min_payment_minor: number;
}

export interface PayoutMethodInput {
  payout_token: string;
  last4: string;
  card_type: string;
  consent: true;
}

export interface PayoutRequestInput {
  amount_minor: number;
  request_key: string;
}

export type PayoutStatus = 'pending' | 'processing' | 'succeeded' | 'canceled';

export interface Payout {
  id: string;
  amount_minor: number;
  currency: string;
  status: PayoutStatus;
  created_at: string;
  completed_at?: string;
  failure_reason?: string;
}

export interface PayoutHistory {
  items: Payout[];
}

export interface PublicProfile {
  user: Omit<ProfileUser, 'email'>;
  author?: Pick<ProfileAuthor, 'bio' | 'category'>;
}

export interface ProfileUpdate {
  nickname: string;
  author?: { bio: string; category?: string | null };
}

export interface AuthorCreationInput {
  bio: string;
  category: string;
}

export type CreatedAuthor = Pick<ProfileUser, 'id' | 'username' | 'nickname'> & Pick<ProfileAuthor, 'bio' | 'category'>;

export interface AvatarResponse {
  avatar_url: string;
}

export interface ProfilePostAuthor {
  id: string;
  username: string;
  nickname: string;
  avatar_url?: string;
}

export interface ProfilePost {
  id: string;
  author: ProfilePostAuthor;
  locked: boolean;
  title: string;
  body_preview: string;
  offline_cache_until?: string | null;
  cover_url?: string | null;
  likes_count: number;
  comments_count?: number;
  liked_by_user: boolean;
  published_or_updated_at: string | null;
}

export interface ProfilePosts {
  items: ProfilePost[];
  next_cursor: string | null;
}

export interface ProfilePostsQuery {
  sort: 'new' | 'old' | 'popular';
  limit?: number;
  cursor?: string;
}
