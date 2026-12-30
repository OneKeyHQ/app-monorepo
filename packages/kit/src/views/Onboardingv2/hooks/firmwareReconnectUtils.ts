import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IOneKeyDeviceFeatures } from '@onekeyhq/shared/types/device';

import type { SearchDevice } from '@onekeyfe/hd-core';

type IFirmwareSearchDevice = SearchDevice & {
  mode?: string;
  features?: IOneKeyDeviceFeatures;
};

// Chromium Web Bluetooth generates case-sensitive Base64 device IDs,
// so only native/desktop BLE transports with hex/UUID/MAC locators may case-fold.
const BLE_CASE_INSENSITIVE_LOCATOR_REGEX =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|[0-9a-f]{12,32})$/i;

function isCaseInsensitiveBleCommType(
  commType: SearchDevice['commType'] | null | undefined,
) {
  return commType === 'ble' || commType === 'electron-ble';
}

function isCaseInsensitiveBleLocator(value: string) {
  return (
    BLE_CASE_INSENSITIVE_LOCATOR_REGEX.test(value) &&
    !/^0+$/.test(value.replace(/[-:]/g, ''))
  );
}

function normalizeIdentifier(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed && !/^0+$/.test(trimmed) ? trimmed : undefined;
}

function getDeviceIdentifiers(device: SearchDevice) {
  return [device.serialNo, device.deviceId, device.uuid, device.connectId]
    .map(normalizeIdentifier)
    .filter((value): value is string => Boolean(value));
}

export function isSameBleConnectId(
  deviceA: Pick<SearchDevice, 'connectId' | 'commType'>,
  deviceB: Pick<SearchDevice, 'connectId' | 'commType'>,
) {
  if (
    !isCaseInsensitiveBleCommType(deviceA.commType) ||
    deviceA.commType !== deviceB.commType
  ) {
    return false;
  }
  const connectIdA = normalizeIdentifier(deviceA.connectId);
  const connectIdB = normalizeIdentifier(deviceB.connectId);
  return Boolean(
    connectIdA &&
    connectIdB &&
    isCaseInsensitiveBleLocator(connectIdA) &&
    isCaseInsensitiveBleLocator(connectIdB) &&
    connectIdA.toLowerCase() === connectIdB.toLowerCase(),
  );
}

function hasMatchingDeviceIdentifier(
  previousDevice: SearchDevice,
  device: SearchDevice,
  previousIdentifiers = new Set(getDeviceIdentifiers(previousDevice)),
) {
  return (
    isSameBleConnectId(previousDevice, device) ||
    getDeviceIdentifiers(device).some((identifier) =>
      previousIdentifiers.has(identifier),
    )
  );
}

function isBootloaderDevice(device: IFirmwareSearchDevice) {
  return (
    device.mode === 'bootloader' || device.features?.bootloader_mode === true
  );
}

function findUniqueDevice(
  devices: IFirmwareSearchDevice[],
  predicate: (device: IFirmwareSearchDevice) => boolean,
) {
  const matches = devices.filter(predicate);
  return matches.length === 1 ? matches[0] : undefined;
}

export function selectFirmwareReconnectDevice({
  previousDevice,
  devices,
  allowBootloaderRecovery = false,
}: {
  previousDevice: SearchDevice;
  devices: SearchDevice[];
  allowBootloaderRecovery?: boolean;
}) {
  const availableDevices = (devices as IFirmwareSearchDevice[]).filter(
    (device) => Boolean(device.connectId?.trim()),
  );
  const previousIdentifiers = new Set(getDeviceIdentifiers(previousDevice));
  const hasMatchingIdentifier = (device: SearchDevice) =>
    hasMatchingDeviceIdentifier(previousDevice, device, previousIdentifiers);
  const hasSameTransport = (device: SearchDevice) =>
    device.commType === previousDevice.commType;
  const hasSameDeviceType = (device: SearchDevice) =>
    device.deviceType === previousDevice.deviceType;
  const preferredDevices = availableDevices.filter(
    (device) => allowBootloaderRecovery || !isBootloaderDevice(device),
  );

  return (
    findUniqueDevice(
      preferredDevices,
      (device) => hasMatchingIdentifier(device) && hasSameTransport(device),
    ) ||
    findUniqueDevice(preferredDevices, hasMatchingIdentifier) ||
    findUniqueDevice(
      preferredDevices,
      (device) => hasSameDeviceType(device) && hasSameTransport(device),
    ) ||
    findUniqueDevice(preferredDevices, hasSameDeviceType) ||
    findUniqueDevice(
      availableDevices,
      (device) => hasMatchingIdentifier(device) && hasSameTransport(device),
    ) ||
    findUniqueDevice(availableDevices, hasMatchingIdentifier) ||
    findUniqueDevice(
      availableDevices,
      (device) => hasSameDeviceType(device) && hasSameTransport(device),
    )
  );
}

export async function resolveFirmwareReconnectDevice({
  previousDevice,
  devices,
  getFeatures,
  onConnectId,
  allowBootloaderRecovery = false,
}: {
  previousDevice: SearchDevice;
  devices: SearchDevice[];
  getFeatures: (connectId: string) => Promise<IOneKeyDeviceFeatures>;
  onConnectId?: (connectId: string) => void;
  allowBootloaderRecovery?: boolean;
}) {
  const device = selectFirmwareReconnectDevice({
    previousDevice,
    devices,
    allowBootloaderRecovery,
  });
  if (!device?.connectId?.trim()) {
    throw new OneKeyLocalError('Firmware device was not uniquely identified');
  }

  onConnectId?.(device.connectId);
  const features = await getFeatures(device.connectId);
  const previousDeviceId = normalizeIdentifier(previousDevice.deviceId);
  const featuresDeviceId = normalizeIdentifier(features.device_id);
  if (
    previousDeviceId &&
    featuresDeviceId &&
    previousDeviceId !== featuresDeviceId
  ) {
    throw new OneKeyLocalError(
      'Firmware device identity changed after reconnect',
    );
  }

  if (features.bootloader_mode) {
    if (!allowBootloaderRecovery) {
      throw new OneKeyLocalError('Firmware device is still in bootloader mode');
    }
    // A bootloader may expose only zero-filled placeholders. Keep the unique
    // model/transport fallback for those, but reject conflicting real identities.
    const previousIdentifiers = new Set(getDeviceIdentifiers(previousDevice));
    const deviceIdentifiers = getDeviceIdentifiers(device);
    const matchesSearchIdentity = hasMatchingDeviceIdentifier(
      previousDevice,
      device,
      previousIdentifiers,
    );
    const matchesFeatureIdentity = Boolean(
      previousDeviceId && previousDeviceId === featuresDeviceId,
    );
    if (
      previousIdentifiers.size &&
      deviceIdentifiers.length &&
      !matchesSearchIdentity &&
      !matchesFeatureIdentity
    ) {
      throw new OneKeyLocalError(
        'Firmware bootloader identity was not confirmed',
      );
    }
  }

  return { device, features };
}
