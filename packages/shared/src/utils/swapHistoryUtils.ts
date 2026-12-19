import BigNumber from 'bignumber.js';
import orderBy from 'lodash/orderBy';

import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import { privateSendProvider } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchSwapTxHistoryStatusResponse,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapCrossChainStatus,
  ESwapExtraStatus,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { equalsIgnoreCase } from './stringUtils';
import tokenRebaseUtils from './tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from './tokenUtils';

const PRIVATE_SEND_FAILED_DISPLAY_STATUSES = new Set<ESwapTxHistoryStatus>([
  ESwapTxHistoryStatus.FAILED,
  ESwapTxHistoryStatus.REFUNDED,
  ESwapTxHistoryStatus.EXPIRED,
  ESwapTxHistoryStatus.CANCELED,
]);

const PRIVATE_SEND_SUCCESS_DISPLAY_STATUSES = new Set<ESwapTxHistoryStatus>([
  ESwapTxHistoryStatus.SUCCESS,
]);

const SWAP_HISTORY_TERMINAL_STATUSES = new Set<ESwapTxHistoryStatus>([
  ESwapTxHistoryStatus.SUCCESS,
  ESwapTxHistoryStatus.FAILED,
  ESwapTxHistoryStatus.REFUNDED,
  ESwapTxHistoryStatus.EXPIRED,
  ESwapTxHistoryStatus.CANCELED,
  ESwapTxHistoryStatus.PARTIALLY_FILLED,
]);

const PRIVATE_SEND_FAILED_EXTRA_STATUSES = new Set<ESwapExtraStatus>([
  ESwapExtraStatus.EXPIRED,
  ESwapExtraStatus.REFUNDED,
]);

const PRIVATE_SEND_FAILED_CROSS_CHAIN_STATUSES = new Set<ESwapCrossChainStatus>(
  [
    ESwapCrossChainStatus.EXPIRED,
    ESwapCrossChainStatus.PROVIDER_ERROR,
    ESwapCrossChainStatus.REFUNDED,
    ESwapCrossChainStatus.REFUND_FAILED,
  ],
);

export const SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS = 90 * 60 * 1000;

export function getSwapProviderOrderIdFromContext(
  provider: string,
  ctx: unknown,
) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  let orderId: unknown;
  if (provider === 'SwapChangelly' && 'changellyOrderId' in ctx) {
    orderId = ctx.changellyOrderId;
  } else if (
    (provider === 'SwapRocketX' || provider === privateSendProvider) &&
    'rocketXOrderId' in ctx
  ) {
    orderId = ctx.rocketXOrderId;
  }
  return typeof orderId === 'string' && orderId.trim() ? orderId : undefined;
}

export function getSwapHistoryDisplayFromAmount(
  item: ISwapTxHistory,
  amount = item.baseInfo.fromAmount,
) {
  return tokenRebaseUtils.applyBalanceMultiplier({
    amount,
    balanceMultiplier: isPrivateSendSwapHistoryItem(item)
      ? undefined
      : item.baseInfo.fromToken.balanceMultiplier,
  });
}

export function getSwapHistoryDisplayToAmount(
  item: ISwapTxHistory,
  amount = item.baseInfo.toAmount,
) {
  return tokenRebaseUtils.applyBalanceMultiplier({
    amount,
    balanceMultiplier: isPrivateSendSwapHistoryItem(item)
      ? undefined
      : item.baseInfo.toToken.balanceMultiplier,
  });
}

export function isSwapHistoryTerminalStatus(status?: ESwapTxHistoryStatus) {
  return status ? SWAP_HISTORY_TERMINAL_STATUSES.has(status) : false;
}

