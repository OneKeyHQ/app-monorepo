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

function actions(name?: keyof ITransferActions): ITransferActions {
  return {
    async onReadTransfer() {
      if (name === 'onKeepRetry') return Outcome.RetrySignature;
      if (name === 'onResetRetry') return Outcome.InvalidReceipt;
      return Outcome.BeginDownload;
    },
    onKeepRetry: async () => Outcome.Rechecked,
    onResetRetry: async () => Outcome.Rechecked,
    onFetchFullSignature: async () => Outcome.FullFetched,
    onVerifyFullSignature: async () => Outcome.FullSigned,
    onCheckFullPackage: async () => Outcome.PackageValid,
    onReadArtifact: async () =>
      name?.includes('Full') ? Outcome.FullOnly : Outcome.DiffEligible,
    onDownloadFull: async () => Outcome.FullDownloaded,
    onCancelAttempt: async () => Outcome.Cancelled,
    onRecordFailure: async () => Outcome.Recorded,
    onReconcileMissing: async () => Outcome.Reconciled,
    onDownloadDiff: async () => Outcome.DiffDownloaded,
    onFetchSignature: async () => Outcome.Fetched,
    onVerifySignature: async () => Outcome.SignatureValid,
    async onCheckPackage() {
      switch (name) {
        case 'onDisableDiff':
          return Outcome.DiffMissing;
        case 'onReconcileMissing':
          return Outcome.Missing;
        case 'onCancelAttempt':
          return Outcome.Cancelled;
        case 'onRecordFailure':
          return Outcome.Rejected;
        default:
          return Outcome.PackageValid;
      }
    },
    onPrepareTarget: async () => Outcome.Published,
    onDisableDiff: async () => Outcome.Marked,
  };
}

const retry = {
  onReadTransfer: State.CheckLater,
  onReadArtifact: State.CheckLater,
  onKeepRetry: State.Stopped,
  onResetRetry: State.CheckLater,
  onFetchFullSignature: State.RetryFetch,
  onVerifyFullSignature: State.RetryVerify,
  onCheckFullPackage: State.RetryPackage,
  onDownloadFull: State.RetryDownload,
  onCancelAttempt: State.Stopped,
  onRecordFailure: State.Stopped,
  onReconcileMissing: State.CheckLater,
  onDownloadDiff: State.RetryDownload,
  onFetchSignature: State.RetryFetch,
  onVerifySignature: State.RetryVerify,
  onCheckPackage: State.RetryPackage,
  onPrepareTarget: State.RetryPackage,
  onDisableDiff: State.CheckLater,
} satisfies Record<keyof ITransferActions, State>;

describe.each(Object.keys(retry) as (keyof ITransferActions)[])(
  '%s',
  (name) => {
    test.each([
      [EUpdateErrorCode.securityRejected, Outcome.Rejected, State.Stopped],
      [EUpdateErrorCode.storageError, Outcome.ActionFailed, State.Stopped],
      [
        EUpdateErrorCode.cancelled,
        Outcome.Cancelled,
        [
          'onReadTransfer',
          'onResetRetry',
          'onReadArtifact',
          'onRecordFailure',
          'onKeepRetry',
        ].includes(name)
          ? State.Stopped
          : State.Paused,
      ],
      [EUpdateErrorCode.timeout, Outcome.Transient, retry[name]],
    ] as const)(
      'handles a rejected promise with %s',
      async (code, outcome, state) => {
        const bindings = actions(name);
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
      const bindings = actions(name);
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

test('a full-only request rejects an incremental receipt before fetching signatures', async () => {
  const a = actions('onDownloadFull');
  a.onDownloadFull = jest.fn().mockResolvedValue(Outcome.DiffDownloaded);
  await expect(runTransferMachine(a)).rejects.toThrow('InvalidInput');
});
test('a full-only verification cannot trigger incremental recovery', async () => {
  const a = actions('onDownloadFull');
  a.onVerifyFullSignature = jest.fn().mockResolvedValue(Outcome.DiffMissing);
  await expect(runTransferMachine(a)).rejects.toThrow('InvalidInput');
});

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAppUpdate: {
      runUpdateStep: jest
        .requireActual<
          typeof import('@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions')
        >(
          '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions',
        )
        .createCommandHost(),
    },
  },
}));
