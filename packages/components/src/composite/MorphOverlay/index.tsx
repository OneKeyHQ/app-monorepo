import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';

import { FocusScope } from '@tamagui/focus-scope';
import {
  PixelRatio,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeOut,
  cancelAnimation,
  interpolate,
  makeMutable,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  TamaguiTheme as Theme,
  getTokenValue,
  useThemeName,
} from '@onekeyhq/components/src/shared/tamagui';
import {
  isDualScreenDevice,
  useIsSpanningInDualScreen,
} from '@onekeyhq/shared/src/modules/DualScreenInfo';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { IconButton } from '../../actions/IconButton';
import { publishToastTopObstruction } from '../../actions/Toast/topObstruction';
import { easeInFn, easeOutFn } from '../../content/deviceScene';
import { useReanimatedKeyboardAnimation } from '../../hooks/useKeyboardController';
import { useSafeAreaInsets } from '../../hooks/useLayout';
import { shortcutBlocker } from '../../hooks/useShortcuts';
import { useMedia } from '../../hooks/useStyle';
import { Stack } from '../../primitives';
import { ImperativeOverlayMountBody } from '../../shared/imperativeOverlayMount';
import { usableWindowBottom } from '../../utils/usableWindowBottom';

import { dynamicIslandRect } from './dynamicIsland';

import type { IStackProps } from '../../primitives';
import type { BlurEvent, KeyDownEvent, LayoutChangeEvent } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

/**
 * The morphing overlay: one dark container floating over the app,
 * resting as a capsule when nothing is asked of the person and blooming
 * into a card when something is — the breathing is the point. It owns
 * the surface itself: the pose springs, the measured rest sizes, the
 * presence door and the Dynamic Island morph it hangs from, the
 * two-phase crossing that swaps one card content for another on an
 * empty beat, and the chrome around the content — the optional scrim,
 * the card's toolbar band (the close button), the capsule's trailing
 * close button, and the dismiss gesture. What the poses SAY is the
 * caller's business entirely — content arrives as slots (capsule row,
 * parked card seats, an optional under-content stage layer), and
 * callers with animated flow of their own ride the same clock through
 * `onAim` (see DeviceStage, the container's one tenant and the reason
 * it exists).
 *
 * The design file's layer tree maps onto the view like this (Modules /
 * MorphOverlay): Overlay → the scrim; Outer Container → the layer plus
 * the lift; Card → the shell and its clipping face; Toolbar → the
 * toolbar band over the seats (card pose only); Content Container → the
 * seats' column (card) or the caller's capsule row inside the capsule's
 * own padding; CloseButton → absolute in the toolbar (card), trailing
 * in the row (capsule).
 *
 * Geometry runs as one spring per axis on a single node. Pose flips
 * cross-fade the capsule and card contents on the morph's progress;
 * card-to-card changes keep the pose and morph only the height while
 * the contents cross-fade on `swapFade`. Crossings are springs re-aimed
 * mid-flight.
 *
 * Split as a hook + view pair on purpose: `useMorphOverlay` owns the
 * state (springs, crossing machine, capsule measurement) so the caller
 * can read `shown` and the motion values while building its slots; the
 * `MorphOverlay` view then takes the assembled slots plus the caller's
 * per-render targets and aims everything in one layout effect — one
 * commit, one frame, content and geometry always landing together.
 * The views themselves render through the portal, which commits one
 * React pass behind those effects — so everything that must land on
 * the reveal's first frame is a shared value (geometry, fades, the lit
 * seat), never a React style.
 *
 * Still out of scope until ratified: native accessibility focus and the
 * Android back button. Judge springs in a release build — dev-mode JS
 * load slanders the engine.
 */

export type IMorphOverlayPose = 'hidden' | 'capsule' | 'card';

// Parked panels stay mounted for animation. FocusScope's default candidate
// list does not exclude inert descendants, so handle Tab within the live UI.
function getFocusCandidates(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button, input, select, textarea, a[href], [tabindex]',
    ),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert]') &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden',
  );
}

function focusInitialCandidate(container: HTMLElement) {
  const candidates = getFocusCandidates(container);
  const target = candidates.find((element) =>
    element.hasAttribute('data-morph-initial-focus'),
  );
  (target ?? candidates[0] ?? container).focus({ preventScroll: true });
}

function handleMountAutoFocus(event: Event) {
  const container = event.currentTarget;
  if (!(container instanceof HTMLElement)) return;
  event.preventDefault();
  focusInitialCandidate(container);
}

// React Native types the capture handlers with its own events; on web,
// react-native-web passes the DOM events these handlers read.
function handleFocusKeyDown(event: KeyDownEvent | KeyboardEvent<HTMLElement>) {
  if (
    !('key' in event) ||
    event.defaultPrevented ||
    event.key !== 'Tab' ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  ) {
    return;
  }
  const container = event.currentTarget;
  const candidates = getFocusCandidates(container);
  const index = candidates.findIndex(
    (element) => element === document.activeElement,
  );
  const next = event.shiftKey
    ? (index <= 0 ? candidates.length : index) - 1
    : (index + 1) % candidates.length;
  event.preventDefault();
  (candidates[next] ?? container).focus({ preventScroll: true });
}

function handleFocusBlur(event: BlurEvent | FocusEvent<HTMLElement>) {
  if (!('relatedTarget' in event) || event.relatedTarget) return;
  const container = event.currentTarget;
  // A step change can make the focused control inert without unmounting it.
  requestAnimationFrame(() => {
    if (
      container.isConnected &&
      !container.closest('[inert]') &&
      document.activeElement === document.body
    ) {
      focusInitialCandidate(container);
    }
  });
}

function OverlayLayer({
  ownsFocus,
  focusKey,
  ...props
}: IStackProps & { ownsFocus: boolean; focusKey: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wasActiveRef = useRef(false);
  const [reclaimingFocus, setReclaimingFocus] = useState(false);
  const reclaimFocus = useCallback(() => {
    const container = containerRef.current;
    if (
      !ownsFocus ||
      !container ||
      container.contains(document.activeElement)
    ) {
      return;
    }
    const rect = container.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
    );
    if (hit && container.contains(hit)) {
      // A later-mounted dialog can sit below this portal but pause its scope.
      // Reactivate the scope without remounting the input or clearing its value.
      setReclaimingFocus(true);
    }
  }, [ownsFocus]);
  useEffect(() => {
    if (reclaimingFocus) setReclaimingFocus(false);
  }, [reclaimingFocus]);
  useEffect(() => {
    if (!ownsFocus || reclaimingFocus) return;
    let frame = 0;
    const handleFocusIn = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reclaimFocus);
    };
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [ownsFocus, reclaimingFocus, reclaimFocus]);
  useEffect(() => {
    const wasActive = wasActiveRef.current;
    wasActiveRef.current = ownsFocus;
    const container = containerRef.current;
    // This runs inside the portal, after the new panel's inert state commits.
    // Scope activation handles its own autofocus and saves the return target.
    if (!ownsFocus || !wasActive || !container) return;
    if (
      document.activeElement !== document.body &&
      !container.contains(document.activeElement)
    ) {
      reclaimFocus();
      return;
    }
    getFocusCandidates(container)
      .find((element) => element.hasAttribute('data-morph-initial-focus'))
      ?.focus({ preventScroll: true });
  }, [focusKey, ownsFocus, reclaimFocus]);
  return (
    <FocusScope
      ref={containerRef}
      enabled={ownsFocus && !reclaimingFocus}
      trapped={ownsFocus && !reclaimingFocus}
      onMountAutoFocus={handleMountAutoFocus}
    >
      <Stack
        {...props}
        {...(ownsFocus
          ? {
              onKeyDownCapture: handleFocusKeyDown,
              onBlurCapture: handleFocusBlur,
            }
          : null)}
      />
    </FocusScope>
  );
}

/**
 * One thing the overlay can hold: the caller's live value, the rest
 * pose it belongs to, and the key whose change means "different card
 * content" — a crossing. Values sharing a key swap live in place;
 * values with different keys run the two-phase swap. `value` should be
 * reference-comparable (a string step, a stable object): the crossing
 * machine holds and compares it by identity.
 */
