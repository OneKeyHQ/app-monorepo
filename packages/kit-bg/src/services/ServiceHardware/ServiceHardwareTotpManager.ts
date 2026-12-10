import {
  DEVICE_CONTROL_ERROR_SUBCODE,
  HardwareTotpError,
  TOTP_ERROR_SUBCODE,
  classifyTotpHardwareError,
} from '@onekeyhq/shared/src/hardware/totpErrors';
import type {
  IHardwareErrorDomain,
  ITotpHardwareErrorInfo,
  ITotpHardwareErrorKind,
} from '@onekeyhq/shared/src/hardware/totpErrors';
import type {
  ITotpAlgorithm,
  ITotpDigits,
  ITotpExportSecretPayload,
} from '@onekeyhq/shared/src/utils/totpMigrationUtils';

export {
  DEVICE_CONTROL_ERROR_SUBCODE,
  HardwareTotpError,
  TOTP_ERROR_SUBCODE,
  classifyTotpHardwareError,
};
export type {
  IHardwareErrorDomain,
  ITotpHardwareErrorInfo,
  ITotpHardwareErrorKind,
};

export const TOTP_DEFAULT_CONFIRM_TIMEOUT_MS = 120_000;
export const TOTP_EXPORT_AUTH_TIMEOUT_MS = 180_000;
export const TOTP_SILENT_TIMEOUT_MS = 10_000;

export type ITotpDeviceStatus = {
  usedCount: number;
  maxCount: number;
  remainingCount: number;
  isFull: boolean;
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
  nextUnknown: boolean;
  usedCount: number;
  maxCount: number;
  batchId: number;
};

export type ITotpExportMetadataAccount = {
  recordId: number;
  issuer: string;
  account: string;
  algorithm: ITotpAlgorithm;
  digits: ITotpDigits;
  period: number;
};

