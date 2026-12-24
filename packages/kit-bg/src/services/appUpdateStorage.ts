import { isEqual } from 'lodash';

import {
  clearWhatsNewShown,
  isFirstLaunchAfterUpdated,
  isWhatsNewShown,
  markWhatsNewShown,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  type Operation,
  type OperationStorage,
  createWriter,
  operationPolicy,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import type {
  IAppUpdateInfo,
  IPendingInstallTask,
} from '@onekeyhq/shared/src/appUpdate/type';
import { EPendingInstallTaskStatus } from '@onekeyhq/shared/src/appUpdate/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';

import { appUpdatePersistAtom } from '../states/jotai/atoms';

// One queue per BG heap. Reads used to guard a mutation must stay inside the
// updater. Network, installer and UI work never run inside this queue.
const write = createWriter();
export const updateStore = {
  get: () => appUpdatePersistAtom.get(),
  set: (
    update: IAppUpdateInfo | ((current: IAppUpdateInfo) => IAppUpdateInfo),
  ) => write(() => appUpdatePersistAtom.set(update)),
};

export type ILaunchData = { restarting: boolean };
const launchKey = EAppSyncStorageKeys.onekey_update_launch;
export function launchStorage(launchId: string): OperationStorage<ILaunchData> {
  function readLaunch() {
    const receipt =
      appStorage.syncStorage.getObject<Operation<ILaunchData>>(launchKey);
    if (!receipt || receipt.policy !== operationPolicy) return null;
    if (receipt.id === launchId || receipt.joined === launchId) return receipt;
    // Only a compatible in-flight first step can be inspected. An old
    // HandedOff result says nothing about this process's actual native target.
    const checkpoint = receipt.checkpoint;
    return receipt.status === 'active' &&
      typeof receipt.id === 'string' &&
      !!receipt.id &&
      receipt.seed === 'Launch' &&
      receipt.command === 'Startup' &&
      typeof receipt.data?.restarting === 'boolean' &&
      checkpoint?.policy === operationPolicy &&
      checkpoint.state === 'Launch' &&
      checkpoint.event === 'Startup' &&
      checkpoint.step === 1 &&
      checkpoint.pending === true
      ? receipt
      : null;
  }
  return {
    load: async () => readLaunch(),
    compareAndSet: (previous, next) =>
      write(async () => {
        if (JSON.stringify(readLaunch()) !== JSON.stringify(previous))
          return false;
        await appStorage.syncStorage.setObject(launchKey, next);
        return JSON.stringify(readLaunch()) === JSON.stringify(next);
      }),
  };
}

export function readTask() {
  return appStorage.syncStorage.getObject<IPendingInstallTask>(
    EAppSyncStorageKeys.onekey_pending_install_task,
  );
}

export function sameTask(
  current: IPendingInstallTask | null | undefined,
  expected: IPendingInstallTask | null | undefined,
) {
  if (!current || !expected) return !current && !expected;
  // Compare the wire representation. JSON storage drops absent optional
  // properties, including lastError when an installer handoff starts.
  return isEqual(
    JSON.parse(JSON.stringify(current)),
    JSON.parse(JSON.stringify(expected)),
  );
}

export function pendingTaskMatches(
  expected: IPendingInstallTask | null | undefined,
) {
  return sameTask(readTask(), expected);
}

// The background runtime owns this slot. Do not yield between the read and the conditional write.
export function replacePendingTask(
  expected: IPendingInstallTask | null | undefined,
  replacement?: IPendingInstallTask,
  owner = false,
): boolean {
  const current = readTask();
  return Machine.flow(
    'RevisionWrite',
    {
      same: sameTask(current, expected),
      busy:
        current?.status === EPendingInstallTaskStatus.running ||
        current?.status === EPendingInstallTaskStatus.appliedWaitingVerify,
      owner,
    },
    {
      Stale: () => false,
      InProgress: () => false,
      Commit: () => {
        if (replacement)
          void appStorage.syncStorage.setObject(
            EAppSyncStorageKeys.onekey_pending_install_task,
            replacement as Record<string, any>,
          );
        else
          void appStorage.syncStorage.delete(
            EAppSyncStorageKeys.onekey_pending_install_task,
          );
        return sameTask(readTask(), replacement);
      },
    },
  );
}

export async function getPendingInstallTask() {
  return readTask();
}
export async function setPendingInstallTask(task: IPendingInstallTask) {
  replacePendingTask(readTask(), task);
}
export async function clearPendingInstallTask() {
  replacePendingTask(readTask(), undefined, true);
}

// The extension worker's sync storage is a no-op. Its legacy UI marker is
// read only until the first BG commit or explicit developer reset.
const extensionMarker = () =>
  `app-update:shown:${platformEnv.version}:${platformEnv.bundleVersion ?? '0'}`;
export const completionStore = {
  async read(legacy: boolean) {
    if (!platformEnv.isExtension) return isWhatsNewShown();
    const stored = await appStorage.getItem(extensionMarker());
    return stored === null || stored === undefined ? legacy : stored === '1';
  },
  reset: () =>
    write(async () => {
      if (platformEnv.isExtension)
        await appStorage.setItem(extensionMarker(), '0');
      else await clearWhatsNewShown();
    }),
  record: (intent: string) =>
    write(async () => {
      const live = await updateStore.get();
      return Machine.flow(
        'CompletionCommit',
        {
          same: updateIntent(live) === intent,
          installed: !!isFirstLaunchAfterUpdated(live),
          locked: false,
          defer: false,
        },
        {
          Superseded: () => undefined,
          Wait: () => undefined,
          Unlock: () => undefined,
          Commit: async () => {
            if (platformEnv.isExtension)
              await appStorage.setItem(extensionMarker(), '1');
            else await markWhatsNewShown(!!live.jsBundleVersion);
          },
        },
      );
    }),
};
