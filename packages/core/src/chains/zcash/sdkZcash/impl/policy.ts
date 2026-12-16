import { getZcashSyncProfile } from '@onekeyhq/shared/src/config/zcash';
import type { IZcashSyncProfile } from '@onekeyhq/shared/src/config/zcash';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ZCASH_CURRENT_SHIELDED_POOL } from '../constants';

// PRODUCT = a real policy choice; FIXED = breaks consensus or privacy if changed.

// Whether private sends use transparent inputs is account state, passed
// explicitly to quotePczt/createPczt, not a constant here.

// PRODUCT. Pads a one-action bundle to two actions; unpadded, a one-action
// bundle marks the sender.
export const PAD_ORCHARD_BUNDLE = true;

// FIXED. ZIP-315 confirmation depths (matches upstream
// ConfirmationsPolicy::default); non-standard depths make spends identifiable by wallet.
export const TRUSTED_CONFIRMATIONS = 3;
export const UNTRUSTED_CONFIRMATIONS = 10;

// PRODUCT. Whether own zero-conf outputs may spend immediately; must stay
// in lockstep with spend selection (send.ts) or the UI shows funds that sends then reject.
export const ALLOW_ZERO_CONF_SHIELDING = false;

// FIXED. Orchard is withdraw-only since NU6.3 (consensus rejects change into
// it); Sapling is view-only (no proving params) here, so Ironwood is the only option.
export const FALLBACK_CHANGE_POOL = ZCASH_CURRENT_SHIELDED_POOL;

// FIXED. Subtree roots only change when a shard fills (every few days on
// mainnet); this TTL just covers a long-running desktop session.
export const SUBTREE_ROOTS_TTL_MS = 6 * 60 * 60 * 1000;

// PRODUCT. Platform-specific sync pacing lives in `@onekeyhq/shared/src/config/zcash`
// (`ZCASH_SYNC_PROFILES`); legacy non-native mobile/web-embed WASM keeps the 50-block memory cap.
export function getZcashRuntimeSyncProfile(
  useNativeBridge: boolean,
): IZcashSyncProfile {
  const profile = getZcashSyncProfile({ useNativeBridge });
  if (!useNativeBridge && (platformEnv.isNative || platformEnv.isWebEmbed)) {
    return {
      ...profile,
      blocksPerBatch: 50,
    };
  }
  return profile;
}

const DEFAULT_SYNC_PROFILE = getZcashRuntimeSyncProfile(
  Boolean(platformEnv.isDesktop || platformEnv.isNative),
);

export const BLOCKS_PER_BATCH = DEFAULT_SYNC_PROFILE.blocksPerBatch;

export const BATCHES_PER_CALL = DEFAULT_SYNC_PROFILE.batchesPerCall;

export const SYNC_TIME_BUDGET_MS = DEFAULT_SYNC_PROFILE.timeBudgetMs;

// A resolved-promise await continues in a microtask (before paint/input);
// setTimeout(0) is what actually yields to the event loop.
export const SCAN_YIELD_MS = 0;

// FIXED. Mirrors the runtime's own per-call cap; raising this value here
// would just silently truncate instead of returning more.
export const RUNTIME_HISTORY_PAGE = 500;
