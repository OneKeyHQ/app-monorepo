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

async function waitForReceipt<T>(
  promise: Promise<T>,
  onTimeout: () => void,
): Promise<T> {
  const expired = Promise.withResolvers<never>();
  const deadline = setTimeout(() => {
    onTimeout();
    expired.reject(
      new DOMException('Deep link recovery timed out', 'TimeoutError'),
    );
  }, ATTEMPT_TIMEOUT_MS);
  try {
    return await Promise.race([promise, expired.promise]);
  } finally {
    clearTimeout(deadline);
  }
}

type IResetBegin = {
  operationId: string;
  legacy: boolean;
  confirmed: boolean;
  pending?: Promise<void>;
};

function isCutoff(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function createDeepLinkStartup(
  ipc: Pick<IpcRenderer, 'invoke' | 'send'>,
  discardThrough: (cutoff: number) => void,
) {
  const documentWaiters = new Set<(id: number) => void>();
  let documentId: number | undefined;
  let waitingForResetDocument = false;
  let documentWaitDiagnostic: 'sent' | 'failed' | undefined;
  let checked = false;
  let bootSucceeded = false;
  let resetRevision = 0;
  let resetBegin: IResetBegin | undefined;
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
  const isolationPending = () => resetBegin?.confirmed === false;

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
      return waitForReceipt(promise, () => {
        failure = 'timeout';
      });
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
      if (read.revision !== resetRevision || isolationPending()) return false;
      if (!explicitResetLifecycle) {
        fallbackOperationId ??= operationId ?? undefined;
      }
      const cutoff: unknown = await wait(
        ipc.invoke(ipcMessageKeys.BOOT_DEEP_LINKS_READY, id, operationId),
        () => 'handshake',
      );
      if (
        id !== documentId ||
        read.revision !== resetRevision ||
        isolationPending()
      ) {
        return false;
      }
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
        if (id !== documentId || revision !== resetRevision) return false;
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
    if (!checked && !isolationPending() && !(await checkStartup(id))) {
      return !isolationPending();
    }
    if (
      bootSucceeded &&
      fallbackOperationId &&
      !releaseOperationId &&
      !isolationPending()
    ) {
      retry = !(await release(id, fallbackOperationId, true));
    }
    return retry;
  }

  function requestDocument() {
    if (documentId !== undefined) return;
    try {
      ipc.send(ipcMessageKeys.BOOT_DOCUMENT_REQUEST);
    } catch {
      // The document wait remains bounded if the frame is already gone.
    }
  }

  function requestRecovery() {
    if (documentId === undefined) {
      requestDocument();
      return;
    }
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

  async function waitForDocument() {
    const connection = Promise.withResolvers<number>();
    documentWaiters.add(connection.resolve);
    try {
      return await waitForReceipt(connection.promise, () => {
        if (!documentWaitDiagnostic) {
          try {
            ipc.send(ipcMessageKeys.BOOT_RESET_DOCUMENT_WAIT_TIMEOUT);
            documentWaitDiagnostic = 'sent';
          } catch {
            documentWaitDiagnostic = 'failed';
          }
        }
        requestDocument();
      });
    } finally {
      documentWaiters.delete(connection.resolve);
    }
  }

  async function isolateReset(begin: IResetBegin) {
    const id = documentId ?? (await waitForDocument());
    const isCurrent = () => resetBegin === begin && documentId === id;
    const checkCurrent = () => {
      if (!isCurrent()) {
        throw new DOMException(
          'Deep link isolation was superseded',
          'InvalidStateError',
        );
      }
    };
    checkCurrent();
    report('reset-begin', 'isolation-begin', 'requested');

    let failure: IDeepLinkDiagnosticReason = 'failed';
    let cutoff: unknown;
    try {
      const receipt = ipc.invoke(
        ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
        id,
        begin.operationId,
        true,
      );
      // A response can still invalidate cached deliveries after the caller
      // times out. Only the current attempt can apply its cutoff.
      cutoff = await waitForReceipt(
        receipt.then((value: unknown) => {
          if (isCurrent() && isCutoff(value)) discardThrough(value);
          return value;
        }),
        () => {
          failure = 'timeout';
        },
      );
    } catch (error) {
      if (isCurrent()) report('reset-begin', 'isolation-begin', failure);
      throw error;
    }
    checkCurrent();
    if (!isCutoff(cutoff)) {
      report('reset-begin', 'isolation-begin', 'missing-receipt');
      throw new DOMException(
        'Deep link isolation was not confirmed',
        'InvalidStateError',
      );
    }
    begin.confirmed = true;
    explicitResetLifecycle = !begin.legacy;
    fallbackOperationId = begin.legacy ? begin.operationId : undefined;
    report('reset-begin', 'isolation-begin', 'isolated');
    if (!checked) requestRecovery();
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
      if (waitingForResetDocument) {
        if (documentWaitDiagnostic === 'failed') {
          report('reset-begin', 'document-connect', 'timeout');
        }
        report('reset-begin', 'document-connect', 'ready');
        waitingForResetDocument = false;
        documentWaitDiagnostic = undefined;
      }
      for (const connect of documentWaiters) connect(id);
      documentWaiters.clear();
      requestRecovery();
    },
    requestRecovery,
    requestDocument,
    bootSuccess() {
      bootSucceeded = true;
      if (!working) requestRecovery();
    },
    beginReset(operationId: string, legacy = false) {
      if (
        resetBegin?.operationId === operationId &&
        resetBegin.legacy === legacy &&
        resetBegin.pending
      ) {
        return resetBegin.pending;
      }
      const retryConnection =
        documentId === undefined && waitingForResetDocument;
      if (documentId === undefined) waitingForResetDocument = true;
      resetRevision += 1;
      if (releaseOperationId === operationId) releaseOperationId = undefined;
      const begin: IResetBegin = { operationId, legacy, confirmed: false };
      resetBegin = begin;
      begin.pending = isolateReset(begin).finally(() => {
        begin.pending = undefined;
      });
      if (retryConnection) requestDocument();
      return begin.pending;
    },
    finishReset(operationId: string) {
      if (
        resetBegin &&
        (isolationPending() || resetBegin.operationId !== operationId)
      )
        return;
      resetRevision += 1;
      releaseOperationId = operationId;
      requestRecovery();
    },
    acceptsLinks: () => checked && !isolationPending(),
  };
}