export interface IMorphOverlayContent<T> {
  value: T;
  pose: IMorphOverlayPose;
  key: string;
}

/**
 * The aiming facts handed to `onAim`, for callers whose content carries
 * animated flow of its own (spacers, ports) that must land or move on
 * the container's own clock: `snap` lands everything in one piece
 * (reduced motion, or an entrance appearing already at its pose);
 * `landInPlace` marks a commit that lands new card content — a pose
 * arrival or a crossing's empty beat — where in-content values must
 * jump, not animate; otherwise a live in-card change rides
 * `ARRANGE_MS`. Called synchronously inside the container's own layout
 * effect, so every shared-value write lands on the same frame as the
 * container's springs.
 */
export interface IMorphAimFacts {
  snap: boolean;
  card: boolean;
  landInPlace: boolean;
}

/** The stage's opaque near-black face, and the alpha ramp over it —
 * content painting fades over the face (fog, scrims) derives from these
 * so the compositing stays pixel-identical to the face itself. */
export const STAGE_BG = '#060606';
export function stageBgAlpha(alpha: number): string {
  return `rgba(6,6,6,${alpha})`;
}

/* ----------------------------- tuning knobs ----------------------------- */

/**
 * The resting capsule's own chrome: `pad` is the capsule's padding
 * around the caller's row (the trailing close button sits inside it);
 * `wideTop` its clearance from the layer's top edge on a wide window,
 * clear of the desktop's title bar. On a phone-class window the capsule
 * shares the card's seat under the status bar band (see CARD.margin).
 * The caller's row is the capsule's content — whatever it renders, plus
 * this padding, IS the capsule, radius pinned to height/2, a true
 * capsule.
 */
export const PILL = {
  pad: 16,
  wideTop: 36,
};

/** First-frame stand-ins for the capsule's rest size, corrected by the
 * row's first layout report. */
const PILL_REST = {
  estimatedWidth: 195,
  estimatedHeight: 76,
};

/**
 * The expanded card, hung under the status bar band — the notification
 * banner's own seat, clear of the clock (which the system paints over
 * everything) and of the Dynamic Island (a cutout nothing can paint
 * over); a wide window has no band to speak of and hangs it off the top
 * edge itself. `margin` is its air under that band and off the sides
 * (the system sheet's own ~10-13pt, measured on an iPhone 17 Pro) and
 * `radius` is the corner, the concentric value on the reference phone
 * (that display's corner radius minus `margin`). It is a constant on
 * every platform: the only source for a real per-device radius is a
 * non-public UIScreen property, which an App Store build must not read,
 * and no public API exposes it. Height hugs the content column plus the
 * chrome.
 * `pad` is the content column's side inset; `padTop` is the toolbar
 * band the content starts under (the close button's territory) — a
 * fixed band, so the button coming and going never shifts the column;
 * `bottomPad` is the air under the last block, the card's chin.
 */
export const CARD = {
  margin: 8,
  radius: 48,
  pad: 24,
  padTop: 26,
  bottomPad: 28,
  /** The wide-window cap matches the desktop dialog's content width (see
   * Dialog's MAX_CONTENT_WIDTH). Expanded Android foldable windows also
   * use it, while ordinary phone windows keep their edge-to-edge sizing. */
  maxWidth: 400,
};

/** The toolbar's furniture: the 44pt close circle inset from the card's
 * top-right corner. A card hung from the top dismisses by an upward
 * drag, undecorated, the way desktop prompt cards do. */
const CLOSE = { inset: 16, size: 44 };

/** The optional scrim over the app — the design's dark overlay, lighter
 * on the light theme. */
const SCRIM_ALPHA = { light: 0.2, dark: 0.48 };

/**
 * One spring for every geometry axis, so the morph reads as one gesture.
 * Tuned toward the system sheet's feel: settles ~600ms with a breath of
 * life, no visible wobble. The energy threshold is raised off the
 * library default (6e-9): rest is declared once ~0.2% of the move
 * remains — an invisible snap-to-target — instead of ~300ms later at
 * the default's sub-pixel tail, so `finished` — the settled signal the
 * flight economies resume on — lands on the felt rest, not after it.
 */
const MORPH_SPRING = {
  mass: 1,
  stiffness: 230,
  damping: 26,
  energyThreshold: 4e-6,
};

/** Content fade windows on the capsule↔card progress. The capsule leaves
 * early (its drift while the box grows must stay imperceptible); the card
 * arrives across the back half, riding a slight scale-up. Exported so
 * content layers riding the same window (a stage layer that jumps
 * between seats) can time themselves against it. */
export const PILL_OUT_END = 0.25;
export const CARD_IN_START = 0.45;
const CARD_IN_SCALE_FROM = 0.92;

/** The capsule row's in-place word swap (same pose, new capsule key). */
const CAPSULE_SWAP_IN_MS = 200;
const CAPSULE_SWAP_IN_DELAY_MS = 80;
const CAPSULE_SWAP_OUT_MS = 120;

/* ------------------------ the crossing grammar ------------------------ *
 * Card-to-card changes with the same key flow live: the caller's own
 * words swap in place, in-card moves ride the arrangement clock. A
 * change of key runs the two-phase swap: the outgoing side fades out on
 * the out beat, the content and the height target land together on the
 * empty beat — in one piece, so the box re-aims exactly once, while
 * nothing is on show — and the incoming side fades in whole on the in
 * beat. The swap clock is the container's one word-swap grammar: text
 * blocks swapping inside a card (see DeviceStage's StepText) run the
 * same two phases with the same easings, so words and crossings always
 * agree. */
export const SWAP_OUT_MS = 200;
export const SWAP_IN_MS = 280;

/** The clock in-card arrangement moves ride — content flow re-aimed
 * through `onAim`, and the height when a live in-card move drives it
 * (see `heightArrangeToken`). */
export const ARRANGE_MS = 560;
export const arrangeEase = Easing.bezierFn(0.4, 0, 0.2, 1);

/** Extra travel past the shell's own height and lift when it slides off
 * the top edge, covering the shadow's spread under the shell. */
const EXIT_OVERSHOOT = 80;

const IS_NATIVE_ANDROID = Boolean(platformEnv.isNativeAndroid);

/** The keyboard rise waits for the overlap to hold still this long before
 * it moves: a card that answers the keyboard by shrinking (the passphrase
 * form folds its alternative away) reaches its shorter self a beat after
 * the keyboard starts up, and a rise tracking the keyboard frame by frame
 * jumped the shell up first and dropped it back as the card shrank. */
const RISE_HOLD_MS = 300;
const RISE_MS = 220;

/**
 * The Dynamic Island morph (see ./dynamicIsland): on an island phone
 * the shell appears AS the island — its own rectangle, indistinguishable
 * from it — and grows to the pose from there, dropping to its seat
 * under the status bar; a programmatic exit shrinks it back up into the
 * island. The content reveals a beat behind the growing box and hides
 * ahead of the shrinking one.
 */
const ISLAND_REVEAL_DELAY_MS = 120;
const ISLAND_REVEAL_MS = 220;
const ISLAND_HIDE_MS = 150;
/** The native shell shadow at rest; the island morph fades it with the
 * content — a halo around the bare island would give the morph away. */
const SHELL_SHADOW_OPACITY = 0.3;

/**
 * The dismiss drag, tuned toward the system sheet: the card follows the
 * finger up 1:1 (off the edge it hangs from) and meets a rubber band
 * downward; release projects the finger's momentum a beat ahead and
 * dismisses past half the card, otherwise the card springs back to
 * rest. The drag rides `presence` itself — the shell's own slide axis —
 * so a dismissing release simply continues into the slide-out, velocity
 * and all (never into the island shrink: a gesture's exit follows the
 * finger).
 */
const DRAG_RUBBER = 0.55;
const DRAG_PROJECTION_S = 0.15;
const DRAG_DISMISS_FRACTION = 0.5;
const DRAG_ACTIVATION_PT = 10;

