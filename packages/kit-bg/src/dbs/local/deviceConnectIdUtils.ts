import deviceUtils from '@onekeyhq/shared/src/utils/deviceUtils';

import type { IDBDevice } from './types';

function normalizeValidSerialNo(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || /^0+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

/**
 * Resolve a safe OneKey `connectId` backfill for an existing DB device whose
 * primary `connectId` column was erroneously persisted as empty.
 *
 * Callers MUST gate this on strict live-vs-persisted `deviceId` equality so
 * stale pre-wipe sibling records intentionally de-aliased by
 * `updateDeviceBleConnectIdAndCleanStaleAliases` (PR #12972) are never
 * repopulated.
 *
 * On desktop/web/extension, never copy `eventConnectId` directly or write a
 * value that collides with `bleConnectId` — `getPersistedDesktopBleConnectId`
 * rejects any BLE binding that aliases `connectId`/`usbConnectId`.
 * On native, never backfill a USB serial into `connectId` when no BLE handle
 * is known.
 */
export function resolveSafeDeviceConnectIdBackfill({
  item,
  serialNo,
  eventConnectId,
  isNative,
}: {
  item: Pick<IDBDevice, 'connectId' | 'usbConnectId' | 'bleConnectId'>;
  serialNo?: string | null;
  eventConnectId?: string | null;
  isNative: boolean;
}): string | undefined {
  if (item.connectId?.trim()) {
    return undefined;
  }
  const validSerialNo = normalizeValidSerialNo(serialNo);
  if (isNative) {
    const existingBle = item.bleConnectId?.trim();
    if (existingBle) {
      return existingBle;
    }
    const normalizedEvent = eventConnectId?.trim();
    if (
      normalizedEvent &&
      (!validSerialNo ||
        normalizedEvent.toLowerCase() !== validSerialNo.toLowerCase())
    ) {
      return normalizedEvent;
    }
    return undefined;
  }
  const usbCandidate = item.usbConnectId?.trim() || validSerialNo;
  if (!usbCandidate) {
    return undefined;
  }
  const normalizedBle = item.bleConnectId?.trim().toLowerCase();
  if (normalizedBle && usbCandidate.toLowerCase() === normalizedBle) {
    return undefined;
  }
  return usbCandidate;
}

/**
 * Read-only fallback for resolving a OneKey `IDBDevice`'s `connectId` when
 * the persisted `connectId` column is empty (e.g. corrupted hidden wallet
 * records created before transportType/fallback fixes).
 *
 * Does not mutate or persist DB records, preserving PR #12972's stale-alias
 * isolation in `getDeviceByQuery`.
 */
export function resolveOneKeyDeviceConnectIdFallback({
  device,
  isNative,
}: {
  device: Pick<
    IDBDevice,
    | 'connectId'
    | 'usbConnectId'
    | 'bleConnectId'
    | 'uuid'
    | 'deviceStateInfo'
    | 'featuresInfo'
  >;
  isNative: boolean;
}): string {
  if (device.connectId?.trim()) {
    return device.connectId;
  }
  if (isNative) {
    return device.bleConnectId?.trim() || device.usbConnectId?.trim() || '';
  }
  const serialCandidate =
    device.usbConnectId?.trim() ||
    normalizeValidSerialNo(device.deviceStateInfo?.identity.serialNo) ||
    normalizeValidSerialNo(
      deviceUtils.getDeviceSerialNoFromFeatures(device.featuresInfo),
    ) ||
    normalizeValidSerialNo(device.uuid);
  return serialCandidate || device.bleConnectId?.trim() || '';
}
