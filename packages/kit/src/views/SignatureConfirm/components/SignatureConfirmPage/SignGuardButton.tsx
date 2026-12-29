import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Page, SizableText, YStack } from '@onekeyhq/components';
import type { IButtonProps, IKeyOfIcons } from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  CONFIRM_WIDE_BUTTON,
  CONFIRM_WIDE_BUTTON_PX,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { getLaidOutWidth, readLaidOutWidth } from './laidOutWidth';
import {
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardWords,
  useSignGuardPressScale,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';
import type { LayoutChangeEvent } from 'react-native';

// The glyph before the action's words: its 20 and the 8 after it (S4.1).
const GLYPH_WIDTH = 28;
// The button's own border, 1 on each side: inside its width, as its padding is.
const BUTTON_BORDER = 1;
// The desktop pill eases to the width of new words.
const WIDTH_MS = 280;
const WIDTH_EASE = Easing.bezier(0.32, 0.72, 0, 1);

type ISignGuardButtonTone = 'action' | 'critical';

type ISignGuardButtonState =
  | 'checking'
  | 'waiting'
  | 'sending'
  | 'blocked'
  | 'off'
  | 'ready';

type ISignGuardButtonStatus = {
  label: string;
  // Set while the label only counts on (a retry's countdown): it changes in place rather than rolling each second.
  labelRollKey?: string;
  // What asks after the tap, before the action's words (S4.1).
  glyph?: IKeyOfIcons;
  tone?: ISignGuardButtonTone;
  // SignGuard's check, or the request itself, is still running for the first time: there is nothing to confirm yet.
  isChecking?: boolean;
  // A request the wallet makes itself has no site: SignGuard has nothing to wait for, so while the request loads the
  // button only waits for it, as the action's words greyed.
  isInternalRequest?: boolean;
  // Something is read again after that (the fee, an amount edited): the button waits, saying what for where it can (T3.6).
  isWaiting?: boolean;
  waitingLabel?: string;
  isSending?: boolean;
  isBlocked?: boolean;
  // The card's tick isn't ticked: a press points at it.
  isTickMissing?: boolean;
};

// Going ahead past a red finding looks as the app's destructive button: white on solid red, ringed in red.
const WORDS_COLOR = {
  action: { text: '$textInverse', icon: '$iconInverse' },
  critical: { text: '$textOnColor', icon: '$iconOnColor' },
} as const;
const FOCUS_RING = {
  action: SIGN_GUARD_FOCUS_RING,
  critical: { ...SIGN_GUARD_FOCUS_RING, outlineColor: '$focusRingCritical' },
} as const;

function getState(status: ISignGuardButtonStatus): ISignGuardButtonState {
  if (status.isSending) {
    return 'sending';
  }
  if (status.isChecking) {
    return 'checking';
  }
  if (status.isWaiting) {
    return 'waiting';
  }
  if (status.isBlocked) {
    return 'blocked';
  }
  return status.isTickMissing ? 'off' : 'ready';
}

// What the footer's button shows and takes: one button from SignGuard's check to the request going out. While the check
// runs it holds SignGuard's logo alone and can't be pressed; then it reads as the action.
export function useSignGuardButton(status: ISignGuardButtonStatus): {
  state: ISignGuardButtonState;
  buttonProps: IButtonProps;
  words: ISignGuardWords;
  surface: ISignGuardSurface;
} {
  const intl = useIntl();
  const { label, labelRollKey, glyph, tone = 'action' } = status;
  const state = getState(status);
  const color = WORDS_COLOR[tone];
  let words: ISignGuardWords = {
    text: label,
    rollKey: labelRollKey,
    color: color.text,
    ...(glyph ? { icon: glyph, iconColor: color.icon } : {}),
  };
  let surface: ISignGuardSurface = tone;
  if (state === 'checking') {
    surface = 'waiting';
    // The page shows what a request of the wallet's own still loads (the fee's placeholder), so its button says nothing.
    words = status.isInternalRequest
      ? { text: label, rollKey: labelRollKey, color: '$textSubdued' }
      : {
          text: intl.formatMessage({
            id: ETranslations.sign_guard_checking_for_risks__title,
          }),
          isLogo: true,
        };
  } else if (state === 'waiting') {
    surface = 'waiting';
    words = { text: status.waitingLabel ?? label, color: '$textSubdued' };
  } else if (state === 'sending') {
    // The words roll out and a spinner rolls in where they stood, in the middle, as every other change of the button
    // does. The library's own loading put its spinner at the button's left end and pushed the words off center.
    words = {
      text: label,
      color: color.text,
      iconColor: color.icon,
      isBusy: true,
    };
  } else if (state === 'blocked') {
    surface = 'blocked';
    words = { text: label, rollKey: labelRollKey, color: '$textSubdued' };
  } else if (state === 'off') {
    surface = 'blocked';
    words = { text: label, rollKey: labelRollKey, color: '$textDisabled' };
  }
  return {
    state,
    words,
    surface,
    buttonProps: {
      variant: 'primary',
      size: 'large',
      h: '$14',
      py: '$0',
      childrenAsText: false,
      disabled: state !== 'ready' && state !== 'off',
      // Off, it is still reached with Tab, and a press on it goes on to the tick.
      ...(state === 'off' ? { 'aria-disabled': true } : null),
      'aria-busy':
        state === 'sending' ||
        state === 'waiting' ||
        (state === 'checking' && Boolean(status.isInternalRequest)),
      // The surface is drawn behind the button so it can ease; the button itself stays clear, never faded.
      bg: '$transparent',
      hoverStyle: { bg: '$transparent' },
      pressStyle: { bg: '$transparent' },
      opacity: 1,
      'aria-label': words.text,
    },
  };
}

function readWidth(
  node: TamaguiElement | null,
  onWidth: (width: number) => void,
) {
  if (!node) {
    return;
  }
  if (platformEnv.isNative) {
    node.measure((_x, _y, width) => onWidth(width));
    return;
  }
  onWidth(readLaidOutWidth(node as HTMLElement));
}

// One line of a button's words, measured out of sight. Text doesn't report its size, so it sits in a view that does.
export function MeasuredWords({
  text,
  onWidth,
}: {
  text: string;
  onWidth: (width: number) => void;
}) {
  const ref = useRef<TamaguiElement>(null);
  // Read before the first frame, so the button never shows a width it then leaves.
  useLayoutEffect(() => {
    readWidth(ref.current, onWidth);
  }, [onWidth, text]);
  // A later change (the font arriving) comes as a layout. The words' own width on the web, as the first read: the
  // event's is scaled with the modal the button is in, and the button would narrow while another modal covers it.
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) =>
      onWidth(
        getLaidOutWidth(
          event,
          platformEnv.isNative
            ? undefined
            : (ref.current as HTMLElement | null),
        ),
      ),
    [onWidth],
  );
  return (
    <YStack
      position="absolute"
      top={0}
      right={0}
      opacity={0}
      pointerEvents="none"
      aria-hidden
    >
      <YStack ref={ref} alignSelf="flex-end" onLayout={handleLayout}>
        <SizableText size="$bodyLgMedium" numberOfLines={1}>
          {text}
        </SizableText>
      </YStack>
    </YStack>
  );
}

