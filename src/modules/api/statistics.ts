import { request } from './request.ts';
import type {
  StatisticsActiveSubscribersPage, StatisticsActiveSubscribersQuery, StatisticsIncome, StatisticsPeriodQuery,
  StatisticsPostsPage, StatisticsPostsQuery, StatisticsSubscribers,
} from './statistics.types.ts';

const STATISTICS_PATH = '/profile/me/statistics';

/** Передаёт часовой пояс устройства, чтобы сервер определил границы периода. */
function buildPeriodParams({ period, from, to }: StatisticsPeriodQuery): URLSearchParams {
  const params = new URLSearchParams({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (from !== undefined && to !== undefined) {
    params.set('from', from);
    params.set('to', to);
  } else {
    params.set('period', period ?? '30d');
  }
  return params;
}

/** Добавляет фильтры списка и передаёт курсор в виде, полученном от сервера. */
function setListParams(
  params: URLSearchParams,
  { sort, q, cursor }: StatisticsPostsQuery | StatisticsActiveSubscribersQuery,
): void {
  if (sort) {
    params.set('sort', sort);
  }
  const search = q?.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
  if (search) {
    params.set('q', search);
  }
  if (cursor !== null && cursor !== undefined) {
    params.set('cursor', cursor);
  }
}

/**
 * Получает итоги и динамику доходов автора.
 * @param query Период статистики.
 * @param signal Отмена при уходе со страницы или смене сессии.
 * @throws {ApiError}
 */
export const getStatisticsIncome = (query: StatisticsPeriodQuery = {}, signal?: AbortSignal) =>
  request<StatisticsIncome>(`${STATISTICS_PATH}/income?${buildPeriodParams(query)}`, { signal });

/**
 * Получает страницу статистики опубликованных постов автора.
 * @param query Период, сортировка, поиск и курсор.
 * @param signal Отмена при смене выдачи или уходе со страницы.
 * @throws {ApiError}
 */
export const getStatisticsPosts = (query: StatisticsPostsQuery = {}, signal?: AbortSignal) => {
  const params = buildPeriodParams(query);
  setListParams(params, query);
  return request<StatisticsPostsPage>(`${STATISTICS_PATH}/posts?${params}`, { signal });
};

/**
 * Получает динамику подписчиков автора по всем уровням за период.
 * @param query Период статистики.
 * @throws {ApiError}
 */
export const getStatisticsSubscribers = (query: StatisticsPeriodQuery = {}) =>
  request<StatisticsSubscribers>(`${STATISTICS_PATH}/subscribers?${buildPeriodParams(query)}`);

/**
 * Получает страницу подписчиков, активных на момент запроса.
 * @param query Сортировка, поиск и курсор.
 * @param signal Отмена при смене выдачи или уходе со страницы.
 * @throws {ApiError}
 */
export const getStatisticsActiveSubscribers = (query: StatisticsActiveSubscribersQuery = {}, signal?: AbortSignal) => {
  const params = new URLSearchParams();
  setListParams(params, query);
  const search = params.toString();
  return request<StatisticsActiveSubscribersPage>(`${STATISTICS_PATH}/subscribers/active${search ? `?${search}` : ''}`, { signal });
};
