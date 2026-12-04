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
import {
  MAX_EXPORT_QR_URI_BYTES,
  TOTP_DEFAULT_MAX_ACCOUNTS,
  TOTP_DEFAULT_PERIOD,
  encodeGoogleAuthenticatorMigrationUri,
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

export type IAuthenticatorStep =
  | 'home'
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
  | 'sync_time_confirm'
  | 'sync_time_success'
  | 'error';

export type IAuthenticatorHardwareClient = {
  getDeviceTotpStatus: (params: {
    connectId: string;
    timeoutMs?: number;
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

export type IAuthenticatorSessionState = {
  step: IAuthenticatorStep;
  loadingStatus: boolean;
  status: ITotpDeviceStatus | null;
  deviceTime: IDeviceTimeGetResult | null;
  scanErrorCode: ITotpQrParseErrorCode | null;
  scanErrorMessage: string | null;
  importSourceLabel: string;
  importAccounts: IParsedTotpAccount[];
  importInsufficient: IAuthenticatorInsufficientInfo | null;
  importResult: ITotpImportResult | null;
  exportSessionActive: boolean;
  exportExpiresAt: number | null;
  exportRemainingSec: number | null;
  exportAccounts: ITotpExportMetadataAccount[];
  selectedExportRecordIds: number[];
  exportQrBudget: IExportQrBudgetEstimate;
  exportValidationError: 'oversized' | 'unsupported_period' | null;
  exportQrUri: string | null;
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
}: {
  connectId: string;
  client: IAuthenticatorHardwareClient;
}) {
  const [step, setStep] = useState<IAuthenticatorStep>('home');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [status, setStatus] = useState<ITotpDeviceStatus | null>(null);
  const [deviceTime, setDeviceTime] = useState<IDeviceTimeGetResult | null>(
    null,
  );
  const [scanErrorCode, setScanErrorCode] =
    useState<ITotpQrParseErrorCode | null>(null);
  const [scanErrorMessage, setScanErrorMessage] = useState<string | null>(null);
  const [importSourceLabel, setImportSourceLabel] = useState('');
  const [importAccounts, setImportAccounts] = useState<IParsedTotpAccount[]>(
    [],
  );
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
  const [exportAccounts, setExportAccounts] = useState<
    ITotpExportMetadataAccount[]
  >([]);
  const [selectedExportRecordIds, setSelectedExportRecordIds] = useState<
    number[]
  >([]);
  const [exportValidationError, setExportValidationError] = useState<
    'oversized' | 'unsupported_period' | null
  >(null);
  const [exportQrUri, setExportQrUri] = useState<string | null>(null);
  const [syncTimeResult, setSyncTimeResult] =
    useState<IDeviceTimeSyncResult | null>(null);
  const [errorInfo, setErrorInfo] = useState<ITotpHardwareErrorInfo | null>(
    null,
  );
  const [lastAction, setLastAction] = useState<
    'import' | 'export' | 'sync_time' | 'status' | null
  >(null);

  const importAccountsRef = useRef<IParsedTotpAccount[]>([]);
  const exportedSecretsRef = useRef<ITotpExportSecretPayload[]>([]);
  const exportSessionActiveRef = useRef(false);
  const exportExpiresAtRef = useRef<number | null>(null);
  const activeStepRef = useRef<IAuthenticatorStep>('home');
  const mountedRef = useRef(true);
  // Monotonic token incremented whenever a flow is cancelled, reset, or superseded so
  // late-settling hardware responses cannot overwrite newer UI state or retain secrets.
  const flowGenerationRef = useRef(0);

  importAccountsRef.current = importAccounts;
  exportSessionActiveRef.current = exportSessionActive;
  exportExpiresAtRef.current = exportExpiresAt;
  activeStepRef.current = step;

  const advanceFlowGeneration = useCallback(() => {
    flowGenerationRef.current += 1;
    return flowGenerationRef.current;
  }, []);

  const clearTransientSecrets = useCallback(() => {
    if (importAccountsRef.current.length > 0) {
      wipeParsedTotpAccounts(importAccountsRef.current);
      importAccountsRef.current = [];
    }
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
    setExportQrUri(null);
  }, []);

  const refreshStatus =
    useCallback(async (): Promise<ITotpDeviceStatus | null> => {
      if (!connectId) return null;
      setLoadingStatus(true);
      setLastAction('status');
      // Fetch real firmware-pro2 DeviceTimeGet (60471) independently so clock status works
      // even on firmware that only ships feat/utc_sync before TotpCountGet merges.
      if (client.getDeviceTime) {
        void client
          .getDeviceTime({ connectId })
          .then((timeRes) => {
            if (mountedRef.current) {
              setDeviceTime(timeRes);
            }
          })
          .catch(() => undefined);
      }
      try {
        const nextStatus = await client.getDeviceTotpStatus({ connectId });
        if (!mountedRef.current) return null;
        setStatus(nextStatus);
        setErrorInfo(null);
        return nextStatus;
      } catch (error) {
        if (!mountedRef.current) return null;
        const classified = classifyTotpHardwareError(error);
        setErrorInfo(classified);
        return null;
      } finally {
        if (mountedRef.current) {
          setLoadingStatus(false);
        }
      }
    }, [client, connectId]);

  // Initial status fetch on mount + cleanup on unmount.
  useEffect(() => {
    mountedRef.current = true;
    void refreshStatus();
    return () => {
      mountedRef.current = false;
      clearTransientSecrets();
    };
  }, [clearTransientSecrets, refreshStatus]);

  // Wipe sensitive in-memory data immediately whenever the app moves to background or locks.
  useEffect(() => {
    const wipeIfSensitive = () => {
      const hadSensitiveFlow =
        importAccountsRef.current.length > 0 ||
        exportedSecretsRef.current.length > 0 ||
        exportSessionActiveRef.current ||
        activeStepRef.current === 'export_qr' ||
        activeStepRef.current === 'export_select' ||
        activeStepRef.current === 'export_confirm' ||
        activeStepRef.current === 'export_generating' ||
        activeStepRef.current === 'import_review' ||
        activeStepRef.current === 'import_confirm';
      if (hadSensitiveFlow) {
        advanceFlowGeneration();
        clearTransientSecrets();
        if (mountedRef.current) {
          setStep('home');
        }
      }
    };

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

    return () => {
      subscription?.remove?.();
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
  }, [advanceFlowGeneration, clearTransientSecrets]);

  // Export session TTL countdown: auto-wipe in-memory secrets and show session-expired error on timeout.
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
          setErrorInfo({
            kind: 'session_expired',
            message: 'Export authorization session has expired.',
          });
          setStep('error');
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

  // Clear active sensitive flow if hardware disconnects unexpectedly.
  useEffect(() => {
    const handleConnectionChange = () => {
      if (
        !connectId ||
        !client.isHardwareDeviceConnected ||
        activeStepRef.current === 'home'
      ) {
        return;
      }
      void client
        .isHardwareDeviceConnected({ connectId })
        .then((connected) => {
          if (!connected && mountedRef.current) {
            advanceFlowGeneration();
            clearTransientSecrets();
            setErrorInfo({
              kind: 'disconnected',
              message: 'Device disconnected.',
            });
            setStep('error');
          }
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

    const latestStatus = await refreshStatus();
    if (!mountedRef.current || gen !== flowGenerationRef.current) return;
    if (!latestStatus) {
      setStep('error');
      return;
    }
    if (latestStatus.isFull || latestStatus.remainingCount <= 0) {
      setStep('import_full');
      return;
    }
    setStep('import_scan');
  }, [advanceFlowGeneration, clearTransientSecrets, refreshStatus]);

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
      setImportSourceLabel(parsed.sourceLabel);
      setImportAccounts(parsed.accounts);
      setStep('import_review');
      return {};
    },
    [status],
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
      // Immediately clear secret material from memory after commit.
      clearTransientSecrets();
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      setImportResult(res);
      setStatus({
        usedCount: res.usedCount,
        maxCount: res.maxCount,
        remainingCount: Math.max(0, res.maxCount - res.usedCount),
        isFull: res.usedCount >= res.maxCount,
      });
      setStep('import_success');
    } catch (error) {
      const classified = classifyTotpHardwareError(error);
      clearTransientSecrets();
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;

      if (classified.kind === 'capacity_full') {
        const nextMax = classified.maxCount ?? maxCount;
        const nextUsed = classified.usedCount ?? nextMax;
        setStatus({
          usedCount: nextUsed,
          maxCount: nextMax,
          remainingCount: 0,
          isFull: true,
        });
        setStep('import_full');
        return;
      }
      if (classified.kind === 'insufficient_capacity') {
        const nextMax = classified.maxCount ?? maxCount;
        const nextUsed = classified.usedCount ?? usedCount;
        const nextRemaining =
          classified.remainingCount ?? Math.max(0, nextMax - nextUsed);
        setImportInsufficient({
          requestedCount: classified.requestedCount ?? payloadAccounts.length,
          remainingCount: nextRemaining,
          usedCount: nextUsed,
          maxCount: nextMax,
        });
        setStep('import_insufficient');
        return;
      }
      if (classified.kind === 'cancelled') {
        setStep('home');
        return;
      }
      setErrorInfo(classified);
      setStep('error');
    } finally {
      for (const p of payloadAccounts) {
        p.secretHex = '';
      }
    }
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId, status]);

  const startExportFlow = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets();
    setLastAction('export');
    setErrorInfo(null);
    setStep('export_confirm');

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
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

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
      };
    }
    const selectedSet = new Set(selectedExportRecordIds);
    const selectedMetadata = exportAccounts.filter((item) =>
      selectedSet.has(item.recordId),
    );
    return estimateExportQrBudget(selectedMetadata, MAX_EXPORT_QR_URI_BYTES);
  }, [exportAccounts, selectedExportRecordIds]);

  const generateExportQr = useCallback(async () => {
    const activeExpiresAt = exportExpiresAtRef.current;
    if (
      !exportSessionActiveRef.current ||
      selectedExportRecordIds.length === 0 ||
      exportQrBudget.exceedsLimit
    ) {
      return;
    }

    if (activeExpiresAt !== null && activeExpiresAt <= Date.now()) {
      advanceFlowGeneration();
      clearTransientSecrets();
      setLastAction('export');
      setErrorInfo({
        kind: 'session_expired',
        message: 'Export authorization session has expired.',
      });
      setStep('error');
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
      setErrorInfo({
        kind: 'session_expired',
        message: 'Export authorization session has expired.',
      });
      setStep('error');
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
      const uri = encodeGoogleAuthenticatorMigrationUri(selectedRecords);
      // Verify actual encoded URI byte size against single static QR capacity (real secrets
      // can exceed the 32-byte preflight estimate up to 128 bytes).
      if (measureExportQrUriBytes(uri) > MAX_EXPORT_QR_URI_BYTES) {
        setExportValidationError('oversized');
        setStep('export_select');
        return;
      }
      if (
        !mountedRef.current ||
        !exportSessionActiveRef.current ||
        (exportExpiresAtRef.current !== null &&
          exportExpiresAtRef.current <= Date.now())
      ) {
        return;
      }
      setExportQrUri(uri);
      setStep('export_qr');
    } catch (error) {
      if (!mountedRef.current) return;
      const classified = classifyTotpHardwareError(error);
      setErrorInfo(classified);
      setStep('error');
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    exportQrBudget.exceedsLimit,
    selectedExportRecordIds,
  ]);

  const startManualSyncTime = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets();
    setLastAction('sync_time');
    setErrorInfo(null);
    setSyncTimeResult(null);
    setStep('sync_time_confirm');

    try {
      const res = await client.syncDeviceTime({
        connectId,
        mode: 'manual_confirm',
      });
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      setSyncTimeResult(res);
      setDeviceTime({
        unixSecond: res.syncedTimestamp,
        lastSyncSecond: res.syncedTimestamp,
        hasSynced: res.applied,
      });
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
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

  const cancelPendingDeviceOperation = useCallback(async () => {
    advanceFlowGeneration();
    if (connectId && client.cancel) {
      void client.cancel(connectId).catch(() => undefined);
    }
    clearTransientSecrets();
    setErrorInfo(null);
    setStep('home');
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

  const returnHome = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets();
    setErrorInfo(null);
    setImportInsufficient(null);
    setStep('home');
    void refreshStatus();
  }, [advanceFlowGeneration, clearTransientSecrets, refreshStatus]);

  const retryScan = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets();
    setImportInsufficient(null);
    setErrorInfo(null);
    setStep('import_scan');
  }, [advanceFlowGeneration, clearTransientSecrets]);

  return {
    state: {
      step,
      loadingStatus,
      status,
      deviceTime,
      scanErrorCode,
      scanErrorMessage,
      importSourceLabel,
      importAccounts,
      importInsufficient,
      importResult,
      exportSessionActive,
      exportExpiresAt,
      exportRemainingSec,
      exportAccounts,
      selectedExportRecordIds,
      exportQrBudget,
      exportValidationError,
      exportQrUri,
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
      startManualSyncTime,
      cancelPendingDeviceOperation,
      returnHome,
      retryScan,
    },
  };
}
