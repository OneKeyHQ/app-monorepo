import { SIGN_GUARD_GROW } from '../SignatureConfirmPage/signGuardCard';

function findScroller(element: Element) {
  let box = element.parentElement;
  while (box) {
    const { overflowY } = getComputedStyle(box);
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return box;
    }
    box = box.parentElement;
  }
  return null;
}

// The point of a cubic Bezier from (0, 0) to (1, 1) at x, as CSS reads one.
function easeAt(x: number, [x1, y1, x2, y2]: readonly number[]) {
  const at = (t: number, a: number, b: number) =>
    3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (at(middle, x1, x2) < x) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return at((low + high) / 2, y1, y2);
}

// On the web: the page scrolls just enough for the row, whose own padding keeps its words clear, to end at the card
// growing over the page's foot, with the card's own move, and stops if the reader scrolls. A row already in sight, or
// scrolled past, moves nothing.
export function keepRowInSight(row: HTMLElement, cardTop: number) {
  const scroller = findScroller(row);
  if (!scroller) {
    return undefined;
  }
  const cardTopY = scroller.getBoundingClientRect().bottom - cardTop;
  const covered = row.getBoundingClientRect().bottom - cardTopY;
  if (covered <= 0) {
    return undefined;
  }
  const from = scroller.scrollTop;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    scroller.scrollTop = from + covered;
    return undefined;
  }
  const startedAt = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    scroller.removeEventListener('wheel', stop);
    scroller.removeEventListener('touchstart', stop);
  };
  const move = (now: number) => {
    const progress = Math.min(
      1,
      Math.max(0, (now - startedAt) / SIGN_GUARD_GROW.ms),
    );
    scroller.scrollTop =
      from + covered * easeAt(progress, SIGN_GUARD_GROW.curve);
    if (progress < 1) {
      frame = requestAnimationFrame(move);
    } else {
      stop();
    }
  };
  scroller.addEventListener('wheel', stop, { passive: true });
  scroller.addEventListener('touchstart', stop, { passive: true });
  frame = requestAnimationFrame(move);
  return stop;
}