/** The iOS rubber band: a pull of `distance` against a box of
 * `dimension` yields ever less travel, never exceeding the box. */
function rubberBand(distance: number, dimension: number): number {
  'worklet';

  return (1 - 1 / ((distance * DRAG_RUBBER) / dimension + 1)) * dimension;
}

const styles = StyleSheet.create({
  // The shell hangs from the top edge on every platform — the
  // notification's place — and centers on the window.
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // Shadow lives on the outer shell; the inner face clips. iOS clips a
  // layer's shadow together with its content when overflow is hidden, so
  // one view cannot both cast and clip. The web wears the design's
  // layered CSS shadow and a 1px outline instead — an outline paints
  // outside the box (and follows the border radius), so no ring view is
  // needed there; the native hairline lives on `ring` below. Both edge
  // colors resolve from the ambient theme at render.
  shell: {
    backgroundColor: STAGE_BG,
    // Apple's corner language, the repo-wide convention for rounded
    // surfaces; the capsule at radius = height/2 reads Dynamic-Island
    // continuous, not circular.
    borderCurve: 'continuous',
    ...(platformEnv.isNative
      ? {
          shadowColor: '#000',
          shadowOpacity: SHELL_SHADOW_OPACITY,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 10 },
        }
      : {
          boxShadow:
            '0 100px 80px 0 rgba(0, 0, 0, 0.07), ' +
            '0 41.778px 33.422px 0 rgba(0, 0, 0, 0.05), ' +
            '0 22.336px 17.869px 0 rgba(0, 0, 0, 0.04), ' +
            '0 12.522px 10.017px 0 rgba(0, 0, 0, 0.04), ' +
            '0 6.65px 5.32px 0 rgba(0, 0, 0, 0.03), ' +
            '0 2.767px 2.214px 0 rgba(0, 0, 0, 0.02)',
          outlineWidth: 1,
          outlineStyle: 'solid' as const,
          outlineOffset: 0,
        }),
  },
  // The native edge stroke: a hairline ring worn OVER the face — RN
  // children always paint above their parent's border, so a border on
  // the shell itself would vanish under the edge-to-edge stage layers.
  // Android wears a full 1dp, snapped to whole pixels: its hairline is a
  // single physical pixel, which sank into a dark page behind the shell.
  ring: {
    ...StyleSheet.absoluteFill,
    borderWidth: IS_NATIVE_ANDROID
      ? PixelRatio.roundToNearestPixel(1)
      : StyleSheet.hairlineWidth,
    borderCurve: 'continuous',
  },
  face: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: STAGE_BG,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  // Anchored to the face's top-left, where the capsule's content also
  // rests while the box grows: the row and the caller's thumbnail seat
  // (pinned off the same left edge) stay together through the fade. A
  // row, so the close button trails the measured row in flow.
  pillContent: {
    position: 'absolute',
    top: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pillRow: {
    padding: PILL.pad,
  },
  // Tucked into the row's own trailing padding: the design seats the
  // button right after the content, inside the capsule's padding.
  pillClose: {
    marginLeft: -PILL.pad,
    marginRight: PILL.pad,
  },
  // Anchored to the container's horizontal center at its final width, so
  // the growing face reveals it center-out, symmetric like the reference.
  // Stretched to the face's full frame (bottom: 0): every child seat is
  // absolute, so without it this box lays out at height 0 — and Android's
  // platform touch dispatch, which native-handling children (the switch)
  // ride, stops at a zero frame even though the content draws fine.
  // JS-driven presses survived through RN's own hit-testing, which is
  // why only native controls went dead there.
  cardContent: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
  },
  // The toolbar band over the seats, on the same centering: the close
  // button inset from the card's corner. Tall enough to contain the
  // button (native hit-testing stops at a parent's frame); box-none, so
  // the band itself never takes a touch from the column under it.
  toolbar: {
    position: 'absolute',
    top: 0,
    left: '50%',
    height: CLOSE.inset + CLOSE.size,
    alignItems: 'center',
  },
  cardBadge: {
    position: 'absolute',
    top: CLOSE.inset,
    left: CLOSE.inset,
    height: CLOSE.size,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  cardClose: {
    position: 'absolute',
    top: CLOSE.inset,
    right: CLOSE.inset,
  },
  // Every seat spans the card's width at its top and carries the card's
  // own content inset, so seat columns start below the toolbar band and
  // inside the side padding by construction. Height hugs its own column.
  // Hidden seats stay laid out — their measures keep the height targets
  // honest — they just show and touch nothing.
  panelSeat: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: CARD.padTop,
    paddingLeft: CARD.pad,
    paddingRight: CARD.pad,
  },
});

/**
 * One parked panel's seat in the card. Which seat is lit is a shared
 * value (`litKey`) the container flips in its own layout effect — the
 * same JS turn that aims the reveal, so the flip and the reveal reach
 * the UI thread on one frame. Not a React style flip on purpose: the
 * overlay's views render through a portal, one React commit behind the
 * effects that drive them, and a style flip would land after the reveal
 * had begun — the outgoing seat lighting up for the reveal's first
 * frames, then vanishing. Every live fade belongs to the wrapper above
 * (swapFade and the pose window), never to the seat, so nothing can
 * relight over a reveal. Touch follows the caller's `active` flag; a
 * commit's lag there is harmless.
 */
function PanelSeat({
  seatKey,
  litKey,
  active,
  children,
}: {
  seatKey: string;
  litKey: SharedValue<string | undefined>;
  active: boolean;
  children: ReactNode;
}) {
  const litStyle = useAnimatedStyle(
    () => ({ opacity: litKey.value === seatKey ? 1 : 0 }),
    [litKey, seatKey],
  );
  const style = useMemo(() => [styles.panelSeat, litStyle], [litStyle]);
  // `pointerEvents="none"` alone cannot silence a parked seat on web: RNW
  // inputs specify their own `pointer-events: auto`, which re-enables
  // hit-testing under a `none` ancestor — an invisible parked input could
  // still swallow clicks, steal focus, and stay reachable via Tab. `inert`
  // (a web-only prop RNW forwards) blankets the whole subtree so no
  // descendant can opt back in; `aria-hidden` hides parked seats from
  // assistive tech on both platforms.
  return (
    <Animated.View
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      style={style}
      aria-hidden={!active}
      {...(platformEnv.isNative ? null : { inert: !active })}
      pointerEvents={active ? 'box-none' : 'none'}
    >
      {children}
    </Animated.View>
  );
}

/** The close control, one look in both poses: the design's 44pt
 * neutral circle around the large cross. */
function CloseButton({
  onPress,
  testID,
  label,
}: {
  onPress: () => void;
  testID: string;
  label?: string;
}) {
  return (
    <IconButton
      testID={testID}
      accessibilityLabel={label}
      icon="CrossedLargeOutline"
      variant="secondary"
      size="medium"
      w={CLOSE.size}
      h={CLOSE.size}
      bg="$neutral5"
      alignItems="center"
      justifyContent="center"
      onPress={onPress}
    />
  );
}

export interface IMorphOverlayState<T> {
  /** The live pose — geometry follows it directly. */
  pose: IMorphOverlayPose;
  /** What the card shows: the held value through a crossing's out beat,
   * the live one otherwise. Content-side rendering reads this. */
  shown: T;
  shownKey: string;
  /** The two-phase branch fade over the card contents: 1 whenever no
   * crossing is in flight. */
  swapFade: SharedValue<number>;
  /** Capsule↔card content window: 0 at the capsule, 1 at the card. */
  progress: SharedValue<number>;
  /** The geometry springs, published for content layers that position
   * against the container's box (a centered stage layer needs the live
   * width; the rest are the view's own). Offsets derived from these in
   * the transform lane should snap to the pixel grid at rest — Yoga
   * rounds layout, transforms apply verbatim (see DeviceStage's replica
   * centering for the pattern and the jagged glyphs it avoids). */
  width: SharedValue<number>;
  height: SharedValue<number>;
  radius: SharedValue<number>;
  lift: SharedValue<number>;
  presence: SharedValue<number>;
  /** The Dynamic Island morph's content window: 0 while the shell is
   * the bare island, 1 at rest — and 1 throughout wherever there is no
   * island. Content layers multiply their opacity by it. */
  reveal: SharedValue<number>;
  /** The capsule's measured rest size — the caller's row plus the
   * capsule's own padding (estimates until the first layout report). */
  pillSize: { width: number; height: number };
  reducedMotion: boolean;
  /** @internal wiring between the hook and the view. */
  onPillLayout: (event: LayoutChangeEvent) => void;
}

