export const NOTIFICATION_TITLES = {
  post_published: 'Новый пост',
  comment_created: 'Комментарий к вашему посту',
  comment_replied: 'Ответ на ваш комментарий',
  subscriber_joined: 'Новый подписчик',
} as const;

export const NOTIFICATION_PEOPLE_PLURAL = new Intl.PluralRules('ru');
