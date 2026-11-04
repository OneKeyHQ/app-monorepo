import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { LinearGradient, YStack } from '@onekeyhq/components';

import { SIGN_GUARD_EASE_OUT, SIGN_GUARD_MOTION } from './SignGuardWords';

import type { LayoutChangeEvent, ViewStyle } from 'react-native';

// The details push into the same sheet in 400 ms and go back in 300 ms, both on the sheet's own curve.
const PUSH_MS = 400;
const BACK_MS = 300;
const PUSH_EASE = Easing.bezier(0.32, 0.72, 0, 1);
// The request moves a third of the way and fades as the details cover it.
const UNDER_SHIFT = 0.3;
// Words in the header move this far as they change with the page.
const TITLE_SHIFT = 8;
// The page body's side padding ($5): the details cover it too, so nothing under them shows at the sides.
const BODY_INSET = 20;

const LAYER: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0 };
const EDGE: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: -16,
  width: 16,
};
const EDGE_COLORS = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.08)'];

// SignGuard's details push in over the request, in the same sheet: the request slides a third of the way left and fades
// while the details come in from the right edge with a soft shadow at their edge. The request stays mounted under them,
// so going back finds it as it was; whichever shows sets the sheet's height.
export function SignGuardPush({
  page,
  details,
}: {
  page: ReactNode;
  details: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const isOpen = Boolean(details);
  const [width, setWidth] = useState(0);
  // The details that went back stay drawn while they slide out.
  const [shownDetails, setShownDetails] = useState(details);
  if (details && details !== shownDetails) {
    setShownDetails(details);
  }
  const progress = useSharedValue(isOpen ? 1 : 0);
  useEffect(() => {
    let duration = isOpen ? PUSH_MS : BACK_MS;
    if (reduceMotion) {
      duration = SIGN_GUARD_MOTION.reducedMs;
    }
    progress.value = withTiming(isOpen ? 1 : 0, {
      duration,
      easing: reduceMotion ? SIGN_GUARD_EASE_OUT : PUSH_EASE,
    });
    if (isOpen) {
      return undefined;
    }
    // Gone back: the details leave the tree once they are out of view.
    const timer = setTimeout(() => setShownDetails(null), duration);
    return () => clearTimeout(timer);
  }, [isOpen, progress, reduceMotion]);

  const pageStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [
      {
        translateX: reduceMotion ? 0 : -UNDER_SHIFT * width * progress.value,
      },
    ],
  }));
  const detailsStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? progress.value : 1,
    transform: [
      {
        translateX: reduceMotion
          ? 0
          : (1 - progress.value) * (width + BODY_INSET * 2),
      },
    ],
  }));
  const edgeStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion
      ? 0
      : interpolate(progress.value, [0, 0.05, 0.75, 1], [0, 1, 1, 0]),
  }));
  const handleLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    setWidth((current) => (current === next ? current : next));
  };

  const hasDetails = Boolean(shownDetails);
  return (
    <YStack onLayout={handleLayout}>
      {/* Whichever page is in front sits in the flow, so the sheet fits it; the other lies over it. */}
      <Animated.View
        style={[isOpen ? LAYER : null, pageStyle]}
        pointerEvents={isOpen ? 'none' : 'auto'}
        aria-hidden={isOpen}
        importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
      >
        {page}
      </Animated.View>
      {hasDetails ? (
        <Animated.View
          style={[isOpen ? null : LAYER, detailsStyle]}
          pointerEvents={isOpen ? 'auto' : 'none'}
        >
          <YStack mx={-BODY_INSET} px={BODY_INSET} bg="$bgApp">
            <Animated.View pointerEvents="none" style={[EDGE, edgeStyle]}>
              <LinearGradient
                colors={EDGE_COLORS}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                flex={1}
              />
            </Animated.View>
            {shownDetails}
          </YStack>
        </Animated.View>
      ) : null}
    </YStack>
  );
}

type ITitleSlot = {
  id: number;
  node: ReactNode;
  // 0 is the request; each page pushed over it is one deeper.
  depth: number;
  role: 'shown' | 'entering' | 'leaving';
};

function TitleSlot({
  slot,
  isPushing,
  onGone,
}: {
  slot: ITitleSlot;
  // The way the page moved: pushing in sends words left, going back sends them right.
  isPushing: boolean;
  onGone: (id: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const { id, role } = slot;
  const entering = role === 'entering';
  const opacity = useSharedValue(entering ? 0 : 1);
  const startShift = isPushing ? TITLE_SHIFT : -TITLE_SHIFT;
  const shift = useSharedValue(entering && !reduceMotion ? startShift : 0);
  useEffect(() => {
    if (role === 'entering') {
      const config = {
        duration: reduceMotion
          ? SIGN_GUARD_MOTION.reducedMs
          : SIGN_GUARD_MOTION.inMs,
        easing: SIGN_GUARD_EASE_OUT,
      };
      const delay = reduceMotion ? 0 : SIGN_GUARD_MOTION.inDelayMs;
      const timer = setTimeout(() => {
        opacity.value = withTiming(1, config);
        shift.value = withTiming(0, config);
      }, delay);
      return () => clearTimeout(timer);
    }
    if (role === 'leaving') {
      const duration = reduceMotion
        ? SIGN_GUARD_MOTION.reducedMs
        : SIGN_GUARD_MOTION.outMs;
      const config = { duration, easing: SIGN_GUARD_EASE_OUT };
      opacity.value = withTiming(0, config);
      if (!reduceMotion) {
        shift.value = withTiming(
          isPushing ? -TITLE_SHIFT : TITLE_SHIFT,
          config,
        );
      }
      const timer = setTimeout(() => onGone(id), duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [id, isPushing, onGone, opacity, reduceMotion, role, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: shift.value }],
  }));
  return (
    <Animated.View
      style={[
        role === 'leaving'
          ? {
              ...LAYER,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            }
          : null,
        style,
      ]}
    >
      {slot.node}
    </Animated.View>
  );
}

// The header's title changes with the page, sideways like it: the old one leaves 8 pt the way the page goes and the new
// one comes in from the other side 80 ms later, so the two never show at once.
export function SignGuardPushTitle({
  depth,
  request,
  details,
}: {
  // 0 shows the request's title; a page pushed over it, or over that one, shows the details' title.
  depth: number;
  request: ReactNode;
  details: ReactNode;
}) {
  const node = depth > 0 ? details : request;
  const [slots, setSlots] = useState<ITitleSlot[]>(() => [
    { id: 0, node, depth, role: 'shown' },
  ]);
  const [isPushing, setIsPushing] = useState(depth > 0);
  const head = slots[slots.length - 1];
  if (head.depth !== depth) {
    setIsPushing(depth > head.depth);
    setSlots([
      ...slots.map((slot) => ({ ...slot, role: 'leaving' as const })),
      { id: head.id + 1, node, depth, role: 'entering' },
    ]);
  } else if (head.node !== node) {
    setSlots([...slots.slice(0, -1), { ...head, node }]);
  }
  const [removeSlot] = useState(
    () => (id: number) =>
      setSlots((current) => current.filter((slot) => slot.id !== id)),
  );
  return (
    <YStack alignItems="center" justifyContent="center">
      {slots.map((slot) => (
        <TitleSlot
          key={slot.id}
          slot={slot}
          isPushing={isPushing}
          onGone={removeSlot}
        />
      ))}
    </YStack>
  );
}
