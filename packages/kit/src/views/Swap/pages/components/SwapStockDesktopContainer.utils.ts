import BigNumber from 'bignumber.js';

import { hasSwapCurrentEventProvider } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

import {
  ESwapStockChannelAsyncStatus,
  ESwapStockChannelStage,
  ESwapStockTradeSide,
} from '../../hooks/swapStockChannelUtils';
import { normalizeSwapKLineWalletChartTimestamp } from '../modal/swapKLineChartUtils';

export type IStockChartRange = '1D' | '1W' | '1M' | '1Y';

export const STOCK_CHART_DEFAULT_RANGE: IStockChartRange = '1W';

export const STOCK_DESKTOP_HEADER_SLOT_PROPS = {
  width: '100%',
  alignItems: 'center',
  pt: '$8',
  pb: '$4',
} as const;

export type IStockChartCoinGeckoIdLookupResult = {
  cacheable?: boolean;
  tokenScope: string;
  coinGeckoId?: string;
};

export const STOCK_CHART_RANGE_ITEMS: {
  label: IStockChartRange;
  interval: string;
  seconds: number;
}[] = [
  { label: '1D', interval: '1m', seconds: 24 * 60 * 60 },
  { label: '1W', interval: '1H', seconds: 7 * 24 * 60 * 60 },
  { label: '1M', interval: '4H', seconds: 30 * 24 * 60 * 60 },
  { label: '1Y', interval: '1D', seconds: 365 * 24 * 60 * 60 },
];

export function getStockNetworkLogoUri({
  networkId,
  networkLogoUri,
}: {
  networkId?: string;
  networkLogoUri?: string;
}) {
  if (networkLogoUri) {
    return networkLogoUri;
  }
  return networkId
    ? networkUtils.getLocalNetworkInfo(networkId)?.logoURI
    : undefined;
}

export function getStockChartCoinGeckoIdState({
  lookupResult,
  networkId,
  tokenDetailCoinGeckoId,
  tokenScope,
}: {
  lookupResult?: IStockChartCoinGeckoIdLookupResult;
  networkId?: string;
  tokenDetailCoinGeckoId?: string;
  tokenScope: string;
}) {
  const currentLookupResult =
    lookupResult?.tokenScope === tokenScope ? lookupResult : undefined;
  return {
    coinGeckoId:
      tokenDetailCoinGeckoId || currentLookupResult?.coinGeckoId || undefined,
    isLoading: Boolean(
      networkId && !tokenDetailCoinGeckoId && !currentLookupResult,
    ),
  };
}

export function isStockChartRequestReady({
  chartCacheReady,
  coinGeckoIdLoading,
}: {
  chartCacheReady: boolean;
  coinGeckoIdLoading: boolean;
}) {
  return chartCacheReady && !coinGeckoIdLoading;
}

export function isStockActionChannelInitializing({
  channelStage,
  payTokenStatus,
  stockAmountMetadataPending = false,
  stockTokenStatus,
}: {
  channelStage: ESwapStockChannelStage;
  payTokenStatus: ESwapStockChannelAsyncStatus;
  stockAmountMetadataPending?: boolean;
  stockTokenStatus: ESwapStockChannelAsyncStatus;
}) {
  return (
    stockTokenStatus === ESwapStockChannelAsyncStatus.Initializing ||
    payTokenStatus === ESwapStockChannelAsyncStatus.Initializing ||
    channelStage === ESwapStockChannelStage.CheckingMarketStatus ||
    (channelStage === ESwapStockChannelStage.Ready &&
      stockAmountMetadataPending)
  );
}

export function isStockMarketPanelLoadingStage(
  channelStage: ESwapStockChannelStage,
) {
  return (
    channelStage === ESwapStockChannelStage.InitializingStock ||
    channelStage === ESwapStockChannelStage.CheckingMarketStatus
  );
}

export function shouldDeferStockInitialContent({
  channelStage,
  startedWithoutContent,
}: {
  channelStage: ESwapStockChannelStage;
  startedWithoutContent: boolean;
}) {
  return (
    startedWithoutContent &&
    (isStockMarketPanelLoadingStage(channelStage) ||
      channelStage === ESwapStockChannelStage.InitializingPayToken)
  );
}

export function shouldResetStockTradeQuoteState({
  identityLoading,
  previousIdentityLoading,
}: {
  identityLoading: boolean;
  previousIdentityLoading: boolean;
}) {
  return identityLoading && !previousIdentityLoading;
}

export function shouldShowStockMarketHeaderSkeleton({
  channelStage,
  hasStockIdentity,
}: {
  channelStage: ESwapStockChannelStage;
  hasStockIdentity: boolean;
}) {
  return (
    !hasStockIdentity &&
    channelStage === ESwapStockChannelStage.InitializingStock
  );
}

export function shouldShowStockMarketTokenLabelsSkeleton({
  channelStage,
  hasTokenData,
}: {
  channelStage: ESwapStockChannelStage;
  hasTokenData: boolean;
}) {
  return (
    !hasTokenData &&
    channelStage === ESwapStockChannelStage.CheckingMarketStatus
  );
}

export function getStockMarketTokenSubtitle({
  currentStockSubtitle,
  tokenDetailStockSubtitle,
  tokenDetailStockUnderlyingAssetName,
}: {
  currentStockSubtitle?: string;
  tokenDetailStockSubtitle?: string;
  tokenDetailStockUnderlyingAssetName?: string;
}) {
  if (tokenDetailStockSubtitle?.trim()) {
    return tokenDetailStockSubtitle;
  }
  if (currentStockSubtitle?.trim()) {
    return currentStockSubtitle;
  }
  return tokenDetailStockUnderlyingAssetName?.trim() || undefined;
}

