import { useSyncExternalStore } from 'react';

export type IInPageFullscreenStore = {
  useIsFullscreen: () => boolean;
  getIsFullscreen: () => boolean;
  setFullscreen: (value: boolean) => void;
  toggleFullscreen: () => void;
};

// Whether an in-page two-column layout hides its left column so the detail
// fills the window. It lives outside React so a button deep in either column
// can flip it without a provider around the tab navigator.
export function createInPageFullscreenStore(): IInPageFullscreenStore {
  let isFullscreen = false;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const getIsFullscreen = () => isFullscreen;
  const setFullscreen = (value: boolean) => {
    if (value === isFullscreen) return;
    isFullscreen = value;
    listeners.forEach((listener) => listener());
  };
  return {
    useIsFullscreen: () => useSyncExternalStore(subscribe, getIsFullscreen),
    getIsFullscreen,
    setFullscreen,
    toggleFullscreen: () => setFullscreen(!isFullscreen),
  };
}
