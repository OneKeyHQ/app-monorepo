import {
  CONTROLLED_PAGER_WHEEL_IDLE_MS,
  getDragProgress,
  resolveSwipeTarget,
  resolveWheelStep,
} from './controlledPagerUtils';

const WIDTH = 400;
const COUNT = 12;

function swipe(basePage: number, translationX: number, velocityX = 0) {
  return resolveSwipeTarget({
    basePage,
    translationX,
    velocityX,
    pageWidth: WIDTH,
    count: COUNT,
    completed: true,
  });
}

describe('resolveSwipeTarget', () => {
  it('moves at most one page, a flick beating distance', () => {
    expect(swipe(5, -WIDTH * 3, -5000)).toBe(6);
    expect(swipe(5, WIDTH * 0.6)).toBe(4);
    expect(swipe(5, -WIDTH * 0.1, 800)).toBe(4);
    expect(swipe(5, -WIDTH * 0.1)).toBe(5);
  });

  it('stays at either end and on a cancelled drag', () => {
    expect(swipe(0, WIDTH, 900)).toBe(0);
    expect(swipe(COUNT - 1, -WIDTH, -900)).toBe(COUNT - 1);
    expect(
      resolveSwipeTarget({
        basePage: 5,
        translationX: -WIDTH,
        velocityX: -900,
        pageWidth: WIDTH,
        count: COUNT,
        completed: false,
      }),
    ).toBe(5);
  });
});

describe('getDragProgress', () => {
  const from = (progress: number, page = Math.round(progress)) => ({
    progress,
    page,
  });

  it('follows the finger and resists past either end', () => {
    expect(getDragProgress(from(5), -WIDTH / 2, WIDTH, COUNT)).toBe(5.5);
    expect(getDragProgress(from(0), WIDTH, WIDTH, COUNT)).toBeCloseTo(-0.33);
    expect(getDragProgress(from(11), -WIDTH, WIDTH, COUNT)).toBeCloseTo(11.33);
  });

  it('stops at the neighbors of the page it heads to', () => {
    expect(getDragProgress(from(5), -3 * WIDTH, WIDTH, COUNT)).toBe(6);
    expect(getDragProgress(from(5.5, 6), 3 * WIDTH, WIDTH, COUNT)).toBe(5);
  });

  it('picks up a long jump where it was grabbed', () => {
    // The track was at page 4 on its way from 0 to 8.
    expect(getDragProgress(from(4, 8), -WIDTH / 4, WIDTH, COUNT)).toBe(4.25);
    expect(getDragProgress(from(4, 8), WIDTH / 4, WIDTH, COUNT)).toBe(4);
  });

  it('continues a rebound from the displayed offset', () => {
    // Released at -0.2 past page 0; grabbed again, 12 px further right.
    expect(getDragProgress(from(-0.2, 0), 12, WIDTH, COUNT)).toBeCloseTo(
      -0.2 - (12 / WIDTH) * 0.33,
    );
  });
});

describe('resolveWheelStep', () => {
  const steps = (events: [deltaX: number, now: number][]) => {
    const state = { distance: 0, lockedDirection: 0, lastEventAt: 0 };
    return events.map(([deltaX, now]) =>
      resolveWheelStep(state, { deltaX, deltaY: 0, ctrlKey: false, now }),
    );
  };
  const later = 1000 + CONTROLLED_PAGER_WHEEL_IDLE_MS + 50;

  it('turns one page per swipe and absorbs its momentum', () => {
    expect(
      steps([
        [20, 1000],
        [25, 1016],
        [90, 1032],
        [-1, 1040], // stray reverse event in the momentum
        [40, 1048],
        [45, later],
      ]),
    ).toEqual([0, 1, 0, 0, 0, 1]);
  });

  it('takes a swipe back during momentum as a new swipe', () => {
    expect(
      steps([
        [50, 1000],
        [30, 1016],
        [-50, 1032],
      ]),
    ).toEqual([1, 0, -1]);
  });

  it('leaves vertical and pinch wheels to the browser', () => {
    const state = { distance: 0, lockedDirection: 0, lastEventAt: 0 };
    const wheel = (deltaX: number, deltaY: number, ctrlKey = false) =>
      resolveWheelStep(state, { deltaX, deltaY, ctrlKey, now: 1 });
    expect(wheel(5, 30)).toBeNull();
    expect(wheel(90, 0, true)).toBeNull();
  });
});
