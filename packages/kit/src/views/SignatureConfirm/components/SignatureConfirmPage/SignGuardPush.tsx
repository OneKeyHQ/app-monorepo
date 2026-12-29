import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import {
  NavBackButton,
  NavCloseButton,
  YStack,
  useScrollView,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SIGNATURE_CONFIRM_TITLE_ALIGN } from './SignatureConfirmHeaderTitle';
import { setInertOnWeb } from './SignatureConfirmRow';
import { SignGuardFooterSettledContext } from './signGuardCard';
import { SIGN_GUARD_EASE_OUT, SIGN_GUARD_MOTION } from './SignGuardWords';

import type { HostInstance, LayoutChangeEvent, ViewStyle } from 'react-native';
import type { WithTimingConfig } from 'react-native-reanimated';

// A page goes in and out of the same sheet without moving sideways (as in Family's sheets): pushed in, it rises 16 pt into
// place as it fades in, on the sheet's curve, while the page under it fades where it stands; going back, it sinks 8 pt as
// it fades, and the page under it fades back where it stands. The sheet's own easing to the new height carries the rest.
const PUSH_EASE = Easing.bezier(0.32, 0.72, 0, 1);
const RISE = 16;
const RISE_MS = 270;
const SINK = 8;
const SINK_MS = 200;
// The fades as measured frame by frame in Family's sheets: what comes in fades in over 140 ms, easing out gently (a
// steep curve shows it half there on its first frame, as if cut in); what goes on a push fades out evenly in 100 ms;
// going back, the two cross in 140 ms, slow at both ends.
export const SIGN_GUARD_FADE_IN = {
  duration: 140,
  easing: Easing.bezier(0.25, 0.46, 0.45, 0.94),
} satisfies WithTimingConfig;
export const SIGN_GUARD_FADE_OUT = {
  duration: 100,
  easing: Easing.linear,
} satisfies WithTimingConfig;
const BACK_CROSS = {
  duration: 140,
  easing: Easing.bezier(0.45, 0, 0.55, 1),
} satisfies WithTimingConfig;
// About as long as iOS takes to ease the sheet to a new height.
const SHEET_EASE_MS = 300;
// Words in the header move this far as they change with the page, the way the page does.
const TITLE_SHIFT = 6;
// The page body's side padding ($5): the details cover it too, so nothing under them shows at the sides.
const BODY_INSET = 20;
// Details kept ready are built once the push that brought their page in is over, so building them stalls neither push.
const STANDBY_AFTER_MS = RISE_MS + 100;

const LAYER: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0 };

// The page going lies over the one coming in, where it stood: that much lower, or higher, as the two are scrolled. What
// of it reaches above the top is cut off there, out to the sheet's edges: a sheet easing smaller cuts nothing off.
function getGoingLayer(shift: number): ViewStyle {
  return {
    ...LAYER,
    top: Math.max(0, shift),
    left: -BODY_INSET,
    right: -BODY_INSET,
    paddingHorizontal: BODY_INSET,
    overflow: shift < 0 ? 'hidden' : 'visible',
  };
}

