import { useRef, useState } from 'react';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  Haptics,
  Icon,
  ImpactFeedbackStyle,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';

import { SIGN_GUARD_PENDING_COPY } from './signGuardCopy';

import type { LayoutChangeEvent } from 'react-native';

type ITone = 'caution' | 'critical';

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

const LET_GO_MS = 200;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function Words({
  tone,
  text,
  onFill,
}: {
  tone: ITone;
  text: string;
  onFill?: boolean;
}) {
  const look = LOOK[tone];
  const color = onFill ? look.fillColor : look.color;
  return (
    <XStack
      h="$14"
      px="$4"
      gap="$2"
      alignItems="center"
      justifyContent="center"
    >
      <Icon
        name={look.icon}
        size="$5"
        color={onFill ? look.fillIconColor : look.iconColor}
      />
      <SizableText size="$bodyLgMedium" color={color} numberOfLines={1}>
        {text}
      </SizableText>
    </XStack>
  );
}

// Going ahead past a finding takes a hold: the fill shows the time, and only lifting the finger once it is full confirms. A
// slide off the button lets go.
export function SignGuardHoldButton({
  tone,
  holdMs,
  disabled,
  onHeld,
}: {
  tone: ITone;
  holdMs: number;
  disabled?: boolean;
  onHeld: () => void;
}) {
  const look = LOOK[tone];
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isFull, setIsFull] = useState(false);
  const isOff = useRef(false);
  const progress = useSharedValue(0);
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.value - 1) * size.width }],
  }));
  // The words on the fill stay put while the fill slides in over them.
  const fillWordsStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - progress.value) * size.width }],
  }));

  const letGo = () => {
    setIsFull(false);
    progress.value = withTiming(0, { duration: LET_GO_MS, easing: EASE_OUT });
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

  const text = isFull
    ? SIGN_GUARD_PENDING_COPY.releaseToConfirm
    : SIGN_GUARD_PENDING_COPY.holdToConfirmAnyway;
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
        <Words tone={tone} text={text} />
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
            <Words tone={tone} text={text} onFill />
          </Animated.View>
        </Animated.View>
      </YStack>
    </GestureDetector>
  );
}
