// PROTO(wide-sidebar) — while the sidebar is hidden, pointing at its button floats it over the page
// (12-23). The page stays where it is; clicking the button keeps the sidebar.
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

import { MS } from './tokens';

// It opens at once and goes 200ms after the pointer has left.
const CLOSE_DELAY = 200;
// The sidebar's own slides: how long hiding takes, and how long showing it for good does.
const HIDE_MS = MS['sidebar-hide'];
export const SHOW_MS = MS['sidebar-show'];

// What was opened from the sidebar keeps it there: a menu or panel.
const HOLDS =
  '[data-placement]:not([role="tooltip"]), [data-slot="context-menu-content"], [data-slot="dropdown-menu-content"]';

// What floats.
const FLOAT = '.ws-sidebar, .ws-tools';

const ATTR = 'data-ws-peek';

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

  // "in" and "out" are the two ends of the float (css.ts). Before the first one the sidebar has slid out of the window,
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
      const id = setTimeout(rest, HIDE_MS);
      return () => clearTimeout(id);
    }
    setOpen(false);
    // Kept from the float: it is in place already, so it stays on top while the page moves out from under it.
    if (
      root.getAttribute(ATTR) === 'in' &&
      !root.hasAttribute('data-ws-instant')
    ) {
      const id = setTimeout(() => root.removeAttribute(ATTR), SHOW_MS);
      return () => clearTimeout(id);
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
