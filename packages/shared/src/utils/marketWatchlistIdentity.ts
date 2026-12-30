import {
  IMPL_BTC,
  IMPL_EVM,
  IMPL_SOL,
  IMPL_SUI,
  IMPL_TRON,
} from '../engine/engineConsts';

import networkUtils from './networkUtils';
import { isSuiNativeCoinType } from './tokenAddressUtils';
import { normalizeTokenContractAddress } from './tokenUtils';

import type { IMarketWatchListItemV2 } from '../../types/market';

const NATIVE_KEYWORD_IMPLS = new Set([
  IMPL_BTC,
  IMPL_EVM,
  IMPL_SOL,
  IMPL_SUI,
  IMPL_TRON,
]);

export function isLegacyNativeFavorite(
  item: Pick<
    IMarketWatchListItemV2,
    'chainId' | 'contractAddress' | 'isNative'
  >,
) {
  if (item.isNative !== undefined) return item.isNative;
  const address = item.contractAddress;
  if (!address) return true;
  const impl = networkUtils.getNetworkImpl({ networkId: item.chainId });
  // Account-name chains can have a real contract named "native".
  if (address === 'native') {
    return NATIVE_KEYWORD_IMPLS.has(impl);
  }
  return (
    (impl === IMPL_EVM && /^0x(?:native|0{40}|e{40})$/i.test(address)) ||
    (impl === IMPL_SUI && isSuiNativeCoinType(address))
  );
}

export function getLegacyNativeAliasAddresses(networkId: string): string[] {
  const impl = networkUtils.getNetworkImpl({ networkId });
  const addresses = [''];
  if (NATIVE_KEYWORD_IMPLS.has(impl)) {
    addresses.push('native');
  }
  if (impl === IMPL_EVM) {
    addresses.push(
      '0xnative',
      '0x0000000000000000000000000000000000000000',
      '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    );
  } else if (impl === IMPL_SUI) {
    addresses.push(
      '0x2::sui::SUI',
      '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
    );
  }
  return addresses;
}

export function getMarketWatchlistKey(item: IMarketWatchListItemV2): string {
  if (item.assetId) return `asset:${item.assetId}`;
  if (item.stockId) return `stock:${item.stockId}`;
  if (item.perpsCoin) return `perps:${item.perpsCoin}`;
  return `${item.chainId}:${
    normalizeTokenContractAddress({
      networkId: item.chainId,
      contractAddress: item.contractAddress,
    }) || ''
  }`;
}

export function getMarketWatchlistListKey(
  items: readonly IMarketWatchListItemV2[] | undefined,
): string {
  return items?.map(getMarketWatchlistKey).join('\n') ?? '';
}

export function findLegacyMarketWatchlistItem(
  items: IMarketWatchListItemV2[],
  identity: { networkId: string; tokenAddress: string; isNative: boolean },
) {
  const candidates = items.filter(
    (item) =>
      !item.assetId &&
      !item.stockId &&
      !item.perpsCoin &&
      item.chainId === identity.networkId,
  );
  const key = getMarketWatchlistKey({
    chainId: identity.networkId,
    contractAddress: identity.tokenAddress,
  });
  // List APIs can use a different native address alias than the persisted favorite.
  return (
    candidates.find((item) => getMarketWatchlistKey(item) === key) ??
    (identity.isNative ? candidates.find(isLegacyNativeFavorite) : undefined)
  );
}

export function isValidMarketWatchlistItem(
  item: IMarketWatchListItemV2,
): boolean {
  const identities = [item.assetId, item.stockId, item.perpsCoin].filter(
    (id) => id !== undefined,
  );
  if (identities.length) {
    return identities.length === 1 && Boolean(identities[0]?.trim());
  }
  return Boolean(item.chainId?.trim());
}

export function isConfirmedMissingListingError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as {
    httpStatusCode?: unknown;
    status?: unknown;
    response?: { status?: unknown };
  };
  return (
    candidate.httpStatusCode === 404 ||
    candidate.status === 404 ||
    candidate.response?.status === 404
  );
}
