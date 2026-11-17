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
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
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

import type { ISignGuardWords } from './SignGuardWords';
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

// With a mouse and a keyboard there is no hold. A warning is click, wait, click: the first click starts the fill, clicks
// during it don't count, and once it is full the words ask for the click that confirms; focus leaving starts it over. A
// malicious site's fill starts by itself once the statement is ticked (`startsOnItsOwn`), and then one click confirms.
export function SignGuardClickGate({
  tone,
  icon,
  holdMs,
  disabled,
  startsOnItsOwn,
  rollFrom,
  onHeld,
}: {
  tone: ITone;
  // In place of the tone's shield, when what is gone past is not SignGuard's (an unusually high fee).
  icon?: IKeyOfIcons;
  holdMs: number;
  // Not available yet, yet still reached with Tab.
  disabled?: boolean;
  startsOnItsOwn?: boolean;
  // The words of the button this gate takes the place of, rolled out before its own roll in.
  rollFrom?: ISignGuardWords;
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
    transform: [{ translateX: (progress.value - 1) * width }],
  }));
  const restText = intl.formatMessage({
    id: ETranslations.sign_guard_confirm_anyway__action,
  });
  const readyText = intl.formatMessage({
    id: ETranslations.sign_guard_click_again_to_confirm__action,
  });
  const text = stage === 'ready' && !startsOnItsOwn ? readyText : restText;
  // In a window already open, the gate is a pill as wide as its longer words, so it doesn't grow when they change.
  const isWide = useIsConfirmWide();
  const height = isWide ? CONFIRM_WIDE_BUTTON.h : '$14';

  // While it fills, a click doesn't count yet.
  const isUnavailable = Boolean(disabled) || stage === 'filling';
  return (
    <YStack
      role="button"
      aria-label={text}
      aria-disabled={isUnavailable}
      {...getSignGuardKeyProps(handlePress)}
      h={height}
      {...(isWide
        ? { minWidth: CONFIRM_WIDE_BUTTON.minWidth, alignSelf: 'flex-start' }
        : null)}
      borderRadius="$full"
      borderWidth="$px"
      borderColor={disabled ? '$transparent' : look.borderColor}
      bg={disabled ? '$bgDisabled' : look.bg}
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
      {width > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[FILL_STYLE, fillStyle]}
          aria-hidden
        >
          <YStack flex={1} bg={look.fill} />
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
            rollFrom={rollFrom}
            words={{
              text,
              color: disabled ? '$textDisabled' : look.color,
              icon: icon ?? look.icon,
              iconColor: disabled ? '$iconDisabled' : look.iconColor,
            }}
          />
        </XStack>
        {isWide && !startsOnItsOwn ? (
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
