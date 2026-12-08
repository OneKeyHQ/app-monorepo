import { HardwareErrorCode } from '@onekeyfe/hd-shared';

import { TOTP_DEFAULT_MAX_ACCOUNTS } from '../utils/totpMigrationUtils';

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

export type ITotpHardwareErrorKind =
  | 'capacity_full'
  | 'insufficient_capacity'
  | 'cancelled'
  | 'device_locked'
  | 'main_pin_required'
  | 'pin_invalid'
  | 'session_expired'
  | 'timeout'
  | 'disconnected'
  | 'busy'
  | 'not_initialized'
  | 'unsupported'
  | 'invalid_data'
  | 'se_error'
  | 'unknown';

export type ITotpHardwareErrorInfo = {
  kind: ITotpHardwareErrorKind;
  code?: number;
  subcode?: number;
  usedCount?: number;
  maxCount?: number;
  remainingCount?: number;
  requestedCount?: number;
  message: string;
};

// Allowlisted numeric SDK codes that ServiceHardwareUI.withHardwareProcessing
// inspects for connection recovery (Bluetooth off prompt, Linux WebUSB udev
// recovery, bootloader/firmware prompts, and cancel/pairing cleanup).
const ALLOWLISTED_RECOVERY_SDK_CODES: ReadonlySet<number> = new Set<number>([
  HardwareErrorCode.BlePoweredOff,
  HardwareErrorCode.BridgeNeedsPermission,
  HardwareErrorCode.NotAllowInBootloaderMode,
  HardwareErrorCode.NewFirmwareForceUpdate,
  HardwareErrorCode.ActionCancelled,
  HardwareErrorCode.CallQueueActionCancelled,
  HardwareErrorCode.PinCancelled,
  HardwareErrorCode.BleDeviceBondedCanceled,
  HardwareErrorCode.BleDeviceNotBonded,
  HardwareErrorCode.BlePermissionError,
  HardwareErrorCode.BleLocationError,
  HardwareErrorCode.BleDeviceDisconnected,
  HardwareErrorCode.DeviceInterruptedFromUser,
  HardwareErrorCode.DeviceInterruptedFromOutside,
]);

function isLinuxWebUsbAccessDeniedMessage(lower: string): boolean {
  return (
    lower.includes('libusb_error_access') ||
    (lower.includes('access denied') &&
      (lower.includes('usbdevice') ||
        lower.includes('acquire error') ||
        (lower.includes('failed to execute') && lower.includes('open'))))
  );
}

const VALID_ERROR_KINDS: ReadonlySet<string> = new Set<ITotpHardwareErrorKind>([
  'capacity_full',
  'insufficient_capacity',
  'cancelled',
  'device_locked',
  'main_pin_required',
  'pin_invalid',
  'session_expired',
  'timeout',
  'disconnected',
  'busy',
  'not_initialized',
  'unsupported',
  'invalid_data',
  'se_error',
  'unknown',
]);

export class HardwareTotpError extends Error {
  readonly info: ITotpHardwareErrorInfo;

  readonly $isHardwareError = true;

  code?: number;

  payload?: { code?: number; connectId?: string };

  autoToast?: boolean;

  constructor(info: ITotpHardwareErrorInfo) {
    super(info.message);
    this.name = 'HardwareTotpError';
    this.info = info;
    if (typeof info.code === 'number') {
      this.code = info.code;
      this.payload = { code: info.code };
    }
  }
}

