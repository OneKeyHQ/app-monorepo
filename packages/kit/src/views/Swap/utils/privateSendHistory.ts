import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes/swap';
import { getPrivateSendHistoryDisplaySends } from '@onekeyhq/shared/src/utils/historyUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IPrivateSendHistorySource } from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import {
  getSwapProviderOrderIdFromContext,
  hasSamePrivateSendHistoryOwner,
  isPrivateSendSwapHistoryItem,
  isSamePrivateSendSwapHistoryItem,
  matchesPrivateSendHistorySource,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxType } from '@onekeyhq/shared/types/history';
import {
  privateSendFallbackOrderIdPrefix,
  privateSendHelpCenterUrl,
  privateSendProvider,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapNetwork,
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchTokenDetailItem,
  IToken,
} from '@onekeyhq/shared/types/token';
import type { IDecodedTxTransferInfo } from '@onekeyhq/shared/types/tx';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

type IPrivateSendHistoryNavigation = {
  pushModal: (
    route: EModalRoutes.SwapModal,
    params: {
      screen: EModalSwapRoutes.SwapHistoryDetail;
      params: IModalSwapParamList[EModalSwapRoutes.SwapHistoryDetail];
    },
  ) => void;
};

type IPrivateSendHistoryNetwork = {
  id?: string;
  networkId?: string;
  name?: string;
  symbol?: string;
  logoURI?: string;
};

type IPrivateSendTxStateCtx = {
  rocketXOrderId?: unknown;
  payinAddress?: unknown;
  privateSendDisplayTransfers?: unknown;
};

type IPrivateSendKnownToken = {
  address?: string;
  contractAddress?: string;
  isNative?: boolean;
};

type IPrivateSendCreateTokenAccountFee = {
  amount?: string;
  symbol?: string;
};

export function isPrivateSendHistoryTx(historyTx: IAccountHistoryTx) {
  return (
    historyTx.decodedTx.payload?.type === EOnChainHistoryTxType.PrivateSend
  );
}

function getPrivateSendHistoryPayload(historyTx: IAccountHistoryTx) {
  return historyTx.decodedTx.payload?.privateSend;
}

function getPrivateSendFallbackOrderId(historyTx: IAccountHistoryTx) {
  return `${privateSendFallbackOrderIdPrefix}${
    historyTx.decodedTx.txid || historyTx.id
  }`;
}

function ensurePrivateSendHistoryOrderId(item: ISwapTxHistory) {
  const orderId =
    item.swapInfo.orderId ??
    item.txInfo.orderId ??
    item.txInfo.txId ??
    `${item.date.created}`;
  return {
    ...item,
    swapInfo: {
      ...item.swapInfo,
      orderId,
    },
  };
}

