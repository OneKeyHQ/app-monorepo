import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { YStack, useTheme } from '@onekeyhq/components';
import type { IYStackProps } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useConfirmSheetFooterProps } from '../ConfirmSheet/ConfirmSheetHeight';

import {
  SIGN_GUARD_CARD_FROM,
  SIGN_GUARD_CARD_PAD,
  SIGN_GUARD_CARD_RADIUS,
  SIGN_GUARD_GROW,
  getSignGuardPlainFooter,
} from './signGuardCard';

import type {
  LayoutChangeEvent,
  ScrollViewInstance,
  ViewStyle,
} from 'react-native';

// The card on the phone (SignGuardCardParts on desktop and the web): solid, its growth on the UI thread. It is never the
// modal's, so its sizes are the small screen's.

const PAD = SIGN_GUARD_CARD_PAD;
const FROM_H: number = SIGN_GUARD_CARD_FROM.narrow.h;
const RADIUS = SIGN_GUARD_CARD_RADIUS.narrow;
const OUT = Easing.out(Easing.quad);
// Left to the system, Reanimated drops a fade too with Reduce Motion, which only asks for nothing to move.
const REDUCED_FADE = {
  duration: SIGN_GUARD_GROW.reducedMs,
  easing: OUT,
  reduceMotion: ReduceMotion.Never,
};

const SURFACE: ViewStyle = {
  position: 'absolute',
  zIndex: -1,
  borderRadius: RADIUS,
  borderCurve: 'continuous',
  borderWidth: StyleSheet.hairlineWidth,
  // As on the web: the tight shadow falls below, the soft one rises onto the page scrolling in under the card.
  boxShadow:
    '0px 2px 3px -2px rgba(0, 0, 0, 0.08), 0px -10px 18px -12px rgba(0, 0, 0, 0.14)',
};
// The radius of the screen's corners, by its width: nothing tells it. The phones not here have 62.
const SCREEN_RADIUS: Record<number, number> = {
  375: 44,
  390: 47,
  393: 55,
  414: 41,
  428: 53,
  430: 55,
};
// From the floating sheet's edge to the card's.
const FLOAT_GAP = 8;
// The card's corners are this much less round: the room between, and the rest since the sheet's corner starts to turn
// earlier than a circle.
const RADIUS_LESS = FLOAT_GAP + 4;

// The card's foot: how far it reaches below the button, and how round its corners are. In iOS 26's floating sheet it
// stands as close to the sheet's bottom edge as to its sides, below the inset the button keeps clear of, and its corners
// follow the sheet's, which are about as round as the screen's.
function useCardFoot() {
  const { width } = useWindowDimensions();
  const padBottom = useConfirmSheetFooterProps()?.pb;
  if (!platformEnv.isNativeIOS26Plus || padBottom === undefined) {
    return { out: PAD, radius: RADIUS };
  }
  return {
    out: padBottom - FLOAT_GAP,
    radius: Math.max(RADIUS, (SCREEN_RADIUS[width] ?? 62) - RADIUS_LESS),
  };
}

function useSurfaceColors(isRed: boolean): ViewStyle {
  const theme = useTheme();
  return {
    backgroundColor: theme.bg.val,
    borderColor: isRed
      ? theme.borderCriticalSubdued.val
      : theme.borderSubdued.val,
  };
}

// The button's grey thins out into the card's own surface.
function useSkinStyle() {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(reduceMotion ? 0 : 1);
  useEffect(() => {
    if (!reduceMotion) {
      opacity.value = withTiming(0, {
        duration: SIGN_GUARD_GROW.skinMs,
        easing: OUT,
      });
    }
  }, [opacity, reduceMotion]);
  return useAnimatedStyle(() => ({ opacity: opacity.value }));
}

// Under the button the card grows out of, whose grey lets through what is under it: the page's background it stood on,
// thinning out with the card's own grey, so the two never add up.
export function SignGuardButtonBacking() {
  const theme = useTheme();
  const style = useSkinStyle();
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: RADIUS, backgroundColor: theme.bgApp.val },
        style,
      ]}
    />
  );
}

