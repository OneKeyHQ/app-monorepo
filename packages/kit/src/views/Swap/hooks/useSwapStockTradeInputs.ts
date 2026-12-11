import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useSwapAlertsAtom,
  useSwapFromTokenAmountAtom,
  useSwapNativeTokenReserveGasAtom,
  useSwapStockBalanceDisplayCacheAtom,
  useSwapStockFromAccountRefreshAtom,
  useSwapToTokenAmountAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { validateAmountInput } from '@onekeyhq/kit/src/utils/validateAmountInput';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import {
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { parseNetworkId } from '@onekeyhq/shared/src/utils/networkIdUtils';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import { buildSwapSelectedTokensColdStartAccountKey } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import { shouldReserveSwapGas } from '@onekeyhq/shared/src/utils/swapEntryUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  EProtocolOfExchange,
  type IFetchQuoteResult,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapMaxAmountSnapshot,
  getSwapDisplayAmount,
  getSwapDisplayDecimals,
  getSwapDisplayRate,
  getSwapRawInputAmount,
} from '../utils/swapAmountUtils';
import {
  resolveSwapBalanceDisplayCacheEntry,
  updateSwapBalanceDisplayCache,
} from '../utils/swapBalanceDisplayCacheUtils';
import { isSwapBalanceLoadedZero } from '../utils/swapDepositActionUtils';
import {
  calcSwapPercentageStageAmount,
  calcSwapProSliderAvailableBalance,
} from '../utils/swapProAmountSliderUtils';
import { buildSwapRateDifference } from '../utils/swapRateDifferenceUtils';

import {
  type IStockBalanceSnapshot,
  isStockBalanceActionReady,
  isStockBalanceInitializing,
  isStockPayTokenReadyForTradeInput,
  resolveStockBalanceSeed,
  resolveStockBalanceSnapshot,
  resolveStockBalanceViewState,
  resolveStockExecutionTokenMetadata,
  resolveStockTradeInputTokenStatus,
  shouldRenderStockTradeInputSkeleton,
} from './swapStockChannelUtils';
import {
  type IStockResolvedTokenPrice,
  STOCK_PRICE_SOURCE_CURRENCY,
  getStockTokenFiatValue,
  markStockUsdPriceCurrency,
  resolveStockTokenPrice,
  resolveStockTradeTokenPrice,
} from './swapStockFiatValueUtils';
import {
  buildStockTokenDetailsRequestScope,
  runStockPayTokenDetailsRequest,
} from './swapStockPayTokenUtils';
import { isQuoteResultForStockTrade } from './swapStockQuoteUtils';
import {
  ESwapStockChannelAsyncStatus,
  ESwapStockChannelStage,
  ESwapStockTradeSide,
  type IUseSwapStockChannelReturn,
} from './useSwapStockChannel';
import { useSwapStockSelectedBalanceSync } from './useSwapStockSelectedBalanceSync';

import type { useSwapAddressInfo } from './useSwapAccount';

function getNetworkLogoURI(networkId?: string) {
  if (!networkId) {
    return undefined;
  }
  return Object.values(presetNetworksMap).find(
    (network) => network.id === networkId,
  )?.logoURI;
}

function getStockInputTokenIdentityKey(token?: Partial<ISwapToken>) {
  if (!token?.networkId) {
    return '';
  }
  return `${token.networkId}:${token.contractAddress ?? ''}:${
    token.isNative ? 'native' : 'token'
  }`;
}

export function calcSwapStockPercentageAmount({
  balanceParsed,
  isNative,
  reserveGas,
  stage,
}: {
  balanceParsed?: string;
  isNative?: boolean;
  reserveGas?: string | number;
  stage: number;
}): BigNumber {
  return calcSwapProSliderAvailableBalance({
    balanceParsed,
    isNative,
    reserveGas,
  }).multipliedBy(stage / 100);
}

// The amount a stage below 100% fills, in the units the user reads and at the
// precision of the balance they read. 100% goes through the max path instead:
// it must fill the exact balance.
export function calcSwapStockPercentageDisplayAmount({
  balanceParsed,
  isNative,
  reserveGas,
  stage,
  decimals,
  balanceMultiplier,
}: {
  balanceParsed?: string;
  isNative?: boolean;
  reserveGas?: string | number;
  stage: number;
  decimals?: number;
  balanceMultiplier: string | undefined;
}): string | undefined {
  return calcSwapPercentageStageAmount({
    percent: stage,
    availableBalance: calcSwapProSliderAvailableBalance({
      balanceParsed,
      isNative,
      reserveGas,
    }),
    // The balance row shows the full balance, before the gas reserve.
    precisionBalance: new BigNumber(balanceParsed ?? ''),
    decimals,
    balanceMultiplier,
  });
}