export type ISwapOrderLongPendingWarningPayload = {
  orderId: string;
  pendingDuration: number;
  swapTxHash: string;
  createdTime: number;
  swapType: ESwapTabSwitchType;
  provider: string;
  fromNetwork: string;
  toNetwork: string;
  fromTokenSymbol: string;
  fromTokenAddress: string;
  fromTokenAmount: string;
  fromTokenFiatValue: string;
  toTokenSymbol: string;
  toTokenAddress: string;
  toTokenAmount: string;
  slippage: string;
  feeFiatValue: string;
  walletType: string;
  protocol: EProtocolOfExchange;
  status: ESwapTxHistoryStatus;
  sourceChain: string;
  receivedChain: string;
  sourceTokenSymbol: string;
  receivedTokenSymbol: string;
  swapProvider: string;
  swapProviderName: string;
  orderType: EProtocolOfExchange;
  quoteToTokenAmount: string;
  router: string;
  feeType: string;
  duration: number;
};

function getSwapHistoryOrderId(item: ISwapTxHistory): string {
  return item.swapInfo.orderId ?? item.txInfo.orderId ?? '';
}

function getSwapHistorySwapType(item: ISwapTxHistory): ESwapTabSwitchType {
  if (item.protocol === EProtocolOfExchange.LIMIT) {
    return ESwapTabSwitchType.LIMIT;
  }
  if (item.protocol === EProtocolOfExchange.PRIVATE_SEND) {
    return ESwapTabSwitchType.PRIVATE_SEND;
  }
  if (item.protocol === EProtocolOfExchange.STOCK) {
    return ESwapTabSwitchType.STOCK;
  }
  const fromNetworkId =
    item.baseInfo.fromNetwork?.networkId ?? item.baseInfo.fromToken.networkId;
  const toNetworkId =
    item.baseInfo.toNetwork?.networkId ?? item.baseInfo.toToken.networkId;
  if (fromNetworkId && toNetworkId && fromNetworkId !== toNetworkId) {
    return ESwapTabSwitchType.BRIDGE;
  }
  return ESwapTabSwitchType.SWAP;
}

function getTokenFiatValue({
  amount,
  fiatValue,
  price,
}: {
  amount: string;
  fiatValue?: string;
  price?: string;
}) {
  const amountBN = new BigNumber(amount);
  const priceBN = new BigNumber(price ?? '');
  if (amountBN.isFinite() && priceBN.isFinite()) {
    return amountBN.multipliedBy(priceBN).toFixed();
  }
  return fiatValue ?? '';
}

function getSwapHistoryFeeType(item: ISwapTxHistory): string {
  return (
    item.swapInfo.oneKeyFee?.toString() ??
    item.swapInfo.protocolFee?.toString() ??
    ''
  );
}

export function buildSwapOrderLongPendingWarningPayload({
  item,
  now = Date.now(),
}: {
  item?: ISwapTxHistory | null;
  now?: number;
}): ISwapOrderLongPendingWarningPayload | undefined {
  if (
    !item ||
    !shouldShowSwapHistoryLongPendingWarning({
      item,
      now,
    })
  ) {
    return undefined;
  }

  const orderId = getSwapHistoryOrderId(item);
  if (!orderId) {
    return undefined;
  }

  const pendingDuration = Math.floor(
    Math.max(now - item.date.created, 0) / 1000,
  );
  const sourceChain =
    item.baseInfo.fromNetwork?.networkId ?? item.baseInfo.fromToken.networkId;
  const receivedChain =
    item.baseInfo.toNetwork?.networkId ?? item.baseInfo.toToken.networkId;
  const swapProvider = item.swapInfo.provider.provider;
  const swapProviderName = item.swapInfo.provider.providerName;
  const protocol = item.protocol ?? EProtocolOfExchange.SWAP;
  const fromTokenAmount = item.baseInfo.fromAmount;
  const toTokenAmount = item.baseInfo.toAmount;

  return {
    orderId,
    pendingDuration,
    swapTxHash: item.txInfo.txId ?? '',
    createdTime: item.date.created,
    swapType: getSwapHistorySwapType(item),
    provider: swapProvider,
    fromNetwork: sourceChain,
    toNetwork: receivedChain,
    fromTokenSymbol: item.baseInfo.fromToken.symbol,
    fromTokenAddress: item.baseInfo.fromToken.contractAddress,
    fromTokenAmount,
    fromTokenFiatValue: getTokenFiatValue({
      amount: fromTokenAmount,
      fiatValue: item.baseInfo.fromToken.fiatValue,
      price: item.baseInfo.fromToken.price,
    }),
    toTokenSymbol: item.baseInfo.toToken.symbol,
    toTokenAddress: item.baseInfo.toToken.contractAddress,
    toTokenAmount,
    slippage: '',
    feeFiatValue: item.txInfo.gasFeeFiatValue ?? '',
    walletType: '',
    protocol,
    status: item.status,
    sourceChain,
    receivedChain,
    sourceTokenSymbol: item.baseInfo.fromToken.symbol,
    receivedTokenSymbol: item.baseInfo.toToken.symbol,
    swapProvider,
    swapProviderName,
    orderType: protocol,
    quoteToTokenAmount: toTokenAmount,
    router: '',
    feeType: getSwapHistoryFeeType(item),
    duration: pendingDuration,
  };
}

