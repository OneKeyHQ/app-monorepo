import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useSwapTwapOrdersAtom,
  useSwapTwapOrdersLoadingAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  isSwapTwapOrderEnded,
  shouldListSwapTwapOrder,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { COMPOSABLE_COW_POLLER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import {
  EProtocolOfExchange,
  ESwapDirectionType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { evaluateTwapNextPartWarning } from '../utils/twapDisplayUtils';

import type { ITwapNextPartWarning } from '../utils/twapDisplayUtils';

const TWAP_ORDERS_POLL_INTERVAL_MS = 15_000;
// Picks up an order placed on another device while this page stays open.
const TWAP_ORDERS_IDLE_POLL_INTERVAL_MS = 60_000;

function buildOrderFundingKey(
  networkId: string,
  contractAddress: string,
  spenderAddress: string,
) {
  return `${networkId}__${contractAddress.toLowerCase()}__${spenderAddress.toLowerCase()}`;
}

export function useSwapTwapOrders({
  enabled = true,
  watchForNewOrders = true,
}: {
  enabled?: boolean;
  watchForNewOrders?: boolean;
} = {}) {
  const isFocused = useRouteIsFocused();
  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const userAddress = fromAddressInfo.address;
  const accountId = fromAddressInfo.accountInfo?.account?.id;

  const [orders, setOrders] = useSwapTwapOrdersAtom();
  const [loading, setLoading] = useSwapTwapOrdersLoadingAtom();
  const [fundingMap, setFundingMap] = useState<
    Record<string, { balance?: string; allowance?: string }>
  >({});

  const requestIdRef = useRef(0);
  const latestAddressRef = useRef(userAddress);
  latestAddressRef.current = userAddress;

  const refreshOpenOrderFunding = useCallback(
    async (
      currentOrders: ISwapTwapLocalOrder[],
      targetAddress: string,
      targetAccountId: string | undefined,
      generation: number,
    ) => {
      const openItems = currentOrders.filter(
        (order) =>
          !isSwapTwapOrderEnded(order.lastState?.status) && !order.cancelTxId,
      );
      if (!openItems.length) {
        if (generation === requestIdRef.current) {
          setFundingMap({});
        }
        return;
      }

      const uniqueTokens = new Map<
        string,
        {
          networkId: string;
          contractAddress: string;
          spenderAddress: string;
          isNative?: boolean;
        }
      >();
      for (const item of openItems) {
        const spenderAddress =
          item.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS;
        const key = buildOrderFundingKey(
          item.networkId,
          item.fromToken.contractAddress,
          spenderAddress,
        );
        if (!uniqueTokens.has(key)) {
          uniqueTokens.set(key, {
            networkId: item.networkId,
            contractAddress: item.fromToken.contractAddress,
            spenderAddress,
            isNative: item.fromToken.isNative,
          });
        }
      }

      const entries = await Promise.all(
        Array.from(uniqueTokens.entries()).map(async ([key, token]) => {
          const [tokenDetailsRes, allowanceRes] = await Promise.allSettled([
            backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: token.networkId,
              contractAddress: token.contractAddress,
              accountAddress: targetAddress,
              accountId: targetAccountId,
              protocol: EProtocolOfExchange.TWAP,
            }),
            token.isNative || !token.contractAddress
              ? Promise.resolve(undefined)
              : backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay({
                  networkId: token.networkId,
                  tokenAddress: token.contractAddress,
                  spenderAddress: token.spenderAddress,
                  walletAddress: targetAddress,
                  accountId: targetAccountId,
                  amount: '0',
                }),
          ]);

          const matchedToken =
            tokenDetailsRes.status === 'fulfilled'
              ? tokenDetailsRes.value?.find((candidate) =>
                  equalTokenNoCaseSensitive({
                    token1: candidate,
                    token2: {
                      networkId: token.networkId,
                      contractAddress: token.contractAddress,
                    },
                  }),
                )
              : undefined;
          const balance = matchedToken?.balanceParsed;
          const allowance =
            allowanceRes.status === 'fulfilled'
              ? allowanceRes.value?.approveAmounted
              : undefined;

          return [key, { balance, allowance }] as const;
        }),
      );

      if (
        generation === requestIdRef.current &&
        latestAddressRef.current?.toLowerCase() === targetAddress.toLowerCase()
      ) {
        setFundingMap(Object.fromEntries(entries));
      }
    },
    [],
  );

  const refreshOrders = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const targetAddress = latestAddressRef.current;
      requestIdRef.current += 1;
      const generation = requestIdRef.current;

      if (!targetAddress) {
        setOrders([]);
        setFundingMap({});
        setLoading(false);
        return [];
      }

      if (!silent) {
        setLoading(true);
      }

      try {
        const cached = await backgroundApiProxy.serviceSwap.getTwapOrders({
          userAddress: targetAddress,
        });
        if (
          generation === requestIdRef.current &&
          latestAddressRef.current?.toLowerCase() ===
            targetAddress.toLowerCase()
        ) {
          setOrders(cached.filter(shouldListSwapTwapOrder));
        }

        const refreshed =
          await backgroundApiProxy.serviceSwap.refreshTwapOrders({
            userAddress: targetAddress,
          });
        if (
          generation === requestIdRef.current &&
          latestAddressRef.current?.toLowerCase() ===
            targetAddress.toLowerCase()
        ) {
          setOrders(refreshed.filter(shouldListSwapTwapOrder));
          await refreshOpenOrderFunding(
            refreshed,
            targetAddress,
            accountId,
            generation,
          );
        }
        return refreshed;
      } catch {
        // Keep last loaded orders when a transient state poll fails.
        return [];
      } finally {
        if (generation === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [accountId, refreshOpenOrderFunding, setLoading, setOrders],
  );

  useEffect(() => {
    if (!enabled) return;
    if (!userAddress) {
      requestIdRef.current += 1;
      setOrders([]);
      setFundingMap({});
      setLoading(false);
      return;
    }
    void refreshOrders();
  }, [enabled, refreshOrders, setLoading, setOrders, userAddress]);

  const hasOpenOrders = useMemo(
    () =>
      orders.some((order) => !isSwapTwapOrderEnded(order.lastState?.status)),
    [orders],
  );

  let pollIntervalMs: number | undefined;
  if (hasOpenOrders) {
    pollIntervalMs = TWAP_ORDERS_POLL_INTERVAL_MS;
  } else if (watchForNewOrders) {
    pollIntervalMs = TWAP_ORDERS_IDLE_POLL_INTERVAL_MS;
  }

  useEffect(() => {
    if (!enabled || !isFocused || !userAddress || !pollIntervalMs) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        await refreshOrders({ silent: true });
        scheduleNext();
      }, pollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, isFocused, pollIntervalMs, refreshOrders, userAddress]);

  // Coming back to the page or the app should not wait for the next poll.
  const canRefetch = enabled && watchForNewOrders && Boolean(userAddress);
  const refetchSilently = useCallback(() => {
    void refreshOrders({ silent: true });
  }, [refreshOrders]);
  const wasFocusedRef = useRef(isFocused);
  useEffect(() => {
    const regainedFocus = isFocused && !wasFocusedRef.current;
    wasFocusedRef.current = isFocused;
    if (canRefetch && regainedFocus) {
      refetchSilently();
    }
  }, [canRefetch, isFocused, refetchSilently]);
  const appStateHandlers = useMemo(
    () => ({ onActiveFromBlur: refetchSilently }),
    [refetchSilently],
  );
  useHandleAppStateActive(
    canRefetch ? refetchSilently : undefined,
    canRefetch ? appStateHandlers : undefined,
  );

  const openOrders = useMemo(
    () =>
      orders.filter((order) => !isSwapTwapOrderEnded(order.lastState?.status)),
    [orders],
  );

  const historyOrders = useMemo(
    () =>
      orders.filter((order) => isSwapTwapOrderEnded(order.lastState?.status)),
    [orders],
  );

  const warningsByOrderId = useMemo(() => {
    const result: Record<string, ITwapNextPartWarning | undefined> = {};
    for (const order of openOrders) {
      const key = buildOrderFundingKey(
        order.networkId,
        order.fromToken.contractAddress,
        order.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS,
      );
      const funding = fundingMap[key];
      result[order.id] = evaluateTwapNextPartWarning({
        order,
        walletBalance: funding?.balance,
        allowance: funding?.allowance,
      });
    }
    return result;
  }, [fundingMap, openOrders]);

  return {
    orders,
    openOrders,
    historyOrders,
    warningsByOrderId,
    loading,
    refreshOrders,
  };
}
