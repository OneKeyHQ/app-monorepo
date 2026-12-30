import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  HeightTransition,
  Icon,
  IconButton,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  getSharedButtonStyles,
  rootNavigationRef,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListLoading } from '@onekeyhq/kit/src/components/Loading';
import { Token } from '@onekeyhq/kit/src/components/Token';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EWatchlistFrom } from '@onekeyhq/shared/src/logger/scopes/dex';
import {
  EMarketHomeEntrySource,
  markMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getTokenSubtitle } from '@onekeyhq/shared/src/utils/perpsUtils';
import { isMarketXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketListingWatchlistQuote,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type {
  IMarketPerpsTokenFromServer,
  IMarketTokenListItem,
} from '@onekeyhq/shared/types/marketV2';

import {
  useMarketBasicConfig,
  useNavigateToMarketTab,
  usePerpsNavigation,
} from '../../../Market/hooks';
import { CategorySelector } from '../../../Market/MarketHomeV2/components/CategorySelector';
import { getNativeTokenInfo } from '../../../Market/MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers';
import { useMarketTopCoinResolver } from '../../../Market/MarketHomeV2/components/MarketTopCoinsList/hooks/useMarketTopCoins';
import { EMarketHomeTab } from '../../../Market/MarketHomeV2/types';
import { getRecommendTokenNetworkId } from '../../../Market/utils/getRecommendTokenNetworkId';
import {
  copyRecommendListingIds,
  mapRecommendTokensToWatchlistItems,
} from '../../../Market/utils/mapRecommendTokensToWatchlistItems';
import { openOrReplaceMarketDetailRoute } from '../../../Market/utils/marketDetailNavigation';
import { orderSelectedRecommendTokens } from '../../../Market/utils/orderSelectedRecommendTokens';
import { RichBlock } from '../RichBlock/RichBlock';

import {
  DEFAULT_MARKET_CATEGORY_ID,
  DEFAULT_SPOT_CATEGORIES,
  FAVORITES_CATEGORY_ID,
  HOME_MARKET_CATEGORY_REQUEST_LIMIT,
  HOME_PERPS_HOT_CATEGORY_ID,
  HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
} from './constants';
import {
  MarketCategoryTokenList,
  PopularTradingTokenListRows,
} from './MarketCategoryTokenList';
import {
  HOME_MARKET_TABLE_ROW_MIN_HEIGHT,
  renderPopularTradingStockBadges,
} from './metricColumns';
import { useHomeMarketCategoryTokens } from './useHomeMarketCategoryTokens';
import {
  buildHomeMarketCategories,
  buildHomeRecommendAddSortIndexes,
  getMarketTokenDisplayMarketCap,
  getMarketTokenDisplayPrice,
  getMarketTokenDisplayPriceChange24h,
  getMarketTokenDisplayVolume24h,
  getTokenKey,
  mapMarketPerpsTokenToDisplay,
  shouldShowHomeRecommendCards,
} from './utils';

import type { IFavoriteTokenDisplay } from './types';
import type { IMarketCategoryItem } from '../../../Market/MarketHomeV2/types';

const HOME_FAVORITE_MAX_BACKFILL_PASSES = 5;

function hasValidHomeDisplayQuote(
  token: IFavoriteTokenDisplay | undefined,
): token is IFavoriteTokenDisplay {
  return Boolean(token && Number.isFinite(token.price));
}

function isConfirmedMissingHomeListingError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as {
      httpStatusCode?: unknown;
      status?: unknown;
      response?: { status?: unknown };
    };
    return (
      candidate.httpStatusCode === 404 ||
      candidate.status === 404 ||
      candidate.response?.status === 404
    );
  }
  return false;
}

async function fetchHomeAssetListingQuotes(
  assetTargets: IMarketWatchListItemV2[],
): Promise<{
  quoteMap: Map<string, IMarketListingWatchlistQuote>;
  failedKeys: Set<string>;
}> {
  const quoteMap = new Map<string, IMarketListingWatchlistQuote>();
  const failedKeys = new Set<string>();
  if (assetTargets.length === 0) return { quoteMap, failedKeys };
  if (
    typeof backgroundApiProxy.serviceMarketV2
      .fetchMarketListingWatchlistQuoteResults === 'function'
  ) {
    const results =
      await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuoteResults(
        assetTargets,
      );
    assetTargets.forEach((item, index) => {
      const key = getMarketWatchlistKey(item);
      const entry = results[index];
      if (entry?.quote) {
        quoteMap.set(key, entry.quote);
      } else if (entry?.failed) {
        failedKeys.add(key);
      }
    });
    return { quoteMap, failedKeys };
  }
  const results = await Promise.all(
    assetTargets.map(async (item) => {
      try {
        const quote =
          await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuote(
            item,
          );
        return { quote, failed: false };
      } catch (error) {
        return {
          quote: undefined,
          failed: !isConfirmedMissingHomeListingError(error),
        };
      }
    }),
  );
  assetTargets.forEach((item, index) => {
    const key = getMarketWatchlistKey(item);
    const entry = results[index];
    if (entry?.quote) {
      quoteMap.set(key, entry.quote);
    } else if (entry?.failed) {
      failedKeys.add(key);
    }
  });
  return { quoteMap, failedKeys };
}

async function fetchHomeStockListingQuotes(
  stockTargets: IMarketWatchListItemV2[],
): Promise<Map<string, IMarketListingWatchlistQuote>> {
  const stockQuoteMap = new Map<string, IMarketListingWatchlistQuote>();
  if (stockTargets.length === 0) return stockQuoteMap;
  if (
    typeof backgroundApiProxy.serviceMarketV2.fetchMarketStockBatch ===
    'function'
  ) {
    const stockIds = Array.from(
      new Set(
        stockTargets.map((item) => item.stockId?.trim() ?? '').filter(Boolean),
      ),
    );
    if (stockIds.length === 0) return stockQuoteMap;
    const stocks =
      await backgroundApiProxy.serviceMarketV2.fetchMarketStockBatch({
        stockIds,
      });
    stocks.forEach((stock) => {
      stockQuoteMap.set(stock.stockId.toUpperCase(), stock);
    });
    return stockQuoteMap;
  }
  const quotes =
    typeof backgroundApiProxy.serviceMarketV2
      .fetchMarketListingWatchlistQuotes === 'function'
      ? await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuotes(
          stockTargets,
        )
      : await Promise.all(
          stockTargets.map(async (item) => {
            try {
              return await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuote(
                item,
              );
            } catch {
              return undefined;
            }
          }),
        );
  stockTargets.forEach((item, index) => {
    const quote = quotes[index];
    if (quote && item.stockId) {
      stockQuoteMap.set(item.stockId.toUpperCase(), quote);
    }
  });
  return stockQuoteMap;
}

function toHomeListingDisplayToken(
  token: {
    assetId?: string;
    stockId?: string;
    symbol?: string;
    name?: string;
    logo?: string;
  },
  quote?: {
    symbol?: string;
    name?: string;
    logoUrl?: string;
    price?: string;
    priceChange24hPercent?: string;
    marketCap?: string;
    volume24h?: string;
  },
): IFavoriteTokenDisplay {
  return {
    assetId: token.assetId,
    stockId: token.stockId,
    chainId: '',
    contractAddress: '',
    isNative: false,
    symbol:
      quote?.symbol ?? token.symbol ?? token.assetId ?? token.stockId ?? '',
    name: quote?.name ?? token.name ?? token.assetId ?? token.stockId ?? '',
    logoUrl: quote?.logoUrl ?? token.logo ?? '',
    price: Number(quote?.price ?? NaN),
    priceChange24h: Number(quote?.priceChange24hPercent ?? NaN),
    marketCap: Number(quote?.marketCap ?? NaN),
    volume24h: Number(quote?.volume24h ?? NaN),
  };
}

