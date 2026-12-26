// PROTO(wide-sidebar) — what the prototype keeps, dev-only: its own controls. The frame's own state is in
// ../DesktopFrame/frame.ts.
import { useSyncExternalStore } from 'react';

// The parts of the window whose structure lines can be shown (Lines.tsx).
export type ILineGroup = 'header' | 'sidebar' | 'page';
const ALL_LINES: ILineGroup[] = ['header', 'sidebar', 'page'];

type IState = {
  // The window's structure lines, and which parts' (12-23).
  lines: boolean;
  lineGroups: ILineGroup[];
  // The components' page in place of whatever is open (sink/, 12-25).
  sink: boolean;
};

const KEY = '$$proto_wide_sidebar_v4';
const DEFAULTS: IState = {
  lines: false,
  lineGroups: ALL_LINES,
  sink: false,
};

function load(): IState {
  try {
    const saved = JSON.parse(
      localStorage.getItem(KEY) ?? '{}',
    ) as Partial<IState>;
    const keys = Object.keys(DEFAULTS) as Array<keyof IState>;
    return Object.fromEntries(
      keys.map((key) => [key, saved[key] ?? DEFAULTS[key]]),
    ) as IState;
  } catch {
    return DEFAULTS;
  }
}

let state = load();
const listeners = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<IState>) {
    state = { ...state, ...patch };
    // Only what differs from the defaults, so a new default still reaches everything else.
    const changed = Object.entries(state).filter(
      ([key, value]) => value !== DEFAULTS[key as keyof IState],
    );
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
    listeners.forEach((listener) => listener());
  },
  subscribe(this: void, listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useProto = () => useSyncExternalStore(store.subscribe, store.get);
