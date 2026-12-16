import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

const ASSET_CTXS_RESYNC_RETRY_MS = 5000;

type IAssetCtxsSnapshotRequestFailure = {
  stage: 'mount' | 'patchMismatch';
  errorName: 'AbortError' | 'TimeoutError' | 'TypeError' | 'Error' | 'Unknown';
};

export async function requestPerpsAssetCtxsSnapshot({
  state,
  stage,
  request,
  reportFailure,
}: {
  state: { requestedAt: number; loggedAt?: number };
  stage: IAssetCtxsSnapshotRequestFailure['stage'];
  request: () => Promise<void>;
  reportFailure: (params: IAssetCtxsSnapshotRequestFailure) => unknown;
}) {
  const now = Date.now();
  if (
    stage === 'patchMismatch' &&
    now - state.requestedAt < ASSET_CTXS_RESYNC_RETRY_MS
  ) {
    return;
  }
  state.requestedAt = now;
  try {
    await request();
  } catch (error) {
    const failedAt = Date.now();
    if (
      state.loggedAt !== undefined &&
      failedAt - state.loggedAt < ASSET_CTXS_RESYNC_RETRY_MS
    ) {
      return;
    }
    state.loggedAt = failedAt;
    try {
      const name = error instanceof Error ? error.name : undefined;
      const errorName =
        name === 'AbortError' ||
        name === 'TimeoutError' ||
        name === 'TypeError' ||
        name === 'Error'
          ? name
          : 'Unknown';
      await reportFailure({ stage, errorName });
    } catch {
      // A logging failure must not escape the fire-and-forget request.
    }
  }
}

type IShouldCheckPerpsAccountStatusOnFocusParams = {
  isFocused: boolean;
  hasSelectedAccountParams: boolean;
  isSelectingAccount: boolean;
  lastCheckTimeMs: number;
  nowMs: number;
  staleMs: number;
};

type IInitialTradeAsset = {
  coin: string;
};

type IInitialSpotTradeAsset = IInitialTradeAsset & {
  universe?: ISpotUniverse;
};

type IInitialTradeInstrument =
  | { mode: 'perp'; coin: string }
  | { mode: 'spot'; coin: string; universe?: ISpotUniverse };

// What the first Perp frame of a launch should restore. A market picked by a
// context-less caller outranks the persisted one: both answer the same
// question, but that pick happened after the snapshot was written, and the
// event carrying it cannot reach a page that has not mounted. Its assetId and
// universe are unresolved by construction — the background fills them in when
// it applies the switch.
export function resolveInitialPreferredInstrument<
  TRestored extends { mode: 'perp' | 'spot'; coin: string },
>({
  pendingInstrument,
  restoredInstrument,
}: {
  pendingInstrument: { mode: 'perp' | 'spot'; coin: string } | undefined;
  restoredInstrument: TRestored | undefined;
}) {
  if (!pendingInstrument?.coin) {
    return restoredInstrument;
  }
  return {
    mode: pendingInstrument.mode,
    coin: pendingInstrument.coin,
    assetId: undefined,
    universe: undefined,
  };
}

export function buildInitialTradeInstrumentSwitchParams({
  mode,
  perpAsset,
  spotAsset,
  force,
  allowPerpFallback,
  preferredInstrument,
}: {
  mode: 'perp' | 'spot';
  perpAsset?: IInitialTradeAsset;
  spotAsset?: IInitialSpotTradeAsset;
  force?: boolean;
  allowPerpFallback?: boolean;
  preferredInstrument?: IInitialTradeInstrument;
}) {
  // Written synchronously when a switch starts, while the mode and asset atoms
  // are written near the end and can be skipped by a superseding request. It is
  // therefore never the staler record, and it is also what the first frame
  // already rendered — restoring anything else shows the user a pair flip.
  if (preferredInstrument?.coin) {
    if (preferredInstrument.mode === 'spot') {
      return {
        mode: 'spot' as const,
        coin: preferredInstrument.coin,
        spotUniverse: preferredInstrument.universe,
        force,
      };
    }
    return {
      mode: 'perp' as const,
      coin: preferredInstrument.coin,
      force,
    };
  }

  if (mode === 'spot') {
    if (spotAsset?.coin) {
      return {
        mode: 'spot' as const,
        coin: spotAsset.coin,
        spotUniverse: spotAsset.universe,
        force,
      };
    }

    // changeActiveSpotAsset persists the mode before the asset, so a restart
    // can restore spot with no coin. Only the cold-start caller opts in —
    // for resync callers the fallback would abort an in-flight spot switch.
    if (!allowPerpFallback) {
      return undefined;
    }
  }

  if (!perpAsset?.coin) {
    return undefined;
  }
  return {
    mode: 'perp' as const,
    coin: perpAsset.coin,
    force,
  };
}

export function shouldCheckPerpsAccountStatusOnFocus({
  isFocused,
  hasSelectedAccountParams,
  isSelectingAccount,
  lastCheckTimeMs,
  nowMs,
  staleMs,
}: IShouldCheckPerpsAccountStatusOnFocusParams) {
  if (!isFocused || !hasSelectedAccountParams || isSelectingAccount) {
    return false;
  }
  return lastCheckTimeMs + staleMs < nowMs;
}

type IShouldRunPerpsAccountSelectParams = {
  lastParams: string | null;
  currentParams: string;
  isExternalAccount: boolean;
  lastAddress: string | null;
  currentAddress: string | null;
};

// Decides whether selectPerpsAccount should run past its dedup gate.
//
// The id-based `params` key (indexedAccountId/accountId/walletId/deriveType/
// refreshHook) deliberately excludes the account address: for HD/indexed
// accounts the EVM address resolves asynchronously AFTER the id (undefined ->
// defined), so keying on it would re-fire the rebind + network status check on
// every account mount.
//
// The core extra signal is a "defined -> different defined" address transition
// while the id-based key is unchanged: that only happens when an account's EVM
// address mutates IN PLACE under a stable account row. The one account class
// that does this today is an external/connected dApp wallet in web-dapp mode —
// switching the connected account on the extension rewrites the same row's
// address while the id stays constant (OK-56744), so the id-based key never
// changes and the rebind is skipped, leaving perpsActiveAccountAtom on the old
// address and the Perps asset panel stale. We gate on isExternalAccount so the
// bypass is scoped to that known case and an undefined->defined mount (HD) is
// never mistaken for an in-place switch.
//
// So: always run when the id-based key changes; additionally force a run only
// for an external account whose address transitions between two distinct
// DEFINED values.
export function shouldRunPerpsAccountSelect({
  lastParams,
  currentParams,
  isExternalAccount,
  lastAddress,
  currentAddress,
}: IShouldRunPerpsAccountSelectParams): boolean {
  if (lastParams !== currentParams) {
    return true;
  }
  return (
    isExternalAccount &&
    !!lastAddress &&
    !!currentAddress &&
    lastAddress !== currentAddress
  );
}
