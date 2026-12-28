import {
  Event,
  Machine,
  State,
  createOwner,
  createWriter,
  pendingAction,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import type {
  Operation,
  OperationStorage,
  SnapshotActions,
  SnapshotResult,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EPendingInstallTaskStatus,
  EPendingInstallTaskType,
} from '@onekeyhq/shared/src/appUpdate/type';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

import { readTask } from './appUpdateStorage';

type ITarget = { taskId: string; revision: number };
type IReady = SnapshotActions<State.Ready, Event.DispatchReady>;
type IBuiltin = SnapshotActions<State.Recovery, Event.Check>;
type IResult = SnapshotResult<State.Ready, Event.DispatchReady>['event'];
type IEntry = Operation<ITarget>;
const key = 'app-update:queue-intent:v1';
const exclusive = createWriter();

// Only a queue write can outlive this BG process. A mode read or UI hint
// needs fresh input and must never be replayed with another request's data.
function pending(entry: IEntry | null) {
  const action = pendingAction(entry);
  return (
    action === 'QueueTarget' ||
    action === 'QueueRollback' ||
    action === 'QueueBuiltin'
  );
}

async function run(target?: ITarget, ready?: IReady, builtin?: IBuiltin) {
  let raw = await appStorage.getItem(key);
  let current: IEntry | null = null;
  if (raw) {
    try {
      const candidate: IEntry = JSON.parse(raw);
      if (
        pending(candidate) &&
        typeof candidate.data?.taskId === 'string' &&
        candidate.data.taskId &&
        Number.isSafeInteger(candidate.data.revision)
      )
        current = candidate;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    // Obsolete and malformed hints must not block a real pending task.
    if (!current && (await appStorage.getItem(key)) === raw) {
      await appStorage.setItem(key, '');
      raw = '';
    }
  }
  const storage: OperationStorage<ITarget> = {
    load: async () => current,
    async compareAndSet(previous, next) {
      if (previous !== current) return false;
      const value = pending(next) ? JSON.stringify(next) : '';
      if (value && value !== raw) {
        if ((await appStorage.getItem(key)) !== raw) return false;
        await appStorage.setItem(key, value);
        if ((await appStorage.getItem(key)) !== value) return false;
        raw = value;
      } else if (!value && raw && pending(previous)) {
        // The task CAS already committed. Never turn cleanup failure into a
        // failed publication. A retained hint can only trigger a read probe.
        try {
          if ((await appStorage.getItem(key)) === raw) {
            await appStorage.setItem(key, '');
            raw = '';
          }
        } catch {
          // Reconcile the same intent on the next BG launch.
        }
      }
      current = next;
      return true;
    },
  };
  let result: IResult | undefined;
  const inspect = async ({ taskId, revision }: ITarget) => {
    const task = readTask();
    const expected =
      task?.type === EPendingInstallTaskType.appInstall
        ? `appShell:${task.targetAppVersion}:direct`
        : `jsbundle:${task?.targetAppVersion}:${task?.targetBundleVersion === '0' ? 'builtin' : task?.targetBundleVersion}`;
    const outcome =
      Event[
        Machine.rules.QueueProbe({
          same: task?.taskId === taskId && task.revision === revision,
          valid:
            !!task &&
            task.status === EPendingInstallTaskStatus.pending &&
            task.expiresAt > Date.now() &&
            expected === taskId,
        })
      ];
    result = outcome;
    return outcome;
  };
  const requireAction = <T>(action: T | undefined) => {
    if (!action) throw new OneKeyLocalError('Invalid queue checkpoint');
    return action;
  };
  const readyOwner = createOwner(
    State.Ready,
    Event.DispatchReady,
    storage,
    ({ data }) => ({
      onReadReadyMode: async (step) => {
        const mode = await requireAction(ready).onReadReadyMode(step);
        if (
          mode === Event.Manual ||
          mode === Event.Force ||
          mode === Event.Replaced
        )
          result = mode;
        return mode;
      },
      onQueueTarget: async (step) => {
        const value = await requireAction(ready).onQueueTarget(step);
        result = value;
        return value;
      },
      onQueueRollback: async (step) => {
        const value = await requireAction(ready).onQueueRollback(step);
        result = value;
        return value;
      },
      onShowReady: (step) => requireAction(ready).onShowReady(step),
      onShowForcedReady: (step) => requireAction(ready).onShowForcedReady(step),
      onRetire: (step) => requireAction(ready).onRetire(step),
      onInspectRollback: () => inspect(data),
      onInspectQueue: () => inspect(data),
    }),
  );
  const builtinOwner = createOwner(
    State.Recovery,
    Event.Check,
    storage,
    ({ data }) => ({
      onQueueBuiltin: async (step) => {
        const value = await requireAction(builtin).onQueueBuiltin(step);
        result = value;
        return value;
      },
      onInspectBuiltin: () => inspect(data),
    }),
  );
  if (current) {
    const saved = current;
    await (saved.seed === 'Ready' ? readyOwner : builtinOwner).resume();
    if (
      !target ||
      (saved.data.taskId === target.taskId &&
        saved.data.revision === target.revision)
    )
      return result;
    current = null;
  }
  if (target) {
    await (ready ? readyOwner : builtinOwner).send(generateUUID(), target);
    return requireAction(result);
  }
  return undefined;
}

export const recoverUpdateQueue = () => exclusive(() => run());
export const dispatchReady = (target: ITarget, actions: IReady) =>
  exclusive(async () => {
    const result = await run(target, actions);
    if (result === undefined)
      throw new OneKeyLocalError('Invalid queue checkpoint');
    return result;
  });
export const queueBuiltin = (target: ITarget, actions: IBuiltin) =>
  exclusive(() => run(target, undefined, actions));