export function shouldShowStockQuoteActionLoading({
  inputAmount,
  quoteEventCompleted,
  quoteRequestMatchesStockTrade,
}: {
  inputAmount: string;
  quoteEventCompleted: boolean;
  quoteRequestMatchesStockTrade: boolean;
}) {
  if (!new BigNumber(inputAmount || 0).gt(0)) {
    return false;
  }

  if (!quoteEventCompleted) {
    return true;
  }

  return !quoteRequestMatchesStockTrade;
}

export function mergeStockChartRealtimePoint({
  baseChartData,
  realtimeChartPoint,
}: {
  baseChartData: IMarketTokenChart;
  realtimeChartPoint?: IMarketTokenChart[number];
}): IMarketTokenChart {
  if (baseChartData.length === 0 || !realtimeChartPoint) {
    return baseChartData;
  }

  const [timestamp, price] = realtimeChartPoint;
  const normalizedTimestamp = normalizeSwapKLineWalletChartTimestamp(timestamp);
  const normalizedPrice = Number(price);
  if (
    !Number.isFinite(normalizedTimestamp) ||
    !Number.isFinite(normalizedPrice)
  ) {
    return baseChartData;
  }

  const pointsByTimestamp = new Map<number, number>();
  for (const [pointTimestamp, pointPrice] of baseChartData) {
    const normalizedPointTimestamp =
      normalizeSwapKLineWalletChartTimestamp(pointTimestamp);
    const normalizedPointPrice = Number(pointPrice);
    if (
      Number.isFinite(normalizedPointTimestamp) &&
      Number.isFinite(normalizedPointPrice)
    ) {
      pointsByTimestamp.set(normalizedPointTimestamp, normalizedPointPrice);
    }
  }
  pointsByTimestamp.set(normalizedTimestamp, normalizedPrice);

  return Array.from(pointsByTimestamp.entries()).toSorted(
    (a, b) => a[0] - b[0],
  );
}

export function getStockChartDisplayState({
  baseChartData,
  isChartStateForCurrentScope,
  isLoading,
  requestStatus,
  realtimeChartPoint,
}: {
  baseChartData: IMarketTokenChart;
  isChartStateForCurrentScope: boolean;
  isLoading?: boolean;
  requestStatus?: 'pending' | 'success' | 'error';
  realtimeChartPoint?: IMarketTokenChart[number];
}) {
  const shouldShowChartError =
    baseChartData.length === 0 &&
    isChartStateForCurrentScope &&
    !isLoading &&
    requestStatus === 'error';
  return {
    chartData: mergeStockChartRealtimePoint({
      baseChartData,
      realtimeChartPoint: isChartStateForCurrentScope
        ? realtimeChartPoint
        : undefined,
    }),
    shouldShowChartError,
    shouldShowChartLoading:
      baseChartData.length === 0 &&
      !shouldShowChartError &&
      (requestStatus === 'pending' ||
        Boolean(isLoading) ||
        !isChartStateForCurrentScope),
  };
}
export function isStockReceivePairSynced({
  fromTokenKey,
  toTokenKey,
  stockTokenKey,
  payTokenKey,
  tradeSide,
}: {
  fromTokenKey?: string;
  toTokenKey?: string;
  stockTokenKey?: string;
  payTokenKey?: string;
  tradeSide: ESwapStockTradeSide;
}) {
  if (!fromTokenKey || !toTokenKey || !stockTokenKey || !payTokenKey) {
    return false;
  }
  return tradeSide === ESwapStockTradeSide.Buy
    ? fromTokenKey === payTokenKey && toTokenKey === stockTokenKey
    : fromTokenKey === stockTokenKey && toTokenKey === payTokenKey;
}

export function getStockReceiveDisplayScope({
  accounts,
  fromAddress,
  toAddress,
  fromTokenKey,
  toTokenKey,
  tradeSide,
  amount,
  currencyId,
}: {
  accounts: (string | undefined)[];
  fromAddress?: string;
  toAddress?: string;
  fromTokenKey?: string;
  toTokenKey?: string;
  tradeSide: ESwapStockTradeSide;
  amount: string;
  currencyId: string;
}): string | undefined {
  if (!fromAddress || !toAddress || !fromTokenKey || !toTokenKey) {
    return undefined;
  }
  return JSON.stringify([
    ...accounts,
    fromAddress,
    toAddress,
    fromTokenKey,
    toTokenKey,
    tradeSide,
    amount,
    currencyId,
  ]);
}

export function isStockReceiveQuoteCurrent({
  quote,
  eventId,
  currentEventProviderKeys,
  matchesAccount,
  matchesTrade,
}: {
  quote?: Pick<IFetchQuoteResult, 'eventId' | 'info'>;
  eventId?: string;
  currentEventProviderKeys: string[];
  matchesAccount: boolean;
  matchesTrade: boolean;
}) {
  return Boolean(
    matchesAccount &&
    matchesTrade &&
    eventId &&
    quote?.eventId === eventId &&
    hasSwapCurrentEventProvider(quote, currentEventProviderKeys),
  );
}

export function shouldInvalidateStockReceiveSnapshot({
  hasPositiveAmount,
  matchesAccount,
  completed,
  shouldRefreshQuote,
  currentEventProviderKeys,
}: {
  hasPositiveAmount: boolean;
  matchesAccount: boolean;
  completed: boolean;
  shouldRefreshQuote: boolean;
  currentEventProviderKeys: string[];
}) {
  return (
    hasPositiveAmount &&
    matchesAccount &&
    completed &&
    shouldRefreshQuote &&
    currentEventProviderKeys.length === 0
  );
}
