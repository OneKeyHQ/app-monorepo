import { useCallback, useEffect, useState } from 'react';

import { useIntl } from 'react-intl';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Page, YStack } from '@onekeyhq/components';
import type { IButtonProps, IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  CONFIRM_WIDE_BUTTON,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';

import { SignGuardBorderBeam } from './SignGuardBorderBeam';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardWords,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';

// "Checked" stays this long after SignGuard finds nothing, then the button reads as the action.
const CHECKED_MS = 400;
// Pressed, the capsule sinks to 0.97 in 150 ms and comes back in 200 ms; a tap kept while checking holds it down.
const PRESSED_SCALE = 0.97;
const PRESS_IN_MS = 150;
const PRESS_OUT_MS = 200;

type ISignGuardButtonState =
  | 'checking'
  | 'checked'
  | 'ready'
  | 'sending'
  | 'blocked';

const SURFACE: Record<ISignGuardButtonState, ISignGuardSurface> = {
  checking: 'waiting',
  checked: 'action',
  ready: 'action',
  sending: 'action',
  blocked: 'blocked',
};

type ISignGuardButtonStatus = {
  // SignGuard's check is still running.
  isChecking: boolean;
  // The request itself is still loading (its fee, its parse): the button waits for it whatever the check does.
  isLoading: boolean;
  // The check ran past its limit: the button confirms as usual while the check carries on.
  isPastCheckLimit: boolean;
  isNothingFound: boolean;
  isSending: boolean;
  isBlocked: boolean;
  // Only the network fee is being estimated again, after SignGuard had spoken: the button waits under its own words, keeps
  // no tap (the fee may change), and says nothing when the fee is back (T3.6).
  refreshingLabel?: string;
  // What asks after the tap, before the action's words (S4.1).
  glyph?: IKeyOfIcons;
  // Set while the label only counts on (a retry's countdown): it changes in place rather than rolling each second.
  labelRollKey?: string;
};

function useSignGuardState({
  isChecking,
  isLoading,
  isPastCheckLimit,
  isNothingFound,
  isSending,
  isBlocked,
  refreshingLabel,
  onNothingFoundWhileKept,
}: ISignGuardButtonStatus & { onNothingFoundWhileKept: () => void }) {
  const isWaiting = isLoading || (isChecking && !isPastCheckLimit);
  const [isShowingChecked, setIsShowingChecked] = useState(false);
  const [isTapKept, setIsTapKept] = useState(false);
  const [shouldConfirm, setShouldConfirm] = useState(false);
  const [wasWaiting, setWasWaiting] = useState(isWaiting);
  const [isWaitRefresh, setIsWaitRefresh] = useState(false);
  if (refreshingLabel && isWaiting && !isWaitRefresh) {
    setIsWaitRefresh(true);
  }
  // Checked lands in the very render the wait ends, so the action never shows in between. A check that ends past its limit
  // lands on a button that already reads as the action, so it says nothing.
  if (wasWaiting !== isWaiting) {
    setWasWaiting(isWaiting);
    const hasEnded = wasWaiting && !isWaiting;
    // A tap kept while checking goes ahead at once when nothing is found; the limit or a blocked request drops it.
    const isGoingAhead =
      hasEnded && isTapKept && isNothingFound && !isBlocked && !isSending;
    // Going ahead, the button turns straight to its spinner, never through Checked.
    setIsShowingChecked(
      hasEnded && isNothingFound && !isWaitRefresh && !isGoingAhead,
    );
    if (hasEnded) {
      setIsWaitRefresh(false);
    }
    if (hasEnded && isTapKept) {
      setIsTapKept(false);
      setShouldConfirm(isGoingAhead);
    }
  }
  useEffect(() => {
    if (!isShowingChecked) {
      return undefined;
    }
    const timer = setTimeout(() => setIsShowingChecked(false), CHECKED_MS);
    return () => clearTimeout(timer);
  }, [isShowingChecked]);
  useEffect(() => {
    if (!shouldConfirm) {
      return;
    }
    setShouldConfirm(false);
    onNothingFoundWhileKept();
  }, [onNothingFoundWhileKept, shouldConfirm]);

  let state: ISignGuardButtonState = isShowingChecked ? 'checked' : 'ready';
  // A kept tap going ahead reads as sending from the render the check ends in, before the page says it sends.
  if (isSending || shouldConfirm) {
    state = 'sending';
  } else if (isWaiting) {
    state = 'checking';
  } else if (isBlocked) {
    state = 'blocked';
  }
  return { state, isTapKept: isTapKept && state === 'checking', setIsTapKept };
}

// The confirm button carries SignGuard's check: it waits while the check runs (up to its limit), its light riding the
// edge, says "Checked" for a moment when nothing is found, then reads as the action. It is the only button; ✕ in the
// header rejects.
export function useSignGuardButton({
  label,
  onConfirm,
  ...status
}: ISignGuardButtonStatus & {
  label: string;
  onConfirm: () => void;
}): {
  buttonProps: IButtonProps;
  words: ISignGuardWords;
  surface: ISignGuardSurface;
  isTapKept: boolean;
  onPress: () => void;
  // SignGuard's light rides the button's edge while it checks; not while only the fee is estimated again.
  isBeamOn: boolean;
} {
  const intl = useIntl();
  const { state, isTapKept, setIsTapKept } = useSignGuardState({
    ...status,
    onNothingFoundWhileKept: onConfirm,
  });

  const isRefreshing = state === 'checking' && Boolean(status.refreshingLabel);
  let words: ISignGuardWords = status.glyph
    ? {
        text: label,
        rollKey: status.labelRollKey,
        color: '$textInverse',
        icon: status.glyph,
        iconColor: '$iconInverse',
      }
    : { text: label, rollKey: status.labelRollKey, color: '$textInverse' };
  if (isRefreshing) {
    words = { text: status.refreshingLabel ?? '', color: '$textSubdued' };
  } else if (state === 'checking') {
    // The light on the edge says it is SignGuard; the words say what it looks for.
    words = {
      text: intl.formatMessage({ id: ETranslations.global_checking }),
      color: '$textSubdued',
    };
  } else if (state === 'checked') {
    // The checked shield says SignGuard looked, never that the request is safe.
    words = {
      text: intl.formatMessage({
        id: ETranslations.security_check_checked__title,
      }),
      color: '$textInverse',
      icon: 'ShieldCheckDoneOutline',
      iconColor: '$iconInverse',
      iconOpacity: 0.64,
    };
  } else if (state === 'blocked') {
    words = {
      text: label,
      rollKey: status.labelRollKey,
      color: '$textSubdued',
    };
  } else if (state === 'sending') {
    // The words roll out and a spinner rolls in where they stood, in the middle, as every other change of the button
    // does. The library's own loading put its spinner at the button's left end and pushed the words off center.
    words = {
      text: label,
      color: '$textInverse',
      iconColor: '$iconInverse',
      isBusy: true,
    };
  }

  const onPress = useCallback(() => {
    if (state === 'checking') {
      if (!isRefreshing) {
        setIsTapKept(true);
      }
      return;
    }
    onConfirm();
  }, [isRefreshing, onConfirm, setIsTapKept, state]);

  return {
    buttonProps: {
      variant: 'primary',
      size: 'large',
      h: '$14',
      py: '$0',
      childrenAsText: false,
      disabled: state === 'sending' || state === 'blocked',
      'aria-busy': state === 'sending',
      // The surface is drawn behind the button so it can ease; the button itself stays clear, never faded.
      bg: '$transparent',
      hoverStyle: { bg: '$transparent' },
      pressStyle: { bg: '$transparent' },
      opacity: 1,
      'aria-label': words.text,
    },
    words,
    surface: SURFACE[state],
    isTapKept,
    onPress,
    isBeamOn: state === 'checking' && !isRefreshing,
  };
}

export function SignGuardConfirmButton(
  props: Parameters<typeof useSignGuardButton>[0],
) {
  const { buttonProps, words, surface, isTapKept, onPress, isBeamOn } =
    useSignGuardButton(props);
  // In a window already open, the button is the window's own pill at the bottom right.
  const isWide = useIsConfirmWide();
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    surface,
    undefined,
    isHovered && !buttonProps.disabled,
  );
  const scale = useSharedValue(1);
  const press = useCallback(
    (isDown: boolean) => {
      scale.value = withTiming(isDown ? PRESSED_SCALE : 1, {
        duration: isDown ? PRESS_IN_MS : PRESS_OUT_MS,
        easing: SIGN_GUARD_EASE_OUT,
      });
    },
    [scale],
  );
  useEffect(() => {
    press(isTapKept);
  }, [isTapKept, press]);
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return (
    <YStack {...(isWide ? null : { flexGrow: 1, flexBasis: 0 })}>
      <Animated.View style={scaleStyle}>
        <Animated.View
          pointerEvents="none"
          style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
        />
        <SignGuardBorderBeam isActive={isBeamOn} />
        <Page.ConfirmButton
          stacked
          onConfirm={onPress}
          onPressIn={() => press(true)}
          onPressOut={() => press(false)}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
          {...buttonProps}
          {...(isWide ? CONFIRM_WIDE_BUTTON : null)}
        >
          <SignGuardWords words={words} />
        </Page.ConfirmButton>
      </Animated.View>
    </YStack>
  );
}
