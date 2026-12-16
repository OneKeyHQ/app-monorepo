import { ipcMessageKeys } from '../config';

import type { createDeepLinkHandler } from './deepLinkHandler';
import type {
  IpcMainEvent,
  IpcMainInvokeEvent,
  WebContents,
  WebFrameMain,
} from 'electron';

const checks = [
  'startup',
  'legacy-recheck',
  'reset-release',
  'reset-begin',
] as const;
const stages = [
  'marker-open',
  'marker-read',
  'marker-validation',
  'handshake',
  'isolation-release',
  'document-connect',
  'isolation-begin',
] as const;
const reasons = [
  'failed',
  'timeout',
  'missing-receipt',
  'retry',
  'ready',
  'marker-present',
  'released',
  'superseded',
  'requested',
  'isolated',
] as const;
const outcomes = [
  'ready',
  'marker-present',
  'released',
  'superseded',
  'requested',
  'isolated',
];
const DIAGNOSTIC_REPEAT_INTERVAL_MS = 1000;

export type IDeepLinkDiagnosticCheck = (typeof checks)[number];
export type IDeepLinkDiagnosticStage = (typeof stages)[number];
export type IDeepLinkDiagnosticReason = (typeof reasons)[number];
export type ILogDeepLinkDiagnostic = (
  level: 'info' | 'warn',
  details: {
    check: IDeepLinkDiagnosticCheck;
    stage: IDeepLinkDiagnosticStage;
    reason: IDeepLinkDiagnosticReason;
    fallback: 'delivery-blocked' | 'delivery-enabled' | 'reset-isolated';
  },
) => void;

function isAllowed<T>(values: readonly T[], value: unknown): value is T {
  return values.some((allowed) => allowed === value);
}