function getPrivateSendPayinAddressFromCtx(ctx: unknown) {
  const payinAddress = (ctx as IPrivateSendTxStateCtx | undefined)
    ?.payinAddress;
  return typeof payinAddress === 'string' && payinAddress
    ? payinAddress
    : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPrivateSendDisplayTransfer(
  value: unknown,
): value is IDecodedTxTransferInfo {
  return (
    isRecord(value) &&
    typeof value.amount === 'string' &&
    typeof value.symbol === 'string'
  );
}

function getPrivateSendDisplayTransfersFromCtx(ctx: unknown) {
  const transfers = (ctx as IPrivateSendTxStateCtx | undefined)
    ?.privateSendDisplayTransfers;
  return Array.isArray(transfers)
    ? transfers.filter(isPrivateSendDisplayTransfer)
    : [];
}

function normalizePrivateSendTransferAmount(amount?: string) {
  const amountBN = new BigNumber(amount ?? '');
  return amountBN.isNaN() || !amountBN.isFinite()
    ? (amount ?? '')
    : amountBN.toFixed();
}

function getPrivateSendDisplayTransferIdentity(
  transfer: IDecodedTxTransferInfo,
) {
  return {
    amount: normalizePrivateSendTransferAmount(transfer.amount),
    tokenIdOnNetwork: normalizePrivateSendTokenAddress(
      transfer.tokenIdOnNetwork,
    ),
    symbol: transfer.symbol,
    icon: transfer.icon,
    isNative: transfer.isNative === true,
    price: getPositivePriceValue(transfer.price),
  };
}

function areSamePrivateSendDisplayTransferContents({
  currentIdentity,
  replayIdentity,
}: {
  currentIdentity: ReturnType<typeof getPrivateSendDisplayTransferIdentity>;
  replayIdentity: ReturnType<typeof getPrivateSendDisplayTransferIdentity>;
}) {
  return (
    replayIdentity.amount === currentIdentity.amount &&
    replayIdentity.tokenIdOnNetwork === currentIdentity.tokenIdOnNetwork &&
    replayIdentity.symbol === currentIdentity.symbol &&
    replayIdentity.icon === currentIdentity.icon &&
    replayIdentity.isNative === currentIdentity.isNative
  );
}

function areSamePrivateSendDisplayTransfers({
  currentTransfers,
  replayTransfers,
}: {
  currentTransfers: IDecodedTxTransferInfo[];
  replayTransfers: IDecodedTxTransferInfo[];
}) {
  if (currentTransfers.length !== replayTransfers.length) {
    return false;
  }
  return replayTransfers.every((transfer, index) => {
    const replayIdentity = getPrivateSendDisplayTransferIdentity(transfer);
    const currentIdentity = getPrivateSendDisplayTransferIdentity(
      currentTransfers[index],
    );
    return (
      areSamePrivateSendDisplayTransferContents({
        currentIdentity,
        replayIdentity,
      }) && replayIdentity.price === currentIdentity.price
    );
  });
}

function shouldMergePrivateSendDisplayTransfers({
  currentTransfers,
  replayTransfers,
}: {
  currentTransfers: IDecodedTxTransferInfo[];
  replayTransfers: IDecodedTxTransferInfo[];
}) {
  if (!replayTransfers.length) {
    return false;
  }

  return !areSamePrivateSendDisplayTransfers({
    currentTransfers,
    replayTransfers,
  });
}

function shouldMergePrivateSendReplayBaseInfo({
  item,
  replayItem,
}: {
  item: ISwapTxHistory;
  replayItem: ISwapTxHistory;
}) {
  if (
    !isSamePrivateSendSwapToken({
      token1: item.baseInfo.fromToken,
      token2: replayItem.baseInfo.fromToken,
    })
  ) {
    return true;
  }

  return (
    Boolean(replayItem.baseInfo.fromAmount) &&
    !isSamePrivateSendAmount(
      item.baseInfo.fromAmount,
      replayItem.baseInfo.fromAmount,
    )
  );
}

function mergePrivateSendHistoryReplayFields({
  item,
  replayItem,
  isLocallyCreatedHistory,
  shouldMergeReplayBaseInfo,
  isReplayFeeConfirmed,
  shouldMergeReplayAmounts,
}: {
  item: ISwapTxHistory;
  replayItem: ISwapTxHistory;
  isLocallyCreatedHistory: boolean;
  shouldMergeReplayBaseInfo?: boolean;
  isReplayFeeConfirmed: boolean;
  shouldMergeReplayAmounts: boolean;
}) {
  const replayRocketXOrderId = getSwapProviderOrderIdFromContext(
    privateSendProvider,
    replayItem.ctx,
  );
  const replayPayinAddress = getPrivateSendPayinAddressFromCtx(replayItem.ctx);
  const currentRocketXOrderId = getSwapProviderOrderIdFromContext(
    privateSendProvider,
    item.ctx,
  );
  const currentPayinAddress = getPrivateSendPayinAddressFromCtx(item.ctx);
  const replayDisplayTransfers = getPrivateSendDisplayTransfersFromCtx(
    replayItem.ctx,
  );
  const currentDisplayTransfers = getPrivateSendDisplayTransfersFromCtx(
    item.ctx,
  );
  const shouldMergeDisplayTransfers =
    shouldMergeReplayAmounts &&
    shouldMergePrivateSendDisplayTransfers({
      currentTransfers: currentDisplayTransfers,
      replayTransfers: replayDisplayTransfers,
    });
  const shouldMergeGasFeeInNative = shouldUsePrivateSendReplayFeeValue({
    currentValue: item.txInfo.gasFeeInNative,
    replayValue: replayItem.txInfo.gasFeeInNative,
    isReplayFeeConfirmed,
  });
  const shouldMergeGasFeeFiatValue =
    item.currency === replayItem.currency &&
    shouldUsePrivateSendReplayFeeValue({
      currentValue: item.txInfo.gasFeeFiatValue,
      replayValue: replayItem.txInfo.gasFeeFiatValue,
      isReplayFeeConfirmed,
    });

  let updated = false;
  let nextItem = item;

  if (
    (replayRocketXOrderId && !currentRocketXOrderId) ||
    (replayPayinAddress && !currentPayinAddress) ||
    shouldMergeDisplayTransfers
  ) {
    nextItem = {
      ...nextItem,
      ctx: {
        ...(isRecord(nextItem.ctx) ? nextItem.ctx : {}),
        ...(replayRocketXOrderId && !currentRocketXOrderId
          ? { rocketXOrderId: replayRocketXOrderId }
          : {}),
        ...(replayPayinAddress && !currentPayinAddress
          ? { payinAddress: replayPayinAddress }
          : {}),
        ...(shouldMergeDisplayTransfers
          ? { privateSendDisplayTransfers: replayDisplayTransfers }
          : {}),
      },
    };
    updated = true;
  }

  if (shouldMergeGasFeeInNative || shouldMergeGasFeeFiatValue) {
    nextItem = {
      ...nextItem,
      txInfo: {
        ...nextItem.txInfo,
        ...(shouldMergeGasFeeInNative
          ? { gasFeeInNative: replayItem.txInfo.gasFeeInNative }
          : {}),
        ...(shouldMergeGasFeeFiatValue
          ? { gasFeeFiatValue: replayItem.txInfo.gasFeeFiatValue }
          : {}),
      },
    };
    updated = true;
  }

  if (
    replayItem.txInfo.receiver &&
    nextItem.txInfo.receiver !== replayItem.txInfo.receiver &&
    (isLocallyCreatedHistory || !nextItem.txInfo.receiver)
  ) {
    nextItem = {
      ...nextItem,
      txInfo: {
        ...nextItem.txInfo,
        receiver: replayItem.txInfo.receiver,
      },
    };
    updated = true;
  }

  if (
    shouldMergeReplayBaseInfo &&
    shouldMergeReplayAmounts &&
    (shouldMergePrivateSendReplayBaseInfo({
      item: nextItem,
      replayItem,
    }) ||
      getPositivePriceValue(nextItem.baseInfo.fromToken.price) !==
        getPositivePriceValue(replayItem.baseInfo.fromToken.price) ||
      getPositivePriceValue(nextItem.baseInfo.toToken.price) !==
        getPositivePriceValue(replayItem.baseInfo.toToken.price))
  ) {
    nextItem = {
      ...nextItem,
      baseInfo: replayItem.baseInfo,
    };
    updated = true;
  }

  return { item: nextItem, updated };
}

function getPrivateSendFallbackStatus(historyTx: IAccountHistoryTx) {
  if (
    historyTx.decodedTx.status === EDecodedTxStatus.Failed ||
    historyTx.decodedTx.status === EDecodedTxStatus.Dropped ||
    historyTx.decodedTx.status === EDecodedTxStatus.Removed
  ) {
    return ESwapTxHistoryStatus.FAILED;
  }
  return ESwapTxHistoryStatus.PENDING;
}

function buildSwapNetwork({
  network,
  fallbackNetworkId,
}: {
  network?: IPrivateSendHistoryNetwork;
  fallbackNetworkId: string;
}): ISwapNetwork {
  return {
    networkId: network?.networkId ?? network?.id ?? fallbackNetworkId,
    name: network?.name ?? '',
    symbol: network?.symbol ?? '',
    logoURI: network?.logoURI,
  };
}

function isPrivateSendHistoryNetworkIncomplete(
  network?: IPrivateSendHistoryNetwork,
) {
  return !network?.name || !network?.symbol || !network?.logoURI;
}

function getPrivateSendKnownTokenAddress(token?: IPrivateSendKnownToken) {
  return token?.contractAddress ?? token?.address ?? '';
}

function normalizePrivateSendTokenAddress(address?: string) {
  const normalized = address?.trim();
  return normalized ? normalized.toLowerCase() : '';
}

function isSameTokenAddress(a?: string, b?: string) {
  const normalizedA = normalizePrivateSendTokenAddress(a);
  const normalizedB = normalizePrivateSendTokenAddress(b);
  return Boolean(normalizedA && normalizedB && normalizedA === normalizedB);
}

function isSamePrivateSendAddress(a?: string, b?: string) {
  const normalizedA = a?.trim();
  const normalizedB = b?.trim();
  return Boolean(normalizedA && normalizedB && normalizedA === normalizedB);
}

function isSamePrivateSendAmount(a?: string, b?: string) {
  const amountA = new BigNumber(a ?? '');
  const amountB = new BigNumber(b ?? '');
  return !amountA.isNaN() && !amountB.isNaN() && amountA.isEqualTo(amountB);
}

function shouldUsePrivateSendReplayFeeValue({
  currentValue,
  replayValue,
  isReplayFeeConfirmed,
}: {
  currentValue?: string;
  replayValue?: string;
  isReplayFeeConfirmed: boolean;
}) {
  const replayValueBN = new BigNumber(replayValue ?? '');
  if (replayValueBN.isNaN() || !replayValueBN.isFinite()) {
    return false;
  }

  const currentValueBN = new BigNumber(currentValue ?? '');
  return (
    currentValueBN.isNaN() ||
    !currentValueBN.isFinite() ||
    (isReplayFeeConfirmed && !currentValueBN.isEqualTo(replayValueBN))
  );
}

function isPrivateSendNativeTokenIdentity({
  tokenInfo,
  transfer,
}: {
  tokenInfo?: IPrivateSendKnownToken;
  transfer: IDecodedTxTransferInfo;
}) {
  const tokenAddress = getPrivateSendKnownTokenAddress(tokenInfo);
  return Boolean(
    (tokenInfo?.isNative || !tokenAddress) &&
    (transfer.isNative || !transfer.tokenIdOnNetwork),
  );
}

function isSamePrivateSendSwapToken({
  token1,
  token2,
}: {
  token1: ISwapToken;
  token2: ISwapToken;
}) {
  if (isSameTokenAddress(token1.contractAddress, token2.contractAddress)) {
    return true;
  }

  return Boolean(
    token1.networkId === token2.networkId &&
    (token1.isNative || !token1.contractAddress) &&
    (token2.isNative || !token2.contractAddress),
  );
}

function getPrivateSendHistoryReceiveTransfers(historyTx: IAccountHistoryTx) {
  return historyTx.decodedTx.actions.reduce<IDecodedTxTransferInfo[]>(
    (result, action) => {
      if (action.assetTransfer) {
        result.push(...action.assetTransfer.receives);
      }
      return result;
    },
    [],
  );
}

function getPrivateSendHistorySendData(historyTx: IAccountHistoryTx) {
  const sends = historyTx.decodedTx.actions.reduce<IDecodedTxTransferInfo[]>(
    (result, action) => {
      if (action.assetTransfer) {
        result.push(...action.assetTransfer.sends);
      }
      return result;
    },
    [],
  );
  const transfers = getPrivateSendHistoryDisplaySends({
    decodedTx: historyTx.decodedTx,
    sends,
    isIndexedHistory: historyTx.isLocalCreated === false,
  });
  return { transfers, hasIndexedBtcPayment: transfers !== sends };
}

function getPrivateSendCreateTokenAccountFee(historyTx: IAccountHistoryTx) {
  const createTokenAccountFee = (
    historyTx.decodedTx.extraInfo as
      | { createTokenAccountFee?: IPrivateSendCreateTokenAccountFee }
      | null
      | undefined
  )?.createTokenAccountFee;
  const feeAmountBN = new BigNumber(createTokenAccountFee?.amount ?? '');
  if (
    feeAmountBN.isNaN() ||
    !feeAmountBN.isFinite() ||
    !feeAmountBN.isGreaterThan(0)
  ) {
    return undefined;
  }
  return createTokenAccountFee;
}

function hasPrivateSendCreateTokenAccountFeeTransfer({
  transfers,
  createTokenAccountFee,
}: {
  transfers: IDecodedTxTransferInfo[];
  createTokenAccountFee: IPrivateSendCreateTokenAccountFee;
}) {
  return transfers.some(
    (transfer) =>
      transfer.isNative &&
      isSamePrivateSendAmount(transfer.amount, createTokenAccountFee.amount),
  );
}

function buildPrivateSendCreateTokenAccountFeeTransfer({
  historyTx,
  sender,
  network,
  nativeTokenInfo,
  createTokenAccountFee,
  nativeTokenPrice,
}: {
  historyTx: IAccountHistoryTx;
  sender: string;
  network?: IPrivateSendHistoryNetwork;
  nativeTokenInfo?: IToken;
  createTokenAccountFee: IPrivateSendCreateTokenAccountFee;
  nativeTokenPrice?: string;
}): IDecodedTxTransferInfo {
  return {
    from: sender,
    to: '',
    tokenIdOnNetwork: getPrivateSendKnownTokenAddress(nativeTokenInfo),
    icon: nativeTokenInfo?.logoURI ?? network?.logoURI ?? '',
    name:
      nativeTokenInfo?.name ??
      network?.name ??
      createTokenAccountFee.symbol ??
      '',
    symbol:
      nativeTokenInfo?.symbol ??
      createTokenAccountFee.symbol ??
      network?.symbol ??
      '',
    amount: createTokenAccountFee.amount ?? '0',
    isNFT: false,
    isNative: true,
    networkId: historyTx.decodedTx.networkId,
    price: nativeTokenPrice,
  };
}

function buildPrivateSendDisplayTransfers({
  historyTx,
  sender,
  network,
  nativeTokenInfo,
}: {
  historyTx: IAccountHistoryTx;
  sender: string;
  network?: IPrivateSendHistoryNetwork;
  nativeTokenInfo?: IToken;
}) {
  const { transfers: sendTransfers } = getPrivateSendHistorySendData(historyTx);
  const createTokenAccountFee = getPrivateSendCreateTokenAccountFee(historyTx);
  if (!createTokenAccountFee) {
    return sendTransfers;
  }

  if (
    hasPrivateSendCreateTokenAccountFeeTransfer({
      transfers: sendTransfers,
      createTokenAccountFee,
    })
  ) {
    return sendTransfers;
  }

  return [
    ...sendTransfers,
    buildPrivateSendCreateTokenAccountFeeTransfer({
      historyTx,
      sender,
      network,
      nativeTokenInfo,
      createTokenAccountFee,
      nativeTokenPrice: getPrivateSendNativePriceFromFee(historyTx),
    }),
  ];
}

function getPrivateSendHistoryTransfer(
  historyTx: IAccountHistoryTx,
  tokenInfo?: IPrivateSendKnownToken,
) {
  const privateSendPayload = getPrivateSendHistoryPayload(historyTx);
  const { transfers: sendTransfers } = getPrivateSendHistorySendData(historyTx);
  const receiveTransfers = getPrivateSendHistoryReceiveTransfers(historyTx);
  const findTransfer = (
    predicate: (transfer: IDecodedTxTransferInfo) => boolean,
  ) => sendTransfers.find(predicate) ?? receiveTransfers.find(predicate);

  const payinAddress = privateSendPayload?.payinAddress;
  const payinTransfer = payinAddress
    ? findTransfer((transfer) =>
        isSamePrivateSendAddress(transfer.to, payinAddress),
      )
    : undefined;

  if (payinTransfer) {
    return payinTransfer;
  }

  const tokenAddress = getPrivateSendKnownTokenAddress(tokenInfo);
  const matchedTransfer = tokenAddress
    ? findTransfer((transfer) =>
        isSameTokenAddress(transfer.tokenIdOnNetwork, tokenAddress),
      )
    : undefined;

  if (matchedTransfer) {
    return matchedTransfer;
  }

  const amountTransfer = findTransfer((transfer) =>
    isSamePrivateSendAmount(
      transfer.amount,
      historyTx.decodedTx.payload?.value,
    ),
  );

  if (amountTransfer) {
    return amountTransfer;
  }

  const nativeTransfer = findTransfer((transfer) =>
    isPrivateSendNativeTokenIdentity({
      tokenInfo,
      transfer,
    }),
  );

  return nativeTransfer ?? sendTransfers[0] ?? receiveTransfers[0];
}

function getPositivePriceValue(value?: number | string) {
  if (value === undefined || value === null) {
    return undefined;
  }

  const valueBN = new BigNumber(value);
  if (valueBN.isNaN() || !valueBN.isGreaterThan(0)) {
    return undefined;
  }

  return valueBN.toFixed();
}

function getPrivateSendNativePriceFromFee(historyTx: IAccountHistoryTx) {
  const totalFeeInNative = getPositivePriceValue(
    historyTx.decodedTx.totalFeeInNative,
  );
  const totalFeeFiatValue = getPositivePriceValue(
    historyTx.decodedTx.totalFeeFiatValue,
  );
  if (!totalFeeInNative || !totalFeeFiatValue) {
    return undefined;
  }

  return new BigNumber(totalFeeFiatValue).div(totalFeeInNative).toFixed();
}

async function fetchPrivateSendHistoryTokenDetails({
  historyTx,
  accountId,
  tokenInfo,
}: {
  historyTx: IAccountHistoryTx;
  accountId: string;
  tokenInfo?: IPrivateSendKnownToken;
}) {
  const transfer = getPrivateSendHistoryTransfer(historyTx, tokenInfo);
  let tokenAddress =
    getPrivateSendKnownTokenAddress(tokenInfo) ||
    transfer?.tokenIdOnNetwork ||
    historyTx.decodedTx.tokenIdOnNetwork ||
    '';

  if (
    tokenInfo?.isNative ||
    transfer?.isNative ||
    (transfer ? !transfer.tokenIdOnNetwork : false) ||
    !tokenAddress
  ) {
    tokenAddress = await backgroundApiProxy.serviceToken.getNativeTokenAddress({
      networkId: historyTx.decodedTx.networkId,
    });
  }

  const tokenDetails = await backgroundApiProxy.serviceToken.fetchTokensDetails(
    {
      accountId,
      networkId: historyTx.decodedTx.networkId,
      contractList: [tokenAddress],
    },
  );

  return tokenDetails?.[0];
}

function buildSwapToken({
  historyTx,
  tokenInfo,
  tokenDetails,
}: {
  historyTx: IAccountHistoryTx;
  tokenInfo?: IToken;
  tokenDetails?: IFetchTokenDetailItem;
}): ISwapToken {
  const transfer = getPrivateSendHistoryTransfer(historyTx, tokenInfo);
  const token = tokenInfo ?? tokenDetails?.info;
  const price = getPositivePriceValue(transfer?.price);

  return {
    networkId: historyTx.decodedTx.networkId,
    contractAddress:
      token?.address ??
      transfer?.tokenIdOnNetwork ??
      historyTx.decodedTx.tokenIdOnNetwork ??
      '',
    isNative: token?.isNative ?? transfer?.isNative,
    symbol: token?.symbol ?? transfer?.symbol ?? '',
    decimals: token?.decimals ?? 0,
    name: token?.name ?? transfer?.name ?? '',
    logoURI: token?.logoURI ?? transfer?.icon,
    price,
  };
}

function buildPrivateSendHistoryItemFromAccountHistory({
  historyTx,
  accountId,
  accountAddress,
  network,
  tokenInfo,
  tokenDetails,
  currencySymbol,
  nativeTokenInfo,
}: {
  historyTx: IAccountHistoryTx;
  accountId: string;
  accountAddress?: string;
  network?: IPrivateSendHistoryNetwork;
  tokenInfo?: IToken;
  tokenDetails?: IFetchTokenDetailItem;
  currencySymbol?: string;
  nativeTokenInfo?: IToken;
}): ISwapTxHistory {
  const transfer = getPrivateSendHistoryTransfer(historyTx, tokenInfo);
  const sender =
    transfer?.from ??
    historyTx.decodedTx.signer ??
    accountAddress ??
    historyTx.decodedTx.owner;
  const privateSendPayload = getPrivateSendHistoryPayload(historyTx);
  const receiver = privateSendPayload?.originalRecipient ?? '';
  const payinAddress = privateSendPayload?.payinAddress ?? transfer?.to;
  const token = buildSwapToken({ historyTx, tokenInfo, tokenDetails });
  const networkInfo = buildSwapNetwork({
    network,
    fallbackNetworkId: historyTx.decodedTx.networkId,
  });
  const created = historyTx.decodedTx.createdAt ?? Date.now();
  const updated = historyTx.decodedTx.updatedAt ?? created;
  const rocketXOrderId = privateSendPayload?.rocketXOrderId;
  const backendOrderId =
    privateSendPayload?.orderId && privateSendPayload.orderId !== rocketXOrderId
      ? privateSendPayload.orderId
      : undefined;
  const orderId = backendOrderId ?? getPrivateSendFallbackOrderId(historyTx);
  const privateSendDisplayTransfers = buildPrivateSendDisplayTransfers({
    historyTx,
    sender,
    network,
    nativeTokenInfo,
  });
  const ctx =
    rocketXOrderId || payinAddress || privateSendDisplayTransfers.length
      ? {
          ...(rocketXOrderId ? { rocketXOrderId } : {}),
          ...(payinAddress ? { payinAddress } : {}),
          ...(privateSendDisplayTransfers.length
            ? { privateSendDisplayTransfers }
            : {}),
        }
      : undefined;

  return {
    protocol: EProtocolOfExchange.PRIVATE_SEND,
    status: getPrivateSendFallbackStatus(historyTx),
    currency: currencySymbol,
    accountInfo: {
      sender: {
        accountId,
        networkId: historyTx.decodedTx.networkId,
      },
      receiver: {
        accountId,
        networkId: historyTx.decodedTx.networkId,
      },
    },
    baseInfo: {
      fromToken: token,
      toToken: token,
      fromAmount: transfer?.amount ?? historyTx.decodedTx.payload?.value ?? '0',
      toAmount: transfer?.amount ?? historyTx.decodedTx.payload?.value ?? '0',
      fromNetwork: networkInfo,
      toNetwork: networkInfo,
    },
    txInfo: {
      txId: historyTx.decodedTx.txid,
      useOrderId: !!backendOrderId,
      orderId: backendOrderId,
      sender,
      receiver,
      gasFeeInNative: historyTx.decodedTx.totalFeeInNative,
      gasFeeFiatValue: historyTx.decodedTx.totalFeeFiatValue,
    },
    swapInfo: {
      provider: {
        provider: privateSendPayload?.provider ?? privateSendProvider,
        providerName: privateSendPayload?.providerName ?? 'Private Send',
        providerLogo: privateSendPayload?.providerLogo,
      },
      instantRate: '',
      orderId,
      supportUrl: privateSendPayload?.supportUrl ?? privateSendHelpCenterUrl,
    },
    date: {
      created,
      updated,
    },
    ctx,
  };
}

function canFetchPrivateSendOrderDetail(item: ISwapTxHistory) {
  return isPrivateSendSwapHistoryItem(item) && !!item.txInfo.txId;
}

export function matchesPrivateSendHistoryDetail(
  item: ISwapTxHistory,
  routeItem: ISwapTxHistory,
) {
  const { txId, orderId, useOrderId } = routeItem.txInfo;
  const { accountId, networkId } = routeItem.accountInfo.sender;
  if (!txId || !accountId) {
    return isSamePrivateSendSwapHistoryItem(item, routeItem);
  }
  if (matchesPrivateSendHistorySource(item, { accountId, networkId, txId })) {
    return true;
  }
  return (
    !!orderId &&
    !!useOrderId &&
    !!item.txInfo.txId &&
    !!item.txInfo.useOrderId &&
    item.txInfo.orderId === orderId &&
    isPrivateSendSwapHistoryItem(item) &&
    hasSamePrivateSendHistoryOwner(item, routeItem) &&
    item.swapInfo.provider.provider === routeItem.swapInfo.provider.provider
  );
}

async function getScopedPrivateSendHistory(source: IPrivateSendHistorySource) {
  if (!source.txId || !source.accountId || !source.networkId) return undefined;
  try {
    const item =
      await backgroundApiProxy.serviceSwap.getPrivateSendSwapHistory(source);
    return matchesPrivateSendHistorySource(item, source) ? item : undefined;
  } catch {
    return undefined;
  }
}

async function getPrivateSendReplacement(historyTx: IAccountHistoryTx) {
  const { accountId, networkId } = historyTx.decodedTx;
  if (!accountId || !networkId) return undefined;

  let current = historyTx;
  const visited = new Set([current.id]);
  try {
    while (current.replacedNextId) {
      const historyId = current.replacedNextId;
      if (visited.has(historyId)) return undefined;
      const replacement =
        await backgroundApiProxy.serviceHistory.getLocalHistoryTxById({
          historyId,
          accountId,
          networkId,
        });
      if (
        !replacement ||
        replacement.id !== historyId ||
        replacement.replacedPrevId !== current.id ||
        replacement.decodedTx.accountId !== accountId ||
        replacement.decodedTx.networkId !== networkId
      ) {
        return undefined;
      }
      visited.add(historyId);
      current = replacement;
    }
  } catch {
    return undefined;
  }
  return getScopedPrivateSendHistory({
    accountId,
    networkId,
    txId: current.decodedTx.txid,
  });
}

function openPrivateSendHistoryDetail(
  navigation: IPrivateSendHistoryNavigation,
  item: ISwapTxHistory,
) {
  navigation.pushModal(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapHistoryDetail,
    params: {
      txHistoryOrderId: item.swapInfo.orderId,
      txHistoryList: [item],
    },
  });
}

