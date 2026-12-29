import { HardwareErrorCode as ThirdPartyHwErrorCode } from '@onekeyfe/hwk-adapter-core';

import { EHardwareVendor } from '../../../types/device';
import {
  EAppEventBusNames,
  HARDWARE_ERROR_DIALOG_TYPES,
  appEventBus,
} from '../../eventBus/appEventBus';
import {
  EThirdPartyHardwareRetryAction,
  getThirdPartyHardwareRetryAction,
} from '../../hardware/thirdPartyHardwareRetry';
import { ETranslations } from '../../locale';
import platformEnv from '../../platformEnv';
import {
  THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE,
  THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE,
  THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE,
  THIRD_PARTY_HW_FIRMWARE_METADATA_ERROR_CODE,
  THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE,
  THIRD_PARTY_HW_NETWORK_ERROR_CODE,
  THIRD_PARTY_HW_OPERATION_ENDED_CODE,
  THIRD_PARTY_HW_OPERATION_NOT_FOUND_CODE,
  THIRD_PARTY_HW_PIN_MISMATCH_CODE,
  THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE,
  ThirdPartyAppAlreadyInstalled,
  ThirdPartyInstallAppUserCancelled,
  ThirdPartyNetworkError,
  ThirdPartySecureChannelError,
} from '../errors/thirdPartyHardwareErrors';
import { EOneKeyErrorClassNames } from '../types/errorTypes';

import { convertDeviceError } from './deviceErrorUtils';
import { toPlainErrorObject } from './errorUtils';
import {
  classifyThirdPartyHwCreateFailures,
  convertThirdPartyDeviceError,
  filterThirdPartyHwCreateFailureToasts,
  isThirdPartyHardwareCancelCode,
  isThirdPartyInstallAppUserCancelCode,
  normalizeThirdPartyDeviceErrorCode,
  normalizeThirdPartyHardwareRecoveryHint,
  shouldOfferLedgerCoreAppInstallForCreateFailures,
} from './thirdPartyDeviceErrorUtils';

describe('isThirdPartyHardwareCancelCode', () => {
  it('names our abort and a declined pairing, as numbers or strings', () => {
    expect(
      isThirdPartyHardwareCancelCode(ThirdPartyHwErrorCode.UserAborted),
    ).toBe(true);
    expect(
      isThirdPartyHardwareCancelCode(
        String(ThirdPartyHwErrorCode.BlePairingCancelled),
      ),
    ).toBe(true);
  });

  it('leaves a device-side reject and other failures to their own copy', () => {
    for (const code of [
      ThirdPartyHwErrorCode.UserRejected,
      ThirdPartyHwErrorCode.BlePairingTimeout,
      undefined,
    ]) {
      expect(isThirdPartyHardwareCancelCode(code)).toBe(false);
    }
  });
});

