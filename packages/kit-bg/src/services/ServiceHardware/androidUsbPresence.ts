import platformEnv from '@onekeyhq/shared/src/platformEnv';

export interface IAndroidUsbDeviceCandidate {
  connectId?: string | null;
  serialNo?: string | null;
  deviceId?: string | null;
  commType?: string | null;
}

function extractDeviceKeys(
  device?: IAndroidUsbDeviceCandidate | null,
): string[] {
  if (!device) {
    return [];
  }
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const raw of [device.connectId, device.serialNo]) {
    if (typeof raw === 'string') {
      const normalized = raw.trim().toLowerCase();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        keys.push(normalized);
      }
    }
  }
  return keys;
}

interface ITrackedAndroidUsbDevice {
  keys: Set<string>;
  connectId?: string;
}

function extractPrimaryConnectId(
  device?: IAndroidUsbDeviceCandidate | null,
): string | undefined {
  if (!device) {
    return undefined;
  }
  for (const raw of [device.connectId, device.serialNo]) {
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed) {
        return trimmed;
      }
    }
  }
  return undefined;
}

// Tracks live Android USB device presence from SDK connect/disconnect events
// and latest USB/combined search results, without disposing the SDK on plug/unplug.
export class AndroidUsbPresenceTracker {
  private trackedDevices: Array<ITrackedAndroidUsbDevice> = [];

  private hasAnonymousUsbDevice = false;

  hasUsbDevice(): boolean {
    if (!platformEnv.isNativeAndroid) {
      return false;
    }
    return this.trackedDevices.length > 0 || this.hasAnonymousUsbDevice;
  }

  findUsbConnectId(candidateId?: string | null): string | undefined {
    if (!platformEnv.isNativeAndroid || typeof candidateId !== 'string') {
      return undefined;
    }
    const trimmed = candidateId.trim();
    const normalized = trimmed.toLowerCase();
    if (!normalized) {
      return undefined;
    }
    const matched = this.trackedDevices.find((group) =>
      group.keys.has(normalized),
    );
    if (!matched) {
      return undefined;
    }
    return matched.connectId || trimmed;
  }

  isUsbDeviceId(connectId?: string | null): boolean {
    return Boolean(this.findUsbConnectId(connectId));
  }

  handleDeviceConnect(device?: IAndroidUsbDeviceCandidate | null): void {
    if (!platformEnv.isNativeAndroid || device?.commType !== 'usb') {
      return;
    }
    const keys = extractDeviceKeys(device);
    if (keys.length === 0) {
      this.hasAnonymousUsbDevice = true;
      return;
    }
    this.upsertDeviceKeys(keys, extractPrimaryConnectId(device));
  }

  handleDeviceDisconnect(device?: IAndroidUsbDeviceCandidate | null): void {
    if (!platformEnv.isNativeAndroid || !device) {
      return;
    }
    if (device.commType && device.commType !== 'usb') {
      return;
    }
    const keys = extractDeviceKeys(device);
    if (keys.length === 0) {
      if (device.commType === 'usb') {
        this.clear();
      }
      return;
    }
    const keySet = new Set(keys);
    const prevLength = this.trackedDevices.length;
    this.trackedDevices = this.trackedDevices.filter(
      (group) => ![...group.keys].some((k) => keySet.has(k)),
    );
    if (
      device.commType === 'usb' ||
      this.trackedDevices.length !== prevLength
    ) {
      this.hasAnonymousUsbDevice = false;
    }
  }

  noteSearchDevicesResult(
    devices: Array<IAndroidUsbDeviceCandidate> | undefined,
    options?: { transportType?: string },
  ): void {
    if (!platformEnv.isNativeAndroid) {
      return;
    }
    if (options?.transportType === 'ble') {
      return;
    }
    const usbDevices = (devices ?? []).filter((d) => d?.commType === 'usb');
    this.trackedDevices = [];
    this.hasAnonymousUsbDevice = false;
    for (const device of usbDevices) {
      const keys = extractDeviceKeys(device);
      if (keys.length > 0) {
        this.upsertDeviceKeys(keys, extractPrimaryConnectId(device));
      } else {
        this.hasAnonymousUsbDevice = true;
      }
    }
  }

  clear(): void {
    this.trackedDevices = [];
    this.hasAnonymousUsbDevice = false;
  }

  private upsertDeviceKeys(keys: string[], connectId?: string): void {
    const incoming = new Set(keys);
    const mergedKeys = new Set(keys);
    let mergedConnectId = connectId;
    const remaining: Array<ITrackedAndroidUsbDevice> = [];
    for (const group of this.trackedDevices) {
      if ([...group.keys].some((k) => incoming.has(k))) {
        for (const k of group.keys) {
          mergedKeys.add(k);
        }
        if (!mergedConnectId && group.connectId) {
          mergedConnectId = group.connectId;
        }
      } else {
        remaining.push(group);
      }
    }
    remaining.push({ keys: mergedKeys, connectId: mergedConnectId });
    this.trackedDevices = remaining;
  }
}
