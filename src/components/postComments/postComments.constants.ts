export const SORT_OPTIONS = [
  { value: 'popular', label: 'Популярные', selected: true },
  { value: 'new', label: 'Новые' },
  { value: 'old', label: 'Старые' },
] as const;

export const SKELETON_ROWS = [1, 2, 3, 4, 5];

export const COMMENT_EDIT_ACTION = { action: 'edit', label: 'Редактировать' };
export const COMMENT_DELETE_ACTION = { action: 'delete', label: 'Удалить', danger: true };

export const COMMENT_CONTEXT_UNAVAILABLE = 'Комментарий недоступен';
export const COMMENT_CONTEXT_ERROR = 'Не удалось открыть комментарий';

export const COMMENT_MINUTE_MS = 60_000;
export const COMMENT_HOUR_MS = 60 * COMMENT_MINUTE_MS;
export const COMMENT_DAY_MS = 24 * COMMENT_HOUR_MS;
