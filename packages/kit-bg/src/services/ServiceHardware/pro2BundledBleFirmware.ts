import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

// Package header: magic[0..4], package type[8..12], version patch/minor/major
// bytes at [16], [17], [18].
const COPROCESSOR_PACKAGE_HEADER_LENGTH = 19;

function assertPro2CoprocessorPackage(bytes: Uint8Array) {
  if (bytes.byteLength < COPROCESSOR_PACKAGE_HEADER_LENGTH) {
    throw new OneKeyLocalError('Pro 2 Bluetooth firmware package is empty');
  }
  const magic = Buffer.from(bytes.subarray(0, 4)).toString('utf8');
  const packageType = Buffer.from(bytes.subarray(8, 12)).toString('utf8');
  if (magic !== 'OKPP' || packageType !== 'COPR') {
    throw new OneKeyLocalError(
      'Pro 2 Bluetooth firmware must be a signed coprocessor package',
    );
  }
}

export function readPro2CoprocessorPackageVersion(bytes: Uint8Array): string {
  assertPro2CoprocessorPackage(bytes);
  return `${bytes[18]}.${bytes[17]}.${bytes[16]}`;
}

export function inspectPro2BleFirmwareBase64(firmwareBase64: string): {
  version: string;
  byteLength: number;
} {
  const bytes = Buffer.from(firmwareBase64, 'base64');
  return {
    version: readPro2CoprocessorPackageVersion(bytes),
    byteLength: bytes.byteLength,
  };
}

export function decodePro2BleFirmwareBase64(
  firmwareBase64: string,
): ArrayBuffer {
  const bytes = Buffer.from(firmwareBase64, 'base64');
  assertPro2CoprocessorPackage(bytes);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
}

export function buildPro2CoprocessorFirmwareUpdateParams(binary: ArrayBuffer) {
  return {
    platform: 'native' as const,
    targetsToUpdate: ['coprocessor' as const],
    coprocessorBinary: binary,
  };
}

// Device settings the Find My test page can change without a wallet. All are
// written straight through deviceSettings by connectId; Bluetooth is left out
// because turning it off would drop the only connection.
export type IFindMyDevDeviceSettings = {
  label?: string;
  brightness?: number;
  hapticFeedback?: boolean;
  animationEnabled?: boolean;
  tapToWake?: boolean;
  deviceNameDisplayEnabled?: boolean;
  randomKeypad?: boolean;
  usbLockEnabled?: boolean;
  fidoEnabled?: boolean;
  airgapMode?: boolean;
  autoLockDelayMs?: number;
  autoShutdownDelayMs?: number;
};

export type IFindMyDevDeviceInfo = {
  serialNo?: string;
  bleName?: string;
  firmware?: string;
  ble?: string;
  bootloader?: string;
  unlocked?: boolean;
  initialized?: boolean;
};

export type IFindMyDevDeviceAction = 'ping' | 'lock' | 'reboot';

const FIND_MY_DEV_DEVICE_SETTING_KEYS = [
  'label',
  'brightness',
  'hapticFeedback',
  'animationEnabled',
  'tapToWake',
  'deviceNameDisplayEnabled',
  'randomKeypad',
  'usbLockEnabled',
  'fidoEnabled',
  'airgapMode',
  'autoLockDelayMs',
  'autoShutdownDelayMs',
] as const satisfies readonly (keyof IFindMyDevDeviceSettings)[];

export function pickFindMyDevDeviceSettings(
  settings: Partial<Record<string, unknown>> | null | undefined,
): IFindMyDevDeviceSettings {
  const picked: Record<string, unknown> = {};
  for (const key of FIND_MY_DEV_DEVICE_SETTING_KEYS) {
    const value = settings?.[key];
    if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (key === 'label' && typeof value === 'string')
    ) {
      picked[key] = value;
    }
  }
  return picked as IFindMyDevDeviceSettings;
}
