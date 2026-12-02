import appStorage from '@onekeyhq/shared/src/storage/appStorage';

// The chart's main runtime owns these writes. Never read this queue from bg
// or a worklet; those runtimes do not share the same JavaScript heap.
const pendingWrites = new Map<string, Promise<void>>();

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

export async function readChartLocalStorage(key: string) {
  await pendingWrites.get(key);
  return appStorage.getItem(key);
}

export function writeChartLocalStorage(key: string, serialized: string) {
  return enqueueChartLocalStorageTask(key, () =>
    appStorage.setItem(key, serialized),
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
    await appStorage.setItem(key, next);
    return next;
  });
}
