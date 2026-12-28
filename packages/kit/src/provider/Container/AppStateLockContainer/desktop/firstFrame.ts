// The app's half of the lock's first frame (components/src/desktop/lock/firstFrame.ts). The desktop app always starts locked
// when there is a passcode, so the window shows the door at once and the app comes up behind it. One can type from that first
// frame on, and what is typed goes along into the field: lost, the first letters made a right passcode a wrong one, and ten
// of those erase the app's data.
import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

import {
  FIRST_FRAME_ID,
  FIRST_FRAME_KEY,
  FIRST_FRAME_SKIP_KEY,
  colorsAsked,
} from '@onekeyhq/components/src/desktop/lock/firstFrame';
import type { IFirstFrame } from '@onekeyhq/components/src/desktop/lock/firstFrame';
import { lookNow } from '@onekeyhq/kit/src/components/DesktopFrame/lookNow';
import {
  appIsLocked,
  passwordPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { isNeverLockDuration } from '@onekeyhq/shared/src/utils/passwordUtils';

// The page can also be loaded again while the app is open, and then it may come back open (ServiceBootstrap): the door would
// only flash.
export const skipFirstFrameWhenOpen = () => {
  globalThis.addEventListener('pagehide', () => {
    const { isPasswordSet, appLockDuration } = jotaiDefaultStore.get(
      passwordPersistAtom.atom(),
    );
    if (
      isPasswordSet &&
      isNeverLockDuration(appLockDuration) &&
      !jotaiDefaultStore.get(appIsLocked.atom())
    )
      sessionStorage.setItem(FIRST_FRAME_SKIP_KEY, '1');
    else sessionStorage.removeItem(FIRST_FRAME_SKIP_KEY);
  });
};

const FIELD = '.unl-asked .unl-field input';
const BOX = '.unl-waiting input';

// Into the first frame's box, or into the lock's own while its field was on its way.
const early = () =>
  document.querySelector<HTMLInputElement>(`#${FIRST_FRAME_ID} ${BOX}`) ??
  document.querySelector<HTMLInputElement>(`.unl:not([data-opening]) ${BOX}`);
export const typedEarly = () => early()?.value ?? '';
export const takeEarly = () => {
  const input = early();
  const taken = {
    typed: input?.value ?? '',
    isSent: input?.dataset.sent !== undefined,
  };
  if (input) {
    input.value = '';
    delete input.dataset.sent;
  }
  return taken;
};

export function useFirstFrame(
  lockRef: RefObject<HTMLElement | null>,
  { label, loadingLabel }: Pick<IFirstFrame, 'label' | 'loadingLabel'>,
) {
  // In the same frame the lock is there, the first one goes.
  useLayoutEffect(() => {
    const lock = lockRef.current;
    const first = document.getElementById(FIRST_FRAME_ID);
    if (!lock) return;
    const isThere = Boolean(lock.querySelector(FIELD));
    lock.toggleAttribute('data-waited', Boolean(first) || !isThere);
    const box = lock.querySelector<HTMLInputElement>(BOX);
    if (box && !isThere) {
      const { typed, isSent } = takeEarly();
      box.value = typed;
      if (isSent) box.dataset.sent = '';
      box.focus();
    }
    if (!first) return;
    // Both count from when the page began, so the ring goes on turning from where it is.
    lock
      .querySelector('.unl-waiting svg')
      ?.getAnimations()
      .forEach((animation) => {
        animation.startTime = 0;
      });
    first.remove();
    document.getElementById(`${FIRST_FRAME_ID}-css`)?.remove();
  }, [lockRef]);

  // As a lock comes, the app gives the focus to the layer it is in, and all that is typed then would be lost: it goes on to
  // the field, or to its box while there is none.
  useLayoutEffect(() => {
    const pass = ({ target }: FocusEvent) => {
      const lock = lockRef.current;
      if (!lock || !(target instanceof Element) || !target.contains(lock))
        return;
      const input =
        lock.querySelector<HTMLInputElement>(FIELD) ??
        lock.querySelector<HTMLInputElement>(BOX);
      input?.focus();
    };
    document.addEventListener('focusin', pass);
    return () => document.removeEventListener('focusin', pass);
  }, [lockRef]);

  // For the next start, once this one is out of the way.
  useLayoutEffect(() => {
    const timer = setTimeout(() => {
      const next: IFirstFrame = {
        label,
        loadingLabel,
        ...lookNow(colorsAsked()),
      };
      localStorage.setItem(FIRST_FRAME_KEY, JSON.stringify(next));
    }, 800);
    return () => clearTimeout(timer);
  }, [label, loadingLabel]);
}
