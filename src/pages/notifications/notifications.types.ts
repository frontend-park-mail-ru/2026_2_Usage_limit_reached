interface NotificationActor {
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
  post_title: string | null;
}

export type NotificationItem = NotificationBase & (
  | { type: 'post_published'; data: PostContext & { locked: boolean; required_tier_name: string | null } }
  | { type: 'comment_created' | 'comment_replied'; data: PostContext }
  | { type: 'post_liked' | 'comment_liked'; data: PostContext & { likes_count: number } }
  | { type: 'subscriber_joined'; data: { tier_name: string | null } }
  | { type: 'donation_received'; data: { amount_minor: number; currency: string } }
);
