import { useCallback, useEffect } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import type { IPageNavigationProp } from '@onekeyhq/components';
import { Toast, rootNavigationRef, useMedia } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useTokenDetailActions } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { useOpenMarketDetailChart } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useOpenMarketDetailChart';
import { prewarmMarketTokenImages } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { buildMarketTokenDetailPreview } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPreview';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import { useMarketSideListOptions } from '@onekeyhq/kit/src/views/Market/MarketTabLayout/MarketTwoColumnContext';
import {
  buildReplacedMarketDetailParams,
  canReuseMarketDetailRoute,
  isCurrentMarketTabRoute,
  openOrReplaceMarketDetailRoute,
  prepareMarketDetailTabBarTransition,
} from '@onekeyhq/kit/src/views/Market/utils/marketDetailNavigation';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  type ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';
import { requireMarketAssetVariant } from '@onekeyhq/shared/src/utils/marketAssetVariant';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import { getMarketToken24hQuote } from '../utils/tokenListHelpers';

import type { IMarketToken as IMarketHomeToken } from '../MarketTokenData';

interface IMarketToken extends Partial<IMarketHomeToken> {
  tokenAddress: string;
  networkId: string;
  symbol: string;
  isNative?: boolean;
  marketTokenId?: string;
  marketVariantId?: string;
  skipMarketDataFetch?: boolean;
  disableTrade?: boolean;
  showFavoriteButton?: boolean;
  tokenDetailPreview?: IMarketTokenDetailPreview;
  // Symbol a stock route keeps for its preview and analytics.
  stockPreviewSymbol?: string;
}

interface IUseToDetailPageOptions {
  /**
   * Switch to Market tab first before navigating to detail page.
   * - On mobile (native): switches to Discovery tab first, then pushes detail
   * - On desktop/web: switches to Market tab first, then pushes detail
   */
  switchToMarketTabFirst?: boolean;
  /**
   * Where the navigation originated from
   */
  from?: EEnterWay;
  /**
   * Controls whether the detail page displays the favorite/watchlist button.
   */
  showFavoriteButton?: boolean;
  /**
   * Preserves the Market list category so desktop detail can select the
   * matching information architecture (for example Top Coins vs Trending).
   */
  marketTokenCategory?: string;
  /**
   * Analytics-only list context (for example the watchlist) for rows that
   * carry no `marketTokenCategory`. Stock rows fall back to
   * `marketTokenCategory`, which their route does not keep.
   */
  entryCategory?: string;
  /**
   * Avoid stacking another detail page when switching assets from Market detail.
   * A different detail route is replaced, while the same route is updated in place.
   */
  replaceCurrentDetail?: boolean;
}

// All entry rows navigate the same UI router. A newer selection must also
// supersede pending navigation started by a different hook instance.
const navigationGenerationRef = { current: 0 };

