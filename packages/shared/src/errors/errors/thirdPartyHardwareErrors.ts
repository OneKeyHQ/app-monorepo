/* eslint-disable max-classes-per-file */
import { HardwareErrorCode as ThirdPartyHwErrorCode } from '@onekeyfe/hwk-adapter-core';

import { EHardwareVendor } from '../../../types/device';
import {
  EAppEventBusNames,
  HARDWARE_ERROR_DIALOG_TYPES,
  appEventBus,
} from '../../eventBus/appEventBus';
import { ETranslations } from '../../locale';
import platformEnv from '../../platformEnv';
import { EOneKeyErrorClassNames } from '../types/errorTypes';
import { normalizeErrorProps } from '../utils/errorUtils';

import { OneKeyHardwareError } from './hardwareErrors';

import type { IOneKeyErrorHardwareProps } from './hardwareErrors';

// App-internal marker, never on the wire: an all-network install cancelled
// mid-batch, so the remaining chains soft-skip instead of failing. Deliberately above the SDK's 10000-99999 code space.
export const THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE = 100_504;
export const THIRD_PARTY_HW_NETWORK_ERROR_CODE =
  ThirdPartyHwErrorCode.NetworkError;
export const THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE =
  ThirdPartyHwErrorCode.DevicePathForbidden;
export const THIRD_PARTY_HW_BLE_CONNECT_FAILED_CODE =
  ThirdPartyHwErrorCode.BleConnectFailed;
export const THIRD_PARTY_HW_PIN_MISMATCH_CODE =
  ThirdPartyHwErrorCode.PinMismatch;
export const THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE =
  ThirdPartyHwErrorCode.BlePairingCancelled;
export const THIRD_PARTY_HW_OPERATION_NOT_FOUND_CODE =
  ThirdPartyHwErrorCode.OperationNotFound;
export const THIRD_PARTY_HW_OPERATION_ENDED_CODE =
  ThirdPartyHwErrorCode.OperationEnded;
export const THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE =
  ThirdPartyHwErrorCode.LedgerSecureChannelError;
export const THIRD_PARTY_HW_FIRMWARE_METADATA_ERROR_CODE =
  ThirdPartyHwErrorCode.LedgerFirmwareMetadataError;
export const THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE =
  ThirdPartyHwErrorCode.AppAlreadyInstalled;

// ---------------------------------------------------------------------------
// Base class for third-party hardware errors
// ---------------------------------------------------------------------------

export class ThirdPartyHardwareError extends OneKeyHardwareError {
  override className = EOneKeyErrorClassNames.OneKeyHardwareError;

  override name = 'ThirdPartyHardwareError';

  /** Vendor name for i18n interpolation (e.g. "Ledger", "Trezor") */
  vendor?: string;

  /** Chain hint for i18n (e.g. "Ethereum", "Solana") */
  chain?: string;

  /** Ledger app name from device (e.g. "Tron", "Bitcoin", "Ethereum") */
  appName?: string;
}

export enum EThirdPartyDevicePermissionDeniedReason {
  bluetoothDisabledInApp = 'bluetoothDisabledInApp',
  bluetoothTurnedOff = 'bluetoothTurnedOff',
  permissionDenied = 'permissionDenied',
}

// Keystone has no Bluetooth channel, so BLE-worded defaults must not reach it.
function isKeystoneVendor(vendor?: string) {
  return vendor?.toLowerCase() === EHardwareVendor.keystone;
}

function getDeviceNotFoundKey(vendor?: string) {
  if (isKeystoneVendor(vendor)) {
    return ETranslations.device_stage_disconnected__desc;
  }
  // A locked Ledger is not detected over Bluetooth either.
  if (vendor?.toLowerCase() === EHardwareVendor.ledger) {
    return ETranslations.hardware_third_party_connect_ledger_message;
  }
  // Some Trezor models do not enumerate over USB until unlocked.
  if (vendor?.toLowerCase() === EHardwareVendor.trezor) {
    return ETranslations.trezor_onboarding_scan_timeout__msg;
  }
  return ETranslations.hardware_third_party_device_not_found;
}

// Do NOT pass `defaultMessage` — the locale key's translation already holds
// the human-readable text.

/** App not installed on device */
export class ThirdPartyAppNotInstalled extends ThirdPartyHardwareError {
  constructor(
    props?: IOneKeyErrorHardwareProps & {
      vendor?: string;
      chain?: string;
      appName?: string;
    },
  ) {
    super(
      normalizeErrorProps(
        { ...props, info: { ...props?.info, appName: props?.appName } },
        {
          defaultKey: ETranslations.hardware_third_party_app_not_installed,
        },
      ),
    );
    this.vendor = props?.vendor;
    this.chain = props?.chain;
    this.appName = props?.appName;
  }

