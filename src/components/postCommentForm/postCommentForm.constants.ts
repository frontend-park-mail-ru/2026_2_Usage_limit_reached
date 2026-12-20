import { maxLength, pattern } from '@/modules/validation/rules.ts';
import type { Schema } from '@/modules/validation/validation.types.ts';

const COMMENT_LIMIT = 4000;

export const COMMENT_SCHEMA: Schema = {
  text: [
    pattern(/\P{White_Space}/u, 'Напишите комментарий'),
    (value) => value.includes('\0') ? 'Удалите нулевой символ из комментария' : null,
    maxLength(COMMENT_LIMIT, `Комментарий должен содержать не больше ${COMMENT_LIMIT} символов`),
  ],
};

export const COMMENT_SEND_ERROR = 'Не удалось отправить комментарий. Попробуйте ещё раз';
export const COMMENT_REPLY_ERROR = 'Не удалось отправить ответ';
export const COMMENT_PARENT_DELETED = 'parent_deleted';
export const COMMENT_EDIT_ERROR = 'Не удалось сохранить изменения';
export const COMMENT_EDIT_CONFLICT = 'Комментарий изменился. Скопируйте свои правки и обновите страницу';
export const COMMENT_ACCESS_CHANGED = 'Доступ к посту подтверждён. Попробуйте отправить текст ещё раз';
export const COMMENT_ACCESS_CHECK_FAILED = 'Не удалось проверить доступ к посту. Текст сохранён. Попробуйте ещё раз';