export function useToDetailPage(hookOptions?: IUseToDetailPageOptions) {
  const options: IUseToDetailPageOptions | undefined =
    useMarketSideListOptions(hookOptions);
  const intl = useIntl();
  const navigation =
    useAppNavigation<IPageNavigationProp<ITabMarketParamList>>();
  const { name: currentRouteName } = useRoute();
  const tokenDetailActions = useTokenDetailActions();
  const openMarketDetailChart = useOpenMarketDetailChart();
  const media = useMedia();
  const preloadLayout =
    media.gtLg && !platformEnv.isNative ? 'desktop' : 'mobile';

  useEffect(() => {
    void preloadMarketDetailV2Page();
  }, []);

  const buildPreviewTokenDetail = useCallback((item: IMarketToken) => {
    if (item.tokenDetailPreview) {
      return item.tokenDetailPreview;
    }

    const previewAddress = item.address ?? item.tokenAddress;

    if ((!previewAddress && !item.isNative) || !item.name) {
      return undefined;
    }

    const homeItem = item as IMarketHomeToken;
    const tokenDetailPreview = buildMarketTokenDetailPreview({
      ...homeItem,
      address: previewAddress,
      networkId: item.networkId,
      symbol: item.symbol,
      isNative: item.isNative,
      ...getMarketToken24hQuote(homeItem),
    });

    return tokenDetailPreview;
  }, []);

  const toMarketDetailPage = useCallback(
    async (
      selectedItem: IMarketToken,
      // Given when the navigation waited after the tap.
      { tappedAt = Date.now() }: { tappedAt?: number } = {},
    ) => {
      if (
        travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
        'travel-mode'
      ) {
        return;
      }
      let item = selectedItem;
      const navigationGeneration = navigationGenerationRef.current + 1;
      navigationGenerationRef.current = navigationGeneration;
      const stockId = resolveMarketStockId({
        stockId: item.stockId,
        stock: item.stock,
      });
      const pendingMarketAssetId =
        platformEnv.isNative && !stockId ? item.assetId : undefined;
      if (item.assetId && !pendingMarketAssetId && !stockId) {
        let assetDetailFetched = false;
        try {
          const { default: backgroundApiProxy } =
            await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
          if (navigationGenerationRef.current !== navigationGeneration) return;
          const detail =
            await backgroundApiProxy.serviceMarket.fetchMarketAssetDetail({
              assetId: item.assetId,
              currency: 'usd',
              autoHandleError: false,
            });
          assetDetailFetched = true;
          if (navigationGenerationRef.current !== navigationGeneration) {
            return;
          }
          const selectedVariant = requireMarketAssetVariant({
            detail,
            networkId: item.networkId,
            tokenAddress: item.tokenAddress,
            isNative: item.isNative,
          });
          item = {
            ...item,
            marketTokenId: item.assetId,
            marketVariantId: selectedVariant.variantId,
            networkId: selectedVariant.networkId,
            tokenAddress: selectedVariant.tokenAddress,
            address: selectedVariant.tokenAddress,
            isNative: selectedVariant.isNative,
          };
        } catch {
          if (navigationGenerationRef.current !== navigationGeneration) {
            return;
          }
          if (!assetDetailFetched && item.networkId) {
            // Search rows retain a usable chain identity if asset lookup fails.
            // A successful response with a missing variant must still fail.
            item = { ...item, assetId: undefined };
          } else {
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
            return;
          }
        }
      }
      const resolvedItem = item;
      const marketTokenCategory = item.assetId
        ? MARKET_TOP_COINS_CATEGORY_ID
        : options?.marketTokenCategory;
      const shouldSkipListDetailPreload =
        platformEnv.isNative &&
        !platformEnv.isNativeIOSPad &&
        options?.from === EEnterWay.MarketList &&
        !options?.replaceCurrentDetail &&
        !options?.switchToMarketTabFirst;
      const marketDetailShellPreloadPromise = shouldSkipListDetailPreload
        ? undefined
        : preloadMarketDetailV2Page({
            includeBodyModules: !pendingMarketAssetId,
            includeHeavyModules: true,
            isStockRoute: Boolean(stockId),
            layout: preloadLayout,
          });
      const shortCode = networkUtils.getNetworkShortCode({
        networkId: resolvedItem.networkId,
      });
      const showFavoriteButton =
        typeof resolvedItem.showFavoriteButton === 'boolean'
          ? resolvedItem.showFavoriteButton
          : options?.showFavoriteButton;
      const marketTokenId = pendingMarketAssetId ?? resolvedItem.marketTokenId;

      const tokenParams = {
        tokenAddress: resolvedItem.tokenAddress,
        network: pendingMarketAssetId
          ? resolvedItem.networkId
          : shortCode || resolvedItem.networkId,
        isNative: resolvedItem.isNative,
        from: options?.from,
        ...(marketTokenId ? { marketTokenId } : undefined),
        ...(pendingMarketAssetId
          ? {
              pendingMarketAsset: {
                symbol: resolvedItem.symbol || pendingMarketAssetId,
                name:
                  resolvedItem.name ?? resolvedItem.tokenDetailPreview?.name,
                logoUrl:
                  resolvedItem.tokenImageUri ??
                  resolvedItem.tokenDetailPreview?.tokenImageUri,
                price:
                  resolvedItem.price ?? resolvedItem.tokenDetailPreview?.price,
                change24h:
                  getMarketToken24hQuote(resolvedItem as IMarketHomeToken)
                    .change24h ?? resolvedItem.tokenDetailPreview?.change24h,
              },
            }
          : undefined),
        ...(resolvedItem.marketVariantId
          ? { marketVariantId: resolvedItem.marketVariantId }
          : undefined),
        ...(resolvedItem.skipMarketDataFetch
          ? { skipMarketDataFetch: true }
          : undefined),
        ...(typeof resolvedItem.disableTrade === 'boolean'
          ? { disableTrade: resolvedItem.disableTrade }
          : undefined),
        ...(marketTokenCategory ? { marketTokenCategory } : undefined),
        ...(options?.entryCategory
          ? { entryCategory: options.entryCategory }
          : undefined),
        ...(typeof showFavoriteButton === 'boolean'
          ? { showFavoriteButton }
          : undefined),
      };
      const stockEntryCategory =
        options?.entryCategory ?? options?.marketTokenCategory;
      const stockParams = stockId
        ? {
            stockId,
            tokenAddress: tokenParams.tokenAddress,
            network: tokenParams.network,
            isNative: tokenParams.isNative,
            from: options?.from,
            ...(resolvedItem.stockPreviewSymbol
              ? { stockPreviewSymbol: resolvedItem.stockPreviewSymbol }
              : undefined),
            ...(stockEntryCategory
              ? { entryCategory: stockEntryCategory }
              : undefined),
            ...(typeof tokenParams.disableTrade === 'boolean'
              ? { disableTrade: tokenParams.disableTrade }
              : undefined),
            ...(typeof tokenParams.showFavoriteButton === 'boolean'
              ? { showFavoriteButton: tokenParams.showFavoriteButton }
              : undefined),
          }
        : undefined;
      const navigationPreview =
        stockId || pendingMarketAssetId
          ? undefined
          : buildPreviewTokenDetail(resolvedItem);
      if (navigationPreview) {
        prewarmMarketTokenImages(navigationPreview);
      }
      // Native keeps its existing eager initialization; other UIs initialize
      // shared preview state only after the destination route takes ownership.
      const routePreview = platformEnv.isNative
        ? resolvedItem.tokenDetailPreview
        : navigationPreview;
      const params =
        stockParams ??
        (routePreview
          ? {
              ...tokenParams,
              legacyTokenPreview: routePreview,
            }
          : tokenParams);
      const detailRouteName = stockId
        ? ETabMarketRoutes.MarketStockDetail
        : ETabMarketRoutes.MarketDetailV2;
      const shouldUpdateCurrentDetail = Boolean(
        options?.replaceCurrentDetail &&
        canReuseMarketDetailRoute(currentRouteName, detailRouteName),
      );
      const shouldReplaceCurrentDetail = Boolean(
        options?.replaceCurrentDetail && !shouldUpdateCurrentDetail,
      );
      // Assets and stocks chart their own data, not the token's.
      if (!stockId && !marketTokenId) {
        openMarketDetailChart({
          isNative: Boolean(resolvedItem.isNative),
          isPageReused:
            shouldUpdateCurrentDetail ||
            Boolean(
              options?.switchToMarketTabFirst &&
              isCurrentMarketTabRoute(detailRouteName),
            ),
          marketTokenCategory,
          networkId: resolvedItem.networkId,
          openedAt: tappedAt,
          symbol: resolvedItem.symbol,
          tokenAddress: navigationPreview?.address ?? resolvedItem.tokenAddress,
        });
      }

      // Check if in extension popup/side panel
      if (
        platformEnv.isExtensionUiPopup ||
        platformEnv.isExtensionUiSidePanel
      ) {
        // Determine the appropriate enter source
        const enterSource = platformEnv.isExtensionUiPopup
          ? EEnterWay.ExtensionPopup
          : EEnterWay.ExtensionSidePanel;

        const { default: backgroundApiProxy } =
          await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
        if (navigationGenerationRef.current !== navigationGeneration) {
          return;
        }
        if (stockId) {
          await backgroundApiProxy.serviceApp.openExtensionMarketStockDetail({
            stockId,
            ...(resolvedItem.stockPreviewSymbol
              ? { stockPreviewSymbol: resolvedItem.stockPreviewSymbol }
              : undefined),
            tokenAddress: tokenParams.tokenAddress,
            network: tokenParams.network,
            isNative: tokenParams.isNative,
            disableTrade: tokenParams.disableTrade,
            showFavoriteButton: tokenParams.showFavoriteButton,
            from: tokenParams.from || enterSource,
            ...(stockEntryCategory
              ? { entryCategory: stockEntryCategory }
              : undefined),
          });
        } else {
          try {
            await backgroundApiProxy.serviceApp.openExtensionMarketTokenDetail({
              ...tokenParams,
              from: tokenParams.from || enterSource,
              tokenDetailPreview: navigationPreview,
            });
          } catch {
            if (navigationGenerationRef.current !== navigationGeneration)
              return;
            Toast.error({
              title: intl.formatMessage({
                id: ETranslations.global_an_error_occurred,
              }),
            });
            return;
          }
        }
        if (navigationGenerationRef.current !== navigationGeneration) {
          return;
        }
        closeExtensionPopupAfterExpandTabOpen();
      } else if (options?.switchToMarketTabFirst) {
        if (stockId) {
          tokenDetailActions.current.prepareStockTokenDetail({
            tokenAddress: resolvedItem.tokenAddress,
            networkId: resolvedItem.networkId,
            isNative: resolvedItem.isNative,
          });
        } else if (platformEnv.isNative) {
          if (!navigationPreview) {
            tokenDetailActions.current.clearTokenDetail();
          } else {
            tokenDetailActions.current.prepareTokenDetailPreview(
              navigationPreview,
            );
          }
        }

        const targetTab = ETabRoutes.Market;

        if (marketDetailShellPreloadPromise && !pendingMarketAssetId) {
          await marketDetailShellPreloadPromise;
          if (navigationGenerationRef.current !== navigationGeneration) {
            return;
          }
        }
        // Select the tab and detail together. Desktop preview state is initialized
        // by the destination route, never by the still-visible previous detail.
        rootNavigationRef.current?.navigate(ERootRoutes.Main, {
          screen: targetTab,
          params: {
            screen: detailRouteName,
            params,
          },
        });
        prepareMarketDetailTabBarTransition();
      } else {
        if (stockId) {
          tokenDetailActions.current.prepareStockTokenDetail({
            tokenAddress: resolvedItem.tokenAddress,
            networkId: resolvedItem.networkId,
            isNative: resolvedItem.isNative,
          });
        } else if (platformEnv.isNative) {
          if (navigationPreview) {
            tokenDetailActions.current.prepareTokenDetailPreview(
              navigationPreview,
            );
          } else {
            tokenDetailActions.current.clearTokenDetail();
          }
        }

        if (
          platformEnv.isNative &&
          marketDetailShellPreloadPromise &&
          !pendingMarketAssetId
        ) {
          await marketDetailShellPreloadPromise;
          if (navigationGenerationRef.current !== navigationGeneration) {
            return;
          }
        }
        if (
          shouldReplaceCurrentDetail &&
          !platformEnv.isNative &&
          openOrReplaceMarketDetailRoute({
            routeName: detailRouteName,
            params: params as Record<string, unknown>,
          })
        ) {
          return;
        }
        if (shouldUpdateCurrentDetail) {
          navigation.setParams(
            buildReplacedMarketDetailParams(params as Record<string, unknown>),
          );
        } else if (stockId) {
          if (shouldReplaceCurrentDetail) {
            navigation.replace(ETabMarketRoutes.MarketStockDetail, params);
          } else {
            navigation.push(ETabMarketRoutes.MarketStockDetail, params);
          }
        } else if (shouldReplaceCurrentDetail) {
          navigation.replace(ETabMarketRoutes.MarketDetailV2, params);
        } else {
          navigation.push(ETabMarketRoutes.MarketDetailV2, params);
        }
        if (!shouldUpdateCurrentDetail) {
          prepareMarketDetailTabBarTransition();
        }
      }
    },
    [
      currentRouteName,
      intl,
      navigation,
      buildPreviewTokenDetail,
      openMarketDetailChart,
      options?.switchToMarketTabFirst,
      options?.from,
      options?.marketTokenCategory,
      options?.entryCategory,
      options?.replaceCurrentDetail,
      options?.showFavoriteButton,
      preloadLayout,
      tokenDetailActions,
    ],
  );

  return toMarketDetailPage;
}
