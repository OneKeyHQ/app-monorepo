import { useSyncExternalStore } from 'react';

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
