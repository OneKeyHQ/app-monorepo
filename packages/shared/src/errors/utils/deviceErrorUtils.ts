import { HardwareErrorCode } from '@onekeyfe/hd-shared';
import { HardwareErrorCode as HwkHardwareErrorCode } from '@onekeyfe/hwk-adapter-core';
import { isArray, isNil } from 'lodash';

import { ETranslations } from '../../locale';
import { appLocale } from '../../locale/appLocale';
import platformEnv from '../../platformEnv';
import * as HardwareErrors from '../errors/hardwareErrors';
import {
  THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE,
  THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE,
  THIRD_PARTY_HW_FIRMWARE_METADATA_ERROR_CODE,
  THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE,
} from '../errors/thirdPartyHardwareErrors';
import {
  ECustomOneKeyHardwareError,
  EOneKeyErrorClassNames,
  ONEKEY_WEBUSB_DEVICE_ACCESS_ERROR_CODE,
} from '../types/errorTypes';

import { getDeviceErrorPayloadMessage } from './errorUtils';
import {
  convertThirdPartyDeviceError,
  isThirdPartyInstallAppUserCancelCode,
  normalizeThirdPartyDeviceErrorCode,
} from './thirdPartyDeviceErrorUtils';

import type {
  EHardwareVendor,
  IDeviceResponseResult,
} from '../../../types/device';
import type {
  IOneKeyError,
  IOneKeyHardwareErrorPayload,
} from '../types/errorTypes';

export type IConvertDeviceErrorOptions = {
  silentMode?: boolean;
  vendor?: EHardwareVendor | string;
};

// HWK (third-party hardware) error codes live in a disjoint range from
// OneKey HD-SDK's enum. When convertDeviceError's switch can't match a
// code, we check this set to decide whether to delegate to the
// third-party mapper before falling back to UnknownHardwareError.
const HWK_ERROR_CODES: ReadonlySet<number> = new Set<number>([
  ...Object.values(HwkHardwareErrorCode).filter(
    (v): v is number => typeof v === 'number',
  ),
  // Codes the installed SDK build predates. Without this the routing gate reads
  // them as unknown and they never reach the third-party mapper.
  THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE,
  THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE,
  THIRD_PARTY_HW_FIRMWARE_METADATA_ERROR_CODE,
  THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE,
]);

const REMOTE_CONFIG_REFRESH_ERROR_MESSAGE =
  'Unable to refresh the latest remote config';

function createLocalizedHardwareError({
  payload,
  code,
  key,
}: {
  payload: IOneKeyHardwareErrorPayload;
  code: number;
  key: ETranslations;
}) {
  let message: string | undefined;
  if (appLocale.intl.formatMessage && !platformEnv.isJest) {
    const localized = appLocale.intl.formatMessage({ id: key });
    if (localized && localized !== key) {
      message = localized;
    }
  }
  return new HardwareErrors.OneKeyHardwareError({
    payload,
    code,
    key,
    message,
  });
}

function isHwkErrorCode(code: unknown): code is number {
  const n = typeof code === 'string' ? Number(code) : code;
  return typeof n === 'number' && Number.isFinite(n) && HWK_ERROR_CODES.has(n);
}

const UNKNOWN_MESSAGE_ERRORS = ['Unknown message', 'Handler not found'];

export function captureSpecialError(
  code: string | number | undefined,
  message: string,
) {
  if (typeof message !== 'string') return null;
  if (
    Number(code) === HardwareErrorCode.DeviceInitializeFailed &&
    message.includes('ECONNABORTED')
  ) {
    return new HardwareErrors.ConnectTimeoutError({
      payload: undefined as any,
      message,
    });
  }
  if (message.includes('Bridge network error')) {
    return new HardwareErrors.BridgeNetworkError({
      payload: undefined as any,
      message,
    });
  }
  return null;
}

