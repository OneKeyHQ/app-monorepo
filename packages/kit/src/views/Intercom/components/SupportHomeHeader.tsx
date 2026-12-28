import { useState } from 'react';

import { useIntl } from 'react-intl';
import { Animated as NativeAnimated, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import {
  GlassButtonCapsule,
  IconButton,
  Image,
  LinearGradient,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useTheme,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IIntercomAppearance,
  IIntercomAvatar,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SupportAvatars } from './SupportAvatar';

import type { ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

// Both support tabs draw their close button here, so switching tabs never
// moves it. Its center is 38 dp down, level with the home logo row, and
// `center` dp in from the side, which the home logo and the Messages tab's
// refresh button mirror on the left: the iOS 26 glass circle (44 dp) sits
// 16 dp in like the navigation bar's buttons on the other support pages; a
// plain tertiary button reaches 7 dp past its 24 dp glyph, so it starts
// further in.
const GLASS_CLOSE_INSET = { top: 16, side: 16, center: 38 } as const;
const PLAIN_CLOSE_INSET = { top: 26, side: 28, center: 40 } as const;
export function getSupportCloseInset() {
  return isLiquidGlassAvailable() ? GLASS_CLOSE_INSET : PLAIN_CLOSE_INSET;
}
const LOGO_ROW_TOP = 22;
const LOGO_SIZE = 32;
const GREETING_TOP = LOGO_ROW_TOP + LOGO_SIZE + 64;

// The home bar ends 16 dp under its close button, like the Messages tab's
// header.
export function getSupportHomeBarHeight() {
  return isLiquidGlassAvailable() ? 76 : 66;
}
// On web a card that takes the keyboard focus scrolls clear of the home bar,
// with room for its focus ring.
export function getSupportHomeScrollPadding() {
  return getSupportHomeBarHeight() + 12;
}
// In the bar the illustration gives way to the page's color over the first dp
// of a scroll: gradually, and well before the greeting gets there.
const BAR_FADE_DISTANCE = 12;
function scrolledPart(offset: number) {
  'worklet';

  return Math.min(Math.max(offset / BAR_FADE_DISTANCE, 0), 1);
}

function SupportIllustration({
  appearance,
}: {
  appearance?: IIntercomAppearance;
}) {
  const dark = useThemeVariant() === 'dark';
  const illustration = dark
    ? appearance?.headerImageDarkUrl
    : appearance?.headerImageUrl;
  return illustration ? (
    <YStack
      testID="support-home-illustration"
      position="absolute"
      top={0}
      left={0}
      right={0}
      aspectRatio={599 / 493}
      pointerEvents="none"
    >
      <Image
        source={{ uri: illustration }}
        width="100%"
        height="100%"
        resizeMode="cover"
      />
    </YStack>
  ) : null;
}

// How far the apps' list is scrolled, for the bar's color. React Native's own
// animation changes the bar while the list handles the scroll. Reanimated's
// reaches the screen a frame later on Android, and the greeting would show
// behind the logo when a fling starts.
export function useNativeHomeBarScroll() {
  const [scroll] = useState(() => {
    if (!platformEnv.isNative) return undefined;
    const offset = new NativeAnimated.Value(0);
    return {
      onScroll: NativeAnimated.event(
        [{ nativeEvent: { contentOffset: { y: offset } } }],
        { useNativeDriver: true },
      ),
      filled: offset.interpolate({
        inputRange: [0, BAR_FADE_DISTANCE],
        outputRange: [0, 1],
        extrapolate: 'clamp',
      }),
    };
  });
  return scroll;
}

// The page's color behind the home bar in the apps. At the top it is clear, so
// the refresh spinner shows through the bar.
export function NativeHomeBarBackground({
  filled,
  hidden,
  top,
}: {
  filled: NativeAnimated.AnimatedInterpolation<number>;
  // The message list has no home bar, but this view stays: an animated value
  // that no view uses stops following the list.
  hidden: boolean;
  top: number;
}) {
  const theme = useTheme();
  return (
    <NativeAnimated.View
      testID="support-home-bar-background"
      style={{
        position: 'absolute',
        top,
        left: 0,
        right: 0,
        height: getSupportHomeBarHeight(),
        zIndex: 1,
        display: hidden ? 'none' : 'flex',
        backgroundColor: theme.bgApp.val,
        opacity: filled,
      }}
    />
  );
}

// A browser scrolls the page before scripts hear of it, so a color that a
// script brings in would let the greeting show through for a moment. On web the
// bar always has the page's color instead. The top of the illustration is drawn
// on it once more and leaves with the scroll.
function WebBarBackground({
  appearance,
  scrollOffset,
}: {
  appearance?: IIntercomAppearance;
  // How far the page is scrolled.
  scrollOffset: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: 1 - scrolledPart(scrollOffset.value),
    transform: [{ translateY: -scrollOffset.value }],
  }));
  return (
    <YStack
      testID="support-home-bar-background"
      position="absolute"
      top={0}
      left={0}
      right={0}
      bottom={0}
      overflow="hidden"
      bg="$bgApp"
      aria-hidden
    >
      <Animated.View
        testID="support-home-bar-illustration"
        style={[StyleSheet.absoluteFill, style]}
      >
        <SupportIllustration appearance={appearance} />
      </Animated.View>
    </YStack>
  );
}

