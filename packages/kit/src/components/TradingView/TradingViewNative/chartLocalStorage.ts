import appStorage from '@onekeyhq/shared/src/storage/appStorage';

// The chart's main runtime owns these writes. Never read this queue from bg
// or a worklet; those runtimes do not share the same JavaScript heap.
const pendingWrites = new Map<string, Promise<void>>();

export interface IChartLocalStorageWriteObserver {
  /**
   * Runs in the key's queue before the stored value changes, so `previous`
   * reads exactly the value the write replaces. The value changes once this
   * is done, or already as it calls `write`, e.g. under a lock it holds. A
   * failure here does not stop the write.
   */
  beforeWrite?: (
    key: string,
    previous: () => Promise<string | null>,
    write: () => Promise<void>,
  ) => Promise<void> | void;
  /** Runs once the new value is stored. */
  afterWrite?: (key: string) => void;
}

const writeObservers = new Set<IChartLocalStorageWriteObserver>();

/** Watches every chart write, e.g. to keep what an unsaved layout replaced. */
export function observeChartLocalStorageWrites(
  observer: IChartLocalStorageWriteObserver,
) {
  writeObservers.add(observer);
  return () => {
    writeObservers.delete(observer);
  };
}

interface IChartLocalStorageWriteOptions {
  /**
   * Writes without telling the observers, e.g. to put back what an unsaved
   * layout replaced, which is no edit of its own.
   */
  silent?: boolean;
}

// Runs `task` after the writes queued for `key`; later reads and writes wait
// for it.
function enqueueChartLocalStorageTask<T>(key: string, task: () => Promise<T>) {
  const result = (pendingWrites.get(key) ?? Promise.resolve()).then(task);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  pendingWrites.set(key, settled);
  void settled.then(() => {
    if (pendingWrites.get(key) === settled) pendingWrites.delete(key);
  });
  return result;
}

// Changes the stored value with the observers told around it; runs inside the
// key's queue.
async function observeWrite(
  key: string,
  operation: () => Promise<void>,
  { silent = false }: IChartLocalStorageWriteOptions = {},
) {
  const observers = silent ? [] : [...writeObservers];
  let written: Promise<void> | undefined;
  const write = () => {
    written ??= operation();
    return written;
  };
  for (const observer of observers) {
    try {
      await observer.beforeWrite?.(key, () => appStorage.getItem(key), write);
    } catch {
      // An observer never costs the chart its write.
    }
  }
  await write();
  for (const observer of observers) {
    try {
      observer.afterWrite?.(key);
    } catch {
      // Same as above.
    }
  }
}

export async function readChartLocalStorage(key: string) {
  await pendingWrites.get(key);
  return appStorage.getItem(key);
}

export function writeChartLocalStorage(
  key: string,
  serialized: string,
  options?: IChartLocalStorageWriteOptions,
) {
  return enqueueChartLocalStorageTask(key, () =>
    observeWrite(key, () => appStorage.setItem(key, serialized), options),
  );
}

/**
 * Saves what `update` makes of the value saved under `key`, read once the
 * writes before it are done; null saves nothing. Changes saved meanwhile by a
 * chart with an older copy, e.g. in another tab, then stay. Resolves with the
 * value saved afterwards.
 */
export function updateChartLocalStorage(
  key: string,
  update: (saved: string | null) => string | null,
) {
  return enqueueChartLocalStorageTask(key, async () => {
    const saved = await appStorage.getItem(key);
    const next = update(saved);
    if (next === null || next === saved) {
      return saved;
    }
    await observeWrite(key, () => appStorage.setItem(key, next));
    return next;
  });
}

export function removeChartLocalStorage(
  key: string,
  options?: IChartLocalStorageWriteOptions,
) {
  return enqueueChartLocalStorageTask(key, () =>
    observeWrite(key, () => appStorage.removeItem(key), options),
  );
}

/**
 * Runs `step` as one step of the key's queue: a write of the key comes before
 * it or after it, never in between. `store` puts a value under the key,
 * nothing for null, without telling the observers.
 */
export function runChartLocalStorageStep<T>(
  key: string,
  step: (store: (serialized: string | null) => Promise<void>) => Promise<T>,
) {
  return enqueueChartLocalStorageTask(key, () =>
    step((serialized) =>
      serialized === null
        ? appStorage.removeItem(key)
        : appStorage.setItem(key, serialized),
    ),
  );
}

/** Every stored key that starts with `prefix`, e.g. a layout's drawings. */
export async function listChartLocalStorageKeys(prefix: string) {
  const keys = await appStorage.getAllKeys();
  return keys.filter((key) => key.startsWith(prefix));
}
