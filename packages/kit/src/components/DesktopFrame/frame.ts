// The window's frame as it is now (components/src/desktop/frameState.ts), for all that draws or changes it.
import { useSyncExternalStore } from 'react';

import {
  FRAME_KEY,
  loadFrame,
} from '@onekeyhq/components/src/desktop/frameState';
import type { IFrame } from '@onekeyhq/components/src/desktop/frameState';

export {
  SIDEBAR_WIDTH,
  WIDTH_RANGE,
  clampWidth,
} from '@onekeyhq/components/src/desktop/frameState';

let state = loadFrame();
const listeners = new Set<() => void>();

// The width goes straight to a CSS variable, so resizing never re-renders the app.
const applyWidth = () =>
  document.documentElement.style.setProperty('--ws-w', `${state.width}px`);
applyWidth();

export const frame = {
  get: () => state,
  set(patch: Partial<IFrame>) {
    state = { ...state, ...patch };
    localStorage.setItem(FRAME_KEY, JSON.stringify(state));
    applyWidth();
    listeners.forEach((listener) => listener());
  },
  subscribe(this: void, listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useFrame = () => useSyncExternalStore(frame.subscribe, frame.get);
