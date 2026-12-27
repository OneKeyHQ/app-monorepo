import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useAccountSelectorStorageInitDoneAtom,
  useActiveAccount,
  useIsAccountSelectorActiveAccountInitDone,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useSwapTwapOrdersAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  getSwapTwapOrderRetainedAllowance,
  isSwapTwapHistoryOrder,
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

export function getTwapOrderSpender(order: ISwapTwapLocalOrder) {
  return order.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS;
}

export function fetchTwapOrderFunding(
  order: ISwapTwapLocalOrder,
  accountId?: string,
  address = order.userAddress,
) {
  return Promise.allSettled([
    backgroundApiProxy.serviceSwap
      .fetchSwapTokenDetails({
        networkId: order.networkId,
        contractAddress: order.fromToken.contractAddress,
        accountAddress: address,
        accountId,
        protocol: EProtocolOfExchange.TWAP,
        currency: USD_CURRENCY_ID,
      })
      .then((tokens) =>
        tokens?.find(
          (token) =>
            token.decimals === order.fromToken.decimals &&
            equalTokenNoCaseSensitive({
              token1: token,
              token2: order.fromToken,
            }),
        ),
      ),
    order.fromToken.isNative || !order.fromToken.contractAddress
      ? Promise.resolve(undefined)
      : backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay({
          networkId: order.networkId,
          tokenAddress: order.fromToken.contractAddress,
          spenderAddress: getTwapOrderSpender(order),
          walletAddress: address,
          accountId,
          amount: '0',
        }),
  ]);
}

