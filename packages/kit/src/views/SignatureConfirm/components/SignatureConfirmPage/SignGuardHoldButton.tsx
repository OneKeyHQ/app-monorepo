import { useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  Haptics,
  ImpactFeedbackStyle,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SIGN_GUARD_EASE_OUT, SignGuardWords } from './SignGuardWords';

import type { LayoutChangeEvent } from 'react-native';

type ITone = 'caution' | 'critical' | 'neutral';

const LOOK: Record<
  ITone,
  {
    bg: string;
    borderColor: string;
    color: ISizableTextProps['color'];
    icon: IKeyOfIcons;
    iconColor: IIconProps['color'];
    fill: string;
    fillColor: ISizableTextProps['color'];
    fillIconColor: IIconProps['color'];
  }
> = {
  // A warning sits on the pale caution surface, ringed so it holds against the sheet.
  caution: {
    bg: '$bgCautionSubdued',
    borderColor: '$caution4',
    color: '$text',
    icon: 'ShieldExclamationSolid',
    iconColor: '$iconCaution',
    fill: '$bgPrimary',
    fillColor: '$textInverse',
    fillIconColor: '$iconInverse',
  },
  // Nothing was found, the check just isn't done: grey, with the shield's question.
  neutral: {
    bg: '$bgStrong',
    borderColor: '$transparent',
    color: '$text',
    icon: 'ShieldQuestionOutline',
    iconColor: '$iconSubdued',
    fill: '$bgPrimary',
    fillColor: '$textInverse',
    fillIconColor: '$iconInverse',
  },
  critical: {
    bg: '$bgCritical',
    borderColor: '$transparent',
    color: '$textCritical',
    icon: 'ShieldFailureSolid',
    iconColor: '$iconCritical',
    fill: '$bgCriticalStrong',
    fillColor: '$textOnColor',
    fillIconColor: '$iconOnColor',
  },
};

// Let go before full, the fill drains in 300 ms; held, the capsule sinks to 0.97, and light ticks mark a quarter, a half
// and three quarters.
const LET_GO_MS = 300;
const PRESSED_SCALE = 0.97;
const PRESS_IN_MS = 150;
const TICKS = [0.25, 0.5, 0.75];

function Words({
  tone,
  text,
  icon,
  onFill,
}: {
  tone: ITone;
  text: string;
  icon?: IKeyOfIcons;
  onFill?: boolean;
}) {
  const look = LOOK[tone];
  return (
    <XStack h="$14" px="$4" alignItems="center" justifyContent="center">
      <SignGuardWords
        isEntering
        words={{
          text,
          color: onFill ? look.fillColor : look.color,
          icon: icon ?? look.icon,
          iconColor: onFill ? look.fillIconColor : look.iconColor,
        }}
      />
    </XStack>
  );
}

// Going ahead past a finding takes a hold: the fill shows the time, and only lifting the finger once it is full confirms. A
// slide off the button lets go.
export function SignGuardHoldButton({
  tone,
  icon,
  holdMs,
  disabled,
  onHeld,
}: {
  tone: ITone;
  // In place of the tone's shield, when what is held past is not SignGuard's (an unusually high fee).
  icon?: IKeyOfIcons;
  holdMs: number;
  disabled?: boolean;
  onHeld: () => void;
}) {
  const intl = useIntl();
  const look = LOOK[tone];
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isFull, setIsFull] = useState(false);
  const isOff = useRef(false);
  const ticks = useRef<ReturnType<typeof setTimeout>[]>([]);
  const progress = useSharedValue(0);
  const scale = useSharedValue(1);
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * size.width }],
  }));
  // The words on the fill stay put while the fill slides in over them.
  const fillWordsStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - progress.value) * size.width }],
  }));

  const clearTicks = () => {
    ticks.current.forEach(clearTimeout);
    ticks.current = [];
  };
  useEffect(() => clearTicks, []);
  const letGo = () => {
    clearTicks();
    setIsFull(false);
    progress.value = withTiming(0, {
      duration: LET_GO_MS,
      easing: SIGN_GUARD_EASE_OUT,
    });
    scale.value = withTiming(1, {
      duration: LET_GO_MS,
      easing: SIGN_GUARD_EASE_OUT,
    });
  };
  const gesture = Gesture.LongPress()
    .runOnJS(true)
    .enabled(!disabled)
    .minDuration(holdMs)
    .maxDistance(size.height || 56)
    .onBegin(() => {
      isOff.current = false;
      progress.value = withTiming(1, {
        duration: holdMs,
        easing: Easing.linear,
      });
      scale.value = withTiming(PRESSED_SCALE, {
        duration: PRESS_IN_MS,
        easing: SIGN_GUARD_EASE_OUT,
      });
      clearTicks();
      ticks.current = TICKS.map((share) =>
        setTimeout(() => Haptics.selection(), holdMs * share),
      );
    })
    .onTouchesMove((event, stateManager) => {
      const touch = event.allTouches[0];
      if (
        touch &&
        (touch.x < 0 ||
          touch.y < 0 ||
          touch.x > size.width ||
          touch.y > size.height)
      ) {
        isOff.current = true;
        stateManager.fail();
      }
    })
    .onStart(() => {
      clearTicks();
      setIsFull(true);
      Haptics.impact(ImpactFeedbackStyle.Light);
    })
    .onEnd((_event, success) => {
      if (success && !isOff.current) {
        onHeld();
      }
    })
    .onFinalize(() => {
      letGo();
    });

  const text = intl.formatMessage({
    id: isFull
      ? ETranslations.sign_guard_release_to_confirm__action
      : ETranslations.sign_guard_hold_to_confirm_anyway__action,
  });
  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height },
    );
  };

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={scaleStyle}>
        <YStack
          role="button"
          aria-label={text}
          aria-disabled={disabled}
          h="$14"
          borderRadius="$full"
          borderCurve="continuous"
          borderWidth="$px"
          borderColor={look.borderColor}
          bg={look.bg}
          overflow="hidden"
          opacity={disabled ? 0.5 : 1}
          onLayout={handleLayout}
        >
          <Words tone={tone} text={text} icon={icon} />
          {/* The fill waits for the button's width: unmeasured, it would cover the whole button for a frame. */}
          {size.width > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  overflow: 'hidden',
                },
                fillStyle,
              ]}
            >
              <YStack
                position="absolute"
                top={0}
                bottom={0}
                left={0}
                right={0}
                bg={look.fill}
              />
              <Animated.View style={fillWordsStyle}>
                <Words tone={tone} text={text} icon={icon} onFill />
              </Animated.View>
            </Animated.View>
          ) : null}
        </YStack>
      </Animated.View>
    </GestureDetector>
  );
}
