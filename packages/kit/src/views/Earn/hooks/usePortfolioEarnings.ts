import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { getEarnEarningsRetryDelayMs } from '@onekeyhq/kit-bg/src/services/utils/portfolioEarningsValidate';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import type {
  IEarnCoverageStatus,
  IEarnEarningsCategory,
  IEarnEarningsResponse,
  IEarnPositionEarnings,
  IEarnPositionKey,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  buildEarnTotalEarnedAccountData,
  buildEarnTotalEarnedPositionData,
  getEarnTotalEarnedExcludedProtocols,
} from '../components/EarnTotalEarned/earnTotalEarned.utils';
import { normalizeTaskAccountAddress } from '../tasks/taskAddress';

import { useEarnServerOrderRefresh } from './useEarnServerOrderRefresh';

import type { IEarnTotalEarnedData } from '../components/EarnTotalEarned/earnTotalEarned.utils';

/** The account row's Total earned (state C) */
export type IEarnAccountTotalEarned = {
  /** the window's periods, in the request currency */
  data: IEarnTotalEarnedData;
  /** all.total.fiatValue: what EarnTotalEarnedLiveValue counts on from */
  value: string;
  /** ratePerDay.fiatValue */
  ratePerDay: string;
  /** the response's asOf, in ms */
  asOf: number;
};

/** One position's Total earned (state B) */
export type IEarnPositionTotalEarned = {
  earnings: IEarnPositionEarnings;
  /** the window's periods, in the position's token */
  data: IEarnTotalEarnedData;
  /** all.total.amount */
  value: string;
  /** the server is still indexing it: its figure stands still (D833) */
  syncing: boolean;
  /** 'ok' counts on between refreshes; 'stale' stands still */
  coverage: Extract<IEarnCoverageStatus, 'ok' | 'stale'>;
};

/**
 * The row a figure is looked up for: a My portfolio row by the
 * portfolio/positions groupId the server's figure covers; a row without one
 * (lending rows until B13, vault and reserve pages) by its position key.
 */
export type IEarnPositionEarningsQuery = {
  networkId: string;
  groupId?: string;
  provider?: string;
  /** the vault; Aave and Kamino: the market's address; Morpho: the market id */
  vault?: string;
  reserveAddress?: string;
  symbol?: string;
  category?: IEarnEarningsCategory;
};

export type IUsePortfolioEarningsResult = {
  /** undefined is state A: switch off, loading, failed or malformed */
  response?: IEarnEarningsResponse;
  /** only when the server counts every position (account.complete) */
  account?: IEarnAccountTotalEarned;
  /** "Excluding {protocols}": empty when the account holds none */
  excludedProtocols: string[];
  /** a row's own figure; undefined keeps its 24h estimate */
  getPosition: (
    query: IEarnPositionEarningsQuery,
  ) => IEarnPositionTotalEarned | undefined;
  isLoading?: boolean;
  /** pull-to-refresh: asks again, at most once a minute per scope */
  refresh: () => Promise<void>;
};

/** State C: the account's figures, only when the server counts every position */
export function getEarnAccountTotalEarned(
  response: IEarnEarningsResponse | undefined,
  currency: string,
): IEarnAccountTotalEarned | undefined {
  const account = response?.account;
  if (!response || account?.complete !== true) {
    return undefined;
  }
  return {
    data: buildEarnTotalEarnedAccountData(account, currency),
    value: account.periods.all.total.fiatValue,
    ratePerDay: account.ratePerDay.fiatValue,
    asOf: response.asOf,
  };
}

