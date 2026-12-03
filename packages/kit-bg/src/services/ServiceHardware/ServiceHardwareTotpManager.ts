import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import type {
  ITotpAlgorithm,
  ITotpDigits,
  ITotpExportSecretPayload,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';
import { TOTP_DEFAULT_MAX_ACCOUNTS } from '@onekeyhq/shared/src/utils/totpMigrationUtils';

import { HardwareTotpError } from './ServiceHardwareTotpError';

export { HardwareTotpError };

export const TOTP_ERROR_SUBCODE = {
  None: 0,
  CapacityFull: 1,
  InsufficientCapacity: 2,
  ActionCancelled: 3,
  MainPinRequired: 4,
  PinInvalid: 5,
  SessionExpired: 6,
  SessionInvalid: 7,
  InvalidAccountData: 8,
  Busy: 9,
  DeviceLocked: 10,
  Timeout: 11,
  PersistFailed: 12,
} as const;

// DeviceErrorCode values from firmware-pro2 messages_device_control.proto
// (used by DeviceTimeSync / DeviceTimeGet — distinct namespace from TotpErrorCode).
export const DEVICE_CONTROL_ERROR_SUBCODE = {
  None: 0,
  Busy: 1,
  NotInitialized: 2,
  ActionCancelled: 3,
  PinAlreadyUsed: 4,
  PersistFailed: 5,
  SeError: 6,
  InvalidLanguage: 7,
  WallpaperNotUsable: 8,
  DeviceLocked: 9,
} as const;

export type IHardwareErrorDomain = 'totp' | 'device_control';

export const TOTP_DEFAULT_CONFIRM_TIMEOUT_MS = 60_000;
export const TOTP_SILENT_TIMEOUT_MS = 10_000;

export type ITotpDeviceStatus = {
  usedCount: number;
  maxCount: number;
  remainingCount: number;
  isFull: boolean;
  timeSynced?: boolean;
  deviceTimestamp?: number;
  lastImportRequestId?: string;
  requiresMainPin?: boolean;
};

export type ITotpAccountImportPayload = {
  issuer: string;
  account: string;
  secretHex: string;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
};

export type ITotpImportResult = {
  importedCount: number;
  usedCount: number;
  maxCount: number;
  requestId: string;
  verifiedByStatusFallback?: boolean;
};

export type ITotpExportMetadataAccount = {
  recordId: number;
  issuer: string;
  account: string;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
};

export type ITotpExportAuthorizeResult = {
  sessionId: string;
  expiresInMs: number;
  expiresAt: number;
  accounts: ITotpExportMetadataAccount[];
};

export type ITotpExportSecretsResult = {
  sessionId: string;
  accounts: ITotpExportSecretPayload[];
};

export type IDeviceTimeSyncMode = 'manual_confirm' | 'background_silent';

export type IDeviceTimeSyncResult = {
  syncedTimestamp: number;
  applied: boolean;
  mode: IDeviceTimeSyncMode;
};

export type IDeviceTimeGetResult = {
  unixSecond: number;
  lastSyncSecond: number;
  hasSynced: boolean;
};

export type ITotpHardwareErrorKind =
  | 'capacity_full'
  | 'insufficient_capacity'
  | 'cancelled'
  | 'main_pin_required'
  | 'pin_invalid'
  | 'session_expired'
  | 'timeout'
  | 'disconnected'
  | 'busy'
  | 'not_initialized'
  | 'unsupported'
  | 'invalid_data'
  | 'unknown';

export type ITotpHardwareErrorInfo = {
  kind: ITotpHardwareErrorKind;
  subcode?: number;
  usedCount?: number;
  maxCount?: number;
  remainingCount?: number;
  requestedCount?: number;
  message: string;
};

type ISdkResponse<T> = Promise<
  | { success: true; payload: T }
  | {
      success: false;
      payload: {
        error?: string;
        code?: number;
        params?: Record<string, unknown>;
      };
    }
>;

export type IHardwareTotpSdkBridge = {
  deviceTotpGetStatus?: (
    connectId: string,
    params?: { timeoutMs?: number },
  ) => ISdkResponse<ITotpDeviceStatus>;
  deviceTotpImport?: (
    connectId: string,
    params: {
      requestId?: string;
      accounts: Array<{
        issuer: string;
        account: string;
        secret: string;
        algorithm: ITotpAlgorithm;
        digits: ITotpDigits;
        period: number;
      }>;
      timeoutMs?: number;
    },
  ) => ISdkResponse<ITotpImportResult>;
  deviceTotpExportAuthorize?: (
    connectId: string,
    params?: { timeoutMs?: number },
  ) => ISdkResponse<ITotpExportAuthorizeResult>;
  deviceTotpExportSecrets?: (
    connectId: string,
    params: {
      sessionId: string;
      recordIds: number[];
      timeoutMs?: number;
    },
  ) => ISdkResponse<ITotpExportSecretsResult>;
  deviceTotpExportClose?: (
    connectId: string,
    params: {
      sessionId: string;
      timeoutMs?: number;
    },
  ) => ISdkResponse<{ closed: true }>;
  deviceTimeSync?: (
    connectId: string,
    params?: {
      unixSecond?: number;
      unixTimestamp?: number;
      mode?: IDeviceTimeSyncMode;
      timeoutMs?: number;
    },
  ) => ISdkResponse<IDeviceTimeSyncResult>;
  deviceTimeGet?: (
    connectId: string,
    params?: {
      timeoutMs?: number;
    },
  ) => ISdkResponse<IDeviceTimeGetResult>;
};

export type ITotpServiceHost = {
  resolveSdkForConnectId: (params: {
    connectId: string;
    silent: boolean;
  }) => Promise<{
    compatibleConnectId: string;
    sdk: IHardwareTotpSdkBridge;
  }>;
  convertHardwareResponse: <T>(
    fn: () => ISdkResponse<T>,
    options?: { silentMode?: boolean },
  ) => Promise<T>;
};

function extractNumericField(
  record: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const val = record?.[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

/**
 * Classifies SDK/transport errors into safe, user-facing error kinds without ever exposing
 * raw TOTP secrets or QR payloads.
 */
export function classifyTotpHardwareError(
  error: unknown,
  domain: IHardwareErrorDomain = 'totp',
): ITotpHardwareErrorInfo {
  if (error instanceof HardwareTotpError) {
    return error.info;
  }

  const record =
    error && typeof error === 'object'
      ? (error as {
          code?: number;
          errorCode?: number;
          message?: string;
          params?: Record<string, unknown>;
          data?: Record<string, unknown>;
        })
      : undefined;

  const code = record?.code ?? record?.errorCode;
  const params = record?.params ?? record?.data;
  const subcode = extractNumericField(params, 'subcode');
  const usedCount = extractNumericField(params, 'usedCount');
  const maxCount = extractNumericField(params, 'maxCount');
  const remainingCount = extractNumericField(params, 'remainingCount');
  const requestedCount = extractNumericField(params, 'requestedCount');
  const rawMessage = typeof record?.message === 'string' ? record.message : '';
  const lower = rawMessage.toLowerCase();

  if (domain === 'device_control') {
    if (
      code === HardwareErrorCode.DeviceBusy ||
      subcode === DEVICE_CONTROL_ERROR_SUBCODE.Busy ||
      lower.includes('time request unavailable') ||
      lower.includes('time sync unavailable') ||
      lower.includes('time sync busy')
    ) {
      return {
        kind: 'busy',
        subcode,
        message: 'Device is busy with another operation.',
      };
    }
    if (
      code === HardwareErrorCode.NotInitialized ||
      subcode === DEVICE_CONTROL_ERROR_SUBCODE.NotInitialized ||
      lower.includes('wallet not initialized')
    ) {
      return {
        kind: 'not_initialized',
        subcode,
        message: 'Device is not initialized yet.',
      };
    }
    if (
      subcode === DEVICE_CONTROL_ERROR_SUBCODE.ActionCancelled ||
      code === HardwareErrorCode.ActionCancelled ||
      code === HardwareErrorCode.PinCancelled ||
      lower.includes('cancel')
    ) {
      return {
        kind: 'cancelled',
        subcode,
        message: 'Operation was cancelled.',
      };
    }
    if (
      code === HardwareErrorCode.PollingTimeout ||
      code === HardwareErrorCode.BridgeTimeoutError ||
      lower.includes('timeout') ||
      lower.includes('timed out')
    ) {
      return {
        kind: 'timeout',
        subcode,
        message: 'Device time sync timed out.',
      };
    }
    if (
      code === HardwareErrorCode.BleDeviceDisconnected ||
      lower.includes('disconnect')
    ) {
      return {
        kind: 'disconnected',
        subcode,
        message: 'Device disconnected.',
      };
    }
    if (
      code === HardwareErrorCode.DeviceNotSupportMethod ||
      lower.includes('not support')
    ) {
      return {
        kind: 'unsupported',
        subcode,
        message: 'Current firmware does not support device time sync.',
      };
    }
    if (
      code === HardwareErrorCode.CallMethodInvalidParameter ||
      lower.includes('invalid time')
    ) {
      return {
        kind: 'invalid_data',
        subcode,
        message: 'Invalid timestamp for device time sync.',
      };
    }
    return {
      kind: 'unknown',
      subcode,
      message: 'Device time sync failed.',
    };
  }

  if (subcode === TOTP_ERROR_SUBCODE.CapacityFull) {
    return {
      kind: 'capacity_full',
      subcode,
      usedCount,
      maxCount: maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS,
      remainingCount: 0,
      requestedCount,
      message: 'Authenticator account capacity is full.',
    };
  }
  if (subcode === TOTP_ERROR_SUBCODE.InsufficientCapacity) {
    return {
      kind: 'insufficient_capacity',
      subcode,
      usedCount,
      maxCount: maxCount ?? TOTP_DEFAULT_MAX_ACCOUNTS,
      remainingCount,
      requestedCount,
      message: 'Not enough remaining Authenticator slots on the device.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.SessionExpired ||
    subcode === TOTP_ERROR_SUBCODE.SessionInvalid
  ) {
    return {
      kind: 'session_expired',
      subcode,
      message: 'Export authorization session has expired.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.MainPinRequired ||
    code === HardwareErrorCode.DeviceCheckUnlockTypeError
  ) {
    return {
      kind: 'main_pin_required',
      subcode,
      message: 'Main PIN verification is required.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.PinInvalid ||
    code === HardwareErrorCode.PinInvalid
  ) {
    return {
      kind: 'pin_invalid',
      subcode,
      message: 'PIN verification failed.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.ActionCancelled ||
    code === HardwareErrorCode.ActionCancelled ||
    code === HardwareErrorCode.PinCancelled ||
    lower.includes('cancel')
  ) {
    return {
      kind: 'cancelled',
      subcode,
      message: 'Operation was cancelled.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.Timeout ||
    code === HardwareErrorCode.PollingTimeout ||
    code === HardwareErrorCode.BridgeTimeoutError ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    return {
      kind: 'timeout',
      subcode,
      message: 'Device confirmation timed out.',
    };
  }
  if (
    code === HardwareErrorCode.BleDeviceDisconnected ||
    lower.includes('disconnect')
  ) {
    return {
      kind: 'disconnected',
      subcode,
      message: 'Device disconnected.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.Busy ||
    code === HardwareErrorCode.DeviceBusy
  ) {
    return {
      kind: 'busy',
      subcode,
      message: 'Device is busy with another operation.',
    };
  }
  if (
    code === HardwareErrorCode.DeviceNotSupportMethod ||
    lower.includes('not support')
  ) {
    return {
      kind: 'unsupported',
      subcode,
      message: 'Current firmware does not support Authenticator sync.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.InvalidAccountData ||
    code === HardwareErrorCode.CallMethodInvalidParameter
  ) {
    return {
      kind: 'invalid_data',
      subcode,
      message: 'Invalid Authenticator account data.',
    };
  }

  return {
    kind: 'unknown',
    subcode,
    message: 'Authenticator operation failed.',
  };
}

export class ServiceHardwareTotpManager {
  constructor(private readonly host: ITotpServiceHost) {}

  async getTotpStatus({
    connectId,
    timeoutMs = TOTP_SILENT_TIMEOUT_MS,
  }: {
    connectId: string;
    timeoutMs?: number;
  }): Promise<ITotpDeviceStatus> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: true });
      if (typeof sdk.deviceTotpGetStatus !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTotpGetStatus.',
        });
      }
      return await this.host.convertHardwareResponse(
        () => sdk.deviceTotpGetStatus!(compatibleConnectId, { timeoutMs }),
        { silentMode: true },
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
    }
  }

  async importTotpAccounts({
    connectId,
    requestId,
    accounts,
    timeoutMs = TOTP_DEFAULT_CONFIRM_TIMEOUT_MS,
  }: {
    connectId: string;
    requestId?: string;
    accounts: ITotpAccountImportPayload[];
    timeoutMs?: number;
  }): Promise<ITotpImportResult> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: false });
      if (typeof sdk.deviceTotpImport !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTotpImport.',
        });
      }
      return await this.host.convertHardwareResponse(() =>
        sdk.deviceTotpImport!(compatibleConnectId, {
          requestId,
          timeoutMs,
          accounts: accounts.map((item) => ({
            issuer: item.issuer,
            account: item.account,
            secret: item.secretHex,
            algorithm: item.algorithm,
            digits: item.digits,
            period: item.period,
          })),
        }),
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
    }
  }

  async authorizeTotpExport({
    connectId,
    timeoutMs = TOTP_DEFAULT_CONFIRM_TIMEOUT_MS,
  }: {
    connectId: string;
    timeoutMs?: number;
  }): Promise<ITotpExportAuthorizeResult> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: false });
      if (typeof sdk.deviceTotpExportAuthorize !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTotpExportAuthorize.',
        });
      }
      return await this.host.convertHardwareResponse(() =>
        sdk.deviceTotpExportAuthorize!(compatibleConnectId, { timeoutMs }),
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
    }
  }

  async fetchTotpExportSecrets({
    connectId,
    sessionId,
    recordIds,
    timeoutMs = TOTP_DEFAULT_CONFIRM_TIMEOUT_MS,
  }: {
    connectId: string;
    sessionId: string;
    recordIds: number[];
    timeoutMs?: number;
  }): Promise<ITotpExportSecretsResult> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: true });
      if (typeof sdk.deviceTotpExportSecrets !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTotpExportSecrets.',
        });
      }
      return await this.host.convertHardwareResponse(
        () =>
          sdk.deviceTotpExportSecrets!(compatibleConnectId, {
            sessionId,
            recordIds,
            timeoutMs,
          }),
        { silentMode: true },
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
    }
  }

  async closeTotpExportSession({
    connectId,
    sessionId,
    timeoutMs = TOTP_SILENT_TIMEOUT_MS,
  }: {
    connectId: string;
    sessionId: string;
    timeoutMs?: number;
  }): Promise<void> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: true });
      if (typeof sdk.deviceTotpExportClose !== 'function') {
        return;
      }
      await this.host.convertHardwareResponse(
        () =>
          sdk.deviceTotpExportClose!(compatibleConnectId, {
            sessionId,
            timeoutMs,
          }),
        { silentMode: true },
      );
    } catch {
      // Best-effort cleanup on close/background/disconnect; never surface teardown errors.
    }
  }

  async syncDeviceTime({
    connectId,
    unixSecond,
    unixTimestamp,
    mode = 'manual_confirm',
    timeoutMs,
  }: {
    connectId: string;
    unixSecond?: number;
    unixTimestamp?: number;
    mode?: IDeviceTimeSyncMode;
    timeoutMs?: number;
  }): Promise<IDeviceTimeSyncResult> {
    const isSilent = mode === 'background_silent';
    const effectiveTimeout =
      timeoutMs ??
      (isSilent ? TOTP_SILENT_TIMEOUT_MS : TOTP_DEFAULT_CONFIRM_TIMEOUT_MS);
    const resolvedUnixSecond =
      unixSecond ?? unixTimestamp ?? Math.floor(Date.now() / 1000);
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: isSilent });
      if (typeof sdk.deviceTimeSync !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTimeSync.',
        });
      }
      return await this.host.convertHardwareResponse(
        () =>
          sdk.deviceTimeSync!(compatibleConnectId, {
            unixSecond: resolvedUnixSecond,
            unixTimestamp: resolvedUnixSecond,
            mode,
            timeoutMs: effectiveTimeout,
          }),
        isSilent ? { silentMode: true } : undefined,
      );
    } catch (error) {
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'device_control'),
      );
    }
  }

  async getDeviceTime({
    connectId,
    timeoutMs = TOTP_SILENT_TIMEOUT_MS,
  }: {
    connectId: string;
    timeoutMs?: number;
  }): Promise<IDeviceTimeGetResult> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: true });
      if (typeof sdk.deviceTimeGet !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTimeGet.',
        });
      }
      return await this.host.convertHardwareResponse(
        () => sdk.deviceTimeGet!(compatibleConnectId, { timeoutMs }),
        { silentMode: true },
      );
    } catch (error) {
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'device_control'),
      );
    }
  }
}
