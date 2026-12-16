import platformEnv from '../platformEnv';

/** Monero targets one block every two minutes. */
export const XMR_TARGET_BLOCK_SECONDS = 120;

// Block 1, not genesis: genesis holds no wallet funds and the batched fetch cannot start at height 0.
export const XMR_EARLIEST_SCAN_HEIGHT = 1;
export const XMR_EARLIEST_SCAN_TIMESTAMP_MS = Date.UTC(2014, 3, 18);

/**
 * A real mainnet block, so the clock can bound a birthday a node's tip would push later.
 * Refresh it about yearly: counting forward at 120s runs ~400 blocks a year late.
 */
export const XMR_HEIGHT_CHECKPOINT = {
  height: 3_700_000,
  timestampMs: 1_781_905_872_000,
};

/** Consensus lock: the network rejects a younger output as a ring member. */
export const XMR_OUTPUT_LOCK_BLOCKS = 10;

export const XMR_DECIMALS = 12;
/** CoinGecko identity used by Market pages and chart history. */
export const XMR_COINGECKO_ID = 'monero';

/** How far behind the tip we start warning the user. */
export const XMR_TIP_LAG_WARNING_BLOCKS = 30;

/**
 * Sending is refused with this many blocks or more left to scan: an
 * unscanned block may already spend the outputs a send would pick.
 */
export const XMR_SEND_MAX_BLOCKS_LEFT = 100;

export const XMR_NOT_SYNCED_ERROR_CODE = 'XMR_NOT_SYNCED';

/**
 * Ring size, including the real spend; current consensus value, pinned in
 * the runtime too (`spend::RING_LEN`) since asking the node would let a
 * lying node weaken the ring.
 */
export const XMR_RING_SIZE = 16;

/**
 * Built-in node. Must be HTTPS and send CORS headers: carriers without a host
 * relay fetch it from a browser context.
 */
export const XMR_BUILT_IN_NODE_URLS: string[] = [
  'https://xmr-node.cakewallet.com:18081',
];

/** Fee tier used when the user has not chosen one; `normal` is monerod's own default. */
export const XMR_DEFAULT_FEE_PRIORITY = 'normal';

/**
 * How many history rows to read from the runtime in one go. `ServiceHistory`
 * treats this as the complete set and deletes rows it no longer reports, so
 * a partial page would silently drop older transactions.
 */
export const XMR_HISTORY_PAGE_SIZE = 500;

export type IXmrSyncProfileTarget = 'desktop' | 'mobile' | 'extension';

export type IXmrSyncProfile = {
  stepBlocks: number;
  expectedStepMs: number;
  budgetMs: number;
  foregroundBackfillDelayMs: number;
  backgroundBackfillDelayMs: number;
};

/**
 * Single source of truth for Monero sync pacing across platforms.
 * - `desktop` & `mobile`: native Rust runtime (WAL SQLite + dedicated actor thread).
 * - `extension`: browser MV3 WASM + OPFS.
 */
export const XMR_SYNC_PROFILES: Record<IXmrSyncProfileTarget, IXmrSyncProfile> =
  {
    desktop: {
      stepBlocks: 1000,
      expectedStepMs: 10_000,
      budgetMs: 30_000,
      foregroundBackfillDelayMs: 150,
      backgroundBackfillDelayMs: 1500,
    },
    mobile: {
      stepBlocks: 500,
      expectedStepMs: 10_000,
      budgetMs: 20_000,
      foregroundBackfillDelayMs: 250,
      backgroundBackfillDelayMs: 5000,
    },
    extension: {
      stepBlocks: 1000,
      expectedStepMs: 10_000,
      budgetMs: 30_000,
      foregroundBackfillDelayMs: 250,
      backgroundBackfillDelayMs: 5000,
    },
  };

export function resolveXmrSyncProfileTarget(options?: {
  useNativeBridge?: boolean;
  isDesktop?: boolean;
  isNative?: boolean;
}): IXmrSyncProfileTarget {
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

export function getXmrSyncProfile(options?: {
  useNativeBridge?: boolean;
  isDesktop?: boolean;
  isNative?: boolean;
}): IXmrSyncProfile {
  return XMR_SYNC_PROFILES[resolveXmrSyncProfileTarget(options)];
}

/**
 * The runtime sizes each `get_blocks.bin` step (10-1000 blocks). The turn budget caps new steps so
 * Monero does not starve Zcash; the watchdog only catches a stuck turn.
 */
export const XMR_SYNC_STEP_BLOCKS = XMR_SYNC_PROFILES.extension.stepBlocks;
export const XMR_SYNC_EXPECTED_STEP_MS =
  XMR_SYNC_PROFILES.extension.expectedStepMs;
export const XMR_SYNC_TURN_BUDGET_MS = XMR_SYNC_PROFILES.extension.budgetMs;
export const XMR_SYNC_WATCHDOG_MS = 10 * 60 * 1000;