  override code = ThirdPartyHwErrorCode.AppNotInstalled;
}

/** Device is locked — user needs to unlock */
export class ThirdPartyDeviceLocked extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_locked,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceLocked;
}

export class ThirdPartyDeviceOutOfMemory extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_device_out_of_memory__msg,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceOutOfMemory;
}

export class ThirdPartyNetworkError extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.global_network_error,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = THIRD_PARTY_HW_NETWORK_ERROR_CODE;
}

export class ThirdPartyUserRejected extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_user_rejected,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.UserRejected;
}

export class ThirdPartyUserAborted extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_user_cancel_error,
        defaultAutoToast: false,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.UserAborted;
}

/**
 * The user cancelled BLE pairing while it was still waiting on the OS pairing
 * window. Kept apart from ThirdPartyUserAborted so the pairing flow can be told
 * from a generic in-app cancel; both stay silent and share the cancel copy until
 * this gets its own string.
 */
export class ThirdPartyBlePairingCancelled extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_user_cancel_error,
        defaultAutoToast: false,
      }),
    );
  }

  override code = THIRD_PARTY_HW_BLE_PAIRING_CANCELLED_CODE;
}

export class ThirdPartyPinInvalid extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.enter_pin_invalid_pin,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.PinInvalid;
}

/** Two new-PIN entries did not match during set/change PIN (host-input models) */
export class ThirdPartyPinMismatch extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_pins_do_not_match,
        defaultAutoToast: true,
      }),
    );
  }

  override code = THIRD_PARTY_HW_PIN_MISMATCH_CODE;
}

export class ThirdPartyPinCancelled extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.feedback_pin_verification_cancelled,
        defaultAutoToast: false,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.PinCancelled;
}

export class ThirdPartyInstallAppUserCancelled extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_user_cancel_error,
        defaultAutoToast: false,
      }),
    );
  }

  override code = THIRD_PARTY_HW_INSTALL_APP_USER_CANCEL_CODE;
}

/**
 * The app is already installed, the outcome the caller wanted; install
 * flows treat it as done rather than a failure.
 */
export class ThirdPartyAppAlreadyInstalled extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_app_already_installed__msg,
        defaultAutoToast: false,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = THIRD_PARTY_HW_APP_ALREADY_INSTALLED_CODE;
}

function resolvePermissionDeniedKey(props?: {
  vendor?: string;
  reason?: EThirdPartyDevicePermissionDeniedReason;
}) {
  if (isKeystoneVendor(props?.vendor)) {
    return ETranslations.device_grant_usb_access;
  }
  if (
    props?.reason ===
    EThirdPartyDevicePermissionDeniedReason.bluetoothDisabledInApp
  ) {
    return ETranslations.bluetooth_enable_in_app_settings;
  }
  if (
    props?.reason === EThirdPartyDevicePermissionDeniedReason.bluetoothTurnedOff
  ) {
    return ETranslations.hardware_bluetooth_need_turned_on_error;
  }
  return ETranslations.onboarding_bluetooth_permission_needed;
}

export class ThirdPartyDevicePermissionDenied extends ThirdPartyHardwareError {
  reason?: EThirdPartyDevicePermissionDeniedReason;

  constructor(
    props?: IOneKeyErrorHardwareProps & {
      vendor?: string;
      reason?: EThirdPartyDevicePermissionDeniedReason;
    },
  ) {
    super(
      normalizeErrorProps(
        props
          ? {
              ...props,
              payload: {
                ...props.payload,
                params: {
                  ...props.payload.params,
                  permissionDeniedReason: props.reason,
                },
              },
            }
          : props,
        {
          defaultKey: resolvePermissionDeniedKey(props),
          defaultAutoToast: true,
        },
      ),
    );
    this.vendor = props?.vendor;
    this.reason = props?.reason;
  }

  override code = ThirdPartyHwErrorCode.DevicePermissionDenied;
}

/** Wrong app is open on device */
export class ThirdPartyWrongApp extends ThirdPartyHardwareError {
  constructor(
    props?: IOneKeyErrorHardwareProps & { vendor?: string; chain?: string },
  ) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_wrong_app,
      }),
    );
    this.vendor = props?.vendor;
    this.chain = props?.chain;
  }

  override code = ThirdPartyHwErrorCode.WrongApp;
}

/** Device disconnected */
export class ThirdPartyDeviceDisconnected extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_disconnected,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceDisconnected;
}

