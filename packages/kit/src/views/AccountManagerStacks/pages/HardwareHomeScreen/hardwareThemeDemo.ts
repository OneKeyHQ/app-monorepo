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
  getDeviceActiveThemePath,
  hasThemePathCapability,
} from '@onekeyhq/shared/src/hardware/themeSdkTypes';

import {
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
  activeThemePath: string | null;
  custom?: boolean;
  liveSession?: boolean;
  manifestResolved?: boolean;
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
      activeThemePath:
        typeof candidate.activeThemePath === 'string'
          ? candidate.activeThemePath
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
  options:
    | boolean
    | { liveSession?: boolean; manifestResolved?: boolean } = false,
) {
  if (!deviceKey) {
    return;
  }
  const liveSession =
    typeof options === 'boolean' ? options : Boolean(options.liveSession);
  const manifestResolved =
    typeof options === 'boolean' ? false : Boolean(options.manifestResolved);
  const cleanRecord: IPersistedDeviceThemeRecord = {
    id: record.id,
    activeThemePath: record.activeThemePath,
    ...(record.custom ? { custom: true } : {}),
    ...(record.pending ? { pending: record.pending } : {}),
  };
  memoryDeviceThemeRecords.set(deviceKey, {
    ...cleanRecord,
    ...(liveSession ? { liveSession: true } : {}),
    ...(manifestResolved ? { manifestResolved: true } : {}),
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
    activeThemePath: current?.activeThemePath ?? null,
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
    activeThemePath: current.activeThemePath,
  });
}

export function confirmDeviceThemeReadback({
  device,
  activeThemePath,
  themeId,
}: {
  device: Pick<IDBDevice, 'id' | 'uuid' | 'deviceId'>;
  activeThemePath: string | null;
  themeId?: string | null;
}): { verified: boolean; activeId: IThemeDemoId } {
  const deviceKey = getDeviceThemeKey(device);
  const existing = deviceKey ? readDeviceThemeRecord(deviceKey) : undefined;
  const normalizedPath =
    activeThemePath && activeThemePath.length > 0 ? activeThemePath : null;
  const resolvedThemeId = resolveThemeDemoId(themeId);

  if (existing?.pending) {
    const { id: expectedId, expectedActive } = existing.pending;
    if (expectedActive && !normalizedPath) {
      return { verified: false, activeId: existing.id };
    }
    if (!expectedActive && normalizedPath) {
      return { verified: false, activeId: existing.id };
    }
    if (
      expectedActive &&
      themeId !== undefined &&
      resolvedThemeId !== expectedId
    ) {
      return { verified: false, activeId: existing.id };
    }
    writeDeviceThemeRecord(
      deviceKey,
      {
        id: expectedActive ? expectedId : 'default',
        activeThemePath: normalizedPath,
      },
      {
        liveSession: true,
        manifestResolved: !expectedActive || themeId !== undefined,
      },
    );
    return {
      verified: true,
      activeId: expectedActive ? expectedId : 'default',
    };
  }

  if (!normalizedPath) {
    if (deviceKey) {
      writeDeviceThemeRecord(
        deviceKey,
        {
          id: 'default',
          activeThemePath: null,
        },
        { liveSession: true, manifestResolved: true },
      );
    }
    return { verified: true, activeId: 'default' };
  }

  const matchesKnownCustom =
    themeId === undefined &&
    Boolean(
      existing &&
      !existing.custom &&
      existing.activeThemePath === normalizedPath,
    );
  let nextId: IThemeDemoId = 'default';
  let isCustom = false;
  if (resolvedThemeId) {
    nextId = resolvedThemeId;
  } else if (themeId !== undefined) {
    isCustom = true;
  } else if (matchesKnownCustom && existing) {
    nextId = resolveThemeDemoId(existing.id) ?? 'default';
  } else {
    isCustom = true;
  }
  if (deviceKey) {
    writeDeviceThemeRecord(
      deviceKey,
      {
        id: nextId,
        activeThemePath: normalizedPath,
        ...(isCustom ? { custom: true } : {}),
      },
      { liveSession: true, manifestResolved: themeId !== undefined },
    );
  }
  return { verified: true, activeId: nextId };
}

