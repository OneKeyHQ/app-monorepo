import { useCallback, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Button,
  NumberSizeableText,
  Page,
  ScrollView,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IMarketPreferredToken,
  IMarketTokenDetail,
} from '@onekeyhq/shared/types/market';

import { MarketTokenIcon } from '../../../Market/components/MarketTokenIcon';
import { MarketWatchListProviderMirrorV2 } from '../../../Market/MarketWatchListProviderMirrorV2';
import {
  ASSET_MARKET_PAGE_CONTENT_STYLE,
  AssetMarketPriceChange,
  AssetMarketSimpleChart,
} from '../../components/AssetMarketSimpleChart';
import {
  ViewInMarketButton,
  buildCoinMarketDetailTarget,
} from '../../components/ViewInMarketButton';

import type { IStockSimpleChartRangeChange } from '../../../Market/MarketDetailV2/components/StockSimpleChart';

const USD_PRICE_FORMATTER_OPTIONS = { currency: '$' };

export function NativeMarketDetailContent({
  coinGeckoId,
  preferredToken,
  tokenImageUri,
  tokenSymbol,
}: {
  coinGeckoId: string;
  preferredToken?: IMarketPreferredToken;
  tokenImageUri?: string;
  tokenSymbol?: string;
}) {
  const intl = useIntl();
  const networkId = preferredToken?.networkId;
  const [rangeChange, setRangeChange] =
    useState<IStockSimpleChartRangeChange>();
  const lastTokenRef = useRef<IMarketTokenDetail | undefined>(undefined);
  const {
    result: token,
    isLoading,
    run: retry,
  } = usePromiseResult(
    async () => {
      try {
        const response =
          await backgroundApiProxy.serviceMarket.fetchMarketTokenDetail(
            coinGeckoId,
            true,
            USD_CURRENCY_ID,
          );
        lastTokenRef.current = response;
        return response;
      } catch {
        // Preserve the chart on polling failures; initial failures expose retry.
        return lastTokenRef.current;
      }
    },
    [coinGeckoId],
    {
      watchLoading: true,
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 45 }),
    },
  );
  const marketTarget = useMemo(
    () =>
      token
        ? buildCoinMarketDetailTarget({ coinGeckoId, token, preferredToken })
        : undefined,
    [coinGeckoId, preferredToken, token],
  );
  const renderHeaderTitle = useCallback(
    () => (
      <XStack gap="$2" alignItems="center">
        <MarketTokenIcon
          uri={tokenImageUri || token?.image || ''}
          uris={
            tokenImageUri && token?.image
              ? [tokenImageUri, token.image]
              : undefined
          }
          size="sm"
          networkId={networkId}
          symbol={tokenSymbol ?? token?.symbol}
        />
        <SizableText size="$headingLg" numberOfLines={1}>
          {tokenSymbol ?? token?.symbol}
        </SizableText>
      </XStack>
    ),
    [networkId, token?.image, token?.symbol, tokenImageUri, tokenSymbol],
  );

  return (
    <Page>
      <Page.Header headerTitle={renderHeaderTitle} />
      <Page.Body>
        {token ? (
          <ScrollView
            testID="native-asset-market-detail"
            contentContainerStyle={ASSET_MARKET_PAGE_CONTENT_STYLE}
          >
            <YStack px="$5" py="$3" gap="$1">
              <SizableText size="$headingMd" color="$textSubdued">
                {token.name}
              </SizableText>
              <NumberSizeableText
                size="$heading3xl"
                formatter="price"
                formatterOptions={USD_PRICE_FORMATTER_OPTIONS}
              >
                {token.stats.currentPrice}
              </NumberSizeableText>
              <AssetMarketPriceChange
                change24h={token.stats.performance.priceChangePercentage24h}
                rangeChange={rangeChange}
              />
            </YStack>
            <AssetMarketSimpleChart
              coinGeckoId={coinGeckoId}
              livePrice={token.stats.currentPrice}
              onRangeChange={setRangeChange}
            />
            {marketTarget ? <ViewInMarketButton target={marketTarget} /> : null}
          </ScrollView>
        ) : (
          <Stack flex={1} alignItems="center" justifyContent="center" gap="$2">
            {isLoading !== false ? (
              <Spinner size="large" />
            ) : (
              <>
                <SizableText color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.global_unknown_error_retry_message,
                  })}
                </SizableText>
                <Button
                  testID="native-asset-market-detail-retry"
                  variant="tertiary"
                  onPress={() => void retry()}
                >
                  {intl.formatMessage({ id: ETranslations.global_retry })}
                </Button>
              </>
            )}
          </Stack>
        )}
      </Page.Body>
    </Page>
  );
}

export default function NativeMarketDetail({
  route,
}: IPageScreenProps<
  IModalAssetDetailsParamList,
  EModalAssetDetailRoutes.MarketDetail
>) {
  return (
    <MarketWatchListProviderMirrorV2
      storeName={EJotaiContextStoreNames.marketWatchListV2}
    >
      <NativeMarketDetailContent
        key={route.params.token}
        coinGeckoId={route.params.token}
        preferredToken={route.params.preferredToken}
        tokenImageUri={route.params.tokenImageUri}
        tokenSymbol={route.params.tokenSymbol}
      />
    </MarketWatchListProviderMirrorV2>
  );
}