export function convertDeviceError(
  payloadOrigin: IOneKeyHardwareErrorPayload,
  options?: IConvertDeviceErrorOptions,
): IOneKeyError {
  const { _tag, ...payloadOriginWithoutTag } =
    payloadOrigin as IOneKeyHardwareErrorPayload & {
      _tag?: string;
    };
  const payload = {
    ...payloadOriginWithoutTag,
    code: normalizeThirdPartyDeviceErrorCode({
      code: payloadOrigin.code,
      _tag,
    }),
    message: getDeviceErrorPayloadMessage(payloadOrigin),
  };
  const { code, message, params } = payload;

  // TODO convert hardware error payload params to OneKeyError i18n info
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const info = params;

  if (code === HardwareErrorCode.BleUnavailableWhileUsbConnected) {
    return new HardwareErrors.BluetoothUnavailableWhileUsbConnectedError({
      payload,
    });
  }

  const specialError = captureSpecialError(code, message);
  /**
   * Catch some special errors
   * they may have multiple error codes
   */
  if (specialError) {
    // return specialError as HardwareErrors.ConnectTimeoutError;
    return specialError;
  }

  // TODO replace sdk HardwareErrorCode to enum
  switch (code) {
    case HardwareErrorCode.UnknownError:
      return new HardwareErrors.UnknownHardwareError({ payload });
    case HardwareErrorCode.DeviceFwException:
      return new HardwareErrors.FirmwareVersionTooLow({ payload });
    case HardwareErrorCode.DeviceUnexpectedMode:
      return new HardwareErrors.UnknownHardwareError({ payload });
    case HardwareErrorCode.SelectDevice:
      return new HardwareErrors.SelectDeviceError({ payload });
    case HardwareErrorCode.NotAllowInBootloaderMode:
      return new HardwareErrors.NotInBootLoaderMode({ payload });
    // case HardwareErrorCode.RequiredButInBootloaderMode:
    //   return new HardwareErrors.NotInBootLoaderMode({ payload });
    case HardwareErrorCode.DeviceCheckDeviceIdError:
      return new HardwareErrors.DeviceNotSame({ payload });
    case HardwareErrorCode.DeviceNotFound:
      return new HardwareErrors.DeviceNotFound({
        payload,
        silentMode: options?.silentMode,
      });
    case HardwareErrorCode.DeviceInitializeFailed:
      return new HardwareErrors.DeviceInitializeFailed({ payload });
    case HardwareErrorCode.TransportProtocolProbeFailed:
    case HardwareErrorCode.TransportProtocolMismatch:
      return createLocalizedHardwareError({
        payload,
        code,
        key: ETranslations.hardware_communication_error,
      });
    case HardwareErrorCode.DeviceDetectInBootloaderMode:
      return new HardwareErrors.DeviceDetectInBootloaderMode({ payload });
    case HardwareErrorCode.DeviceInterruptedFromOutside:
      return new HardwareErrors.UserCancelFromOutside({ payload });
    case HardwareErrorCode.DeviceInterruptedFromUser:
      return new HardwareErrors.UserCancelFromOutside({ payload });
    case HardwareErrorCode.DeviceNotSupportPassphrase:
      return new HardwareErrors.NotSupportPassphraseError({ payload });
    case HardwareErrorCode.IFrameLoadFail:
      return new HardwareErrors.InitIframeLoadFail({ payload });
    case HardwareErrorCode.IframeTimeout:
      return new HardwareErrors.InitIframeTimeout({ payload });
    case HardwareErrorCode.FirmwareUpdateDownloadFailed:
      if (message.includes(REMOTE_CONFIG_REFRESH_ERROR_MESSAGE)) {
        return new HardwareErrors.NetworkError({ payload });
      }
      return new HardwareErrors.FirmwareDownloadFailed({ payload });
    case HardwareErrorCode.FirmwareUpdateManuallyEnterBoot:
      return new HardwareErrors.FirmwareUpdateManuallyEnterBoot({ payload });
    case HardwareErrorCode.FirmwareUpdateAutoEnterBootFailure:
      return new HardwareErrors.FirmwareUpdateAutoEnterBootFailure({ payload });
    case HardwareErrorCode.FirmwareUpdateLimitOneDevice:
      return new HardwareErrors.FirmwareUpdateLimitOneDevice({ payload });
    case HardwareErrorCode.UseDesktopToUpdateFirmware:
      return new HardwareErrors.UseDesktopToUpdateFirmware({ payload });
    case HardwareErrorCode.CallMethodNeedUpgradeFirmware:
      return new HardwareErrors.FirmwareVersionTooLow({ payload });
    case HardwareErrorCode.NewFirmwareUnRelease:
      return new HardwareErrors.NewFirmwareUnRelease({ payload });
    case HardwareErrorCode.NewFirmwareForceUpdate:
      return new HardwareErrors.NewFirmwareForceUpdate({ payload });
    case HardwareErrorCode.DeviceNotSupportMethod:
      return new HardwareErrors.UnknownMethod({ payload });
    case HardwareErrorCode.ForbiddenKeyPath:
      return new HardwareErrors.ForbiddenKeyPathError({ payload });
    // The raw firmware text stays in the payload for logs and reports.
    case HardwareErrorCode.DeviceNotSupportPath:
      return new HardwareErrors.UnsupportedAddressTypeError({ payload });
    case HardwareErrorCode.NetworkError:
      return new HardwareErrors.NetworkError({ payload });
    case HardwareErrorCode.BlePermissionError:
      return new HardwareErrors.NeedBluetoothTurnedOn({ payload });
    case HardwareErrorCode.BlePoweredOff:
      return createLocalizedHardwareError({
        payload,
        code,
        key: ETranslations.hardware_bluetooth_need_turned_on_error,
      });
    case HardwareErrorCode.BleUnsupported:
      return createLocalizedHardwareError({
        payload,
        code,
        key: ETranslations.hardware_third_party_transport_not_available,
      });
    case HardwareErrorCode.BleLocationError:
      return new HardwareErrors.NeedBluetoothPermissions({ payload });
    case HardwareErrorCode.BleLocationServicesDisabled:
      return new HardwareErrors.BleLocationServiceError({ payload });
    case HardwareErrorCode.BleDeviceNotBonded:
      return new HardwareErrors.DeviceNotBonded({
        payload,
        key: platformEnv.isDesktop
          ? ETranslations.feedback_bluetooth_pairing_failed
          : undefined,
      });
    case HardwareErrorCode.BleDeviceBondedCanceled:
      if (platformEnv.isDesktop) {
        return new HardwareErrors.UserCancel({ payload, autoToast: false });
      }
      return new HardwareErrors.BleDeviceBondedCanceled({ payload });
    case HardwareErrorCode.BleWriteCharacteristicError:
      return new HardwareErrors.BleWriteCharacteristicError({ payload });
    case HardwareErrorCode.BleScanError:
      return new HardwareErrors.BleScanError({ payload });
    case HardwareErrorCode.BleAlreadyConnected:
      return new HardwareErrors.BleAlreadyConnectedError({ payload });
    case HardwareErrorCode.BleCharacteristicNotifyChangeFailure:
      return new HardwareErrors.BleCharacteristicNotifyChangeFailure({
        payload,
      });
    case HardwareErrorCode.RuntimeError:
      if (message.indexOf('EIP712 blind sign is disabled') !== -1) {
        return new HardwareErrors.OpenBlindSign({ payload });
      }
      // Pro 2 answers a message type it lacks with "Handler not found" instead of "Unknown message".
      if (UNKNOWN_MESSAGE_ERRORS.some((text) => message.indexOf(text) !== -1)) {
        return new HardwareErrors.UnknownMethod({ payload });
      }
      if (
        message.toLowerCase().includes('string overflow') ||
        message.toLowerCase().includes('label is too long')
      ) {
        return new HardwareErrors.StringOverflowError({ payload });
      }
      return new HardwareErrors.UnknownHardwareError({ payload });
    case HardwareErrorCode.PinInvalid:
      return new HardwareErrors.InvalidPIN({
        payload,
      });
    case HardwareErrorCode.DeviceCheckPassphraseStateError:
      return new HardwareErrors.InvalidPassphrase({ payload });
    case HardwareErrorCode.DeviceCheckUnlockTypeError:
      return new HardwareErrors.InvalidAttachPin({ payload });
    case HardwareErrorCode.DeviceOpenedPassphrase:
      return new HardwareErrors.DeviceOpenedPassphrase({ payload });
    case HardwareErrorCode.DeviceNotOpenedPassphrase: {
      const deviceNotOpenedPassphraseError =
        new HardwareErrors.DeviceNotOpenedPassphrase({
          payload,
          silentMode: options?.silentMode,
        });
      return deviceNotOpenedPassphraseError;
    }
    case HardwareErrorCode.DeviceLocked:
      return new HardwareErrors.DeviceLockedError({ payload });
    case HardwareErrorCode.PinCancelled:
      return new HardwareErrors.PinCancelled({ payload });
    case HardwareErrorCode.UnexpectPassphrase:
    case HardwareErrorCode.ActionCancelled:
    case HardwareErrorCode.CallQueueActionCancelled:
      return new HardwareErrors.UserCancel({ payload });
    case HardwareErrorCode.BridgeNotInstalled:
      return new HardwareErrors.NeedOneKeyBridge({ payload });
    case ECustomOneKeyHardwareError.NeedOneKeyBridge:
      return new HardwareErrors.NeedOneKeyBridge({ payload });
    case HardwareErrorCode.BridgeNetworkError:
      return new HardwareErrors.BridgeNetworkError({ payload });
    case HardwareErrorCode.BridgeTimeoutError:
      if (platformEnv.isDesktop) {
        void globalThis.desktopApiProxy?.system?.reloadBridgeProcess?.();
      }
      return new HardwareErrors.BridgeTimeoutError({ payload });
    case HardwareErrorCode.BleConnectedError:
    case HardwareErrorCode.PollingTimeout:
      return new HardwareErrors.ConnectTimeoutError({ payload });
    case HardwareErrorCode.PollingStop:
      return new HardwareErrors.ConnectPollingStopError({ payload });
    case HardwareErrorCode.BlindSignDisabled:
      return new HardwareErrors.OpenBlindSign({ payload });
    case HardwareErrorCode.FileAlreadyExists:
      return new HardwareErrors.FileAlreadyExistError({ payload });
    case HardwareErrors.PRO2_NFT_STORAGE_LIMIT_REACHED_ERROR_CODE:
      return new HardwareErrors.NftStorageLimitReachedError({ payload });
    case HardwareErrorCode.CheckDownloadFileError:
      return new HardwareErrors.IncompleteFileError({ payload });
    case HardwareErrorCode.NotInSigningMode:
      return new HardwareErrors.NotInSigningModeError({ payload });
    case HardwareErrorCode.DataOverload:
      return new HardwareErrors.DeviceDataOverload({ payload });
    case HardwareErrorCode.BridgeDeviceDisconnected:
      return new HardwareErrors.DeviceDisconnectedError({ payload });
    case ONEKEY_WEBUSB_DEVICE_ACCESS_ERROR_CODE:
      return createLocalizedHardwareError({
        payload,
        code,
        key: ETranslations.global_connection_failed_usb_help_text,
      });
    case HardwareErrorCode.BridgeNeedsPermission:
      return createLocalizedHardwareError({
        payload,
        code,
        key: ETranslations.device_grant_usb_access,
      });
    case HardwareErrorCode.BTCPsbtTooManyUtxos:
      return new HardwareErrors.BTCPsbtTooManyUtxos({ payload });
    case HardwareErrorCode.ResponseUnexpectTypeError:
      return new HardwareErrors.ResponseUnexpectTypeError({ payload });
    case HardwareErrorCode.WebDeviceNotFoundOrNeedsPermission:
      return new HardwareErrors.HardwareWebDeviceCommunicationError({
        payload,
      });
    case HardwareErrorCode.EmmcFileWriteFirmwareError:
      return new HardwareErrors.FirmwareUpdateTransferInterruptedError({
        payload,
      });
    case HardwareErrorCode.DefectiveFirmware:
      return new HardwareErrors.DefectiveFirmware({ payload });
    case HardwareErrorCode.FirmwareDowngradeNotAllowed:
      return new HardwareErrors.FirmwareDowngradeNotAllowedError({ payload });
    case HardwareErrorCode.DeviceSettingsNotProvided:
      return new HardwareErrors.DeviceNotSupportSettingOption({ payload });
    case HardwareErrorCode.CosmosInvalidJsonMessage:
      return new HardwareErrors.CosmosInvalidJsonMessage({ payload });
    case HardwareErrorCode.DeviceSettingsLanguageNotSupport:
      return new HardwareErrors.DeviceNotSupportLanguage({ payload });
    case HardwareErrorCode.TooManyInputs:
      return new HardwareErrors.AlephTooManyInputsError({ payload });

    // Bridge error
    case 'ERR_BAD_REQUEST':
      return new HardwareErrors.HardwareCommunicationError({ payload });
    default:
      if (isHwkErrorCode(code) || isThirdPartyInstallAppUserCancelCode(code)) {
        return convertThirdPartyDeviceError(
          {
            code: Number(code),
            error: payload.error ?? message ?? '',
            params: payload.params,
            appName: payload.appName,
            recovery: payload.recovery,
          },
          {
            silentMode: options?.silentMode,
            vendor: options?.vendor,
          },
        );
      }
      return new HardwareErrors.UnknownHardwareError({ payload });

    // TODO not working as HardwareErrorCode is const but not enum
    // const exhaustiveCheck: never = code;
    // throw new OneKeyLocalError(
    //   `Unhandled hardware error code case: ${exhaustiveCheck as any}`,
    // );
  }
}

