import { useEffect, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { getHistoryTxTime, historyErrorKind } from './historyFilterUtils';

// Enough for a token or a statement period; past it the answer says how far
// back it looked instead of claiming to be complete.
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
};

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
  const [result, setResult] = useState<
    | {
        key: string;
        queryKey: string;
        txs: IAccountHistoryTx[];
        hasMore: boolean;
        failed: boolean;
      }
    | undefined
  >();
  // Read when the request goes out: rates change often and are no reason to
  // ask again.
  const currencyMapRef = useRef(currencyMap);
  useEffect(() => {
    currencyMapRef.current = currencyMap;
  }, [currencyMap]);
  // Read when a request fails, to tell a refresh from a first answer.
  const resultRef = useRef(result);
  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  useEffect(() => {
    if (!key || !accountId || !networkId) return;
    let cancelled = false;
    let reachedPage = 0;
    void (async () => {
      const rows = new Map<string, IAccountHistoryTx>();
      let cursor: string | undefined;
      let hasMore = true;
      for (let page = 1; page <= MAX_PAGES && hasMore; page += 1) {
        reachedPage = page;
        const common = {
          networkId,
          tokenIdOnNetwork,
          filterScam,
          filterLowValue,
          excludeTestNetwork: true,
          sourceCurrency,
          currencyMap: currencyMapRef.current,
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
              accountId,
            });
        if (cancelled) return;
        r.txs.forEach((tx) => rows.set(tx.id, tx));
        cursor = r.next;
        hasMore = !!r.hasMoreOnChainHistory && !!cursor;
        // Indexer chains only take an upper bound: stop once an on-chain page
        // is past the start. The first page also carries the locally saved
        // transactions, whatever their age, so it can't tell. Merged derive
        // types are stopped one by one by the service instead.
        if (
          !mergeDeriveIndexedAccountId &&
          page > 1 &&
          rangeStart !== undefined &&
          r.txs.some((tx) => getHistoryTxTime(tx) < rangeStart)
        ) {
          hasMore = false;
        }
      }
      if (cancelled) return;
      setResult({
        key,
        queryKey,
        txs: [...rows.values()].toSorted(
          (a, b) => getHistoryTxTime(b) - getHistoryTxTime(a),
        ),
        hasMore,
        failed: false,
      });
    })().catch((error: unknown) => {
      if (cancelled) return;
      const last = resultRef.current;
      // A refresh that fails keeps the last answer to the same question up.
      const keepLast = !!last && !last.failed && last.queryKey === queryKey;
      defaultLogger.transaction.history.filterQueryFailed({
        networkId,
        stage: keepLast ? 'refresh' : 'initial',
        page: reachedPage,
        error: historyErrorKind(error),
        fallback: keepLast ? 'lastAnswer' : 'loadedPages',
      });
      if (!keepLast) {
        setResult({ key, queryKey, txs: [], hasMore: true, failed: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    key,
    queryKey,
    accountId,
    networkId,
    mergeDeriveIndexedAccountId,
    tokenIdOnNetwork,
    rangeStart,
    rangeEnd,
    filterScam,
    filterLowValue,
    sourceCurrency,
  ]);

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
  };
}