// A page pushed over the request (its data, a fee's choices…), in the same sheet: it rises into
// place as it fades in over the request, which fades where it stands. The request stays mounted under it, so going back
// finds it as it was; whichever shows sets the sheet's height.
export function SignGuardPush({
  page,
  details,
  standby,
}: {
  page: ReactNode;
  details: ReactNode;
  // The details, kept built out of view before they are asked for. Heavy details built as they push in stall the push
  // where it moves fastest: the page shows a third of the way in, hangs, and jumps. Ready, they only have to move.
  standby?: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const isOpen = Boolean(details);
  // The pages share one scroll view: the details come in at their top, and the page comes back where it was left.
  const { scrollViewRef, pageOffsetRef } = useScrollView();
  const [left, setLeft] = useState({ isOpen, pageY: 0, detailsY: 0 });
  if (left.isOpen !== isOpen) {
    const { y } = pageOffsetRef.current;
    setLeft({
      isOpen,
      pageY: isOpen ? y : left.pageY,
      detailsY: isOpen ? 0 : y,
    });
  }
  const { pageY, detailsY } = left;
  const [pageHeight, setPageHeight] = useState(0);
  // The details that went back stay drawn while they slide out.
  const [shownDetails, setShownDetails] = useState(details);
  if (details && details !== shownDetails) {
    setShownDetails(details);
  }
  const hasStandby = Boolean(standby);
  const [isStandbyDue, setIsStandbyDue] = useState(false);
  useEffect(() => {
    if (!hasStandby) {
      return undefined;
    }
    const timer = setTimeout(() => setIsStandbyDue(true), STANDBY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [hasStandby]);
  // Details that went back are built anew once out of view, so the next time they open as they first did rather than
  // as they were left.
  const [visit, setVisit] = useState(0);
  const pageOpacity = useSharedValue(isOpen ? 0 : 1);
  const detailsOpacity = useSharedValue(isOpen ? 1 : 0);
  const detailsShift = useSharedValue(0);
  // Whether the details are out of view, gone back (or never opened): opened again, they rise from below anew; caught
  // while still going back, they turn round from where they are.
  const isDetailsGoneRef = useRef(!isOpen);
  // The way to go once the page coming in is drawn. A page is built and laid out before it moves: started at once, the
  // fade's first frames pass while the app is still building it, and the page shows already most of the way in, as if
  // cut in. Started once it is laid out, which is also when the sheet starts easing to its height, the two move as one.
  const pendingRef = useRef<'open' | 'back' | null>(null);
  const goneTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const startPending = useCallback(() => {
    const direction = pendingRef.current;
    if (!direction) {
      return;
    }
    pendingRef.current = null;
    const fade = (config: WithTimingConfig): WithTimingConfig =>
      reduceMotion
        ? { duration: SIGN_GUARD_MOTION.reducedMs, easing: SIGN_GUARD_EASE_OUT }
        : config;
    if (direction === 'open') {
      pageOpacity.value = withTiming(0, fade(SIGN_GUARD_FADE_OUT));
      detailsOpacity.value = withTiming(1, fade(SIGN_GUARD_FADE_IN));
      detailsShift.value = reduceMotion
        ? 0
        : withTiming(0, { duration: RISE_MS, easing: PUSH_EASE });
      return;
    }
    pageOpacity.value = withTiming(1, fade(BACK_CROSS));
    detailsOpacity.value = withTiming(0, fade(BACK_CROSS));
    if (!reduceMotion) {
      detailsShift.value = withTiming(SINK, {
        duration: SINK_MS,
        easing: SIGN_GUARD_EASE_OUT,
      });
    }
    // Gone back: the details leave the tree once they are out of view.
    goneTimerRef.current = setTimeout(
      () => {
        isDetailsGoneRef.current = true;
        setShownDetails(null);
        setVisit((current) => current + 1);
      },
      reduceMotion ? SIGN_GUARD_MOTION.reducedMs : SINK_MS,
    );
  }, [detailsOpacity, detailsShift, pageOpacity, reduceMotion]);
  const isFirstRunRef = useRef(true);
  useLayoutEffect(() => {
    if (isFirstRunRef.current) {
      isFirstRunRef.current = false;
      return undefined;
    }
    clearTimeout(goneTimerRef.current);
    if (isOpen && isDetailsGoneRef.current) {
      isDetailsGoneRef.current = false;
      detailsOpacity.value = 0;
      detailsShift.value = reduceMotion ? 0 : RISE;
    }
    pendingRef.current = isOpen ? 'open' : 'back';
    const scroll = () =>
      scrollViewRef.current?.scrollTo?.({
        y: isOpen ? 0 : pageY,
        animated: false,
      });
    scroll();
    // Laid out, the sheet's content reports a new size (onLayout below); a page of the same height doesn't, so two frames
    // on, once the app has drawn, it goes all the same.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      // Android scrolls before it lays the page coming in out, so no further than the one before it reached.
      if (platformEnv.isNativeAndroid) {
        scroll();
      }
      secondFrame = requestAnimationFrame(startPending);
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [
    detailsOpacity,
    detailsShift,
    isOpen,
    pageY,
    reduceMotion,
    scrollViewRef,
    startPending,
  ]);
  useEffect(() => () => clearTimeout(goneTimerRef.current), []);

  const pageStyle = useAnimatedStyle(() => ({ opacity: pageOpacity.value }));
  const detailsStyle = useAnimatedStyle(() => ({
    opacity: detailsOpacity.value,
    transform: [{ translateY: detailsShift.value }],
  }));
  const handlePageLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    setPageHeight((current) => (current === next ? current : next));
  };

  // The page that isn't in front is out of Tab's reach on the web too, not only out of the screen reader's.
  const pageRef = useCallback(
    (element: unknown) => setInertOnWeb(element, isOpen),
    [isOpen],
  );
  const detailsRef = useCallback(
    (element: unknown) => setInertOnWeb(element, !isOpen),
    [isOpen],
  );

  const drawnDetails = shownDetails ?? (isStandbyDue ? standby : null);
  const hasDetails = Boolean(drawnDetails);
  const pageShift = isOpen ? -pageY : 0;
  const detailsRest = isOpen || !shownDetails ? 0 : pageY - detailsY;
  return (
    <YStack onLayout={startPending}>
      {/* Whichever page is in front sits in the flow, so the sheet fits it; the other lies over it. */}
      <Animated.View
        style={[isOpen ? getGoingLayer(pageShift) : null, pageStyle]}
        onLayout={handlePageLayout}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        pointerEvents={isOpen ? 'none' : 'auto'}
        aria-hidden={isOpen}
        importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
      >
        <YStack ref={pageRef} mt={pageShift}>
          {page}
        </YStack>
      </Animated.View>
      {hasDetails ? (
        <Animated.View
          style={[isOpen ? null : getGoingLayer(detailsRest), detailsStyle]}
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          pointerEvents={isOpen ? 'auto' : 'none'}
          aria-hidden={!isOpen}
        >
          <YStack
            ref={detailsRef}
            mt={Math.min(0, detailsRest)}
            mx={-BODY_INSET}
            px={BODY_INSET}
            bg="$bgApp"
          >
            {/* Details shorter than the request still cover all of it as they come in, so none of it shows below them. */}
            <YStack
              position="absolute"
              top={0}
              left={0}
              right={0}
              height={pageHeight}
              bg="$bgApp"
              pointerEvents="none"
            />
            {/* One place in the tree for the details ready and the details shown, so what was built is what pushes in. */}
            <Fragment key={visit}>{drawnDetails}</Fragment>
          </YStack>
        </Animated.View>
      ) : null}
    </YStack>
  );
}

// The next request in a row comes in as a page pushed in does: the one before fades where it stands in 120 ms, then the
// next rises 16 pt into place as it fades in. With Reduce Motion they only fade.

// One by one (T1.7): each request after the first comes into the same sheet the way a page is pushed.
export function SignGuardNextRequest({
  position,
  isReading,
  children,
}: {
  // The request's place in the row; a later one comes in, the first is there from the start.
  position: number;
  // The next request isn't read yet: the sheet keeps the height of the one before, rather than shrinking to the skeleton
  // and growing back.
  isReading: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [readHeight, setReadHeight] = useState<number>();
  const handleLayout = (event: LayoutChangeEvent) => {
    if (isReading) {
      return;
    }
    const next = event.nativeEvent.layout.height;
    setReadHeight((current) => (current === next ? current : next));
  };
  // The request drawn last, as it was last drawn: when the row moves on, it is what fades out.
  const lastDrawnRef = useRef<{ position: number; node: ReactNode }>({
    position,
    node: children,
  });
  // While the one before fades out it is still what is drawn: its own element in the same place in the tree, so nothing
  // in it mounts again, and nothing in it takes a tap.
  const [leaving, setLeaving] = useState<{
    position: number;
    node: ReactNode;
  } | null>(null);
  const lastDrawn = lastDrawnRef.current;
  if (!leaving && lastDrawn.position >= 0 && position > lastDrawn.position) {
    setLeaving(lastDrawn);
  }
  // What the page holds now, drawn yet or not.
  const latestRef = useRef(lastDrawnRef.current);
  useLayoutEffect(() => {
    latestRef.current = { position, node: children };
    if (!leaving) {
      lastDrawnRef.current = latestRef.current;
    }
  });
  const opacity = useSharedValue(1);
  const shift = useSharedValue(0);
  useLayoutEffect(() => {
    if (!leaving) {
      return undefined;
    }
    const duration = reduceMotion
      ? SIGN_GUARD_MOTION.reducedMs
      : SIGN_GUARD_FADE_OUT.duration;
    opacity.value = withTiming(
      0,
      reduceMotion
        ? { duration, easing: SIGN_GUARD_EASE_OUT }
        : SIGN_GUARD_FADE_OUT,
    );
    const timer = setTimeout(() => {
      // The one before is gone, so what the page holds now is what is drawn. Left as it was, the check above takes the
      // one before for leaving again on the very next render, and the next request is never drawn.
      lastDrawnRef.current = latestRef.current;
      setLeaving(null);
    }, duration);
    return () => clearTimeout(timer);
  }, [leaving, opacity, reduceMotion]);
  const enteredPositionRef = useRef(position);
  // Once the one before is gone, before the frame is drawn, so the next request never shows in place first.
  useLayoutEffect(() => {
    if (leaving) {
      return;
    }
    const entered = enteredPositionRef.current;
    enteredPositionRef.current = position;
    if (entered < 0 || position <= entered) {
      return;
    }
    opacity.value = withSequence(
      withTiming(0, { duration: 0 }),
      withTiming(
        1,
        reduceMotion
          ? {
              duration: SIGN_GUARD_MOTION.reducedMs,
              easing: SIGN_GUARD_EASE_OUT,
            }
          : SIGN_GUARD_FADE_IN,
      ),
    );
    shift.value = reduceMotion
      ? 0
      : withSequence(
          withTiming(RISE, { duration: 0 }),
          withTiming(0, { duration: RISE_MS, easing: PUSH_EASE }),
        );
  }, [leaving, opacity, position, reduceMotion, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  return (
    <Animated.View
      onLayout={handleLayout}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      pointerEvents={leaving ? 'none' : 'auto'}
      style={[
        style,
        isReading && readHeight ? { minHeight: readHeight } : null,
      ]}
    >
      {leaving ? leaving.node : children}
    </Animated.View>
  );
}

type ITitleSlot = {
  id: number;
  node: ReactNode;
  // 0 is the request; each page pushed over it is one deeper.
  depth: number;
  role: 'shown' | 'entering' | 'leaving';
};

// Leaning left where the header's title does (in a modal on the web), the leaving one stays where it stood.
const TITLE_ALIGN_ITEMS =
  SIGNATURE_CONFIRM_TITLE_ALIGN === 'left' ? 'flex-start' : 'center';

function TitleSlot({
  slot,
  isPushing,
  onMeasure,
  onGone,
}: {
  slot: ITitleSlot;
  // The way the page moved: pushed in, the new words rise into place; going back, the old ones sink as they fade.
  isPushing: boolean;
  onMeasure: (id: number, width: number) => void;
  onGone: (id: number) => void;
}) {
  const reduceMotion = useReducedMotion();
  const { id, role } = slot;
  const entering = role === 'entering';
  const opacity = useSharedValue(entering ? 0 : 1);
  const shift = useSharedValue(
    entering && isPushing && !reduceMotion ? TITLE_SHIFT : 0,
  );
  useEffect(() => {
    if (role === 'entering') {
      // As long as the page's own fade, so the header and the page read as one change.
      const config = reduceMotion
        ? { duration: SIGN_GUARD_MOTION.reducedMs, easing: SIGN_GUARD_EASE_OUT }
        : SIGN_GUARD_FADE_IN;
      // The wait is the animation's own, not a timer's: a timer runs late while the page coming in is being built, and
      // the header stood empty meanwhile.
      const delay = reduceMotion ? 0 : SIGN_GUARD_MOTION.inDelayMs;
      opacity.value = withDelay(delay, withTiming(1, config));
      shift.value = withDelay(delay, withTiming(0, config));
      return undefined;
    }
    if (role === 'leaving') {
      const duration = reduceMotion
        ? SIGN_GUARD_MOTION.reducedMs
        : SIGN_GUARD_MOTION.outMs;
      const config = { duration, easing: SIGN_GUARD_EASE_OUT };
      opacity.value = withTiming(0, config);
      if (!reduceMotion && !isPushing) {
        shift.value = withTiming(TITLE_SHIFT, config);
      }
      const timer = setTimeout(() => onGone(id), duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [id, isPushing, onGone, opacity, reduceMotion, role, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  return (
    <Animated.View
      // Its own width, measured while it stands in the header: once it leaves, the title keeps that much room for it.
      onLayout={
        role === 'leaving'
          ? undefined
          : (event) => onMeasure(id, event.nativeEvent.layout.width)
      }
      style={[
        role === 'leaving'
          ? {
              ...LAYER,
              bottom: 0,
              alignItems: TITLE_ALIGN_ITEMS,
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

// The header's title changes with the page, the way it does: pushed in, the old one fades where it stands and the new one
// rises 6 pt into place 80 ms later; going back, the old one sinks 6 pt as it fades and the new one fades in where it
// stands. The two never show at once.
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
  const [widths, setWidths] = useState<Record<number, number>>({});
  const [measureSlot] = useState(
    () => (id: number, width: number) =>
      setWidths((current) =>
        current[id] === width ? current : { ...current, [id]: width },
      ),
  );
  const [removeSlot] = useState(() => (id: number) => {
    setSlots((current) => current.filter((slot) => slot.id !== id));
    setWidths((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  });
  // The leaving title lies over the one coming in, so a shorter one coming in ("Send" after "Network fee") would cut it
  // short: the title stays as wide as the leaving one until it is gone.
  const leavingWidth = slots.reduce(
    (widest, slot) =>
      slot.role === 'leaving' ? Math.max(widest, widths[slot.id] ?? 0) : widest,
    0,
  );
  return (
    <YStack
      alignItems={TITLE_ALIGN_ITEMS}
      justifyContent="center"
      minWidth={leavingWidth || undefined}
    >
      {slots.map((slot) => (
        <TitleSlot
          key={slot.id}
          slot={slot}
          isPushing={isPushing}
          onMeasure={measureSlot}
          onGone={removeSlot}
        />
      ))}
    </YStack>
  );
}

// The header's left button changes with the page, ✕ on the request and ‹ on a page pushed over it, and the two cross
// in place as the titles change (S2.11): the one leaving shrinks to 0.9 and fades in 120 ms; the other comes in from 0.9
// in 200 ms, 100 ms later.
const HEADER_BUTTON_OUT_MS = 120;
const HEADER_BUTTON_IN_MS = 200;
const HEADER_BUTTON_IN_DELAY_MS = 100;
const HEADER_BUTTON_FROM_SCALE = 0.9;
const HEADER_BUTTON_OVER: ViewStyle = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  right: 0,
};

function HeaderButtonLayer({
  isShown,
  isOver,
  children,
}: {
  isShown: boolean;
  // Lies over the other button, the same size.
  isOver?: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(isShown ? 1 : 0);
  const scale = useSharedValue(isShown ? 1 : HEADER_BUTTON_FROM_SCALE);
  useEffect(() => {
    const config = (duration: number) => ({
      duration: reduceMotion ? SIGN_GUARD_MOTION.reducedMs : duration,
      easing: SIGN_GUARD_EASE_OUT,
    });
    if (isShown) {
      const delay = reduceMotion ? 0 : HEADER_BUTTON_IN_DELAY_MS;
      opacity.value = withDelay(
        delay,
        withTiming(1, config(HEADER_BUTTON_IN_MS)),
      );
      scale.value = withDelay(
        delay,
        withTiming(1, config(HEADER_BUTTON_IN_MS)),
      );
      return;
    }
    opacity.value = withTiming(0, config(HEADER_BUTTON_OUT_MS));
    scale.value = withTiming(
      reduceMotion ? 1 : HEADER_BUTTON_FROM_SCALE,
      config(HEADER_BUTTON_OUT_MS),
    );
  }, [isShown, opacity, reduceMotion, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));
  // The one that doesn't show is out of Tab's reach too, set each time it changes: Animated.View hands its element to a
  // ref only as it mounts, so a ref remade with each change would keep the button as it first came (a ✕ that came
  // hidden, when a page first opened in place, would stay out of reach once the page is back).
  const ref = useRef<HostInstance>(null);
  useLayoutEffect(() => {
    setInertOnWeb(ref.current, !isShown);
  }, [isShown]);
  return (
    <Animated.View
      ref={ref}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      pointerEvents={isShown ? 'auto' : 'none'}
      aria-hidden={!isShown}
      importantForAccessibility={isShown ? 'auto' : 'no-hide-descendants'}
      style={[isOver ? HEADER_BUTTON_OVER : null, style]}
    >
      {children}
    </Animated.View>
  );
}

// One left button for the request and the pages pushed over it, so its icon crosses over instead of being swapped.
export function SignGuardHeaderLeftButton({
  isBack,
  backLabel,
  closeLabel,
  onBack,
  onClose,
}: {
  isBack: boolean;
  backLabel: string;
  closeLabel: string;
  onBack: () => void;
  onClose: () => void;
}) {
  return (
    <View>
      <HeaderButtonLayer isShown={!isBack}>
        <NavCloseButton aria-label={closeLabel} onPress={onClose} />
      </HeaderButtonLayer>
      <HeaderButtonLayer isShown={isBack} isOver>
        <NavBackButton aria-label={backLabel} onPress={onBack} />
      </HeaderButtonLayer>
    </View>
  );
}

// A button that comes with a page waits about as long as iOS takes to ease the sheet to the height that fits it, so it
// rises into a still footer rather than standing over the page as the sheet grows under it.
const FOOTER_WAIT_MS = SHEET_EASE_MS;
// It rises this far as it comes in, as a part joining a button already in place does (SignGuardRiseIn).
const FOOTER_RISE = 8;
// Laid out as the footer's own row of buttons, so a button in it takes the room it would there.
const FOOTER_ROW: ViewStyle = { flexDirection: 'row' };
const FOOTER_ROW_GROW: ViewStyle = {
  flexDirection: 'row',
  flexGrow: 1,
  flexBasis: 0,
};

type IPushFooterRole = 'shown' | 'waiting' | 'leaving';

function PushFooterSlot({
  id,
  role,
  isWide,
  onGone,
  children,
}: {
  id: number;
  role: IPushFooterRole;
  isWide: boolean;
  onGone: (id: number) => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(role === 'shown' ? 1 : 0);
  const shift = useSharedValue(
    role === 'waiting' && !reduceMotion ? FOOTER_RISE : 0,
  );
  // Its width in the footer, kept once it leaves and no longer takes any room there.
  const [width, setWidth] = useState<number>();
  // Once it has come all the way in: a slot shown from the start already has.
  const [isSettled, setIsSettled] = useState(role === 'shown');
  useEffect(() => {
    if (role === 'leaving') {
      const duration = reduceMotion
        ? SIGN_GUARD_MOTION.reducedMs
        : SIGN_GUARD_MOTION.outMs;
      opacity.value = withTiming(0, { duration, easing: SIGN_GUARD_EASE_OUT });
      const timer = setTimeout(() => onGone(id), duration);
      return () => clearTimeout(timer);
    }
    if (role === 'shown') {
      // Done waiting: it rises in. One shown from the start is already in place.
      const config = {
        duration: reduceMotion
          ? SIGN_GUARD_MOTION.reducedMs
          : SIGN_GUARD_MOTION.inMs,
        easing: SIGN_GUARD_EASE_OUT,
      };
      opacity.value = withTiming(1, config);
      shift.value = withTiming(0, config);
      const timer = setTimeout(() => setIsSettled(true), config.duration);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [id, onGone, opacity, reduceMotion, role, shift]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }],
  }));
  const isLeaving = role === 'leaving';
  let layout: ViewStyle = isWide ? FOOTER_ROW : FOOTER_ROW_GROW;
  if (isLeaving) {
    // It stays where it stood, on the footer's bottom edge, while the footer closes up under it. Still a row: on the web,
    // a button growing to fill one would collapse in a column.
    layout = {
      ...FOOTER_ROW,
      position: 'absolute',
      bottom: 0,
      right: 0,
      ...(width === undefined ? { left: 0 } : { width }),
    };
  }
  return (
    <Animated.View
      onLayout={
        isLeaving
          ? undefined
          : (event) => {
              const next = event.nativeEvent.layout.width;
              setWidth((current) => (current === next ? current : next));
            }
      }
      style={[layout, style]}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      pointerEvents={role === 'shown' ? 'auto' : 'none'}
      aria-hidden={role !== 'shown'}
      importantForAccessibility={
        role === 'shown' ? 'auto' : 'no-hide-descendants'
      }
    >
      <SignGuardFooterSettledContext.Provider value={isSettled}>
        {children}
      </SignGuardFooterSettledContext.Provider>
    </Animated.View>
  );
}

type IPushFooterState<TPage> = {
  // The page in front, and its button's slot.
  page: TPage;
  id: number;
  isWaiting: boolean;
  leaving: { id: number; page: TPage }[];
};

// The footer's button changes with the page pushed in, as the header's title does: the old page's button gives up its
// room at once and fades where it stood, and a button that comes with the new page holds its room unseen until the sheet
// fits it, then rises in. Meanwhile the footer is clear (isClear), so the sheet growing under it shows the page rather
// than covering it with a band.
// Opens a page in place whose header gains a button (its copy), the button a frame ahead of the page. On iOS a header
// button added while the sheet eases to the page's height makes the sheet drop the easing and jump there.
export function useInPlacePageWithHeaderButton() {
  const [isOpen, setIsOpen] = useState(false);
  const [isHeaderButtonShown, setIsHeaderButtonShown] = useState(false);
  const open = useCallback(() => {
    setIsHeaderButtonShown(true);
    requestAnimationFrame(() => setIsOpen(true));
  }, []);
  const close = useCallback(() => {
    setIsOpen(false);
    setIsHeaderButtonShown(false);
  }, []);
  return { isOpen, isHeaderButtonShown, open, close };
}

export function useSignGuardPushFooter<TPage>({
  page,
  isWide,
  renderButton,
}: {
  page: TPage;
  isWide: boolean;
  renderButton: (page: TPage) => ReactNode;
}) {
  const [state, setState] = useState<IPushFooterState<TPage>>(() => ({
    page,
    id: 0,
    isWaiting: false,
    leaving: [],
  }));
  if (state.page !== page) {
    setState({
      page,
      id: state.id + 1,
      isWaiting: true,
      leaving: [...state.leaving, { id: state.id, page: state.page }],
    });
  }
  const { id, isWaiting } = state;
  useEffect(() => {
    if (!isWaiting) {
      return undefined;
    }
    const timer = setTimeout(
      () =>
        setState((current) =>
          current.id === id ? { ...current, isWaiting: false } : current,
        ),
      FOOTER_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [id, isWaiting]);
  const [removeLeaving] = useState(
    () => (leavingId: number) =>
      setState((current) => ({
        ...current,
        leaving: current.leaving.filter((slot) => slot.id !== leavingId),
      })),
  );
  const button = renderButton(page);
  let role: IPushFooterRole = 'shown';
  if (isWaiting) {
    role = 'waiting';
  }
  // One list, so a button that leaves keeps its place in the tree and fades as it was rather than drawn anew.
  const slots = [
    ...state.leaving.map((slot) => ({
      id: slot.id,
      role: 'leaving' as const,
      node: renderButton(slot.page),
    })),
    ...(button ? [{ id, role, node: button }] : []),
  ];
  return {
    button: (
      <View style={isWide ? FOOTER_ROW : FOOTER_ROW_GROW}>
        {slots.map((slot) => (
          <PushFooterSlot
            key={slot.id}
            id={slot.id}
            role={slot.role}
            isWide={isWide}
            onGone={removeLeaving}
          >
            {slot.node}
          </PushFooterSlot>
        ))}
      </View>
    ),
    hasButton: Boolean(button),
    isClear: Boolean(button) && isWaiting,
  };
}
