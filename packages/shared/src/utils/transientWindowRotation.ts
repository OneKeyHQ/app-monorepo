import { useSyncExternalStore } from 'react';

// Held while a presentation, such as the Android native chart fullscreen, turns
// the window landscape over a portrait page: from before the window rotates
// until it has settled in portrait again. The pages underneath lay out in
// landscape meanwhile, so only then is a landscape layout transient. A window
// can also be landscape on its own, e.g. in split screen; that is never held.
// UI-runtime only: no persistence, background communication, or native resources.
const rotations = new Set<symbol>();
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

export function acquireTransientWindowRotation(): () => void {
  const rotation = Symbol('transient-window-rotation');
  rotations.add(rotation);
  if (rotations.size === 1) notifyListeners();
  return () => {
    if (rotations.delete(rotation) && rotations.size === 0) notifyListeners();
  };
}

export function isTransientWindowRotationActive() {
  return rotations.size > 0;
}

export function useIsTransientWindowRotationActive() {
  return useSyncExternalStore(
    subscribe,
    isTransientWindowRotationActive,
    isTransientWindowRotationActive,
  );
}
