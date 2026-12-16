import { useState } from 'react';

import {
  Icon,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { ISizableTextProps } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { PerpDexBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getHyperliquidTokenImageUris,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import type { LayoutChangeEvent } from 'react-native';

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

export function SimpleMarketHeader({
  coin,
  title,
  width,
  price,
  changeLabel,
  changeLoading,
  changeColor,
  onPress,
  testID,
  priceVisibility,
}: {
  coin: string;
  title?: string;
  width: number;
  price: string;
  changeLabel: string;
  changeLoading?: boolean;
  changeColor: ISizableTextProps['color'];
  onPress?: () => void;
  testID?: string;
  priceVisibility?: { visible: boolean; reducedMotion: boolean };
}) {
  const { displayName, dexLabel } = parseDexCoin(coin);
  const showPrice = priceVisibility?.visible ?? true;
  // A phone's header starts beside the back button. An iPad's is much wider
  // than the title, which sits in the middle of it.
  const isCentered = platformEnv.isNativeIOSPad;
  const [titleWidth, setTitleWidth] = useState(0);
  const [priceWidth, setPriceWidth] = useState(0);
  // A price that comes and goes takes no width, so that it cannot move the
  // title while it is hidden. On screen, the title makes room for it.
  const isPriceOutOfFlow = isCentered && Boolean(priceVisibility);
  const priceOverhang = Math.max(0, priceWidth - titleWidth);
  // Keeps the centered title still while the price ticks.
  const fontVariant = isCentered ? TABULAR_NUMS : undefined;
  let transition: '0ms' | 'quick' | undefined;
  let titleOffset: number | undefined;
  let priceOffset: number | undefined;
  if (priceVisibility) {
    transition = priceVisibility.reducedMotion ? '0ms' : 'quick';
    titleOffset = showPrice ? 0 : 10;
    priceOffset = showPrice ? 0 : 4;
  }
  return (
    <XStack
      testID={testID}
      width={width}
      maxWidth="100%"
      alignItems="center"
      gap="$2"
      onPress={onPress}
      justifyContent={isCentered ? 'center' : undefined}
      {...(isPriceOutOfFlow
        ? { x: showPrice ? -priceOverhang / 2 : 0, transition }
        : undefined)}
    >
      <Token
        size="md"
        tokenImageUris={getHyperliquidTokenImageUris(coin)}
        fallbackIcon="CryptoCoinOutline"
      />
      <YStack
        flex={onPress ? undefined : 1}
        flexShrink={onPress ? 1 : undefined}
        minWidth={0}
      >
        <XStack
          alignItems="center"
          gap="$1.5"
          transition={transition}
          y={titleOffset}
          onLayout={
            isPriceOutOfFlow
              ? (event: LayoutChangeEvent) =>
                  setTitleWidth(event.nativeEvent.layout.width)
              : undefined
          }
        >
          <SizableText size="$headingMd" numberOfLines={1} flexShrink={1}>
            {title ?? displayName}
          </SizableText>
          <PerpDexBadge
            dexLabel={dexLabel}
            borderRadius="$full"
            interactive={!onPress}
          />
          {onPress ? (
            <Icon
              name="ChevronDownSmallOutline"
              size="$4"
              flexShrink={0}
              ml={-4}
              y={-1}
            />
          ) : null}
        </XStack>
        <XStack
          gap="$1"
          alignItems="center"
          opacity={showPrice ? 1 : 0}
          y={priceOffset}
          transition={transition}
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          pointerEvents={priceVisibility ? 'none' : undefined}
          accessibilityElementsHidden={!showPrice}
          importantForAccessibility={showPrice ? 'auto' : 'no-hide-descendants'}
          {...(isPriceOutOfFlow
            ? {
                alignSelf: 'flex-start',
                mr: -width,
                onLayout: (event: LayoutChangeEvent) =>
                  setPriceWidth(event.nativeEvent.layout.width),
              }
            : undefined)}
        >
          <SizableText
            key={`${coin}-price`}
            size="$bodySm"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={1}
            fontVariant={fontVariant}
          >
            {price}
          </SizableText>
          {changeLoading ? (
            <Skeleton width="$12" height="$4" />
          ) : (
            <SizableText
              size="$bodySm"
              color={changeColor}
              numberOfLines={1}
              fontVariant={fontVariant}
            >
              {changeLabel}
            </SizableText>
          )}
        </XStack>
      </YStack>
    </XStack>
  );
}
