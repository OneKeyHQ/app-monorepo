import { useCallback, useRef } from 'react';

import {
  Easing,
  runOnJS,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';

import type { FrameInfo, SharedValue } from 'react-native-reanimated';

const DURATION_MS = 400;
// Starts slowly: the first frames are when the columns are laid out anew.
const EASING = Easing.bezierFn(0.4, 0, 0.2, 1);
// Laying out a column and redrawing its chart can hold up a few frames. The
// columns then wait and go on from where they were: a clock-driven animation
// would skip that stretch and appear to snap open.
const MAX_FRAME_MS = 20;
// While React commits a page, its views move only once that page is on screen,
// and then to wherever the value has got to. The value waits for them, though
// not for views that never report.
const MAX_HOLD_MS = 1000;
const ON_SCREEN_TOLERANCE = 0.01;

export type IMotionTarget = 0 | 1;
type IMotion = {
  id: number;
  to: IMotionTarget;
  from?: number;
  elapsed: number;
  held: number;
};

// Moves a value between 0 and 1 to slide a column in or out. `settling` reports
// the value passing `at` on its way down to 0. The reports come from the UI
// thread, and are dropped once the value was sent somewhere else.
// `getOnScreen` is a worklet that tells the value the views are drawn at.
export function useSteppedMotion({
  initial = 0,
  value: sharedValue,
  getOnScreen,
  settling,
  onEnd,
}: {
  initial?: IMotionTarget;
  // Moves this value, which others may set as well, instead of one of its own.
  value?: SharedValue<number>;
  getOnScreen?: () => number | undefined;
  settling?: { at: number; onSettling: () => void };
  onEnd?: (at: IMotionTarget) => void;
}): {
  value: SharedValue<number>;
  moveTo: (to: IMotionTarget, isAnimated: boolean) => void;
  getTarget: () => IMotionTarget;
} {
  const ownValue = useSharedValue<number>(initial);
  const value = sharedValue ?? ownValue;
  const motion = useSharedValue<IMotion | undefined>(undefined);
  const motionIdRef = useRef(0);
  const targetRef = useRef<IMotionTarget>(initial);
  const isMovingRef = useRef(false);
  const setFrameActiveRef = useRef<(isActive: boolean) => void>(undefined);
  const onSettlingRef = useRef(settling?.onSettling);
  onSettlingRef.current = settling?.onSettling;
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const handleSettling = useCallback((id: number) => {
    if (id === motionIdRef.current) onSettlingRef.current?.();
  }, []);
  const handleEnd = useCallback((id: number) => {
    if (id !== motionIdRef.current) return;
    isMovingRef.current = false;
    setFrameActiveRef.current?.(false);
    onEndRef.current?.(targetRef.current);
  }, []);

  const settlingAt = settling?.at ?? 0;
  const handleFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';

      const current = motion.value;
      if (!current) return;
      const frameMs = Math.min(timeSincePreviousFrame ?? 0, MAX_FRAME_MS);
      const onScreen = getOnScreen?.();
      if (
        onScreen !== undefined &&
        Math.abs(onScreen - value.value) > ON_SCREEN_TOLERANCE &&
        current.held < MAX_HOLD_MS
      ) {
        motion.value = { ...current, held: current.held + frameMs };
        return;
      }
      const { id, to, from = value.value, held } = current;
      const elapsed = current.elapsed + frameMs;
      const isDone = elapsed >= DURATION_MS;
      const previous = value.value;
      const next = isDone
        ? to
        : from + (to - from) * EASING(elapsed / DURATION_MS);
      value.value = next;
      motion.value = isDone ? undefined : { id, to, from, elapsed, held };
      if (to === 0 && previous >= settlingAt && next < settlingAt) {
        runOnJS(handleSettling)(id);
      }
      if (isDone) runOnJS(handleEnd)(id);
    },
    [getOnScreen, handleEnd, handleSettling, motion, settlingAt, value],
  );
  const { setActive } = useFrameCallback(handleFrame, false);
  setFrameActiveRef.current = setActive;

  const moveTo = useCallback(
    (to: IMotionTarget, isAnimated: boolean) => {
      // On its way there it can still be told to be there at once.
      const isCutShort = isMovingRef.current && !isAnimated;
      if (targetRef.current === to && !isCutShort) return;
      targetRef.current = to;
      isMovingRef.current = isAnimated;
      motionIdRef.current += 1;
      if (isAnimated) {
        motion.value = { id: motionIdRef.current, to, elapsed: 0, held: 0 };
      } else {
        motion.value = undefined;
        value.value = to;
      }
      setActive(isAnimated);
    },
    [motion, setActive, value],
  );
  const getTarget = useCallback(() => targetRef.current, []);

  return { value, moveTo, getTarget };
}