export async function maybeOpenPrivateSendHistoryDetail({
  historyTx,
  navigation,
  accountAddress,
  network,
  tokenInfo,
  currencySymbol,
}: {
  historyTx: IAccountHistoryTx;
  navigation: IPrivateSendHistoryNavigation;
  accountAddress?: string;
  network?: IPrivateSendHistoryNetwork;
  tokenInfo?: IToken;
  currencySymbol?: string;
}) {
  const { txid: txId, accountId, networkId, status } = historyTx.decodedTx;
  const isPrivateSend = isPrivateSendHistoryTx(historyTx);
  const wasReplaced =
    isPrivateSend &&
    !!historyTx.replacedNextId &&
    (status === EDecodedTxStatus.Dropped ||
      status === EDecodedTxStatus.Removed);
  if (wasReplaced) {
    const replacement = await getPrivateSendReplacement(historyTx);
    if (replacement) {
      openPrivateSendHistoryDetail(
        navigation,
        ensurePrivateSendHistoryOrderId(replacement),
      );
      return true;
    }
  }
  const txHistoryItem = await getScopedPrivateSendHistory({
    txId,
    accountId,
    networkId,
  });
  if (!isPrivateSend && !txHistoryItem) return false;

  let resolvedNetwork = network;
  let resolvedTokenInfo = tokenInfo;
  const resolvedNetworkId = resolvedNetwork?.networkId ?? resolvedNetwork?.id;
  if (
    resolvedNetworkId !== historyTx.decodedTx.networkId ||
    isPrivateSendHistoryNetworkIncomplete(resolvedNetwork)
  ) {
    try {
      resolvedNetwork = await backgroundApiProxy.serviceNetwork.getNetwork({
        networkId: historyTx.decodedTx.networkId,
      });
    } catch {
      resolvedNetwork = network;
    }
  }

  const knownTokenInfo = resolvedTokenInfo ?? txHistoryItem?.baseInfo.fromToken;
  const transfer = getPrivateSendHistoryTransfer(historyTx, knownTokenInfo);
  let resolvedTokenDetails: IFetchTokenDetailItem | undefined;
  let resolvedNativeTokenInfo: IToken | undefined;
  try {
    resolvedTokenDetails = await fetchPrivateSendHistoryTokenDetails({
      historyTx,
      accountId,
      tokenInfo: knownTokenInfo,
    });
    resolvedTokenInfo = resolvedTokenInfo ?? resolvedTokenDetails?.info;
  } catch {
    resolvedTokenDetails = undefined;
  }

  if (
    !resolvedTokenInfo &&
    (transfer?.isNative || !transfer?.tokenIdOnNetwork)
  ) {
    try {
      const nativeToken = await backgroundApiProxy.serviceToken.getNativeToken({
        accountId,
        networkId: historyTx.decodedTx.networkId,
      });
      resolvedTokenInfo = nativeToken ?? tokenInfo;
    } catch {
      resolvedTokenInfo = tokenInfo;
    }
  }
  if (getPrivateSendCreateTokenAccountFee(historyTx)) {
    try {
      const nativeToken = await backgroundApiProxy.serviceToken.getNativeToken({
        accountId,
        networkId: historyTx.decodedTx.networkId,
      });
      resolvedNativeTokenInfo = nativeToken ?? undefined;
    } catch {
      resolvedNativeTokenInfo = resolvedTokenInfo?.isNative
        ? resolvedTokenInfo
        : undefined;
    }
  }

  const shouldPersistFallbackHistory = !txHistoryItem;
  const replayTxHistoryItem = buildPrivateSendHistoryItemFromAccountHistory({
    historyTx,
    accountId,
    accountAddress,
    network: resolvedNetwork,
    tokenInfo: resolvedTokenInfo,
    tokenDetails: resolvedTokenDetails,
    currencySymbol,
    nativeTokenInfo: resolvedNativeTokenInfo,
  });
  const { item: baseTxHistoryItem, updated: shouldPersistReplayFields } =
    txHistoryItem
      ? mergePrivateSendHistoryReplayFields({
          item: txHistoryItem,
          replayItem: replayTxHistoryItem,
          isLocallyCreatedHistory: historyTx.isLocalCreated === true,
          shouldMergeReplayBaseInfo: !!resolvedTokenInfo,
          shouldMergeReplayAmounts:
            !historyTx.decodedTx.isFinal ||
            !networkUtils.isBTCNetwork(networkId) ||
            getPrivateSendHistorySendData(historyTx).hasIndexedBtcPayment,
          isReplayFeeConfirmed:
            historyTx.decodedTx.status === EDecodedTxStatus.Confirmed ||
            historyTx.decodedTx.status === EDecodedTxStatus.Failed,
        })
      : { item: replayTxHistoryItem, updated: false };
  const resolvedTxHistoryItem = baseTxHistoryItem;
  const shouldPersistResolvedTokenDetails = false;

  let orderDetailTxHistoryItem = resolvedTxHistoryItem;
  if (!wasReplaced && canFetchPrivateSendOrderDetail(resolvedTxHistoryItem)) {
    try {
      orderDetailTxHistoryItem =
        await backgroundApiProxy.serviceSwap.fetchPrivateSendOrderDetailHistoryItem(
          { item: resolvedTxHistoryItem },
        );
    } catch {
      orderDetailTxHistoryItem = resolvedTxHistoryItem;
    }
  }
  const shouldPersistOrderDetailFields =
    JSON.stringify(orderDetailTxHistoryItem) !==
    JSON.stringify(resolvedTxHistoryItem);

  const nextTxHistoryItem = ensurePrivateSendHistoryOrderId(
    orderDetailTxHistoryItem,
  );
  // An unresolved predecessor can be displayed without writing stale history.
  if (!wasReplaced) {
    if (shouldPersistFallbackHistory) {
      await backgroundApiProxy.serviceSwap.addSwapHistoryItem(
        nextTxHistoryItem,
      );
    } else if (
      shouldPersistResolvedTokenDetails ||
      shouldPersistReplayFields ||
      shouldPersistOrderDetailFields
    ) {
      await backgroundApiProxy.serviceSwap.updateSwapHistoryItem(
        nextTxHistoryItem,
        { shouldShowToast: false },
      );
    }
  }
  openPrivateSendHistoryDetail(navigation, nextTxHistoryItem);

  return true;
}
