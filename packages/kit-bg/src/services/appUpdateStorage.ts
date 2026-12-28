import { isEqual } from 'lodash';

import {
  EAppUpdateStatus,
  EPendingInstallTaskType,
  EUpdateStrategy,
  clearWhatsNewShown,
  isFirstLaunchAfterUpdated,
  isWhatsNewShown,
  markWhatsNewShown,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  type CommandStorage,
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
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { AppUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import { getUpdateError } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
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

// A single BG heap owns this key. The async adapter also works in the
// extension service worker, where synchronous storage is a no-op.
const commandKey = 'app-update:commands:v1';
export const commandStorage: CommandStorage = {
  load: async () => (await appStorage.getItem(commandKey)) ?? null,
  compareAndSet: (previous, next) =>
    write(async () => {
      if ((await commandStorage.load()) !== previous) return false;
      await appStorage.setItem(commandKey, next);
      return (await commandStorage.load()) === next;
    }),
};

export async function retireTransferCommandSessions() {
  await write(async () => {
    const raw = await appStorage.getItem(commandKey);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as {
        policy?: string;
        records?: Array<{ command?: string; pending?: unknown }>;
      };
      if (!saved || !Array.isArray(saved.records)) return;
      // These commands own the single foreground transfer and its retry
      // subcommands. Independent checks and completion receipts must survive.
      const retained = saved.records.filter(
        (item) =>
          !item?.pending ||
          (item.command !== 'Transfer' &&
            item.command !== 'Transport' &&
            item.command !== 'Renew'),
      );
      if (retained.length === saved.records.length) return;
      await appStorage.setItem(
        commandKey,
        JSON.stringify({ ...saved, records: retained }),
      );
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      await appStorage.removeItem(commandKey);
    }
  });
}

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
    // Strip any stale `joined` claim left by a dead prior process so a third
    // cold start never deadlocks in createOwner with MachineFailure.Busy.
    const checkpoint = receipt.checkpoint;
    if (
      receipt.status === 'active' &&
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
    ) {
      if (receipt.joined !== undefined && receipt.joined !== receipt.id) {
        const { joined: _staleJoined, ...recoverable } = receipt;
        return recoverable;
      }
      return receipt;
    }
    return null;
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

// Serialize launch and refresh revocations without holding the atom writer across IPC.
export const withQuitRevocation = createWriter();

export function markQuitRevocation(
  task: IPendingInstallTask,
  reason: 'manual' | 'withdraw',
) {
  const marked: IPendingInstallTask = {
    ...task,
    status: EPendingInstallTaskStatus.pending,
    runningStartedAt: undefined,
    quitRevocation: reason,
  };
  return replacePendingTask(
    task,
    marked,
    task.status === EPendingInstallTaskStatus.running,
  )
    ? marked
    : undefined;
}

export function retireUnapprovedTask(
  task: IPendingInstallTask,
  snapshot: IAppUpdateInfo,
) {
  return withQuitRevocation(() => retireOwnedTask(task, snapshot));
}

// Mark the exact revision before IPC. If the host is unavailable, a later
// launch or refresh must retry revocation instead of installing this task.
async function retireOwnedTask(
  task: IPendingInstallTask,
  snapshot: IAppUpdateInfo,
) {
  const shell = task.type === EPendingInstallTaskType.appInstall;
  const owns = (info: IAppUpdateInfo) =>
    info.status === snapshot.status &&
    info.latestVersion === task.targetAppVersion &&
    (shell || info.jsBundleVersion === task.targetBundleVersion) &&
    updateIntent(info) === updateIntent(snapshot);
  if (!owns(await updateStore.get()) || !pendingTaskMatches(task)) return;
  const running = task.status === EPendingInstallTaskStatus.running;
  if (!running && task.status !== EPendingInstallTaskStatus.pending) return;
  let expected = task;
  const downloadUrl =
    snapshot.downloadedEvent?.downloadUrl ??
    (shell ? task.payload.downloadUrl : undefined);
  if (shell && platformEnv.isDesktop && downloadUrl) {
    const marked = markQuitRevocation(task, task.quitRevocation ?? 'manual');
    if (!marked) return;
    expected = marked;
    try {
      await AppUpdate.prepareQuitInstall?.(undefined, {
        latestVersion: task.targetAppVersion,
        downloadUrl,
      });
    } catch (error) {
      defaultLogger.app.appUpdate.log(
        `Withdraw prepareQuitInstall cleanup failed: ${getUpdateError(error, 'cleanup').code}`,
      );
      throw error;
    }
  }
  await updateStore.set((current) => {
    if (!owns(current) || !replacePendingTask(expected, undefined, running))
      return current;
    const store = shell && !!current.storeUrl;
    // A lost replacement reply must not turn the superseded package into a manual offer.
    const withdrawn = task.quitRevocation === 'withdraw';
    return {
      ...current,
      updateStrategy: store ? current.updateStrategy : EUpdateStrategy.manual,
      status: withdrawn ? EAppUpdateStatus.done : EAppUpdateStatus.notify,
      ...(withdrawn
        ? { latestVersion: undefined, storeUrl: undefined, fileSize: undefined }
        : {}),
      ...(store || withdrawn
        ? { downloadUrl: undefined, sha256: undefined, sha512: undefined }
        : {}),
      downloadedEvent: undefined,
      readyAt: undefined,
      installSource: undefined,
      currentUpdateAttemptId: undefined,
      updateAt: Date.now(),
    };
  });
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
// A destroyed window may never send the acknowledgement. Its short lease
// expires without modifying the persisted marker.
let notice: { intent: string; id: string; expires: number } | undefined;
export const completionStore = {
  async read(legacy: boolean) {
    if (!platformEnv.isExtension) return isWhatsNewShown();
    const stored = await appStorage.getItem(extensionMarker());
    return stored === null || stored === undefined
      ? legacy
      : stored === '1' || stored === 'bundle' || stored === 'shell';
  },
  reset: () =>
    write(async () => {
      notice = undefined;
      if (platformEnv.isExtension)
        await appStorage.setItem(extensionMarker(), '0');
      else await clearWhatsNewShown();
    }),
  claim: (intent: string, legacy: boolean, id: string) =>
    write(async () => {
      const seen = await completionStore.read(legacy);
      const live = await updateStore.get();
      const now = Date.now();
      const expires = now + 30_000;
      const result = Machine.rules.NoticeClaim({
        same: updateIntent(live) === intent,
        installed: !!isFirstLaunchAfterUpdated(live),
        seen,
        busy: notice?.intent === intent && notice.expires > now,
      });
      const reply = () => ({ result, id, expires });
      return Machine.act<typeof result, ReturnType<typeof reply>>(result, {
        AlreadySeen: reply,
        Superseded: reply,
        Deferred: reply,
        Claimed: () => {
          notice = { intent, id, expires };
          return reply();
        },
      });
    }),
  record: (intent: string, id: string, presented: boolean) =>
    write(async () => {
      const live = await updateStore.get();
      return Machine.flow(
        'NoticeAck',
        {
          owner: notice?.id === id && notice.intent === intent,
          presented,
          expired: Date.now() >= (notice?.expires ?? 0),
        },
        {
          Superseded: () => 'Superseded' as const,
          Release: () => {
            notice = undefined;
            return 'Deferred' as const;
          },
          Record: async () => {
            notice = undefined;
            return Machine.flow(
              'CompletionMarker',
              {
                same: updateIntent(live) === intent,
                installed: !!isFirstLaunchAfterUpdated(live),
                seen: await completionStore.read(false),
              },
              {
                Superseded: () => 'Superseded' as const,
                AlreadySeen: () => 'AlreadySeen' as const,
                Commit: async () => {
                  if (platformEnv.isExtension)
                    await appStorage.setItem(
                      extensionMarker(),
                      live.jsBundleVersion ? 'bundle' : 'shell',
                    );
                  else await markWhatsNewShown(!!live.jsBundleVersion);
                  return 'Committed' as const;
                },
              },
            );
          },
        },
      );
    }),
};
