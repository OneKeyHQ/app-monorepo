import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useRiskyListFrameAtom } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList';
import { useHomeTokenListSnapshot } from '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells/useHomeTokenListSnapshot';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import {
  useHistoryFilterConditions,
  useSetHistoryFilterDerived,
} from './HistoryFilterContext';
import {
  HistoryFilterEmpty,
  HistoryFilterLoadMore,
  HistoryFilterLoading,
} from './HistoryFilterStates';
import {
  buildHistoryFilterTokenOptions,
  filterHistory,
  getHistoryTxTime,
  historyErrorKind,
  isHistoryFilterActive,
} from './historyFilterUtils';
import { dayEnd, dayStart } from './useHistoryPeriods';
import { useHistoryServerQuery } from './useHistoryServerQuery';

import type { IHistoryFilterNetworkInfo } from './types';

const presetNetworkInfo: IHistoryFilterNetworkInfo = new Map(
  getPresetNetworks().map((n) => [n.id, { name: n.name, logoURI: n.logoURI }]),
);

// Server-added networks are missing from the presets; names come from the
// full list once it is in.
function useHistoryNetworkInfo(enabled: boolean) {
  const [info, setInfo] = useState(presetNetworkInfo);
  useEffect(() => {
    if (!enabled) return;
    void backgroundApiProxy.serviceNetwork
      .getAllNetworks()
      .then(({ networks }) =>
        setInfo(
          new Map(
            networks.map((n) => [n.id, { name: n.name, logoURI: n.logoURI }]),
          ),
        ),
      )
      .catch((error: unknown) => {
        // The preset networks stand in for names and logos.
        defaultLogger.transaction.history.networkInfoFallback({
          error: historyErrorKind(error),
        });
      });
  }, [enabled]);
  return info;
}

const NO_NETWORKS: ReadonlySet<string> = new Set();

