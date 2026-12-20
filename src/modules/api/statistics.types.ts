import type { ProfileUser } from './profile.types.ts';
import type { SubscriptionTier } from './tiers.ts';

export type StatisticsPresetPeriod = '7d' | '30d' | 'year' | 'all';

/** Включительные календарные границы в формате YYYY-MM-DD. */
export interface StatisticsDateRange {
  from: string;
  to: string;
}

/**
 * По умолчанию 30d. Сервер включает сегодня и 29 предыдущих календарных дней
 * в часовом поясе устройства.
 */
export type StatisticsPeriodQuery =
  | { period?: StatisticsPresetPeriod; from?: never; to?: never }
  | (StatisticsDateRange & { period?: never });

export type StatisticsGroupBy = 'day' | 'month';

export type StatisticsPostsSort = 'new' | 'old'
  | 'donations_desc' | 'donations_asc'
  | 'subscribers_desc' | 'subscribers_asc'
  | 'views_desc' | 'views_asc'
  | 'likes_desc' | 'likes_asc';

export type StatisticsActiveSubscribersSort = 'new' | 'old' | 'tier_asc' | 'tier_desc';

interface StatisticsListQuery<Sort> {
  sort?: Sort;
  q?: string;
  cursor?: string | null;
}

export type StatisticsPostsQuery = StatisticsPeriodQuery & StatisticsListQuery<StatisticsPostsSort>;

export type StatisticsActiveSubscribersQuery = StatisticsListQuery<StatisticsActiveSubscribersSort>;

interface StatisticsPage<Item> {
  items: Item[];
  next_cursor: string | null;
}

/** Суммы в копейках. Null означает неполную историю показателя. */
export interface StatisticsIncomeAmounts {
  subscriptions_minor: number | null;
  donations_minor: number | null;
}

export interface StatisticsDonationSources {
  posts_minor: number;
  profile_minor: number;
  unknown_minor: number;
}

export interface StatisticsIncomePoint extends StatisticsDateRange, StatisticsIncomeAmounts {}

export interface StatisticsIncome {
  period: StatisticsDateRange;
  group_by: StatisticsGroupBy;
  currency: 'RUB';
  totals: StatisticsIncomeAmounts;
  donation_sources: StatisticsDonationSources | null;
  points: StatisticsIncomePoint[];
}

export interface StatisticsPost {
  id: string;
  title: string;
  cover_url: string | null;
  published_at: string;
  donations_minor: number | null;
  new_subscribers_count: number | null;
  views_count: number | null;
  likes_count: number | null;
}

export interface StatisticsPostsPage extends StatisticsPage<StatisticsPost> {
  period: StatisticsDateRange;
  currency: 'RUB';
}

export type StatisticsTier = Pick<SubscriptionTier, 'id' | 'name' | 'status'>;

interface StatisticsActiveCounts {
  active_at_end: number | null;
  active_change: number | null;
}

export interface StatisticsTierActivity extends StatisticsTier, StatisticsActiveCounts {}

export interface StatisticsSubscribersPoint extends StatisticsDateRange {
  active_count: number | null;
  /** Известное распределение содержит число для каждого уровня, включая ноль. */
  by_tier: Record<string, number> | null;
}

export interface StatisticsSubscribers extends StatisticsActiveCounts {
  period: StatisticsDateRange;
  group_by: StatisticsGroupBy;
  new_subscriptions_count: number | null;
  tiers: StatisticsTierActivity[];
  points: StatisticsSubscribersPoint[];
}

export interface StatisticsActiveSubscriber {
  user: Pick<ProfileUser, 'id' | 'username' | 'nickname'>;
  tier: StatisticsTier;
  subscribed_at: string;
}

export type StatisticsActiveSubscribersPage = StatisticsPage<StatisticsActiveSubscriber>;
