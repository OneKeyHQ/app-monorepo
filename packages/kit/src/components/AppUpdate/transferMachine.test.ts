import {
  Event as Outcome,
  State,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EUpdateErrorCode,
  createUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import { failureOutcome, runTransferMachine } from './transferMachine';

type ITransferActions = Parameters<typeof runTransferMachine>[0];

function actions(diffMissing = false): ITransferActions {
  return {
    onReadTransfer: async () => Outcome.BeginDownload,
    onReadArtifact: async () => Outcome.DiffEligible,
    onDownloadPackage: async () => Outcome.DiffDownloaded,
    onFetchSignature: async () => Outcome.Fetched,
    onVerifySignature: async () => Outcome.SignatureValid,
    onCheckPackage: async () =>
      diffMissing ? Outcome.DiffMissing : Outcome.PackageValid,
    onPrepareTarget: async () => Outcome.Published,
    onDisableDiff: async () => Outcome.Marked,
  };
}

const retry = {
  onReadTransfer: State.CheckLater,
  onReadArtifact: State.CheckLater,
  onDownloadPackage: State.RetryDownload,
  onFetchSignature: State.RetryFetch,
  onVerifySignature: State.RetryVerify,
  onCheckPackage: State.RetryPackage,
  onPrepareTarget: State.RetryPrepare,
  onDisableDiff: State.CheckLater,
} satisfies Record<keyof ITransferActions, State>;

describe.each(Object.keys(retry) as (keyof ITransferActions)[])(
  '%s',
  (name) => {
    test.each([
      [EUpdateErrorCode.securityRejected, Outcome.Rejected, State.Stopped],
      [EUpdateErrorCode.storageError, Outcome.ActionFailed, State.Stopped],
      [EUpdateErrorCode.cancelled, Outcome.Cancelled, State.Paused],
      [EUpdateErrorCode.timeout, Outcome.Transient, retry[name]],
    ] as const)(
      'handles a rejected promise with %s',
      async (code, outcome, state) => {
        const bindings = actions(name === 'onDisableDiff');
        const error = { code, step: 'download' as const };
        expect(failureOutcome(error)).toBe(outcome);
        const fail = jest.fn(async (): Promise<never> => {
          throw createUpdateError(error);
        });
        bindings[name] = fail;
        await expect(runTransferMachine(bindings)).resolves.toBe(state);
        expect(fail).toHaveBeenCalledTimes(1);
      },
    );

    test('a synchronous host error stops this transaction', async () => {
      const bindings = actions(name === 'onDisableDiff');
      bindings[name] = () => {
        throw new TypeError('bad host response');
      };
      await expect(runTransferMachine(bindings)).resolves.toBe(State.Stopped);
    });
  },
);

test('the generated runtime still rejects an out-of-contract host return', async () => {
  const bindings = actions();
  bindings.onVerifySignature = jest.fn().mockResolvedValue(Outcome.Published);
  await expect(runTransferMachine(bindings)).rejects.toThrow('InvalidInput');
});