function isSameText(a: string | undefined, b: string | undefined) {
  return (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
}

function isQueriedPosition(
  position: IEarnPositionEarnings,
  query: IEarnPositionEarningsQuery,
) {
  const { networkId } = query;
  if (position.networkId !== networkId) {
    return false;
  }
  if (query.groupId) {
    return Boolean(position.groupIds?.includes(query.groupId));
  }
  const address = (value?: string) =>
    normalizeTaskAccountAddress(networkId, value) ?? '';
  return (
    Boolean(query.provider) &&
    isSameText(position.provider, query.provider) &&
    address(position.vault) === address(query.vault) &&
    address(position.reserveAddress) === address(query.reserveAddress) &&
    (!query.symbol || isSameText(position.symbol, query.symbol)) &&
    (!query.category || position.category === query.category)
  );
}

/**
 * State B for one row: the server's figure for it, while its provider's
 * coverage on its network is 'ok' or 'stale'. Any other coverage, or no
 * figure, keeps the row's 24h estimate.
 */
export function getEarnPositionTotalEarned(
  response: IEarnEarningsResponse | undefined,
  query: IEarnPositionEarningsQuery,
): IEarnPositionTotalEarned | undefined {
  const earnings = response?.positions?.find((position) =>
    isQueriedPosition(position, query),
  );
  if (!response || !earnings) {
    return undefined;
  }
  const coverage = response.coverage.find(
    (entry) =>
      entry.networkId === earnings.networkId &&
      isSameText(entry.provider, earnings.provider),
  )?.status;
  if (coverage !== 'ok' && coverage !== 'stale') {
    return undefined;
  }
  return {
    earnings,
    data: buildEarnTotalEarnedPositionData(earnings),
    value: earnings.periods.all.total.amount,
    syncing: earnings.status === 'syncing',
    coverage,
  };
}

type IScopedEarnings = { scope: string; response?: IEarnEarningsResponse };

/**
 * Total earned (PORT-01) for one call site: the account's (home, My
 * portfolio), or with `positions` a vault or reserve page's. The background
 * decides whether to ask at all (EARN_CLIENT_FEATURES) and when (at most
 * once a minute per scope); this asks on focus, after the user's own order
 * settles (with refresh), and again while history is being backfilled.
 */
export function usePortfolioEarnings({
  accountId,
  networkId,
  indexedAccountId,
  accountScope,
  networkIds,
  positions,
  enabled = true,
}: {
  accountId?: string;
  networkId?: string;
  indexedAccountId?: string;
  /**
   * The account's addresses (earnPortfolioAccountScope): an external wallet
   * keeps its id when it moves to another address
   */
  accountScope?: string;
  /** My portfolio's network filter; omitted: every network */
  networkIds?: string[];
  /** a vault or reserve page's own positions; omitted: the account's */
  positions?: IEarnPositionKey[];
  enabled?: boolean;
}): IUsePortfolioEarningsResult {
  const [{ currencyInfo }] = useSettingsPersistAtom();
  // Callers may pass new arrays on every render: the scope is their content
  const scope = stringUtils.stableStringify({
    accountId,
    networkId,
    indexedAccountId,
    accountScope,
    networkIds: networkIds?.length ? networkIds : undefined,
    positions: positions?.length ? positions : undefined,
    currency: currencyInfo.id,
    enabled,
  });
  const latestRef = useRef({
    scope,
    accountId,
    networkId,
    indexedAccountId,
    accountScope,
    networkIds,
    positions,
    enabled,
  });
  latestRef.current = {
    scope,
    accountId,
    networkId,
    indexedAccountId,
    accountScope,
    networkIds,
    positions,
    enabled,
  };

  const request = useCallback(
    async (refresh: boolean): Promise<IScopedEarnings> => {
      const latest = latestRef.current;
      if (!latest.enabled || !latest.accountId || !latest.networkId) {
        return { scope: latest.scope };
      }
      const response =
        await backgroundApiProxy.serviceStaking.getPortfolioEarnings({
          accountId: latest.accountId,
          networkId: latest.networkId,
          indexedAccountId: latest.indexedAccountId,
          accountScope: latest.accountScope,
          networkIds: latest.networkIds,
          positions: latest.positions,
          refresh,
        });
      return { scope: latest.scope, response };
    },
    [],
  );

  const { result, isLoading, run, setResult } = usePromiseResult(
    () => request(false),
    // The request reads its parameters from latestRef: `scope` is their
    // content, so it asks again only when that changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [request, scope],
    { revalidateOnFocus: true, watchLoading: true },
  );
  // A previous scope's figures (another account, another currency) are
  // never shown while the new scope's are on their way
  const response = result?.scope === scope ? result.response : undefined;

  const onOrderSettled = useCallback(() => {
    void request(true)
      .then((next) => {
        if (next.response && next.scope === latestRef.current.scope) {
          setResult(next);
        }
      })
      // The figures stay as they are; the next focus asks again
      .catch(() => undefined);
  }, [request, setResult]);
  useEarnServerOrderRefresh({
    accountId: enabled ? accountId : undefined,
    indexedAccountId: enabled ? indexedAccountId : undefined,
    onRefresh: onOrderSettled,
  });

  const retryDelayMs = getEarnEarningsRetryDelayMs(response);
  // Each retry schedules the next: the background may hand back the same
  // response (held, or kept after a failed request), which changes nothing
  // the effect watches
  const [retryCount, setRetryCount] = useState(0);
  useEffect(() => {
    if (retryDelayMs === undefined) {
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      void run().finally(() => {
        if (active) setRetryCount((count) => count + 1);
      });
    }, retryDelayMs);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [response, retryCount, retryDelayMs, run]);

  const account = useMemo(
    () => getEarnAccountTotalEarned(response, currencyInfo.symbol),
    [response, currencyInfo.symbol],
  );
  const excludedProtocols = useMemo(
    () =>
      response ? getEarnTotalEarnedExcludedProtocols(response.coverage) : [],
    [response],
  );
  const getPosition = useCallback(
    (query: IEarnPositionEarningsQuery) =>
      getEarnPositionTotalEarned(response, query),
    [response],
  );
  const refresh = useCallback(() => run(), [run]);

  return {
    response,
    account,
    excludedProtocols,
    getPosition,
    isLoading,
    refresh,
  };
}
