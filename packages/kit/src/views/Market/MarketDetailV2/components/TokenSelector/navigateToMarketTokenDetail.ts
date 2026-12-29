import { rootNavigationRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useTokenDetailActions } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { requireMarketAssetVariant } from '@onekeyhq/shared/src/utils/marketAssetVariant';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import {
  openOrReplaceMarketDetailRoute,
  prepareMarketDetailTabBarTransition,
  replaceFocusedMarketDetailRoute,
} from '../../../utils/marketDetailNavigation';
import { prewarmMarketTokenDetailPreviewImages } from '../../utils/marketDetailImagePreload';
import { resolveMarketStockId } from '../../utils/resolveIsStockToken';

export async function navigateToMarketTokenDetail(
  selectedToken: {
    address: string;
    networkId: string;
    isNative?: boolean;
    assetId?: string;
    symbol?: string;
    name?: string;
    logoUrl?: string;
    price?: number;
    change24h?: number;
    stockId?: string;
  },
  opts: {
    tokenDetailActions: {
      current: Pick<
        ReturnType<typeof useTokenDetailActions>['current'],
        | 'prepareStockTokenDetail'
        | 'changeActiveToken'
        | 'prepareTokenDetailPreview'
        | 'clearTokenDetail'
      >;
    };
    beforeNavigate?: () => void;
    isCurrentRequest?: () => boolean;
    onError?: () => void;
    showFavoriteButton?: boolean;
    marketTokenCategory?: string;
    tokenDetailPreview?: IMarketTokenDetailPreview;
  },
) {
  const isCurrentRequest = opts.isCurrentRequest ?? (() => true);
  let token = selectedToken;
  let marketVariantId: string | undefined;
  const stockId = resolveMarketStockId({ stockId: token.stockId });
  const pendingMarketAssetId =
    platformEnv.isNative && !stockId ? token.assetId : undefined;
  if (token.assetId && !pendingMarketAssetId && !stockId) {
    let assetDetailFetched = false;
    try {
      const detail =
        await backgroundApiProxy.serviceMarket.fetchMarketAssetDetail({
          assetId: token.assetId,
          currency: 'usd',
          autoHandleError: false,
        });
      assetDetailFetched = true;
      if (!isCurrentRequest()) return;
      const selectedVariant = requireMarketAssetVariant({
        detail,
        networkId: token.networkId,
        tokenAddress: token.address,
        isNative: token.isNative,
      });
      token = {
        ...token,
        address: selectedVariant.tokenAddress,
        networkId: selectedVariant.networkId,
        isNative: selectedVariant.isNative,
      };
      marketVariantId = selectedVariant.variantId;
    } catch {
      if (!isCurrentRequest()) return;
      if (!assetDetailFetched && token.networkId) {
        // Preserve the searched chain when the optional asset lookup is offline.
        token = { ...token, assetId: undefined };
      } else {
        opts.onError?.();
        return;
      }
    }
  }
  prewarmMarketTokenDetailPreviewImages(opts.tokenDetailPreview);

  const shortCode = networkUtils.getNetworkShortCode({
    networkId: token.networkId,
  });

  if (stockId) {
    opts.tokenDetailActions.current.prepareStockTokenDetail({
      tokenAddress: token.address,
      networkId: token.networkId,
      isNative: token.isNative,
    });
  } else if (pendingMarketAssetId) {
    opts.tokenDetailActions.current.clearTokenDetail();
  } else if (platformEnv.isNative) {
    // The page sends its own request. One from here could be answered before
    // the page opens and would take this preview away from it.
    opts.tokenDetailActions.current.prepareTokenDetailPreview(
      opts.tokenDetailPreview,
    );
  } else {
    void opts.tokenDetailActions.current.changeActiveToken({
      tokenAddress: token.address,
      networkId: token.networkId,
      isNative: token.isNative ?? false,
      tokenDetailPreview: opts.tokenDetailPreview,
    });
  }

  const targetTab = ETabRoutes.Market;
  const tokenParams = {
    ...(token.assetId && !stockId
      ? {
          marketTokenId: token.assetId,
          marketVariantId,
          ...(pendingMarketAssetId
            ? {
                pendingMarketAsset: {
                  symbol:
                    token.symbol ||
                    opts.tokenDetailPreview?.symbol ||
                    pendingMarketAssetId,
                  logoUrl:
                    token.logoUrl ?? opts.tokenDetailPreview?.tokenImageUri,
                  name: token.name ?? opts.tokenDetailPreview?.name,
                  price: token.price ?? opts.tokenDetailPreview?.price,
                  change24h:
                    token.change24h ?? opts.tokenDetailPreview?.change24h,
                },
              }
            : undefined),
          marketTokenCategory: MARKET_TOP_COINS_CATEGORY_ID,
        }
      : undefined),
    tokenAddress: token.address,
    network: pendingMarketAssetId
      ? token.networkId
      : shortCode || token.networkId,
    isNative: token.isNative,
    from: EEnterWay.DetailSwitch,
    ...(!stockId &&
    opts.tokenDetailPreview &&
    (platformEnv.isDesktop || platformEnv.isWeb)
      ? { legacyTokenPreview: opts.tokenDetailPreview }
      : undefined),
    ...(!token.assetId && opts.marketTokenCategory
      ? { marketTokenCategory: opts.marketTokenCategory }
      : undefined),
    ...(typeof opts.showFavoriteButton === 'boolean'
      ? { showFavoriteButton: opts.showFavoriteButton }
      : undefined),
  };
  const params = stockId
    ? {
        stockId,
        ...tokenParams,
      }
    : tokenParams;
  const routeName = stockId
    ? ETabMarketRoutes.MarketStockDetail
    : ETabMarketRoutes.MarketDetailV2;
  if (!isCurrentRequest()) {
    return;
  }
  // Update the already-open detail first, while a selector overlay still
  // leaves the tab stack visible in getRootState(). Root-navigating
  // Discovery/Market otherwise stacks another detail page.
  const replacedCurrentDetail = openOrReplaceMarketDetailRoute({
    routeName,
    params: params as Record<string, unknown>,
  });
  opts.beforeNavigate?.();
  if (replacedCurrentDetail) {
    return;
  }
  setTimeout(() => {
    if (!isCurrentRequest()) return;
    // After the selector overlay closes, nested tab state is often missing
    // from getRootState(). Updating the focused detail avoids pushing another
    // page onto Discovery/Market.
    if (
      replaceFocusedMarketDetailRoute({
        routeName,
        params: params as Record<string, unknown>,
      })
    ) {
      return;
    }
    prepareMarketDetailTabBarTransition();
    rootNavigationRef.current?.navigate(ERootRoutes.Main, {
      screen: targetTab,
      params: {
        screen: routeName,
        params,
      },
    });
  }, 100);
}