export async function convertDeviceResponse<T>(
  fn: () => Promise<IDeviceResponseResult<T>>,
  options?: IConvertDeviceErrorOptions,
): Promise<T> {
  let response: IDeviceResponseResult<T> | undefined;
  try {
    response = await fn();
  } catch (e) {
    const error: Error | undefined = e as Error;
    console.error(error);
    // A thrown SDK HardwareError (the transport's TypedError, e.g. the
    // Bluetooth-off check in hd-transport-react-native) still carries its
    // code on `errorCode`. Route it through the same table as a failed
    // response, so it keeps its class, code and i18n key instead of
    // arriving as a generic error wearing the SDK's English sentence
    // (OK-62113).
    const sdkErrorCode = (error as { errorCode?: unknown } | undefined)
      ?.errorCode;
    if (typeof sdkErrorCode === 'number') {
      throw convertDeviceError(
        {
          code: sdkErrorCode,
          error: error?.message,
          params: (error as { params?: unknown } | undefined)?.params,
        },
        options,
      );
    }
    const hardwareCommonError = new HardwareErrors.OneKeyHardwareError(error);
    throw hardwareCommonError;
  }
  if (!response.success) {
    throw convertDeviceError(response.payload, options);
  }
  return response.payload;
}

export function isOneKeyHardwareError(error: unknown): error is IOneKeyError {
  const oneKeyError = error as IOneKeyError | undefined;
  return Boolean(
    oneKeyError instanceof HardwareErrors.OneKeyHardwareError ||
    oneKeyError?.className === EOneKeyErrorClassNames.OneKeyHardwareError ||
    oneKeyError?.className === EOneKeyErrorClassNames.UnknownHardwareError ||
    oneKeyError?.$isHardwareError === true,
  );
}

