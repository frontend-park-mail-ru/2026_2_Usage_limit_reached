export const PAYMENT_ORDER_PARAM = 'payment_order_id';
export const PAYMENT_ORDER_ID = /^(?!00000000-0000-0000-0000-000000000000$)[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const PAYMENT_CHECK_INTERVAL = 4000;
export const PAYMENT_NETWORK_INTERVAL = 8000;
export const PAYMENT_CHECK_LIMIT = 90000;
export const PAYMENT_HOSTS = new Set(['yookassa.ru', 'yoomoney.ru']);
export const PAYMENT_LOGIN_TEXT = 'Войти';
export const PAYMENT_CONTINUE_TEXT = 'Продолжить оплату';

export const PAYMENT_MESSAGES = {
  loading: ['Загрузка…', ''],
  pending: ['Ожидаем начала обработки', 'Результат появится здесь автоматически'],
  processing: ['Оплата обрабатывается', 'Результат появится здесь автоматически'],
  paid: ['Оплата прошла', ''],
  failed: ['Оплата не прошла', ''],
  canceled: ['Платёж отменён', ''],
  timeout: ['Платёж ещё проверяется', 'Статус можно проверить ещё раз'],
  invalid: ['Не удалось открыть платёж', 'Проверьте ссылку на платёж'],
  unavailable: ['Платёж недоступен', ''],
  unauthorized: ['Для проверки платежа нужен вход', ''],
  error: ['Не удалось проверить платёж', 'Попробуйте ещё раз'],
} as const;
