import { useCallback, useEffect, useRef, useState } from 'react';

import { useFocusEffect } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  Button,
  Page,
  XStack,
  resetAboveMainRoute,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { findMarketStockTokenVariant } from '@onekeyhq/kit/src/utils/findMarketStockTokenVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isStockTokenVariantTradable } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { isMarketXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IMarketPreferredToken,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/market';
import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';

import { useToDetailPage } from '../../Market/MarketHomeV2/components/MarketTokenList/hooks/useToMarketDetailPage';
import { getLegacyMarketDetailV2RouteParams } from '../../Market/utils/legacyMarketNetwork';
import { AssetDetailsTestIDs } from '../testIDs';

// Lets UIKit finish the dismissal, as `switchTabAsync` does.
const IOS_MODAL_DISMISS_WAIT_MS = 100;
const QUOTE_RETRY_DELAYS_MS = [1000, 3000];
// How long a press waits for a Market asset lookup that is still running.
const ASSET_LOOKUP_PRESS_WAIT_MS = 1500;

type IMarketDetailTarget = Parameters<ReturnType<typeof useToDetailPage>>[0];

export function buildCoinMarketDetailTarget({
  coinGeckoId,
  token,
  preferredToken,
}: {
  coinGeckoId: string;
  token: IMarketTokenDetail;
  preferredToken?: IMarketPreferredToken;
}): IMarketDetailTarget | undefined {
  const { network, tokenAddress, isNative, disableTrade, legacyTokenPreview } =
    getLegacyMarketDetailV2RouteParams({
      marketTokenId: coinGeckoId,
      // CoinGecko can list a native coin under a contract, as it does for POL on
      // Polygon. Without its platforms the wallet's own token is used as is.
      token: preferredToken ? { ...token, detailPlatforms: {} } : token,
      preferredToken,
    });
  // The coin maps to no chain, so Market has no quote to load.
  if (disableTrade) return undefined;
  // Leave out `marketTokenId`: Market has its own asset IDs, and a CoinGecko ID
  // there opens a page without a chart. Market finds the asset by its token.
  return {
    networkId: network,
    tokenAddress,
    isNative,
    symbol: token.symbol,
    name: token.name,
    tokenDetailPreview: legacyTokenPreview,
  };
}

/**
 * The stock a token is issued against, when its stock page can trade that token.
 * A paused token is left out: the stock page would select another issuer's.
 */
async function resolveTradableStockId({
  networkId,
  tokenAddress,
  stock,
}: Pick<IMarketDetailTarget, 'networkId' | 'tokenAddress'> & {
  stock: IMarketStockInfo | undefined;
}) {
  const stockId = stock?.stockId?.trim() || stock?.underlyingAssetTicker;
  if (!stockId) return undefined;
  try {
    const match = await findMarketStockTokenVariant({
      networkId,
      contractAddress: tokenAddress,
      stockId,
    });
    return match.variant && isStockTokenVariantTradable(match.variant)
      ? match.stockId
      : undefined;
  } catch {
    // The token page still works without the stock.
    return undefined;
  }
}

async function fetchQuoteWithRetry({
  networkId,
  tokenAddress,
}: Pick<IMarketDetailTarget, 'networkId' | 'tokenAddress'>) {
  for (const delay of QUOTE_RETRY_DELAYS_MS) {
    try {
      return await backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
        tokenAddress,
        networkId,
        { autoHandleError: false },
      );
    } catch {
      await timerUtils.wait(delay);
    }
  }
  return backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
    tokenAddress,
    networkId,
    { autoHandleError: false },
  );
}

function useMarketQuote({ networkId, tokenAddress }: IMarketDetailTarget) {
  const { result, isLoading } = usePromiseResult(
    async () => {
      const response = await fetchQuoteWithRetry({ networkId, tokenAddress });
      const token = response?.data?.token;
      const hasQuote = Boolean(token?.name && token.price);
      return {
        networkId,
        tokenAddress,
        hasQuote,
        stockId: hasQuote
          ? await resolveTradableStockId({
              networkId,
              tokenAddress,
              stock: token?.stock,
            })
          : undefined,
      };
    },
    [networkId, tokenAddress],
    {
      undefinedResultIfError: true,
      revalidateOnReconnect: true,
      watchLoading: true,
    },
  );
  // The previous token's result stays until the new request settles.
  const quote =
    result?.hasQuote &&
    result.networkId === networkId &&
    result.tokenAddress === tokenAddress
      ? result
      : undefined;
  return { quote, isPending: !quote && isLoading !== false };
}

/**
 * The Market asset of a native coin, such as BTC. The detail page looks it up
 * itself when it is missing, but only after drawing the coin as a plain token,
 * so its chart loads a second time.
 */
