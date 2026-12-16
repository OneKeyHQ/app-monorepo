import {
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { SubtitleText } from '../../../components/PerpsBadges';
import { MarketTestIDs } from '../../../testIDs';
import { MARKET_CELL_LINE_GAP, MARKET_CELL_LOGO_GAP } from '../MarketListCell';
import { PriceChangeBadge } from '../PriceChangeBadge';

import { MarketStockAlwaysOpenIcon } from './MarketStockAlwaysOpenIcon';
import { isMarketStockAlwaysOpen, parseMarketStockNumber } from './utils';

import type { IBannerDetailColumnMode } from '../../../MarketBannerDetail/BannerDetailListColumnHeader';

// The compact stock row shared by the mobile Stocks tab and the mobile banner
// detail list.
export function MobileMarketStockListItem({
  item,
  onPress,
  bannerColumnMode = 'compact',
}: {
  item: IMarketStockPublicItem;
  onPress: (item: IMarketStockPublicItem) => void;
  bannerColumnMode?: IBannerDetailColumnMode;
}) {
  const price = parseMarketStockNumber(item.price);
  const priceChange = parseMarketStockNumber(item.priceChange24hPercent);
  const volume = parseMarketStockNumber(item.volume24h);
  const lines = formatMarketStockListingLines({
    name: item.name,
    ticker: item.symbol,
  });
  const volumeColumn =
    volume === undefined ? (
      <SizableText
        flex={1}
        size="$bodyMd"
        color="$textSubdued"
        textAlign="right"
        numberOfLines={1}
      >
        --
      </SizableText>
    ) : (
      <NumberSizeableText
        flex={1}
        size="$bodyMd"
        formatter="marketCap"
        formatterOptions={{ currency: '$' }}
        textAlign="right"
        numberOfLines={1}
      >
        {volume}
      </NumberSizeableText>
    );
  return (
    // Same frame as the Trending row (`TokenListItem`): fixed 72px height,
    // 32px logo, 14px to the text, 4px between the two lines, and 8px
    // before the price.
    <XStack
      testID={MarketTestIDs.stockRow(item.stockId)}
      height={72}
      px="$5"
      py="$3"
      gap="$2"
      alignItems="center"
      borderRadius="$3"
      pressStyle={{ bg: '$bgActive' }}
      onPress={() => onPress(item)}
    >
      <XStack
        flex={bannerColumnMode === 'compact' ? 1 : 2}
        minWidth={0}
        alignItems="center"
        gap={MARKET_CELL_LOGO_GAP}
      >
        <Token
          size="md"
          borderRadius="$full"
          tokenImageUri={item.logoUrl}
          symbol={item.symbol}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0} gap={MARKET_CELL_LINE_GAP}>
          <XStack alignItems="center" gap="$1" minWidth={0}>
            <SizableText size="$bodyLgMedium" numberOfLines={1} flexShrink={1}>
              {lines.title}
            </SizableText>
            {isMarketStockAlwaysOpen(item) ? (
              <MarketStockAlwaysOpenIcon />
            ) : null}
          </XStack>
          {/* Compact rows show the ticker alone: the listing volume is the
              shares' own trading, not the tokenized variants traded in the
              app. Two-column rows sit under a Name / Volume header and keep
              the capped ticker before the volume; three-column rows give the
              volume its own column. */}
          <XStack alignItems="center" gap="$1.5" minWidth={0} height={16}>
            {lines.subtitle ? (
              <SubtitleText
                subtitle={lines.subtitle}
                maxWidth={bannerColumnMode === 'compact' ? undefined : 66}
              />
            ) : null}
            {volume && bannerColumnMode === 'two' ? (
              <NumberSizeableText
                size="$bodySm"
                color="$textSubdued"
                numberOfLines={1}
                formatter="marketCap"
                formatterOptions={{ currency: '$' }}
              >
                {volume}
              </NumberSizeableText>
            ) : null}
          </XStack>
        </YStack>
      </XStack>
      {bannerColumnMode === 'compact' ? (
        <XStack alignItems="center" gap="$2">
          {price === undefined ? (
            <SizableText
              size="$bodyLgMedium"
              color="$textSubdued"
              flexShrink={1}
              numberOfLines={1}
            >
              --
            </SizableText>
          ) : (
            <NumberSizeableText
              size="$bodyLgMedium"
              formatter="price"
              formatterOptions={{ currency: '$' }}
              flexShrink={1}
              numberOfLines={1}
            >
              {price}
            </NumberSizeableText>
          )}
          <PriceChangeBadge change={priceChange ?? '--'} />
        </XStack>
      ) : (
        <>
          {price === undefined ? (
            <SizableText
              flex={1}
              size="$bodyLgMedium"
              color="$textSubdued"
              textAlign="right"
              numberOfLines={1}
            >
              --
            </SizableText>
          ) : (
            <NumberSizeableText
              flex={1}
              size="$bodyLgMedium"
              formatter="price"
              formatterOptions={{ currency: '$' }}
              textAlign="right"
              numberOfLines={1}
            >
              {price}
            </NumberSizeableText>
          )}
          <XStack flex={1} jc="flex-end" minWidth={0}>
            <PriceChangeBadge change={priceChange ?? '--'} />
          </XStack>
          {bannerColumnMode === 'three' ? volumeColumn : null}
        </>
      )}
    </XStack>
  );
}
