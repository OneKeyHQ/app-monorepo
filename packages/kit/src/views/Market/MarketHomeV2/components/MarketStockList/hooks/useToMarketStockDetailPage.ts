import { useCallback } from 'react';

import { type RouteProp, useRoute } from '@react-navigation/native';

import type { IPageNavigationProp } from '@onekeyhq/components';
import {
  ESplitViewType,
  rootNavigationRef,
  switchTabAsync,
  useIsModalPage,
  useMedia,
  useSplitViewType,
} from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useTokenDetailActions } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { buildMarketStockDetailPreview } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPreview';
import { useIsInMarketSideList } from '@onekeyhq/kit/src/views/Market/MarketTabLayout/MarketTwoColumnContext';
import {
  buildReplacedMarketDetailParams,
  getCurrentMarketStockDetailRoute,
  openOrReplaceMarketDetailRoute,
  prepareMarketDetailTabBarTransition,
  replaceFocusedMarketDetailRoute,
} from '@onekeyhq/kit/src/views/Market/utils/marketDetailNavigation';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  type IMarketStockDetailInitialSection,
  type ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { closeExtensionPopupAfterExpandTabOpen } from '@onekeyhq/shared/src/utils/extUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type {
  IMarketStockDetailPreview,
  IMarketStockPublicItem,
} from '@onekeyhq/shared/types/marketV2';

interface IUseToMarketStockDetailPageOptions {
  replaceCurrentDetail?: boolean;
  // Entry reported by detail analytics when the target does not set its own.
  from?: EEnterWay;
  // Analytics-only list context reported with the detail entry.
  entryCategory?: string;
}

export type IMarketStockDetailNavigationTarget = IMarketStockDetailPreview &
  Partial<
    Pick<
      IMarketStockPublicItem,
      'price' | 'priceChange24hPercent' | 'quoteUpdatedAt'
    >
  > & {
    tokenAddress?: string;
    networkId?: string;
    isNative?: boolean;
    initialSection?: IMarketStockDetailInitialSection;
    from?: EEnterWay;
  };

export type IMarketStockDetailNavigationInput =
  | string
  | IMarketStockDetailNavigationTarget;

function readMarketStockDetailParams(params: unknown):
  | {
      isNative?: unknown;
      stockId?: string;
      tokenAddress?: unknown;
    }
  | undefined {
  if (!params || typeof params !== 'object') {
    return undefined;
  }
  const record = params as Record<string, unknown>;
  return {
    isNative: record.isNative,
    stockId: typeof record.stockId === 'string' ? record.stockId : undefined,
    tokenAddress: record.tokenAddress,
  };
}

export function hasExplicitMarketStockTokenIdentity(params?: {
  isNative?: unknown;
  tokenAddress?: unknown;
}): boolean {
  const tokenAddress =
    typeof params?.tokenAddress === 'string' ? params.tokenAddress.trim() : '';
  return Boolean(tokenAddress) || params?.isNative === true;
}

export function shouldRetainCurrentStockTokenDetail({
  currentHasExplicitToken,
  currentStockId,
  nextHasTokenParams,
  nextStockId,
  replaceCurrentDetail,
}: {
  currentHasExplicitToken: boolean;
  currentStockId?: string;
  nextHasTokenParams: boolean;
  nextStockId: string;
  replaceCurrentDetail?: boolean;
}): boolean {
  // Only an unresolved same-stock reselection may keep the loaded quote. An
  // explicit variant must not survive a base-stock tap: the route drops that
  // identity and the provider falls back to the default variant.
  return Boolean(
    replaceCurrentDetail &&
    !nextHasTokenParams &&
    !currentHasExplicitToken &&
    currentStockId?.trim().toUpperCase() === nextStockId.trim().toUpperCase(),
  );
}

