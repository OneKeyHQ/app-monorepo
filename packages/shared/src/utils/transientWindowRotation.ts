import { createHeldFlagStore } from './createHeldFlagStore';

// Held while a presentation, such as the Android native chart fullscreen, turns
// the window landscape over a portrait page: from before the window rotates
// until it has settled in portrait again. The pages underneath lay out in
// landscape meanwhile, so only then is a landscape layout transient. A window
// can also be landscape on its own, e.g. in split screen; that is never held.
const rotations = createHeldFlagStore();

export function acquireTransientWindowRotation(): () => void {
  return rotations.acquire();
}

export function isTransientWindowRotationActive() {
  return rotations.isHeld();
}

export function subscribeToTransientWindowRotation(onChange: () => void) {
  return rotations.subscribe(onChange);
}

export function useIsTransientWindowRotationActive() {
  return rotations.useIsHeld();
}
