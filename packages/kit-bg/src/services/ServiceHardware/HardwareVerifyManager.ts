import { EDeviceType, EFirmwareType } from '@onekeyfe/hd-shared';
import { DeviceSessionPinType } from '@onekeyfe/hd-transport';
import { parseISO } from 'date-fns';

import {
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  OneKeyLocalError,
  OneKeyServerApiError,
  UserCancelFromOutside,
} from '@onekeyhq/shared/src/errors';
import { convertDeviceResponse } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';
import type {
  IDeviceVerifyVersionCompareResult,
  IDeviceWarrantyInfo,
  IDeviceWarrantyState,
  IDeviceWarrantyStatus,
  IFetchFirmwareVerifyHashParams,
  IFirmwareVerifyInfo,
  IFirmwareVerifyResult,
  IOneKeyDeviceFeatures,
} from '@onekeyhq/shared/types/device';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IPrimeGiftDevice,
  IPrimeGiftVerifyV2Result,
} from '@onekeyhq/shared/types/prime/primeGiftTypes';

import localDb from '../../dbs/local/localDb';
import { settingsPersistAtom } from '../../states/jotai/atoms';

import { getPersistedPqDemoSettings } from './pqDemoSettingsStore';
import { ServiceHardwareManagerBase } from './ServiceHardwareManagerBase';

import type {
  IDBDevice,
  IDBUpdateFirmwareVerifiedParams,
} from '../../dbs/local/types';
import type { IDeviceWarrantyRecord } from '../../dbs/simple/entity/SimpleDbEntityDeviceWarranty';
import type { IOneKeyHardwareOperationLease } from '../ServiceHardwareUI/HardwareProcessingManager';
import type {
  DeviceVerifySignature,
  IDeviceType,
  OnekeyFeatures,
  SearchDevice,
} from '@onekeyfe/hd-core';

export type IShouldAuthenticateFirmwareParams = { device: SearchDevice };
export type IFirmwareAuthenticateParams = {
  device: SearchDevice | IDBDevice; // TODO split SearchDevice and IDBDevice
  skipDeviceCancel?: boolean;
};

const deviceCheckingCodes = new Set([10_104, 10_105, 10_106, 10_107]);
const PRO2_VERIFY_AFTER_UNLOCK_DELAY_MS = 500;

type FirmwareVerifyPayload = {
  data: string;
  dataHex: string;
};

type IHardwareVerifyV2Data = {
  sno: string;
  primeCode?: string;
  primeCodeStatus?: IPrimeGiftVerifyV2Result['status'];
};

type IDeviceWarrantyApiData = {
  warrantyStatus?: string;
  warrantyStartAt?: string | number | null;
  warrantyEndAt?: string | number | null;
  warrantyPeriodMonths?: number;
};

const WARRANTY_STATUSES = new Set<IDeviceWarrantyStatus>([
  'in_warranty',
  'expired',
  'unknown',
]);
// Anything outside these years is a misread format, not a date to show.
const MIN_WARRANTY_TIME = Date.UTC(2019, 0, 1);
const MAX_WARRANTY_TIME = Date.UTC(2100, 0, 1);
const WARRANTY_RECHECK_DELAY_MS = 1500;

// Epoch seconds or milliseconds, or an ISO string. A date-only string is that
// calendar day where the user is, not midnight UTC.
export function parseWarrantyTime(value: unknown): number | undefined {
  const text = typeof value === 'string' ? value.trim() : undefined;
  const numeric = text && /^\d+$/.test(text) ? Number(text) : value;
  let time: number | undefined;
  if (typeof numeric === 'number') {
    time = numeric < 1e11 ? numeric * 1000 : numeric;
  } else if (text) {
    time = parseISO(text).getTime();
  }
  return time !== undefined &&
    time >= MIN_WARRANTY_TIME &&
    time < MAX_WARRANTY_TIME
    ? time
    : undefined;
}

function parseWarrantyInfo(
  data: IDeviceWarrantyApiData | null | undefined,
): IDeviceWarrantyInfo | undefined {
  const status = data?.warrantyStatus as IDeviceWarrantyStatus | undefined;
  if (!status || !WARRANTY_STATUSES.has(status)) {
    return undefined;
  }
  return {
    status,
    startAt: parseWarrantyTime(data?.warrantyStartAt),
    endAt: parseWarrantyTime(data?.warrantyEndAt),
    periodMonths: data?.warrantyPeriodMonths,
  };
}

