export const PAYOUT_ACCEPTED = 'Запрос принят. Статус можно проверить в истории выплат';
export const PAYOUT_RETRY = 'Не удалось получить подтверждение. Повторите запрос с той же суммой';
export const PAYOUT_STORAGE_ERROR = 'Не удалось сохранить данные запроса в браузере';
export const PAYOUT_CARD_REQUIRED = 'Привяжите карту для вывода средств';

export const PAYOUT_REJECTIONS = new Map([
  ['insufficient_balance', 'Доступный остаток изменился. Проверьте баланс и сумму'],
  ['payout_method_required', PAYOUT_CARD_REQUIRED],
  ['request_key_conflict', 'Ключ связан с другой выплатой. Проверьте историю перед новым запросом'],
]);
