interface NotificationActor {
  id: string;
  nickname: string;
  username: string;
  avatar_url: string | null;
}

interface NotificationBase {
  id: string;
  created_at: string;
  read_at: string | null;
  actor: NotificationActor | null;
}

interface PostContext {
  post_id: string;
  post_title: string | null;
}

interface CommentContext extends PostContext {
  comment_id: string;
}

export type NotificationItem = NotificationBase & (
  | { type: 'post_published'; data: PostContext & { locked: boolean; required_tier_name: string | null } }
  | { type: 'comment_created' | 'comment_replied'; data: CommentContext }
  | { type: 'post_liked'; data: PostContext & { likes_count: number } }
  | { type: 'comment_liked'; data: CommentContext & { likes_count: number } }
  | { type: 'subscriber_joined'; data: { tier_name: string | null } }
  | { type: 'donation_received'; data: { amount_minor: number; currency: string; is_anonymous: boolean } }
);

export type NotificationStatus = 'all' | 'unread';

export type NotificationCategory = 'posts' | 'comments' | 'likes' | 'subscriptions' | 'donations';

export interface NotificationFilters {
  status: NotificationStatus;
  category?: NotificationCategory;
}

export interface NotificationsPage {
  items: NotificationItem[];
  next_cursor: string | null;
  unread_count: number;
}

export interface NotificationUnreadCount {
  unread_count: number;
}

export interface NotificationReadResult {
  read_at: string;
  unread_count: number;
}

export interface NotificationReadAllResult {
  marked_count: number;
  unread_count: number;
}

export type NotificationPostScope = 'accessible' | 'all';

export interface NotificationSettings {
  new_posts: {
    enabled: boolean;
    scope: NotificationPostScope;
  };
  comments: {
    enabled: boolean;
    on_my_posts: boolean;
    replies_to_me: boolean;
  };
  likes: {
    on_my_posts: boolean;
    on_my_comments: boolean;
  };
  new_subscribers: boolean;
  donations: boolean;
}