function isOperationId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function registerDeepLinkBootIpc({
  contents,
  isTrustedSender,
  getDocumentId,
  isOta,
  setResetPromptWaiting,
  setDeliveryReady,
  isDeliveryReady,
  deepLinks,
  logDiagnostic,
}: {
  contents: WebContents;
  isTrustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  getDocumentId: () => number | undefined;
  isOta: boolean;
  setResetPromptWaiting: (documentId: number, waiting: unknown) => void;
  setDeliveryReady: () => void;
  isDeliveryReady: () => boolean;
  deepLinks: ReturnType<typeof createDeepLinkHandler>;
  logDiagnostic: ILogDeepLinkDiagnostic;
}) {
  let prepared: { documentId: number; operationId: string | null } | undefined;
  let diagnosticDocumentId: number | undefined;
  let documentWaitReported = false;
  const lastDiagnosticAttempts = new Map<string, number>();
  const isCurrent = (
    event: IpcMainEvent | IpcMainInvokeEvent,
    documentId: unknown,
  ): documentId is number =>
    typeof documentId === 'number' &&
    documentId === getDocumentId() &&
    event.sender === contents &&
    isTrustedSender(event);

  function sendDocumentReady(frame: WebFrameMain) {
    const documentId = getDocumentId();
    if (documentId === undefined) return;
    frame.send(
      ipcMessageKeys.BOOT_DOCUMENT_READY,
      documentId,
      isOta,
      deepLinks.getResetOperationId(),
      deepLinks.getResetCutoff(),
    );
  }

  contents.ipc.on(
    ipcMessageKeys.BOOT_DOCUMENT_REQUEST,
    (event, ...args: unknown[]) => {
      if (
        args.length === 0 &&
        event.sender === contents &&
        isTrustedSender(event) &&
        event.senderFrame
      ) {
        sendDocumentReady(event.senderFrame);
      }
    },
  );
  contents.ipc.on(
    ipcMessageKeys.BOOT_RESET_PROMPT_WAITING,
    (event, documentId: unknown, waiting: unknown) => {
      if (isCurrent(event, documentId)) {
        setResetPromptWaiting(documentId, waiting);
      }
    },
  );

  function reportDiagnostic(
    check: IDeepLinkDiagnosticCheck,
    stage: IDeepLinkDiagnosticStage,
    reason: IDeepLinkDiagnosticReason,
  ) {
    try {
      let fallback: Parameters<ILogDeepLinkDiagnostic>[1]['fallback'] =
        'delivery-blocked';
      if (deepLinks.getResetOperationId()) {
        fallback = 'reset-isolated';
      } else if (isDeliveryReady()) {
        fallback = 'delivery-enabled';
      }
      const key = [check, stage, reason, fallback].join('/');
      const now = performance.now();
      const lastAttempt = lastDiagnosticAttempts.get(key);
      if (
        lastAttempt !== undefined &&
        now - lastAttempt < DIAGNOSTIC_REPEAT_INTERVAL_MS
      )
        return;
      const level = outcomes.some((outcome) => outcome === reason)
        ? 'info'
        : 'warn';
      logDiagnostic(level, { check, stage, reason, fallback });
      // The logger can silently drop messages. Bound repeats per document
      // without treating a return from the logger as a write receipt.
      lastDiagnosticAttempts.set(key, now);
    } catch {
      // Logging is best-effort and must not interrupt the wallet.
    }
  }

  contents.on('did-navigate', () => {
    documentWaitReported = false;
    lastDiagnosticAttempts.clear();
  });
  // The preload can be waiting even after main has assigned a document ID.
  // Accept only this fixed warning from the current committed wallet frame.
  contents.ipc.on(
    ipcMessageKeys.BOOT_RESET_DOCUMENT_WAIT_TIMEOUT,
    (event, ...args: unknown[]) => {
      if (
        args.length !== 0 ||
        documentWaitReported ||
        (prepared && prepared.documentId === getDocumentId()) ||
        event.sender !== contents ||
        !isTrustedSender(event)
      ) {
        return;
      }
      documentWaitReported = true;
      reportDiagnostic('reset-begin', 'document-connect', 'timeout');
    },
  );

  contents.ipc.handle(
    ipcMessageKeys.BOOT_DEEP_LINKS_READY,
    (event, documentId: unknown, operationId: unknown) => {
      if (
        !isCurrent(event, documentId) ||
        (operationId !== null && !isOperationId(operationId))
      ) {
        return;
      }
      if (
        prepared?.documentId !== documentId ||
        (!isDeliveryReady() && prepared.operationId !== operationId)
      ) {
        if (
          isOperationId(operationId) &&
          deepLinks.beginAppReset(operationId) === undefined
        ) {
          return;
        }
        prepared = { documentId, operationId };
      }
      // Retry the receipt without repeating a reset or resending links.
      return deepLinks.getResetCutoff();
    },
  );
  contents.ipc.on(
    ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
    (event, documentId: unknown) => {
      if (isCurrent(event, documentId) && prepared?.documentId === documentId) {
        setDeliveryReady();
        deepLinks.deliver();
      }
    },
  );
  contents.ipc.handle(
    ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
    (event, documentId: unknown, operationId: unknown, active: unknown) => {
      if (
        !isCurrent(event, documentId) ||
        !isOperationId(operationId) ||
        typeof active !== 'boolean'
      ) {
        return;
      }
      if (active) return deepLinks.beginAppReset(operationId);
      const current = deepLinks.getResetOperationId();
      if (current === undefined) return deepLinks.getResetCutoff();
      if (current !== operationId) return 'superseded';
      return deepLinks.finishAppReset(operationId);
    },
  );
  contents.ipc.on(
    ipcMessageKeys.BOOT_DEEP_LINK_DIAGNOSTIC,
    (
      event,
      documentId: unknown,
      check: unknown,
      stage: unknown,
      reason: unknown,
    ) => {
      if (
        !isCurrent(event, documentId) ||
        !isAllowed(checks, check) ||
        !isAllowed(stages, stage) ||
        !isAllowed(reasons, reason)
      ) {
        return;
      }
      if (diagnosticDocumentId !== documentId) {
        diagnosticDocumentId = documentId;
        lastDiagnosticAttempts.clear();
      }
      reportDiagnostic(check, stage, reason);
    },
  );
  return sendDocumentReady;
}
