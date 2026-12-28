import { EASE, MS } from '@onekeyhq/components/src/desktop/tokens';

const NEARER = 1.03;

// As the door opens the page behind it settles back from a little nearer. The page is the app's, outside the lock: it is moved
// from here and left as it was.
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
    {
      id: 'unl-page',
      duration: MS['lock-open'],
      easing: EASE.lock,
      fill: 'backwards',
    },
  );
  return () => move?.cancel();
}
