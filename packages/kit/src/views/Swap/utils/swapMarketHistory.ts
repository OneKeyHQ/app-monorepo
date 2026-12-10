import orderBy from 'lodash/orderBy';

import { filterSwapHistoryPendingList } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  isPrivateSendSwapHistoryItem,
  isStockSwapHistoryItem,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import { maxRecentTokenPairs } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchLimitOrderRes,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapLimitOrderStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

export type ISwapRecentTokenPair = {
  fromToken: ISwapToken;
  toToken: ISwapToken;
};

// Protocols a Swap/Bridge-side "Clear history" must never touch: limit orders
// and PrivateSend-like channels own their own surfaces. Single source of truth
// for both the history modal and the shared clear control.
export const SWAP_CLEAN_EXCLUDE_PROTOCOLS = [
  EProtocolOfExchange.LIMIT,
  EProtocolOfExchange.TWAP,
  EProtocolOfExchange.PRIVATE_SEND,
];

// What the history list groups under "Pending" — both in-flight and canceling
// orders. Single source of truth so the list, the clear guards, and the clear
// status array agree (clearing "pending" must cover what the list shows there).
export const SWAP_HISTORY_PENDING_STATUSES = [
  ESwapTxHistoryStatus.PENDING,
  ESwapTxHistoryStatus.CANCELING,
];

export const SWAP_LIMIT_OPEN_STATUSES = [
  ESwapLimitOrderStatus.OPEN,
  ESwapLimitOrderStatus.PRESIGNATURE_PENDING,
];

export function isSwapLimitHistoryTypeSupported({
  isNative,
}: {
  isNative?: boolean;
}) {
  return isNative !== true;
}

export function isSwapLimitOpenOrder(item: IFetchLimitOrderRes) {
  return SWAP_LIMIT_OPEN_STATUSES.includes(item.status);
}

export function getSwapLimitOpenOrderCount(items: IFetchLimitOrderRes[]) {
  return items.filter(isSwapLimitOpenOrder).length;
}

export function isSwapMarketHistoryItem(item: ISwapTxHistory) {
  return (
    item.protocol !== EProtocolOfExchange.LIMIT &&
    item.protocol !== EProtocolOfExchange.TWAP &&
    !isPrivateSendSwapHistoryItem(item)
  );
}

// Re-exported from shared so the history clear logic (kit-bg) reuses the exact
// same stock detection as the list display.
export { isStockSwapHistoryItem };

// Maps a swap-history type to its modal title translation id. Shared by the
// history modal header and its lazy-load fallback so the two never drift.
export function getSwapHistoryListTitleId(
  type?: EProtocolOfExchange,
): ETranslations {
  if (type === EProtocolOfExchange.STOCK) {
    return ETranslations.perps_token_selector_stocks;
  }
  if (type === EProtocolOfExchange.LIMIT) {
    return ETranslations.swap_page_limit_dialog_title;
  }
  if (type === EProtocolOfExchange.TWAP) {
    return ETranslations.swap_twap__title;
  }
  return ETranslations.swap_history_title;
}

function matchSwapMarketHistoryProtocol({
  item,
  protocol,
}: {
  item: ISwapTxHistory;
  protocol?: EProtocolOfExchange;
}) {
  if (
    protocol === EProtocolOfExchange.LIMIT ||
    protocol === EProtocolOfExchange.TWAP
  ) {
    return false;
  }
  if (!isSwapMarketHistoryItem(item)) {
    return false;
  }
  if (protocol === EProtocolOfExchange.STOCK) {
    return isStockSwapHistoryItem(item);
  }
  return true;
}

export function filterSwapMarketHistoryItems({
  items,
  protocol,
}: {
  items: ISwapTxHistory[];
  protocol?: EProtocolOfExchange;
}) {
  return items.filter((item) =>
    matchSwapMarketHistoryProtocol({ item, protocol }),
  );
}

export function getSwapMarketPendingHistoryList(
  swapHistoryPendingList: (ISwapTxHistory | null | undefined)[],
  protocol?: EProtocolOfExchange,
) {
  return filterSwapHistoryPendingList(swapHistoryPendingList).filter(
    (item) =>
      matchSwapMarketHistoryProtocol({ item, protocol }) &&
      (item.status === ESwapTxHistoryStatus.PENDING ||
        item.status === ESwapTxHistoryStatus.CANCELING),
  );
}

export function getSwapMarketPendingHistoryCount(
  swapHistoryPendingList: (ISwapTxHistory | null | undefined)[],
  protocol?: EProtocolOfExchange,
) {
  return getSwapMarketPendingHistoryList(swapHistoryPendingList, protocol)
    .length;
}

export function getSwapMarketPendingHistoryKey(
  swapHistoryPendingList: (ISwapTxHistory | null | undefined)[],
  protocol?: EProtocolOfExchange,
) {
  return getSwapMarketPendingHistoryList(swapHistoryPendingList, protocol)
    .map((item) => {
      const id = item.txInfo.useOrderId
        ? (item.txInfo.orderId ?? '')
        : (item.txInfo.txId ?? '');
      return `${id}:${item.status}`;
    })
    .join('|');
}

function getRecentTokenPairKey({ fromToken, toToken }: ISwapRecentTokenPair) {
  const buildTokenKey = (token: ISwapToken) =>
    `${token.networkId}:${token.contractAddress ?? ''}:${
      token.isNative ? 'native' : 'token'
    }`;
  return `${buildTokenKey(fromToken)}->${buildTokenKey(toToken)}`;
}

function buildSwapRecentTokenBaseInfo(token: ISwapToken): ISwapToken {
  return {
    networkId: token.networkId,
    contractAddress: token.contractAddress,
    symbol: token.symbol,
    decimals: token.decimals,
    name: token.name,
    logoURI: token.logoURI,
    networkLogoURI: token.networkLogoURI,
    isNative: token.isNative,
    isStock: token.isStock,
  };
}

export function buildSwapRecentTokenPairsFromHistory({
  items,
  protocol,
  maxCount = maxRecentTokenPairs,
}: {
  items: ISwapTxHistory[];
  protocol?: EProtocolOfExchange;
  maxCount?: number;
}): ISwapRecentTokenPair[] {
  const recentTokenPairs: ISwapRecentTokenPair[] = [];
  const seenKeys = new Set<string>();
  const histories = orderBy(
    filterSwapMarketHistoryItems({ items, protocol }),
    (item) => item.date.created,
    'desc',
  );

  for (const item of histories) {
    const pair = {
      fromToken: buildSwapRecentTokenBaseInfo(item.baseInfo.fromToken),
      toToken: buildSwapRecentTokenBaseInfo(item.baseInfo.toToken),
    };
    const pairKey = getRecentTokenPairKey(pair);
    if (!seenKeys.has(pairKey)) {
      seenKeys.add(pairKey);
      recentTokenPairs.push(pair);
      if (recentTokenPairs.length >= maxCount) {
        break;
      }
    }
  }

  return recentTokenPairs;
}
