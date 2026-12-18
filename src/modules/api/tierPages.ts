import { ApiError, request } from './request.ts';

/** Собирает список уровней в порядке ответа сервера. */
export async function loadTierPages<T extends { items: unknown[] }>(
  path: string, signal: AbortSignal, query = new URLSearchParams(),
): Promise<T> {
  const load = async () => {
    signal.throwIfAborted();
    const suffix = query.size ? `?${query}` : '';
    const page = await request<(T & { next_cursor: string | null }) | null>(path + suffix, { signal });
    signal.throwIfAborted();
    if (!Array.isArray(page?.items)
      || (page.next_cursor !== null && (typeof page.next_cursor !== 'string' || !page.next_cursor))) {
      throw new ApiError(200, 'invalid subscription tiers response');
    }
    return page;
  };
  const first = await load();
  const items = [...first.items];
  const cursors = new Set<string>();
  let cursor = first.next_cursor;
  while (cursor !== null) {
    if (cursors.has(cursor)) {
      throw new ApiError(200, 'repeated subscription tiers cursor');
    }
    cursors.add(cursor);
    query.set('cursor', cursor);
    const page = await load();
    items.push(...page.items);
    cursor = page.next_cursor;
  }
  return { ...first, items, next_cursor: null };
}
