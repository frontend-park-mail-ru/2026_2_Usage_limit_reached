export const NOTIFICATION_TITLES = {
  post_published: 'Новый пост',
  comment_created: 'Комментарий к вашему посту',
  comment_replied: 'Ответ на ваш комментарий',
  subscriber_joined: 'Новый подписчик',
} as const;

export const NOTIFICATION_COUNT_PLURAL = new Intl.PluralRules('ru');

export const NOTIFICATION_ICONS = {
  post_published: '/assets/sidebar/feed.svg',
  comment_created: '/assets/notifications/comment.svg',
  comment_replied: '/assets/post/reply.svg',
  post_liked: '/assets/post/like.svg',
  comment_liked: '/assets/post/like.svg',
  subscriber_joined: '/assets/notifications/subscriber.svg',
  donation_received: '/assets/notifications/donation.svg',
} as const;

export const NOTIFICATION_DATE = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
export const NOTIFICATION_DATE_WITH_YEAR = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });

export const NOTIFICATIONS_LOAD_MARGIN = '200px';
export const NOTIFICATIONS_LOADING_MORE = 'Загрузка…';
export const NOTIFICATIONS_LOAD_MORE_ERROR = 'Не удалось загрузить ещё уведомления';
export const NOTIFICATIONS_MARK_READ_ERROR = 'Не удалось отметить уведомление прочитанным';
export const NOTIFICATIONS_MARKED_ALL = 'Все уведомления отмечены как прочитанные';
export const NOTIFICATIONS_MARKED_FORMS = {
  one: 'уведомление отмечено как прочитанное',
  few: 'уведомления отмечены как прочитанные',
  many: 'уведомлений отмечены как прочитанные',
} as const;

export const NOTIFICATION_CATEGORY_OPTIONS = [
  { value: 'all', label: 'Все типы', subject: '' },
  { value: 'comments', label: 'Комментарии', subject: 'о комментариях' },
  { value: 'posts', label: 'Посты', subject: 'о постах' },
  { value: 'likes', label: 'Лайки', subject: 'о лайках' },
  { value: 'subscriptions', label: 'Подписки', subject: 'о подписках' },
  { value: 'donations', label: 'Пожертвования', subject: 'о пожертвованиях' },
] as const;

export const NOTIFICATION_EMPTY_STATES = {
  all: {
    title: 'Уведомлений пока нет',
    description: 'Здесь появятся ответы на комментарии, новые посты и другие события',
  },
  unread: { title: 'Нет непрочитанных уведомлений', description: 'Откройте «Все», чтобы посмотреть прочитанные' },
  category: { title: 'Нет уведомлений', description: 'Сбросьте фильтр, чтобы проверить другие типы' },
} as const;
