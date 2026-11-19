import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  Icon,
  SizableText,
  Spinner,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import type {
  IIconProps,
  IKeyOfIcons,
  ISizableTextProps,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import { fs } from '@onekeyhq/components/src/utils/scale';

import { readHeroAmountHeight } from '../SignatureConfirmComponents/heroAmountFit';

import { SignGuardShieldTrace } from './SignGuardShieldTrace';
import { SIGN_GUARD_LIGHT_SHOW_AFTER_MS } from './signGuardTiming';

import type { LayoutChangeEvent, ViewStyle } from 'react-native';

export const SIGN_GUARD_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.645, 0.045, 0.355, 1);
// With a mouse, the confirm button turns a step lighter under the pointer (150 ms, ease).
const HOVER_MS = 150;
const HOVER_EASE = Easing.bezier(0.25, 0.1, 0.25, 1);

// Keyboard focus on a SignGuard capsule: a 2 px ring, 2 px out.
export const SIGN_GUARD_FOCUS_RING = {
  outlineWidth: 2,
  outlineOffset: 2,
  outlineStyle: 'solid',
  outlineColor: '$focusRing',
} as const;

// Words leave 6 px up in 120 ms and the new ones rise from 6 px below in 220 ms, 80 ms later, so the two never cross. With
// Reduce Motion they cross-fade in 150 ms. No blur: React Native draws one only behind a flag the app keeps off.
const OUT_MS = 120;
const IN_MS = 220;
const IN_DELAY_MS = 80;
const SHIFT = 6;
const REDUCED_MS = 150;

// Words that don't fit on one line at 16 take two at 14/18 in the same 56, 12 pt further in from the edges; never
// smaller, never cut (S9.2).
const ONE_LINE_HEIGHT = 24;
const TWO_LINE_HEIGHT = 18;

// The words' timing, shared with the shield on the header's site line. A finding's shield arrives on a 0.3 s spring with no
// bounce.
export const SIGN_GUARD_MOTION = {
  outMs: OUT_MS,
  inMs: IN_MS,
  inDelayMs: IN_DELAY_MS,
  reducedMs: REDUCED_MS,
  shieldSpring: { duration: 300, dampingRatio: 1 },
} as const;

export type ISignGuardWords = {
  text: string;
  // Words that only count on (a countdown) keep one key, so they change in place instead of rolling every tick.
  rollKey?: string;
  color?: ISizableTextProps['color'];
  icon?: IKeyOfIcons;
  iconColor?: IIconProps['color'];
  iconOpacity?: number;
  // A finding's shield arrives on its own, from 0.9, rather than riding the words.
  isIconArriving?: boolean;
  // SignGuard is checking: its light traces the shield.
  isIconTracing?: boolean;
  trailingIcon?: IKeyOfIcons;
  // The action is under way: a spinner takes the words' place, in the middle, in the icon's color. The text is still
  // what the button is called, for a screen reader.
  isBusy?: boolean;
};

type ISlot = {
  id: number;
  key: string;
  words: ISignGuardWords;
  role: 'shown' | 'entering' | 'leaving';
  // Words that roll in after others wait for them to leave; the first words of a new button rise at once.
  delay: number;
};

// The slots once the words change to `key`: what is there leaves and the new words roll in after it. Words that come back
// while still leaving (a send that fails at once) return from where they are, so the button dips rather than blinks.
export function rollSignGuardSlots(
  slots: ISlot[],
  key: string,
  words: ISignGuardWords,
): ISlot[] {
  const back = slots.find(
    (slot) => slot.key === key && slot.role === 'leaving',
  );
  const leaving = slots
    .filter((slot) => slot !== back)
    .map((slot) => ({ ...slot, role: 'leaving' as const }));
  if (back) {
    return [...leaving, { ...back, words, role: 'entering', delay: 0 }];
  }
  // Slots that came back keep their ids, so the next one counts on from the highest.
  const id = Math.max(...slots.map((slot) => slot.id)) + 1;
  return [...leaving, { id, key, words, role: 'entering', delay: IN_DELAY_MS }];
}