/** The runtime interaction cannot be resolved by the current adapter instance. */
export class ThirdPartyOperationNotFound extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_disconnected,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = THIRD_PARTY_HW_OPERATION_NOT_FOUND_CODE;
}

/** The runtime interaction ended and the operation must start a new connection. */
export class ThirdPartyOperationEnded extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_disconnected,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = THIRD_PARTY_HW_OPERATION_ENDED_CODE;
}

/** Chain app wedged (e.g. Ledger BTC 0x6901). User must exit app on device. */
export class ThirdPartyDeviceAppStuck extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(
        { ...props, info: { ...props?.info, vendor: props?.vendor } },
        {
          defaultKey: ETranslations.hardware_third_party_device_app_stuck,
          defaultAutoToast: true,
        },
      ),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceAppStuck;
}

/** Connected device does not match the stored wallet */
/** The scanned QR code is not this request's answer; Keystone tags it so. */
function isUnexpectedQrCode(props?: IOneKeyErrorHardwareProps): boolean {
  return props?.payload?.params?.reason === 'unexpected-qr-code';
}

export class ThirdPartyDeviceMismatch extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: isUnexpectedQrCode(props)
          ? ETranslations.feedback_invalid_qr_code
          : ETranslations.hardware_third_party_device_mismatch,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceMismatch;
}

/**
 * Discovery found devices but none is the wallet being looked for. Milder
 * than ThirdPartyDeviceMismatch: the known wallet is unchanged, the remedy is
 * a cable swap, not re-selecting from a scan list.
 */
export class ThirdPartyDeviceSearchMismatch extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_not_same,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceSearchMismatch;
}

/**
 * The Ledger secure channel (websocket for app install / genuine check)
 * broke mid-operation and must be rebuilt; distinct from ThirdPartyNetworkError, a plain failure to reach Ledger's servers.
 */
export class ThirdPartySecureChannelError extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.global_connection_failed_help_text,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = THIRD_PARTY_HW_SECURE_CHANNEL_ERROR_CODE;
}

/** Operation timed out */
export class ThirdPartyOperationTimeout extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_operation_timeout,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.OperationTimeout;
}

/** BLE SMP pairing 30s window expired. Distinct from generic OperationTimeout
 *  so future PIN / passphrase / SSO confirmation timeouts don't collide. */
export class ThirdPartyBlePairingTimeout extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_bluetooth_pairing_failed,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.BlePairingTimeout;
}

/**
 * The OS-level BLE bond is stale/invalid (device wiped/re-flashed or unpaired
 * elsewhere), so the device rejected link encryption (Android status 5 /
 * iOS peer removed pairing). The app cannot remove an OS bond — tell the user to
 * forget the device in system Bluetooth settings and re-pair.
 */
export class ThirdPartyBleBondInvalid extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.trezor_ble_bond_invalid__msg,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.BleBondInvalid;
}

// Generic BLE connect failure: the OS dropped the real reason, so we can't tell
// a stale bond from an unreachable device — one honest "re-pair" hint.
export class ThirdPartyBleConnectFailed extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.trezor_ble_connect_failed__msg,
        defaultAutoToast: true,
      }),
    );
  }

  override code = THIRD_PARTY_HW_BLE_CONNECT_FAILED_CODE;
}

/**
 * Trezor THP pairing handshake was rejected by the device — typically a
 * mistyped CodeEntry code ("Unexpected Code Entry Tag"). Recoverable: the user
 * re-pairs and re-enters the code. Distinct from BlePairingTimeout (BLE bonding
 * window) and UserRejected (on-device reject).
 */
export class ThirdPartyThpPairingFailed extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.trezor_thp_pairing_failed__msg,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.ThpPairingFailed;
}

/** The device rejected the stored THP pairing; the next connection pairs again. */
export class ThirdPartyThpPairingRequired extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_thp_pairing_required__msg,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.ThpPairingRequired;
}

/** Chain has no keyring impl for this vendor (e.g. Ledger doesn't support Aptos). */
export class ThirdPartyChainNotSupported extends ThirdPartyHardwareError {
  constructor(
    props?: IOneKeyErrorHardwareProps & { vendor?: string; chain?: string },
  ) {
    super(
      normalizeErrorProps(
        {
          ...props,
          info: {
            ...props?.info,
            vendor: props?.vendor,
            chain: props?.chain,
          },
        },
        {
          defaultKey: ETranslations.hardware_third_party_chain_not_supported,
          defaultAutoToast: true,
        },
      ),
    );
    this.vendor = props?.vendor;
    this.chain = props?.chain;
  }

