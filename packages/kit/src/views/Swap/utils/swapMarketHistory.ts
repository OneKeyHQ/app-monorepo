import BigNumber from 'bignumber.js';
import orderBy from 'lodash/orderBy';

import { filterSwapHistoryPendingList } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getSwapHistoryDisplayToAmount,
  isPrivateSendSwapHistoryItem,
  isStockSwapHistoryItem,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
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

export function isLimitOrderHistoryItem(
  item: ISwapTxHistory | IFetchLimitOrderRes,
): item is IFetchLimitOrderRes {
  return 'createdAt' in item;
}

// Finished limit orders among the trades, newest first.
export function mixSwapHistoryWithLimitOrders(
  items: ISwapTxHistory[],
  limitOrders: IFetchLimitOrderRes[],
) {
  return orderBy(
    [...items, ...limitOrders.filter((order) => !isSwapLimitOpenOrder(order))],
    (item) =>
      isLimitOrderHistoryItem(item) ? item.createdAt : item.date.created,
    'desc',
  );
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

// Funds heading to an account: Swap/Bridge orders whose received token and
// recipient match a balance shown elsewhere (e.g. the Stock pay token after a
// top-up). Canceling/canceled orders are left out: the user stopped them.
export type ISwapIncomingFundsPhase = 'pending' | 'arrived' | 'failed';

const SWAP_INCOMING_FUNDS_PHASE_BY_STATUS: Partial<
  Record<ESwapTxHistoryStatus, ISwapIncomingFundsPhase>
> = {
  [ESwapTxHistoryStatus.PENDING]: 'pending',
  [ESwapTxHistoryStatus.DEPOSIT_SUCCESS]: 'pending',
  [ESwapTxHistoryStatus.SUCCESS]: 'arrived',
  [ESwapTxHistoryStatus.PARTIALLY_FILLED]: 'arrived',
  [ESwapTxHistoryStatus.FAILED]: 'failed',
  [ESwapTxHistoryStatus.REFUNDED]: 'failed',
  [ESwapTxHistoryStatus.EXPIRED]: 'failed',
};

export type ISwapIncomingFunds = {
  phase: ISwapIncomingFundsPhase;
  // Newest first.
  orders: ISwapTxHistory[];
  totalAmount: string;
  // Every watched arrival not yet dismissed, shown or behind a pending or
  // failed order, so each leaves on its own clock instead of piling up.
  arrivedKeys: string[];
};

function getSwapIncomingFundsPhase(item: ISwapTxHistory) {
  return SWAP_INCOMING_FUNDS_PHASE_BY_STATUS[item.status];
}

// The Swap history detail screen looks orders up by `swapInfo.orderId`.
export function getSwapHistoryOrderKey(item: ISwapTxHistory) {
  return item.swapInfo.orderId ?? '';
}

export function selectSwapIncomingOrders({
  swapHistoryPendingList,
  token,
  receiverAddress,
}: {
  swapHistoryPendingList: (ISwapTxHistory | null | undefined)[];
  token?: { networkId?: string; contractAddress?: string };
  receiverAddress?: string;
}): ISwapTxHistory[] {
  if (!token?.networkId || !receiverAddress) {
    return [];
  }
  return orderBy(
    filterSwapHistoryPendingList(swapHistoryPendingList).filter(
      (item) =>
        Boolean(getSwapHistoryOrderKey(item)) &&
        isSwapMarketHistoryItem(item) &&
        equalsIgnoreCase(item.txInfo.receiver, receiverAddress) &&
        equalTokenNoCaseSensitive({
          token1: item.baseInfo.toToken,
          token2: token,
        }),
    ),
    (item) => item.date.created,
    'desc',
  );
}

// Pending wins over a failure, a failure over an arrival. Settled orders only
// count when this surface watched them while pending (`watchedKeys`), so the
// session's old history does not resurface; `dismissedKeys` hides the ones the
// user has already seen.
export function resolveSwapIncomingFunds({
  orders,
  watchedKeys,
  dismissedKeys,
}: {
  orders: ISwapTxHistory[];
  watchedKeys: ReadonlySet<string>;
  dismissedKeys: ReadonlySet<string>;
}): ISwapIncomingFunds | undefined {
  const byPhase: Record<ISwapIncomingFundsPhase, ISwapTxHistory[]> = {
    pending: [],
    failed: [],
    arrived: [],
  };
  for (const item of orders) {
    const phase = getSwapIncomingFundsPhase(item);
    const key = getSwapHistoryOrderKey(item);
    if (
      phase &&
      (phase === 'pending' || (watchedKeys.has(key) && !dismissedKeys.has(key)))
    ) {
      byPhase[phase].push(item);
    }
  }
  const phase = (['pending', 'failed', 'arrived'] as const).find(
    (p) => byPhase[p].length > 0,
  );
  if (!phase) {
    return undefined;
  }
  const phaseOrders = byPhase[phase];
  return {
    phase,
    orders: phaseOrders,
    totalAmount: phaseOrders
      .reduce((sum, item) => {
        const amount = new BigNumber(getSwapHistoryDisplayToAmount(item));
        return amount.isFinite() ? sum.plus(amount) : sum;
      }, new BigNumber(0))
      .toFixed(),
    arrivedKeys: byPhase.arrived.map(getSwapHistoryOrderKey),
  };
}
