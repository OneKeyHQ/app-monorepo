import { useSyncExternalStore } from 'react';

// A flag that is on while anyone holds it. Holds can overlap, and a release
// only ends its own hold, however often it is called. Subscribers hear about
// the flag turning on or off, not about each hold.
// UI-runtime only: no persistence, background communication, or native resources.
export function createHeldFlagStore() {
  const holds = new Set<symbol>();
  const listeners = new Set<() => void>();

  function notifyListeners() {
    listeners.forEach((listener) => listener());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function isHeld() {
    return holds.size > 0;
  }

  // Returns the function that releases this hold.
  function acquire(): () => void {
    const hold = Symbol('held-flag');
    holds.add(hold);
    if (holds.size === 1) notifyListeners();
    return () => {
      if (holds.delete(hold) && holds.size === 0) notifyListeners();
    };
  }

  function useIsHeld() {
    return useSyncExternalStore(subscribe, isHeld, isHeld);
  }

  return { acquire, isHeld, subscribe, useIsHeld };
}
