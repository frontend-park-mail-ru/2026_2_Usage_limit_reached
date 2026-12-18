export const SORT_OPTIONS = [
  { value: 'popular', label: 'Популярные', selected: true },
  { value: 'new', label: 'Новые' },
  { value: 'old', label: 'Старые' },
] as const;

export const SKELETON_ROWS = [1, 2, 3, 4, 5];

export const COMMENT_EDIT_ACTION = { action: 'edit', label: 'Редактировать' };
export const COMMENT_DELETE_ACTION = { action: 'delete', label: 'Удалить', danger: true };
export const COMMENT_DELETE_ERROR = 'Не удалось удалить комментарий. Попробуйте ещё раз';
