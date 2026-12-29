import { useSyncExternalStore } from 'react';

// A value both columns of a tab read and change. It lives outside React, so a
// button deep in either column can do so without a provider around the tab
// navigator.
export function createInPageStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const get = () => value;
  return {
    useValue: () => useSyncExternalStore(subscribe, get),
    get,
    set: (next: T) => {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

// Whether the right column covers the left one.
export function createInPageFullscreenStore() {
  const { useValue, get, set } = createInPageStore(false);
  return {
    useIsFullscreen: useValue,
    setFullscreen: set,
    toggleFullscreen: () => set(!get()),
  };
}
