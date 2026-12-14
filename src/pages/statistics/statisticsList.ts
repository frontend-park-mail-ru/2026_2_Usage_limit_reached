import { ApiError } from '@/modules/api/request.ts';
import {
  getStatisticsActiveSubscribers, getStatisticsPosts, getStatisticsTimezone, normalizeStatisticsSearch,
} from '@/modules/api/statistics.ts';
import type {
  StatisticsActiveSubscribersPage, StatisticsActiveSubscribersQuery, StatisticsPeriodQuery, StatisticsPostsPage, StatisticsPostsQuery,
} from '@/modules/api/statistics.types.ts';
import { getSessionVersion, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';

type Portion = 'initial' | 'more';
type PostsFilters = StatisticsPeriodQuery & Pick<StatisticsPostsQuery, 'q' | 'sort'>;

export interface StatisticsListState<Page> {
  /** Первая порция с метаданными, всеми полученными строками и текущим курсором. */
  readonly page?: Page;
  readonly loading?: Portion;
  readonly error?: { readonly portion: Portion; readonly cause: unknown; readonly invalidCursor: boolean };
}

interface ListOptions<Page> {
  context: SessionContext;
  onChange: (state: StatisticsListState<Page>) => void;
  onAccessDenied: () => void;
}

interface ListRequest<Page> {
  key: string;
  fetch: (cursor: string | undefined, signal: AbortSignal) => Promise<Page>;
}

function bindStatisticsList<Query, Page extends { items: unknown[]; next_cursor: string | null }>(
  { context, onChange, onAccessDenied }: ListOptions<Page>,
  prepare: (query: Query) => ListRequest<Page>,
  itemId: (item: Page['items'][number]) => string,
) {
  const version = getSessionVersion();
  let destroyed = false;
  let visible = false;
  let query: ListRequest<Page> | undefined;
  let request: AbortController | undefined;
  let state: StatisticsListState<Page> = {};
  const isCurrent = () => !destroyed && version === getSessionVersion() && isSessionCurrent(context);

  function publish(value: StatisticsListState<Page>): void {
    state = value;
    onChange(value);
  }

  function reset(): void {
    request?.abort();
    request = undefined;
    state = {};
  }

  async function load(portion: Portion, cursor?: string): Promise<void> {
    if (!query || !visible || request || !isCurrent()) {
      return;
    }
    const fetch = query.fetch;
    const controller = new AbortController();
    const { signal } = controller;
    request = controller;
    const previous = state.page;
    publish({ page: previous, loading: portion });
    const canApply = () => isCurrent() && request === controller && !signal.aborted;
    let result: StatisticsListState<Page>;
    let accessDenied = false;

    try {
      const page = await runSessionRequest(context, async () => {
        signal.throwIfAborted();
        try {
          return await fetch(cursor, signal);
        } catch (error) {
          // После отмены HTTP-клиент может вернуть 401, если уже получил заголовки.
          signal.throwIfAborted();
          throw error;
        }
      });
      if (previous && page) {
        const ids = new Set(previous.items.map(itemId));
        const extra = page.items.filter((item) => {
          const id = itemId(item);
          if (ids.has(id)) {
            return false;
          }
          ids.add(id);
          return true;
        });
        result = { page: { ...previous, items: [...previous.items, ...extra], next_cursor: page.next_cursor } };
      } else {
        result = { page: page ?? previous };
      }
    } catch (cause) {
      accessDenied = cause instanceof ApiError && cause.status === 403 && cause.code === 'author_required';
      const invalidCursor = cause instanceof ApiError && cause.status === 400 && cause.code === 'invalid_cursor';
      result = accessDenied ? {} : { page: previous, error: { portion, cause, invalidCursor } };
    }

    if (canApply()) {
      request = undefined;
      if (accessDenied) {
        state = {};
        onAccessDenied();
      } else {
        publish(result);
      }
    }
  }

  return {
    /** При открытии запускает отложенную загрузку. Текущая порция может завершиться в фоне. */
    update(value: Query, isVisible: boolean): void {
      if (!isCurrent()) {
        return;
      }
      visible = isVisible;
      const next = prepare(value);
      const changed = query?.key !== next.key;
      if (changed) {
        reset();
        query = next;
      }
      if (visible && !state.page && !state.error) {
        void load('initial');
      } else if (changed) {
        publish(state);
      }
    },
    loadMore(): void {
      const cursor = state.page?.next_cursor;
      if (cursor !== null && cursor !== undefined && !state.error) {
        void load('more', cursor);
      }
    },
    /** Для просроченного курсора по явному повтору загружает выдачу с начала. */
    retry(): void {
      if (!state.error || !visible || !isCurrent()) {
        return;
      }
      if (state.error.invalidCursor) {
        reset();
        void load('initial');
      } else {
        void load(state.error.portion, state.page?.next_cursor ?? undefined);
      }
    },
    destroy(): void {
      destroyed = true;
      reset();
      query = undefined;
    },
  };
}

/** Публикует также период и валюту из первой порции постов. */
export function bindStatisticsPostsList(options: ListOptions<StatisticsPostsPage>) {
  return bindStatisticsList(options, (query: PostsFilters) => {
    const timezone = getStatisticsTimezone();
    const { period, from, to, sort, q } = query;
    const dates: StatisticsPeriodQuery = from !== undefined && to !== undefined ? { from, to } : { period: period ?? '30d' };
    const filters = { ...dates, sort: sort ?? 'donations_desc', q: normalizeStatisticsSearch(q) } as const;
    return {
      key: JSON.stringify([filters, timezone]),
      fetch: (cursor, signal) => getStatisticsPosts({ ...filters, cursor }, signal, timezone),
    };
  }, (post) => post.id);
}

/** Обновляется по поиску и сортировке независимо от периода графика. */
export function bindStatisticsActiveSubscribersList(options: ListOptions<StatisticsActiveSubscribersPage>) {
  return bindStatisticsList(options, ({ sort, q }: Omit<StatisticsActiveSubscribersQuery, 'cursor'>) => {
    const filters = { sort: sort ?? 'new', q: normalizeStatisticsSearch(q) } as const;
    return {
      key: JSON.stringify(filters),
      fetch: (cursor, signal) => getStatisticsActiveSubscribers({ ...filters, cursor }, signal),
    };
  }, (subscriber) => subscriber.user.id);
}
