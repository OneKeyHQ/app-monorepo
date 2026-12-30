import { useCallback, useMemo, useState } from 'react';

import { type RouteProp, useRoute } from '@react-navigation/core';

import {
  Badge,
  NumberSizeableText,
  Page,
  ScrollView,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';

import { MarketWatchListProviderMirrorV2 } from '../../../Market/MarketWatchListProviderMirrorV2';
import {
  ASSET_MARKET_PAGE_CONTENT_STYLE,
  AssetMarketPriceChange,
  AssetMarketSimpleChart,
} from '../../components/AssetMarketSimpleChart';
import { ViewInMarketButton } from '../../components/ViewInMarketButton';

import type { IStockSimpleChartRangeChange } from '../../../Market/MarketDetailV2/components/StockSimpleChart';

// The token chart feeds are always priced in USD.
const USD_PRICE_FORMATTER_OPTIONS = { currency: '$' };

function MarketChartContent() {
  const route =
    useRoute<
      RouteProp<
        IModalAssetDetailsParamList,
        EModalAssetDetailRoutes.MarketChart
      >
    >();
  const {
    isNative,
    networkId,
    networkName,
    symbol,
    tokenAddress,
    tokenImageUri,
  } = route.params;
  const { gtMd } = useMedia();
  const { network } = useAccountData({ networkId });
  const resolvedNetworkName = networkName || network?.name || '';
  const [price, setPrice] = useState<number>();
  // The chart reports no price for a range without trades. Its last one is still
  // the token's latest known price.
  const handlePriceUpdate = useCallback((next: number | undefined) => {
    if (next !== undefined) setPrice(next);
  }, []);
  const [rangeChange, setRangeChange] =
    useState<IStockSimpleChartRangeChange>();
  const marketTarget = useMemo(
    () => ({ isNative, networkId, symbol, tokenAddress }),
    [isNative, networkId, symbol, tokenAddress],
  );
  const renderHeaderTitle = useCallback(
    () => (
      <XStack alignItems="center" gap="$2">
        <Token
          size="sm"
          tokenImageUri={tokenImageUri}
          symbol={symbol}
          networkImageUri={!gtMd ? network?.logoURI : undefined}
          networkId={networkId}
        />
        <SizableText size="$headingLg" numberOfLines={1}>
          {symbol}
        </SizableText>
        {gtMd && resolvedNetworkName ? (
          <Badge badgeSize="sm">
            <Badge.Text>{resolvedNetworkName}</Badge.Text>
          </Badge>
        ) : null}
      </XStack>
    ),
    [
      gtMd,
      network?.logoURI,
      networkId,
      resolvedNetworkName,
      symbol,
      tokenImageUri,
    ],
  );

  return (
    <Page>
      <Page.Header headerTitle={renderHeaderTitle} />
      <Page.Body>
        <ScrollView contentContainerStyle={ASSET_MARKET_PAGE_CONTENT_STYLE}>
          <YStack px="$5" py="$3" gap="$1">
            {price === undefined ? (
              <SizableText size="$heading3xl">--</SizableText>
            ) : (
              <NumberSizeableText
                size="$heading3xl"
                formatter="price"
                formatterOptions={USD_PRICE_FORMATTER_OPTIONS}
              >
                {price}
              </NumberSizeableText>
            )}
            <AssetMarketPriceChange rangeChange={rangeChange} />
          </YStack>
          <AssetMarketSimpleChart
            isNative={isNative}
            networkId={networkId}
            tokenAddress={tokenAddress}
            onPriceUpdate={handlePriceUpdate}
            onRangeChange={setRangeChange}
          />
          <ViewInMarketButton target={marketTarget} />
        </ScrollView>
      </Page.Body>
    </Page>
  );
}

export default function MarketChart() {
  return (
    <MarketWatchListProviderMirrorV2
      storeName={EJotaiContextStoreNames.marketWatchListV2}
    >
      <MarketChartContent />
    </MarketWatchListProviderMirrorV2>
  );
}