async function loadHomeRecommendDisplayTokens(
  displayCount: number,
): Promise<IFavoriteTokenDisplay[]> {
  const config =
    await backgroundApiProxy.serviceMarketV2.fetchMarketBasicConfig();
  const recommendedTokens = config?.data?.recommendTokens ?? [];
  if (recommendedTokens.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const tokens = recommendedTokens
    .filter((token) => {
      const key = getTokenKey({ ...token, ...copyRecommendListingIds(token) });
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, displayCount);
  const listingTokens = tokens.flatMap((token) => {
    const ids = copyRecommendListingIds(token);
    if (!ids.assetId?.trim() && !ids.stockId?.trim()) {
      return [];
    }
    return [{ token, ...ids }];
  });
  const chainTokens = tokens.filter(
    (token) =>
      !copyRecommendListingIds(token).assetId?.trim() &&
      !copyRecommendListingIds(token).stockId?.trim(),
  );

  const stockIds = listingTokens.flatMap((item) =>
    !item.assetId?.trim() && item.stockId?.trim() ? [item.stockId.trim()] : [],
  );
  const assetListingTokens = listingTokens.filter((item) =>
    item.assetId?.trim(),
  );
  const [assetQuotes, stockQuotes, chainResponse] = await Promise.all([
    (async () => {
      if (assetListingTokens.length === 0) {
        return [];
      }
      if (
        typeof backgroundApiProxy.serviceMarketV2
          .fetchMarketListingWatchlistQuotes === 'function'
      ) {
        const quotes = await backgroundApiProxy.serviceMarketV2
          .fetchMarketListingWatchlistQuotes(
            assetListingTokens.map((item) => ({
              assetId: item.assetId,
            })),
          )
          .catch(() => []);
        return assetListingTokens.map((item, index) => ({
          key: getTokenKey({ ...item.token, ...item }),
          quote: quotes[index],
        }));
      }
      return Promise.all(
        assetListingTokens.map(async (item) => {
          try {
            const quote =
              await backgroundApiProxy.serviceMarketV2.fetchMarketListingWatchlistQuote(
                { assetId: item.assetId },
              );
            return { key: getTokenKey({ ...item.token, ...item }), quote };
          } catch {
            return {
              key: getTokenKey({ ...item.token, ...item }),
              quote: undefined,
            };
          }
        }),
      );
    })(),
    stockIds.length > 0
      ? backgroundApiProxy.serviceMarketV2
          .fetchMarketStockBatch({ stockIds })
          .catch(() => [])
      : Promise.resolve([]),
    chainTokens.length > 0
      ? backgroundApiProxy.serviceMarketV2.fetchMarketTokenListBatch({
          tokenAddressList: chainTokens.map((token) => {
            const { isNative } = getNativeTokenInfo(
              token.isNative,
              token.contractAddress,
            );
            return {
              chainId: token.chainId,
              contractAddress: token.contractAddress,
              isNative,
            };
          }),
        })
      : Promise.resolve({ list: [] as IMarketTokenListItem[] }),
  ]);

  const assetQuoteByKey = new Map(
    assetQuotes.map((item) => [item.key, item.quote]),
  );
  const stockQuoteById = new Map(
    stockQuotes.map((stock) => [stock.stockId.toUpperCase(), stock]),
  );
  const chainTokenMap = new Map<string, IMarketTokenListItem>();
  chainResponse.list.forEach((item) => {
    const networkId = item.networkId ?? item.chainId ?? '';
    const { normalizedAddress } = getNativeTokenInfo(
      item.isNative,
      item.address,
    );
    chainTokenMap.set(`${networkId}:${normalizedAddress}`, item);
  });

  return tokens.flatMap((token) => {
    const ids = copyRecommendListingIds(token);
    const assetId = ids.assetId?.trim();
    const stockId = ids.stockId?.trim();
    if (assetId || stockId) {
      const quote = assetId
        ? assetQuoteByKey.get(getTokenKey({ ...token, ...ids }))
        : stockQuoteById.get((stockId ?? '').toUpperCase());
      return [
        toHomeListingDisplayToken(
          { ...token, assetId, stockId, logo: token.logo },
          quote,
        ),
      ];
    }

    const { normalizedAddress } = getNativeTokenInfo(
      token.isNative,
      token.contractAddress,
    );
    const item = chainTokenMap.get(`${token.chainId}:${normalizedAddress}`);
    if (!item) {
      return [];
    }
    return [
      {
        chainId: token.chainId,
        contractAddress: token.contractAddress,
        isNative: token.isNative ?? false,
        symbol: item.symbol,
        name: item.name,
        logoUrl: item.logoUrl ?? '',
        logoUrls: item.logoUrls,
        price: getMarketTokenDisplayPrice(item),
        priceChange24h: getMarketTokenDisplayPriceChange24h(item),
        marketCap: getMarketTokenDisplayMarketCap(item),
        volume24h: getMarketTokenDisplayVolume24h(item),
        communityRecognized: item.communityRecognized,
        stock: item.stock,
      },
    ];
  });
}

function RecommendCardItem({
  token,
  checked,
  disabled = false,
  onChange,
}: {
  token: IFavoriteTokenDisplay;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean, tokenKey: string) => void;
}) {
  const { sharedFrameStyles } = useMemo(
    () =>
      getSharedButtonStyles({
        disabled,
        loading: false,
      }),
    [disabled],
  );
  const networkId = getRecommendTokenNetworkId(token);

  return (
    <XStack
      userSelect="none"
      flexGrow={1}
      flexBasis={0}
      justifyContent="space-between"
      px="$4"
      py="$2"
      {...sharedFrameStyles}
      bg="$bgSubdued"
      borderRadius="$3"
      borderWidth={1}
      borderColor="$neutral3"
      onPress={() => {
        if (disabled) {
          return;
        }
        onChange(!checked, getTokenKey(token));
      }}
      ai="center"
      $sm={{
        px: '$2.5',
        py: '$2.5',
      }}
    >
      <XStack gap="$3" ai="center" flexShrink={1}>
        <Token
          size="md"
          tokenImageUri={token.logoUrl}
          symbol={token.symbol}
          tokenImageUris={token.logoUrls}
          networkId={networkId}
          showNetworkIcon={Boolean(networkId)}
        />
        <YStack
          flexShrink={1}
          minWidth={0}
          {...(platformEnv.isNativeAndroid
            ? {
                width: '$20',
                height: '$9',
                justifyContent: 'center',
              }
            : {})}
        >
          <XStack alignItems="center" gap="$1" minWidth={0}>
            <SizableText
              size="$bodyLgMedium"
              numberOfLines={1}
              flexShrink={1}
              $sm={{
                size: '$bodyMdMedium',
              }}
            >
              {token.symbol}
            </SizableText>
            {renderPopularTradingStockBadges(token)}
          </XStack>
          <XStack>
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              flexShrink={1}
              numberOfLines={1}
              maxWidth={120}
              $sm={{
                maxWidth: 70,
              }}
            >
              {token.name}
            </SizableText>
          </XStack>
        </YStack>
      </XStack>
      {checked ? (
        <Stack flexShrink={0}>
          <Icon
            name="CheckRadioSolid"
            size="$6"
            color="$iconActive"
            $sm={{ size: '$5' }}
          />
        </Stack>
      ) : (
        <Stack w="$6" h="$6" $sm={{ w: '$5', h: '$5' }} />
      )}
    </XStack>
  );
}

function PopularTrading({ tableLayout }: { tableLayout?: boolean }) {
  const intl = useIntl();
  const { md } = useMedia();
  const shouldUseTableLayout = Boolean(tableLayout && !md);
  const navigation = useAppNavigation();
  const navigateToMarketTab = useNavigateToMarketTab();
  const resolveMarketTopCoin = useMarketTopCoinResolver();
  const { navigateToPerps } = usePerpsNavigation(
    EPerpPageEnterSource.PopularTrading,
  );
  const {
    isLoading: isMarketBasicConfigLoading,
    minLiquidity,
    homeTab: apiHomeTabs,
    perpsCategories,
    spotCategories: apiSpotCategories,
  } = useMarketBasicConfig();
  const [favoriteTokens, setFavoriteTokens] = useState<IFavoriteTokenDisplay[]>(
    [],
  );
  const [hasUserFavorites, setHasUserFavorites] = useState(false);
  const [showRecommendCards, setShowRecommendCards] = useState(false);
  const [hasMoreFavorites, setHasMoreFavorites] = useState(false);
  const [selectedTokens, setSelectedTokens] = useState<IFavoriteTokenDisplay[]>(
    [],
  );
  const [watchListItems, setWatchListItems] = useState<
    IMarketWatchListItemV2[]
  >([]);
  const watchListItemsRef = useRef<IMarketWatchListItemV2[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    FAVORITES_CATEGORY_ID,
  );

  const [isAdding, setIsAdding] = useState(false);
  const initializedRef = useRef(false);
  const hasShownCategorySelectorRef = useRef(false);
  const isAddingRef = useRef(false);
  const refreshDataRef = useRef<() => Promise<void>>(async () => {});
  const favoriteRefreshIdRef = useRef(0);
  const pendingWatchlistKeysRef = useRef(new Set<string>());
  const displayTokenCacheRef = useRef(new Map<string, IFavoriteTokenDisplay>());
  const handleRemoveFromWatchlistRef = useRef<
    (record: IFavoriteTokenDisplay) => void
  >(() => {});

  // Always show 4 tokens in empty state
  const displayCount = 4;
  const loadRecommendations = useCallback(async () => {
    try {
      return await loadHomeRecommendDisplayTokens(displayCount);
    } catch (error) {
      // Optional background recommendations must not surface unrelated errors.
      errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }, [displayCount]);
  const { result: recommendedDisplayTokens } = usePromiseResult(
    loadRecommendations,
    [loadRecommendations],
    {
      keepResultIfError: true,
      resumeOnEffectReconnect: true,
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 30 }),
      revalidateOnFocus: true,
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 15,
      }),
      revalidateOnReconnect: true,
    },
  );

  const marketTab = ETabRoutes.Market;

  const marketCategories = useMemo<IMarketCategoryItem[]>(() => {
    if (apiSpotCategories.length > 0) {
      return apiSpotCategories.map((category) => ({
        id: category.type,
        name: category.name,
        icon: category.icon,
      }));
    }
    return DEFAULT_SPOT_CATEGORIES;
  }, [apiSpotCategories]);

  const favoritesCategory = useMemo<IMarketCategoryItem>(
    () => ({
      id: FAVORITES_CATEGORY_ID,
      name: intl.formatMessage({ id: ETranslations.global_favorites }),
      iconName: 'StarOutline',
      iconOnly: true,
    }),
    [intl],
  );

  const homePerpsHotCategory = useMemo<IMarketCategoryItem | undefined>(() => {
    const apiHotCategory = perpsCategories.find(
      (category) => category.categoryId === HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
    );
    if (!apiHotCategory) {
      return undefined;
    }
    return {
      id: HOME_PERPS_HOT_CATEGORY_ID,
      name: intl.formatMessage({ id: ETranslations.global_perp }),
    };
  }, [intl, perpsCategories]);

  const homeCategories = useMemo<IMarketCategoryItem[]>(() => {
    const topCoinsFallbackName =
      marketCategories.find(
        (category) => category.id === MARKET_TOP_COINS_CATEGORY_ID,
      )?.name ?? intl.formatMessage({ id: ETranslations.market_top_coins });

    return buildHomeMarketCategories({
      apiHomeTabs,
      favoritesCategory,
      marketCategories,
      homePerpsHotCategory,
      topCoinsFallbackName,
    });
  }, [
    apiHomeTabs,
    favoritesCategory,
    homePerpsHotCategory,
    intl,
    marketCategories,
  ]);

  const resolvedSelectedCategoryId = useMemo(() => {
    if (homeCategories.some((category) => category.id === selectedCategoryId)) {
      return selectedCategoryId;
    }

    return homeCategories[0]?.id ?? FAVORITES_CATEGORY_ID;
  }, [homeCategories, selectedCategoryId]);

  const selectedMarketCategoryId =
    resolvedSelectedCategoryId === FAVORITES_CATEGORY_ID
      ? undefined
      : resolvedSelectedCategoryId || DEFAULT_MARKET_CATEGORY_ID;

  const { categoryTokens, isCategoryLoading } = useHomeMarketCategoryTokens({
    minLiquidity,
    selectedMarketCategoryId,
    marketCategories: homeCategories,
  });

  useEffect(() => {
    for (const token of [...favoriteTokens, ...categoryTokens]) {
      displayTokenCacheRef.current.set(getMarketWatchlistKey(token), token);
    }
    for (const token of recommendedDisplayTokens ?? []) {
      if (hasValidHomeDisplayQuote(token)) {
        displayTokenCacheRef.current.set(getMarketWatchlistKey(token), token);
      }
    }
  }, [categoryTokens, favoriteTokens, recommendedDisplayTokens]);

  const isTokenInWatchList = useCallback(
    (record: IFavoriteTokenDisplay, items = watchListItems) => {
      if (record.assetId || record.stockId) {
        return items.some(
          (item) =>
            getMarketWatchlistKey(item) === getMarketWatchlistKey(record),
        );
      }

      if (record.perpsCoin) {
        return items.some((item) => item.perpsCoin === record.perpsCoin);
      }

      return items.some((item) =>
        equalTokenNoCaseSensitive({
          token1: {
            networkId: record.chainId,
            contractAddress: record.contractAddress,
          },
          token2: {
            networkId: item.chainId,
            contractAddress: item.contractAddress,
          },
        }),
      );
    },
    [watchListItems],
  );

  const handleMarketCategoryStarPress = useCallback(
    async (record: IFavoriteTokenDisplay) => {
      const key = getMarketWatchlistKey(record);
      if (pendingWatchlistKeysRef.current.has(key)) return;
      pendingWatchlistKeysRef.current.add(key);
      displayTokenCacheRef.current.set(key, record);
      const checked = isTokenInWatchList(record, watchListItemsRef.current);

      try {
        const firstSortIndex =
          watchListItems.length > 0
            ? (watchListItems[0].sortIndex ?? 1000)
            : 1000;

        if (record.perpsCoin) {
          if (checked) {
            await backgroundApiProxy.serviceMarketV2.removeMarketWatchListV2({
              items: [
                {
                  chainId: '',
                  contractAddress: '',
                  perpsCoin: record.perpsCoin,
                },
              ],
              callerName: 'PopularTrading',
            });
            void backgroundApiProxy.serviceMarketV2.syncToPerpsAtom({
              coin: record.perpsCoin,
              action: 'remove',
            });
          } else {
            await backgroundApiProxy.serviceMarketV2.addMarketWatchListV2({
              watchList: [
                {
                  chainId: '',
                  contractAddress: '',
                  perpsCoin: record.perpsCoin,
                  sortIndex: firstSortIndex - 1,
                },
              ],
              callerName: 'PopularTrading',
            });
            void backgroundApiProxy.serviceMarketV2.syncToPerpsAtom({
              coin: record.perpsCoin,
              action: 'add',
            });
          }

          appEventBus.emit(EAppEventBusNames.RefreshMarketWatchList, undefined);
          await refreshDataRef.current();
          return;
        }

        if (checked) {
          await backgroundApiProxy.serviceMarketV2.removeMarketWatchListV2({
            items: [
              {
                assetId: record.assetId,
                stockId: record.stockId,
                chainId: record.chainId,
                contractAddress: record.contractAddress,
              },
            ],
            callerName: 'PopularTrading',
          });

          defaultLogger.dex.watchlist.dexRemoveFromWatchlist({
            network: record.chainId,
            tokenSymbol: record.symbol || '',
            tokenContract: record.contractAddress,
            removeFrom: EWatchlistFrom.Homepage,
          });
        } else {
          await backgroundApiProxy.serviceMarketV2.addMarketWatchListV2({
            watchList: [
              {
                assetId: record.assetId,
                stockId: record.stockId,
                chainId: record.chainId,
                contractAddress: record.contractAddress,
                isNative: record.isNative,
                sortIndex: firstSortIndex - 1,
              },
            ],
            callerName: 'PopularTrading',
          });

          defaultLogger.dex.watchlist.dexAddToWatchlist({
            network: record.chainId,
            tokenSymbol: record.symbol || '',
            tokenContract: record.contractAddress,
            addFrom: EWatchlistFrom.Homepage,
          });
        }

        appEventBus.emit(EAppEventBusNames.RefreshMarketWatchList, undefined);
        await refreshDataRef.current();
      } catch (_error) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
      } finally {
        pendingWatchlistKeysRef.current.delete(key);
      }
    },
    [intl, isTokenInWatchList, watchListItems],
  );

  // Favorites are already in the watchlist, so the star always removes.
  const renderFavoriteStarButton = useCallback(
    (record: IFavoriteTokenDisplay) => (
      <IconButton
        testID={
          shouldUseTableLayout ? 'home-columns-icon-btn' : 'home-icon-btn'
        }
        icon="StarSolid"
        size="small"
        variant="tertiary"
        iconProps={{ color: '$iconActive' }}
        title={intl.formatMessage({
          id: ETranslations.market_remove_from_favorites,
        })}
        m="$0"
        onPress={() => handleRemoveFromWatchlistRef.current(record)}
        {...(shouldUseTableLayout
          ? undefined
          : {
              hoverStyle: { bg: 'transparent' },
              pressStyle: { bg: 'transparent' },
            })}
      />
    ),
    [intl, shouldUseTableLayout],
  );

  const refreshMembership = useCallback(async () => {
    favoriteRefreshIdRef.current += 1;
    const refreshId = favoriteRefreshIdRef.current;
    const watchList =
      await backgroundApiProxy.serviceMarketV2.getMarketWatchListV2();
    if (refreshId !== favoriteRefreshIdRef.current) return undefined;

    const previousItems = watchListItemsRef.current;
    const membershipChanged =
      previousItems.length !== watchList.data.length ||
      watchList.data.some(
        (item, index) =>
          getMarketWatchlistKey(item) !==
          getMarketWatchlistKey(previousItems[index]),
      );
    watchListItemsRef.current = watchList.data;
    setWatchListItems(watchList.data);
    const visibleWatchlistItems = watchList.data.filter(
      ({ chainId, assetId }) =>
        !isMarketXmrUnavailableOnWeb({ networkId: chainId, assetId }),
    );

    // Only membership changes may replace the current view with cached rows.
    // Quote polling must preserve recommendation choices when no quote is available.
    if (membershipChanged && visibleWatchlistItems.length > 0) {
      const cachedTokens: IFavoriteTokenDisplay[] = [];
      let lastCachedIndex = -1;
      for (let i = 0; i < visibleWatchlistItems.length; i += 1) {
        const cached = displayTokenCacheRef.current.get(
          getMarketWatchlistKey(visibleWatchlistItems[i]),
        );
        if (cached) {
          cachedTokens.push(cached);
          lastCachedIndex = i;
          if (cachedTokens.length >= HOME_MARKET_CATEGORY_REQUEST_LIMIT) {
            break;
          }
        }
      }
      if (cachedTokens.length > 0) {
        setFavoriteTokens(cachedTokens);
        setHasUserFavorites(true);
        setShowRecommendCards(false);
        setHasMoreFavorites(
          cachedTokens.length >= HOME_MARKET_CATEGORY_REQUEST_LIMIT &&
            lastCachedIndex + 1 < visibleWatchlistItems.length,
        );
        initializedRef.current = true;
      }
    }
    return { visibleWatchlistItems, refreshId };
  }, []);

  const refreshFavoriteQuotes = useCallback(
    async ({
      visibleWatchlistItems,
      refreshId,
    }: {
      visibleWatchlistItems: IMarketWatchListItemV2[];
      refreshId: number;
    }) => {
      // Check if user has any favorites
      const userHasFavorites = visibleWatchlistItems.length > 0;
      let nextHasMoreFavorites = false;

      if (userHasFavorites) {
        // Resolve up to 3 valid favorites for Home display, backfilling past
        // delisted/unlisted items without fetching the entire watchlist upfront.
        const userDisplayCount = HOME_MARKET_CATEGORY_REQUEST_LIMIT;
        const displayTokens: IFavoriteTokenDisplay[] = [];
        let cursor = 0;
        let passes = 0;
        let hasUncheckedAfterBreak = false;
        let perpsTokenMap: Map<string, IMarketPerpsTokenFromServer> | undefined;
        let perpsAliases:
          | NonNullable<
              Awaited<
                ReturnType<
                  typeof backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases
                >
              >
            >
          | undefined;
        let perpsFetched = false;
        let perpsFailed = false;

        while (
          displayTokens.length < userDisplayCount &&
          cursor < visibleWatchlistItems.length &&
          passes < HOME_FAVORITE_MAX_BACKFILL_PASSES
        ) {
          const needed = userDisplayCount - displayTokens.length;
          const targetItems = visibleWatchlistItems.slice(
            cursor,
            cursor + needed,
          );
          cursor += targetItems.length;
          passes += 1;

          // Split into spot, perps, asset listing, and stock listing items
          const spotTargets = targetItems.filter(
            (item) =>
              !item.perpsCoin && !item.assetId && !item.stockId && item.chainId,
          );
          const perpsTargets = targetItems.filter((item) => !!item.perpsCoin);
          const assetTargets = targetItems.filter((item) => !!item.assetId);
          const stockTargets = targetItems.filter(
            (item) => !item.assetId && !!item.stockId,
          );
          const shouldFetchPerps = perpsTargets.length > 0 && !perpsFetched;

          // Fetch sources in parallel, isolated so one failure doesn't block the others.
          // Perps localized subtitles (e.g. "美光科技") live in a separate aliases map.
          const [
            spotResult,
            perpsResult,
            perpsAliasesResult,
            assetResult,
            stockResult,
          ] = await Promise.allSettled([
            spotTargets.length > 0
              ? backgroundApiProxy.serviceMarketV2.fetchMarketTokenListBatch({
                  tokenAddressList: spotTargets.map((item) => ({
                    chainId: item.chainId,
                    contractAddress: item.contractAddress,
                    isNative: item.isNative ?? false,
                  })),
                })
              : { list: [] as IMarketTokenListItem[] },
            shouldFetchPerps
              ? backgroundApiProxy.serviceMarketV2.fetchMarketPerpsTokenList({
                  category: 'all',
                })
              : null,
            shouldFetchPerps
              ? backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases()
              : null,
            fetchHomeAssetListingQuotes(assetTargets),
            fetchHomeStockListingQuotes(stockTargets),
          ]);
          if (refreshId !== favoriteRefreshIdRef.current) return;

          const spotFailed =
            spotTargets.length > 0 && spotResult.status === 'rejected';
          const assetBatchFailed =
            assetTargets.length > 0 && assetResult.status === 'rejected';
          const assetFailedKeys =
            assetResult.status === 'fulfilled'
              ? assetResult.value.failedKeys
              : new Set(assetTargets.map(getMarketWatchlistKey));
          const assetFailed = assetBatchFailed || assetFailedKeys.size > 0;
          const stockFailed =
            stockTargets.length > 0 && stockResult.status === 'rejected';

          const spotResponse =
            spotResult.status === 'fulfilled'
              ? spotResult.value
              : { list: [] as IMarketTokenListItem[] };
          if (shouldFetchPerps) {
            perpsFetched = true;
            perpsFailed = perpsResult.status === 'rejected';
            perpsTokenMap = new Map<string, IMarketPerpsTokenFromServer>();
            if (
              perpsResult.status === 'fulfilled' &&
              perpsResult.value?.tokens
            ) {
              for (const t of perpsResult.value.tokens) {
                perpsTokenMap.set(t.name, t);
              }
            }
            perpsAliases =
              perpsAliasesResult.status === 'fulfilled'
                ? (perpsAliasesResult.value ?? undefined)
                : undefined;
          }

          const assetQuoteMap =
            assetResult.status === 'fulfilled'
              ? assetResult.value.quoteMap
              : new Map<string, IMarketListingWatchlistQuote>();
          const stockQuoteMap =
            stockResult.status === 'fulfilled'
              ? stockResult.value
              : new Map<string, IMarketListingWatchlistQuote>();

          // Build spot token lookup map
          const spotTokenMap = new Map<string, IMarketTokenListItem>();
          spotResponse.list.forEach((item: IMarketTokenListItem) => {
            const networkId = item.networkId ?? item.chainId ?? '';
            const { normalizedAddress } = getNativeTokenInfo(
              item.isNative,
              item.address,
            );
            const key = `${networkId}:${normalizedAddress}`;
            spotTokenMap.set(key, item);
          });

          // Merge in original watchlist order, omitting delisted items without quotes.
          // On a transport/server failure, retain the last cached row instead of
          // dropping an already-loaded favorite.
          for (const targetItem of targetItems) {
            const watchlistKey = getMarketWatchlistKey(targetItem);
            if (targetItem.assetId || targetItem.stockId) {
              const quote = targetItem.assetId
                ? assetQuoteMap.get(watchlistKey)
                : stockQuoteMap.get((targetItem.stockId ?? '').toUpperCase());
              const failed = targetItem.assetId
                ? assetFailedKeys.has(watchlistKey)
                : stockFailed;
              if (quote) {
                displayTokens.push({
                  assetId: targetItem.assetId,
                  stockId: targetItem.stockId,
                  chainId: '',
                  contractAddress: '',
                  isNative: false,
                  symbol:
                    quote.symbol ??
                    targetItem.assetId ??
                    targetItem.stockId ??
                    '',
                  name:
                    quote.name ??
                    targetItem.assetId ??
                    targetItem.stockId ??
                    '',
                  logoUrl: quote.logoUrl ?? '',
                  price: Number(quote.price ?? NaN),
                  priceChange24h: Number(quote.priceChange24hPercent ?? NaN),
                  marketCap: Number(quote.marketCap ?? NaN),
                  volume24h: Number(quote.volume24h ?? NaN),
                });
              } else if (failed) {
                const cached = displayTokenCacheRef.current.get(watchlistKey);
                if (hasValidHomeDisplayQuote(cached)) {
                  displayTokens.push(cached);
                }
              } else {
                displayTokenCacheRef.current.delete(watchlistKey);
              }
            } else if (targetItem.perpsCoin) {
              const perpsToken = perpsTokenMap?.get(targetItem.perpsCoin);
              if (perpsToken) {
                displayTokens.push(
                  mapMarketPerpsTokenToDisplay({
                    token: perpsToken,
                    subtitle: getTokenSubtitle(perpsToken.name, perpsAliases),
                  }),
                );
              } else if (perpsFailed) {
                const cached = displayTokenCacheRef.current.get(watchlistKey);
                if (hasValidHomeDisplayQuote(cached)) {
                  displayTokens.push(cached);
                }
              } else {
                displayTokenCacheRef.current.delete(watchlistKey);
              }
            } else {
              // Spot item
              const { normalizedAddress } = getNativeTokenInfo(
                targetItem.isNative,
                targetItem.contractAddress,
              );
              const key = `${targetItem.chainId}:${normalizedAddress}`;
              const item = spotTokenMap.get(key);
              if (item) {
                displayTokens.push({
                  chainId: targetItem.chainId,
                  contractAddress: targetItem.contractAddress,
                  isNative: targetItem.isNative ?? false,
                  symbol: item.symbol,
                  name: item.name,
                  logoUrl: item.logoUrl ?? '',
                  logoUrls: item.logoUrls,
                  price: getMarketTokenDisplayPrice(item),
                  priceChange24h: getMarketTokenDisplayPriceChange24h(item),
                  marketCap: getMarketTokenDisplayMarketCap(item),
                  volume24h: getMarketTokenDisplayVolume24h(item),
                  communityRecognized: item.communityRecognized,
                  stock: item.stock,
                });
              } else if (spotFailed) {
                const cached = displayTokenCacheRef.current.get(watchlistKey);
                if (hasValidHomeDisplayQuote(cached)) {
                  displayTokens.push(cached);
                }
              } else {
                displayTokenCacheRef.current.delete(watchlistKey);
              }
            }
          }

          if (spotFailed || perpsFailed || assetFailed || stockFailed) {
            for (
              let index = cursor;
              index < visibleWatchlistItems.length;
              index += 1
            ) {
              if (displayTokens.length >= userDisplayCount) {
                hasUncheckedAfterBreak = true;
                break;
              }
              const tailItem = visibleWatchlistItems[index];
              const tailKey = getMarketWatchlistKey(tailItem);
              if (tailItem.perpsCoin && perpsFetched && !perpsFailed) {
                const perpsToken = perpsTokenMap?.get(tailItem.perpsCoin);
                if (perpsToken) {
                  displayTokens.push(
                    mapMarketPerpsTokenToDisplay({
                      token: perpsToken,
                      subtitle: getTokenSubtitle(perpsToken.name, perpsAliases),
                    }),
                  );
                } else {
                  displayTokenCacheRef.current.delete(tailKey);
                }
              } else {
                const cached = displayTokenCacheRef.current.get(tailKey);
                if (hasValidHomeDisplayQuote(cached)) {
                  displayTokens.push(cached);
                } else {
                  hasUncheckedAfterBreak = true;
                }
              }
            }
            cursor = visibleWatchlistItems.length;
            break;
          }
        }

        nextHasMoreFavorites =
          displayTokens.length > 0 &&
          (cursor < visibleWatchlistItems.length || hasUncheckedAfterBreak);

        const recommendInstead = shouldShowHomeRecommendCards({
          hasStoredFavorites: true,
          visibleFavoriteCount: displayTokens.length,
        });
        const nextTokens = recommendInstead
          ? (recommendedDisplayTokens ??
            (await loadRecommendations().catch(() => [])))
          : displayTokens;
        if (refreshId !== favoriteRefreshIdRef.current) return;
        setFavoriteTokens(nextTokens);
        setShowRecommendCards(recommendInstead);
      } else {
        const nextTokens =
          recommendedDisplayTokens ??
          (await loadRecommendations().catch(() => []));
        if (refreshId !== favoriteRefreshIdRef.current) return;
        setFavoriteTokens(nextTokens);
        setShowRecommendCards(false);
      }
      // Commit the display mode with its rows so refreshes never expose an
      // empty state while the replacement recommendations are still loading.
      setHasUserFavorites(userHasFavorites);
      setHasMoreFavorites(nextHasMoreFavorites);
      initializedRef.current = true;
    },
    [loadRecommendations, recommendedDisplayTokens],
  );

  const { isLoading, run: refreshData } = usePromiseResult(
    async () => {
      const snapshot = await refreshMembership();
      if (snapshot) await refreshFavoriteQuotes(snapshot);
    },
    [refreshMembership, refreshFavoriteQuotes],
    {
      watchLoading: true,
      resumeOnEffectReconnect: true,
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 30 }),
      revalidateOnFocus: true,
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 15,
      }),
      revalidateOnReconnect: true,
    },
  );
  refreshDataRef.current = async () => {
    try {
      const snapshot = await refreshMembership();
      if (snapshot) {
        void refreshFavoriteQuotes(snapshot).catch(
          errorToastUtils.toastIfErrorDisable,
        );
      }
    } catch (error) {
      // A saved mutation must not be reported as failed because revalidation failed.
      errorToastUtils.toastIfErrorDisable(error);
    }
  };

  const isMarketConfigInitialLoading =
    isMarketBasicConfigLoading !== false &&
    apiHomeTabs.length === 0 &&
    apiSpotCategories.length === 0 &&
    perpsCategories.length === 0;
  const isFavoritesInitialLoading =
    !selectedMarketCategoryId && !initializedRef.current && isLoading !== false;
  const isCategoryInitialLoading =
    Boolean(selectedMarketCategoryId) &&
    categoryTokens.length === 0 &&
    isCategoryLoading;
  const shouldHideCategorySelector =
    !hasShownCategorySelectorRef.current &&
    (isMarketConfigInitialLoading ||
      isFavoritesInitialLoading ||
      isCategoryInitialLoading);

  useEffect(() => {
    if (!shouldHideCategorySelector) {
      hasShownCategorySelectorRef.current = true;
    }
  }, [shouldHideCategorySelector]);

  const previousRecommendationKeysRef = useRef<Set<string> | undefined>(
    undefined,
  );

  // Keep user choices across quote refreshes; newly recommended tokens start selected.
  useEffect(() => {
    if (hasUserFavorites && !showRecommendCards) {
      previousRecommendationKeysRef.current = undefined;
      return;
    }

    const previousKeys = previousRecommendationKeysRef.current;
    previousRecommendationKeysRef.current = new Set(
      favoriteTokens.map(getTokenKey),
    );
    setSelectedTokens((prev) => {
      const selectedKeys = new Set(prev.map(getTokenKey));
      return favoriteTokens.filter((token) => {
        const key = getTokenKey(token);
        return !previousKeys?.has(key) || selectedKeys.has(key);
      });
    });
  }, [favoriteTokens, hasUserFavorites, showRecommendCards]);

  const handleRecommendItemChange = useCallback(
    (checked: boolean, tokenKey: string) => {
      if (isAddingRef.current) {
        return;
      }
      const token = favoriteTokens.find((t) => getTokenKey(t) === tokenKey);
      if (!token) return;

      setSelectedTokens((prev) =>
        checked
          ? [...prev, token]
          : prev.filter((t) => getTokenKey(t) !== tokenKey),
      );
    },
    [favoriteTokens],
  );

  // Handle add tokens button press
  const handleAddTokens = useCallback(async () => {
    if (selectedTokens.length === 0 || isAddingRef.current) {
      return;
    }
    isAddingRef.current = true;
    setIsAdding(true);

    try {
      const orderedTokens = orderSelectedRecommendTokens(
        favoriteTokens,
        selectedTokens,
        getTokenKey,
      );
      const mappedItems = mapRecommendTokensToWatchlistItems(orderedTokens);
      const sortIndexes = buildHomeRecommendAddSortIndexes({
        existingWatchlist: watchListItems,
        count: mappedItems.length,
      });
      const nextWatchListItems = mappedItems.map((item, index) => ({
        ...item,
        sortIndex: sortIndexes[index],
      }));

      await backgroundApiProxy.serviceMarketV2.addMarketWatchListV2({
        watchList: nextWatchListItems,
        callerName: 'PopularTrading',
      });

      // Log analytics for each token added to watchlist
      selectedTokens.forEach((token) => {
        defaultLogger.dex.watchlist.dexAddToWatchlist({
          network: token.chainId,
          tokenSymbol: token.symbol || '',
          tokenContract: token.contractAddress,
          addFrom: EWatchlistFrom.Recommend,
        });
      });

      Toast.success({
        title: intl.formatMessage({
          id: ETranslations.market_added_to_watchlist,
        }),
      });

      // Immediately update hasUserFavorites and refresh data to switch to table view
      setHasUserFavorites(true);
      // Notify Market page to refresh watchlist
      appEventBus.emit(EAppEventBusNames.RefreshMarketWatchList, undefined);
      await refreshData();
    } catch (_error) {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.global_an_error_occurred,
        }),
      });
    } finally {
      isAddingRef.current = false;
      setIsAdding(false);
    }
  }, [favoriteTokens, refreshData, selectedTokens, intl, watchListItems]);

  // Handle remove token from watchlist
  const handleRemoveFromWatchlist = useCallback(
    async (record: IFavoriteTokenDisplay) => {
      const key = getMarketWatchlistKey(record);
      if (pendingWatchlistKeysRef.current.has(key)) return;
      pendingWatchlistKeysRef.current.add(key);
      try {
        await backgroundApiProxy.serviceMarketV2.removeMarketWatchListV2({
          items: [
            record.perpsCoin
              ? {
                  chainId: '',
                  contractAddress: '',
                  perpsCoin: record.perpsCoin,
                }
              : {
                  assetId: record.assetId,
                  stockId: record.stockId,
                  chainId: record.chainId,
                  contractAddress: record.contractAddress,
                },
          ],
          callerName: 'PopularTrading',
        });

        // Sync perps favorites atom to keep bidirectional consistency
        if (record.perpsCoin) {
          void backgroundApiProxy.serviceMarketV2.syncToPerpsAtom({
            coin: record.perpsCoin,
            action: 'remove',
          });
        }

        // Notify Market page to refresh watchlist
        appEventBus.emit(EAppEventBusNames.RefreshMarketWatchList, undefined);
        await refreshDataRef.current();
      } catch (_error) {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
      } finally {
        pendingWatchlistKeysRef.current.delete(key);
      }
    },
    [intl],
  );
  handleRemoveFromWatchlistRef.current = handleRemoveFromWatchlist;

  const navigationRequestIdRef = useRef(0);
  const navigateToMarketTokenDetail = useCallback(
    (record: IFavoriteTokenDisplay, requestId: number) => {
      if (requestId !== navigationRequestIdRef.current) return;
      const shortCode = record.chainId
        ? networkUtils.getNetworkShortCode({ networkId: record.chainId })
        : '';
      const marketTokenCategory =
        record.assetId || record.marketAsset
          ? MARKET_TOP_COINS_CATEGORY_ID
          : selectedMarketCategoryId;

      if (
        platformEnv.isExtensionUiPopup ||
        platformEnv.isExtensionUiSidePanel
      ) {
        if (record.stockId) {
          void backgroundApiProxy.serviceApp.openExtensionMarketStockDetail({
            stockId: record.stockId,
            stockPreviewLogoUrl: record.logoUrl,
            stockPreviewName: record.name,
            stockPreviewSymbol: record.symbol,
          });
          return;
        }
        void backgroundApiProxy.serviceApp
          .openExtensionMarketTokenDetail({
            tokenAddress: record.contractAddress,
            network: shortCode || record.chainId,
            isNative: record.isNative,
            marketTokenId: record.marketTokenId,
            marketVariantId: record.marketVariantId,
            marketTokenCategory,
          })
          .catch(() => {
            if (requestId !== navigationRequestIdRef.current) return;
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
          });
        return;
      }

      const navigateToTokenDetail = () => {
        if (requestId !== navigationRequestIdRef.current) return;
        const routeName = record.stockId
          ? ETabMarketRoutes.MarketStockDetail
          : ETabMarketRoutes.MarketDetailV2;
        const pendingMarketAssetId =
          platformEnv.isNative && !record.stockId
            ? (record.assetId ?? record.marketAsset?.assetId)
            : undefined;
        const params = {
          stockId: record.stockId,
          stockPreviewLogoUrl: record.stockId ? record.logoUrl : undefined,
          stockPreviewName: record.stockId ? record.name : undefined,
          stockPreviewSymbol: record.stockId ? record.symbol : undefined,
          tokenAddress: record.contractAddress,
          network: pendingMarketAssetId
            ? record.chainId
            : shortCode || record.chainId,
          isNative: record.isNative,
          marketTokenId: pendingMarketAssetId ?? record.marketTokenId,
          pendingMarketAsset: pendingMarketAssetId
            ? {
                symbol: record.symbol || pendingMarketAssetId,
                name: record.name,
                logoUrl: record.logoUrl,
                price: record.price,
                change24h: record.priceChange24h,
              }
            : undefined,
          marketVariantId: record.marketVariantId,
          marketTokenCategory,
        };
        if (platformEnv.isNative) {
          defaultLogger.market.navigation.homeTokenNavigation({
            stage: 'detailDispatch',
            symbol: record.symbol,
            routeName,
            hasRootNavigationRef: Boolean(rootNavigationRef.current),
          });
        }
        if (
          openOrReplaceMarketDetailRoute({
            routeName,
            params,
          })
        ) {
          if (platformEnv.isNative) {
            defaultLogger.market.navigation.homeTokenNavigation({
              stage: 'detailDispatched',
              symbol: record.symbol,
              routeName,
            });
          }
          return;
        }
        rootNavigationRef.current?.navigate(ERootRoutes.Main, {
          screen: marketTab,
          params: {
            screen: routeName,
            params,
          },
        });
        if (platformEnv.isNative) {
          defaultLogger.market.navigation.homeTokenNavigation({
            stage: 'detailDispatched',
            symbol: record.symbol,
            routeName,
            hasRootNavigationRef: Boolean(rootNavigationRef.current),
          });
        }
      };

      if (platformEnv.isNative) {
        navigateToMarketTab({
          entrySource: EMarketHomeEntrySource.WalletHome,
          tabToSelect:
            resolvedSelectedCategoryId === FAVORITES_CATEGORY_ID
              ? EMarketHomeTab.Watchlist
              : undefined,
          onNavigationComplete: navigateToTokenDetail,
        });
        return;
      }
      markMarketHomeEntry(EMarketHomeEntrySource.WalletHome);
      navigation.switchTab(marketTab);

      setTimeout(navigateToTokenDetail, 300);
    },
    [
      intl,
      marketTab,
      navigateToMarketTab,
      navigation,
      resolvedSelectedCategoryId,
      selectedMarketCategoryId,
    ],
  );

  // Navigate to Market Detail page or Perps trading page
  const handleTokenPress = useCallback(
    (record: IFavoriteTokenDisplay) => {
      if (platformEnv.isNative) {
        defaultLogger.market.navigation.homeTokenNavigation({
          stage: 'rowPress',
          symbol: record.symbol,
        });
      }
      navigationRequestIdRef.current += 1;
      const requestId = navigationRequestIdRef.current;
      if (platformEnv.isNative && (record.assetId || record.marketAsset)) {
        navigateToMarketTokenDetail(record, requestId);
        return;
      }
      if (record.assetId) {
        void backgroundApiProxy.serviceMarket
          .fetchMarketAssetDetail({
            assetId: record.assetId,
            currency: 'usd',
            autoHandleError: false,
          })
          .then(({ selectedVariant }) => {
            navigateToMarketTokenDetail(
              {
                ...record,
                chainId: selectedVariant.networkId,
                contractAddress: selectedVariant.tokenAddress,
                isNative: selectedVariant.isNative,
                marketTokenId: record.assetId,
                marketVariantId: selectedVariant.variantId,
              },
              requestId,
            );
          })
          .catch(() => {
            if (requestId !== navigationRequestIdRef.current) return;
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
          });
        return;
      }
      if (record.marketAsset) {
        void resolveMarketTopCoin(record.marketAsset).then((token) => {
          if (!token) {
            return;
          }
          navigateToMarketTokenDetail(
            {
              chainId: token.networkId,
              contractAddress: token.tokenAddress,
              isNative: Boolean(token.isNative),
              symbol: token.symbol,
              name: token.name ?? token.symbol,
              logoUrl: token.tokenImageUri ?? '',
              price: token.price ?? 0,
              priceChange24h: token.change24h ?? 0,
              marketCap: token.marketCap ?? 0,
              volume24h: token.turnover ?? 0,
              marketTokenId: token.marketTokenId,
              marketVariantId: token.marketVariantId,
            },
            requestId,
          );
        });
        return;
      }

      if (record.perpsCoin) {
        // Mirror Home > Perps tab: switchTab(Perp) makes ExtPerp open the expand
        // tab in the extension popup/side panel, so no ext-only branch is needed.
        navigateToPerps(record.perpsCoin);
        return;
      }

      navigateToMarketTokenDetail(record, requestId);
    },
    [intl, navigateToMarketTokenDetail, navigateToPerps, resolveMarketTopCoin],
  );

  const renderEmptyStateCards = useCallback(() => {
    const isTokenSelected = (token: IFavoriteTokenDisplay) =>
      selectedTokens.some((t) => getTokenKey(t) === getTokenKey(token));

    const renderCardItem = (token: IFavoriteTokenDisplay) => (
      <RecommendCardItem
        key={getTokenKey(token)}
        token={token}
        checked={isTokenSelected(token)}
        disabled={isAdding}
        onChange={handleRecommendItemChange}
      />
    );

    if (!shouldUseTableLayout) {
      return (
        <YStack gap="$2.5" width="100%">
          {[0, 1].map((rowIndex) => (
            <XStack gap="$2.5" key={rowIndex}>
              {favoriteTokens
                .slice(rowIndex * 2, rowIndex * 2 + 2)
                .map(renderCardItem)}
            </XStack>
          ))}
        </YStack>
      );
    }

    return (
      <XStack gap="$3" width="100%">
        {favoriteTokens.map(renderCardItem)}
      </XStack>
    );
  }, [
    favoriteTokens,
    selectedTokens,
    handleRecommendItemChange,
    shouldUseTableLayout,
    isAdding,
  ]);

  // Navigate to Market favorites tab
  const handleViewMore = useCallback(() => {
    defaultLogger.market.navigation.homeViewMore({ selectedMarketCategoryId });
    if (selectedMarketCategoryId === HOME_PERPS_HOT_CATEGORY_ID) {
      navigateToMarketTab({
        entrySource: EMarketHomeEntrySource.WalletHome,
        tabToSelect: EMarketHomeTab.Perps,
        perpsCategoryToSelect: HOME_PERPS_HOT_REQUEST_CATEGORY_ID,
      });
      return;
    }

    if (selectedMarketCategoryId) {
      navigateToMarketTab({
        spotCategoryToSelect: selectedMarketCategoryId,
        entrySource: EMarketHomeEntrySource.WalletHome,
      });
      return;
    }

    navigateToMarketTab({
      tabToSelect: EMarketHomeTab.Watchlist,
      entrySource: EMarketHomeEntrySource.WalletHome,
    });
  }, [navigateToMarketTab, selectedMarketCategoryId]);

  // Render table/list layout for user favorites
  const renderUserFavoritesList = useCallback(() => {
    // Only show "View more" button when there are more favorites beyond the 3 displayed
    const showViewMoreButton = hasMoreFavorites;

    return (
      <YStack>
        <PopularTradingTokenListRows
          testID="favorite-list"
          tokens={favoriteTokens}
          shouldUseTableLayout={shouldUseTableLayout}
          keyExtractor={(item) =>
            item.perpsCoin ? `perps-${item.perpsCoin}` : getTokenKey(item)
          }
          renderStarButton={renderFavoriteStarButton}
          onTokenPress={handleTokenPress}
        />
        {showViewMoreButton ? (
          <XStack pt="$3" px="$pagePadding" jc="center" ai="center">
            <Button
              testID="home-show-view-more-button-btn"
              variant="secondary"
              iconAfter="ChevronRightSmallOutline"
              onPress={handleViewMore}
              flexGrow={1}
              flexBasis={0}
              outlineOffset={platformEnv.isDesktop ? -2 : undefined}
              {...(md
                ? {
                    borderRadius: '$full',
                    hoverStyle: { bg: 'transparent' },
                    pressStyle: { bg: 'transparent' },
                  }
                : undefined)}
            >
              {intl.formatMessage({ id: ETranslations.global_view_more })}
            </Button>
          </XStack>
        ) : null}
      </YStack>
    );
  }, [
    favoriteTokens,
    handleTokenPress,
    handleViewMore,
    intl,
    md,
    renderFavoriteStarButton,
    shouldUseTableLayout,
    hasMoreFavorites,
  ]);

  const addTokensButton = useMemo(
    () => (
      <Button
        testID="home-header-actions-btn"
        size="small"
        variant="secondary"
        disabled={selectedTokens.length === 0 || isAdding}
        loading={isAdding}
        onPress={handleAddTokens}
      >
        {intl.formatMessage(
          { id: ETranslations.market_add_number_tokens },
          { number: selectedTokens.length || 0 },
        )}
      </Button>
    ),
    [selectedTokens.length, handleAddTokens, intl, isAdding],
  );

  const renderContent = useCallback(() => {
    let contentMinHeight: number | undefined;
    const isUserFavoritesList =
      !selectedMarketCategoryId && hasUserFavorites && !showRecommendCards;
    const isDesktopEmptyFavorites =
      platformEnv.isDesktop &&
      shouldUseTableLayout &&
      !selectedMarketCategoryId &&
      !isFavoritesInitialLoading &&
      (!hasUserFavorites || showRecommendCards);
    if (!isUserFavoritesList && !isDesktopEmptyFavorites) {
      if (shouldUseTableLayout) {
        contentMinHeight =
          HOME_MARKET_CATEGORY_REQUEST_LIMIT *
            HOME_MARKET_TABLE_ROW_MIN_HEIGHT +
          32 +
          50;
      } else if (
        !platformEnv.isNativeAndroid &&
        hasUserFavorites &&
        !showRecommendCards
      ) {
        contentMinHeight =
          HOME_MARKET_CATEGORY_REQUEST_LIMIT *
            HOME_MARKET_TABLE_ROW_MIN_HEIGHT +
          50;
      }
    }

    const listContent = (() => {
      if (selectedMarketCategoryId) {
        return (
          <MarketCategoryTokenList
            tokens={categoryTokens}
            isLoading={isCategoryLoading}
            tableLayout={shouldUseTableLayout}
            isTokenInWatchList={isTokenInWatchList}
            onStarPress={handleMarketCategoryStarPress}
            onTokenPress={handleTokenPress}
            onViewMore={handleViewMore}
          />
        );
      }

      // Author intent (#12008 / OK-56230): show the <ListLoading> skeleton for
      // the ENTIRE initial loading window — including the very first render,
      // where usePromiseResult's `isLoading` is still `undefined` (which is why
      // the original code used `isLoading !== false`).
      //
      // Bug it triggers (iOS, RN 0.81.5, Fabric/New Arch): rendering the
      // skeleton on that first `undefined` frame and then swapping it for the
      // real <RichTable> subtree happened while the former collapsible scroll
      // container was running its async Yoga measurement pass. That extra
      // ListLoading→RichTable subtree swap
      // mid-measure moves a shadow node to a new parent and trips the assertion
      // `react_native_assert(YGNodeGetOwner(child) == &yogaNode_)` →
      // hard crash on Home startup. (Confirmed via git bisect to #12008.)
      //
      // `react_native_assert` is a DEBUG-ONLY check (compiled out in Release),
      // so production never hits this crash. Therefore we only soften the gate
      // in dev: `isLoading` (truthy → skip the skeleton on the `undefined`
      // frame, avoiding the extra swap) for dev, and keep the author's original
      // `isLoading !== false` (full skeleton UX) in production.
      const shouldShowInitialSkeleton = platformEnv.isDev
        ? isLoading
        : isLoading !== false;
      if (!initializedRef.current && shouldShowInitialSkeleton) {
        return (
          <ListLoading
            listCount={HOME_MARKET_CATEGORY_REQUEST_LIMIT}
            listContainerProps={{ py: '$0' }}
            listHeaderProps={{
              px: '$3',
              py: '$1.5',
              height: 32,
              display: shouldUseTableLayout ? 'flex' : 'none',
            }}
            itemProps={{ height: HOME_MARKET_TABLE_ROW_MIN_HEIGHT }}
          />
        );
      }

      // Empty state: show card layout. Stored favorites that never become
      // rows would otherwise keep an empty table and hide the recommend grid.
      if (!hasUserFavorites || showRecommendCards) {
        if (favoriteTokens.length === 0) {
          return (
            <Stack alignItems="center" justifyContent="center" p="$8">
              <SizableText size="$bodyLg" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.global_no_data,
                })}
              </SizableText>
            </Stack>
          );
        }

        return (
          <YStack px="$pagePadding">
            {renderEmptyStateCards()}
            <YStack height={50} pt="$4" alignItems="center">
              {addTokensButton}
            </YStack>
          </YStack>
        );
      }

      // User has favorites: show table/list layout
      return renderUserFavoritesList();
    })();

    const content = (
      <YStack testID="home-market-content" minHeight={contentMinHeight}>
        {listContent}
      </YStack>
    );

    return (
      <YStack>
        <YStack px={shouldUseTableLayout ? '$pagePadding' : undefined}>
          {shouldHideCategorySelector ? (
            <Stack h="$10" />
          ) : (
            <CategorySelector
              categories={homeCategories}
              selectedCategoryId={resolvedSelectedCategoryId}
              onSelectCategory={setSelectedCategoryId}
              showBorder={false}
              showHorizontalPadding={false}
            />
          )}
        </YStack>
        {platformEnv.isDesktop ? (
          <HeightTransition
            duration={shouldUseTableLayout ? undefined : 0}
            initialHeight={contentMinHeight}
            style={shouldUseTableLayout ? undefined : { overflow: 'visible' }}
          >
            {content}
          </HeightTransition>
        ) : (
          content
        )}
      </YStack>
    );
  }, [
    categoryTokens,
    favoriteTokens.length,
    handleMarketCategoryStarPress,
    handleTokenPress,
    handleViewMore,
    hasUserFavorites,
    showRecommendCards,
    homeCategories,
    intl,
    isCategoryLoading,
    isFavoritesInitialLoading,
    isTokenInWatchList,
    isLoading,
    renderEmptyStateCards,
    renderUserFavoritesList,
    selectedMarketCategoryId,
    addTokensButton,
    resolvedSelectedCategoryId,
    shouldHideCategorySelector,
    shouldUseTableLayout,
  ]);

  return (
    <RichBlock
      title={intl.formatMessage({ id: ETranslations.global_market })}
      headerContainerProps={{ px: '$pagePadding' }}
      content={renderContent()}
      plainContentContainer
    />
  );
}

export { PopularTrading };
