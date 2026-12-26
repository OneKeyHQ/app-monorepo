// The right end of a page's bar. The page itself puts its tools there, from wherever in it they belong: they keep the
// page's own data and what they open is the page's, while the bar only gives them the place.
import {
  useCallback,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { NavigationRouteContext } from '@react-navigation/native';
import { createPortal } from 'react-dom';

const slots = new Map<string, HTMLElement>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// In the bar, for the page with this route key.
export function BarSlot({ page }: { page: string }) {
  const last = useRef<HTMLElement | null>(null);
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (element) {
        slots.set(page, element);
      } else if (slots.get(page) === last.current) {
        slots.delete(page);
      }
      last.current = element;
      changed();
    },
    [page],
  );
  return <span ref={ref} className="ws-bar-slot" />;
}

// In the page. Where the page has no bar of this kind (a modal, a phone-wide window), it says so and draws nothing.
export function useBarSlot() {
  const key = useContext(NavigationRouteContext)?.key ?? '';
  const get = useCallback(() => slots.get(key), [key]);
  return useSyncExternalStore(subscribe, get);
}

export function InBar({ children }: { children: ReactNode }) {
  const slot = useBarSlot();
  return useMemo(
    () => (slot ? createPortal(children, slot) : null),
    [children, slot],
  );
}
