import {
  SWAP_PRO_POSITIONS_CACHE_MAX_BYTES,
  SWAP_PRO_POSITIONS_CACHE_MAX_OWNERS,
  SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER,
  SWAP_PRO_POSITIONS_CACHE_MAX_TOTAL_TOKENS,
  SWAP_PRO_POSITIONS_CACHE_VERSION,
  pruneSwapProPositionsCacheValue,
} from '@onekeyhq/shared/src/utils/coldStartCacheSnapshotUtils';
import type {
  ESwapTabSwitchType,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { compareTradePositionFiatValues } from './tradePositionUtils';

export const SWAP_PRO_POSITIONS_RUNTIME_TTL_MS = 30_000;
export {
  SWAP_PRO_POSITIONS_CACHE_MAX_BYTES,
  SWAP_PRO_POSITIONS_CACHE_MAX_OWNERS,
  SWAP_PRO_POSITIONS_CACHE_MAX_TOKENS_PER_OWNER,
  SWAP_PRO_POSITIONS_CACHE_MAX_TOTAL_TOKENS,
  SWAP_PRO_POSITIONS_CACHE_VERSION,
};

export type ISwapProPositionsCacheEntry = {
  ownerKey: string;
  networkIdsKey: string;
  currencyId: string;
  tokens: ISwapToken[];
  updatedAt: number;
};

export type ISwapProPositionsCache = {
  version: typeof SWAP_PRO_POSITIONS_CACHE_VERSION;
  byOwner: Record<string, ISwapProPositionsCacheEntry>;
};

export type ISwapProPositionsRuntimeEntry = {
  status: 'loading' | 'refreshing' | 'success' | 'error';
  tokens: ISwapToken[];
  resolvedNetworkIds?: string[];
  // Only settled network requests have IDs. Account discovery can fail earlier.
  failedNetworkIds?: string[];
  // Identifies an explicit retry even when cached rows make this a background refresh.
  retryMode?: ESwapTabSwitchType;
  accountScope?: string;
  networkAccounts?: Record<string, { accountId: string; apiAddress: string }>;
  // Leaving a non-default override changes the effective account set.
  overriddenNetworkId?: string;
  updatedAt: number;
};

export function isSwapProPositionsAccountMatch({
  entry,
  accountScope,
  networkAccount,
  accountPending,
}: {
  entry?: ISwapProPositionsRuntimeEntry;
  accountScope?: string;
  networkAccount?: { networkId: string; accountId: string; apiAddress: string };
  accountPending?: boolean;
}) {
  if (!entry || entry.accountScope !== accountScope) return false;
  if (accountPending) return true;
  if (
    entry.overriddenNetworkId &&
    entry.overriddenNetworkId !== networkAccount?.networkId
  )
    return false;
  if (!networkAccount) return true;
  const previousAccount = entry.networkAccounts?.[networkAccount.networkId];
  return (
    previousAccount?.accountId === networkAccount.accountId &&
    previousAccount.apiAddress === networkAccount.apiAddress
  );
}

export type ISwapProPositionsRuntimeData = Record<
  string,
  ISwapProPositionsRuntimeEntry
>;

export const EMPTY_SWAP_PRO_POSITIONS_CACHE: ISwapProPositionsCache = {
  version: SWAP_PRO_POSITIONS_CACHE_VERSION,
  byOwner: {},
};

export function getValidSwapProPositionsCache(
  cache: unknown,
): ISwapProPositionsCache {
  if (
    typeof cache !== 'object' ||
    cache === null ||
    Array.isArray(cache) ||
    (cache as Partial<ISwapProPositionsCache>).version !==
      SWAP_PRO_POSITIONS_CACHE_VERSION ||
    typeof (cache as Partial<ISwapProPositionsCache>).byOwner !== 'object' ||
    (cache as Partial<ISwapProPositionsCache>).byOwner === null ||
    Array.isArray((cache as Partial<ISwapProPositionsCache>).byOwner)
  ) {
    return EMPTY_SWAP_PRO_POSITIONS_CACHE;
  }
  return cache as ISwapProPositionsCache;
}

function buildSwapProPositionsCacheToken(token: ISwapToken): ISwapToken {
  return {
    networkId: token.networkId,
    contractAddress: token.contractAddress,
    symbol: token.symbol,
    decimals: token.decimals,
    isNative: token.isNative,
    name: token.name,
    logoURI: token.logoURI,
    networkLogoURI: token.networkLogoURI,
    balanceParsed: token.balanceParsed,
    fiatValue: token.fiatValue,
    price: token.price,
  };
}

export function upsertSwapProPositionsCacheEntry({
  cache,
  entry,
}: {
  cache: unknown;
  entry: ISwapProPositionsCacheEntry;
}): ISwapProPositionsCache {
  const tokens = entry.tokens
    .toSorted((left, right) =>
      compareTradePositionFiatValues(left.fiatValue, right.fiatValue),
    )
    .map(buildSwapProPositionsCacheToken);
  const previousByOwner = getValidSwapProPositionsCache(cache).byOwner;

  return pruneSwapProPositionsCacheValue<ISwapProPositionsCache>({
    value: {
      version: SWAP_PRO_POSITIONS_CACHE_VERSION,
      byOwner: {
        ...previousByOwner,
        [entry.ownerKey]: {
          ...entry,
          tokens,
        },
      },
    },
  });
}

export function upsertSwapProPositionsRuntimeEntry({
  entries,
  entry,
  ownerKey,
}: {
  entries: ISwapProPositionsRuntimeData;
  entry: ISwapProPositionsRuntimeEntry;
  ownerKey: string;
}): ISwapProPositionsRuntimeData {
  const nextEntries = {
    ...entries,
    [ownerKey]: entry,
  };
  const sortedOwnerKeys = Object.keys(nextEntries).toSorted(
    (left, right) => nextEntries[right].updatedAt - nextEntries[left].updatedAt,
  );
  return Object.fromEntries(
    sortedOwnerKeys
      .slice(0, SWAP_PRO_POSITIONS_CACHE_MAX_OWNERS)
      .map((key) => [key, nextEntries[key]]),
  );
}
