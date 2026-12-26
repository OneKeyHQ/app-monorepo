// PROTO(unlock) — what the tools and the R key say to the lock, dev-only (12-25), by way of the window (desktop-70/unlock/window):
// everything but the lock is out of reach while the app is locked. The panel that went through its states is gone (12-27).
import { useSyncExternalStore } from 'react';

import { passwordPersistManualLockStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import appGlobals from '@onekeyhq/shared/src/appGlobals';

import type { IHour } from './hours';

export type IView =
  | 'start'
  | 'slow'
  | 'typing'
  | 'finger'
  | 'checking'
  | 'wrong'
  | 'warned'
  | 'paused'
  | 'passed';

type IState = {
  // Goes up when the lock is to start afresh.
  run: number;
  // The state a tool holds still, for looking at. Only how the lock looks: it stays locked, and nothing is checked.
  view?: IView;
  // The hour behind the glass, when a tool holds one.
  time?: IHour;
};

let state: IState = { run: 0 };
const listeners = new Set<() => void>();

export const unlock = {
  get: () => state,
  set(patch: Partial<IState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
export const useUnlock = () =>
  useSyncExternalStore(unlock.subscribe, unlock.get);

type IMessage = {
  view?: IView | null;
  dark?: boolean;
  asks?: boolean;
  time?: IHour | 'auto';
  lock?: boolean;
};

const isLocked = () =>
  Boolean(document.querySelector('.unl:not([data-booting])'));
// From the tools (desktop-70/unlock/tools). Locking is the app's own: by hand it waits for the passcode, by itself it asks for Touch ID at once.
export async function fromTools(next: IMessage) {
  const { servicePassword, serviceSetting } =
    appGlobals.$backgroundApiProxy ?? {};
  if (next.dark !== undefined)
    void serviceSetting?.setTheme(next.dark ? 'dark' : 'light');
  if (next.time)
    unlock.set({ time: next.time === 'auto' ? undefined : next.time });
  if (next.view !== undefined) unlock.set({ view: next.view ?? undefined });
  if (!next.lock && !(next.view !== undefined && !isLocked())) return;
  if (next.view === undefined) unlock.set({ view: undefined });
  await passwordPersistManualLockStateAtom.set(() => ({
    manualLocking: !next.asks,
  }));
  await servicePassword?.lockApp({ manual: !next.asks });
  unlock.set({ run: state.run + 1 });
}
