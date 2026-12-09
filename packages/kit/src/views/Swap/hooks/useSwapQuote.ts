import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useIsOverlayPage } from '@onekeyhq/components';
import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EJotaiContextStoreNames,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import type { ISwapQuoteProvideResult } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapQuote';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { getVisibleSwapTabSwitchType } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { isXmrSwapNetwork } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS,
  SWAP_QUOTE_INPUT_DEBOUNCE_MS,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapApproveTransaction,
  ISwapQuoteEventPayload,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useDebounce } from '../../../hooks/useDebounce';
import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import {
  type ISwapTokenAmountState,
  useSwapActions,
  useSwapApproveAllowanceSelectOpenAtom,
  useSwapFromTokenAmountAtom,
  useSwapLimitPriceUseRateAtom,
  useSwapManualSelectQuoteProvidersAtom,
  useSwapProInputAmountAtom,
  useSwapProTradeTypeAtom,
  useSwapQuoteActionLockAtom,
  useSwapQuoteCurrentEventProviderKeysAtom,
  useSwapQuoteCurrentEventReceivedCountAtom,
  useSwapQuoteEventCompletedAtom,
  useSwapQuoteEventTotalCountAtom,
  useSwapQuoteFetchingAtom,
  useSwapQuoteListAtom,
  useSwapRecipientAddressSetting,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectTokenNetworkAtom,
  useSwapSelectedTokenMultiplierStatusAtom,
  useSwapShouldRefreshQuoteAtom,
  useSwapSlippageDialogOpeningAtom,
  useSwapStockExecutionTokenSyncIdAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import {
  buildSwapManualProviderSelectionIntent,
  isSameSwapQuoteAmountValue,
  isSwapQuoteActionable,
  isSwapQuoteInputAmountMatched,
  isSwapQuoteRequestForCurrentInput,
  selectSwapCurrentEventQuotes,
  selectSwapCurrentQuote,
} from '../../../states/jotai/contexts/swap/quoteProgress';
import {
  getScaledSwapLimitPrice,
  getSwapDisplayAmount,
  getSwapDisplayDecimals,
  getSwapLimitPriceKey,
  getSwapRawInputAmount,
  isSwapMaxAmountCurrent,
} from '../utils/swapAmountUtils';
import { shouldPreserveSwapUserInputAmountOnAccountSwitch } from '../utils/swapColdStartTokenCacheUtils';
import { isSwapProviderSelectRouteActive } from '../utils/swapProviderSelectRoute';
import {
  getStockTradeAnalyticsPayload,
  getSwapAnalyticsCategory,
} from '../utils/swapStockAnalytics';
import { isStockQuoteInputAmountMatched } from '../utils/swapStockTradeControl';
import { truncateDecimalPlaces } from '../utils/utils';

import { useSwapAddressInfo } from './useSwapAccount';
import { useSwapProInputToken, useSwapProToToken } from './useSwapPro';
import { useSwapSlippagePercentageModeInfo } from './useSwapState';

export function isSwapQuoteTabEffectivelyVisible({
  isFocus,
  isHiddenModel,
}: {
  isFocus: boolean;
  isHiddenModel: boolean;
}) {
  return isFocus && !isHiddenModel;
}

/**
 * React hook that manages fetching, updating, and synchronizing swap quotes for a decentralized exchange interface.
 *
 * This hook coordinates state and side effects related to swap quote retrieval, token and amount changes, slippage settings, and user interactions. It integrates with Jotai atoms, event bus listeners, and debounced input handling to ensure accurate and efficient quote updates. The hook also manages cleanup and event subscriptions based on tab focus and modal state.
 */
export function useSwapQuote({
  isEmbeddedSwap = false,
  storeName = EJotaiContextStoreNames.swap,
}: {
  // A form embedded in another page (Market's, the desktop home's trade
  // column) quotes while that page is in view, not while the Trade tab is.
  isEmbeddedSwap?: boolean;
  storeName?: EJotaiContextStoreNames;
} = {}) {
  const {
    quoteAction,
    resumeQuoteAction,
    replayDeferredQuote,
    cleanQuoteInterval,
    quoteEventHandler,
    advanceSwapTabPrefillEditRevision,
    restoreApprovedSwapDraft,
    closeQuoteEvent,
    swapTypeSwitchAction,
  } = useSwapActions().current;
  const [swapQuoteActionLock, setSwapQuoteActionLock] =
    useSwapQuoteActionLockAtom();
  const swapAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);
  const [swapTabSwitchType] = useSwapTypeSwitchAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const [swapProInputAmount] = useSwapProInputAmountAtom();
  const [swapStockExecutionTokenSyncId] =
    useSwapStockExecutionTokenSyncIdAtom();
  const [swapFromToken] = useSwapSelectFromTokenAtom();
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const [swapToToken] = useSwapSelectToTokenAtom();
  const [currentSelectNetwork] = useSwapSelectTokenNetworkAtom();
  const shouldPauseQuote = Boolean(
    currentSelectNetwork?.networkId ||
    swapAddressInfo.isImportedSourceAccountUnresolved,
  );
  const [multiplierStatus] = useSwapSelectedTokenMultiplierStatusAtom();
  const swapProInputToken = useSwapProInputToken();
  const swapProToToken = useSwapProToToken();
  const focusSwapPro = useMemo(() => {
    return (
      platformEnv.isNative && swapTabSwitchType === ESwapTabSwitchType.LIMIT
    );
  }, [swapTabSwitchType]);
  const isProMarket =
    Boolean(focusSwapPro) && swapProTradeType === ESwapProTradeType.MARKET;
  const proMarketInputRef = useRef({ enabled: false, amount: '' });
  proMarketInputRef.current = {
    enabled: isProMarket,
    amount: swapProInputAmount,
  };
  const fromToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProInputToken;
    }
    return swapFromToken;
  }, [focusSwapPro, swapProInputToken, swapFromToken]);
  const toToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProToToken;
    }
    return swapToToken;
  }, [focusSwapPro, swapProToToken, swapToToken]);
  const [swapSlippageDialogOpening] = useSwapSlippageDialogOpeningAtom();
  const [swapApproveAllowanceSelectOpen] =
    useSwapApproveAllowanceSelectOpenAtom();
  const [fromTokenAmount, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [limitPriceUseRate] = useSwapLimitPriceUseRateAtom();
  const scaledLimitPriceKey =
    swapTabSwitchType === ESwapTabSwitchType.LIMIT && !isProMarket
      ? getSwapLimitPriceKey(
          getScaledSwapLimitPrice(limitPriceUseRate, fromToken, toToken),
        )
      : undefined;
  const [swapQuoteResultList, setSwapQuoteResultList] = useSwapQuoteListAtom();
  const [swapManualSelectQuoteProviders, setSwapManualSelectQuoteProviders] =
    useSwapManualSelectQuoteProvidersAtom();
  const [
    swapQuoteCurrentEventProviderKeys,
    setSwapQuoteCurrentEventProviderKeys,
  ] = useSwapQuoteCurrentEventProviderKeysAtom();
  const [, setSwapQuoteCurrentEventReceivedCount] =
    useSwapQuoteCurrentEventReceivedCountAtom();
  const [swapQuoteEventCompleted, setSwapQuoteEventCompleted] =
    useSwapQuoteEventCompletedAtom();
  const [swapQuoteEventTotalCount, setSwapQuoteEventTotalCount] =
    useSwapQuoteEventTotalCountAtom();
  const [swapQuoteFetching, setSwapQuoteFetching] = useSwapQuoteFetchingAtom();
  const [swapShouldRefresh] = useSwapShouldRefreshQuoteAtom();
  const [settingsAtom] = useSettingsAtom();
  const [swapEnableRecipientAddress] = useSwapRecipientAddressSetting();
  const swapEnableRecipientAddressRef = useRef(swapEnableRecipientAddress);
  swapEnableRecipientAddressRef.current = swapEnableRecipientAddress;
  const [settingsPersistAtom] = useSettingsPersistAtom();

  const settingsAtomRef = useRef(settingsAtom);
  if (settingsAtomRef.current !== settingsAtom) {
    settingsAtomRef.current = settingsAtom;
  }
  const settingsPersistAtomRef = useRef(settingsPersistAtom);
  if (settingsPersistAtomRef.current !== settingsPersistAtom) {
    settingsPersistAtomRef.current = settingsPersistAtom;
  }
  const swapTabSwitchTypeRef = useRef(swapTabSwitchType);
  const swapShouldRefreshRef = useRef(swapShouldRefresh);
  const swapQuoteActionLockRef = useRef(swapQuoteActionLock);
  const swapQuoteFetchingRef = useRef(swapQuoteFetching);
  const swapToAddressInfoRef = useRef(swapToAddressInfo);
  const fromTokenAmountRef = useRef<ISwapTokenAmountState>(fromTokenAmount);
  const toTokenAmountRef = useRef(toTokenAmount);

  const swapSlippageRef = useRef(slippageItem);
  const slippageKeyLastRef = useRef(slippageItem.key);
  const slippageCustomValueLastRef = useRef<number | undefined>(
    slippageItem.key === ESwapSlippageSegmentKey.CUSTOM
      ? slippageItem.value
      : undefined,
  );
  const fromTokenRef = useRef<ISwapToken | undefined>(fromToken);
  const toTokenRef = useRef<ISwapToken | undefined>(toToken);
  const pendingQuoteResumeRef = useRef<
    | {
        reason: 'lock' | 'route';
        quoteRequestId?: string;
        wasPaused: boolean;
      }
    | undefined
  >(undefined);
  if (fromTokenAmountRef.current !== fromTokenAmount) {
    fromTokenAmountRef.current = fromTokenAmount;
  }
  if (toTokenAmountRef.current !== toTokenAmount) {
    toTokenAmountRef.current = toTokenAmount;
  }
  if (swapToAddressInfoRef.current !== swapToAddressInfo) {
    swapToAddressInfoRef.current = swapToAddressInfo;
  }
  if (swapTabSwitchTypeRef.current !== swapTabSwitchType) {
    swapTabSwitchTypeRef.current = swapTabSwitchType;
  }
  if (swapQuoteFetchingRef.current !== swapQuoteFetching) {
    swapQuoteFetchingRef.current = swapQuoteFetching;
  }
  const swapQuoteResultListRef = useRef(swapQuoteResultList);
  if (
    swapQuoteResultListRef.current?.length !== swapQuoteResultList?.length ||
    swapQuoteResultListRef.current?.some(
      (item, index) => item.quoteId !== swapQuoteResultList?.[index]?.quoteId,
    )
  ) {
    swapQuoteResultListRef.current = [...swapQuoteResultList];
  }
  const swapQuoteEventTotalCountRef = useRef(swapQuoteEventTotalCount);
  if (swapQuoteEventTotalCountRef.current !== swapQuoteEventTotalCount) {
    swapQuoteEventTotalCountRef.current = swapQuoteEventTotalCount;
  }
  const swapManualSelectQuoteProvidersRef = useRef(
    swapManualSelectQuoteProviders,
  );
  swapManualSelectQuoteProvidersRef.current = swapManualSelectQuoteProviders;
  const swapQuoteCurrentEventProviderKeysRef = useRef(
    swapQuoteCurrentEventProviderKeys,
  );
  swapQuoteCurrentEventProviderKeysRef.current =
    swapQuoteCurrentEventProviderKeys;
  const swapQuoteEventCompletedRef = useRef(swapQuoteEventCompleted);
  swapQuoteEventCompletedRef.current = swapQuoteEventCompleted;
  if (swapQuoteActionLockRef.current !== swapQuoteActionLock) {
    swapQuoteActionLockRef.current = swapQuoteActionLock;
  }
  if (swapShouldRefreshRef.current !== swapShouldRefresh) {
    swapShouldRefreshRef.current = swapShouldRefresh;
  }
  if (swapSlippageRef.current !== slippageItem) {
    swapSlippageRef.current = slippageItem;
  }
  if (fromTokenRef.current !== fromToken) {
    fromTokenRef.current = fromToken;
  }
  if (toTokenRef.current !== toToken) {
    toTokenRef.current = toToken;
  }
  const isRouteFocused = useIsFocused({ disableLockScreenCheck: true });
  const [appIsLocked] = useAppIsLockedAtom();
  const isFocused = isRouteFocused && !appIsLocked;
  const isModalPage = useIsOverlayPage();
  const shouldUseRouteQuoteLifecycle = isModalPage || isEmbeddedSwap;
  const isTabVisibleRef = useRef(isRouteFocused);
  const isProviderSelectRouteActive = useCallback(
    () => isSwapProviderSelectRouteActive(storeName),
    [storeName],
  );
  const isQuoteVisibleRef = useRef(false);
  const isRouteMountedRef = useRef(false);
  isQuoteVisibleRef.current =
    !appIsLocked &&
    ((isFocused && (shouldUseRouteQuoteLifecycle || isTabVisibleRef.current)) ||
      isProviderSelectRouteActive());

  // Automatic quote effects are paused while this route is hidden. Remember
  // quote identity changes so the visible Swap surface refreshes once on return.
  useEffect(() => {
    if (
      !isQuoteVisibleRef.current &&
      (shouldPreserveSwapUserInputAmountOnAccountSwitch({
        fromTokenAmount,
        toTokenAmount,
      }) ||
        (proMarketInputRef.current.enabled &&
          Number(proMarketInputRef.current.amount) > 0))
    ) {
      pendingQuoteResumeRef.current ??= {
        reason: appIsLocked ? 'lock' : 'route',
        wasPaused: false,
        quoteRequestId: swapQuoteActionLockRef.current.quoteRequestId,
      };
    }
  }, [
    appIsLocked,
    swapProInputAmount,
    fromToken?.contractAddress,
    fromToken?.networkId,
    fromTokenAmount,
    slippageItem.key,
    slippageItem.value,
    swapAddressInfo.accountInfo?.account?.id,
    swapAddressInfo.accountInfo?.deriveType,
    swapAddressInfo.address,
    swapAddressInfo.networkId,
    swapStockExecutionTokenSyncId,
    swapTabSwitchType,
    swapToAddressInfo.address,
    swapToAddressInfo.networkId,
    toToken?.contractAddress,
    toToken?.networkId,
    toTokenAmount,
  ]);

  const activeAccountRef = useRef<
    ReturnType<typeof useSwapAddressInfo> | undefined
  >(undefined);
  if (activeAccountRef.current !== swapAddressInfo) {
    activeAccountRef.current = swapAddressInfo;
  }
  const shouldUseLeadingAmountDebounce =
    swapTabSwitchType !== ESwapTabSwitchType.STOCK;
  // Limit orders re-quote on every price/amount edit and the action button
  // stays locked until the new quote lands, so use the shorter Pro debounce
  // there; swap/bridge keep the longer one to throttle the heavier
  // multi-provider quote stream.
  const amountDebounceMs =
    swapTabSwitchType === ESwapTabSwitchType.LIMIT
      ? SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS
      : SWAP_QUOTE_INPUT_DEBOUNCE_MS;
  const fromAmountDebounce = useDebounce(fromTokenAmount, amountDebounceMs, {
    leading: shouldUseLeadingAmountDebounce,
  });

  const toAmountDebounce = useDebounce(toTokenAmount, amountDebounceMs, {
    leading: shouldUseLeadingAmountDebounce,
  });

  const isStockFromAmountDebouncing =
    swapTabSwitchType === ESwapTabSwitchType.STOCK &&
    fromTokenAmount.isInput &&
    Boolean(fromTokenAmount.value) &&
    fromTokenAmount.value !== fromAmountDebounce.value;

  useEffect(() => {
    if (
      !isFocused ||
      !isQuoteVisibleRef.current ||
      swapTabSwitchType !== ESwapTabSwitchType.STOCK
    ) {
      return;
    }
    if (isStockFromAmountDebouncing && !swapQuoteFetching) {
      setSwapQuoteFetching(true);
    }
    if (!fromTokenAmount.value && swapQuoteFetching) {
      setSwapQuoteFetching(false);
    }
  }, [
    fromTokenAmount.value,
    isFocused,
    isStockFromAmountDebouncing,
    setSwapQuoteFetching,
    swapQuoteFetching,
    swapTabSwitchType,
  ]);

  const toAmountDebounceRef = useRef(toAmountDebounce);
  if (toAmountDebounceRef.current !== toAmountDebounce) {
    toAmountDebounceRef.current = toAmountDebounce;
  }
  const alignmentDecimal = useCallback(() => {
    if (
      fromAmountDebounce.maxAmountSnapshot?.displayAmount ===
      fromAmountDebounce.value
    )
      return;
    const checkedDecimal = truncateDecimalPlaces(
      fromAmountDebounce.value,
      getSwapDisplayDecimals(fromToken?.decimals, fromToken?.balanceMultiplier),
    );
    if (checkedDecimal && checkedDecimal !== fromAmountDebounce.value) {
      setFromTokenAmount((current) =>
        current === fromAmountDebounce
          ? { ...current, value: checkedDecimal }
          : current,
      );
    }
  }, [
    fromToken?.decimals,
    fromToken?.balanceMultiplier,
    fromAmountDebounce,
    setFromTokenAmount,
  ]);

  const alignmentToDecimal = useCallback(() => {
    const checkedDecimal = truncateDecimalPlaces(
      toAmountDebounce.value,
      getSwapDisplayDecimals(toToken?.decimals, toToken?.balanceMultiplier),
    );
    if (checkedDecimal && checkedDecimal !== toAmountDebounce.value) {
      setToTokenAmount((current) =>
        current === toAmountDebounce
          ? { ...current, value: checkedDecimal }
          : current,
      );
    }
  }, [
    toToken?.decimals,
    toToken?.balanceMultiplier,
    toAmountDebounce,
    setToTokenAmount,
  ]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) return;
    if (shouldPauseQuote) return;
    if (!fromTokenAmount.value && fromTokenAmount.isInput) {
      void quoteAction(
        swapSlippageRef.current,
        activeAccountRef.current?.address,
        activeAccountRef.current?.accountInfo?.account?.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
        undefined,
        swapToAddressInfoRef.current.address,
      );
    }
  }, [fromTokenAmount, quoteAction, shouldPauseQuote]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) return;
    if (shouldPauseQuote) return;
    if (
      !toTokenAmount.value &&
      toTokenAmount.isInput &&
      swapTabSwitchTypeRef.current === ESwapTabSwitchType.LIMIT
    ) {
      void quoteAction(
        swapSlippageRef.current,
        activeAccountRef.current?.address,
        activeAccountRef.current?.accountInfo?.account?.id,
        undefined,
        undefined,
        ESwapQuoteKind.BUY,
        undefined,
        swapToAddressInfoRef.current.address,
      );
    }
  }, [toTokenAmount, quoteAction, shouldPauseQuote]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) {
      return;
    }
    if (shouldPauseQuote) {
      return;
    }
    if (swapSlippageDialogOpening.status || swapApproveAllowanceSelectOpen) {
      // cleanQuoteInterval();
    } else if (
      !swapSlippageDialogOpening.status &&
      swapSlippageDialogOpening.flag === 'save'
    ) {
      void quoteAction(
        swapSlippageRef.current,
        activeAccountRef.current?.address,
        activeAccountRef.current?.accountInfo?.account?.id,
        undefined,
        undefined,
        ESwapQuoteKind.SELL,
        undefined,
        swapToAddressInfoRef.current.address,
      );
    }
  }, [
    quoteAction,
    cleanQuoteInterval,
    swapApproveAllowanceSelectOpen,
    swapSlippageDialogOpening,
    shouldPauseQuote,
  ]);

  // Re-quote when slippage is changed via the settings dialog (not via the main
  // slippage dialog which is handled by the flag === 'save' mechanism above).
  // Only re-quote on mode changes (AUTO <-> CUSTOM) or custom value changes.
  // Auto-suggested value changes in AUTO mode must NOT trigger re-quote (infinite loop).
  useEffect(() => {
    const prevKey = slippageKeyLastRef.current;
    const prevCustomValue = slippageCustomValueLastRef.current;

    // Always update refs so comparisons stay correct on next run
    slippageKeyLastRef.current = slippageItem.key;
    slippageCustomValueLastRef.current =
      slippageItem.key === ESwapSlippageSegmentKey.CUSTOM
        ? slippageItem.value
        : undefined;

    // Defer to the slippage dialog's close handler to avoid double re-quotes
    if (swapSlippageDialogOpening.status) {
      return;
    }

    if (!isQuoteVisibleRef.current) {
      return;
    }

    const keyChanged = prevKey !== slippageItem.key;
    const customValueChanged =
      slippageItem.key === ESwapSlippageSegmentKey.CUSTOM &&
      prevCustomValue !== slippageItem.value;

    if (!keyChanged && !customValueChanged) {
      return;
    }
    if (shouldPauseQuote) {
      return;
    }

    void quoteAction(
      slippageItem,
      activeAccountRef.current?.address,
      activeAccountRef.current?.accountInfo?.account?.id,
      undefined,
      undefined,
      ESwapQuoteKind.SELL,
      undefined,
      swapToAddressInfoRef.current.address,
    );
  }, [
    slippageItem,
    swapSlippageDialogOpening.status,
    quoteAction,
    shouldPauseQuote,
  ]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) {
      return;
    }
    if (shouldPauseQuote) {
      return;
    }
    if (
      swapTabSwitchTypeRef.current === ESwapTabSwitchType.STOCK &&
      pendingQuoteResumeRef.current
    ) {
      return;
    }
    if (isProMarket) return;
    if (
      fromToken?.networkId !== activeAccountRef.current?.networkId ||
      equalTokenNoCaseSensitive({
        token1: {
          networkId: fromToken?.networkId,
          contractAddress: fromToken?.contractAddress,
        },
        token2: {
          networkId: toToken?.networkId,
          contractAddress: toToken?.contractAddress,
        },
      })
    ) {
      return;
    }
    // fromToken & address change will trigger effect twice. so this use skip
    if (
      swapTabSwitchTypeRef.current === swapQuoteActionLockRef.current?.type &&
      swapQuoteActionLockRef.current?.actionLock &&
      swapQuoteActionLockRef.current?.scaledLimitPriceKey ===
        scaledLimitPriceKey &&
      swapQuoteActionLockRef.current?.fromTokenAmount ===
        fromAmountDebounce.value &&
      swapQuoteActionLockRef.current?.maxAmountSnapshot ===
        fromAmountDebounce.maxAmountSnapshot &&
      tokenRebaseUtils.equalBalanceMultipliers(
        swapQuoteActionLockRef.current?.fromToken?.balanceMultiplier,
        fromToken?.balanceMultiplier,
      ) &&
      tokenRebaseUtils.equalBalanceMultipliers(
        swapQuoteActionLockRef.current?.toToken?.balanceMultiplier,
        toToken?.balanceMultiplier,
      ) &&
      equalTokenNoCaseSensitive({
        token1: swapQuoteActionLockRef.current?.fromToken,
        token2: {
          networkId: fromToken?.networkId,
          contractAddress: fromToken?.contractAddress,
        },
      }) &&
      equalTokenNoCaseSensitive({
        token1: swapQuoteActionLockRef.current?.toToken,
        token2: {
          networkId: toToken?.networkId,
          contractAddress: toToken?.contractAddress,
        },
      }) &&
      swapQuoteActionLockRef.current.accountId ===
        activeAccountRef.current?.accountInfo?.account?.id &&
      swapQuoteActionLockRef.current?.address === swapAddressInfo.address &&
      swapQuoteActionLockRef.current?.receivingAddress ===
        swapToAddressInfo.address
    ) {
      return;
    }
    // A new pair can reset the live draft before the debounce publishes it.
    if (
      fromAmountDebounce !== fromTokenAmountRef.current ||
      (fromAmountDebounce.value && !fromAmountDebounce.isInput)
    ) {
      return;
    }
    alignmentDecimal();
    void quoteAction(
      swapSlippageRef.current,
      activeAccountRef.current?.address,
      activeAccountRef.current?.accountInfo?.account?.id,
      undefined,
      undefined,
      ESwapQuoteKind.SELL,
      undefined,
      swapToAddressInfoRef.current.address,
    );
  }, [
    cleanQuoteInterval,
    quoteAction,
    swapAddressInfo.accountInfo?.account?.id,
    swapAddressInfo.accountInfo?.deriveType,
    swapAddressInfo.address,
    swapAddressInfo.networkId,
    swapToAddressInfo.address,
    fromToken?.networkId,
    fromToken?.contractAddress,
    fromToken?.balanceMultiplier,
    toToken?.networkId,
    toToken?.contractAddress,
    toToken?.balanceMultiplier,
    swapStockExecutionTokenSyncId,
    alignmentDecimal,
    fromAmountDebounce,
    scaledLimitPriceKey,
    isProMarket,
    shouldPauseQuote,
  ]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) {
      return;
    }
    if (shouldPauseQuote) {
      return;
    }
    let kind = ESwapQuoteKind.SELL;
    if (swapTabSwitchType === ESwapTabSwitchType.LIMIT) {
      if (
        toAmountDebounceRef.current.isInput &&
        toAmountDebounceRef.current.value
      ) {
        kind = ESwapQuoteKind.BUY;
      }
    }
    void quoteAction(
      swapSlippageRef.current,
      activeAccountRef.current?.address,
      activeAccountRef.current?.accountInfo?.account?.id,
      undefined,
      undefined,
      kind,
      undefined,
      swapToAddressInfoRef.current.address,
    );
  }, [quoteAction, swapTabSwitchType, shouldPauseQuote]);

  useEffect(() => {
    if (!isQuoteVisibleRef.current) {
      return;
    }
    if (shouldPauseQuote) {
      return;
    }
    if (swapTabSwitchTypeRef.current !== ESwapTabSwitchType.LIMIT) {
      return;
    }
    if (
      isProMarket ||
      toAmountDebounce !== toTokenAmountRef.current ||
      !toAmountDebounce.isInput
    ) {
      return;
    }
    if (
      fromToken?.networkId !== activeAccountRef.current?.networkId ||
      equalTokenNoCaseSensitive({
        token1: {
          networkId: fromToken?.networkId,
          contractAddress: fromToken?.contractAddress,
        },
        token2: {
          networkId: toToken?.networkId,
          contractAddress: toToken?.contractAddress,
        },
      })
    ) {
      return;
    }
    // fromToken & address change will trigger effect twice. so this use skip
    if (
      swapTabSwitchTypeRef.current === swapQuoteActionLockRef.current?.type &&
      swapQuoteActionLockRef.current?.actionLock &&
      swapQuoteActionLockRef.current?.scaledLimitPriceKey ===
        scaledLimitPriceKey &&
      swapQuoteActionLockRef.current?.toTokenAmount ===
        toAmountDebounce.value &&
      tokenRebaseUtils.equalBalanceMultipliers(
        swapQuoteActionLockRef.current?.fromToken?.balanceMultiplier,
        fromToken?.balanceMultiplier,
      ) &&
      tokenRebaseUtils.equalBalanceMultipliers(
        swapQuoteActionLockRef.current?.toToken?.balanceMultiplier,
        toToken?.balanceMultiplier,
      ) &&
      equalTokenNoCaseSensitive({
        token1: swapQuoteActionLockRef.current?.fromToken,
        token2: {
          networkId: fromToken?.networkId,
          contractAddress: fromToken?.contractAddress,
        },
      }) &&
      equalTokenNoCaseSensitive({
        token1: swapQuoteActionLockRef.current?.toToken,
        token2: {
          networkId: toToken?.networkId,
          contractAddress: toToken?.contractAddress,
        },
      }) &&
      swapQuoteActionLockRef.current.accountId ===
        activeAccountRef.current?.accountInfo?.account?.id &&
      swapQuoteActionLockRef.current?.address === swapAddressInfo.address &&
      swapQuoteActionLockRef.current?.receivingAddress ===
        swapToAddressInfo.address
    ) {
      return;
    }
    alignmentToDecimal();
    void quoteAction(
      swapSlippageRef.current,
      activeAccountRef.current?.address,
      activeAccountRef.current?.accountInfo?.account?.id,
      undefined,
      undefined,
      ESwapQuoteKind.BUY,
      undefined,
      swapToAddressInfoRef.current.address,
    );
  }, [
    cleanQuoteInterval,
    quoteAction,
    swapAddressInfo.accountInfo?.account?.id,
    swapAddressInfo.accountInfo?.deriveType,
    swapAddressInfo.address,
    swapAddressInfo.networkId,
    swapToAddressInfo.address,
    fromToken?.networkId,
    fromToken?.contractAddress,
    fromToken?.balanceMultiplier,
    toToken?.networkId,
    toToken?.contractAddress,
    toToken?.balanceMultiplier,
    alignmentToDecimal,
    toAmountDebounce,
    scaledLimitPriceKey,
    isProMarket,
    shouldPauseQuote,
  ]);

  const swapApprovingSuccessAction = useCallback(
    async (data: {
      approvedSwapInfo: ISwapApproveTransaction;
      enableFilled?: boolean;
    }) => {
      if (swapShouldRefreshRef.current) {
        return;
      }
      const { approvedSwapInfo, enableFilled } = data;
      const {
        fromToken: fromTokenInfo,
        toToken: toTokenInfo,
        amount,
        kind,
        toAmount,
        swapType,
        blockNumber,
        provider,
        providerName,
      } = approvedSwapInfo;
      const liveFromToken = fromTokenRef.current;
      const liveToToken = toTokenRef.current;
      const resolvedFromToken =
        liveFromToken &&
        equalTokenNoCaseSensitive({
          token1: fromTokenInfo,
          token2: liveFromToken,
        })
          ? liveFromToken
          : fromTokenInfo;
      const resolvedToToken =
        liveToToken &&
        equalTokenNoCaseSensitive({
          token1: toTokenInfo,
          token2: liveToToken,
        })
          ? liveToToken
          : toTokenInfo;
      const displayFromAmount = getSwapDisplayAmount(
        amount,
        resolvedFromToken.balanceMultiplier,
      );
      const displayToAmount = toAmount
        ? getSwapDisplayAmount(toAmount, resolvedToToken.balanceMultiplier)
        : undefined;
      if (
        displayFromAmount === undefined ||
        (toAmount && displayToAmount === undefined)
      )
        return;
      const providerIntent = buildSwapManualProviderSelectionIntent({
        info: { provider, providerName },
      });
      // An explicit restore supersedes a pending prefill even when the pair
      // and input already match and only a quote refresh is needed.
      const editRevision = enableFilled
        ? advanceSwapTabPrefillEditRevision()
        : undefined;
      const hasMatchingSwapType =
        getVisibleSwapTabSwitchType(swapTabSwitchTypeRef.current) ===
        getVisibleSwapTabSwitchType(swapType);
      const quoteKind = kind ?? ESwapQuoteKind.SELL;
      const isBuy = quoteKind === ESwapQuoteKind.BUY;
      const fromInput = fromTokenAmountRef.current;
      const toInput = toTokenAmountRef.current;
      const currentInput = isBuy ? toInput : fromInput;
      const otherInput = isBuy ? fromInput : toInput;
      const currentInputToken = isBuy ? liveToToken : liveFromToken;
      const approvedInputAmount = isBuy ? toAmount : amount;
      const maxAmountSnapshot = isBuy ? undefined : fromInput.maxAmountSnapshot;
      let currentRawInputAmount: string | undefined;
      if (maxAmountSnapshot) {
        if (
          isSwapMaxAmountCurrent({
            snapshot: maxAmountSnapshot,
            displayAmount: fromInput.value,
            token: liveFromToken,
            accountId: activeAccountRef.current?.accountInfo?.account?.id,
            accountAddress: activeAccountRef.current?.address,
          })
        ) {
          currentRawInputAmount = maxAmountSnapshot.rawAmount;
        }
      } else if (currentInputToken) {
        currentRawInputAmount = getSwapRawInputAmount(
          currentInput.value,
          currentInputToken,
          isBuy ? 'up' : 'down',
        );
      }
      if (
        hasMatchingSwapType &&
        resolvedFromToken === liveFromToken &&
        resolvedToToken === liveToToken &&
        currentInput.isInput &&
        currentInput.value &&
        (!otherInput.isInput || !otherInput.value) &&
        currentRawInputAmount !== undefined &&
        approvedInputAmount &&
        isSameSwapQuoteAmountValue({
          currentAmount: currentRawInputAmount,
          requestAmount: approvedInputAmount,
        })
      ) {
        setSwapManualSelectQuoteProviders(providerIntent);
        void quoteAction(
          swapSlippageRef.current,
          activeAccountRef.current?.address,
          activeAccountRef.current?.accountInfo?.account?.id,
          blockNumber,
          undefined,
          quoteKind,
          undefined,
          swapToAddressInfoRef.current.address,
        );
      } else if (editRevision !== undefined) {
        if (!hasMatchingSwapType) {
          await swapTypeSwitchAction(swapType);
          if (!isRouteMountedRef.current || !isQuoteVisibleRef.current) {
            return;
          }
        }
        const buyInput = isBuy ? displayToAmount : undefined;
        restoreApprovedSwapDraft({
          editRevision,
          providerIntent,
          fromToken: resolvedFromToken,
          toToken: resolvedToToken,
          direction:
            buyInput === undefined
              ? ESwapDirectionType.FROM
              : ESwapDirectionType.TO,
          amount: buyInput ?? displayFromAmount,
        });
      }
    },
    [
      quoteAction,
      advanceSwapTabPrefillEditRevision,
      restoreApprovedSwapDraft,
      swapTypeSwitchAction,
      setSwapManualSelectQuoteProviders,
    ],
  );

  const swapQuoteMixEventAction = useCallback(
    (errorMessage?: string) => {
      if (
        swapQuoteResultListRef.current?.length &&
        swapQuoteEventTotalCountRef.current.count > 0 &&
        swapQuoteResultListRef.current[0].eventId !==
          swapQuoteEventTotalCountRef.current.eventId
      ) {
        return;
      }
      const providerQuoteResult: ISwapQuoteProvideResult[] =
        swapQuoteResultListRef.current?.map((item) => {
          return {
            provider: item.info.provider,
            providerName: item.info.providerName,
            toAmount: item.toAmount,
            errorMessage:
              isXmrSwapNetwork(item.fromTokenInfo?.networkId) ||
              isXmrSwapNetwork(item.toTokenInfo?.networkId)
                ? undefined
                : item.errorMessage,
          };
        });
      let finalStatus = errorMessage
        ? ESwapEventAPIStatus.FAIL
        : ESwapEventAPIStatus.SUCCESS;
      if (!providerQuoteResult?.length || providerQuoteResult.length === 0) {
        finalStatus = ESwapEventAPIStatus.FAIL;
      } else if (providerQuoteResult?.every((item) => !item.toAmount)) {
        finalStatus = ESwapEventAPIStatus.FAIL;
      } else if (providerQuoteResult?.some((item) => !item.toAmount)) {
        finalStatus = ESwapEventAPIStatus.PARTIAL_SUCCESS;
      }
      let finalMessage = errorMessage;
      if (!finalMessage && finalStatus !== ESwapEventAPIStatus.SUCCESS) {
        if (!providerQuoteResult?.length) {
          finalMessage = 'no provider result';
        } else {
          const failedProviders = providerQuoteResult.filter(
            (p) => !p.toAmount,
          );
          finalMessage = failedProviders
            .map((p) => `${p.providerName}: ${p.errorMessage ?? 'no quote'}`)
            .join('; ');
        }
      }
      let quoteProtocol: EProtocolOfExchange | undefined;
      if (swapTabSwitchTypeRef.current === ESwapTabSwitchType.LIMIT) {
        quoteProtocol = EProtocolOfExchange.LIMIT;
      } else if (swapTabSwitchTypeRef.current === ESwapTabSwitchType.STOCK) {
        quoteProtocol = EProtocolOfExchange.STOCK;
      }
      defaultLogger.swap.swapQuote.swapQuote({
        fromAddress: swapAddressInfo.address ?? '',
        toAddress: swapToAddressInfo.address ?? '',
        walletType: activeAccountRef.current?.accountInfo?.wallet?.type ?? '',
        quoteType: getSwapAnalyticsCategory({
          protocol: quoteProtocol,
          fromNetworkId: fromTokenRef.current?.networkId,
          toNetworkId: toTokenRef.current?.networkId,
        }),
        slippageSetting:
          settingsAtomRef.current.swapSlippagePercentageMode ===
          ESwapSlippageSegmentKey.AUTO
            ? 'auto'
            : 'custom',
        sourceChain: fromTokenRef.current?.networkId ?? '',
        receivedChain: toTokenRef.current?.networkId ?? '',
        sourceTokenSymbol: fromTokenRef.current?.symbol ?? '',
        receivedTokenSymbol: toTokenRef.current?.symbol ?? '',
        isAddReceiveAddress: swapEnableRecipientAddressRef.current,
        isSmartMode: settingsPersistAtomRef.current.swapBatchApproveAndSwap,
        status: finalStatus,
        providerQuoteResult,
        message: finalMessage,
        ...getStockTradeAnalyticsPayload({
          protocol: quoteProtocol,
          fromToken: fromTokenRef.current,
          toToken: toTokenRef.current,
        }),
      });
    },
    [swapAddressInfo.address, swapToAddressInfo.address],
  );

  const swapQuoteMixEventActionRef = useRef(swapQuoteMixEventAction);
  swapQuoteMixEventActionRef.current = swapQuoteMixEventAction;
  const swapQuoteMixEvent = useCallback(
    async (event: ISwapQuoteEventPayload) => {
      if (
        event?.type === 'error' &&
        event.quoteRequestId === swapQuoteActionLockRef.current.quoteRequestId
      ) {
        swapQuoteMixEventActionRef.current(JSON.stringify(event.event));
      }
    },
    [],
  );

  useEffect(() => {
    if (
      swapQuoteResultList?.length &&
      swapQuoteEventTotalCount?.count &&
      swapQuoteResultList?.length === swapQuoteEventTotalCount?.count &&
      swapQuoteEventTotalCount?.eventId
    ) {
      swapQuoteMixEventAction();
    } else if (
      swapQuoteEventTotalCount?.eventId &&
      swapQuoteEventTotalCount?.count === 0
    ) {
      swapQuoteMixEventAction('no provider support');
    }
  }, [
    swapQuoteResultList?.length,
    swapQuoteEventTotalCount?.count,
    swapQuoteEventTotalCount?.eventId,
    swapQuoteMixEventAction,
  ]);

  const subscribeQuoteEvents = useCallback(() => {
    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    appEventBus.on(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, swapQuoteMixEvent);
    appEventBus.on(EAppEventBusNames.SwapQuoteEvent, swapQuoteMixEvent);
    appEventBus.off(
      EAppEventBusNames.SwapApprovingSuccess,
      swapApprovingSuccessAction,
    );
    appEventBus.on(
      EAppEventBusNames.SwapApprovingSuccess,
      swapApprovingSuccessAction,
    );
  }, [quoteEventHandler, swapApprovingSuccessAction, swapQuoteMixEvent]);

  const unsubscribeQuoteEvents = useCallback(() => {
    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, quoteEventHandler);
    appEventBus.off(EAppEventBusNames.SwapQuoteEvent, swapQuoteMixEvent);
    appEventBus.off(
      EAppEventBusNames.SwapApprovingSuccess,
      swapApprovingSuccessAction,
    );
  }, [quoteEventHandler, swapApprovingSuccessAction, swapQuoteMixEvent]);

  const replayVisibleDeferredQuote = useCallback(() => {
    if (shouldPauseQuote || !isQuoteVisibleRef.current) {
      return false;
    }
    return replayDeferredQuote({
      address: activeAccountRef.current?.address,
      accountId: activeAccountRef.current?.accountInfo?.account?.id,
      receivingAddress: swapToAddressInfoRef.current.address,
    });
  }, [replayDeferredQuote, shouldPauseQuote]);

  const refreshPreservedInputQuoteOnFocus = useCallback(() => {
    if (replayVisibleDeferredQuote()) {
      pendingQuoteResumeRef.current = undefined;
      return;
    }
    const pendingResume = pendingQuoteResumeRef.current;
    if (
      shouldPauseQuote ||
      !pendingResume ||
      (swapTabSwitchTypeRef.current === ESwapTabSwitchType.STOCK &&
        fromAmountDebounce !== fromTokenAmountRef.current)
    ) {
      return;
    }
    pendingQuoteResumeRef.current = undefined;
    const quoteKind =
      !proMarketInputRef.current.enabled &&
      swapTabSwitchTypeRef.current === ESwapTabSwitchType.LIMIT &&
      toTokenAmountRef.current.isInput &&
      toTokenAmountRef.current.value
        ? ESwapQuoteKind.BUY
        : ESwapQuoteKind.SELL;
    if (
      pendingResume.reason === 'lock' ||
      proMarketInputRef.current.enabled ||
      !pendingResume.wasPaused ||
      isProviderSelectRouteActive()
    ) {
      void resumeQuoteAction({
        slippageItem: swapSlippageRef.current,
        address: activeAccountRef.current?.address,
        accountId: activeAccountRef.current?.accountInfo?.account?.id,
        kind: quoteKind,
        receivingAddress: proMarketInputRef.current.enabled
          ? activeAccountRef.current?.address
          : swapToAddressInfoRef.current.address,
        incognito: settingsAtomRef.current.swapIncognitoMode,
        pausedQuoteRequestId: pendingResume.quoteRequestId,
      });
      return;
    }
    void quoteAction(
      swapSlippageRef.current,
      activeAccountRef.current?.address,
      activeAccountRef.current?.accountInfo?.account?.id,
      undefined,
      undefined,
      quoteKind,
      undefined,
      swapToAddressInfoRef.current.address,
    );
  }, [
    fromAmountDebounce,
    isProviderSelectRouteActive,
    quoteAction,
    replayVisibleDeferredQuote,
    resumeQuoteAction,
    shouldPauseQuote,
  ]);

  const pauseQuoteOnFocusLoss = useCallback(
    (reason: 'lock' | 'route' = 'route') => {
      cleanQuoteInterval();
      const shouldPreserveUserInputAmount =
        shouldPreserveSwapUserInputAmountOnAccountSwitch({
          fromTokenAmount: fromTokenAmountRef.current,
          toTokenAmount: toTokenAmountRef.current,
        }) ||
        (proMarketInputRef.current.enabled &&
          Number(proMarketInputRef.current.amount) > 0);
      if (shouldPreserveUserInputAmount) {
        pendingQuoteResumeRef.current = {
          reason:
            reason === 'lock' ||
            pendingQuoteResumeRef.current?.reason === 'lock'
              ? 'lock'
              : 'route',
          quoteRequestId: swapQuoteActionLockRef.current.quoteRequestId,
          wasPaused: true,
        };
      } else {
        pendingQuoteResumeRef.current = undefined;
      }
      const quoteRequestId = swapQuoteActionLockRef.current.quoteRequestId;
      if (quoteRequestId) {
        closeQuoteEvent(quoteRequestId);
      }
      setSwapQuoteActionLock((value) => ({
        ...value,
        actionLock: false,
      }));
      setSwapQuoteFetching(false);

      if (shouldPreserveUserInputAmount) {
        const currentSwapType = proMarketInputRef.current.enabled
          ? ESwapTabSwitchType.SWAP
          : swapTabSwitchTypeRef.current;
        const quoteKind =
          !proMarketInputRef.current.enabled &&
          swapTabSwitchTypeRef.current === ESwapTabSwitchType.LIMIT &&
          toTokenAmountRef.current.isInput &&
          toTokenAmountRef.current.value
            ? ESwapQuoteKind.BUY
            : ESwapQuoteKind.SELL;
        const currentFromAmount = proMarketInputRef.current.enabled
          ? proMarketInputRef.current.amount
          : fromTokenAmountRef.current.value;
        const currentToAmount = toTokenAmountRef.current.value;
        const currentFromToken = fromTokenRef.current;
        const currentToToken = toTokenRef.current;
        const quoteRequest = swapQuoteActionLockRef.current;
        const requestMatchesCurrentInput = isSwapQuoteRequestForCurrentInput({
          currentAccountId: activeAccountRef.current?.accountInfo?.account?.id,
          currentAddress: activeAccountRef.current?.address,
          currentReceivingAddress: proMarketInputRef.current.enabled
            ? activeAccountRef.current?.address
            : swapToAddressInfoRef.current.address,
          currentSwapType,
          fromAmount: currentFromAmount,
          fromToken: currentFromToken,
          quoteKind,
          quoteRequest,
          toAmount: currentToAmount,
          toToken: currentToToken,
        });
        if (requestMatchesCurrentInput) {
          const rawFromAmount =
            quoteRequest.rawFromTokenAmount ??
            (currentFromToken
              ? (getSwapRawInputAmount(
                  currentFromAmount,
                  currentFromToken,
                  'down',
                ) ?? '')
              : '');
          const rawToAmount =
            quoteRequest.rawToTokenAmount ??
            (currentToToken
              ? (getSwapRawInputAmount(currentToAmount, currentToToken, 'up') ??
                '')
              : '');
          const matchingQuotes = swapQuoteResultListRef.current.filter(
            (quote) => {
              if (
                !equalTokenNoCaseSensitive({
                  token1: quote.fromTokenInfo,
                  token2: currentFromToken,
                }) ||
                !equalTokenNoCaseSensitive({
                  token1: quote.toTokenInfo,
                  token2: currentToToken,
                })
              ) {
                return false;
              }
              if (
                currentSwapType === ESwapTabSwitchType.STOCK &&
                quote.protocol !== EProtocolOfExchange.STOCK
              ) {
                return false;
              }
              if (
                currentSwapType === ESwapTabSwitchType.LIMIT &&
                quote.protocol !== EProtocolOfExchange.LIMIT
              ) {
                return false;
              }
              if (
                currentSwapType !== ESwapTabSwitchType.STOCK &&
                currentSwapType !== ESwapTabSwitchType.LIMIT &&
                (quote.protocol === EProtocolOfExchange.STOCK ||
                  quote.protocol === EProtocolOfExchange.LIMIT)
              ) {
                return false;
              }
              const amountMatched =
                currentSwapType === ESwapTabSwitchType.STOCK
                  ? isStockQuoteInputAmountMatched({
                      quote,
                      fromAmount: rawFromAmount,
                      toAmount: rawToAmount,
                    })
                  : isSwapQuoteInputAmountMatched({
                      quote,
                      fromAmount: rawFromAmount,
                      toAmount: rawToAmount,
                    });
              if (!amountMatched) {
                return false;
              }
              if (
                quote.protocol !== EProtocolOfExchange.LIMIT &&
                quote.kind === ESwapQuoteKind.SELL &&
                quote.allowanceResult &&
                quote.allowanceResult.amount !== rawFromAmount
              ) {
                return false;
              }
              return true;
            },
          );
          if (matchingQuotes.some(isSwapQuoteActionable)) {
            const currentEventQuotes = selectSwapCurrentEventQuotes({
              quotes: matchingQuotes,
              quoteEventTotalCount: swapQuoteEventTotalCountRef.current,
              currentEventProviderKeys:
                swapQuoteCurrentEventProviderKeysRef.current,
            });
            const currentEventSelectedQuote = selectSwapCurrentQuote({
              currentEventSortedQuotes: currentEventQuotes,
              selectionIntent:
                swapManualSelectQuoteProvidersRef.current ?? undefined,
              quoteEventTotalCount: swapQuoteEventTotalCountRef.current,
              currentEventProviderKeys:
                swapQuoteCurrentEventProviderKeysRef.current,
              quoteEventCompleted: true,
            });
            // Keep an already-actionable quote settled while unfocused so an
            // overlay Swap modal does not wipe the background trade panel into
            // a permanent loading state; pendingQuoteResumeRef refreshes it on
            // focus return.
            if (!isSwapQuoteActionable(currentEventSelectedQuote)) {
              setSwapQuoteCurrentEventProviderKeys([]);
              setSwapQuoteCurrentEventReceivedCount(0);
              setSwapQuoteEventTotalCount({ count: 0 });
              setSwapQuoteResultList(matchingQuotes);
            }
            if (!swapQuoteEventCompletedRef.current) {
              setSwapQuoteEventCompleted(true);
            }
            return;
          }
        }
      }

      if (
        swapQuoteFetchingRef.current ||
        (swapQuoteEventTotalCountRef.current.count > 0 &&
          swapQuoteResultListRef.current.length <
            swapQuoteEventTotalCountRef.current.count)
      ) {
        setSwapQuoteEventTotalCount({
          count: 0,
        });
        setSwapQuoteResultList([]);
        if (!shouldPreserveUserInputAmount) {
          setFromTokenAmount({ value: '', isInput: true });
        }
      }
    },
    [
      cleanQuoteInterval,
      closeQuoteEvent,
      setFromTokenAmount,
      setSwapQuoteActionLock,
      setSwapQuoteCurrentEventProviderKeys,
      setSwapQuoteCurrentEventReceivedCount,
      setSwapQuoteEventCompleted,
      setSwapQuoteEventTotalCount,
      setSwapQuoteFetching,
      setSwapQuoteResultList,
    ],
  );

  const deferQuoteLifecycleAction = useCallback((action: () => void) => {
    // Let navigation publish its destination before classifying a focus loss.
    void timerUtils.setTimeoutPromised(action, platformEnv.isNative ? 250 : 0);
  }, []);

  const visibilityGenerationRef = useRef(0);
  const quoteLifecycleStateRef = useRef<
    'visible' | 'hidden' | 'locked' | undefined
  >(undefined);
  const pauseQuoteOnFocusLossRef = useRef(pauseQuoteOnFocusLoss);
  pauseQuoteOnFocusLossRef.current = pauseQuoteOnFocusLoss;
  const unsubscribeQuoteEventsRef = useRef(unsubscribeQuoteEvents);
  unsubscribeQuoteEventsRef.current = unsubscribeQuoteEvents;

  const updateQuoteLifecycle = useCallback(() => {
    visibilityGenerationRef.current += 1;
    const generation = visibilityGenerationRef.current;
    if (appIsLocked) {
      isQuoteVisibleRef.current = false;
      if (quoteLifecycleStateRef.current !== 'locked') {
        pauseQuoteOnFocusLoss('lock');
      }
      quoteLifecycleStateRef.current = 'locked';
      unsubscribeQuoteEvents();
      return;
    }
    const isProviderPicker = isProviderSelectRouteActive();
    const isVisible =
      (isFocused &&
        (shouldUseRouteQuoteLifecycle || isTabVisibleRef.current)) ||
      isProviderPicker;
    isQuoteVisibleRef.current = isVisible;
    if (isVisible) {
      quoteLifecycleStateRef.current = 'visible';
      subscribeQuoteEvents();
      refreshPreservedInputQuoteOnFocus();
      return;
    }
    const wasLocked = quoteLifecycleStateRef.current === 'locked';
    quoteLifecycleStateRef.current = 'hidden';
    if (wasLocked) {
      return;
    }
    deferQuoteLifecycleAction(() => {
      if (
        !isRouteMountedRef.current ||
        visibilityGenerationRef.current !== generation
      ) {
        return;
      }
      if (isProviderSelectRouteActive()) {
        isQuoteVisibleRef.current = true;
        subscribeQuoteEvents();
        refreshPreservedInputQuoteOnFocus();
        return;
      }
      pauseQuoteOnFocusLoss();
      unsubscribeQuoteEvents();
    });
  }, [
    appIsLocked,
    deferQuoteLifecycleAction,
    isFocused,
    isProviderSelectRouteActive,
    pauseQuoteOnFocusLoss,
    refreshPreservedInputQuoteOnFocus,
    shouldUseRouteQuoteLifecycle,
    subscribeQuoteEvents,
    unsubscribeQuoteEvents,
  ]);
  // Router subscriptions retain their first callback, so read the latest state.
  const updateQuoteLifecycleRef = useRef(updateQuoteLifecycle);
  updateQuoteLifecycleRef.current = updateQuoteLifecycle;
  useListenTabFocusState(
    ETabRoutes.Swap,
    (isFocus: boolean, isHiddenModel: boolean) => {
      if (!shouldUseRouteQuoteLifecycle) {
        isTabVisibleRef.current = isSwapQuoteTabEffectivelyVisible({
          isFocus,
          isHiddenModel,
        });
        updateQuoteLifecycleRef.current();
      }
    },
  );

  useEffect(() => {
    isRouteMountedRef.current = true;
    return () => {
      isRouteMountedRef.current = false;
      visibilityGenerationRef.current += 1;
      pauseQuoteOnFocusLossRef.current();
      unsubscribeQuoteEventsRef.current();
    };
  }, []);

  useEffect(() => unsubscribeQuoteEvents, [unsubscribeQuoteEvents]);
  useEffect(() => {
    updateQuoteLifecycle();
  }, [updateQuoteLifecycle]);

  useEffect(() => {
    if (multiplierStatus === 'ready') {
      replayVisibleDeferredQuote();
    }
  }, [multiplierStatus, replayVisibleDeferredQuote]);
}
