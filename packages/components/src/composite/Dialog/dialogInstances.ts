import { useSyncExternalStore } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';

import { createHeldFlagStore } from '@onekeyhq/shared/src/utils/createHeldFlagStore';

import type { IDialogInstance } from './type';

const dialogInstances: IDialogInstance[] = [];
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function getDialogInstances(): IDialogInstance[] {
  return dialogInstances;
}

export function addDialogInstance(instance: IDialogInstance): void {
  if (!dialogInstances.includes(instance)) {
    dialogInstances.push(instance);
    notify();
  }
}

export function removeDialogInstance(instance: IDialogInstance): void {
  const idx = dialogInstances.indexOf(instance);
  if (idx !== -1) {
    dialogInstances.splice(idx, 1);
    notify();
  }
}

// Whether a dialog opened with Dialog.show is up, for what should rest under it.
export function useIsDialogOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => dialogInstances.length > 0,
    () => false,
  );
}

/** Held while the window of a hardware wallet covers the app. */
export const hardwareWindow = createHeldFlagStore();

/**
 * Whether a dialog of any kind is in front, however it was opened. The password
 * prompt, the lock screen, a guide and the window of a hardware wallet count.
 * Popovers, menus and the support panel leave the page usable and do not.
 */
export function isAnyDialogOpen(): boolean {
  return !!overlayStore.getBlockingTop() || hardwareWindow.isHeld();
}

export async function closeAllDialogInstances(): Promise<void> {
  const instances = [...dialogInstances];
  if (instances.length === 0) {
    return;
  }
  await Promise.allSettled(
    instances
      .filter((instance) => instance.isExist())
      .map((instance) => Promise.resolve(instance.close())),
  );
}
