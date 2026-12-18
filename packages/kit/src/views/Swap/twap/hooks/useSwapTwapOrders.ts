import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSwapTwapOrdersAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { isAppVisible } from '@onekeyhq/shared/src/utils/appVisibility';
import {
  getSwapTwapOrderRetainedAllowance,
  isSwapTwapOrderEnded,
  shouldListSwapTwapOrder,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { COMPOSABLE_COW_POLLER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderFunding,
} from '@onekeyhq/shared/types/swap/twapTypes';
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

type IOrderLoad =
  | { address: string; phase: 'cached'; orders: ISwapTwapLocalOrder[] }
  | { address: string; phase: 'local'; orders?: ISwapTwapLocalOrder[] }
  | { address: string; phase: 'ready' };

function buildOrderFundingKey(order: ISwapTwapLocalOrder) {
  const spender = order.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS;
  return [
    order.userAddress.toLowerCase(),
    order.networkId,
    order.fromToken.contractAddress.toLowerCase(),
    spender.toLowerCase(),
  ].join('__');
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

  const [lastOrders, setOrders] = useSwapTwapOrdersAtom();
  // The store outlives the TWAP tab. Only this visit can validate its open rows.
  const [load, setLoad] = useState<IOrderLoad>();
  const address = userAddress?.toLowerCase();
  const snapshot =
    load?.phase === 'ready' ? lastOrders : (load?.orders ?? lastOrders);
  const orders = useMemo(
    () =>
      enabled && address
        ? snapshot.filter(
            (order) =>
              order.userAddress.toLowerCase() === address &&
              shouldListSwapTwapOrder(order),
          )
        : [],
    [address, enabled, snapshot],
  );
  const [fundingMap, setFundingMap] = useState<
    Record<string, Omit<ISwapTwapOrderFunding, 'retainedAllowance'>>
  >({});

  const requestIdRef = useRef(0);
  const latestAddressRef = useRef<string | undefined>(undefined);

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
        const key = buildOrderFundingKey(item);
        if (!uniqueTokens.has(key)) {
          uniqueTokens.set(key, {
            networkId: item.networkId,
            contractAddress: item.fromToken.contractAddress,
            spenderAddress:
              item.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS,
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
    async ({
      initial,
      createdOrder,
    }: { initial?: boolean; createdOrder?: ISwapTwapLocalOrder } = {}) => {
      const targetAddress = latestAddressRef.current;
      if (!targetAddress) return [];
      const owner = targetAddress.toLowerCase();
      if (createdOrder && createdOrder.userAddress.toLowerCase() !== owner) {
        return [];
      }
      requestIdRef.current += 1;
      const generation = requestIdRef.current;
      const isCurrent = () =>
        generation === requestIdRef.current &&
        latestAddressRef.current?.toLowerCase() === owner;
      const scope = { userAddress: targetAddress };
      let cached: ISwapTwapLocalOrder[] | undefined;

      if (initial) {
        // Keep the local seed private: a second list can share this store.
        cached = await backgroundApiProxy.serviceSwap
          .getTwapOrders(scope)
          .catch(() => undefined);
        if (!isCurrent()) return [];
        if (cached) {
          setLoad({ address: owner, phase: 'cached', orders: cached });
        }
      } else if (createdOrder) {
        const withCreated = (previous: ISwapTwapLocalOrder[]) => [
          createdOrder,
          ...previous.filter((item) => item.id !== createdOrder.id),
        ];
        setOrders(withCreated);
        // A broadcast confirms the new row, not the rest of a pending snapshot.
        setLoad((current) => {
          if (current?.phase === 'ready') return current;
          const previous = current?.orders ?? [];
          const visible =
            current?.phase === 'cached'
              ? previous.filter((item) =>
                  isSwapTwapOrderEnded(item.lastState?.status),
                )
              : previous;
          return {
            address: owner,
            phase: 'local',
            orders: withCreated(visible),
          };
        });
      }

      let refreshed: ISwapTwapLocalOrder[];
      try {
        refreshed =
          await backgroundApiProxy.serviceSwap.refreshTwapOrders(scope);
      } catch {
        // An offline list can still use its scoped snapshot and retry open orders.
        if (initial && isCurrent()) {
          setLoad({ address: owner, phase: 'local', orders: cached });
        }
        return [];
      }
      if (!isCurrent()) return [];
      setOrders(refreshed);
      setLoad({ address: owner, phase: 'ready' });
      await refreshOpenOrderFunding(
        refreshed,
        targetAddress,
        accountId,
        generation,
      );
      return refreshed;
    },
    [accountId, refreshOpenOrderFunding, setOrders],
  );

  // A detail modal pauses polling, but it doesn't invalidate this wallet's rows.
  useEffect(() => {
    setLoad(undefined);
    setFundingMap({});
  }, [address, enabled]);

  // Read the current phase on focus without restarting requests when they settle.
  const needsInitialLoad =
    load?.address !== address || load?.phase === 'cached';
  const initialLoadRef = useRef(needsInitialLoad);
  useEffect(() => {
    initialLoadRef.current = needsInitialLoad;
  }, [needsInitialLoad]);

  useEffect(() => {
    if (enabled && isFocused && userAddress) {
      latestAddressRef.current = userAddress;
      void refreshOrders({ initial: initialLoadRef.current });
    }
    return () => {
      latestAddressRef.current = undefined;
      requestIdRef.current += 1;
    };
  }, [enabled, isFocused, refreshOrders, userAddress]);

  const hasOpenOrders = useMemo(
    () =>
      orders.some((order) => !isSwapTwapOrderEnded(order.lastState?.status)),
    [orders],
  );
  // History-only snapshots already have a stable empty open tab.
  const loading = Boolean(
    enabled && address && (!orders.length || hasOpenOrders) && needsInitialLoad,
  );

  let pollIntervalMs: number | undefined;
  if (hasOpenOrders) {
    pollIntervalMs = TWAP_ORDERS_POLL_INTERVAL_MS;
  } else if (watchForNewOrders) {
    pollIntervalMs = TWAP_ORDERS_IDLE_POLL_INTERVAL_MS;
  }

  useEffect(() => {
    if (!enabled || !isFocused || !userAddress || !pollIntervalMs || loading) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        // Looking for new orders waits until the app is seen again, which
        // reloads them at once.
        if (hasOpenOrders || isAppVisible()) {
          await refreshOrders();
        }
        scheduleNext();
      }, pollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    enabled,
    hasOpenOrders,
    isFocused,
    loading,
    pollIntervalMs,
    refreshOrders,
    userAddress,
  ]);

  // Coming back to the app should not wait for the next poll. Coming back to
  // the page already reloads through the focus effect above.
  const canRefetch = enabled && watchForNewOrders && Boolean(userAddress);
  const refetchSilently = useCallback(() => {
    // The first load is still on its way and falls back to local rows itself.
    if (initialLoadRef.current) return;
    void refreshOrders();
  }, [refreshOrders]);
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
      loading
        ? []
        : orders.filter(
            (order) => !isSwapTwapOrderEnded(order.lastState?.status),
          ),
    [orders, loading],
  );

  const historyOrders = useMemo(
    () =>
      orders.filter((order) => isSwapTwapOrderEnded(order.lastState?.status)),
    [orders],
  );

  const getOrderFunding = useCallback(
    (order: ISwapTwapLocalOrder) => {
      if (
        order.userAddress.toLowerCase() !== address ||
        order.cancelTxId ||
        isSwapTwapOrderEnded(order.lastState?.status)
      ) {
        return undefined;
      }
      const funding = fundingMap[buildOrderFundingKey(order)];
      if (!funding) return undefined;
      // Balances are shared per token, but the retained amount excludes this
      // order. Even orders hidden from the list can still need allowance.
      return {
        ...funding,
        retainedAllowance: getSwapTwapOrderRetainedAllowance(order, snapshot),
      };
    },
    [address, fundingMap, snapshot],
  );

  const warningsByOrderId = useMemo(() => {
    const result: Record<string, ITwapNextPartWarning | undefined> = {};
    for (const order of openOrders) {
      const funding = getOrderFunding(order);
      if (funding) {
        result[order.id] = evaluateTwapNextPartWarning({
          order,
          walletBalance: funding.balance,
          allowance: funding.allowance,
          retainedAllowance: funding.retainedAllowance,
        });
      }
    }
    return result;
  }, [getOrderFunding, openOrders]);

  return {
    hasOrders: orders.length > 0,
    openOrders,
    historyOrders,
    warningsByOrderId,
    getOrderFunding,
    loading,
    refreshOrders,
  };
}
