import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  CONFIRM_WIDE_BUTTON,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { getSignGuardKeyProps } from './SignatureConfirmRow';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SignGuardWords,
} from './SignGuardWords';

import type { ViewStyle } from 'react-native';

type IStage = 'rest' | 'filling' | 'ready';

// It keeps the pale caution surface; the time fills in a deeper tint of it. Hover is a step lighter.
const LOOK = {
  bg: '$bgCautionSubdued',
  hoverBg: '$caution1',
  borderColor: '$caution4',
  fill: '$caution3',
} as const;

// A click that comes this soon after the button changes is taken for part of the last one.
const GUARD_MS = 500;
// The fill is the button's width and slides in from its left edge.
const FILL_STYLE: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};
// Read out, never seen: a click counts from here on.
const LIVE_STYLE = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  opacity: 0,
} as const;

// With a mouse and a keyboard there is no hold but click, wait, click: the first click starts the fill, clicks during it
// don't count, and once it is full the words ask for the click that confirms; focus leaving starts it over.
export function SignGuardClickGate({
  icon,
  holdMs,
  onStart,
  onHeld,
}: {
  icon: IKeyOfIcons;
  holdMs: number;
  // The first click starts the fill: what the confirming click goes ahead with is what was on the page then.
  onStart?: () => void;
  onHeld: () => void;
}) {
  const intl = useIntl();
  const [stage, setStage] = useState<IStage>('rest');
  const [width, setWidth] = useState(0);
  const progress = useSharedValue(0);
  const readyAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    cancelAnimation(progress);
    progress.value = withTiming(0, {
      duration: 150,
      easing: SIGN_GUARD_EASE_OUT,
    });
    setStage('rest');
  }, [progress]);
  const start = useCallback(() => {
    clearTimeout(timer.current);
    setStage('filling');
    progress.value = 0;
    progress.value = withTiming(1, { duration: holdMs, easing: Easing.linear });
    timer.current = setTimeout(() => {
      readyAt.current = Date.now();
      setStage('ready');
    }, holdMs);
  }, [holdMs, progress]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const handlePress = () => {
    if (stage === 'rest') {
      onStart?.();
      start();
      return;
    }
    if (stage === 'ready' && Date.now() - readyAt.current >= GUARD_MS) {
      onHeld();
    }
  };
  const handleBlur = () => {
    if (stage !== 'rest') {
      stop();
    }
  };

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * width }],
  }));
  const restText = intl.formatMessage({
    id: ETranslations.sign_guard_confirm_anyway__action,
  });
  const readyText = intl.formatMessage({
    id: ETranslations.sign_guard_click_again_to_confirm__action,
  });
  const text = stage === 'ready' ? readyText : restText;
  // In the desktop modal, the gate is a pill as wide as its longer words, so it doesn't grow when they change.
  const isWide = useIsConfirmWide();
  const height = isWide ? CONFIRM_WIDE_BUTTON.h : '$14';

  return (
    <YStack
      role="button"
      aria-label={text}
      // While it fills, a click doesn't count yet (handlePress ignores it). Busy rather than disabled: Tamagui drops a
      // disabled element's events, its blur among them, and focus leaving mid-fill must still start it over.
      aria-busy={stage === 'filling'}
      {...getSignGuardKeyProps(handlePress)}
      h={height}
      {...(isWide
        ? { minWidth: CONFIRM_WIDE_BUTTON.minWidth, alignSelf: 'flex-start' }
        : null)}
      borderRadius="$full"
      borderWidth="$px"
      borderColor={LOOK.borderColor}
      bg={LOOK.bg}
      overflow="hidden"
      cursor="default"
      transition="quick"
      hoverStyle={{ bg: LOOK.hoverBg }}
      pressStyle={{ scale: 0.97 }}
      focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPress={handlePress}
      onBlur={handleBlur}
    >
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[FILL_STYLE, fillStyle]}
          aria-hidden
        >
          <YStack flex={1} bg={LOOK.fill} />
        </Animated.View>
      ) : null}
      <YStack
        h={height}
        px={isWide ? CONFIRM_WIDE_BUTTON.px : '$4'}
        justifyContent="center"
        aria-hidden
      >
        <XStack alignItems="center" justifyContent="center">
          <SignGuardWords
            isEntering
            words={{
              text,
              color: '$text',
              icon,
              iconColor: '$iconCaution',
            }}
          />
        </XStack>
        {isWide ? (
          <YStack h={0} overflow="hidden" pointerEvents="none">
            {[restText, readyText].map((words) => (
              <XStack key={words} gap="$2">
                <YStack w="$5" />
                <SizableText size="$bodyLgMedium" numberOfLines={1}>
                  {words}
                </SizableText>
              </XStack>
            ))}
          </YStack>
        ) : null}
      </YStack>
      {/* Read out once, when a click counts. */}
      <SizableText aria-live="polite" style={LIVE_STYLE}>
        {stage === 'ready' ? text : ''}
      </SizableText>
    </YStack>
  );
}
