import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AppState } from 'react-native';

import type {
  IDeviceTimeGetResult,
  IDeviceTimeSyncResult,
  ITotpAccountImportPayload,
  ITotpDeviceStatus,
  ITotpExportAuthorizeResult,
  ITotpExportMetadataAccount,
  ITotpExportSecretsResult,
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
  ITotpQrParseErrorCode,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';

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
    requestId?: string;
    accounts: ITotpAccountImportPayload[];
    timeoutMs?: number;
  }) => Promise<ITotpImportResult>;
  authorizeDeviceTotpExport: (params: {
    connectId: string;
    timeoutMs?: number;
  }) => Promise<ITotpExportAuthorizeResult>;
  fetchDeviceTotpExportSecrets: (params: {
    connectId: string;
    sessionId: string;
    recordIds: number[];
    timeoutMs?: number;
  }) => Promise<ITotpExportSecretsResult>;
  closeDeviceTotpExportSession: (params: {
    connectId: string;
    sessionId: string;
    timeoutMs?: number;
  }) => Promise<void>;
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
  exportSessionId: string | null;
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

function generateClientRequestId(): string {
  const randomPart = Math.random().toString(16).slice(2, 14);
  return `app-totp-${Date.now().toString(16)}-${randomPart}`;
}

/**
 * Pure in-memory session state machine for Pro 2 Authenticator (TOTP).
 *
 * Security invariants:
 * - Never persists scanned QR URIs, parsed secrets, or exported migration QR strings to disk,
 *   clipboard, logs, telemetry, or crash reports.
 * - Automatically wipes transient secret buffers and closes the hardware export session on
 *   unmount, app background/lock, session TTL expiration, or hardware disconnection.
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
  const [exportSessionId, setExportSessionId] = useState<string | null>(null);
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
  const exportSessionIdRef = useRef<string | null>(null);
  const exportExpiresAtRef = useRef<number | null>(null);
  const activeStepRef = useRef<IAuthenticatorStep>('home');
  const mountedRef = useRef(true);
  // Monotonic token incremented whenever a flow is cancelled, reset, or superseded so
  // late-settling hardware responses cannot overwrite newer UI state or leak sessions.
  const flowGenerationRef = useRef(0);

  importAccountsRef.current = importAccounts;
  exportSessionIdRef.current = exportSessionId;
  exportExpiresAtRef.current = exportExpiresAt;
  activeStepRef.current = step;

  const advanceFlowGeneration = useCallback(() => {
    flowGenerationRef.current += 1;
    return flowGenerationRef.current;
  }, []);

  const clearTransientSecrets = useCallback(
    (options?: { closeRemoteExportSession?: boolean }) => {
      if (importAccountsRef.current.length > 0) {
        wipeParsedTotpAccounts(importAccountsRef.current);
        importAccountsRef.current = [];
      }
      const activeSessionId = exportSessionIdRef.current;
      exportSessionIdRef.current = null;
      exportExpiresAtRef.current = null;
      if (
        options?.closeRemoteExportSession !== false &&
        activeSessionId &&
        connectId
      ) {
        void client
          .closeDeviceTotpExportSession({
            connectId,
            sessionId: activeSessionId,
          })
          .catch(() => undefined);
      }

      if (!mountedRef.current) return;
      setImportAccounts([]);
      setImportSourceLabel('');
      setScanErrorCode(null);
      setScanErrorMessage(null);
      setExportSessionId(null);
      setExportExpiresAt(null);
      setExportRemainingSec(null);
      setExportAccounts([]);
      setSelectedExportRecordIds([]);
      setExportValidationError(null);
      setExportQrUri(null);
    },
    [client, connectId],
  );

  const refreshStatus =
    useCallback(async (): Promise<ITotpDeviceStatus | null> => {
      if (!connectId) return null;
      setLoadingStatus(true);
      setLastAction('status');
      // Fetch real firmware-pro2 DeviceTimeGet (60471) independently so clock status works
      // even on firmware that only ships feat/utc_sync before DeviceTotp* merges.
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
      clearTransientSecrets({ closeRemoteExportSession: true });
    };
  }, [clearTransientSecrets, refreshStatus]);

  // Wipe sensitive in-memory data immediately whenever the app moves to background or locks.
  useEffect(() => {
    const wipeIfSensitive = () => {
      const hadSensitiveFlow =
        importAccountsRef.current.length > 0 ||
        exportSessionIdRef.current !== null ||
        activeStepRef.current === 'export_qr' ||
        activeStepRef.current === 'export_select' ||
        activeStepRef.current === 'export_confirm' ||
        activeStepRef.current === 'export_generating' ||
        activeStepRef.current === 'import_review' ||
        activeStepRef.current === 'import_confirm';
      if (hadSensitiveFlow) {
        advanceFlowGeneration();
        clearTransientSecrets({ closeRemoteExportSession: true });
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

  // Export session TTL countdown: auto-wipe secrets and show session-expired error on timeout.
  useEffect(() => {
    if (!exportExpiresAt || !exportSessionId) {
      setExportRemainingSec(null);
      return;
    }
    const updateCountdown = () => {
      const remainingMs = exportExpiresAt - Date.now();
      if (remainingMs <= 0) {
        // Invalidate any in-flight export secret request before clearing transient state so a
        // late-settling response cannot repopulate an expired QR code without a countdown.
        advanceFlowGeneration();
        clearTransientSecrets({ closeRemoteExportSession: true });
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
    exportSessionId,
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
            clearTransientSecrets({ closeRemoteExportSession: false });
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
    clearTransientSecrets({ closeRemoteExportSession: true });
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
      clearTransientSecrets({ closeRemoteExportSession: false });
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
        account: item.account,
        secretHex: item.secretHex,
        algorithm: item.algorithm,
        digits: item.digits,
        period: item.period,
      }));

    try {
      const res = await client.importDeviceTotpAccounts({
        connectId,
        requestId: generateClientRequestId(),
        accounts: payloadAccounts,
      });
      // Immediately clear secret material from memory after commit.
      clearTransientSecrets({ closeRemoteExportSession: false });
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      setImportResult(res);
      setStatus((prev) => ({
        ...(prev ?? {
          usedCount: res.usedCount,
          maxCount: res.maxCount,
          remainingCount: Math.max(0, res.maxCount - res.usedCount),
          isFull: res.usedCount >= res.maxCount,
        }),
        usedCount: res.usedCount,
        maxCount: res.maxCount,
        remainingCount: Math.max(0, res.maxCount - res.usedCount),
        isFull: res.usedCount >= res.maxCount,
      }));
      setStep('import_success');
    } catch (error) {
      const classified = classifyTotpHardwareError(error);
      clearTransientSecrets({ closeRemoteExportSession: false });
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;

      if (classified.kind === 'capacity_full') {
        const nextMax = classified.maxCount ?? maxCount;
        const nextUsed = classified.usedCount ?? nextMax;
        setStatus((prev) => ({
          ...(prev ?? {
            usedCount: nextUsed,
            maxCount: nextMax,
            remainingCount: 0,
            isFull: true,
          }),
          usedCount: nextUsed,
          maxCount: nextMax,
          remainingCount: 0,
          isFull: true,
        }));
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
    clearTransientSecrets({ closeRemoteExportSession: true });
    setLastAction('export');
    setErrorInfo(null);
    setStep('export_confirm');

    try {
      const auth = await client.authorizeDeviceTotpExport({ connectId });
      if (!mountedRef.current || gen !== flowGenerationRef.current) {
        void client
          .closeDeviceTotpExportSession({
            connectId,
            sessionId: auth.sessionId,
          })
          .catch(() => undefined);
        return;
      }
      setExportSessionId(auth.sessionId);
      setExportExpiresAt(auth.expiresAt);
      setExportAccounts(auth.accounts);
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
    const activeSessionId = exportSessionIdRef.current;
    const activeExpiresAt = exportExpiresAtRef.current;
    if (
      !activeSessionId ||
      selectedExportRecordIds.length === 0 ||
      exportQrBudget.exceedsLimit
    ) {
      return;
    }

    if (activeExpiresAt !== null && activeExpiresAt <= Date.now()) {
      advanceFlowGeneration();
      clearTransientSecrets({ closeRemoteExportSession: true });
      setLastAction('export');
      setErrorInfo({
        kind: 'session_expired',
        message: 'Export authorization session has expired.',
      });
      setStep('error');
      return;
    }

    const selectedSet = new Set(selectedExportRecordIds);
    const hasCustomPeriod = exportAccounts.some(
      (item) =>
        selectedSet.has(item.recordId) &&
        item.period !== undefined &&
        item.period !== TOTP_DEFAULT_PERIOD,
    );
    if (hasCustomPeriod) {
      setExportValidationError('unsupported_period');
      return;
    }

    const gen = advanceFlowGeneration();
    setLastAction('export');
    setErrorInfo(null);
    setExportValidationError(null);
    setStep('export_generating');

    try {
      const secretsRes = await client.fetchDeviceTotpExportSecrets({
        connectId,
        sessionId: activeSessionId,
        recordIds: selectedExportRecordIds,
      });
      const uri = encodeGoogleAuthenticatorMigrationUri(secretsRes.accounts);
      // Clear secretHex immediately after encoding QR URI.
      for (const item of secretsRes.accounts) {
        item.secretHex = '';
      }
      if (
        !mountedRef.current ||
        gen !== flowGenerationRef.current ||
        exportSessionIdRef.current !== activeSessionId ||
        (exportExpiresAtRef.current !== null &&
          exportExpiresAtRef.current <= Date.now())
      ) {
        return;
      }
      // Re-verify actual encoded URI byte size against single static QR capacity (real secrets
      // can exceed the 32-byte preflight estimate up to 128 bytes).
      if (measureExportQrUriBytes(uri) > MAX_EXPORT_QR_URI_BYTES) {
        setExportValidationError('oversized');
        setStep('export_select');
        return;
      }
      setExportQrUri(uri);
      setStep('export_qr');
    } catch (error) {
      if (!mountedRef.current || gen !== flowGenerationRef.current) return;
      const classified = classifyTotpHardwareError(error);
      if (classified.kind === 'session_expired') {
        clearTransientSecrets({ closeRemoteExportSession: false });
      }
      setErrorInfo(classified);
      setStep('error');
    }
  }, [
    advanceFlowGeneration,
    clearTransientSecrets,
    client,
    connectId,
    exportAccounts,
    exportQrBudget.exceedsLimit,
    selectedExportRecordIds,
  ]);

  const startManualSyncTime = useCallback(async () => {
    const gen = advanceFlowGeneration();
    clearTransientSecrets({ closeRemoteExportSession: true });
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
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              timeSynced: res.applied,
              deviceTimestamp: res.syncedTimestamp,
            }
          : prev,
      );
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
    clearTransientSecrets({ closeRemoteExportSession: true });
    setErrorInfo(null);
    setStep('home');
  }, [advanceFlowGeneration, clearTransientSecrets, client, connectId]);

  const returnHome = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets({ closeRemoteExportSession: true });
    setErrorInfo(null);
    setImportInsufficient(null);
    setStep('home');
    void refreshStatus();
  }, [advanceFlowGeneration, clearTransientSecrets, refreshStatus]);

  const retryScan = useCallback(() => {
    advanceFlowGeneration();
    clearTransientSecrets({ closeRemoteExportSession: false });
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
      exportSessionId,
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