  override code = ThirdPartyHwErrorCode.ChainNotSupported;
}

/** Method not supported by this vendor/chain */
export class ThirdPartyMethodNotSupported extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: isUnexpectedQrCode(props)
          ? ETranslations.feedback_invalid_qr_code
          : ETranslations.hardware_third_party_method_not_supported,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.MethodNotSupported;
}

function keystonePathForbiddenKey(
  props?: IOneKeyErrorHardwareProps & { vendor?: string },
): ETranslations {
  if (isKeystoneVendor(props?.vendor)) {
    switch (props?.payload?.params?.reason) {
      case 'btc-account-limit':
        return ETranslations.hardware_third_party_keystone_btc_account_one_only__msg;
      case 'account-not-exported':
        return ETranslations.hardware_third_party_keystone_account_not_in_qr__msg;
      default:
        break;
    }
  }
  return ETranslations.hardware_third_party_path_not_supported__msg;
}

/** Device rejected the derivation path (index outside its supported range) */
export class ThirdPartyPathForbidden extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: keystonePathForbiddenKey(props),
        defaultAutoToast: true,
      }),
    );
  }

  override code = THIRD_PARTY_HW_DEVICE_PATH_FORBIDDEN_CODE;
}

/**
 * Device has passphrase (hidden wallet) protection enabled, which isn't
 * supported yet. The user must disable passphrase on-device before creating a
 * wallet. Reuses the MethodNotSupported code — this is a "this configuration
 * isn't supported" rejection — but carries the "Disable Passphrase" guidance.
 */
export class ThirdPartyPassphraseEnabled extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.global_disable_passphrase,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.MethodNotSupported;
}

export class ThirdPartyPassphraseStateMismatch extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_mismatch,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.PassphraseStateMismatch;
}

export class ThirdPartyPassphraseAlwaysOnDevice extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_passphrase_always_on_device,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.PassphraseAlwaysOnDevice;
}

/** Fallback for unrecognized errors */
export class ThirdPartyUnknownError extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_unknown_error,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.UnknownError;
}

/** Device not detected (BLE not discovered, USB unplugged, etc.) */
export class ThirdPartyDeviceNotFound extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: getDeviceNotFoundKey(props?.vendor),
        defaultAutoToast: false,
      }),
    );
    this.vendor = props?.vendor;

    if (!props?.silentMode) {
      appEventBus.emit(EAppEventBusNames.ShowHardwareErrorDialog, {
        errorType: HARDWARE_ERROR_DIALOG_TYPES.DEVICE_NOT_FOUND,
        vendor: props?.vendor,
        errorCode: props?.payload?.code || ThirdPartyHwErrorCode.DeviceNotFound,
        errorMessage:
          props?.payload?.message || props?.message || 'DeviceNotFound',
        payload: props?.payload,
      });
    }
  }

  override code = ThirdPartyHwErrorCode.DeviceNotFound;
}

/** Device busy — held by another app (e.g. Ledger Live) */
export class ThirdPartyDeviceBusy extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_busy,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceBusy;
}

/** Our own in-flight request (queue guard / firmware Failure_Busy), not another app. */
export class ThirdPartyDeviceBusyInternal extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_device_busy_internal,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceBusyInternal;
}

export class ThirdPartyDeviceNotInitialized extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.trezor_device_not_initialized__desc,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceNotInitialized;
}

/** Multiple USB devices connected — only one allowed at a time */
export class ThirdPartyDeviceOneDeviceOnly extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_usb_single_device_only_desc,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.DeviceOneDeviceOnly;
}

/** Transport-layer failure (USB / BLE communication) */
export class ThirdPartyTransportError extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: isKeystoneVendor(props?.vendor)
          ? ETranslations.global_connection_failed_usb_help_text
          : ETranslations.hardware_third_party_transport_error,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.TransportError;
}

/** Browser / platform lacks the required transport (e.g. Firefox WebHID) */
export class ThirdPartyTransportNotAvailable extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_transport_not_available,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.TransportNotAvailable;
}

export class ThirdPartyPayloadTooLarge extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_payload_too_large__msg,
        defaultAutoToast: true,
      }),
    );
  }

  override code = ThirdPartyHwErrorCode.PayloadTooLarge;
}

