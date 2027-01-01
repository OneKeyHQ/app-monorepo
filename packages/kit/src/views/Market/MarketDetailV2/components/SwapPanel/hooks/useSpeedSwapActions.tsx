import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  OrderBalance,
  hashify,
  normalizeBuyTokenBalance,
  timestamp,
} from '@cowprotocol/contracts';
import BigNumber from 'bignumber.js';
import { ethers } from 'ethers';
import { cloneDeep } from 'lodash';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSelectedDeriveTypeAtom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2/atoms';
import { getSelectedDeriveTypeForNetwork } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2/marketDeriveType';
import {
  useSwapActions,
  useSwapFromTokenAmountAtom,
  useSwapManualSelectQuoteProvidersAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteCurrentEventReceivedCountAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventErrorAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapQuoteFetchingAtom,
  useSwapQuoteListAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapShouldRefreshQuoteAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  getSwapQuoteProgressState,
  isSwapNoProviderSupportsTrade,
  isSwapQuoteEventFetching,
  isSwapQuoteRequestForCurrentInput,
  isSwapZeroProviderQuoteCompleted,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import {
  getGasAccountErrorEntryForError,
  getGasAccountErrorMessageKey,
} from '@onekeyhq/kit/src/views/SignatureConfirm/constants/gasAccountErrorCodes';
import { useSwapStockSelectedBalanceSync } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapStockSelectedBalanceSync';
import { type ISwapReviewStepTexts } from '@onekeyhq/kit/src/views/Swap/utils/buildSwapReviewState';
import { logDirectSwapGasAccountDecision } from '@onekeyhq/kit/src/views/Swap/utils/gasAccountAnalytics';
import {
  type ISwapMaxAmountSnapshot,
  buildSwapMaxAmountSnapshot,
  getSwapDisplayAmount,
  getSwapDisplayRate,
  getSwapRawInputAmount,
  isSwapMaxAmountCurrent,
  isSwapReviewMultiplierCurrent,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  checkSwapLatestBalanceSufficient,
  getSwapRequiredNativeBalanceAmount,
} from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import {
  type ISwapReviewAnalytics,
  type ISwapReviewPreparation,
  getSwapReviewErrorMessage,
  logSwapReviewApiResult,
  measureSwapReviewStage,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import { ESwapReviewRebuildPhase } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewRebuildStateMachine';
import type {
  ISwapReviewAdapter,
  ISwapReviewApproveBroadcastResult,
  ISwapReviewCustomPriorityFee,
  ISwapReviewGasInfoEntry,
  ISwapReviewState,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import {
  buildCustomSlippageQuoteResultCtx,
  buildRebuiltSwapReviewQuoteResult,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import {
  getStockTradeAnalyticsPayload,
  getSwapAnalyticsCategoryFromQuoteResult,
} from '@onekeyhq/kit/src/views/Swap/utils/swapStockAnalytics';
import { getSwapExecutionTypeFromQuoteResult } from '@onekeyhq/kit/src/views/Swap/utils/swapTypeUtils';
import {
  useCurrencyPersistAtom,
  useInAppNotificationAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IApproveInfo,
  IBuildUnsignedTxParams,
  IWrappedInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { OneKeyError, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { getGasAccountRequestStage } from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import type { IGasAccountAnalyticsContext } from '@onekeyhq/shared/src/logger/scopes/transaction/types';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { shouldReserveSwapGas } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import {
  buildSwapHistoryNetworkFromServer,
  buildSwapHistoryNetworkPlaceholder,
} from '@onekeyhq/shared/src/utils/swapHistoryNetworkUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import {
  EMessageTypesEth,
  ESigningScheme,
} from '@onekeyhq/shared/types/message';
import type { ISwapReviewAnalyticsContext } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import {
  SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS,
  wrappedTokens,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapApproveTransaction,
  ISwapNativeTokenReserveGas,
  ISwapSlippageSegmentItem,
  ISwapToken,
  ISwapTokenBase,
  ISwapTxHistory,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapApproveTransactionStatus,
  ESwapNetworkFeeLevel,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapTabSwitchType,
  ESwapTradeSource,
  ESwapTxHistoryStatus,
  EWrappedType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISendTxBaseParams,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { shouldJumpToMarketTradeFallback } from '../components/ActionButton.utils';
import { buildMarketStockQuoteDisplay } from '../utils/marketStockQuoteDisplayUtils';

import { buildMarketExecutionPayload } from './marketBuildExecutionUtils';
import {
  buildMarketGasInfoFeeInfo,
  estimateMarketApproveGasInfos,
  estimateMarketDirectGasInfos,
  estimateMarketPresetGasFeeFiatValues,
  prepareMarketDirectUnsignedTx,
  resolveMarketPresetNativeTokenPrice,
  sendMarketDirectUnsignedTxs,
} from './marketDirectSendTx';
import { resolveMarketReviewAllowanceState } from './marketReviewAllowance';
import {
  buildMarketReviewRateDifference,
  buildMarketReviewState,
  shouldAutoContinueMarketResetApprove,
  shouldSkipMarketSignedPrebuild,
} from './marketReviewExecutionUtils';
import {
  buildMarketReviewShouldFallback,
  mergeMarketBuildResultWithQuote,
  resolveMarketQuoteActionState,
  resolveMarketSelectedQuoteSlippage,
} from './marketSwapBuildUtils';
import {
  areMarketApproveAmountsEqual,
  assertMarketReviewQuoteResult,
  assertMarketSignedBuildInvariant,
  attachMarketOneInchFusionSignature,
  buildMarketApproveInfos,
  buildMarketSwapApprovingTransaction,
  buildWrappedMarketQuoteResult,
  canReuseMarketSigningQuoteResult,
  extractMarketSwapSuccessResult,
  normalizeMarketReviewQuoteResult,
} from './marketSwapReviewUtils';
import { usePaymentTokenPrice } from './usePaymentTokenPrice';
import { ESwapDirection } from './useTradeType';

import type { IMarketPresetPriorityFeeOverride } from './marketPresetSettings';

export type IMarketSwapReviewAdapter = ISwapReviewAdapter;

type IMarketReviewExecutionSnapshot = {
  reviewAnalytics?: ISwapReviewAnalytics;
  strictCurrencyConversion: boolean;
  kind: 'swap' | 'wrap';
  accountAddress: string;
  accountId: string;
  networkId: string;
  shouldFallback: boolean;
  quoteResult: IFetchQuoteResult;
  buildUnsignedParams: ISendTxBaseParams & IBuildUnsignedTxParams;
  swapInfo: ISwapTxInfo;
  buildRes?: IFetchBuildTxResponse;
  gasAccountAnalyticsContext?: IGasAccountAnalyticsContext;
  gasAccountAnalyticsNativeBalance?: string;
  // customPriorityFee is owned by the swapStepNetFeeLevel atom; never snapshot
  // it here, or a cleared preset fee would resurrect via `?? snapshot.value`.
};

type ICheckSwapLatestBalanceSufficient = (params: {
  token: ISwapToken;
  amount: string;
  accountAddress?: string;
  accountId?: string;
}) => Promise<
  | {
      isSufficient: true;
    }
  | {
      isSufficient: false;
      balance: string;
      requiredAmount: string;
      tokenSymbol: string;
    }
>;

const checkLatestBalanceSufficient =
  checkSwapLatestBalanceSufficient as ICheckSwapLatestBalanceSufficient;

export function parseMarketTokenBalance(balanceParsed?: string | null) {
  if (balanceParsed === undefined || balanceParsed === null) {
    return undefined;
  }

  const balance = new BigNumber(balanceParsed);
  return balance.isFinite() && !balance.isNaN() && !balance.isNegative()
    ? balance
    : undefined;
}

export function isMarketUserCancelledError(error: unknown) {
  const normalizedError = error as
    | {
        code?: number;
        key?: string;
        message?: string;
      }
    | undefined;

  return (
    normalizedError?.key === 'global.cancel' ||
    normalizedError?.code === 803 ||
    normalizedError?.message?.toLowerCase().includes('reject') === true
  );
}

export function isMarketQuoteResultForPair({
  fromToken,
  quoteResult,
  toToken,
}: {
  fromToken: ISwapTokenBase;
  quoteResult?: IFetchQuoteResult;
  toToken: ISwapTokenBase;
}) {
  return Boolean(
    quoteResult &&
    equalTokenNoCaseSensitive({
      token1: quoteResult.fromTokenInfo,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({
      token1: quoteResult.toTokenInfo,
      token2: toToken,
    }) &&
    isSwapReviewMultiplierCurrent(quoteResult.fromTokenInfo, fromToken) &&
    isSwapReviewMultiplierCurrent(quoteResult.toTokenInfo, toToken),
  );
}

export function buildMarketReviewTokens({
  tradeType,
  fromToken,
  toToken,
  tradeTokenPrice,
  tradeTokenCurrency,
}: {
  tradeType: ESwapDirection;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  tradeTokenPrice?: BigNumber;
  tradeTokenCurrency?: string;
}) {
  if (!tradeTokenPrice || tradeTokenPrice.isNaN() || !tradeTokenPrice.gt(0)) {
    return { fromToken, toToken };
  }

  const resolvedPrice = tradeTokenPrice.toFixed();

  if (tradeType === ESwapDirection.BUY) {
    return {
      fromToken: {
        ...fromToken,
        price: resolvedPrice,
        currency: tradeTokenCurrency ?? fromToken.currency,
      },
      toToken,
    };
  }

  return {
    fromToken,
    toToken: {
      ...toToken,
      price: resolvedPrice,
      currency: tradeTokenCurrency ?? toToken.currency,
    },
  };
}

type IMarketSwapBuildCtx = {
  cowSwapOrderId?: string;
  oneInchFusionOrderHash?: string;
  changeHeroOrderId?: string;
};

function buildMarketSwapHistoryNetwork(token: ISwapToken) {
  const presetNetwork = Object.values(presetNetworksMap).find(
    (network) => network.id === token.networkId,
  );
  return presetNetwork
    ? buildSwapHistoryNetworkFromServer({ network: presetNetwork, token })
    : buildSwapHistoryNetworkPlaceholder(token);
}

export function buildMarketSwapHistoryItem({
  swapInfo,
  txHash,
  gasFeeFiatValue,
  gasFeeInNative,
  currency,
  currencyId,
  now = Date.now,
}: {
  swapInfo: ISwapTxInfo;
  txHash?: string;
  gasFeeFiatValue?: string;
  gasFeeInNative?: string;
  currency?: string;
  currencyId?: string;
  now?: () => number;
}) {
  const buildCtx = swapInfo.swapBuildResData.ctx as
    | IMarketSwapBuildCtx
    | undefined;
  const serviceOrderId =
    swapInfo.swapBuildResData.orderId ??
    swapInfo.swapBuildResData.result?.quoteId;
  const historyOrderId =
    swapInfo.swapBuildResData.swftOrder?.orderId ??
    (txHash
      ? (buildCtx?.cowSwapOrderId ??
        buildCtx?.oneInchFusionOrderHash ??
        buildCtx?.changeHeroOrderId)
      : (serviceOrderId ??
        buildCtx?.cowSwapOrderId ??
        buildCtx?.oneInchFusionOrderHash ??
        buildCtx?.changeHeroOrderId));
  const useOrderId = Boolean(
    (!txHash && historyOrderId) ||
    buildCtx?.cowSwapOrderId ||
    buildCtx?.oneInchFusionOrderHash,
  );

  const swapHistoryItem: ISwapTxHistory = {
    status: ESwapTxHistoryStatus.PENDING,
    currency,
    currencyId,
    accountInfo: {
      sender: {
        accountId: swapInfo.sender.accountInfo?.accountId,
        networkId: swapInfo.sender.accountInfo?.networkId,
      },
      receiver: {
        accountId: swapInfo.receiver.accountInfo?.accountId,
        networkId: swapInfo.receiver.accountInfo?.networkId,
      },
    },
    baseInfo: {
      toAmount: swapInfo.receiver.amount,
      fromAmount: swapInfo.sender.amount,
      fromToken: swapInfo.sender.token,
      toToken: swapInfo.receiver.token,
      fromNetwork: buildMarketSwapHistoryNetwork(swapInfo.sender.token),
      toNetwork: buildMarketSwapHistoryNetwork(swapInfo.receiver.token),
    },
    txInfo: {
      txId: txHash,
      useOrderId,
      gasFeeFiatValue,
      gasFeeInNative,
      orderId: historyOrderId,
      sender: swapInfo.accountAddress,
      receiver: swapInfo.receivingAddress,
    },
    date: {
      created: now(),
      updated: now(),
    },
    swapInfo: {
      instantRate: swapInfo.swapBuildResData.result?.instantRate ?? '',
      provider: swapInfo.swapBuildResData.result?.info,
      socketBridgeScanUrl: swapInfo.swapBuildResData.socketBridgeScanUrl,
      oneKeyFee: swapInfo.swapBuildResData.result?.fee?.percentageFee,
      protocolFee: swapInfo.swapBuildResData.result?.fee?.protocolFees,
      hideProtocolFee: true,
      otherFeeInfos: swapInfo.swapBuildResData.result?.fee?.otherFeeInfos ?? [],
      orderId: serviceOrderId,
      supportUrl: swapInfo.swapBuildResData.result?.supportUrl,
      orderSupportUrl: swapInfo.swapBuildResData.result?.orderSupportUrl,
      oneKeyFeeExtraInfo: swapInfo.swapBuildResData.result?.oneKeyFeeExtraInfo,
    },
    ctx: swapInfo.swapBuildResData.ctx,
  };

  return {
    swapHistoryItem,
    historyOrderId,
  };
}

export function useSpeedSwapActions(props: {
  marketToken: ISwapToken;
  tradeToken: ISwapTokenBase;
  tradeType: ESwapDirection;
  swapType?: ESwapTabSwitchType;
  fromTokenAmount: string;
  maxAmountSnapshot?: ISwapMaxAmountSnapshot;
  slippageItem: ISwapSlippageSegmentItem;
  antiMEV: boolean;
  isCustomRpcUnavailable?: boolean;
  isReviewDialogOpen?: boolean;
  executionReady?: boolean;
  supportSpeedSwap?: boolean;
  isAccountNetworkSupported?: boolean;
  onCloseReviewDialog?: () => void | Promise<void>;
  /**
   * Live per-stock open state from the token detail. Flips refresh the current
   * provider quote so a stale server-reported closed error clears on reopen.
   * Market status itself never gates quoting.
   */
  stockIsOpen?: boolean;
}) {
  const {
    marketToken,
    fromTokenAmount,
    maxAmountSnapshot,
    tradeToken,
    tradeType,
    swapType = ESwapTabSwitchType.SWAP,
    slippageItem,
    antiMEV,
    isCustomRpcUnavailable,
    isReviewDialogOpen,
    executionReady: pairExecutionReady = true,
    supportSpeedSwap = true,
    isAccountNetworkSupported = true,
    onCloseReviewDialog,
    stockIsOpen,
  } = props;
  const { key: slippageMode, value: slippage } = slippageItem;

  const intl = useIntl();
  const [inAppNotificationAtom, setInAppNotificationAtom] =
    useInAppNotificationAtom();
  const [settingsAtom] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const { activeAccount: account } = useActiveAccount({ num: 0 });
  const [shouldApprove, setShouldApprove] = useState(false);
  const [shouldResetApprove, setShouldResetApprove] = useState(false);
  const tokenAllowanceRequestIdRef = useRef(0);
  const [speedSwapBuildTxLoading, setSpeedSwapBuildTxLoading] = useState(false);
  const [checkTokenAllowanceLoading, setCheckTokenAllowanceLoading] =
    useState(false);
  const [fetchBalanceLoading, setFetchBalanceLoading] = useState(false);
  const [swapNativeTokenReserveGas, setSwapNativeTokenReserveGas] = useState<
    ISwapNativeTokenReserveGas[]
  >([]);
  const [priceRate, setPriceRate] = useState<
    | {
        rate?: number;
        fromTokenSymbol?: string;
        toTokenSymbol?: string;
        loading?: boolean;
      }
    | undefined
  >(undefined);
  // The paying token's balance and the multiplier the same response carried
  // (Wallet's, for a SOL/TON token): the figure shown and Max read one unit.
  const [balanceSnapshot, setBalanceSnapshot] = useState<{
    token: Pick<ISwapTokenBase, 'networkId' | 'contractAddress'>;
    accountId: string;
    balance: BigNumber;
    balanceMultiplier?: string;
    refreshRevision: number;
  }>();
  const balanceRequestIdRef = useRef(0);
  const priceRequestIdRef = useRef(0);
  const reviewExecutionSnapshotRef = useRef<
    IMarketReviewExecutionSnapshot | undefined
  >(undefined);
  const [selectedQuoteResult] = useSwapQuoteCurrentSelectAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [quoteList] = useSwapQuoteListAtom();
  const [quoteFetching] = useSwapQuoteFetchingAtom();
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [currentEventReceivedCount] =
    useSwapQuoteCurrentEventReceivedCountAtom();
  const [quoteEventError] = useSwapQuoteEventErrorAtom();
  const [shouldRefreshQuote] = useSwapShouldRefreshQuoteAtom();
  const [, setSwapFromToken] = useSwapSelectFromTokenAtom();
  const [, setSwapToToken] = useSwapSelectToTokenAtom();
  const [, setSwapFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setSwapToTokenAmount] = useSwapToTokenAmountAtom();
  const [, setSwapTypeSwitch] = useSwapTypeSwitchAtom();
  const [, setManualSelectQuoteProvider] =
    useSwapManualSelectQuoteProvidersAtom();
  const {
    quoteAction,
    quoteEventHandler,
    resetQuoteAction,
    cleanQuoteInterval,
    closeQuoteEvent,
    selectStockExecutionTokens,
  } = useSwapActions().current;
  const quoteRequestIdRef = useRef(quoteActionLock.quoteRequestId);
  quoteRequestIdRef.current = quoteActionLock.quoteRequestId;
  const stockExecutionTokenSyncIdRef = useRef(0);
  const gasAccountDecisionSnapshotsRef = useRef(
    new WeakSet<IMarketReviewExecutionSnapshot>(),
  );
  const effectiveSpenderAddress =
    selectedQuoteResult?.allowanceResult?.allowanceTarget ?? '';

  const [multiplierRefresh, setMultiplierRefresh] = useState<{
    scope: string;
    revision: number;
    tokens: Pick<ISwapToken, 'networkId' | 'contractAddress'>[];
  }>();
  const marketNetworkId = marketToken.networkId;
  const marketAddress = marketToken.contractAddress;
  const marketIsNative = marketToken.isNative;
  const marketMultiplier = marketToken.balanceMultiplier;
  const tradeNetworkId = tradeToken.networkId;
  const tradeAddress = tradeToken.contractAddress;
  const tradeIsNative = tradeToken.isNative;
  const tradeMultiplier = tradeToken.balanceMultiplier;
  const multiplierScope = `${tradeType}:${marketNetworkId}:${marketAddress}:${tradeNetworkId}:${tradeAddress}`;
  const [multiplierDetails, setMultiplierDetails] = useState<{
    isLoading: boolean;
    result?: Array<
      | {
          token: Pick<
            ISwapToken,
            'networkId' | 'contractAddress' | 'isNative' | 'balanceMultiplier'
          >;
          detail?: ISwapToken;
          requireFreshBalanceMultiplier: boolean;
        }
      | undefined
    >;
  }>({ isLoading: true });
  useEffect(() => {
    let cancelled = false;
    const tokens = [
      {
        networkId: marketNetworkId,
        contractAddress: marketAddress,
        isNative: marketIsNative,
        balanceMultiplier: marketMultiplier,
      },
      {
        networkId: tradeNetworkId,
        contractAddress: tradeAddress,
        isNative: tradeIsNative,
        balanceMultiplier: tradeMultiplier,
      },
    ];
    setMultiplierDetails({ isLoading: true });
    void Promise.all(
      tokens.map(async (token) => {
        if (!token.networkId || (!token.contractAddress && !token.isNative))
          return undefined;
        try {
          const requireFreshBalanceMultiplier = Boolean(
            multiplierRefresh?.scope === multiplierScope &&
            multiplierRefresh.tokens.some((item) =>
              equalTokenNoCaseSensitive({ token1: item, token2: token }),
            ),
          );
          const details =
            await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: token.networkId,
              contractAddress: token.contractAddress,
              currency: 'usd',
              throwOnError: true,
              ...(requireFreshBalanceMultiplier
                ? { requireFreshBalanceMultiplier }
                : {}),
            });
          return { token, detail: details?.[0], requireFreshBalanceMultiplier };
        } catch {
          return undefined;
        }
      }),
    ).then((result) => {
      if (!cancelled) setMultiplierDetails({ isLoading: false, result });
    });
    return () => {
      cancelled = true;
    };
  }, [
    marketNetworkId,
    marketAddress,
    marketIsNative,
    marketMultiplier,
    tradeNetworkId,
    tradeAddress,
    tradeIsNative,
    tradeMultiplier,
    multiplierRefresh,
    multiplierScope,
  ]);
  const multiplierMetadataReady = [marketToken, tradeToken].every((token) =>
    multiplierDetails.result?.some(
      (item) =>
        item?.detail &&
        equalTokenNoCaseSensitive({ token1: item.token, token2: token }) &&
        item.token.balanceMultiplier === token.balanceMultiplier &&
        (!item.requireFreshBalanceMultiplier ||
          tokenRebaseUtils.isValidBalanceMultiplier(
            item.detail.balanceMultiplier,
          )) &&
        ((item.detail.balanceMultiplier ?? token.balanceMultiplier) ===
          undefined ||
          tokenRebaseUtils.isValidBalanceMultiplier(
            item.detail.balanceMultiplier ?? token.balanceMultiplier,
          )) &&
        (equalTokenNoCaseSensitive({ token1: item.detail, token2: token }) ||
          (token.isNative &&
            item.detail.isNative &&
            item.detail.networkId === token.networkId)),
    ),
  );
  const payingToken =
    tradeType === ESwapDirection.BUY ? tradeToken : marketToken;
  const payingTokenRefreshRevision =
    multiplierRefresh?.scope === multiplierScope &&
    multiplierRefresh.tokens.some((item) =>
      equalTokenNoCaseSensitive({ token1: item, token2: payingToken }),
    )
      ? multiplierRefresh.revision
      : 0;
  const currentBalanceSnapshot =
    balanceSnapshot &&
    balanceSnapshot.refreshRevision === payingTokenRefreshRevision &&
    equalTokenNoCaseSensitive({
      token1: balanceSnapshot.token,
      token2: payingToken,
    })
      ? balanceSnapshot
      : undefined;
  const payingMetadataDetailMultiplier = useMemo(() => {
    const match = multiplierDetails.result?.find(
      (item) =>
        item?.detail &&
        equalTokenNoCaseSensitive({
          token1: item.token,
          token2: payingToken,
        }),
    );
    return match?.detail?.balanceMultiplier;
  }, [multiplierDetails.result, payingToken]);
  const { fromToken, toToken, balanceToken } = useMemo(() => {
    const withMultiplier = (token: ISwapToken) => {
      if (
        currentBalanceSnapshot?.balanceMultiplier !== undefined &&
        equalTokenNoCaseSensitive({
          token1: currentBalanceSnapshot.token,
          token2: token,
        })
      ) {
        return {
          ...token,
          balanceMultiplier: currentBalanceSnapshot.balanceMultiplier,
        };
      }
      const match = multiplierDetails.result?.find(
        (item) =>
          item &&
          equalTokenNoCaseSensitive({ token1: item.token, token2: token }),
      );
      return match?.detail?.balanceMultiplier === undefined
        ? token
        : { ...token, balanceMultiplier: match.detail.balanceMultiplier };
    };
    const market = withMultiplier(marketToken);
    const trade = withMultiplier(tradeToken);
    if (tradeType === ESwapDirection.BUY) {
      return {
        fromToken: trade,
        toToken: market,
        balanceToken: trade,
      };
    }
    return {
      fromToken: market,
      toToken: trade,
      balanceToken: market,
    };
  }, [
    tradeType,
    marketToken,
    tradeToken,
    multiplierDetails.result,
    currentBalanceSnapshot,
  ]);
  const fromTokenRef = useRef(fromToken);
  const toTokenRef = useRef(toToken);
  fromTokenRef.current = fromToken;
  toTokenRef.current = toToken;
  const isWrapped = useMemo(
    () => checkWrappedTokenPair({ fromToken, toToken }),
    [fromToken, toToken],
  );
  const canRetryMultiplierInMarket = !shouldJumpToMarketTradeFallback({
    supportSpeedSwap,
    isAccountNetworkSupported,
    isWrapped,
  });
  const currentCurrencyId = settingsAtom.currencyInfo.id;
  const tradeTokenPriceKey = `${tradeToken.networkId ?? ''}:${
    tradeToken.contractAddress ?? ''
  }:${currentCurrencyId}`;
  const { price: liveTradeTokenPrice, tokenKey: liveTradeTokenPriceKey } =
    usePaymentTokenPrice(tradeToken, tradeToken.networkId, currentCurrencyId);
  const fallbackTradeTokenPrice = useMemo(() => {
    if (tradeToken.currency && tradeToken.currency !== currentCurrencyId) {
      return new BigNumber(0);
    }
    return new BigNumber(tradeToken.price || 0);
  }, [currentCurrencyId, tradeToken.currency, tradeToken.price]);
  const effectiveTradeTokenPrice = useMemo(() => {
    if (liveTradeTokenPriceKey === tradeTokenPriceKey) {
      return liveTradeTokenPrice ?? fallbackTradeTokenPrice;
    }

    return fallbackTradeTokenPrice;
  }, [
    fallbackTradeTokenPrice,
    liveTradeTokenPrice,
    liveTradeTokenPriceKey,
    tradeTokenPriceKey,
  ]);

  // Use atom to get selected derive type from Market Detail page
  const [selectedDeriveType] = useSelectedDeriveTypeAtom();
  const selectedFromDeriveType = getSelectedDeriveTypeForNetwork(
    selectedDeriveType,
    balanceToken?.networkId,
  );
  const selectedReceivingDeriveType = getSelectedDeriveTypeForNetwork(
    selectedDeriveType,
    toToken.networkId,
  );

  const netAccountRes = usePromiseResult(async () => {
    try {
      const defaultDeriveType =
        await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId: balanceToken?.networkId ?? '',
        });

      // Prioritize Market Detail page selected derive type over global
      const effectiveDeriveType =
        selectedFromDeriveType ?? defaultDeriveType ?? 'default';

      const res = await backgroundApiProxy.serviceAccount.getNetworkAccount({
        accountId: account?.indexedAccount?.id
          ? undefined
          : account?.account?.id,
        indexedAccountId: account?.indexedAccount?.id ?? '',
        networkId: balanceToken?.networkId,
        deriveType: effectiveDeriveType,
      });
      return res;
    } catch (_e) {
      return undefined;
    }
  }, [account, balanceToken?.networkId, selectedFromDeriveType]);

  const receivingAccountRes = usePromiseResult(
    async () => {
      if (!toToken.networkId || toToken.networkId === balanceToken?.networkId) {
        return undefined;
      }

      try {
        const defaultDeriveType =
          await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: toToken.networkId,
          });
        const effectiveDeriveType =
          selectedReceivingDeriveType ?? defaultDeriveType ?? 'default';

        // oxlint-disable-next-line typescript/return-await -- existing site, to be reviewed separately
        return backgroundApiProxy.serviceAccount.getNetworkAccount({
          accountId: account?.indexedAccount?.id
            ? undefined
            : account?.account?.id,
          indexedAccountId: account?.indexedAccount?.id ?? '',
          dbAccount: account?.dbAccount,
          networkId: toToken.networkId,
          deriveType: effectiveDeriveType,
        });
      } catch (_e) {
        return undefined;
      }
    },
    [
      account?.account?.id,
      account?.dbAccount,
      account?.indexedAccount?.id,
      balanceToken?.networkId,
      selectedReceivingDeriveType,
      toToken.networkId,
    ],
    { undefinedResultIfReRun: true },
  );

  const fromNetworkAccount =
    netAccountRes.result?.addressDetail.networkId === fromToken.networkId
      ? netAccountRes.result
      : undefined;
  const fromAccountAddress = fromNetworkAccount?.addressDetail.address;
  const fromAccountId = fromNetworkAccount?.id;
  // A balance whose unit is still unknown or out of sync with a newly
  // discovered scaling multiplier is not shown, so Max never fills it.
  const balance =
    currentBalanceSnapshot?.accountId === netAccountRes.result?.id &&
    !tokenRebaseUtils.needsBalanceMultiplierLookup(balanceToken) &&
    (!tokenRebaseUtils.isScalingBalanceMultiplier(
      balanceToken.balanceMultiplier,
    ) ||
      tokenRebaseUtils.equalBalanceMultipliers(
        currentBalanceSnapshot?.balanceMultiplier,
        balanceToken.balanceMultiplier,
      ))
      ? currentBalanceSnapshot?.balance
      : undefined;
  const maxAmountCurrent =
    !maxAmountSnapshot ||
    isSwapMaxAmountCurrent({
      snapshot: maxAmountSnapshot,
      displayAmount: fromTokenAmount,
      token: fromToken,
      accountId: fromAccountId,
      accountAddress: fromAccountAddress,
    });
  const executionReady = pairExecutionReady && maxAmountCurrent;
  const multiplierNeedsRefresh =
    executionReady &&
    canRetryMultiplierInMarket &&
    !multiplierMetadataReady &&
    !multiplierDetails.isLoading;
  const isMaxAmountStale =
    multiplierMetadataReady && !!fromNetworkAccount && !maxAmountCurrent;
  // Quotes wait for both tokens' multipliers; Max does not. It fills the
  // balance on screen, read in the unit that balance arrived with.
  const createMaxAmountSnapshot = useCallback(
    (rawAmount: string) =>
      buildSwapMaxAmountSnapshot({
        rawAmount,
        token: fromToken,
        accountId: fromAccountId,
        accountAddress: fromAccountAddress,
      }),
    [fromToken, fromAccountId, fromAccountAddress],
  );
  let receivingNetworkAccount = receivingAccountRes.result;
  if (toToken.networkId === fromToken.networkId) {
    receivingNetworkAccount = fromNetworkAccount;
  } else if (
    receivingNetworkAccount?.addressDetail.networkId !== toToken.networkId
  ) {
    receivingNetworkAccount = undefined;
  }

  useSwapStockSelectedBalanceSync({
    balance: balance?.toFixed(),
    enabled: swapType === ESwapTabSwitchType.STOCK,
    ownerScope: `${balanceToken.networkId}:${
      balanceToken.contractAddress ?? ''
    }:${fromNetworkAccount?.id ?? ''}`,
  });

  const marketDeriveInfoRes = usePromiseResult(async () => {
    if (!balanceToken?.networkId) {
      return undefined;
    }

    const defaultDeriveType =
      await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
        networkId: balanceToken.networkId,
      });

    const effectiveDeriveType =
      selectedFromDeriveType ??
      defaultDeriveType ??
      account?.deriveType ??
      'default';

    return backgroundApiProxy.serviceNetwork.getDeriveInfoOfNetwork({
      networkId: balanceToken.networkId,
      deriveType: effectiveDeriveType,
    });
  }, [account?.deriveType, balanceToken?.networkId, selectedFromDeriveType]);

  const { navigationToTxConfirm } = useSignatureConfirm({
    accountId: fromNetworkAccount?.id ?? '',
    networkId: fromToken.networkId,
  });
  const balanceRefreshToken = useMemo(() => {
    if (
      !balanceToken?.networkId &&
      !balanceToken?.contractAddress &&
      !balanceToken?.symbol
    ) {
      return undefined;
    }

    return {
      networkId: balanceToken?.networkId,
      contractAddress: balanceToken?.contractAddress,
      symbol: balanceToken?.symbol,
      decimals: balanceToken?.decimals,
      logoURI: balanceToken?.logoURI,
      name: balanceToken?.name,
      isNative: balanceToken?.isNative,
    };
  }, [
    balanceToken?.contractAddress,
    balanceToken?.decimals,
    balanceToken?.isNative,
    balanceToken?.logoURI,
    balanceToken?.name,
    balanceToken?.networkId,
    balanceToken?.symbol,
  ]);

  // Listen for derive type changes and re-fetch network account
  useEffect(() => {
    const handleDeriveTypeChanged = () => {
      void netAccountRes.run();
      void receivingAccountRes.run();
    };
    appEventBus.off(
      EAppEventBusNames.NetworkDeriveTypeChanged,
      handleDeriveTypeChanged,
    );
    appEventBus.on(
      EAppEventBusNames.NetworkDeriveTypeChanged,
      handleDeriveTypeChanged,
    );

    return () => {
      appEventBus.off(
        EAppEventBusNames.NetworkDeriveTypeChanged,
        handleDeriveTypeChanged,
      );
    };
  }, [netAccountRes, receivingAccountRes]);

  const fromTokenAmountDebounced = useDebounce(
    fromTokenAmount,
    SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS,
    {
      leading: true,
    },
  );
  const quoteEventFetching = useMemo(
    () =>
      isSwapQuoteEventFetching({
        quoteEventTotalCount,
        currentEventReceivedCount,
        quoteEventCompleted,
      }),
    [currentEventReceivedCount, quoteEventCompleted, quoteEventTotalCount],
  );
  const quoteProgressState = useMemo(
    () =>
      getSwapQuoteProgressState({
        quoteLoading: quoteFetching,
        quoteEventFetching,
        quoteCurrentSelect: selectedQuoteResult,
        quoteEventTotalCount,
        quoteEventCompleted,
        quoteEventError,
      }),
    [
      quoteEventCompleted,
      quoteEventError,
      quoteEventFetching,
      quoteFetching,
      selectedQuoteResult,
      quoteEventTotalCount,
    ],
  );
  const quoteRequestMatchesCurrentInput = useMemo(
    () =>
      isSwapQuoteRequestForCurrentInput({
        currentAccountId: fromNetworkAccount?.id,
        currentAddress: fromNetworkAccount?.addressDetail.address,
        currentReceivingAddress: receivingNetworkAccount?.addressDetail.address,
        currentSwapType: swapType,
        fromAmount: fromTokenAmountDebounced,
        fromToken,
        quoteKind: ESwapQuoteKind.SELL,
        quoteRequest: quoteActionLock,
        toAmount: '',
        toToken,
      }),
    [
      fromToken,
      fromTokenAmountDebounced,
      fromNetworkAccount?.addressDetail.address,
      fromNetworkAccount?.id,
      quoteActionLock,
      receivingNetworkAccount?.addressDetail.address,
      swapType,
      toToken,
    ],
  );
  const quoteResultPairNoMatch = useMemo(
    () =>
      Boolean(
        selectedQuoteResult &&
        !isMarketQuoteResultForPair({
          fromToken,
          quoteResult: selectedQuoteResult,
          toToken,
        }),
      ),
    [fromToken, selectedQuoteResult, toToken],
  );
  const currentQuoteResult = quoteResultPairNoMatch
    ? undefined
    : selectedQuoteResult;
  useEffect(() => {
    setSwapToTokenAmount({
      value: currentQuoteResult?.toAmount
        ? (getSwapDisplayAmount(
            currentQuoteResult.toAmount,
            toToken.balanceMultiplier,
          ) ?? '')
        : '',
      isInput: false,
    });
  }, [
    currentQuoteResult?.toAmount,
    setSwapToTokenAmount,
    toToken.balanceMultiplier,
  ]);
  const noProviderSupportsTrade = useMemo(
    () =>
      isSwapNoProviderSupportsTrade({
        zeroProviderQuoteCompleted: isSwapZeroProviderQuoteCompleted({
          quoteEventTotalCount,
          quoteEventCompleted,
        }),
        quote: selectedQuoteResult,
        quoteResultPairNoMatch,
        quoteEventCompleted,
        quoteRequestMatchesCurrentInput,
      }),
    [
      quoteEventCompleted,
      quoteEventTotalCount,
      quoteRequestMatchesCurrentInput,
      quoteResultPairNoMatch,
      selectedQuoteResult,
    ],
  );
  const quoteActionState = useMemo(
    () =>
      resolveMarketQuoteActionState({
        hasActionableQuote: quoteProgressState.hasActionableQuote,
        quoteRequestMatchesCurrentInput,
        quoteRequestLocked: quoteActionLock.actionLock,
        quoteFetching,
        quoteEventFetching,
        shouldRefreshQuote,
        manualRefreshRequest: quoteActionLock.manualRefresh,
        hasQuoteError: Boolean(
          quoteEventError?.message ||
          selectedQuoteResult?.errorMessage ||
          noProviderSupportsTrade,
        ),
      }),
    [
      quoteActionLock.actionLock,
      quoteActionLock.manualRefresh,
      quoteEventError?.message,
      quoteEventFetching,
      quoteFetching,
      noProviderSupportsTrade,
      quoteProgressState.hasActionableQuote,
      quoteRequestMatchesCurrentInput,
      selectedQuoteResult?.errorMessage,
      shouldRefreshQuote,
    ],
  );
  const quoteExecutionStateRef = useRef({
    actionState: quoteActionState,
    selectedQuoteResult,
  });
  quoteExecutionStateRef.current = {
    actionState: quoteActionState,
    selectedQuoteResult,
  };

  const forceRefreshMarketQuote = useCallback(() => {
    if (!executionReady) return;
    if (!multiplierMetadataReady || quoteActionLock.hasMultiplierMismatch) {
      if (!canRetryMultiplierInMarket) return;
      const mismatch = quoteActionLock.multiplierMismatch;
      const tokensToVerify = [fromToken, toToken].filter(
        (token, index) =>
          quoteActionLock.hasMultiplierMismatch &&
          ((index === 0 ? mismatch?.from : mismatch?.to) ??
            tokenRebaseUtils.isScalingBalanceMultiplier(
              token.balanceMultiplier,
            )),
      );
      setMultiplierRefresh((previous) => {
        const previousTokens =
          previous?.scope === multiplierScope ? previous.tokens : [];
        return {
          scope: multiplierScope,
          revision: (previous?.revision ?? 0) + 1,
          tokens: tokensToVerify.length ? tokensToVerify : previousTokens,
        };
      });
      return;
    }
    const userAddress = fromNetworkAccount?.addressDetail.address;
    const accountId = fromNetworkAccount?.id;
    const receivingAddress = receivingNetworkAccount?.addressDetail.address;
    if (!userAddress || !accountId || !receivingAddress) {
      return;
    }

    void quoteAction(
      {
        key: slippageMode,
        value: slippage,
      },
      userAddress,
      accountId,
      undefined,
      undefined,
      ESwapQuoteKind.SELL,
      true,
      receivingAddress,
      undefined,
      {
        fromToken,
        toToken,
        fromTokenAmount: fromTokenAmountDebounced,
        maxAmountSnapshot,
        type: swapType,
        source: ESwapQuoteSource.MARKET,
        manualRefresh: true,
      },
    );
  }, [
    executionReady,
    canRetryMultiplierInMarket,
    multiplierMetadataReady,
    multiplierScope,
    quoteActionLock.hasMultiplierMismatch,
    quoteActionLock.multiplierMismatch,
    fromToken,
    fromTokenAmountDebounced,
    maxAmountSnapshot,
    fromNetworkAccount?.addressDetail.address,
    fromNetworkAccount?.id,
    quoteAction,
    receivingNetworkAccount?.addressDetail.address,
    slippage,
    slippageMode,
    swapType,
    toToken,
  ]);

  const refreshMarketQuote = useCallback(() => {
    if (
      multiplierMetadataReady &&
      !quoteExecutionStateRef.current.actionState.canRefresh
    ) {
      return;
    }
    forceRefreshMarketQuote();
  }, [forceRefreshMarketQuote, multiplierMetadataReady]);

  const buildReviewStepTexts = useCallback(
    (providerName?: string): ISwapReviewStepTexts => ({
      wrap: intl.formatMessage({
        id: ETranslations.swap_page_button_wrap,
      }),
      approveAndSwap: intl.formatMessage({
        id: ETranslations.swap_page_approve_and_swap,
      }),
      approveAndSign: intl.formatMessage({
        id: ETranslations.swap_page_approve_and_sign,
      }),
      revokeApprove: intl.formatMessage(
        {
          id: ETranslations.global_revoke_approve,
        },
        {
          symbol: fromToken.symbol,
        },
      ),
      approveToken: intl.formatMessage(
        {
          id: ETranslations.swap_page_approve_button,
        },
        {
          token: fromToken.symbol,
        },
      ),
      approveTokenWithTarget: intl.formatMessage(
        {
          id: ETranslations.swap_page_approve_button,
        },
        {
          token: fromToken.symbol,
          target: providerName,
        },
      ),
      signAndSubmit: intl.formatMessage({
        id: ETranslations.swap_review_sign_and_submit,
      }),
      sign: intl.formatMessage({
        id: ETranslations.global_sign,
      }),
      confirmSwap: intl.formatMessage({
        id: ETranslations.swap_review_confirm_swap,
      }),
      swap: intl.formatMessage({
        id: ETranslations.global_swap,
      }),
    }),
    [fromToken.symbol, intl],
  );

  const cancelSpeedSwapBuildTx = useCallback(() => {
    setSpeedSwapBuildTxLoading(false);
  }, []);

  const persistMarketSwapHistoryItem = useCallback(
    async ({
      swapInfo,
      txHash,
      gasFeeFiatValue,
      gasFeeInNative,
    }: {
      swapInfo: ISwapTxInfo;
      txHash?: string;
      gasFeeFiatValue?: string;
      gasFeeInNative?: string;
    }) => {
      const txNetworkId = swapInfo.sender.token.networkId;
      const { historyOrderId, swapHistoryItem } = buildMarketSwapHistoryItem({
        swapInfo,
        txHash,
        gasFeeFiatValue,
        gasFeeInNative,
        currency: settingsAtom.currencyInfo?.symbol,
        currencyId: settingsAtom.currencyInfo?.id,
      });

      if (
        swapInfo.protocol === EProtocolOfExchange.SWAP ||
        swapInfo.swapBuildResData.result.isWrapped
      ) {
        await backgroundApiProxy.serviceSwap.addSwapHistoryItem(
          swapHistoryItem,
        );

        if (
          txHash &&
          txNetworkId &&
          swapInfo.sender.token.networkId === swapInfo.receiver.token.networkId
        ) {
          void backgroundApiProxy.serviceNotification.blockNotificationForTxId({
            networkId: txNetworkId,
            tx: txHash,
          });
        }
      }

      return {
        orderId: historyOrderId,
      };
    },
    [settingsAtom.currencyInfo?.id, settingsAtom.currencyInfo?.symbol],
  );

  const handleMarketSwapBuildTxSuccess = useCallback(
    async (data: ISendTxOnSuccessData[]) => {
      setSpeedSwapBuildTxLoading(false);

      const swapTxData = data
        .toReversed()
        .find((item) => item.signedTx.swapInfo);
      const result = extractMarketSwapSuccessResult(data);
      const swapInfo = swapTxData?.signedTx.swapInfo;

      if (!swapInfo || !result) {
        return undefined;
      }

      appEventBus.emit(EAppEventBusNames.SwapSpeedBuildTxSuccess, {
        fromToken: swapInfo.sender.token,
        toToken: swapInfo.receiver.token,
        fromAmount: swapInfo.sender.amount,
        toAmount: swapInfo.receiver.amount,
      });

      const historyResult = await persistMarketSwapHistoryItem({
        swapInfo,
        txHash: result.txHash,
        gasFeeFiatValue: result.gasFeeFiatValue,
        gasFeeInNative: result.gasFeeInNative,
      });

      return {
        ...result,
        orderId: historyResult.orderId,
      };
    },
    [persistMarketSwapHistoryItem],
  );

  const handleMarketSignedOrderSuccess = useCallback(
    async ({ swapInfo }: { swapInfo: ISwapTxInfo }) => {
      setSpeedSwapBuildTxLoading(false);

      appEventBus.emit(EAppEventBusNames.SwapSpeedBuildTxSuccess, {
        fromToken: swapInfo.sender.token,
        toToken: swapInfo.receiver.token,
        fromAmount: swapInfo.sender.amount,
        toAmount: swapInfo.receiver.amount,
      });

      return persistMarketSwapHistoryItem({
        swapInfo,
      });
    },
    [persistMarketSwapHistoryItem],
  );

  const swapApprovingMatchLoading = useMemo(() => {
    const approval = inAppNotificationAtom.speedSwapApprovingTransaction;
    if (
      !inAppNotificationAtom.speedSwapApprovingLoading ||
      !approval ||
      !fromAccountAddress
    ) {
      return false;
    }
    const normalizeAddress = networkUtils.isEvmNetwork({
      networkId: fromToken.networkId,
    })
      ? (address: string) => address.toLowerCase()
      : (address: string) => address;
    const rawAmount = maxAmountCurrent
      ? (maxAmountSnapshot?.rawAmount ??
        getSwapRawInputAmount(fromTokenAmount, fromToken, 'down'))
      : undefined;
    return (
      normalizeAddress(approval.useAddress) ===
        normalizeAddress(fromAccountAddress) &&
      (!effectiveSpenderAddress ||
        normalizeAddress(approval.spenderAddress) ===
          normalizeAddress(effectiveSpenderAddress)) &&
      equalTokenNoCaseSensitive({
        token1: approval.fromToken,
        token2: fromToken,
      }) &&
      equalTokenNoCaseSensitive({
        token1: approval.toToken,
        token2: toToken,
      }) &&
      (areMarketApproveAmountsEqual(rawAmount, approval.amount) ||
        areMarketApproveAmountsEqual(rawAmount, approval.resetApproveValue))
    );
  }, [
    effectiveSpenderAddress,
    fromAccountAddress,
    fromTokenAmount,
    fromToken,
    inAppNotificationAtom.speedSwapApprovingLoading,
    inAppNotificationAtom.speedSwapApprovingTransaction,
    maxAmountCurrent,
    maxAmountSnapshot,
    toToken,
  ]);

  const buildMarketExecutionFromBuildRes = useCallback(
    async ({
      buildRes,
      quoteResult,
      currentFromToken,
      currentToToken,
      fromAmount,
      userAddress,
      accountId,
      receivingAddress,
      receivingAccountId,
      slippagePercentage,
    }: {
      buildRes: IFetchBuildTxResponse;
      quoteResult?: IFetchQuoteResult;
      currentFromToken: ISwapToken;
      currentToToken: ISwapToken;
      fromAmount: string;
      userAddress: string;
      accountId: string;
      receivingAddress: string;
      receivingAccountId: string;
      slippagePercentage: number;
    }) => {
      const buildResFinal = mergeMarketBuildResultWithQuote({
        buildRes,
        quoteResult,
      });
      const executionSwapType = getSwapExecutionTypeFromQuoteResult(
        buildResFinal.result,
      );
      return buildMarketExecutionPayload({
        accountId,
        buildRes: buildResFinal,
        btcDerivationRestrictionErrorMessage: intl.formatMessage({
          id: ETranslations.feedback_derivation_path_restriction,
        }),
        currentFromToken,
        currentToToken,
        deriveAddressEncoding: marketDeriveInfoRes.result?.addressEncoding,
        fromAmount,
        receivingAccountId,
        receivingAddress,
        userAddress,
        slippage: slippagePercentage,
        swapType: executionSwapType,
        onBuildOkxSwapEncodedTx: (params) =>
          backgroundApiProxy.serviceSwap.buildOkxSwapEncodedTx(params),
        onBuildLMSwapEncodedTx: (params) =>
          backgroundApiProxy.serviceSwap.buildLMSwapEncodedTx(params),
        onBuildInternalDappTx: (params) =>
          backgroundApiProxy.serviceStaking.buildInternalDappTx(params),
      });
    },
    [intl, marketDeriveInfoRes.result?.addressEncoding],
  );

  const assertLatestFromTokenBalanceSufficient = useCallback(
    async ({
      token,
      amount,
      accountAddress,
      accountId,
    }: {
      token: ISwapToken;
      amount: string;
      accountAddress?: string;
      accountId?: string;
    }) => {
      const checkResult = await checkLatestBalanceSufficient({
        token,
        amount,
        accountAddress,
        accountId,
      });
      if (!checkResult.isSufficient) {
        throw new OneKeyLocalError(
          intl.formatMessage(
            {
              id: ETranslations.swap_page_toast_insufficient_balance_title,
            },
            { token: checkResult.tokenSymbol },
          ),
        );
      }
    },
    [intl],
  );

  const assertLatestWrappedExecutionBalancesSufficient = useCallback(
    async ({
      snapshot,
      gasInfos,
    }: {
      snapshot: IMarketReviewExecutionSnapshot;
      gasInfos?: ISwapReviewGasInfoEntry[];
    }) => {
      const wrappedFromToken = snapshot.swapInfo.sender.token;
      const fromAmount = snapshot.swapInfo.sender.amount;
      const nativeBalanceRequirement = getSwapRequiredNativeBalanceAmount({
        gasInfos,
        networkId: snapshot.networkId,
        fromToken: wrappedFromToken,
        fromAmount,
        otherFeeInfos: snapshot.quoteResult.fee?.otherFeeInfos,
      });

      if (!wrappedFromToken.isNative || !nativeBalanceRequirement) {
        await assertLatestFromTokenBalanceSufficient({
          token: wrappedFromToken,
          amount: fromAmount,
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
        });
      }

      if (nativeBalanceRequirement) {
        await assertLatestFromTokenBalanceSufficient({
          token: nativeBalanceRequirement.token,
          amount: nativeBalanceRequirement.amount,
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
        });
      }
    },
    [assertLatestFromTokenBalanceSufficient],
  );

  const logMarketCreateOrder = useCallback(
    ({
      buildRes,
      amount,
      receivingAddress,
      userAddress,
      status,
      quoteResult,
      reviewAnalyticsContext,
      isPreBuild,
      message,
    }: {
      buildRes?: IFetchBuildTxResponse;
      quoteResult?: IFetchQuoteResult;
      reviewAnalyticsContext?: ISwapReviewAnalyticsContext;
      isPreBuild: boolean;
      message?: string;
      amount: string;
      receivingAddress: string;
      userAddress: string;
      status: ESwapEventAPIStatus;
    }) => {
      try {
        const result = buildRes?.result ?? quoteResult;
        const buildRoutes = result?.routesData;
        const quoteRoutes = quoteResult?.routesData;
        const routes =
          !buildRoutes?.length && quoteRoutes?.length
            ? quoteRoutes
            : buildRoutes;
        defaultLogger.swap.createSwapOrder.swapCreateOrder({
          ...reviewAnalyticsContext,
          quoteId: reviewAnalyticsContext?.quoteId ?? quoteResult?.quoteId,
          orderId: buildRes?.orderId,
          isPreBuild,
          message,
          fromTokenAmount: amount,
          fromAddress: userAddress,
          toAddress: receivingAddress,
          toTokenAmount: result?.toAmount ?? '',
          status,
          walletType: account?.wallet?.type ?? 'unknown',
          deviceType: account?.device?.deviceType,
          swapProvider: result?.info.provider ?? '',
          swapProviderName: result?.info.providerName ?? '',
          swapType: getSwapExecutionTypeFromQuoteResult(result),
          orderType: getSwapAnalyticsCategoryFromQuoteResult(result),
          slippage: (result?.slippage ?? slippage).toString(),
          sourceChain:
            result?.fromTokenInfo.networkId ?? fromToken.networkId ?? '',
          receivedChain:
            result?.toTokenInfo.networkId ?? toToken.networkId ?? '',
          sourceTokenSymbol:
            result?.fromTokenInfo.symbol ?? fromToken.symbol ?? '',
          receivedTokenSymbol:
            result?.toTokenInfo.symbol ?? toToken.symbol ?? '',
          feeType: result?.fee?.percentageFee?.toString() ?? '0',
          router: JSON.stringify(routes ?? ''),
          isFirstTime: settingsAtom.isFirstTimeSwap,
          createFrom: 'marketDex',
          // The Market panel has no "Recent trades" chips.
          fromRecentTokenPair: false,
          ...getStockTradeAnalyticsPayload({
            protocol: result?.protocol,
            fromToken: result?.fromTokenInfo,
            toToken: result?.toTokenInfo,
          }),
        });
      } catch {
        // Analytics must preserve both successful builds and original build errors.
      }
    },
    [
      account?.device?.deviceType,
      account?.wallet?.type,
      fromToken.networkId,
      fromToken.symbol,
      settingsAtom.isFirstTimeSwap,
      slippage,
      toToken.networkId,
      toToken.symbol,
    ],
  );

  const fetchMarketReviewBuild = useCallback(
    async (
      params: Parameters<typeof backgroundApiProxy.serviceSwap.fetchBuildTx>[0],
      context: {
        quoteResult: IFetchQuoteResult;
        reviewAnalyticsContext?: ISwapReviewAnalyticsContext;
        isPreBuild: boolean;
      },
    ) => {
      let buildRes: IFetchBuildTxResponse | undefined;
      try {
        buildRes = await backgroundApiProxy.serviceSwap.fetchBuildTx(params);
      } catch (error) {
        logMarketCreateOrder({
          ...context,
          amount: params.fromTokenAmount,
          receivingAddress: params.receivingAddress,
          userAddress: params.userAddress,
          status: ESwapEventAPIStatus.FAIL,
          message: getSwapReviewErrorMessage(error),
        });
        throw error;
      }
      logMarketCreateOrder({
        ...context,
        buildRes,
        amount: params.fromTokenAmount,
        receivingAddress: params.receivingAddress,
        userAddress: params.userAddress,
        status: buildRes
          ? ESwapEventAPIStatus.SUCCESS
          : ESwapEventAPIStatus.FAIL,
      });
      return buildRes;
    },
    [logMarketCreateOrder],
  );

  const buildSpeedSwapTxData = useCallback(
    async ({
      reviewAnalytics,
      reviewPreparation,
      fromAmount,
      fromToken: currentFromToken,
      toToken: currentToToken,
    }: {
      reviewAnalytics?: ISwapReviewAnalytics;
      reviewPreparation?: ISwapReviewPreparation;
      fromAmount?: string;
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
    } = {}) => {
      const amount = fromAmount ?? fromTokenAmountDebounced;
      const fromTokenFinal = currentFromToken ?? fromToken;
      const toTokenFinal = currentToToken ?? toToken;
      const fromAccount =
        fromNetworkAccount?.addressDetail.networkId === fromTokenFinal.networkId
          ? fromNetworkAccount
          : undefined;
      let receivingAccount = receivingNetworkAccount;
      if (toTokenFinal.networkId === fromTokenFinal.networkId) {
        receivingAccount = fromAccount;
      } else if (
        receivingAccount?.addressDetail.networkId !== toTokenFinal.networkId
      ) {
        receivingAccount = undefined;
      }
      const userAddress = fromAccount?.addressDetail.address ?? '';
      const receivingAddress = receivingAccount?.addressDetail.address ?? '';

      if (
        !amount ||
        !userAddress ||
        !fromAccount?.id ||
        !receivingAddress ||
        !receivingAccount?.id
      ) {
        throw new OneKeyLocalError(
          'Market swap review requires account and amount.',
        );
      }

      const {
        actionState: capturedQuoteActionState,
        selectedQuoteResult: selectedQuote,
      } = quoteExecutionStateRef.current;
      if (!capturedQuoteActionState.canReview) {
        throw new OneKeyLocalError(
          'Market swap review requires a current quote.',
        );
      }
      if (
        !selectedQuote?.info.provider ||
        !selectedQuote.toAmount ||
        selectedQuote.errorMessage
      ) {
        throw new OneKeyLocalError(
          selectedQuote?.errorMessage ??
            'Market swap review requires an available quote.',
        );
      }

      const rawAmount =
        selectedQuote.fromAmount ??
        getSwapRawInputAmount(amount, fromTokenFinal, 'down');
      if (!rawAmount || !new BigNumber(rawAmount).gt(0)) {
        throw new OneKeyLocalError(
          'Market swap review requires a valid raw amount.',
        );
      }
      await measureSwapReviewStage(reviewPreparation, 'balanceCheck', () =>
        assertLatestFromTokenBalanceSufficient({
          token: fromTokenFinal,
          amount: rawAmount,
          accountAddress: userAddress,
          accountId: fromAccount.id,
        }),
      );

      if (
        !quoteExecutionStateRef.current.actionState.canReview ||
        quoteExecutionStateRef.current.selectedQuoteResult !== selectedQuote
      ) {
        throw new OneKeyLocalError(
          'Market swap quote changed while preparing review.',
        );
      }

      const selectedQuoteSlippage = resolveMarketSelectedQuoteSlippage({
        quoteResult: selectedQuote,
        slippageItem: {
          key: slippageMode,
          value: slippage,
        },
      });

      if (selectedQuote.swapShouldSignedData) {
        const reviewBuildRes: IFetchBuildTxResponse = {
          ...(selectedQuote.quoteId ? { orderId: selectedQuote.quoteId } : {}),
          result: {
            ...selectedQuote,
            slippage: selectedQuoteSlippage,
          },
        };
        const swapInfo: ISwapTxInfo = {
          reviewAnalyticsContext: reviewAnalytics?.context(
            selectedQuote.quoteId,
          ),
          protocol: selectedQuote.protocol ?? EProtocolOfExchange.SWAP,
          sender: {
            amount: rawAmount,
            token: fromTokenFinal,
            accountInfo: {
              accountId: fromAccount.id,
              networkId: fromTokenFinal.networkId,
            },
          },
          receiver: {
            amount: selectedQuote.toAmount,
            token: toTokenFinal,
            accountInfo: {
              accountId: receivingAccount.id,
              networkId: toTokenFinal.networkId,
            },
          },
          accountAddress: userAddress,
          receivingAddress,
          swapBuildResData: reviewBuildRes,
        };

        return {
          buildRes: reviewBuildRes,
          encodedTx: undefined,
          transferInfo: undefined,
          swapInfo,
          userAddress,
        };
      }

      setSpeedSwapBuildTxLoading(true);
      const toTokenAmount = selectedQuote.toAmount;
      try {
        const buildRes = await measureSwapReviewStage(
          reviewPreparation,
          'buildTx',
          () =>
            fetchMarketReviewBuild(
              {
                fromToken: fromTokenFinal,
                toToken: toTokenFinal,
                fromTokenAmount: rawAmount,
                toTokenAmount,
                provider: selectedQuote.info.provider,
                userAddress,
                receivingAddress,
                slippagePercentage: selectedQuoteSlippage,
                quoteResultCtx: selectedQuote.quoteResultCtx,
                accountId: fromAccount.id,
                protocol: selectedQuote.protocol ?? EProtocolOfExchange.SWAP,
                kind: selectedQuote.kind ?? ESwapQuoteKind.SELL,
                source: quoteActionLock.source,
                tradeSource: ESwapTradeSource.MARKET_DEX,
              },
              {
                quoteResult: selectedQuote,
                reviewAnalyticsContext: reviewAnalytics?.context(
                  selectedQuote.quoteId,
                ),
                isPreBuild: true,
              },
            ),
        );

        if (!buildRes) {
          throw new OneKeyLocalError('Market swap review build failed.');
        }

        const mergedBuildRes = mergeMarketBuildResultWithQuote({
          buildRes,
          quoteResult: selectedQuote,
        });
        const buildResFinal: IFetchBuildTxResponse = {
          ...mergedBuildRes,
          result: {
            ...mergedBuildRes.result,
            slippage: mergedBuildRes.result.slippage ?? selectedQuoteSlippage,
          },
        };

        const { encodedTx, transferInfo, swapInfo } =
          await buildMarketExecutionFromBuildRes({
            buildRes: buildResFinal,
            quoteResult: selectedQuote,
            currentFromToken: fromTokenFinal,
            currentToToken: toTokenFinal,
            fromAmount: rawAmount,
            userAddress,
            accountId: fromAccount.id,
            receivingAddress,
            receivingAccountId: receivingAccount.id,
            slippagePercentage: selectedQuoteSlippage,
          });

        swapInfo.reviewAnalyticsContext = reviewAnalytics
          ? {
              ...reviewAnalytics.context(selectedQuote.quoteId),
              orderId: buildRes.orderId,
            }
          : undefined;
        return {
          buildRes: buildResFinal,
          encodedTx,
          transferInfo,
          swapInfo,
          userAddress,
        };
      } finally {
        setSpeedSwapBuildTxLoading(false);
      }
    },
    [
      fromTokenAmountDebounced,
      fromToken,
      fromNetworkAccount,
      receivingNetworkAccount,
      slippage,
      slippageMode,
      toToken,
      buildMarketExecutionFromBuildRes,
      assertLatestFromTokenBalanceSufficient,
      quoteActionLock.source,
      fetchMarketReviewBuild,
    ],
  );

  const buildWrappedSwapData = useCallback(
    ({
      fromAmount,
      fromToken: currentFromToken,
      toToken: currentToToken,
    }: {
      fromAmount?: string;
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
    } = {}) => {
      const fromTokenFinal = currentFromToken ?? fromToken;
      const toTokenFinal = currentToToken ?? toToken;
      const displayAmount = fromAmount ?? fromTokenAmountDebounced;
      const amount =
        getSwapRawInputAmount(displayAmount, fromTokenFinal, 'down') ?? '';
      const userAddress = netAccountRes.result?.addressDetail.address ?? '';

      if (!amount || !userAddress || !netAccountRes.result?.id) {
        throw new OneKeyLocalError(
          'Market wrap review requires account and amount.',
        );
      }

      const wrappedType = fromTokenFinal.isNative
        ? EWrappedType.DEPOSIT
        : EWrappedType.WITHDRAW;
      const wrappedInfo: IWrappedInfo = {
        from: userAddress,
        type: wrappedType,
        contract:
          wrappedType === EWrappedType.WITHDRAW
            ? fromTokenFinal.contractAddress
            : toTokenFinal.contractAddress,
        amount,
      };
      const quoteResult = buildWrappedMarketQuoteResult({
        fromToken: fromTokenFinal,
        toToken: toTokenFinal,
        amount,
        providerLogo: wrappedTokens.find(
          (item) => item.networkId === fromTokenFinal.networkId,
        )?.logo,
      });
      const swapInfo: ISwapTxInfo = {
        protocol: EProtocolOfExchange.SWAP,
        sender: {
          amount,
          token: fromTokenFinal,
          accountInfo: {
            accountId: netAccountRes.result.id,
            networkId: fromTokenFinal.networkId,
          },
        },
        receiver: {
          amount,
          token: toTokenFinal,
          accountInfo: {
            accountId: netAccountRes.result.id,
            networkId: toTokenFinal.networkId,
          },
        },
        accountAddress: userAddress,
        receivingAddress: userAddress,
        swapBuildResData: {
          orderId: stringUtils.generateUUID(),
          result: quoteResult,
        },
      };

      return {
        quoteResult,
        wrappedInfo,
        swapInfo,
      };
    },
    [
      fromTokenAmountDebounced,
      fromToken,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.id,
      toToken,
    ],
  );

  const buildMarketApproveUnsignedTxArr = useCallback(
    async ({
      approveInfos,
      accountId,
      networkId,
    }: {
      approveInfos?: IApproveInfo[];
      accountId: string;
      networkId: string;
    }) => {
      if (!accountId || !networkId || !approveInfos?.length) {
        return undefined;
      }

      const unsignedTxArr = [];
      let prevNonce: number | undefined;

      for (const approveInfo of approveInfos) {
        const unsignedTx =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
            networkId,
            accountId,
            approveInfo,
            prevNonce,
            isInternalSwap: true,
            disableMev: !antiMEV,
          });
        prevNonce = unsignedTx.nonce;
        unsignedTxArr.push(unsignedTx);
      }

      return unsignedTxArr;
    },
    [antiMEV],
  );

  const buildMarketReviewStateFromSnapshot = useCallback(
    async (
      snapshot: IMarketReviewExecutionSnapshot,
      networkFeeLevel: ESwapNetworkFeeLevel = ESwapNetworkFeeLevel.MEDIUM,
      customPriorityFee?: ISwapReviewCustomPriorityFee,
      options?: {
        reviewPreparation?: ISwapReviewPreparation;
        throwOnEstimateError?: boolean;
        onExecutionReady?: (reviewState: ISwapReviewState) => void;
      },
    ) => {
      const nextReviewState = buildMarketReviewState({
        accountId: snapshot.accountId,
        networkId: snapshot.networkId,
        fromToken: snapshot.swapInfo.sender.token,
        toToken: snapshot.swapInfo.receiver.token,
        fromTokenAmount:
          snapshot.quoteResult.fromAmount ?? snapshot.swapInfo.sender.amount,
        toTokenAmount:
          snapshot.quoteResult.toAmount ?? snapshot.swapInfo.receiver.amount,
        quoteResult: snapshot.quoteResult,
        shouldFallback: snapshot.shouldFallback,
        slippage: snapshot.quoteResult.slippage ?? slippage,
        strictCurrencyConversion: snapshot.strictCurrencyConversion,
        rateDifference: buildMarketReviewRateDifference({
          quoteResult: snapshot.quoteResult,
          swapInfo: snapshot.swapInfo,
          defaultTokenCurrency: settingsAtom.currencyInfo.id,
          currencyMap,
          strictCurrencyConversion: snapshot.strictCurrencyConversion,
        }),
        texts: buildReviewStepTexts(snapshot.quoteResult.info.providerName),
      });

      const buildReviewStateWithFee = ({
        netWorkFee,
        estimateNetworkFeeLoading,
      }: {
        netWorkFee: ISwapReviewState['preSwapData']['netWorkFee'];
        estimateNetworkFeeLoading: boolean;
      }): ISwapReviewState => ({
        steps: nextReviewState.steps,
        preSwapData: {
          ...nextReviewState.preSwapData,
          swapBuildLoading: false,
          estimateNetworkFeeLoading,
          swapBuildResultData: {
            swapInfo: snapshot.swapInfo,
            encodedTx: snapshot.buildUnsignedParams.encodedTx,
            transferInfo: snapshot.buildUnsignedParams.transfersInfo?.[0],
          },
          netWorkFee,
        },
        quoteResult: snapshot.quoteResult,
      });

      let netWorkFee: ISwapReviewState['preSwapData']['netWorkFee'];
      const preparation = options?.reviewPreparation;
      const previousFailedStage = preparation?.failedStage;
      const previousMessage = preparation?.message;
      try {
        const approveUnsignedTxArr = await measureSwapReviewStage(
          snapshot.quoteResult.allowanceResult
            ? options?.reviewPreparation
            : undefined,
          'approveTx',
          () =>
            buildMarketApproveUnsignedTxArr({
              approveInfos: buildMarketApproveInfos({
                fromUserAddress: snapshot.accountAddress,
                quoteResult: snapshot.quoteResult,
              }),
              accountId: snapshot.accountId,
              networkId: snapshot.networkId,
            }),
        );
        const shouldEstimateApproveOnly = Boolean(
          snapshot.quoteResult.swapShouldSignedData &&
          approveUnsignedTxArr?.length,
        );
        const shouldSkipSignedPrebuild = shouldSkipMarketSignedPrebuild({
          quoteResult: snapshot.quoteResult,
          approveUnsignedTxCount: approveUnsignedTxArr?.length,
        });
        const preparedUnsignedTx =
          !shouldEstimateApproveOnly && !shouldSkipSignedPrebuild
            ? await measureSwapReviewStage(
                options?.reviewPreparation,
                'prepareTx',
                () =>
                  prepareMarketDirectUnsignedTx({
                    accountId: snapshot.accountId,
                    networkId: snapshot.networkId,
                    buildUnsignedParams: snapshot.buildUnsignedParams,
                    approveUnsignedTxArr,
                  }),
              )
            : undefined;

        if (
          !snapshot.buildUnsignedParams.encodedTx &&
          preparedUnsignedTx?.encodedTx
        ) {
          snapshot.buildUnsignedParams = {
            ...snapshot.buildUnsignedParams,
            encodedTx: preparedUnsignedTx.encodedTx,
          };
        }

        options?.onExecutionReady?.(
          buildReviewStateWithFee({
            netWorkFee: undefined,
            estimateNetworkFeeLoading: true,
          }),
        );

        if (shouldEstimateApproveOnly) {
          const feeState = await estimateMarketApproveGasInfos({
            analyticsSwapInfo: snapshot.swapInfo,
            reviewPreparation: options?.reviewPreparation,
            accountAddress: snapshot.accountAddress,
            accountId: snapshot.accountId,
            networkId: snapshot.networkId,
            approveUnsignedTxArr: approveUnsignedTxArr ?? [],
            networkFeeLevel,
            customPriorityFee,
          });

          netWorkFee = {
            gasInfos: feeState.gasInfos,
            gasFeeFiatValue: feeState.gasFeeFiatValue,
          };
        } else if (shouldSkipSignedPrebuild) {
          netWorkFee = undefined;
        } else {
          const feeState = await estimateMarketDirectGasInfos({
            reviewPreparation: options?.reviewPreparation,
            accountAddress: snapshot.accountAddress,
            accountId: snapshot.accountId,
            networkId: snapshot.networkId,
            buildUnsignedParams: snapshot.buildUnsignedParams,
            approveUnsignedTxArr,
            quoteResult: snapshot.quoteResult,
            networkFeeLevel,
            customPriorityFee,
            preparedUnsignedTx,
            gasAccountAnalytics:
              snapshot.kind === 'swap'
                ? {
                    fiatCurrency: settingsAtom.currencyInfo.id,
                    useGasAccountByDefault: settingsAtom.useGasAccountByDefault,
                  }
                : undefined,
          });

          if (
            !snapshot.buildUnsignedParams.encodedTx &&
            feeState.preparedUnsignedTx.encodedTx
          ) {
            snapshot.buildUnsignedParams = {
              ...snapshot.buildUnsignedParams,
              encodedTx: feeState.preparedUnsignedTx.encodedTx,
            };
          }

          if (
            feeState.gasAccountAnalyticsContext &&
            reviewExecutionSnapshotRef.current === snapshot
          ) {
            snapshot.gasAccountAnalyticsContext =
              feeState.gasAccountAnalyticsContext;
            snapshot.gasAccountAnalyticsNativeBalance =
              feeState.gasAccountAnalyticsNativeBalance;
          }

          netWorkFee = {
            gasInfos: feeState.gasInfos,
            gasFeeFiatValue: feeState.gasFeeFiatValue,
          };
        }
      } catch (error) {
        if (options?.throwOnEstimateError) {
          throw error;
        }
        if (preparation) {
          // This error is recovered by the existing review flow. Keep its timing,
          // but do not attribute a later blocking failure to the recovered stage.
          preparation.failedStage = previousFailedStage;
          preparation.message = previousMessage;
        }
        netWorkFee = undefined;
      }

      if (snapshot.kind === 'wrap') {
        await measureSwapReviewStage(
          options?.reviewPreparation,
          'balanceCheck',
          () =>
            assertLatestWrappedExecutionBalancesSufficient({
              snapshot,
              gasInfos: netWorkFee?.gasInfos,
            }),
        );
      }

      return buildReviewStateWithFee({
        netWorkFee,
        estimateNetworkFeeLoading: false,
      });
    },
    [
      assertLatestWrappedExecutionBalancesSufficient,
      buildMarketApproveUnsignedTxArr,
      buildReviewStepTexts,
      currencyMap,
      settingsAtom.currencyInfo.id,
      settingsAtom.useGasAccountByDefault,
      slippage,
    ],
  );

  const estimateMarketPresetNetworkFees = useCallback(
    async ({
      items,
    }: {
      items: {
        customPriorityFee?: IMarketPresetPriorityFeeOverride;
        networkFeeLevel?: ESwapNetworkFeeLevel;
      }[];
    }) => {
      const accountAddress =
        netAccountRes.result?.addressDetail.address ??
        account?.account?.address ??
        '';
      const accountId = netAccountRes.result?.id ?? account?.account?.id ?? '';
      const networkId = fromToken.networkId;

      if (!accountAddress || !accountId || !networkId) {
        return items.map(() => undefined);
      }

      const nativeTokenPrice = await resolveMarketPresetNativeTokenPrice({
        networkId,
        currencyId: settingsAtom.currencyInfo.id,
        tokens: [fromToken, toToken],
      });

      return estimateMarketPresetGasFeeFiatValues({
        accountAddress,
        accountId,
        amount:
          getSwapRawInputAmount(fromTokenAmountDebounced, fromToken, 'down') ??
          '',
        items,
        nativeTokenPrice,
        networkId,
        token: fromToken,
      });
    },
    [
      fromToken,
      fromTokenAmountDebounced,
      account?.account?.address,
      account?.account?.id,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.id,
      settingsAtom.currencyInfo.id,
      toToken,
    ],
  );

  const prepareMarketSwapReview = useCallback<
    IMarketSwapReviewAdapter['prepareReview']
  >(
    async ({
      reviewAnalytics,
      reviewPreparation,
      fromAmount,
      fromToken: currentFromToken,
      toToken: currentToToken,
      isWrap,
      quoteResult,
      networkFeeLevel = ESwapNetworkFeeLevel.MEDIUM,
      customPriorityFee,
    } = {}) => {
      if (!executionReady || !multiplierMetadataReady) {
        throw new OneKeyLocalError('Market trade pair is not ready.');
      }
      if (quoteResult && reviewExecutionSnapshotRef.current) {
        const snapshot = reviewExecutionSnapshotRef.current;
        if (
          reviewPreparation &&
          snapshot.buildRes &&
          !snapshot.quoteResult.swapShouldSignedData
        ) {
          // The service build completed before opening; this preparation reuses it.
          reviewPreparation.timings.buildTxMs ??= 0;
        }
        return buildMarketReviewStateFromSnapshot(
          snapshot,
          networkFeeLevel,
          customPriorityFee,
          { reviewPreparation },
        );
      }

      const amount = fromAmount ?? fromTokenAmountDebounced;
      const fromTokenFinal = currentFromToken ?? fromToken;
      const toTokenFinal = currentToToken ?? toToken;
      const { fromToken: reviewFromToken, toToken: reviewToToken } =
        buildMarketReviewTokens({
          tradeType,
          fromToken: fromTokenFinal,
          toToken: toTokenFinal,
          tradeTokenPrice: effectiveTradeTokenPrice,
          tradeTokenCurrency: currentCurrencyId,
        });

      if (isWrap || isWrapped) {
        const shouldFallback = buildMarketReviewShouldFallback({
          networkId: reviewFromToken.networkId,
          isCustomRpcUnavailable,
        });
        const {
          quoteResult: wrappedQuoteResult,
          wrappedInfo,
          swapInfo,
        } = buildWrappedSwapData({
          fromAmount: amount,
          fromToken: reviewFromToken,
          toToken: reviewToToken,
        });
        swapInfo.reviewAnalyticsContext = reviewAnalytics?.context(
          wrappedQuoteResult.quoteId,
        );
        reviewExecutionSnapshotRef.current = {
          reviewAnalytics,
          strictCurrencyConversion: swapType === ESwapTabSwitchType.STOCK,
          kind: 'wrap',
          accountAddress: swapInfo.accountAddress,
          accountId: netAccountRes.result?.id ?? '',
          networkId: reviewFromToken.networkId,
          shouldFallback,
          quoteResult: wrappedQuoteResult,
          buildUnsignedParams: {
            networkId: reviewFromToken.networkId,
            accountId: netAccountRes.result?.id ?? '',
            wrappedInfo,
            swapInfo,
            isInternalSwap: true,
            disableMev: !antiMEV,
          } as ISendTxBaseParams & IBuildUnsignedTxParams,
          swapInfo,
        };

        return buildMarketReviewStateFromSnapshot(
          reviewExecutionSnapshotRef.current,
          networkFeeLevel,
          customPriorityFee,
          { reviewPreparation },
        );
      }

      const currentSpenderAddress = effectiveSpenderAddress;
      const rawReviewAmount =
        quoteExecutionStateRef.current.selectedQuoteResult?.fromAmount ??
        getSwapRawInputAmount(amount, reviewFromToken, 'down');
      if (!rawReviewAmount)
        throw new OneKeyLocalError(
          'Market swap review requires a valid raw amount.',
        );
      const [
        { buildRes, encodedTx, transferInfo, swapInfo, userAddress },
        allowanceState,
      ] = await Promise.all([
        buildSpeedSwapTxData({
          reviewAnalytics,
          reviewPreparation,
          fromAmount: amount,
          fromToken: reviewFromToken,
          toToken: reviewToToken,
        }),
        resolveMarketReviewAllowanceState({
          amount: rawReviewAmount,
          currentState: {
            allowanceTarget: currentSpenderAddress,
            shouldApprove,
            shouldResetApprove,
          },
          isWrapped,
          spenderAddress: currentSpenderAddress,
          token: reviewFromToken,
          walletAddress: netAccountRes.result?.addressDetail.address,
        }),
      ]);
      setShouldApprove(allowanceState.shouldApprove);
      setShouldResetApprove(allowanceState.shouldResetApprove);
      const normalizedQuoteResult = assertMarketReviewQuoteResult(
        normalizeMarketReviewQuoteResult({
          quoteResult: {
            ...buildRes.result,
            slippage: buildRes.result.slippage ?? slippage,
          },
          shouldApprove: allowanceState.shouldApprove,
          shouldResetApprove: allowanceState.shouldResetApprove,
          spenderAddress:
            allowanceState.allowanceTarget ?? currentSpenderAddress,
          amount: rawReviewAmount,
        }),
      );
      const shouldFallback = buildMarketReviewShouldFallback({
        networkId: reviewFromToken.networkId,
        isCustomRpcUnavailable,
      });
      reviewExecutionSnapshotRef.current = {
        reviewAnalytics,
        strictCurrencyConversion: swapType === ESwapTabSwitchType.STOCK,
        kind: 'swap',
        accountAddress: userAddress,
        accountId: netAccountRes.result?.id ?? '',
        networkId: reviewFromToken.networkId,
        shouldFallback,
        quoteResult: normalizedQuoteResult,
        buildUnsignedParams: {
          networkId: reviewFromToken.networkId,
          accountId: netAccountRes.result?.id ?? '',
          transfersInfo: transferInfo ? [transferInfo] : undefined,
          encodedTx,
          swapInfo,
          isInternalSwap: true,
          disableMev: !antiMEV,
        } as ISendTxBaseParams & IBuildUnsignedTxParams,
        swapInfo,
        buildRes,
      };

      return buildMarketReviewStateFromSnapshot(
        reviewExecutionSnapshotRef.current,
        networkFeeLevel,
        customPriorityFee,
        { reviewPreparation },
      );
    },
    [
      antiMEV,
      executionReady,
      multiplierMetadataReady,
      buildMarketReviewStateFromSnapshot,
      buildSpeedSwapTxData,
      buildWrappedSwapData,
      currentCurrencyId,
      effectiveSpenderAddress,
      effectiveTradeTokenPrice,
      fromToken,
      fromTokenAmountDebounced,
      isCustomRpcUnavailable,
      isWrapped,
      netAccountRes.result?.id,
      netAccountRes.result?.addressDetail.address,
      shouldApprove,
      shouldResetApprove,
      slippage,
      swapType,
      tradeType,
      toToken,
    ],
  );

  const rebuildMarketSwapReview = useCallback<
    NonNullable<IMarketSwapReviewAdapter['rebuildReview']>
  >(
    async ({
      slippagePercentage,
      networkFeeLevel = ESwapNetworkFeeLevel.MEDIUM,
      customPriorityFee,
      isCurrent,
      onPhaseChange,
      onExecutionReady,
    }) => {
      const snapshot = reviewExecutionSnapshotRef.current;
      if (snapshot?.kind !== 'swap') {
        throw new OneKeyLocalError('Current market review is not a swap.');
      }

      const frozenQuoteResult = snapshot.quoteResult;
      const fromTokenFinal = snapshot.swapInfo.sender.token;
      const toTokenFinal = snapshot.swapInfo.receiver.token;
      const amount =
        frozenQuoteResult.fromAmount ?? snapshot.swapInfo.sender.amount;

      await assertLatestFromTokenBalanceSufficient({
        token: fromTokenFinal,
        amount,
        accountAddress: snapshot.accountAddress,
        accountId: snapshot.accountId,
      });
      if (!isCurrent()) {
        throw new OneKeyLocalError(
          'Market swap review changed while rebuilding.',
        );
      }
      onPhaseChange(ESwapReviewRebuildPhase.BuildingTransaction);

      const buildRes = await fetchMarketReviewBuild(
        {
          fromToken: fromTokenFinal,
          toToken: toTokenFinal,
          fromTokenAmount: amount,
          toTokenAmount:
            frozenQuoteResult.toAmount ?? snapshot.swapInfo.receiver.amount,
          provider: frozenQuoteResult.info.provider,
          userAddress: snapshot.accountAddress,
          receivingAddress: snapshot.swapInfo.receivingAddress,
          slippagePercentage,
          quoteResultCtx: buildCustomSlippageQuoteResultCtx(
            frozenQuoteResult.quoteResultCtx,
          ),
          accountId: snapshot.accountId,
          protocol: frozenQuoteResult.protocol ?? EProtocolOfExchange.SWAP,
          kind: frozenQuoteResult.kind ?? ESwapQuoteKind.SELL,
          source: quoteActionLock.source,
          tradeSource: ESwapTradeSource.MARKET_DEX,
        },
        {
          quoteResult: frozenQuoteResult,
          reviewAnalyticsContext: snapshot.swapInfo.reviewAnalyticsContext
            ? {
                ...snapshot.swapInfo.reviewAnalyticsContext,
                quoteId: frozenQuoteResult.quoteId,
              }
            : undefined,
          isPreBuild: !snapshot.reviewAnalytics?.isConfirmed(),
        },
      );
      if (!buildRes) {
        throw new OneKeyLocalError('Market swap review rebuild failed.');
      }
      if (!isCurrent()) {
        throw new OneKeyLocalError(
          'Market swap review changed while rebuilding.',
        );
      }
      onPhaseChange(ESwapReviewRebuildPhase.PreparingExecution);

      const mergedBuildRes = mergeMarketBuildResultWithQuote({
        buildRes,
        quoteResult: frozenQuoteResult,
      });
      const buildResFinal: IFetchBuildTxResponse = {
        ...mergedBuildRes,
        result: {
          ...mergedBuildRes.result,
          slippage: slippagePercentage,
        },
      };
      const rebuiltQuoteResult = assertMarketReviewQuoteResult(
        buildRebuiltSwapReviewQuoteResult({
          quoteResult: frozenQuoteResult,
          buildResult: buildResFinal.result,
          slippagePercentage,
        }),
      );
      const { encodedTx, transferInfo, swapInfo } =
        await buildMarketExecutionFromBuildRes({
          buildRes: buildResFinal,
          quoteResult: rebuiltQuoteResult,
          currentFromToken: fromTokenFinal,
          currentToToken: toTokenFinal,
          fromAmount: amount,
          userAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
          receivingAddress: snapshot.swapInfo.receivingAddress,
          receivingAccountId:
            snapshot.swapInfo.receiver.accountInfo?.accountId ??
            snapshot.accountId,
          slippagePercentage,
        });

      swapInfo.reviewAnalyticsContext = snapshot.swapInfo.reviewAnalyticsContext
        ? {
            ...snapshot.swapInfo.reviewAnalyticsContext,
            quoteId: frozenQuoteResult.quoteId,
            orderId: buildRes.orderId,
          }
        : undefined;
      const nextSnapshot: IMarketReviewExecutionSnapshot = {
        ...snapshot,
        quoteResult: rebuiltQuoteResult,
        buildUnsignedParams: {
          ...snapshot.buildUnsignedParams,
          transfersInfo: transferInfo ? [transferInfo] : undefined,
          encodedTx,
          swapInfo,
        },
        swapInfo,
        buildRes: buildResFinal,
      };
      const nextReviewState = await buildMarketReviewStateFromSnapshot(
        nextSnapshot,
        networkFeeLevel,
        customPriorityFee,
        {
          throwOnEstimateError: true,
          onExecutionReady: (reviewState) => {
            if (
              !isCurrent() ||
              reviewExecutionSnapshotRef.current !== snapshot
            ) {
              throw new OneKeyLocalError(
                'Market swap review changed while rebuilding.',
              );
            }
            onExecutionReady(reviewState);
            reviewExecutionSnapshotRef.current = nextSnapshot;
          },
        },
      );
      if (!isCurrent() || reviewExecutionSnapshotRef.current !== nextSnapshot) {
        throw new OneKeyLocalError(
          'Market swap review changed while rebuilding.',
        );
      }
      return nextReviewState;
    },
    [
      assertLatestFromTokenBalanceSufficient,
      buildMarketExecutionFromBuildRes,
      fetchMarketReviewBuild,
      buildMarketReviewStateFromSnapshot,
      quoteActionLock.source,
    ],
  );

  const checkTokenApproveAllowance = useCallback(
    async (amount: string, overrideSpenderAddress?: string) => {
      tokenAllowanceRequestIdRef.current += 1;
      const requestId = tokenAllowanceRequestIdRef.current;
      const isCurrentRequest = () =>
        tokenAllowanceRequestIdRef.current === requestId;
      const spender = overrideSpenderAddress || effectiveSpenderAddress;
      const amountBN = new BigNumber(amount || 0);
      try {
        if (
          !spender ||
          netAccountRes.result?.addressDetail.networkId !==
            fromToken.networkId ||
          !netAccountRes.result?.addressDetail.address ||
          amountBN.isZero() ||
          amountBN.isNaN() ||
          fromToken.isNative ||
          !fromToken.contractAddress ||
          isWrapped
        ) {
          if (isCurrentRequest()) {
            setShouldApprove(false);
            setShouldResetApprove(false);
            setCheckTokenAllowanceLoading(false);
          }
          return;
        }
        setCheckTokenAllowanceLoading(true);

        const userAddress = netAccountRes.result?.addressDetail.address ?? '';

        const fetchApproveAllowanceParams = {
          networkId: fromToken.networkId,
          tokenAddress: fromToken.contractAddress,
          spenderAddress: spender,
          walletAddress: userAddress,
          amount,
        };

        const approveRes =
          await backgroundApiProxy.serviceSwap.fetchApproveAllowance(
            fetchApproveAllowanceParams,
          );

        if (!isCurrentRequest()) {
          return;
        }
        setShouldApprove(!approveRes.isApproved);
        setShouldResetApprove(!!approveRes.shouldResetApprove);
        setCheckTokenAllowanceLoading(false);
      } catch {
        if (isCurrentRequest()) {
          // A cancellation without a replacement request is terminal for this
          // request. A newer request has its own id and remains authoritative.
          setCheckTokenAllowanceLoading(false);
        }
      }
    },
    [
      fromToken.isNative,
      fromToken.contractAddress,
      fromToken.networkId,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.addressDetail.networkId,
      effectiveSpenderAddress,
      isWrapped,
    ],
  );

  const clearTokenAllowanceState = useCallback(() => {
    tokenAllowanceRequestIdRef.current += 1;
    setShouldApprove(false);
    setShouldResetApprove(false);
    setCheckTokenAllowanceLoading(false);
  }, []);

  const requireReviewExecutionSnapshot = useCallback(
    (kind?: IMarketReviewExecutionSnapshot['kind']) => {
      const snapshot = reviewExecutionSnapshotRef.current;

      if (!snapshot) {
        throw new OneKeyLocalError('Market review snapshot missing.');
      }

      if (kind && snapshot.kind !== kind) {
        throw new OneKeyLocalError('Market review snapshot type mismatch.');
      }

      for (const [reviewToken, currentToken] of [
        [snapshot.swapInfo.sender.token, fromTokenRef.current],
        [snapshot.swapInfo.receiver.token, toTokenRef.current],
      ]) {
        if (
          !equalTokenNoCaseSensitive({
            token1: reviewToken,
            token2: currentToken,
          }) ||
          !isSwapReviewMultiplierCurrent(reviewToken, currentToken)
        ) {
          throw new OneKeyLocalError(
            intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            }),
          );
        }
      }
      return snapshot;
    },
    [intl],
  );

  const logMarketReviewGasAccountDecision = useCallback(() => {
    const snapshot = reviewExecutionSnapshotRef.current;
    if (snapshot?.kind !== 'swap' || !snapshot.gasAccountAnalyticsContext) {
      return;
    }

    if (!gasAccountDecisionSnapshotsRef.current.has(snapshot)) {
      gasAccountDecisionSnapshotsRef.current.add(snapshot);
      logDirectSwapGasAccountDecision(snapshot.gasAccountAnalyticsContext);
    }
    return snapshot.gasAccountAnalyticsContext;
  }, []);

  const openMarketFallbackTxConfirm = useCallback(
    async ({
      accountAddress,
      accountId,
      buildUnsignedParams,
      networkFeeLevel,
      networkId,
      customPriorityFee,
      approvesInfo,
      quoteResult,
      onSuccess,
      onCancel,
    }: {
      accountAddress?: string;
      accountId?: string;
      buildUnsignedParams: IMarketReviewExecutionSnapshot['buildUnsignedParams'];
      networkFeeLevel?: ESwapNetworkFeeLevel;
      networkId?: string;
      customPriorityFee?: ISwapReviewCustomPriorityFee;
      approvesInfo?: IApproveInfo[];
      quoteResult?: IFetchQuoteResult;
      onSuccess?: (data: ISendTxOnSuccessData[]) => void;
      onCancel?: () => void;
    }) => {
      let feeInfo: IFeeInfoUnit | undefined;
      let feeInfos: IFeeInfoUnit[] | undefined;
      let txConfirmBuildUnsignedParams = buildUnsignedParams;
      const isApproveOnlyTx =
        approvesInfo?.length === 1 &&
        !buildUnsignedParams.encodedTx &&
        !buildUnsignedParams.transfersInfo?.length &&
        !buildUnsignedParams.swapInfo;
      // TRON fee includes dynamic resource rental that only TxFeeInfo's
      // own polling can detect. Skip the pre-estimate entirely so we don't
      // pay the RPC roundtrip and so isLastSwapTxWithFeeInfo doesn't trip.
      const isTronTx = networkUtils.isTronNetworkByNetworkId(networkId);
      const canAttachPresetFeeInfo =
        !isTronTx &&
        Boolean(accountAddress && accountId && networkId) &&
        Boolean(networkFeeLevel || customPriorityFee);

      if (canAttachPresetFeeInfo) {
        try {
          if (approvesInfo?.length && !isApproveOnlyTx) {
            const approveUnsignedTxArr = await buildMarketApproveUnsignedTxArr({
              approveInfos: approvesInfo,
              accountId: accountId as string,
              networkId: networkId as string,
            });

            if (approveUnsignedTxArr?.length) {
              const feeState = await estimateMarketDirectGasInfos({
                accountAddress: accountAddress as string,
                accountId: accountId as string,
                networkId: networkId as string,
                buildUnsignedParams,
                approveUnsignedTxArr,
                networkFeeLevel,
                customPriorityFee,
                quoteResult,
              });

              if (
                !buildUnsignedParams.encodedTx &&
                feeState.preparedUnsignedTx.encodedTx
              ) {
                txConfirmBuildUnsignedParams = {
                  ...buildUnsignedParams,
                  encodedTx: feeState.preparedUnsignedTx.encodedTx,
                };
              }

              const nextFeeInfos = feeState.gasInfos.map((item) =>
                buildMarketGasInfoFeeInfo(item.gasInfo),
              );
              if (
                nextFeeInfos.length === approveUnsignedTxArr.length + 1 &&
                nextFeeInfos.every((item) => item.gas || item.gasEIP1559)
              ) {
                feeInfos = nextFeeInfos;
              }
            }
          } else {
            const feeState = await estimateMarketDirectGasInfos({
              accountAddress: accountAddress as string,
              accountId: accountId as string,
              networkId: networkId as string,
              buildUnsignedParams,
              networkFeeLevel,
              customPriorityFee,
              quoteResult,
            });
            const gasInfo =
              feeState.gasInfos[feeState.gasInfos.length - 1]?.gasInfo;
            feeInfo = gasInfo ? buildMarketGasInfoFeeInfo(gasInfo) : undefined;
          }
        } catch {
          feeInfo = undefined;
          feeInfos = undefined;
        }
      }

      const lockFeeEditor = Boolean(feeInfo || feeInfos?.length);

      await onCloseReviewDialog?.();
      await navigationToTxConfirm({
        wrappedInfo: txConfirmBuildUnsignedParams.wrappedInfo,
        transfersInfo: txConfirmBuildUnsignedParams.transfersInfo,
        encodedTx: txConfirmBuildUnsignedParams.encodedTx,
        swapInfo: txConfirmBuildUnsignedParams.swapInfo,
        approvesInfo,
        feeInfo,
        feeInfos,
        useFeeInTx: lockFeeEditor ? true : undefined,
        feeInfoEditable: lockFeeEditor ? false : undefined,
        isInternalSwap: true,
        disableMev: txConfirmBuildUnsignedParams.disableMev,
        onSuccess,
        onCancel,
      });
    },
    [
      buildMarketApproveUnsignedTxArr,
      navigationToTxConfirm,
      onCloseReviewDialog,
    ],
  );

  const signMarketReviewQuoteResult = useCallback(
    async ({
      quoteResult,
      accountId,
      networkId,
      accountAddress,
      receivingAddress,
    }: {
      quoteResult: IFetchQuoteResult;
      accountId: string;
      networkId: string;
      accountAddress: string;
      receivingAddress: string;
    }) => {
      const signedQuoteResult = cloneDeep(quoteResult);
      const signPayload = signedQuoteResult.swapShouldSignedData;

      if (!signPayload) {
        throw new OneKeyLocalError('Market sign payload missing.');
      }

      const {
        unSignedInfo,
        unSignedMessage,
        unSignedData,
        oneInchFusionOrder,
      } = signPayload;

      if (
        (unSignedMessage || unSignedData) &&
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        signedQuoteResult.quoteResultCtx?.cowSwapUnSignedOrder
      ) {
        const unSignedOrder: {
          sellTokenBalance: string;
          buyTokenBalance: string;
          validTo: number;
          appData: string;
          receiver: string;
          buyAmount: string;
          sellAmount: string;
          partiallyFillable: boolean;
        } =
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          signedQuoteResult.quoteResultCtx.cowSwapUnSignedOrder;

        unSignedOrder.receiver = receivingAddress;
        let dataMessage = unSignedMessage;

        if (!dataMessage && unSignedData) {
          const populated = await ethers.utils._TypedDataEncoder.resolveNames(
            unSignedData.domain,
            unSignedData.types,
            {
              ...unSignedOrder,
              sellTokenBalance:
                (unSignedOrder.sellTokenBalance as OrderBalance) ??
                OrderBalance.ERC20,
              buyTokenBalance: normalizeBuyTokenBalance(
                unSignedOrder.buyTokenBalance as OrderBalance,
              ),
              validTo: timestamp(unSignedOrder.validTo),
              appData: hashify(unSignedOrder.appData),
            },
            async (value: string) => value,
          );

          dataMessage = JSON.stringify(
            ethers.utils._TypedDataEncoder.getPayload(
              populated.domain,
              unSignedData.types,
              populated.value,
            ),
          );
        }

        if (!dataMessage) {
          throw new OneKeyError('sign message failed');
        }

        const signature = await backgroundApiProxy.serviceSend.signMessage({
          unsignedMessage: {
            type: unSignedInfo.signedType ?? EMessageTypesEth.TYPED_DATA_V4,
            message: dataMessage,
            payload: [accountAddress.toLowerCase(), dataMessage],
          },
          networkId,
          accountId,
        });

        if (!signature) {
          throw new OneKeyError('sign message failed');
        }

        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        signedQuoteResult.quoteResultCtx.cowSwapUnSignedOrder = unSignedOrder;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        signedQuoteResult.quoteResultCtx.signedResult = {
          signature,
          signingScheme: ESigningScheme.EIP712,
        };

        return signedQuoteResult;
      }

      if (oneInchFusionOrder) {
        if (oneInchFusionOrder.makerAddress && oneInchFusionOrder.typedData) {
          const dataMessage = JSON.stringify(oneInchFusionOrder.typedData);
          const signature = await backgroundApiProxy.serviceSend.signMessage({
            unsignedMessage: {
              type: unSignedInfo.signedType ?? EMessageTypesEth.TYPED_DATA_V4,
              message: dataMessage,
              payload: [accountAddress.toLowerCase(), dataMessage],
            },
            networkId,
            accountId,
          });

          if (!signature) {
            throw new OneKeyError('sign message failed');
          }

          return attachMarketOneInchFusionSignature({
            quoteResult: signedQuoteResult,
            signature,
          });
        }
      }

      throw new OneKeyLocalError('Market sign payload is not supported.');
    },
    [],
  );

  const refreshMarketSigningQuoteResult = useCallback(
    async ({
      snapshot,
    }: {
      snapshot: IMarketReviewExecutionSnapshot;
    }): Promise<IFetchQuoteResult> => {
      if (canReuseMarketSigningQuoteResult(snapshot.quoteResult)) {
        return snapshot.quoteResult;
      }

      if (
        !snapshot.swapInfo.sender.token.isStock &&
        !snapshot.swapInfo.receiver.token.isStock
      ) {
        return snapshot.quoteResult;
      }

      throw new OneKeyLocalError('Market quote sign payload missing.');
    },
    [],
  );

  const handleMarketApproveTxSuccess = useCallback(
    ({
      approveInfo,
      approvingTransaction,
      data,
      isResetApprove,
      networkId,
      onBroadcast,
    }: {
      approveInfo: IApproveInfo;
      approvingTransaction: ISwapApproveTransaction;
      data: ISendTxOnSuccessData[];
      isResetApprove?: boolean;
      networkId: string;
      onBroadcast?: (result: ISwapReviewApproveBroadcastResult) => void;
    }) => {
      const txId = data[0]?.signedTx.txid;
      const approveAmount = data[0]?.approveInfo?.amount ?? approveInfo.amount;

      if (!txId) {
        return;
      }

      if (!isResetApprove) {
        void backgroundApiProxy.serviceNotification.blockNotificationForTxId({
          networkId,
          tx: txId,
        });
      }

      setInAppNotificationAtom((prev) => {
        return {
          ...prev,
          speedSwapApprovingTransaction: {
            ...(prev.speedSwapApprovingTransaction ?? approvingTransaction),
            analyticsSwapInfo: approvingTransaction.analyticsSwapInfo,
            txId,
            amount: approveAmount,
            resetApproveIsMax: !!data[0]?.approveInfo?.isMax,
          },
        };
      });

      onBroadcast?.({
        txHash: txId,
        amount: approveAmount,
      });
    },
    [setInAppNotificationAtom],
  );

  const cancelMarketApproveTx = useCallback(() => {
    setInAppNotificationAtom((prev) => {
      if (!prev.speedSwapApprovingTransaction) {
        return prev;
      }

      return {
        ...prev,
        speedSwapApprovingTransaction: {
          ...prev.speedSwapApprovingTransaction,
          status: ESwapApproveTransactionStatus.CANCEL,
        },
      };
    });
  }, [setInAppNotificationAtom]);

  const startMarketApproveTx = useCallback(
    async ({
      accountAddress,
      accountId,
      networkId,
      approveInfo,
      approvingTransaction,
      gasInfos,
      networkFeeLevel,
      customPriorityFee,
      onBroadcast,
      onCancel,
    }: {
      accountAddress: string;
      accountId: string;
      networkId: string;
      approveInfo: IApproveInfo;
      approvingTransaction: ISwapApproveTransaction;
      gasInfos?: ISwapReviewGasInfoEntry[];
      networkFeeLevel?: ESwapNetworkFeeLevel;
      customPriorityFee?: ISwapReviewCustomPriorityFee;
      onBroadcast?: (result: ISwapReviewApproveBroadcastResult) => void;
      onCancel?: () => void;
    }) => {
      try {
        setInAppNotificationAtom((prev) => ({
          ...prev,
          speedSwapApprovingLoading: true,
          speedSwapApprovingTransaction: approvingTransaction,
        }));

        const data = await sendMarketDirectUnsignedTxs({
          analyticsSwapInfo: approvingTransaction.analyticsSwapInfo,
          accountAddress,
          accountId,
          networkId,
          buildUnsignedParams: {
            accountId,
            networkId,
            approveInfo,
            isInternalSwap: true,
            disableMev: !antiMEV,
          } as ISendTxBaseParams & IBuildUnsignedTxParams,
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
        });
        handleMarketApproveTxSuccess({
          approveInfo,
          approvingTransaction,
          data,
          isResetApprove: approveInfo.amount === '0',
          networkId,
          onBroadcast,
        });
      } catch (error) {
        setInAppNotificationAtom((prev) => ({
          ...prev,
          speedSwapApprovingLoading: false,
        }));
        if (isMarketUserCancelledError(error)) {
          cancelMarketApproveTx();
          onCancel?.();
          return;
        }
        throw error;
      }
    },
    [
      antiMEV,
      cancelMarketApproveTx,
      handleMarketApproveTxSuccess,
      setInAppNotificationAtom,
    ],
  );

  const handleMarketResetApprove = useCallback(
    ({ approvedSwapInfo }: { approvedSwapInfo: ISwapApproveTransaction }) => {
      if (
        !shouldAutoContinueMarketResetApprove({
          approvedSwapInfo,
          isReviewDialogOpen,
        })
      ) {
        return;
      }

      const userAddress =
        netAccountRes.result?.addressDetail.address ??
        approvedSwapInfo.useAddress;
      const accountId = netAccountRes.result?.id ?? '';
      if (!userAddress || !accountId || !approvedSwapInfo.resetApproveValue) {
        return;
      }

      const nextApproveInfo: IApproveInfo = {
        owner: userAddress,
        spender: approvedSwapInfo.spenderAddress,
        amount: approvedSwapInfo.resetApproveValue,
        isMax: true,
        tokenInfo: {
          ...approvedSwapInfo.fromToken,
          isNative: !!approvedSwapInfo.fromToken.isNative,
          address: approvedSwapInfo.fromToken.contractAddress,
          name:
            approvedSwapInfo.fromToken.name ??
            approvedSwapInfo.fromToken.symbol,
        },
        swapApproveRes: undefined,
      };

      const nextApprovingTransaction: ISwapApproveTransaction = {
        ...approvedSwapInfo,
        amount: approvedSwapInfo.resetApproveValue,
        resetApproveValue: '0',
        resetApproveIsMax: true,
        status: ESwapApproveTransactionStatus.PENDING,
        txId: undefined,
      };

      void startMarketApproveTx({
        accountAddress: userAddress,
        accountId,
        networkId: approvedSwapInfo.fromToken.networkId,
        approveInfo: nextApproveInfo,
        approvingTransaction: nextApprovingTransaction,
      });
    },
    [
      isReviewDialogOpen,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.id,
      startMarketApproveTx,
    ],
  );

  useEffect(() => {
    appEventBus.off(
      EAppEventBusNames.SwapSpeedApprovingReset,
      handleMarketResetApprove,
    );
    appEventBus.on(
      EAppEventBusNames.SwapSpeedApprovingReset,
      handleMarketResetApprove,
    );

    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapSpeedApprovingReset,
        handleMarketResetApprove,
      );
    };
  }, [handleMarketResetApprove]);

  const sendMarketSwapTx = useCallback<IMarketSwapReviewAdapter['sendSwapTx']>(
    async ({
      approvesInfo,
      gasInfos,
      networkFeeLevel,
      customPriorityFee,
      onBroadcast,
      onCancel,
    } = {}) => {
      const snapshot = requireReviewExecutionSnapshot('swap');

      try {
        await assertLatestFromTokenBalanceSufficient({
          token: snapshot.swapInfo.sender.token,
          amount: snapshot.swapInfo.sender.amount,
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
        });

        if (snapshot.shouldFallback) {
          setSpeedSwapBuildTxLoading(true);

          await openMarketFallbackTxConfirm({
            accountAddress: snapshot.accountAddress,
            accountId: snapshot.accountId,
            buildUnsignedParams: snapshot.buildUnsignedParams,
            networkFeeLevel,
            networkId: snapshot.networkId,
            customPriorityFee,
            quoteResult: snapshot.quoteResult,
            approvesInfo: approvesInfo?.length ? approvesInfo : undefined,
            onSuccess: async (data) => {
              if (
                data.some((item) => !item.approveInfo && item.signedTx.txid)
              ) {
                logSwapReviewApiResult({
                  event: 'sendTx',
                  swapInfo: snapshot.swapInfo,
                  status: ESwapEventAPIStatus.SUCCESS,
                });
              }
              const result = await handleMarketSwapBuildTxSuccess(data);
              if (result) {
                onBroadcast?.(result);
              }
            },
            onCancel: () => {
              cancelSpeedSwapBuildTx();
              onCancel?.();
            },
          });

          return;
        }

        const approveUnsignedTxArr = await buildMarketApproveUnsignedTxArr({
          approveInfos: approvesInfo,
          accountId: snapshot.accountId,
          networkId: snapshot.networkId,
        });
        const data = await sendMarketDirectUnsignedTxs({
          shouldReportSendError: (error) => !isMarketUserCancelledError(error),
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
          networkId: snapshot.networkId,
          buildUnsignedParams: snapshot.buildUnsignedParams,
          approveUnsignedTxArr,
          quoteResult: snapshot.quoteResult,
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
          gasAccountAnalytics: {
            fiatCurrency: settingsAtom.currencyInfo.id,
            nativeBalance: snapshot.gasAccountAnalyticsNativeBalance,
            useGasAccountByDefault: settingsAtom.useGasAccountByDefault,
          },
        });
        const result = await handleMarketSwapBuildTxSuccess(data);
        if (result) {
          onBroadcast?.(result);
        }
      } catch (error) {
        cancelSpeedSwapBuildTx();
        if (isMarketUserCancelledError(error)) {
          onCancel?.();
          return;
        }
        // A sponsor code at the gas-account layer: show the mapped sponsor
        // message before surfacing the failure. sendMarketDirectUnsignedTxs
        // tags which request failed — the pre-send estimate-fee or the
        // broadcast — so a result-unknown code hit while estimating keeps its
        // estimate copy and the unclassified 400 is only read as "may already
        // be submitted" after a broadcast. Plain errors fall through unchanged.
        const gasAccountStage = getGasAccountRequestStage(error);
        const gasAccountEntry = getGasAccountErrorEntryForError(
          error,
          gasAccountStage,
        );
        if (gasAccountEntry) {
          // Mute the rethrown bridge error so the global handler doesn't toast
          // again (would duplicate the mapped message).
          (error as IOneKeyError).autoToast = false;
          // Honor the suppressToast contract (e.g. daily-limit codes stay
          // silent and fall back to user-paid without a quota toast).
          if (!gasAccountEntry.suppressToast) {
            Toast.error({
              title: intl.formatMessage({
                id: getGasAccountErrorMessageKey(
                  gasAccountEntry,
                  gasAccountStage,
                ),
              }),
            });
          }
        }
        throw error;
      }
    },
    [
      buildMarketApproveUnsignedTxArr,
      assertLatestFromTokenBalanceSufficient,
      cancelSpeedSwapBuildTx,
      handleMarketSwapBuildTxSuccess,
      intl,
      openMarketFallbackTxConfirm,
      requireReviewExecutionSnapshot,
      settingsAtom.currencyInfo.id,
      settingsAtom.useGasAccountByDefault,
    ],
  );

  const sendMarketWrappedTx = useCallback<
    IMarketSwapReviewAdapter['sendWrappedTx']
  >(
    async ({
      gasInfos,
      networkFeeLevel,
      customPriorityFee,
      onBroadcast,
      onCancel,
    } = {}) => {
      const snapshot = requireReviewExecutionSnapshot('wrap');

      try {
        await assertLatestWrappedExecutionBalancesSufficient({
          snapshot,
          gasInfos,
        });

        if (snapshot.shouldFallback) {
          setSpeedSwapBuildTxLoading(true);

          await openMarketFallbackTxConfirm({
            accountAddress: snapshot.accountAddress,
            accountId: snapshot.accountId,
            buildUnsignedParams: snapshot.buildUnsignedParams,
            networkFeeLevel,
            networkId: snapshot.networkId,
            customPriorityFee,
            quoteResult: snapshot.quoteResult,
            onSuccess: async (data) => {
              if (
                data.some((item) => !item.approveInfo && item.signedTx.txid)
              ) {
                logSwapReviewApiResult({
                  event: 'sendTx',
                  swapInfo: snapshot.swapInfo,
                  status: ESwapEventAPIStatus.SUCCESS,
                });
              }
              const result = await handleMarketSwapBuildTxSuccess(data);
              if (result) {
                onBroadcast?.(result);
              }
            },
            onCancel: () => {
              cancelSpeedSwapBuildTx();
              onCancel?.();
            },
          });

          return;
        }

        const data = await sendMarketDirectUnsignedTxs({
          shouldReportSendError: (error) => !isMarketUserCancelledError(error),
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
          networkId: snapshot.networkId,
          buildUnsignedParams: snapshot.buildUnsignedParams,
          quoteResult: snapshot.quoteResult,
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
          validateFinalGasInfos: (finalGasInfos) =>
            assertLatestWrappedExecutionBalancesSufficient({
              snapshot,
              gasInfos: finalGasInfos,
            }),
        });
        const result = await handleMarketSwapBuildTxSuccess(data);
        if (result) {
          onBroadcast?.(result);
        }
      } catch (error) {
        cancelSpeedSwapBuildTx();
        if (isMarketUserCancelledError(error)) {
          onCancel?.();
          return;
        }
        // Same sponsor-error mapping as sendMarketSwapTx: Fallback codes were
        // already resent user-paid inside sendMarketDirectUnsignedTxs, so only
        // Refresh/Hint reach here — surface the stage-specific message before
        // failing.
        const gasAccountStage = getGasAccountRequestStage(error);
        const gasAccountEntry = getGasAccountErrorEntryForError(
          error,
          gasAccountStage,
        );
        if (gasAccountEntry) {
          (error as IOneKeyError).autoToast = false;
          if (!gasAccountEntry.suppressToast) {
            Toast.error({
              title: intl.formatMessage({
                id: getGasAccountErrorMessageKey(
                  gasAccountEntry,
                  gasAccountStage,
                ),
              }),
            });
          }
        }
        throw error;
      }
    },
    [
      assertLatestWrappedExecutionBalancesSufficient,
      cancelSpeedSwapBuildTx,
      handleMarketSwapBuildTxSuccess,
      intl,
      openMarketFallbackTxConfirm,
      requireReviewExecutionSnapshot,
    ],
  );

  const sendMarketSignMessage = useCallback<
    IMarketSwapReviewAdapter['sendSignMessage']
  >(
    async ({
      networkFeeLevel: _networkFeeLevel,
      onBroadcast,
      onCancel,
    } = {}) => {
      const snapshot = requireReviewExecutionSnapshot('swap');

      try {
        const signingQuoteResult = await refreshMarketSigningQuoteResult({
          snapshot,
        });
        const signingFromAmount =
          signingQuoteResult.fromAmount ?? snapshot.swapInfo.sender.amount;
        await assertLatestFromTokenBalanceSufficient({
          token: snapshot.swapInfo.sender.token,
          amount: signingFromAmount,
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
        });
        const signedQuoteResult = await signMarketReviewQuoteResult({
          quoteResult: signingQuoteResult,
          accountId: snapshot.accountId,
          networkId: snapshot.networkId,
          accountAddress: snapshot.accountAddress,
          receivingAddress: snapshot.swapInfo.receivingAddress,
        });
        const signingSlippage =
          signedQuoteResult.slippage ??
          resolveMarketSelectedQuoteSlippage({
            quoteResult: signedQuoteResult,
            slippageItem: {
              key: slippageMode,
              value: slippage,
            },
          });
        const buildRes = await fetchMarketReviewBuild(
          {
            fromToken: snapshot.swapInfo.sender.token,
            toToken: snapshot.swapInfo.receiver.token,
            fromTokenAmount:
              signedQuoteResult.fromAmount ?? snapshot.swapInfo.sender.amount,
            toTokenAmount:
              signedQuoteResult.toAmount ?? snapshot.swapInfo.receiver.amount,
            provider: signedQuoteResult.info.provider,
            userAddress: snapshot.accountAddress,
            receivingAddress: snapshot.swapInfo.receivingAddress,
            slippagePercentage: signingSlippage,
            quoteResultCtx: signedQuoteResult.quoteResultCtx,
            accountId: snapshot.accountId,
            protocol: signedQuoteResult.protocol ?? EProtocolOfExchange.SWAP,
            kind: signedQuoteResult.kind ?? ESwapQuoteKind.SELL,
            source: quoteActionLock.source,
            tradeSource: ESwapTradeSource.MARKET_DEX,
          },
          {
            quoteResult: signedQuoteResult,
            reviewAnalyticsContext: snapshot.swapInfo.reviewAnalyticsContext
              ? {
                  ...snapshot.swapInfo.reviewAnalyticsContext,
                  quoteId: signedQuoteResult.quoteId,
                }
              : undefined,
            isPreBuild: false,
          },
        );

        if (!buildRes) {
          throw new OneKeyLocalError('Market sign build failed.');
        }

        const mergedBuildRes = mergeMarketBuildResultWithQuote({
          buildRes,
          quoteResult: signedQuoteResult,
        });
        const buildResFinal: IFetchBuildTxResponse = {
          ...mergedBuildRes,
          result: {
            ...mergedBuildRes.result,
            slippage: mergedBuildRes.result.slippage ?? signingSlippage,
          },
        };
        const { encodedTx, transferInfo, swapInfo, skipSendTransAction } =
          await buildMarketExecutionFromBuildRes({
            buildRes: buildResFinal,
            quoteResult: signedQuoteResult,
            currentFromToken: snapshot.swapInfo.sender.token,
            currentToToken: snapshot.swapInfo.receiver.token,
            fromAmount:
              signedQuoteResult.fromAmount ?? snapshot.swapInfo.sender.amount,
            userAddress: snapshot.accountAddress,
            accountId: snapshot.accountId,
            receivingAddress: snapshot.swapInfo.receivingAddress,
            receivingAccountId:
              snapshot.swapInfo.receiver.accountInfo?.accountId ??
              snapshot.accountId,
            slippagePercentage: signingSlippage,
          });
        swapInfo.reviewAnalyticsContext = snapshot.swapInfo
          .reviewAnalyticsContext
          ? {
              ...snapshot.swapInfo.reviewAnalyticsContext,
              quoteId: signedQuoteResult.quoteId,
              orderId: buildRes.orderId,
            }
          : undefined;
        const buildCtx = buildResFinal.ctx as
          | {
              cowSwapOrderId?: string;
              oneInchFusionOrderHash?: string;
              changeHeroOrderId?: string;
            }
          | undefined;
        const signedOrderTrackingId =
          swapInfo.swapBuildResData.orderId ??
          buildCtx?.cowSwapOrderId ??
          buildCtx?.oneInchFusionOrderHash ??
          buildCtx?.changeHeroOrderId;
        const shouldPersistSignedOrder =
          skipSendTransAction || Boolean(signedOrderTrackingId);
        const reviewedBuildResult = assertMarketSignedBuildInvariant({
          reviewedQuoteResult: snapshot.quoteResult,
          rebuiltQuoteResult: buildResFinal.result,
          skipSendTransAction: shouldPersistSignedOrder,
        });

        reviewExecutionSnapshotRef.current = {
          reviewAnalytics: snapshot.reviewAnalytics,
          strictCurrencyConversion: snapshot.strictCurrencyConversion,
          kind: 'swap',
          accountAddress: snapshot.accountAddress,
          accountId: snapshot.accountId,
          networkId: snapshot.networkId,
          shouldFallback: snapshot.shouldFallback,
          quoteResult: {
            ...signedQuoteResult,
            info: reviewedBuildResult.info,
            fromAmount: reviewedBuildResult.fromAmount,
            toAmount: reviewedBuildResult.toAmount,
            minToAmount: reviewedBuildResult.minToAmount,
            slippage: reviewedBuildResult.slippage ?? signingSlippage,
          },
          buildUnsignedParams: {
            networkId: snapshot.networkId,
            accountId: snapshot.accountId,
            transfersInfo: transferInfo ? [transferInfo] : undefined,
            encodedTx,
            swapInfo,
            isInternalSwap: true,
            disableMev: !antiMEV,
          } as ISendTxBaseParams & IBuildUnsignedTxParams,
          swapInfo,
          buildRes: buildResFinal,
        };

        if (shouldPersistSignedOrder) {
          logSwapReviewApiResult({
            event: 'sendTx',
            swapInfo,
            status: ESwapEventAPIStatus.SUCCESS,
          });
          const result = await handleMarketSignedOrderSuccess({
            swapInfo,
          });

          onBroadcast?.({
            orderId: result.orderId,
          });
        }
      } catch (error) {
        cancelSpeedSwapBuildTx();
        if (isMarketUserCancelledError(error)) {
          onCancel?.();
          return;
        }
        throw error;
      }
    },
    [
      antiMEV,
      buildMarketExecutionFromBuildRes,
      fetchMarketReviewBuild,
      assertLatestFromTokenBalanceSufficient,
      cancelSpeedSwapBuildTx,
      handleMarketSignedOrderSuccess,
      requireReviewExecutionSnapshot,
      refreshMarketSigningQuoteResult,
      signMarketReviewQuoteResult,
      slippage,
      slippageMode,
      quoteActionLock.source,
    ],
  );

  const sendMarketApproveTx = useCallback<
    IMarketSwapReviewAdapter['sendApproveTx']
  >(
    async ({
      amount,
      gasInfos,
      isResetApprove,
      networkFeeLevel,
      customPriorityFee,
      quoteResult,
      onBroadcast,
      onCancel,
    }) => {
      const snapshot = reviewExecutionSnapshotRef.current;
      const userAddress =
        snapshot?.accountAddress ??
        netAccountRes.result?.addressDetail.address ??
        '';
      const accountId = snapshot?.accountId ?? netAccountRes.result?.id ?? '';
      const spenderAddressFinal =
        quoteResult.allowanceResult?.allowanceTarget ?? effectiveSpenderAddress;

      if (!userAddress || !spenderAddressFinal || !accountId) {
        throw new OneKeyLocalError(
          'Market swap review approve requires spender and user.',
        );
      }

      const approveInfo: IApproveInfo = {
        owner: userAddress,
        spender: spenderAddressFinal,
        amount: isResetApprove ? '0' : amount,
        isMax: !isResetApprove,
        tokenInfo: {
          ...quoteResult.fromTokenInfo,
          isNative: !!quoteResult.fromTokenInfo.isNative,
          address: quoteResult.fromTokenInfo.contractAddress,
          name:
            quoteResult.fromTokenInfo.name ?? quoteResult.fromTokenInfo.symbol,
        },
        swapApproveRes: undefined,
      };

      try {
        if (snapshot?.shouldFallback) {
          const approvingTransaction = buildMarketSwapApprovingTransaction({
            analyticsSwapInfo: snapshot?.swapInfo,
            quoteResult,
            amount,
            useAddress: userAddress,
            spenderAddress: spenderAddressFinal,
            isResetApprove,
          });

          setInAppNotificationAtom((prev) => ({
            ...prev,
            speedSwapApprovingLoading: true,
            speedSwapApprovingTransaction: approvingTransaction,
          }));

          await openMarketFallbackTxConfirm({
            accountAddress: userAddress,
            accountId,
            buildUnsignedParams: {
              accountId,
              networkId: quoteResult.fromTokenInfo.networkId,
              approveInfo,
              isInternalSwap: true,
              disableMev: !antiMEV,
            } as ISendTxBaseParams & IBuildUnsignedTxParams,
            networkFeeLevel,
            networkId: quoteResult.fromTokenInfo.networkId,
            customPriorityFee,
            approvesInfo: [approveInfo],
            onSuccess: (data) => {
              handleMarketApproveTxSuccess({
                approveInfo,
                approvingTransaction,
                data,
                isResetApprove,
                networkId: quoteResult.fromTokenInfo.networkId,
                onBroadcast,
              });
            },
            onCancel: () => {
              setInAppNotificationAtom((prev) => ({
                ...prev,
                speedSwapApprovingLoading: false,
              }));
              cancelMarketApproveTx();
              onCancel?.();
            },
          });

          return;
        }

        await startMarketApproveTx({
          accountAddress: userAddress,
          accountId,
          networkId: quoteResult.fromTokenInfo.networkId,
          approveInfo,
          approvingTransaction: buildMarketSwapApprovingTransaction({
            analyticsSwapInfo: snapshot?.swapInfo,
            quoteResult,
            amount,
            useAddress: userAddress,
            spenderAddress: spenderAddressFinal,
            isResetApprove,
          }),
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
          onBroadcast,
          onCancel,
        });
      } catch (error) {
        setInAppNotificationAtom((prev) => ({
          ...prev,
          speedSwapApprovingLoading: false,
        }));
        if (isMarketUserCancelledError(error)) {
          return;
        }
        throw error;
      }
    },
    [
      antiMEV,
      cancelMarketApproveTx,
      effectiveSpenderAddress,
      handleMarketApproveTxSuccess,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.id,
      openMarketFallbackTxConfirm,
      setInAppNotificationAtom,
      startMarketApproveTx,
    ],
  );

  const buildMarketApproveInfosForReview = useCallback(
    (quoteResult?: IFetchQuoteResult) =>
      buildMarketApproveInfos({
        fromUserAddress: netAccountRes.result?.addressDetail.address,
        quoteResult,
      }),
    [netAccountRes.result?.addressDetail.address],
  );

  // The paying token's own multiplier (or a scaling multiplier first
  // discovered on a non-SOL/TON token), not a SOL/TON response echo: a landed
  // SOL/TON check or balance must not restart (and blank) the balance request,
  // whereas an EVM token newly found to carry a scaling multiplier or forced
  // into a multiplier mismatch refresh re-fetches Wallet's raw balance.
  const balanceRequestMultiplier =
    payingToken.balanceMultiplier ??
    (!tokenRebaseUtils.supportsBalanceMultiplierLookup(payingToken) &&
    tokenRebaseUtils.isScalingBalanceMultiplier(payingMetadataDetailMultiplier)
      ? payingMetadataDetailMultiplier
      : undefined);
  const syncTokensBalance = useCallback(
    async ({
      orderFromToken,
      orderToToken,
    }: {
      orderFromToken?: ISwapTokenBase;
      orderToToken?: ISwapTokenBase;
    }) => {
      const currentBalanceToken = {
        networkId: balanceToken?.networkId,
        contractAddress: balanceToken?.contractAddress,
      };
      const matchesCurrentBalanceToken =
        equalTokenNoCaseSensitive({
          token1: orderFromToken,
          token2: currentBalanceToken,
        }) ||
        equalTokenNoCaseSensitive({
          token1: orderToToken,
          token2: currentBalanceToken,
        });
      if (!matchesCurrentBalanceToken) {
        return;
      }

      const accountId = netAccountRes.result?.id;
      const accountAddress = netAccountRes.result?.addressDetail.address;
      const accountNetworkId = netAccountRes.result?.addressDetail.networkId;
      if (
        !accountId ||
        !accountAddress ||
        !balanceToken?.networkId ||
        accountNetworkId !== balanceToken.networkId
      ) {
        balanceRequestIdRef.current += 1;
        setFetchBalanceLoading(false);
        setBalanceSnapshot(undefined);
        return;
      }

      const currentRequestId = balanceRequestIdRef.current + 1;
      balanceRequestIdRef.current = currentRequestId;
      setBalanceSnapshot(undefined);
      setFetchBalanceLoading(true);

      try {
        const tokenDetail =
          await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
            networkId: balanceToken.networkId,
            contractAddress: balanceToken.contractAddress ?? '',
            accountId,
            accountAddress,
            currency: 'usd',
            ...(balanceRequestMultiplier
              ? { balanceMultiplier: balanceRequestMultiplier }
              : {}),
            ...(payingTokenRefreshRevision > 0
              ? { requireFreshBalanceMultiplier: true }
              : {}),
          });
        if (currentRequestId !== balanceRequestIdRef.current) {
          return;
        }

        const detail = tokenDetail?.[0];
        const loadedBalance = parseMarketTokenBalance(detail?.balanceParsed);
        setBalanceSnapshot(
          loadedBalance
            ? {
                token: {
                  networkId: balanceToken.networkId,
                  contractAddress: balanceToken.contractAddress ?? '',
                },
                accountId,
                balance: loadedBalance,
                balanceMultiplier: equalTokenNoCaseSensitive({
                  token1: detail,
                  token2: currentBalanceToken,
                })
                  ? tokenRebaseUtils.pickBalanceMultiplier(detail)
                  : undefined,
                refreshRevision: payingTokenRefreshRevision,
              }
            : undefined,
        );
      } catch (_e) {
        if (currentRequestId !== balanceRequestIdRef.current) {
          return;
        }

        setBalanceSnapshot(undefined);
      } finally {
        if (currentRequestId === balanceRequestIdRef.current) {
          setFetchBalanceLoading(false);
        }
      }
    },
    [
      balanceToken?.networkId,
      balanceToken?.contractAddress,
      balanceRequestMultiplier,
      payingTokenRefreshRevision,
      netAccountRes.result?.addressDetail.address,
      netAccountRes.result?.id,
      netAccountRes.result?.addressDetail.networkId,
    ],
  );

  const fetchTokenPrice = useCallback(async () => {
    const currentRequestId = priceRequestIdRef.current + 1;
    priceRequestIdRef.current = currentRequestId;
    const fromTokenPriceBN =
      tradeType === ESwapDirection.BUY
        ? effectiveTradeTokenPrice
        : new BigNumber(fromToken.price || 0);
    const toTokenPriceBN =
      tradeType === ESwapDirection.SELL
        ? effectiveTradeTokenPrice
        : new BigNumber(toToken.price || 0);
    const fromTokenPriceCurrency =
      tradeType === ESwapDirection.BUY ? currentCurrencyId : fromToken.currency;
    const toTokenPriceCurrency =
      tradeType === ESwapDirection.SELL ? currentCurrencyId : toToken.currency;
    const canUseInlinePriceCurrencies =
      (!fromTokenPriceCurrency && !toTokenPriceCurrency) ||
      (!!fromTokenPriceCurrency &&
        !!toTokenPriceCurrency &&
        fromTokenPriceCurrency === toTokenPriceCurrency);
    const canUseInlineTokenPrices =
      canUseInlinePriceCurrencies &&
      !fromTokenPriceBN.isNaN() &&
      !toTokenPriceBN.isNaN() &&
      fromTokenPriceBN.gt(0) &&
      toTokenPriceBN.gt(0);

    setPriceRate({
      rate: undefined,
      fromTokenSymbol: fromToken.symbol,
      toTokenSymbol: toToken.symbol,
      loading: true,
    });
    if (canUseInlineTokenPrices) {
      if (currentRequestId !== priceRequestIdRef.current) {
        return;
      }

      setPriceRate({
        rate: toTokenPriceBN.isZero()
          ? 0
          : fromTokenPriceBN.dividedBy(toTokenPriceBN).toNumber(),
        fromTokenSymbol: fromToken.symbol,
        toTokenSymbol: toToken.symbol,
        loading: false,
      });
      return;
    }

    if (!fromToken?.networkId || !toToken?.networkId) {
      if (currentRequestId !== priceRequestIdRef.current) {
        return;
      }

      setPriceRate({
        rate: undefined,
        fromTokenSymbol: fromToken.symbol,
        toTokenSymbol: toToken.symbol,
        loading: false,
      });
      return;
    }

    try {
      const [fromTokenPrice, toTokenPrice] = await Promise.all([
        backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
          networkId: fromToken.networkId ?? '',
          contractAddress: fromToken.contractAddress ?? '',
          currency: 'usd',
        }),
        backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
          networkId: toToken.networkId ?? '',
          contractAddress: toToken.contractAddress ?? '',
          currency: 'usd',
        }),
      ]);
      if (currentRequestId !== priceRequestIdRef.current) {
        return;
      }

      if (fromTokenPrice?.length && toTokenPrice?.length) {
        const fetchedFromTokenPriceBN = new BigNumber(
          fromTokenPrice[0].price || 0,
        );
        const fetchedToTokenPriceBN = new BigNumber(toTokenPrice[0].price || 0);
        setPriceRate({
          rate: fetchedToTokenPriceBN.isZero()
            ? 0
            : fetchedFromTokenPriceBN
                .dividedBy(fetchedToTokenPriceBN)
                .toNumber(),
          fromTokenSymbol: fromToken.symbol,
          toTokenSymbol: toToken.symbol,
          loading: false,
        });
        return;
      }
    } catch (_e) {
      if (currentRequestId !== priceRequestIdRef.current) {
        return;
      }
    }

    if (currentRequestId !== priceRequestIdRef.current) {
      return;
    }

    setPriceRate({
      rate: undefined,
      fromTokenSymbol: fromToken.symbol,
      toTokenSymbol: toToken.symbol,
      loading: false,
    });
  }, [
    effectiveTradeTokenPrice,
    currentCurrencyId,
    tradeType,
    fromToken.currency,
    fromToken.price,
    fromToken.symbol,
    fromToken.networkId,
    fromToken.contractAddress,
    toToken.currency,
    toToken.price,
    toToken.symbol,
    toToken.networkId,
    toToken.contractAddress,
  ]);

  useEffect(() => {
    const isFromTokenReady = Boolean(
      fromToken.networkId && (fromToken.isNative || fromToken.contractAddress),
    );
    const isToTokenReady = Boolean(
      toToken.networkId && (toToken.isNative || toToken.contractAddress),
    );
    if (isFromTokenReady && isToTokenReady) {
      void fetchTokenPrice();
    }
  }, [
    fetchTokenPrice,
    fromToken.isNative,
    fromToken.networkId,
    fromToken.contractAddress,
    fromToken.balanceMultiplier,
    toToken.isNative,
    toToken.networkId,
    toToken.contractAddress,
    toToken.balanceMultiplier,
  ]);

  const shouldReserveFromTokenGas = shouldReserveSwapGas(fromToken);
  useEffect(() => {
    if (fromToken?.networkId && shouldReserveFromTokenGas) {
      void (async () => {
        const nativeTokenConfig =
          await backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
            networkId: fromToken.networkId,
          });
        setSwapNativeTokenReserveGas((pre) => {
          const find = pre.find(
            (item) => item.networkId === fromToken.networkId,
          );
          if (find) {
            return [
              ...pre.filter((item) => item.networkId !== fromToken.networkId),
              {
                networkId: fromToken.networkId,
                reserveGas: nativeTokenConfig.reserveGas,
              },
            ];
          }
          return [...pre, nativeTokenConfig];
        });
      })();
    }
  }, [
    fromToken?.networkId,
    shouldReserveFromTokenGas,
    setSwapNativeTokenReserveGas,
  ]);

  useEffect(() => {
    appEventBus.off(
      EAppEventBusNames.SwapSpeedBalanceUpdate,
      syncTokensBalance,
    );
    appEventBus.on(EAppEventBusNames.SwapSpeedBalanceUpdate, syncTokensBalance);
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapSpeedBalanceUpdate,
        syncTokensBalance,
      );
    };
  }, [syncTokensBalance]);

  useEffect(() => {
    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    if (!isReviewDialogOpen) {
      appEventBus.on(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    }
    return () => {
      appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    };
  }, [isReviewDialogOpen, quoteEventHandler]);

  useEffect(() => {
    if (isReviewDialogOpen) {
      cleanQuoteInterval();
      const quoteRequestId = quoteRequestIdRef.current;
      if (quoteRequestId) {
        closeQuoteEvent(quoteRequestId);
      }
    }
  }, [cleanQuoteInterval, closeQuoteEvent, isReviewDialogOpen]);

  useEffect(() => {
    return () => {
      appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
      cleanQuoteInterval();
      const quoteRequestId = quoteRequestIdRef.current;
      if (quoteRequestId) {
        closeQuoteEvent(quoteRequestId);
      }
      void resetQuoteAction();
    };
  }, [
    cleanQuoteInterval,
    closeQuoteEvent,
    quoteEventHandler,
    resetQuoteAction,
  ]);

  useEffect(() => {
    setSwapTypeSwitch(swapType);
    if (swapType === ESwapTabSwitchType.STOCK) {
      stockExecutionTokenSyncIdRef.current += 1;
      void selectStockExecutionTokens({
        fromToken: fromTokenRef.current,
        toToken: toTokenRef.current,
        metadataReady: multiplierMetadataReady,
        syncId: stockExecutionTokenSyncIdRef.current,
      });
    } else {
      setSwapFromToken(fromTokenRef.current);
      setSwapToToken(toTokenRef.current);
    }
    setManualSelectQuoteProvider(undefined);
  }, [
    fromToken.contractAddress,
    fromToken.balanceMultiplier,
    fromToken.decimals,
    fromToken.isStock,
    fromToken.networkId,
    multiplierMetadataReady,
    selectStockExecutionTokens,
    setManualSelectQuoteProvider,
    setSwapFromToken,
    setSwapToToken,
    setSwapTypeSwitch,
    swapType,
    toToken.contractAddress,
    toToken.balanceMultiplier,
    toToken.decimals,
    toToken.isStock,
    toToken.networkId,
  ]);

  useEffect(() => {
    if (isReviewDialogOpen) {
      return;
    }
    const fromTokenAmountDebouncedBN = new BigNumber(
      fromTokenAmountDebounced || 0,
    );
    const userAddress = fromNetworkAccount?.addressDetail.address;
    const accountId = fromNetworkAccount?.id;
    const receivingAddress = receivingNetworkAccount?.addressDetail.address;
    setSwapFromTokenAmount({
      value: fromTokenAmountDebounced,
      isInput: true,
      maxAmountSnapshot,
    });
    // Read only as a re-run trigger. The quote request remains authoritative
    // for whether trading is available.
    void stockIsOpen;
    if (
      executionReady &&
      multiplierMetadataReady &&
      !fromTokenAmountDebouncedBN.isNaN() &&
      fromTokenAmountDebouncedBN.gt(0) &&
      userAddress &&
      accountId &&
      receivingAddress &&
      !isWrapped
    ) {
      void quoteAction(
        {
          key: slippageMode,
          value: slippage,
        },
        userAddress,
        accountId,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
        undefined,
        receivingAddress,
        undefined,
        {
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
          fromTokenAmount: fromTokenAmountDebounced,
          maxAmountSnapshot,
          type: swapType,
          source: ESwapQuoteSource.MARKET,
        },
      );
    } else {
      const quoteRequestId = quoteRequestIdRef.current;
      if (quoteRequestId) {
        closeQuoteEvent(quoteRequestId);
      }
      void resetQuoteAction();
    }
  }, [
    closeQuoteEvent,
    executionReady,
    multiplierMetadataReady,
    fromToken.contractAddress,
    fromToken.balanceMultiplier,
    fromToken.networkId,
    fromTokenAmountDebounced,
    maxAmountSnapshot,
    isReviewDialogOpen,
    isWrapped,
    fromNetworkAccount?.addressDetail.address,
    fromNetworkAccount?.id,
    quoteAction,
    receivingNetworkAccount?.addressDetail.address,
    resetQuoteAction,
    setSwapFromTokenAmount,
    slippage,
    slippageMode,
    stockIsOpen,
    swapType,
    toToken.contractAddress,
    toToken.balanceMultiplier,
    toToken.networkId,
  ]);

  const rawAllowanceAmount = getSwapRawInputAmount(
    fromTokenAmountDebounced || '0',
    fromToken,
    'down',
  );
  useEffect(() => {
    const amountBN = new BigNumber(rawAllowanceAmount ?? 'NaN');
    if (
      selectedQuoteResult?.allowanceResult?.allowanceTarget &&
      !amountBN.isNaN() &&
      amountBN.gt(0)
    ) {
      void checkTokenApproveAllowance(
        amountBN.toFixed(),
        selectedQuoteResult.allowanceResult.allowanceTarget,
      );
    } else {
      clearTokenAllowanceState();
    }
  }, [
    clearTokenAllowanceState,
    checkTokenApproveAllowance,
    rawAllowanceAmount,
    inAppNotificationAtom.speedSwapApprovingTransaction?.status,
    selectedQuoteResult?.allowanceResult?.allowanceTarget,
  ]);

  useEffect(() => {
    void syncTokensBalance({
      orderFromToken: balanceRefreshToken,
    });
  }, [
    balanceRefreshToken,
    netAccountRes.result?.addressDetail.address,
    syncTokensBalance,
  ]);

  const marketPriceRate = (() => {
    if (currentQuoteResult?.instantRate) {
      return {
        rate: Number(
          getSwapDisplayRate(
            currentQuoteResult.instantRate,
            fromToken.balanceMultiplier,
            toToken.balanceMultiplier,
          ),
        ),
        fromTokenSymbol: currentQuoteResult.fromTokenInfo.symbol,
        toTokenSymbol: currentQuoteResult.toTokenInfo.symbol,
        loading: quoteActionState.isLoading,
      };
    }
    if (priceRate) {
      return {
        ...priceRate,
        loading: priceRate.loading || quoteActionState.isLoading,
      };
    }
    return undefined;
  })();
  const stockQuoteDisplay =
    swapType === ESwapTabSwitchType.STOCK
      ? buildMarketStockQuoteDisplay({
          currencyMap,
          fallbackCurrencySymbol: settingsAtom.currencyInfo.symbol,
          fromToken,
          quoteResult: currentQuoteResult,
          targetCurrency: settingsAtom.currencyInfo.id,
          toToken,
        })
      : undefined;

  const canRefreshCurrentQuote =
    canRetryMultiplierInMarket || !quoteActionLock.hasMultiplierMismatch;

  return {
    speedSwapBuildTxLoading,
    swapApprovingMatchLoading,
    checkTokenApproveAllowance,
    checkTokenAllowanceLoading,
    shouldApprove,
    balance,
    balanceToken,
    fromToken,
    toToken,
    multiplierMetadataReady,
    createMaxAmountSnapshot,
    isMaxAmountStale,
    fetchBalanceLoading,
    swapNativeTokenReserveGas,
    paymentTokenPrice: effectiveTradeTokenPrice.gt(0)
      ? effectiveTradeTokenPrice
      : undefined,
    priceRate: marketPriceRate,
    stockQuoteDisplay,
    quoteResult: currentQuoteResult,
    quoteList,
    quoteActionLoading:
      quoteActionState.isLoading ||
      (executionReady && multiplierDetails.isLoading),
    isWrapped,
    quoteError:
      quoteEventError?.message ??
      currentQuoteResult?.errorMessage ??
      (noProviderSupportsTrade
        ? intl.formatMessage({
            id: ETranslations.swap_page_alert_no_provider_supports_trade,
          })
        : undefined),
    quoteReadyForReview: multiplierMetadataReady && quoteActionState.canReview,
    quoteNeedsRefresh:
      (canRefreshCurrentQuote && quoteActionState.canRefresh) ||
      multiplierNeedsRefresh,
    quoteRefreshActionActive:
      (canRefreshCurrentQuote && quoteActionState.isRefreshAction) ||
      multiplierNeedsRefresh,
    refreshMarketQuote,
    forceRefreshMarketQuote,
    estimateMarketPresetNetworkFees,
    prepareMarketSwapReview,
    rebuildMarketSwapReview,
    logMarketReviewGasAccountDecision,
    sendMarketApproveTx,
    sendMarketSwapTx,
    sendMarketWrappedTx,
    sendMarketSignMessage,
    buildMarketApproveInfos: buildMarketApproveInfosForReview,
  };
}