describe('convertThirdPartyDeviceError', () => {
  it.each([
    [
      'trezor-safe7-webusb-no-response',
      ETranslations.troubleshooting_unlock_device,
    ],
    [
      'trezor-safe7-webusb-write-timeout-after-reconnect',
      ETranslations.troubleshooting_replug_usb_cable,
    ],
    [undefined, ETranslations.hardware_third_party_operation_timeout],
  ])('maps timeout reason %s to the matching guidance', (reason, key) => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.OperationTimeout,
      error: 'Hardware operation timed out',
      params: { reason },
    });

    expect(error.code).toBe(ThirdPartyHwErrorCode.OperationTimeout);
    expect(error.key).toBe(key);
    expect(error.autoToast).toBe(true);
  });

  it('shows system Bluetooth removal guidance for a stale Ledger pairing', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: ThirdPartyHwErrorCode.BleBondInvalid,
        error: 'Ledger Bluetooth pairing is no longer valid',
        recovery: { scope: 'search-target' },
      },
      { vendor: EHardwareVendor.ledger },
    );

    expect(error.code).toBe(ThirdPartyHwErrorCode.BleBondInvalid);
    expect(error.key).toBe(ETranslations.trezor_ble_bond_invalid__msg);
    expect(error.autoToast).toBe(true);
    expect(error.payload?.recovery).toEqual({ scope: 'search-target' });
  });

  it('keeps ordinary Ledger pairing failures apart from stale system pairings', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: ThirdPartyHwErrorCode.BlePairingTimeout,
        error: 'Ledger Bluetooth pairing failed',
      },
      { vendor: EHardwareVendor.ledger },
    );

    expect(error.code).toBe(ThirdPartyHwErrorCode.BlePairingTimeout);
    expect(error.key).toBe(ETranslations.hardware_bluetooth_pairing_failed);
  });

  it.each([
    [
      ThirdPartyHwErrorCode.SolanaBlindSigningRequired,
      ETranslations.hardware_third_party_evm_blind_signing_required,
    ],
    [
      ThirdPartyHwErrorCode.TronCustomContractRequired,
      ETranslations.hardware_third_party_tron_custom_contract_required__msg,
    ],
    [
      ThirdPartyHwErrorCode.TronDataSigningRequired,
      ETranslations.hardware_third_party_tron_data_signing_required__msg,
    ],
    [
      ThirdPartyHwErrorCode.TronSignByHashRequired,
      ETranslations.hardware_third_party_tron_sign_by_hash_required__msg,
    ],
  ] as const)(
    'maps setting error %s to the matching chain guidance',
    (code, key) => {
      const error = convertThirdPartyDeviceError({
        code,
        error: 'Setting disabled',
      });
      expect(error.code).toBe(code);
      expect(error.key).toBe(key);
      expect(error.autoToast).toBe(true);
    },
  );

  it('preserves the USB size limit instead of reporting an unknown error', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.PayloadTooLarge,
      error: 'Request exceeds USB framing capacity',
      recovery: { scope: 'transport' },
    });
    expect(error.code).toBe(ThirdPartyHwErrorCode.PayloadTooLarge);
    expect(error.key).toBe(
      ETranslations.hardware_third_party_payload_too_large__msg,
    );
    expect(error.payload?.recovery).toEqual({ scope: 'transport' });
  });

  it('points a QR request with too many accounts to USB', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.QrRequestTooLarge,
      error: 'Keystone accepts at most 24 account paths per QR request',
      params: { limit: 24, requested: 25 },
      recovery: { scope: 'transport' },
    });
    expect(error.code).toBe(ThirdPartyHwErrorCode.QrRequestTooLarge);
    expect(error.key).toBe(
      ETranslations.hardware_third_party_qr_request_too_large__msg,
    );
    expect(error.payload?.recovery).toEqual({ scope: 'transport' });
  });

  it('asks for fewer accounts instead of USB where Keystone has no USB', () => {
    const { isNative } = platformEnv;
    Object.assign(platformEnv, { isNative: true });
    try {
      const error = convertThirdPartyDeviceError({
        code: ThirdPartyHwErrorCode.QrRequestTooLarge,
        error: 'Keystone QR requests take at most 10 account paths here',
        params: { limit: 10, requested: 11 },
      });
      expect(error.key).toBe(
        ETranslations.hardware_third_party_qr_request_too_large_no_usb__msg,
      );
      expect(error.info).toMatchObject({ count: 10 });
    } finally {
      Object.assign(platformEnv, { isNative });
    }
  });

  it('maps invalid firmware metadata responses to network errors', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.UnknownError,
      error: 'InvalidGetFirmwareMetadataResponseError',
      _tag: 'InvalidGetFirmwareMetadataResponseError',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
  });

  it('maps the SDK secure channel code without needing the DMK tag', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE,
        error: 'Ledger secure channel closed',
      },
      { vendor: EHardwareVendor.ledger },
    );

    expect(error).toBeInstanceOf(ThirdPartySecureChannelError);
    expect(error.code).toBe(THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE);
  });

  it('shares the network error copy and remedy for the firmware metadata code', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: THIRD_PARTY_HW_FIRMWARE_METADATA_ERROR_CODE,
        error: 'GetApplicationsMetadataTaskError',
      },
      { vendor: EHardwareVendor.ledger },
    );

    expect(error).toBeInstanceOf(ThirdPartyNetworkError);
    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
  });

  it.each([
    'InvalidGetFirmwareMetadataResponseError',
    'GetApplicationsMetadataTaskError',
  ])('still recognizes the legacy %s tag on an uncoded failure', (tag) => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.UnknownError,
      error: tag,
      _tag: tag,
    });

    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
  });

  it('maps an already-installed app apart from an install the user cancelled', () => {
    const alreadyInstalled = convertThirdPartyDeviceError(
      {
        code: THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE,
        error: 'AppAlreadyInstalledDAError',
        appName: 'Bitcoin',
      },
      { vendor: EHardwareVendor.ledger },
    );
    const userCancelled = convertThirdPartyDeviceError({
      code: THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE,
      error: 'cancelled',
    });

    expect(alreadyInstalled).toBeInstanceOf(ThirdPartyAppAlreadyInstalled);
    expect(userCancelled).toBeInstanceOf(ThirdPartyInstallAppUserCancelled);
    // The app-minted cancel marker must not collide with the SDK's code space.
    expect(THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE).not.toBe(
      THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE,
    );
    expect(isThirdPartyInstallAppUserCancelCode(alreadyInstalled.code)).toBe(
      false,
    );
  });

  it('maps a broken Ledger secure channel to its own error, not a network error', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: ThirdPartyHwErrorCode.UnknownError,
        error: 'SecureChannelError',
        _tag: 'SecureChannelError',
      },
      { vendor: EHardwareVendor.ledger },
    );

    expect(error.code).toBe(THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE);
    expect(error).toBeInstanceOf(ThirdPartySecureChannelError);
    expect(error).not.toBeInstanceOf(ThirdPartyNetworkError);
    expect(error).toMatchObject({ vendor: EHardwareVendor.ledger });
  });

  it('leaves a secure channel tag alone once the SDK already classified the code', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.NetworkError,
      error: 'websocket closed',
      _tag: 'SecureChannelError',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
    expect(error).toBeInstanceOf(ThirdPartyNetworkError);
  });

  it('maps the adapter network error code to the retryable network error', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.NetworkError,
      error: 'Network request failed',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
  });

  it('normalizes numeric string error codes before classification', () => {
    expect(
      normalizeThirdPartyDeviceErrorCode({
        code: String(ThirdPartyHwErrorCode.DeviceOutOfMemory),
      }),
    ).toBe(ThirdPartyHwErrorCode.DeviceOutOfMemory);
  });

  it('preserves valid SDK recovery metadata on the converted error', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.DeviceDisconnected,
      error: 'Device disconnected',
      recovery: { scope: 'operation' },
    });

    expect(error.payload?.recovery).toEqual({ scope: 'operation' });
  });

  it('preserves an ambiguous side-effect marker across the runtime boundary', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.TransportError,
      error: 'Signing response was lost',
      params: {
        operationMayHaveCompleted: true,
        method: 'evmSignTransaction',
      },
      recovery: { scope: 'unknown' },
    });

    expect(error.payload?.params).toEqual({
      operationMayHaveCompleted: true,
      method: 'evmSignTransaction',
    });
    expect(error.payload?.recovery).toEqual({ scope: 'unknown' });
  });

  it('drops unknown recovery scopes received across a runtime boundary', () => {
    expect(
      normalizeThirdPartyHardwareRecoveryHint({ scope: 'future-invalid' }),
    ).toBeUndefined();
  });

  it('routes DeviceNotFound to the hardware troubleshooting dialog', () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit').mockImplementation();

    const error = convertThirdPartyDeviceError(
      {
        code: ThirdPartyHwErrorCode.DeviceNotFound,
        error: 'Trezor device not found',
      },
      { vendor: 'Trezor' },
    );

    expect(error.autoToast).toBe(false);
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.ShowHardwareErrorDialog,
      expect.objectContaining({
        errorType: HARDWARE_ERROR_DIALOG_TYPES.DEVICE_NOT_FOUND,
        vendor: 'Trezor',
        errorCode: ThirdPartyHwErrorCode.DeviceNotFound,
        errorMessage: 'Trezor device not found',
      }),
    );

    emitSpy.mockRestore();
  });

  it('does not show the troubleshooting dialog for silent third-party DeviceNotFound', () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit').mockImplementation();

    const error = convertDeviceError(
      {
        code: ThirdPartyHwErrorCode.DeviceNotFound,
        error: 'Trezor device not found',
      },
      { silentMode: true },
    );

    expect(error.code).toBe(ThirdPartyHwErrorCode.DeviceNotFound);
    expect(emitSpy).not.toHaveBeenCalledWith(
      EAppEventBusNames.ShowHardwareErrorDialog,
      expect.anything(),
    );

    emitSpy.mockRestore();
  });

  it('preserves the vendor when generic conversion delegates to third-party errors', () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit').mockImplementation();

    const error = convertDeviceError(
      {
        code: ThirdPartyHwErrorCode.DeviceNotFound,
        error: 'Trezor device not found',
      },
      { vendor: EHardwareVendor.trezor },
    );

    expect(error.code).toBe(ThirdPartyHwErrorCode.DeviceNotFound);
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.ShowHardwareErrorDialog,
      expect.objectContaining({
        errorType: HARDWARE_ERROR_DIALOG_TYPES.DEVICE_NOT_FOUND,
        vendor: EHardwareVendor.trezor,
      }),
    );

    emitSpy.mockRestore();
  });

  it('preserves passphrase state mismatch as a structured third-party hardware error', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.PassphraseStateMismatch,
      error: 'passphraseState mismatch',
    });

    expect(error.code).toBe(ThirdPartyHwErrorCode.PassphraseStateMismatch);
    expect(error.name).toBe('ThirdPartyHardwareError');
    expect(error.key).toBe('hardware_third_party_device_mismatch');
  });

  it('maps enforced on-device passphrase entry to recovery guidance', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.PassphraseAlwaysOnDevice,
      error: 'Passphrase entry is always on device',
    });

    expect(error.code).toBe(ThirdPartyHwErrorCode.PassphraseAlwaysOnDevice);
    expect(error.name).toBe('ThirdPartyHardwareError');
    expect(error.key).toBe('hardware_third_party_passphrase_always_on_device');
  });

  it.each([
    THIRD_PARTY_HW_OPERATION_NOT_FOUND_CODE,
    THIRD_PARTY_HW_OPERATION_ENDED_CODE,
  ])('preserves interaction lifecycle error code %s', (code) => {
    const error = convertThirdPartyDeviceError({
      code,
      error: 'Hardware interaction is no longer available',
    });

    expect(error.code).toBe(code);
    expect(error.name).toBe('ThirdPartyHardwareError');
    expect(error.key).toBe('hardware_third_party_device_disconnected');
  });

  it('maps third-party PIN cancel to a structured PIN cancelled error', () => {
    const error = convertThirdPartyDeviceError({
      code: ThirdPartyHwErrorCode.PinCancelled,
      error: 'Trezor device still locked after PIN attempt',
    });

    expect(error.code).toBe(ThirdPartyHwErrorCode.PinCancelled);
    expect(error.name).toBe('ThirdPartyHardwareError');
  });

  it('maps third-party PIN mismatch to the pins-do-not-match message', () => {
    const error = convertThirdPartyDeviceError({
      code: THIRD_PARTY_HW_PIN_MISMATCH_CODE,
      error: 'PIN mismatch',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_PIN_MISMATCH_CODE);
    expect(error.name).toBe('ThirdPartyHardwareError');
    expect(error.key).toBe('hardware.pins_do_not_match');
  });

  it('maps third-party forbidden path failures to the dedicated path message', () => {
    const error = convertThirdPartyDeviceError({
      code: THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE,
      error: 'Forbidden key path',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE);
    expect(error.name).toBe('ThirdPartyHardwareError');
    expect(error.key).toBe('hardware_third_party_path_not_supported__msg');
  });

  it('reports a request the device could not parse as unsupported', () => {
    const error = convertThirdPartyDeviceError(
      { code: ThirdPartyHwErrorCode.InvalidParams, error: 'PRS_PARSING_ERROR' },
      { vendor: 'Keystone' },
    );

    expect(error.key).toBe(
      ETranslations.hardware_third_party_method_not_supported,
    );
    expect(error.autoToast).toBe(true);
  });

  it('maps a rejected THP pairing to a reconnect prompt instead of an unknown error', () => {
    const error = convertThirdPartyDeviceError(
      {
        code: ThirdPartyHwErrorCode.ThpPairingRequired,
        error: 'pairing required',
      },
      { vendor: EHardwareVendor.trezor },
    );

    expect(error.code).toBe(ThirdPartyHwErrorCode.ThpPairingRequired);
    expect(error.key).toBe(
      ETranslations.hardware_third_party_thp_pairing_required__msg,
    );
    expect(error.autoToast).toBe(true);
  });

  it('explains an explicitly marked Keystone Bitcoin account limit', () => {
    const payload = {
      code: THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE,
      error: 'forbidden',
      params: { reason: 'btc-account-limit' },
    };
    expect(
      convertThirdPartyDeviceError(payload, { vendor: 'Keystone' }).key,
    ).toBe(
      ETranslations.hardware_third_party_keystone_btc_account_one_only__msg,
    );
    expect(
      convertThirdPartyDeviceError(payload, { vendor: EHardwareVendor.ledger })
        .key,
    ).toBe(ETranslations.hardware_third_party_path_not_supported__msg);
  });

  it.each([
    [undefined, ETranslations.hardware_third_party_path_not_supported__msg],
    [
      'account-not-exported',
      ETranslations.hardware_third_party_keystone_account_not_in_qr__msg,
    ],
    ['other-path', ETranslations.hardware_third_party_path_not_supported__msg],
  ])(
    'does not infer a Bitcoin account limit from path refusal reason %s',
    (reason, key) => {
      const error = convertThirdPartyDeviceError(
        {
          code: THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE,
          error: 'Requested account is not included in this export',
          ...(reason ? { params: { reason } } : {}),
        },
        { vendor: 'Keystone' },
      );
      expect(error.key).toBe(key);
      expect(error.payload?.params?.reason).toBe(reason);
    },
  );

  it.each([
    [
      ThirdPartyHwErrorCode.InvalidParams,
      ETranslations.hardware_third_party_method_not_supported,
    ],
    [
      ThirdPartyHwErrorCode.DeviceMismatch,
      ETranslations.hardware_third_party_device_mismatch,
    ],
  ])(
    'says a scanned code is the wrong code, not code %s’s usual wording',
    (code, usualKey) => {
      expect(
        convertThirdPartyDeviceError(
          {
            code,
            error: 'Scanned code is not this request’s answer',
            params: { reason: 'unexpected-qr-code' },
          },
          { vendor: 'Keystone' },
        ).key,
      ).toBe(ETranslations.feedback_invalid_qr_code);
      expect(
        convertThirdPartyDeviceError(
          { code, error: 'other failure' },
          { vendor: 'Keystone' },
        ).key,
      ).toBe(usualKey);
    },
  );

  it('keeps Bluetooth wording out of Keystone connection errors', () => {
    const cases: Array<[number, ETranslations, ETranslations]> = [
      [
        ThirdPartyHwErrorCode.DeviceNotFound,
        ETranslations.device_stage_disconnected__desc,
        ETranslations.trezor_onboarding_scan_timeout__msg,
      ],
      [
        ThirdPartyHwErrorCode.TransportError,
        ETranslations.global_connection_failed_usb_help_text,
        ETranslations.hardware_third_party_transport_error,
      ],
      [
        ThirdPartyHwErrorCode.DevicePermissionDenied,
        ETranslations.device_grant_usb_access,
        ETranslations.onboarding_bluetooth_permission_needed,
      ],
    ];
    for (const [code, keystoneKey, otherKey] of cases) {
      const payload = { code, error: 'failed' };
      expect(
        convertThirdPartyDeviceError(payload, {
          vendor: 'Keystone',
          silentMode: true,
        }).key,
      ).toBe(keystoneKey);
      expect(
        convertThirdPartyDeviceError(payload, {
          vendor: EHardwareVendor.trezor,
          silentMode: true,
        }).key,
      ).toBe(otherKey);
    }
  });

  it('asks to unlock a Ledger or Trezor that was not detected', () => {
    expect(
      convertThirdPartyDeviceError(
        { code: ThirdPartyHwErrorCode.DeviceNotFound, error: 'failed' },
        { vendor: EHardwareVendor.ledger, silentMode: true },
      ).key,
    ).toBe(ETranslations.hardware_third_party_connect_ledger_message);
    expect(
      convertThirdPartyDeviceError(
        { code: ThirdPartyHwErrorCode.DeviceNotFound, error: 'failed' },
        { vendor: EHardwareVendor.trezor, silentMode: true },
      ).key,
    ).toBe(ETranslations.trezor_onboarding_scan_timeout__msg);
  });
});