/** One QR request would ask the device for more keys than it accepts; USB has no such limit. */
export class ThirdPartyQrRequestTooLarge extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps) {
    // iOS and Android reach Keystone by QR only: the way out is a smaller
    // request, at the limit the SDK reports, not USB.
    const qrOnly = platformEnv.isNative;
    super(
      normalizeErrorProps(
        qrOnly
          ? {
              ...props,
              info: { ...props?.info, count: props?.payload?.params?.limit },
            }
          : props,
        {
          defaultKey: qrOnly
            ? ETranslations.hardware_third_party_qr_request_too_large_no_usb__msg
            : ETranslations.hardware_third_party_qr_request_too_large__msg,
          defaultAutoToast: true,
        },
      ),
    );
  }

  override code = ThirdPartyHwErrorCode.QrRequestTooLarge;
}

// ---------------------------------------------------------------------------
// EVM-specific Ledger Ethereum App errors (mapped from Ledger APDU codes)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// EVM-specific error classes (chain-specific copy, production-validated)
// ---------------------------------------------------------------------------

/**
 * Ledger APDU 0x6a80 "Invalid data" in EVM context = Blind signing disabled.
 * Surfaces when DMK falls back to `blindSignTransactionFallback` and the
 * device rejects because `Blind signing` is off in the Ethereum app settings.
 */
export class ThirdPartyEvmBlindSigningRequired extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    // NOTE: Do NOT pass `defaultMessage` here. The mock key's value already
    // contains the full human-readable text, and `normalizeErrorProps` joins
    // `[defaultMessage, key]` when i18n lookup returns the id itself — which
    // would duplicate the sentence in the toast.
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_evm_blind_signing_required,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.EvmBlindSigningRequired;
}

/** Ledger APDU 0x6984 — required clear-sign plugin missing */
export class ThirdPartyEvmClearSignPluginMissing extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_evm_clear_sign_plugin_missing,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.EvmClearSignPluginMissing;
}

/** Ledger APDU 0x6a84 — device memory not enough (typically Nano S) */
export class ThirdPartyEvmDataTooLarge extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_evm_data_too_large,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.EvmDataTooLarge;
}

/** Ledger APDU 0x6501 — transaction type not supported by current Ethereum app */
export class ThirdPartyEvmTxTypeNotSupported extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey:
          ETranslations.hardware_third_party_evm_tx_type_not_supported,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.EvmTxTypeNotSupported;
}

// ---------------------------------------------------------------------------
// Generic error classes (non-EVM chains: SOL / TRON / BTC)
// ---------------------------------------------------------------------------

const LEDGER_SIGNING_SETTINGS: Partial<Record<number, ETranslations>> = {
  [ThirdPartyHwErrorCode.SolanaBlindSigningRequired]:
    ETranslations.hardware_third_party_evm_blind_signing_required,
  [ThirdPartyHwErrorCode.TronCustomContractRequired]:
    ETranslations.hardware_third_party_tron_custom_contract_required__msg,
  [ThirdPartyHwErrorCode.TronDataSigningRequired]:
    ETranslations.hardware_third_party_tron_data_signing_required__msg,
  [ThirdPartyHwErrorCode.TronSignByHashRequired]:
    ETranslations.hardware_third_party_tron_sign_by_hash_required__msg,
};

/** Names match the settings shown by the respective Ledger chain app. */
export class ThirdPartyEnableBlindSigning extends ThirdPartyHardwareError {
  constructor(
    props?: IOneKeyErrorHardwareProps & { vendor?: string; code?: number },
  ) {
    const code =
      props?.code ?? ThirdPartyHwErrorCode.SolanaBlindSigningRequired;
    super(
      normalizeErrorProps(props, {
        defaultKey:
          LEDGER_SIGNING_SETTINGS[code] ??
          ETranslations.hardware_third_party_evm_blind_signing_required,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
    this.code = code;
  }
}

/**
 * "This operation is not supported on your Ledger device."
 * Covers BTC edge cases: wallet policy hmac mismatch, unexpected signing state.
 */
export class ThirdPartyFeatureNotSupported extends ThirdPartyHardwareError {
  constructor(
    props?: IOneKeyErrorHardwareProps & { vendor?: string; code?: number },
  ) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_feature_not_supported,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
    this.code =
      props?.code ?? ThirdPartyHwErrorCode.BtcWalletPolicyHmacMismatch;
  }
}

/** Ledger APDU 0x911c — app too old / command not supported */
export class ThirdPartyAppTooOld extends ThirdPartyHardwareError {
  constructor(props?: IOneKeyErrorHardwareProps & { vendor?: string }) {
    super(
      normalizeErrorProps(props, {
        defaultKey: ETranslations.hardware_third_party_app_too_old,
        defaultAutoToast: true,
      }),
    );
    this.vendor = props?.vendor;
  }

  override code = ThirdPartyHwErrorCode.AppTooOld;
}
