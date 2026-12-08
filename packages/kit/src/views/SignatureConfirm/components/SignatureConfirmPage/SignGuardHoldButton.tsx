import { useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { Alert } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  AndroidHaptics,
  Haptics,
  ImpactFeedbackStyle,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SIGN_GUARD_EASE_OUT, SignGuardWords } from './SignGuardWords';

import type { AccessibilityActionEvent, LayoutChangeEvent } from 'react-native';

// It sits on the pale caution surface, ringed so it holds against the sheet; the time fills in black.
const LOOK = {
  bg: '$bgCautionSubdued',
  borderColor: '$caution4',
  color: '$text',
  iconColor: '$iconCaution',
  fill: '$bgPrimary',
  fillColor: '$textInverse',
  fillIconColor: '$iconInverse',
} as const;

// Let go before full, the fill drains in 300 ms; held, the capsule sinks to 0.97, and light ticks mark a quarter, a half
// and three quarters.
const LET_GO_MS = 300;
const PRESSED_SCALE = 0.97;
const PRESS_IN_MS = 150;
const TICKS = [0.25, 0.5, 0.75];

// What the hold feels like. Android plays its own constants (A2.1): the ticks SEGMENT_TICK, full and the lift that confirms
// the nearest it offers to GESTURE_THRESHOLD_ACTIVATE and CONFIRM, a slide off a light tick; an older phone the older ones.
const FEEL = platformEnv.isNativeAndroid
  ? {
      tick: () =>
        Haptics.android(AndroidHaptics.Segment_Tick, AndroidHaptics.Clock_Tick),
      full: () => Haptics.android(AndroidHaptics.Long_Press),
      confirm: () =>
        Haptics.android(AndroidHaptics.Confirm, AndroidHaptics.Long_Press),
      off: () => Haptics.android(AndroidHaptics.Clock_Tick),
    }
  : {
      tick: () => Haptics.selection(),
      full: () => Haptics.impact(ImpactFeedbackStyle.Light),
      confirm: () => {},
      off: () => {},
    };

// A screen reader can't hold (a double-tap and hold at best): its double-tap, and the button's Confirm anyway action, ask
// again in the system's own dialog, which names the risk. iOS sends the double-tap as a tap of its own; Android as the
// activate action.
const CONFIRM_ANYWAY_ACTION = 'confirmAnyway';

function Words({
  text,
  icon,
  onFill,
}: {
  text: string;
  icon: IKeyOfIcons;
  onFill?: boolean;
}) {
  return (
    <XStack h="$14" px="$4" alignItems="center" justifyContent="center">
      <SignGuardWords
        isEntering
        words={{
          text,
          color: onFill ? LOOK.fillColor : LOOK.color,
          icon,
          iconColor: onFill ? LOOK.fillIconColor : LOOK.iconColor,
        }}
      />
    </XStack>
  );
}

// Going ahead with what asks for a look first takes a hold: the fill shows the time, and only lifting the finger once it
// is full confirms. A slide off the button lets go.
export function SignGuardHoldButton({
  icon,
  holdMs,
  reason,
  onStart,
  onHeld,
}: {
  icon: IKeyOfIcons;
  holdMs: number;
  // What is gone past, for the dialog a screen reader goes ahead through.
  reason: string;
  // A hold begins (or the screen reader's dialog opens): what it goes ahead with is what was on the page then.
  onStart?: () => void;
  onHeld: () => void;
}) {
  const intl = useIntl();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isFull, setIsFull] = useState(false);
  const isOff = useRef(false);
  const ticks = useRef<ReturnType<typeof setTimeout>[]>([]);
  const progress = useSharedValue(0);
  const scale = useSharedValue(1);
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  // Out of sight at rest however far it has slid: the frame the fill mounts in can still reckon with the width from before
  // the button's first layout, which put it over the whole button for a frame.
  const fillStyle = useAnimatedStyle(() => ({
    opacity: progress.value > 0 ? 1 : 0,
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
    .minDuration(holdMs)
    .maxDistance(size.height || 56)
    .onBegin(() => {
      isOff.current = false;
      onStart?.();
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
        setTimeout(() => FEEL.tick(), holdMs * share),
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
        if (!isOff.current) {
          FEEL.off();
        }
        isOff.current = true;
        stateManager.fail();
      }
    })
    .onStart(() => {
      clearTicks();
      setIsFull(true);
      FEEL.full();
    })
    .onEnd((_event, success) => {
      if (success && !isOff.current) {
        FEEL.confirm();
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
  const confirmAnywayText = intl.formatMessage({
    id: ETranslations.sign_guard_confirm_anyway__action,
  });
  const askConfirmAnyway = () => {
    onStart?.();
    Alert.alert(confirmAnywayText, reason, [
      {
        text: intl.formatMessage({ id: ETranslations.global_cancel }),
        style: 'cancel',
      },
      { text: confirmAnywayText, style: 'destructive', onPress: onHeld },
    ]);
  };
  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;
    // TalkBack's double-tap lands here too: a tap can't hold.
    if (actionName === CONFIRM_ANYWAY_ACTION || actionName === 'activate') {
      askConfirmAnyway();
    }
  };
  const accessibilityActions = [
    ...(platformEnv.isNativeAndroid ? [{ name: 'activate' }] : []),
    { name: CONFIRM_ANYWAY_ACTION, label: confirmAnywayText },
  ];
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
          // One element for the screen reader: Tamagui marks a view accessible only with this.
          tabIndex={0}
          role="button"
          aria-label={text}
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={handleAccessibilityAction}
          onAccessibilityTap={askConfirmAnyway}
          h="$14"
          borderRadius="$full"
          borderCurve="continuous"
          bg={LOOK.bg}
          overflow="hidden"
          onLayout={handleLayout}
        >
          {/* The ring is its own layer under the fill: a view's border is drawn over its children, out of the fill's reach. */}
          <YStack
            position="absolute"
            top={0}
            bottom={0}
            left={0}
            right={0}
            borderRadius="$full"
            borderCurve="continuous"
            borderWidth="$px"
            borderColor={LOOK.borderColor}
            pointerEvents="none"
          />
          <Words text={text} icon={icon} />
          {/* The fill waits for the button's width: unmeasured, it would cover the whole button for a frame. */}
          {size.width > 0 ? (
            <Animated.View
              pointerEvents="none"
              aria-hidden
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  overflow: 'hidden',
                  // A capsule like the button, so the fill's front edge is round.
                  borderRadius: 9999,
                  borderCurve: 'continuous',
                  // Hidden until its own style says otherwise, should that come a frame late.
                  opacity: 0,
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
                bg={LOOK.fill}
              />
              <Animated.View style={fillWordsStyle}>
                <Words text={text} icon={icon} onFill />
              </Animated.View>
            </Animated.View>
          ) : null}
        </YStack>
      </Animated.View>
    </GestureDetector>
  );
}