export function isPrivateSendSwapHistoryItem(
  item?: ISwapTxHistory | null,
): boolean {
  return (
    item?.protocol === EProtocolOfExchange.PRIVATE_SEND ||
    item?.swapInfo?.provider?.provider === privateSendProvider
  );
}

export function isSwapMarketHistoryItem(item: ISwapTxHistory) {
  return (
    item.protocol !== EProtocolOfExchange.LIMIT &&
    item.protocol !== EProtocolOfExchange.TWAP &&
    !isPrivateSendSwapHistoryItem(item)
  );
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

export function getSwapIncomingFundsPhase(item: ISwapTxHistory) {
  return SWAP_INCOMING_FUNDS_PHASE_BY_STATUS[item.status];
}

// The Swap history detail screen looks orders up by `swapInfo.orderId`.
export function getSwapHistoryOrderKey(item: ISwapTxHistory) {
  return item.swapInfo.orderId ?? '';
}

type ISwapIncomingHistoryParams = {
  swapHistoryPendingList: (ISwapTxHistory | null | undefined)[];
  token?: { networkId?: string; contractAddress?: string };
  receiverAddress?: string;
};

export function filterSwapIncomingHistory({
  swapHistoryPendingList,
  token,
  receiverAddress,
}: ISwapIncomingHistoryParams): ISwapTxHistory[] {
  if (!token?.networkId || !receiverAddress) {
    return [];
  }
  return swapHistoryPendingList.filter(
    (item): item is ISwapTxHistory =>
      !!item &&
      equalsIgnoreCase(item.txInfo.receiver, receiverAddress) &&
      equalTokenNoCaseSensitive({
        token1: item.baseInfo.toToken,
        token2: token,
      }),
  );
}

export function selectSwapIncomingOrders(params: ISwapIncomingHistoryParams) {
  return orderBy(
    filterSwapIncomingHistory(params).filter(
      (item) =>
        Boolean(getSwapHistoryOrderKey(item)) && isSwapMarketHistoryItem(item),
    ),
    (item) => item.date.created,
    'desc',
  );
}

export type IPrivateSendHistorySource = {
  accountId: string;
  networkId: string;
  txId: string;
};

export function getPrivateSendHistorySourceKey({
  accountId,
  networkId,
  txId,
}: Partial<IPrivateSendHistorySource>) {
  return accountId && networkId && txId
    ? JSON.stringify([accountId, networkId, txId])
    : undefined;
}

export function matchesPrivateSendHistorySource(
  item: ISwapTxHistory | undefined,
  { accountId, networkId, txId }: IPrivateSendHistorySource,
) {
  return (
    !!accountId &&
    !!networkId &&
    !!txId &&
    isPrivateSendSwapHistoryItem(item) &&
    item?.accountInfo?.sender?.accountId === accountId &&
    item.accountInfo.sender.networkId === networkId &&
    item.txInfo.txId === txId
  );
}

export function hasSamePrivateSendHistoryOwner(
  a?: ISwapTxHistory | null,
  b?: ISwapTxHistory | null,
) {
  return (
    !!a?.accountInfo?.sender?.accountId &&
    !!a.accountInfo.sender.networkId &&
    a.accountInfo.sender.accountId === b?.accountInfo?.sender?.accountId &&
    a.accountInfo.sender.networkId === b.accountInfo.sender.networkId
  );
}

// Whether a history item is a stock trade. The token-level `isStock` flag is the
// authoritative signal (preserved end-to-end when the item is recorded);
// `protocol === STOCK` is only a secondary hint because it is backend-echoed and
// can fall back to SWAP. This is the single source of truth used by both the
// Swap/Stock history list split and the history clear logic, so the two never
// diverge (e.g. clearing the Swap tab must not delete hidden stock history).
export function isStockSwapHistoryItem(item: ISwapTxHistory): boolean {
  return Boolean(
    item.protocol === EProtocolOfExchange.STOCK ||
    item.baseInfo?.fromToken?.isStock ||
    item.baseInfo?.toToken?.isStock,
  );
}

export function isSamePrivateSendSwapHistoryItem(
  a?: ISwapTxHistory | null,
  b?: ISwapTxHistory | null,
): boolean {
  if (!isPrivateSendSwapHistoryItem(a) || !isPrivateSendSwapHistoryItem(b)) {
    return false;
  }
  const sameOwner = hasSamePrivateSendHistoryOwner(a, b);
  if (a?.txInfo.txId && b?.txInfo.txId) {
    const aSender = a.accountInfo?.sender;
    const bSender = b.accountInfo?.sender;
    // Older records with no sender account can reconcile their exact funding
    // transaction without becoming eligible for an account-scoped lookup.
    const sameUnboundSource =
      !aSender?.accountId &&
      !bSender?.accountId &&
      !!aSender?.networkId &&
      aSender.networkId === bSender?.networkId;
    return a.txInfo.txId === b.txInfo.txId && (sameOwner || sameUnboundSource);
  }
  if (!sameOwner) return false;

  const aIds = new Set(
    [a?.txInfo.txId, a?.txInfo.orderId, a?.swapInfo.orderId].filter(
      (id): id is string => !!id,
    ),
  );
  return [b?.txInfo.txId, b?.txInfo.orderId, b?.swapInfo.orderId].some(
    (id) => !!id && aIds.has(id),
  );
}

export function isPrivateSendAccountHistoryTx(
  item?: IAccountHistoryTx,
): boolean {
  return item?.decodedTx?.payload?.type === EOnChainHistoryTxType.PrivateSend;
}

export function getPrivateSendHistoryDisplayStatus({
  historyTx,
  swapHistory,
  orderDetailTxStatus,
}: {
  historyTx: IAccountHistoryTx;
  swapHistory?: ISwapTxHistory;
  orderDetailTxStatus?: IFetchSwapTxHistoryStatusResponse;
}) {
  if (!isPrivateSendAccountHistoryTx(historyTx)) {
    return undefined;
  }

  if (
    historyTx.decodedTx.status === EDecodedTxStatus.Failed ||
    historyTx.decodedTx.status === EDecodedTxStatus.Dropped ||
    historyTx.decodedTx.status === EDecodedTxStatus.Removed
  ) {
    return historyTx.decodedTx.status;
  }

  const privateSendSwapHistory = isPrivateSendSwapHistoryItem(swapHistory)
    ? swapHistory
    : undefined;
  let privateSendStatusSource:
    | {
        status: ESwapTxHistoryStatus;
        extraStatus?: ESwapExtraStatus;
        crossChainStatus?: ESwapCrossChainStatus;
      }
    | undefined;
  if (orderDetailTxStatus) {
    privateSendStatusSource = {
      status: orderDetailTxStatus.state,
      extraStatus: orderDetailTxStatus.extraStatus,
      crossChainStatus: orderDetailTxStatus.crossChainStatus,
    };
  } else if (privateSendSwapHistory) {
    privateSendStatusSource = {
      status: privateSendSwapHistory.status,
      extraStatus: privateSendSwapHistory.extraStatus,
      crossChainStatus: privateSendSwapHistory.crossChainStatus,
    };
  }

  if (!privateSendStatusSource) {
    return EDecodedTxStatus.Pending;
  }

  if (
    PRIVATE_SEND_SUCCESS_DISPLAY_STATUSES.has(privateSendStatusSource.status)
  ) {
    return EDecodedTxStatus.Confirmed;
  }

  if (
    PRIVATE_SEND_FAILED_DISPLAY_STATUSES.has(privateSendStatusSource.status) ||
    (privateSendStatusSource.extraStatus &&
      PRIVATE_SEND_FAILED_EXTRA_STATUSES.has(
        privateSendStatusSource.extraStatus,
      )) ||
    (privateSendStatusSource.crossChainStatus &&
      PRIVATE_SEND_FAILED_CROSS_CHAIN_STATUSES.has(
        privateSendStatusSource.crossChainStatus,
      ))
  ) {
    return EDecodedTxStatus.Failed;
  }

  return EDecodedTxStatus.Pending;
}

export function isSwapHistoryProtocolExcluded({
  item,
  excludeProtocols,
}: {
  item: ISwapTxHistory;
  excludeProtocols?: EProtocolOfExchange[];
}) {
  if (!excludeProtocols?.length) {
    return false;
  }
  if (
    excludeProtocols.includes(EProtocolOfExchange.PRIVATE_SEND) &&
    isPrivateSendSwapHistoryItem(item)
  ) {
    return true;
  }
  return Boolean(item.protocol && excludeProtocols.includes(item.protocol));
}

export type ISwapHistoryClearOptions = {
  excludeProtocols?: EProtocolOfExchange[];
  excludeStock?: boolean;
  onlyStock?: boolean;
};

export function shouldDeleteSwapHistoryItem(
  item: ISwapTxHistory,
  statuses?: ESwapTxHistoryStatus[],
  options?: ISwapHistoryClearOptions,
): boolean {
  if (
    isSwapHistoryProtocolExcluded({
      item,
      excludeProtocols: options?.excludeProtocols,
    })
  ) {
    return false;
  }
  if (options?.excludeStock && isStockSwapHistoryItem(item)) {
    return false;
  }
  if (options?.onlyStock && !isStockSwapHistoryItem(item)) {
    return false;
  }
  return statuses ? statuses.includes(item.status) : true;
}

export function getSwapHistoryLongPendingWarningDelayMs({
  item,
  now = Date.now(),
}: {
  item?: ISwapTxHistory | null;
  now?: number;
}): number | undefined {
  if (
    !item ||
    item.status !== ESwapTxHistoryStatus.PENDING ||
    isPrivateSendSwapHistoryItem(item)
  ) {
    return undefined;
  }

  const created = item.date.created;
  if (!Number.isFinite(created) || created <= 0 || !Number.isFinite(now)) {
    return undefined;
  }

  return Math.max(
    created + SWAP_HISTORY_LONG_PENDING_WARNING_THRESHOLD_MS - now,
    0,
  );
}

export function shouldShowSwapHistoryLongPendingWarning({
  item,
  now = Date.now(),
}: {
  item?: ISwapTxHistory | null;
  now?: number;
}): boolean {
  return getSwapHistoryLongPendingWarningDelayMs({ item, now }) === 0;
}
