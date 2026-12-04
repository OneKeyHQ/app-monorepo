import type { FC } from 'react';
import { memo } from 'react';

import {
  NumberSizeableText,
  SizableText,
  SkeletonContainer,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';

import {
  LeverageBadge,
  PerpDexBadge,
  SubtitleText,
} from '../../../components/PerpsBadges';
import { MARKET_CELL_LINE_GAP, MARKET_CELL_LOGO_GAP } from '../MarketListCell';
import { PriceChangeBadge } from '../PriceChangeBadge';

import type { IMarketPerpsToken } from './hooks/useMarketPerpsTokenList';
import type { IBannerDetailColumnMode } from '../../../MarketBannerDetail/BannerDetailListColumnHeader';

// Same frame as the other mobile Market rows (`TokenListItem`): a fixed 72px
// height inside 20px / 12px padding, 14px from the logo to the text, 4px
// between the two lines, and 8px before the price.
const MARKET_PERPS_LIST_ITEM_HEIGHT = 72;

interface IMarketPerpsTokenListItemProps {
  item: Pick<
    IMarketPerpsToken,
    'displayName' | 'subtitle' | 'maxLeverage' | 'dexLabel'
  > &
    Partial<
      Pick<
        IMarketPerpsToken,
        'tokenImageUrl' | 'markPrice' | 'volume24h' | 'change24hPercent'
      >
    >;
  quotePlaceholder?: 'skeleton' | 'dashes';
  tokenImageUris?: string[];
  testID?: string;
  onPress: () => void;
  bannerColumnMode?: IBannerDetailColumnMode;
}

const BasicMarketPerpsTokenListItem: FC<IMarketPerpsTokenListItemProps> = ({
  item,
  quotePlaceholder = 'skeleton',
  tokenImageUris,
  testID,
  onPress,
  bannerColumnMode = 'compact',
}) => {
  const showQuoteSkeleton =
    quotePlaceholder === 'skeleton' && item.markPrice === undefined;
  const changeBadge =
    quotePlaceholder === 'dashes' && item.change24hPercent === undefined ? (
      <SizableText
        size="$bodySm"
        color="$textSubdued"
        width="$20"
        textAlign="center"
      >
        --
      </SizableText>
    ) : (
      <PriceChangeBadge change={item.change24hPercent ?? '-'} />
    );

  return (
    <XStack
      testID={testID}
      accessibilityRole="button"
      pressStyle={{ opacity: 0.8 }}
      onPress={onPress}
      px="$5"
      py="$3"
      height={MARKET_PERPS_LIST_ITEM_HEIGHT}
      alignItems="center"
      gap="$2"
    >
      {/* Left side: Token Icon + Name + Badges + Volume */}
      <XStack
        flexGrow={bannerColumnMode === 'compact' ? 1 : 2}
        flexBasis={0}
        alignItems="center"
        gap={MARKET_CELL_LOGO_GAP}
        minWidth={0}
        overflow="hidden"
      >
        <Token
          size="md"
          borderRadius="$full"
          tokenImageUri={item.tokenImageUrl}
          tokenImageUris={tokenImageUris}
          symbol={item.displayName}
          fallbackIcon="CryptoCoinOutline"
        />
        <YStack flex={1} minWidth={0} gap={MARKET_CELL_LINE_GAP}>
          <XStack alignItems="center" gap="$1" minWidth={0} overflow="hidden">
            <SizableText
              size="$bodyLgMedium"
              numberOfLines={1}
              flexShrink={1}
              ellipsizeMode="tail"
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              userSelect="none"
            >
              {item.displayName}
            </SizableText>
            {item.maxLeverage > 0 ? (
              <LeverageBadge leverage={item.maxLeverage} compact />
            ) : null}
            <PerpDexBadge dexLabel={item.dexLabel} compact />
          </XStack>
          <XStack
            alignItems="center"
            gap="$1"
            minWidth={0}
            overflow="hidden"
            height={16}
          >
            {item.subtitle ? <SubtitleText subtitle={item.subtitle} /> : null}
            {bannerColumnMode === 'three' ? null : (
              <SkeletonContainer isLoading={showQuoteSkeleton}>
                <NumberSizeableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                  flexShrink={0}
                  formatter="marketCap"
                  formatterOptions={{ currency: '$' }}
                  userSelect="none"
                >
                  {item.volume24h ??
                    (quotePlaceholder === 'dashes' ? '--' : '0')}
                </NumberSizeableText>
              </SkeletonContainer>
            )}
          </XStack>
        </YStack>
      </XStack>

      {/* Right side: Price + Change */}
      {bannerColumnMode === 'compact' ? (
        <SkeletonContainer isLoading={showQuoteSkeleton}>
          <XStack alignItems="center" gap="$2" flexShrink={0}>
            <NumberSizeableText
              userSelect="none"
              flexShrink={1}
              numberOfLines={1}
              size="$bodyLgMedium"
              formatter="price"
              formatterOptions={{ currency: '$' }}
            >
              {item.markPrice ?? '--'}
            </NumberSizeableText>
            {changeBadge}
          </XStack>
        </SkeletonContainer>
      ) : (
        <>
          <XStack flex={1} jc="flex-end" minWidth={0}>
            <SkeletonContainer isLoading={showQuoteSkeleton}>
              <NumberSizeableText
                textAlign="right"
                numberOfLines={1}
                size="$bodyLgMedium"
                formatter="price"
                formatterOptions={{ currency: '$' }}
              >
                {item.markPrice ?? '--'}
              </NumberSizeableText>
            </SkeletonContainer>
          </XStack>
          <XStack flex={1} jc="flex-end" minWidth={0}>
            <SkeletonContainer isLoading={showQuoteSkeleton}>
              {changeBadge}
            </SkeletonContainer>
          </XStack>
          {bannerColumnMode === 'three' ? (
            <XStack flex={1} jc="flex-end" minWidth={0}>
              <SkeletonContainer isLoading={showQuoteSkeleton}>
                {item.volume24h && Number.isFinite(Number(item.volume24h)) ? (
                  <NumberSizeableText
                    textAlign="right"
                    numberOfLines={1}
                    size="$bodyMd"
                    formatter="marketCap"
                    formatterOptions={{ currency: '$' }}
                  >
                    {item.volume24h}
                  </NumberSizeableText>
                ) : (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    --
                  </SizableText>
                )}
              </SkeletonContainer>
            </XStack>
          ) : null}
        </>
      )}
    </XStack>
  );
};

export const MarketPerpsTokenListItem = memo(BasicMarketPerpsTokenListItem);
