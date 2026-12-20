import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { Animated } from 'react-native';

import { Stack, useIsDialogOpen } from '@onekeyhq/components';
import { SpotlightScrollStateContext } from '@onekeyhq/kit/src/components/Spotlight/SpotlightScrollStateContext';

import type { GestureResponderEvent } from 'react-native';

// How long the banner shows each banner before moving on to the next: the
// desktop strip and the phone stack alike.
export const STRIP_AUTO_ADVANCE_MS = 6000;

// The phone stack's dwell, which shows no bar: waits `durationMs`, holds while
// paused and carries on with what was left. A new `runKey` (the next banner)
// starts over; a run that ends without one starts another.
export function useAutoAdvanceTimer({
  enabled,
  paused,
  durationMs = STRIP_AUTO_ADVANCE_MS,
  runKey,
  onDone,
}: {
  enabled: boolean;
  paused: boolean;
  durationMs?: number;
  runKey: string;
  onDone: () => void;
}) {
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const left = useRef({ runKey, ms: durationMs });
  const [round, setRound] = useState(0);
  useEffect(() => {
    // Before the pause: a banner that goes and comes back under it starts over.
    if (left.current.runKey !== runKey)
      left.current = { runKey, ms: durationMs };
    if (!enabled || paused) return undefined;
    const startedAt = Date.now();
    let fired = false;
    const timer = setTimeout(() => {
      fired = true;
      left.current = { runKey, ms: durationMs };
      setRound((n) => n + 1);
      onDoneRef.current();
    }, left.current.ms);
    return () => {
      clearTimeout(timer);
      if (!fired && left.current.runKey === runKey) {
        left.current.ms = Math.max(
          0,
          left.current.ms - (Date.now() - startedAt),
        );
      }
    };
  }, [durationMs, enabled, paused, round, runKey]);
}

const isAway = () =>
  globalThis.document?.visibilityState === 'hidden' ||
  globalThis.document?.hasFocus?.() === false;

// The places of the phone stack that are drawn: the three that show and one
// waiting behind them.
export const STACK_DRAWN_PLACES = 4;

// Takes a card's value where it goes. A card that is not drawn there is put in
// place at once: on phones React Native stops a value's animations right after
// its view goes, which left such a card, and by default the whole group moving
// with it, stuck a frame or two in (the deck faded away card by card with more
// banners than places).
export function stackCardMoves({
  value,
  toValue,
  drawn,
  timing,
}: {
  value: Animated.Value;
  toValue: number;
  drawn: boolean;
  timing: Omit<Animated.TimingAnimationConfig, 'toValue'>;
}): Animated.CompositeAnimation[] {
  if (drawn) return [Animated.timing(value, { ...timing, toValue })];
  value.setValue(toValue);
  return [];
}

// Runs the cards' moves together. One cut short does not stop the others.
export function runStackMoves(
  moves: Animated.CompositeAnimation[],
  onEnd: () => void,
) {
  Animated.parallel(moves, { stopTogether: false }).start(onEnd);
}

// Phones: tells when the first finger comes down here and when the last one is
// gone. One lifting leaves the others' hold, and a finger resting elsewhere
// doesn't count.
export function useTouchHold(
  onChange: (
    held: boolean,
    touch: GestureResponderEvent['nativeEvent'],
  ) => void,
) {
  const held = useRef<number[]>([]);
  // For touches starting, ending and taken away alike: `touches` are those
  // still down, so of the changed ones only those that just came are there.
  const onTouch = useCallback(
    ({ nativeEvent }: GestureResponderEvent) => {
      const down = new Set(
        nativeEvent.touches.map(({ identifier }) => identifier),
      );
      const changed = nativeEvent.changedTouches.map(
        ({ identifier }) => identifier,
      );
      const came = changed.filter((id) => down.has(id));
      const others = held.current.filter(
        (id) => down.has(id) && !changed.includes(id),
      );
      held.current = [...others, ...came];
      if (!others.length) onChange(came.length > 0, nativeEvent);
    },
    [onChange],
  );
  return { onTouchStart: onTouch, onTouchEnd: onTouch, onTouchCancel: onTouch };
}

// Whether the strip should hold its banner for now: while the pointer or the
// keyboard focus is on it or it is pressed, while the page is hidden or the
// window is in the background, under a dialog, and while less than half of it
// is in view. Phones have no such view of the page: there the home pager says
// when its header, which the banners sit in, rests at the top, and scrolled
// away from it they hold.

// Keyboard focus only: a click leaves focus on the button it pressed (Close,
// an indicator bar), which must not keep the strip still afterwards.
const isKeyboardFocus = (target: EventTarget | null) => {
  try {
    return (target as Element | null)?.matches?.(':focus-visible') ?? false;
  } catch {
    // Without :focus-visible, any focus counts.
    return true;
  }
};

// A mouse moving with no button down was let go where the page could not see
// it: outside a window that lost focus, or in a context menu.
export const isReleaseMissed = (event: PointerEvent) =>
  event.pointerType === 'mouse' && !event.buttons;