describe('convertDeviceError', () => {
  it('keeps the selected Trezor retry policy after conversion and serialization', () => {
    const error = convertDeviceError(
      {
        code: ThirdPartyHwErrorCode.OperationEnded,
        error: 'Connection lost',
        recovery: { scope: 'operation' },
      },
      { vendor: EHardwareVendor.trezor },
    );
    const wireError = JSON.parse(
      JSON.stringify(toPlainErrorObject(error)),
    ) as typeof error;
    expect(wireError.payload?.recovery).toEqual({ scope: 'operation' });
    expect(
      getThirdPartyHardwareRetryAction({
        errorCode: Number(wireError.code),
        recovery: wireError.payload?.recovery,
        searchTarget: {
          vendor: EHardwareVendor.trezor,
          searchTargetId: 'selected-usb',
          connectionType: 'usb',
          kind: 'physical',
          searchTargetReusePolicy: 'reconnectable',
        },
      }),
    ).toBe(EThirdPartyHardwareRetryAction.retrySelectedSearchTarget);
  });

  it('preserves the app name and recovery hint through the common entry', () => {
    const error = convertDeviceError({
      code: ThirdPartyHwErrorCode.AppNotInstalled,
      error: 'Missing app',
      appName: 'Bitcoin',
      recovery: { scope: 'call' },
    });
    expect(error.info).toMatchObject({ appName: 'Bitcoin' });
    expect(error.payload?.recovery).toEqual({ scope: 'call' });
  });

  it('does not retry when the common entry receives an ambiguous signing result', () => {
    const error = convertDeviceError({
      code: ThirdPartyHwErrorCode.OperationEnded,
      error: 'Signing response lost',
      params: { operationMayHaveCompleted: true },
      recovery: { scope: 'unknown' },
    });
    expect(
      getThirdPartyHardwareRetryAction({
        errorCode: Number(error.code),
        recovery: error.payload?.recovery,
        searchTarget: undefined,
        operationMayHaveCompleted:
          error.payload?.params?.operationMayHaveCompleted,
      }),
    ).toBe(EThirdPartyHardwareRetryAction.doNotRetry);
  });

  it('preserves invalid firmware metadata tags for third-party hardware errors', () => {
    const sdkPayload = {
      code: ThirdPartyHwErrorCode.UnknownError,
      error: 'InvalidGetFirmwareMetadataResponseError',
      _tag: 'InvalidGetFirmwareMetadataResponseError',
    };
    const error = convertDeviceError(sdkPayload, {
      vendor: EHardwareVendor.ledger,
    });

    expect(error.code).toBe(THIRD_PARTY_HW_NETWORK_ERROR_CODE);
    expect(error).toBeInstanceOf(ThirdPartyNetworkError);
    expect(error).toMatchObject({ vendor: EHardwareVendor.ledger });
  });

  it('keeps a cancelled BLE pairing apart from a generic in-app cancel', () => {
    const error = convertDeviceError({
      code: THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE,
      error: 'Trezor BLE pairing cancelled: BLE-1',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE);
    expect(error.code).not.toBe(ThirdPartyHwErrorCode.UserAborted);
    // A cancel the user asked for must not raise a toast.
    expect(error.autoToast).toBe(false);
  });

  it('maps all-network install cancel code before generic hardware fallback', () => {
    const error = convertDeviceError({
      code: THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE,
      error: 'User declined to install Tron',
    });

    expect(error.code).toBe(THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE);
    expect(error.autoToast).toBe(false);
  });
});

describe('classifyThirdPartyHwCreateFailures', () => {
  const keystoneBtcAccountLimit = {
    networkId: 'btc--0',
    error: {
      code: ThirdPartyHwErrorCode.DevicePathForbidden,
      key: ETranslations.hardware_third_party_keystone_btc_account_one_only__msg,
    },
  };
  const otherPathForbidden = {
    networkId: 'btc--0',
    error: {
      code: ThirdPartyHwErrorCode.DevicePathForbidden,
      key: ETranslations.hardware_third_party_path_not_supported__msg,
    },
  };

  it('quiets the Keystone Bitcoin account limit while other chains were added', () => {
    expect(
      classifyThirdPartyHwCreateFailures({
        addedCount: 3,
        failedAccounts: [keystoneBtcAccountLimit, otherPathForbidden],
      }).genuineFailures,
    ).toEqual([otherPathForbidden]);
    expect(
      classifyThirdPartyHwCreateFailures({
        addedCount: 0,
        failedAccounts: [keystoneBtcAccountLimit],
      }).genuineFailures,
    ).toEqual([keystoneBtcAccountLimit]);
  });

  it.each([0, 1])(
    'keeps an unavailable exported account visible only when none succeeded (added=%s)',
    (addedCount) => {
      const unavailable = {
        networkId: 'evm--1',
        error: convertThirdPartyDeviceError(
          {
            code: ThirdPartyHwErrorCode.DevicePathForbidden,
            error: 'Scanned export does not include the requested account',
            params: { reason: 'account-not-exported' },
          },
          { vendor: 'Keystone' },
        ),
      };
      expect(
        classifyThirdPartyHwCreateFailures({
          addedCount,
          failedAccounts: [unavailable, otherPathForbidden],
        }).genuineFailures,
      ).toEqual(
        addedCount > 0
          ? [otherPathForbidden]
          : [unavailable, otherPathForbidden],
      );
    },
  );

  it('keeps device out-of-memory failures when at least one account succeeded', () => {
    const failedAccount = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
      },
    };
    const result = classifyThirdPartyHwCreateFailures({
      addedCount: 1,
      failedAccounts: [failedAccount],
    });

    expect(result.allAppNotInstalled).toBe(false);
    expect(result.genuineFailures).toEqual([failedAccount]);
  });

  it('drops all-network install cancel failures from genuine failures', () => {
    const installCancel = {
      error: {
        code: THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE,
      },
    };
    const deviceOutOfMemory = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
      },
    };
    const result = classifyThirdPartyHwCreateFailures({
      addedCount: 1,
      failedAccounts: [installCancel, deviceOutOfMemory],
    });

    expect(result.allAppNotInstalled).toBe(false);
    expect(result.genuineFailures).toEqual([deviceOutOfMemory]);
  });

  it('drops device-not-found failures when at least one account succeeded', () => {
    const deviceNotFoundFailure = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceNotFound,
      },
    };
    const result = classifyThirdPartyHwCreateFailures({
      addedCount: 1,
      failedAccounts: [deviceNotFoundFailure],
    });

    expect(result.allAppNotInstalled).toBe(false);
    expect(result.genuineFailures).toEqual([]);
  });

  it('keeps device-not-found failures when no account succeeded', () => {
    const deviceNotFoundFailure = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceNotFound,
      },
    };
    const result = classifyThirdPartyHwCreateFailures({
      addedCount: 0,
      failedAccounts: [deviceNotFoundFailure],
    });

    expect(result.allAppNotInstalled).toBe(false);
    expect(result.genuineFailures).toEqual([deviceNotFoundFailure]);
  });
});

