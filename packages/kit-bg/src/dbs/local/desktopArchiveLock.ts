import { Mutex } from 'async-mutex';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

const localLock = new Mutex();

// Archive rows and their counters live in separate IndexedDB databases.
// Serialize the entire append with restore's snapshot and primary commit.
export async function runWithDesktopArchiveLock<T>(
  task: () => Promise<T>,
): Promise<T> {
  if (!platformEnv.isDesktop) return task();
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request('OneKey.desktop.archive-write', task);
  return localLock.runExclusive(task);
}