// The surface starts as the button, along the content's foot, and grows up and out to the card's edges. It is an empty
// layer out of the flow, so its box is laid out anew on each frame: scaling it would bend its corners.
function GrowingSurface({ isRed }: { isRed: boolean }) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const { out: footOut, radius: footRadius } = useCardFoot();
  const contentHeight = useSharedValue(FROM_H);
  const progress = useSharedValue(reduceMotion ? 1 : 0);
  const opacity = useSharedValue(reduceMotion ? 0 : 1);
  const skinStyle = useSkinStyle();
  const handleLayout = (event: LayoutChangeEvent) => {
    contentHeight.value = event.nativeEvent.layout.height;
  };
  useEffect(() => {
    if (reduceMotion) {
      opacity.value = withTiming(1, REDUCED_FADE);
      return;
    }
    progress.value = withTiming(1, {
      duration: SIGN_GUARD_GROW.ms,
      easing: SIGN_GUARD_GROW.easing,
    });
  }, [opacity, progress, reduceMotion]);
  const cornerStyle = useAnimatedStyle(() => {
    const radius = RADIUS + (footRadius - RADIUS) * progress.value;
    return { borderBottomLeftRadius: radius, borderBottomRightRadius: radius };
  });
  const style = useAnimatedStyle(() => {
    const out = PAD * progress.value;
    const full = PAD + contentHeight.value + footOut;
    return {
      left: -out,
      right: -out,
      bottom: -footOut * progress.value,
      height: FROM_H + (full - FROM_H) * progress.value,
      opacity: opacity.value,
    };
  });
  const colors = useSurfaceColors(isRed);
  return (
    <>
      <View
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        onLayout={handleLayout}
      />
      <Animated.View
        pointerEvents="none"
        style={[SURFACE, colors, cornerStyle, style]}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: RADIUS, backgroundColor: theme.bgStrong.val },
            cornerStyle,
            skinStyle,
          ]}
        />
      </Animated.View>
    </>
  );
}

export function SignGuardCardSurface({
  isRed,
  isWide,
  isGrowing,
}: {
  isRed: boolean;
  isWide: boolean;
  isGrowing: boolean;
}) {
  const colors = useSurfaceColors(isRed);
  const theme = useTheme();
  const foot = useCardFoot();
  const { pad, height } = getSignGuardPlainFooter(isWide);
  // In the sheet, the footer keeps its own room under the button.
  const padBottom = useConfirmSheetFooterProps()?.pb ?? pad;
  return (
    <>
      {/* The page's background, where words scrolled past the card would only show cut off in the gap at its foot. */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: -pad,
          right: -pad,
          bottom: -padBottom,
          height: height / 2,
          zIndex: -2,
          backgroundColor: theme.bgApp.val,
        }}
      />
      {isGrowing ? (
        <GrowingSurface isRed={isRed} />
      ) : (
        <View
          pointerEvents="none"
          style={[
            SURFACE,
            colors,
            {
              top: -PAD,
              left: -PAD,
              right: -PAD,
              bottom: -foot.out,
              borderBottomLeftRadius: foot.radius,
              borderBottomRightRadius: foot.radius,
            },
          ]}
        />
      )}
    </>
  );
}

// The footer's content, the card's once there is one: no taller than half the page. What is in it waits for the card to
// reach it, so nothing needs cutting on the way.
export function SignGuardCardContent({
  isCard,
  children,
}: {
  isCard: boolean;
  isWide: boolean;
  isGrowing: boolean;
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  return (
    <YStack gap="$3" maxHeight={isCard ? height / 2 - 2 * PAD : undefined}>
      {children}
    </YStack>
  );
}

// What joins the button as the card grows comes up once the card has reached it.
export function SignGuardCardPart({
  isGrowing,
  children,
  ...props
}: IYStackProps & { isGrowing: boolean; children?: ReactNode }) {
  const reduceMotion = useReducedMotion();
  // Set as it is first drawn: the card's end of growing leaves it where it is.
  const [isEntering] = useState(isGrowing);
  const opacity = useSharedValue(isEntering ? 0 : 1);
  const shift = useSharedValue(
    isEntering && !reduceMotion ? SIGN_GUARD_GROW.partShift : 0,
  );
  useEffect(() => {
    if (!isEntering) {
      return;
    }
    if (reduceMotion) {
      opacity.value = withTiming(1, REDUCED_FADE);
      return;
    }
    const delay = SIGN_GUARD_GROW.partDelayMs;
    const config = { duration: SIGN_GUARD_GROW.partMs, easing: OUT };
    opacity.value = withDelay(delay, withTiming(1, config));
    shift.value = withDelay(delay, withTiming(0, config));
  }, [isEntering, opacity, reduceMotion, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  return (
    <YStack {...props}>
      <Animated.View style={style}>{children}</Animated.View>
    </YStack>
  );
}

// The findings, scrolling where there are more than fit, which its bar shows: Android's stays, iOS's comes up for a
// moment. The box reaches the card's edge and the line under it, so only they cut the words off.
export function SignGuardFindingsBox({
  isGrowing,
  children,
}: {
  id: string;
  isGrowing: boolean;
  children: ReactNode;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  return (
    <ScrollView
      ref={ref}
      persistentScrollbar
      onContentSizeChange={() => ref.current?.flashScrollIndicators()}
      style={{
        flexGrow: 0,
        flexShrink: 1,
        marginVertical: -PAD,
        marginRight: -8,
      }}
      contentContainerStyle={{ paddingVertical: PAD, paddingRight: 8 }}
      alwaysBounceVertical={false}
    >
      <SignGuardCardPart isGrowing={isGrowing}>
        <YStack gap="$2.5">{children}</YStack>
      </SignGuardCardPart>
    </ScrollView>
  );
}

// Native has no live regions to speak through: the finding is announced as it lands.
export function SignGuardHeard(_: { words: string[]; isRed: boolean }) {
  return null;
}
