import type { AuthAction } from '@/modules/auth/auth.types.ts';
import type { ProfileAction } from '@/modules/profile/profile.types.ts';

export type AppAction = AuthAction | ProfileAction | { type: 'notifications/unread'; userId: string; unreadCount: number };
