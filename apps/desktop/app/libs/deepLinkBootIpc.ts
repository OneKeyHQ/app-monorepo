import { ipcMessageKeys } from '../config';

import type { createDeepLinkHandler } from './deepLinkHandler';
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';

const checks = ['startup', 'legacy-recheck', 'reset-release'] as const;
const stages = [
  'marker-open',
  'marker-read',
  'marker-validation',
  'handshake',
  'isolation-release',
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
] as const;
const outcomes = ['ready', 'marker-present', 'released', 'superseded'];

export type IDeepLinkDiagnosticCheck = (typeof checks)[number];
export type IDeepLinkDiagnosticStage = (typeof stages)[number];
export type IDeepLinkDiagnosticReason = (typeof reasons)[number];

function isOperationId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function registerDeepLinkBootIpc({
  contents,
  isTrustedSender,
  getDocumentId,
  setDeliveryReady,
  isDeliveryReady,
  deepLinks,
  logger,
}: {
  contents: WebContents;
  isTrustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  getDocumentId: () => number | undefined;
  setDeliveryReady: () => void;
  isDeliveryReady: () => boolean;
  deepLinks: ReturnType<typeof createDeepLinkHandler>;
  logger: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
  };
}) {
  let prepared: { documentId: number; operationId: string | null } | undefined;
  let diagnosticDocumentId: number | undefined;
  const diagnostics = new Set<string>();
  const isCurrent = (
    event: IpcMainEvent | IpcMainInvokeEvent,
    documentId: unknown,
  ): documentId is number =>
    typeof documentId === 'number' &&
    documentId === getDocumentId() &&
    event.sender === contents &&
    isTrustedSender(event);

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
        !checks.some((allowed) => allowed === check) ||
        !stages.some((allowed) => allowed === stage) ||
        !reasons.some((allowed) => allowed === reason)
      ) {
        return;
      }
      if (diagnosticDocumentId !== documentId) {
        diagnosticDocumentId = documentId;
        diagnostics.clear();
      }
      try {
        let fallback = 'delivery-blocked';
        if (deepLinks.getResetOperationId()) {
          fallback = 'reset-isolated';
        } else if (isDeliveryReady()) {
          fallback = 'delivery-enabled';
        }
        const key = [check, stage, reason, fallback].join('/');
        if (diagnostics.has(key)) return;
        diagnostics.add(key);
        const log = outcomes.some((outcome) => outcome === reason)
          ? logger.info
          : logger.warn;
        log.call(logger, '[DeepLink] Startup diagnostic', {
          check,
          stage,
          reason,
          fallback,
        });
      } catch {
        // Logging is best-effort and must not interrupt the wallet.
      }
    },
  );
}