/**
 * The overlay's state: the crossing machine, the geometry springs and
 * the capsule measurement. Call it first, build the slots off `shown`
 * and the motion values, then hand everything to `<MorphOverlay/>`.
 */
export function useMorphOverlay<T>(
  live: IMorphOverlayContent<T>,
): IMorphOverlayState<T> {
  const reducedMotion = useReducedMotion();

  // The crossing machine: a change of key holds the shown value while
  // the outgoing side fades on the out beat, lands it on the empty beat
  // — content and height target together, in one piece — then reveals
  // on the in beat. Pose flips bypass the machine in BOTH directions:
  // the pose windows carry those changes, and the effect below lands
  // them silently (see the held.pose branch) — a key change only runs
  // the two-phase swap between two card arrangements.
  const [held, setHeld] = useState<IMorphOverlayContent<T>>(live);
  const crossing =
    live.pose === 'card' && held.pose === 'card' && held.key !== live.key;
  const shown = crossing ? held : live;
  const targetRef = useRef(live);
  targetRef.current = live;
  const swapFade = useSharedValue(1);
  // Only lands the value; the reveal happens in the effect below, AFTER
  // the landed content has committed (a shared-value write issued next
  // to the setState reaches the UI thread a frame early).
  const land = useCallback(() => {
    setHeld(targetRef.current);
  }, []);
  const { key: liveKey, pose: livePose, value: liveValue } = live;
  useEffect(() => {
    const heldIsLive =
      Object.is(held.value, liveValue) &&
      held.key === liveKey &&
      held.pose === livePose;
    if (livePose !== 'card') {
      // The card is not on show: land silently, the pose windows carry
      // whatever changed.
      cancelAnimation(swapFade);
      swapFade.value = 1;
      if (!heldIsLive) {
        setHeld({ value: liveValue, pose: livePose, key: liveKey });
      }
      return;
    }
    if (heldIsLive) {
      // The reveal after a landing — and the re-aim that heals an
      // interrupted out-phase, so the card can never stay half-lit. A
      // fade already resting at 1 needs neither, and skipping it spares
      // every swapFade-driven style a no-op timing's worth of frames.
      cancelAnimation(swapFade);
      if (swapFade.value === 1) {
        return;
      }
      if (reducedMotion) {
        swapFade.value = 1;
        return;
      }
      swapFade.value = withTiming(1, {
        duration: SWAP_IN_MS,
        easing: easeOutFn,
      });
      return;
    }
    if (held.key === liveKey) {
      // Same key: `shown` already follows the live value — this only
      // keeps the bookkeeping current.
      setHeld({ value: liveValue, pose: livePose, key: liveKey });
      return;
    }
    if (held.pose !== 'card') {
      // A pose flip INTO the card (capsule or hidden -> card): not a
      // crossing — `shown` already follows the live value and the pose
      // window alone carries the arrival. Land silently with the fade
      // at rest; running the two-phase swap here would multiply a dip
      // into the window's own fade-in (a visible dark-bright-dark
      // flicker) and spend a mid-flight land commit for nothing.
      cancelAnimation(swapFade);
      swapFade.value = 1;
      setHeld({ value: liveValue, pose: livePose, key: liveKey });
      return;
    }
    if (reducedMotion) {
      cancelAnimation(swapFade);
      swapFade.value = 1;
      setHeld({ value: liveValue, pose: livePose, key: liveKey });
      return;
    }
    cancelAnimation(swapFade);
    swapFade.value = withTiming(
      0,
      { duration: SWAP_OUT_MS, easing: easeInFn },
      (finished) => {
        if (finished) runOnJS(land)();
      },
    );
  }, [held, land, liveKey, livePose, liveValue, reducedMotion, swapFade]);

  // Both rest poses hug their content: the capsule row (the caller's
  // content inside the capsule's own padding, so its box IS the capsule)
  // and the active card column each report their natural size and the
  // springs re-aim to the measured rests. The estimates only cover the
  // first frames of a fresh pose.
  const [pillSize, setPillSize] = useState<{ width: number; height: number }>({
    width: PILL_REST.estimatedWidth,
    height: PILL_REST.estimatedHeight,
  });
  const onPillLayout = useCallback((event: LayoutChangeEvent) => {
    const { width: rowWidth, height: rowHeight } = event.nativeEvent.layout;
    const next = { width: Math.ceil(rowWidth), height: Math.ceil(rowHeight) };
    // Same box, same state: capsule word swaps remount the keyed row and
    // re-report, and an unchanged measurement should not re-render the
    // whole stage or re-aim settled springs.
    setPillSize((current) =>
      current.width === next.width && current.height === next.height
        ? current
        : next,
    );
  }, []);

  // One spring per geometry axis, re-aimed together on every pose or
  // measurement change — not a single progress interpolation, which would
  // snap card-to-card height changes instead of springing them (with the
  // pose held, a progress spring has nowhere left to travel). `progress`
  // survives only as the content fade window between the two poses;
  // `presence` is the whole shell's being-there, the hidden pose's axis
  // — and the dismiss drag's.
  // Rest values are estimates; the view's first layout effect lands the
  // real pose targets before anything paints.
  const width = useSharedValue(PILL_REST.estimatedWidth);
  const height = useSharedValue(PILL_REST.estimatedHeight);
  const radius = useSharedValue(PILL_REST.estimatedHeight / 2);
  const lift = useSharedValue(CARD.margin);
  const progress = useSharedValue(live.pose === 'card' ? 1 : 0);
  const presence = useSharedValue(live.pose === 'hidden' ? 0 : 1);
  const reveal = useSharedValue(1);

  return {
    pose: live.pose,
    shown: shown.value,
    shownKey: shown.key,
    swapFade,
    progress,
    width,
    height,
    radius,
    lift,
    presence,
    reveal,
    pillSize,
    reducedMotion,
    onPillLayout,
  };
}

