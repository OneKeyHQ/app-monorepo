import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { settingsLastActivityAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';

import { isIntercomLocked, markIntercomLockReady } from './lockState';

// The lock, or its deadline, which the user's activity moves.
export async function whenIntercomUnlocked() {
  await markIntercomLockReady();
  if (!isIntercomLocked()) return;
  const atoms = [appIsLocked.atom(), settingsLastActivityAtom.atom()];
  let unsubscribes: (() => void)[] = [];
  await new Promise<void>((resolve) => {
    const onChange = () => {
      if (!isIntercomLocked()) resolve();
    };
    unsubscribes = atoms.map((atom) => jotaiDefaultStore.sub(atom, onChange));
  });
  unsubscribes.forEach((unsubscribe) => unsubscribe());
}
