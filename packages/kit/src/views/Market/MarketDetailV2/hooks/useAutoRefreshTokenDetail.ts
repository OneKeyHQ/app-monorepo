import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useTokenDetailActions,
  useTokenDetailLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { useMarketAssetTokenDetailAction } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2/marketAssetDetail';
import { useTokenDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useTokenDetail';
import { recordRecentMarketTokenQuote } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/marketRecentTokenQuotes';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';

import { setCurrentTokenLiveData } from '../components/TokenSelector/useLiveTokenOverride';

interface IUseMarketDetailDataProps {
  active?: boolean;
  resumeOnEffectReconnect?: boolean;
  tokenAddress: string;
  networkId: string;
  isNative: boolean;
  skipMarketDataFetch?: boolean;
  marketTokenId?: string;
  marketVariantId?: string;
  marketTokenCategory?: string;
  legacyTokenAddress?: string;
}

function toFiniteNumber(value?: string | number) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Keep live quote mirroring in a leaf so price ticks do not render the page.
export function useSyncMarketCurrentTokenLiveData(enabled = true) {
  const { tokenDetail, networkId } = useTokenDetail();

  useEffect(() => {
    if (!enabled) return;
    if (!tokenDetail || tokenDetail.address === undefined || !networkId) {
      setCurrentTokenLiveData(undefined);
      return;
    }
    const price = toFiniteNumber(tokenDetail.price);
    const quoteUpdatedAt = Math.max(
      toFiniteNumber(tokenDetail.chartPriceUpdatedAt) ?? 0,
      toFiniteNumber(tokenDetail.widgetDetailQuote?.fetchedAt) ?? 0,
      toFiniteNumber(tokenDetail.detailPriceInitializedAt) ?? 0,
      toFiniteNumber(tokenDetail.lastUpdated) ?? 0,
    );
    if (price !== undefined && quoteUpdatedAt >= 1_000_000_000_000) {
      recordRecentMarketTokenQuote(
        {
          networkId,
          address: tokenDetail.address,
          price,
        },
        quoteUpdatedAt,
      );
    }
    const buy = toFiniteNumber(tokenDetail.buy24hCount);
    const sell = toFiniteNumber(tokenDetail.sell24hCount);
    setCurrentTokenLiveData({
      networkId,
      address: tokenDetail.address,
      price,
      change24h: toFiniteNumber(tokenDetail.priceChange24hPercent),
      marketCap: toFiniteNumber(tokenDetail.marketCap),
      liquidity: toFiniteNumber(tokenDetail.liquidity),
      transactions: toFiniteNumber(tokenDetail.trade24hCount),
      uniqueTraders: toFiniteNumber(tokenDetail.uniqueWallet24h),
      holders: toFiniteNumber(tokenDetail.holders),
      turnover: toFiniteNumber(tokenDetail.volume24h),
      walletInfo:
        buy !== undefined || sell !== undefined
          ? { buy: buy ?? 0, sell: sell ?? 0 }
          : undefined,
    });
  }, [enabled, tokenDetail, networkId]);

  useEffect(
    () => () => {
      setCurrentTokenLiveData(undefined);
    },
    [],
  );
}

export function useAutoRefreshTokenDetail(data: IUseMarketDetailDataProps) {
  const active = data.active !== false;
  const { current: tokenDetailActions } = useTokenDetailActions();
  const fetchMarketAssetTokenDetail = useMarketAssetTokenDetailAction();
  const currencyInfo = useCurrency();
  const [isTokenDetailLoading] = useTokenDetailLoadingAtom();
  const isMarketAssetRequest = Boolean(
    data.marketTokenCategory === MARKET_TOP_COINS_CATEGORY_ID &&
    data.marketTokenId,
  );
  const locale = useLocaleVariant().toLowerCase();
  // The response carries currency-converted and localized fields.
  const legacyTokenAddress = isMarketAssetRequest
    ? data.legacyTokenAddress
    : data.tokenAddress;
  const legacyDetailSwrKey =
    active &&
    !data.skipMarketDataFetch &&
    currencyInfo.id &&
    data.networkId &&
    legacyTokenAddress !== undefined &&
    (legacyTokenAddress || data.isNative)
      ? swrKeys.marketTokenDetail({
          networkId: data.networkId,
          tokenAddress:
            normalizeTokenContractAddress({
              networkId: data.networkId,
              contractAddress: legacyTokenAddress,
            }) ?? '',
          currencyId: currencyInfo.id,
          locale,
        })
      : undefined;
  const tokenDetailSwrKey = isMarketAssetRequest
    ? undefined
    : legacyDetailSwrKey;
  const tokenDetailRequestKey = [
    isMarketAssetRequest ? 'asset' : 'token',
    data.marketTokenId ?? '',
    data.marketVariantId ?? '',
    data.networkId,
    data.tokenAddress,
  ]
    .map(encodeURIComponent)
    .join(':');
  const [settledRequestGeneration, setSettledRequestGeneration] =
    useState<number>();
  const requestScopeRef = useRef({ key: '', generation: 0 });
  const activeRequestKey =
    data.skipMarketDataFetch || !active ? '' : tokenDetailRequestKey;
  if (requestScopeRef.current.key !== activeRequestKey) {
    requestScopeRef.current = {
      key: activeRequestKey,
      generation: requestScopeRef.current.generation + 1,
    };
  }
  const requestGeneration = requestScopeRef.current.generation;
  const currentTokenDetailRequestKeyRef = useRef<string | undefined>(undefined);
  currentTokenDetailRequestKeyRef.current =
    data.skipMarketDataFetch || !active ? undefined : tokenDetailRequestKey;
  const successfulMarketAssetDetailRef = useRef<
    | {
        requestKey: string;
        assetDetail: IMarketAssetDetailData;
      }
    | undefined
  >(undefined);

  // Track previous price scope to avoid showing stale token or currency data.
  const prevTokenRef = useRef<
    | {
        tokenAddress: string;
        networkId: string;
        currencyId: string;
        marketTokenId?: string;
        marketVariantId?: string;
        swrKey?: string;
      }
    | undefined
  >(undefined);

  // Clear cached token detail when switching token or display currency.
  // This prevents showing stale data from the previous price scope.
  useLayoutEffect(() => {
    if (!active) return;
    const prevToken = prevTokenRef.current;
    const isTokenChanged =
      prevToken &&
      (prevToken.tokenAddress !== data.tokenAddress ||
        prevToken.networkId !== data.networkId ||
        prevToken.currencyId !== currencyInfo.id ||
        prevToken.marketTokenId !== data.marketTokenId ||
        prevToken.marketVariantId !== data.marketVariantId);
    if (isTokenChanged) {
      // The preview initializer has already checked and transferred the quote
      // for this same-token upgrade, including any native address alias.
      const upgradedLegacyDetail =
        isMarketAssetRequest &&
        legacyDetailSwrKey &&
        prevToken.swrKey === legacyDetailSwrKey;
      if (!upgradedLegacyDetail) {
        tokenDetailActions.setTokenDetail(undefined);
      }
      tokenDetailActions.setTokenDetailWebsocket(undefined);
      tokenDetailActions.setPerpsInfo(undefined);
    }

    // Update ref for next comparison
    prevTokenRef.current = {
      tokenAddress: data.tokenAddress,
      networkId: data.networkId,
      currencyId: currencyInfo.id,
      marketTokenId: data.marketTokenId,
      marketVariantId: data.marketVariantId,
      swrKey: tokenDetailSwrKey,
    };
  }, [
    active,
    currencyInfo.id,
    data.marketTokenId,
    data.marketVariantId,
    data.tokenAddress,
    data.networkId,
    isMarketAssetRequest,
    legacyDetailSwrKey,
    tokenDetailActions,
    tokenDetailSwrKey,
  ]);

  // Set tokenAddress/networkId/isNative synchronously on prop change,
  // not inside the request callback. This prevents stale responses
  // from writing old token identifiers back into atoms after a token switch.
  useLayoutEffect(() => {
    if (!active) return;
    tokenDetailActions.setTokenAddress(data.tokenAddress);
    tokenDetailActions.setNetworkId(data.networkId);
    tokenDetailActions.setIsNative(data.isNative);
  }, [
    active,
    data.tokenAddress,
    data.networkId,
    data.isNative,
    tokenDetailActions,
  ]);

  // Runs after the identity writes above so the seed matches the new token.
  useLayoutEffect(() => {
    if (!tokenDetailSwrKey) return;
    tokenDetailActions.seedTokenDetailFromCache({
      tokenAddress: data.tokenAddress,
      networkId: data.networkId,
      swrKey: tokenDetailSwrKey,
    });
  }, [
    data.networkId,
    data.tokenAddress,
    tokenDetailActions,
    tokenDetailSwrKey,
  ]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const canFetch = Boolean(
      !data.skipMarketDataFetch &&
      currencyInfo.id &&
      data.networkId &&
      (data.tokenAddress || data.isNative),
    );
    if (!canFetch) {
      tokenDetailActions.setTokenDetailLoading(false);
    }
  }, [
    active,
    currencyInfo.id,
    data.isNative,
    data.networkId,
    data.skipMarketDataFetch,
    data.tokenAddress,
    tokenDetailActions,
  ]);

  const { result } = usePromiseResult<
    { requestKey: string; assetDetail: IMarketAssetDetailData } | undefined
  >(
    async () => {
      if (
        !active ||
        data.skipMarketDataFetch ||
        !currencyInfo.id ||
        !data.networkId ||
        (!data.tokenAddress && !data.isNative)
      ) {
        return;
      }
      const isCurrentRequest = () =>
        requestScopeRef.current.generation === requestGeneration &&
        currentTokenDetailRequestKeyRef.current === tokenDetailRequestKey;
      try {
        if (isMarketAssetRequest && data.marketTokenId) {
          try {
            const assetDetail = await fetchMarketAssetTokenDetail({
              assetId: data.marketTokenId,
              variantId: data.marketVariantId,
              tokenAddress: data.tokenAddress,
              networkId: data.networkId,
            });
            if (!isCurrentRequest()) {
              return;
            }
            const requestResult = {
              requestKey: tokenDetailRequestKey,
              assetDetail,
            };
            successfulMarketAssetDetailRef.current = requestResult;
            return requestResult;
          } catch (_error) {
            if (!isCurrentRequest()) {
              return;
            }
            return successfulMarketAssetDetailRef.current?.requestKey ===
              tokenDetailRequestKey
              ? successfulMarketAssetDetailRef.current
              : undefined;
          }
        }
        // Only fetch token detail data; atom identity is set synchronously above
        await tokenDetailActions.fetchTokenDetail(
          data.tokenAddress,
          data.networkId,
          { swrKey: tokenDetailSwrKey },
        );
      } finally {
        if (isCurrentRequest()) {
          setSettledRequestGeneration(requestGeneration);
        }
      }
    },
    [
      active,
      currencyInfo.id,
      data.isNative,
      data.marketTokenId,
      data.marketVariantId,
      data.tokenAddress,
      data.networkId,
      data.skipMarketDataFetch,
      fetchMarketAssetTokenDetail,
      isMarketAssetRequest,
      tokenDetailActions,
      tokenDetailRequestKey,
      tokenDetailSwrKey,
      requestGeneration,
    ],
    {
      undefinedResultIfError: true,
      // Refresh statistics and recover quotes when the chart feed becomes stale.
      // A stable interval also lets retained routes refetch immediately on entry.
      pollingInterval: 6000,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      resumeOnEffectReconnect: data.resumeOnEffectReconnect,
      // Disable focus check to allow data fetching when navigating from Modal to Tab
      // This is needed because when navigating from MarketBannerDetail (Modal) to MarketDetailV2 (Tab),
      // the Modal may still be in the navigation stack, causing isFocused to return false
      checkIsFocused: false,
    },
  );

  const marketAssetDetail =
    !data.skipMarketDataFetch && result?.requestKey === tokenDetailRequestKey
      ? result.assetDetail
      : undefined;

  return {
    marketAssetDetail,
    legacyDetailSwrKey: isMarketAssetRequest ? legacyDetailSwrKey : undefined,
    isInitialTokenDetailPending: Boolean(
      active &&
      !data.skipMarketDataFetch &&
      data.networkId &&
      (data.tokenAddress || data.isNative) &&
      !(isMarketAssetRequest && legacyDetailSwrKey) &&
      settledRequestGeneration !== requestGeneration,
    ),
    isMarketAssetDetailLoading:
      data.marketTokenCategory === MARKET_TOP_COINS_CATEGORY_ID &&
      isTokenDetailLoading,
  };
}