export function normalizeWarrantySerialNo(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

export function toWarrantyState(
  record: IDeviceWarrantyRecord | undefined,
  now = Date.now(),
): IDeviceWarrantyState {
  const hasCert = Boolean(record?.cert);
  const info = record?.info;
  // A verdict given before the end date has since run out; one given after it
  // stands as the server gave it, whatever this device's clock says.
  if (
    info?.status === 'in_warranty' &&
    info.endAt !== undefined &&
    info.endAt <= now &&
    (record?.checkedAt ?? 0) < info.endAt
  ) {
    return { hasCert, info: { ...info, status: 'expired' } };
  }
  return { hasCert, info };
}

function getErrorCode(error: unknown) {
  const { code, httpStatusCode } = (error ?? {}) as {
    code?: unknown;
    httpStatusCode?: unknown;
  };
  return String(code ?? httpStatusCode ?? 'unknown');
}

function getFirmwareVerifyPayload({
  instanceId,
  timestamp,
}: {
  instanceId: string;
  timestamp: number;
}): FirmwareVerifyPayload {
  // Same challenge as Pro/Classic: wallet splits `data` on '_' and requires
  // a UUID v4 instanceId. Device gets the UTF-8 bytes; Pro2/Neo firmware
  // must accept this variable-length message the same way Pro does.
  const data = `${instanceId}_${timestamp}_${stringUtils.randomString(12)}`;
  return {
    data,
    dataHex: bufferUtils.textToHex(data, 'utf-8'),
  };
}

function buildSkippedFirmwareAuthenticateResult(
  device: SearchDevice | IDBDevice,
): IFirmwareVerifyResult {
  return {
    verified: false,
    skipVerification: true,
    device,
    payload: {
      deviceType: device.deviceType,
      data: '',
      cert: '',
      signature: '',
    },
    result: {
      code: 0,
      message: 'Firmware authentication skipped',
    },
  };
}

function buildSkippedFirmwareHashResult(
  onekeyFeatures: OnekeyFeatures | undefined,
): IDeviceVerifyVersionCompareResult {
  const localVerifyInfos = onekeyFeatures
    ? deviceUtils.parseLocalDeviceVersions({ onekeyFeatures })
    : undefined;

  return {
    certificate: {
      isMatch: false,
      format: onekeyFeatures?.onekey_serial_no ?? '',
    },
    firmware: {
      isMatch: false,
      format: localVerifyInfos?.firmware.formatted ?? '',
      releaseUrl: localVerifyInfos?.firmware.releaseUrl,
    },
    bluetooth: {
      isMatch: false,
      format: localVerifyInfos?.bluetooth.formatted ?? '',
      releaseUrl: localVerifyInfos?.bluetooth.releaseUrl,
    },
    bootloader: {
      isMatch: false,
      format: localVerifyInfos?.bootloader.formatted ?? '',
      releaseUrl: localVerifyInfos?.bootloader.releaseUrl,
    },
  };
}

export class HardwareVerifyManager extends ServiceHardwareManagerBase {
  async firmwareAuthenticateForPrimeGift({
    device,
    serialNo,
  }: {
    device: IPrimeGiftDevice;
    serialNo: string;
  }): Promise<IPrimeGiftVerifyV2Result> {
    if (!device.connectId || !serialNo) {
      throw new OneKeyLocalError({
        message: appLocale.intl.formatMessage({
          id: ETranslations.prime_gift_connect_device__msg,
        }),
        key: ETranslations.prime_gift_connect_device__msg,
        autoToast: false,
      });
    }
    const connectId = device.connectId;
    const dbDevice = await localDb.getExistingDevice({
      rawDeviceId: device.deviceId || '',
      uuid: serialNo,
    });
    return this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
      async (oneKeyOperationLease) => {
        const payload = await this.getFirmwareVerificationPayload({
          connectId,
          deviceType: device.deviceType,
          oneKeyOperationLease,
          unlockBeforeVerify: true,
        });
        const response = await this.requestFirmwareVerification(payload);
        const result = response.data;
        if (response.code !== 0) {
          throw new OneKeyServerApiError({
            code: response.code,
            message: response.message,
          });
        }
        return {
          code: result?.primeCode,
          status: result?.primeCodeStatus,
        };
      },
      {
        deviceParams: dbDevice
          ? { dbDevice: { ...dbDevice, connectId } }
          : undefined,
        hideCheckingDeviceLoading: true,
        debugMethodName: 'firmwareAuthenticateForPrimeGift',
      },
    );
  }

  private async requestFirmwareVerification(
    payload: IFirmwareVerifyResult['payload'],
  ) {
    const client = await this.serviceHardware.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const response = await client.post<{
      code: number;
      message: string;
      data?: IHardwareVerifyV2Data | null;
    }>('/wallet/v1/hardware/verify-v2', payload);
    if (response.data?.code === 0) {
      await this.keepDeviceWarrantyCert({
        sno: response.data.data?.sno,
        cert: payload.cert,
      });
    }
    return response.data;
  }

  // The warranty lookup takes the device certificate, and only a genuine
  // check reads it off the device: keep it, then look the warranty up, since
  // this check may be the device's first, which starts the warranty.
  private async keepDeviceWarrantyCert({
    sno,
    cert,
  }: {
    sno: unknown;
    cert: string;
  }) {
    // Keyed by the serial the server read from the certificate: in the Prime
    // gift flow the device picked and the device connected can differ.
    const serialNo = normalizeWarrantySerialNo(sno);
    if (!serialNo || !cert) {
      return;
    }
    try {
      await this.backgroundApi.simpleDb.deviceWarranty.updateRecord(
        serialNo,
        (prev) => ({ ...prev, cert }),
      );
    } catch (error) {
      defaultLogger.hardware.sdkLog.log(
        `Device warranty certificate not kept: ${getErrorCode(error)}`,
      );
      return;
    }
    // Nothing waits on this lookup, so its failure ends here; a page opened
    // meanwhile shares it and handles the failure itself.
    this.lookUpDeviceWarranty(serialNo, { recheckUnknown: true }).catch(
      (error: unknown) => {
        defaultLogger.hardware.sdkLog.log(
          `Device warranty lookup failed: ${getErrorCode(error)}`,
        );
      },
    );
  }

  private deviceWarrantyLookups = new Map<
    string,
    Promise<IDeviceWarrantyState>
  >();

  // One lookup per device at a time, so a page opened right after a check
  // waits on the lookup the check started.
  private lookUpDeviceWarranty(
    serialNo: string,
    options?: { recheckUnknown?: boolean },
  ) {
    const inFlight = this.deviceWarrantyLookups.get(serialNo);
    if (inFlight) {
      return inFlight;
    }
    const lookup = this.fetchAndKeepDeviceWarranty(serialNo, options).finally(
      () => {
        this.deviceWarrantyLookups.delete(serialNo);
      },
    );
    this.deviceWarrantyLookups.set(serialNo, lookup);
    return lookup;
  }

  private async fetchAndKeepDeviceWarranty(
    serialNo: string,
    { recheckUnknown = false }: { recheckUnknown?: boolean } = {},
  ): Promise<IDeviceWarrantyState> {
    const db = this.backgroundApi.simpleDb.deviceWarranty;
    // A read that fails rejects: a page keeps what it showed instead of
    // taking the device for one without a certificate.
    let record = await db.getRecord(serialNo);
    const cert = record?.cert;
    if (!cert) {
      return toWarrantyState(record);
    }
    try {
      let info = await this.fetchDeviceWarranty(cert);
      // The check that just ran may not have reached the server's records.
      if (recheckUnknown && info?.status === 'unknown') {
        await timerUtils.wait(WARRANTY_RECHECK_DELAY_MS);
        info = await this.fetchDeviceWarranty(cert);
      }
      record = await db.updateRecord(serialNo, (prev) => ({
        ...prev,
        cert: prev?.cert ?? cert,
        info,
        checkedAt: Date.now(),
      }));
    } catch (error) {
      defaultLogger.hardware.sdkLog.log(
        `Device warranty lookup failed: ${getErrorCode(error)}`,
      );
    }
    return toWarrantyState(record);
  }

  private async fetchDeviceWarranty(cert: string) {
    const client = await this.serviceHardware.getClient(
      EServiceEndpointEnum.Wallet,
    );
    const response = await client.post<{
      code: number;
      message?: string;
      data?: IDeviceWarrantyApiData | null;
    }>('/wallet/v1/hardware/device/warranty', { cert });
    if (response.data?.code !== 0) {
      throw new OneKeyServerApiError({
        code: response.data?.code,
        message: response.data?.message,
      });
    }
    // A status this version doesn't know clears what it showed before.
    return parseWarrantyInfo(response.data.data);
  }

  @backgroundMethod()
  async getDeviceWarranty({
    serialNo,
  }: {
    serialNo: string;
  }): Promise<IDeviceWarrantyState> {
    const key = normalizeWarrantySerialNo(serialNo);
    if (!key) {
      return { hasCert: false };
    }
    return toWarrantyState(
      await this.backgroundApi.simpleDb.deviceWarranty.getRecord(key),
    );
  }

  // Looks again on every call: the pages that show the warranty open rarely,
  // and a fresh answer corrects a stale or missing one.
  @backgroundMethod()
  async refreshDeviceWarranty({
    serialNo,
  }: {
    serialNo: string;
  }): Promise<IDeviceWarrantyState> {
    const key = normalizeWarrantySerialNo(serialNo);
    if (!key) {
      return { hasCert: false };
    }
    return this.lookUpDeviceWarranty(key);
  }

  private async getFirmwareVerificationPayload({
    connectId,
    deviceType,
    oneKeyOperationLease,
    unlockBeforeVerify,
  }: {
    connectId: string;
    deviceType: IDeviceType;
    oneKeyOperationLease?: IOneKeyHardwareOperationLease;
    unlockBeforeVerify?: boolean;
  }): Promise<IFirmwareVerifyResult['payload']> {
    const { instanceId } = await settingsPersistAtom.get();
    if (
      unlockBeforeVerify &&
      (deviceType === EDeviceType.Pro2 || deviceType === EDeviceType.Neo)
    ) {
      const state = await this.serviceHardware.getDeviceState({
        connectId,
        params: { scope: 'runtime' },
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });
      // An uninitialized device (fresh or just wiped) has no PIN to unlock: the
      // firmware refuses DeviceSessionAskPin while onboarding and hd-core itself
      // skips its pre-unlock for it, so go straight to the attestation call.
      // Mirrors the SDK guard (`initialized !== false`).
      if (
        state.status.initialized !== false &&
        state.status.unlocked === false
      ) {
        await this.serviceHardware.getDeviceStateWithUnlock({
          connectId,
          params: { scope: 'runtime' },
          oneKeyOperationLease,
          pinType: DeviceSessionPinType.Any,
        });
        await timerUtils.wait(PRO2_VERIFY_AFTER_UNLOCK_DELAY_MS);
      }
    }
    if (oneKeyOperationLease?.signal?.aborted) {
      throw new UserCancelFromOutside();
    }
    const serverTime = await systemTimeUtils
      .getHardwareVerificationTime()
      .catch(() => undefined);
    if (oneKeyOperationLease?.signal?.aborted) {
      throw new UserCancelFromOutside();
    }
    if (serverTime === undefined) {
      defaultLogger.hardware.sdkLog.log(
        'Hardware verification server time unavailable; using local time',
      );
    }
    const { data, dataHex } = getFirmwareVerifyPayload({
      instanceId,
      // The server still enforces expiry when local time is used as a fallback.
      timestamp: serverTime ?? Date.now(),
    });
    const { cert, signature } = await this.getDeviceCertWithSig({
      connectId,
      dataHex,
    });
    await this.backgroundApi.serviceHardwareUI.closeHardwareUiStateDialog({
      skipDeviceCancel: true,
      connectId,
    });
    appEventBus.emit(
      EAppEventBusNames.HardwareVerifyAfterDeviceConfirm,
      undefined,
    );
    return { deviceType, data, cert, signature };
  }

  private isFirmwareVerificationEnabled(deviceType?: IDeviceType) {
    return deviceUtils.isFirmwareVerifySupported(deviceType);
  }

  private async shouldEnableFirmwareVerification(deviceType?: IDeviceType) {
    if (!this.isFirmwareVerificationEnabled(deviceType)) {
      return false;
    }
    if (!deviceType || deviceType === EDeviceType.Pro2) {
      const pqDemoSettings = await getPersistedPqDemoSettings();
      if (pqDemoSettings.enabled) {
        return false;
      }
    }
    return true;
  }

  @backgroundMethod()
  async getDeviceCertWithSig({
    connectId,
    dataHex,
  }: {
    connectId: string;
    dataHex: string;
  }): Promise<DeviceVerifySignature> {
    const compatibleConnectId =
      await this.serviceHardware.getCompatibleConnectId({
        connectId,
        hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
      });
    const hardwareSDK = await this.getSDKInstance({
      connectId: compatibleConnectId,
    });
    return convertDeviceResponse(() =>
      hardwareSDK?.deviceVerify(compatibleConnectId, { dataHex }),
    );
  }

  @backgroundMethod()
  async shouldAuthenticateFirmware({
    device,
  }: IShouldAuthenticateFirmwareParams) {
    if (!(await this.shouldEnableFirmwareVerification(device.deviceType))) {
      return false;
    }

    const dbDevice: IDBDevice | undefined = await localDb.getExistingDevice({
      rawDeviceId: device.deviceId || '',
      uuid:
        (device as SearchDevice & { serialNo?: string | null }).serialNo ||
        device.uuid,
    });
    // const versionText = deviceUtils.getDeviceVersionStr(device);
    // return dbDevice?.verifiedAtVersion !== versionText;
    return !dbDevice?.verifiedAtVersion;
  }

  @backgroundMethod()
  async updateFirmwareVerified(params: IDBUpdateFirmwareVerifiedParams) {
    const result = await localDb.updateFirmwareVerified(params);
    appEventBus.emit(EAppEventBusNames.WalletUpdate, undefined);
    return result;
  }

  @backgroundMethod()
  @toastIfError()
  async firmwareAuthenticate({
    device,
    skipDeviceCancel,
  }: IFirmwareAuthenticateParams): Promise<IFirmwareVerifyResult> {
    const { connectId, deviceType } = device;
    if (!(await this.shouldEnableFirmwareVerification(deviceType))) {
      return buildSkippedFirmwareAuthenticateResult(device);
    }

    if (!connectId) {
      throw new OneKeyLocalError(
        'firmwareAuthenticate ERROR: device connectId is undefined',
      );
    }
    return this.backgroundApi.serviceHardwareUI.withHardwareProcessing(
      async (oneKeyOperationLease) => {
        const payload = await this.getFirmwareVerificationPayload({
          connectId,
          deviceType,
          oneKeyOperationLease,
          unlockBeforeVerify: true,
        });
        let result: NonNullable<IFirmwareVerifyResult['result']> = {};
        try {
          const response = await this.requestFirmwareVerification(payload);
          const serialNumber = response.data?.sno;
          // Keep redemption codes inside the background service while preserving
          // the certificate serial format used by the genuine-check UI.
          result = {
            code: response.code,
            message: response.message,
            data: typeof serialNumber === 'string' ? serialNumber : undefined,
          };
        } catch (error) {
          if (
            error instanceof OneKeyServerApiError &&
            deviceCheckingCodes.has(error.code)
          ) {
            result = {
              code: error.code,
              message: error.message,
            };
          } else {
            throw error;
          }
        }
        const verified = result.code === 0;

        const dbDevice = device as IDBDevice;
        if (dbDevice?.id) {
          void this.updateFirmwareVerified({
            device: dbDevice,
            verifyResult: verified ? 'official' : 'unofficial',
          });
        }

        return {
          verified,
          device,
          payload,
          result,
        };
      },
      {
        deviceParams: { dbDevice: device as any },
        hideCheckingDeviceLoading: true,
        skipDeviceCancel,
        debugMethodName: 'firmwareAuthenticate.verify',
      },
    );
  }

  @backgroundMethod()
  async shouldAuthenticateFirmwareByHash({
    features,
  }: {
    features: IOneKeyDeviceFeatures | undefined;
  }) {
    const deviceType = features
      ? await deviceUtils.getDeviceTypeFromFeatures({ features })
      : undefined;
    if (!(await this.shouldEnableFirmwareVerification(deviceType))) {
      return false;
    }

    if (!features) {
      return false;
    }
    const verifyVersions =
      await deviceUtils.getDeviceVerifyVersionsFromFeatures({
        features,
      });
    if (!verifyVersions) {
      return false;
    }
    const result = await this.fetchFirmwareVerifyHash(verifyVersions);
    // server should return 3 firmware config
    if (!result || !Array.isArray(result) || result.length !== 3) {
      return false;
    }
    const isValid = result.every((firmware) => {
      if (
        firmware.type === 'system' &&
        firmware.version !== verifyVersions.firmwareVersion
      ) {
        console.log('System version mismatch:', {
          expected: verifyVersions.firmwareVersion,
          actual: firmware.version,
        });
        return false;
      }
      if (
        firmware.type === 'bluetooth' &&
        firmware.version !== verifyVersions.bluetoothVersion
      ) {
        console.log('Bluetooth version mismatch:', {
          expected: verifyVersions.bluetoothVersion,
          actual: firmware.version,
        });
        return false;
      }
      if (
        firmware.type === 'bootloader' &&
        firmware.version !== verifyVersions.bootloaderVersion
      ) {
        console.log('Bootloader version mismatch:', {
          expected: verifyVersions.bootloaderVersion,
          actual: firmware.version,
        });
        return false;
      }
      return true;
    });

    console.log('shouldAuthenticateFirmwareByHash isValid: ', isValid);
    return isValid;
  }

  @backgroundMethod()
  async fetchFirmwareVerifyHash(
    params: IFetchFirmwareVerifyHashParams,
  ): Promise<IFirmwareVerifyInfo[]> {
    if (!(await this.shouldEnableFirmwareVerification(params.deviceType))) {
      return [];
    }

    try {
      return await this.fetchFirmwareVerifyHashWithCache(params);
    } catch {
      return [];
    }
  }

  fetchFirmwareVerifyHashWithCache = memoizee(
    async (params: IFetchFirmwareVerifyHashParams) => {
      const client = await this.serviceHardware.getClient(
        EServiceEndpointEnum.Utility,
      );

      let firmwareType: 'universal' | 'btconly' = 'universal';
      if (params.firmwareType === EFirmwareType.BitcoinOnly) {
        firmwareType = 'btconly';
      }
      const resp = await client.get<{
        data: {
          firmwares: IFirmwareVerifyInfo[];
        };
      }>('/utility/v1/firmware/detail', {
        params: {
          deviceType: params.deviceType,
          system: params.firmwareVersion,
          bluetooth: params.bluetoothVersion,
          bootloader: params.bootloaderVersion,
          firmwareType,
        },
      });
      return resp.data.data.firmwares;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 2 }),
    },
  );

  @backgroundMethod()
  async verifyFirmwareHash({
    deviceType,
    onekeyFeatures,
  }: {
    deviceType: IDeviceType;
    onekeyFeatures: OnekeyFeatures | undefined;
  }): Promise<IDeviceVerifyVersionCompareResult> {
    if (!(await this.shouldEnableFirmwareVerification(deviceType))) {
      return buildSkippedFirmwareHashResult(onekeyFeatures);
    }

    const defaultResult = {
      certificate: {
        isMatch: true,
        format: onekeyFeatures?.onekey_serial_no ?? '',
      },
      firmware: { isMatch: false, format: '' },
      bluetooth: { isMatch: false, format: '' },
      bootloader: { isMatch: false, format: '' },
    };

    if (!onekeyFeatures) {
      return defaultResult;
    }

    const verifyVersions =
      await deviceUtils.getDeviceVerifyVersionsFromRawOnekeyFeatures({
        onekeyFeatures,
        deviceType,
      });
    if (!verifyVersions) {
      return defaultResult;
    }

    const result = await this.fetchFirmwareVerifyHash(verifyVersions);
    if (!result || !Array.isArray(result)) {
      return defaultResult;
    }
    const serverVerifyInfos = deviceUtils.parseServerVersionInfos({
      serverVerifyInfos: result,
    });
    const localVerifyInfos = deviceUtils.parseLocalDeviceVersions({
      onekeyFeatures,
    });

    const firmwareMatch = deviceUtils.compareDeviceVersions({
      local: localVerifyInfos.firmware.raw,
      remote: serverVerifyInfos.firmware.raw,
    });
    const bluetoothMatch = deviceUtils.compareDeviceVersions({
      local: localVerifyInfos.bluetooth.raw,
      remote: serverVerifyInfos.bluetooth.raw,
    });
    const bootloaderMatch = deviceUtils.compareDeviceVersions({
      local: localVerifyInfos.bootloader.raw,
      remote: serverVerifyInfos.bootloader.raw,
    });

    if (!firmwareMatch || !bluetoothMatch || !bootloaderMatch) {
      defaultLogger.hardware.verify.verifyFailed({
        local: localVerifyInfos,
        server: serverVerifyInfos,
      });
    }

    return {
      certificate: {
        isMatch: true,
        format: onekeyFeatures.onekey_serial_no ?? '',
      },
      firmware: {
        isMatch: firmwareMatch,
        format: serverVerifyInfos.firmware.formatted,
        releaseUrl: serverVerifyInfos.firmware.releaseUrl,
      },
      bluetooth: {
        isMatch: bluetoothMatch,
        format: serverVerifyInfos.bluetooth.formatted,
        releaseUrl: serverVerifyInfos.bluetooth.releaseUrl,
      },
      bootloader: {
        isMatch: bootloaderMatch,
        format: serverVerifyInfos.bootloader.formatted,
        releaseUrl: serverVerifyInfos.bootloader.releaseUrl,
      },
    };
  }
}
