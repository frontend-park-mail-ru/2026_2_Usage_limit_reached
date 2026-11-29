/** Настройки запроса. */
export interface RequestOptions {
  method?: string;
  data?: object | FormData;
  responseType?: 'json' | 'empty';
  timeoutMs?: number;
  signal?: AbortSignal;
  cache?: RequestCache;
}
