import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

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

import { SignGuardBorderBeam } from './SignGuardBorderBeam';
import {
  SIGN_GUARD_EASE_OUT,
  SIGN_GUARD_FOCUS_RING,
  SIGN_GUARD_SURFACE_STYLE,
  SignGuardWords,
  useSignGuardSurfaceStyle,
} from './SignGuardWords';

import type { ISignGuardSurface, ISignGuardWords } from './SignGuardWords';
import type { LayoutChangeEvent } from 'react-native';

// "Checked" stays this long after SignGuard finds nothing, then the button reads as the action.
const CHECKED_MS = 400;
// In the desktop modal the button opens to the left to hold the check's words and closes back to the action once the
// check has spoken. Open, it is as wide as the words, at least 60 wider than at rest so the change shows in any language,
// and at most 280 (the longest language's words take about 175).
const OPEN_GROW = 60;
const OPEN_MAX_WIDTH = 280;
const OPEN_MS = 280;
const OPEN_EASE = Easing.bezier(0.32, 0.72, 0, 1);
// The glyph before the action's words: its 20 and the 8 after it (S4.1).
const GLYPH_WIDTH = 28;
// The button's own border, 1 on each side: inside its width, as its padding is.
const BUTTON_BORDER = 1;
// One check's opening is shared by the buttons that show it in turn (a site's placeholder page, then the confirmation in
// its place): a button that takes over while another is open, or within 0.4 s of it closing, starts as wide as it was.
const OPEN_HANDOVER_MS = 400;
const openRun = { live: 0, width: 0, leftAt: -Infinity };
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
  // A request the wallet makes itself has no site: SignGuard has nothing to wait for, so while the request loads the
  // button only waits for it, as the action's words greyed, without the light, the check's words or "Checked".
  isInternalRequest?: boolean;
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
  // The button speaks for SignGuard: its check is running, or it has just said "Checked".
  isShowingCheck: boolean;
} {
  const intl = useIntl();
  const { state, isTapKept, setIsTapKept } = useSignGuardState({
    ...status,
    // No check ran, so nothing says Checked.
    isNothingFound: status.isInternalRequest ? false : status.isNothingFound,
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
  } else if (state === 'checking' && status.isInternalRequest) {
    // The page shows what it is still loading (the fee's placeholder); the button only isn't ready yet.
    words = {
      text: label,
      rollKey: status.labelRollKey,
      color: '$textSubdued',
    };
  } else if (state === 'checking') {
    // The light on the edge says it is SignGuard; the words say what it looks for.
    words = {
      text: intl.formatMessage({
        id: ETranslations.sign_guard_checking_for_risks__title,
      }),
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
      // A tap kept on a request that is still loading would send it before its fee is on screen.
      if (!isRefreshing && !status.isInternalRequest) {
        setIsTapKept(true);
      }
      return;
    }
    onConfirm();
  }, [isRefreshing, onConfirm, setIsTapKept, state, status.isInternalRequest]);

  return {
    buttonProps: {
      variant: 'primary',
      size: 'large',
      h: '$14',
      py: '$0',
      childrenAsText: false,
      disabled: state === 'sending' || state === 'blocked',
      'aria-busy':
        state === 'sending' ||
        (state === 'checking' && Boolean(status.isInternalRequest)),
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
    isBeamOn:
      state === 'checking' && !isRefreshing && !status.isInternalRequest,
    isShowingCheck:
      ((state === 'checking' && !isRefreshing) || state === 'checked') &&
      !status.isInternalRequest,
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
  onWidth((node as HTMLElement).getBoundingClientRect().width);
}

// One line of the button's words, measured out of sight. Text doesn't report its size, so it sits in a view that does.
function MeasuredWords({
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
  // A later change (the font arriving) comes as a layout.
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => onWidth(event.nativeEvent.layout.width),
    [onWidth],
  );
  return (
    <YStack ref={ref} alignSelf="flex-end" onLayout={handleLayout}>
      <SizableText size="$bodyLgMedium" numberOfLines={1}>
        {text}
      </SizableText>
    </YStack>
  );
}

function useSignGuardOpening({
  isEnabled,
  isOpen,
  openText,
  restText,
  wordsText,
  hasWordsIcon,
  hasGlyph,
}: {
  isEnabled: boolean;
  isOpen: boolean;
  openText: string;
  restText: string;
  // What the button says right now, when it is neither the label nor the check's words (the fee updating).
  wordsText: string;
  hasWordsIcon: boolean;
  hasGlyph: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const [openTextWidth, setOpenTextWidth] = useState(0);
  const [restTextWidth, setRestTextWidth] = useState(0);
  const [wordsTextWidth, setWordsTextWidth] = useState(0);
  const onOpenTextWidth = useCallback(
    (width: number) => setOpenTextWidth(Math.ceil(width)),
    [],
  );
  const onRestTextWidth = useCallback(
    (width: number) => setRestTextWidth(Math.ceil(width)),
    [],
  );
  const onWordsTextWidth = useCallback(
    (width: number) => setWordsTextWidth(Math.ceil(width)),
    [],
  );
  const padding = (CONFIRM_WIDE_BUTTON_PX + BUTTON_BORDER) * 2;
  const restWidth = Math.max(
    CONFIRM_WIDE_BUTTON.minWidth,
    restTextWidth + padding + (hasGlyph ? GLYPH_WIDTH : 0),
  );
  const openWidth = Math.min(
    Math.max(openTextWidth + padding, restWidth + OPEN_GROW),
    OPEN_MAX_WIDTH,
  );
  const isMeasured = isEnabled && openTextWidth > 0 && restTextWidth > 0;
  // The words sit on one line in the pill, so whatever it says widens it as far as it needs.
  const wordsWidth =
    wordsText && wordsTextWidth > 0
      ? wordsTextWidth + padding + (hasWordsIcon ? GLYPH_WIDTH : 0)
      : 0;
  const targetWidth = isOpen
    ? Math.max(openWidth, Math.min(wordsWidth, OPEN_MAX_WIDTH))
    : Math.max(restWidth, wordsWidth);
  const width = useSharedValue(0);
  useLayoutEffect(() => {
    if (!isMeasured) {
      return;
    }
    if (width.value === 0) {
      const isTakingOver =
        isOpen &&
        (openRun.live > 0 ||
          performance.now() - openRun.leftAt <= OPEN_HANDOVER_MS);
      width.value = isTakingOver ? openRun.width : restWidth;
    }
    width.value = withTiming(targetWidth, {
      duration: reduceMotion ? 0 : OPEN_MS,
      easing: OPEN_EASE,
    });
  }, [isMeasured, isOpen, reduceMotion, restWidth, targetWidth, width]);
  useEffect(() => {
    if (!isMeasured || !isOpen) {
      return undefined;
    }
    openRun.live += 1;
    openRun.width = openWidth;
    return () => {
      openRun.live = Math.max(openRun.live - 1, 0);
      openRun.leftAt = performance.now();
    };
  }, [isMeasured, isOpen, openWidth]);
  const style = useAnimatedStyle(() =>
    width.value > 0 ? { width: width.value } : {},
  );
  const measures = isEnabled ? (
    <YStack
      position="absolute"
      top={0}
      right={0}
      opacity={0}
      pointerEvents="none"
      aria-hidden
    >
      <MeasuredWords text={openText} onWidth={onOpenTextWidth} />
      <MeasuredWords text={restText} onWidth={onRestTextWidth} />
      {wordsText ? (
        <MeasuredWords text={wordsText} onWidth={onWordsTextWidth} />
      ) : null}
    </YStack>
  ) : null;
  return { style, measures };
}

export function SignGuardConfirmButton(
  props: Parameters<typeof useSignGuardButton>[0],
) {
  const intl = useIntl();
  const {
    buttonProps,
    words,
    surface,
    isTapKept,
    onPress,
    isBeamOn,
    isShowingCheck,
  } = useSignGuardButton(props);
  // In the desktop modal, the button is the window's own pill at the bottom right.
  const isWide = useIsConfirmWide();
  const opening = useSignGuardOpening({
    isEnabled: isWide,
    isOpen: isShowingCheck,
    openText: intl.formatMessage({
      id: ETranslations.sign_guard_checking_for_risks__title,
    }),
    restText: props.label,
    wordsText: words.isBusy ? '' : words.text,
    hasWordsIcon: Boolean(words.icon),
    hasGlyph: Boolean(props.glyph),
  });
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
      {opening.measures}
      <Animated.View style={[scaleStyle, opening.style]}>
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
          <SignGuardWords words={words} isOneLine={isWide} />
        </Page.ConfirmButton>
      </Animated.View>
    </YStack>
  );
}