function useNativeMarketAsset({ networkId, isNative }: IMarketDetailTarget) {
  const lookupRef = useRef<
    { networkId: string; promise: Promise<string | undefined> } | undefined
  >(undefined);
  const { result, isLoading } = usePromiseResult(
    async () => {
      if (!isNative) return undefined;
      const promise = backgroundApiProxy.serviceMarket
        .resolveNativeMarketAssetId({ networkId })
        // The page can still open as a plain token.
        .catch(() => undefined);
      lookupRef.current = { networkId, promise };
      return { networkId, assetId: await promise };
    },
    [networkId, isNative],
    { revalidateOnReconnect: true, watchLoading: true },
  );
  // The previous coin's result stays until the new lookup settles.
  const settled =
    isNative && result?.networkId === networkId ? result : undefined;
  const isPending = Boolean(isNative) && !settled && isLoading !== false;
  const waitForAssetId = useCallback(async () => {
    const lookup = lookupRef.current;
    if (lookup?.networkId !== networkId) return undefined;
    return Promise.race([
      lookup.promise,
      timerUtils.wait(ASSET_LOOKUP_PRESS_WAIT_MS).then(() => undefined),
    ]);
  }, [networkId]);
  return { assetId: settled?.assetId, isPending, waitForAssetId };
}

/**
 * Closes the asset modal and opens the full Market detail page. A stock token
 * opens its stock page with that token selected for trading.
 * Hidden until Market is known to have a quote or an asset for the token, as the
 * page is blank without one.
 * On native it is the page's footer, and its place is kept during that check so
 * the chart above does not jump.
 */
export function ViewInMarketButton({
  target,
}: {
  target: IMarketDetailTarget;
}) {
  const intl = useIntl();
  const { quote: marketQuote, isPending: isQuotePending } =
    useMarketQuote(target);
  const {
    assetId,
    isPending: isAssetPending,
    waitForAssetId,
  } = useNativeMarketAsset(target);
  const stockId = marketQuote?.stockId;
  const isAvailable = Boolean(marketQuote || assetId);
  const isPending = isQuotePending || isAssetPending;
  const { popStack } = useAppNavigation();
  const toMarketDetailPage = useToDetailPage({
    switchToMarketTabFirst: true,
    from: EEnterWay.WalletTokenDetails,
  });
  // Button's own press loading ends at once, as it never sees the promise of a
  // debounced press or of a page footer.
  const [isOpening, setIsOpening] = useState(false);
  const pressRef = useRef<{ isCancelled: boolean } | undefined>(undefined);
  const { networkId, tokenAddress } = target;
  const cancelPress = useCallback(() => {
    if (pressRef.current) pressRef.current.isCancelled = true;
  }, []);
  // Leaving the page or changing the token drops a press that still waits.
  useFocusEffect(useCallback(() => cancelPress, [cancelPress]));
  useEffect(() => cancelPress, [cancelPress, networkId, tokenAddress]);
  const handlePress = useCallback(async () => {
    if (pressRef.current) return;
    const press = { isCancelled: false };
    pressRef.current = press;
    setIsOpening(true);
    try {
      const tappedAt = Date.now();
      const marketAssetId = isAssetPending ? await waitForAssetId() : assetId;
      // Checked before the dismissal below, which also takes the focus away.
      if (press.isCancelled) return;
      if (platformEnv.isNativeIOS) {
        // Dismissing a modal while the tab changes can orphan native screen
        // stacks on iOS and freeze navigation, so finish one before the other.
        resetAboveMainRoute();
        await timerUtils.wait(IOS_MODAL_DISMISS_WAIT_MS);
      } else {
        popStack();
      }
      await toMarketDetailPage(
        {
          ...target,
          ...(stockId ? { stockId } : undefined),
          ...(marketAssetId
            ? // CoinGecko symbols are lowercase, and the page shows this one first.
              { assetId: marketAssetId, symbol: target.symbol.toUpperCase() }
            : undefined),
        },
        { tappedAt },
      );
    } finally {
      pressRef.current = undefined;
      setIsOpening(false);
    }
  }, [
    assetId,
    isAssetPending,
    popStack,
    stockId,
    target,
    toMarketDetailPage,
    waitForAssetId,
  ]);

  const label = intl.formatMessage({
    id: ETranslations.button_view_full_stock_data_in_markets,
  });

  if (platformEnv.isNative) {
    return isAvailable || isPending ? (
      <Page.Footer
        onConfirm={handlePress}
        onConfirmText={label}
        confirmButtonProps={{
          testID: AssetDetailsTestIDs.viewInMarketBtn,
          variant: 'secondary',
          disabled: !isAvailable,
          opacity: isAvailable ? 1 : 0,
          loading: isOpening,
        }}
      />
    ) : null;
  }

  // Market sends this asset back to its home page on web.
  if (
    !isAvailable ||
    isMarketXmrUnavailableOnWeb({ networkId: target.networkId })
  ) {
    return null;
  }

  return (
    <XStack justifyContent="center" px="$5" py="$4">
      <Button
        testID={AssetDetailsTestIDs.viewInMarketBtn}
        size="small"
        variant="tertiary"
        iconAfter="OpenOutline"
        onPress={handlePress}
        loading={isOpening}
      >
        {label}
      </Button>
    </XStack>
  );
}
