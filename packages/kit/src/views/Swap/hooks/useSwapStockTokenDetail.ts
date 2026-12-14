import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { rootNavigationRef } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useRouteIsFocusedWhenEnabled } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  buildMarketStockTokenMetadata,
  resolveMarketStockId,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  type IStockTokenDetailFetchState,
  getStockTokenDetailDisplaySeed,
  isStockTokenDetailStateLanded,
} from '../utils/stockTokenDetailFreshness';
import { isSwapProviderSelectRouteActive } from '../utils/swapProviderSelectRoute';

import { getTokenIdentityKey } from './swapStockChannelUtils';

const SWAP_STOCK_DETAIL_POLLING_INTERVAL_MS = timerUtils.getTimeDurationMs({
  seconds: 10,
});
const EMPTY_STOCK_TOKEN_DETAIL_STATE: IStockTokenDetailFetchState = {
  scope: '',
  token: undefined,
  perpsInfo: undefined,
};

// Six polling ticks are enough to ride out a transient detail failure without
// letting stale market-open state survive a sustained endpoint outage.
const SWAP_STOCK_DETAIL_LAST_GOOD_TTL_MS = timerUtils.getTimeDurationMs({
  minute: 1,
});

let stockDetailMountSerial = 0;

function nextStockDetailMountId() {
  stockDetailMountSerial += 1;
  return `${Date.now()}-${stockDetailMountSerial}`;
}

type IStockDetailTtlClock = {
  fetchedAt?: number;
  pausedAt?: number;
  pausedMs: number;
};

// Pauses the clock while polling is paused and restarts it for each fresh
// detail. Runs during render, so a repeat with the same input is a no-op.
function tickStockDetailTtlClock(
  clock: IStockDetailTtlClock,
  {
    fetchedAt,
    isPolling,
    now,
  }: { fetchedAt: number | undefined; isPolling: boolean; now: number },
) {
  if (clock.fetchedAt !== fetchedAt) {
    clock.fetchedAt = fetchedAt;
    clock.pausedMs = 0;
    clock.pausedAt = clock.pausedAt === undefined ? undefined : now;
  }
  if (!isPolling) {
    clock.pausedAt ??= now;
  } else if (clock.pausedAt !== undefined) {
    clock.pausedMs += now - clock.pausedAt;
    clock.pausedAt = undefined;
  }
}

