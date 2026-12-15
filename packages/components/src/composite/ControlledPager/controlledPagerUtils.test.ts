import {
  CONTROLLED_PAGER_FLICK_VELOCITY,
  clampPageIndex,
  getDragProgress,
  getUndampedProgress,
  isPageMounted,
  resolveSwipeTarget,
} from './controlledPagerUtils';

const WIDTH = 400;
const COUNT = 12;

function swipe(
  basePage: number,
  translationX: number,
  velocityX = 0,
  completed = true,
) {
  return resolveSwipeTarget({
    basePage,
    translationX,
    velocityX,
    pageWidth: WIDTH,
    count: COUNT,
    completed,
  });
}

describe('clampPageIndex', () => {
  it('keeps the index inside the pages', () => {
    expect(clampPageIndex(-1, COUNT)).toBe(0);
    expect(clampPageIndex(12, COUNT)).toBe(11);
    expect(clampPageIndex(5, COUNT)).toBe(5);
    expect(clampPageIndex(Number.NaN, COUNT)).toBe(0);
    expect(clampPageIndex(3, 0)).toBe(0);
  });
});

describe('getDragProgress', () => {
  it('follows the finger one page per page width', () => {
    expect(
      getDragProgress({
        startProgress: 3,
        translationX: -WIDTH / 2,
        pageWidth: WIDTH,
        count: COUNT,
      }),
    ).toBeCloseTo(3.5);
  });

  it('resists past the first and last page', () => {
    expect(
      getDragProgress({
        startProgress: 0,
        translationX: WIDTH,
        pageWidth: WIDTH,
        count: COUNT,
      }),
    ).toBeCloseTo(-0.33);
    expect(
      getDragProgress({
        startProgress: 11,
        translationX: -WIDTH,
        pageWidth: WIDTH,
        count: COUNT,
      }),
    ).toBeCloseTo(11.33);
  });

  it('does not move before the width is known', () => {
    expect(
      getDragProgress({
        startProgress: 2,
        translationX: -100,
        pageWidth: 0,
        count: COUNT,
      }),
    ).toBe(2);
  });
});

describe('getUndampedProgress', () => {
  it('lets a drag that grabs an edge bounce continue where the finger is', () => {
    const damped = getDragProgress({
      startProgress: 0,
      translationX: WIDTH * 0.6,
      pageWidth: WIDTH,
      count: COUNT,
    });
    const restart = getUndampedProgress(damped, COUNT);
    expect(
      getDragProgress({
        startProgress: restart,
        translationX: 0,
        pageWidth: WIDTH,
        count: COUNT,
      }),
    ).toBeCloseTo(damped);
    expect(getUndampedProgress(11.1, COUNT)).toBeCloseTo(11 + 0.1 / 0.33);
    expect(getUndampedProgress(4.4, COUNT)).toBe(4.4);
  });
});

describe('resolveSwipeTarget', () => {
  it('moves one page for a drag past 20% of the width', () => {
    expect(swipe(5, -WIDTH * 0.25)).toBe(6);
    expect(swipe(5, WIDTH * 0.25)).toBe(4);
  });

  it('stays for a short slow drag', () => {
    expect(swipe(5, -WIDTH * 0.1)).toBe(5);
    expect(swipe(5, WIDTH * 0.1)).toBe(5);
  });

  it('moves one page for a flick, even a short one', () => {
    expect(swipe(5, -10, -CONTROLLED_PAGER_FLICK_VELOCITY)).toBe(6);
    expect(swipe(5, 10, CONTROLLED_PAGER_FLICK_VELOCITY)).toBe(4);
  });

  it('lets the flick direction win over the drag distance', () => {
    // Dragged forward, then flicked back on release.
    expect(swipe(5, -WIDTH * 0.4, 800)).toBe(4);
  });

  it('never moves more than one page per gesture', () => {
    expect(swipe(5, -WIDTH * 2.5, -3000)).toBe(6);
    expect(swipe(5, WIDTH * 2.5, 3000)).toBe(4);
  });

  it('stays on the first and last page at the edges', () => {
    expect(swipe(0, WIDTH * 0.5)).toBe(0);
    expect(swipe(11, -WIDTH * 0.5)).toBe(11);
  });

  it('returns to the base page when the gesture is cancelled', () => {
    expect(swipe(5, -WIDTH * 0.5, -2000, false)).toBe(5);
  });

  // OK-69492: backward swipes from page 6 jumped to page 0.
  it('walks back one page per swipe from page 6', () => {
    let page = 6;
    const visited: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      page = swipe(page, WIDTH * 0.6, 900);
      visited.push(page);
    }
    expect(visited).toEqual([5, 4, 3]);
  });

  // A swipe that interrupts a page change counts from where that change was
  // heading, so quick swipes are not swallowed or reversed.
  it('counts quick successive swipes from the pending destination', () => {
    let target = 0;
    for (let i = 0; i < 4; i += 1) {
      target = swipe(target, -WIDTH * 0.3, -900);
    }
    for (let i = 0; i < 2; i += 1) {
      target = swipe(target, WIDTH * 0.3, 900);
    }
    expect(target).toBe(2);
  });

  it('keeps the pending destination for a tap during an animation', () => {
    // Heading to page 4 when a near-zero drag interrupts it.
    expect(swipe(4, 3, 0)).toBe(4);
  });
});

describe('isPageMounted', () => {
  const mounted = (index: number, visibleRange: [number, number]) =>
    Array.from({ length: COUNT }, (_, pageIndex) => pageIndex).filter(
      (pageIndex) =>
        isPageMounted({ pageIndex, index, windowSize: 1, visibleRange }),
    );

  it('mounts the selected page and its neighbours', () => {
    expect(mounted(5, [5, 5])).toEqual([4, 5, 6]);
    expect(mounted(0, [0, 0])).toEqual([0, 1]);
  });

  it('keeps pages on screen mounted while the track catches up', () => {
    // Index jumped to 8 by quick arrow presses; the track is still at 5.4.
    expect(mounted(8, [5, 6])).toEqual([5, 6, 7, 8, 9]);
  });
});