export function useToMarketStockDetailPage(
  hookOptions?: IUseToMarketStockDetailPageOptions,
) {
  // In the compact list beside an iPad detail, opening a token replaces the
  // detail shown next to it instead of stacking another one.
  const isInMarketSideList = useIsInMarketSideList();
  const options = isInMarketSideList
    ? { ...hookOptions, replaceCurrentDetail: true }
    : hookOptions;
  const navigation =
    useAppNavigation<IPageNavigationProp<ITabMarketParamList>>();
  const currentRoute = useRoute<RouteProp<ITabMarketParamList>>();
  const currentRouteName = currentRoute.name;
  const currentStockId =
    currentRoute.params && 'stockId' in currentRoute.params
      ? currentRoute.params.stockId
      : undefined;
  const tokenDetailActions = useTokenDetailActions();
  const splitViewType = useSplitViewType();
  const isModalPage = useIsModalPage();
  const media = useMedia();
  const preloadLayout =
    media.gtLg && !platformEnv.isNative ? 'desktop' : 'mobile';

  return useCallback(
    async (
      stock: IMarketStockDetailNavigationInput,
      request?: {
        isCurrentRequest: () => boolean;
        onNavigationStart?: () => void;
      },
    ): Promise<boolean> => {
      if (
        travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
        'travel-mode'
      ) {
        return false;
      }
      const isCurrentRequest = request?.isCurrentRequest ?? (() => true);
      if (!isCurrentRequest()) return false;
      const stockId = typeof stock === 'string' ? stock : stock.stockId;
      const stockPreview = typeof stock === 'string' ? undefined : stock;
      // Snapshot quotes are an in-memory native header optimization, never URL params.
      const stockPreviewQuote =
        platformEnv.isNative && stockPreview
          ? buildMarketStockDetailPreview(stockPreview)?.quote
          : undefined;
      const stockTokenParams =
        stockPreview?.tokenAddress && stockPreview.networkId
          ? {
              tokenAddress: stockPreview.tokenAddress,
              network:
                networkUtils.getNetworkShortCode({
                  networkId: stockPreview.networkId,
                }) || stockPreview.networkId,
              isNative: stockPreview.isNative,
            }
          : undefined;
      const currentStockDetailParams = readMarketStockDetailParams(
        getCurrentMarketStockDetailRoute() ??
          (currentStockId ? currentRoute.params : undefined),
      );
      const currentStockDetailId =
        currentStockDetailParams?.stockId ?? currentStockId;
      const shouldKeepCurrentStockTokenDetail =
        shouldRetainCurrentStockTokenDetail({
          currentHasExplicitToken: hasExplicitMarketStockTokenIdentity(
            currentStockDetailParams,
          ),
          currentStockId: currentStockDetailId,
          nextHasTokenParams: Boolean(stockTokenParams),
          nextStockId: stockId,
          replaceCurrentDetail: options?.replaceCurrentDetail,
        });
      const entryFrom = stockPreview?.from ?? options?.from;
      const shouldSkipListDetailPreload =
        platformEnv.isNative &&
        !platformEnv.isNativeIOSPad &&
        entryFrom === EEnterWay.MarketList &&
        !options?.replaceCurrentDetail;
      if (!shouldSkipListDetailPreload) {
        const preloadPromise = preloadMarketDetailV2Page({
          includeBodyModules: true,
          includeHeavyModules: true,
          isStockRoute: true,
          layout: preloadLayout,
        });
        if (platformEnv.isNative) {
          await preloadPromise;
        }
      }

      if (!isCurrentRequest()) return false;

      if (
        platformEnv.isNative &&
        options?.replaceCurrentDetail &&
        isModalPage
      ) {
        // Dismiss the root overlay before updating its child stack, so its
        // captured navigation state cannot restore the previous detail route.
        request?.onNavigationStart?.();
        await switchTabAsync(ETabRoutes.Market);
        if (!isCurrentRequest()) return false;
      }

      if (!shouldKeepCurrentStockTokenDetail) {
        tokenDetailActions.current.prepareStockTokenDetail({
          tokenAddress: stockTokenParams?.tokenAddress ?? '',
          networkId: stockPreview?.networkId ?? '',
          isNative: stockTokenParams?.isNative,
        });
      }

      if (
        splitViewType !== ESplitViewType.UNKNOWN &&
        !options?.replaceCurrentDetail
      ) {
        appEventBus.emit(
          EAppEventBusNames.CleanTokenDetailInTabletDetailView,
          undefined,
        );
      }

      if (
        platformEnv.isExtensionUiPopup ||
        platformEnv.isExtensionUiSidePanel
      ) {
        const { default: backgroundApiProxy } =
          await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
        await backgroundApiProxy.serviceApp.openExtensionMarketStockDetail({
          stockId,
          ...(stockPreview
            ? {
                stockPreviewSymbol: stockPreview.symbol,
                stockPreviewName: stockPreview.name,
                stockPreviewLogoUrl: stockPreview.logoUrl,
              }
            : undefined),
          ...stockTokenParams,
          from: platformEnv.isExtensionUiPopup
            ? EEnterWay.ExtensionPopup
            : EEnterWay.ExtensionSidePanel,
          ...(options?.entryCategory
            ? { entryCategory: options.entryCategory }
            : undefined),
        });
        closeExtensionPopupAfterExpandTabOpen();
        return true;
      }

      const entryCategoryParams = options?.entryCategory
        ? { entryCategory: options.entryCategory }
        : undefined;

      if (options?.replaceCurrentDetail) {
        const stockDetailParams = {
          stockId,
          ...stockTokenParams,
          ...(entryFrom ? { from: entryFrom } : undefined),
          ...entryCategoryParams,
          ...(stockPreview
            ? {
                stockPreviewSymbol: stockPreview.symbol,
                stockPreviewName: stockPreview.name,
                stockPreviewLogoUrl: stockPreview.logoUrl,
                ...(stockPreviewQuote ? { stockPreviewQuote } : undefined),
              }
            : undefined),
        };
        if (isModalPage) {
          const marketTab = ETabRoutes.Market;
          const replacedCurrentDetail = openOrReplaceMarketDetailRoute({
            routeName: ETabMarketRoutes.MarketStockDetail,
            params: stockDetailParams,
          });
          if (!platformEnv.isNative) {
            request?.onNavigationStart?.();
            await switchTabAsync(marketTab);
          }
          if (replacedCurrentDetail) return true;
          if (!isCurrentRequest()) return false;
          if (
            replaceFocusedMarketDetailRoute({
              routeName: ETabMarketRoutes.MarketStockDetail,
              params: stockDetailParams,
            })
          ) {
            return true;
          }
          if (!rootNavigationRef.current) return false;
          rootNavigationRef.current.navigate(ERootRoutes.Main, {
            screen: marketTab,
            params: {
              screen: ETabMarketRoutes.MarketStockDetail,
              params: stockDetailParams,
            },
          });
          prepareMarketDetailTabBarTransition();
        } else {
          if (
            !platformEnv.isNative &&
            currentRouteName !== ETabMarketRoutes.MarketStockDetail &&
            openOrReplaceMarketDetailRoute({
              routeName: ETabMarketRoutes.MarketStockDetail,
              params: stockDetailParams,
            })
          ) {
            return true;
          }
          if (
            (platformEnv.isDesktop || platformEnv.isWeb) &&
            currentRouteName === ETabMarketRoutes.MarketStockDetail
          ) {
            navigation.setParams(
              buildReplacedMarketDetailParams(stockDetailParams),
            );
          } else {
            // Reset the tab stack so returning from the selected stock does not
            // reveal a previously viewed non-stock detail.
            navigation.popToTop();
            navigation.push(
              ETabMarketRoutes.MarketStockDetail,
              stockDetailParams,
            );
            prepareMarketDetailTabBarTransition();
          }
        }
        return true;
      }

      if (!rootNavigationRef.current) return false;
      rootNavigationRef.current.navigate(ERootRoutes.Main, {
        screen: ETabRoutes.Market,
        params: {
          screen: ETabMarketRoutes.MarketStockDetail,
          params: {
            stockId,
            ...stockTokenParams,
            ...(stockPreview
              ? {
                  stockPreviewSymbol: stockPreview.symbol,
                  stockPreviewName: stockPreview.name,
                  stockPreviewLogoUrl: stockPreview.logoUrl,
                  ...(stockPreviewQuote ? { stockPreviewQuote } : undefined),
                }
              : undefined),
            ...(stockPreview?.initialSection
              ? { initialSection: stockPreview.initialSection }
              : undefined),
            ...(entryFrom ? { from: entryFrom } : undefined),
            ...entryCategoryParams,
          },
        },
      });
      prepareMarketDetailTabBarTransition();
      return true;
    },
    [
      navigation,
      currentRoute.params,
      currentStockId,
      currentRouteName,
      isModalPage,
      options?.replaceCurrentDetail,
      options?.from,
      options?.entryCategory,
      preloadLayout,
      splitViewType,
      tokenDetailActions,
    ],
  );
}