// The words sit on one line in the desktop pill, so it is as wide as they need, and at least its own 120.
function usePillWidth(hasIcon: boolean) {
  const reduceMotion = useReducedMotion();
  const [textWidth, setTextWidth] = useState(0);
  const onTextWidth = useCallback(
    (measured: number) => setTextWidth(Math.ceil(measured)),
    [],
  );
  const target = textWidth
    ? Math.max(
        CONFIRM_WIDE_BUTTON.minWidth,
        textWidth +
          (CONFIRM_WIDE_BUTTON_PX + BUTTON_BORDER) * 2 +
          (hasIcon ? GLYPH_WIDTH : 0),
      )
    : 0;
  const width = useSharedValue(0);
  useLayoutEffect(() => {
    if (!target) {
      return;
    }
    width.value =
      width.value === 0 || reduceMotion
        ? target
        : withTiming(target, { duration: WIDTH_MS, easing: WIDTH_EASE });
  }, [reduceMotion, target, width]);
  const style = useAnimatedStyle(() =>
    width.value > 0 ? { width: width.value } : {},
  );
  return { style, onTextWidth };
}

const noop = () => {};

export function SignGuardButton({
  onPressOff,
  isGuarded,
  describedBy,
  backing,
  leavingX,
  onPress: onConfirm,
  ...status
}: ISignGuardButtonStatus & {
  onPressOff?: () => void;
  // Not pressed for a moment, though nothing shows it.
  isGuarded?: boolean;
  // The card's words, for the web: the button is heard with what it goes past.
  describedBy?: string;
  // Under its surface, while a card grows out of it.
  backing?: ReactNode;
  // Where its last words stood, from its middle now.
  leavingX?: number;
  onPress: NonNullable<ComponentProps<typeof Page.ConfirmButton>['onConfirm']>;
}) {
  const isWide = useIsConfirmWide();
  const { state, buttonProps, words, surface } = useSignGuardButton(status);
  const isReady = state === 'ready';
  // Under a spinner or the logo, the pill keeps the width of the action's words.
  const isWordless = Boolean(words.isBusy || words.isLogo);
  const pillText = isWordless ? status.label : words.text;
  const pill = usePillWidth(
    isWordless ? Boolean(status.glyph) : Boolean(words.icon),
  );
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    surface,
    undefined,
    isHovered && isReady,
  );
  const { scaleStyle, press } = useSignGuardPressScale();
  return (
    <YStack onPress={state === 'off' ? onPressOff : undefined}>
      {isWide ? (
        <MeasuredWords text={pillText} onWidth={pill.onTextWidth} />
      ) : null}
      <Animated.View style={[scaleStyle, isWide ? pill.style : null]}>
        {backing}
        <Animated.View
          pointerEvents="none"
          style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
        />
        <Page.ConfirmButton
          stacked
          onConfirm={isReady && !isGuarded ? onConfirm : noop}
          onPressIn={() => press(isReady && !isGuarded)}
          onPressOut={() => press(false)}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          focusVisibleStyle={FOCUS_RING[status.tone ?? 'action']}
          aria-describedby={describedBy}
          {...buttonProps}
          {...(isWide ? CONFIRM_WIDE_BUTTON : null)}
        >
          <SignGuardWords
            words={words}
            isOneLine={isWide}
            leavingX={leavingX}
          />
        </Page.ConfirmButton>
      </Animated.View>
    </YStack>
  );
}
