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
  centered,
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
  centered?: boolean;
}) {
  const { displayName, dexLabel } = parseDexCoin(coin);
  const showPrice = priceVisibility?.visible ?? true;
  let transition: '0ms' | 'quick' | undefined;
  let titleOffset: number | undefined;
  let priceOffset: number | undefined;
  if (priceVisibility && !centered) {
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
      justifyContent={centered ? 'center' : undefined}
      gap="$2"
      onPress={onPress}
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
          // A transparent quote would still push the centered token off axis.
          display={centered && !showPrice ? 'none' : undefined}
          opacity={showPrice ? 1 : 0}
          y={priceOffset}
          transition={transition}
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          pointerEvents={priceVisibility ? 'none' : undefined}
          accessibilityElementsHidden={!showPrice}
          importantForAccessibility={showPrice ? 'auto' : 'no-hide-descendants'}
        >
          <SizableText
            key={`${coin}-price`}
            size="$bodySm"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={1}
          >
            {price}
          </SizableText>
          {changeLoading ? (
            <Skeleton width="$12" height="$4" />
          ) : (
            <SizableText size="$bodySm" color={changeColor} numberOfLines={1}>
              {changeLabel}
            </SizableText>
          )}
        </XStack>
      </YStack>
    </XStack>
  );
}