export function useStripAutoAdvancePause() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const [away, setAway] = useState(isAway);
  const underDialog = useIsDialogOpen();
  // Nothing said yet, or no pager (web), holds nothing.
  const scrolledAway =
    useContext(SpotlightScrollStateContext)?.headerSettledAtTop === false;

  useEffect(() => {
    if (!node) return;
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') setHovered(true);
    };
    const onLeave = () => setHovered(false);
    const onFocusIn = (event: FocusEvent) =>
      setFocused(isKeyboardFocus(event.target));
    const onFocusOut = (event: FocusEvent) => {
      if (!node.contains(event.relatedTarget as Node | null)) {
        setFocused(false);
      }
    };
    // A release opens the banner it lands on, so it must still be the one the
    // press began on. Caught on the way down, as a drag inside keeps pointer
    // events to itself; a release anywhere counts, and the last one ends it.
    const held = new Set<number>();
    const onDown = (event: PointerEvent) => {
      // The only one down: the release of an earlier one went missing.
      if (event.isPrimary) held.clear();
      held.add(event.pointerId);
      setPressed(true);
    };
    const onUp = (event: PointerEvent) => {
      held.delete(event.pointerId);
      setPressed(held.size > 0);
    };
    const onMove = (event: PointerEvent) => {
      if (held.has(event.pointerId) && isReleaseMissed(event)) onUp(event);
    };
    const onBlur = () => {
      held.clear();
      setPressed(false);
    };
    const page = node.ownerDocument;
    node.addEventListener('pointerdown', onDown, true);
    page.addEventListener('pointermove', onMove, true);
    page.addEventListener('pointerup', onUp, true);
    page.addEventListener('pointercancel', onUp, true);
    page.defaultView?.addEventListener('blur', onBlur);
    node.addEventListener('pointerenter', onEnter);
    node.addEventListener('pointerleave', onLeave);
    node.addEventListener('focusin', onFocusIn);
    node.addEventListener('focusout', onFocusOut);
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            ([entry]) => setOffscreen(!!entry && entry.intersectionRatio < 0.5),
            { threshold: [0, 0.5, 1] },
          );
    observer?.observe(node);
    return () => {
      node.removeEventListener('pointerdown', onDown, true);
      page.removeEventListener('pointermove', onMove, true);
      page.removeEventListener('pointerup', onUp, true);
      page.removeEventListener('pointercancel', onUp, true);
      page.defaultView?.removeEventListener('blur', onBlur);
      node.removeEventListener('pointerenter', onEnter);
      node.removeEventListener('pointerleave', onLeave);
      node.removeEventListener('focusin', onFocusIn);
      node.removeEventListener('focusout', onFocusOut);
      observer?.disconnect();
      setHovered(false);
      setFocused(false);
      setPressed(false);
      setOffscreen(false);
    };
  }, [node]);

  useEffect(() => {
    const update = () => setAway(isAway());
    globalThis.document?.addEventListener('visibilitychange', update);
    globalThis.addEventListener?.('blur', update);
    globalThis.addEventListener?.('focus', update);
    return () => {
      globalThis.document?.removeEventListener('visibilitychange', update);
      globalThis.removeEventListener?.('blur', update);
      globalThis.removeEventListener?.('focus', update);
    };
  }, []);

  const ref = useCallback((value: unknown) => {
    setNode(value as HTMLElement | null);
  }, []);
  return {
    ref,
    paused:
      hovered ||
      focused ||
      pressed ||
      offscreen ||
      away ||
      underDialog ||
      scrolledAway,
  };
}

// The active indicator bar fills over the dwell. The fill is the timer, so
// what the bar shows and when the strip moves on never drift apart: pausing
// holds both, and resuming carries on from what was left. Remount it (a new
// key) to start a dwell over.
export function StripDwellFill({
  durationMs = STRIP_AUTO_ADVANCE_MS,
  paused,
  onDone,
}: {
  durationMs?: number;
  paused: boolean;
  onDone: () => void;
}) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const animationRef = useRef<Animation | undefined>(undefined);
  const pausedRef = useRef(paused);
  const onDoneRef = useRef(onDone);
  // A dwell that runs out in the frame the pause lands in moves on once the
  // pause ends, rather than under the pointer.
  const dueRef = useRef(false);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useLayoutEffect(() => {
    if (!node || typeof node.animate !== 'function') return;
    const animation = node.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration: durationMs, easing: 'linear', fill: 'forwards' },
    );
    if (pausedRef.current) animation.pause();
    animation.onfinish = () => {
      if (pausedRef.current) dueRef.current = true;
      else onDoneRef.current();
    };
    animationRef.current = animation;
    return () => {
      animation.onfinish = null;
      animation.cancel();
      animationRef.current = undefined;
    };
  }, [durationMs, node]);

  useEffect(() => {
    pausedRef.current = paused;
    const animation = animationRef.current;
    if (paused) {
      animation?.pause();
    } else if (dueRef.current) {
      dueRef.current = false;
      onDoneRef.current();
    } else {
      animation?.play();
    }
  }, [paused]);

  const ref = useCallback((value: unknown) => {
    setNode(value as HTMLElement | null);
  }, []);
  return (
    <Stack
      ref={ref}
      testID="home-wallet-banner-strip-dwell"
      position="absolute"
      top={0}
      right={0}
      bottom={0}
      left={0}
      bg="$textSubdued"
      transformOrigin="left center"
      scaleX={0}
    />
  );
}
