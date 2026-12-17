import { useCallback, useEffect, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { getHistoryTxTime, historyErrorKind } from './historyFilterUtils';

// Pages asked for at a time: enough for a token or a statement period. Past
// it, Load more asks for the next batch.
const MAX_PAGES = 8;

// One empty answer, so an idle query doesn't hand the list a new array each
// render.
const NO_TXS: IAccountHistoryTx[] = [];

export type IHistoryServerQuery = {
  active: boolean;
  loading: boolean;
  // The request failed: the caller falls back to the rows it already has
  // rather than reporting "no results".
  failed: boolean;
  txs: IAccountHistoryTx[];
  // Older rows exist beyond the pages fetched.
  hasMore: boolean;
  // A retry, or the next batch, is on its way.
  loadingMore: boolean;
  // Asks again after a failure, or goes on where the last batch stopped.
  more: () => void;
};

type IAnswer = {
  key: string;
  queryKey: string;
  txs: IAccountHistoryTx[];
  hasMore: boolean;
  failed: boolean;
  // Where the next batch starts.
  page: number;
  cursor?: string;
  loadingMore?: boolean;
};

type IBatch =
  | {
      ok: true;
      txs: IAccountHistoryTx[];
      hasMore: boolean;
      page: number;
      cursor?: string;
    }
  | { ok: false; error: unknown; page: number };

// On a single network a token or a period is asked of the server (the history
// request already takes both), so the answer covers the whole period rather
// than only the pages the list happened to load.
export function useHistoryServerQuery({
  enabled,
  accountId,
  networkId,
  mergeDeriveIndexedAccountId,
  tokenIdOnNetwork,
  rangeStart,
  rangeEnd,
  filterScam,
  filterLowValue,
  sourceCurrency,
  currencyMap,
  refreshKey,
}: {
  enabled: boolean;
  accountId?: string;
  networkId?: string;
  // BTC and LTC wallets that list every derive type's history together ask
  // for all of them, as the list does.
  mergeDeriveIndexedAccountId?: string;
  // undefined = any token; '' = the native coin.
  tokenIdOnNetwork?: string;
  rangeStart?: number;
  rangeEnd?: number;
  filterScam: boolean;
  filterLowValue: boolean;
  sourceCurrency: string;
  // Rates for the small-value cutoff, as the unfiltered list passes them.
  currencyMap?: Record<string, ICurrencyItem>;
  // Changes when the list itself refreshes (a new or updated transaction), so
  // the answer is asked again instead of going stale.
  refreshKey: string;
}): IHistoryServerQuery {
  // What is asked; `key` adds the list's state, so new rows ask again.
  const queryKey =
    enabled && accountId && networkId
      ? [
          accountId,
          networkId,
          mergeDeriveIndexedAccountId ?? '',
          tokenIdOnNetwork ?? '*',
          rangeStart ?? '',
          rangeEnd ?? '',
          filterScam,
          filterLowValue,
          sourceCurrency,
        ].join('|')
      : '';
  const key = queryKey ? `${queryKey}|${refreshKey}` : '';
  const [result, setResult] = useState<IAnswer | undefined>();
  // Read by a request, not a reason for one: the rates when it goes out
  // (they change often), the last answer when it fails (to tell a refresh
  // from a first answer), and the current question when it comes back.
  const latestRef = useRef({ currencyMap, result, key });
  useEffect(() => {
    latestRef.current = { currencyMap, result, key };
  }, [currencyMap, result, key]);

  // Asks for up to `pages` pages from `from` on, adding them to its rows.
  // Undefined when the question changed meanwhile.
  const fetchBatch = useCallback(
    async (
      from: {
        page: number;
        cursor?: string;
        rows: Map<string, IAccountHistoryTx>;
      },
      isCurrent: () => boolean,
      pages = MAX_PAGES,
    ): Promise<IBatch | undefined> => {
      const { rows } = from;
      let { page, cursor } = from;
      let hasMore = true;
      let reached = page;
      try {
        for (let n = 0; n < pages && hasMore; n += 1, page += 1) {
          reached = page;
          const common = {
            networkId: networkId ?? '',
            tokenIdOnNetwork,
            filterScam,
            filterLowValue,
            excludeTestNetwork: true,
            sourceCurrency,
            currencyMap: latestRef.current.currencyMap,
            minTimestampMs: rangeStart,
            maxTimestampMs: rangeEnd,
            ...(page > 1 ? { page, cursor } : {}),
          };
          const r = mergeDeriveIndexedAccountId
            ? await backgroundApiProxy.serviceHistory.fetchAccountHistoryForMergeDerive(
                { ...common, indexedAccountId: mergeDeriveIndexedAccountId },
              )
            : await backgroundApiProxy.serviceHistory.fetchAccountHistory({
                ...common,
                accountId: accountId ?? '',
              });
          if (!isCurrent()) return undefined;
          r.txs.forEach((tx) => rows.set(tx.id, tx));
          cursor = r.next;
          hasMore = !!r.hasMoreOnChainHistory && !!cursor;
          // Indexer chains only take an upper bound: stop once an on-chain
          // page is past the start. The first page also carries the locally
          // saved transactions, whatever their age, so it can't tell. Merged
          // derive types are stopped one by one by the service instead.
          if (
            !mergeDeriveIndexedAccountId &&
            page > 1 &&
            rangeStart !== undefined &&
            r.txs.some((tx) => getHistoryTxTime(tx) < rangeStart)
          ) {
            hasMore = false;
          }
        }
      } catch (error) {
        return isCurrent() ? { ok: false, error, page: reached } : undefined;
      }
      return {
        ok: true,
        txs: [...rows.values()].toSorted(
          (a, b) => getHistoryTxTime(b) - getHistoryTxTime(a),
        ),
        hasMore,
        page,
        cursor,
      };
    },
    [
      accountId,
      networkId,
      mergeDeriveIndexedAccountId,
      tokenIdOnNetwork,
      rangeStart,
      rangeEnd,
      filterScam,
      filterLowValue,
      sourceCurrency,
    ],
  );

  useEffect(() => {
    if (!key || !accountId || !networkId) return;
    let cancelled = false;
    const last = latestRef.current.result;
    // The same question asked again because the list moved on.
    const refresh = !!last && !last.failed && last.queryKey === queryKey;
    // A refresh asks as deep as the last answer went, so the pages Load more
    // added stay when a new transaction comes in.
    const pages = refresh ? Math.max(MAX_PAGES, last.page - 1) : MAX_PAGES;
    void fetchBatch({ page: 1, rows: new Map() }, () => !cancelled, pages).then(
      (batch) => {
        if (!batch || cancelled) return;
        if (batch.ok) {
          setResult({
            key,
            queryKey,
            failed: false,
            txs: batch.txs,
            hasMore: batch.hasMore,
            page: batch.page,
            cursor: batch.cursor,
          });
          return;
        }
        // A refresh that fails keeps the last answer to the same question up.
        defaultLogger.transaction.history.filterQueryFailed({
          networkId,
          stage: refresh ? 'refresh' : 'initial',
          page: batch.page,
          error: historyErrorKind(batch.error),
          fallback: refresh ? 'lastAnswer' : 'loadedPages',
        });
        if (!refresh) {
          setResult({
            key,
            queryKey,
            txs: [],
            hasMore: true,
            failed: true,
            page: 1,
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, queryKey, accountId, networkId, fetchBatch]);

  const more = useCallback(() => {
    const current = latestRef.current.result;
    if (!current || current.key !== key || current.loadingMore) return;
    if (!current.failed && !current.hasMore) return;
    // After a failure the question is asked again from the start; otherwise
    // the next batch goes on from where the last one stopped.
    const from = current.failed
      ? { page: 1, rows: new Map<string, IAccountHistoryTx>() }
      : {
          page: current.page,
          cursor: current.cursor,
          rows: new Map(current.txs.map((tx) => [tx.id, tx])),
        };
    setResult({ ...current, loadingMore: true });
    void fetchBatch(from, () => latestRef.current.key === key).then((batch) => {
      if (!batch) return;
      if (batch.ok) {
        setResult({
          key,
          queryKey,
          failed: false,
          txs: batch.txs,
          hasMore: batch.hasMore,
          page: batch.page,
          cursor: batch.cursor,
        });
        return;
      }
      defaultLogger.transaction.history.filterQueryFailed({
        networkId: networkId ?? '',
        stage: 'more',
        page: batch.page,
        error: historyErrorKind(batch.error),
        fallback: current.failed ? 'loadedPages' : 'lastAnswer',
      });
      setResult({ ...current, loadingMore: false });
    });
  }, [key, queryKey, networkId, fetchBatch]);

  const active = !!key;
  const ready = active && result?.key === key;
  // When only the list moved on (a new or confirmed transaction), the last
  // answer stays up while the new one loads, so the rows don't drop to the
  // loaded pages and back.
  const shown =
    result &&
    (ready || (active && !result.failed && result.queryKey === queryKey))
      ? result
      : undefined;
  return {
    active,
    loading: active && !shown,
    failed: ready ? result.failed : false,
    txs: shown ? shown.txs : NO_TXS,
    hasMore: shown ? shown.hasMore : false,
    loadingMore: !!shown?.loadingMore,
    more,
  };
}
