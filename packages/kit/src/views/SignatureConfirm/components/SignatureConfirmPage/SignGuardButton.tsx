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

import { SignGuardRing } from './SignGuardRing';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardWords,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardRingState } from './SignGuardRing';
import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';
import type { LayoutChangeEvent } from 'react-native';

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

const RING: Record<ISignGuardButtonState, ISignGuardRingState> = {
  checking: 'running',
  checked: 'sealed',
  ready: 'released',
  sending: 'released',
  blocked: 'released',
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
  // Checked lands in the very render the wait ends, so the action never shows in between (the ring reads it to seal). A
  // check that ends past its limit lands on a button that already reads as the action, so it says nothing.
  if (wasWaiting !== isWaiting) {
    setWasWaiting(isWaiting);
    const hasEnded = wasWaiting && !isWaiting;
    setIsShowingChecked(hasEnded && isNothingFound && !isWaitRefresh);
    if (hasEnded) {
      setIsWaitRefresh(false);
    }
    if (hasEnded && isTapKept) {
      // A tap kept while checking goes ahead at once when nothing is found; the limit or a blocked request drops it.
      setIsTapKept(false);
      setShouldConfirm(isNothingFound && !isBlocked && !isSending);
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
  if (isSending) {
    state = 'sending';
  } else if (isWaiting) {
    state = 'checking';
  } else if (isBlocked) {
    state = 'blocked';
  }
  return { state, isTapKept: isTapKept && state === 'checking', setIsTapKept };
}

// The confirm button carries SignGuard's check: it waits while the check runs (up to its limit), says "Checked" for a
// moment when nothing is found, then reads as the action. It is the only button; ✕ in the header rejects.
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
  ringState: ISignGuardRingState;
  isTapKept: boolean;
  onPress: () => void;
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
    words = {
      text: intl.formatMessage({ id: ETranslations.global_checking }),
      color: '$textSubdued',
      icon: 'ShieldOutline',
      iconColor: '$iconSubdued',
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
      loading: state === 'sending',
      disabled: state === 'sending' || state === 'blocked',
      // The surface is drawn behind the button so it can ease; the button itself stays clear, never faded.
      bg: '$transparent',
      hoverStyle: { bg: '$transparent' },
      pressStyle: { bg: '$transparent' },
      opacity: 1,
      'aria-label': words.text,
    },
    words,
    surface: SURFACE[state],
    // The light is SignGuard's check, not the fee's.
    ringState: isRefreshing ? 'released' : RING[state],
    isTapKept,
    onPress,
  };
}

export function SignGuardConfirmButton(
  props: Parameters<typeof useSignGuardButton>[0],
) {
  const { buttonProps, words, surface, ringState, isTapKept, onPress } =
    useSignGuardButton(props);
  const [isHovered, setIsHovered] = useState(false);
  const surfaceStyle = useSignGuardSurfaceStyle(
    surface,
    undefined,
    isHovered && !buttonProps.disabled,
  );
  const [size, setSize] = useState({ width: 0, height: 0 });
  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height
        ? current
        : { width, height },
    );
  };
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
    <YStack flexGrow={1} flexBasis={0}>
      {/* The ring is drawn just outside the button, so both sit in one box the size of the button, and sink together. */}
      <Animated.View style={scaleStyle} onLayout={handleLayout}>
        <Animated.View
          pointerEvents="none"
          style={[SIGN_GUARD_SURFACE_STYLE, surfaceStyle]}
        />
        <Page.ConfirmButton
          stacked
          onConfirm={onPress}
          onPressIn={() => press(true)}
          onPressOut={() => press(false)}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          focusVisibleStyle={SIGN_GUARD_FOCUS_RING}
          {...buttonProps}
        >
          <SignGuardWords words={words} />
        </Page.ConfirmButton>
        <SignGuardRing
          width={size.width}
          height={size.height}
          state={ringState}
        />
      </Animated.View>
    </YStack>
  );
}