export interface IMorphOverlayProps<T> {
  morph: IMorphOverlayState<T>;
  /** The shown card column's own height — the caller's measured blocks,
   * chrome excluded; the container adds its toolbar band and its chin. */
  cardInnerHeight: number;
  /**
   * Whether that height is real yet. A crossing lands content and height
   * target together because the incoming content was measured while
   * parked; only cold content has no numbers on its land commit, and
   * aiming there would dip the box toward a phantom target — so that one
   * defers to the first report, a frame later, still inside the empty
   * beat.
   */
  cardContentMeasured: boolean;
  /**
   * The live in-card move the height should ride `ARRANGE_MS` for
   * instead of the spring: while the card stays put and this token
   * changes between two defined values, the height runs on the
   * arrangement clock (DeviceStage passes its staged arrangement kind —
   * the confirm shrink and back). Compared, never measured.
   * Undefined-to-value edges keep the spring.
   */
  heightArrangeToken?: string | number;
  /** The caller's own flow aimed on the container's clock — see
   * IMorphAimFacts. Its identity is an effect dependency on purpose:
   * wrap it in useCallback over the flow targets, and a target change
   * re-aims. */
  onAim?: (facts: IMorphAimFacts) => void;
  /**
   * The person's way out, and the switch for every dismissal at once:
   * given, the card wears its close button and follows an upward drag
   * (release past half the card, or with momentum, dismisses), and the
   * capsule wears its trailing close button; absent, none of those
   * exist and the stage can only be left by the driver. Tapping outside
   * never dismisses — a stray tap must not cancel a device operation.
   * When to grant it is the driver's policy (the hardware flows arm it
   * on a timer). A dismissing drag has already started the exit when
   * this fires — the driver must answer by moving the content to the
   * hidden pose.
   */
  onDismiss?: () => void;
  /**
   * What the close buttons say to a screen reader — the dismissal's
   * meaning in the caller's words ("Cancel" for the hardware flows).
   */
  dismissLabel?: string;
  /**
   * Whether the app behind is blocked while the shell is there. On, an
   * invisible wall takes every touch outside the shell — the person
   * stays with the overlay until it leaves; the wall itself never
   * dismisses (the system sheet's own rule — only the drag and the
   * close button do). Off, the app behind stays live — the system
   * sheet's undimmed, non-modal mode.
   */
  modal?: boolean;
  /**
   * The dark scrim over the blocked app (implies `modal`), fading with
   * the shell's presence, and cross-fading when flipped while the shell
   * is up. The design's overlay layer — off for the hardware asks and
   * waits, which block without dimming; on for their terminal failure
   * cards (OK-62072).
   */
  scrim?: boolean;
  /**
   * Fires when the box's size comes to rest — on the height animation's
   * own completion (the size axis every transition class moves: pose
   * flights spring it, live in-card moves run it on the arrangement
   * clock), and immediately when a change lands without motion (a snap,
   * an entrance, reduced motion, the hidden pose). May fire more than
   * once per flight (effect re-runs re-aim the animation); treat it as
   * level, not edge. Content uses it to end flight-scoped economies
   * (DeviceStage holds the scene handover while the box is moving —
   * see there).
   */
  onGeometrySettled?: () => void;
  /** Keyed capsule row: a key change swaps the row in place with a fade
   * — the capsule itself never moves. */
  capsuleKey: string;
  capsule: ReactNode;
  /** The card's other corner seat: a small badge absolute at the top
   * left, the close button's mirror. Unused by the stage since
   * 2026-09-03 (it names the device on the title row now); the seat
   * stays for a badge that belongs to the window rather than the words.
   * Rides the toolbar band, so it fades with the card window. Null
   * renders nothing. */
  cornerBadge?: ReactNode;
  /** Optional layer between the face and the card seats — content that
   * must composite under the seats but over the face (DeviceStage's
   * standing replica). */
  stageLayer?: ReactNode;
  /** The parked card columns. Seats never mount or unmount with the
   * shown step — parking is the caller's warm-up policy — and exactly
   * one is active. */
  seats: Array<{ key: string; active: boolean; node: ReactNode }>;
}