function extractNumericField(
  obj: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  if (!obj) return undefined;
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function extractSerializedTotpErrorInfo(
  error: unknown,
): ITotpHardwareErrorInfo | undefined {
  if (error instanceof HardwareTotpError) {
    return error.info;
  }
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const maybeInfo = (error as { info?: unknown }).info;
  if (!maybeInfo || typeof maybeInfo !== 'object') {
    return undefined;
  }
  const infoRecord = maybeInfo as Record<string, unknown>;
  if (
    typeof infoRecord.kind !== 'string' ||
    !VALID_ERROR_KINDS.has(infoRecord.kind) ||
    typeof infoRecord.message !== 'string'
  ) {
    return undefined;
  }
  const code = extractNumericField(infoRecord, 'code');
  return {
    kind: infoRecord.kind as ITotpHardwareErrorKind,
    ...(code !== undefined ? { code } : {}),
    subcode: extractNumericField(infoRecord, 'subcode'),
    usedCount: extractNumericField(infoRecord, 'usedCount'),
    maxCount: extractNumericField(infoRecord, 'maxCount'),
    remainingCount: extractNumericField(infoRecord, 'remainingCount'),
    requestedCount: extractNumericField(infoRecord, 'requestedCount'),
    message: infoRecord.message,
  };
}

function classifyTotpHardwareErrorCore({
  domain,
  code,
  subcode,
  usedCount,
  maxCount,
  remainingCount,
  requestedCount,
  lower,
  recoveryCode,
}: {
  domain: IHardwareErrorDomain;
  code: number | undefined;
  subcode: number | undefined;
  usedCount: number | undefined;
  maxCount: number | undefined;
  remainingCount: number | undefined;
  requestedCount: number | undefined;
  lower: string;
  recoveryCode: number | undefined;
}): ITotpHardwareErrorInfo {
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
      subcode === DEVICE_CONTROL_ERROR_SUBCODE.DeviceLocked ||
      lower.includes('device locked')
    ) {
      return {
        kind: 'device_locked',
        subcode,
        message: 'Device is locked.',
      };
    }
    if (
      code === HardwareErrorCode.BlePoweredOff ||
      code === HardwareErrorCode.BridgeNeedsPermission ||
      recoveryCode === HardwareErrorCode.BridgeNeedsPermission ||
      code === HardwareErrorCode.BleDeviceDisconnected ||
      code === HardwareErrorCode.BridgeDeviceDisconnected ||
      code === HardwareErrorCode.DeviceNotFound ||
      code === HardwareErrorCode.WebDeviceNotFoundOrNeedsPermission ||
      lower.includes('disconnect') ||
      lower.includes('not found') ||
      lower.includes('connection_failed')
    ) {
      return {
        kind: 'disconnected',
        subcode,
        message: 'Device is not connected.',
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
  if (
    subcode === TOTP_ERROR_SUBCODE.InsufficientCapacity ||
    lower.includes('not enough totp slots')
  ) {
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
    subcode === TOTP_ERROR_SUBCODE.DeviceLocked ||
    lower.includes('device locked')
  ) {
    return {
      kind: 'device_locked',
      subcode,
      message: 'Device is locked.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.PersistFailed ||
    lower.includes('se request failed') ||
    lower.includes('persist')
  ) {
    return {
      kind: 'se_error',
      subcode,
      message: 'Hardware secure element could not complete the request.',
    };
  }
  if (
    code === HardwareErrorCode.BlePoweredOff ||
    code === HardwareErrorCode.BridgeNeedsPermission ||
    recoveryCode === HardwareErrorCode.BridgeNeedsPermission ||
    code === HardwareErrorCode.BleDeviceDisconnected ||
    code === HardwareErrorCode.BridgeDeviceDisconnected ||
    code === HardwareErrorCode.DeviceNotFound ||
    code === HardwareErrorCode.WebDeviceNotFoundOrNeedsPermission ||
    lower.includes('disconnect') ||
    lower.includes('not found') ||
    lower.includes('connection_failed')
  ) {
    return {
      kind: 'disconnected',
      subcode,
      message: 'Device is not connected.',
    };
  }
  if (
    subcode === TOTP_ERROR_SUBCODE.Busy ||
    code === HardwareErrorCode.DeviceBusy ||
    lower.includes('device busy')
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
    code === HardwareErrorCode.CallMethodInvalidParameter ||
    lower.includes('invalid totp request')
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
    message:
      'Unable to complete the request. Please check device connection and retry.',
  };
}

export function classifyTotpHardwareError(
  error: unknown,
  domain: IHardwareErrorDomain = 'totp',
  options?: { trustSerializedInfo?: boolean },
): ITotpHardwareErrorInfo {
  // Recognize both in-process HardwareTotpError instances and cross-runtime RPC-rehydrated errors
  // (iOS/Android separate main/bg JS heaps preserve `.info` even when class identity is lost).
  // Untrusted SDK boundaries pass `trustSerializedInfo: false` so external rejections with an
  // arbitrary `info.message` cannot bypass app-authored error messages.
  if (options?.trustSerializedInfo !== false) {
    const serializedInfo = extractSerializedTotpErrorInfo(error);
    if (serializedInfo) {
      return serializedInfo;
    }
  }

  const record =
    error && typeof error === 'object'
      ? (error as {
          code?: number;
          errorCode?: number;
          message?: string;
          params?: Record<string, unknown>;
          data?: Record<string, unknown>;
          payload?: {
            code?: number;
            error?: string;
            params?: Record<string, unknown>;
          };
        })
      : undefined;

  const code = record?.code ?? record?.errorCode ?? record?.payload?.code;
  const params = record?.params ?? record?.data ?? record?.payload?.params;
  const subcode = extractNumericField(params, 'subcode');
  const usedCount = extractNumericField(params, 'usedCount');
  const maxCount = extractNumericField(params, 'maxCount');
  const remainingCount = extractNumericField(params, 'remainingCount');
  const requestedCount = extractNumericField(params, 'requestedCount');
  let rawMessage = '';
  if (typeof record?.message === 'string') {
    rawMessage = record.message;
  } else if (typeof record?.payload?.error === 'string') {
    rawMessage = record.payload.error;
  }
  const lower = rawMessage.toLowerCase();

  let recoveryCode: number | undefined;
  if (typeof code === 'number' && ALLOWLISTED_RECOVERY_SDK_CODES.has(code)) {
    recoveryCode = code;
  } else if (isLinuxWebUsbAccessDeniedMessage(lower)) {
    recoveryCode = HardwareErrorCode.BridgeNeedsPermission;
  }

  const classified = classifyTotpHardwareErrorCore({
    domain,
    code,
    subcode,
    usedCount,
    maxCount,
    remainingCount,
    requestedCount,
    lower,
    recoveryCode,
  });

  if (recoveryCode !== undefined) {
    return {
      ...classified,
      code: recoveryCode,
    };
  }
  return classified;
}
