import { isTaskAccountCurrent } from '@onekeyhq/kit/src/views/Earn/tasks/taskAccount';

import { depositTaskRegistry } from './registry';

import type { IDepositTask } from './state';

export function canDiscardDetachedSetup(task: IDepositTask) {
  const deposit = task.steps.at(-1);
  const setup = task.steps.slice(0, -1);
  // Only preparation failures with no earlier confirmation are marked safe.
  // Other before-send failures may still receive a late broadcast.
  const preparationFailed = (step: IDepositTask['steps'][number]) =>
    step.status.type === 'failed' &&
    step.status.stage === 'beforeSend' &&
    step.status.preparationFailed === true;
  const neverAttemptedOrPreparedOnly = (step: IDepositTask['steps'][number]) =>
    !step.attemptId || step.preparationOnly === true;
  return Boolean(
    !task.recording &&
    deposit?.kind === 'deposit' &&
    (((deposit.status.type === 'waiting' || deposit.status.type === 'ready') &&
      neverAttemptedOrPreparedOnly(deposit)) ||
      deposit.status.type === 'cancelled' ||
      preparationFailed(deposit)) &&
    setup.some((step) => step.status.type === 'succeeded') &&
    setup.every(
      (step) =>
        ((step.status.type === 'waiting' || step.status.type === 'ready') &&
          neverAttemptedOrPreparedOnly(step)) ||
        ['succeeded', 'skipped', 'cancelled'].includes(step.status.type) ||
        preparationFailed(step),
    ),
  );
}

export async function discardDetachedSetup({
  ownerKey,
  task,
  canDiscard,
}: {
  ownerKey: string;
  task: IDepositTask;
  canDiscard: () => boolean;
}) {
  const entry = depositTaskRegistry.find(ownerKey);
  if (
    !entry ||
    !entry.detached ||
    entry.state.getTask() !== task ||
    !canDiscard() ||
    !canDiscardDetachedSetup(task)
  )
    return false;
  let accountMatches = false;
  try {
    accountMatches = await isTaskAccountCurrent(task.identity);
  } catch {
    return false;
  }
  if (
    !accountMatches ||
    !canDiscard() ||
    depositTaskRegistry.find(ownerKey) !== entry ||
    !entry.detached ||
    entry.state.getTask() !== task ||
    !canDiscardDetachedSetup(task)
  )
    return false;
  return depositTaskRegistry.release(ownerKey, entry.token);
}

export function hasRecording(task: IDepositTask | undefined) {
  const deposit = task?.steps.at(-1);
  return Boolean(
    task?.recording?.txid &&
    deposit?.kind === 'deposit' &&
    deposit.status.type === 'handedOff' &&
    deposit.status.txid === task.recording.txid,
  );
}

export function canFinishRecording(
  status: string,
  allowRemoteUnknown: boolean,
) {
  return (
    ['succeeded', 'superseded', 'notTracked'].includes(status) ||
    (allowRemoteUnknown && status === 'remoteUnknown')
  );
}
