const directives = {
  'default-src': ["'none'"],
  'script-src': [
    "'self'",
    'https://yookassa.ru/payouts-data/3.1.0/widget.js',
    'https://static.yoomoney.ru/payouts-data-widget-front/3.1.0/widget.js',
  ],
  'script-src-attr': ["'none'"],
  'style-src': ["'self'"],
  'style-src-attr': ["'none'"],
  'font-src': ["'self'"],
  'img-src': ["'self'", 'blob:'],
  'media-src': ["'self'"],
  'connect-src': ["'self'", 'https://yookassa.ru/payouts-data-front/logs'],
  'frame-src': ['https://yookassa.ru/payouts-data/v3'],
  'worker-src': ["'self'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

/** Политика статического production-приложения. */
export const CONTENT_SECURITY_POLICY = Object.entries(directives)
  .map(([directive, sources]) => `${directive} ${sources.join(' ')}`)
  .join('; ');
