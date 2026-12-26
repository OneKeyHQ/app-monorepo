// How the window's frame was left: the sidebar's width and whether it is hidden, and whether the Swap panel is open beside
// Wallet. Kept on this computer.
import { useSyncExternalStore } from 'react';

// The width a new window starts at; double-clicking the sidebar's edge returns to it.
export const SIDEBAR_WIDTH = 220;
// 190 is where the buttons at the top stand 5 apart; any narrower and they overlap.
export const WIDTH_RANGE = { min: 190, max: 300 } as const;

type IFrame = { collapsed: boolean; width: number; swapPanel: boolean };

const KEY = '$onekey_desktop_frame';
const DEFAULTS: IFrame = {
  collapsed: false,
  width: SIDEBAR_WIDTH,
  swapPanel: false,
};

export const clampWidth = (value: number) =>
  Math.round(Math.min(WIDTH_RANGE.max, Math.max(WIDTH_RANGE.min, value)));

function load(): IFrame {
  try {
    const saved = JSON.parse(
      localStorage.getItem(KEY) ?? '{}',
    ) as Partial<IFrame>;
    return {
      collapsed: saved.collapsed === true,
      width: clampWidth(Number(saved.width) || SIDEBAR_WIDTH),
      swapPanel: saved.swapPanel === true,
    };
  } catch {
    return DEFAULTS;
  }
}

let state = load();
const listeners = new Set<() => void>();

// The width goes straight to a CSS variable, so resizing never re-renders the app.
const applyWidth = () =>
  document.documentElement.style.setProperty('--ws-w', `${state.width}px`);
applyWidth();

export const frame = {
  get: () => state,
  set(patch: Partial<IFrame>) {
    state = { ...state, ...patch };
    localStorage.setItem(KEY, JSON.stringify(state));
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
