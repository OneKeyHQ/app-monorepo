// While the sidebar is hidden, pointing at its button floats it over the page. The page stays where it is; clicking the button keeps the sidebar.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

// It opens at once and goes 200ms after the pointer has left.
const CLOSE_DELAY = 200;

// What was opened from the sidebar keeps it there: a menu or panel.
const HOLDS =
  '[data-placement]:not([role="tooltip"]), [data-slot="context-menu-content"], [data-slot="dropdown-menu-content"], [data-slot="popover-content"]';

// What floats.
const FLOAT = '.ws-sidebar, .ws-tools';

const ATTR = 'data-ws-peek';

// Once what is sliding has come to rest. By the slide itself, not by its length: it starts a frame or more after it is asked
// for, and a sidebar that is moved before it has gone is seen coming back.
function afterSlide(selector: string, then: () => void) {
  let isOff = false;
  const slides = document.querySelector(selector)?.getAnimations() ?? [];
  void Promise.allSettled(slides.map((slide) => slide.finished)).then(() => {
    if (!isOff) then();
  });
  return () => {
    isOff = true;
  };
}

export function usePeek(collapsed: boolean) {
  const [open, setOpen] = useState(false);

  // Goes by what the pointer is over rather than by leaving: a panel closed with Escape vanishes from under it, and
  // nothing is ever left.
  useEffect(() => {
    if (!open) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      if (document.querySelector(HOLDS)) {
        timer = setTimeout(close, CLOSE_DELAY);
      } else {
        setOpen(false);
      }
    };
    const onOver = ({ target }: { target: EventTarget | null }) => {
      if (target instanceof Element && target.closest(FLOAT)) {
        clearTimeout(timer);
        timer = undefined;
      } else {
        timer ??= setTimeout(close, CLOSE_DELAY);
      }
    };
    // Out of the window.
    const onOut = (event: PointerEvent) => {
      if (!event.relatedTarget) onOver({ target: null });
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
    };
  }, [open]);

  // "in" and "out" are the two ends of the float (frameCss.ts). Before the first one the sidebar has slid out of the window,
  // so it is moved to where the float starts once that is over, unseen.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (collapsed && open) {
      root.setAttribute(ATTR, 'in');
      return undefined;
    }
    if (collapsed) {
      const rest = () => root.setAttribute(ATTR, 'out');
      if (root.hasAttribute(ATTR)) {
        rest();
        return undefined;
      }
      return afterSlide('.ws-inner', rest);
    }
    setOpen(false);
    // Kept from the float: it is in place already, so it stays on top while the page moves out from under it.
    if (
      root.getAttribute(ATTR) === 'in' &&
      !root.hasAttribute('data-ws-instant')
    ) {
      return afterSlide('.ws-sidebar', () => root.removeAttribute(ATTR));
    }
    root.removeAttribute(ATTR);
    return undefined;
  }, [collapsed, open]);
  useEffect(() => () => document.documentElement.removeAttribute(ATTR), []);

  return useMemo(
    () => ({
      open: collapsed && open,
      // On the button. Hiding the sidebar leaves the pointer on it, so only coming back to it counts.
      onPoint: (event: ReactPointerEvent) => {
        if (collapsed && event.pointerType === 'mouse' && !event.buttons) {
          setOpen(true);
        }
      },
    }),
    [collapsed, open],
  );
}