function buildOrderFundingKey(order: ISwapTwapLocalOrder) {
  return [
    order.userAddress.toLowerCase(),
    order.networkId,
    order.fromToken.contractAddress.toLowerCase(),
    order.fromToken.decimals,
    getTwapOrderSpender(order).toLowerCase(),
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
  // Compare the unfiltered selector first. A standalone non-EVM account
  // has no TWAP address even while a new EVM selection is catching up.
  const [storageReady] = useAccountSelectorStorageInitDoneAtom();
  const activeReady = useIsAccountSelectorActiveAccountInitDone(0);
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { activeAccount } = useActiveAccount({ num: 0 });
  const selectedId =
    selectedAccount.indexedAccountId || selectedAccount.othersWalletAccountId;
  const activeId = selectedAccount.indexedAccountId
    ? activeAccount.indexedAccount?.id
    : (activeAccount.account?.id ?? activeAccount.dbAccount?.id);
  const selectedEvmDeriveType =
    selectedAccount.indexedAccountId &&
    networkUtils.isEvmNetwork({ networkId: selectedAccount.networkId })
      ? selectedAccount.deriveType
      : undefined;
  const selectionPending =
    !storageReady ||
    !activeReady ||
    Boolean(
      selectedId &&
      (selectedId !== activeId ||
        !activeAccount.ready ||
        (selectedAccount.networkId &&
          activeAccount.network?.id &&
          selectedAccount.networkId !== activeAccount.network.id) ||
        (selectedEvmDeriveType &&
          selectedEvmDeriveType !== activeAccount.deriveType)),
    );
  const orderAccount = useSwapAddressInfo(ESwapDirectionType.FROM, {
    networkScope: enabled ? 'twapOrders' : 'trade',
    twapSelectionPending: enabled && (selectionPending || !selectedId),
    twapSelectedNetworkId: selectedAccount.networkId,
  });
  const account = orderAccount.accountInfo?.account;
  const resolvedId = selectedAccount.indexedAccountId
    ? account?.indexedAccountId
    : account?.id;
  const staleAccount =
    account &&
    (selectedId !== resolvedId ||
      (selectedEvmDeriveType &&
        selectedEvmDeriveType !== orderAccount.deriveType));
  const ownerPending =
    selectionPending ||
    Boolean(
      selectedId && (orderAccount.isAccountLookupPending || staleAccount),
    );
  const userAddress =
    selectedId && account && !ownerPending ? orderAccount.address : undefined;
  const accountId = account?.id;
  const retryOwner =
    enabled && isFocused && selectedId && !ownerPending
      ? orderAccount.retryAccountLookup
      : undefined;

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
        (order) => !isSwapTwapHistoryOrder(order) && !order.cancelTxId,
      );
      if (!openItems.length) {
        if (generation === requestIdRef.current) {
          setFundingMap({});
        }
        return;
      }

      const uniqueOrders = new Map(
        openItems.map((order) => [buildOrderFundingKey(order), order]),
      );
      const entries = await Promise.all(
        Array.from(uniqueOrders, async ([key, order]) => {
          const [tokenRes, allowanceRes] = await fetchTwapOrderFunding(
            order,
            targetAccountId,
            targetAddress,
          );
          const token =
            tokenRes.status === 'fulfilled' ? tokenRes.value : undefined;
          const allowance =
            allowanceRes.status === 'fulfilled'
              ? allowanceRes.value?.approveAmounted
              : undefined;

          return [
            key,
            {
              balance: token?.balanceParsed,
              balanceDecimals: token?.decimals,
              price: token?.price,
              allowance,
            },
          ] as const;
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
      if (!targetAddress) {
        if (!createdOrder) retryOwner?.();
        return [];
      }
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
    [accountId, refreshOpenOrderFunding, retryOwner, setOrders],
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
    latestAddressRef.current = focusedAddress;
    return () => {
      latestAddressRef.current = undefined;
      requestIdRef.current += 1;
    };
  }, [focusedAddress]);

  // Route focus owns the initial load and its offline fallback. Entering the
  // TWAP tab or returning to the window only refreshes a settled wallet.
  useEffect(() => {
    if (!focusedAddress) return;
    if (
      previous?.focusedAddress !== focusedAddress ||
      previous.refreshOrders !== refreshOrders
    ) {
      void refreshOrders({ initial: needsInitialLoad });
    } else if (watching && !previous.watching && !needsInitialLoad) {
      void refreshOrders();
    }
  }, [focusedAddress, needsInitialLoad, previous, refreshOrders, watching]);

  const hasOpenOrders = useMemo(
    () =>
      orders.some(
        (order) =>
          !isSwapTwapOrderEnded(order.lastState?.status) ||
          Boolean(order.swapOrderId && order.cancelTxId && !order.manualCancel),
      ),
    [orders],
  );
  // History-only snapshots already have a stable empty open tab.
  const loading = Boolean(
    enabled &&
    (ownerPending ||
      (address && (!orders.length || hasOpenOrders) && needsInitialLoad)),
  );

  let pollIntervalMs: number | undefined;
  if (hasOpenOrders) {
    pollIntervalMs = TWAP_ORDERS_POLL_INTERVAL_MS;
  } else if (watching) {
    pollIntervalMs = TWAP_ORDERS_IDLE_POLL_INTERVAL_MS;
  }

  useEffect(() => {
    if (
      !pollIntervalMs ||
      (!retryOwner && (!focusedAddress || needsInitialLoad))
    ) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        await refreshOrders();
        scheduleNext();
      }, pollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    focusedAddress,
    needsInitialLoad,
    pollIntervalMs,
    refreshOrders,
    retryOwner,
  ]);

  const openOrders = useMemo(
    () =>
      loading ? [] : orders.filter((order) => !isSwapTwapHistoryOrder(order)),
    [orders, loading],
  );

  const historyOrders = useMemo(
    () => orders.filter(isSwapTwapHistoryOrder),
    [orders],
  );

  const getOrderFunding = useCallback(
    (order: ISwapTwapLocalOrder) => {
      if (
        order.userAddress.toLowerCase() !== address ||
        order.cancelTxId ||
        isSwapTwapHistoryOrder(order)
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

  // An empty offline seed cannot confirm that the wallet has no orders.
  const retryEmptyLoad = useCallback(() => {
    if (!address || latestAddressRef.current?.toLowerCase() !== address) return;
    setLoad({ address, phase: 'cached', orders: [] });
    void refreshOrders({ initial: true });
  }, [address, refreshOrders]);
  const emptyOffline =
    focusedAddress &&
    load?.address === address &&
    load?.phase === 'local' &&
    !orders.length;
  const onRetry = retryOwner ?? (emptyOffline ? retryEmptyLoad : undefined);

  return {
    onRetry,
    openOrders,
    historyOrders,
    nowMs,
    warningsByOrderId,
    getOrderFunding,
    loading,
    refreshOrders,
  };
}
