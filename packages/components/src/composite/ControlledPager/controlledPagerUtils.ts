// Pure paging rules of ControlledPager. They run as worklets inside the pan
// gesture and on the JS thread, and are unit tested on their own.

// Release faster than this (px/s) counts as a flick in its direction.
export const CONTROLLED_PAGER_FLICK_VELOCITY = 500;
// A slow drag past this share of the page width commits to the next page.
export const CONTROLLED_PAGER_DRAG_COMMIT_RATIO = 0.2;
// Dragging past the first or last page moves at this fraction of the finger.
export const CONTROLLED_PAGER_EDGE_RESISTANCE = 0.33;
// Horizontal wheel / touchpad travel (px) that turns one page.
export const CONTROLLED_PAGER_WHEEL_STEP_DISTANCE = 40;
// A wheel gesture (including touchpad momentum) ends after this quiet time.
export const CONTROLLED_PAGER_WHEEL_IDLE_MS = 200;

export function clampPageIndex(index: number, count: number): number {
  'worklet';

  if (count <= 0 || !Number.isFinite(index)) {
    return 0;
  }
  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

/**
 * Position (in pages) while the finger drags, with resistance past either end.
 */
export function getDragProgress({
  startProgress,
  translationX,
  pageWidth,
  count,
}: {
  startProgress: number;
  translationX: number;
  pageWidth: number;
  count: number;
}): number {
  'worklet';

  if (pageWidth <= 0 || count <= 0) {
    return startProgress;
  }
  const maxIndex = count - 1;
  const next = startProgress - translationX / pageWidth;
  if (next < 0) {
    return next * CONTROLLED_PAGER_EDGE_RESISTANCE;
  }
  if (next > maxIndex) {
    return maxIndex + (next - maxIndex) * CONTROLLED_PAGER_EDGE_RESISTANCE;
  }
  return next;
}

/**
 * Inverse of the edge resistance in `getDragProgress`: the undamped start
 * position for a drag that grabs the track while it bounces back from an edge.
 */
export function getUndampedProgress(progress: number, count: number): number {
  'worklet';

  const maxIndex = Math.max(count - 1, 0);
  if (progress < 0) {
    return progress / CONTROLLED_PAGER_EDGE_RESISTANCE;
  }
  if (progress > maxIndex) {
    return maxIndex + (progress - maxIndex) / CONTROLLED_PAGER_EDGE_RESISTANCE;
  }
  return progress;
}

/**
 * Page a released drag settles on.
 *
 * `basePage` is the page the pager was heading to when the drag started (the
 * page on screen, or the destination of a page change still animating). One
 * gesture moves at most one page from it, so a drag that interrupts an
 * animation continues from its destination and quick swipes are never lost.
 * A flick wins over distance; a cancelled or undecided drag stays on
 * `basePage`.
 */
export function resolveSwipeTarget({
  basePage,
  translationX,
  velocityX,
  pageWidth,
  count,
  completed = true,
}: {
  basePage: number;
  translationX: number;
  velocityX: number;
  pageWidth: number;
  count: number;
  completed?: boolean;
}): number {
  'worklet';

  const base = clampPageIndex(basePage, count);
  if (!completed || count <= 1) {
    return base;
  }
  const commitDistance = CONTROLLED_PAGER_DRAG_COMMIT_RATIO * pageWidth;
  let step = 0;
  if (velocityX <= -CONTROLLED_PAGER_FLICK_VELOCITY) {
    step = 1;
  } else if (velocityX >= CONTROLLED_PAGER_FLICK_VELOCITY) {
    step = -1;
  } else if (translationX <= -commitDistance) {
    step = 1;
  } else if (translationX >= commitDistance) {
    step = -1;
  }
  return clampPageIndex(base + step, count);
}

/** Pages between the track's position and its destination (kept mounted). */
export function getTrackRange(
  progress: number,
  target: number,
): [number, number] {
  'worklet';

  return [
    Math.min(Math.floor(progress), target),
    Math.max(Math.ceil(progress), target),
  ];
}

export interface IControlledPagerWheelState {
  distance: number;
  // Direction of the page this swipe turned (0: none yet).
  lockedDirection: number;
  lastEventAt: number;
}

/**
 * One page per horizontal wheel / touchpad swipe. Momentum in the turned
 * direction is absorbed until the wheel has been quiet for
 * CONTROLLED_PAGER_WHEEL_IDLE_MS; vertical and pinch (ctrl) wheels are not
 * paging (`handled: false`).
 */
export function resolveWheelStep(
  state: IControlledPagerWheelState,
  event: { deltaX: number; deltaY: number; ctrlKey?: boolean; now: number },
): { step: number; handled: boolean } {
  const { deltaX, deltaY, ctrlKey, now } = event;
  if (ctrlKey || Math.abs(deltaX) <= Math.abs(deltaY)) {
    return { step: 0, handled: false };
  }
  if (now - state.lastEventAt > CONTROLLED_PAGER_WHEEL_IDLE_MS) {
    state.lockedDirection = 0;
    state.distance = 0;
  }
  state.lastEventAt = now;
  const direction = Math.sign(deltaX);
  if (direction === state.lockedDirection) {
    state.distance = 0;
    return { step: 0, handled: true };
  }
  // A change of direction starts over.
  state.distance =
    Math.sign(state.distance) === -direction ? deltaX : state.distance + deltaX;
  if (Math.abs(state.distance) < CONTROLLED_PAGER_WHEEL_STEP_DISTANCE) {
    return { step: 0, handled: true };
  }
  state.distance = 0;
  state.lockedDirection = direction;
  return { step: direction, handled: true };
}

/**
 * Whether a page should be mounted: within `windowSize` of the selected page,
 * or within the range the track covers while it moves (`getTrackRange`).
 */
export function isPageMounted({
  pageIndex,
  index,
  windowSize,
  visibleRange,
}: {
  pageIndex: number;
  index: number;
  windowSize: number;
  visibleRange: readonly [number, number];
}): boolean {
  if (Math.abs(pageIndex - index) <= windowSize) {
    return true;
  }
  return pageIndex >= visibleRange[0] && pageIndex <= visibleRange[1];
}