export function MorphOverlay<T>({
  morph,
  cardInnerHeight,
  cardContentMeasured,
  heightArrangeToken,
  onAim,
  onDismiss,
  dismissLabel,
  onGeometrySettled,
  modal = false,
  scrim = false,
  capsuleKey,
  capsule,
  cornerBadge,
  stageLayer,
  seats,
}: IMorphOverlayProps<T>) {
  const {
    pose,
    shownKey,
    swapFade,
    progress,
    width,
    height,
    radius,
    lift,
    presence,
    reveal,
    pillSize,
    reducedMotion,
    onPillLayout,
  } = morph;
  const { width: screenWidth } = useWindowDimensions();
  const themeName = useThemeName();
  // The shell's edge definition — the native ring's hairline border, the
  // web outline — is the dark theme's neutral3 whatever the app's theme:
  // the shell is committed dark, and a light-theme edge on it read as a
  // pale halo. (borderDisabled maps to neutral3 in both themes, so the
  // iOS ring and the web outline are one value.) Android steps up to
  // neutral5: near-black panels there crush neutral3 into the dark page.
  const shellEdgeColor = getTokenValue(
    IS_NATIVE_ANDROID ? '$neutral5Dark' : '$neutral3Dark',
    'color',
  );
  const media = useMedia();
  // The window class, on the Dialog's own sheet↔panel line (md, a
  // phone-class window). The shell hangs from the top on both sides of
  // it; the class only picks the capsule's seat and caps the card's
  // width on the wide side (iPad, desktop, a wide web tab).
  const phoneClass = media.md;
  const isSpanning = useIsSpanningInDualScreen();
  const isAndroidFoldable = platformEnv.isNativeAndroid && isDualScreenDevice();
  // An expanded Android foldable stays a phone-class window (the native
  // media driver clamps it), so the cap is its own call: a card spanning
  // both halves must not stretch edge to edge (OK-63187).
  const capCardWidth = !phoneClass || (isAndroidFoldable && isSpanning);
  // The shell's seat on a phone-class window: under the status bar band
  // — the notification banner's place — with the card's own margin of
  // air, capsule and card alike. The band is the top inset: on an island
  // or notch phone it carries the cutout, which nothing can paint over,
  // and the clock, which the system paints over everything; a wide
  // window has no band to speak of and keeps its own constants.
  const insets = useSafeAreaInsets();
  const phoneTop = insets.top + CARD.margin;
  const pillTop = phoneClass ? phoneTop : PILL.wideTop;
  const cardTop = phoneClass ? phoneTop : CARD.margin;
  // The Dynamic Island, when the window has one: the rectangle every
  // entrance grows out of and every programmatic exit shrinks back into
  // (see ./dynamicIsland). Read off the same inset, so a rotation
  // (landscape reports no inset) drops it and the plain slide takes over.
  const island = useMemo(
    () => dynamicIslandRect(insets.top, platformEnv.isNativeIOSPhone),
    [insets.top],
  );
  const cardWidth = capCardWidth
    ? Math.min(screenWidth - CARD.margin * 2, CARD.maxWidth)
    : screenWidth - CARD.margin * 2;
  const cardHeight = CARD.padTop + cardInnerHeight + CARD.bottomPad;
  const dismissible = Boolean(onDismiss);
  const dragEnabled = dismissible && pose === 'card';
  // Each enabled period owns its grant. Reopening must never re-arm the
  // shared value retained by a recognizer from before the stage hid.
  const dragAllowed = useMemo(() => makeMutable(dragEnabled), [dragEnabled]);
  useLayoutEffect(() => {
    dragAllowed.value = dragEnabled;
    return () => {
      dragAllowed.value = false;
    };
  }, [dragAllowed, dragEnabled]);
  const blocking = modal || scrim;
  const ownsFocus = !platformEnv.isNative && blocking && pose !== 'hidden';
  // The wall below is not in the overlay store, where shortcuts look for one.
  useLayoutEffect(
    () =>
      platformEnv.isDesktop && ownsFocus
        ? shortcutBlocker.acquire()
        : undefined,
    [ownsFocus],
  );
  // The capsule's close button rides outside the measured row, so the
  // box simply widens by the button when the grant arrives — no
  // re-measure, and the row's words never rebuild for it.
  const pillWidth = pillSize.width + (dismissible ? CLOSE.size : 0);
  const cardRadius = CARD.radius;

  // The lit seat, as a shared value — see PanelSeat for why.
  const activeSeatKey = seats.find((seat) => seat.active)?.key;
  const litKey = useSharedValue<string | undefined>(activeSeatKey);

  const prevPoseRef = useRef(pose);
  const prevKeyRef = useRef(shownKey);
  const prevTokenRef = useRef(heightArrangeToken);
  const firstRunRef = useRef(true);
  // Layout effect on purpose: the springs are aimed before this commit
  // paints, so the first morph frame ships with the driver's own
  // re-render instead of one frame behind it — and the mount lands its
  // pose targets before the estimates ever paint.
  useLayoutEffect(() => {
    // First, before anything can reveal: the seat flip rides the same
    // turn as every aim below, and as the reveal the hook issues after.
    litKey.value = activeSeatKey;
    const prevPose = prevPoseRef.current;
    prevPoseRef.current = pose;
    const prevKey = prevKeyRef.current;
    prevKeyRef.current = shownKey;
    const prevToken = prevTokenRef.current;
    prevTokenRef.current = heightArrangeToken;
    const first = firstRunRef.current;
    firstRunRef.current = false;
    // The island the shell morphs out of and back into — none on the
    // mount's own landing, under reduced motion, or without an island.
    const growFrom = first || reducedMotion ? undefined : island;
    // The settled signal rides the height animation, not the progress
    // spring: height is the one size axis every transition class moves
    // (a live in-card move never touches progress), so "settled" means
    // the size has actually landed, crossings and flights alike. A
    // re-aim mid-flight reports unfinished and stays silent. Explicit
    // 'worklet' directive: the babel plugin only converts callbacks
    // written inline in the animation call on its own.
    const notifySettled = (finished?: boolean) => {
      'worklet';

      if (finished && onGeometrySettled) {
        runOnJS(onGeometrySettled)();
      }
    };
    if (pose === 'hidden') {
      // A programmatic exit on an island phone shrinks the shell back
      // into the island, the content hiding ahead of the box; the
      // presence gate closes the moment the box lands on the island's
      // own rectangle — where the shell IS the island, so the gate is
      // invisible. Every other exit slides whole past the top edge,
      // opaque all the way — the notification's move — and geometry
      // holds, so the slide never doubles as a shrink. After a
      // dismissing drag the slide is already in flight on the presence
      // axis (the finger's own line): the spring re-aimed here simply
      // carries on, velocity and all, and never turns into a shrink.
      if (growFrom && presence.value === 1) {
        reveal.value = withTiming(0, {
          duration: ISLAND_HIDE_MS,
          easing: easeInFn,
        });
        width.value = withSpring(growFrom.width, MORPH_SPRING);
        height.value = withSpring(
          growFrom.height,
          MORPH_SPRING,
          (finished?: boolean) => {
            'worklet';

            if (finished) {
              presence.value = 0;
            }
          },
        );
        radius.value = withSpring(growFrom.radius, MORPH_SPRING);
        lift.value = withSpring(growFrom.top, MORPH_SPRING);
      } else {
        presence.value =
          first || reducedMotion ? 0 : withSpring(0, MORPH_SPRING);
      }
      onGeometrySettled?.();
      return;
    }
    const card = pose === 'card';
    const targets = {
      width: card ? cardWidth : pillWidth,
      height: card ? cardHeight : pillSize.height,
      // A capsule's radius tracks its own height — always half of it.
      radius: card ? cardRadius : pillSize.height / 2,
      lift: card ? cardTop : pillTop,
      progress: card ? 1 : 0,
    };
    // An entrance appears already at its pose: on an island phone the
    // shell appears AS the island (its own rectangle, presence already
    // up — indistinguishable from the island itself) and grows to the
    // pose from there, the content revealing a beat behind the box;
    // elsewhere geometry snaps while the shell is still invisible and
    // presence carries the arrival, the slide in from the top edge. The
    // very first run is the mount landing on whatever pose it opened at.
    // The snap window outlives the arrival commit (the presence check):
    // while presence is under overshoot/(height+lift+overshoot) — the
    // same travel math as positionStyle — the door has not yet lowered
    // the shell's bottom past the top edge, so a measure landing a
    // frame later (parked content flipped on the entrance itself, see
    // DeviceStage's stage tail) corrects the geometry in place while
    // provably off screen, instead of visibly springing under the
    // reveal. (The island entrance runs presence at 1 from its first
    // frame, so a later measure re-aims springs already in flight — the
    // box is growing anyway.)
    const offscreenAbove =
      EXIT_OVERSHOOT / (targets.height + targets.lift + EXIT_OVERSHOOT);
    const arriving = prevPose === 'hidden' || presence.value < offscreenAbove;
    if (first || reducedMotion || arriving) {
      if (growFrom) {
        width.value = growFrom.width;
        height.value = growFrom.height;
        radius.value = growFrom.radius;
        lift.value = growFrom.top;
        reveal.value = 0;
        progress.value = targets.progress;
        onAim?.({ snap: true, card, landInPlace: true });
        presence.value = 1;
        width.value = withSpring(targets.width, MORPH_SPRING);
        height.value = withSpring(targets.height, MORPH_SPRING, notifySettled);
        radius.value = withSpring(targets.radius, MORPH_SPRING);
        lift.value = withSpring(targets.lift, MORPH_SPRING);
        reveal.value = withDelay(
          ISLAND_REVEAL_DELAY_MS,
          withTiming(1, { duration: ISLAND_REVEAL_MS, easing: easeOutFn }),
        );
        return;
      }
      width.value = targets.width;
      height.value = targets.height;
      radius.value = targets.radius;
      lift.value = targets.lift;
      reveal.value = 1;
      progress.value = targets.progress;
      onAim?.({ snap: true, card, landInPlace: true });
      presence.value = first || reducedMotion ? 1 : withSpring(1, MORPH_SPRING);
      onGeometrySettled?.();
      return;
    }
    // Content flow first (same frame either way), then the box springs.
    // The caller's targets only ever change with the shown value — a
    // crossing re-aims them exactly once, on the empty beat.
    const landInPlace = prevPose !== 'card' || prevKey !== shownKey;
    onAim?.({ snap: false, card, landInPlace });
    // A live in-card move (the token changing between two defined
    // values while the card stays put) runs the height on the
    // arrangement clock; everything else rides the box springs.
    const heightRidesArrange =
      card &&
      prevPose === 'card' &&
      prevToken !== undefined &&
      heightArrangeToken !== undefined &&
      prevToken !== heightArrangeToken;
    presence.value = withSpring(1, MORPH_SPRING);
    width.value = withSpring(targets.width, MORPH_SPRING);
    // A crossing lands content and height target together — in one
    // piece — see `cardContentMeasured` for the one deferral.
    const landed = card && prevPose === 'card' && prevKey !== shownKey;
    if (!landed || cardContentMeasured) {
      height.value = heightRidesArrange
        ? withTiming(
            targets.height,
            { duration: ARRANGE_MS, easing: arrangeEase },
            notifySettled,
          )
        : withSpring(targets.height, MORPH_SPRING, notifySettled);
    }
    radius.value = withSpring(targets.radius, MORPH_SPRING);
    lift.value = withSpring(targets.lift, MORPH_SPRING);
    progress.value = withSpring(targets.progress, MORPH_SPRING);
  }, [
    onGeometrySettled,
    activeSeatKey,
    cardContentMeasured,
    cardHeight,
    cardRadius,
    cardTop,
    cardWidth,
    height,
    heightArrangeToken,
    island,
    lift,
    litKey,
    onAim,
    pillSize,
    pillTop,
    pillWidth,
    pose,
    presence,
    progress,
    radius,
    reducedMotion,
    reveal,
    shownKey,
    width,
  ]);

  // The pose's resting bottom edge, for the toasters (see Toast's
  // topObstruction): they land where the shell hangs, so they clear it
  // instead of covering it. The exit publishes 0 as it starts, and the
  // toasts rise behind the departing shell. A card still waiting on its
  // content measure holds the last edge — its height lands a commit
  // later, and the toasts would re-aim mid-ride.
  let restingBottom = 0;
  if (pose === 'card') {
    restingBottom = cardTop + cardHeight;
  } else if (pose === 'capsule') {
    restingBottom = pillTop + pillSize.height;
  }
  const restingBottomSettled = pose !== 'card' || cardContentMeasured;
  useEffect(() => {
    if (restingBottomSettled) {
      publishToastTopObstruction(restingBottom);
    }
  }, [restingBottom, restingBottomSettled]);
  useEffect(() => () => publishToastTopObstruction(0), []);

  // The dismiss callback rides a ref so the gesture never rebuilds for a
  // fresh closure — the driver's identity is its own business.
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const dismiss = useCallback(() => {
    onDismissRef.current?.();
  }, []);
  const dismissFromDrag = useCallback(() => {
    // The stage may have hidden and reopened while runOnJS was queued.
    if (dragAllowed.value) dismiss();
  }, [dismiss, dragAllowed]);
  // The drag rides presence — see DRAG_*. Armed only for a dismissible
  // card: the capsule has no drag (its close button is its one exit),
  // and an unarmed stage cannot be pulled at all.
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dragEnabled)
        .activeOffsetY([-DRAG_ACTIVATION_PT, DRAG_ACTIVATION_PT])
        .onUpdate((event) => {
          if (!dragAllowed.value) return;
          // The dismissing direction is the anchored edge's own: up, off
          // the top. Normalized here, the rest of the math only knows
          // "toward the exit".
          const drag = -event.translationY;
          // The same door the position worklet opens (see positionStyle).
          const travel = height.value + lift.value + EXIT_OVERSHOOT;
          const pull = drag >= 0 ? drag : -rubberBand(-drag, height.value);
          presence.value = 1 - pull / travel;
        })
        .onEnd((event) => {
          if (!dragAllowed.value) return;
          const drag = -event.translationY;
          const dragVelocity = -event.velocityY;
          const travel = height.value + lift.value + EXIT_OVERSHOOT;
          // Finger velocity, in presence units per second.
          const velocity = -dragVelocity / travel;
          const projected = drag + dragVelocity * DRAG_PROJECTION_S;
          if (projected > height.value * DRAG_DISMISS_FRACTION) {
            presence.value = withSpring(0, { ...MORPH_SPRING, velocity });
            runOnJS(dismissFromDrag)();
            return;
          }
          presence.value = withSpring(1, { ...MORPH_SPRING, velocity });
        })
        .onFinalize((_event, success) => {
          // A drag taken over by another recognizer ends nowhere: rest.
          if (!success && dragAllowed.value) {
            presence.value = withSpring(1, MORPH_SPRING);
          }
        }),
    [dismissFromDrag, dragAllowed, dragEnabled, height, lift, presence],
  );

  // Size and position ride separate styles on purpose: the size worklet
  // returns layout props only (no transform array), so its output passes
  // reanimated's shallow-equal check and re-commits layout ONLY when the
  // morph moves those axes — while presence frames stay pure view
  // transforms, no Yoga pass. The layer top-anchors this single child,
  // so the lift and the translate are the same pixel.
  const geometrySizeStyle = useAnimatedStyle(
    () => ({
      width: width.value,
      height: height.value,
      borderRadius: radius.value,
    }),
    [height, radius, width],
  );
  // The one keyboard term, and a native one (the web feed reads 0): the
  // shell hangs above the app's inputs and never rides the keyboard, but
  // a card carries inputs of its own (the passphrase form, the pairing
  // code), and on a short window the system keyboard would cover the
  // actions under them. A shell whose bottom edge the keyboard covers
  // rises by exactly that overlap — its top may slip under the status bar
  // band, its actions stay reachable — and every other shell is untouched:
  // a capsule, or a card on a tall window, never reaches the keyboard.
  // The layer's own height is the window's, whatever the platform's
  // window metrics call one. The rise is settle-gated (see RISE_HOLD_MS):
  // a growing overlap re-arms the hold on every change and only a still
  // one lifts the shell, while a shrinking overlap lets go at once.
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const layerHeight = useSharedValue(0);
  const handleLayerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      layerHeight.value = event.nativeEvent.layout.height;
    },
    [layerHeight],
  );
  const bottomInset = insets.bottom;
  const rise = useSharedValue(0);
  const riseAim = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const keyboard = Math.abs(keyboardHeight.value);
      return keyboard > 0 && layerHeight.value > 0
        ? Math.max(
            0,
            lift.value +
              height.value +
              CARD.margin -
              usableWindowBottom(
                layerHeight.value,
                bottomInset,
                keyboard,
                IS_NATIVE_ANDROID,
              ),
          )
        : 0;
    },
    (overlap) => {
      if (Math.abs(overlap - riseAim.value) < 0.5) {
        return;
      }
      riseAim.value = overlap;
      if (reducedMotion) {
        rise.value = overlap;
        return;
      }
      rise.value =
        overlap > rise.value
          ? withDelay(RISE_HOLD_MS, withTiming(overlap, { duration: RISE_MS }))
          : withTiming(overlap, { duration: RISE_MS });
    },
    [bottomInset, reducedMotion],
  );
  const positionStyle = useAnimatedStyle(() => {
    // Being-there, the shell's door, spoken off the top edge it hangs
    // from: a slide exit lifts the shell whole past that edge — the
    // notification's move — and a drag pulls presence under 1 (and a
    // breath over it, rubber-banded), so the finger rides this same
    // line. The island morph never moves this axis: it keeps presence
    // at 1 and shrinks the box instead.
    const travel =
      (1 - presence.value) * (height.value + lift.value + EXIT_OVERSHOOT);
    return {
      // The hard gate on the hidden rest (OK-62485): fully departed, the
      // shell paints nothing at all. The slide itself stays opaque to the
      // last frame, so no exit looks different — but the parked shell can
      // no longer be caught on screen when a layout and this transform
      // land in different frames (a rotation re-seats the capsule).
      opacity: presence.value > 0 ? 1 : 0,
      transform: [{ translateY: lift.value - travel - rise.value }],
    };
  }, [height, lift, presence, rise]);
  // The scrim's being-there is the shell's: it fades with the entrance,
  // the exit and the drag alike. Its level rides a clock of its own, so a
  // flip while the shell is up (a wait turning into a failure card,
  // OK-62072) fades the tint in on the swap-in beat instead of popping;
  // at level 0 the tinted wall IS the bare transparent wall, so one style
  // serves both grants.
  const scrimLevel = useSharedValue(scrim ? 1 : 0);
  useEffect(() => {
    const target = scrim ? 1 : 0;
    scrimLevel.value = reducedMotion
      ? target
      : withTiming(target, { duration: SWAP_IN_MS });
  }, [reducedMotion, scrim, scrimLevel]);
  const scrimFadeStyle = useAnimatedStyle(
    () => ({
      opacity:
        interpolate(presence.value, [0, 1], [0, 1], Extrapolation.CLAMP) *
        reveal.value *
        scrimLevel.value,
    }),
    [presence, reveal, scrimLevel],
  );
  // The face clips, so it re-rounds in step with the shell — and the
  // native ring wears the same style to hug the same corner.
  const faceRadiusStyle = useAnimatedStyle(
    () => ({ borderRadius: radius.value }),
    [radius],
  );
  // Every content window also wears the island morph's reveal — 1
  // wherever there is no island, so nothing changes elsewhere.
  const pillFadeStyle = useAnimatedStyle(
    () => ({
      opacity:
        interpolate(
          progress.value,
          [0, PILL_OUT_END],
          [1, 0],
          Extrapolation.CLAMP,
        ) * reveal.value,
    }),
    [progress, reveal],
  );
  // The pose window times the crossing swap: swapFade is the two-phase
  // branch fade, 1 whenever no crossing is in flight. Opacity and scale
  // only — the static centering block lives in the memoized plain style
  // below, out of the per-frame worklet.
  const cardFadeStyle = useAnimatedStyle(
    () => ({
      opacity:
        swapFade.value *
        reveal.value *
        interpolate(
          progress.value,
          [CARD_IN_START, 1],
          [0, 1],
          Extrapolation.CLAMP,
        ),
      transform: [
        {
          scale: interpolate(
            progress.value,
            [CARD_IN_START, 1],
            [CARD_IN_SCALE_FROM, 1],
            Extrapolation.CLAMP,
          ),
        },
      ],
    }),
    [progress, reveal, swapFade],
  );
  // The toolbar belongs to the card pose, not to its content: it rides
  // the pose window alone, so a crossing swapping the seats underneath
  // never blinks the close button.
  const toolbarFadeStyle = useAnimatedStyle(
    () => ({
      opacity:
        interpolate(
          progress.value,
          [CARD_IN_START, 1],
          [0, 1],
          Extrapolation.CLAMP,
        ) * reveal.value,
    }),
    [progress, reveal],
  );

  // The scrim's tint over the blocked app, under its animated level —
  // fully clear without the grant. Paint only: the touch-blocking wall
  // is a static view of its own (see the render).
  const scrimStyle = useMemo(
    () => [
      styles.backdrop,
      {
        backgroundColor: `rgba(0,0,0,${
          themeName === 'dark' ? SCRIM_ALPHA.dark : SCRIM_ALPHA.light
        })`,
      },
      scrimFadeStyle,
    ],
    [scrimFadeStyle, themeName],
  );
  // The shell's edge furniture fades with the island morph's reveal: a
  // shadow halo or a hairline ring around the bare island would give
  // the morph away. Web has no island and no ring; its outline and CSS
  // shadow stay static.
  const shellRevealStyle = useAnimatedStyle(
    () => ({ shadowOpacity: SHELL_SHADOW_OPACITY * reveal.value }),
    [reveal],
  );
  const ringRevealStyle = useAnimatedStyle(
    () => ({ opacity: reveal.value }),
    [reveal],
  );
  const shellStyle = useMemo(
    () =>
      platformEnv.isNative
        ? [styles.shell, geometrySizeStyle, positionStyle, shellRevealStyle]
        : [
            styles.shell,
            geometrySizeStyle,
            positionStyle,
            { outlineColor: shellEdgeColor },
          ],
    [geometrySizeStyle, positionStyle, shellEdgeColor, shellRevealStyle],
  );
  const ringStyle = useMemo(
    () => [
      styles.ring,
      faceRadiusStyle,
      ringRevealStyle,
      { borderColor: shellEdgeColor },
    ],
    [faceRadiusStyle, ringRevealStyle, shellEdgeColor],
  );
  const faceStyle = useMemo(
    () => [styles.face, faceRadiusStyle],
    [faceRadiusStyle],
  );
  const pillStyle = useMemo(
    () => [styles.pillContent, pillFadeStyle],
    [pillFadeStyle],
  );
  const cardCenter = useMemo(
    () => ({ width: cardWidth, marginLeft: -cardWidth / 2 }),
    [cardWidth],
  );
  const cardStyle = useMemo(
    () => [styles.cardContent, cardCenter, cardFadeStyle],
    [cardCenter, cardFadeStyle],
  );
  const toolbarStyle = useMemo(
    () => [styles.toolbar, cardCenter, toolbarFadeStyle],
    [cardCenter, toolbarFadeStyle],
  );

  const face = (
    <Animated.View style={faceStyle}>
      <Theme name="dark">
        {stageLayer}
        {/* Always mounted: this wrapper carries the pose window
            and the crossing swapFade — the branch fade — over the
            parked seats inside. A crossing only flips which seat
            is lit, on the empty beat, and builds nothing. No
            mount fades anywhere here — the wrapper owns every
            fade, and seats never leave. */}
        <Animated.View
          style={cardStyle}
          {...(platformEnv.isNative ? null : { inert: pose !== 'card' })}
        >
          {seats.map((seat) => (
            <PanelSeat
              key={seat.key}
              seatKey={seat.key}
              litKey={litKey}
              active={seat.active}
            >
              {seat.node}
            </PanelSeat>
          ))}
        </Animated.View>
        {/* The card's toolbar band: the close button with the
            grant. Over the seats, so the button stays tappable
            above whatever column is lit. */}
        <Animated.View
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          style={toolbarStyle}
          {...(platformEnv.isNative ? null : { inert: pose !== 'card' })}
          pointerEvents={pose === 'card' ? 'box-none' : 'none'}
        >
          {cornerBadge ? (
            <Animated.View
              style={styles.cardBadge}
              entering={FadeIn.duration(CAPSULE_SWAP_IN_MS)}
            >
              {cornerBadge}
            </Animated.View>
          ) : null}
          {dismissible ? (
            <Animated.View
              style={styles.cardClose}
              entering={FadeIn.duration(CAPSULE_SWAP_IN_MS)}
            >
              <CloseButton
                testID="morph-overlay-close"
                label={dismissLabel}
                onPress={dismiss}
              />
            </Animated.View>
          ) : null}
        </Animated.View>
        <Animated.View
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          style={pillStyle}
          {...(platformEnv.isNative ? null : { inert: pose !== 'capsule' })}
          pointerEvents={pose === 'capsule' ? 'box-none' : 'none'}
        >
          {/* Keyed by its words: a key change swaps the row in
              place with a fade — the capsule itself never moves.
              The padded wrapper measures the row for the
              capsule's own rest size. */}
          <Animated.View
            key={capsuleKey}
            entering={FadeIn.duration(CAPSULE_SWAP_IN_MS).delay(
              CAPSULE_SWAP_IN_DELAY_MS,
            )}
            exiting={FadeOut.duration(CAPSULE_SWAP_OUT_MS)}
          >
            <View style={styles.pillRow} onLayout={onPillLayout}>
              {capsule}
            </View>
          </Animated.View>
          {dismissible ? (
            <Animated.View
              style={styles.pillClose}
              entering={FadeIn.duration(CAPSULE_SWAP_IN_MS)}
            >
              <CloseButton
                testID="morph-overlay-capsule-close"
                label={dismissLabel}
                onPress={dismiss}
              />
            </Animated.View>
          ) : null}
        </Animated.View>
      </Theme>
    </Animated.View>
  );
  const ring = platformEnv.isNative ? (
    <Animated.View pointerEvents="none" style={ringStyle} />
  ) : null;

  return (
    // The app's hardware-overlay window — the same full-window level the
    // hardware dialogs this stage replaces render into (see kit's
    // FullWindowOverlayContainer; the storybook shells mount the
    // container canvas-wide). It must sit above iOS presentations: the
    // flows that raise the stage start on modal pages (send, receive,
    // onboarding), and at any lower level those covered it. The cost is
    // the mirror case — a presentation opened UNDER a live stage (a
    // Support button's in-app browser) cannot rise above it — so a
    // driver navigating away must drop the stage first, the discipline
    // the dialogs themselves follow.
    <ImperativeOverlayMountBody target="hardware-stage">
      {/* collapsable={false}: RN 0.86 Fabric flattens this layout-only
          box-none layer out of the native hierarchy, and the flattened
          path loses hit-testing for the whole subtree — the stage draws
          but nothing inside takes a touch. Keep the native view. */}
      <OverlayLayer
        ownsFocus={ownsFocus}
        focusKey={`${pose}:${activeSeatKey ?? ''}`}
        {...(platformEnv.isNative
          ? null
          : {
              tabIndex: -1,
              outlineStyle: 'none',
              inert: pose === 'hidden',
            })}
        style={styles.layer}
        pointerEvents="box-none"
        collapsable={false}
        onLayout={handleLayerLayout}
      >
        {/* The wall blocks the app whenever the shell is there, and is
            deliberately NOT a dismissal surface: a stray tap outside
            must never cancel a device operation mid-flight — the close
            button and the drag are the intentional exits. It unmounts at
            the hidden pose instead of flipping pointerEvents — the
            reanimated web view keeps overwriting that style, which left
            an invisible full-window wall standing after the exit and
            swallowing every touch. */}
        {/* A plain static View, split from the scrim's tint (OK-63431):
            RN's iOS hit test skips any view whose alpha is under 0.01,
            so a wall carrying the scrim's animated opacity took no
            touches in every undimmed state — the waits and the asks —
            and taps fell through to the page behind. Android's touch
            targeting and the web ignore alpha, which is why only iOS
            leaked. collapsable={false}: Fabric flattens an unpainted
            auto-pointer-events view out of the native tree, and a
            flattened wall takes nothing either. */}
        {blocking && pose !== 'hidden' ? (
          <>
            <View
              style={styles.backdrop}
              pointerEvents="auto"
              collapsable={false}
              testID="morph-overlay-wall"
            />
            {/* The tint over the blocked app — paint only, the wall
                under it does the blocking. */}
            <Animated.View style={scrimStyle} pointerEvents="none" />
          </>
        ) : null}
        {platformEnv.isNativeAndroid ? (
          <Animated.View style={shellStyle}>
            {/* Keep the Android gesture root inside the shell's hit area. */}
            <GestureHandlerRootView style={StyleSheet.absoluteFill}>
              <GestureDetector gesture={pan}>{face}</GestureDetector>
            </GestureHandlerRootView>
            {ring}
          </Animated.View>
        ) : (
          <GestureDetector gesture={pan}>
            <Animated.View style={shellStyle}>
              {face}
              {ring}
            </Animated.View>
          </GestureDetector>
        )}
      </OverlayLayer>
    </ImperativeOverlayMountBody>
  );
}
