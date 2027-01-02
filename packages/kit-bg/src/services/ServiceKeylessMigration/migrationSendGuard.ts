import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';

// Only the opaque id reaches ServiceSend. Callbacks and cancellation state
// stay in this background runtime, even on a split extension or RN bridge.
type IMigrationGuard = {
  isStopped: () => boolean;
  beforeBroadcast: () => Promise<void>;
  onUncertain?: () => void;
  expiresAt?: number;
};
const live = new Map<string, IMigrationGuard>();

export class MigrationInterrupted extends OneKeyLocalError {
  constructor() {
    super('Migration authorization is no longer active');
  }
}

export function checkMigrationSend(id?: string) {
  if (id === undefined) return;
  const guard = live.get(id);
  if (
    !guard ||
    guard.isStopped() ||
    (guard.expiresAt !== undefined && Date.now() >= guard.expiresAt)
  ) {
    throw new MigrationInterrupted();
  }
}

export function markMigrationUncertain(id?: string) {
  if (id) live.get(id)?.onUncertain?.();
}

export async function willBroadcastMigration(id: string) {
  checkMigrationSend(id);
  await live.get(id)?.beforeBroadcast();
  checkMigrationSend(id);
}

export async function withMigrationGuard<T>(
  guard: IMigrationGuard,
  run: (id: string) => Promise<T>,
) {
  const id = generateUUID();
  live.set(id, guard);
  try {
    checkMigrationSend(id);
    return await run(id);
  } finally {
    live.delete(id);
  }
}
