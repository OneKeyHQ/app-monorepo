import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { XStack, YStack } from '@onekeyhq/components';
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SIGN_GUARD_FOCUS_RING, SignGuardWords } from './SignGuardWords';

import type { ViewStyle } from 'react-native';

type ITone = 'caution' | 'critical' | 'neutral';
type IStage = 'rest' | 'filling' | 'ready';

const LOOK: Record<
  ITone,
  {
    bg: string;
    hoverBg: string;
    borderColor: string;
    fill: string;
    color: ISizableTextProps['color'];
    icon: IKeyOfIcons;
    iconColor: IIconProps['color'];
  }
> = {
  // A warning keeps the pale caution surface; the time fills in a deeper tint of it. Hover is a step lighter.
  caution: {
    bg: '$bgCautionSubdued',
    hoverBg: '$caution1',
    borderColor: '$caution4',
    fill: '$caution3',
    color: '$text',
    icon: 'ShieldExclamationSolid',
    iconColor: '$iconCaution',
  },
  neutral: {
    bg: '$bgStrong',
    hoverBg: '$neutral2',
    borderColor: '$transparent',
    fill: '$neutral5',
    color: '$text',
    icon: 'ShieldQuestionOutline',
    iconColor: '$iconSubdued',
  },
  // A malicious site's way ahead is never solid: Reject is the only solid button.
  critical: {
    bg: '$bgCritical',
    hoverBg: '$critical2',
    borderColor: '$transparent',
    fill: '$critical5',
    color: '$textCritical',
    icon: 'ShieldFailureSolid',
    iconColor: '$iconCritical',
  },
};

// With a keyboard, a focused button acts as a real one does: Enter when it goes down, Space when it comes up. A key held
// down never repeats the press, so holding Enter can't wait out a fill and confirm.
export function getSignGuardKeyProps(onPress: (() => void) | undefined) {
  return {
    tabIndex: 0,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
      if (event.key === 'Enter' && !event.repeat) {
        onPress?.();
      }
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== ' ') {
        return;
      }
      event.preventDefault();
      onPress?.();
    },
  };
}

// A click that comes this soon after the button changes is taken for part of the last one.
const GUARD_MS = 500;
const FILL_STYLE: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
};

// With a mouse and a keyboard there is no hold. A warning is click, wait, click: the first click starts the fill, clicks
// during it don't count, and once it is full the words ask for the click that confirms; focus leaving starts it over. A
// malicious site's fill starts by itself once the statement is ticked (`startsOnItsOwn`), and then one click confirms.
export function SignGuardClickGate({
  tone,
  icon,
  holdMs,
  disabled,
  startsOnItsOwn,
  onHeld,
}: {
  tone: ITone;
  // In place of the tone's shield, when what is gone past is not SignGuard's (an unusually high fee).
  icon?: IKeyOfIcons;
  holdMs: number;
  // Not available yet, yet still reached with Tab.
  disabled?: boolean;
  startsOnItsOwn?: boolean;
  onHeld: () => void;
}) {
  const intl = useIntl();
  const look = LOOK[tone];
  const [stage, setStage] = useState<IStage>('rest');
  const [width, setWidth] = useState(0);
  const progress = useSharedValue(0);
  const readyAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    cancelAnimation(progress);
    progress.value = withTiming(0, { duration: 150 });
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

  // Ticking the statement starts the fill; clearing it, or the request being blocked, stops it.
  useEffect(() => {
    if (disabled) {
      stop();
    } else if (startsOnItsOwn) {
      start();
    }
  }, [disabled, start, startsOnItsOwn, stop]);

  const handlePress = () => {
    if (disabled) {
      return;
    }
    if (stage === 'rest' && !startsOnItsOwn) {
      start();
      return;
    }
    if (stage === 'ready' && Date.now() - readyAt.current >= GUARD_MS) {
      onHeld();
    }
  };
  const handleBlur = () => {
    if (!startsOnItsOwn && stage !== 'rest') {
      stop();
    }
  };

  const fillStyle = useAnimatedStyle(() => ({
    width: progress.value * width,
  }));
  const text = intl.formatMessage({
    id:
      stage === 'ready' && !startsOnItsOwn
        ? ETranslations.sign_guard_click_again_to_confirm__action
        : ETranslations.sign_guard_confirm_anyway__action,
  });

  return (
    <YStack
      role="button"
      aria-label={text}
      aria-disabled={disabled}
      {...getSignGuardKeyProps(handlePress)}
      h="$14"
      borderRadius="$full"
      borderWidth="$px"
      borderColor={look.borderColor}
      bg={look.bg}
      overflow="hidden"
      cursor={disabled ? 'not-allowed' : 'pointer'}
      transition="quick"
      hoverStyle={disabled ? undefined : { bg: look.hoverBg }}
      pressStyle={disabled ? undefined : { scale: 0.97 }}
      focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPress={handlePress}
      onBlur={handleBlur}
    >
      <Animated.View
        pointerEvents="none"
        style={[FILL_STYLE, fillStyle]}
        aria-hidden
      >
        <YStack flex={1} bg={look.fill} />
      </Animated.View>
      {/* Read out once when it is ready. */}
      <XStack
        h="$14"
        px="$4"
        alignItems="center"
        justifyContent="center"
        opacity={disabled ? 0.5 : 1}
        aria-live="polite"
      >
        <SignGuardWords
          isEntering
          words={{
            text,
            color: look.color,
            icon: icon ?? look.icon,
            iconColor: look.iconColor,
          }}
        />
      </XStack>
    </YStack>
  );
}