describe('shouldOfferLedgerCoreAppInstallForCreateFailures', () => {
  it('only offers Ledger core app install for all-network auto-create failures', () => {
    expect(
      shouldOfferLedgerCoreAppInstallForCreateFailures({
        vendor: EHardwareVendor.ledger,
        allAppNotInstalled: true,
        isAutoCreateMultiNetwork: true,
      }),
    ).toBe(true);

    expect(
      shouldOfferLedgerCoreAppInstallForCreateFailures({
        vendor: EHardwareVendor.trezor,
        allAppNotInstalled: true,
        isAutoCreateMultiNetwork: true,
      }),
    ).toBe(false);
  });
});

describe('filterThirdPartyHwCreateFailureToasts', () => {
  it('keeps only one device out-of-memory failure for toast display', () => {
    const first = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
        message: 'Not enough space',
      },
    };
    const second = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
        message: 'Not enough space',
      },
    };

    expect(filterThirdPartyHwCreateFailureToasts([first, second])).toEqual([
      first,
    ]);
  });

  it('keeps only one passphrase-always-on-device failure for toast display', () => {
    const first = {
      error: {
        code: ThirdPartyHwErrorCode.PassphraseAlwaysOnDevice,
        message: 'Turn off always-on-device passphrase entry',
      },
    };
    const second = {
      error: {
        code: ThirdPartyHwErrorCode.PassphraseAlwaysOnDevice,
        message: 'Turn off always-on-device passphrase entry',
      },
    };

    expect(filterThirdPartyHwCreateFailureToasts([first, second])).toEqual([
      first,
    ]);
  });

  it('drops failures explicitly marked as autoToast=false', () => {
    const first = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
        message: 'Not enough space',
      },
    };
    const muted = {
      error: {
        code: ThirdPartyHwErrorCode.DeviceOutOfMemory,
        message: 'Not enough space',
        autoToast: false,
      },
    };

    expect(filterThirdPartyHwCreateFailureToasts([first, muted])).toEqual([
      first,
    ]);
  });

  it('keeps a hardware failure whose autoToast the device stage cleared', () => {
    const pathForbidden = {
      error: {
        code: ThirdPartyHwErrorCode.DevicePathForbidden,
        className: EOneKeyErrorClassNames.OneKeyHardwareError,
        $isHardwareError: true,
        message: 'Path not supported',
        autoToast: false,
      },
    };

    expect(filterThirdPartyHwCreateFailureToasts([pathForbidden])).toEqual([
      pathForbidden,
    ]);
  });

  it('drops all-network install cancel failures even without autoToast=false', () => {
    const installCancel = {
      error: {
        code: THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE,
        message: 'User declined to install Tron',
      },
    };

    expect(filterThirdPartyHwCreateFailureToasts([installCancel])).toEqual([]);
  });
});