export type ITotpExportResult = {
  total: number;
  batchId: number;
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
  deviceTotpExport?: (
    connectId: string,
    params?: { timeoutMs?: number },
  ) => ISdkResponse<ITotpExportResult>;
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

export type ITotpHardwareCallMode =
  | 'interactive'
  | 'interactive_no_ble_dialog'
  | 'background_silent';

export type ITotpServiceHost = {
  resolveSdkForConnectId: (params: {
    connectId: string;
    callMode: ITotpHardwareCallMode;
  }) => Promise<{
    compatibleConnectId: string;
    sdk: IHardwareTotpSdkBridge;
  }>;
  convertHardwareResponse: <T>(
    fn: () => ISdkResponse<T>,
    options?: { silentMode?: boolean },
  ) => Promise<T>;
  runOperation?: <T>(
    params: {
      connectId: string;
      callMode: ITotpHardwareCallMode;
      debugMethodName: string;
      suppressResultLog?: boolean;
    },
    operation: () => Promise<T>,
  ) => Promise<T>;
  isDeviceUnlocked?: (params: {
    compatibleConnectId: string;
    callMode: ITotpHardwareCallMode;
  }) => Promise<boolean | undefined>;
};

export class ServiceHardwareTotpManager {
  constructor(private readonly host: ITotpServiceHost) {}

  private runWithHostLease<T>(
    params: {
      connectId: string;
      callMode: ITotpHardwareCallMode;
      debugMethodName: string;
      suppressResultLog?: boolean;
    },
    operation: () => Promise<T>,
  ): Promise<T> {
    if (typeof this.host.runOperation === 'function') {
      return this.host.runOperation(params, operation);
    }
    return operation();
  }

  /**
   * Sensitive TOTP import/export calls MUST NOT route through the shared
   * `convertHardwareResponse` / `convertDeviceResponse` helper, because that
   * helper logs rejected SDK errors verbatim and forwards unmapped raw device
   * messages into `UnknownHardwareError` / `DeviceStageBurst`. Classify every
   * failure right at the SDK boundary into a `HardwareTotpError` carrying only
   * an app-authored message and allowlisted numeric metadata.
   */
  private async callSensitiveTotpSdk<T>(fn: () => ISdkResponse<T>): Promise<T> {
    let response: Awaited<ISdkResponse<T>>;
    try {
      response = await fn();
    } catch (error) {
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'totp', {
          trustSerializedInfo: false,
        }),
      );
    }
    if (!response || response.success !== true) {
      const failurePayload =
        response && response.success === false ? response.payload : undefined;
      throw new HardwareTotpError(
        classifyTotpHardwareError({ payload: failurePayload }, 'totp', {
          trustSerializedInfo: false,
        }),
      );
    }
    return response.payload;
  }

  async getTotpStatus({
    connectId,
    timeoutMs,
    interactive = false,
  }: {
    connectId: string;
    timeoutMs?: number;
    interactive?: boolean;
  }): Promise<ITotpDeviceStatus> {
    const callMode: ITotpHardwareCallMode = interactive
      ? 'interactive'
      : 'interactive_no_ble_dialog';
    const effectiveTimeout =
      timeoutMs ??
      (interactive ? TOTP_DEFAULT_CONFIRM_TIMEOUT_MS : TOTP_SILENT_TIMEOUT_MS);
    try {
      return await this.runWithHostLease(
        {
          connectId,
          callMode,
          debugMethodName: 'serviceHardware.getDeviceTotpStatus',
        },
        async () => {
          const { compatibleConnectId, sdk } =
            await this.host.resolveSdkForConnectId({ connectId, callMode });
          if (typeof sdk.deviceTotpGetStatus !== 'function') {
            throw new HardwareTotpError({
              kind: 'unsupported',
              message: 'Hardware SDK does not support deviceTotpGetStatus.',
            });
          }
          // Non-interactive mount probes check live runtime unlock state first so
          // opening the Authenticator page does not ambush a locked device with a PIN dialog.
          if (
            !interactive &&
            typeof this.host.isDeviceUnlocked === 'function'
          ) {
            const unlocked = await this.host.isDeviceUnlocked({
              compatibleConnectId,
              callMode,
            });
            if (unlocked === false) {
              throw new HardwareTotpError({
                kind: 'device_locked',
                subcode: TOTP_ERROR_SUBCODE.DeviceLocked,
                message: 'Device is locked.',
              });
            }
          }
          return this.host.convertHardwareResponse(
            () =>
              sdk.deviceTotpGetStatus!(compatibleConnectId, {
                timeoutMs: effectiveTimeout,
              }),
            { silentMode: !interactive },
          );
        },
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
    }
  }

  async importTotpAccounts({
    connectId,
    accounts,
    timeoutMs = TOTP_DEFAULT_CONFIRM_TIMEOUT_MS,
  }: {
    connectId: string;
    accounts: ITotpAccountImportPayload[];
    timeoutMs?: number;
  }): Promise<ITotpImportResult> {
    try {
      return await this.runWithHostLease(
        {
          connectId,
          callMode: 'interactive',
          debugMethodName: 'serviceHardware.importDeviceTotpAccounts',
          suppressResultLog: true,
        },
        async () => {
          try {
            const { compatibleConnectId, sdk } =
              await this.host.resolveSdkForConnectId({
                connectId,
                callMode: 'interactive',
              });
            if (typeof sdk.deviceTotpImport !== 'function') {
              throw new HardwareTotpError({
                kind: 'unsupported',
                message: 'Hardware SDK does not support deviceTotpImport.',
              });
            }
            const sdkAccounts = accounts.map((item) => ({
              issuer: item.issuer,
              // firmware-pro2 TotpRecord.account is required (1..128 bytes); fall back to issuer if needed.
              account: item.account || item.issuer,
              secret: item.secretHex,
              algorithm: item.algorithm,
              digits: item.digits,
              period: item.period,
            }));
            try {
              return await this.callSensitiveTotpSdk(() =>
                sdk.deviceTotpImport!(compatibleConnectId, {
                  timeoutMs,
                  accounts: sdkAccounts,
                }),
              );
            } finally {
              for (const item of sdkAccounts) {
                item.secret = '';
              }
              sdkAccounts.length = 0;
            }
          } catch (error) {
            if (error instanceof HardwareTotpError) {
              throw error;
            }
            throw new HardwareTotpError(
              classifyTotpHardwareError(error, 'totp', {
                trustSerializedInfo: false,
              }),
            );
          }
        },
      );
    } catch (error) {
      if (error instanceof HardwareTotpError) {
        throw error;
      }
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'totp', {
          trustSerializedInfo: false,
        }),
      );
    }
  }

  async exportTotpAccounts({
    connectId,
    timeoutMs = TOTP_EXPORT_AUTH_TIMEOUT_MS,
  }: {
    connectId: string;
    timeoutMs?: number;
  }): Promise<ITotpExportResult> {
    try {
      return await this.runWithHostLease(
        {
          connectId,
          callMode: 'interactive',
          debugMethodName: 'serviceHardware.exportDeviceTotpAccounts',
          suppressResultLog: true,
        },
        async () => {
          try {
            const { compatibleConnectId, sdk } =
              await this.host.resolveSdkForConnectId({
                connectId,
                callMode: 'interactive',
              });
            if (typeof sdk.deviceTotpExport !== 'function') {
              throw new HardwareTotpError({
                kind: 'unsupported',
                message: 'Hardware SDK does not support deviceTotpExport.',
              });
            }
            return await this.callSensitiveTotpSdk(() =>
              sdk.deviceTotpExport!(compatibleConnectId, { timeoutMs }),
            );
          } catch (error) {
            if (error instanceof HardwareTotpError) {
              throw error;
            }
            throw new HardwareTotpError(
              classifyTotpHardwareError(error, 'totp', {
                trustSerializedInfo: false,
              }),
            );
          }
        },
      );
    } catch (error) {
      if (error instanceof HardwareTotpError) {
        throw error;
      }
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'totp', {
          trustSerializedInfo: false,
        }),
      );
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
    const callMode: ITotpHardwareCallMode = isSilent
      ? 'background_silent'
      : 'interactive';
    const effectiveTimeout =
      timeoutMs ??
      (isSilent ? TOTP_SILENT_TIMEOUT_MS : TOTP_DEFAULT_CONFIRM_TIMEOUT_MS);
    // Preserve explicit caller timestamps; when omitted, let the SDK sample
    // Date.now() immediately before wire transmission (after BLE pairing/connect).
    const explicitUnixSecond = unixSecond ?? unixTimestamp;
    try {
      return await this.runWithHostLease(
        {
          connectId,
          callMode,
          debugMethodName: 'serviceHardware.syncDeviceTime',
        },
        async () => {
          const { compatibleConnectId, sdk } =
            await this.host.resolveSdkForConnectId({ connectId, callMode });
          if (typeof sdk.deviceTimeSync !== 'function') {
            throw new HardwareTotpError({
              kind: 'unsupported',
              message: 'Hardware SDK does not support deviceTimeSync.',
            });
          }
          return this.host.convertHardwareResponse(
            () =>
              sdk.deviceTimeSync!(compatibleConnectId, {
                ...(explicitUnixSecond !== undefined
                  ? {
                      unixSecond: explicitUnixSecond,
                      unixTimestamp: explicitUnixSecond,
                    }
                  : {}),
                mode,
                timeoutMs: effectiveTimeout,
              }),
            { silentMode: isSilent },
          );
        },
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
      return await this.runWithHostLease(
        {
          connectId,
          callMode: 'interactive_no_ble_dialog',
          debugMethodName: 'serviceHardware.getDeviceTime',
        },
        async () => {
          const { compatibleConnectId, sdk } =
            await this.host.resolveSdkForConnectId({
              connectId,
              callMode: 'interactive_no_ble_dialog',
            });
          if (typeof sdk.deviceTimeGet !== 'function') {
            throw new HardwareTotpError({
              kind: 'unsupported',
              message: 'Hardware SDK does not support deviceTimeGet.',
            });
          }
          return this.host.convertHardwareResponse(
            () => sdk.deviceTimeGet!(compatibleConnectId, { timeoutMs }),
            { silentMode: true },
          );
        },
      );
    } catch (error) {
      throw new HardwareTotpError(
        classifyTotpHardwareError(error, 'device_control'),
      );
    }
  }
}
