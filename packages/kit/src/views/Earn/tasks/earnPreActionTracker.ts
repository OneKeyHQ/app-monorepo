import type { IPreActionsLifecycleEvent } from '@onekeyhq/shared/src/routes/signatureConfirm';

export function createEarnPreActionTracker() {
  const attempts = new Map<string, IPreActionsLifecycleEvent['status']>();
  let awaitingLifecycle = false;
  let preSendTxObserved = false;

  return {
    guardPassed() {
      awaitingLifecycle = true;
    },
    record({ attemptId, status }: IPreActionsLifecycleEvent) {
      const current = attempts.get(attemptId);
      if (status === 'started') awaitingLifecycle = false;
      if (status === 'noSideEffect' && current !== 'started') return false;
      if (current === undefined || current === 'started') {
        attempts.set(attemptId, status);
        return status === 'noSideEffect';
      }
      return false;
    },
    beforeSend(params?: { preSendTx?: { txid: string } }) {
      if (params) awaitingLifecycle = false;
      if (params?.preSendTx) preSendTxObserved = true;
    },
    get hasRunningAttempt() {
      return [...attempts.values()].includes('started');
    },
    get mayHaveSideEffects() {
      return (
        awaitingLifecycle ||
        preSendTxObserved ||
        [...attempts.values()].some((status) => status !== 'noSideEffect')
      );
    },
  };
}
