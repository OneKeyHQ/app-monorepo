// Paging rules of ControlledPager; the first three run as worklets.

// Release faster than this (px/s) counts as a flick in its direction.
const FLICK_VELOCITY = 500;
// A slow drag past this share of the page width commits to the next page.
const DRAG_COMMIT_RATIO = 0.2;
// Dragging past the first or last page moves at this fraction of the finger.
const EDGE_RESISTANCE = 0.33;
// Horizontal touchpad travel (px) that turns one page.
const WHEEL_STEP_DISTANCE = 40;
// A touchpad swipe, momentum included, ends after this quiet time.
export const CONTROLLED_PAGER_WHEEL_IDLE_MS = 200;

export function clampPageIndex(index: number, count: number): number {
  'worklet';

  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

/** Track position (in pages) while dragging, damped past either end. */
export function getDragProgress(
  startProgress: number,
  translationX: number,
  pageWidth: number,
  count: number,
): number {
  'worklet';

  const next = startProgress - translationX / pageWidth;
  const edge = Math.max(0, Math.min(count - 1, next));
  return edge + (next - edge) * EDGE_RESISTANCE;
}

/**
 * Page a released drag settles on: at most one page from `basePage`, the
 * page the track was heading to when the drag started. A flick wins over
 * distance; a cancelled drag stays.
 */
export function resolveSwipeTarget({
  basePage,
  translationX,
  velocityX,
  pageWidth,
  count,
  completed,
}: {
  basePage: number;
  translationX: number;
  velocityX: number;
  pageWidth: number;
  count: number;
  completed: boolean;
}): number {
  'worklet';

  let step = 0;
  if (Math.abs(velocityX) >= FLICK_VELOCITY) {
    step = -Math.sign(velocityX);
  } else if (Math.abs(translationX) >= DRAG_COMMIT_RATIO * pageWidth) {
    step = -Math.sign(translationX);
  }
  return clampPageIndex(basePage + (completed ? step : 0), count);
}

export interface IControlledPagerWheelState {
  distance: number;
  // Direction this swipe already turned a page in (0: none yet).
  lockedDirection: number;
  lastEventAt: number;
}

/**
 * One page per horizontal touchpad swipe; its momentum is absorbed. Returns
 * the step, or null for wheels that are not paging (vertical, pinch).
 */
export function resolveWheelStep(
  state: IControlledPagerWheelState,
  {
    deltaX,
    deltaY,
    ctrlKey,
    now,
  }: Record<'deltaX' | 'deltaY' | 'now', number> & {
    ctrlKey: boolean;
  },
): number | null {
  if (ctrlKey || Math.abs(deltaX) <= Math.abs(deltaY)) {
    return null;
  }
  if (now - state.lastEventAt > CONTROLLED_PAGER_WHEEL_IDLE_MS) {
    state.lockedDirection = 0;
    state.distance = 0;
  }
  state.lastEventAt = now;
  const direction = Math.sign(deltaX);
  if (direction === state.lockedDirection) {
    state.distance = 0;
    return 0;
  }
  // A change of direction starts over.
  state.distance =
    Math.sign(state.distance) === -direction ? deltaX : state.distance + deltaX;
  if (Math.abs(state.distance) < WHEEL_STEP_DISTANCE) {
    return 0;
  }
  state.distance = 0;
  state.lockedDirection = direction;
  return direction;
}