function SupportBrand({
  appearance,
  avatars,
}: {
  appearance?: IIntercomAppearance;
  avatars?: IIntercomAvatar[];
}) {
  const dark = useThemeVariant() === 'dark';
  const logo = (dark && appearance?.logoDarkUrl) || appearance?.logoUrl;
  return (
    <>
      {logo ? (
        <Image
          source={{ uri: logo }}
          width={LOGO_SIZE}
          height={LOGO_SIZE}
          resizeMode="contain"
        />
      ) : (
        <SizableText size="$headingXl">
          {appearance?.brandName || 'OneKey'}
        </SizableText>
      )}
      {appearance?.showAvatars && avatars?.length ? (
        <SupportAvatars avatars={avatars} size={32} />
      ) : null}
    </>
  );
}

// The logo and the close button, which stay at the top while the page scrolls
// under them. The bar lies over the home header, so the header leaves room for
// the logo row.
export function SupportHomeBar({
  appearance,
  avatars,
  loading,
  onClose,
  scrollOffset,
  top,
}: {
  appearance?: IIntercomAppearance;
  avatars?: IIntercomAvatar[];
  loading?: boolean;
  onClose: () => void;
  // How far a web page is scrolled.
  scrollOffset: SharedValue<number>;
  // Where the page starts under a phone's status bar.
  top: number;
}) {
  const height = getSupportHomeBarHeight();
  return (
    <YStack
      testID="support-home-bar"
      height={height}
      pt={LOGO_ROW_TOP}
      zIndex={1}
      // On web the bar sticks inside the list, so the wheel over it, the
      // scrollbar and the tab order stay those of the page. The apps have no
      // sticky position; there it lies over the list.
      {...(platformEnv.isNative
        ? ({ position: 'absolute', top, left: 0, right: 0 } as const)
        : ({ position: 'sticky', top: 0, mb: -height } as const))}
    >
      {platformEnv.isNative ? null : (
        <WebBarBackground appearance={appearance} scrollOffset={scrollOffset} />
      )}
      {/* The logo takes the leading slot that the Messages tab gives its
          refresh button, its center as far in as the close button's on the
          right. */}
      <XStack
        height={LOGO_SIZE}
        px={getSupportCloseInset().center - LOGO_SIZE / 2}
        alignItems="center"
        gap="$3"
      >
        {loading ? (
          <Skeleton w={LOGO_SIZE} h={LOGO_SIZE} />
        ) : (
          <SupportBrand appearance={appearance} avatars={avatars} />
        )}
      </XStack>
      <SupportCloseButton onPress={onClose} floating />
    </YStack>
  );
}

export function SupportHomeHeader({
  appearance,
  loading,
}: {
  appearance?: IIntercomAppearance;
  loading?: boolean;
}) {
  const intl = useIntl();
  const theme = useTheme();
  return (
    <YStack testID="support-home-header" overflow="hidden" bg="$bgApp">
      <SupportIllustration appearance={appearance} />
      <LinearGradient
        pointerEvents="none"
        position="absolute"
        bottom={0}
        left={0}
        right={0}
        height={100}
        colors={[`${theme.bgApp.val}00`, theme.bgApp.val]}
      />
      {/* The greeting is content and lines up with the text of the cards. */}
      {loading ? (
        // Two 34px text rows, matching the loaded header.
        <YStack
          testID="support-home-header-skeleton"
          px="$10"
          mt={GREETING_TOP}
          mb="$7"
        >
          <YStack height={34} justifyContent="center">
            <Skeleton w={120} h={24} />
          </YStack>
          <YStack height={34} justifyContent="center">
            <Skeleton w={200} h={24} />
          </YStack>
        </YStack>
      ) : (
        <YStack px="$10" mt={GREETING_TOP} mb="$7">
          {appearance?.greeting ? (
            <SizableText
              size="$heading2xl"
              fontSize={28}
              lineHeight={34}
              color="$textSubdued"
            >
              {appearance.greeting}
            </SizableText>
          ) : null}
          <SizableText size="$heading2xl" fontSize={28} lineHeight={34}>
            {appearance?.introduction ||
              intl.formatMessage({ id: ETranslations.global_support })}
          </SizableText>
        </YStack>
      )}
    </YStack>
  );
}

export function SupportCloseButton({
  onPress,
  floating = false,
}: {
  onPress: () => void;
  // Placed in the home bar, or in the flow of a header row that already sits
  // at this spot.
  floating?: boolean;
}) {
  const intl = useIntl();
  const label = intl.formatMessage({ id: ETranslations.global_close });
  const inset = getSupportCloseInset();
  // The bar takes up the page's scroll padding, and a browser scrolls what gets
  // the keyboard focus out of there. The page must not move for this button,
  // which is always in view, so it counts as standing just below.
  const padding = getSupportHomeScrollPadding();
  const barStyle =
    floating && !platformEnv.isNative
      ? ({
          scrollMarginTop: -padding,
          scrollMarginBottom: padding,
        } as ViewStyle)
      : undefined;
  return (
    <YStack
      {...(floating && {
        position: 'absolute',
        top: inset.top,
        right: inset.side,
      })}
    >
      {/* On iOS 26 the same Liquid Glass circle as the navigation bar's
          buttons on the other support pages; elsewhere a plain button. */}
      <GlassButtonCapsule circular>
        <IconButton
          testID="support-close"
          icon="CrossedLargeOutline"
          variant="tertiary"
          // Without a border the glass circle is 44 dp and the whole of it
          // presses the button, as with the app's other glass buttons.
          {...(isLiquidGlassAvailable() && { borderWidth: 0, hitSlop: 4 })}
          // The apps read `accessibilityLabel`; on web only `aria-label`
          // reaches the element.
          accessibilityLabel={label}
          aria-label={label}
          onPress={onPress}
          style={barStyle}
        />
      </GlassButtonCapsule>
    </YStack>
  );
}
