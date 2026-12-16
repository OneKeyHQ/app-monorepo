import {
  APP_RESET_CONTROL_NAME,
  APP_RESET_CONTROL_STORE,
  APP_RESET_PENDING_KEY,
} from '@onekeyhq/shared/src/consts/appResetConsts';

import { ipcMessageKeys } from '../config';

import type {
  IDeepLinkDiagnosticCheck,
  IDeepLinkDiagnosticReason,
  IDeepLinkDiagnosticStage,
} from './deepLinkBootIpc';
import type { IpcRenderer } from 'electron';

const ATTEMPT_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 5000;

function readResetMarkerId() {
  let stage: IDeepLinkDiagnosticStage = 'marker-open';
  const promise = new Promise<string | null>((resolve, reject) => {
    const open = indexedDB.open(APP_RESET_CONTROL_NAME);
    let missingDatabase = false;
    open.onupgradeneeded = (event) => {
      // Leave schema creation to appResetState on a fresh profile.
      missingDatabase = event.oldVersion === 0;
      open.transaction?.abort();
    };
    open.onerror = () => {
      if (missingDatabase && open.error?.name === 'AbortError') {
        resolve(null);
      } else {
        reject(open.error);
      }
    };
    open.onsuccess = () => {
      stage = 'marker-read';
      const db = open.result;
      try {
        const marker = db
          .transaction(APP_RESET_CONTROL_STORE)
          .objectStore(APP_RESET_CONTROL_STORE)
          .get(APP_RESET_PENDING_KEY);
        marker.onsuccess = () => {
          const value = marker.result as { operationId?: unknown } | undefined;
          if (value === undefined) {
            resolve(null);
          } else if (
            typeof value?.operationId === 'string' &&
            value.operationId
          ) {
            resolve(value.operationId);
          } else {
            stage = 'marker-validation';
            reject(new Error('Invalid app reset marker'));
          }
        };
        marker.onerror = () => reject(marker.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
  return { promise, getStage: () => stage };
}

function isCutoff(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function createDeepLinkStartup(
  ipc: Pick<IpcRenderer, 'invoke' | 'send'>,
  discardThrough: (cutoff: number) => void,
) {
  const connectedDocument = Promise.withResolvers<number>();
  let documentId: number | undefined;
  let resetDocumentWaitStarted: number | undefined;
  let checked = false;
  let bootSucceeded = false;
  let resetRevision = 0;
  let starting = 0;
  let explicitResetLifecycle = false;
  let fallbackOperationId: string | undefined;
  let releaseOperationId: string | undefined;
  let markerRead:
    | (ReturnType<typeof readResetMarkerId> & { revision: number })
    | undefined;
  let working = false;
  let requested = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failedChecks = new Set<IDeepLinkDiagnosticCheck>();

  function getMarkerRead() {
    // A hung IndexedDB request cannot be canceled. Reuse it on retries until
    // it settles or a reset transition makes its snapshot obsolete.
    if (markerRead?.revision === resetRevision) return markerRead;
    const read = { ...readResetMarkerId(), revision: resetRevision };
    markerRead = read;
    const clear = () => {
      if (markerRead === read) markerRead = undefined;
    };
    void read.promise.then(clear, clear);
    return read;
  }

  function report(
    check: IDeepLinkDiagnosticCheck,
    stage: IDeepLinkDiagnosticStage,
    reason: IDeepLinkDiagnosticReason,
  ) {
    try {
      ipc.send(
        ipcMessageKeys.BOOT_DEEP_LINK_DIAGNOSTIC,
        documentId,
        check,
        stage,
        reason,
      );
    } catch {
      // Diagnostic IPC must not affect startup or reset isolation.
    }
  }

  async function attempt(
    check: IDeepLinkDiagnosticCheck,
    run: (
      wait: <T>(
        promise: Promise<T>,
        getStage: () => IDeepLinkDiagnosticStage,
      ) => Promise<T>,
      reportOutcome: (reason: IDeepLinkDiagnosticReason) => void,
    ) => Promise<boolean>,
  ) {
    let stage: () => IDeepLinkDiagnosticStage = () => 'marker-open';
    let failure: IDeepLinkDiagnosticReason = 'failed';
    let retry = failedChecks.delete(check);
    const reportOutcome = (reason: IDeepLinkDiagnosticReason) => {
      report(check, stage(), reason);
    };
    const wait = async <T>(
      promise: Promise<T>,
      getStage: () => IDeepLinkDiagnosticStage,
    ) => {
      stage = getStage;
      if (retry) {
        retry = false;
        reportOutcome('retry');
      }
      const expired = Promise.withResolvers<never>();
      const deadline = setTimeout(() => {
        failure = 'timeout';
        expired.reject(new Error('Deep link recovery timed out'));
      }, ATTEMPT_TIMEOUT_MS);
      try {
        return await Promise.race([promise, expired.promise]);
      } finally {
        clearTimeout(deadline);
      }
    };
    try {
      if (await run(wait, reportOutcome)) return true;
    } catch {
      reportOutcome(failure);
    }
    failedChecks.add(check);
    return false;
  }

  function checkStartup(id: number) {
    return attempt('startup', async (wait, outcome) => {
      const read = getMarkerRead();
      const operationId = await wait(read.promise, read.getStage);
      if (read.revision !== resetRevision) return false;
      if (!explicitResetLifecycle) {
        fallbackOperationId ??= operationId ?? undefined;
      }
      const cutoff: unknown = await wait(
        ipc.invoke(ipcMessageKeys.BOOT_DEEP_LINKS_READY, id, operationId),
        () => 'handshake',
      );
      if (!isCutoff(cutoff)) {
        outcome('missing-receipt');
        return false;
      }
      discardThrough(cutoff);
      // Main waits for this acknowledgement before sending queued links.
      ipc.send(ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED, id);
      checked = true;
      outcome('ready');
      return true;
    });
  }

  function release(id: number, operationId: string, recheck: boolean) {
    const revision = resetRevision;
    return attempt(
      recheck ? 'legacy-recheck' : 'reset-release',
      async (wait, outcome) => {
        if (recheck) {
          const read = getMarkerRead();
          const marker = await wait(read.promise, read.getStage);
          if (
            revision !== resetRevision ||
            fallbackOperationId !== operationId
          ) {
            return true;
          }
          if (marker !== null) {
            outcome('marker-present');
            return true;
          }
        }
        const cutoff: unknown = await wait(
          ipc.invoke(
            ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
            id,
            operationId,
            false,
          ),
          () => 'isolation-release',
        );
        if (isCutoff(cutoff)) {
          discardThrough(cutoff);
          outcome('released');
        } else if (cutoff === 'superseded') {
          outcome('superseded');
        } else {
          outcome('missing-receipt');
          return false;
        }
        if (revision === resetRevision && fallbackOperationId === operationId) {
          fallbackOperationId = undefined;
        }
        if (releaseOperationId === operationId) releaseOperationId = undefined;
        return true;
      },
    );
  }

  async function recover(id: number) {
    let retry = false;
    if (releaseOperationId) {
      retry = !(await release(id, releaseOperationId, false));
    }
    if (!checked && !(await checkStartup(id))) return true;
    if (
      bootSucceeded &&
      fallbackOperationId &&
      !releaseOperationId &&
      !starting
    ) {
      retry = !(await release(id, fallbackOperationId, true));
    }
    return retry;
  }

  function requestRecovery() {
    if (documentId === undefined) return;
    if (working) {
      requested = true;
      return;
    }
    clearTimeout(timer);
    working = true;
    void recover(documentId).then((retry) => {
      working = false;
      if (requested) {
        requested = false;
        requestRecovery();
      } else if (retry) {
        timer = setTimeout(requestRecovery, RETRY_DELAY_MS);
      }
    });
  }

  return {
    connect(
      id: number,
      inheritedOperationId: string | undefined,
      cutoff: number,
    ) {
      documentId = id;
      fallbackOperationId = inheritedOperationId;
      discardThrough(cutoff);
      // Only a connected document can report diagnostics on this channel.
      if (resetDocumentWaitStarted !== undefined) {
        if (
          performance.now() - resetDocumentWaitStarted >=
          ATTEMPT_TIMEOUT_MS
        ) {
          report('reset-begin', 'document-connect', 'timeout');
        }
        report('reset-begin', 'document-connect', 'ready');
        resetDocumentWaitStarted = undefined;
      }
      connectedDocument.resolve(id);
      requestRecovery();
    },
    requestRecovery,
    bootSuccess() {
      bootSucceeded = true;
      if (!working) requestRecovery();
    },
    async beginReset(operationId: string, legacy = false) {
      starting += 1;
      try {
        if (documentId === undefined) {
          resetDocumentWaitStarted ??= performance.now();
        }
        const id = await connectedDocument.promise;
        resetRevision += 1;
        report('reset-begin', 'isolation-begin', 'requested');
        // Observe a stuck request without starting another reset or releasing
        // the gate. A late receipt still governs the delivery cutoff.
        const deadline = setTimeout(() => {
          report('reset-begin', 'isolation-begin', 'timeout');
        }, ATTEMPT_TIMEOUT_MS);
        let cutoff: unknown;
        try {
          cutoff = await ipc.invoke(
            ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
            id,
            operationId,
            true,
          );
        } catch (error) {
          report('reset-begin', 'isolation-begin', 'failed');
          throw error;
        } finally {
          clearTimeout(deadline);
        }
        if (!isCutoff(cutoff)) {
          report('reset-begin', 'isolation-begin', 'missing-receipt');
          throw new DOMException(
            'Deep link isolation was not confirmed',
            'InvalidStateError',
          );
        }
        discardThrough(cutoff);
        explicitResetLifecycle = !legacy;
        fallbackOperationId = legacy ? operationId : undefined;
        report('reset-begin', 'isolation-begin', 'isolated');
      } finally {
        starting -= 1;
      }
    },
    finishReset(operationId: string) {
      resetRevision += 1;
      releaseOperationId = operationId;
      requestRecovery();
    },
    acceptsLinks: () => checked && starting === 0,
  };
}
