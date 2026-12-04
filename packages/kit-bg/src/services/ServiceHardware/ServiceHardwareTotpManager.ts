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
    accounts,
    timeoutMs = TOTP_DEFAULT_CONFIRM_TIMEOUT_MS,
  }: {
    connectId: string;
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
          timeoutMs,
          accounts: accounts.map((item) => ({
            issuer: item.issuer,
            // firmware-pro2 TotpRecord.account is required (1..128 bytes); fall back to issuer if needed.
            account: item.account || item.issuer,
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

  async exportTotpAccounts({
    connectId,
    timeoutMs = TOTP_EXPORT_AUTH_TIMEOUT_MS,
  }: {
    connectId: string;
    timeoutMs?: number;
  }): Promise<ITotpExportResult> {
    try {
      const { compatibleConnectId, sdk } =
        await this.host.resolveSdkForConnectId({ connectId, silent: false });
      if (typeof sdk.deviceTotpExport !== 'function') {
        throw new HardwareTotpError({
          kind: 'unsupported',
          message: 'Hardware SDK does not support deviceTotpExport.',
        });
      }
      return await this.host.convertHardwareResponse(() =>
        sdk.deviceTotpExport!(compatibleConnectId, { timeoutMs }),
      );
    } catch (error) {
      throw new HardwareTotpError(classifyTotpHardwareError(error));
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
        { silentMode: isSilent },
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
