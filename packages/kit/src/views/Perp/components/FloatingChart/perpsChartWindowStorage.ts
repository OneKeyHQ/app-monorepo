// The desktop app's synchronous settings store lives in the main process, and
// preload only hands its bridge to the main window. The floating chart window
// still has things of its own to remember between sessions, e.g. the chart's
// interval, so it backs the same bridge interface with its own localStorage.
// Nothing here reads or writes the app's settings.

interface IPerpsChartWindowStorageRequest {
  method: string;
  id: string;
  key?: string;
  value?: unknown;
}

const STORAGE_PREFIX = 'onekey-perps-chart-window';

function createBridge(storage: Storage) {
  const getPrefix = (id: string) => `${STORAGE_PREFIX}:${id}:`;
  const read = (id: string, key: string): unknown => {
    const raw = storage.getItem(`${getPrefix(id)}${key}`);
    return raw === null ? undefined : (JSON.parse(raw) as unknown);
  };
  const getKeys = (id: string) => {
    const prefix = getPrefix(id);
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
    }
    return keys;
  };
  return ({ method, id, key, value }: IPerpsChartWindowStorageRequest) => {
    try {
      if (method === 'getAllKeys') return getKeys(id);
      if (method === 'clearAll') {
        getKeys(id).forEach((item) =>
          storage.removeItem(`${getPrefix(id)}${item}`),
        );
        return undefined;
      }
      if (!key) return undefined;
      if (method === 'set') {
        storage.setItem(`${getPrefix(id)}${key}`, JSON.stringify(value));
        return undefined;
      }
      if (method === 'remove') {
        storage.removeItem(`${getPrefix(id)}${key}`);
        return undefined;
      }
      const stored = read(id, key);
      const type = {
        getString: 'string',
        getNumber: 'number',
        getBoolean: 'boolean',
      }[method];
      return type && typeof stored === type ? stored : undefined;
    } catch {
      // A full or unavailable storage only costs what the window remembers.
      return undefined;
    }
  };
}

export function installPerpsChartWindowStorage() {
  const host = globalThis as { $mmkvSync?: unknown; localStorage?: Storage };
  if (typeof host.$mmkvSync === 'function' || !host.localStorage) return;
  host.$mmkvSync = createBridge(host.localStorage);
}
