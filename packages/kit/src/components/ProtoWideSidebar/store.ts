// PROTO(wide-sidebar) — exploration-space state, dev-only. The wide sidebar is settled (12-21); today's sidebar stays
// the shipped one until the team has seen it.
import { useSyncExternalStore } from 'react';

// The one size for every sidebar icon and the avatar (px), adopted 12-21. Everything reads it as
// var(--sidebar-icon-size), so a change goes here only.
export const SIDEBAR_ICON_SIZE = 18;
// The width a new window starts at; double-clicking the sidebar's edge returns to it.
export const SIDEBAR_WIDTH = 220;
// 190 is where Hide, search and notifications stand 5 apart at the top; any narrower and they overlap.
export const WIDTH_RANGE = { min: 190, max: 300 } as const;

// The parts of the window whose structure lines can be shown (Lines.tsx).
export type ILineGroup = 'header' | 'sidebar' | 'page';
const ALL_LINES: ILineGroup[] = ['header', 'sidebar', 'page'];

// The top bar is being settled on its own (12-22), so nothing is drawn under it. Pages.tsx is kept for when it is back.
export const SHOW_CONTENT: boolean = false;
const NO_ORDER: string[] = [];
const NO_TIMES: Record<string, number> = {};
const NO_HOMES: Record<string, string> = {};
const NO_OPENERS: Record<string, string> = {};

type IState = {
  collapsed: boolean;
  width: number;
  // The order of the tabs (rule 1): set when a tab first shows up, changed only by a drag, never by navigating.
  tabOrder: string[];
  // When each tab was last open (rule 6), and the address each pinned tab was pinned at (rule 4).
  lastActive: Record<string, number>;
  pinnedHome: Record<string, string>;
  // Which tab each tab was opened from by a link, so several links from one page keep the order you opened them in.
  openedFrom: Record<string, string>;
  // The Swap panel beside the Wallet page (12-22).
  swapPanel: boolean;
  // The window's structure lines, and which parts' (12-23).
  lines: boolean;
  lineGroups: ILineGroup[];
  // The components' page in place of whatever is open (sink/, 12-25).
  sink: boolean;
};

const KEY = '$$proto_wide_sidebar_v4';
const DEFAULTS: IState = {
  collapsed: false,
  width: SIDEBAR_WIDTH,
  tabOrder: NO_ORDER,
  lastActive: NO_TIMES,
  pinnedHome: NO_HOMES,
  openedFrom: NO_OPENERS,
  swapPanel: false,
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

// The width goes straight to a CSS variable, so resizing never re-renders the app.
export function applyCssVars() {
  const root = document.documentElement.style;
  root.setProperty('--ws-w', `${state.width}px`);
  root.setProperty('--sidebar-icon-size', `${SIDEBAR_ICON_SIZE}px`);
}

export const store = {
  get: () => state,
  set(patch: Partial<IState>) {
    state = { ...state, ...patch };
    // Only what differs from the defaults, so a new default still reaches everything else.
    const changed = Object.entries(state).filter(
      ([key, value]) => value !== DEFAULTS[key as keyof IState],
    );
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
    applyCssVars();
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
