// PROTO(unlock) — the opening, dev-only (12-25): every unlock should lift the heart, and take no longer. So the leaves
// start at once and glide, nothing is dimmed, and the page settles back from a little nearer as they part.
export const OPENS = 960;
export const OPENS_STILL = 200;
export const GLIDE = 'cubic-bezier(0.36, 0.03, 0.12, 1)';
const NEARER = 1.03;

export const isStill = () =>
  globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The page is the app's, outside the lock: it is moved from here and left as it was.
export function settlePage(lock: HTMLElement | null) {
  // The lock is in a layer of its own beside it.
  const page = Array.from(document.body.children)
    .filter((child) => !child.contains(lock))
    .toSorted(
      (a, b) =>
        b.childElementCount - a.childElementCount ||
        b.querySelectorAll('*').length - a.querySelectorAll('*').length,
    )
    .find(
      (child) =>
        child.clientHeight === globalThis.innerHeight &&
        getComputedStyle(child).position === 'static',
    );
  // From larger to its size, so its edges are never inside the window's.
  const move = page?.animate(
    {
      transform: [`scale(${NEARER})`, 'none'],
      transformOrigin: ['50% 40%', '50% 40%'],
    },
    { id: 'unl-page', duration: OPENS, easing: GLIDE, fill: 'backwards' },
  );
  return () => move?.cancel();
}
