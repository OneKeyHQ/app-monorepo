import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useSwapActions,
  useSwapFromTokenAmountAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapStockExecutionTokensAtom,
  useSwapStockSelectedTokenAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { isOndoStockSource } from '@onekeyhq/kit/src/views/Market/components/utils/stockSource';
import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import { isMarketTokenDecimalsReady } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketTokenIdentity';
import type { IMarketToken } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/MarketTokenData';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useSwapFromMarketJumpTokenAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IFetchUSMarketStatusResult,
  ISwapInitParams,
  ISwapStockSpeedConfig,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapSelectTokenSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_DEFAULT,
  SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
  SWAP_STOCK_ANALYTICS_TOKEN_ROLE_PAY,
  SWAP_STOCK_ANALYTICS_TOKEN_ROLE_STOCK,
} from '../utils/swapStockAnalytics';

import {
  ESwapStockChannelAsyncStatus,
  ESwapStockChannelStage,
  ESwapStockTradeSide,
  buildStockSwapTokenFromMarketToken,
  filterStockPayTokenCandidates,
  findTokenFromCandidates,
  getTokenIdentityKey,
  isStockTradeReadyForQuote,
  resolveFollowedStockToken,
  resolvePlatformDisplayedStockToken,
  resolveStockChannelSwapPair,
  resolveStockExecutionTokenMetadata,
  resolveStockExecutionTokensForTradeSideSwitch,
  resolveStockExecutionTokensToSync,
  resolveStockPayTokenState,
  shouldCommitFollowedStockToken,
  shouldResetStockTradeReceiveAmount,
  shouldResetStockTradeSideForMarketEntry,
  shouldSyncControlledStockTokenMetadata,
  shouldSyncStockExecutionTokenMetadata,
} from './swapStockChannelUtils';
import {
  getSwapColdStartDisplayTokensFromGlobalSnapshot,
  getSwapStockColdStartDisplayTokenFromGlobalSnapshot,
} from './useSwapColdStartDisplayTokens';
import { useSwapStockDefaultToken } from './useSwapStockDefaultToken';
import { useSwapStockMarketWebSocket } from './useSwapStockMarketWebSocket';
import { useSwapStockPayTokens } from './useSwapStockPayTokens';
import { useSwapStockTokenDetail } from './useSwapStockTokenDetail';

export {
  ESwapStockChannelAsyncStatus,
  ESwapStockChannelStage,
  ESwapStockTradeSide,
} from './swapStockChannelUtils';

let stockExecutionTokenSyncSerial = 0;

function nextStockExecutionTokenSyncId() {
  stockExecutionTokenSyncSerial += 1;
  return stockExecutionTokenSyncSerial;
}

function normalizeSelectedStockSwapToken(token: ISwapToken) {
  return token.isStock ? token : { ...token, isStock: true };
}

type ISelectStockSwapTokenOptions = {
  resetReceiveAmount?: boolean;
  tradeSide?: ESwapStockTradeSide;
  // A user pick, as opposed to a default or detail sync; it ends any
  // "Recent trades" attribution.
  manual?: boolean;
};

