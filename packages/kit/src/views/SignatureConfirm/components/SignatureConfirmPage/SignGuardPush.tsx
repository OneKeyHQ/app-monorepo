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

import { NavBackButton, NavCloseButton, YStack } from '@onekeyhq/components';

import { setInertOnWeb } from './SignatureConfirmRow';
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
// Details kept ready are built once the push that brought their page in is over, so building them stalls neither push.
const STANDBY_AFTER_MS = PUSH_MS + 100;

const LAYER: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0 };

// SignGuard's details push in over the request, in the same sheet: the request slides a third of the way left and fades
// while the details come in from the right edge. The request stays mounted under them, so going back finds it as it
// was; whichever shows sets the sheet's height.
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
  // Not state: the details mount only as they open, and their first frame is drawn from the style as first set up, so
  // a width kept in state would still be the 0 from before the first layout, and the details would show 40 pt from
  // their place for a frame before jumping off to the right.
  const width = useSharedValue(0);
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
    const timer = setTimeout(() => {
      setShownDetails(null);
      setVisit((current) => current + 1);
    }, duration);
    return () => clearTimeout(timer);
  }, [isOpen, progress, reduceMotion]);

  const pageStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [
      {
        translateX: reduceMotion
          ? 0
          : -UNDER_SHIFT * width.value * progress.value,
      },
    ],
  }));
  const detailsStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? progress.value : 1,
    transform: [
      {
        translateX: reduceMotion
          ? 0
          : (1 - progress.value) * (width.value + BODY_INSET * 2),
      },
    ],
  }));
  const handleLayout = (event: LayoutChangeEvent) => {
    width.value = event.nativeEvent.layout.width;
  };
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
  return (
    <YStack onLayout={handleLayout}>
      {/* Whichever page is in front sits in the flow, so the sheet fits it; the other lies over it. */}
      <Animated.View
        style={[isOpen ? LAYER : null, pageStyle]}
        onLayout={handlePageLayout}
        pointerEvents={isOpen ? 'none' : 'auto'}
        aria-hidden={isOpen}
        importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
      >
        <YStack ref={pageRef}>{page}</YStack>
      </Animated.View>
      {hasDetails ? (
        <Animated.View
          style={[isOpen ? null : LAYER, detailsStyle]}
          pointerEvents={isOpen ? 'auto' : 'none'}
          aria-hidden={!isOpen}
        >
          <YStack ref={detailsRef} mx={-BODY_INSET} px={BODY_INSET} bg="$bgApp">
            {/* Details shorter than the request still cover all of it as they move, so none of it shows below them. */}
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

// The next request in a row comes in 24 pt from the right as it fades in, on the sheet's curve; the one before is gone at
// once. With Reduce Motion it only fades in.
const NEXT_SHIFT = 24;
const NEXT_MS = 300;

// One by one (T1.7): each request after the first comes into the same sheet the way a page is pushed, from the right.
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
  const progress = useSharedValue(1);
  const shownPositionRef = useRef(position);
  // Before the frame is drawn, so the next request never shows in place first.
  useLayoutEffect(() => {
    const shown = shownPositionRef.current;
    shownPositionRef.current = position;
    if (shown < 0 || position <= shown) {
      return;
    }
    progress.value = withSequence(
      withTiming(0, { duration: 0 }),
      withTiming(1, {
        duration: reduceMotion ? SIGN_GUARD_MOTION.reducedMs : NEXT_MS,
        easing: reduceMotion ? SIGN_GUARD_EASE_OUT : PUSH_EASE,
      }),
    );
  }, [position, progress, reduceMotion]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateX: reduceMotion ? 0 : (1 - progress.value) * NEXT_SHIFT },
    ],
  }));
  return (
    <Animated.View
      onLayout={handleLayout}
      style={[
        style,
        isReading && readHeight ? { minHeight: readHeight } : null,
      ]}
    >
      {children}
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

function TitleSlot({
  slot,
  isPushing,
  isWide,
  onMeasure,
  onGone,
}: {
  slot: ITitleSlot;
  // The way the page moved: pushing in sends words left, going back sends them right.
  isPushing: boolean;
  // Leaning left, as a title in a window already open: the leaving one stays where it stood.
  isWide?: boolean;
  onMeasure: (id: number, width: number) => void;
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
              alignItems: isWide ? 'flex-start' : 'center',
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
  isWide,
}: {
  // 0 shows the request's title; a page pushed over it, or over that one, shows the details' title.
  depth: number;
  request: ReactNode;
  details: ReactNode;
  // In a window already open the titles lean left.
  isWide?: boolean;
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
      alignItems={isWide ? 'flex-start' : 'center'}
      justifyContent="center"
      minWidth={leavingWidth || undefined}
    >
      {slots.map((slot) => (
        <TitleSlot
          key={slot.id}
          slot={slot}
          isPushing={isPushing}
          isWide={isWide}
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
  return (
    <Animated.View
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
const FOOTER_WAIT_MS = BACK_MS;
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
    // It stays where it stood, on the footer's bottom edge, while the footer closes up under it.
    layout = {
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
      pointerEvents={role === 'shown' ? 'auto' : 'none'}
      aria-hidden={role !== 'shown'}
      importantForAccessibility={
        role === 'shown' ? 'auto' : 'no-hide-descendants'
      }
    >
      {children}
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
    isClear: Boolean(button) && isWaiting,
  };
}
