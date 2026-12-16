import platformEnv from '../platformEnv';

// NU5 / Orchard activation, mainnet (zcash_protocol consensus.rs).
export const ZCASH_ORCHARD_ACTIVATION_HEIGHT_MAINNET = 1_687_104;
export const ZCASH_ORCHARD_ACTIVATION_TIMESTAMP_MS = Date.UTC(2022, 4, 31);

// NU6.3 / Ironwood activation, mainnet.
export const ZCASH_IRONWOOD_ACTIVATION_HEIGHT_MAINNET = 3_428_143;
export const ZCASH_IRONWOOD_ACTIVATION_TIMESTAMP_MS = Date.UTC(2026, 6, 28);

// The first release supports Ironwood history. Both custom birthdays and
// full scans must start at or above this product floor.
export const ZCASH_MIN_BIRTHDAY_HEIGHT_MAINNET =
  ZCASH_IRONWOOD_ACTIVATION_HEIGHT_MAINNET;

export const ZCASH_SPAM_REGION_START_MAINNET = 1_710_000;
export const ZCASH_SPAM_REGION_END_MAINNET = 1_960_000;

// The 2022 spam wall: shielded output volume here is 100x+ a recent block,
// so a scan crossing it looks hung without this being named on screen.
export function isZcashSpamRegionHeight(height: number | null | undefined) {
  return (
    typeof height === 'number' &&
    height >= ZCASH_SPAM_REGION_START_MAINNET &&
    height <= ZCASH_SPAM_REGION_END_MAINNET
  );
}

// Zcash's target block interval, used to turn a block lag into elapsed time.
export const ZCASH_TARGET_BLOCK_SECONDS = 75;

// NU7 cuts the target block interval to 25s from this mainnet height.
export const ZCASH_NU7_ACTIVATION_HEIGHT_MAINNET = 3_543_405;
export const ZCASH_POST_NU7_TARGET_BLOCK_SECONDS = 25;
// Projected from height 3,539,042 at 2026-11-02T07:08Z at 75s per block;
// off by hours at most, inside the one-day birthday margin.
export const ZCASH_NU7_ACTIVATION_TIMESTAMP_MS = Date.UTC(2026, 10, 6, 2);

export type IZcashSyncProfileTarget = 'desktop' | 'mobile' | 'extension';

export type IZcashSyncProfile = {
  /** Blocks requested per Rust syncStep batch (Rust halves down to 32 on slow/failing links). */
  blocksPerBatch: number;
  /** Maximum batches executed in one syncWallet pass. */
  batchesPerCall: number;
  /** Wall-clock budget per syncWallet pass before yielding to the scheduler. */
  timeBudgetMs: number;
  /** Backfill rest while the user is actively viewing Zcash or awaiting a send. */
  foregroundBackfillDelayMs: number;
  /** Backfill rest while Zcash syncs in the background. */
  backgroundBackfillDelayMs: number;
};

/**
 * Single source of truth for Zcash sync pacing across platforms.
 * - `desktop` & `mobile`: native Rust runtime (WAL SQLite + dedicated actor thread).
 * - `extension`: browser MV3 WASM + OPFS (single-threaded worker, conservative pacing).
 */
export const ZCASH_SYNC_PROFILES: Record<
  IZcashSyncProfileTarget,
  IZcashSyncProfile
> = {
  desktop: {
    blocksPerBatch: 500,
    batchesPerCall: 8,
    timeBudgetMs: 12_000,
    foregroundBackfillDelayMs: 100,
    backgroundBackfillDelayMs: 1500,
  },
  mobile: {
    blocksPerBatch: 250,
    batchesPerCall: 8,
    timeBudgetMs: 8000,
    foregroundBackfillDelayMs: 150,
    backgroundBackfillDelayMs: 5000,
  },
  extension: {
    blocksPerBatch: 500,
    batchesPerCall: 8,
    timeBudgetMs: 1500,
    foregroundBackfillDelayMs: 500,
    backgroundBackfillDelayMs: 30_000,
  },
};

export function resolveZcashSyncProfileTarget(options?: {
  useNativeBridge?: boolean;
  isDesktop?: boolean;
  isNative?: boolean;
}): IZcashSyncProfileTarget {
  const isDesktop = options?.isDesktop ?? platformEnv.isDesktop;
  const isNative = options?.isNative ?? platformEnv.isNative;
  const useNativeBridge = options?.useNativeBridge ?? (isDesktop || isNative);
  if (!useNativeBridge) {
    return 'extension';
  }
  if (isDesktop) {
    return 'desktop';
  }
  if (isNative) {
    return 'mobile';
  }
  return 'extension';
}

export function getZcashSyncProfile(options?: {
  useNativeBridge?: boolean;
  isDesktop?: boolean;
  isNative?: boolean;
}): IZcashSyncProfile {
  return ZCASH_SYNC_PROFILES[resolveZcashSyncProfileTarget(options)];
}
