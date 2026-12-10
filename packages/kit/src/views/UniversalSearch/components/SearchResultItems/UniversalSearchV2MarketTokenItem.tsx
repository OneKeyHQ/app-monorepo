import { useCallback, useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  IconButton,
  NumberSizeableText,
  SizableText,
  Stack,
  XStack,
  YStack,
  useClipboard,
  useMedia,
} from '@onekeyhq/components';
import { useMarketWatchListV2Atom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2/atoms';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import { CommunityRecognizedBadge } from '@onekeyhq/kit/src/views/Market/components/CommunityRecognizedBadge';
import {
  StockSourceLogo,
  SubtitleBadge,
} from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { TokenTagsPopover } from '@onekeyhq/kit/src/views/Market/components/TokenTagsPopover';
import { getSelectorSearchAssetId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/constants';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  ECopyFrom,
  EWatchlistFrom,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import { listItemPressStyle } from '@onekeyhq/shared/src/style';
import { isMarketSearchStockListing } from '@onekeyhq/shared/src/utils/marketSearchStock';
import {
  formatTokenSymbolForDisplay,
  getTokenPriceChangeStyle,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type {
  EUniversalSearchSource,
  IUniversalSearchMarketStock,
  IUniversalSearchV2MarketToken,
} from '@onekeyhq/shared/types/search';

import { MarketStarV2Deferred } from '../../../Market/components/MarketStarV2Deferred';
import { MarketTokenIcon } from '../../../Market/components/MarketTokenIcon';
import { BaseMarketTokenPrice } from '../../../Market/components/MarketTokenPrice';
import { useUniversalSearchMarketPress } from '../../hooks/useUniversalSearchMarketPress';
import { getMarketSearchMetricAmount } from '../marketSearchMetric';
import { MARKET_DATA_COLUMN_WIDTH } from '../MarketTableHeader';

import {
  formatContractAddress,
  shouldRenderContractAddress,
} from './utils/contractAddress';

export function ContractAddress({
  address,
  compact,
}: {
  address: string;
  compact?: boolean;
}) {
  const { copyText } = useClipboard();
  const contractAddress = formatContractAddress(address);

  if (!address) {
    return null;
  }

  const textSize = compact ? '$bodyXs' : '$bodyMd';
  const iconSize = compact ? '$3' : '$4';
  const gap = compact ? '$0.5' : '$1';

  return (
    <XStack ai="center" gap={gap}>
      <SizableText size={textSize} color="$textSubdued">
        {contractAddress}
      </SizableText>
      <IconButton
        testID="universal-search-gap-icon-btn"
        variant="tertiary"
        size="small"
        iconSize={iconSize}
        icon="Copy3Outline"
        onPress={() => {
          defaultLogger.dex.actions.dexCopyCA({
            copyFrom: ECopyFrom.Search,
            copiedContent: address,
          });
          copyText(address);
        }}
      />
    </XStack>
  );
}

export function MarketTokenLiquidity({
  liquidity,
  volume24h,
}: {
  liquidity: string;
  volume24h: string;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const displayLiquidity = useMemo(
    () => BigNumber(liquidity).gt(0),
    [liquidity],
  );
  const displayVolume24h = useMemo(
    () => gtMd && BigNumber(volume24h).gt(0),
    [volume24h, gtMd],
  );
  return (
    <XStack>
      {displayLiquidity ? (
        <XStack ai="center" gap="$1">
          <SizableText color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.dexmarket_search_result_liq,
            })}
          </SizableText>
          <NumberSizeableText
            color="$textSubdued"
            formatter="marketCap"
            formatterOptions={{ capAtMaxT: true }}
          >
            {liquidity}
          </NumberSizeableText>
        </XStack>
      ) : null}
      {displayLiquidity && displayVolume24h ? (
        <SizableText color="$textSubdued" px="$1">
          •
        </SizableText>
      ) : null}
      {displayVolume24h ? (
        <XStack ai="center" gap="$1">
          <SizableText color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.dexmarket_search_result_vol,
            })}
          </SizableText>
          <NumberSizeableText
            color="$textSubdued"
            formatter="marketCap"
            formatterOptions={{ capAtMaxT: true }}
          >
            {volume24h}
          </NumberSizeableText>
        </XStack>
      ) : null}
    </XStack>
  );
}

