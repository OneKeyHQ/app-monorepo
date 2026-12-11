import { useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { debounce, isNil } from 'lodash';
import { useIntl } from 'react-intl';

import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useAccountManualCreatingAtom,
  useInAppNotificationAtom,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { sortSwapQuotes } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  ESwapProviderSort,
  swapSlippageAutoValue,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapCheckWarningDef,
  ISwapState,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapAlertLevel,
  ESwapDirectionType,
  ESwapQuoteKind,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useDebounce } from '../../../hooks/useDebounce';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  useAccountSelectorStorageInitDoneAtom,
  useIsAccountSelectorActiveAccountInitDone,
} from '../../../states/jotai/contexts/accountSelector';
import {
  useSwapActions,
  useSwapActiveSelectedFromTokenBalanceAtom,
  useSwapAlertsAtom,
  useSwapBuildTxFetchingAtom,
  useSwapFromTokenAmountAtom,
  useSwapLimitPriceUseRateAtom,
  useSwapProviderSupportReceiveAddressAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteApproveAllowanceUnLimitAtom,
  useSwapQuoteCurrentEventProviderKeysAtom,
  useSwapQuoteCurrentEventReceivedCountAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventErrorAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapQuoteFetchingAtom,
  useSwapQuoteListAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedTokenBalanceMetaAtom,
  useSwapShouldRefreshQuoteAtom,
  useSwapSilenceQuoteLoading,
  useSwapSlippageOverrideAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import {
  SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP,
  getSwapQuoteEventProgressTotalCount,
  getSwapQuoteProgressState,
  hasRequiredXmrQuoteAddresses,
  hasSwapQuoteEventTotalCount,
  isSwapNoProviderSupportsTrade,
  isSwapOrBridgeQuoteType,
  isSwapQuoteEventFetching,
  isSwapQuoteInputAmountMatched,
  isSwapQuoteInputAmountValid,
  isSwapQuoteManualRefreshRequired,
  isSwapQuoteRequestForCurrentInput,
  isSwapZeroProviderQuoteCompleted,
  selectSwapPreviousActionableQuote,
  shouldOfferSwapQuoteRefresh,
  shouldShowSwapQuoteActionLoading,
  shouldShowSwapQuoteRequestLoading,
} from '../../../states/jotai/contexts/swap/quoteProgress';
import { buildSwapBatchTransferType } from '../utils/buildSwapReviewState';
import {
  getSwapMinimumDisplayAmount,
  getSwapRawInputAmount,
} from '../utils/swapAmountUtils';
import {
  buildSwapBalanceAccountIdentity,
  resolveVerifiedSwapBalance,
} from '../utils/swapBalanceOwnerUtils';
import {
  getSwapCreateAddressAction,
  getSwapMissingAddressSides,
  isSwapCreateAddressActionLoading,
  isSwapCreateAddressMarkerPending,
  isSwapReceiveAddressLookupPending,
  shouldHoldSwapDepositOffer,
} from '../utils/swapCreateAddressActionUtils';
import {
  shouldOfferSwapDepositAction,
  shouldReportSwapStockSellShortfall,
} from '../utils/swapDepositActionUtils';
import {
  isCurrentSwapAccountNetworkUnsupportedAlert,
  shouldAllowSwapNoConnectWalletWarning,
} from '../utils/swapNoWalletWarningGuard';
import {
  getStockQuoteTradeControl,
  isStockQuoteInputAmountMatched,
} from '../utils/swapStockTradeControl';

import { hasValidStockBalanceForTrade } from './swapStockChannelUtils';
import { useSwapAddressInfo } from './useSwapAccount';
import {
  getSwapAccountNetworkWarningAccountId,
  getSwapRecipientActionState,
  hasSwapFromAddressForVerdict,
} from './useSwapAccount.utils';

import type { IXmrSwapPaymentStatus } from './useSwapXmrPaymentCheck';

function useSwapWarningCheck() {
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [quoteCurrentSelect] = useSwapQuoteCurrentSelectAtom();
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [quoteEventError] = useSwapQuoteEventErrorAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [fromTokenBalance] = useSwapActiveSelectedFromTokenBalanceAtom();
  const { checkSwapWarning, invalidateSwapWarningCheck } =
    useSwapActions().current;
  const [alerts] = useSwapAlertsAtom();
  const [swapLimitUseRate] = useSwapLimitPriceUseRateAtom();
  const [accountSelectorStorageInitDone] =
    useAccountSelectorStorageInitDoneAtom();
  const accountSelectorActiveAccountInitDone =
    useIsAccountSelectorActiveAccountInitDone(0);
  const { result: walletListResult } = usePromiseResult(
    () =>
      backgroundApiProxy.serviceAccount.getWallets({
        ignoreEmptySingletonWalletAccounts: true,
      }),
    [],
    {
      checkIsFocused: false,
      watchLoading: false,
    },
  );
  const allowNoConnectWallet = useMemo(
    () =>
      shouldAllowSwapNoConnectWalletWarning({
        accountInfoReady: swapFromAddressInfo.accountInfo?.ready,
        accountSelectorActiveAccountInitDone,
        accountSelectorStorageInitDone,
        hasAccount: Boolean(swapFromAddressInfo.accountInfo?.account),
        hasAccountWallet: Boolean(swapFromAddressInfo.accountInfo?.wallet),
        isWebDappMode: Boolean(platformEnv.isWebDappMode),
        walletListResolvedNoWallet: walletListResult?.wallets.length === 0,
      }),
    [
      accountSelectorActiveAccountInitDone,
      accountSelectorStorageInitDone,
      swapFromAddressInfo.accountInfo?.account,
      swapFromAddressInfo.accountInfo?.ready,
      swapFromAddressInfo.accountInfo?.wallet,
      walletListResult?.wallets.length,
    ],
  );
  const refContainer = useRef<ISwapCheckWarningDef>({
    swapFromAddressInfo: {
      address: undefined,
      networkId: undefined,
      accountInfo: undefined,
      activeAccount: undefined,
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
      usesCustomRecipient: false,
      validationScopeKey: '',
    },
    swapToAddressInfo: {
      address: undefined,
      networkId: undefined,
      accountInfo: undefined,
      activeAccount: undefined,
      isAddressInfoReady: false,
      isRecipientValidationReady: false,
      usesCustomRecipient: false,
      validationScopeKey: '',
    },
  });
  const isFocused = useIsFocused();
  const asyncRefContainer = useCallback(() => {
    if (refContainer.current.swapFromAddressInfo !== swapFromAddressInfo) {
      refContainer.current.swapFromAddressInfo = swapFromAddressInfo;
    }
    if (refContainer.current.swapToAddressInfo !== swapToAddressInfo) {
      refContainer.current.swapToAddressInfo = swapToAddressInfo;
    }
  }, [swapFromAddressInfo, swapToAddressInfo]);

  const checkSwapWarningDeb = useMemo(
    () =>
      debounce(
        (
          fromAddressInfo: ISwapCheckWarningDef['swapFromAddressInfo'],
          toAddressInfo: ISwapCheckWarningDef['swapToAddressInfo'],
          allowNoConnect: boolean,
        ) => {
          void checkSwapWarning(fromAddressInfo, toAddressInfo, {
            allowNoConnectWallet: allowNoConnect,
          });
        },
        300,
      ),
    [checkSwapWarning],
  );

  const missingAddressSides = getSwapMissingAddressSides({
    fromToken,
    toToken,
    from: {
      isAddressInfoReady: swapFromAddressInfo.isAddressInfoReady,
      address: swapFromAddressInfo.address,
      walletId: swapFromAddressInfo.accountInfo?.wallet?.id,
    },
    to: {
      isAddressInfoReady: swapToAddressInfo.isAddressInfoReady,
      address: swapToAddressInfo.address,
      walletId: swapToAddressInfo.accountInfo?.wallet?.id,
      usesCustomRecipient: swapToAddressInfo.usesCustomRecipient,
    },
  });
  // A side lacks an address and the check below has not left its marker yet.
  const isCreateAddressMarkerPending = isSwapCreateAddressMarkerPending({
    alerts: alerts.states,
    missing: missingAddressSides,
    fromNetworkId: swapFromAddressInfo.networkId || fromToken?.networkId,
    toNetworkId: swapToAddressInfo.networkId || toToken?.networkId,
  });
  // Read by the check effect without being one of its triggers: a marker that
  // arrives must not start another check.
  const isCreateAddressMarkerPendingRef = useRef(isCreateAddressMarkerPending);
  useEffect(() => {
    isCreateAddressMarkerPendingRef.current = isCreateAddressMarkerPending;
  }, [isCreateAddressMarkerPending]);

  useEffect(() => {
    invalidateSwapWarningCheck();
    checkSwapWarningDeb.cancel();
    if (isFocused) {
      asyncRefContainer();
      checkSwapWarningDeb(
        refContainer.current.swapFromAddressInfo,
        refContainer.current.swapToAddressInfo,
        allowNoConnectWallet,
      );
      // The action button waits for the marker of a missing address before
      // it offers to create it: run the check now. With the marker in place,
      // typing and quote events are debounced like any other.
      if (isCreateAddressMarkerPendingRef.current) {
        checkSwapWarningDeb.flush();
      }
    }
    return () => {
      invalidateSwapWarningCheck();
      checkSwapWarningDeb.cancel();
    };
  }, [
    allowNoConnectWallet,
    asyncRefContainer,
    checkSwapWarningDeb,
    fromToken,
    fromTokenAmount,
    toToken,
    fromTokenBalance,
    quoteCurrentSelect,
    quoteEventCompleted,
    quoteEventError,
    quoteEventTotalCount,
    isFocused,
    invalidateSwapWarningCheck,
    swapLimitUseRate,
  ]);
  return { isCreateAddressMarkerPending };
}

export function useSwapQuoteLoading() {
  const [quoteFetching] = useSwapQuoteFetchingAtom();
  const [silenceQuoteLoading] = useSwapSilenceQuoteLoading();
  return quoteFetching || silenceQuoteLoading;
}

export function useSwapQuoteEventFetching() {
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [currentEventReceivedCount] =
    useSwapQuoteCurrentEventReceivedCountAtom();
  const [{ swapIncognitoMode }] = useSettingsAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const quoteEventProgressTotalCount = useMemo(
    () =>
      getSwapQuoteEventProgressTotalCount({
        quoteEventTotalCount,
        maxQuoteCount:
          swapIncognitoMode &&
          swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
          swapTypeSwitch !== ESwapTabSwitchType.STOCK
            ? SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP
            : undefined,
      }),
    [quoteEventTotalCount, swapIncognitoMode, swapTypeSwitch],
  );

  return isSwapQuoteEventFetching({
    quoteEventTotalCount: quoteEventProgressTotalCount,
    currentEventReceivedCount,
    quoteEventCompleted,
  });
}

export function useSwapQuoteProgressState() {
  const quoteLoading = useSwapQuoteLoading();
  const quoteEventFetching = useSwapQuoteEventFetching();
  const [quoteCurrentSelect] = useSwapQuoteCurrentSelectAtom();
  const [quoteList] = useSwapQuoteListAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [quoteEventError] = useSwapQuoteEventErrorAtom();
  const [currentEventProviderKeys] = useSwapQuoteCurrentEventProviderKeysAtom();

  const scopedPreviousQuoteList = useMemo(() => {
    const list = quoteList.filter((quote) => {
      if (!fromToken || !toToken) {
        return false;
      }
      if (
        !equalTokenNoCaseSensitive({
          token1: quote.fromTokenInfo,
          token2: fromToken,
        }) ||
        !equalTokenNoCaseSensitive({
          token1: quote.toTokenInfo,
          token2: toToken,
        })
      ) {
        return false;
      }
      if (
        swapTypeSwitch === ESwapTabSwitchType.STOCK &&
        quote.protocol !== EProtocolOfExchange.STOCK
      ) {
        return false;
      }
      if (
        swapTypeSwitch === ESwapTabSwitchType.LIMIT &&
        quote.protocol !== EProtocolOfExchange.LIMIT
      ) {
        return false;
      }
      if (
        swapTypeSwitch !== ESwapTabSwitchType.STOCK &&
        swapTypeSwitch !== ESwapTabSwitchType.LIMIT &&
        (quote.protocol === EProtocolOfExchange.STOCK ||
          quote.protocol === EProtocolOfExchange.LIMIT)
      ) {
        return false;
      }
      const inputAmountMatched =
        swapTypeSwitch === ESwapTabSwitchType.STOCK
          ? isStockQuoteInputAmountMatched({
              quote,
              fromAmount:
                getSwapRawInputAmount(
                  fromTokenAmount.value,
                  fromToken,
                  'down',
                ) ?? '',
              toAmount:
                getSwapRawInputAmount(toTokenAmount.value, toToken, 'up') ?? '',
            })
          : isSwapQuoteInputAmountMatched({
              quote,
              fromAmount:
                getSwapRawInputAmount(
                  fromTokenAmount.value,
                  fromToken,
                  'down',
                ) ?? '',
              toAmount:
                getSwapRawInputAmount(toTokenAmount.value, toToken, 'up') ?? '',
            });
      const inputAmount =
        quote.kind === ESwapQuoteKind.BUY
          ? toTokenAmount.value
          : fromTokenAmount.value;
      return Boolean(inputAmount && inputAmountMatched);
    });
    return sortSwapQuotes(list, {
      sort: ESwapProviderSort.RECOMMENDED,
      fromTokenAmount: fromToken
        ? (getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down') ??
          '')
        : '',
    });
  }, [
    fromToken,
    fromTokenAmount.value,
    quoteList,
    swapTypeSwitch,
    toToken,
    toTokenAmount.value,
  ]);

  const previousQuote = useMemo(
    () =>
      selectSwapPreviousActionableQuote({
        quotes: scopedPreviousQuoteList,
        quoteEventTotalCount,
        currentEventProviderKeys,
        quoteLoading,
        quoteEventFetching,
      }),
    [
      currentEventProviderKeys,
      quoteEventFetching,
      quoteEventTotalCount,
      quoteLoading,
      scopedPreviousQuoteList,
    ],
  );

  return useMemo(
    () =>
      getSwapQuoteProgressState({
        quoteLoading,
        quoteEventFetching,
        quoteCurrentSelect,
        previousQuote,
        quoteEventTotalCount,
        quoteEventCompleted,
        quoteEventError,
      }),
    [
      quoteCurrentSelect,
      quoteEventCompleted,
      quoteEventError,
      quoteEventFetching,
      quoteEventTotalCount,
      quoteLoading,
      previousQuote,
    ],
  );
}

export function useSwapZeroProviderQuoteCompleted() {
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();

  return useMemo(
    () =>
      isSwapZeroProviderQuoteCompleted({
        quoteEventTotalCount,
        quoteEventCompleted,
      }),
    [quoteEventCompleted, quoteEventTotalCount],
  );
}

export function useSwapBatchTransferType(
  networkId?: string,
  accountId?: string,
  providerDisableBatchTransfer?: boolean,
  swapShouldSignedData?: boolean,
  needApprove?: boolean,
) {
  const [settingsPersistAtom] = useSettingsPersistAtom();

  return buildSwapBatchTransferType({
    networkId,
    accountId,
    providerDisableBatchTransfer,
    swapShouldSignedData,
    needApprove,
    batchApproveAndSwapEnabled: settingsPersistAtom.swapBatchApproveAndSwap,
  });
}

export function useSwapActionState(xmrPaymentStatus?: IXmrSwapPaymentStatus) {
  const intl = useIntl();
  const {
    hasActionableQuote,
    quoteLoading,
    quoteEventFetching,
    isWaitingActionableQuote,
  } = useSwapQuoteProgressState();
  const [quoteCurrentSelect] = useSwapQuoteCurrentSelectAtom();
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const [buildTxFetching] = useSwapBuildTxFetchingAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [toTokenAmount] = useSwapToTokenAmountAtom();
  const [shouldRefreshQuote] = useSwapShouldRefreshQuoteAtom();
  const [{ swapSlippagePercentageMode }] = useSettingsAtom();
  const [swapProviderSupportReceiveAddress] =
    useSwapProviderSupportReceiveAddressAtom();
  const [quoteEventTotalCount] = useSwapQuoteEventTotalCountAtom();
  const [quoteEventCompleted] = useSwapQuoteEventCompletedAtom();
  const [swapQuoteApproveAllowanceUnLimit] =
    useSwapQuoteApproveAllowanceUnLimitAtom();
  const { isCreateAddressMarkerPending } = useSwapWarningCheck();
  const [alerts] = useSwapAlertsAtom();
  const [accountManualCreating] = useAccountManualCreatingAtom();
  const [selectedFromTokenBalance] =
    useSwapActiveSelectedFromTokenBalanceAtom();
  const [swapSelectedTokenBalanceMeta] = useSwapSelectedTokenBalanceMetaAtom();
  const isCrossChain = fromToken?.networkId !== toToken?.networkId;
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [swapUseLimitPrice] = useSwapLimitPriceUseRateAtom();
  const [swapTypeSwitchValue] = useSwapTypeSwitchAtom();
  const [{ swapApprovingLoading, swapApprovingTransaction }] =
    useInAppNotificationAtom();
  const isZeroProviderQuoteCompleted = useSwapZeroProviderQuoteCompleted();
  const rawFromAmount = fromToken
    ? getSwapRawInputAmount(fromTokenAmount.value, fromToken, 'down')
    : undefined;
  const rawToAmount = toToken
    ? getSwapRawInputAmount(toTokenAmount.value, toToken, 'up')
    : undefined;

  const swapApprovingMatchLoading = useMemo(() => {
    return (
      swapApprovingLoading &&
      (rawFromAmount === swapApprovingTransaction?.amount ||
        rawFromAmount === swapApprovingTransaction?.resetApproveValue) &&
      equalTokenNoCaseSensitive({
        token1: swapApprovingTransaction?.fromToken,
        token2: fromToken,
      }) &&
      equalTokenNoCaseSensitive({
        token1: swapApprovingTransaction?.toToken,
        token2: toToken,
      })
    );
  }, [
    swapApprovingLoading,
    rawFromAmount,
    swapApprovingTransaction?.amount,
    swapApprovingTransaction?.resetApproveValue,
    swapApprovingTransaction?.fromToken,
    swapApprovingTransaction?.toToken,
    fromToken,
    toToken,
  ]);

  const hasCurrentAccountNetworkUnsupportedError = alerts.states.some(
    (item) => {
      if (
        item.alertLevel !== ESwapAlertLevel.ERROR ||
        !item.isAccountNetworkUnsupported
      ) {
        return false;
      }
      const directionType =
        item.accountNetworkUnsupportedContext?.directionType ??
        ESwapDirectionType.FROM;
      const addressInfo =
        directionType === ESwapDirectionType.TO
          ? swapToAddressInfo
          : swapFromAddressInfo;
      const token =
        directionType === ESwapDirectionType.TO ? toToken : fromToken;
      return isCurrentSwapAccountNetworkUnsupportedAlert({
        alert: item,
        accountId: getSwapAccountNetworkWarningAccountId({
          accountInfo: addressInfo.accountInfo,
          activeAccount: addressInfo.activeAccount,
        }),
        walletId:
          addressInfo.accountInfo?.wallet?.id ??
          addressInfo.activeAccount?.wallet?.id,
        networkId: token?.networkId,
        directionType,
      });
    },
  );
  const hasError =
    hasCurrentAccountNetworkUnsupportedError ||
    alerts.states.some(
      (item) =>
        item.alertLevel === ESwapAlertLevel.ERROR &&
        !item.isAccountNetworkUnsupported,
    );
  const quoteInputAmountNoMatch = useMemo(() => {
    const inputAmount =
      quoteCurrentSelect?.kind === ESwapQuoteKind.BUY
        ? toTokenAmount.value
        : fromTokenAmount.value;
    const inputAmountMatched =
      swapTypeSwitchValue === ESwapTabSwitchType.STOCK
        ? isStockQuoteInputAmountMatched({
            quote: quoteCurrentSelect,
            fromAmount: rawFromAmount ?? '',
            toAmount: rawToAmount ?? '',
          })
        : isSwapQuoteInputAmountMatched({
            quote: quoteCurrentSelect,
            fromAmount: rawFromAmount ?? '',
            toAmount: rawToAmount ?? '',
          });
    return Boolean(quoteCurrentSelect && inputAmount && !inputAmountMatched);
  }, [
    fromTokenAmount.value,
    quoteCurrentSelect,
    rawFromAmount,
    rawToAmount,
    swapTypeSwitchValue,
    toTokenAmount.value,
  ]);
  // Pair identity must match the quote ingestion path, which accepts quotes
  // via equalTokenNoCaseSensitive (e.g. checksum vs lowercase EVM contract
  // addresses); a raw !== compare would flag those quotes as a stale pair.
  const quoteResultPairNoMatch = useMemo(
    () =>
      Boolean(
        quoteCurrentSelect &&
        !(
          equalTokenNoCaseSensitive({
            token1: quoteCurrentSelect.fromTokenInfo,
            token2: fromToken,
          }) &&
          equalTokenNoCaseSensitive({
            token1: quoteCurrentSelect.toTokenInfo,
            token2: toToken,
          })
        ),
      ),
    [fromToken, quoteCurrentSelect, toToken],
  );
  const quoteKind =
    swapTypeSwitchValue === ESwapTabSwitchType.LIMIT &&
    toTokenAmount.isInput &&
    toTokenAmount.value
      ? ESwapQuoteKind.BUY
      : ESwapQuoteKind.SELL;
  const isSwapOrBridgeQuote = isSwapOrBridgeQuoteType(swapTypeSwitchValue);
  const xmrFeeInsufficient = xmrPaymentStatus === 'insufficient';
  const minimumDisplayAmount =
    isSwapOrBridgeQuote &&
    fromToken &&
    rawFromAmount === '0' &&
    new BigNumber(fromTokenAmount.value).gt(0)
      ? getSwapMinimumDisplayAmount(fromToken)
      : undefined;
  const hasValidQuoteInput = useMemo(
    () =>
      isSwapQuoteInputAmountValid({
        quoteKind,
        fromTokenAmount,
        toTokenAmount,
        hasTokenPair: Boolean(fromToken && toToken),
        rawInputAmount: isSwapOrBridgeQuote ? (rawFromAmount ?? '') : undefined,
      }),
    [
      fromToken,
      fromTokenAmount,
      isSwapOrBridgeQuote,
      quoteKind,
      rawFromAmount,
      toToken,
      toTokenAmount,
    ],
  );
  const quoteResultNoMatch = useMemo(
    () =>
      Boolean(
        quoteResultPairNoMatch ||
        quoteInputAmountNoMatch ||
        (quoteCurrentSelect?.protocol !== EProtocolOfExchange.LIMIT &&
          quoteCurrentSelect?.kind === ESwapQuoteKind.SELL &&
          quoteCurrentSelect?.allowanceResult &&
          quoteCurrentSelect.allowanceResult.amount !== rawFromAmount),
      ),
    [
      rawFromAmount,
      quoteCurrentSelect,
      quoteInputAmountNoMatch,
      quoteResultPairNoMatch,
    ],
  );
  const quoteResultNoMatchDebounce = useDebounce(quoteResultNoMatch, 10);
  const isQuoteEventSettlingForAction =
    isSwapOrBridgeQuote &&
    !quoteEventCompleted &&
    (quoteLoading ||
      quoteEventFetching ||
      Boolean(quoteCurrentSelect) ||
      hasSwapQuoteEventTotalCount({
        quoteEventTotalCount,
        quoteEventCompleted,
      }));
  const isWaitingAutoSlippage = useMemo(
    () =>
      swapSlippagePercentageMode === ESwapSlippageSegmentKey.AUTO &&
      quoteEventTotalCount.count > 0 &&
      !quoteEventCompleted &&
      quoteCurrentSelect?.protocol === EProtocolOfExchange.SWAP &&
      !quoteCurrentSelect.unSupportSlippage &&
      isNil(quoteCurrentSelect.autoSuggestedSlippage),
    [
      quoteCurrentSelect?.autoSuggestedSlippage,
      quoteCurrentSelect?.protocol,
      quoteCurrentSelect?.unSupportSlippage,
      quoteEventCompleted,
      quoteEventTotalCount.count,
      swapSlippagePercentageMode,
    ],
  );
  const noConnectWallet = alerts.states.some((item) => item.noConnectWallet);
  const quoteRequestMatchesCurrentInput = useMemo(
    () =>
      isSwapQuoteRequestForCurrentInput({
        currentAccountId: swapFromAddressInfo.accountInfo?.account?.id,
        currentAddress: swapFromAddressInfo.address,
        currentReceivingAddress: swapToAddressInfo.address,
        currentSwapType: swapTypeSwitchValue,
        fromAmount: fromTokenAmount.value,
        fromToken,
        quoteKind,
        quoteRequest: quoteActionLock,
        toAmount: toTokenAmount.value,
        toToken,
      }),
    [
      fromToken,
      fromTokenAmount.value,
      quoteActionLock,
      quoteKind,
      swapFromAddressInfo.accountInfo?.account?.id,
      swapFromAddressInfo.address,
      swapTypeSwitchValue,
      swapToAddressInfo.address,
      toToken,
      toTokenAmount.value,
    ],
  );
  const isRefreshQuote = isSwapQuoteManualRefreshRequired({
    shouldRefreshQuote,
    quoteRequestMatchesCurrentInput,
  });
  const canRefreshQuoteFromAction = shouldOfferSwapQuoteRefresh({
    hasValidQuoteInput,
    isRefreshQuote,
    quoteResultNoMatch,
    quoteResultNoMatchDebounced: quoteResultNoMatchDebounce,
    quoteLoading,
    quoteEventFetching,
  });
  const isQuoteReadinessLoading = shouldShowSwapQuoteActionLoading({
    hasActionableQuote,
    isWaitingActionableQuote,
    isQuoteEventSettlingForAction,
    isWaitingAutoSlippage,
    manualRefreshRequired: isRefreshQuote,
  });
  const noProviderSupportsTrade = useMemo(
    () =>
      isSwapNoProviderSupportsTrade({
        zeroProviderQuoteCompleted: isZeroProviderQuoteCompleted,
        quote: quoteCurrentSelect,
        quoteResultPairNoMatch,
        quoteEventCompleted,
        quoteRequestMatchesCurrentInput,
      }),
    [
      isZeroProviderQuoteCompleted,
      quoteCurrentSelect,
      quoteEventCompleted,
      quoteRequestMatchesCurrentInput,
      quoteResultPairNoMatch,
    ],
  );
  const isQuoteRequestStarting = Boolean(
    quoteRequestMatchesCurrentInput &&
    quoteActionLock.actionLock &&
    !quoteEventTotalCount.eventId,
  );
  const hasXmrQuoteAddresses = hasRequiredXmrQuoteAddresses({
    swapType: swapTypeSwitchValue,
    fromNetworkId: fromToken?.networkId,
    toNetworkId: toToken?.networkId,
    fromAccountId: swapFromAddressInfo.accountInfo?.account?.id,
    fromAddress: swapFromAddressInfo.address,
    toAddress: swapToAddressInfo.address,
  });
  const isQuoteRequestLoading = Boolean(
    shouldShowSwapQuoteRequestLoading({
      swapType: swapTypeSwitchValue,
      hasCurrentActionableQuote: hasActionableQuote && !quoteResultNoMatch,
      hasValidInput: hasValidQuoteInput,
      isQuoteRequestStarting,
      quoteEventCompleted,
      quoteRequestMatchesInput: quoteRequestMatchesCurrentInput,
    }) ||
    (isSwapOrBridgeQuote &&
      hasValidQuoteInput &&
      quoteResultNoMatch &&
      !quoteResultNoMatchDebounce),
  );
  const isQuoteActionLoading = Boolean(
    hasXmrQuoteAddresses &&
    !noConnectWallet &&
    !xmrFeeInsufficient &&
    !hasError &&
    !noProviderSupportsTrade &&
    !minimumDisplayAmount &&
    (isQuoteReadinessLoading || isQuoteRequestLoading),
  );
  const shouldOfferQuoteRefreshAction =
    canRefreshQuoteFromAction &&
    hasXmrQuoteAddresses &&
    !xmrFeeInsufficient &&
    !isQuoteActionLoading &&
    !noProviderSupportsTrade;
  const createAddressAction = useMemo(
    () =>
      getSwapCreateAddressAction({
        alerts: alerts.states,
        manualCreating: accountManualCreating,
        from: {
          networkId: swapFromAddressInfo.networkId || fromToken?.networkId,
          hasAddress: Boolean(swapFromAddressInfo.address),
        },
        to: {
          networkId: swapToAddressInfo.networkId || toToken?.networkId,
          hasAddress: Boolean(swapToAddressInfo.address),
          usesCustomRecipient: swapToAddressInfo.usesCustomRecipient,
        },
      }),
    [
      accountManualCreating,
      alerts.states,
      fromToken?.networkId,
      swapFromAddressInfo.address,
      swapFromAddressInfo.networkId,
      swapToAddressInfo.address,
      swapToAddressInfo.networkId,
      swapToAddressInfo.usesCustomRecipient,
      toToken?.networkId,
    ],
  );
  const isCreatingAddress = isSwapCreateAddressActionLoading(
    createAddressAction,
    accountManualCreating,
  );
  const isMissingAddressUndecided =
    isCreateAddressMarkerPending ||
    isSwapReceiveAddressLookupPending({
      fromToken,
      toToken,
      to: {
        isAddressInfoReady: swapToAddressInfo.isAddressInfoReady,
        isLookupSettled: swapToAddressInfo.isRecipientValidationReady,
        address: swapToAddressInfo.address,
        walletId: swapToAddressInfo.accountInfo?.wallet?.id,
        usesCustomRecipient: swapToAddressInfo.usesCustomRecipient,
      },
    });
  const depositOfferKey = [
    fromToken?.networkId,
    fromToken?.contractAddress,
    swapFromAddressInfo.address,
  ].join('|');
  // Pay token and account whose top-up entry the button showed last.
  const shownDepositOfferKeyRef = useRef<string | undefined>(undefined);
  const actionInfo = useMemo(() => {
    const infoRes = {
      disable: !(!hasError && !!quoteCurrentSelect),
      noConnectWallet,
      label: intl.formatMessage({ id: ETranslations.global_review }),
      shouldEnterRecipient: false,
      shouldDepositToTrade: false,
      isBalanceInsufficient: false,
    };
    const hasNoConnectWalletAlert = alerts.states.some(
      (item) => item.noConnectWallet,
    );
    const isXmrFrom = isXmrSwapNetwork(fromToken?.networkId);
    const isScopedSource =
      swapFromAddressInfo.isImportedSourceAccountUnresolved !== undefined;
    const verifiedBalance = resolveVerifiedSwapBalance({
      balance: selectedFromTokenBalance,
      balanceMeta: swapSelectedTokenBalanceMeta.from,
      token: fromToken,
      accountAddress: swapFromAddressInfo.address,
      accountIdentity: buildSwapBalanceAccountIdentity(
        swapFromAddressInfo.activeAccount,
      ),
      isAddressInfoReady: swapFromAddressInfo.isAddressInfoReady,
      isSourceAccountUnresolved:
        swapFromAddressInfo.isImportedSourceAccountUnresolved,
    });
    if (
      !swapFromAddressInfo.address ||
      quoteInputAmountNoMatch ||
      !hasXmrQuoteAddresses ||
      (isScopedSource && !verifiedBalance)
    ) {
      infoRes.disable = true;
    }
    if (
      quoteCurrentSelect?.protocol === EProtocolOfExchange.LIMIT &&
      swapTypeSwitchValue !== ESwapTabSwitchType.LIMIT &&
      !isRefreshQuote
    ) {
      infoRes.disable = true;
    }
    if (
      quoteCurrentSelect?.protocol === EProtocolOfExchange.SWAP &&
      swapTypeSwitchValue !== ESwapTabSwitchType.SWAP &&
      swapTypeSwitchValue !== ESwapTabSwitchType.BRIDGE &&
      !isRefreshQuote
    ) {
      infoRes.disable = true;
    }
    if (
      quoteCurrentSelect?.protocol === EProtocolOfExchange.STOCK &&
      swapTypeSwitchValue !== ESwapTabSwitchType.STOCK &&
      !isRefreshQuote
    ) {
      infoRes.disable = true;
    }
    if (
      new BigNumber(toTokenAmount.value ?? 0).isZero() ||
      new BigNumber(toTokenAmount.value ?? 0).isNaN()
    ) {
      infoRes.disable = true;
    }
    if (isQuoteActionLoading || swapApprovingMatchLoading || buildTxFetching) {
      infoRes.disable = true;
    } else {
      if (noProviderSupportsTrade) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.swap_page_alert_no_provider_supports_trade,
        });
        infoRes.disable = true;
      }
      const stockTradeControl =
        !quoteInputAmountNoMatch &&
        quoteCurrentSelect?.protocol === EProtocolOfExchange.STOCK
          ? getStockQuoteTradeControl({
              quoteResult: quoteCurrentSelect,
              fromTokenAmount: rawFromAmount ?? '',
              fromTokenSymbol: fromToken?.symbol,
              balanceMultiplier: fromToken?.balanceMultiplier,
              intl,
            })
          : undefined;
      if (stockTradeControl) {
        infoRes.label = stockTradeControl.message;
        infoRes.disable = true;
      }
      if (
        quoteCurrentSelect?.protocol === EProtocolOfExchange.LIMIT &&
        !quoteCurrentSelect.isWrapped &&
        !quoteCurrentSelect.allowanceResult
      ) {
        if (
          !swapUseLimitPrice.rate ||
          new BigNumber(swapUseLimitPrice.rate ?? 0).isZero() ||
          new BigNumber(swapUseLimitPrice.rate ?? 0).isNaN()
        ) {
          infoRes.disable = true;
          infoRes.label = intl.formatMessage({
            id: ETranslations.limit_enter_price,
          });
        }
      }
      const balanceBN = new BigNumber(
        isXmrFrom || isScopedSource
          ? (verifiedBalance ?? '')
          : (selectedFromTokenBalance ?? 0),
      );
      const fromTokenAmountBN = new BigNumber(rawFromAmount ?? 'NaN');
      const xmrAmountLeavesNoFee =
        isXmrFrom && fromTokenAmountBN.gt(0) && balanceBN.eq(fromTokenAmountBN);
      const stockBalanceUnavailable =
        swapTypeSwitchValue === ESwapTabSwitchType.STOCK &&
        !hasValidStockBalanceForTrade(selectedFromTokenBalance);
      if (stockBalanceUnavailable) {
        infoRes.disable = true;
      } else if (
        fromToken &&
        swapFromAddressInfo.address &&
        (balanceBN.lt(fromTokenAmountBN) ||
          xmrAmountLeavesNoFee ||
          xmrFeeInsufficient)
      ) {
        infoRes.label = networkUtils.isBTCNetwork(fromToken.networkId)
          ? intl.formatMessage({
              id: ETranslations.send_toast_btc_fork_insufficient_fund,
            })
          : intl.formatMessage(
              {
                id: ETranslations.swap_page_toast_insufficient_balance_title,
              },
              { token: fromToken.symbol },
            );
        infoRes.disable = true;
      }

      if (!fromToken || !toToken) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.swap_page_button_select_token,
        });
        infoRes.disable = true;
      }
      if (fromTokenAmountBN.isNaN() || fromTokenAmountBN.isZero()) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.swap_page_button_enter_amount,
        });
        infoRes.disable = true;
      }
      if (minimumDisplayAmount) {
        infoRes.label = intl.formatMessage(
          { id: ETranslations.swap_page_alert_minimum_amount },
          { number: minimumDisplayAmount, symbol: fromToken?.symbol ?? '' },
        );
        infoRes.disable = true;
      }

      // Keep the disabled "no provider supports trade" state instead of
      // flipping to an actionable "Refresh quotes" button when no provider
      // supports the current pair. stepState.isRefreshQuote excludes this
      // state too, which keeps the rate-line refresh (auto interval + manual
      // tap) alive as the recovery path. (OK-57545)
      if (shouldOfferQuoteRefreshAction) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.swap_page_button_refresh_quotes,
        });
        infoRes.disable = false;
      }
      if (hasNoConnectWalletAlert) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.global_connect_wallet,
        });
        infoRes.disable = false;
      }
      const recipientActionState = getSwapRecipientActionState({
        isActionDisabled: infoRes.disable,
        isRefreshAction: shouldOfferQuoteRefreshAction,
        noConnectWallet: infoRes.noConnectWallet,
        hasQuoteToAmount: Boolean(quoteCurrentSelect?.toAmount),
        recipientAddress: swapToAddressInfo.address,
        isAddressInfoReady: swapToAddressInfo.isAddressInfoReady,
        providerSupportReceiveAddress: swapProviderSupportReceiveAddress,
      });
      infoRes.disable = recipientActionState.shouldDisableAction;
      if (recipientActionState.shouldEnterRecipient) {
        infoRes.label = intl.formatMessage({
          id: ETranslations.swap_page_button_enter_a_recipient,
        });
        infoRes.shouldEnterRecipient = true;
      }
      if (
        isXmrFrom &&
        swapFromAddressInfo.address &&
        quoteCurrentSelect?.toAmount &&
        fromTokenAmountBN.gt(0) &&
        !balanceBN.isFinite() &&
        !infoRes.shouldEnterRecipient &&
        !shouldOfferQuoteRefreshAction
      ) {
        infoRes.disable = true;
        infoRes.label = intl.formatMessage({
          id: ETranslations.privacy_balance_unavailable__msg,
        });
      }
    }
    // Decided last so it outranks every disabled reason above, including the
    // "Enter amount" prompt, the quote-loading gate and the recipient prompt:
    // with a loaded zero balance nothing else on this button can help, and the
    // deposit entry needs no quote (OK-63470). A balance below the typed
    // amount gets the same entry instead of the disabled "insufficient
    // balance" label (OK-65255); selling a stock token keeps that label.
    // Missing tokens or address, a disconnected wallet, unsupported pairs and
    // current unsupported-account errors still win. Ordinary quote errors do
    // not block the deposit entry.
    const canDecideBalanceVerdict =
      !hasCurrentAccountNetworkUnsupportedError &&
      !swapFromAddressInfo.isImportedSourceAccountUnresolved;
    // While a missing address may still turn up, a new top-up entry waits:
    // it would show for a moment and then give way to "Enable trading"
    // below. One already on the button stays until that is known.
    const canOfferDeposit =
      canDecideBalanceVerdict &&
      !shouldHoldSwapDepositOffer({
        isMissingAddressUndecided,
        offerKey: depositOfferKey,
        shownOfferKey: shownDepositOfferKeyRef.current,
      });
    const balanceVerdictParams = {
      // The stock balance comes from its own store with its own owner
      // checks. The Swap store figure counts only when it is verified and
      // belongs to the selected token and account: after a token switch it
      // still holds the previous token's balance until the debounced reload.
      balance:
        swapTypeSwitchValue === ESwapTabSwitchType.STOCK
          ? selectedFromTokenBalance
          : verifiedBalance,
      amount: rawFromAmount,
      isStockSell: Boolean(fromToken?.isStock),
      hasFromToken: !!fromToken,
      hasToToken: !!toToken,
      // A pending cross-network lookup keeps the label steady; the press
      // handler resolves the account on demand in that window
      // (useSwapDepositEntryPress), so the button is never inert.
      hasFromAddress: hasSwapFromAddressForVerdict({
        address: swapFromAddressInfo.address,
        isAddressInfoReady: swapFromAddressInfo.isAddressInfoReady,
      }),
      noConnectWallet: noConnectWallet || hasNoConnectWalletAlert,
      noProviderSupportsTrade,
      isStockBalanceUnavailable:
        swapTypeSwitchValue === ESwapTabSwitchType.STOCK &&
        !hasValidStockBalanceForTrade(selectedFromTokenBalance),
    };
    if (canOfferDeposit && shouldOfferSwapDepositAction(balanceVerdictParams)) {
      infoRes.label = intl.formatMessage(
        { id: ETranslations.swap_top_up_token__action },
        { token: fromToken?.symbol ?? '' },
      );
      infoRes.disable = false;
      infoRes.shouldEnterRecipient = false;
      infoRes.shouldDepositToTrade = true;
    } else if (
      canDecideBalanceVerdict &&
      shouldReportSwapStockSellShortfall(balanceVerdictParams)
    ) {
      // The quote-loading gate above skips the insufficient-balance label, so
      // set it here: the shortfall does not depend on a quote.
      infoRes.label = intl.formatMessage(
        { id: ETranslations.swap_page_toast_insufficient_balance_title },
        { token: fromToken?.symbol ?? '' },
      );
      infoRes.disable = true;
      infoRes.shouldEnterRecipient = false;
      infoRes.isBalanceInsufficient = true;
    }
    // A missing address outranks everything above, the top-up entry included:
    // no quote, balance or recipient step can work until it exists, and
    // creating it needs none of them (OK-69130).
    if (createAddressAction) {
      const token =
        createAddressAction.directionType === ESwapDirectionType.TO
          ? toToken
          : fromToken;
      // The address is missing on a network, not for one token: name the
      // network, so "USDT on Sui" does not read as if USDT itself were off.
      infoRes.label = intl.formatMessage(
        { id: ETranslations.swap_enable_network_trading__action },
        { network: createAddressAction.networkName || token?.symbol || '' },
      );
      infoRes.disable = false;
      infoRes.shouldEnterRecipient = false;
      infoRes.shouldDepositToTrade = false;
      infoRes.isBalanceInsufficient = false;
    }
    return infoRes;
  }, [
    createAddressAction,
    isMissingAddressUndecided,
    depositOfferKey,
    hasError,
    minimumDisplayAmount,
    hasCurrentAccountNetworkUnsupportedError,
    quoteCurrentSelect,
    alerts.states,
    noConnectWallet,
    hasXmrQuoteAddresses,
    intl,
    swapFromAddressInfo.address,
    swapFromAddressInfo.isAddressInfoReady,
    swapFromAddressInfo.isImportedSourceAccountUnresolved,
    swapToAddressInfo.address,
    swapToAddressInfo.isAddressInfoReady,
    swapProviderSupportReceiveAddress,
    rawFromAmount,
    quoteInputAmountNoMatch,
    swapTypeSwitchValue,
    isRefreshQuote,
    toTokenAmount.value,
    isQuoteActionLoading,
    shouldOfferQuoteRefreshAction,
    swapApprovingMatchLoading,
    buildTxFetching,
    selectedFromTokenBalance,
    swapSelectedTokenBalanceMeta.from,
    swapFromAddressInfo.activeAccount,
    fromToken,
    toToken,
    swapUseLimitPrice.rate,
    noProviderSupportsTrade,
    xmrFeeInsufficient,
  ]);
  useEffect(() => {
    shownDepositOfferKeyRef.current = actionInfo.shouldDepositToTrade
      ? depositOfferKey
      : undefined;
  }, [actionInfo.shouldDepositToTrade, depositOfferKey]);
  const stepState: ISwapState = {
    label: actionInfo.label,
    isLoading: buildTxFetching,
    isQuoteActionLoading,
    approving: swapApprovingMatchLoading,
    noConnectWallet: actionInfo.noConnectWallet,
    // The deposit entry is decided after the quote-loading gate and must stay
    // tappable while quotes load.
    disabled:
      actionInfo.shouldDepositToTrade || createAddressAction
        ? false
        : actionInfo.disable ||
          isQuoteActionLoading ||
          swapApprovingMatchLoading ||
          (xmrPaymentStatus === 'checking' &&
            !actionInfo.shouldEnterRecipient &&
            !shouldOfferQuoteRefreshAction),
    approveUnLimit: swapQuoteApproveAllowanceUnLimit,
    isApprove: !!quoteCurrentSelect?.allowanceResult,
    isCrossChain,
    shoutResetApprove:
      !!quoteCurrentSelect?.allowanceResult?.shouldResetApprove,
    isWrapped: !!quoteCurrentSelect?.isWrapped,
    // Excluded for noProviderSupportsTrade so SwapRefreshButton keeps its
    // auto interval and manual tap alive while the action button stays
    // disabled with "no provider supports trade". (OK-57545)
    // Same when the balance verdict owns the action button (top-up entry or
    // the stock-sell shortfall label): the button no longer refreshes, so the
    // rate-line refresh must stay tappable.
    isRefreshQuote:
      shouldOfferQuoteRefreshAction &&
      !actionInfo.shouldDepositToTrade &&
      !actionInfo.isBalanceInsufficient &&
      !createAddressAction,
    isWaitingAutoSlippage,
    shouldEnterRecipient: actionInfo.shouldEnterRecipient,
    shouldDepositToTrade: actionInfo.shouldDepositToTrade,
    isBalanceInsufficient: actionInfo.isBalanceInsufficient,
    createAddressAction,
    isCreatingAddress,
  };
  return stepState;
}