// Which of the listed networks the rows read as UTXO (a send with change is
// still a send), from the same vault settings the list uses.
function useHistoryUtxoNetworks(
  enabled: boolean,
  txs: IAccountHistoryTx[],
  networkId: string | undefined,
) {
  const ids = useMemo(() => {
    if (!enabled) return '';
    const set = new Set(txs.map((tx) => tx.decodedTx.networkId));
    if (networkId) set.add(networkId);
    return [...set].toSorted().join(',');
  }, [enabled, txs, networkId]);
  const [utxo, setUtxo] = useState<ReadonlySet<string>>(NO_NETWORKS);
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    void Promise.all(
      ids.split(',').map(async (id) => {
        const vault = await backgroundApiProxy.serviceNetwork.getVaultSettings({
          networkId: id,
        });
        return vault.isUtxo ? id : undefined;
      }),
    )
      .then((found) => {
        if (!cancelled)
          setUtxo(new Set(found.filter((id): id is string => !!id)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ids]);
  return utxo;
}

export type IHistoryFilteredList = {
  data: IAccountHistoryTx[];
  identityKey: string;
  ListEmptyComponent: ReactElement | null | undefined;
  ListFooterComponent: ReactElement | null | undefined;
  // While filtering, the list must not page in more unfiltered rows on its
  // own: they rarely change what is shown, and after two tries the list offers
  // "Retry" under a finished answer. "Load more" is offered explicitly instead.
  paginationPaused: boolean;
};

// Applies the History tab filters to the list, set from the filter row on wide
// web layouts and from the filter page everywhere else.
export function useHistoryFilteredList(
  data: IAccountHistoryTx[],
  identityKey: string,
  // The full History tab only; the Recent activity preview stays untouched.
  isHistoryTab: boolean,
  list: {
    hasMore: boolean;
    isAllNetworks: boolean;
    accountId?: string;
    networkId?: string;
    // Set when the list merges every derive type's history (BTC, LTC).
    mergeDeriveIndexedAccountId?: string;
    loadMore?: () => unknown;
    isLoadingMore?: boolean;
  },
): IHistoryFilteredList {
  const intl = useIntl();
  const filter = useHistoryFilterConditions();
  const setDerived = useSetHistoryFilterDerived();
  const [settings] = useSettingsPersistAtom();
  const enabled = !!filter && isHistoryTab;
  const { tokens: homeTokens, map: homeTokenMap } = useHomeTokenListSnapshot();
  const [{ riskyTokens }] = useRiskyListFrameAtom();
  const riskyKeys = useMemo(
    () => new Set(riskyTokens.map((t) => t.$key)),
    [riskyTokens],
  );
  const networkInfo = useHistoryNetworkInfo(enabled);
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const {
    hasMore,
    isAllNetworks,
    accountId,
    networkId,
    mergeDeriveIndexedAccountId,
    loadMore,
    isLoadingMore,
  } = list;
  const utxoNetworkIds = useHistoryUtxoNetworks(enabled, data, networkId);
  const rawConditions = filter?.conditions;
  const setConditions = filter?.setConditions;

  const tokens = useMemo(
    () =>
      enabled
        ? buildHistoryFilterTokenOptions({
            txs: data,
            heldTokens: homeTokens,
            riskyKeys,
            fiatMap: homeTokenMap,
            hideRisk: !!settings.isFilterScamHistoryEnabled,
            networkInfo,
            includeUnseenHeld: !isAllNetworks,
          })
        : [],
    [
      enabled,
      data,
      homeTokens,
      riskyKeys,
      homeTokenMap,
      settings.isFilterScamHistoryEnabled,
      networkInfo,
      isAllNetworks,
    ],
  );
  useEffect(() => {
    if (enabled) setDerived?.({ tokens });
  }, [enabled, tokens, setDerived]);

  // A token belongs to one network: switching account or network drops it.
  // Until that lands, the old token is ignored so the new list doesn't flash
  // an empty result. The last owner lives in the provider: this list remounts
  // when the account or network changes, and a ref here would start over.
  const ownerKey = `${accountId ?? ''}|${networkId ?? ''}`;
  // Present whenever the filter is enabled (it comes with the provider).
  const ownerRef = filter?.listOwnerRef;
  const ownerChanged =
    enabled && ownerRef?.current !== undefined && ownerRef.current !== ownerKey;
  useEffect(() => {
    if (!enabled || !ownerRef) return;
    const changed =
      ownerRef.current !== undefined && ownerRef.current !== ownerKey;
    ownerRef.current = ownerKey;
    if (changed && rawConditions?.tokenKey) {
      setConditions?.({ tokenKey: undefined, tokenSymbol: undefined });
    }
  }, [enabled, ownerRef, ownerKey, rawConditions?.tokenKey, setConditions]);
  const conditions = useMemo(
    () =>
      ownerChanged && rawConditions?.tokenKey
        ? { ...rawConditions, tokenKey: undefined }
        : rawConditions,
    [ownerChanged, rawConditions],
  );

  const selectedToken = tokens.find((t) => t.key === conditions?.tokenKey);
  // A bridged token can show up under another network; only this network's
  // tokens can be asked of this network's history.
  const serverToken =
    selectedToken?.networkId === networkId ? selectedToken : undefined;
  const range = conditions?.range;
  const rangeStart = range?.start ? dayStart(range.start).getTime() : undefined;
  const rangeEnd = range?.start
    ? dayEnd(range.end ?? range.start).getTime()
    : undefined;
  // The newest rows and their states: a new or confirmed transaction changes
  // it, and the server answer is asked again.
  const refreshKey = useMemo(
    () =>
      data
        .slice(0, 10)
        .map((tx) => `${tx.id}:${tx.decodedTx.status}`)
        .join(','),
    [data],
  );
  const server = useHistoryServerQuery({
    enabled:
      enabled && !isAllNetworks && (!!serverToken || rangeStart !== undefined),
    accountId,
    networkId,
    mergeDeriveIndexedAccountId,
    tokenIdOnNetwork: serverToken?.tokenIdOnNetwork,
    currencyMap,
    rangeStart,
    rangeEnd,
    filterScam: !!settings.isFilterScamHistoryEnabled,
    filterLowValue: !!settings.isFilterLowValueHistoryEnabled,
    sourceCurrency: settings.currencyInfo.id,
    refreshKey,
  });
  const {
    active: serverActive,
    loading: serverLoading,
    failed: serverFailed,
    txs: serverTxs,
    hasMore: serverHasMore,
    loadingMore: serverLoadingMore,
    more: serverMore,
  } = server;

  return useMemo(() => {
    const passthrough = {
      data,
      identityKey,
      ListEmptyComponent: undefined,
      ListFooterComponent: undefined,
      paginationPaused: false,
    };
    if (!enabled || !conditions) return passthrough;
    // The server's answer once it is in. While it loads the loaded rows stand
    // in, so the list doesn't collapse; if it fails they stay.
    const fromServer = serverActive && !serverLoading && !serverFailed;
    const base = fromServer ? serverTxs : data;
    const filtered = filterHistory(base, conditions, intl, utxoNetworkIds);
    const active = isHistoryFilterActive(conditions);
    const oldest = base.length ? Math.min(...base.map(getHistoryTxTime)) : 0;
    // How far back the answer reaches, on a single network: whole once every
    // page is in. All Networks is one capped batch mixed with each network's
    // locally cached rows, so its oldest row is no start date to show; it
    // says "recent only" instead.
    const reachesRangeStart =
      rangeStart !== undefined && oldest > 0 && oldest < rangeStart;
    const complete = fromServer
      ? !serverHasMore
      : !hasMore || reachesRangeStart;
    const scopeStart =
      !isAllNetworks && !complete && oldest > 0 ? oldest : undefined;
    // Load more goes on with the server's answer: its next batch, or a retry
    // after a failure. Without one, older pages of the list are loaded.
    const serverCanMore =
      serverActive && !serverLoading && (serverFailed || serverHasMore);
    let onLoadMore: (() => void) | undefined;
    if (serverCanMore) onLoadMore = serverMore;
    else if (
      !fromServer &&
      !serverLoading &&
      !isAllNetworks &&
      hasMore &&
      loadMore
    )
      onLoadMore = () => {
        void loadMore();
      };
    const loadingMore = serverCanMore ? serverLoadingMore : isLoadingMore;

    let ListEmptyComponent: ReactElement | undefined;
    if (serverLoading) ListEmptyComponent = <HistoryFilterLoading />;
    else if (active && filtered.length === 0 && (base.length > 0 || fromServer))
      ListEmptyComponent = (
        <HistoryFilterEmpty
          scopeStart={scopeStart}
          // With nothing older left to load, the answer ends as the list itself
          // does: recent activity only, the block explorer for the rest. Some
          // networks' history keeps only weeks (Kaspa's, 14 days), and a bare
          // "no results" read as no activity at all (OK-69641).
          recentOnly={isAllNetworks || !onLoadMore}
          onLoadMore={onLoadMore}
          isLoadingMore={loadingMore}
        />
      );
    // Load more where older pages can still hold matches; otherwise the
    // list's own ending, the way to the block explorer, as without a filter
    // (OK-69403).
    let ListFooterComponent: ReactElement | null | undefined;
    if (active && onLoadMore && filtered.length > 0) {
      ListFooterComponent = (
        <HistoryFilterLoadMore onPress={onLoadMore} isLoading={loadingMore} />
      );
    } else if (active && serverLoading && filtered.length > 0) {
      // The full answer is still on its way: not the list's ending yet.
      ListFooterComponent = <HistoryFilterLoading compact />;
    }

    // On iOS 26+ the pager attaches the shared header to the scroll host.
    // Replacing it mid-scroll can leave the header blank (OK-70873). Keep
    // the owner key there. Other platforms still reset on non-search filters.
    const sig = [
      conditions.category,
      conditions.tokenKey ?? '',
      range?.start?.getTime() ?? '',
      range?.end?.getTime() ?? '',
    ].join(',');
    return {
      data: filtered,
      identityKey: platformEnv.isNativeIOS26Plus
        ? identityKey
        : `${identityKey}|filter:${sig}`,
      ListEmptyComponent,
      ListFooterComponent,
      paginationPaused: active,
    };
  }, [
    enabled,
    conditions,
    data,
    identityKey,
    intl,
    utxoNetworkIds,
    serverActive,
    serverLoading,
    serverFailed,
    serverTxs,
    serverHasMore,
    serverLoadingMore,
    serverMore,
    isAllNetworks,
    hasMore,
    rangeStart,
    range,
    loadMore,
    isLoadingMore,
  ]);
}