interface IUniversalSearchMarketTokenItemProps {
  item: IUniversalSearchV2MarketToken | IUniversalSearchMarketStock;
  isTrending?: boolean;
  watchlistIdentity?: IMarketWatchListItemV2;
  getSearchInput?: () => string;
  source: EUniversalSearchSource;
  tableLayout?: boolean;
}

export function UniversalSearchV2MarketTokenItem({
  item,
  isTrending,
  watchlistIdentity,
  getSearchInput,
  source,
  tableLayout,
}: IUniversalSearchMarketTokenItemProps) {
  // Ensure market watch list atom is initialized
  const [{ isMounted }] = useMarketWatchListV2Atom();
  const { gtMd } = useMedia();
  const showMetrics = tableLayout ?? gtMd;

  const {
    logoUrl,
    logoUrls,
    price,
    symbol,
    name,
    address,
    network,
    liquidity,
    marketCap,
    // eslint-disable-next-line camelcase
    volume_24h,
    volume24h: volume24hCamel,
    priceChange24hPercent,
    isNative,
    communityRecognized,
    stock,
    stockId,
    assetId,
  } = item.payload;

  // When network is empty, the item was converted from IMarketToken (trending/legacy)
  // and address contains coingeckoId for legacy navigation
  // eslint-disable-next-line camelcase
  const volume24h = volume24hCamel || volume_24h;

  const isStockListing = isMarketSearchStockListing({
    stockId,
    address,
    network,
  });
  const listingStockId = isStockListing ? stockId?.trim() : undefined;
  // A stock listing leads with the company name and puts the ticker under it,
  // like the Market stock list; tokens keep symbol over name.
  const displaySymbol = formatTokenSymbolForDisplay(symbol);
  const stockLines = isStockListing
    ? formatMarketStockListingLines({ name, ticker: displaySymbol })
    : undefined;
  const titleText = stockLines?.title ?? displaySymbol;
  const subtitleText = stockLines ? stockLines.subtitle : name;
  const isLegacyNavigation = !isStockListing && !network;
  const isContractAddressVisible = shouldRenderContractAddress({
    address,
    isLegacyNavigation,
  });
  const { amount: metricAmount } = getMarketSearchMetricAmount({
    isStockListing,
    liquidity,
    marketCap,
  });

  const priceChangeStyle = useMemo(
    () =>
      getTokenPriceChangeStyle({
        priceChange: Number(priceChange24hPercent),
      }),
    [priceChange24hPercent],
  );

  const pressMarketItem = useUniversalSearchMarketPress({
    source,
    getSearchInput,
    isTrending,
  });
  const handlePress = useCallback(
    () => pressMarketItem(item),
    [item, pressMarketItem],
  );

  if (!isMounted) {
    return null;
  }

  return (
    <Stack
      testID={`universal-search-market-token-${network}-${address}`}
      flexDirection="row"
      alignItems="center"
      gap="$3"
      alignSelf="stretch"
      py="$2"
      px="$3"
      mx="$2"
      minHeight="$11"
      borderRadius="$3"
      borderCurve="continuous"
      overflow="hidden"
      onPress={handlePress}
      {...listItemPressStyle}
    >
      {/* # + NAME column */}
      <XStack flex={1} minWidth={0} gap="$1" ai="center">
        <XStack w="$8" ai="center" jc="center">
          <MarketStarV2Deferred
            assetId={
              watchlistIdentity
                ? watchlistIdentity.assetId
                : getSelectorSearchAssetId({
                    assetId,
                    network,
                    address,
                    isNative,
                  })
            }
            stockId={watchlistIdentity?.stockId ?? listingStockId}
            chainId={watchlistIdentity?.chainId ?? network}
            contractAddress={watchlistIdentity?.contractAddress ?? address}
            from={EWatchlistFrom.Search}
            tokenSymbol={symbol}
            size="small"
            isNative={isNative}
          />
        </XStack>
        <XStack ai="center" gap="$2" flex={1} minWidth={0}>
          <MarketTokenIcon
            uri={logoUrl}
            uris={logoUrls}
            size="sm"
            networkId={network}
            symbol={symbol}
          />
          <YStack flex={1} minWidth={0}>
            <XStack ai="center" gap="$1" minWidth={0}>
              <SizableText
                size="$bodyMdMedium"
                numberOfLines={1}
                flexShrink={1}
              >
                {titleText}
              </SizableText>
              {isStockListing ? null : (
                <>
                  {gtMd ? (
                    <>
                      <StockSourceLogo stock={stock} />
                      {communityRecognized ? (
                        <CommunityRecognizedBadge />
                      ) : null}
                    </>
                  ) : (
                    <TokenTagsPopover
                      communityRecognized={communityRecognized}
                      stock={stock}
                    />
                  )}
                  {stock?.subtitle ? (
                    <SubtitleBadge subtitle={stock.subtitle} />
                  ) : null}
                </>
              )}
            </XStack>
            <XStack ai="center" gap="$0.5" minWidth={0}>
              {subtitleText ? (
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                  minWidth={0}
                  flexShrink={1}
                  maxWidth={isContractAddressVisible ? '52%' : '100%'}
                >
                  {subtitleText}
                </SizableText>
              ) : null}
              {isContractAddressVisible ? (
                <>
                  {subtitleText ? (
                    <SizableText size="$bodySm" color="$textSubdued">
                      |
                    </SizableText>
                  ) : null}
                  <ContractAddress address={address} compact />
                </>
              ) : null}
            </XStack>
          </YStack>
        </XStack>
      </XStack>

      <XStack flexShrink={0} ai="center">
        {/* PRICE / 24H column */}
        <YStack w={MARKET_DATA_COLUMN_WIDTH} ai="flex-end">
          <BaseMarketTokenPrice
            price={price}
            size="$bodyMd"
            tokenName={name}
            tokenSymbol={symbol}
          />
          {priceChange24hPercent ? (
            <NumberSizeableText
              size="$bodySm"
              formatter="priceChange"
              color={priceChangeStyle.changeColor}
              formatterOptions={{
                showPlusMinusSigns: priceChangeStyle.showPlusMinusSigns,
              }}
            >
              {priceChange24hPercent}
            </NumberSizeableText>
          ) : null}
        </YStack>

        {/* Liquidity or market-cap column - desktop only */}
        {showMetrics ? (
          <XStack
            w={MARKET_DATA_COLUMN_WIDTH}
            jc="flex-end"
            ai="center"
            testID="universal-search-market-metric"
          >
            <NumberSizeableText
              size="$bodyMd"
              formatter="marketCap"
              formatterOptions={{ capAtMaxT: true }}
            >
              {BigNumber(metricAmount || 0).gt(0) ? metricAmount : '--'}
            </NumberSizeableText>
          </XStack>
        ) : null}

        {/* VOLUME 24H column - desktop only */}
        {showMetrics ? (
          <XStack w={MARKET_DATA_COLUMN_WIDTH} jc="flex-end" ai="center">
            <NumberSizeableText
              size="$bodyMd"
              formatter="marketCap"
              formatterOptions={{ capAtMaxT: true }}
            >
              {BigNumber(volume24h).gt(0) ? volume24h : '--'}
            </NumberSizeableText>
          </XStack>
        ) : null}
      </XStack>
    </Stack>
  );
}