export function useSwapSlippagePercentageModeInfo() {
  const [{ swapSlippagePercentageCustomValue, swapSlippagePercentageMode }] =
    useSettingsAtom();
  const [swapSlippageOverride] = useSwapSlippageOverrideAtom();
  const [swapCurrentQuote] = useSwapQuoteCurrentSelectAtom();
  const quoteResult = swapCurrentQuote;
  const res = useMemo(() => {
    let autoValue = swapSlippageAutoValue;
    let value = swapSlippageAutoValue;
    if (!isNil(quoteResult?.autoSuggestedSlippage)) {
      autoValue = quoteResult.autoSuggestedSlippage;
    }
    // Session-scoped override (e.g. Market preset) takes precedence over the
    // global persisted swap slippage so a user jumping in from Market with a
    // configured P1/P2/P3 slippage gets quote/build aligned to that value.
    const effectiveMode =
      swapSlippageOverride?.key ?? swapSlippagePercentageMode;
    const effectiveCustomValue =
      swapSlippageOverride?.key === ESwapSlippageSegmentKey.CUSTOM
        ? (swapSlippageOverride.value ?? swapSlippagePercentageCustomValue)
        : swapSlippagePercentageCustomValue;

    if (effectiveMode === ESwapSlippageSegmentKey.AUTO) {
      value = autoValue;
    } else {
      value = effectiveCustomValue;
    }
    return {
      slippageItem: {
        key: effectiveMode,
        value,
      },
      autoValue,
    };
  }, [
    quoteResult?.autoSuggestedSlippage,
    swapSlippageOverride,
    swapSlippagePercentageCustomValue,
    swapSlippagePercentageMode,
  ]);
  return res;
}
