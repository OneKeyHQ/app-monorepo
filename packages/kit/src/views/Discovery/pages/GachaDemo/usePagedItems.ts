import { useCallback, useState } from 'react';

import { useLoadable } from './useLoadable';

type IPageResult<T, C> = { items: T[]; next: C | null };

export function usePagedItems<T, C extends string | number>(
  loadPage: (
    cursor: C | null,
    signal: AbortSignal,
  ) => Promise<IPageResult<T, C>>,
) {
  const [cursor, setCursor] = useState<C | null>(null);
  const [items, setItems] = useState<T[]>([]);
  const load = useCallback(
    async (signal: AbortSignal) => ({
      ...(await loadPage(cursor, signal)),
      cursor,
    }),
    [loadPage, cursor],
  );
  const append = useCallback((page: IPageResult<T, C>) => {
    if (page.items.length) setItems((previous) => previous.concat(page.items));
    // Wallet history may return an empty page with a continuation cursor.
    if (!page.items.length && page.next !== null) setCursor(page.next);
  }, []);
  const { data, failed, retry } = useLoadable(load, append);
  const loading = !failed && (!data || data.cursor !== cursor);
  const loadMore = useCallback(() => {
    if (!failed && !loading && data && data.next !== null) setCursor(data.next);
  }, [failed, loading, data]);
  return { items, loading, failed, retry, loadMore };
}