export function isDesktopBlePairingCanceledError(
  error: unknown,
): error is IOneKeyError {
  const oneKeyError = error as IOneKeyError | undefined;
  return Boolean(
    platformEnv.isDesktop &&
    isOneKeyHardwareError(error) &&
    oneKeyError?.payload?.code === HardwareErrorCode.BleDeviceBondedCanceled,
  );
}

export function isHardwareError({
  error,
}: {
  error: IOneKeyError | undefined;
}) {
  return error && isOneKeyHardwareError(error);
}

export function isHardwareErrorByCode({
  error,
  code,
}: {
  error: IOneKeyError | undefined;
  code: number | Array<number | string> | undefined;
}) {
  // HardwareErrorCode
  const isHardwareErrorDetected = isHardwareError({ error });

  const isCodeMatch = (errorCode: number | undefined | string) =>
    errorCode === code ||
    (isArray(code) && !isNil(errorCode) && code.includes(errorCode));

  return (
    error &&
    isHardwareErrorDetected &&
    (isCodeMatch(error?.code) || isCodeMatch(error?.payload?.code))
  );
}

export function isHardwareInterruptErrorByCode({
  error,
}: {
  error: IOneKeyError | undefined;
}) {
  return isHardwareErrorByCode({
    error,
    code: [
      HardwareErrorCode.NewFirmwareForceUpdate,
      HardwareErrorCode.BridgeNotInstalled,
      HardwareErrorCode.BridgeTimeoutError,
      HardwareErrorCode.NotAllowInBootloaderMode, // 116
      HardwareErrorCode.DeviceUnexpectedMode, // 102
      HardwareErrorCode.BridgeDeviceDisconnected, // 817
      HardwareErrorCode.WebDeviceNotFoundOrNeedsPermission,
    ],
  });
}
