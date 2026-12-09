import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppState } from 'react-native';

import type {
  IDeviceTimeGetResult,
  IDeviceTimeSyncResult,
  ITotpAccountImportPayload,
  ITotpDeviceStatus,
  ITotpExportMetadataAccount,
  ITotpExportResult,
  ITotpImportResult,
} from '@onekeyhq/kit-bg/src/services/ServiceHardware/ServiceHardwareTotpManager';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { classifyTotpHardwareError } from '@onekeyhq/shared/src/hardware/totpErrors';
import type { ITotpHardwareErrorInfo } from '@onekeyhq/shared/src/hardware/totpErrors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import {
  MAX_EXPORT_QR_URI_BYTES,
  TOTP_DEFAULT_MAX_ACCOUNTS,
  TOTP_DEFAULT_PERIOD,
  encodeGoogleAuthenticatorMigrationUris,
  estimateExportQrBudget,
  measureExportQrUriBytes,
  parseTotpMigrationQr,
  wipeParsedTotpAccounts,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import type {
  IExportQrBudgetEstimate,
  IParsedTotpAccount,
  ITotpExportSecretPayload,
  ITotpQrParseErrorCode,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';

export const EXPORT_SESSION_TTL_MS = 120_000;

const AUTHENTICATOR_SNAPSHOT_STORAGE_PREFIX =
  'onekey:device-authenticator:meta:v1:';

export type IAuthenticatorPersistedSnapshot = {
  status: ITotpDeviceStatus | null;
  statusUpdatedAt?: number | null;
  deviceTime: IDeviceTimeGetResult | null;
  deviceTimeUpdatedAt?: number | null;
  updatedAt: number;
};

export type IAuthenticatorSnapshotStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

function getSnapshotStorageKey(connectId: string): string {
  return `${AUTHENTICATOR_SNAPSHOT_STORAGE_PREFIX}${connectId.trim().toLowerCase()}`;
}

function parsePersistedSnapshot(
  raw: string | null,
): IAuthenticatorPersistedSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<IAuthenticatorPersistedSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;

    let status: ITotpDeviceStatus | null = null;
    if (
      parsed.status &&
      typeof parsed.status === 'object' &&
      typeof parsed.status.usedCount === 'number' &&
      typeof parsed.status.maxCount === 'number' &&
      parsed.status.maxCount > 0
    ) {
      const usedCount = Math.max(0, Math.floor(parsed.status.usedCount));
      const maxCount = Math.max(1, Math.floor(parsed.status.maxCount));
      const remainingCount = Math.max(0, maxCount - usedCount);
      status = {
        usedCount,
        maxCount,
        remainingCount,
        isFull: remainingCount === 0,
      };
    }

    let deviceTime: IDeviceTimeGetResult | null = null;
    if (
      parsed.deviceTime &&
      typeof parsed.deviceTime === 'object' &&
      typeof parsed.deviceTime.unixSecond === 'number' &&
      typeof parsed.deviceTime.lastSyncSecond === 'number' &&
      typeof parsed.deviceTime.hasSynced === 'boolean'
    ) {
      deviceTime = {
        unixSecond: parsed.deviceTime.unixSecond,
        lastSyncSecond: parsed.deviceTime.lastSyncSecond,
        hasSynced: parsed.deviceTime.hasSynced,
      };
    }

    if (!status && !deviceTime) return null;
    const updatedAt =
      typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();
    let statusUpdatedAt: number | null = status ? updatedAt : null;
    if (typeof parsed.statusUpdatedAt === 'number') {
      statusUpdatedAt = parsed.statusUpdatedAt;
    }
    let deviceTimeUpdatedAt: number | null = deviceTime ? updatedAt : null;
    if (typeof parsed.deviceTimeUpdatedAt === 'number') {
      deviceTimeUpdatedAt = parsed.deviceTimeUpdatedAt;
    }
    return {
      status,
      statusUpdatedAt,
      deviceTime,
      deviceTimeUpdatedAt,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export type IAuthenticatorStep =
  | 'home'
  | 'import_checking'
  | 'import_full'
  | 'import_scan'
  | 'import_insufficient'
  | 'import_review'
  | 'import_confirm'
  | 'import_success'
  | 'export_confirm'
  | 'export_select'
  | 'export_generating'
  | 'export_qr'
  | 'export_expired'
  | 'sync_time_confirm'
  | 'sync_time_success'
  | 'error';

export type IExportExpiredReason = 'timeout' | 'background';

export type ITotpImportMetadataAccount = Omit<IParsedTotpAccount, 'secretHex'>;

export type IAuthenticatorHardwareClient = {
  getDeviceTotpStatus: (params: {
    connectId: string;
    timeoutMs?: number;
    interactive?: boolean;
  }) => Promise<ITotpDeviceStatus>;
  importDeviceTotpAccounts: (params: {
    connectId: string;
    accounts: ITotpAccountImportPayload[];
    timeoutMs?: number;
  }) => Promise<ITotpImportResult>;
  exportDeviceTotpAccounts: (params: {
    connectId: string;
    timeoutMs?: number;
  }) => Promise<ITotpExportResult>;
  syncDeviceTime: (params: {
    connectId: string;
    mode?: 'manual_confirm' | 'background_silent';
    timeoutMs?: number;
  }) => Promise<IDeviceTimeSyncResult>;
  getDeviceTime?: (params: {
    connectId: string;
    timeoutMs?: number;
  }) => Promise<IDeviceTimeGetResult>;
  cancel?: (connectId: string) => Promise<unknown>;
  isHardwareDeviceConnected?: (params: {
    connectId?: string;
  }) => Promise<boolean>;
};

export type IAuthenticatorInsufficientInfo = {
  requestedCount: number;
  remainingCount: number;
  usedCount: number;
  maxCount: number;
};

export type IAuthenticatorImportBatchProgress = {
  batchId: number;
  batchSize: number;
  scannedIndices: number[];
  collectedAccountCount: number;
  lastScanNotice: 'shard_added' | 'shard_duplicate' | 'batch_reset' | null;
  lastScannedIndex: number | null;
};

/**
 * Steps that are actively communicating with the hardware device.
 * Offline/local steps (scanning multi-QR shards, reviewing accounts, selecting export accounts,
 * displaying export QR codes, home, and result screens) do not depend on a live hardware link
 * and must NEVER be interrupted by transient USB/BLE disconnect events.
 */
const HARDWARE_ACTIVE_STEPS = new Set<IAuthenticatorStep>([
  'import_checking',
  'import_confirm',
  'export_confirm',
  'sync_time_confirm',
]);

/**
 * Import commit errors where the user's already-scanned accounts can be safely kept in RAM
 * so reconnecting/unlocking and tapping Retry does not force re-scanning multi-QR batches.
 */
const RECOVERABLE_IMPORT_COMMIT_ERRORS = new Set([
  'disconnected',
  'device_locked',
  'timeout',
  'busy',
  'pin_invalid',
  'main_pin_required',
]);

export type IAuthenticatorSessionState = {
  step: IAuthenticatorStep;
  loadingStatus: boolean;
  status: ITotpDeviceStatus | null;
  statusUpdatedAt: number | null;
  statusError: ITotpHardwareErrorInfo | null;
  deviceTime: IDeviceTimeGetResult | null;
  deviceTimeUpdatedAt: number | null;
  scanErrorCode: ITotpQrParseErrorCode | null;
  scanErrorMessage: string | null;
  importBatchProgress: IAuthenticatorImportBatchProgress | null;
  importSourceLabel: string;
  importAccounts: ITotpImportMetadataAccount[];
  importInsufficient: IAuthenticatorInsufficientInfo | null;
  importResult: ITotpImportResult | null;
  exportSessionActive: boolean;
  exportExpiresAt: number | null;
  exportRemainingSec: number | null;
  exportExpiredReason: IExportExpiredReason | null;
  exportAccounts: ITotpExportMetadataAccount[];
  selectedExportRecordIds: number[];
  exportQrBudget: IExportQrBudgetEstimate;
  exportValidationError: 'oversized' | 'unsupported_period' | null;
  exportQrUri: string | null;
  exportQrUris: string[];
  exportQrIndex: number;
  syncTimeResult: IDeviceTimeSyncResult | null;
  errorInfo: ITotpHardwareErrorInfo | null;
  lastAction: 'import' | 'export' | 'sync_time' | 'status' | null;
};

function wipeExportSecretRecords(
  records: ITotpExportSecretPayload[] | null | undefined,
): void {
  if (!records) return;
  for (const item of records) {
    item.secretHex = '';
  }
  records.length = 0;
}

/**
 * Pure in-memory session state machine for Pro 2 Authenticator (TOTP).
 *
 * Security invariants:
 * - Never persists scanned QR URIs, parsed secrets, exported records, or migration QR strings
 *   to disk, clipboard, logs, telemetry, or crash reports.
 * - Exported secret material from TotpExport (61804) lives strictly inside an in-memory ref
 *   with a bounded TTL and is wiped immediately on unmount, app background/lock, session
 *   expiration, cancel, completion, or hardware disconnection.
 */
export function useAuthenticatorSession({
  connectId,
  client,
  storage = appStorage,
  isAppLocked = false,
}: {
  connectId: string;
  client: IAuthenticatorHardwareClient;
  storage?: IAuthenticatorSnapshotStorage | null;
  isAppLocked?: boolean;
}) {
  const [step, setStep] = useState<IAuthenticatorStep>('home');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [status, setStatus] = useState<ITotpDeviceStatus | null>(null);
  const [statusUpdatedAt, setStatusUpdatedAt] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<ITotpHardwareErrorInfo | null>(
    null,
  );
  const [deviceTime, setDeviceTime] = useState<IDeviceTimeGetResult | null>(
    null,
  );
  const [deviceTimeUpdatedAt, setDeviceTimeUpdatedAt] = useState<number | null>(
    null,
  );
  const [scanErrorCode, setScanErrorCode] =
    useState<ITotpQrParseErrorCode | null>(null);
  const [scanErrorMessage, setScanErrorMessage] = useState<string | null>(null);
  const [importBatchProgress, setImportBatchProgress] =
    useState<IAuthenticatorImportBatchProgress | null>(null);
  const [importSourceLabel, setImportSourceLabel] = useState('');
  const [importAccounts, setImportAccounts] = useState<
    ITotpImportMetadataAccount[]
  >([]);
  const [importInsufficient, setImportInsufficient] =
    useState<IAuthenticatorInsufficientInfo | null>(null);
  const [importResult, setImportResult] = useState<ITotpImportResult | null>(
    null,
  );
  const [exportSessionActive, setExportSessionActive] = useState(false);
  const [exportExpiresAt, setExportExpiresAt] = useState<number | null>(null);
  const [exportRemainingSec, setExportRemainingSec] = useState<number | null>(
    null,
  );
  const [exportExpiredReason, setExportExpiredReason] =
    useState<IExportExpiredReason | null>(null);
  const [exportAccounts, setExportAccounts] = useState<
    ITotpExportMetadataAccount[]
  >([]);
  const [selectedExportRecordIds, setSelectedExportRecordIds] = useState<
    number[]
  >([]);
  const [exportValidationError, setExportValidationError] = useState<
    'oversized' | 'unsupported_period' | null
  >(null);
  const [exportQrUris, setExportQrUris] = useState<string[]>([]);
  const [exportQrIndex, setExportQrIndex] = useState(0);
  const [syncTimeResult, setSyncTimeResult] =
    useState<IDeviceTimeSyncResult | null>(null);
  const [errorInfo, setErrorInfo] = useState<ITotpHardwareErrorInfo | null>(
    null,
  );
  const [lastAction, setLastAction] = useState<
    'import' | 'export' | 'sync_time' | 'status' | null
  >(null);

  const importAccountsRef = useRef<IParsedTotpAccount[]>([]);
  const importBatchShardsRef = useRef<{
    batchId: number;
    batchSize: number;
    sourceLabel: string;
    shards: Map<number, IParsedTotpAccount[]>;
  } | null>(null);
  const exportedSecretsRef = useRef<ITotpExportSecretPayload[]>([]);
  const exportSessionActiveRef = useRef(false);
  const exportExpiresAtRef = useRef<number | null>(null);
  const activeStepRef = useRef<IAuthenticatorStep>('home');
  const mountedRef = useRef(true);
  const statusRef = useRef<ITotpDeviceStatus | null>(null);
  const statusUpdatedAtRef = useRef<number | null>(null);
  const deviceTimeRef = useRef<IDeviceTimeGetResult | null>(null);
  const deviceTimeUpdatedAtRef = useRef<number | null>(null);
  const storageRef = useRef<IAuthenticatorSnapshotStorage | null>(storage);
  // Monotonic token incremented whenever a flow is cancelled, reset, or superseded so
  // late-settling hardware responses cannot overwrite newer UI state or retain secrets.
  const flowGenerationRef = useRef(0);
  // Tracks the active status query promise so overlapping calls (e.g. clicking Import
  // while a manual refresh is still running) serialize instead of triggering DeviceBusy.
  const statusInFlightRef = useRef<Promise<ITotpDeviceStatus | null> | null>(
    null,
  );

  exportSessionActiveRef.current = exportSessionActive;
  exportExpiresAtRef.current = exportExpiresAt;
  activeStepRef.current = step;
  statusRef.current = status;
  statusUpdatedAtRef.current = statusUpdatedAt;
  deviceTimeRef.current = deviceTime;
  deviceTimeUpdatedAtRef.current = deviceTimeUpdatedAt;
  storageRef.current = storage;

  // Persist strictly non-sensitive aggregate metadata (capacity & clock sync state)
  // per device so reopening Authenticator never triggers automatic hardware polling.
  const persistSnapshot = useCallback(
    (patch: {
      status?: ITotpDeviceStatus | null;
      deviceTime?: IDeviceTimeGetResult | null;
    }) => {
      const now = Date.now();
      const nextStatus =
        patch.status !== undefined ? patch.status : statusRef.current;
      let nextStatusUpdatedAt = statusUpdatedAtRef.current;
      if (patch.status !== undefined) {
        nextStatusUpdatedAt = patch.status ? now : null;
      }
      const nextDeviceTime =
        patch.deviceTime !== undefined
          ? patch.deviceTime
          : deviceTimeRef.current;
      let nextDeviceTimeUpdatedAt = deviceTimeUpdatedAtRef.current;
      if (patch.deviceTime !== undefined) {
        nextDeviceTimeUpdatedAt = patch.deviceTime ? now : null;
      }
      if (patch.status !== undefined) {
        statusRef.current = nextStatus;
        statusUpdatedAtRef.current = nextStatusUpdatedAt;
        if (mountedRef.current) {
          setStatusUpdatedAt(nextStatusUpdatedAt);
        }
      }
      if (patch.deviceTime !== undefined) {
        deviceTimeRef.current = nextDeviceTime;
        deviceTimeUpdatedAtRef.current = nextDeviceTimeUpdatedAt;
        if (mountedRef.current) {
          setDeviceTimeUpdatedAt(nextDeviceTimeUpdatedAt);
        }
      }
      const activeStorage = storageRef.current;
      if (!connectId || !activeStorage) return;
      const snapshot: IAuthenticatorPersistedSnapshot = {
        status: nextStatus,
        statusUpdatedAt: nextStatusUpdatedAt,
        deviceTime: nextDeviceTime,
        deviceTimeUpdatedAt: nextDeviceTimeUpdatedAt,
        updatedAt: now,
      };
      void activeStorage
        .setItem(getSnapshotStorageKey(connectId), JSON.stringify(snapshot))
        .catch(() => undefined);
    },
    [connectId],
  );

  const advanceFlowGeneration = useCallback(() => {
    flowGenerationRef.current += 1;
    return flowGenerationRef.current;
  }, []);

  const wipeImportBatchShards = useCallback(() => {
    const activeBatch = importBatchShardsRef.current;
    if (activeBatch) {
      for (const shardAccounts of activeBatch.shards.values()) {
        wipeParsedTotpAccounts(shardAccounts);
      }
      activeBatch.shards.clear();
      importBatchShardsRef.current = null;
    }
    if (mountedRef.current) {
      setImportBatchProgress(null);
    }
  }, []);

  const clearTransientSecrets = useCallback(() => {
    if (importAccountsRef.current.length > 0) {
      wipeParsedTotpAccounts(importAccountsRef.current);
      importAccountsRef.current = [];
    }
    wipeImportBatchShards();
    if (exportedSecretsRef.current.length > 0) {
      wipeExportSecretRecords(exportedSecretsRef.current);
      exportedSecretsRef.current = [];
    }
    exportSessionActiveRef.current = false;
    exportExpiresAtRef.current = null;

    if (!mountedRef.current) return;
    setImportAccounts([]);
    setImportSourceLabel('');
    setScanErrorCode(null);
    setScanErrorMessage(null);
    setExportSessionActive(false);
    setExportExpiresAt(null);
    setExportRemainingSec(null);
    setExportAccounts([]);
    setSelectedExportRecordIds([]);
    setExportValidationError(null);
    setExportQrUris([]);
    setExportQrIndex(0);
  }, [wipeImportBatchShards]);

  const refreshStatus = useCallback(
    async (options?: {
      interactive?: boolean;
      skipTimeFetch?: boolean;
    }): Promise<ITotpDeviceStatus | null> => {
      if (!connectId) return null;
      const interactive = options?.interactive === true;
      const skipTimeFetch = options?.skipTimeFetch === true;

      // Serialize behind any already in-flight status call to avoid hardware SDK DeviceBusy collisions.
      if (statusInFlightRef.current) {
        const existingResult = await statusInFlightRef.current;
        if (!interactive || existingResult !== null) {
          return existingResult;
        }
      }

      const task = (async (): Promise<ITotpDeviceStatus | null> => {
        if (mountedRef.current) {
          setLoadingStatus(true);
          if (!interactive) {
            setLastAction('status');
          }
        }
        try {
          const nextStatus = await client.getDeviceTotpStatus({
            connectId,
            ...(interactive ? { interactive: true } : {}),
          });
          if (!mountedRef.current) return null;
          setStatus(nextStatus);
          setStatusError(null);
          setErrorInfo(null);
          persistSnapshot({ status: nextStatus });
          // Fetch DeviceTimeGet (60471) sequentially after TotpCountGet so the two
          // hardware calls never collide on the same USB/BLE session.
          if (!skipTimeFetch && client.getDeviceTime) {
            try {
              const timeRes = await client.getDeviceTime({ connectId });
              if (mountedRef.current) {
                setDeviceTime(timeRes);
                persistSnapshot({ status: nextStatus, deviceTime: timeRes });
              }
            } catch {
              // Non-fatal: time sync hint remains optional.
            }
          }
          return nextStatus;
        } catch (error) {
          if (!mountedRef.current) return null;
          const classified = classifyTotpHardwareError(error);
          setStatusError(classified);
          setErrorInfo(classified);
          // Still attempt DeviceTimeGet sequentially because DeviceTimeGet works
          // even while Pro 2 is locked.
          if (!skipTimeFetch && client.getDeviceTime) {
            try {
              const timeRes = await client.getDeviceTime({ connectId });
              if (mountedRef.current) {
                setDeviceTime(timeRes);
                persistSnapshot({ deviceTime: timeRes });
              }
            } catch {
              // Ignore secondary time read error when device is unreachable.
            }
          }
          return null;
        } finally {
          if (mountedRef.current) {
            setLoadingStatus(false);
          }
        }
      })();

      statusInFlightRef.current = task;
      try {
        return await task;
      } finally {
        if (statusInFlightRef.current === task) {
          statusInFlightRef.current = null;
        }
      }
    },
    [client, connectId, persistSnapshot],
  );

  // Track mount lifecycle and wipe all transient secrets on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTransientSecrets();
    };
  }, [clearTransientSecrets]);

  // Hydrate persisted non-sensitive metadata when connectId loads (zero automatic hardware calls).
  useEffect(() => {
    let active = true;
    const activeStorage = storageRef.current;
    if (connectId && activeStorage) {
      void activeStorage
        .getItem(getSnapshotStorageKey(connectId))
        .then((raw) => {
          if (!active || !mountedRef.current) return;
          const cached = parsePersistedSnapshot(raw);
          if (!cached) return;
          if (cached.status && !statusRef.current) {
            setStatus(cached.status);
            setStatusUpdatedAt(cached.statusUpdatedAt ?? cached.updatedAt);
          }
          if (cached.deviceTime && !deviceTimeRef.current) {
            setDeviceTime(cached.deviceTime);
            setDeviceTimeUpdatedAt(
              cached.deviceTimeUpdatedAt ?? cached.updatedAt,
            );
          }
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [connectId]);

  const wipeIfSensitive = useCallback(() => {
    const currentStep = activeStepRef.current;
    const hadExportFlow =
      exportedSecretsRef.current.length > 0 ||
      exportSessionActiveRef.current ||
      currentStep === 'export_qr' ||
      currentStep === 'export_select' ||
      currentStep === 'export_confirm' ||
      currentStep === 'export_generating';
    const hadImportSensitiveFlow =
      importAccountsRef.current.length > 0 ||
      currentStep === 'import_review' ||
      currentStep === 'import_confirm';
    if (hadExportFlow || hadImportSensitiveFlow) {
      advanceFlowGeneration();
      clearTransientSecrets();
      if (mountedRef.current) {
        if (hadExportFlow) {
          setLastAction('export');
          setExportExpiredReason('background');
          setStep('export_expired');
        } else {
          setStep('home');
        }
      }
    }
  }, [advanceFlowGeneration, clearTransientSecrets]);

  // Wipe sensitive in-memory data immediately whenever the app moves to background or locks.
  useEffect(() => {
    const subscription =
      typeof AppState?.addEventListener === 'function'
        ? AppState.addEventListener('change', (nextState) => {
            if (nextState !== 'active') {
              wipeIfSensitive();
            }
          })
        : undefined;

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        wipeIfSensitive();
      }
    };

    if (
      typeof document !== 'undefined' &&
      typeof document.addEventListener === 'function'
    ) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    appEventBus.on(EAppEventBusNames.LockApp, wipeIfSensitive);

    return () => {
      subscription?.remove?.();
      appEventBus.off(EAppEventBusNames.LockApp, wipeIfSensitive);
      if (
        typeof document !== 'undefined' &&
        typeof document.removeEventListener === 'function'
      ) {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      }
    };
  }, [wipeIfSensitive]);

  // Also wipe immediately whenever the authoritative app-lock state transitions to locked
  // (covers foreground Desktop / Extension lock overlays that keep this page mounted).
  useEffect(() => {
    if (isAppLocked) {
      wipeIfSensitive();
    }
  }, [isAppLocked, wipeIfSensitive]);

  // Export session TTL countdown: auto-wipe in-memory secrets and stay on a persistent
  // session-expired screen so the user can clearly see what happened and retry or exit.
  useEffect(() => {
    if (!exportExpiresAt || !exportSessionActive) {
      setExportRemainingSec(null);
      return;
    }
    const updateCountdown = () => {
      const remainingMs = exportExpiresAt - Date.now();
      if (remainingMs <= 0) {
        advanceFlowGeneration();
        clearTransientSecrets();
        if (mountedRef.current) {
          setLastAction('export');
          setExportExpiredReason('timeout');
          setStep('export_expired');
        }
        return;
      }
      setExportRemainingSec(Math.ceil(remainingMs / 1000));
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    exportExpiresAt,
    exportSessionActive,
  ]);

  // Only interrupt steps that are actively communicating with the hardware device.
  // Local/offline steps (multi-QR scanning, import review, export selection, export QR viewing)
  // do not rely on an active USB/BLE link and must never pop up disconnect errors.
  useEffect(() => {
    const handleConnectionChange = () => {
      if (
        !connectId ||
        !client.isHardwareDeviceConnected ||
        !HARDWARE_ACTIVE_STEPS.has(activeStepRef.current)
      ) {
        return;
      }
      void client
        .isHardwareDeviceConnected({ connectId })
        .then((connected) => {
          const currentStep = activeStepRef.current;
          if (
            connected ||
            !mountedRef.current ||
            !HARDWARE_ACTIVE_STEPS.has(currentStep)
          ) {
            return;
          }
          advanceFlowGeneration();
          // Preserve already-scanned import accounts when disconnecting mid-commit so
          // reconnecting and tapping Retry does not force re-scanning multi-QR batches.
          if (currentStep !== 'import_confirm') {
            clearTransientSecrets();
          }
          setErrorInfo({
            kind: 'disconnected',
            message: 'Device disconnected.',
          });
          setStep('error');
        })
        .catch(() => undefined);
    };

    appEventBus.on(
      EAppEventBusNames.HardwareConnectionStateUpdate,
      handleConnectionChange,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.HardwareConnectionStateUpdate,
        handleConnectionChange,
      );
    };
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

  const startImportFlow = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets();
    setLastAction('import');
    setErrorInfo(null);
    setImportInsufficient(null);
    setImportResult(null);
    setStep('import_checking');

    // Wait for any in-flight silent mount probe before starting an interactive check.
    if (statusInFlightRef.current) {
      const inFlightStatus = await statusInFlightRef.current.catch(() => null);
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      if (inFlightStatus) {
        if (inFlightStatus.isFull || inFlightStatus.remainingCount <= 0) {
          setStep('import_full');
          return;
        }
        setStep('import_scan');
        return;
      }
    }

    try {
      const latestStatus = await client.getDeviceTotpStatus({
        connectId,
        interactive: true,
      });
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      setStatus(latestStatus);
      setStatusError(null);
      setErrorInfo(null);
      persistSnapshot({ status: latestStatus });
      if (latestStatus.isFull || latestStatus.remainingCount <= 0) {
        setStep('import_full');
        return;
      }
      setStep('import_scan');
    } catch (error) {
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      const classified = classifyTotpHardwareError(error);
      if (classified.kind === 'cancelled') {
        setStep('home');
        return;
      }
      setStatusError(classified);
      setErrorInfo(classified);
      setStep('error');
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    client,
    connectId,
    persistSnapshot,
  ]);

  const handleScannedQr = useCallback(
    async (rawQrText: string): Promise<{ retry?: boolean }> => {
      const parsed = parseTotpMigrationQr(rawQrText);
      if (!parsed.ok) {
        setScanErrorCode(parsed.code);
        setScanErrorMessage(parsed.message);
        return { retry: true };
      }

      const maxCount = status?.maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS;
      const usedCount = status?.usedCount ?? 0;
      const remainingCount = Math.max(0, maxCount - usedCount);

      const batch = parsed.batch;
      if (batch && batch.batchSize > 1) {
        let currentBatch = importBatchShardsRef.current;
        let notice: 'shard_added' | 'shard_duplicate' | 'batch_reset' =
          'shard_added';

        if (
          currentBatch &&
          (currentBatch.batchId !== batch.batchId ||
            currentBatch.batchSize !== batch.batchSize)
        ) {
          for (const shardAccounts of currentBatch.shards.values()) {
            wipeParsedTotpAccounts(shardAccounts);
          }
          currentBatch.shards.clear();
          currentBatch = null;
          notice = 'batch_reset';
        }

        if (!currentBatch) {
          currentBatch = {
            batchId: batch.batchId,
            batchSize: batch.batchSize,
            sourceLabel: parsed.sourceLabel,
            shards: new Map<number, IParsedTotpAccount[]>(),
          };
          importBatchShardsRef.current = currentBatch;
        }

        if (currentBatch.shards.has(batch.batchIndex)) {
          wipeParsedTotpAccounts(parsed.accounts);
          notice = 'shard_duplicate';
        } else {
          currentBatch.shards.set(batch.batchIndex, parsed.accounts);
        }

        const scannedIndices: number[] = [];
        for (let idx = 0; idx < currentBatch.batchSize; idx += 1) {
          if (currentBatch.shards.has(idx)) {
            scannedIndices.push(idx);
          }
        }
        let collectedCount = 0;
        for (const shardList of currentBatch.shards.values()) {
          collectedCount += shardList.length;
        }

        setScanErrorCode(null);
        setScanErrorMessage(null);

        if (currentBatch.shards.size < currentBatch.batchSize) {
          setImportBatchProgress({
            batchId: currentBatch.batchId,
            batchSize: currentBatch.batchSize,
            scannedIndices,
            collectedAccountCount: collectedCount,
            lastScanNotice: notice,
            lastScannedIndex: batch.batchIndex,
          });
          return { retry: true };
        }

        // All shards collected: merge in exact batch_index order (0 .. batchSize - 1).
        const mergedAccounts: IParsedTotpAccount[] = [];
        for (let idx = 0; idx < currentBatch.batchSize; idx += 1) {
          const shard = currentBatch.shards.get(idx) ?? [];
          for (const item of shard) {
            mergedAccounts.push({
              ...item,
              batchEntryIndex: mergedAccounts.length,
            });
          }
        }
        const sourceLabel = currentBatch.sourceLabel;
        currentBatch.shards.clear();
        importBatchShardsRef.current = null;
        setImportBatchProgress(null);

        if (mergedAccounts.length > remainingCount) {
          const requestedCount = mergedAccounts.length;
          wipeParsedTotpAccounts(mergedAccounts);
          setImportInsufficient({
            requestedCount,
            remainingCount,
            usedCount,
            maxCount,
          });
          setStep('import_insufficient');
          return {};
        }

        importAccountsRef.current = mergedAccounts;
        setImportSourceLabel(sourceLabel);
        setImportAccounts(
          mergedAccounts.map(({ secretHex: _secretHex, ...meta }) => meta),
        );
        setStep('import_review');
        return {};
      }

      // Single-QR import clears any partial multi-QR state before proceeding.
      wipeImportBatchShards();

      if (parsed.accounts.length > remainingCount) {
        const requestedCount = parsed.accounts.length;
        wipeParsedTotpAccounts(parsed.accounts);
        setScanErrorCode(null);
        setScanErrorMessage(null);
        setImportInsufficient({
          requestedCount,
          remainingCount,
          usedCount,
          maxCount,
        });
        setStep('import_insufficient');
        return {};
      }

      setScanErrorCode(null);
      setScanErrorMessage(null);
      importAccountsRef.current = parsed.accounts;
      setImportSourceLabel(parsed.sourceLabel);
      setImportAccounts(
        parsed.accounts.map(({ secretHex: _secretHex, ...meta }) => meta),
      );
      setStep('import_review');
      return {};
    },
    [status, wipeImportBatchShards],
  );

  const confirmImportToDevice = useCallback(async () => {
    if (importAccountsRef.current.length === 0) return;

    const maxCount = status?.maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS;
    const usedCount = status?.usedCount ?? 0;
    const remainingCount = Math.max(0, maxCount - usedCount);
    if (importAccountsRef.current.length > remainingCount) {
      const requestedCount = importAccountsRef.current.length;
      clearTransientSecrets();
      setImportInsufficient({
        requestedCount,
        remainingCount,
        usedCount,
        maxCount,
      });
      setStep('import_insufficient');
      return;
    }

    const gen = advanceFlowGeneration();
    setLastAction('import');
    setErrorInfo(null);
    setStep('import_confirm');

    const payloadAccounts: ITotpAccountImportPayload[] =
      importAccountsRef.current.map((item) => ({
        issuer: item.issuer,
        account: item.account || item.issuer,
        secretHex: item.secretHex,
        algorithm: item.algorithm,
        digits: item.digits,
        period: item.period,
      }));

    try {
      const res = await client.importDeviceTotpAccounts({
        connectId,
        accounts: payloadAccounts,
      });
      if (!mountedRef.current) {
        clearTransientSecrets();
        return;
      }
      if (gen !== flowGenerationRef.current) {
        return;
      }
      // Immediately clear secret material from memory after commit.
      clearTransientSecrets();
      setImportResult(res);
      const nextStatus: ITotpDeviceStatus = {
        usedCount: res.usedCount,
        maxCount: res.maxCount,
        remainingCount: Math.max(0, res.maxCount - res.usedCount),
        isFull: res.usedCount >= res.maxCount,
      };
      setStatus(nextStatus);
      persistSnapshot({ status: nextStatus });
      setStep('import_success');
    } catch (error) {
      const classified = classifyTotpHardwareError(error);
      if (!mountedRef.current) {
        clearTransientSecrets();
        return;
      }
      if (gen !== flowGenerationRef.current) {
        // A newer user action (such as app-side cancel back to import_review or
        // background/lock wipe) already owns transient secret lifecycle.
        return;
      }

      if (classified.kind === 'cancelled') {
        // Keep scanned accounts so cancelling device confirmation returns cleanly to review.
        setStep(
          importAccountsRef.current.length > 0 ? 'import_review' : 'home',
        );
        return;
      }

      if (RECOVERABLE_IMPORT_COMMIT_ERRORS.has(classified.kind)) {
        // Keep scanned accounts in RAM so the user can reconnect/unlock and retry directly.
        setErrorInfo(classified);
        setStep('error');
        return;
      }

      clearTransientSecrets();

      if (classified.kind === 'capacity_full') {
        const nextMax = classified.maxCount ?? maxCount;
        const nextUsed = classified.usedCount ?? nextMax;
        const nextStatus: ITotpDeviceStatus = {
          usedCount: nextUsed,
          maxCount: nextMax,
          remainingCount: 0,
          isFull: true,
        };
        setStatus(nextStatus);
        persistSnapshot({ status: nextStatus });
        setStep('import_full');
        return;
      }
      if (classified.kind === 'insufficient_capacity') {
        const nextMax = classified.maxCount ?? maxCount;
        const nextUsed = classified.usedCount ?? usedCount;
        const nextRemaining =
          classified.remainingCount ?? Math.max(0, nextMax - nextUsed);
        const nextStatus: ITotpDeviceStatus = {
          usedCount: nextUsed,
          maxCount: nextMax,
          remainingCount: nextRemaining,
          isFull: nextRemaining === 0,
        };
        setStatus(nextStatus);
        persistSnapshot({ status: nextStatus });
        setImportInsufficient({
          requestedCount: classified.requestedCount ?? payloadAccounts.length,
          remainingCount: nextRemaining,
          usedCount: nextUsed,
          maxCount: nextMax,
        });
        setStep('import_insufficient');
        return;
      }
      setErrorInfo(classified);
      setStep('error');
    } finally {
      for (const p of payloadAccounts) {
        p.secretHex = '';
      }
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    client,
    connectId,
    persistSnapshot,
    status,
  ]);

  const startExportFlow = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets();
    setLastAction('export');
    setErrorInfo(null);
    setExportExpiredReason(null);
    setStep('export_confirm');

    if (statusInFlightRef.current) {
      await statusInFlightRef.current.catch(() => null);
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
    }

    try {
      const exported = await client.exportDeviceTotpAccounts({ connectId });
      if (!mountedRef.current || gen !== flowGenerationRef.current) {
        wipeExportSecretRecords(exported.accounts);
        return;
      }
      // Keep raw secret records strictly inside a non-rendered in-memory ref;
      // expose metadata-only records to React state for account selection.
      exportedSecretsRef.current = exported.accounts.map((item) => ({
        ...item,
      }));
      wipeExportSecretRecords(exported.accounts);

      const metadataList: ITotpExportMetadataAccount[] =
        exportedSecretsRef.current.map((item) => ({
          recordId: item.recordId,
          issuer: item.issuer,
          account: item.account,
          algorithm: item.algorithm,
          digits: item.digits,
          period: item.period,
        }));
      const maxCount = statusRef.current?.maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS;
      const usedCount = Math.min(maxCount, Math.max(0, exported.total));
      const remainingCount = Math.max(0, maxCount - usedCount);
      const syncedStatus: ITotpDeviceStatus = {
        usedCount,
        maxCount,
        remainingCount,
        isFull: remainingCount === 0,
      };
      setStatus(syncedStatus);
      setStatusError(null);
      persistSnapshot({ status: syncedStatus });

      const hasAccounts = metadataList.length > 0;
      const expiresAt = hasAccounts ? Date.now() + EXPORT_SESSION_TTL_MS : null;

      exportSessionActiveRef.current = hasAccounts;
      exportExpiresAtRef.current = expiresAt;
      setExportSessionActive(hasAccounts);
      setExportExpiresAt(expiresAt);
      setExportAccounts(metadataList);
      setSelectedExportRecordIds([]);
      setStep('export_select');
    } catch (error) {
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      const classified = classifyTotpHardwareError(error);
      if (classified.kind === 'cancelled') {
        setStep('home');
        return;
      }
      setErrorInfo(classified);
      setStep('error');
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    client,
    connectId,
    persistSnapshot,
  ]);

  const toggleExportAccount = useCallback((recordId: number) => {
    setExportValidationError(null);
    setSelectedExportRecordIds((prev) =>
      prev.includes(recordId)
        ? prev.filter((id) => id !== recordId)
        : [...prev, recordId],
    );
  }, []);

  const toggleSelectAllExportAccounts = useCallback(() => {
    setExportValidationError(null);
    setSelectedExportRecordIds((prev) =>
      prev.length === exportAccounts.length
        ? []
        : exportAccounts.map((item) => item.recordId),
    );
  }, [exportAccounts]);

  const exportQrBudget = useMemo<IExportQrBudgetEstimate>(() => {
    if (selectedExportRecordIds.length === 0) {
      return {
        byteLength: 0,
        maxBytes: MAX_EXPORT_QR_URI_BYTES,
        exceedsLimit: false,
        estimatedQrCount: 0,
      };
    }
    const selectedSet = new Set(selectedExportRecordIds);
    const secretLengthByRecordId = new Map<number, number>();
    for (const record of exportedSecretsRef.current) {
      const trimmedLen = record.secretHex.trim().length;
      if (trimmedLen > 0) {
        secretLengthByRecordId.set(record.recordId, Math.ceil(trimmedLen / 2));
      }
    }
    const selectedMetadata = exportAccounts
      .filter((item) => selectedSet.has(item.recordId))
      .map((item) => ({
        ...item,
        secretByteLength: secretLengthByRecordId.get(item.recordId),
      }));
    return estimateExportQrBudget(selectedMetadata, MAX_EXPORT_QR_URI_BYTES);
  }, [exportAccounts, selectedExportRecordIds]);

  const generateExportQr = useCallback(async () => {
    const activeExpiresAt = exportExpiresAtRef.current;
    if (
      !exportSessionActiveRef.current ||
      selectedExportRecordIds.length === 0
    ) {
      return;
    }

    if (activeExpiresAt !== null && activeExpiresAt <= Date.now()) {
      advanceFlowGeneration();
      clearTransientSecrets();
      setLastAction('export');
      setExportExpiredReason('timeout');
      setStep('export_expired');
      return;
    }

    const selectedSet = new Set(selectedExportRecordIds);
    const selectedRecords = exportedSecretsRef.current.filter((item) =>
      selectedSet.has(item.recordId),
    );
    if (selectedRecords.length === 0) {
      advanceFlowGeneration();
      clearTransientSecrets();
      setLastAction('export');
      setExportExpiredReason('timeout');
      setStep('export_expired');
      return;
    }

    const hasCustomPeriod = selectedRecords.some(
      (item) =>
        item.period !== undefined && item.period !== TOTP_DEFAULT_PERIOD,
    );
    if (hasCustomPeriod) {
      setExportValidationError('unsupported_period');
      return;
    }

    setLastAction('export');
    setErrorInfo(null);
    setExportValidationError(null);

    try {
      const uris = encodeGoogleAuthenticatorMigrationUris(selectedRecords, {
        maxBytes: MAX_EXPORT_QR_URI_BYTES,
      });
      if (
        !mountedRef.current ||
        !exportSessionActiveRef.current ||
        (exportExpiresAtRef.current !== null &&
          exportExpiresAtRef.current <= Date.now())
      ) {
        return;
      }
      if (
        uris.some(
          (uri) => measureExportQrUriBytes(uri) > MAX_EXPORT_QR_URI_BYTES,
        )
      ) {
        setExportValidationError('oversized');
        setStep('export_select');
        return;
      }
      setExportQrUris(uris);
      setExportQrIndex(0);
      setStep('export_qr');
    } catch (error) {
      if (!mountedRef.current) return;
      const classified = classifyTotpHardwareError(error);
      setErrorInfo(classified);
      setStep('error');
    }
  }, [advanceFlowGeneration, clearTransientSecrets, selectedExportRecordIds]);

  const startManualSyncTime = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets();
    setLastAction('sync_time');
    setErrorInfo(null);
    setSyncTimeResult(null);
    setStep('sync_time_confirm');

    if (statusInFlightRef.current) {
      await statusInFlightRef.current.catch(() => null);
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
    }

    try {
      const res = await client.syncDeviceTime({
        connectId,
        mode: 'manual_confirm',
      });
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      setSyncTimeResult(res);
      const nextDeviceTime: IDeviceTimeGetResult = {
        unixSecond: res.syncedTimestamp,
        lastSyncSecond: res.syncedTimestamp,
        hasSynced: res.applied,
      };
      setDeviceTime(nextDeviceTime);
      persistSnapshot({ deviceTime: nextDeviceTime });
      setStep('sync_time_success');
    } catch (error) {
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      const classified = classifyTotpHardwareError(error, 'device_control');
      if (classified.kind === 'cancelled') {
        setStep('home');
        return;
      }
      setErrorInfo(classified);
      setStep('error');
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    client,
    connectId,
    persistSnapshot,
  ]);

  const cancelPendingDeviceOperation = useCallback(async () => {
    const prevStep = activeStepRef.current;
    advanceFlowGeneration();
    if (connectId && client.cancel) {
      void client.cancel(connectId).catch(() => undefined);
    }
    setErrorInfo(null);
    if (prevStep === 'import_confirm' && importAccountsRef.current.length > 0) {
      setStep('import_review');
      return;
    }
    clearTransientSecrets();
    setStep('home');
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

  const returnHome = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets();
    setErrorInfo(null);
    setExportExpiredReason(null);
    setImportInsufficient(null);
    setStep('home');
  }, [advanceFlowGeneration, clearTransientSecrets]);

  const retryScan = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets();
    setImportInsufficient(null);
    setErrorInfo(null);
    setStep('import_scan');
  }, [advanceFlowGeneration, clearTransientSecrets]);

  const clearScanError = useCallback(() => {
    setScanErrorCode(null);
    setScanErrorMessage(null);
  }, []);

  const resetImportBatch = useCallback(() => {
    wipeImportBatchShards();
    setScanErrorCode(null);
    setScanErrorMessage(null);
  }, [wipeImportBatchShards]);

  const setSafeExportQrIndex = useCallback(
    (index: number) => {
      if (exportQrUris.length === 0) return;
      const clamped = Math.max(0, Math.min(exportQrUris.length - 1, index));
      setExportQrIndex(clamped);
    },
    [exportQrUris.length],
  );

  /**
   * Handles step-level back navigation inside the Authenticator flow.
   * Returns true if handled internally, or false when already on 'home' so the
   * navigation header can exit back to Device Details.
   */
  const stepBack = useCallback((): boolean => {
    const current = activeStepRef.current;
    if (current === 'home') {
      return false;
    }
    if (
      current === 'import_checking' ||
      current === 'import_confirm' ||
      current === 'export_confirm' ||
      current === 'sync_time_confirm'
    ) {
      void cancelPendingDeviceOperation();
      return true;
    }
    if (current === 'import_review' || current === 'import_insufficient') {
      retryScan();
      return true;
    }
    if (current === 'export_qr') {
      setExportQrUris([]);
      setExportQrIndex(0);
      setStep('export_select');
      return true;
    }
    returnHome();
    return true;
  }, [cancelPendingDeviceOperation, retryScan, returnHome]);

  const exportQrUri = exportQrUris[exportQrIndex] ?? null;

  return {
    state: {
      step,
      loadingStatus,
      status,
      statusUpdatedAt,
      statusError,
      deviceTime,
      deviceTimeUpdatedAt,
      scanErrorCode,
      scanErrorMessage,
      importBatchProgress,
      importSourceLabel,
      importAccounts,
      importInsufficient,
      importResult,
      exportSessionActive,
      exportExpiresAt,
      exportRemainingSec,
      exportExpiredReason,
      exportAccounts,
      selectedExportRecordIds,
      exportQrBudget,
      exportValidationError,
      exportQrUri,
      exportQrUris,
      exportQrIndex,
      syncTimeResult,
      errorInfo,
      lastAction,
    } satisfies IAuthenticatorSessionState,
    actions: {
      refreshStatus,
      startImportFlow,
      handleScannedQr,
      confirmImportToDevice,
      startExportFlow,
      toggleExportAccount,
      toggleSelectAllExportAccounts,
      generateExportQr,
      setExportQrIndex: setSafeExportQrIndex,
      startManualSyncTime,
      cancelPendingDeviceOperation,
      returnHome,
      retryScan,
      clearScanError,
      resetImportBatch,
      stepBack,
    },
  };
}
