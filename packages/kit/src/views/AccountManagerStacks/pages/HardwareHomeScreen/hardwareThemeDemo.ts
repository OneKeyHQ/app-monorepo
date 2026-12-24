// cspell:words Readback readback
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IDBDevice } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IAppEventBusPayload } from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  getDeviceActiveThemeGuid,
  hasThemeGuidCapability,
} from '@onekeyhq/shared/src/hardware/themeSdkTypes';

import {
  presetForGuid,
  resolveThemeDemoId,
  themeIds,
  themeOptions,
} from './hardwareThemeDemoPresets';

import type { IThemeDemoId } from './hardwareThemeDemoPresets';

export { themeIds, themeOptions };
export type { IThemeDemoId };

const storageKey = 'onekey.demo.hardware-theme.pro2-theme-demo';
const resourceKey = `${storageKey}.device-resources`;
const deviceThemeStoragePrefix = 'onekey.hardware-theme.device.';
const listeners = new Set<() => void>();
const attemptedDeviceQueries = new Set<string>();
const inFlightDeviceQueries = new Map<string, Promise<unknown>>();

type IPersistedDeviceThemeRecord = {
  id: IThemeDemoId;
  activeThemeGuid: string | null;
  custom?: boolean;
  liveSession?: boolean;
  pending?: {
    id: IThemeDemoId;
    expectedActive: boolean;
  };
};

const memoryDeviceThemeRecords = new Map<string, IPersistedDeviceThemeRecord>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function getDeviceThemeKey(
  device?: Pick<IDBDevice, 'id' | 'uuid' | 'deviceId'>,
) {
  return device?.uuid || device?.deviceId || device?.id || '';
}

function readDeviceTheme(): IThemeDemoId {
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    return themeIds.find((id) => id === saved) ?? 'default';
  } catch {
    return 'default';
  }
}

function readDeviceThemeRecord(
  deviceKey: string,
): IPersistedDeviceThemeRecord | undefined {
  if (!deviceKey) {
    return undefined;
  }
  const inMemory = memoryDeviceThemeRecords.get(deviceKey);
  if (inMemory) {
    return inMemory;
  }
  try {
    const raw = globalThis.localStorage?.getItem(
      `${deviceThemeStoragePrefix}${deviceKey}`,
    );
    if (!raw) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return undefined;
    }
    const candidate = parsed as Partial<IPersistedDeviceThemeRecord>;
    const resolvedId = resolveThemeDemoId(candidate.id) ?? 'default';
    const record: IPersistedDeviceThemeRecord = {
      id: resolvedId,
      activeThemeGuid:
        typeof candidate.activeThemeGuid === 'string'
          ? candidate.activeThemeGuid
          : null,
      ...(candidate.custom ? { custom: true } : {}),
      ...(candidate.pending &&
      resolveThemeDemoId(candidate.pending.id) !== undefined
        ? {
            pending: {
              id: resolveThemeDemoId(candidate.pending.id)!,
              expectedActive: Boolean(candidate.pending.expectedActive),
            },
          }
        : {}),
    };
    memoryDeviceThemeRecords.set(deviceKey, record);
    return record;
  } catch {
    return undefined;
  }
}

function writeDeviceThemeRecord(
  deviceKey: string,
  record: IPersistedDeviceThemeRecord,
  liveSession = false,
) {
  if (!deviceKey) {
    return;
  }
  const cleanRecord: IPersistedDeviceThemeRecord = {
    id: record.id,
    activeThemeGuid: record.activeThemeGuid,
    ...(record.custom ? { custom: true } : {}),
    ...(record.pending ? { pending: record.pending } : {}),
  };
  memoryDeviceThemeRecords.set(deviceKey, {
    ...cleanRecord,
    ...(liveSession ? { liveSession: true } : {}),
  });
  try {
    globalThis.localStorage?.setItem(
      `${deviceThemeStoragePrefix}${deviceKey}`,
      JSON.stringify(cleanRecord),
    );
  } catch {
    // Native/non-DOM runtimes use memoryDeviceThemeRecords + deviceStateInfo.
  }
  notifyListeners();
}

export function stagePendingDeviceTheme(
  device: Pick<IDBDevice, 'id' | 'uuid' | 'deviceId'>,
  themeId: IThemeDemoId,
) {
  const deviceKey = getDeviceThemeKey(device);
  if (!deviceKey) {
    return;
  }
  const current = readDeviceThemeRecord(deviceKey);
  writeDeviceThemeRecord(deviceKey, {
    id: current?.id ?? 'default',
    activeThemeGuid: current?.activeThemeGuid ?? null,
    pending: {
      id: themeId,
      expectedActive: themeId !== 'default',
    },
  });
}