export function useSwapStockTokenDetail({
  enabled = true,
  providerSelectStoreName,
  token,
}: {
  enabled?: boolean;
  providerSelectStoreName?: EJotaiContextStoreNames;
  token?: ISwapToken;
}) {
  const locale = useLocaleVariant().toLowerCase();
  const tokenKey = getTokenIdentityKey(token);
  const stockId = resolveMarketStockId(token ?? {});
  const isActive = Boolean(enabled && token?.networkId && tokenKey);
  // Stock metadata contains localized fields. Include the active locale in the
  // scope so a locale switch cannot hydrate the previous language's detail.
  const tokenDetailScope = isActive ? `${tokenKey}:${locale}` : '';
  const lastGoodTokenDetailRef = useRef<IStockTokenDetailFetchState | null>(
    null,
  );
  const mountIdRef = useRef('');
  if (!mountIdRef.current) {
    mountIdRef.current = nextStockDetailMountId();
  }

  // A response for a token that has already been replaced must not warm the
  // last-good snapshot used by the new token scope.
  const latestScopeRef = useRef(tokenDetailScope);
  latestScopeRef.current = tokenDetailScope;
  const [appIsLocked] = useAppIsLockedAtom();
  const subscribeToProviderSelectRoute = useCallback(
    (onChange: () => void) => {
      const unsubscribe =
        providerSelectStoreName === undefined
          ? undefined
          : rootNavigationRef.current?.addListener('state', onChange);
      return () => unsubscribe?.();
    },
    [providerSelectStoreName],
  );
  const getProviderSelectRouteActive = useCallback(
    () =>
      providerSelectStoreName !== undefined &&
      isSwapProviderSelectRouteActive(providerSelectStoreName),
    [providerSelectStoreName],
  );
  const isProviderSelectActive = useSyncExternalStore(
    subscribeToProviderSelectRoute,
    getProviderSelectRouteActive,
  );
  const isRouteFocused = useRouteIsFocusedWhenEnabled({ enabled: true });
  const isPolling = isRouteFocused || (!appIsLocked && isProviderSelectActive);
  // The TTL only counts while polling can refresh the detail. Its clock stops
  // under a modal and resumes where it stopped, so the detail neither expires
  // behind the modal nor flashes a market check on the way back.
  const ttlClockRef = useRef<IStockDetailTtlClock>({ pausedMs: 0 });
  const getTtlNow = (fetchedAt: number | undefined) => {
    const clock = ttlClockRef.current;
    const now = Date.now();
    return clock.fetchedAt === fetchedAt
      ? (clock.pausedAt ?? now) - clock.pausedMs
      : now;
  };

  const { result: tokenDetailState, setStopPolling } = usePromiseResult(
    async () => {
      if (!isActive || !token?.networkId || !tokenKey) {
        return EMPTY_STOCK_TOKEN_DETAIL_STATE;
      }

      try {
        const response =
          await backgroundApiProxy.serviceMarketV2.fetchMarketTokenDetailByTokenAddress(
            token.contractAddress ?? '',
            token.networkId,
            {
              autoHandleError: false,
            },
          );
        const responseToken = response?.data?.token;
        // The token endpoint may omit its parent asset id. Retain the verified
        // selection's relation without copying asset display fields into token metadata.
        const responseMatchesSelection =
          responseToken &&
          equalTokenNoCaseSensitive({
            token1: {
              networkId: responseToken.networkId ?? token.networkId,
              contractAddress: responseToken.address,
            },
            token2: {
              networkId: token.networkId,
              contractAddress: token.contractAddress,
            },
          });
        const responseStockId = resolveMarketStockId(responseToken ?? {});
        if (
          response.code !== 0 ||
          (responseToken?.stock &&
            (!responseMatchesSelection ||
              (stockId && responseStockId && stockId !== responseStockId)))
        ) {
          throw new OneKeyLocalError(
            'Stock token detail does not match the selected token',
          );
        }
        const responseStockToken = responseToken?.stock
          ? {
              ...responseToken,
              stock: buildMarketStockTokenMetadata(
                responseToken.stock,
                responseStockId ?? stockId,
              ),
            }
          : undefined;
        const nextState: IStockTokenDetailFetchState = {
          scope: tokenDetailScope,
          token: responseStockToken,
          perpsInfo: responseToken?.stock
            ? response?.data?.perpsInfo
            : undefined,
          fetchedAt: Date.now(),
        };
        if (latestScopeRef.current === tokenDetailScope) {
          lastGoodTokenDetailRef.current = nextState;
        }
        return nextState;
      } catch {
        let lastGood = lastGoodTokenDetailRef.current;
        if (lastGood?.scope !== tokenDetailScope) {
          const cached = tokenDetailScope
            ? swrCacheUtils.getWithTimestamp<IStockTokenDetailFetchState>(
                swrKeys.swapStockTokenDetail({
                  tokenScope: tokenDetailScope,
                }),
              )
            : undefined;
          if (
            cached?.data?.scope === tokenDetailScope &&
            cached.data.fetchedAt
          ) {
            lastGood = cached.data;
            lastGoodTokenDetailRef.current = lastGood;
          }
        }
        if (
          lastGood?.scope === tokenDetailScope &&
          lastGood.fetchedAt &&
          getTtlNow(lastGood.fetchedAt) - lastGood.fetchedAt <=
            SWAP_STOCK_DETAIL_LAST_GOOD_TTL_MS
        ) {
          return lastGood;
        }
        return {
          scope: tokenDetailScope,
          token: undefined,
          perpsInfo: undefined,
          fallbackOfMountId: mountIdRef.current,
        };
      }
    },
    [
      isActive,
      token?.contractAddress,
      token?.networkId,
      tokenDetailScope,
      tokenKey,
      stockId,
    ],
    {
      initResult: EMPTY_STOCK_TOKEN_DETAIL_STATE,
      // Keep the interval identity stable so enabling a quote-driven detail
      // check starts immediately instead of preserving the old cadence.
      pollingInterval: SWAP_STOCK_DETAIL_POLLING_INTERVAL_MS,
      overrideIsFocused: () => isPolling,
      resumeOnEffectReconnect: true,
      swrKey:
        isActive && tokenDetailScope
          ? swrKeys.swapStockTokenDetail({
              tokenScope: tokenDetailScope,
            })
          : undefined,
      // Same rule as the market stock detail cache: only a payload that
      // actually carries a token may seed the next cold start. The empty
      // fallback a failed tick returns must stay in this mount.
      swrShouldPersist: (result) => Boolean(result?.token),
    },
  );
  useEffect(() => {
    // Inactive hooks do one guarded no-op when their identity changes, then
    // stop their polling chain entirely. Re-enabling is handled by the same
    // usePromiseResult dependency transition without a second manual run.
    setStopPolling(!isActive);
  }, [isActive, setStopPolling, tokenKey]);

  tickStockDetailTtlClock(ttlClockRef.current, {
    fetchedAt: tokenDetailState?.fetchedAt,
    isPolling,
    now: Date.now(),
  });
  const landed = isStockTokenDetailStateLanded({
    state: tokenDetailState,
    scope: tokenDetailScope,
    mountId: mountIdRef.current,
    ttlMs: SWAP_STOCK_DETAIL_LAST_GOOD_TTL_MS,
    now: getTtlNow(tokenDetailState?.fetchedAt),
  });
  const displayTokenDetail = getStockTokenDetailDisplaySeed({
    state: tokenDetailState,
    scope: tokenDetailScope,
  });

  return {
    displayTokenDetail,
    pending: Boolean(tokenDetailScope) && !landed,
    perpsInfo: landed ? tokenDetailState?.perpsInfo : undefined,
    tokenDetail: landed ? tokenDetailState?.token : undefined,
  };
}
