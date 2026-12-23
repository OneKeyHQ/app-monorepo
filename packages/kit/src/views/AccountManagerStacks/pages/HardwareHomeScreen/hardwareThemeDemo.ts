import { useEffect, useSyncExternalStore } from 'react';

import { useIntl } from 'react-intl';

import { themeIds, themeOptions } from './hardwareThemeDemoPresets';

import type { IThemeDemoId } from './hardwareThemeDemoPresets';

export { themeIds, themeOptions };
export type { IThemeDemoId };

const storageKey = 'onekey.demo.hardware-theme.pro2-theme-demo';
const resourceKey = `${storageKey}.device-resources`;
const listeners = new Set<() => void>();

function readDeviceTheme(): IThemeDemoId {
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    return themeIds.find((id) => id === saved) ?? 'default';
  } catch {
    return 'default';
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) listener();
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
  listeners.forEach((notify) => notify());
  return true;
}