export function clearPendingDeviceTheme(
  device: Pick<IDBDevice, 'id' | 'uuid' | 'deviceId'>,
) {
  const deviceKey = getDeviceThemeKey(device);
  if (!deviceKey) {
    return;
  }
  const current = readDeviceThemeRecord(deviceKey);
  if (!current?.pending) {
    return;
  }
  writeDeviceThemeRecord(deviceKey, {
    id: current.id,
    activeThemeGuid: current.activeThemeGuid,
  });
}

export function confirmDeviceThemeReadback({
  device,
  activeThemeGuid,
}: {
  device: Pick<IDBDevice, 'id' | 'uuid' | 'deviceId'>;
  activeThemeGuid: string | null;
}): { verified: boolean; activeId: IThemeDemoId } {
  const deviceKey = getDeviceThemeKey(device);
  const existing = deviceKey ? readDeviceThemeRecord(deviceKey) : undefined;
  const resolvedThemeId = presetForGuid(activeThemeGuid);
  if (existing?.pending) {
    const { id: expectedId, expectedActive } = existing.pending;
    if (
      expectedActive ? resolvedThemeId !== expectedId : Boolean(activeThemeGuid)
    ) {
      return { verified: false, activeId: existing.id };
    }
  }
  const activeId = resolvedThemeId ?? 'default';
  if (deviceKey) {
    writeDeviceThemeRecord(
      deviceKey,
      {
        id: activeId,
        activeThemeGuid: activeThemeGuid || null,
        ...(activeThemeGuid && !resolvedThemeId ? { custom: true } : {}),
      },
      true,
    );
  }
  return { verified: true, activeId };
}

function getDeviceThemeSnapshotKey(device?: IDBDevice) {
  const deviceKey = getDeviceThemeKey(device);
  const stored = deviceKey ? readDeviceThemeRecord(deviceKey) : undefined;
  const activeGuid =
    stored?.liveSession || stored?.pending || !hasThemeGuidCapability(device)
      ? stored?.activeThemeGuid
      : getDeviceActiveThemeGuid(device);
  const id = presetForGuid(activeGuid);
  return `${id ?? 'default'}|${activeGuid ?? ''}|${stored?.pending?.id ?? ''}|${
    activeGuid && !id ? '1' : '0'
  }`;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === storageKey ||
      event.key === null ||
      event.key?.startsWith(deviceThemeStoragePrefix)
    ) {
      listener();
    }
  };
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

export function useCurrentDemoTheme() {
  const { locale } = useIntl();
  const id = useSyncExternalStore(
    subscribe,
    readDeviceTheme,
    () => 'default' as const,
  );
  useEffect(() => {
    // If the App was refreshed during a reboot, read the device on reconnect.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const pending = readDemoResource();
      if (pending && pending.id !== readDeviceTheme()) {
        timer = setTimeout(
          () => {
            try {
              readBackDemoTheme(pending.id);
            } catch {
              // Keep the last confirmed setting until the device can be read.
            }
          },
          Math.max(0, pending.bootsAt - Date.now()) + 1400,
        );
      }
    } catch {
      // The device can be unavailable while the App is starting.
    }
    return () => clearTimeout(timer);
  }, []);
  const label = themeOptions[id][locale.startsWith('zh') ? 'zh' : 'en'];
  return { id, label };
}