function useStockInputTokenBalance({
  enabled,
  refreshOwnedByPayTokenDetails,
  token,
}: {
  enabled: boolean;
  refreshOwnedByPayTokenDetails: boolean;
  token?: ISwapToken;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const [balanceDisplayCache, setBalanceDisplayCache] =
    useSwapStockBalanceDisplayCacheAtom();
  const [refreshKey, setRefreshKey] = useState(0);
  const lastValidBalanceStateRef = useRef<IStockBalanceSnapshot | undefined>(
    undefined,
  );
  const completedBalanceScopeRef = useRef('');
  const currentBalanceScopeRef = useRef('');
  const explicitRevalidationOwnerScopeRef = useRef('');
  const tokenScope = getStockInputTokenIdentityKey(token);
  const balanceAccountKey =
    buildSwapSelectedTokensColdStartAccountKey(activeAccount);
  const hasActiveAccount = Boolean(
    activeAccount?.indexedAccount?.id || activeAccount?.account?.id,
  );
  const tokenNetworkId = token?.networkId ?? '';
  const accountNetworkReady = Boolean(
    !hasActiveAccount || activeAccount?.ready,
  );
  // Key on what the lookup reads: the indexed account and the pay network's
  // global derive type. Not the selector's current account or derive type,
  // which a funding modal on top can switch to another chain.
  const indexedAccountId = activeAccount?.indexedAccount?.id ?? '';
  const lookupAccountId = indexedAccountId
    ? undefined
    : activeAccount?.account?.id;
  const tokenNetworkImpl = tokenNetworkId
    ? parseNetworkId({ networkId: tokenNetworkId }).impl
    : '';
  const [deriveTypeRevision, setDeriveTypeRevision] = useState(0);
  useEffect(() => {
    if (!tokenNetworkImpl) {
      return;
    }
    const onGlobalDeriveTypeUpdate = ({
      networkImpl,
    }: {
      networkImpl: string;
    }) => {
      if (networkImpl === tokenNetworkImpl) {
        setDeriveTypeRevision((value) => value + 1);
      }
    };
    appEventBus.on(
      EAppEventBusNames.GlobalDeriveTypeUpdate,
      onGlobalDeriveTypeUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.GlobalDeriveTypeUpdate,
        onGlobalDeriveTypeUpdate,
      );
    };
  }, [tokenNetworkImpl]);
  const balanceAccountOwner = `${activeAccount?.wallet?.id ?? ''}|${indexedAccountId}|${
    lookupAccountId ?? ''
  }|${deriveTypeRevision}`;
  const balanceOwnerScope = `${tokenScope}:${balanceAccountOwner}`;
  const shouldFetchNetworkAccount = Boolean(
    enabled && tokenNetworkId && hasActiveAccount && accountNetworkReady,
  );
  const networkAccountScope = `${
    shouldFetchNetworkAccount ? '1' : '0'
  }:${tokenNetworkId}:${balanceAccountOwner}`;
  const {
    result: networkAccountState,
    isLoading: networkAccountLoading,
    run: runNetworkAccount,
  } = usePromiseResult(
    async () => {
      if (!shouldFetchNetworkAccount || !tokenNetworkId) {
        return {
          scope: networkAccountScope,
          account: null,
        };
      }
      try {
        const defaultDeriveType =
          await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork({
            networkId: tokenNetworkId,
          });
        const account =
          await backgroundApiProxy.serviceAccount.getNetworkAccount({
            accountId: lookupAccountId,
            indexedAccountId,
            networkId: tokenNetworkId,
            deriveType: defaultDeriveType ?? 'default',
          });
        return {
          scope: networkAccountScope,
          account,
        };
      } catch {
        return {
          scope: networkAccountScope,
          account: null,
        };
      }
    },
    [
      indexedAccountId,
      lookupAccountId,
      networkAccountScope,
      shouldFetchNetworkAccount,
      tokenNetworkId,
    ],
    {
      initResult: {
        scope: '',
        account: null,
      },
      watchLoading: true,
    },
  );
  const networkAccountReady =
    !shouldFetchNetworkAccount ||
    networkAccountState.scope === networkAccountScope;
  const networkAccount =
    shouldFetchNetworkAccount && networkAccountReady
      ? networkAccountState.account
      : null;
  const accountLookupFailed =
    shouldFetchNetworkAccount && networkAccountReady && !networkAccount;
  const seededBalance = resolveStockBalanceSeed({
    hasActiveAccount,
    networkAccountAddress: networkAccount?.address,
    token,
  });
  const balanceScope = `${tokenScope}:${
    networkAccountReady ? 'ready' : 'pending'
  }:${networkAccount?.id ?? ''}:${networkAccount?.address ?? ''}:${refreshKey}`;
  currentBalanceScopeRef.current = balanceScope;
  const shouldWaitForNetworkAccount =
    Boolean(
      enabled && tokenNetworkId && hasActiveAccount && !accountNetworkReady,
    ) ||
    (shouldFetchNetworkAccount && !networkAccountReady);
  const { result: detailState, isLoading: detailLoading } = usePromiseResult(
    async () => {
      const requestScope = balanceScope;
      const completeRequestScope = <T>(result: T) => {
        if (currentBalanceScopeRef.current === requestScope) {
          completedBalanceScopeRef.current = requestScope;
        }
        return {
          ...result,
          ownerScope:
            shouldFetchNetworkAccount && !shouldWaitForNetworkAccount
              ? balanceOwnerScope
              : undefined,
        };
      };
      if (!enabled || !token || shouldWaitForNetworkAccount) {
        return completeRequestScope({
          scope: balanceScope,
          balance: undefined as string | undefined,
          hasAuthoritativeBalance: false,
          tokenDetail: undefined as ISwapToken | undefined,
        });
      }
      if (!networkAccount) {
        return completeRequestScope({
          scope: balanceScope,
          balance: undefined as string | undefined,
          hasAuthoritativeBalance: false,
          tokenDetail: token,
        });
      }
      // A refresh may need to recover the network account first. Consume the
      // explicit revalidation only when the balance request can run.
      const shouldExplicitlyRevalidate =
        explicitRevalidationOwnerScopeRef.current === balanceOwnerScope;
      if (shouldExplicitlyRevalidate) {
        explicitRevalidationOwnerScopeRef.current = '';
      }
      const requestMode =
        shouldExplicitlyRevalidate ||
        (!refreshOwnedByPayTokenDetails &&
          completedBalanceScopeRef.current === requestScope)
          ? 'revalidate'
          : 'dedupe';
      try {
        const details = await runStockPayTokenDetailsRequest({
          mode: requestMode,
          scope: buildStockTokenDetailsRequestScope({
            protocol: EProtocolOfExchange.STOCK,
            networkId: token.networkId,
            contractAddress: token.contractAddress,
            accountId: networkAccount.id,
            accountAddress: networkAccount.address,
            currency: 'usd',
          }),
          request: () =>
            backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              protocol: EProtocolOfExchange.STOCK,
              networkId: token.networkId,
              contractAddress: token.contractAddress,
              accountId: networkAccount.id,
              accountAddress: networkAccount.address,
              currency: 'usd',
              ...(token.balanceMultiplier
                ? { balanceMultiplier: token.balanceMultiplier }
                : {}),
            }),
        });
        const tokenDetail = details?.find((detail) =>
          equalTokenNoCaseSensitive({ token1: detail, token2: token }),
        );
        const authoritativeBalance = tokenDetail?.balanceParsed;
        return completeRequestScope({
          scope: balanceScope,
          balance: authoritativeBalance,
          hasAuthoritativeBalance: authoritativeBalance !== undefined,
          tokenDetail: markStockUsdPriceCurrency(tokenDetail),
        });
      } catch {
        // Publish a settled failure for this scope instead of letting the
        // promise hook retain a previous successful result as authoritative.
        return completeRequestScope({
          scope: balanceScope,
          balance: undefined as string | undefined,
          hasAuthoritativeBalance: false,
          tokenDetail: undefined as ISwapToken | undefined,
        });
      }
    },
    [
      balanceScope,
      balanceOwnerScope,
      enabled,
      networkAccount,
      refreshOwnedByPayTokenDetails,
      shouldFetchNetworkAccount,
      shouldWaitForNetworkAccount,
      token,
    ],
    {
      initResult: {
        scope: '',
        ownerScope: undefined as string | undefined,
        balance: undefined as string | undefined,
        hasAuthoritativeBalance: false,
        tokenDetail: undefined as ISwapToken | undefined,
      },
      watchLoading: enabled,
      revalidateOnFocus: !refreshOwnedByPayTokenDetails,
    },
  );

  // Explicit revalidation of the current token + account: manual refresh, or a
  // settled swap on the sell side. The snapshot below keeps the last figure on
  // screen until the new one lands.
  const refresh = useCallback(() => {
    explicitRevalidationOwnerScopeRef.current = balanceOwnerScope;
    if (accountLookupFailed) {
      if (!networkAccountLoading) {
        void runNetworkAccount();
      }
      return;
    }
    setRefreshKey((value) => value + 1);
  }, [
    accountLookupFailed,
    balanceOwnerScope,
    networkAccountLoading,
    runNetworkAccount,
  ]);

  useEffect(() => {
    if (!enabled || !token?.networkId || refreshOwnedByPayTokenDetails) {
      return;
    }
    const handleSwapHistoryStatusUpdate = ({
      fromToken,
      toToken,
    }: {
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
    }) => {
      if (
        equalTokenNoCaseSensitive({ token1: fromToken, token2: token }) ||
        equalTokenNoCaseSensitive({ token1: toToken, token2: token })
      ) {
        refresh();
      }
    };
    appEventBus.on(
      EAppEventBusNames.SwapTxHistoryStatusUpdate,
      handleSwapHistoryStatusUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapTxHistoryStatusUpdate,
        handleSwapHistoryStatusUpdate,
      );
    };
  }, [enabled, refresh, refreshOwnedByPayTokenDetails, token]);

  const detailResolved = detailState.scope === balanceScope;
  const authoritativeBalance =
    detailResolved && detailState.hasAuthoritativeBalance
      ? detailState.balance
      : undefined;
  const authoritativeTokenDetail =
    authoritativeBalance !== undefined ? detailState.tokenDetail : undefined;
  // A request for the current scope is in flight (including a manual refresh);
  // `settledBalance` keeps the last figure on screen meanwhile.
  const requestPending = Boolean(
    enabled &&
    token &&
    (!detailResolved ||
      (shouldFetchNetworkAccount && networkAccountLoading) ||
      shouldWaitForNetworkAccount ||
      detailLoading),
  );
  const requestSettled = Boolean(enabled && token && !requestPending);
  const balanceState = resolveStockBalanceSnapshot({
    authoritativeBalance,
    authoritativeTokenDetail,
    ownerScope: balanceOwnerScope,
    previousSnapshot: lastValidBalanceStateRef.current,
    requestSettled,
    seededBalance: enabled ? seededBalance : undefined,
    seededTokenDetail: enabled ? token : undefined,
  });
  if (balanceState) {
    lastValidBalanceStateRef.current = balanceState;
  }
  const cachedDisplayBalance = resolveSwapBalanceDisplayCacheEntry({
    accountAddress: networkAccount?.address,
    accountKey: balanceAccountKey,
    cache: balanceDisplayCache,
    token,
  })?.balance;
  const balanceViewState = resolveStockBalanceViewState({
    authoritativeBalance,
    balanceSnapshot: balanceState,
    cachedDisplayBalance,
  });

  useEffect(() => {
    if (
      !detailResolved ||
      !detailState.hasAuthoritativeBalance ||
      detailState.balance === undefined ||
      !networkAccount?.address ||
      !token
    ) {
      return;
    }
    setBalanceDisplayCache((cache) =>
      updateSwapBalanceDisplayCache({
        accountAddress: networkAccount.address,
        accountKey: balanceAccountKey,
        balance: detailState.balance,
        cache,
        token,
      }),
    );
  }, [
    balanceAccountKey,
    detailResolved,
    detailState.balance,
    detailState.hasAuthoritativeBalance,
    networkAccount?.address,
    setBalanceDisplayCache,
    token,
  ]);

  return {
    retryAvailable:
      accountLookupFailed ||
      (shouldFetchNetworkAccount &&
        networkAccountReady &&
        detailState.ownerScope === balanceOwnerScope &&
        !detailState.hasAuthoritativeBalance),
    authoritativeTokenDetail,
    accountAddress: networkAccount?.address,
    accountId: networkAccount?.id,
    balance: balanceViewState.balance,
    displayBalance: balanceViewState.displayBalance,
    ownerScope: balanceOwnerScope,
    refresh,
    refreshing: requestPending,
    // Authoritative when resolved, otherwise the figure carried over from the
    // previous snapshot (same token + account) or seeded from the token.
    settledBalance: balanceState?.balance,
    settledBalanceUnverified: balanceState?.unverified ?? false,
    tokenDetail: balanceViewState.tokenDetail,
    loading: isStockBalanceInitializing({
      balance: balanceViewState.displayBalance,
      requestPending,
    }),
  };
}

