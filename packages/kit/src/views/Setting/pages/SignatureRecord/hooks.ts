import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import type { ISignatureItemQueryParams } from '@onekeyhq/shared/types/signatureRecord';

import { SignatureContext } from './Context';

export const groupBy = <T extends { createdAt: number }>(items: T[]) => {
  const resp = items.reduce(
    (acc, item) => {
      const title = formatDate(new Date(item.createdAt), {
        hideTimeForever: true,
      });
      if (!acc[title]) {
        acc[title] = [];
      }
      acc[title].push(item);
      return acc;
    },
    {} as Record<string, T[]>,
  );
  return Object.entries(resp).map(([title, data]) => ({
    title,
    data,
  })) as { title: string; data: T[] }[];
};

const PAGE_SIZE = 10;

type IQuery = Pick<ISignatureItemQueryParams, 'networkId' | 'address'>;
type IPageState<T> = {
  query: IQuery;
  items: T[];
  hasMore: boolean;
  failures: number;
  isLoading: boolean;
};
type IPageSession<T> = {
  state: IPageState<T>;
  nextOffset: number;
  pending?: Promise<void>;
};

export const useGetSignatureSections = <T extends { createdAt: number }>(
  method: (params: ISignatureItemQueryParams) => Promise<T[]>,
) => {
  const { networkId, searchContent: address } = useContext(SignatureContext);
  const focused = useRouteIsFocusedWhenEnabled({ enabled: true });
  const query = useMemo(() => ({ networkId, address }), [networkId, address]);
  const paginationKey = useMemo(() => JSON.stringify(query), [query]);
  const methodRef = useRef(method);
  const session = useRef<IPageSession<T> | undefined>(undefined);
  const [state, setState] = useState<IPageState<T>>();

  useLayoutEffect(() => {
    methodRef.current = method;
  }, [method]);

  useLayoutEffect(() => {
    session.current = {
      state: { query, items: [], hasMore: true, failures: 0, isLoading: true },
      nextOffset: 0,
    };
    return () => {
      session.current = undefined;
    };
  }, [query]);

  const loadPage = useCallback(
    (allowFirstPage: boolean): Promise<void> => {
      const active = session.current;
      if (
        !active ||
        active.state.query !== query ||
        !active.state.hasMore ||
        (!allowFirstPage && active.nextOffset === 0)
      ) {
        return Promise.resolve();
      }
      if (active.pending) return active.pending;

      const offset = active.nextOffset;
      setState({ ...active.state, isLoading: true });
      const request = methodRef.current;
      active.pending = Promise.resolve().then(async () => {
        if (session.current !== active) return;
        try {
          const last = active.state.items.at(-1);
          const afterId =
            last && 'id' in last && typeof last.id === 'string'
              ? last.id
              : undefined;
          const items = await request({
            ...query,
            offset,
            limit: PAGE_SIZE,
            ...(afterId !== undefined && { afterId }),
          });
          if (session.current !== active) return;

          active.nextOffset += items.length;
          active.state = {
            query,
            items: [...active.state.items, ...items],
            hasMore: items.length >= PAGE_SIZE,
            failures: 0,
            isLoading: false,
          };
        } catch {
          if (session.current !== active) return;
          // Retain the rows and the offset of the failed request.
          active.state = {
            ...active.state,
            failures: active.state.failures + 1,
            isLoading: false,
          };
        }
        active.pending = undefined;
        setState(active.state);
      });
      return active.pending;
    },
    [query],
  );

  useEffect(() => {
    const active = session.current;
    if (
      focused &&
      active?.state.query === query &&
      active.nextOffset === 0 &&
      active.state.hasMore &&
      active.state.failures === 0
    ) {
      void loadPage(true);
    }
  }, [focused, loadPage, query]);

  const current = state?.query === query ? state : undefined;
  const items = current?.items;
  const sections = useMemo(() => (items ? groupBy(items) : []), [items]);
  const hasError = Boolean(current?.failures && !items?.length);
  const onRetry = useCallback(() => {
    if (focused) void loadPage(true);
  }, [focused, loadPage]);
  const onEndReached = useCallback(
    () => (focused ? loadPage(false) : Promise.resolve()),
    [focused, loadPage],
  );

  return {
    sections,
    isLoading: current?.isLoading ?? true,
    hasMore: Boolean(current?.hasMore && !hasError),
    hasError,
    pageFailures: hasError ? 0 : (current?.failures ?? 0),
    paginationKey,
    onRetry,
    onEndReached,
  };
};
