/* cspell:ignore Infini */
import BigNumber from 'bignumber.js';
import { isNil, unionBy, uniq, uniqBy } from 'lodash';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type ILightningVault from '@onekeyhq/kit-bg/src/vaults/impls/lightning/Vault';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { HISTORY_TIME_RANGE_MONTHS } from '@onekeyhq/shared/src/consts/walletConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { LRUCache, memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import {
  convertHistoryTxsFiatCurrency,
  filterHistoryTxs,
  getOnChainHistoryTxStatus,
  hasIndexedTokenTransfers,
  isAccountCompatibleWithTx,
  isHistoryCursorAdvanced,
  mapHistoryTransfers,
  scaleFeeFiatValueToNativeFee,
  sortHistoryTxsByTime,
} from '@onekeyhq/shared/src/utils/historyUtils';
import { isHyperliquidDirectDepositTx } from '@onekeyhq/shared/src/utils/hyperliquidDepositUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { gateLocalWalletHistoryTx } from '@onekeyhq/shared/src/utils/privacyChainHistoryAddressGate';
import type { ILocalWalletHistoryAddressGate } from '@onekeyhq/shared/src/utils/privacyChainHistoryAddressGate';
import {
  PROMISE_CONCURRENCY_LIMIT,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import {
  getPrivateSendHistoryDisplayStatus,
  getPrivateSendHistorySourceKey,
  isPrivateSendAccountHistoryTx,
  isPrivateSendSwapHistoryItem,
  isSwapHistoryTerminalStatus,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  collectDecodedTxInvolvedAddresses,
  getStakingActionLabel,
} from '@onekeyhq/shared/src/utils/txActionUtils';
import type {
  IAddressBadge,
  IAddressInfo,
} from '@onekeyhq/shared/types/address';
import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';
import { DEFI_PORTFOLIO_ACTION_STAKING_TAG } from '@onekeyhq/shared/types/defi';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IAccountHistoryTx,
  IAllNetworkHistoryExtraItem,
  IChangedPendingTxInfo,
  ICreateExportTransactionHistoryTaskParams,
  IFetchAccountHistoryParams,
  IFetchAccountHistoryResp,
  IFetchAccountTransactionRangeResp,
  IFetchExportTransactionHistoryTasksResp,
  IFetchHistoryTxDetailsParams,
  IFetchHistoryTxDetailsResp,
  IFetchMergeDeriveAccountHistoryParams,
  IFetchTransferRecipientsResp,
  IFetchTxDetailsParams,
  IOnChainHistoryTx,
  IOnChainHistoryTxNFT,
  IOnChainHistoryTxToken,
  IServerFetchAccountHistoryDetailParams,
  ITransferRecipient,
} from '@onekeyhq/shared/types/history';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import type {
  IDecodedTxAction,
  IReplaceTxInfo,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';
import {
  EBtcF2poolReplaceState,
  EDecodedTxStatus,
  EReplaceTxType,
} from '@onekeyhq/shared/types/tx';

import simpleDb from '../dbs/simple/simpleDb';
import {
  currencyPersistAtom,
  perpsDepositOrderAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { vaultFactory } from '../vaults/factory';
import { mergeZcashLocalTransparentPayment } from '../vaults/impls/zcash/backendHistory';
import { getLocalWalletHistoryAddressGate } from '../vaults/localWallet/historyAddressGate';
import { isAddressWithheldFromBackend } from '../vaults/localWallet/isLocalWalletNetwork';
import {
  applyLocalWalletNativePriceToHistoryTx,
  fetchLocalWalletNativeTokenPrice,
  isLocalWalletHistoryTxUnpriced,
} from '../vaults/localWallet/nativeTokenPrice';

import ServiceBase from './ServiceBase';
import {
  getKnownPerpsDepositOrderTxIds,
  isPerpsDepositOrderMatchedByTxIds,
  shouldKeepHistoryConfirmationMarker,
} from './utils/perpsDepositHistoryUtils';

import type { IAllNetworkAccountInfo } from './ServiceAllNetwork/ServiceAllNetwork';
import type { IDBAccount } from '../dbs/local/types';
import type { ISimpleDBAppStatus } from '../dbs/simple/entity/SimpleDbEntityAppStatus';
import type { IAccountDeriveTypes } from '../vaults/types';

const HISTORY_TIME_RANGE_MS = timerUtils.getTimeDurationMs({
  month: HISTORY_TIME_RANGE_MONTHS,
});

type IHistoryDecodedAction = IAccountHistoryTx['decodedTx']['actions'][number];
type IHistoryDecodedTransfer = NonNullable<
  IHistoryDecodedAction['assetTransfer']
>['sends'][number];
type IPrivateSendDisplayPriceTarget = {
  accountId: string;
  networkId: string;
  tokenAddress?: string;
  isNative?: boolean;
};

function applyCompletedSwapSnapshot(
  tx: IAccountHistoryTx,
  orders: ISwapTxHistory[],
) {
  const { networkId, txid } = tx.decodedTx;
  const normalize = (value?: string) =>
    networkId.startsWith('evm--') ? value?.toLowerCase() : value;
  const matchesHash = (hash?: string) =>
    !!hash && normalize(hash) === normalize(txid);
  const candidates = orders.filter(
    ({ txInfo }) =>
      matchesHash(txInfo.txId) || matchesHash(txInfo.receiverTransactionId),
  );
  if (!candidates.length) return tx;
  return mapHistoryTransfers(tx, (asset, side) => {
    if (
      asset.isNFT ||
      asset.isNative ||
      !asset.tokenIdOnNetwork ||
      asset.balanceMultiplier === undefined
    )
      return asset;
    const received = side === 'receives';
    const order = candidates.find(
      ({ baseInfo: { fromToken, toToken }, txInfo }) => {
        const token = received ? toToken : fromToken;
        const receipt =
          txInfo.receiverTransactionId ||
          (fromToken.networkId === toToken.networkId ? txInfo.txId : undefined);
        return (
          matchesHash(received ? receipt : txInfo.txId) &&
          token.networkId === networkId &&
          normalize(token.contractAddress) ===
            normalize(asset.tokenIdOnNetwork) &&
          normalize(received ? txInfo.receiver : txInfo.sender) ===
            normalize(received ? asset.to : asset.from)
        );
      },
    );
    if (!order) return asset;
    const token = received ? order.baseInfo.toToken : order.baseInfo.fromToken;
    const unit = (v?: string) =>
      tokenRebaseUtils.isValidBalanceMultiplier(v) ? v : '1';
    const previous = unit(asset.balanceMultiplier);
    const multiplier = unit(token.balanceMultiplier);
    if (tokenRebaseUtils.equalBalanceMultipliers(previous, multiplier))
      return asset;
    const rawAmount =
      asset.rawAmount ??
      tokenRebaseUtils.removeBalanceMultiplier({
        amount: asset.amount,
        balanceMultiplier: previous,
        decimals: token.decimals,
      });
    const amount = new BigNumber(rawAmount).times(multiplier);
    if (!amount.isFinite()) return asset;
    const price = new BigNumber(asset.price ?? NaN);
    return {
      ...asset,
      rawAmount,
      amount: amount.toFixed(),
      balanceMultiplier: multiplier,
      price: price.isFinite()
        ? price.times(previous).div(multiplier).toFixed()
        : asset.price,
    };
  });
}

function restoreHistoryAmounts(
  tx: IAccountHistoryTx,
  data?: IOnChainHistoryTx,
  tokens?: Record<string, IOnChainHistoryTxToken>,
  requestCurrency?: string,
) {
  if (
    !data ||
    data.tx !== tx.decodedTx.txid ||
    (data.networkId && data.networkId !== tx.decodedTx.networkId) ||
    !tokens ||
    !hasIndexedTokenTransfers(tx, true)
  ) {
    return tx;
  }
  // Untagged persisted rows may contain fiat values from any currency.
  const adoptCurrency =
    !!requestCurrency && requestCurrency !== tx.fiatCurrency;
  let repaired = false;
  const updated = mapHistoryTransfers(tx, (asset, side) => {
    const unchanged =
      adoptCurrency && asset.price !== undefined
        ? { ...asset, price: undefined }
        : asset;
    if (
      asset.balanceMultiplier !== undefined ||
      asset.isNFT ||
      asset.isNative ||
      !asset.tokenIdOnNetwork
    ) {
      return unchanged;
    }
    // Legacy list amounts are raw. The detail endpoint need not order events
    // like the list, and a token can move between the same addresses twice.
    const amount = new BigNumber(asset.rawAmount ?? asset.amount);
    const matches = data[side]?.filter(
      (leg) =>
        leg.token === asset.tokenIdOnNetwork &&
        leg.from === asset.from &&
        leg.to === asset.to &&
        amount.isFinite() &&
        amount.eq(leg.amount),
    );
    if (!matches?.length) return unchanged;
    const [leg] = matches;
    const token = tokens[leg.key] ?? tokens[leg.token];
    if (!token?.info) return unchanged;
    const balanceMultiplier = token.info.balanceMultiplier ?? '1';
    const price = new BigNumber(token.price ?? NaN);
    const conflicting = matches.some((match) => {
      const other = tokens[match.key] ?? tokens[match.token];
      if (other === token) return false;
      if (!other?.info) return true;
      const otherPrice = new BigNumber(other.price ?? NaN);
      return (
        !tokenRebaseUtils.equalBalanceMultipliers(
          balanceMultiplier,
          other.info.balanceMultiplier,
        ) ||
        ((price.isFinite() || otherPrice.isFinite()) && !price.eq(otherPrice))
      );
    });
    if (conflicting) return unchanged;
    repaired = true;
    return {
      ...asset,
      rawAmount: leg.amount,
      balanceMultiplier,
      price: price.isFinite() ? token.price : undefined,
      amount: tokenRebaseUtils.applyBalanceMultiplier({
        amount: leg.amount,
        balanceMultiplier,
      }),
    };
  });
  if (!repaired) return tx;
  if (!adoptCurrency) return updated;
  return {
    ...updated,
    fiatCurrency: requestCurrency,
    decodedTx: {
      ...updated.decodedTx,
      totalFeeFiatValue: scaleFeeFiatValueToNativeFee({
        feeFiatValue: data.gasFeeFiatValue,
        feeInNative: data.gasFee,
        nextFeeInNative: updated.decodedTx.totalFeeInNative,
      }),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function shouldPreferPrivateSendSwapHistory(
  next: ISwapTxHistory,
  current: ISwapTxHistory,
) {
  const isNextTerminal = isSwapHistoryTerminalStatus(next.status);
  const isCurrentTerminal = isSwapHistoryTerminalStatus(current.status);

  if (isNextTerminal !== isCurrentTerminal) {
    return isNextTerminal;
  }

  return (
    (next.date.updated ?? next.date.created) >
    (current.date.updated ?? current.date.created)
  );
}

function mergeNullishRecordFields<T extends Record<string, unknown>>({
  primary,
  fallback,
}: {
  primary: T;
  fallback: T;
}) {
  const result: Record<string, unknown> = { ...primary };
  Object.entries(fallback).forEach(([key, fallbackValue]) => {
    const primaryValue = result[key];
    if (primaryValue === undefined || primaryValue === null) {
      if (fallbackValue !== undefined && fallbackValue !== null) {
        result[key] = fallbackValue;
      }
      return;
    }
    if (isRecord(primaryValue) && isRecord(fallbackValue)) {
      result[key] = mergeNullishRecordFields({
        primary: primaryValue,
        fallback: fallbackValue,
      });
    }
  });
  return result as T;
}

async function findKnownPerpsDepositOrderTx({
  txid,
  originalTxId,
}: {
  txid: string | undefined;
  originalTxId: string | undefined;
}) {
  const txIds = getKnownPerpsDepositOrderTxIds({ txid, originalTxId });
  if (txIds.size === 0) {
    return undefined;
  }
  const perpsDepositOrder = await perpsDepositOrderAtom.get();
  return perpsDepositOrder.orders.find((order) =>
    isPerpsDepositOrderMatchedByTxIds(order, txIds),
  );
}

async function clearHistoryConsumedPerpsDepositOrderTx({
  txid,
  originalTxId,
}: {
  txid: string | undefined;
  originalTxId: string | undefined;
}) {
  const txIds = getKnownPerpsDepositOrderTxIds({ txid, originalTxId });
  if (txIds.size === 0) {
    return;
  }
  await perpsDepositOrderAtom.set((prev) => ({
    ...prev,
    orders: prev.orders.filter((order) =>
      shouldKeepHistoryConfirmationMarker(order, txIds),
    ),
  }));
}

function mergePrivateSendPayloadFields({
  localPayload,
  onChainPayload,
}: {
  localPayload: IAccountHistoryTx['decodedTx']['payload'];
  onChainPayload: IAccountHistoryTx['decodedTx']['payload'];
}): IAccountHistoryTx['decodedTx']['payload'] {
  if (!localPayload) {
    return onChainPayload;
  }
  if (!onChainPayload) {
    return localPayload;
  }

  const nextPayload = mergeNullishRecordFields({
    primary: onChainPayload as unknown as Record<string, unknown>,
    fallback: localPayload as unknown as Record<string, unknown>,
  }) as IAccountHistoryTx['decodedTx']['payload'];

  const localPrivateSend = localPayload.privateSend;
  const onChainPrivateSend = onChainPayload.privateSend;
  if (localPrivateSend && onChainPrivateSend) {
    return {
      ...nextPayload,
      privateSend: mergeNullishRecordFields({
        primary: onChainPrivateSend as unknown as Record<string, unknown>,
        fallback: localPrivateSend as unknown as Record<string, unknown>,
      }) as NonNullable<
        IAccountHistoryTx['decodedTx']['payload']
      >['privateSend'],
    } as IAccountHistoryTx['decodedTx']['payload'];
  }

  return nextPayload;
}

function mergePrivateSendExtraInfoFields({
  localExtraInfo,
  onChainExtraInfo,
}: {
  localExtraInfo: IAccountHistoryTx['decodedTx']['extraInfo'];
  onChainExtraInfo: IAccountHistoryTx['decodedTx']['extraInfo'];
}) {
  if (!localExtraInfo) {
    return onChainExtraInfo;
  }
  if (!onChainExtraInfo) {
    return localExtraInfo;
  }
  if (!isRecord(localExtraInfo) || !isRecord(onChainExtraInfo)) {
    return onChainExtraInfo;
  }

  return mergeNullishRecordFields({
    primary: onChainExtraInfo,
    fallback: localExtraInfo,
  }) as IAccountHistoryTx['decodedTx']['extraInfo'];
}

function getPrivateSendPositivePriceValue(value?: number | string) {
  if (value === undefined || value === null) {
    return undefined;
  }

  const valueBN = new BigNumber(value);
  if (valueBN.isNaN() || !valueBN.isFinite() || !valueBN.isGreaterThan(0)) {
    return undefined;
  }

  return valueBN.toFixed();
}

function hasPrivateSendTransferPrice(transfer?: IHistoryDecodedTransfer) {
  return !!getPrivateSendPositivePriceValue(transfer?.price);
}

function getPrivateSendPositiveNumberValue(value?: number | string) {
  const valueBN = new BigNumber(value ?? '');
  return valueBN.isNaN() || !valueBN.isFinite() || !valueBN.isGreaterThan(0)
    ? undefined
    : valueBN;
}

function normalizePrivateSendTransferTokenId(tokenId?: string) {
  return tokenId?.trim().toLowerCase() ?? '';
}

function isSamePrivateSendTransferForPrice({
  localTransfer,
  onChainTransfer,
}: {
  localTransfer: IHistoryDecodedTransfer;
  onChainTransfer: IHistoryDecodedTransfer;
}) {
  return (
    localTransfer.amount === onChainTransfer.amount &&
    localTransfer.symbol === onChainTransfer.symbol &&
    localTransfer.isNative === onChainTransfer.isNative &&
    normalizePrivateSendTransferTokenId(localTransfer.tokenIdOnNetwork) ===
      normalizePrivateSendTransferTokenId(onChainTransfer.tokenIdOnNetwork)
  );
}

function findPrivateSendLocalTransferWithPrice({
  localTransfers,
  onChainTransfer,
  index,
}: {
  localTransfers: IHistoryDecodedTransfer[];
  onChainTransfer: IHistoryDecodedTransfer;
  index: number;
}) {
  const sameIndexTransfer = localTransfers[index];
  if (
    sameIndexTransfer &&
    hasPrivateSendTransferPrice(sameIndexTransfer) &&
    isSamePrivateSendTransferForPrice({
      localTransfer: sameIndexTransfer,
      onChainTransfer,
    })
  ) {
    return sameIndexTransfer;
  }

  return localTransfers.find(
    (localTransfer) =>
      hasPrivateSendTransferPrice(localTransfer) &&
      isSamePrivateSendTransferForPrice({
        localTransfer,
        onChainTransfer,
      }),
  );
}

function mergePrivateSendTransferPrices({
  localTransfers,
  onChainTransfers,
}: {
  localTransfers: IHistoryDecodedTransfer[];
  onChainTransfers: IHistoryDecodedTransfer[];
}) {
  let updated = false;
  const transfers = onChainTransfers.map((onChainTransfer, index) => {
    if (hasPrivateSendTransferPrice(onChainTransfer)) {
      return onChainTransfer;
    }

    const localTransfer = findPrivateSendLocalTransferWithPrice({
      localTransfers,
      onChainTransfer,
      index,
    });
    if (!localTransfer?.price) {
      return onChainTransfer;
    }

    updated = true;
    return {
      ...onChainTransfer,
      price: localTransfer.price,
    };
  });

  return { transfers, updated };
}

function getPrivateSendAssetTransferActions(actions?: IHistoryDecodedAction[]) {
  return actions?.filter((action) => !!action.assetTransfer) ?? [];
}

function mergePrivateSendActionTransferPrices({
  localActions,
  onChainActions,
}: {
  localActions?: IHistoryDecodedAction[];
  onChainActions?: IHistoryDecodedAction[];
}) {
  if (!onChainActions?.length) {
    return { actions: onChainActions, updated: false };
  }

  let assetTransferActionIndex = 0;
  let updated = false;
  const localAssetTransferActions =
    getPrivateSendAssetTransferActions(localActions);
  const actions = onChainActions.map((action) => {
    const { assetTransfer } = action;
    if (!assetTransfer) {
      return action;
    }

    const localAssetTransfer =
      localAssetTransferActions[assetTransferActionIndex]?.assetTransfer;
    assetTransferActionIndex += 1;
    if (!localAssetTransfer) {
      return action;
    }

    const sendsResult = mergePrivateSendTransferPrices({
      localTransfers: localAssetTransfer.sends,
      onChainTransfers: assetTransfer.sends,
    });
    const receivesResult = mergePrivateSendTransferPrices({
      localTransfers: localAssetTransfer.receives,
      onChainTransfers: assetTransfer.receives,
    });
    if (!sendsResult.updated && !receivesResult.updated) {
      return action;
    }

    updated = true;
    return {
      ...action,
      assetTransfer: {
        ...assetTransfer,
        sends: sendsResult.transfers,
        receives: receivesResult.transfers,
      },
    };
  });

  return { actions, updated };
}

function getPrivateSendDisplayPriceKey({
  networkId,
  tokenAddress,
  isNative,
}: {
  networkId?: string;
  tokenAddress?: string;
  isNative?: boolean;
}) {
  if (!networkId) {
    return undefined;
  }
  if (isNative) {
    return `${networkId}:native`;
  }
  const normalizedTokenAddress =
    normalizePrivateSendTransferTokenId(tokenAddress);
  if (!normalizedTokenAddress) {
    return undefined;
  }
  return `${networkId}:${normalizedTokenAddress}`;
}

function getPrivateSendTargetPriceKey({
  accountId,
  networkId,
  tokenAddress,
  isNative,
}: IPrivateSendDisplayPriceTarget) {
  const displayPriceKey = getPrivateSendDisplayPriceKey({
    networkId,
    tokenAddress,
    isNative,
  });
  return displayPriceKey ? `${accountId}:${displayPriceKey}` : undefined;
}

function buildPrivateSendTransferDisplayPriceTarget({
  tx,
  transfer,
}: {
  tx: IAccountHistoryTx;
  transfer: IHistoryDecodedTransfer;
}): IPrivateSendDisplayPriceTarget | undefined {
  if (transfer.isNFT) {
    return undefined;
  }

  const accountId = tx.decodedTx.accountId;
  const networkId = transfer.networkId ?? tx.decodedTx.networkId;
  if (!accountId || !networkId) {
    return undefined;
  }

  const tokenAddress = transfer.tokenIdOnNetwork;
  return {
    accountId,
    networkId,
    tokenAddress,
    isNative: transfer.isNative || !tokenAddress,
  };
}

function buildPrivateSendNativeDisplayPriceTarget(
  tx: IAccountHistoryTx,
): IPrivateSendDisplayPriceTarget | undefined {
  const accountId = tx.decodedTx.accountId;
  const networkId = tx.decodedTx.networkId;
  if (!accountId || !networkId) {
    return undefined;
  }
  return {
    accountId,
    networkId,
    isNative: true,
  };
}

function collectPrivateSendTransfersFromActions(
  actions?: IHistoryDecodedAction[],
) {
  return (
    actions?.flatMap((action) => {
      const { assetTransfer } = action;
      return assetTransfer
        ? [...assetTransfer.sends, ...assetTransfer.receives]
        : [];
    }) ?? []
  );
}

function convertPrivateSendDisplayPrice({
  price,
  sourceCurrency,
  targetCurrency,
  currencyMap,
}: {
  price?: number | string;
  sourceCurrency?: string;
  targetCurrency: string;
  currencyMap: Record<string, ICurrencyItem>;
}) {
  const priceBN = getPrivateSendPositiveNumberValue(price);
  if (!priceBN) {
    return undefined;
  }

  const resolvedSourceCurrency = sourceCurrency || USD_CURRENCY_ID;
  if (resolvedSourceCurrency === targetCurrency) {
    return priceBN.toFixed();
  }

  const sourceCurrencyInfo = currencyMap[resolvedSourceCurrency];
  const targetCurrencyInfo = currencyMap[targetCurrency];
  const sourceRate = new BigNumber(sourceCurrencyInfo?.value ?? NaN);
  const targetRate = new BigNumber(targetCurrencyInfo?.value ?? NaN);
  if (!sourceRate.isFinite() || sourceRate.isZero() || !targetRate.isFinite()) {
    return undefined;
  }

  return priceBN.div(sourceRate).times(targetRate).toFixed();
}

function normalizePrivateSendHistoryAddress(address?: string) {
  const normalized = address?.trim();
  return normalized || '';
}

function isSamePrivateSendHistoryAddress(a?: string, b?: string) {
  const normalizedA = normalizePrivateSendHistoryAddress(a);
  const normalizedB = normalizePrivateSendHistoryAddress(b);
  if (!normalizedA || !normalizedB) {
    return false;
  }
  if (normalizedA === normalizedB) {
    return true;
  }
  const normalizedLowerA = normalizedA.toLowerCase();
  const normalizedLowerB = normalizedB.toLowerCase();
  if (normalizedLowerA.startsWith('0x') && normalizedLowerB.startsWith('0x')) {
    return normalizedLowerA === normalizedLowerB;
  }
  return false;
}

function getPrivateSendPayinAddressFromSwapHistory(
  swapHistory: ISwapTxHistory,
) {
  const payinAddress = isRecord(swapHistory.ctx)
    ? swapHistory.ctx.payinAddress
    : undefined;
  return typeof payinAddress === 'string'
    ? normalizePrivateSendHistoryAddress(payinAddress)
    : '';
}

function applyPrivateSendSwapHistoryRecipientToHistoryTx({
  tx,
  swapHistory,
}: {
  tx: IAccountHistoryTx;
  swapHistory: ISwapTxHistory;
}): IAccountHistoryTx {
  const payload = tx.decodedTx.payload;
  const privateSendPayload = payload?.privateSend ?? {};
  if (
    normalizePrivateSendHistoryAddress(privateSendPayload.originalRecipient)
  ) {
    return tx;
  }

  const receiver = normalizePrivateSendHistoryAddress(
    swapHistory.txInfo.receiver,
  );
  if (!payload || !receiver) {
    return tx;
  }

  const payinAddress = getPrivateSendPayinAddressFromSwapHistory(swapHistory);
  if (isSamePrivateSendHistoryAddress(receiver, payinAddress)) {
    return tx;
  }

  return {
    ...tx,
    decodedTx: {
      ...tx.decodedTx,
      payload: {
        ...payload,
        privateSend: {
          ...privateSendPayload,
          originalRecipient: receiver,
          ...(payinAddress && !privateSendPayload.payinAddress
            ? { payinAddress }
            : {}),
        },
      },
    },
  };
}

function mergePrivateSendLocalDecodedTxFields({
  localTx,
  onChainHistoryTx,
}: {
  localTx: IAccountHistoryTx;
  onChainHistoryTx: IAccountHistoryTx;
}): IAccountHistoryTx {
  if (!isPrivateSendAccountHistoryTx(localTx)) {
    return onChainHistoryTx;
  }

  const localPayload = localTx.decodedTx.payload;
  const localExtraInfo = localTx.decodedTx.extraInfo;
  const actionsResult = mergePrivateSendActionTransferPrices({
    localActions: localTx.decodedTx.actions,
    onChainActions: onChainHistoryTx.decodedTx.actions,
  });
  const outputActionsResult = mergePrivateSendActionTransferPrices({
    localActions: localTx.decodedTx.outputActions,
    onChainActions: onChainHistoryTx.decodedTx.outputActions,
  });
  if (
    !localPayload &&
    !localExtraInfo &&
    !actionsResult.updated &&
    !outputActionsResult.updated
  ) {
    return onChainHistoryTx;
  }

  return {
    ...onChainHistoryTx,
    decodedTx: {
      ...onChainHistoryTx.decodedTx,
      payload: mergePrivateSendPayloadFields({
        localPayload,
        onChainPayload: onChainHistoryTx.decodedTx.payload,
      }),
      extraInfo: mergePrivateSendExtraInfoFields({
        localExtraInfo,
        onChainExtraInfo: onChainHistoryTx.decodedTx.extraInfo,
      }),
      ...(actionsResult.updated ? { actions: actionsResult.actions } : {}),
      ...(outputActionsResult.updated
        ? { outputActions: outputActionsResult.actions }
        : {}),
    },
  };
}

// The indexer owns a tx's display label, but networks it cannot parse return an
// empty one. Replacing the local record with such an on-chain record drops the
// semantics the app already knew when it built the tx (Earn claim/redeem,
// internal swap), leaving both the history row and its details page with an
// empty title. Carry those local display fields over, but only when the indexer
// gave us nothing to show. Replacement linkage is local-only, so it is carried
// independently of the display-label branch below.
function getLocalReplacementFields({
  localTx,
  onChainHistoryTx,
}: {
  localTx: IAccountHistoryTx;
  onChainHistoryTx: IAccountHistoryTx;
}): Pick<
  IAccountHistoryTx,
  | 'replacedPrevId'
  | 'replacedNextId'
  | 'replacedType'
  | 'replacedMethod'
  | 'primeInfiniPayment'
> {
  // Replacement linkage is local-only metadata. The indexer response can
  // replace the local record after confirmation, so carry it forward when the
  // response does not provide an equivalent field. In particular, a cancel
  // replacement must remain distinguishable from the staking metadata it
  // inherits for pending-state guards.
  return {
    ...(localTx.primeInfiniPayment
      ? { primeInfiniPayment: localTx.primeInfiniPayment }
      : {}),
    ...(isNil(onChainHistoryTx.replacedPrevId) && !isNil(localTx.replacedPrevId)
      ? { replacedPrevId: localTx.replacedPrevId }
      : {}),
    ...(isNil(onChainHistoryTx.replacedNextId) && !isNil(localTx.replacedNextId)
      ? { replacedNextId: localTx.replacedNextId }
      : {}),
    ...(isNil(onChainHistoryTx.replacedType) && !isNil(localTx.replacedType)
      ? { replacedType: localTx.replacedType }
      : {}),
    ...(isNil(onChainHistoryTx.replacedMethod) && !isNil(localTx.replacedMethod)
      ? { replacedMethod: localTx.replacedMethod }
      : {}),
  };
}

export function mergeLocalTxDisplayFields({
  localTx,
  onChainHistoryTx,
}: {
  localTx: IAccountHistoryTx;
  onChainHistoryTx: IAccountHistoryTx;
}): IAccountHistoryTx {
  const localStakingInfo = localTx.stakingInfo;
  const localReplacementFields = getLocalReplacementFields({
    localTx,
    onChainHistoryTx,
  });
  const zcashPayment = mergeZcashLocalTransparentPayment({
    localTx,
    onChainHistoryTx,
  });
  if (zcashPayment !== onChainHistoryTx) {
    return { ...zcashPayment, ...localReplacementFields };
  }
  if (onChainHistoryTx.decodedTx.payload?.label) {
    return {
      ...onChainHistoryTx,
      ...localReplacementFields,
      ...(localStakingInfo && !onChainHistoryTx.stakingInfo
        ? { stakingInfo: localStakingInfo }
        : {}),
    };
  }

  const localTransfer = localTx.decodedTx.actions?.[0]?.assetTransfer;
  // stakingInfo also identifies a staking tx whose merged record no longer has
  // an assetTransfer action (the indexer parsed no transfers), so the label
  // survives every later refresh instead of only the first merge.
  const isInternalStaking = Boolean(
    localTransfer?.isInternalStaking || localStakingInfo,
  );
  const isInternalSwap = localTransfer?.isInternalSwap;
  if (!isInternalStaking && !isInternalSwap) {
    return { ...onChainHistoryTx, ...localReplacementFields };
  }

  // Keep local staking metadata even when the indexer already supplied a
  // display label. Borrow metadata-only actions such as setCollateral are
  // identified by these tags and otherwise disappear after confirmation.
  const preserveLocalStakingInfo =
    localStakingInfo && !onChainHistoryTx.stakingInfo
      ? { stakingInfo: localStakingInfo }
      : {};

  const internalStakingLabel = isInternalStaking
    ? localTransfer?.internalStakingLabel ||
      (localStakingInfo
        ? getStakingActionLabel({ stakingInfo: localStakingInfo })
        : undefined)
    : undefined;

  const mergeAction = (action: IDecodedTxAction): IDecodedTxAction => {
    if (action.assetTransfer) {
      return {
        ...action,
        assetTransfer: {
          ...action.assetTransfer,
          ...(isInternalStaking ? { isInternalStaking } : {}),
          ...(isInternalSwap ? { isInternalSwap } : {}),
          ...(internalStakingLabel ? { internalStakingLabel } : {}),
        },
      };
    }

    // The indexer parsed no transfers at all, so the tx renders as a function
    // call / unknown action instead. Those views read their own label field.
    if (!internalStakingLabel) {
      return action;
    }
    if (action.functionCall && !action.functionCall.functionName) {
      return {
        ...action,
        functionCall: {
          ...action.functionCall,
          functionName: internalStakingLabel,
        },
      };
    }
    if (action.unknownAction && !action.unknownAction.label) {
      return {
        ...action,
        unknownAction: {
          ...action.unknownAction,
          label: internalStakingLabel,
        },
      };
    }
    return action;
  };

  return {
    ...onChainHistoryTx,
    ...localReplacementFields,
    ...preserveLocalStakingInfo,
    decodedTx: {
      ...onChainHistoryTx.decodedTx,
      actions: onChainHistoryTx.decodedTx.actions.map((action, index) =>
        index === 0 ? mergeAction(action) : action,
      ),
    },
  };
}

// Sentinel value stored inside a merge-derive opaque cursor map to mark a
// deriveType that has finished paginating. Future pages skip it entirely
// instead of issuing a request that would just return an empty page.
const MERGE_DERIVE_EXHAUSTED = '__exhausted__' as const;

@backgroundClass()
class ServiceHistory extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
    // Clear the BTC replace-state memo on critical memory pressure;
    // pending-tx state in simpleDb is the authoritative source and
    // does not need an in-process cache.
    appEventBus.on(EAppEventBusNames.MemoryPressureWarning, (event) => {
      if (event.level !== 'critical') return;
      this.memoizedFetchBtcReplaceState.clear();
    });
  }

  private async attachSwapHistoryForDisplay(
    txs: IAccountHistoryTx[],
    privateSendOnly = false,
  ): Promise<IAccountHistoryTx[]> {
    if (
      !txs.some(
        (tx) =>
          isPrivateSendAccountHistoryTx(tx) ||
          (!privateSendOnly && hasIndexedTokenTransfers(tx)),
      )
    )
      return txs;
    let swapHistories: ISwapTxHistory[];
    try {
      swapHistories =
        await this.backgroundApi.simpleDb.swapHistory.getSwapHistoryList();
    } catch {
      return txs;
    }
    const completed = privateSendOnly
      ? []
      : swapHistories.filter(
          (order) =>
            order.status === ESwapTxHistoryStatus.SUCCESS &&
            !isPrivateSendSwapHistoryItem(order),
        );
    const privateSendSwapHistoryBySource = new Map<string, ISwapTxHistory>();
    swapHistories.forEach((item) => {
      if (!isPrivateSendSwapHistoryItem(item)) return;
      const sender = item.accountInfo?.sender;
      const key = getPrivateSendHistorySourceKey({
        accountId: sender?.accountId,
        networkId: sender?.networkId,
        txId: item.txInfo.txId,
      });
      if (!key) return;
      const current = privateSendSwapHistoryBySource.get(key);
      if (!current || shouldPreferPrivateSendSwapHistory(item, current)) {
        privateSendSwapHistoryBySource.set(key, item);
      }
    });

    return txs.map((tx) => {
      if (!isPrivateSendAccountHistoryTx(tx)) {
        return completed.length && hasIndexedTokenTransfers(tx)
          ? applyCompletedSwapSnapshot(tx, completed)
          : tx;
      }

      const { accountId, networkId, txid: txId } = tx.decodedTx;
      const key = getPrivateSendHistorySourceKey({
        accountId,
        networkId,
        txId,
      });
      const swapHistory = key
        ? privateSendSwapHistoryBySource.get(key)
        : undefined;
      if (!swapHistory) {
        return this.clearHistoryTxDisplayStatus(tx);
      }
      const txWithSwapHistoryRecipient =
        applyPrivateSendSwapHistoryRecipientToHistoryTx({
          tx,
          swapHistory,
        });

      const displayStatus = getPrivateSendHistoryDisplayStatus({
        historyTx: txWithSwapHistoryRecipient,
        swapHistory,
      });

      if (!displayStatus || displayStatus === tx.decodedTx.status) {
        return this.clearHistoryTxDisplayStatus(txWithSwapHistoryRecipient);
      }

      return {
        ...txWithSwapHistoryRecipient,
        displayStatus,
        displayStatusSource: 'privateSendOrder',
      };
    });
  }

  private async attachPrivateSendDisplayPrices({
    txs,
    targetCurrency,
    currencyMap: rawCurrencyMap,
  }: {
    txs: IAccountHistoryTx[];
    targetCurrency?: string;
    currencyMap?: Record<string, ICurrencyItem>;
  }): Promise<IAccountHistoryTx[]> {
    const privateSendTxs = txs.filter((tx) =>
      isPrivateSendAccountHistoryTx(tx),
    );
    if (!privateSendTxs.length || !targetCurrency) {
      return txs;
    }
    const currencyMap = await this.resolveCurrencyMap(rawCurrencyMap);
    if (!currencyMap) {
      return txs;
    }

    const groupedTargets = new Map<
      string,
      Map<string, IPrivateSendDisplayPriceTarget>
    >();
    const addTarget = (target?: IPrivateSendDisplayPriceTarget) => {
      if (!target) {
        return;
      }
      const priceKey = getPrivateSendTargetPriceKey(target);
      if (!priceKey) {
        return;
      }
      const groupKey = `${target.accountId}:${target.networkId}`;
      const group = groupedTargets.get(groupKey) ?? new Map();
      group.set(priceKey, target);
      groupedTargets.set(groupKey, group);
    };

    privateSendTxs.forEach((tx) => {
      [
        ...collectPrivateSendTransfersFromActions(tx.decodedTx.actions),
        ...collectPrivateSendTransfersFromActions(tx.decodedTx.outputActions),
      ].forEach((transfer) => {
        addTarget(buildPrivateSendTransferDisplayPriceTarget({ tx, transfer }));
      });

      if (getPrivateSendPositiveNumberValue(tx.decodedTx.totalFeeInNative)) {
        addTarget(buildPrivateSendNativeDisplayPriceTarget(tx));
      }
    });

    const priceMap = new Map<string, string>();
    await Promise.all(
      [...groupedTargets.values()].map(async (group) => {
        const targets = [...group.values()];
        const firstTarget = targets[0];
        if (!firstTarget) {
          return;
        }
        const { accountId, networkId } = firstTarget;
        try {
          const resolvedTargets = await Promise.all(
            targets.map(async (target) => {
              let tokenAddress = target.tokenAddress;
              if (target.isNative || !tokenAddress) {
                tokenAddress =
                  await this.backgroundApi.serviceToken.getNativeTokenAddress({
                    networkId,
                  });
              }
              return target.isNative || tokenAddress
                ? { ...target, tokenAddress: tokenAddress ?? '' }
                : undefined;
            }),
          );
          const validTargets = resolvedTargets.filter(
            (
              target,
            ): target is IPrivateSendDisplayPriceTarget & {
              tokenAddress: string;
            } => !!target && (target.isNative || !!target.tokenAddress),
          );
          if (!validTargets.length) {
            return;
          }

          const uniqueTokenAddresses = [
            ...new Set(validTargets.map((target) => target.tokenAddress)),
          ];
          const tokenDetails =
            await this.backgroundApi.serviceToken.fetchTokensDetails({
              accountId,
              networkId,
              contractList: uniqueTokenAddresses,
            });
          const tokenDetailsByAddress = new Map<
            string,
            (typeof tokenDetails)[number]
          >();
          tokenDetails.forEach((tokenDetail) => {
            const address = tokenDetail.info.address;
            if (address) {
              tokenDetailsByAddress.set(address.toLowerCase(), tokenDetail);
            }
          });

          uniqueTokenAddresses.forEach((tokenAddress, index) => {
            const tokenAddressKey = tokenAddress.toLowerCase();
            const tokenDetail =
              tokenDetailsByAddress.get(tokenAddressKey) ?? tokenDetails[index];
            const price = convertPrivateSendDisplayPrice({
              price: tokenDetail?.price,
              sourceCurrency: tokenDetail?.currency ?? USD_CURRENCY_ID,
              targetCurrency,
              currencyMap,
            });
            if (!price) {
              return;
            }
            validTargets
              .filter(
                (target) =>
                  target.tokenAddress.toLowerCase() === tokenAddressKey,
              )
              .forEach((target) => {
                const priceKey = getPrivateSendTargetPriceKey(target);
                if (priceKey) {
                  priceMap.set(priceKey, price);
                }
              });
          });
        } catch {
          // Display-price repair is best effort; unknown is better than stale.
        }
      }),
    );

    return txs.map((tx) => {
      if (!isPrivateSendAccountHistoryTx(tx)) {
        return tx;
      }

      const priced = mapHistoryTransfers(tx, (transfer) => {
        const target = buildPrivateSendTransferDisplayPriceTarget({
          tx,
          transfer,
        });
        const key = target && getPrivateSendTargetPriceKey(target);
        const price = key ? priceMap.get(key) : undefined;
        return price === transfer.price ? transfer : { ...transfer, price };
      });
      const nativeTarget = buildPrivateSendNativeDisplayPriceTarget(tx);
      const nativePriceKey = nativeTarget
        ? getPrivateSendTargetPriceKey(nativeTarget)
        : undefined;
      const nativePrice = nativePriceKey
        ? priceMap.get(nativePriceKey)
        : undefined;
      const totalFeeInNativeBN = getPrivateSendPositiveNumberValue(
        tx.decodedTx.totalFeeInNative,
      );
      const totalFeeFiatValue =
        totalFeeInNativeBN && nativePrice
          ? totalFeeInNativeBN.times(nativePrice).toFixed()
          : undefined;
      const shouldUpdateFeeFiatValue =
        tx.decodedTx.totalFeeFiatValue !== totalFeeFiatValue;

      if (priced === tx && !shouldUpdateFeeFiatValue) {
        return tx;
      }

      return {
        ...tx,
        decodedTx: {
          ...priced.decodedTx,
          totalFeeFiatValue,
        },
      };
    });
  }

  private clearHistoryTxDisplayStatus(tx: IAccountHistoryTx) {
    if (!tx.displayStatus && !tx.displayStatusSource) {
      return tx;
    }
    const { displayStatus, displayStatusSource, ...rest } = tx;
    return rest;
  }

  private isSameScopedHistoryTx(a: IAccountHistoryTx, b: IAccountHistoryTx) {
    if (
      a.decodedTx.networkId &&
      b.decodedTx.networkId &&
      a.decodedTx.networkId !== b.decodedTx.networkId
    ) {
      return false;
    }
    if (
      a.decodedTx.accountId &&
      b.decodedTx.accountId &&
      a.decodedTx.accountId !== b.decodedTx.accountId
    ) {
      return false;
    }
    if (
      a.decodedTx.owner &&
      b.decodedTx.owner &&
      a.decodedTx.owner.toLowerCase() !== b.decodedTx.owner.toLowerCase()
    ) {
      return false;
    }
    if (
      a.decodedTx.xpub &&
      b.decodedTx.xpub &&
      a.decodedTx.xpub !== b.decodedTx.xpub
    ) {
      return false;
    }

    if (
      a.id === b.id ||
      (!!a.originalId && a.originalId === b.id) ||
      (!!b.originalId && b.originalId === a.id) ||
      (!!a.originalId && a.originalId === b.originalId)
    ) {
      return true;
    }

    const aTxIds = [a.decodedTx.txid, a.decodedTx.originalTxId].filter(
      (txId): txId is string => !!txId,
    );
    const bTxIds = new Set(
      [b.decodedTx.txid, b.decodedTx.originalTxId].filter(
        (txId): txId is string => !!txId,
      ),
    );

    return aTxIds.some((txId) => bTxIds.has(txId));
  }

  private async _resolveHistoryRequestParams(
    params: IFetchAccountHistoryParams,
  ): Promise<IFetchAccountHistoryParams> {
    // AllNetworks aggregates server-side and does not accept the new pagination
    // contract — keep its request body untouched.
    if (networkUtils.isAllNetwork({ networkId: params.networkId })) {
      return params;
    }
    // First-page callers omit `page`; the new contract requires page=1 so the
    // backend can route consistently. Load-more callers already set page>1.
    const resolved: IFetchAccountHistoryParams =
      typeof params.page === 'number' ? params : { ...params, page: 1 };
    if (resolved.minTimestampMs || resolved.maxTimestampMs) {
      return resolved;
    }
    let network;
    try {
      network = await this.backgroundApi.serviceNetwork.getNetwork({
        networkId: resolved.networkId,
      });
    } catch {
      network = undefined;
    }
    // Indexer-backed chains (only EVM-like presets opt-in via
    // `backendIndex: true`) paginate without a time window. Everything else —
    // explicit `false`, or undefined — is treated as non-indexer so RPC-based
    // scans stay bounded by a 6-month window.
    if (network?.backendIndex === true) {
      return resolved;
    }
    const now = Date.now();
    return {
      ...resolved,
      minTimestampMs: now - HISTORY_TIME_RANGE_MS,
      maxTimestampMs: now,
    };
  }

  private _isHistoryLoadMoreParams(
    params: IFetchAccountHistoryParams,
  ): boolean {
    if (networkUtils.isAllNetwork({ networkId: params.networkId })) {
      return false;
    }
    if (typeof params.cursor === 'string' && params.cursor.length > 0) {
      return true;
    }
    if (typeof params.page === 'number' && params.page > 1) return true;
    return false;
  }

  // Opaque cursor for merge-derive aggregation: a JSON-encoded map from
  // deriveType to that deriveType's per-chain cursor (or '__exhausted__' once
  // the deriveType has run out of pages). The hook treats the whole string as
  // an opaque token; only this service encodes/decodes it.
  private _decodeMergeDeriveCursor(
    cursor: string | undefined,
  ): Record<string, string | typeof MERGE_DERIVE_EXHAUSTED> {
    if (!cursor) return {};
    try {
      const parsed = JSON.parse(cursor) as Record<string, string>;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // fall through — a malformed cursor is treated as a first-page request.
    }
    return {};
  }

  private _encodeMergeDeriveCursor(
    cursorMap: Record<string, string | typeof MERGE_DERIVE_EXHAUSTED>,
  ): string | undefined {
    const entries = Object.entries(cursorMap);
    if (entries.length === 0) return undefined;
    const hasAny = entries.some(([, v]) => v !== MERGE_DERIVE_EXHAUSTED);
    if (!hasAny) return undefined;
    return JSON.stringify(cursorMap);
  }

  private async resolveCurrencyMap(
    currencyMap?: Record<string, ICurrencyItem>,
  ): Promise<Record<string, ICurrencyItem> | undefined> {
    if (currencyMap) {
      return currencyMap;
    }
    try {
      return (await currencyPersistAtom.get())?.currencyMap;
    } catch {
      return undefined;
    }
  }

  private async _fetchMoreAccountHistory(params: IFetchAccountHistoryParams) {
    const {
      accountId,
      networkId,
      filterScam,
      filterLowValue,
      sourceCurrency,
      targetCurrency,
      currencyMap: rawCurrencyMap,
    } = params;
    let dbAccount;
    try {
      dbAccount = await this.backgroundApi.serviceAccount.getDBAccount({
        accountId,
      });
    } catch {
      dbAccount = undefined;
    }
    const [accountAddress, xpub] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        dbAccount,
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountXpub({
        dbAccount,
        accountId,
        networkId,
      }),
    ]);

    const onChainResult = await this.fetchAccountOnChainHistory({
      ...params,
      isAllNetworks: false,
      isManualRefresh: false,
      accountAddress,
      xpub,
    });

    const currencyMap =
      rawCurrencyMap ??
      (filterLowValue && onChainResult.txs.length > 0
        ? await this.resolveCurrencyMap()
        : undefined);
    const filtered = filterHistoryTxs({
      txs: await this.convertTxsToDisplayCurrency({
        txs: onChainResult.txs,
        displayCurrency: sourceCurrency,
        currencyMap,
      }),
      sourceCurrency,
      targetCurrency,
      currencyMap,
      filterScam,
      filterLowValue,
    });
    const txsWithPrivateSendDisplayStatus =
      await this.attachSwapHistoryForDisplay(filtered);
    const txsWithPrivateSendDisplayPrices =
      await this.attachPrivateSendDisplayPrices({
        txs: txsWithPrivateSendDisplayStatus,
        targetCurrency: sourceCurrency,
        currencyMap,
      });

    // Load-more is single-network (the AllNetworks branch never reaches here),
    // so resolve the logo once and stamp every tx instead of per-tx fetching.
    const logoNetwork = await this.backgroundApi.serviceNetwork.getNetwork({
      networkId,
    });
    for (const tx of txsWithPrivateSendDisplayPrices) {
      tx.decodedTx.networkLogoURI = logoNetwork.logoURI;
    }

    return {
      hasMoreOnChainHistory: !!onChainResult.hasMore,
      next: onChainResult.next,
      // Indexer chains feed `next` back as `maxTimestampMs` (a strictly
      // decreasing ms timestamp); non-indexer chains treat `next` as opaque.
      // Surface this so the UI hook can pick the right cursor-advancement rule.
      isIndexer: !!onChainResult.isIndexer,
      accounts: [] as IAllNetworkAccountInfo[],
      allAccounts: [] as IAllNetworkAccountInfo[],
      txs: txsWithPrivateSendDisplayPrices,
      addressMap: onChainResult.addressMap,
      accountsWithChangedPendingTxs: [] as {
        accountId: string;
        networkId: string;
      }[],
      accountsWithChangedConfirmedTxs: [] as {
        accountId: string;
        networkId: string;
      }[],
      accountsWithChangedTxs: [] as { accountId: string; networkId: string }[],
      accountsWithCompletedDeFiPortfolioTxs: [] as {
        accountId: string;
        networkId: string;
      }[],
    };
  }

  // Cached rows keep the fiat snapshot of the currency they were fetched in.
  // Bring them to the caller's display currency, which is the current setting
  // when the caller names none (OK-67171).
  // The result is a copy for display: a row whose rate is missing loses its
  // fiat values in it, while the cached row keeps them. A caller that saves
  // the result passes `hideUnconvertible: false` to get such a row as stored.
  private async convertTxsToDisplayCurrency({
    txs,
    displayCurrency,
    currencyMap,
    hideUnconvertible = true,
  }: {
    txs: IAccountHistoryTx[];
    displayCurrency?: string;
    currencyMap?: Record<string, ICurrencyItem>;
    hideUnconvertible?: boolean;
  }): Promise<IAccountHistoryTx[]> {
    if (!txs.some((tx) => tx.fiatCurrency)) {
      return txs;
    }
    return convertHistoryTxsFiatCurrency({
      txs,
      targetCurrency:
        displayCurrency ?? (await settingsPersistAtom.get()).currencyInfo.id,
      currencyMap: currencyMap ?? (await currencyPersistAtom.get()).currencyMap,
      hideUnconvertible,
    });
  }

  // Local history is cached per network + address/xpub and shared by every
  // account that resolves to the same address (e.g. a watch-only account later
  // re-imported as an HD account). Cached txs keep whatever accountId was
  // current when they were saved, so normalize them to the requesting accountId
  // before they surface — otherwise a stale (possibly deleted) accountId leaks
  // into the UI and downstream per-account checks. Single-account paths only;
  // all-networks intentionally keeps each sub-account's own accountId.
  private _normalizeLocalTxsAccountId({
    txs,
    accountId,
  }: {
    txs: IAccountHistoryTx[];
    accountId: string;
  }): IAccountHistoryTx[] {
    return txs.map((tx) =>
      tx.decodedTx.accountId === accountId
        ? tx
        : { ...tx, decodedTx: { ...tx.decodedTx, accountId } },
    );
  }

  @backgroundMethod()
  public async fetchAccountHistory(params: IFetchAccountHistoryParams) {
    const resolvedParams = await this._resolveHistoryRequestParams(params);
    if (this._isHistoryLoadMoreParams(resolvedParams)) {
      return this._fetchMoreAccountHistory(resolvedParams);
    }
    const {
      accountId,
      networkId,
      tokenIdOnNetwork,
      filterScam,
      filterLowValue,
      sourceCurrency,
      targetCurrency,
      currencyMap: rawCurrencyMap,
      excludeTestNetwork,
      limit: _limit,
    } = resolvedParams;
    let currencyMap = rawCurrencyMap;
    let dbAccount;
    try {
      dbAccount = await this.backgroundApi.serviceAccount.getDBAccount({
        accountId,
      });
    } catch (_error) {
      dbAccount = undefined;
    }
    const [accountAddress, xpub] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        dbAccount,
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountXpub({
        dbAccount,
        accountId,
        networkId,
      }),
    ]);

    const normalizeLocalTxsAccountId = (txsToNormalize: IAccountHistoryTx[]) =>
      this._normalizeLocalTxsAccountId({ txs: txsToNormalize, accountId });

    const isAllNetworks = networkUtils.isAllNetwork({ networkId });

    let onChainHistoryTxs: IAccountHistoryTx[] = [];
    let localHistoryConfirmedTxs: IAccountHistoryTx[] = [];
    let localHistoryPendingTxs: IAccountHistoryTx[] = [];
    let accounts: IAllNetworkAccountInfo[] = [];
    let allAccounts: IAllNetworkAccountInfo[] = [];

    if (isAllNetworks) {
      const resp =
        await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
          {
            accountId,
            networkId,
            excludeTestNetwork,
          },
        );
      accounts = resp.accountsInfo;
      allAccounts = resp.allAccountsInfo;
    }

    // 1. Get the locally pending transactions

    if (isAllNetworks) {
      const allNetworksParams = accounts.map((account) => ({
        networkId: account.networkId,
        accountAddress: account.apiAddress,
        xpub: account.accountXpub,
      }));

      localHistoryPendingTxs =
        await this.getAccountsLocalHistoryPendingTxs(allNetworksParams);
    } else {
      localHistoryPendingTxs = normalizeLocalTxsAccountId(
        await this.getAccountLocalHistoryPendingTxs({
          networkId,
          accountAddress,
          xpub,
          tokenIdOnNetwork,
        }),
      );
    }

    // 2. Check if the locally pending transactions have been confirmed

    // Confirmed transactions
    let confirmedTxs: IAccountHistoryTx[] = [];
    // Transactions still in pending status
    let pendingTxs: IAccountHistoryTx[] = [];
    const accountsWithCompletedDeFiPortfolioTxs: {
      accountId: string;
      networkId: string;
    }[] = [];
    const addCompletedDeFiPortfolioTxAccount = (item: {
      accountId: string;
      networkId: string;
    }) => {
      if (
        !accountsWithCompletedDeFiPortfolioTxs.some(
          (account) =>
            account.accountId === item.accountId &&
            account.networkId === item.networkId,
        )
      ) {
        accountsWithCompletedDeFiPortfolioTxs.push(item);
      }
    };

    // The server prices each detail's fee in the request currency. Name one
    // currency for the whole poll, so the confirmed rows built from these
    // details can be brought to it whatever the setting does meanwhile.
    const detailCurrency = (await settingsPersistAtom.get()).currencyInfo.id;

    // Fetch details of locally pending transactions
    const onChainHistoryTxsDetails = await promiseAllSettledEnhanced(
      localHistoryPendingTxs.map(
        (tx) => async () =>
          this.fetchHistoryTxDetails({
            accountId: tx.decodedTx.accountId,
            networkId: tx.decodedTx.networkId,
            txid: tx.decodedTx.txid,
            requestCurrency: detailCurrency,
            // the locally built decoded tx carries the complete input/output
            // set, so detail polling can narrow vault extra params to the
            // addresses this tx actually involves
            txInvolvedAddresses: collectDecodedTxInvolvedAddresses({
              decodedTx: tx.decodedTx,
            }),
            privacyChainPoolId: await this.getBackendPrivacyChainPoolId(tx),
          }),
      ),
      { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
    );

    for (const localHistoryPendingTx of localHistoryPendingTxs) {
      const confirmedTx = onChainHistoryTxsDetails.find(
        (txDetails) =>
          localHistoryPendingTx.decodedTx.txid === txDetails?.data.tx &&
          (txDetails.data.status === EOnChainHistoryTxStatus.Success ||
            txDetails.data.status === EOnChainHistoryTxStatus.Failed),
      );

      if (confirmedTx) {
        const confirmedTxNetworkId = localHistoryPendingTx.decodedTx.networkId;
        const vaultSettings =
          await this.backgroundApi.serviceNetwork.getVaultSettings({
            networkId: confirmedTxNetworkId,
          });
        let fixedLocalHistoryId: string | undefined;
        const remoteTxId = confirmedTx.data.eventId || confirmedTx.data.tx;
        // If the vault uses the remote transaction ID, the local transaction ID needs to be fixed, like Ton
        if (vaultSettings.useRemoteTxId) {
          const confirmedTxAccountAddress =
            await this.backgroundApi.serviceAccount.getAccountAddressForApi({
              accountId: localHistoryPendingTx.decodedTx.accountId,
              networkId: confirmedTxNetworkId,
            });
          fixedLocalHistoryId = accountUtils.buildLocalHistoryId({
            networkId: localHistoryPendingTx.decodedTx.networkId,
            accountAddress: confirmedTxAccountAddress,
            txid: remoteTxId,
          });
        }
        // A pending row cached across a currency switch still carries the
        // currency it was built in, while the detail fee is priced in the
        // detail currency. Bring the row to that currency before the fee is
        // merged, so the confirmed row holds one currency and its fee is not
        // converted a second time on read (OK-67171).
        const [pendingTxInDetailCurrency] =
          await this.convertTxsToDisplayCurrency({
            txs: [localHistoryPendingTx],
            displayCurrency: detailCurrency,
            currencyMap,
            hideUnconvertible: false,
          });
        // This row is saved. With a rate missing it stays in its own currency
        // and takes no detail fiat fee, so the saved row still holds one
        // currency and is converted on a later read.
        const isPendingTxInDetailCurrency =
          !pendingTxInDetailCurrency.fiatCurrency ||
          pendingTxInDetailCurrency.fiatCurrency === detailCurrency;
        const confirmedFeeInNative = isNil(confirmedTx.data.gasFee)
          ? localHistoryPendingTx.decodedTx.totalFeeInNative
          : confirmedTx.data.gasFee;
        confirmedTxs.push({
          ...pendingTxInDetailCurrency,
          fiatCurrency: isPendingTxInDetailCurrency
            ? detailCurrency
            : pendingTxInDetailCurrency.fiatCurrency,
          originalId: localHistoryPendingTx.id,
          id: vaultSettings.useRemoteTxId
            ? fixedLocalHistoryId || localHistoryPendingTx.id
            : localHistoryPendingTx.id,
          decodedTx: {
            ...pendingTxInDetailCurrency.decodedTx,
            txid: vaultSettings.useRemoteTxId
              ? remoteTxId
              : localHistoryPendingTx.decodedTx.txid,
            originalTxId: localHistoryPendingTx.decodedTx.originalTxId,
            status:
              confirmedTx?.data.status === EOnChainHistoryTxStatus.Success
                ? EDecodedTxStatus.Confirmed
                : EDecodedTxStatus.Failed,
            totalFeeInNative: confirmedFeeInNative,
            protocolFeeInNative:
              confirmedTx.data.protocolFeeInNative ??
              pendingTxInDetailCurrency.decodedTx.protocolFeeInNative,
            // A row that cannot take the detail fiat fee prices the fee
            // actually paid from its own snapshot. The pending fiat value was
            // priced with the estimated fee, so it is scaled to the paid one
            // rather than saved as the fiat value of a fee it does not match.
            totalFeeFiatValue:
              isPendingTxInDetailCurrency &&
              !isNil(confirmedTx.data.gasFeeFiatValue)
                ? confirmedTx.data.gasFeeFiatValue
                : scaleFeeFiatValueToNativeFee({
                    feeFiatValue:
                      pendingTxInDetailCurrency.decodedTx.totalFeeFiatValue,
                    feeInNative:
                      localHistoryPendingTx.decodedTx.totalFeeInNative,
                    nextFeeInNative: confirmedFeeInNative,
                  }),
            isFinal: true,
          },
        });
      } else {
        pendingTxs.push(localHistoryPendingTx);
      }
    }

    // Chains where a broadcast tx can expire without ever landing (Solana
    // blockhash expiry, OK-63381) report those pending txs as dropped so they
    // leave the pending bucket instead of showing as confirming until the
    // user clears them by hand.
    const droppedPendingTxs = await this.getDroppedPendingTxs({ pendingTxs });
    if (droppedPendingTxs.length) {
      const droppedTxIds = new Set(droppedPendingTxs.map((tx) => tx.id));
      pendingTxs = pendingTxs.filter((tx) => !droppedTxIds.has(tx.id));
      confirmedTxs.push(
        ...droppedPendingTxs.map((tx) => ({
          ...tx,
          originalId: tx.id,
          decodedTx: {
            ...tx.decodedTx,
            status: EDecodedTxStatus.Dropped,
            isFinal: true,
          },
        })),
      );
    }

    // Notify subscribers (e.g. DeFi scheduler) that locally-pending txs
    // submitted by this app have just transitioned to confirmed/failed.
    // Resolve indexedAccountId so UI subscribers in All Networks mode (where
    // the active account.id may not share a walletId with the tx's per-
    // network accountId) can do a reliable equality match.
    for (const tx of confirmedTxs) {
      const txAccountId = tx.decodedTx.accountId;
      const txDBAccount =
        await this.backgroundApi.serviceAccount.getDBAccountSafe({
          accountId: txAccountId,
        });
      const knownPerpsDepositOrder = await findKnownPerpsDepositOrderTx({
        txid: tx.decodedTx.txid,
        originalTxId: tx.decodedTx.originalTxId,
      });
      const isPerpsDepositTx =
        isHyperliquidDirectDepositTx(tx.decodedTx) ||
        Boolean(knownPerpsDepositOrder);
      let txAccountAddress: string | undefined;
      let txDeriveType: string | IAccountDeriveTypes | undefined;
      if (isPerpsDepositTx) {
        const txAccountInfo = [...accounts, ...allAccounts].find(
          (account) =>
            account.accountId === txAccountId &&
            account.networkId === tx.decodedTx.networkId,
        );
        txAccountAddress = txAccountInfo?.apiAddress;
        if (!txAccountAddress) {
          try {
            txAccountAddress =
              await this.backgroundApi.serviceAccount.getAccountAddressForApi({
                accountId: txAccountId,
                networkId: tx.decodedTx.networkId,
              });
          } catch {
            txAccountAddress = undefined;
          }
        }
        const parsedTxAccountId = accountUtils.parseAccountId({
          accountId: txAccountId,
        });
        const normalizedTxDeriveType = accountUtils.normalizeDeriveType(
          parsedTxAccountId.idSuffix ?? '',
        );
        txDeriveType =
          txAccountInfo?.deriveType ??
          normalizedTxDeriveType ??
          (parsedTxAccountId.idSuffix ? undefined : 'default');
      }
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: txAccountId,
        indexedAccountId: txDBAccount?.indexedAccountId,
        accountAddress: txAccountAddress,
        deriveType: txDeriveType,
        perpsAccountId: knownPerpsDepositOrder?.accountId,
        perpsIndexedAccountId: knownPerpsDepositOrder?.indexedAccountId,
        perpsAccountAddress: knownPerpsDepositOrder?.perpsAccountAddress,
        perpsDeriveType: knownPerpsDepositOrder?.perpsDeriveType,
        networkId: tx.decodedTx.networkId,
        txid: tx.decodedTx.txid,
        status: tx.decodedTx.status,
        isPerpsDepositTx,
      });
      if (knownPerpsDepositOrder?.keepForHistoryConfirmation) {
        await clearHistoryConsumedPerpsDepositOrderTx({
          txid: tx.decodedTx.txid,
          originalTxId: tx.decodedTx.originalTxId,
        });
      }
    }

    // 3. Get the locally confirmed transactions
    if (isAllNetworks) {
      const allNetworksParams = accounts.map((account) => ({
        networkId: account.networkId,
        accountAddress: account.apiAddress,
        xpub: account.accountXpub,
      }));

      localHistoryConfirmedTxs =
        await this.getAccountsLocalHistoryConfirmedTxs(allNetworksParams);
    } else {
      localHistoryConfirmedTxs = normalizeLocalTxsAccountId(
        await this.getAccountLocalHistoryConfirmedTxs({
          networkId,
          accountAddress,
          xpub,
          tokenIdOnNetwork,
        }),
      );
    }

    // 4. Fetch the on-chain history
    const {
      txs,
      addressMap,
      hasMore: hasMoreOnChainHistory,
      next,
      isIndexer: isIndexerChain,
    } = await this.fetchAccountOnChainHistory({
      ...resolvedParams,
      isAllNetworks,
      accountAddress,
      xpub,
    });
    onChainHistoryTxs = txs;

    const privateSendDisplayStatusTxs = await this.attachSwapHistoryForDisplay(
      unionBy(
        [...confirmedTxs, ...localHistoryConfirmedTxs, ...onChainHistoryTxs],
        (tx) => tx.id,
      ),
      true,
    );
    const privateSendDisplayStatusTxById = new Map(
      privateSendDisplayStatusTxs
        .filter((tx) => isPrivateSendAccountHistoryTx(tx))
        .map((tx) => [tx.id, tx]),
    );
    const withPrivateSendDisplayStatus = (txsToMap: IAccountHistoryTx[]) =>
      txsToMap.map((tx) => privateSendDisplayStatusTxById.get(tx.id) ?? tx);

    confirmedTxs = withPrivateSendDisplayStatus(confirmedTxs);
    localHistoryConfirmedTxs = withPrivateSendDisplayStatus(
      localHistoryConfirmedTxs,
    );
    onChainHistoryTxs = withPrivateSendDisplayStatus(onChainHistoryTxs);

    // 5. Merge the just-confirmed transactions, locally confirmed transactions, and on-chain history

    // Merge the locally confirmed transactions and the just-confirmed transactions
    const mergedConfirmedTxs = unionBy(
      [...confirmedTxs, ...localHistoryConfirmedTxs],
      (tx) => tx.id,
    );

    // Merge the merged confirmed transactions with the on-chain history

    let finalPendingTxs: IAccountHistoryTx[] = [];
    let confirmedTxsToSave: IAccountHistoryTx[] = [];

    if (isAllNetworks) {
      const allNetworksParams = (
        await promiseAllSettledEnhanced(
          accounts.map((account) => async () => {
            const filteredPendingTxs = pendingTxs.filter((tx) =>
              isAccountCompatibleWithTx({ account, tx }),
            );
            let pendingTxsToModify: IAccountHistoryTx[] = [];
            try {
              pendingTxsToModify = await this.getPendingTxsToModify({
                accountId: account.accountId,
                networkId: account.networkId,
                pendingTxs: filteredPendingTxs,
              });
            } catch (error) {
              console.error(
                `Failed to get pendingTxsToUpdate for account ${account.accountId}:`,
                error,
              );
              pendingTxsToModify = [];
            }
            return {
              networkId: account.networkId,
              accountAddress: account.apiAddress,
              xpub: account.accountXpub,
              pendingTxs: filteredPendingTxs,
              confirmedTxs: mergedConfirmedTxs.filter((tx) =>
                isAccountCompatibleWithTx({ account, tx }),
              ),
              onChainHistoryTxs: onChainHistoryTxs.filter((tx) =>
                isAccountCompatibleWithTx({ account, tx }),
              ),
              pendingTxsToModify,
            };
          }),
          { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
        )
      ).filter(Boolean);

      const updateResult =
        await this.batchUpdateLocalHistoryTxs(allNetworksParams);
      finalPendingTxs = updateResult.allFinalPendingTxs;
      confirmedTxsToSave = updateResult.allConfirmedTxsToSave;
      onChainHistoryTxs = updateResult.allMergedOnChainHistoryTxs;
    } else {
      let pendingTxsToModify: IAccountHistoryTx[] = [];
      try {
        pendingTxsToModify = await this.getPendingTxsToModify({
          accountId,
          networkId,
          pendingTxs,
        });
      } catch (error) {
        console.error(
          `Failed to get pendingTxsToUpdate for account ${accountId}:`,
          error,
        );
        pendingTxsToModify = [];
      }

      const updateResult = await this.batchUpdateLocalHistoryTxs([
        {
          accountAddress,
          xpub,
          networkId,
          pendingTxs,
          confirmedTxs: mergedConfirmedTxs,
          onChainHistoryTxs,
          pendingTxsToModify,
        },
      ]);
      finalPendingTxs = updateResult.allFinalPendingTxs;
      confirmedTxsToSave = updateResult.allConfirmedTxsToSave;
      onChainHistoryTxs = updateResult.allMergedOnChainHistoryTxs;
    }

    const confirmedRevocations = confirmedTxs.filter(
      ({ decodedTx }) =>
        decodedTx.txParseType === EParseTxType.RevokeDelegation,
    );
    if (confirmedRevocations.length) {
      for (const { decodedTx } of confirmedRevocations) {
        void this.backgroundApi.serviceApproval
          .checkRevokeDelegationResult({
            networkId: decodedTx.networkId,
            owner: decodedTx.owner,
          })
          .catch(() => undefined);
      }
      appEventBus.emit(EAppEventBusNames.RefreshApprovalList, undefined);
    }

    // Merge the locally pending transactions, confirmed transactions, and on-chain history to return

    let result = unionBy(
      [
        ...finalPendingTxs,
        ...[...confirmedTxsToSave, ...onChainHistoryTxs].toSorted(
          (b, a) =>
            (a.decodedTx.updatedAt ?? a.decodedTx.createdAt ?? 0) -
            (b.decodedTx.updatedAt ?? b.decodedTx.createdAt ?? 0),
        ),
      ],
      (tx) => tx.id,
    );

    for (let i = 0; i < result.length; i += 1) {
      const tx = result[i];
      const network = await this.backgroundApi.serviceNetwork.getNetwork({
        networkId: tx.decodedTx.networkId,
      });
      tx.decodedTx.networkLogoURI = network.logoURI;
    }

    // Cached rows the fresh page did not replace may be priced in another
    // currency.
    result = await this.convertTxsToDisplayCurrency({
      txs: result,
      displayCurrency: sourceCurrency,
      currencyMap,
    });
    result = await this.attachSwapHistoryForDisplay(result);
    result = await this.attachPrivateSendDisplayPrices({
      txs: result,
      targetCurrency: sourceCurrency,
      currencyMap,
    });

    const accountsWithChangedPendingTxs = new Set<string>(); // accountId_networkId
    const accountsWithChangedConfirmedTxs = new Set<string>(); // accountId_networkId
    const changedPendingTxInfos: IChangedPendingTxInfo[] = [];
    localHistoryPendingTxs.forEach((tx) => {
      const txInResult = finalPendingTxs.find((item) =>
        this.isSameScopedHistoryTx(item, tx),
      );
      if (!txInResult) {
        accountsWithChangedPendingTxs.add(
          `${tx.decodedTx.accountId}_${tx.decodedTx.networkId}`,
        );
        const confirmedTx = result.find((item) =>
          this.isSameScopedHistoryTx(item, tx),
        );
        if (confirmedTx) {
          changedPendingTxInfos.push({
            accountId: confirmedTx.decodedTx.accountId,
            networkId: confirmedTx.decodedTx.networkId,
            txId: confirmedTx.decodedTx.txid,
            status: confirmedTx.decodedTx.status,
          });
        }
      }
    });

    // Find accounts with new on-chain confirmed transactions
    // (transactions that are on-chain but not in local confirmed history)
    onChainHistoryTxs.forEach((tx) => {
      const txInLocalConfirmed = localHistoryConfirmedTxs.find((item) =>
        this.isSameScopedHistoryTx(item, tx),
      );
      if (!txInLocalConfirmed) {
        accountsWithChangedConfirmedTxs.add(
          `${tx.decodedTx.accountId}_${tx.decodedTx.networkId}`,
        );
      }
    });

    if (changedPendingTxInfos.length > 0) {
      // Check if staking transaction status has changed, if so request backend to update order status
      const updatedEarnOrders =
        await this.backgroundApi.serviceStaking.updateEarnOrder({
          txs: changedPendingTxInfos,
        });
      updatedEarnOrders.forEach(({ tx, order }) => {
        if (
          tx.status === EDecodedTxStatus.Confirmed &&
          order.stakingTags?.includes(DEFI_PORTFOLIO_ACTION_STAKING_TAG)
        ) {
          addCompletedDeFiPortfolioTxAccount({
            accountId: tx.accountId,
            networkId: tx.networkId,
          });
        }
      });
    }

    if (!currencyMap && filterLowValue && result.length > 0) {
      currencyMap = await this.resolveCurrencyMap();
    }
    result = filterHistoryTxs({
      txs: result,
      sourceCurrency,
      targetCurrency,
      currencyMap,
      filterScam,
      filterLowValue,
    });

    return {
      hasMoreOnChainHistory,
      next,
      // AllNetworks isn't paginated, so only the single-network branch
      // carries an indexer cursor.
      isIndexer: !isAllNetworks && !!isIndexerChain,
      accounts,
      allAccounts,
      txs: result,
      addressMap,
      accountsWithChangedPendingTxs: Array.from(
        accountsWithChangedPendingTxs,
      ).map((item) => {
        const [a, n] = item.split('_');
        return {
          accountId: a,
          networkId: n,
        };
      }),
      accountsWithChangedConfirmedTxs: Array.from(
        accountsWithChangedConfirmedTxs,
      ).map((item) => {
        const [a, n] = item.split('_');
        return {
          accountId: a,
          networkId: n,
        };
      }),
      accountsWithChangedTxs: Array.from(
        new Set([
          ...accountsWithChangedPendingTxs,
          ...accountsWithChangedConfirmedTxs,
        ]),
      ).map((item) => {
        const [a, n] = item.split('_');
        return {
          accountId: a,
          networkId: n,
        };
      }),
      accountsWithCompletedDeFiPortfolioTxs,
    };
  }

  // Aggregated history fetch for chains whose vault opts into
  // `mergeDeriveAssetsEnabled` (currently BTC / LTC). One indexed account fans
  // out into multiple deriveType-specific network accounts, each paginated
  // independently. Callers see a single `txs` list and a single opaque cursor;
  // this service handles the per-deriveType cursor bookkeeping internally so
  // the UI hook (useHistoryListLoadMore) stays uniform across chain types.
  @backgroundMethod()
  public async fetchAccountHistoryForMergeDerive(
    params: IFetchMergeDeriveAccountHistoryParams,
  ) {
    const {
      indexedAccountId,
      networkId,
      tokenIdOnNetwork,
      minTimestampMs,
      maxTimestampMs,
      isManualRefresh,
      filterScam,
      filterLowValue,
      excludeTestNetwork,
      sourceCurrency,
      targetCurrency,
      currencyMap,
      limit,
      page,
      cursor,
    } = params;

    const { networkAccounts } =
      await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
        {
          networkId,
          indexedAccountId,
          excludeEmptyAccount: true,
        },
      );

    const cursorMap = this._decodeMergeDeriveCursor(cursor);
    // Derive load-more from the decoded map, not the raw `cursor` string —
    // a malformed cursor decodes to {} and must restart from page 1,
    // otherwise every deriveType would be requested with page=2 and no
    // per-deriveType cursor, which is an unsupported wire combination.
    const isLoadMore = Object.keys(cursorMap).length > 0;

    type IFetchedOutcome = {
      kind: 'fetched';
      deriveType: IAccountDeriveTypes;
      prevCursor: string | undefined;
      response: Awaited<ReturnType<ServiceHistory['fetchAccountHistory']>>;
    };
    type IPerTypeOutcome =
      | { kind: 'skipped'; deriveType: IAccountDeriveTypes }
      | IFetchedOutcome;

    const perTypeOutcomes = (
      await Promise.all(
        networkAccounts.map(async (na): Promise<IPerTypeOutcome | null> => {
          const accountId = na.account?.id;
          const { deriveType } = na;
          if (!accountId) return null;

          const stored = cursorMap[deriveType];
          // Already finished paginating this deriveType in a prior page — skip
          // outright so we neither issue a request nor count it toward
          // `hasMore`.
          if (stored === MERGE_DERIVE_EXHAUSTED) {
            return { kind: 'skipped', deriveType };
          }

          const perCursor =
            typeof stored === 'string' && stored.length > 0
              ? stored
              : undefined;

          const subParams: IFetchAccountHistoryParams = {
            accountId,
            networkId,
            tokenIdOnNetwork,
            minTimestampMs,
            maxTimestampMs,
            isManualRefresh,
            filterScam,
            filterLowValue,
            excludeTestNetwork,
            sourceCurrency,
            targetCurrency,
            currencyMap,
            limit,
            page: isLoadMore ? (page ?? 2) : 1,
            ...(perCursor ? { cursor: perCursor } : {}),
          };

          const response = await this.fetchAccountHistory(subParams);
          return {
            kind: 'fetched',
            deriveType,
            prevCursor: perCursor,
            response,
          };
        }),
      )
    ).filter((o): o is IPerTypeOutcome => o !== null);

    const nextCursorMap: Record<
      string,
      string | typeof MERGE_DERIVE_EXHAUSTED
    > = {};
    const aggregatedTxs: IAccountHistoryTx[] = [];
    const aggregatedAddressMap: Record<string, IAddressBadge> = {};
    const pendingByKey = new Map<
      string,
      { accountId: string; networkId: string }
    >();
    const confirmedByKey = new Map<
      string,
      { accountId: string; networkId: string }
    >();
    const deFiPortfolioByKey = new Map<
      string,
      { accountId: string; networkId: string }
    >();
    const aggregatedAllAccounts: IAllNetworkAccountInfo[] = [];
    const keyOf = (i: { accountId: string; networkId: string }) =>
      `${i.accountId}_${i.networkId}`;

    for (const outcome of perTypeOutcomes) {
      if (outcome.kind === 'skipped') {
        nextCursorMap[outcome.deriveType] = MERGE_DERIVE_EXHAUSTED;
      } else {
        const { deriveType, prevCursor, response } = outcome;
        aggregatedTxs.push(...response.txs);
        Object.assign(aggregatedAddressMap, response.addressMap);
        for (const item of response.accountsWithChangedPendingTxs) {
          pendingByKey.set(keyOf(item), item);
        }
        for (const item of response.accountsWithChangedConfirmedTxs) {
          confirmedByKey.set(keyOf(item), item);
        }
        for (const item of response.accountsWithCompletedDeFiPortfolioTxs) {
          deFiPortfolioByKey.set(keyOf(item), item);
        }
        aggregatedAllAccounts.push(...response.allAccounts);

        const nextCursor =
          typeof response.next === 'string' && response.next.length > 0
            ? response.next
            : undefined;
        const advanced = isHistoryCursorAdvanced(prevCursor, nextCursor, {
          indexerTimestampCursor: !!response.isIndexer,
        });
        // With a period, indexer chains only take an upper bound: a derive
        // type whose on-chain page went past the start has nothing more in
        // range, while the others keep paging. A first page also carries the
        // saved transactions of any age, so only later pages can tell.
        const pastStart =
          isLoadMore &&
          minTimestampMs !== undefined &&
          response.txs.some(
            (tx) =>
              (tx.decodedTx.updatedAt ?? tx.decodedTx.createdAt ?? 0) <
              minTimestampMs,
          );
        const keepCursor =
          response.hasMoreOnChainHistory &&
          response.txs.length > 0 &&
          nextCursor &&
          advanced &&
          !pastStart;
        nextCursorMap[deriveType] = keepCursor
          ? nextCursor
          : MERGE_DERIVE_EXHAUSTED;
      }
    }

    // BTC/LTC deriveTypes own disjoint xpubs so tx ids do not overlap in
    // practice, but defensively dedupe by id before sorting so future chains
    // with overlapping derive paths don't surface duplicates here.
    const mergedTxs = sortHistoryTxsByTime({
      txs: unionBy(aggregatedTxs, (tx) => tx.id),
    });

    const dedupedPending = Array.from(pendingByKey.values());
    const dedupedConfirmed = Array.from(confirmedByKey.values());
    const dedupedAll = Array.from(
      new Map([...pendingByKey, ...confirmedByKey]).values(),
    );

    const hasMore = Object.values(nextCursorMap).some(
      (v) => v !== MERGE_DERIVE_EXHAUSTED,
    );
    const nextOpaque = hasMore
      ? this._encodeMergeDeriveCursor(nextCursorMap)
      : undefined;
    // Surfaced so downstream callers know whether per-deriveType cursors were
    // timestamps without re-deriving it from the network.
    const aggregatedIsIndexer = perTypeOutcomes.some(
      (o) => o.kind === 'fetched' && !!o.response.isIndexer,
    );

    return {
      hasMoreOnChainHistory: hasMore,
      next: nextOpaque,
      isIndexer: aggregatedIsIndexer,
      accounts: [] as IAllNetworkAccountInfo[],
      allAccounts: uniqBy(aggregatedAllAccounts, 'networkId'),
      txs: mergedTxs,
      addressMap: aggregatedAddressMap,
      accountsWithChangedPendingTxs: dedupedPending,
      accountsWithChangedConfirmedTxs: dedupedConfirmed,
      accountsWithChangedTxs: dedupedAll,
      accountsWithCompletedDeFiPortfolioTxs: Array.from(
        deFiPortfolioByKey.values(),
      ),
    };
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryTxs({
    accountId,
    networkId,
    filterScam,
    filterLowValue,
    sourceCurrency,
    targetCurrency,
    currencyMap: rawCurrencyMap,
    excludeTestNetwork,
  }: {
    accountId: string;
    networkId: string;
    filterScam?: boolean;
    filterLowValue?: boolean;
    excludeTestNetwork?: boolean;
    sourceCurrency?: string;
    targetCurrency?: string;
    currencyMap?: Record<string, ICurrencyItem>;
  }) {
    let currencyMap = rawCurrencyMap;
    const allNetworks = networkUtils.isAllNetwork({ networkId });
    let confirmed: IAccountHistoryTx[];
    let pending: IAccountHistoryTx[];
    if (allNetworks) {
      const { accountsInfo } =
        await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
          { accountId, networkId, excludeTestNetwork },
        );
      const scopes = accountsInfo.map((account) => ({
        networkId: account.networkId,
        accountAddress: account.apiAddress,
        xpub: account.accountXpub,
      }));
      confirmed = sortHistoryTxsByTime({
        txs: await this.getAccountsLocalHistoryConfirmedTxs(scopes),
      });
      pending = await this.getAccountsLocalHistoryPendingTxs(scopes);
    } else {
      const [accountAddress, xpub] = await Promise.all([
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        }),
        this.backgroundApi.serviceAccount.getAccountXpub({
          accountId,
          networkId,
        }),
      ]);
      const scope = { accountAddress, xpub, networkId };
      confirmed = this._normalizeLocalTxsAccountId({
        txs: await this.getAccountLocalHistoryConfirmedTxs(scope),
        accountId,
      });
      pending = this._normalizeLocalTxsAccountId({
        txs: await this.getAccountLocalHistoryPendingTxs(scope),
        accountId,
      });
    }
    const result = await this.gateLocalWalletCachedHistoryTxs(
      unionBy([...pending, ...confirmed], (tx) => tx.id),
    );
    if (allNetworks) {
      for (const tx of result) {
        const network = await this.backgroundApi.serviceNetwork.getNetwork({
          networkId: tx.decodedTx.networkId,
        });
        tx.decodedTx.networkLogoURI = network.logoURI;
      }
    }
    const resultWithPrivateSendDisplayStatus =
      await this.attachSwapHistoryForDisplay(
        await this.convertTxsToDisplayCurrency({
          txs: result,
          displayCurrency: sourceCurrency,
          currencyMap,
        }),
      );
    const resultWithPrivateSendDisplayPrices =
      await this.attachPrivateSendDisplayPrices({
        txs: resultWithPrivateSendDisplayStatus,
        targetCurrency: sourceCurrency,
        currencyMap,
      });

    if (
      !currencyMap &&
      filterLowValue &&
      resultWithPrivateSendDisplayPrices.length > 0
    ) {
      currencyMap = await this.resolveCurrencyMap();
    }
    return filterHistoryTxs({
      txs: resultWithPrivateSendDisplayPrices,
      filterScam,
      filterLowValue,
      sourceCurrency,
      targetCurrency,
      currencyMap,
    });
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryTxsForMergeDerive({
    indexedAccountId,
    networkId,
    filterScam,
    filterLowValue,
    excludeTestNetwork,
    sourceCurrency,
    targetCurrency,
    currencyMap,
    limit,
  }: {
    indexedAccountId: string;
    networkId: string;
    filterScam?: boolean;
    filterLowValue?: boolean;
    excludeTestNetwork?: boolean;
    sourceCurrency?: string;
    targetCurrency?: string;
    currencyMap?: Record<string, ICurrencyItem>;
    limit?: number;
  }) {
    const { networkAccounts } =
      await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
        {
          networkId,
          indexedAccountId,
          excludeEmptyAccount: true,
        },
      );
    const resp = await Promise.all(
      networkAccounts.map((networkAccount) =>
        this.getAccountsLocalHistoryTxs({
          accountId: networkAccount.account?.id ?? '',
          networkId,
          filterScam,
          filterLowValue,
          excludeTestNetwork,
          sourceCurrency,
          targetCurrency,
          currencyMap,
        }),
      ),
    );
    const sorted = resp
      .flat()
      .toSorted(
        (b, a) =>
          (a.decodedTx.updatedAt ?? a.decodedTx.createdAt ?? 0) -
          (b.decodedTx.updatedAt ?? b.decodedTx.createdAt ?? 0),
      );
    return typeof limit === 'number' && limit > 0
      ? sorted.slice(0, limit)
      : sorted;
  }

  @backgroundMethod()
  public async getAllNetworksPendingTxs({
    accountId,
    networkId,
    allNetworkAccounts,
  }: {
    accountId: string;
    networkId: string;
    allNetworkAccounts?: IAllNetworkAccountInfo[];
  }) {
    const accounts =
      allNetworkAccounts ||
      (
        await this.backgroundApi.serviceAllNetwork.getAllNetworkAccountsWithEnabledNetworks(
          {
            accountId,
            networkId,
          },
        )
      ).accountsInfo;

    const allNetworksParams = accounts.map((account) => ({
      networkId: account.networkId,
      accountAddress: account.apiAddress,
      xpub: account.accountXpub,
    }));

    const allNetworksPendingTxs =
      await this.getAccountsLocalHistoryPendingTxs(allNetworksParams);

    return allNetworksPendingTxs;
  }

  // Only the normal reconciliation writes to SimpleDB. A slow repair cannot
  // overwrite a newer page or resurrect a row that was cleared in flight.
  private readonly historyBackfill = new LRUCache<
    string,
    IFetchHistoryTxDetailsResp | null
  >({ max: 100, ttl: 5 * 60_000 });
  private nextHistoryBackfillAt = 0;

  private lastHistoryBackfillKey = '';

  private scheduleHistoryBackfill(
    candidates: Map<string, IFetchHistoryTxDetailsParams>,
  ) {
    if (!candidates.size || Date.now() < this.nextHistoryBackfillAt) return;
    // Rotate across the whole batch, including account boundaries. Expired
    // failures at the front cannot reclaim every slot before the last row.
    const keys = [...candidates.keys()].toSorted();
    const key =
      keys.find((item) => item > this.lastHistoryBackfillKey) ?? keys[0];
    const request = candidates.get(key);
    if (!request) return;
    this.lastHistoryBackfillKey = key;
    this.nextHistoryBackfillAt = Infinity;
    void this.fetchHistoryTxDetails(request)
      .catch(() => null)
      .then((detail) => {
        this.historyBackfill.set(key, detail ?? null);
        this.nextHistoryBackfillAt = Date.now() + 10_000;
      });
  }

  @backgroundMethod()
  async batchUpdateLocalHistoryTxs(
    params: {
      accountAddress: string;
      xpub?: string;
      networkId: string;
      onChainHistoryTxs: IAccountHistoryTx[];
      confirmedTxs: IAccountHistoryTx[];
      pendingTxs: IAccountHistoryTx[];
      pendingTxsToModify: IAccountHistoryTx[];
    }[],
  ) {
    const backfillCandidates = new Map<string, IFetchHistoryTxDetailsParams>();
    const allConfirmedTxsToSave: IAccountHistoryTx[] = [];
    const allMergedOnChainHistoryTxs: IAccountHistoryTx[] = [];
    const allNonceHasBeenUsedTxs: IAccountHistoryTx[] = [];
    const allFinalPendingTxs: IAccountHistoryTx[] = [];

    const updateQuery: {
      accountAddress: string;
      xpub?: string;
      networkId: string;
      confirmedTxs?: IAccountHistoryTx[];
      confirmedTxsToSave?: IAccountHistoryTx[];
      confirmedTxsToRemove?: IAccountHistoryTx[];
      pendingTxsToModify?: IAccountHistoryTx[];
    }[] = [];

    for (const param of params) {
      const {
        accountAddress,
        xpub,
        networkId,
        onChainHistoryTxs,
        confirmedTxs,
        pendingTxs,
        pendingTxsToModify,
      } = param;
      const localHistoryTxs = [...confirmedTxs, ...pendingTxs];
      const vaultSettings =
        await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
      const mergedOnChainHistoryTxs = onChainHistoryTxs.map(
        (onChainHistoryTx) => {
          const localHistoryTx = localHistoryTxs.find((tx) =>
            this.isSameScopedHistoryTx(onChainHistoryTx, tx),
          );
          if (!localHistoryTx) {
            return onChainHistoryTx;
          }
          return mergeLocalTxDisplayFields({
            localTx: localHistoryTx,
            onChainHistoryTx: mergePrivateSendLocalDecodedTxFields({
              localTx: localHistoryTx,
              onChainHistoryTx,
            }),
          });
        },
      );
      allMergedOnChainHistoryTxs.push(...mergedOnChainHistoryTxs);

      const confirmedTxsToSave = confirmedTxs
        .map((tx) => {
          const fresh = mergedOnChainHistoryTxs.find((item) =>
            this.isSameScopedHistoryTx(item, tx),
          );
          if (
            fresh ||
            vaultSettings.localWallet ||
            !hasIndexedTokenTransfers(tx, true) ||
            isPrivateSendAccountHistoryTx(tx)
          )
            return fresh ?? tx;
          const { accountId, txid } = tx.decodedTx;
          const requestCurrency = tx.fiatCurrency ?? USD_CURRENCY_ID;
          const key = JSON.stringify([
            accountId,
            networkId,
            accountAddress,
            xpub,
            tx.id,
            requestCurrency,
          ]);
          const detail = this.historyBackfill.get(key);
          if (detail === undefined) {
            backfillCandidates.set(key, {
              accountId,
              networkId,
              accountAddress,
              xpub,
              txid,
              requestCurrency,
            });
          }
          return detail
            ? restoreHistoryAmounts(
                tx,
                detail.data,
                detail.tokens,
                requestCurrency,
              )
            : tx;
        })
        .filter((tx) => tx.decodedTx.status !== EDecodedTxStatus.Pending);

      const resp = unionBy(
        [...mergedOnChainHistoryTxs, ...confirmedTxsToSave],
        (tx) => tx.id,
      );

      const finalConfirmedTxs = [];
      const confirmedTxsToRemove = [];

      for (let i = 0; i < resp.length; i += 1) {
        const tx = resp[i];
        if (
          tx.decodedTx.status === EDecodedTxStatus.Pending ||
          (!isNil(xpub) &&
            !isNil(tx.decodedTx.xpub) &&
            xpub !== tx.decodedTx.xpub)
        ) {
          confirmedTxsToRemove.push(tx);
        } else {
          finalConfirmedTxs.push(tx);
        }
      }

      const nonceHasBeenUsedTxs: IAccountHistoryTx[] = [];
      let finalPendingTxs: IAccountHistoryTx[] = [];
      if (vaultSettings.nonceRequired) {
        pendingTxs.forEach((tx) => {
          if (
            onChainHistoryTxs.find(
              (onChainHistoryTx) =>
                !isNil(onChainHistoryTx.decodedTx.nonce) &&
                !isNil(tx.decodedTx.nonce) &&
                onChainHistoryTx.decodedTx.nonce === tx.decodedTx.nonce,
            )
          ) {
            nonceHasBeenUsedTxs.push(tx);
          } else {
            finalPendingTxs.push(tx);
          }
        });
      } else {
        finalPendingTxs = pendingTxs;
      }

      // For fast-confirming chains (e.g. Solana), fetchHistoryTxDetails may be
      // slower than fetchAccountOnChainHistory. When on-chain history already
      // contains a confirmed tx that matches a local pending tx by ID, we must
      // filter it out of finalPendingTxs so that accountsWithChangedPendingTxs
      // detection fires and the pending record is cleaned from simpleDb.
      const onChainMatchedPendingTxs: IAccountHistoryTx[] = [];
      finalPendingTxs = finalPendingTxs.filter((tx) => {
        const matched = onChainHistoryTxs.find((onChainTx) =>
          this.isSameScopedHistoryTx(onChainTx, tx),
        );
        if (matched) {
          onChainMatchedPendingTxs.push(tx);
          return false;
        }
        return true;
      });

      allNonceHasBeenUsedTxs.push(...nonceHasBeenUsedTxs);
      allFinalPendingTxs.push(...finalPendingTxs);
      allConfirmedTxsToSave.push(...confirmedTxsToSave);

      updateQuery.push({
        networkId,
        accountAddress,
        xpub,
        confirmedTxs: [
          ...confirmedTxs,
          ...nonceHasBeenUsedTxs,
          ...onChainMatchedPendingTxs,
        ],
        confirmedTxsToSave: finalConfirmedTxs,
        confirmedTxsToRemove,
        pendingTxsToModify,
      });
    }

    this.scheduleHistoryBackfill(backfillCandidates);
    await this.backgroundApi.simpleDb.localHistory.batchUpdateLocalHistoryTxs(
      updateQuery,
    );

    return {
      allConfirmedTxsToSave,
      allMergedOnChainHistoryTxs,
      allNonceHasBeenUsedTxs,
      // The per-account loop above concatenates each account's pending rows in
      // account order, while the local store (and so the list's first paint)
      // orders pending rows by time. Restore the time order here so an All
      // Networks refresh does not shuffle the pending section (OK-66004).
      allFinalPendingTxs: sortHistoryTxsByTime({ txs: allFinalPendingTxs }),
    };
  }

  // Asks each involved vault which of its pending txs the chain will never
  // confirm; a vault failure only keeps that account's txs pending.
  async getDroppedPendingTxs({
    pendingTxs,
  }: {
    pendingTxs: IAccountHistoryTx[];
  }): Promise<IAccountHistoryTx[]> {
    const txsByAccount = new Map<string, IAccountHistoryTx[]>();
    for (const tx of pendingTxs) {
      const { accountId, networkId } = tx.decodedTx;
      const key = `${accountId}__${networkId}`;
      const group = txsByAccount.get(key);
      if (group) {
        group.push(tx);
      } else {
        txsByAccount.set(key, [tx]);
      }
    }
    if (!txsByAccount.size) {
      return [];
    }

    const results = await promiseAllSettledEnhanced(
      [...txsByAccount.values()].map((txs) => async () => {
        const { accountId, networkId } = txs[0].decodedTx;
        try {
          const vault = await vaultFactory.getVault({ networkId, accountId });
          return await vault.getDroppedPendingTxs({ pendingTxs: txs });
        } catch (error) {
          // Keep account identifiers out of the log; the network is enough
          // to attribute the failure.
          console.error(
            `Failed to check dropped pending txs on ${networkId}:`,
            error,
          );
          return [];
        }
      }),
      { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
    );
    return results.flatMap((txs) => txs ?? []);
  }

  @backgroundMethod()
  async getPendingTxsToModify(params: {
    accountId: string;
    networkId: string;
    pendingTxs: IAccountHistoryTx[];
  }) {
    const { accountId, networkId } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    const pendingTxsToUpdate = await vault.getPendingTxsToUpdate({
      pendingTxs: params.pendingTxs,
    });
    return pendingTxsToUpdate;
  }

  @backgroundMethod()
  async buildFetchHistoryListParams(params: {
    accountId: string;
    networkId: string;
    accountAddress: string;
    txInvolvedAddresses?: string[];
  }) {
    const { networkId, accountId } = params;
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.buildFetchHistoryListParams(params);
  }

  @backgroundMethod()
  public async fetchAccountTransactionRange() {
    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    // The caller renders a retryable in-page error state, so suppress the
    // default request toast to avoid presenting the same failure twice.
    const requestConfig: Parameters<typeof client.post>[2] & {
      autoHandleError?: boolean;
    } = {
      autoHandleError: false,
    };
    const resp = await client.post<{
      data: IFetchAccountTransactionRangeResp;
    }>('/wallet/v1/account/transaction/export/range', {}, requestConfig);

    // autoHandleError: false lets code !== 0 responses resolve with no data;
    // surface them as errors so the caller can render its retryable state.
    const range = resp.data?.data;
    if (!range) {
      throw new OneKeyLocalError('Failed to fetch account transaction range');
    }
    return range;
  }

  @backgroundMethod()
  public async createExportTransactionHistoryTask(
    params: ICreateExportTransactionHistoryTaskParams,
  ) {
    // Prime-only endpoint: use the OneKey ID authenticated client so the
    // request carries the auth token and prime auth errors are handled.
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Wallet);
    await client.post(
      '/wallet/v1/account/transaction/export-task/create',
      params,
    );
  }

  @backgroundMethod()
  public async fetchExportTransactionHistoryTasks() {
    // Prime-only endpoint: use the OneKey ID authenticated client so the
    // request carries the auth token and prime auth errors are handled.
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Wallet);
    // Errors are surfaced as an in-page error state by the caller, so suppress
    // the default error toast to avoid a duplicate prompt.
    const requestConfig: Parameters<typeof client.post>[2] & {
      autoHandleError?: boolean;
    } = {
      autoHandleError: false,
    };
    const resp = await client.post<{
      data: IFetchExportTransactionHistoryTasksResp;
    }>('/wallet/v1/account/transaction/export-task/list', {}, requestConfig);

    return resp.data.data;
  }

  @backgroundMethod()
  public async downloadExportTransactionHistoryTaskCsv(params: { id: number }) {
    // Prime-only endpoint: use the OneKey ID authenticated client so the
    // request carries the auth token and prime auth errors are handled.
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Wallet);
    const resp = await client.post<{
      data: string;
    }>('/wallet/v1/account/transaction/export-task/csv', params, {
      // exported CSV files can be large
      timeout: 30_000,
    });

    return resp.data.data;
  }

  // Local-wallet rows arrive unpriced; quote the native asset by itself, in
  // the history's display currency, so they show fiat like server rows.
  private async attachLocalWalletNativePrices({
    txs,
    networkId,
    currency,
  }: {
    txs: IAccountHistoryTx[];
    networkId: string;
    currency?: string;
  }): Promise<IAccountHistoryTx[]> {
    if (!txs.some(isLocalWalletHistoryTxUnpriced)) {
      return txs;
    }
    try {
      const price = await fetchLocalWalletNativeTokenPrice({
        backgroundApi: this.backgroundApi,
        networkId,
        requestCurrency: currency,
      });
      if (price === undefined) {
        return txs;
      }
      return txs.map((tx) =>
        applyLocalWalletNativePriceToHistoryTx({ tx, price }),
      );
    } catch {
      // Best effort: an unpriced row shows no fiat, as before.
      return txs;
    }
  }

  @backgroundMethod()
  public async fetchAccountOnChainHistory(
    params: IFetchAccountHistoryParams & {
      accountAddress: string;
      xpub?: string;
    },
  ) {
    const {
      accountId,
      networkId,
      xpub,
      tokenIdOnNetwork,
      accountAddress,
      isManualRefresh,
      isAllNetworks,
      filterScam,
      filterLowValue,
      limit,
      page,
      cursor,
      minTimestampMs,
      maxTimestampMs,
    } = params;
    const vault = await vaultFactory.getVault({
      accountId,
      networkId,
    });

    const isCustomNetwork =
      await this.backgroundApi.serviceNetwork.isCustomNetwork({
        networkId,
      });
    if (isCustomNetwork) {
      return {
        txs: [],
        addressMap: {},
        hasMore: false,
        next: undefined as string | undefined,
        isIndexer: false,
      };
    }

    // Client-computed history (e.g. zcash shielded): a defined local result replaces the server query.
    const localTxs = await vault.fetchAccountHistoryFromLocal({
      accountId,
      networkId,
      accountAddress,
      xpub,
      isManualRefresh,
    });
    if (localTxs) {
      return {
        txs: await this.attachLocalWalletNativePrices({
          txs: localTxs,
          networkId,
          currency: params.sourceCurrency,
        }),
        addressMap: {},
        hasMore: false,
        next: undefined as string | undefined,
        isIndexer: false,
      };
    }

    let networkInfo;
    try {
      networkInfo = await this.backgroundApi.serviceNetwork.getNetwork({
        networkId,
      });
    } catch {
      networkInfo = undefined;
    }
    const isIndexerChain = networkInfo?.backendIndex === true;

    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    // The server prices the page in the request currency. Send it explicitly
    // and stamp the rows with the same value, so a currency switch during the
    // request cannot leave a row labelled with a currency it was not priced in.
    const requestCurrency = (await settingsPersistAtom.get()).currencyInfo.id;
    let resp;
    let extraParams: any;
    const fetchHistoryFromServer = async () => {
      extraParams = await this.buildFetchHistoryListParams(params);
      let extraRequestParams = extraParams;
      if (networkId === getNetworkIdsMap().onekeyall) {
        extraRequestParams = {
          allNetworkAccounts: (
            extraParams as unknown as {
              allNetworkAccounts: IAllNetworkHistoryExtraItem[];
            }
          ).allNetworkAccounts.map((i) => ({
            networkId: i.networkId,
            accountAddress: i.accountAddress,
            xpub: i.accountXpub,
          })),
        };
      }
      const normalizedCursor =
        typeof cursor === 'string' && cursor.length > 0 ? cursor : undefined;

      // Indexer chains paginate via maxTimestampMs only — the backend's
      // `next` is a millisecond timestamp that we feed back as the upper
      // bound of the next request. They never carry `page` or `cursor` on
      // the wire. Non-indexer chains keep the page+cursor contract.
      const paginationBody: Record<string, number | string> = {};
      if (isIndexerChain) {
        if (normalizedCursor) {
          const ts = Number(normalizedCursor);
          if (Number.isFinite(ts)) {
            paginationBody.maxTimestampMs = ts;
          }
        } else if (typeof maxTimestampMs === 'number') {
          paginationBody.maxTimestampMs = maxTimestampMs;
        }
      } else {
        if (typeof page === 'number') paginationBody.page = page;
        if (normalizedCursor) paginationBody.cursor = normalizedCursor;
        if (typeof minTimestampMs === 'number') {
          paginationBody.minTimestampMs = minTimestampMs;
        }
        if (typeof maxTimestampMs === 'number') {
          paginationBody.maxTimestampMs = maxTimestampMs;
        }
      }

      return client.post<{ data: IFetchAccountHistoryResp }>(
        '/wallet/v1/account/history/list',
        {
          networkId,
          accountAddress,
          xpub,
          tokenAddress: tokenIdOnNetwork,
          ...extraRequestParams,
          isForceRefresh: isManualRefresh,
          isAllNetwork: isAllNetworks,
          onlySafe: filterScam,
          withoutDust: filterLowValue,
          limit,
          ...paginationBody,
        },
        {
          headers: {
            'x-onekey-request-currency': requestCurrency,
            ...(await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader(
              {
                accountId: params.accountId,
              },
            )),
            // Authenticate this request only so the server can attach per-user
            // KYT risk data, without authenticating the whole shared wallet client.
            // Watch-only accounts are excluded from KYT: withhold the token so the
            // server never enrols their addresses (no queue / no data / no push).
            ...(accountUtils.isWatchingAccount({ accountId: params.accountId })
              ? {}
              : await this.getOneKeyIdAuthHeaders()),
          },
        },
      );
    };
    try {
      resp = await fetchHistoryFromServer();
    } catch (e) {
      const error = e as OneKeyServerApiError;
      // Exchange the token on the first error to ensure subsequent polling requests succeed
      if (error.data?.code === 50_401) {
        // 50401 -> Lightning service special error code
        await (vault as ILightningVault).exchangeToken();
        resp = await fetchHistoryFromServer();
      } else {
        throw e;
      }
    }

    const {
      data: onChainHistoryTxs,
      tokens,
      nfts,
      addressMap,
      hasMore,
      next: rawNext,
    } = resp.data.data;
    // Backend contract: `next` is a string cursor, but some chains return a
    // numeric offset that needs string-coercion before being sent back as the
    // next request's `cursor`. null / undefined / empty string mean "no more".
    const next =
      rawNext === null || rawNext === undefined || (rawNext as unknown) === ''
        ? undefined
        : String(rawNext);

    const dbAccountCache: {
      [accountId: string]: IDBAccount;
    } = {};

    const txs = (
      await Promise.all(
        onChainHistoryTxs.map((tx, index) =>
          vault.buildOnChainHistoryTx({
            dbAccountCache,
            accountId,
            networkId,
            accountAddress,
            xpub,
            onChainHistoryTx: tx,
            tokens,
            nfts,
            index,
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            allNetworkHistoryExtraItems: extraParams?.allNetworkAccounts,
          }),
        ),
      )
    ).filter(Boolean);
    for (const tx of txs) {
      tx.fiatCurrency = requestCurrency;
    }

    return {
      txs:
        networkId === getNetworkIdsMap().onekeyall
          ? await this.applyAllNetworksPrivacyChainSource(txs)
          : txs,
      addressMap,
      hasMore,
      next,
      isIndexer: isIndexerChain,
    };
  }

  // A privacy chain joins All Networks only with its backend pool; local-scan rows never enter.
  private async applyAllNetworksPrivacyChainSource<
    T extends IAccountHistoryTx | null,
  >(txs: T[]): Promise<T[]> {
    const backendPoolIds = new Map<string, number | undefined>();
    await Promise.all(
      uniq(txs.map((tx) => tx?.decodedTx.networkId)).map(async (id) => {
        if (!id) return;
        const localWallet = await this.backgroundApi.serviceNetwork
          .getVaultSettings({ networkId: id })
          .then((settings) => settings.localWallet)
          .catch(() => undefined);
        if (localWallet) {
          backendPoolIds.set(
            id,
            localWallet.pools.find((pool) => pool.source === 'backend')?.id,
          );
        }
      }),
    );
    if (!backendPoolIds.size) return txs;
    const gates = new Map<string, ILocalWalletHistoryAddressGate>();
    await Promise.all(
      uniqBy(
        txs.filter(
          (tx): tx is NonNullable<T> =>
            !!tx && backendPoolIds.get(tx.decodedTx.networkId) !== undefined,
        ),
        (tx) => `${tx.decodedTx.networkId}:${tx.decodedTx.accountId}`,
      ).map(async (tx) => {
        const { networkId, accountId } = tx.decodedTx;
        gates.set(
          `${networkId}:${accountId}`,
          await getLocalWalletHistoryAddressGate({
            backgroundApi: this.backgroundApi,
            networkId,
            accountId,
          }),
        );
      }),
    );
    return txs.flatMap((tx) => {
      if (!tx || !backendPoolIds.has(tx.decodedTx.networkId)) return [tx];
      const poolId = backendPoolIds.get(tx.decodedTx.networkId);
      const gate = gates.get(
        `${tx.decodedTx.networkId}:${tx.decodedTx.accountId}`,
      );
      if (poolId === undefined || !gate) return [];
      return [
        {
          ...gateLocalWalletHistoryTx(gate, tx),
          privacyChainHistorySide: 'public' as const,
          privacyChainHistoryPoolIds: [poolId],
        },
      ];
    });
  }

  // Cached rows skip the vault's history build, so own-address gating happens here; if the gate can't be built, own addresses are hidden.
  private async gateLocalWalletCachedHistoryTxs(
    txs: IAccountHistoryTx[],
  ): Promise<IAccountHistoryTx[]> {
    const localWalletNetworkIds = new Set<string>();
    await Promise.all(
      uniq(txs.map((tx) => tx.decodedTx.networkId)).map(async (id) => {
        const localWallet = await this.backgroundApi.serviceNetwork
          .getVaultSettings({ networkId: id })
          .then((settings) => settings.localWallet)
          .catch(() => undefined);
        if (localWallet) localWalletNetworkIds.add(id);
      }),
    );
    if (!localWalletNetworkIds.size) return txs;
    const gateKey = (tx: IAccountHistoryTx) =>
      `${tx.decodedTx.networkId}:${tx.decodedTx.accountId}`;
    const gates = new Map<string, ILocalWalletHistoryAddressGate>();
    await Promise.all(
      uniqBy(
        txs.filter((tx) => localWalletNetworkIds.has(tx.decodedTx.networkId)),
        gateKey,
      ).map(async (tx) => {
        const { networkId, accountId } = tx.decodedTx;
        gates.set(
          gateKey(tx),
          await getLocalWalletHistoryAddressGate({
            backgroundApi: this.backgroundApi,
            networkId,
            accountId,
          }).catch((): ILocalWalletHistoryAddressGate => ({})),
        );
      }),
    );
    return txs.map((tx) => {
      const gate = gates.get(gateKey(tx));
      return gate ? gateLocalWalletHistoryTx(gate, tx) : tx;
    });
  }

  // A row on backend pools only is the backend's to answer: its detail request names that pool.
  private async getBackendPrivacyChainPoolId(
    tx: IAccountHistoryTx,
  ): Promise<number | undefined> {
    const poolIds = tx.privacyChainHistoryPoolIds;
    if (!poolIds?.length) return undefined;
    const localWallet = await this.backgroundApi.serviceNetwork
      .getVaultSettings({ networkId: tx.decodedTx.networkId })
      .then((settings) => settings.localWallet)
      .catch(() => undefined);
    const isBackendOnly = poolIds.every(
      (poolId) =>
        localWallet?.pools.find((pool) => pool.id === poolId)?.source ===
        'backend',
    );
    return isBackendOnly ? poolIds[0] : undefined;
  }

  @backgroundMethod()
  public async fetchTransferRecipients(params: {
    accountId: string;
    networkId: string;
    limit?: number;
  }): Promise<{
    supported: boolean;
    data: ITransferRecipient[];
    lastUsedDeriveType?: string;
    // True when `supported: false` comes from a failed request rather than
    // the server, so callers do not memoize the network as unsupported.
    errored?: boolean;
  }> {
    const { accountId, networkId, limit = 10 } = params;

    // Same shape as a server "unsupported" answer: the UI falls back to locally stored recipients.
    if (await isAddressWithheldFromBackend({ networkId })) {
      return { supported: false, data: [] };
    }

    const accountAddress =
      await this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      });

    // For merge-derive chains (BTC/LTC) one user-facing account owns
    // multiple xpubs; the /transfer-recipient API is xpub-scoped so we must
    // call it once per xpub and merge, otherwise the result only reflects
    // the derive type of the currently-selected address (OK-52897).
    const xpubEntries =
      await this.backgroundApi.serviceAccount.safeGetAccountXpubsForAllDeriveTypes(
        {
          accountId,
          networkId,
        },
      );

    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    const headers =
      await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
        accountId,
      });

    const callOnce = async (xpub: string | undefined, perCallLimit: number) => {
      try {
        const resp = await client.get<{ data: IFetchTransferRecipientsResp }>(
          '/wallet/v1/account/transfer-recipient',
          {
            params: {
              networkId,
              accountAddress,
              limit: perCallLimit,
              xpub,
            },
            headers,
          },
        );
        const { supported, data } = resp.data.data;
        return { supported: supported ?? true, data: data ?? [] };
      } catch (error) {
        console.error('Failed to fetch transfer recipients:', error);
        return {
          supported: false,
          data: [] as ITransferRecipient[],
          errored: true,
        };
      }
    };

    if (xpubEntries.length <= 1) {
      const single = await callOnce(xpubEntries[0]?.xpub, limit);
      this.persistTransferRecipients({
        accountId,
        networkId,
        limit,
        result: single,
      });
      return single;
    }

    // Each xpub requests the full limit so that addresses concentrated
    // on a single derive path aren't truncated (e.g. all 20 recent sends
    // via Native SegWit). The response per xpub is small (~20 addresses).
    const settled = await promiseAllSettledEnhanced(
      xpubEntries.map((entry) => async () => ({
        deriveType: entry.deriveType,
        ...(await callOnce(entry.xpub, limit)),
      })),
      { continueOnError: true, concurrency: xpubEntries.length },
    );
    const responses = settled.filter(
      (
        r,
      ): r is {
        deriveType: IAccountDeriveTypes;
        supported: boolean;
        data: ITransferRecipient[];
        errored?: boolean;
      } => !!r,
    );

    // A single derive-path returning supported=true is enough to mark the
    // whole query as supported; the merged list is deduped by lowercase
    // address and sorted by most-recent time.
    const anySupported = responses.some((r) => r.supported);
    const seenIndex = new Map<string, number>();
    const merged: ITransferRecipient[] = [];
    // Track which derive type produced the newest record overall,
    // so the Accounts tab can default to it (e.g. user last sent via Taproot).
    let newestTime = 0;
    let newestDeriveType: string | undefined;
    for (const r of responses) {
      for (const item of r.data) {
        if (item.time > newestTime) {
          newestTime = item.time;
          newestDeriveType = r.deriveType;
        }
        const key = item.address.toLowerCase();
        const existingIdx = seenIndex.get(key);
        if (existingIdx === undefined) {
          seenIndex.set(key, merged.length);
          merged.push(item);
        } else if (item.time > (merged[existingIdx].time ?? 0)) {
          merged[existingIdx] = item;
        }
      }
    }
    merged.sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
    const result = {
      supported: anySupported,
      data: merged.slice(0, limit),
      lastUsedDeriveType: newestDeriveType,
      errored: responses.length > 0 && responses.every((r) => r.errored),
    };
    this.persistTransferRecipients({ accountId, networkId, limit, result });
    return result;
  }

  // Remember the last successful answer so the Send address page can paint
  // it on a cold start while the network refresh runs (OK-63452). Only a
  // server-confirmed list is stored; unsupported or failed answers are not.
  private persistTransferRecipients({
    accountId,
    networkId,
    limit,
    result,
  }: {
    accountId: string;
    networkId: string;
    limit: number;
    result: {
      supported: boolean;
      data: ITransferRecipient[];
      lastUsedDeriveType?: string;
      errored?: boolean;
    };
  }) {
    if (!result.supported || result.errored) {
      return;
    }
    void this.backgroundApi.simpleDb.transferRecipientsCache
      .setEntry({
        accountId,
        networkId,
        limit,
        data: result.data,
        lastUsedDeriveType: result.lastUsedDeriveType,
      })
      .catch((error: unknown) => {
        console.error('Failed to persist transfer recipients:', error);
      });
  }

  @backgroundMethod()
  public async getCachedTransferRecipients({
    accountId,
    networkId,
    limit = 10,
  }: {
    accountId: string;
    networkId: string;
    // Must match the `limit` passed to fetchTransferRecipients.
    limit?: number;
  }): Promise<
    | {
        data: ITransferRecipient[];
        lastUsedDeriveType?: string;
      }
    | undefined
  > {
    const entry =
      await this.backgroundApi.simpleDb.transferRecipientsCache.getEntry({
        accountId,
        networkId,
        limit,
      });
    if (!entry) {
      return undefined;
    }
    return { data: entry.data, lastUsedDeriveType: entry.lastUsedDeriveType };
  }

  @backgroundMethod()
  public async fetchHistoryTxDetails(
    params: IFetchHistoryTxDetailsParams & { expectedAccountAddress?: string },
  ) {
    try {
      const {
        accountId,
        networkId,
        txid,
        withUTXOs,
        expectedAccountAddress,
        ...requestContext
      } = params;

      let accountAddress = params.accountAddress;
      let xpub = params.xpub;
      let identityResolved = false;

      try {
        const [a, x] = await Promise.all([
          this.backgroundApi.serviceAccount.getAccountAddressForApi({
            accountId,
            networkId,
          }),
          this.backgroundApi.serviceAccount.getAccountXpub({
            accountId,
            networkId,
          }),
        ]);
        accountAddress = a;
        xpub = x;
        identityResolved = true;
      } catch (_e) {
        // pass
      }

      if (expectedAccountAddress !== undefined) {
        const normalize = (address: string) =>
          networkUtils.isEvmNetwork({ networkId })
            ? address.toLowerCase()
            : address;
        if (
          !identityResolved ||
          !expectedAccountAddress.trim() ||
          !accountAddress?.trim() ||
          normalize(expectedAccountAddress) !== normalize(accountAddress)
        )
          return null;
      }

      // the withUTXOs request deliberately carries no account context so
      // the server returns the tx's raw full input/output breakdown; skip
      // account-scoped vault extra params there too — the server rejects
      // `accountAddressArray` unless `accountAddress` accompanies it, and
      // the raw view needs no account semantics.
      const historyContext = (address: string) => ({
        ...requestContext,
        accountId,
        networkId,
        txid,
        withUTXOs,
        accountAddress: address,
      });
      const requestParams: IServerFetchAccountHistoryDetailParams = withUTXOs
        ? {
            accountId,
            networkId,
            txid,
            withUTXOs: true,
            privacyChainPoolId: params.privacyChainPoolId,
          }
        : {
            accountId,
            networkId,
            txid,
            xpub,
            accountAddress,
            privacyChainPoolId: params.privacyChainPoolId,
            ...(params.requestCurrency
              ? { requestCurrency: params.requestCurrency }
              : {}),
            // skip account-scoped vault extras when the address lookup
            // failed: the server rejects `accountAddressArray` without an
            // accompanying `accountAddress`, and other vault extras (e.g.
            // lightning auth) are equally meaningless with an empty address.
            ...(accountAddress
              ? await this.buildFetchHistoryListParams(
                  historyContext(accountAddress),
                )
              : {}),
          };
      const vault = await vaultFactory.getVault({ networkId, accountId });
      const resp = await vault.fetchAccountHistoryDetail(requestParams);

      if (params.fixConfirmedTxStatus) {
        void this.updateLocalHistoryConfirmedTxStatus({
          networkId,
          accountAddress,
          xpub,
          txid,
          status: getOnChainHistoryTxStatus(resp.data.data.data.status),
        });
      }
      return resp.data.data;
    } catch (e) {
      console.log(e);
      return null;
    }
  }

  @backgroundMethod()
  public async updateLocalHistoryConfirmedTxStatus(params: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    txid: string;
    status: EDecodedTxStatus;
  }) {
    await this.backgroundApi.simpleDb.localHistory.updateLocalHistoryConfirmedTxStatus(
      params,
    );
  }

  @backgroundMethod()
  public async decodeOnChainHistoryTx(params: {
    accountId: string;
    networkId: string;
    cachedTx?: IAccountHistoryTx;
    requestCurrency?: string;
    tx?: IOnChainHistoryTx;
    tokens?: Record<string, IOnChainHistoryTxToken>;
    nfts?: Record<string, IOnChainHistoryTxNFT>;
    accountAddress?: string;
    xpub?: string;
  }) {
    const {
      accountId,
      networkId,
      tx,
      tokens = {},
      nfts = {},
      cachedTx,
    } = params;
    if (cachedTx) {
      const restored = restoreHistoryAmounts(
        cachedTx,
        tx,
        tokens,
        params.requestCurrency,
      );
      return (await this.attachSwapHistoryForDisplay([restored]))[0];
    }
    if (!tx) return;
    let accountAddress = params.accountAddress;
    let xpub = params.xpub;

    try {
      const [x, a] = await Promise.all([
        this.backgroundApi.serviceAccount.getAccountXpub({
          accountId,
          networkId,
        }),
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        }),
      ]);
      accountAddress = a;
      xpub = x;
    } catch (_e) {
      // pass
    }

    const vault = await vaultFactory.getVault({ networkId, accountId });

    const resp = await vault.buildOnChainHistoryTx({
      accountId,
      networkId,
      accountAddress: accountAddress || '',
      xpub: xpub || '',
      onChainHistoryTx: tx,
      tokens,
      nfts,
    });

    if (resp) {
      const row = params.requestCurrency
        ? { ...resp, fiatCurrency: params.requestCurrency }
        : resp;
      return (await this.attachSwapHistoryForDisplay([row]))[0];
    }
  }

  @backgroundMethod()
  public async fetchTxDetails({
    accountId,
    networkId,
    txid,
    expectedAccountAddress,
  }: IFetchTxDetailsParams & { expectedAccountAddress?: string }) {
    return this.fetchHistoryTxDetails({
      accountId,
      networkId,
      txid,
      ...(expectedAccountAddress !== undefined
        ? { expectedAccountAddress }
        : undefined),
    });
  }

  @backgroundMethod()
  public async getAccountLocalHistoryPendingTxs(params: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
    tokenIdOnNetwork?: string;
    limit?: number;
  }) {
    const { accountAddress, xpub, networkId, tokenIdOnNetwork } = params;
    const localHistoryPendingTxs =
      await this.backgroundApi.simpleDb.localHistory.getAccountLocalHistoryPendingTxs(
        {
          networkId,
          accountAddress,
          xpub,
          tokenIdOnNetwork,
        },
      );

    return localHistoryPendingTxs;
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryPendingTxs(
    params: {
      networkId: string;
      accountAddress: string;
      xpub?: string;
      tokenIdOnNetwork?: string;
    }[],
  ) {
    const localHistoryPendingTxs =
      await this.backgroundApi.simpleDb.localHistory.getAccountsLocalHistoryPendingTxs(
        params,
      );

    return localHistoryPendingTxs;
  }

  @backgroundMethod()
  public async getLocalHistoryTxById(params: {
    accountId: string;
    networkId: string;
    historyId: string;
  }) {
    const { accountId, networkId, historyId } = params;
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);

    return this.backgroundApi.simpleDb.localHistory.getLocalHistoryTxById({
      networkId,
      accountAddress,
      xpub,
      historyId,
    });
  }

  @backgroundMethod()
  public async saveLocalHistoryPendingTxs(params: {
    networkId: string;
    accountAddress?: string;
    xpub?: string;
    pendingTxs: IAccountHistoryTx[];
  }) {
    const { networkId, accountAddress, xpub, pendingTxs } = params;

    return this.backgroundApi.simpleDb.localHistory.saveLocalHistoryPendingTxs({
      networkId,
      accountAddress,
      xpub,
      txs: pendingTxs,
    });
  }

  @backgroundMethod()
  public async clearLocalHistoryPendingTxs() {
    await this.backgroundApi.simpleDb.localHistory.clearLocalHistoryPendingTxs();
  }

  @backgroundMethod()
  public async clearLocalHistoryPendingTxByTxId(params: {
    accountId?: string;
    networkId: string;
    txid?: string;
    accountAddress?: string;
  }) {
    const { accountId, networkId, txid } = params;
    if (!networkId || !txid) {
      return false;
    }

    let accountAddress = params.accountAddress;
    let xpub: string | undefined;
    if (accountId) {
      try {
        [accountAddress, xpub] = await Promise.all([
          this.backgroundApi.serviceAccount.getAccountAddressForApi({
            accountId,
            networkId,
          }),
          this.backgroundApi.serviceAccount.getAccountXpub({
            accountId,
            networkId,
          }),
        ]);
      } catch (_e) {
        // fall back to the caller-provided account address
      }
    }

    if (!accountAddress && !xpub) {
      return false;
    }

    const localHistoryPendingTxs = await this.getAccountLocalHistoryPendingTxs({
      networkId,
      accountAddress: accountAddress ?? '',
      xpub,
    });
    const shouldIgnoreTxIdCase = networkUtils.isEvmNetwork({ networkId });
    const txidForCompare = shouldIgnoreTxIdCase ? txid.toLowerCase() : txid;
    const pendingTxsToClear = localHistoryPendingTxs.filter((tx) => {
      const pendingTxId = tx.decodedTx.txid;
      return (
        (shouldIgnoreTxIdCase ? pendingTxId?.toLowerCase() : pendingTxId) ===
        txidForCompare
      );
    });
    if (!pendingTxsToClear.length) {
      return false;
    }

    await simpleDb.localHistory.batchUpdateLocalHistoryTxs([
      {
        networkId,
        accountAddress: accountAddress ?? '',
        xpub,
        confirmedTxs: pendingTxsToClear,
      },
    ]);
    appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
    return true;
  }

  @backgroundMethod()
  public async clearLocalHistory() {
    return this.backgroundApi.simpleDb.localHistory.clearLocalHistory();
  }

  @backgroundMethod()
  public async getAccountLocalHistoryConfirmedTxs(params: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
    tokenIdOnNetwork?: string;
    limit?: number;
  }) {
    const { accountAddress, xpub, networkId, tokenIdOnNetwork } = params;
    const localHistoryConfirmedTxs =
      await this.backgroundApi.simpleDb.localHistory.getAccountLocalHistoryConfirmedTxs(
        {
          networkId,
          accountAddress,
          xpub,
          tokenIdOnNetwork,
        },
      );

    return localHistoryConfirmedTxs;
  }

  @backgroundMethod()
  public async getAccountsLocalHistoryConfirmedTxs(
    params: {
      networkId: string;
      accountAddress: string;
      xpub?: string;
      tokenIdOnNetwork?: string;
    }[],
  ) {
    const localHistoryConfirmedTxs =
      await this.backgroundApi.simpleDb.localHistory.getAccountsLocalHistoryConfirmedTxs(
        params,
      );

    return localHistoryConfirmedTxs;
  }

  @backgroundMethod()
  public async getAccountLocalPendingTxsNonceList(params: {
    networkId: string;
    accountId: string;
  }) {
    const { networkId, accountId } = params;
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);
    return this.backgroundApi.simpleDb.localHistory.getPendingNonceList({
      networkId,
      accountAddress,
      xpub,
    });
  }

  @backgroundMethod()
  public async saveSendConfirmHistoryTxs(params: {
    networkId: string;
    accountId: string;
    data: ISendTxOnSuccessData;
    replaceTxInfo?: IReplaceTxInfo;
    primeInfiniPayment?: IAccountHistoryTx['primeInfiniPayment'];
  }) {
    const { networkId, accountId, data, replaceTxInfo, primeInfiniPayment } =
      params;

    if (!data || !data.decodedTx) {
      return;
    }

    const { decodedTx, signedTx } = data;
    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });

    const vault = await vaultFactory.getVault({ networkId, accountId });
    const newHistoryTx = await vault.buildHistoryTx({
      decodedTx,
      signedTx,
      isSigner: true,
      isLocalCreated: true,
    });
    if (primeInfiniPayment) {
      newHistoryTx.primeInfiniPayment = primeInfiniPayment;
    }

    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);

    if (signedTx.stakingInfo) {
      newHistoryTx.stakingInfo = signedTx.stakingInfo;
    }

    if (vaultSettings.replaceTxEnabled) {
      try {
        newHistoryTx.decodedTx.encodedTxEncrypted =
          newHistoryTx.decodedTx.encodedTxEncrypted ||
          (await this.backgroundApi.servicePassword.encryptByInstanceId(
            JSON.stringify(decodedTx.encodedTx),
          ));
      } catch (error) {
        console.error(error);
      }
    }

    let prevTx: IAccountHistoryTx | undefined;
    if (replaceTxInfo && replaceTxInfo.replaceHistoryId) {
      prevTx = await simpleDb.localHistory.getLocalHistoryTxById({
        historyId: replaceTxInfo.replaceHistoryId,
        networkId,
        accountAddress,
        xpub,
      });
      if (prevTx) {
        if (prevTx.stakingInfo && !newHistoryTx.stakingInfo) {
          newHistoryTx.stakingInfo = prevTx.stakingInfo;
        }
        prevTx.decodedTx.status = EDecodedTxStatus.Dropped;
        prevTx.replacedNextId = newHistoryTx.id;

        newHistoryTx.replacedPrevId = prevTx.id;
        newHistoryTx.replacedType = replaceTxInfo.replaceType;
        newHistoryTx.decodedTx.interactInfo =
          newHistoryTx.decodedTx.interactInfo || prevTx.decodedTx.interactInfo;

        if (replaceTxInfo.replaceType === EReplaceTxType.Cancel) {
          newHistoryTx.decodedTx.actions =
            prevTx.decodedTx.actions || newHistoryTx.decodedTx.actions;
        }

        // if the prev tx is a cancel tx, the new tx should keep canceled status
        if (prevTx.replacedType === EReplaceTxType.Cancel) {
          newHistoryTx.decodedTx.actions =
            prevTx.decodedTx.actions || newHistoryTx.decodedTx.actions;
          newHistoryTx.replacedType = EReplaceTxType.Cancel;
        }

        void this.backgroundApi.serviceSwap
          .updateSwapHistoryTx({
            accountId: prevTx.decodedTx.accountId,
            networkId,
            oldTxId: prevTx.decodedTx.txid,
            newTxId: newHistoryTx.decodedTx.txid,
            status:
              newHistoryTx.replacedType === EReplaceTxType.Cancel
                ? ESwapTxHistoryStatus.CANCELING
                : ESwapTxHistoryStatus.PENDING,
          })
          .catch((error: unknown) => {
            defaultLogger.swap.swapSendTx.consoleError(
              'Swap replacement history update failed',
              {
                errorType: error instanceof Error ? error.name : 'UnknownError',
              },
            );
          });

        // Listen for staking transaction speed-up changes
        void this.backgroundApi.serviceStaking.updateOrderStatusByTxId({
          currentTxId: prevTx.decodedTx.txid,
          newTxId: newHistoryTx.decodedTx.txid,
          status:
            replaceTxInfo.replaceType === EReplaceTxType.Cancel
              ? EDecodedTxStatus.Removed
              : EDecodedTxStatus.Pending,
        });

        // A funding record waiting on the replaced transaction follows it
        // (PR-30); the save never waits on it
        const replacement = {
          networkId,
          prevTxId: prevTx.decodedTx.txid,
          nextTxId: newHistoryTx.decodedTx.txid,
          cancel: newHistoryTx.replacedType === EReplaceTxType.Cancel,
          nonce: prevTx.decodedTx.nonce,
        };
        void Promise.resolve()
          .then(() =>
            this.backgroundApi.serviceStaking.recordEarnFundingReplacement(
              replacement,
            ),
          )
          .catch((error: unknown) => {
            defaultLogger.staking.page.workflowDiagnostic(
              { flow: 'funding', step: 'recordReplacement', networkId },
              error,
            );
          });
      }
    }

    if (prevTx) {
      await this.backgroundApi.simpleDb.localHistory.batchUpdateLocalHistoryTxs(
        [
          {
            networkId,
            accountAddress,
            xpub,
            confirmedTxs: [prevTx],
          },
        ],
      );
    }

    await this.saveLocalHistoryPendingTxs({
      networkId,
      accountAddress,
      xpub,
      pendingTxs: [newHistoryTx],
    });

    if (replaceTxInfo) {
      appEventBus.emit(EAppEventBusNames.HistoryTxStatusChanged, undefined);
    }

    // refresh BTC fresh address for HD or HW accounts if needed
    void this.backgroundApi.serviceFreshAddress.syncBTCFreshAddressByAccountId({
      accountId,
      networkId,
    });
  }

  @backgroundMethod()
  public async getLocalHistoryMinPendingNonce(params: {
    networkId: string;
    accountAddress: string;
    xpub?: string;
  }) {
    return this.backgroundApi.simpleDb.localHistory.getMinPendingNonce(params);
  }

  @backgroundMethod()
  public async canAccelerateTx({
    networkId,
    accountId,
    encodedTx,
    txId,
  }: {
    networkId: string;
    accountId: string;
    encodedTx: IEncodedTx;
    txId: string;
  }) {
    const vault = await vaultFactory.getVault({ networkId, accountId });
    return vault.canAccelerateTx({ encodedTx, txId });
  }

  // Authoritative check for whether a pending tx can still be replaced
  // (speed up / cancel). Combines the local checks (pending status, replace
  // enabled, earliest local pending nonce) with an on-chain nonce re-validation
  // so an already-confirmed/replaced tx is not sent to the backend (which would
  // reject the replacement with error code 40024). Runs in bg, where the
  // localHistory and on-chain nonce are authoritative (main holds a stale copy).
  @backgroundMethod()
  public async checkReplaceTxAvailability({
    accountId,
    networkId,
    historyTx,
  }: {
    accountId: string;
    networkId: string;
    historyTx: IAccountHistoryTx;
  }): Promise<{
    available: boolean;
    reason?: 'notReplaceable' | 'notEarliestPending' | 'nonceConsumed';
  }> {
    const { decodedTx } = historyTx;
    const { status, encodedTx, nonce, txid } = decodedTx;

    if (status !== EDecodedTxStatus.Pending || !encodedTx) {
      return { available: false, reason: 'notReplaceable' };
    }

    const vaultSettings =
      await this.backgroundApi.serviceNetwork.getVaultSettings({ networkId });
    if (!vaultSettings.replaceTxEnabled) {
      return { available: false, reason: 'notReplaceable' };
    }

    // Only the earliest local pending tx is replaceable.
    const isEarliest = await this.canAccelerateTx({
      accountId,
      networkId,
      encodedTx,
      txId: txid,
    });
    if (!isEarliest) {
      return { available: false, reason: 'notEarliestPending' };
    }

    // On-chain nonce re-validation (fail-open inside the precheck). If the
    // target nonce has already been consumed on-chain, the original tx is
    // confirmed/replaced and can no longer be sped up or canceled.
    if (vaultSettings.nonceRequired && !isNil(nonce)) {
      const { consumed } =
        await this.backgroundApi.serviceSend.precheckReplaceTxNonceConsumed({
          accountId,
          networkId,
          targetNonce: nonce,
        });
      if (consumed) {
        return { available: false, reason: 'nonceConsumed' };
      }
    }

    return { available: true };
  }

  // Remove a stale local pending tx whose nonce has already been consumed
  // on-chain, so its speed-up / cancel buttons disappear. Emits
  // HistoryTxStatusChanged via clearLocalHistoryPendingTxByTxId.
  @backgroundMethod()
  public async resolveStalePendingReplaceTx({
    accountId,
    networkId,
    txid,
    replaceHistoryId,
  }: {
    accountId: string;
    networkId: string;
    txid?: string;
    replaceHistoryId?: string;
  }) {
    let targetTxid = txid;
    if (!targetTxid && replaceHistoryId) {
      const prevTx = await this.getLocalHistoryTxById({
        accountId,
        networkId,
        historyId: replaceHistoryId,
      });
      targetTxid = prevTx?.decodedTx.txid;
    }
    if (!targetTxid) {
      return false;
    }
    return this.clearLocalHistoryPendingTxByTxId({
      accountId,
      networkId,
      txid: targetTxid,
    });
  }

  @backgroundMethod()
  public async checkTxSpeedUpStateEnabled({
    networkId,
    accountId,
    historyTx,
  }: {
    networkId: string;
    accountId: string;
    historyTx: IAccountHistoryTx;
  }) {
    const vault = await vaultFactory.getVault({
      networkId,
      accountId,
    });
    return vault.checkTxSpeedUpStateEnabled({ historyTx });
  }

  @backgroundMethod()
  public async getReplaceInfoForBtc(params: {
    networkId: string;
    accountId: string;
    txid: string;
  }) {
    const { networkId, accountId, txid } = params;
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
    ]);

    const pendingTxs =
      await this.backgroundApi.serviceHistory.getAccountLocalHistoryPendingTxs({
        networkId,
        accountAddress,
        xpub,
      });
    const pendingTxIds = pendingTxs
      .filter((tx) => tx.decodedTx.networkId === networkId)
      .map((tx) => tx.decodedTx.txid);

    const btcReplaceStateMap = await this.fetchBtcReplaceStateFromF2pool({
      networkId,
      txIds: pendingTxIds,
    });
    return btcReplaceStateMap?.[txid] ?? EBtcF2poolReplaceState.NOT_ACCELERATED;
  }

  @backgroundMethod()
  public async fetchBtcReplaceStateFromF2pool(params: {
    networkId: string;
    txIds: string[];
  }) {
    return this.memoizedFetchBtcReplaceState(params);
  }

  private memoizedFetchBtcReplaceState = memoizee(
    async (params: {
      networkId: string;
      txIds: string[];
    }): Promise<Record<string, number>> => {
      console.log('🚀 call f2pool api:', params.txIds);
      const { txIds } = params;

      const [btcReplaceStateMap] =
        await this.backgroundApi.serviceAccountProfile.sendProxyRequest<
          Record<string, number>
        >({
          networkId: 'btc--0',
          body: [
            {
              route: 'f2pool',
              params: {
                url: '/user/tx-acc/onekey-query',
                method: 'GET',
                params: {},
                data: {
                  txids: txIds,
                },
              },
            },
          ],
        });

      return btcReplaceStateMap;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 3 }),
    },
  );

  @backgroundMethod()
  public async updateLocalAddressesInfo({
    data,
    merge = true,
  }: {
    data: Record<string, IAddressInfo>;
    merge?: boolean;
  }) {
    return this.backgroundApi.simpleDb.addressInfo.updateAddressesInfo({
      data,
      merge,
    });
  }

  @backgroundMethod()
  public async clearLocalAddressesInfo() {
    return this.backgroundApi.simpleDb.addressInfo.clearAddressesInfo();
  }

  @backgroundMethod()
  public async getLocalAddressesInfo() {
    return this.backgroundApi.simpleDb.addressInfo.getAddressesInfo();
  }

  @backgroundMethod()
  async migrateFilterScamHistorySetting() {
    const appStatus = await simpleDb.appStatus.getRawData();
    if (appStatus?.filterScamHistorySettingMigrated) {
      console.log('migrateFilterScamHistorySetting: already migrated');
      return;
    }

    await this.backgroundApi.serviceSetting.setFilterScamHistoryEnabled(true);

    await simpleDb.appStatus.setRawData(
      (v): ISimpleDBAppStatus => ({
        ...v,
        filterScamHistorySettingMigrated: true,
      }),
    );
  }
}

export default ServiceHistory;