function wordsKey(words: ISignGuardWords) {
  return `${words.isBusy ? 'busy|' : ''}${words.icon ?? ''}|${
    words.rollKey ?? words.text
  }|${words.trailingIcon ?? ''}`;
}

function isSameLook(a: ISignGuardWords, b: ISignGuardWords) {
  return (
    a.text === b.text &&
    a.color === b.color &&
    a.iconColor === b.iconColor &&
    a.iconOpacity === b.iconOpacity &&
    a.isIconTracing === b.isIconTracing
  );
}

// With Reduce Motion the shield doesn't trace; it fades down and back, a breath in 1.6 s, while the check runs.
const BREATH_MS = 800;
const BREATH_OPACITY = 0.4;

// While SignGuard checks, its light runs the shield beside "Checking": the check at work, by the words rather than around
// the button, so the eye stays on the request.
function CheckingShield({
  icon,
  color,
  isTracing,
}: {
  icon: IKeyOfIcons;
  color: IIconProps['color'];
  isTracing: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!reduceMotion || !isTracing) {
      opacity.value = withTiming(1, { duration: REDUCED_MS });
      return undefined;
    }
    const breath = { duration: BREATH_MS, easing: EASE_IN_OUT };
    opacity.value = withDelay(
      SIGN_GUARD_LIGHT_SHOW_AFTER_MS,
      withRepeat(
        withSequence(withTiming(BREATH_OPACITY, breath), withTiming(1, breath)),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(opacity);
  }, [isTracing, opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <YStack width="$5" height="$5">
      <Animated.View style={style}>
        <Icon name={icon} size="$5" color={color} />
      </Animated.View>
      {reduceMotion ? null : <SignGuardShieldTrace isTracing={isTracing} />}
    </YStack>
  );
}

function Line({
  words,
  isArriving,
  isLeaving,
}: {
  words: ISignGuardWords;
  isArriving: boolean;
  isLeaving: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const iconScale = useSharedValue(isArriving && !reduceMotion ? 0.9 : 1);
  const iconOpacity = useSharedValue(isArriving ? 0 : 1);
  useEffect(() => {
    if (!isArriving) {
      return;
    }
    iconOpacity.value = withTiming(1, {
      duration: reduceMotion ? REDUCED_MS : IN_MS,
      easing: SIGN_GUARD_EASE_OUT,
    });
    if (!reduceMotion) {
      iconScale.value = withSpring(1, SIGN_GUARD_MOTION.shieldSpring);
    }
  }, [iconOpacity, iconScale, isArriving, reduceMotion]);
  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));
  const [fit, setFit] = useState({ text: words.text, isTwoLines: false });
  // New words are fitted from one line again within the same render, so the reset itself is never shown.
  if (fit.text !== words.text) {
    setFit({ text: words.text, isTwoLines: false });
  }
  const textRef = useRef<TamaguiElement>(null);
  const fitToHeight = useCallback((height: number) => {
    if (height > fs(ONE_LINE_HEIGHT) * 1.5) {
      setFit((current) =>
        current.isTwoLines ? current : { ...current, isTwoLines: true },
      );
    }
  }, []);
  // Measured before they are shown, so only the size that fits is ever seen.
  useLayoutEffect(() => {
    if (!fit.isTwoLines) {
      readHeroAmountHeight(textRef.current, fitToHeight);
    }
  }, [fit, fitToHeight]);
  // A later change of width (a window resized) comes as a layout.
  const handleTextLayout = useCallback(
    (event: LayoutChangeEvent) => fitToHeight(event.nativeEvent.layout.height),
    [fitToHeight],
  );
  if (words.isBusy) {
    return (
      <XStack alignItems="center" justifyContent="center">
        <Spinner size="small" color={words.iconColor} />
      </XStack>
    );
  }
  return (
    <XStack
      gap="$2"
      alignItems="center"
      justifyContent="center"
      {...(fit.isTwoLines ? { px: '$3' } : null)}
    >
      {words.icon && words.isIconTracing ? (
        <CheckingShield
          icon={words.icon}
          color={words.iconColor}
          // Words rolling out take their light with them, fading.
          isTracing={!isLeaving}
        />
      ) : null}
      {words.icon && !words.isIconTracing ? (
        <Animated.View style={iconStyle}>
          <Icon
            name={words.icon}
            size="$5"
            color={words.iconColor}
            opacity={words.iconOpacity}
          />
        </Animated.View>
      ) : null}
      {/* Text doesn't report its size, so the words sit in a view that does. */}
      <YStack ref={textRef} flexShrink={1} onLayout={handleTextLayout}>
        <SizableText
          size={fit.isTwoLines ? '$bodyMdMedium' : '$bodyLgMedium'}
          {...(fit.isTwoLines
            ? { lineHeight: fs(TWO_LINE_HEIGHT), textAlign: 'center' as const }
            : null)}
          color={words.color}
          numberOfLines={2}
        >
          {words.text}
        </SizableText>
      </YStack>
      {words.trailingIcon ? (
        <Icon name={words.trailingIcon} size="$5" color="$iconSubdued" />
      ) : null}
    </XStack>
  );
}