function getDeviceThemeSnapshotKey(device?: IDBDevice) {
  const deviceKey = getDeviceThemeKey(device);
  const stored = deviceKey ? readDeviceThemeRecord(deviceKey) : undefined;
  const deviceHasPath = hasThemePathCapability(device);
  const deviceActivePath = getDeviceActiveThemePath(device);
  let activePath: string | null;
  if (stored?.liveSession || !deviceHasPath) {
    activePath = stored?.activeThemePath ?? deviceActivePath;
  } else if (stored?.pending) {
    activePath = stored.activeThemePath;
  } else {
    activePath = deviceActivePath;
  }
  const id = !activePath
    ? 'default'
    : (stored?.id ?? ('orange' as IThemeDemoId));
  return `${id}|${activePath ?? ''}|${stored?.pending?.id ?? ''}|${
    stored?.custom ? '1' : '0'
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
  const observedDbPathRef = useRef<{
    deviceKey: string;
    initialized: boolean;
    path: string | null;
  }>({ deviceKey: '', initialized: false, path: null });

  useEffect(() => {
    if (!device?.id || !deviceKey || !hasThemePathCapability(device)) {
      return;
    }
    const normalizedDbPath = getDeviceActiveThemePath(device) || null;
    const prev = observedDbPathRef.current;
    if (!prev.initialized || prev.deviceKey !== deviceKey) {
      observedDbPathRef.current = {
        deviceKey,
        initialized: true,
        path: normalizedDbPath,
      };
      return;
    }
    if (prev.path !== normalizedDbPath) {
      observedDbPathRef.current.path = normalizedDbPath;
      confirmDeviceThemeReadback({
        device,
        activeThemePath: normalizedDbPath,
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
      if (!matches) {
        return;
      }
      const nextPath = getDeviceActiveThemePath({
        deviceStateInfo: event.state,
      });
      confirmDeviceThemeReadback({ device, activeThemePath: nextPath });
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

  const deviceActivePath = getDeviceActiveThemePath(device) || null;
  const deviceUnlocked = Boolean(
    (
      device?.deviceStateInfo as
        | { status?: { unlocked?: boolean | null } }
        | undefined
    )?.status?.unlocked,
  );

  useEffect(() => {
    if (!device?.id || !deviceKey) {
      return undefined;
    }
    const record = readDeviceThemeRecord(deviceKey);
    const hasPending = Boolean(record?.pending);
    const attemptKey = `${deviceKey}|${deviceActivePath ?? ''}|${
      deviceUnlocked ? '1' : '0'
    }`;
    const needsManifestRead =
      Boolean(deviceActivePath) &&
      (!record?.liveSession ||
        record.activeThemePath !== deviceActivePath ||
        (!record.manifestResolved && deviceUnlocked));
    if (
      !hasPending &&
      (!needsManifestRead || attemptedDeviceQueries.has(attemptKey))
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
              activeThemePath: string | null;
              themeId?: string | null;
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
            activeThemePath: res.activeThemePath,
            themeId: res.themeId,
          });
        }
      })
      .catch(() => {
        // Keep the last confirmed setting until the device can be read back.
      });
    return () => {
      cancelled = true;
    };
  }, [device, deviceActivePath, deviceKey, deviceUnlocked]);

  return useMemo(() => {
    const [rawId, rawPath, , customFlag] = snapshotKey.split('|');
    const resolvedId = resolveThemeDemoId(rawId) ?? 'default';
    const zh = locale.startsWith('zh');
    const stored = deviceKey ? readDeviceThemeRecord(deviceKey) : undefined;
    const isUnknownCustom =
      Boolean(rawPath) &&
      (customFlag === '1' ||
        !stored ||
        stored.custom ||
        stored.activeThemePath !== rawPath);
    let label: string = themeOptions[resolvedId][zh ? 'zh' : 'en'];
    if (isUnknownCustom) {
      label = zh ? '自定义' : 'Custom';
    }
    return {
      id: resolvedId,
      label,
      activeThemePath: rawPath || null,
    };
  }, [deviceKey, locale, snapshotKey]);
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
