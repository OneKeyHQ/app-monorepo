import { useEffect, useRef, useState } from 'react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { CONTEXT_ATOM_COLD_START_CACHE_KEYS } from '@onekeyhq/shared/src/consts/jotaiConsts';
import { readContextAtomSnapshotRaw } from '@onekeyhq/shared/src/storage/uiSnapshotCaches';
import { parseColdStartSnapshotRaw } from '@onekeyhq/shared/src/utils/coldStartCacheSnapshotUtils';
import {
  getSwapColdStartSelectedTokensFromSnapshot,
  isSwapColdStartAllNetworkContextNetworkId,
  normalizeSwapColdStartCacheSnapshot,
} from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import type { ISwapSelectedTokensColdStartContext } from '@onekeyhq/shared/src/utils/swapColdStartCacheSnapshotUtils';
import {
  isXmrSwapNetwork,
  normalizeXmrSwapToken,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import {
  useSwapColdStartScopeKey,
  useSwapDefaultConfigStatusAtom,
} from '../../../states/jotai/contexts/swap/atoms';
import {
  type ISwapBalanceDisplayCache,
  areSwapBalanceDisplayAccountKeysEquivalent,
  resolveSwapBalanceDisplayCacheEntry,
} from '../utils/swapBalanceDisplayCacheUtils';
import {
  type ISwapDefaultConfigStatus,
  SWAP_DEFAULT_CONFIG_WAIT_MS,
  buildSwapDefaultLimitSelectedTokens,
  buildSwapDefaultSelectedTokensFromHomeAccount,
  shouldDeferSwapAutomaticDefaultTokens,
} from '../utils/swapColdStartTokenCacheUtils';

const COLD_START_SCOPED_KEY_SEPARATOR = '::';
// Outlasts Swap's own wait for its config (and the empty-account retry, also
// 2s): with equal deadlines this one, started first, showed "Select token"
// for a frame before the fallback pair landed and replaced it.
export const SWAP_INITIAL_SELECTION_WAIT_MS =
  SWAP_DEFAULT_CONFIG_WAIT_MS + 1000;
const SWAP_STORE_SCOPE_KEY = 'store:swap';
const ACCOUNT_SELECTOR_HOME_SCOPE_KEY = 'store:accountSelector@home';
const ACCOUNT_SELECTOR_SWAP_SCOPE_KEY = 'store:accountSelector@swap';

type IGlobalColdStartCache = typeof globalThis & {
  __ONEKEY_CTX_ATOM_SNAPSHOT__?: Record<string, unknown>;
};

type ISelectedAccountSnapshot = {
  walletId?: string;
  indexedAccountId?: string;
  othersWalletAccountId?: string;
  deriveType?: string;
  networkId?: string;
};

type ISelectedAccountsSnapshot = Record<
  string | number,
  ISelectedAccountSnapshot | undefined
>;

type IDisplayTokens = {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
};

function isSnapshotRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildContextAtomSnapshotKey({
  coldStartScopeKey,
  coldStartCacheKey,
}: {
  coldStartScopeKey: string;
  coldStartCacheKey: string;
}) {
  return `${coldStartScopeKey}${COLD_START_SCOPED_KEY_SEPARATOR}${coldStartCacheKey}`;
}

function getSnapshotValue<T>({
  snapshot,
  coldStartScopeKey,
  coldStartCacheKey,
}: {
  snapshot: Record<string, unknown>;
  coldStartScopeKey: string;
  coldStartCacheKey: string;
}) {
  return snapshot[
    buildContextAtomSnapshotKey({
      coldStartScopeKey,
      coldStartCacheKey,
    })
  ] as T | null | undefined;
}

function getSelectedAccountFromSnapshot({
  snapshot,
  coldStartScopeKey,
}: {
  snapshot: Record<string, unknown>;
  coldStartScopeKey: string;
}) {
  const selectedAccounts = getSnapshotValue<ISelectedAccountsSnapshot>({
    snapshot,
    coldStartScopeKey,
    coldStartCacheKey: CONTEXT_ATOM_COLD_START_CACHE_KEYS.selectedAccountsAtom,
  });
  return selectedAccounts?.[0] ?? selectedAccounts?.['0'];
}

function buildSelectedAccountKey(selectedAccount?: ISelectedAccountSnapshot) {
  const walletId = selectedAccount?.walletId ?? '';
  const accountId =
    selectedAccount?.indexedAccountId ??
    selectedAccount?.othersWalletAccountId ??
    '';
  const deriveType = selectedAccount?.deriveType ?? '';

  if (!walletId && !accountId) {
    return undefined;
  }

  return [walletId, accountId, deriveType].join('|');
}

function hasSwapSelectedTokenSnapshot(snapshot: Record<string, unknown>) {
  return Object.keys(snapshot).some(
    (key) =>
      key.endsWith(
        `::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectFromTokenAtom}`,
      ) ||
      key.endsWith(
        `::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectToTokenAtom}`,
      ),
  );
}

function hasSwapStockSelectedTokenSnapshot(snapshot: Record<string, unknown>) {
  return Object.keys(snapshot).some((key) =>
    key.endsWith(
      `::${CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockSelectedTokenAtom}`,
    ),
  );
}

function isValidStockPayTokenDisplaySeed(token: ISwapToken | null | undefined) {
  return Boolean(
    token?.networkId &&
    token.contractAddress !== undefined &&
    token.symbol &&
    Number.isFinite(token.decimals) &&
    ['USDC', 'USDT'].includes(token.symbol.toUpperCase()) &&
    !token.isStock,
  );
}

function hasHomeSelectedAccountSnapshot(snapshot: Record<string, unknown>) {
  return Boolean(
    getSelectedAccountFromSnapshot({
      snapshot,
      coldStartScopeKey: ACCOUNT_SELECTOR_HOME_SCOPE_KEY,
    })?.networkId,
  );
}

function getColdStartSnapshotCandidatesFromGlobal() {
  const globalCache = globalThis as IGlobalColdStartCache;
  const snapshots: Record<string, unknown>[] = [];

  // The record as its namespace holds it, for a caller that runs before the
  // startup path published the parsed copy below.
  const snapshot = parseColdStartSnapshotRaw(readContextAtomSnapshotRaw());
  if (
    isSnapshotRecord(snapshot) &&
    (hasSwapSelectedTokenSnapshot(snapshot) ||
      hasSwapStockSelectedTokenSnapshot(snapshot) ||
      hasHomeSelectedAccountSnapshot(snapshot))
  ) {
    snapshots.push(snapshot);
  }

  if (
    isSnapshotRecord(globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__) &&
    (hasSwapSelectedTokenSnapshot(globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__) ||
      hasSwapStockSelectedTokenSnapshot(
        globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__,
      ) ||
      hasHomeSelectedAccountSnapshot(globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__))
  ) {
    snapshots.push(globalCache.__ONEKEY_CTX_ATOM_SNAPSHOT__);
  }

  return snapshots;
}

export function getSwapStockColdStartDisplayTokenFromGlobalSnapshot() {
  for (const snapshot of getColdStartSnapshotCandidatesFromGlobal()) {
    const normalizedSnapshot = normalizeSwapColdStartCacheSnapshot({
      ...snapshot,
    });
    const stockToken = getSnapshotValue<ISwapToken>({
      snapshot: normalizedSnapshot,
      coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
      coldStartCacheKey:
        CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockSelectedTokenAtom,
    });
    if (stockToken?.isStock) {
      return stockToken;
    }
  }

  return undefined;
}

export function getSwapStockPayTokenDisplayFromGlobalSnapshot({
  scope,
}: {
  scope: string;
}) {
  if (!scope) {
    return undefined;
  }
  for (const snapshot of getColdStartSnapshotCandidatesFromGlobal()) {
    const normalizedSnapshot = normalizeSwapColdStartCacheSnapshot({
      ...snapshot,
    });
    const payTokenDisplayByScope = getSnapshotValue<
      Record<string, ISwapToken | undefined>
    >({
      snapshot: normalizedSnapshot,
      coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
      coldStartCacheKey:
        CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapStockPayTokenDisplayAtom,
    });
    const token = payTokenDisplayByScope?.[scope];
    if (isValidStockPayTokenDisplaySeed(token)) {
      return token;
    }
  }

  return undefined;
}

function getSwapBalanceDisplayAccountKeyFromSnapshot({
  snapshot,
  tokenNetworkId,
}: {
  snapshot: Record<string, unknown>;
  tokenNetworkId: string;
}) {
  const cachedContext = getSnapshotValue<ISwapSelectedTokensColdStartContext>({
    snapshot,
    coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectedTokensColdStartContextAtom,
  });
  if (cachedContext?.accountKey && cachedContext.networkId === tokenNetworkId) {
    return cachedContext.accountKey;
  }

  const homeSelectedAccount = getSelectedAccountFromSnapshot({
    snapshot,
    coldStartScopeKey: ACCOUNT_SELECTOR_HOME_SCOPE_KEY,
  });
  const homeAccountKey = buildSelectedAccountKey(homeSelectedAccount);
  if (
    homeAccountKey &&
    (homeSelectedAccount?.networkId === tokenNetworkId ||
      isSwapColdStartAllNetworkContextNetworkId(homeSelectedAccount?.networkId))
  ) {
    return homeAccountKey;
  }

  const swapSelectedAccount = getSelectedAccountFromSnapshot({
    snapshot,
    coldStartScopeKey: ACCOUNT_SELECTOR_SWAP_SCOPE_KEY,
  });
  const swapAccountKey = buildSelectedAccountKey(swapSelectedAccount);
  if (
    swapAccountKey &&
    swapSelectedAccount?.networkId === tokenNetworkId &&
    (!homeAccountKey || homeAccountKey === swapAccountKey)
  ) {
    return swapAccountKey;
  }
  return undefined;
}

export function getSwapBalanceDisplayEntryFromGlobalSnapshot({
  accountAddress,
  currentAccountKey,
  token,
}: {
  accountAddress?: string;
  currentAccountKey?: string;
  token?: ISwapToken;
}) {
  if (!token?.networkId) {
    return undefined;
  }
  for (const snapshot of getColdStartSnapshotCandidatesFromGlobal()) {
    const normalizedSnapshot = normalizeSwapColdStartCacheSnapshot({
      ...snapshot,
    });
    const snapshotAccountKey = getSwapBalanceDisplayAccountKeyFromSnapshot({
      snapshot: normalizedSnapshot,
      tokenNetworkId: token.networkId,
    });
    if (
      snapshotAccountKey &&
      (!currentAccountKey ||
        areSwapBalanceDisplayAccountKeysEquivalent(
          currentAccountKey,
          snapshotAccountKey,
        ))
    ) {
      const cache = getSnapshotValue<ISwapBalanceDisplayCache>({
        snapshot: normalizedSnapshot,
        coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
        coldStartCacheKey:
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapBalanceDisplayCacheAtom,
      });
      const entry = resolveSwapBalanceDisplayCacheEntry({
        accountAddress,
        accountKey: currentAccountKey ?? snapshotAccountKey,
        cache: cache ?? undefined,
        token,
      });
      if (entry) {
        return entry;
      }
    }
  }
  return undefined;
}

function shouldUseRawSwapSelectedTokens(snapshot: Record<string, unknown>) {
  const homeSelectedAccount = getSelectedAccountFromSnapshot({
    snapshot,
    coldStartScopeKey: ACCOUNT_SELECTOR_HOME_SCOPE_KEY,
  });
  const swapSelectedAccount = getSelectedAccountFromSnapshot({
    snapshot,
    coldStartScopeKey: ACCOUNT_SELECTOR_SWAP_SCOPE_KEY,
  });
  const cachedContext = getSnapshotValue<ISwapSelectedTokensColdStartContext>({
    snapshot,
    coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
    coldStartCacheKey:
      CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectedTokensColdStartContextAtom,
  });
  const homeAccountKey = buildSelectedAccountKey(homeSelectedAccount);
  if (!homeSelectedAccount?.networkId || !homeAccountKey) {
    return false;
  }

  if (
    cachedContext?.accountKey === homeAccountKey &&
    cachedContext.networkId === homeSelectedAccount.networkId
  ) {
    return true;
  }

  const swapAccountKey = buildSelectedAccountKey(swapSelectedAccount);
  const isSameOwnerAllNetworksHome =
    isSwapColdStartAllNetworkContextNetworkId(homeSelectedAccount.networkId) &&
    homeAccountKey === swapAccountKey;
  if (!isSameOwnerAllNetworksHome) {
    return false;
  }

  if (!cachedContext) {
    return true;
  }

  return (
    cachedContext.accountKey === swapAccountKey &&
    cachedContext.networkId === swapSelectedAccount?.networkId
  );
}

function getRawSwapSelectedTokensFromSnapshot(
  snapshot: Record<string, unknown>,
): IDisplayTokens {
  if (!shouldUseRawSwapSelectedTokens(snapshot)) {
    return {};
  }

  return {
    fromToken:
      getSnapshotValue<ISwapToken>({
        snapshot,
        coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
        coldStartCacheKey:
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectFromTokenAtom,
      }) ?? undefined,
    toToken:
      getSnapshotValue<ISwapToken>({
        snapshot,
        coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
        coldStartCacheKey:
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectToTokenAtom,
      }) ?? undefined,
  };
}

export function getSwapDefaultSelectedTokensFromGlobalHomeSnapshot({
  allNetworksOnly = false,
  defaultConfigStatus = 'success',
  swapType,
  swapNetworks,
}: {
  allNetworksOnly?: boolean;
  defaultConfigStatus?: ISwapDefaultConfigStatus;
  swapType?: ESwapTabSwitchType;
  swapNetworks?: ISwapNetwork[];
} = {}) {
  for (const snapshot of getColdStartSnapshotCandidatesFromGlobal()) {
    const homeSelectedAccount = getSelectedAccountFromSnapshot({
      snapshot,
      coldStartScopeKey: ACCOUNT_SELECTOR_HOME_SCOPE_KEY,
    });
    const shouldUseSnapshot =
      !allNetworksOnly ||
      isSwapColdStartAllNetworkContextNetworkId(homeSelectedAccount?.networkId);
    if (shouldUseSnapshot) {
      const defaultTokens = buildSwapDefaultSelectedTokensFromHomeAccount({
        defaultConfigStatus,
        homeSelectedAccount,
        swapType,
        swapNetworks,
      });
      if (defaultTokens?.fromToken?.symbol || defaultTokens?.toToken?.symbol) {
        return defaultTokens;
      }
    }
  }

  return undefined;
}

function hasDisplayToken(tokens: IDisplayTokens) {
  return Boolean(tokens.fromToken?.symbol || tokens.toToken?.symbol);
}

export function getSwapColdStartDisplayTokensFromGlobalSnapshot({
  defaultConfigStatus = 'success',
  deferAutomaticDefaults = false,
  swapType,
  scope = SWAP_STORE_SCOPE_KEY,
}: {
  defaultConfigStatus?: ISwapDefaultConfigStatus;
  deferAutomaticDefaults?: boolean;
  swapType?: ESwapTabSwitchType;
  scope?: string;
} = {}) {
  // Other entries restore their own scoped atoms, never the Tab's pair.
  if (scope !== SWAP_STORE_SCOPE_KEY) return {};
  // Concrete Swap defaults have one execution-state owner. A successful fetch
  // can precede the account sync, so display snapshots must not reseed the old
  // automatic pair in that gap.
  const displayDefaultConfigStatus = deferAutomaticDefaults
    ? 'pending'
    : defaultConfigStatus;
  const displayTokens: {
    fromToken?: ISwapToken;
    toToken?: ISwapToken;
  } = {};

  for (const snapshot of getColdStartSnapshotCandidatesFromGlobal()) {
    const cachedContext = getSnapshotValue<ISwapSelectedTokensColdStartContext>(
      {
        snapshot,
        coldStartScopeKey: SWAP_STORE_SCOPE_KEY,
        coldStartCacheKey:
          CONTEXT_ATOM_COLD_START_CACHE_KEYS.swapSelectedTokensColdStartContextAtom,
      },
    );
    const deferCachedDefaults = shouldDeferSwapAutomaticDefaultTokens({
      cachedContext,
      defaultConfigStatus: displayDefaultConfigStatus,
      swapType,
    });
    const normalizedTokens = deferCachedDefaults
      ? {}
      : getSwapColdStartSelectedTokensFromSnapshot<ISwapToken>(snapshot);
    const rawTokens = deferCachedDefaults
      ? {}
      : getRawSwapSelectedTokensFromSnapshot(snapshot);
    let candidateTokens: IDisplayTokens = {};
    if (hasDisplayToken(normalizedTokens)) {
      candidateTokens = normalizedTokens;
    } else if (hasDisplayToken(rawTokens)) {
      candidateTokens = rawTokens;
    }

    if (!displayTokens.fromToken && candidateTokens.fromToken?.symbol) {
      displayTokens.fromToken = normalizeXmrSwapToken(
        candidateTokens.fromToken,
      );
    }
    if (!displayTokens.toToken && candidateTokens.toToken?.symbol) {
      displayTokens.toToken = normalizeXmrSwapToken(candidateTokens.toToken);
    }
    if (displayTokens.fromToken && displayTokens.toToken) {
      break;
    }
  }

  if (
    displayTokens.toToken?.isNative &&
    displayTokens.toToken.balanceMultiplier !== undefined &&
    isXmrSwapNetwork(displayTokens.fromToken?.networkId)
  ) {
    displayTokens.toToken = {
      ...displayTokens.toToken,
      balanceMultiplier: undefined,
    };
  }
  return displayTokens;
}

export function resolveSwapDisplayToken({
  allowFallback,
  currentToken,
  fallbackToken,
  previousDisplayToken,
}: {
  allowFallback: boolean;
  currentToken?: ISwapToken;
  fallbackToken?: ISwapToken;
  previousDisplayToken?: ISwapToken;
}) {
  let nextToken: ISwapToken | undefined;
  if (currentToken?.symbol) {
    nextToken = currentToken;
  } else if (allowFallback && previousDisplayToken?.symbol) {
    nextToken = previousDisplayToken;
  } else if (allowFallback && fallbackToken?.symbol) {
    nextToken = fallbackToken;
  }
  if (!nextToken) {
    return undefined;
  }
  const matchingFallbackToken = equalTokenNoCaseSensitive({
    token1: fallbackToken,
    token2: nextToken,
  })
    ? fallbackToken
    : undefined;
  const matchingPreviousDisplayToken = equalTokenNoCaseSensitive({
    token1: previousDisplayToken,
    token2: nextToken,
  })
    ? previousDisplayToken
    : undefined;
  if (!matchingFallbackToken && !matchingPreviousDisplayToken) {
    return nextToken;
  }

  const matchingDisplayTokens = [
    matchingPreviousDisplayToken,
    matchingFallbackToken,
  ].filter((token): token is ISwapToken => Boolean(token));
  const distinctTokenLogoURI = matchingDisplayTokens.find(
    (token) =>
      token.logoURI &&
      token.logoURI !== token.networkLogoURI &&
      token.logoURI !== nextToken.logoURI,
  )?.logoURI;
  const nextLogoMatchesNetworkLogo = Boolean(
    nextToken.logoURI &&
    [
      nextToken.networkLogoURI,
      ...matchingDisplayTokens.map((token) => token.networkLogoURI),
    ].some((networkLogoURI) => networkLogoURI === nextToken.logoURI),
  );
  const logoURI =
    (nextLogoMatchesNetworkLogo ? distinctTokenLogoURI : undefined) ||
    nextToken.logoURI ||
    matchingPreviousDisplayToken?.logoURI ||
    matchingFallbackToken?.logoURI;
  const networkLogoURI =
    nextToken.networkLogoURI ||
    matchingPreviousDisplayToken?.networkLogoURI ||
    matchingFallbackToken?.networkLogoURI;
  if (
    logoURI === nextToken.logoURI &&
    networkLogoURI === nextToken.networkLogoURI
  ) {
    return nextToken;
  }

  return {
    ...nextToken,
    logoURI,
    networkLogoURI,
  };
}

type ISwapTokenSelectionState =
  | { status: 'ready'; token: ISwapToken }
  | { status: 'loading' | 'empty' };

function resolveTokenSelectionState(
  token: ISwapToken | undefined,
  pending: boolean,
): ISwapTokenSelectionState {
  if (token?.symbol) return { status: 'ready', token };
  return { status: pending ? 'loading' : 'empty' };
}

export function useSwapColdStartDisplayTokens({
  allowInitialSelectionTimeout = true,
  fromToken,
  initialSelectedTokensSynced = false,
  swapType,
  toToken,
}: {
  allowInitialSelectionTimeout?: boolean;
  fromToken?: ISwapToken;
  initialSelectedTokensSynced?: boolean;
  swapType?: ESwapTabSwitchType;
  toToken?: ISwapToken;
}) {
  const [defaultConfigStatus] = useSwapDefaultConfigStatusAtom();
  const scope = useSwapColdStartScopeKey();
  const isAwaitingInitialSwapSelection =
    allowInitialSelectionTimeout &&
    swapType === ESwapTabSwitchType.SWAP &&
    !initialSelectedTokensSynced;
  const [unresolvedPairWaitExpired, setUnresolvedPairWaitExpired] =
    useState(false);
  useEffect(() => {
    setUnresolvedPairWaitExpired(false);
    if (!isAwaitingInitialSwapSelection) {
      return;
    }
    // Bound only the presentation wait; token/account initialization stays active.
    const timer = setTimeout(
      () => setUnresolvedPairWaitExpired(true),
      SWAP_INITIAL_SELECTION_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [isAwaitingInitialSwapSelection, scope]);
  const hasResolvedFromTokenRef = useRef(Boolean(fromToken?.symbol));
  const hasResolvedToTokenRef = useRef(Boolean(toToken?.symbol));
  const previousDisplayFromTokenRef = useRef<ISwapToken | undefined>(
    fromToken?.symbol ? fromToken : undefined,
  );
  const previousDisplayToTokenRef = useRef<ISwapToken | undefined>(
    toToken?.symbol ? toToken : undefined,
  );
  const coldStartDisplayTokensRef = useRef<
    | ReturnType<typeof getSwapColdStartDisplayTokensFromGlobalSnapshot>
    | undefined
  >(undefined);
  const previousConfigStatusRef = useRef(defaultConfigStatus);
  const previousSwapTypeRef = useRef(swapType);
  const coldStartPresentationChanged =
    previousConfigStatusRef.current !== defaultConfigStatus ||
    previousSwapTypeRef.current !== swapType;
  if (
    (coldStartPresentationChanged && defaultConfigStatus === 'pending') ||
    (!initialSelectedTokensSynced && !fromToken && !toToken)
  ) {
    previousDisplayFromTokenRef.current = undefined;
    previousDisplayToTokenRef.current = undefined;
    hasResolvedFromTokenRef.current = Boolean(fromToken?.symbol);
    hasResolvedToTokenRef.current = Boolean(toToken?.symbol);
  }
  previousConfigStatusRef.current = defaultConfigStatus;
  previousSwapTypeRef.current = swapType;

  if (fromToken?.symbol) {
    hasResolvedFromTokenRef.current = true;
  }
  if (toToken?.symbol) {
    hasResolvedToTokenRef.current = true;
  }
  if (initialSelectedTokensSynced) {
    hasResolvedFromTokenRef.current = true;
    hasResolvedToTokenRef.current = true;
  }

  if (
    !coldStartDisplayTokensRef.current ||
    coldStartPresentationChanged ||
    (!fromToken?.symbol &&
      !hasResolvedFromTokenRef.current &&
      !coldStartDisplayTokensRef.current.fromToken) ||
    (!toToken?.symbol &&
      !hasResolvedToTokenRef.current &&
      !coldStartDisplayTokensRef.current.toToken)
  ) {
    coldStartDisplayTokensRef.current =
      getSwapColdStartDisplayTokensFromGlobalSnapshot({
        defaultConfigStatus,
        deferAutomaticDefaults: true,
        swapType,
        scope: scope ?? `store:${EJotaiContextStoreNames.swap}`,
      });
  }
  const coldStartDisplayTokens = coldStartDisplayTokensRef.current;
  const defaultDisplayTokens =
    swapType === ESwapTabSwitchType.LIMIT
      ? buildSwapDefaultLimitSelectedTokens()
      : undefined;

  const displayFromToken = resolveSwapDisplayToken({
    // Pair identity comes from this entry's hydrated atoms. A display-only
    // snapshot may enrich matching metadata, never seed an executable pair.
    allowFallback: Boolean(defaultDisplayTokens?.fromToken),
    currentToken: fromToken,
    fallbackToken:
      defaultDisplayTokens?.fromToken ?? coldStartDisplayTokens.fromToken,
    previousDisplayToken: previousDisplayFromTokenRef.current,
  });
  const displayToToken = resolveSwapDisplayToken({
    allowFallback: Boolean(defaultDisplayTokens?.toToken),
    currentToken: toToken,
    fallbackToken:
      defaultDisplayTokens?.toToken ?? coldStartDisplayTokens.toToken,
    previousDisplayToken: previousDisplayToTokenRef.current,
  });
  if (displayFromToken?.symbol) {
    previousDisplayFromTokenRef.current = displayFromToken;
  }
  if (displayToToken?.symbol) {
    previousDisplayToTokenRef.current = displayToToken;
  }

  const displayTokens = {
    displayFromToken,
    displayToToken,
  };
  const isInitialFromTokenSelectionPending =
    !displayTokens.displayFromToken?.symbol &&
    !(isAwaitingInitialSwapSelection && unresolvedPairWaitExpired) &&
    (defaultConfigStatus === 'pending' || !hasResolvedFromTokenRef.current);
  const isInitialToTokenSelectionPending =
    !displayTokens.displayToToken?.symbol &&
    !(isAwaitingInitialSwapSelection && unresolvedPairWaitExpired) &&
    (defaultConfigStatus === 'pending' || !hasResolvedToTokenRef.current);

  return {
    fromTokenState: resolveTokenSelectionState(
      displayFromToken,
      isInitialFromTokenSelectionPending,
    ),
    toTokenState: resolveTokenSelectionState(
      displayToToken,
      isInitialToTokenSelectionPending,
    ),
  };
}