export function useSwapStockChannel(
  stockSpeedConfig?: ISwapStockSpeedConfig,
  controlledStockToken?: ISwapToken,
  storeName?: EJotaiContextStoreNames,
  historyIntent?: {
    key: string;
    params: ISwapInitParams;
    claim: (key: string) => boolean;
  },
) {
  const locale = useLocaleVariant().toLowerCase();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [stockExecutionTokens] = useSwapStockExecutionTokensAtom();
  const [stockSelectedToken, setStockSelectedToken] =
    useSwapStockSelectedTokenAtom();
  const [fromTokenAmount, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const {
    selectStockExecutionTokens,
    beginStockRecentTokenPairPick,
    markRecentTokenPairSelection,
    endRecentTokenPairAttribution,
  } = useSwapActions().current;
  const { spotCategories, isLoading: marketBasicConfigLoading } =
    useMarketBasicConfig();
  const [swapFromMarketJumpToken] = useSwapFromMarketJumpTokenAtom();
  const [tradeSideState, setTradeSideState] = useState<
    ESwapStockTradeSide | undefined
  >(undefined);
  const [stockTokenState, setStockTokenState] = useState<
    ISwapToken | undefined
  >(undefined);
  const [payTokenState, setPayTokenState] = useState<ISwapToken | undefined>(
    undefined,
  );
  const manualStockPayTokenKeyRef = useRef('');
  const stockTokenSnapshotRef = useRef<ISwapToken | undefined>(undefined);
  const payTokenSnapshotRef = useRef<ISwapToken | undefined>(undefined);
  const renderSerialRef = useRef(0);
  renderSerialRef.current += 1;
  const pendingHistoryRef = useRef<
    | {
        key: string;
        preparedRender: number;
        stockToken: ISwapToken;
        payToken: ISwapToken;
        tradeSide: ESwapStockTradeSide;
      }
    | undefined
  >(undefined);
  // Token-selector metadata is already localized. Keep its locale separate
  // from the persisted token so a cold-start snapshot cannot flash old copy.
  const stockTokenMetadataLocaleRef = useRef<string | undefined>(undefined);

  const selectedTokensStockPair = useMemo(
    () =>
      resolveStockChannelSwapPair({
        fromToken,
        toToken,
      }),
    [fromToken, toToken],
  );
  const executionTokensStockPair = useMemo(
    () =>
      resolveStockChannelSwapPair({
        fromToken: stockExecutionTokens?.fromToken,
        toToken: stockExecutionTokens?.toToken,
      }),
    [stockExecutionTokens?.fromToken, stockExecutionTokens?.toToken],
  );
  const coldStartStockPairRef = useRef<
    | {
        payToken?: ISwapToken;
        stockToken?: ISwapToken;
        tradeSide?: ESwapStockTradeSide;
      }
    | undefined
  >(undefined);
  if (!coldStartStockPairRef.current) {
    const coldStartDisplayTokens =
      getSwapColdStartDisplayTokensFromGlobalSnapshot();
    const coldStartExecutionPair = resolveStockChannelSwapPair({
      fromToken: coldStartDisplayTokens.fromToken,
      toToken: coldStartDisplayTokens.toToken,
    });
    const coldStartStockToken =
      getSwapStockColdStartDisplayTokenFromGlobalSnapshot() ??
      coldStartExecutionPair.stockToken;
    const isExecutionPairForDisplayToken = Boolean(
      !coldStartStockToken ||
      getTokenIdentityKey(coldStartStockToken) ===
        getTokenIdentityKey(coldStartExecutionPair.stockToken),
    );
    coldStartStockPairRef.current = {
      payToken: isExecutionPairForDisplayToken
        ? coldStartExecutionPair.payToken
        : undefined,
      stockToken: coldStartStockToken,
      tradeSide: isExecutionPairForDisplayToken
        ? coldStartExecutionPair.tradeSide
        : undefined,
    };
  }
  const coldStartStockPair = coldStartStockPairRef.current;
  const hasStockExecutionPair = Boolean(
    executionTokensStockPair.stockToken ?? executionTokensStockPair.payToken,
  );
  const stockPair = hasStockExecutionPair
    ? executionTokensStockPair
    : selectedTokensStockPair;
  const tradeSide =
    tradeSideState ??
    stockPair.tradeSide ??
    coldStartStockPair.tradeSide ??
    ESwapStockTradeSide.Buy;
  const isBuySide = tradeSide === ESwapStockTradeSide.Buy;
  const swapPairPayToken = isBuySide ? fromToken : toToken;
  const persistedStockSelectedToken = stockSelectedToken?.isStock
    ? stockSelectedToken
    : undefined;
  const selectedStockToken = resolvePlatformDisplayedStockToken({
    isNative: Boolean(platformEnv.isNative),
    coldStartStockToken: coldStartStockPair.stockToken,
    controlledStockToken,
    persistedStockToken: persistedStockSelectedToken,
    stockPairToken: stockPair.stockToken,
    stockTokenState,
  });
  const selectedStockTokenKey = getTokenIdentityKey(selectedStockToken);
  const selectedStockNetworkId = selectedStockToken?.networkId;
  const selectedStockContractAddress = selectedStockToken?.contractAddress;
  const stockSelected = swapTypeSwitch === ESwapTabSwitchType.STOCK;
  const { result: stockAmountMetadataResult } = usePromiseResult(
    async () => {
      if (
        !stockSelected ||
        !selectedStockNetworkId ||
        !selectedStockContractAddress
      ) {
        return undefined;
      }
      const identity = {
        networkId: selectedStockNetworkId,
        contractAddress: selectedStockContractAddress,
      };
      try {
        // The receiving stock may be absent from the account's holdings.
        const details =
          await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
            ...identity,
            protocol: EProtocolOfExchange.STOCK,
            currency: 'usd',
            throwOnError: true,
          });
        const detail = details?.find((item) =>
          equalTokenNoCaseSensitive({ token1: item, token2: identity }),
        );
        if (
          detail &&
          (detail.balanceMultiplier === undefined ||
            tokenRebaseUtils.isValidBalanceMultiplier(detail.balanceMultiplier))
        ) {
          return {
            key: selectedStockTokenKey,
            ready: true as const,
            balanceMultiplier: detail.balanceMultiplier,
          };
        }
      } catch {
        // Retried on the next poll or focus. A failed lookup supplies no execution metadata.
      }
      return {
        key: selectedStockTokenKey,
        ready: false as const,
        balanceMultiplier: undefined,
      };
    },
    [
      stockSelected,
      selectedStockTokenKey,
      selectedStockNetworkId,
      selectedStockContractAddress,
    ],
    {
      revalidateOnFocus: true,
      pollingInterval: stockSelected ? 15_000 : undefined,
    },
  );
  // Initializing only until the first metadata attempt for the current stock
  // token settles, so a failed lookup does not trap the action button in an
  // infinite spinner or blink on every 15s poll.
  const stockAmountMetadataPending = Boolean(
    stockSelected &&
    selectedStockNetworkId &&
    selectedStockContractAddress &&
    stockAmountMetadataResult?.key !== selectedStockTokenKey,
  );
  const stockAmountMetadataReady = Boolean(
    stockAmountMetadataResult?.key === selectedStockTokenKey &&
    stockAmountMetadataResult.ready,
  );
  const currentStockToken = useMemo(() => {
    const balanceMultiplier = stockAmountMetadataReady
      ? stockAmountMetadataResult?.balanceMultiplier
      : undefined;
    return selectedStockToken &&
      balanceMultiplier !== undefined &&
      !tokenRebaseUtils.equalBalanceMultipliers(
        balanceMultiplier,
        selectedStockToken.balanceMultiplier,
      )
      ? { ...selectedStockToken, balanceMultiplier }
      : selectedStockToken;
  }, [
    selectedStockToken,
    stockAmountMetadataResult?.balanceMultiplier,
    stockAmountMetadataReady,
  ]);
  const currentStockTokenKey = getTokenIdentityKey(currentStockToken);
  const controlledStockTokenKey = getTokenIdentityKey(controlledStockToken);
  const isStockTokenChanging = Boolean(
    controlledStockTokenKey && controlledStockTokenKey !== currentStockTokenKey,
  );
  const swapPairStockPayToken = useMemo(
    () =>
      filterStockPayTokenCandidates(
        swapPairPayToken ? [swapPairPayToken] : [],
      ).find(
        (token) =>
          !currentStockToken?.networkId ||
          token.networkId === currentStockToken.networkId,
      ),
    [currentStockToken?.networkId, swapPairPayToken],
  );
  const stockPairPayToken =
    stockPair.tradeSide === tradeSide &&
    (!currentStockToken?.networkId ||
      stockPair.payToken?.networkId === currentStockToken.networkId)
      ? stockPair.payToken
      : undefined;
  const coldStartStockPairPayToken =
    coldStartStockPair.tradeSide === tradeSide &&
    (!currentStockToken?.networkId ||
      coldStartStockPair.payToken?.networkId === currentStockToken.networkId)
      ? coldStartStockPair.payToken
      : undefined;
  const payTokenStateParams = {
    channelToken: payTokenState,
    coldStartToken: coldStartStockPairPayToken,
    stockPairToken: stockPairPayToken,
    swapPairToken: swapPairStockPayToken,
  };
  const {
    displayToken: stockOwnedPayToken,
    selectionToken: payTokenSelectionSeed,
  } = resolveStockPayTokenState(payTokenStateParams);
  const stockNetworkId = currentStockToken?.networkId ?? '';
  const stockNetworkIdRef = useRef(stockNetworkId);
  useEffect(() => {
    if (stockNetworkIdRef.current === stockNetworkId) {
      return;
    }
    // A pay token is network-scoped. Clear the previous selection as soon as
    // the stock variant changes chain so the pay-token selector can resolve
    // against the new chain's candidates instead of briefly displaying the
    // old USDC/token and its stale popup data.
    stockNetworkIdRef.current = stockNetworkId;
    setPayTokenState(undefined);
    payTokenSnapshotRef.current = undefined;
    manualStockPayTokenKeyRef.current = '';
  }, [stockNetworkId]);
  const {
    displayTokenDetail: cachedStockTokenDetail,
    pending: stockTokenDetailPending,
    perpsInfo: stockPerpsInfo,
    tokenDetail: stockTokenDetail,
  } = useSwapStockTokenDetail({
    token: currentStockToken,
    providerSelectStoreName: stockSelected ? storeName : undefined,
  });
  const { realtimeChartPoint, realtimeTokenDetail: activeStockTokenDetail } =
    useSwapStockMarketWebSocket({
      currentStockToken,
      enabled: !!currentStockTokenKey,
      tokenDetail: stockTokenDetail,
    });
  const displayStockTokenDetail =
    activeStockTokenDetail ?? cachedStockTokenDetail;
  const disableNativePayToken =
    tradeSide === ESwapStockTradeSide.Buy &&
    isOndoStockSource(activeStockTokenDetail?.stock?.source);

  const syncStockExecutionTokens = useCallback(
    async ({
      nextTradeSide = tradeSide,
      stockToken: nextStockToken = stockTokenSnapshotRef.current ??
        currentStockToken,
      payToken,
      metadataReady = false,
    }: {
      nextTradeSide?: ESwapStockTradeSide;
      stockToken?: ISwapToken;
      payToken?: ISwapToken;
      metadataReady?: boolean;
    } = {}) => {
      const candidatePayToken =
        payToken ?? payTokenSnapshotRef.current ?? stockOwnedPayToken;
      // Pay tokens are scoped to the stock network. During a controlled
      // variant switch the callback still closes over the previous render's
      // pay token; never publish that token alongside a stock on another
      // network. The pay-token hook will sync the new network on its next
      // ready transition.
      const nextPayToken =
        nextStockToken?.networkId &&
        candidatePayToken?.networkId &&
        nextStockToken.networkId !== candidatePayToken.networkId
          ? undefined
          : candidatePayToken;
      // The stock channel token is authoritatively the stock side of the trade.
      // Stock metadata (token.stock) loads asynchronously and may be missing at
      // selection time, which left isStock unset and made the history list label
      // the trade as "Swap" instead of Buy/Sell. Flag it here so the recorded
      // execution tokens carry isStock end-to-end.
      const flaggedStockToken =
        nextStockToken && !nextStockToken.isStock
          ? { ...nextStockToken, isStock: true }
          : nextStockToken;
      const nextFromToken =
        nextTradeSide === ESwapStockTradeSide.Buy
          ? nextPayToken
          : flaggedStockToken;
      const nextToToken =
        nextTradeSide === ESwapStockTradeSide.Buy
          ? flaggedStockToken
          : nextPayToken;

      await selectStockExecutionTokens({
        fromToken: nextFromToken,
        toToken: nextToToken,
        clearFromToken:
          nextTradeSide === ESwapStockTradeSide.Buy && !nextPayToken,
        clearToToken:
          nextTradeSide === ESwapStockTradeSide.Sell && !nextPayToken,
        metadataReady,
        syncId: nextStockExecutionTokenSyncId(),
      });
    },
    [
      currentStockToken,
      selectStockExecutionTokens,
      stockOwnedPayToken,
      tradeSide,
    ],
  );

  useEffect(() => {
    if (currentStockToken) {
      stockTokenSnapshotRef.current = currentStockToken;
    }
  }, [currentStockToken]);

  useEffect(() => {
    if (!stockSelectedToken && coldStartStockPair.stockToken) {
      setStockSelectedToken(coldStartStockPair.stockToken);
    }
  }, [
    coldStartStockPair.stockToken,
    setStockSelectedToken,
    stockSelectedToken,
  ]);

  const resetStockTradeAmounts = useCallback(() => {
    setFromTokenAmount({ value: '', isInput: false });
    setToTokenAmount({ value: '', isInput: false });
  }, [setFromTokenAmount, setToTokenAmount]);

  const resetStockTradeReceiveAmount = useCallback(() => {
    setToTokenAmount({ value: '', isInput: false });
  }, [setToTokenAmount]);

  const selectStockSwapToken = useCallback(
    (token: ISwapToken, options?: ISelectStockSwapTokenOptions) => {
      if (options?.manual) {
        endRecentTokenPairAttribution();
      }
      const nextStockToken = normalizeSelectedStockSwapToken(token);
      if (
        shouldResetStockTradeReceiveAmount({
          nextStockToken,
          previousStockToken: stockTokenSnapshotRef.current,
          resetReceiveAmount: options?.resetReceiveAmount,
        })
      ) {
        resetStockTradeReceiveAmount();
      }
      stockTokenMetadataLocaleRef.current = localeRef.current;
      setStockTokenState(nextStockToken);
      setStockSelectedToken(nextStockToken);
      stockTokenSnapshotRef.current = nextStockToken;
      void syncStockExecutionTokens({
        nextTradeSide: options?.tradeSide,
        stockToken: nextStockToken,
      });
    },
    [
      endRecentTokenPairAttribution,
      resetStockTradeReceiveAmount,
      setStockSelectedToken,
      syncStockExecutionTokens,
    ],
  );

  const syncStockTokenDetail = useCallback(
    (tokenDetail: ISwapToken) => {
      const currentToken = stockTokenSnapshotRef.current ?? currentStockToken;
      const nextStockToken = resolveStockExecutionTokenMetadata({
        token: currentToken,
        tokenDetail,
      });
      if (!nextStockToken || nextStockToken === currentToken) {
        return;
      }
      // Controlled Market tokens carry execution metadata only. Do not mark
      // persisted stock labels as current-locale until localized stock detail
      // has actually contributed metadata.
      if (tokenDetail.stock) {
        stockTokenMetadataLocaleRef.current = localeRef.current;
      }
      setStockTokenState(nextStockToken);
      setStockSelectedToken(nextStockToken);
      stockTokenSnapshotRef.current = nextStockToken;
    },
    [currentStockToken, setStockSelectedToken],
  );

  // Market can switch a stock variant in place while the embedded Swap stays
  // mounted. Follow the new execution pair and clear the previous network's
  // pay-token override so the pay-token hook resolves the correct scoped
  // USDC/USDT list and selector state. A resolved metadata update for the same
  // controlled token must also reach the execution channel without resetting
  // the user's receive amount.
  useEffect(() => {
    const nextStockToken = resolveFollowedStockToken({
      isNative: Boolean(platformEnv.isNative),
      controlledStockToken,
      persistedStockToken: persistedStockSelectedToken,
      stockPairToken: stockPair.stockToken,
    });
    const marketEntrySide =
      swapFromMarketJumpToken?.direction === 'from'
        ? ESwapStockTradeSide.Sell
        : ESwapStockTradeSide.Buy;
    const shouldSyncMarketTradeSide = shouldResetStockTradeSideForMarketEntry({
      isStockMarketJump:
        swapFromMarketJumpToken?.type === ESwapTabSwitchType.STOCK &&
        Boolean(swapFromMarketJumpToken.token),
      tradeSide,
      direction: swapFromMarketJumpToken?.direction,
    });
    if (shouldSyncMarketTradeSide) {
      setTradeSideState(marketEntrySide);
    }
    if (!nextStockToken) {
      return;
    }
    if (
      shouldCommitFollowedStockToken({
        displayedStockToken: currentStockToken,
        executionStockToken: hasStockExecutionPair
          ? stockPair.stockToken
          : undefined,
        followedStockToken: nextStockToken,
        stockTokenState,
      })
    ) {
      setPayTokenState(undefined);
      payTokenSnapshotRef.current = undefined;
      manualStockPayTokenKeyRef.current = '';
      selectStockSwapToken(nextStockToken, {
        resetReceiveAmount: true,
        tradeSide: shouldSyncMarketTradeSide ? marketEntrySide : undefined,
      });
      return;
    }
    if (shouldSyncMarketTradeSide) {
      void syncStockExecutionTokens({
        nextTradeSide: marketEntrySide,
        stockToken: nextStockToken,
      });
    }
    if (getTokenIdentityKey(nextStockToken) === currentStockTokenKey) {
      if (
        controlledStockToken &&
        shouldSyncControlledStockTokenMetadata({
          controlledStockToken,
          currentStockToken,
        })
      ) {
        syncStockTokenDetail(controlledStockToken);
      }
    }
  }, [
    controlledStockToken,
    currentStockToken,
    currentStockTokenKey,
    hasStockExecutionPair,
    selectStockSwapToken,
    stockPair.stockToken,
    stockTokenState,
    persistedStockSelectedToken,
    swapFromMarketJumpToken,
    syncStockExecutionTokens,
    syncStockTokenDetail,
    tradeSide,
  ]);

  useEffect(() => {
    const detail = stockTokenDetail;
    // Market status remains live in detail. Only execution metadata advances the quote scope.
    if (currentStockToken && detail?.stock) {
      const currentToken = stockTokenSnapshotRef.current ?? currentStockToken;
      const tokenDetail: ISwapToken = {
        ...currentStockToken,
        networkId: detail.networkId ?? currentStockToken.networkId,
        contractAddress: detail.address,
        decimals: isMarketTokenDecimalsReady(detail)
          ? detail.decimals
          : currentToken.decimals,
        isNative: detail.isNative ?? currentStockToken.isNative,
        isStock: true,
        stock: detail.stock,
      };
      if (
        shouldSyncStockExecutionTokenMetadata({
          token: currentToken,
          tokenDetail,
        })
      ) {
        syncStockTokenDetail(tokenDetail);
      }
    }
  }, [currentStockToken, stockTokenDetail, syncStockTokenDetail]);

  useEffect(() => {
    const handleSwapStockTokenSelected = ({
      token,
      storeName: targetStoreName,
    }: {
      token: ISwapToken;
      storeName: string;
    }) => {
      if (!token?.networkId || targetStoreName !== storeName) {
        return;
      }
      defaultLogger.swap.selectToken.selectToken({
        selectFrom: ESwapSelectTokenSource.NORMAL_SELECT,
        tokenRole: SWAP_STOCK_ANALYTICS_TOKEN_ROLE_STOCK,
        tokenListType: SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
      });
      selectStockSwapToken(token, { resetReceiveAmount: true, manual: true });
    };
    appEventBus.on(
      EAppEventBusNames.SwapStockTokenSelected,
      handleSwapStockTokenSelected,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapStockTokenSelected,
        handleSwapStockTokenSelected,
      );
    };
  }, [selectStockSwapToken, storeName]);

  const {
    defaultStockTokenLoading,
    defaultStockTokenStatus,
    shouldLoadDefaultStockToken,
  } = useSwapStockDefaultToken({
    marketBasicConfigLoading,
    selectStockSwapToken,
    selectedStockTokenKey,
    spotCategories,
  });

  const stockMarketStatus = useMemo<
    IFetchUSMarketStatusResult | undefined
  >(() => {
    if (!activeStockTokenDetail?.stock) {
      return undefined;
    }
    const isOpen = activeStockTokenDetail.stock.isOpen;
    if (typeof isOpen !== 'boolean') {
      return {
        open: true,
        session: 'REGULAR',
        reason: activeStockTokenDetail.stock.description ?? null,
        unavailable: true,
      };
    }
    return {
      open: isOpen === true,
      session: isOpen === true ? 'REGULAR' : 'CLOSED',
      reason: activeStockTokenDetail.stock.description ?? null,
    };
  }, [activeStockTokenDetail?.stock]);

  const selectPayToken = useCallback(
    (token: IToken, manual = true) => {
      if (manual) {
        endRecentTokenPairAttribution();
        manualStockPayTokenKeyRef.current = getTokenIdentityKey(token);
        defaultLogger.swap.selectToken.selectToken({
          selectFrom: ESwapSelectTokenSource.NORMAL_SELECT,
          tokenRole: SWAP_STOCK_ANALYTICS_TOKEN_ROLE_PAY,
          tokenListType: SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_DEFAULT,
        });
      }
      const nextPayToken = token as ISwapToken;
      setPayTokenState(nextPayToken);
      payTokenSnapshotRef.current = nextPayToken;
      void syncStockExecutionTokens({
        payToken: nextPayToken,
      });
    },
    [endRecentTokenPairAttribution, syncStockExecutionTokens],
  );

  const syncPayTokenDetail = useCallback((token: IToken) => {
    // Detail-only refreshes should not rotate the Stock execution token sync id.
    const nextPayToken = token as ISwapToken;
    setPayTokenState(nextPayToken);
    payTokenSnapshotRef.current = nextPayToken;
  }, []);

  const {
    displayPayToken,
    payTokenStatus,
    payTokenOptionsLoading,
    payTokens,
    selectablePayTokens,
    speedConfigReady,
  } = useSwapStockPayTokens({
    currentStockToken,
    currentStockTokenKey,
    disableNativePayToken,
    manualStockPayTokenKeyRef,
    payToken: payTokenSelectionSeed,
    selectPayToken,
    stockNetworkId,
    stockSpeedConfig,
    syncPayTokenDetail,
  });
  const { displayToken: payToken } = resolveStockPayTokenState({
    ...payTokenStateParams,
    liveToken: displayPayToken,
  });

  useEffect(() => {
    if (payToken) {
      payTokenSnapshotRef.current = payToken;
    }
  }, [payToken]);

  const selectStockToken = useCallback(
    (token: IMarketToken) => {
      const nextSwapToken = buildStockSwapTokenFromMarketToken(token);
      if (!nextSwapToken) {
        return;
      }
      defaultLogger.swap.selectToken.selectToken({
        selectFrom: ESwapSelectTokenSource.NORMAL_SELECT,
        tokenRole: SWAP_STOCK_ANALYTICS_TOKEN_ROLE_STOCK,
        tokenListType: SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
      });
      selectStockSwapToken(nextSwapToken, {
        resetReceiveAmount: true,
        manual: true,
      });
    },
    [selectStockSwapToken],
  );

  const switchTradeSide = useCallback(
    async (nextTradeSide: ESwapStockTradeSide) => {
      if (nextTradeSide === tradeSide) {
        return;
      }
      endRecentTokenPairAttribution();
      const executionTokensForSwitch =
        resolveStockExecutionTokensForTradeSideSwitch({
          stockToken: stockTokenSnapshotRef.current ?? currentStockToken,
          payToken: payTokenSnapshotRef.current ?? payToken,
        });
      setTradeSideState(nextTradeSide);
      resetStockTradeAmounts();
      if (!executionTokensForSwitch) {
        return;
      }
      await syncStockExecutionTokens({
        nextTradeSide,
        ...executionTokensForSwitch,
      });
    },
    [
      currentStockToken,
      endRecentTokenPairAttribution,
      payToken,
      resetStockTradeAmounts,
      syncStockExecutionTokens,
      tradeSide,
    ],
  );

  const selectRecentTokenPair = useCallback(
    async ({
      fromToken: pairFromToken,
      toToken: pairToToken,
    }: {
      fromToken: ISwapToken;
      toToken: ISwapToken;
    }) => {
      const generation = beginStockRecentTokenPairPick();
      const isFromTokenPayToken =
        filterStockPayTokenCandidates([pairFromToken]).length > 0;
      const isToTokenPayToken =
        filterStockPayTokenCandidates([pairToToken]).length > 0;
      const shouldUseSellSide =
        Boolean(pairFromToken.isStock) ||
        (!isFromTokenPayToken && isToTokenPayToken);
      const nextTradeSide = shouldUseSellSide
        ? ESwapStockTradeSide.Sell
        : ESwapStockTradeSide.Buy;
      const nextStockToken = normalizeSelectedStockSwapToken(
        shouldUseSellSide ? pairFromToken : pairToToken,
      );
      const nextPayToken = shouldUseSellSide ? pairToToken : pairFromToken;

      resetStockTradeAmounts();
      setTradeSideState(nextTradeSide);
      setStockTokenState(nextStockToken);
      stockTokenMetadataLocaleRef.current = localeRef.current;
      setStockSelectedToken(nextStockToken);
      stockTokenSnapshotRef.current = nextStockToken;
      manualStockPayTokenKeyRef.current = getTokenIdentityKey(nextPayToken);
      setPayTokenState(nextPayToken);
      payTokenSnapshotRef.current = nextPayToken;
      await syncStockExecutionTokens({
        nextTradeSide,
        stockToken: nextStockToken,
        payToken: nextPayToken,
      });
      markRecentTokenPairSelection({ generation });
    },
    [
      beginStockRecentTokenPairPick,
      markRecentTokenPairSelection,
      resetStockTradeAmounts,
      setStockSelectedToken,
      syncStockExecutionTokens,
    ],
  );

  const stockTokenStatus = useMemo(() => {
    if (currentStockToken) {
      return ESwapStockChannelAsyncStatus.Ready;
    }
    if (shouldLoadDefaultStockToken) {
      return defaultStockTokenStatus;
    }
    return ESwapStockChannelAsyncStatus.Empty;
  }, [currentStockToken, defaultStockTokenStatus, shouldLoadDefaultStockToken]);

  const marketStatusStatus = useMemo(() => {
    if (!currentStockTokenKey) {
      return ESwapStockChannelAsyncStatus.Idle;
    }
    if (!activeStockTokenDetail?.stock) {
      // Initializing only until the FIRST result for the current token scope
      // lands (pending). Per-request loading is deliberately excluded: the
      // 10s detail polling would otherwise flip this status on every tick
      // while the detail stays empty (e.g. offline), blinking the
      // unavailable alert and the action button.
      return stockTokenDetailPending
        ? ESwapStockChannelAsyncStatus.Initializing
        : ESwapStockChannelAsyncStatus.Empty;
    }
    if (stockMarketStatus) {
      return ESwapStockChannelAsyncStatus.Ready;
    }
    return ESwapStockChannelAsyncStatus.Empty;
  }, [
    currentStockTokenKey,
    activeStockTokenDetail?.stock,
    stockMarketStatus,
    stockTokenDetailPending,
  ]);

  const channelStage = useMemo(() => {
    if (stockTokenStatus === ESwapStockChannelAsyncStatus.Initializing) {
      return ESwapStockChannelStage.InitializingStock;
    }
    if (stockTokenStatus !== ESwapStockChannelAsyncStatus.Ready) {
      return ESwapStockChannelStage.MissingStock;
    }
    if (marketStatusStatus === ESwapStockChannelAsyncStatus.Initializing) {
      return ESwapStockChannelStage.CheckingMarketStatus;
    }
    if (
      marketStatusStatus !== ESwapStockChannelAsyncStatus.Ready ||
      stockMarketStatus?.unavailable
    ) {
      return ESwapStockChannelStage.MarketUnavailable;
    }
    // A closed market is NOT a blocking stage (OK-58986): quoting proceeds
    // and providers decide whether the token still trades.
    if (payTokenStatus === ESwapStockChannelAsyncStatus.Initializing) {
      return ESwapStockChannelStage.InitializingPayToken;
    }
    if (payTokenStatus !== ESwapStockChannelAsyncStatus.Ready) {
      return ESwapStockChannelStage.MissingPayToken;
    }
    return ESwapStockChannelStage.Ready;
  }, [
    marketStatusStatus,
    payTokenStatus,
    stockMarketStatus?.unavailable,
    stockTokenStatus,
  ]);

  const readyForQuote =
    stockAmountMetadataReady &&
    isStockTradeReadyForQuote({
      currentStockToken,
      marketStatusStatus,
      payToken,
      payTokenStatus,
      stockTokenStatus,
    });

  const hasCurrentLocaleStockMetadata =
    stockTokenMetadataLocaleRef.current === locale;

  useEffect(() => {
    if (!stockSelected) return;
    if (!readyForQuote) {
      if (stockExecutionTokens) {
        void syncStockExecutionTokens({
          payToken,
          stockToken: currentStockToken,
        });
      }
      return;
    }
    const executionTokensToSync = resolveStockExecutionTokensToSync({
      currentFromToken: stockExecutionTokens?.fromToken,
      currentToToken: stockExecutionTokens?.toToken,
      payToken,
      readyForQuote,
      stockToken: currentStockToken,
      tradeSide,
    });
    if (!executionTokensToSync) {
      return;
    }

    void syncStockExecutionTokens({
      payToken,
      stockToken: currentStockToken,
      metadataReady: true,
    });
  }, [
    currentStockToken,
    payToken,
    readyForQuote,
    syncStockExecutionTokens,
    tradeSide,
    stockExecutionTokens,
    stockSelected,
  ]);

  useEffect(() => {
    if (
      !historyIntent ||
      swapTypeSwitch !== ESwapTabSwitchType.STOCK ||
      historyIntent.params.swapTabSwitchType !== ESwapTabSwitchType.STOCK ||
      !historyIntent.claim(historyIntent.key)
    ) {
      return;
    }
    const { importFromToken, importToToken } = historyIntent.params;
    const pair = resolveStockChannelSwapPair({
      fromToken: importFromToken,
      toToken: importToToken,
    });
    pendingHistoryRef.current = undefined;
    endRecentTokenPairAttribution();
    resetStockTradeAmounts();
    if (
      !importFromToken ||
      !importToToken ||
      !pair.stockToken ||
      !pair.payToken ||
      !pair.tradeSide ||
      Boolean(importFromToken.isStock) === Boolean(importToToken.isStock) ||
      importFromToken.networkId !== importToToken.networkId
    ) {
      coldStartStockPairRef.current = {};
      stockTokenSnapshotRef.current = undefined;
      payTokenSnapshotRef.current = undefined;
      manualStockPayTokenKeyRef.current = '';
      setStockTokenState(undefined);
      setStockSelectedToken(undefined);
      setPayTokenState(undefined);
      void selectStockExecutionTokens({
        clearFromToken: true,
        clearToToken: true,
        syncId: nextStockExecutionTokenSyncId(),
      });
      return;
    }

    pendingHistoryRef.current = {
      key: historyIntent.key,
      preparedRender: renderSerialRef.current,
      stockToken: pair.stockToken,
      payToken: pair.payToken,
      tradeSide: pair.tradeSide,
    };
    stockNetworkIdRef.current = pair.stockToken.networkId;
    stockTokenSnapshotRef.current = pair.stockToken;
    payTokenSnapshotRef.current = pair.payToken;
    manualStockPayTokenKeyRef.current = getTokenIdentityKey(pair.payToken);
    stockTokenMetadataLocaleRef.current = undefined;
    setTradeSideState(pair.tradeSide);
    setStockTokenState(pair.stockToken);
    setStockSelectedToken(pair.stockToken);
    setPayTokenState(pair.payToken);
    void selectStockExecutionTokens({
      fromToken: importFromToken,
      toToken: importToToken,
      metadataReady: false,
      syncId: nextStockExecutionTokenSyncId(),
    });
    // selectStockExecutionTokens can restore a previous draft for this pair.
    resetStockTradeAmounts();
  }, [
    endRecentTokenPairAttribution,
    historyIntent,
    resetStockTradeAmounts,
    selectStockExecutionTokens,
    setStockSelectedToken,
    swapTypeSwitch,
  ]);

  useEffect(() => {
    const pending = pendingHistoryRef.current;
    if (!pending) return;
    if (historyIntent?.key !== pending.key) {
      pendingHistoryRef.current = undefined;
      return;
    }
    if (pending.preparedRender === renderSerialRef.current) return;
    if (
      swapTypeSwitch !== ESwapTabSwitchType.STOCK ||
      getTokenIdentityKey(currentStockToken) !==
        getTokenIdentityKey(pending.stockToken) ||
      tradeSide !== pending.tradeSide ||
      getTokenIdentityKey(payTokenState) !==
        getTokenIdentityKey(pending.payToken) ||
      fromTokenAmount.value ||
      fromTokenAmount.isInput
    ) {
      pendingHistoryRef.current = undefined;
      return;
    }
    if (!speedConfigReady || payTokenOptionsLoading) return;
    pendingHistoryRef.current = undefined;
    const selectedPayToken = findTokenFromCandidates({
      candidates: selectablePayTokens,
      token: pending.payToken,
    });
    if (!selectedPayToken) return;
    const from =
      pending.tradeSide === ESwapStockTradeSide.Buy
        ? selectedPayToken
        : pending.stockToken;
    const to =
      pending.tradeSide === ESwapStockTradeSide.Buy
        ? pending.stockToken
        : selectedPayToken;
    void selectStockExecutionTokens({
      fromToken: from,
      toToken: to,
      metadataReady: false,
      syncId: nextStockExecutionTokenSyncId(),
    });
    setFromTokenAmount({
      value: '',
      isInput: false,
    });
  }, [
    currentStockToken,
    fromTokenAmount,
    historyIntent?.key,
    payTokenOptionsLoading,
    payTokenState,
    selectablePayTokens,
    selectStockExecutionTokens,
    setFromTokenAmount,
    speedConfigReady,
    swapTypeSwitch,
    tradeSide,
  ]);

  return useMemo(
    () => ({
      stockTokenStatus,
      marketStatusStatus,
      payTokenStatus,
      channelStage,
      readyForQuote,
      stockAmountMetadataPending,
      tradeSide,
      stockNetworkId,
      stockMarketStatus,
      stockPerpsInfo,
      activeStockTokenDetail,
      displayStockTokenDetail,
      realtimeChartPoint,
      currentStockToken,
      isStockTokenChanging,
      hasCurrentLocaleStockMetadata,
      payToken,
      fromToken,
      toToken,
      payTokens,
      selectablePayTokens,
      defaultStockTokenLoading: !!defaultStockTokenLoading,
      payTokenOptionsLoading: !!payTokenOptionsLoading,
      speedConfigReady,
      disableNativePayToken: !!disableNativePayToken,
      selectStockSwapToken,
      selectStockToken,
      selectPayToken,
      switchTradeSide,
      selectRecentTokenPair,
      syncStockTokenDetail,
    }),
    [
      channelStage,
      currentStockToken,
      isStockTokenChanging,
      hasCurrentLocaleStockMetadata,
      defaultStockTokenLoading,
      fromToken,
      marketStatusStatus,
      payToken,
      payTokenOptionsLoading,
      payTokenStatus,
      payTokens,
      readyForQuote,
      stockAmountMetadataPending,
      realtimeChartPoint,
      selectablePayTokens,
      selectPayToken,
      selectRecentTokenPair,
      selectStockSwapToken,
      selectStockToken,
      syncStockTokenDetail,
      switchTradeSide,
      speedConfigReady,
      activeStockTokenDetail,
      displayStockTokenDetail,
      stockMarketStatus,
      stockNetworkId,
      stockPerpsInfo,
      stockTokenStatus,
      toToken,
      tradeSide,
      disableNativePayToken,
    ],
  );
}

export type IUseSwapStockChannelReturn = ReturnType<typeof useSwapStockChannel>;