export function useCurrentDeviceTheme(device?: IDBDevice) {
  const { locale } = useIntl();
  const snapshotKey = useSyncExternalStore(
    subscribe,
    () => getDeviceThemeSnapshotKey(device),
    () => 'default|||0',
  );
  const deviceKey = getDeviceThemeKey(device);
  const observedDbGuidRef = useRef<{
    deviceKey: string;
    initialized: boolean;
    guid: string | null;
  }>({ deviceKey: '', initialized: false, guid: null });

  useEffect(() => {
    if (!device?.id || !deviceKey || !hasThemeGuidCapability(device)) {
      return;
    }
    const normalizedDbGuid = getDeviceActiveThemeGuid(device) || null;
    const prev = observedDbGuidRef.current;
    if (!prev.initialized || prev.deviceKey !== deviceKey) {
      observedDbGuidRef.current = {
        deviceKey,
        initialized: true,
        guid: normalizedDbGuid,
      };
      return;
    }
    if (prev.guid !== normalizedDbGuid) {
      observedDbGuidRef.current.guid = normalizedDbGuid;
      confirmDeviceThemeReadback({
        device,
        activeThemeGuid: normalizedDbGuid,
      });
    }
  }, [device, deviceKey]);

  useEffect(() => {
    if (!device?.id) {
      return undefined;
    }
    const handleDeviceStateUpdate = (
      event: IAppEventBusPayload[EAppEventBusNames.HardwareDeviceStateUpdate],
    ) => {
      const matches =
        (device.uuid && event.state?.identity?.serialNo === device.uuid) ||
        (device.deviceId &&
          event.state?.identity?.deviceId === device.deviceId) ||
        (device.connectId && event.connectId === device.connectId);
      if (
        !matches ||
        !hasThemeGuidCapability({ deviceStateInfo: event.state })
      ) {
        return;
      }
      const nextGuid = getDeviceActiveThemeGuid({
        deviceStateInfo: event.state,
      });
      confirmDeviceThemeReadback({ device, activeThemeGuid: nextGuid });
    };
    appEventBus.on(
      EAppEventBusNames.HardwareDeviceStateUpdate,
      handleDeviceStateUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.HardwareDeviceStateUpdate,
        handleDeviceStateUpdate,
      );
    };
  }, [device]);

  const deviceActiveGuid = getDeviceActiveThemeGuid(device) || null;

  useEffect(() => {
    if (!device?.id || !deviceKey) {
      return undefined;
    }
    const record = readDeviceThemeRecord(deviceKey);
    const hasPending = Boolean(record?.pending);
    const attemptKey = `${deviceKey}|${deviceActiveGuid ?? ''}`;
    const needsLiveRead =
      Boolean(deviceActiveGuid) &&
      (!record?.liveSession || record.activeThemeGuid !== deviceActiveGuid);
    if (
      !hasPending &&
      (!needsLiveRead || attemptedDeviceQueries.has(attemptKey))
    ) {
      return undefined;
    }
    if (!hasPending) {
      attemptedDeviceQueries.add(attemptKey);
    }

    let cancelled = false;
    let request = inFlightDeviceQueries.get(device.id) as
      | Promise<
          | {
              verified?: boolean;
              activeThemeGuid: string | null;
            }
          | undefined
        >
      | undefined;
    if (!request) {
      request = Promise.resolve(
        backgroundApiProxy.serviceHardware.readBackDeviceTheme({
          dbDeviceId: device.id,
        }),
      ).finally(() => {
        inFlightDeviceQueries.delete(device.id);
      });
      inFlightDeviceQueries.set(device.id, request);
    }
    void request
      .then((res) => {
        if (!cancelled && res && res.verified !== false) {
          confirmDeviceThemeReadback({
            device,
            activeThemeGuid: res.activeThemeGuid,
          });
        }
      })
      .catch(() => {
        // Keep the last confirmed setting until the device can be read back.
      });
    return () => {
      cancelled = true;
    };
  }, [device, deviceActiveGuid, deviceKey]);

  return useMemo(() => {
    const [rawId, rawGuid, , customFlag] = snapshotKey.split('|');
    const resolvedId = resolveThemeDemoId(rawId) ?? 'default';
    const zh = locale.startsWith('zh');
    const isUnknownCustom = customFlag === '1';
    let label: string = themeOptions[resolvedId][zh ? 'zh' : 'en'];
    if (isUnknownCustom) {
      label = zh ? '自定义' : 'Custom';
    }
    return {
      id: resolvedId,
      label,
      activeThemeGuid: rawGuid || null,
    };
  }, [locale, snapshotKey]);
}

function readDemoResource(): { id: IThemeDemoId; bootsAt: number } | undefined {
  const raw = globalThis.localStorage.getItem(resourceKey);
  if (!raw) return undefined;
  const value: unknown = JSON.parse(raw);
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    !('bootsAt' in value)
  )
    return undefined;
  const id = themeIds.find((key) => key === value.id);
  const { bootsAt } = value;
  if (!id || typeof bootsAt !== 'number' || !Number.isFinite(bootsAt))
    return undefined;
  return { id, bootsAt };
}

export function stageDemoResources(id: IThemeDemoId, bootsAt: number) {
  globalThis.localStorage.setItem(resourceKey, JSON.stringify({ id, bootsAt }));
}

export function readBackDemoTheme(expected: IThemeDemoId) {
  const resource = readDemoResource();
  if (!resource || resource.id !== expected || Date.now() < resource.bootsAt)
    return false;
  const storage = globalThis.localStorage;
  storage.setItem(storageKey, resource.id);
  notifyListeners();
  return true;
}
