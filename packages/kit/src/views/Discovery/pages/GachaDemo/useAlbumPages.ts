import { useCallback, useState } from 'react';

import { useLoadable } from './useLoadable';

type IAlbumPage<T, C> = { items: T[]; next: C | null };

export function useAlbumPages<T, C extends string | number>(
  loadPage: (
    cursor: C | null,
    signal: AbortSignal,
  ) => Promise<IAlbumPage<T, C>>,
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
  const append = useCallback((page: IAlbumPage<T, C>) => {
    setItems((previous) => previous.concat(page.items));
    // Wallet history may return an empty page with a continuation cursor.
    if (!page.items.length && page.next !== null) setCursor(page.next);
  }, []);
  const { data, failed, retry } = useLoadable(load, append);
  const loading = !failed && (!data || data.cursor !== cursor);
  const loadMore = () => {
    if (!failed && !loading && data && data.next !== null) setCursor(data.next);
  };
  return { items, loading, failed, retry, loadMore };
}
