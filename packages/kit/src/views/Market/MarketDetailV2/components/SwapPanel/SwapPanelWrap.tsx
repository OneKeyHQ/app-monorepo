import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import {
  EInPageDialogType,
  Toast,
  useInPageDialog,
  useIsOverlayPage,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useCustomRpcAvailability } from '@onekeyhq/kit/src/hooks/useCustomRpcAvailability';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { isOndoStockSource } from '@onekeyhq/kit/src/views/Market/components/utils/stockSource';
import { filterStockPayTokenCandidates } from '@onekeyhq/kit/src/views/Swap/hooks/swapStockChannelUtils';
import { SwapProviderMirror } from '@onekeyhq/kit/src/views/Swap/pages/SwapProviderMirror';
import {
  createGasAccountReviewSession,
  logGasAccountReviewExit,
  markGasAccountReviewSubmitted,
} from '@onekeyhq/kit/src/views/Swap/utils/gasAccountAnalytics';
import {
  type ISwapReviewAnalytics,
  createSwapReviewAnalytics,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import type { ISwapReviewAdapter } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import { updateSwapSlippageSettings } from '@onekeyhq/kit/src/views/Swap/utils/swapSlippageSettings';
import { resolveSwapStockReviewToken } from '@onekeyhq/kit/src/views/Swap/utils/swapStockReviewUtils';
import {
  EJotaiContextStoreNames,
  useSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketAccountPortfolioItem } from '@onekeyhq/shared/types/marketV2';
import {
  ESwapNetworkFeeLevel,
  ESwapSlippageSegmentKey,
  ESwapSource,
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  isStockTokenVariantTradable,
  useStockDetail,
} from '../../hooks/StockDetailContext';
import { useTokenDetail } from '../../hooks/useTokenDetail';
import { isMarketTokenDecimalsReady } from '../../utils/marketTokenIdentity';

import {
  EMarketPresetKey,
  EMarketPresetTradeSide,
  getMarketNonPresetSlippageValue,
  resolveMarketPresetEnabled,
  resolveMarketQuoteSlippageMode,
  shouldShowMarketPresetReviewCustomNetworkFeeOption,
} from './hooks/marketPresetSettings';
import { useMarketPresetSettings } from './hooks/useMarketPresetSettings';
import { useSpeedSwapActions } from './hooks/useSpeedSwapActions';
import {
  ESpeedSwapConfigScope,
  useSpeedSwapInit,
} from './hooks/useSpeedSwapInit';
import { useSwapPanel } from './hooks/useSwapPanel';
import { ESwapDirection } from './hooks/useTradeType';
import { MarketSwapReviewDialog } from './MarketSwapReviewDialog';
import { SwapPanelContent } from './SwapPanelContent';
import { resolveMarketPaymentTokenDisplay } from './utils/marketPaymentTokenDisplayUtils';

import type {
  IEstimateMarketPresetPriorityFeeFiatValues,
  IMarketPresetPriorityFeeFiatEstimateMap,
} from './components/MarketPresetSelector';
import type { IToken } from './types';

interface ISwapPanelWrapProps {
  onCloseDialog?: () => void;
  stockDetailDesktopLayout?: boolean;
  isStock?: boolean;
  portfolioData?: IMarketAccountPortfolioItem[];
  resolvedVariantKeys?: string[];
}

function SwapPanelWrapContent({
  onCloseDialog,
  stockDetailDesktopLayout,
  isStock,
  portfolioData,
  resolvedVariantKeys,
}: ISwapPanelWrapProps) {
  const {
    networkId,
    tokenAddress,
    isNative: currentMarketTokenIsNative,
    tokenDetail,
    isReady,
  } = useTokenDetail();
  const { isStockRoute, selectedTokenVariant, stockId } = useStockDetail();
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const isModalPage = useIsOverlayPage();
  const inPageDialog = useInPageDialog(
    isModalPage ? EInPageDialogType.inModalPage : EInPageDialogType.inTabPages,
  );
  const swapPanel = useSwapPanel({
    networkId: networkId || 'evm--1',
  });
  const [hasInitialReady, setHasInitialReady] = useState(false);
  const [isReviewDialogOpen, setIsReviewDialogOpen] = useState(false);
  const [isReviewOpening, setIsReviewOpening] = useState(false);
  const reviewDialogRef = useRef<IDialogInstance | null>(null);
  const reviewDialogRequestIdRef = useRef(0);
  const reviewAnalyticsRef = useRef<ISwapReviewAnalytics | undefined>(
    undefined,
  );
  useEffect(
    () => () => {
      reviewAnalyticsRef.current?.close('reviewChanged');
    },
    [],
  );
  const closeReviewDialog = useCallback(async () => {
    await reviewDialogRef.current?.close();
  }, []);

  const {
    setPaymentToken,
    paymentToken,
    paymentAmount,
    paymentMaxAmountSnapshot,
    sellAmount,
    sellMaxAmountSnapshot,
    tradeType,
    setSlippage,
    slippage,
  } = swapPanel;
  const { isCustomRpcUnavailable } = useCustomRpcAvailability(
    swapPanel.networkId,
  );

  const {
    isLoading: speedSwapInitLoading,
    speedConfig,
    speedConfigReady,
    supportSpeedSwap: originalSupportSpeedSwap,
    onlySupportCrossChain,
    defaultTokens,
    swapMevNetConfig,
  } = useSpeedSwapInit(
    networkId || '',
    true,
    (isStock ?? isStockRoute)
      ? ESpeedSwapConfigScope.DEFAULT
      : ESpeedSwapConfigScope.MARKET,
  );
  const marketPresetSettings = useMarketPresetSettings({
    networkId: networkId || '',
    defaultSlippage: speedConfig?.slippage,
    tradeSide:
      tradeType === ESwapDirection.SELL
        ? EMarketPresetTradeSide.SELL
        : EMarketPresetTradeSide.BUY,
    speedConfig,
    speedConfigReady,
  });
  const [
    { swapSlippagePercentageCustomValue, swapSlippagePercentageMode },
    setSettings,
  ] = useSettingsAtom();
  const { activeAccount } = useActiveAccount({ num: 0 });

  const { result: accountNetworkNotSupported } = usePromiseResult(
    async () => {
      const result =
        await backgroundApiProxy.serviceAccount.checkAccountNetworkNotSupported(
          {
            walletId: activeAccount?.wallet?.id ?? '',
            accountId: activeAccount?.account?.id ?? '',
            accountImpl: activeAccount?.account?.impl,
            activeNetworkId: networkId ?? '',
          },
        );
      return !!result?.networkImpl;
    },
    [
      activeAccount?.wallet?.id,
      activeAccount?.account?.id,
      activeAccount?.account?.impl,
      networkId,
    ],
    {
      initResult: undefined,
    },
  );

  const supportSpeedSwap = useMemo(() => {
    let isAccountNetworkSupported: boolean;
    if (accountNetworkNotSupported) {
      isAccountNetworkSupported = false;
    } else {
      isAccountNetworkSupported = true;
    }

    const speedSwapEnabled = originalSupportSpeedSwap;
    const tokenSwapEnabled = tokenDetail?.supportSwap?.enable !== false;
    const isEnabled =
      speedSwapEnabled && tokenSwapEnabled && isAccountNetworkSupported;
    let warningMessage = !tokenSwapEnabled
      ? tokenDetail?.supportSwap?.warningMessage
      : undefined;
    if (!isAccountNetworkSupported && !warningMessage) {
      warningMessage = intl.formatMessage({
        id: ETranslations.swap_page_alert_account_does_not_support_swap,
      });
    }
    const actionToken: ISwapToken | undefined = {
      networkId: networkId || '',
      contractAddress: tokenDetail?.address || '',
      symbol: tokenDetail?.symbol || '',
      decimals: tokenDetail?.decimals || 0,
      logoURI: tokenDetail?.logoUrl || '',
      isNative: !!tokenDetail?.isNative,
    };
    const actionOtherToken: ISwapToken | undefined = {
      networkId: paymentToken?.networkId || '',
      contractAddress: paymentToken?.contractAddress || '',
      symbol: paymentToken?.symbol || '',
      decimals: paymentToken?.decimals || 0,
      logoURI: paymentToken?.logoURI || '',
      isNative: paymentToken?.isNative || false,
      balanceMultiplier: paymentToken?.balanceMultiplier,
    };
    return {
      enabled: isEnabled,
      isAccountNetworkSupported,
      warningMessage,
      actionToken,
      actionOtherToken,
      onlySupportCrossChain,
    };
  }, [
    accountNetworkNotSupported,
    intl,
    networkId,
    onlySupportCrossChain,
    originalSupportSpeedSwap,
    paymentToken?.contractAddress,
    paymentToken?.balanceMultiplier,
    paymentToken?.decimals,
    paymentToken?.isNative,
    paymentToken?.logoURI,
    paymentToken?.networkId,
    paymentToken?.symbol,
    tokenDetail?.address,
    tokenDetail?.decimals,
    tokenDetail?.isNative,
    tokenDetail?.logoUrl,
    tokenDetail?.supportSwap?.enable,
    tokenDetail?.supportSwap?.warningMessage,
    tokenDetail?.symbol,
  ]);

  const nonPresetSlippage = getMarketNonPresetSlippageValue({
    mode: swapSlippagePercentageMode,
    customValue: swapSlippagePercentageCustomValue,
    defaultSlippage: speedConfig?.slippage,
  });
  const marketPresetEnabled = resolveMarketPresetEnabled({
    enabled: marketPresetSettings.enabled,
    stockDetailDesktopLayout,
  });
  const marketPresetLoading =
    !stockDetailDesktopLayout && marketPresetSettings.isLoading;
  const effectiveSlippage = marketPresetEnabled
    ? marketPresetSettings.selectedSlippageValue
    : (nonPresetSlippage ?? slippage);
  const effectiveSlippageMode = resolveMarketQuoteSlippageMode({
    presetEnabled: marketPresetEnabled,
    selectedPresetKey: marketPresetSettings.selectedPresetKey,
    nonPresetMode: swapSlippagePercentageMode,
  });
  const effectiveNetworkFeeLevel = marketPresetEnabled
    ? marketPresetSettings.selectedNetworkFeeLevel
    : ESwapNetworkFeeLevel.MEDIUM;
  const effectiveCustomPriorityFee = marketPresetEnabled
    ? marketPresetSettings.selectedPriorityFeeOverride
    : undefined;
  const shouldUseConvertedMarketPrice =
    currencyInfo.id !== 'usd' && Boolean(tokenDetail?.priceConverted);
  const marketTokenPrice = shouldUseConvertedMarketPrice
    ? tokenDetail?.priceConverted
    : tokenDetail?.price;
  const marketTokenCurrency = shouldUseConvertedMarketPrice
    ? currencyInfo.id
    : 'usd';
  const selectedVariantMatchesTokenDetail = Boolean(
    selectedTokenVariant &&
    equalTokenNoCaseSensitive({
      token1: {
        networkId: selectedTokenVariant.networkId,
        contractAddress: selectedTokenVariant.contractAddress,
      },
      token2: {
        networkId,
        contractAddress: tokenDetail?.address,
      },
    }),
  );
  const selectedVariantTradable = selectedTokenVariant
    ? isStockTokenVariantTradable(selectedTokenVariant)
    : false;
  const currentStockInfo =
    isStockRoute && (!selectedTokenVariant || selectedVariantMatchesTokenDetail)
      ? tokenDetail?.stock
      : undefined;
  const marketToken: ISwapToken = selectedTokenVariant
    ? {
        networkId: selectedTokenVariant.networkId,
        contractAddress: selectedTokenVariant.contractAddress,
        symbol:
          selectedTokenVariant.symbol ||
          (selectedVariantMatchesTokenDetail ? tokenDetail?.symbol : '') ||
          '',
        name:
          selectedTokenVariant.name ||
          (selectedVariantMatchesTokenDetail ? tokenDetail?.name : '') ||
          '',
        decimals: selectedVariantMatchesTokenDetail
          ? (tokenDetail?.decimals ?? 0)
          : 0,
        logoURI:
          selectedTokenVariant.logoUrl ||
          (selectedVariantMatchesTokenDetail ? tokenDetail?.logoUrl : '') ||
          '',
        price:
          selectedTokenVariant.price ||
          (selectedVariantMatchesTokenDetail ? marketTokenPrice : '') ||
          '',
        currency: 'usd',
        isNative: false,
        isStock: isStockRoute,
        stock: currentStockInfo,
      }
    : {
        networkId: networkId || '',
        contractAddress: tokenDetail?.address || '',
        symbol: tokenDetail?.symbol || '',
        name: tokenDetail?.name || '',
        decimals: tokenDetail?.decimals || 0,
        logoURI: tokenDetail?.logoUrl || '',
        price: marketTokenPrice || '',
        currency: marketTokenCurrency,
        isNative: !!tokenDetail?.isNative,
        isStock: isStockRoute,
        stock: currentStockInfo,
      };
  const currentMarketToken =
    resolveSwapStockReviewToken({
      stockToken: marketToken,
      selectedTokenVariant,
      tokenDetail,
      underlyingSymbol: stockId,
    }) ?? marketToken;
  const disableNativeToken =
    isOndoStockSource(tokenDetail?.stock?.source) &&
    tradeType === ESwapDirection.BUY;

  const currentMarketTokenForFilter = useMemo(() => {
    const effectiveNetworkId = networkId || '';
    if (!effectiveNetworkId) {
      return undefined;
    }

    // Token detail is intentionally cleared during token switches to avoid
    // showing stale data. Use the route identity first so native tokens like
    // SOL are not mis-filtered while async detail is still loading.
    if (tokenAddress || currentMarketTokenIsNative) {
      return {
        networkId: effectiveNetworkId,
        contractAddress: tokenAddress || '',
        symbol: tokenDetail?.symbol || '',
        isNative: currentMarketTokenIsNative,
      };
    }

    const hasTokenDetailIdentity =
      !!tokenDetail?.address ||
      !!tokenDetail?.symbol ||
      tokenDetail?.isNative !== undefined;

    if (!hasTokenDetailIdentity) {
      return undefined;
    }

    return {
      networkId: effectiveNetworkId,
      contractAddress: tokenDetail?.address || '',
      symbol: tokenDetail?.symbol || '',
      isNative: tokenDetail?.isNative,
    };
  }, [
    currentMarketTokenIsNative,
    networkId,
    tokenAddress,
    tokenDetail?.address,
    tokenDetail?.isNative,
    tokenDetail?.symbol,
  ]);

  const compatibleDefaultTokens = useMemo(
    () =>
      isStockRoute
        ? filterStockPayTokenCandidates(defaultTokens)
        : defaultTokens,
    [defaultTokens, isStockRoute],
  );

  const filterDefaultTokens = useMemo(() => {
    if (isStockRoute && compatibleDefaultTokens.length === 1) {
      return [...compatibleDefaultTokens];
    }

    if (!currentMarketTokenForFilter) {
      return [...compatibleDefaultTokens];
    }

    return compatibleDefaultTokens.filter(
      (token) =>
        !equalTokenNoCaseSensitive({
          token1: token,
          token2: currentMarketTokenForFilter,
        }),
    );
  }, [compatibleDefaultTokens, currentMarketTokenForFilter, isStockRoute]);

  // --- Token preference persistence (simpledb) ---
  const { result: savedPreferenceState, isLoading: savedPreferenceLoading } =
    usePromiseResult(
      async () => {
        const effectiveNetworkId = networkId || '';
        if (!effectiveNetworkId) return undefined;
        const preference =
          await backgroundApiProxy.simpleDb.marketTokenPreference
            .getPreference({ networkId: effectiveNetworkId })
            // A missing preference must still allow the default payment token.
            .catch(() => undefined);
        return { networkId: effectiveNetworkId, preference };
      },
      [networkId],
      { revalidateOnFocus: true, watchLoading: true },
    );

  const savedPreference = savedPreferenceState?.preference;
  const paymentTokenCandidates = useMemo(
    () =>
      disableNativeToken
        ? filterDefaultTokens.filter((token) => !token.isNative)
        : filterDefaultTokens,
    [disableNativeToken, filterDefaultTokens],
  );
  const paymentTokenPreferenceReady =
    savedPreferenceLoading === false &&
    savedPreferenceState?.networkId === networkId;
  const paymentTokenDisplay = useMemo(
    () =>
      resolveMarketPaymentTokenDisplay({
        candidates: paymentTokenCandidates,
        paymentToken,
        preference: savedPreference,
        preferenceReady: paymentTokenPreferenceReady,
      }),
    [
      paymentToken,
      paymentTokenCandidates,
      paymentTokenPreferenceReady,
      savedPreference,
    ],
  );
  // Keep the form visible while identity is ready, but never quote or review
  // with unresolved precision. Stock also waits for the selected variant and
  // the saved payment token before executing.
  const decimalsReady = isMarketTokenDecimalsReady(tokenDetail);
  const executionReady = stockDetailDesktopLayout
    ? Boolean(
        isReady &&
        selectedVariantMatchesTokenDetail &&
        decimalsReady &&
        speedConfigReady &&
        paymentTokenPreferenceReady &&
        paymentToken &&
        paymentTokenCandidates.some((token) =>
          equalTokenNoCaseSensitive({ token1: token, token2: paymentToken }),
        ),
      )
    : Boolean(
        decimalsReady &&
        (isStockRoute || speedConfigReady) &&
        paymentToken &&
        paymentTokenCandidates.some((candidate) =>
          equalTokenNoCaseSensitive({
            token1: candidate,
            token2: paymentToken,
          }),
        ),
      );
  const currentFromTokenAmount =
    tradeType === ESwapDirection.BUY
      ? paymentAmount.toFixed()
      : sellAmount.toFixed();
  const useSpeedSwapActionsParams = {
    executionReady,
    supportSpeedSwap: supportSpeedSwap.enabled,
    isAccountNetworkSupported: supportSpeedSwap.isAccountNetworkSupported,
    slippageItem: {
      key: effectiveSlippageMode,
      value: effectiveSlippage,
    },
    // Market status never gates quoting. A live open-state flip only refreshes
    // the current provider quote so a server-reported closed error can recover.
    stockIsOpen: tokenDetail?.stock?.isOpen,
    marketToken: currentMarketToken,
    tradeToken: {
      networkId: paymentToken?.networkId || '',
      contractAddress: paymentToken?.contractAddress || '',
      symbol: paymentToken?.symbol || '',
      decimals: paymentToken?.decimals || 0,
      logoURI: paymentToken?.logoURI || '',
      price: paymentToken?.price || '',
      currency: paymentToken?.currency,
      isNative: paymentToken?.isNative || false,
      balanceMultiplier: paymentToken?.balanceMultiplier,
    },
    tradeType: tradeType || ESwapDirection.BUY,
    swapType: isStockRoute ? ESwapTabSwitchType.STOCK : ESwapTabSwitchType.SWAP,
    fromTokenAmount: currentFromTokenAmount,
    maxAmountSnapshot:
      tradeType === ESwapDirection.BUY
        ? paymentMaxAmountSnapshot
        : sellMaxAmountSnapshot,
    antiMEV: Array.isArray(swapMevNetConfig)
      ? swapMevNetConfig.includes(swapPanel.networkId ?? '')
      : false,
    isCustomRpcUnavailable,
    isReviewDialogOpen,
    onCloseReviewDialog: closeReviewDialog,
  };

  const speedSwapActions = useSpeedSwapActions(useSpeedSwapActionsParams);

  const {
    speedSwapBuildTxLoading,
    swapApprovingMatchLoading,
    checkTokenAllowanceLoading,
    balance,
    balanceToken,
    fromToken: executionFromToken,
    toToken: executionToToken,
    multiplierMetadataReady,
    createMaxAmountSnapshot,
    isMaxAmountStale,
    fetchBalanceLoading,
    priceRate,
    stockQuoteDisplay,
    quoteResult,
    quoteList,
    quoteActionLoading,
    quoteError,
    quoteReadyForReview,
    quoteNeedsRefresh,
    quoteRefreshActionActive,
    refreshMarketQuote,
    forceRefreshMarketQuote,
    paymentTokenPrice,
    swapNativeTokenReserveGas,
    isWrapped,
    estimateMarketPresetNetworkFees,
    prepareMarketSwapReview,
    rebuildMarketSwapReview,
    logMarketReviewGasAccountDecision,
    sendMarketApproveTx,
    sendMarketSwapTx,
    sendMarketWrappedTx,
    sendMarketSignMessage,
    buildMarketApproveInfos,
  } = speedSwapActions;

  const { result: mergeDeriveAssetsEnabled } = usePromiseResult(async () => {
    if (!balanceToken?.networkId) return undefined;
    const result = await backgroundApiProxy.serviceNetwork.getVaultSettings({
      networkId: balanceToken.networkId,
    });
    return result?.mergeDeriveAssetsEnabled;
  }, [balanceToken?.networkId]);

  const saveTokenPreference = useCallback(
    (token: IToken) => {
      const effectiveNetworkId = networkId || '';
      if (!effectiveNetworkId) return;
      void backgroundApiProxy.simpleDb.marketTokenPreference.setPreference({
        networkId: effectiveNetworkId,
        preference: {
          contractAddress: token.contractAddress,
          symbol: token.symbol,
          networkId: token.networkId,
        },
      });
    },
    [networkId],
  );

  // Wrap setPaymentToken to also persist user's choice
  const handleUserPaymentTokenChange: typeof setPaymentToken = useCallback(
    (tokenOrUpdater) => {
      setPaymentToken(tokenOrUpdater);
      if (tokenOrUpdater && typeof tokenOrUpdater !== 'function') {
        saveTokenPreference(tokenOrUpdater);
      }
    },
    [setPaymentToken, saveTokenPreference],
  );

  // Initialize paymentToken: prefer saved preference, fallback to first default
  // Exclude native tokens when the current BUY flow requires it
  useEffect(() => {
    if (!paymentTokenPreferenceReady) {
      return;
    }
    if (!paymentTokenDisplay) {
      if (!isStockRoute && speedConfigReady && paymentToken) {
        setPaymentToken(undefined);
      }
      return;
    }
    if (
      !paymentToken ||
      !equalTokenNoCaseSensitive({
        token1: paymentToken,
        token2: paymentTokenDisplay,
      })
    ) {
      setPaymentToken(paymentTokenDisplay);
    }
  }, [
    isStockRoute,
    speedConfigReady,
    paymentToken,
    paymentTokenDisplay,
    paymentTokenPreferenceReady,
    setPaymentToken,
  ]);

  useEffect(() => {
    if (!marketPresetEnabled) {
      return;
    }

    setSlippage(marketPresetSettings.selectedSlippageValue);
  }, [
    marketPresetEnabled,
    marketPresetSettings.selectedSlippageValue,
    setSlippage,
  ]);

  useEffect(() => {
    if (marketPresetEnabled) {
      return;
    }

    if (nonPresetSlippage !== undefined) {
      setSlippage(nonPresetSlippage);
    }
  }, [marketPresetEnabled, nonPresetSlippage, setSlippage]);

  const saveMarketSlippageForFutureOrders = useCallback(
    async (slippagePercentage: number) => {
      setSlippage(slippagePercentage);
      if (!marketPresetEnabled) {
        updateSwapSlippageSettings({
          setSettings,
          mode: ESwapSlippageSegmentKey.CUSTOM,
          customValue: slippagePercentage,
        });
        return;
      }
      await marketPresetSettings.onSavePresetDirectionSettings({
        presetKey: marketPresetSettings.selectedPresetKey,
        tradeSide: marketPresetSettings.tradeSide,
        settings: {
          ...marketPresetSettings.selectedDirectionSettings,
          slippage: {
            key: ESwapSlippageSegmentKey.CUSTOM,
            value: slippagePercentage,
          },
        },
      });
    },
    [marketPresetEnabled, marketPresetSettings, setSettings, setSlippage],
  );

  const reviewAdapter = useMemo<ISwapReviewAdapter>(
    () => ({
      prepareReview: prepareMarketSwapReview,
      rebuildReview: rebuildMarketSwapReview,
      saveSlippageForFutureOrders: saveMarketSlippageForFutureOrders,
      sendApproveTx: sendMarketApproveTx,
      sendSwapTx: sendMarketSwapTx,
      sendWrappedTx: sendMarketWrappedTx,
      sendSignMessage: sendMarketSignMessage,
      buildApproveInfos: buildMarketApproveInfos,
    }),
    [
      buildMarketApproveInfos,
      prepareMarketSwapReview,
      rebuildMarketSwapReview,
      saveMarketSlippageForFutureOrders,
      sendMarketApproveTx,
      sendMarketSwapTx,
      sendMarketWrappedTx,
      sendMarketSignMessage,
    ],
  );

  const estimatePriorityFeeFiatValues =
    useCallback<IEstimateMarketPresetPriorityFeeFiatValues>(
      async ({ items }) => {
        const estimates: IMarketPresetPriorityFeeFiatEstimateMap = {};
        const feeValues = await estimateMarketPresetNetworkFees({
          items: items.map((item) => ({
            customPriorityFee: item.customPriorityFee,
            networkFeeLevel: item.networkFeeLevel,
          })),
        });

        items.forEach((item, index) => {
          estimates[item.type] = feeValues[index];
        });

        return estimates;
      },
      [estimateMarketPresetNetworkFees],
    );

  const isActionLoading = useMemo(() => {
    return (
      speedSwapBuildTxLoading ||
      swapApprovingMatchLoading ||
      checkTokenAllowanceLoading ||
      quoteActionLoading
    );
  }, [
    checkTokenAllowanceLoading,
    quoteActionLoading,
    speedSwapBuildTxLoading,
    swapApprovingMatchLoading,
  ]);

  const openReviewDialog = useCallback(
    async (isWrap?: boolean) => {
      if (
        !executionReady ||
        isActionLoading ||
        isReviewOpening ||
        marketPresetLoading
      ) {
        return;
      }
      if (!isWrap && !quoteReadyForReview) {
        if (quoteNeedsRefresh) {
          refreshMarketQuote();
        }
        return;
      }

      const reviewAnalytics = createSwapReviewAnalytics({
        swapSource: ESwapSource.MARKET,
      });
      const requestId = reviewDialogRequestIdRef.current + 1;
      reviewDialogRequestIdRef.current = requestId;
      setIsReviewOpening(true);
      const showReviewCustomNetworkFeeOption =
        marketPresetEnabled &&
        shouldShowMarketPresetReviewCustomNetworkFeeOption(
          marketPresetSettings,
        );

      try {
        const nextReviewState = await prepareMarketSwapReview({
          reviewAnalytics,
          isWrap,
          networkFeeLevel: effectiveNetworkFeeLevel,
          customPriorityFee: effectiveCustomPriorityFee,
        });
        if (reviewDialogRequestIdRef.current !== requestId) {
          return;
        }
        const previousDialog = reviewDialogRef.current;
        if (previousDialog) {
          reviewAnalyticsRef.current?.close('reviewChanged');
          reviewDialogRef.current = null;
          void previousDialog.close();
        }
        reviewAnalyticsRef.current = reviewAnalytics;
        setIsReviewDialogOpen(true);
        const gasAccountReviewSession = createGasAccountReviewSession();
        let dialog: IDialogInstance | null = null;
        dialog = inPageDialog.show({
          title: intl.formatMessage({
            id: ETranslations.global_review_order,
          }),
          showFooter: false,
          showCancelButton: false,
          showConfirmButton: false,
          onClose: () => {
            reviewAnalytics.close('user');
            if (reviewDialogRef.current !== dialog) {
              return;
            }
            logGasAccountReviewExit(gasAccountReviewSession);
            reviewDialogRef.current = null;
            setIsReviewDialogOpen(false);
          },
          renderContent: (
            <MarketSwapReviewDialog
              reviewAnalytics={reviewAnalytics}
              adapter={reviewAdapter}
              disableSaveSlippageForFutureOrders={
                marketPresetEnabled &&
                marketPresetSettings.selectedPresetKey === EMarketPresetKey.AUTO
              }
              defaultNetworkFeeLevel={effectiveNetworkFeeLevel}
              defaultCustomPriorityFee={effectiveCustomPriorityFee}
              showCustomNetworkFeeOption={showReviewCustomNetworkFeeOption}
              reviewState={nextReviewState}
              onConfirmStart={() =>
                markGasAccountReviewSubmitted(gasAccountReviewSession)
              }
              onDone={() => void dialog?.close()}
            />
          ),
        });
        if (reviewDialogRequestIdRef.current !== requestId) {
          setIsReviewDialogOpen(false);
          void dialog.close();
          return;
        }
        reviewDialogRef.current = dialog;
        gasAccountReviewSession.analyticsContext =
          logMarketReviewGasAccountDecision();
      } catch (error) {
        if (reviewDialogRequestIdRef.current !== requestId) {
          return;
        }
        Toast.error({
          title:
            error instanceof Error
              ? error.message
              : intl.formatMessage({
                  id: ETranslations.global_unknown_error,
                }),
        });
      } finally {
        if (reviewDialogRequestIdRef.current === requestId) {
          setIsReviewOpening(false);
        }
      }
    },
    [
      executionReady,
      inPageDialog,
      intl,
      isActionLoading,
      isReviewOpening,
      effectiveCustomPriorityFee,
      effectiveNetworkFeeLevel,
      marketPresetEnabled,
      marketPresetLoading,
      marketPresetSettings,
      logMarketReviewGasAccountDecision,
      prepareMarketSwapReview,
      quoteNeedsRefresh,
      quoteReadyForReview,
      refreshMarketQuote,
      reviewAdapter,
    ],
  );

  const handleSwap = useCallback(
    () => openReviewDialog(false),
    [openReviewDialog],
  );

  const handleWrappedSwap = useCallback(
    () => openReviewDialog(true),
    [openReviewDialog],
  );

  const navigation = useAppNavigation();
  const handleOpenProviderList = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapProviderSelect,
      params: {
        storeName: EJotaiContextStoreNames.marketSwap,
      },
    });
  }, [navigation]);

  const handleOpenRecipientAddress = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapToAnotherAddress,
      params: {
        storeName: EJotaiContextStoreNames.marketSwap,
      },
    });
  }, [navigation]);

  useEffect(() => {
    return () => {
      dismissKeyboard();
    };
  }, []);

  useEffect(() => {
    if (
      !isActionLoading &&
      isReady &&
      !speedSwapInitLoading &&
      originalSupportSpeedSwap !== undefined
    ) {
      setHasInitialReady(true);
    }
  }, [
    isActionLoading,
    isReady,
    originalSupportSpeedSwap,
    speedSwapInitLoading,
  ]);

  // Override setPaymentToken so user-initiated changes are persisted
  const swapPanelWithPreference = useMemo(
    () => ({
      ...swapPanel,
      paymentToken: swapPanel.paymentToken
        ? {
            ...swapPanel.paymentToken,
            balanceMultiplier: (tradeType === ESwapDirection.BUY
              ? executionFromToken
              : executionToToken
            ).balanceMultiplier,
          }
        : swapPanel.paymentToken,
      setPaymentToken: handleUserPaymentTokenChange,
    }),
    [
      swapPanel,
      handleUserPaymentTokenChange,
      tradeType,
      executionFromToken,
      executionToToken,
    ],
  );

  return (
    <SwapPanelContent
      activeAccount={activeAccount}
      enableAddressTypeSelector={!!mergeDeriveAssetsEnabled}
      currentMarketToken={
        tradeType === ESwapDirection.BUY ? executionToToken : executionFromToken
      }
      onCloseDialog={onCloseDialog}
      priceRate={executionReady ? priceRate : undefined}
      stockQuoteDisplay={executionReady ? stockQuoteDisplay : undefined}
      stockTokenToAssetRatio={currentMarketToken.stock?.tokenToAssetRatio}
      stockUnderlyingSymbol={currentMarketToken.stock?.underlyingAssetTicker}
      swapMevNetConfig={swapMevNetConfig}
      swapNativeTokenReserveGas={swapNativeTokenReserveGas}
      swapPanel={swapPanelWithPreference}
      balance={
        (stockDetailDesktopLayout || isStockRoute) && !executionReady
          ? undefined
          : balance
      }
      balanceToken={balanceToken as IToken}
      createMaxAmountSnapshot={createMaxAmountSnapshot}
      isMaxAmountStale={isMaxAmountStale}
      balanceLoading={
        (stockDetailDesktopLayout || isStockRoute
          ? !executionReady
          : !decimalsReady) || fetchBalanceLoading
      }
      paymentTokenPrice={executionReady ? paymentTokenPrice : undefined}
      paymentTokenDisplay={paymentTokenDisplay}
      paymentTokenDisplayLoading={
        (Boolean(stockDetailDesktopLayout) && !paymentTokenDisplay) ||
        (!isStockRoute &&
          !paymentTokenDisplay &&
          !paymentToken &&
          (!speedConfigReady || !paymentTokenPreferenceReady))
      }
      isLoading={isActionLoading || isReviewOpening}
      quoteLoading={
        (stockDetailDesktopLayout || isStockRoute
          ? !executionReady
          : !decimalsReady || !speedConfigReady) || quoteActionLoading
      }
      isActionDisabled={
        !executionReady ||
        isMaxAmountStale ||
        (isStockRoute && !selectedVariantTradable) ||
        (selectedTokenVariant && !selectedVariantMatchesTokenDetail) ||
        marketPresetLoading ||
        (!isWrapped && !quoteReadyForReview && !quoteNeedsRefresh)
      }
      isRefreshQuote={quoteRefreshActionActive}
      onRefreshQuote={refreshMarketQuote}
      onForceRefreshQuote={forceRefreshMarketQuote}
      hasInitialReady={
        stockDetailDesktopLayout ? executionReady : hasInitialReady
      }
      onSwap={handleSwap}
      onOpenRecipientAddress={handleOpenRecipientAddress}
      slippageAutoValue={speedConfig?.slippage}
      supportSpeedSwap={{
        ...supportSpeedSwap,
        actionToken:
          tradeType === ESwapDirection.BUY
            ? executionToToken
            : executionFromToken,
        actionOtherToken:
          tradeType === ESwapDirection.BUY
            ? executionFromToken
            : executionToToken,
        tokenMetadataReady: multiplierMetadataReady && !isMaxAmountStale,
      }}
      defaultTokens={filterDefaultTokens}
      onWrappedSwap={handleWrappedSwap}
      isWrapped={isWrapped}
      quoteResult={executionReady ? quoteResult : undefined}
      quoteListLength={quoteList.length}
      onOpenProviderList={handleOpenProviderList}
      quoteError={executionReady ? quoteError : undefined}
      disableNativeToken={disableNativeToken}
      marketPresetSettings={
        stockDetailDesktopLayout ? undefined : marketPresetSettings
      }
      estimatePriorityFeeFiatValues={estimatePriorityFeeFiatValues}
      stockDetailDesktopLayout={stockDetailDesktopLayout}
      portfolioData={portfolioData}
      resolvedVariantKeys={resolvedVariantKeys}
    />
  );
}

export function SwapPanelWrap(props: ISwapPanelWrapProps) {
  return (
    <SwapProviderMirror storeName={EJotaiContextStoreNames.marketSwap}>
      <SwapPanelWrapContent {...props} />
    </SwapProviderMirror>
  );
}
