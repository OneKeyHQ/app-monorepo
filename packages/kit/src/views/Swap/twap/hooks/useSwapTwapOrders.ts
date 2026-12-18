import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSwapTwapOrdersAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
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
import {
  evaluateTwapNextPartWarning,
  getNextTwapWindowTime,
} from '../utils/twapDisplayUtils';

import type { ITwapNextPartWarning } from '../utils/twapDisplayUtils';

const TWAP_ORDERS_POLL_INTERVAL_MS = 15_000;
// Picks up an order placed on another device while this page stays open.
const TWAP_ORDERS_IDLE_POLL_INTERVAL_MS = 60_000;

type IOrderLoad =
  | { address: string; phase: 'cached'; orders: ISwapTwapLocalOrder[] }
  | { address: string; phase: 'local'; orders?: ISwapTwapLocalOrder[] }
  | { address: string; phase: 'ready' };

type IWalletRequests = {
  address: string;
  pending?: { recheck: boolean };
  // A pending or failed recheck doesn't replace the snapshot being displayed.
  snapshotId?: number;
};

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
  const walletRef = useRef<IWalletRequests | undefined>(undefined);
  const [recheckGeneration, setRecheckGeneration] = useState<number>();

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
        setFundingMap({});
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

      if (generation === walletRef.current?.snapshotId) {
        setFundingMap(Object.fromEntries(entries));
      }
    },
    [],
  );

  const refreshOrders = useCallback(
    async ({
      initial,
      onEntry,
      createdOrder,
    }: {
      initial?: boolean;
      onEntry?: boolean;
      createdOrder?: ISwapTwapLocalOrder;
    } = {}) => {
      const wallet = walletRef.current;
      if (!wallet) return [];
      const targetAddress = wallet.address;
      const owner = targetAddress.toLowerCase();
      if (createdOrder && createdOrder.userAddress.toLowerCase() !== owner) {
        return [];
      }
      requestIdRef.current += 1;
      const generation = requestIdRef.current;
      const isCurrent = () =>
        generation === requestIdRef.current && walletRef.current === wallet;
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
        wallet.snapshotId = undefined;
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

      const request = { recheck: false };
      wallet.pending = request;
      let refreshed: ISwapTwapLocalOrder[] | undefined;
      try {
        const result = onEntry
          ? await backgroundApiProxy.serviceSwap.refreshTwapOrders({
              ...scope,
              reportShared: true,
            })
          : await backgroundApiProxy.serviceSwap.refreshTwapOrders(scope);
        if (Array.isArray(result)) {
          refreshed = result;
        } else {
          request.recheck = true;
          refreshed = result.orders;
        }
      } catch {
        // Keep the scoped snapshot offline.
      }
      if (!isCurrent()) return [];
      wallet.pending = undefined;
      if (refreshed) {
        wallet.snapshotId = generation;
        setOrders(refreshed);
        setLoad({ address: owner, phase: 'ready' });
      } else if (initial) {
        setLoad({ address: owner, phase: 'local', orders: cached });
      }
      if (request.recheck) setRecheckGeneration(generation);
      if (!refreshed) return [];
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

  const [appVisible, setAppVisible] = useState(getCurrentVisibilityState);
  useEffect(() => {
    setAppVisible(getCurrentVisibilityState());
    // Desktop fullscreen resets the app state without losing focus.
    return onVisibilityStateChange(setAppVisible, {
      ignoreUnknownDesktopState: true,
    });
  }, []);

  const focusedAddress = enabled && isFocused ? userAddress : undefined;
  const watching = appVisible && watchForNewOrders;
  const previous = usePrevious({ focusedAddress, watching, refreshOrders });
  const needsInitialLoad =
    load?.address !== address || load?.phase === 'cached';

  useEffect(() => {
    walletRef.current = focusedAddress
      ? { address: focusedAddress }
      : undefined;
    return () => {
      walletRef.current = undefined;
      requestIdRef.current += 1;
    };
  }, [accountId, focusedAddress]);

  // Coalesce returns during our own fetch. Another list or detail screen can
  // also own the background fetch, so ask about reuse on entry, never on replay.
  useEffect(() => {
    if (!focusedAddress) return;
    if (
      previous?.focusedAddress !== focusedAddress ||
      previous.refreshOrders !== refreshOrders
    ) {
      void refreshOrders({ initial: needsInitialLoad, onEntry: true });
      return;
    }
    if (!watching) return;
    if (!previous.watching) {
      const request = walletRef.current?.pending;
      if (request) request.recheck = true;
      else if (!needsInitialLoad) void refreshOrders({ onEntry: true });
    } else if (
      recheckGeneration === requestIdRef.current &&
      !needsInitialLoad
    ) {
      void refreshOrders();
    }
  }, [
    focusedAddress,
    needsInitialLoad,
    previous,
    recheckGeneration,
    refreshOrders,
    watching,
  ]);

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
  } else if (watching) {
    pollIntervalMs = TWAP_ORDERS_IDLE_POLL_INTERVAL_MS;
  }

  useEffect(() => {
    if (!focusedAddress || !pollIntervalMs || needsInitialLoad) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        // A poll must not supersede an entry waiting for a shared snapshot.
        if (!walletRef.current?.pending) await refreshOrders();
        scheduleNext();
      }, pollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [focusedAddress, needsInitialLoad, pollIntervalMs, refreshOrders]);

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

  // Rows and funding deadlines advance together even when polling fails.
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    if (focusedAddress && watching) setNowMs(Date.now());
  }, [focusedAddress, watching]);
  useEffect(() => {
    // A blurred desktop window can still be on screen.
    if (!focusedAddress) return;
    const nextMs = getNextTwapWindowTime(openOrders, nowMs);
    if (!Number.isFinite(nextMs)) return;
    const timer = setTimeout(
      () => setNowMs(Date.now()),
      Math.min(Math.max(0, nextMs - Date.now()), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [focusedAddress, nowMs, openOrders]);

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
          nowMs,
        });
      }
    }
    return result;
  }, [getOrderFunding, nowMs, openOrders]);

  return {
    hasOrders: orders.length > 0,
    openOrders,
    historyOrders,
    nowMs,
    warningsByOrderId,
    getOrderFunding,
    loading,
    refreshOrders,
  };
}
