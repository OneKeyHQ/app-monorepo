import { memo, useCallback, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import { StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  GlassButtonCapsule,
  HeaderIconButton,
  NavCloseButton,
  ScrollView,
  SizableText,
  Stack,
  XStack,
  useSafeAreaInsets,
  useShare,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { formatUsdCents } from './catalog';
import { formatUsdtAmount } from './formatUsdtAmount';
import { TierBadge } from './TierBadge';
import { UsdtAmount } from './UsdtAmount';

import type { IDemoDraw } from './catalog';

export const PackResultOverlay = memo(function PackResultOverlay({
  pack,
  card,
  saleAmount,
  hasResult,
  reduced,
  canFlip,
  flipped,
  windowHeight,
  result,
  resultPager,
  onClose,
  onToggleFlip,
  onCardSlotLayout,
}: {
  pack: IGachaDemoPack;
  card: IDemoDraw['card'];
  saleAmount?: string;
  hasResult: boolean;
  reduced: boolean;
  canFlip: boolean;
  flipped: boolean;
  windowHeight: number;
  result?: ReactNode;
  resultPager?: ReactNode;
  onClose?: () => void;
  onToggleFlip: () => void;
  onCardSlotLayout: (slot: { y: number; height: number }) => void;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const { shareText } = useShare();
  const opacity = useSharedValue(hasResult ? 1 : 0);
  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));
  useEffect(() => {
    opacity.value = withTiming(hasResult ? 1 : 0, {
      duration: reduced ? 0 : 220,
    });
  }, [hasResult, opacity, reduced]);
  const containerPadding = useMemo(
    () => ({ paddingTop: top + 4, paddingBottom: bottom + 8 }),
    [top, bottom],
  );
  const handleShare = useCallback(
    () => shareText(`${pack.name} · ${card.name}`),
    [shareText, pack.name, card.name],
  );
  const handleCardSlotLayout = useCallback(
    ({
      nativeEvent: {
        layout: { y, height: slotHeight },
      },
    }: {
      nativeEvent: { layout: { y: number; height: number } };
    }) => onCardSlotLayout({ y, height: slotHeight }),
    [onCardSlotLayout],
  );

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, containerPadding, animatedStyle]}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      pointerEvents={hasResult ? 'box-none' : 'none'}
      accessibilityElementsHidden={!hasResult}
      importantForAccessibility={hasResult ? 'auto' : 'no-hide-descendants'}
    >
      <XStack px="$5" ai="center" jc="space-between">
        <GlassButtonCapsule circular>
          <NavCloseButton accessibilityLabel="关闭开包结果" onPress={onClose} />
        </GlassButtonCapsule>
        <GlassButtonCapsule circular>
          <HeaderIconButton
            testID="gacha-result-share"
            icon="ShareOutline"
            accessibilityLabel="分享卡片"
            onPress={handleShare}
          />
        </GlassButtonCapsule>
      </XStack>
      <Stack ai="center" px="$6" pt={windowHeight < 700 ? '$1' : '$4'} gap="$2">
        {card.tier ? <TierBadge tier={card.tier} /> : null}
        <SizableText
          size="$headingXl"
          textAlign="center"
          maxWidth={460}
          numberOfLines={2}
          accessibilityLabel={card.name}
        >
          {card.name}
        </SizableText>
      </Stack>
      <Stack
        flex={1}
        minHeight={0}
        pointerEvents="box-none"
        onLayout={handleCardSlotLayout}
      >
        {canFlip ? (
          <Stack position="absolute" bottom="$1" right="$5">
            <HeaderIconButton
              testID="gacha-flip-card"
              icon="RotateAxisOutline"
              accessibilityLabel={flipped ? '翻回正面' : '翻看卡背'}
              onPress={onToggleFlip}
            />
          </Stack>
        ) : null}
      </Stack>
      {resultPager ? (
        <Stack
          ai="center"
          pb={windowHeight < 700 ? '$5' : '$6'}
          pointerEvents="box-none"
        >
          {resultPager}
        </Stack>
      ) : null}
      <Stack
        ai="center"
        gap="$0.5"
        px="$5"
        pb={windowHeight < 700 ? '$4' : '$10'}
      >
        <SizableText size="$bodySmMedium" color="$textSubdued">
          {saleAmount !== undefined ? '回购成功' : '价值'}
        </SizableText>
        <UsdtAmount
          size="$heading4xl"
          iconSize="md"
          amount={
            saleAmount !== undefined
              ? formatUsdtAmount(saleAmount)
              : formatUsdCents(card.buybackBaseValueInUsd, {
                  trimTrailingZeros: true,
                })
          }
        />
      </Stack>
      <Stack px="$5" pt="$3" maxHeight={windowHeight * 0.32}>
        <ScrollView bounces={false}>{result}</ScrollView>
      </Stack>
    </Animated.View>
  );
});
