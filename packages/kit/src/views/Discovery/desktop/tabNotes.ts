// What is remembered of the browser's tabs besides the app's own list (tabRules.ts). Kept on this computer.
import { useSyncExternalStore } from 'react';

import type { ITabNotes } from './tabRules';

type INotes = ITabNotes & { seenAt: Record<string, number> };

const KEY = '$onekey_desktop_browser_tabs';
const NONE: INotes = {
  order: [],
  openers: {},
  openedAt: {},
  pinnedAt: {},
  seenAt: {},
};

function load(): INotes {
  try {
    return {
      ...NONE,
      ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<INotes>),
    };
  } catch {
    return NONE;
  }
}

let notes = load();
const listeners = new Set<() => void>();

export const tabNotes = {
  get: () => notes,
  set(patch: Partial<INotes>) {
    notes = { ...notes, ...patch };
    localStorage.setItem(KEY, JSON.stringify(notes));
    listeners.forEach((listener) => listener());
  },
  subscribe(this: void, listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useTabNotes = () =>
  useSyncExternalStore(tabNotes.subscribe, tabNotes.get);