function Slot({ slot, onGone }: { slot: ISlot; onGone: (id: number) => void }) {
  const reduceMotion = useReducedMotion();
  const isEntering = slot.role === 'entering';
  const opacity = useSharedValue(isEntering ? 0 : 1);
  const shift = useSharedValue(isEntering && !reduceMotion ? SHIFT : 0);
  const { role, id } = slot;
  const { delay: enterDelay } = slot;
  useEffect(() => {
    if (role === 'entering') {
      const duration = reduceMotion ? REDUCED_MS : IN_MS;
      const delay = reduceMotion ? 0 : enterDelay;
      opacity.value = withDelay(
        delay,
        withTiming(1, { duration, easing: SIGN_GUARD_EASE_OUT }),
      );
      shift.value = withDelay(
        delay,
        withTiming(0, { duration, easing: SIGN_GUARD_EASE_OUT }),
      );
      return undefined;
    }
    if (role === 'leaving') {
      const duration = reduceMotion ? REDUCED_MS : OUT_MS;
      // Carries on from the frame it is at, so an interrupted roll never jumps.
      opacity.value = withTiming(0, { duration, easing: SIGN_GUARD_EASE_OUT });
      if (!reduceMotion) {
        shift.value = withTiming(-SHIFT, {
          duration,
          easing: SIGN_GUARD_EASE_OUT,
        });
      }
      const timer = setTimeout(() => onGone(id), duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [enterDelay, id, onGone, opacity, reduceMotion, role, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  return (
    <Animated.View
      style={[
        role === 'leaving'
          ? {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              right: 0,
              justifyContent: 'center',
            }
          : // Long words keep within the button's padding and wrap there, rather than widening it.
            { flexShrink: 1 },
        style,
      ]}
    >
      <Line
        words={slot.words}
        isArriving={Boolean(slot.words.isIconArriving)}
        isLeaving={role === 'leaving'}
      />
    </Animated.View>
  );
}

// SignGuard's button keeps one place for its words: when they change they roll in place, so the page never moves. A
// button that takes over another's slot (a finding landing) brings its words in rising; one that takes over a button
// whose words were on screen (the hold after the look, S2.11) rolls them out first.
export function SignGuardWords({
  words,
  isEntering,
  rollFrom,
}: {
  words: ISignGuardWords;
  isEntering?: boolean;
  rollFrom?: ISignGuardWords;
}) {
  const key = wordsKey(words);
  const [slots, setSlots] = useState<ISlot[]>(() =>
    rollFrom
      ? [
          {
            id: 0,
            key: wordsKey(rollFrom),
            words: rollFrom,
            role: 'leaving',
            delay: 0,
          },
          { id: 1, key, words, role: 'entering', delay: IN_DELAY_MS },
        ]
      : [
          {
            id: 0,
            key,
            words,
            role: isEntering ? 'entering' : 'shown',
            delay: 0,
          },
        ],
  );
  const head = slots[slots.length - 1];
  if (head.key !== key) {
    setSlots(rollSignGuardSlots(slots, key, words));
  } else if (!isSameLook(head.words, words)) {
    setSlots([...slots.slice(0, -1), { ...head, words }]);
  }
  const [removeSlot] = useState(
    () => (id: number) =>
      setSlots((current) => current.filter((slot) => slot.id !== id)),
  );
  return (
    <XStack flex={1} alignItems="center" justifyContent="center">
      {slots.map((slot) => (
        <Slot key={slot.id} slot={slot} onGone={removeSlot} />
      ))}
    </XStack>
  );
}

// The surface layer drawn behind a SignGuard capsule.
export const SIGN_GUARD_SURFACE_STYLE: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
  borderRadius: 9999,
  borderCurve: 'continuous',
};

// A part that joins a button already in place (a finding's reason, the hold in its details) rises in 8 px, 100 ms later.
export function SignGuardRiseIn({ children }: { children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  const shift = useSharedValue(reduceMotion ? 0 : 8);
  useEffect(() => {
    const config = {
      duration: reduceMotion ? REDUCED_MS : IN_MS,
      easing: SIGN_GUARD_EASE_OUT,
    };
    opacity.value = withDelay(100, withTiming(1, config));
    shift.value = withDelay(100, withTiming(0, config));
  }, [opacity, reduceMotion, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

export type ISignGuardSurface =
  | 'waiting'
  | 'action'
  | 'blocked'
  | 'caution'
  | 'critical';

// The surface a button takes over is the one on screen just before it: the last one committed.
export function useSignGuardPreviousSurface(surface: ISignGuardSurface) {
  const [previous, setPrevious] = useState(surface);
  useEffect(() => {
    setPrevious(surface);
  }, [surface]);
  return previous;
}

// Pressed, a capsule sinks to 0.97 in 150 ms and comes back in 200 ms, its surface with it.
const PRESSED_SCALE = 0.97;
const PRESS_IN_MS = 150;
const PRESS_OUT_MS = 200;

export function useSignGuardPressScale() {
  const scale = useSharedValue(1);
  const [press] = useState(() => (isDown: boolean) => {
    scale.value = withTiming(isDown ? PRESSED_SCALE : 1, {
      duration: isDown ? PRESS_IN_MS : PRESS_OUT_MS,
      easing: SIGN_GUARD_EASE_OUT,
    });
  });
  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return { scaleStyle, press };
}

// The capsule's surface eases when a result lands (220 ms ease-out); turning back from the action to waiting eases in-out.
// Under a mouse pointer the surface turns a step lighter, as the click gate's does.
export function useSignGuardSurfaceStyle(
  surface: ISignGuardSurface,
  from?: ISignGuardSurface,
  isHovered = false,
) {
  const theme = useTheme();
  const colors: Record<ISignGuardSurface, string> = {
    waiting: theme.bgStrong.val,
    action: theme.bgPrimary.val,
    blocked: theme.bgDisabled.val,
    caution: theme.bgCautionSubdued.val,
    critical: theme.bgCritical.val,
  };
  const hoverColors: Partial<Record<ISignGuardSurface, string>> = {
    waiting: theme.neutral2.val,
    action: theme.bgPrimaryHover.val,
    caution: theme.caution1.val,
    critical: theme.critical2.val,
  };
  const reduceMotion = useReducedMotion();
  const [start] = useState(() => from ?? surface);
  const previous = useRef(start);
  const color = useSharedValue(colors[start]);
  const target =
    (isHovered ? hoverColors[surface] : undefined) ?? colors[surface];
  useEffect(() => {
    const isHoverOnly = previous.current === surface;
    const isTurningBack = previous.current === 'action' && surface !== 'action';
    previous.current = surface;
    color.value = withTiming(
      target,
      isHoverOnly
        ? { duration: HOVER_MS, easing: HOVER_EASE }
        : {
            duration: reduceMotion ? REDUCED_MS : IN_MS,
            easing: isTurningBack ? EASE_IN_OUT : SIGN_GUARD_EASE_OUT,
          },
    );
  }, [color, reduceMotion, surface, target]);
  return useAnimatedStyle(() => ({ backgroundColor: color.value }));
}