export function useSwapStockEstimatedReceiveState({
  forceHideQuote,
  inputTokenPrice,
  quoteResult,
  quoteLoading,
  quoteEventFetching,
  stockChannel,
}: {
  forceHideQuote?: boolean;
  inputTokenPrice?: IStockResolvedTokenPrice;
  quoteResult?: IFetchQuoteResult;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  stockChannel: IUseSwapStockChannelReturn;
}) {
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [toTokenAmount, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const [isReceiveTokenPopoverOpen, setIsReceiveTokenPopoverOpen] =
    useState(false);
  const { selectPayToken } = stockChannel;
  const receiveToken =
    stockChannel.tradeSide === ESwapStockTradeSide.Buy
      ? stockChannel.currentStockToken
      : stockChannel.payToken;
  const sendToken =
    stockChannel.tradeSide === ESwapStockTradeSide.Buy
      ? stockChannel.payToken
      : stockChannel.currentStockToken;
  const quoteMatchesStockTrade = useMemo(
    () =>
      !forceHideQuote &&
      isQuoteResultForStockTrade({
        quoteResult,
        receiveToken,
        sendAmount: fromTokenAmount.value,
        sendToken,
      }),
    [
      forceHideQuote,
      fromTokenAmount.value,
      quoteResult,
      receiveToken,
      sendToken,
    ],
  );
  const quoteToAmount =
    quoteMatchesStockTrade && quoteResult?.toAmount
      ? (getSwapDisplayAmount(
          quoteResult.toAmount,
          receiveToken?.balanceMultiplier,
        ) ?? '')
      : '';
  const receiveAmount =
    quoteToAmount ||
    (!quoteResult && !forceHideQuote ? toTokenAmount.value : '');
  const isStockTradeChannelInitializing =
    stockChannel.isStockTokenChanging ||
    stockChannel.channelStage === ESwapStockChannelStage.InitializingStock ||
    stockChannel.channelStage === ESwapStockChannelStage.CheckingMarketStatus ||
    stockChannel.channelStage === ESwapStockChannelStage.InitializingPayToken;
  const isLoading =
    quoteLoading || quoteEventFetching || isStockTradeChannelInitializing;
  const isSellSide = stockChannel.tradeSide === ESwapStockTradeSide.Sell;
  const canSelectReceiveToken =
    isSellSide && stockChannel.selectablePayTokens.length > 1 && !isLoading;
  const currencySymbol =
    currencyMap[settingsPersistAtom.currencyInfo.id]?.unit ??
    currencyMap[STOCK_PRICE_SOURCE_CURRENCY]?.unit ??
    settingsPersistAtom.currencyInfo.symbol;
  const receiveTokenPrice = resolveStockTradeTokenPrice({
    token: receiveToken,
    quoteToken: quoteMatchesStockTrade ? quoteResult?.toTokenInfo : undefined,
    stockTokenDetail: stockChannel.activeStockTokenDetail,
  });
  const receiveFiatValue = useMemo(() => {
    return getStockTokenFiatValue({
      amount: receiveAmount,
      tokenPrice: receiveTokenPrice,
      targetCurrency: settingsPersistAtom.currencyInfo.id,
      currencyMap,
    });
  }, [
    currencyMap,
    receiveAmount,
    receiveTokenPrice,
    settingsPersistAtom.currencyInfo.id,
  ]);
  const rateDifference = useMemo(() => {
    if (!quoteMatchesStockTrade) {
      return undefined;
    }
    const fromTokenPrice =
      inputTokenPrice ??
      resolveStockTradeTokenPrice({
        token: sendToken,
        quoteToken: quoteResult?.fromTokenInfo,
        stockTokenDetail: stockChannel.activeStockTokenDetail,
      });
    return buildSwapRateDifference({
      fromTokenPrice: fromTokenPrice?.price,
      toTokenPrice: receiveTokenPrice?.price,
      fromTokenCurrency: fromTokenPrice?.currency,
      toTokenCurrency: receiveTokenPrice?.currency,
      currencyMap,
      instantRate: getSwapDisplayRate(
        quoteResult?.instantRate ?? '',
        sendToken?.balanceMultiplier,
        receiveToken?.balanceMultiplier,
      ),
      strictCurrencyConversion: true,
    });
  }, [
    currencyMap,
    inputTokenPrice,
    quoteMatchesStockTrade,
    quoteResult?.fromTokenInfo,
    quoteResult?.instantRate,
    receiveToken?.balanceMultiplier,
    receiveTokenPrice,
    sendToken,
    stockChannel.activeStockTokenDetail,
  ]);
  const onReceiveTokenPress = useCallback(
    (token: IToken) => {
      setIsReceiveTokenPopoverOpen(false);
      selectPayToken(token);
    },
    [selectPayToken],
  );

  useEffect(() => {
    if (
      !quoteToAmount ||
      (toTokenAmount.value === quoteToAmount && !toTokenAmount.isInput)
    ) {
      return;
    }
    setToTokenAmount({ value: quoteToAmount, isInput: false });
  }, [
    quoteToAmount,
    setToTokenAmount,
    toTokenAmount.isInput,
    toTokenAmount.value,
  ]);
  useEffect(() => {
    if (!canSelectReceiveToken && isReceiveTokenPopoverOpen) {
      setIsReceiveTokenPopoverOpen(false);
    }
  }, [canSelectReceiveToken, isReceiveTokenPopoverOpen]);

  return {
    canSelectReceiveToken,
    currencySymbol,
    isLoading,
    isSellSide,
    isReceiveTokenPopoverOpen,
    onReceiveTokenPress,
    quoteMatchesStockTrade,
    rateDifference,
    receiveAmount,
    receiveFiatValue,
    receiveToken,
    receiveTokenPrice,
    setIsReceiveTokenPopoverOpen,
  };
}

export function useSwapStockAmountInputState({
  stockChannel,
  fromAddressInfo,
}: {
  stockChannel: IUseSwapStockChannelReturn;
  fromAddressInfo: Pick<
    ReturnType<typeof useSwapAddressInfo>,
    | 'address'
    | 'isRecipientValidationReady'
    | 'networkId'
    | 'targetNetworkAccountResolveKey'
  >;
}) {
  const intl = useIntl();
  const [fromTokenAmount, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setSwapAlerts] = useSwapAlertsAtom();
  const [swapNativeTokenReserveGas] = useSwapNativeTokenReserveGasAtom();
  const [stockFromAccountRefresh, setStockFromAccountRefresh] =
    useSwapStockFromAccountRefreshAtom();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const {
    currentStockToken,
    payToken,
    payTokenStatus,
    payTokens,
    selectablePayTokens,
    payTokenOptionsLoading,
    disableNativePayToken,
    selectPayToken,
    stockTokenStatus,
    syncStockTokenDetail,
    tradeSide,
  } = stockChannel;
  const isBuySide = tradeSide === ESwapStockTradeSide.Buy;
  const inputToken = isBuySide ? payToken : currentStockToken;
  const inputTokenStatus = resolveStockTradeInputTokenStatus({
    isBuySide,
    payTokenStatus,
    stockTokenStatus,
  });
  const inputTokenVisible = Boolean(inputToken);
  const stockIdentityReady =
    stockTokenStatus === ESwapStockChannelAsyncStatus.Ready;
  const payTokenReady = isStockPayTokenReadyForTradeInput({
    payToken,
    payTokenStatus,
    selectablePayTokens,
    stockIdentityReady,
  });
  const inputTokenReady = isBuySide
    ? payTokenReady
    : stockIdentityReady && inputTokenVisible;
  const isStockTradeChannelInitializing =
    stockChannel.isStockTokenChanging ||
    stockChannel.channelStage === ESwapStockChannelStage.InitializingStock ||
    stockChannel.channelStage === ESwapStockChannelStage.InitializingPayToken;
  const stockInputTokenBalance = useStockInputTokenBalance({
    enabled: inputTokenReady,
    refreshOwnedByPayTokenDetails: isBuySide,
    token: inputToken,
  });
  const authoritativeStockInputToken = isBuySide
    ? undefined
    : resolveStockExecutionTokenMetadata({
        token: inputToken,
        tokenDetail: stockInputTokenBalance.authoritativeTokenDetail,
      });
  const balanceActionsReady = isStockBalanceActionReady({
    authoritativeBalance: stockInputTokenBalance.balance,
    authoritativeStockToken: authoritativeStockInputToken,
    isBuySide,
  });
  const amountInputToken = authoritativeStockInputToken ?? inputToken;
  const resolvedInputTokenBalance = stockInputTokenBalance.balance ?? '0';
  // The settled figure (kept while a refresh is in flight) decides the zero
  // verdict, so the refresh control never flips back to Max mid-refresh; it
  // turns Max into a balance refresh exactly like the Swap page (OK-63470).
  const isBalanceLoadedZero =
    Boolean(inputToken) &&
    isSwapBalanceLoadedZero(stockInputTokenBalance.settledBalance);
  const senderRetryScope =
    inputTokenReady &&
    !fromAddressInfo.address &&
    fromAddressInfo.networkId === inputToken?.networkId
      ? fromAddressInfo.targetNetworkAccountResolveKey
      : undefined;
  const senderRetryRequested = Boolean(
    senderRetryScope && stockFromAccountRefresh?.scopeKey === senderRetryScope,
  );
  const balanceRetryAvailable =
    stockInputTokenBalance.retryAvailable ||
    Boolean(
      senderRetryScope &&
      (fromAddressInfo.isRecipientValidationReady || senderRetryRequested),
    );
  const balanceRefreshing =
    stockInputTokenBalance.refreshing ||
    (senderRetryRequested && !fromAddressInfo.isRecipientValidationReady);
  const { refresh: refreshBalance } = stockInputTokenBalance;
  const onBalanceRefreshPress = useCallback(() => {
    if (senderRetryScope) {
      setStockFromAccountRefresh((previous) => ({
        scopeKey: senderRetryScope,
        revision: (previous?.revision ?? 0) + 1,
      }));
    }
    refreshBalance();
  }, [refreshBalance, senderRetryScope, setStockFromAccountRefresh]);
  const shouldReserveInputGas = shouldReserveSwapGas(inputToken);
  const reserveGas = useMemo(() => {
    if (!inputToken?.networkId || !shouldReserveInputGas) {
      return undefined;
    }
    return swapNativeTokenReserveGas.find(
      (item) => item.networkId === inputToken.networkId,
    )?.reserveGas;
  }, [shouldReserveInputGas, inputToken?.networkId, swapNativeTokenReserveGas]);
  const displayBalance = stockInputTokenBalance.displayBalance
    ? (getSwapDisplayAmount(
        stockInputTokenBalance.displayBalance,
        amountInputToken?.balanceMultiplier,
      ) ?? '--')
    : '--';
  const inputTokenNetworkLogoURI =
    inputToken?.networkLogoURI ?? getNetworkLogoURI(inputToken?.networkId);
  const inputTokenPrice =
    resolveStockTokenPrice({
      token: stockInputTokenBalance.tokenDetail,
      fallbackCurrency: STOCK_PRICE_SOURCE_CURRENCY,
    }) ??
    resolveStockTradeTokenPrice({
      token: inputToken,
      stockTokenDetail: stockChannel.activeStockTokenDetail,
    });
  const amountFiatValue = useMemo(() => {
    return getStockTokenFiatValue({
      amount: fromTokenAmount.value,
      tokenPrice: inputTokenPrice,
      targetCurrency: settingsPersistAtom.currencyInfo.id,
      currencyMap,
    });
  }, [
    currencyMap,
    fromTokenAmount.value,
    inputTokenPrice,
    settingsPersistAtom.currencyInfo.id,
  ]);
  const currencySymbol =
    currencyMap[settingsPersistAtom.currencyInfo.id]?.unit ??
    currencyMap[STOCK_PRICE_SOURCE_CURRENCY]?.unit ??
    settingsPersistAtom.currencyInfo.symbol;
  const onAmountChange = useCallback(
    (value: string) => {
      if (
        validateAmountInput(
          value,
          getSwapDisplayDecimals(
            amountInputToken?.decimals,
            amountInputToken?.balanceMultiplier,
          ),
        )
      ) {
        setSwapAlerts({
          quoteId: '',
          states: [],
        });
        setFromTokenAmount({
          value,
          isInput: true,
        });
      }
    },
    [
      amountInputToken?.decimals,
      amountInputToken?.balanceMultiplier,
      setFromTokenAmount,
      setSwapAlerts,
    ],
  );
  const setInputAmount = useCallback(
    (amount: BigNumber, isMax = false) => {
      if (!amountInputToken || !amount.isFinite() || amount.isNaN()) {
        return;
      }
      const rawAmount = amount
        .decimalPlaces(amountInputToken.decimals, BigNumber.ROUND_DOWN)
        .toFixed();
      const maxAmountSnapshot = isMax
        ? buildSwapMaxAmountSnapshot({
            rawAmount,
            token: amountInputToken,
            accountId: stockInputTokenBalance.accountId,
            accountAddress: stockInputTokenBalance.accountAddress,
          })
        : undefined;
      if (isMax && !maxAmountSnapshot) return;
      const amountValue =
        maxAmountSnapshot?.displayAmount ??
        getSwapDisplayAmount(rawAmount, amountInputToken.balanceMultiplier);
      if (!amountValue) {
        return;
      }
      setSwapAlerts({
        quoteId: '',
        states: [],
      });
      setFromTokenAmount({
        value: amountValue,
        isInput: true,
        maxAmountSnapshot,
      });
    },
    [
      amountInputToken,
      stockInputTokenBalance.accountAddress,
      stockInputTokenBalance.accountId,
      setFromTokenAmount,
      setSwapAlerts,
    ],
  );
  useEffect(() => {
    if (!authoritativeStockInputToken) {
      return;
    }
    syncStockTokenDetail(authoritativeStockInputToken);
  }, [authoritativeStockInputToken, syncStockTokenDetail]);
  const onBalanceMaxPress = useCallback(() => {
    if (!balanceActionsReady) {
      return;
    }
    if (authoritativeStockInputToken) {
      syncStockTokenDetail(authoritativeStockInputToken);
    }
    const balanceBN = new BigNumber(resolvedInputTokenBalance);
    let maxAmount = balanceBN;
    if (shouldReserveInputGas) {
      const reserveGasBN = new BigNumber(reserveGas ?? '');
      if (reserveGasBN.isFinite() && reserveGasBN.gt(0)) {
        maxAmount = BigNumber.max(0, balanceBN.minus(reserveGasBN));
      }
      const reserveGasFormatted = reserveGas
        ? numberFormat(reserveGas.toString(), {
            formatter: 'balance',
            formatterOptions: { tokenSymbol: inputToken?.symbol },
          })
        : undefined;
      Toast.message({
        title: intl.formatMessage(
          {
            id: reserveGasFormatted
              ? ETranslations.swap_native_token_max_tip_already
              : ETranslations.swap_native_token_max_tip,
          },
          { num_token: reserveGasFormatted },
        ),
      });
    }
    setInputAmount(maxAmount, true);
  }, [
    authoritativeStockInputToken,
    balanceActionsReady,
    shouldReserveInputGas,
    inputToken?.symbol,
    intl,
    reserveGas,
    resolvedInputTokenBalance,
    setInputAmount,
    syncStockTokenDetail,
  ]);
  const onSelectPercentageStage = useCallback(
    (stage: number) => {
      if (!balanceActionsReady) {
        return;
      }
      if (authoritativeStockInputToken) {
        syncStockTokenDetail(authoritativeStockInputToken);
      }
      if (stage === 100) {
        setInputAmount(
          calcSwapStockPercentageAmount({
            balanceParsed: resolvedInputTokenBalance,
            isNative: shouldReserveInputGas,
            reserveGas,
            stage,
          }),
          true,
        );
        return;
      }
      if (!amountInputToken) {
        return;
      }
      const displayAmount = calcSwapStockPercentageDisplayAmount({
        balanceParsed: resolvedInputTokenBalance,
        isNative: shouldReserveInputGas,
        reserveGas,
        stage,
        decimals: amountInputToken.decimals,
        balanceMultiplier: amountInputToken.balanceMultiplier,
      });
      if (displayAmount === undefined) {
        return;
      }
      setSwapAlerts({
        quoteId: '',
        states: [],
      });
      setFromTokenAmount({
        value: displayAmount,
        isInput: true,
      });
    },
    [
      amountInputToken,
      authoritativeStockInputToken,
      balanceActionsReady,
      shouldReserveInputGas,
      reserveGas,
      resolvedInputTokenBalance,
      setFromTokenAmount,
      setInputAmount,
      setSwapAlerts,
      syncStockTokenDetail,
    ],
  );
  const hasBalanceError = useMemo(() => {
    if (!isBuySide || !inputToken) {
      return false;
    }
    if (stockInputTokenBalance.settledBalance === undefined) {
      return false;
    }
    const balanceBN = new BigNumber(stockInputTokenBalance.settledBalance);
    const amountBN = new BigNumber(
      getSwapRawInputAmount(fromTokenAmount.value ?? '0', inputToken, 'down') ??
        'NaN',
    );
    if (
      balanceBN.isNaN() ||
      amountBN.isNaN() ||
      !balanceBN.isFinite() ||
      !amountBN.isFinite()
    ) {
      return false;
    }
    return amountBN.gt(balanceBN);
  }, [
    fromTokenAmount.value,
    inputToken,
    isBuySide,
    stockInputTokenBalance.settledBalance,
  ]);

  // Keep the retained figure visible during refresh, but publish it to the
  // action state only while it remains verified for the current owner.
  useSwapStockSelectedBalanceSync({
    balance: stockInputTokenBalance.settledBalance,
    balanceVerified: !stockInputTokenBalance.settledBalanceUnverified,
    enabled: inputTokenReady,
    ownerScope: stockInputTokenBalance.ownerScope,
  });

  return {
    amountFiatValue,
    inputTokenPrice,
    reviewFromToken:
      amountInputToken && inputTokenPrice
        ? { ...amountInputToken, ...inputTokenPrice }
        : undefined,
    balanceActionsReady,
    // The account address the shown balance belongs to.
    balanceAccountAddress: stockInputTokenBalance.accountAddress,
    balanceRetryAvailable,
    balanceLoading: stockInputTokenBalance.loading,
    balanceRefreshing,
    currencySymbol,
    disableNativePayToken,
    displayBalance,
    hasBalanceError,
    inputToken: amountInputToken,
    inputTokenNetworkLogoURI,
    inputValue: fromTokenAmount.value,
    isBalanceLoadedZero,
    isBuySide,
    onBalanceMaxPress,
    onBalanceRefreshPress,
    onAmountChange,
    onSelectPercentageStage,
    payToken,
    payTokenOptionsLoading,
    payTokens,
    selectablePayTokens,
    selectPayToken,
    shouldRenderSkeleton:
      isStockTradeChannelInitializing ||
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus,
        inputTokenReady,
        inputTokenVisible,
        isBuySide,
      }),
  };
}
