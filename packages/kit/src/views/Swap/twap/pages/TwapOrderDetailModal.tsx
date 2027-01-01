import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  DialogContainer,
  Divider,
  Icon,
  Notice,
  Page,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useSwapNetworksAtom,
  useSwapTwapOrdersAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getSwapTwapOrderRetainedAllowance,
  getTwapExplorerUrl,
  isSwapTwapCancelling,
  isSwapTwapOrderEnded,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { isSwapTwapSupportedNetwork } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderFunding,
  ISwapTwapOrderPart,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapStockIncomingFunds,
  useSwapStockIncomingFunds,
} from '../../components/SwapStockIncomingFunds';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapDepositEntryPress } from '../../hooks/useSwapDepositEntry';
import { useSwapStockFundingAccount } from '../../hooks/useSwapStockFundedNetworks';
import { useSwapStockTopUpSourcePrewarm } from '../../hooks/useSwapStockTopUp';
import { SwapHistoryFooter } from '../../pages/modal/SwapHistoryFooter';
import { SwapProviderMirror } from '../../pages/SwapProviderMirror';
import { safelyLogSwapEvent } from '../../utils/safelyLogSwapEvent';
import { buildTwapOrderTradeAgainParams } from '../../utils/swapHistoryTradeAgain';
import { buildSwapTwapTopUpRequest } from '../../utils/swapStockFundingEntryUtils';
import { TwapOrderExplorerButton } from '../components/TwapOrderExplorerButton';
import { TwapOrderStatsCard } from '../components/TwapOrderStatsCard';
import { TwapOrderSummary } from '../components/TwapOrderSummary';
import { TwapCancelDialog } from '../dialogs/TwapCancelDialog';
import {
  fetchTwapOrderFunding,
  getTwapOrderSpender,
} from '../hooks/useSwapTwapOrders';
import { logTwapOrderAction } from '../utils/twapAnalytics';
import {
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  evaluateTwapNextPartWarning,
  formatTwapAtomAmount,
  formatTwapNextPartWarning,
  formatTwapPartTimes,
  getNextTwapWindowTime,
  getTwapBalanceAtoms,
  getTwapDisplayProgress,
  getTwapPartDisplayStatus,
  getTwapPartStatusBadgeConfig,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

import type { RouteProp } from '@react-navigation/core';

const DETAIL_POLL_MS = 15_000;

function getOrderHash(order: ISwapTwapLocalOrder) {
  return order.cowTwapHash || order.lastState?.singleOrderHash;
}

function hasCancelEvidence(order: ISwapTwapLocalOrder) {
  if (order.accountId && order.twapSalt && order.twapStaticInput) return true;
  return (
    Boolean(getOrderHash(order)) && /^0x[0-9a-fA-F]{64}$/.test(order.createTxId)
  );
}

function TwapOrderDetailContent({
  orderId,
  initialOrder,
  analyticsSource,
  initialFunding,
  onViewHistory,
  onTradeAgain,
  canTradeAgain,
}: {
  orderId: string;
  initialOrder?: ISwapTwapLocalOrder;
  analyticsSource: IModalSwapParamList[EModalSwapRoutes.TwapOrderDetail]['analyticsSource'];
  initialFunding?: ISwapTwapOrderFunding;
  onViewHistory?: () => void;
  onTradeAgain?: (order: ISwapTwapLocalOrder) => void;
  canTradeAgain: boolean;
}) {
  const intl = useIntl();
  const { sm } = useMedia();
  const navigation = useAppNavigation();
  const routeNavigation = useNavigation();
  const isFocused = useRouteIsFocused();
  const [swapNetworks] = useSwapNetworksAtom();
  const [, setListOrders] = useSwapTwapOrdersAtom();
  const [cancelOpen, setCancelOpen] = useState(false);
  // Submission is recorded in the background before the detail view reads it.
  // Only an applied order snapshot can release this guard, even after dismissal.
  const [awaitingCancelSync, setAwaitingCancelSync] = useState(false);
  const [order, setOrder] = useState<ISwapTwapLocalOrder | undefined>(
    initialOrder,
  );
  const applyOrder = useCallback(
    (updated: ISwapTwapLocalOrder) => {
      setOrder((prev) => (isEqual(prev, updated) ? prev : updated));
      setAwaitingCancelSync(false);
      // The list may resume offline after Done. Only update the opened row.
      setListOrders((rows) =>
        rows.map((row) => (row.id === updated.id ? updated : row)),
      );
    },
    [setListOrders],
  );

  // A missing row must not switch subsequent polls to the Swap form payer.
  const orderOwner = order ?? initialOrder;
  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM, {
    networkScope: 'twapOrders',
    twapOrder: orderOwner,
  });
  const [allOrders, setAllOrders] = useState<ISwapTwapLocalOrder[]>();
  const [funding, setFunding] = useState<{
    balance?: string;
    decimals?: number;
    price?: string;
    awaitingBalance?: boolean;
  }>({
    balance: initialFunding?.balance,
    price: initialFunding?.price,
    decimals:
      initialFunding?.balanceDecimals ??
      (initialOrder?.accountId ? initialOrder.fromToken.decimals : undefined),
  });
  const walletBalance =
    funding.decimals === order?.fromToken.decimals
      ? funding.balance
      : undefined;
  const [allowanceCheck, setAllowanceCheck] = useState<{
    spender: string;
    value?: string;
  }>();
  const spender = order && getTwapOrderSpender(order);
  const allowance =
    allowanceCheck?.spender === spender ? allowanceCheck?.value : undefined;
  const [approvingNextPart, setApprovingNextPart] = useState(false);
  const [verifiedSellToken, setVerifiedSellToken] = useState<{
    orderId: string;
    contractAddress: string;
    decimals: number;
  }>();
  const [loadPhase, setLoadPhase] = useState<'loading' | 'ready' | 'failed'>(
    initialOrder?.lastState?.parts.length ? 'ready' : 'loading',
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const resolvedAccountId =
    orderOwner?.accountId ?? fromAddressInfo.accountInfo?.account?.id ?? '';

  const requestIdRef = useRef(0);

  const loadOrderData = useCallback(async (): Promise<boolean> => {
    const targetAddress = orderOwner?.userAddress ?? fromAddressInfo.address;
    if (!targetAddress) {
      setLoadPhase('failed');
      return false;
    }

    requestIdRef.current += 1;
    const generation = requestIdRef.current;
    setLoadPhase('loading');

    try {
      const localOrders = await backgroundApiProxy.serviceSwap.getTwapOrders({
        userAddress: targetAddress,
      });
      if (generation !== requestIdRef.current) return true;
      const matchedLocal = localOrders.find((item) => item.id === orderId);
      if (matchedLocal) applyOrder(matchedLocal);

      // New broadcasts still need list reconciliation until the order is indexed.
      // A legacy row may also need discovery before we know its hash.
      let target = matchedLocal ?? initialOrder;
      let refreshedOrders = localOrders;
      const needsList = !target?.lastState || !getOrderHash(target);
      if (needsList) {
        refreshedOrders =
          await backgroundApiProxy.serviceSwap.refreshTwapOrders({
            userAddress: targetAddress,
          });
        if (generation !== requestIdRef.current) return true;
        target = refreshedOrders.find((item) => item.id === orderId);
        if (target) applyOrder(target);
      }
      const cowTwapHash = target && getOrderHash(target);
      let detailFailed = false;
      if (target?.lastState && cowTwapHash) {
        const scope = {
          userAddress: targetAddress,
          networkId: target.networkId,
        };
        try {
          refreshedOrders =
            await backgroundApiProxy.serviceSwap.refreshTwapOrders({
              ...scope,
              cowTwapHash,
            });
        } catch (error) {
          if (generation !== requestIdRef.current) return true;
          if (isSwapTwapOrderEnded(target.lastState.status)) throw error;
          // An unavailable detail must not block cancellation or funding updates.
          detailFailed = true;
          if (!needsList) {
            refreshedOrders =
              await backgroundApiProxy.serviceSwap.refreshTwapOrders(scope);
          }
        }
      }
      if (generation !== requestIdRef.current) return true;
      const foundOrder = refreshedOrders.find((item) => item.id === orderId);
      if (foundOrder) {
        let currentOrder = foundOrder;
        const hasLocalProvenance = Boolean(
          currentOrder.accountId &&
          currentOrder.twapSalt &&
          currentOrder.twapStaticInput,
        );
        if (!hasLocalProvenance) {
          if (
            typeof backgroundApiProxy.serviceSwap.verifyTwapOrderSellToken ===
            'function'
          ) {
            try {
              const verified =
                await backgroundApiProxy.serviceSwap.verifyTwapOrderSellToken(
                  currentOrder,
                );
              if (generation !== requestIdRef.current) return true;
              const nextDecimals = verified.decimals;
              const nextAllowanceTarget =
                verified.allowanceTarget ?? currentOrder.allowanceTarget;
              if (
                nextDecimals !== currentOrder.fromToken.decimals ||
                nextAllowanceTarget !== currentOrder.allowanceTarget
              ) {
                const shift = currentOrder.fromToken.decimals - nextDecimals;
                currentOrder = {
                  ...currentOrder,
                  allowanceTarget: nextAllowanceTarget,
                  fromToken: {
                    ...currentOrder.fromToken,
                    decimals: nextDecimals,
                  },
                  fromTokenAmount:
                    shift === 0
                      ? currentOrder.fromTokenAmount
                      : new BigNumber(currentOrder.fromTokenAmount)
                          .shiftedBy(shift)
                          .toFixed(),
                };
              }
              setVerifiedSellToken({
                orderId: currentOrder.id,
                contractAddress: verified.contractAddress,
                decimals: verified.decimals,
              });
            } catch {
              if (generation !== requestIdRef.current) return true;
              setVerifiedSellToken((prev) =>
                prev?.orderId === currentOrder.id ? undefined : prev,
              );
            }
          } else {
            setVerifiedSellToken((prev) =>
              prev?.orderId === currentOrder.id ? undefined : prev,
            );
          }
        }
        setAllOrders(
          refreshedOrders.map((item) =>
            item.id === currentOrder.id ? currentOrder : item,
          ),
        );
        applyOrder(currentOrder);
        setLoadPhase(
          detailFailed ||
            (currentOrder.lastState && !currentOrder.lastState.parts.length)
            ? 'failed'
            : 'ready',
        );
        if (isSwapTwapCancelling(currentOrder)) return !detailFailed;
        const [tokenRes, allowanceRes] = await fetchTwapOrderFunding(
          currentOrder,
          resolvedAccountId || undefined,
        );
        if (generation !== requestIdRef.current) return true;
        const token =
          tokenRes.status === 'fulfilled' ? tokenRes.value : undefined;
        if (token && getTwapBalanceAtoms(token.balanceParsed, token.decimals)) {
          setFunding({
            balance: token.balanceParsed,
            decimals: token.decimals,
            price: token.price,
            awaitingBalance: false,
          });
        }
        if (allowanceRes.status === 'fulfilled') {
          setAllowanceCheck({
            spender: getTwapOrderSpender(currentOrder),
            value: allowanceRes.value?.approveAmounted,
          });
        }
        return !detailFailed;
      }
      setOrder(undefined);
      setLoadPhase('failed');
      return false;
    } catch (err) {
      const errorClass =
        err instanceof Error ? err.name || 'Error' : typeof err;
      defaultLogger.app.error.log(
        `[twap-detail] stage=load outcome=failed errorClass=${errorClass}`,
      );
      if (generation === requestIdRef.current) {
        setLoadPhase('failed');
      }
      return false;
    }
  }, [
    applyOrder,
    fromAddressInfo.address,
    initialOrder,
    orderOwner?.userAddress,
    orderId,
    resolvedAccountId,
  ]);

  useEffect(() => {
    void loadOrderData();
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadOrderData]);

  const effectiveState = useMemo(
    () => (order ? resolveTwapEffectiveOrderState(order) : undefined),
    [order],
  );

  const isEnded = useMemo(
    () =>
      Boolean(effectiveState && isSwapTwapOrderEnded(effectiveState.status)),
    [effectiveState],
  );
  const isCancelPending =
    !isEnded &&
    (awaitingCancelSync || Boolean(order && isSwapTwapCancelling(order)));

  // Restart polling at submission even if an earlier funding read is stuck.
  // Indexed orders may still need the cancellation result after settlement.
  const waitingForCancel =
    !order?.manualCancel &&
    (isCancelPending || Boolean(order?.cancelTxId && order.swapOrderId));
  useEffect(() => {
    if (!isFocused || (isEnded && !waitingForCancel)) return;
    const delay = waitingForCancel && !isEnded ? 3000 : DETAIL_POLL_MS;
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      pollTimer = setTimeout(async () => {
        const ok = await loadOrderData();
        scheduleNext(ok ? delay : DETAIL_POLL_MS * 2);
      }, delayMs);
    };
    scheduleNext(delay);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [isEnded, isFocused, loadOrderData, waitingForCancel]);

  useEffect(() => {
    if (!isFocused || isEnded || !order) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const nextWindow = getNextTwapWindowTime([order], now);
      timer = setTimeout(tick, Math.min(10_000, nextWindow - now));
    };
    tick();
    return () => clearTimeout(timer);
  }, [isEnded, isFocused, order]);

  const progress = useMemo(
    () =>
      effectiveState
        ? getTwapDisplayProgress(effectiveState, nowMs)
        : undefined,
    [effectiveState, nowMs],
  );
  const isCreatePending =
    !order?.everActiveOnChain &&
    order?.createTxStatus === ESwapTxHistoryStatus.PENDING;
  const canCancel = Boolean(
    order &&
    order.id === orderId &&
    order.networkId &&
    order.userAddress &&
    resolvedAccountId &&
    !isEnded &&
    !isCancelPending &&
    !isCreatePending &&
    progress &&
    progress.remainingParts > 0 &&
    hasCancelEvidence(order),
  );

  const retainedAllowance = useMemo(
    () =>
      order && allOrders
        ? getSwapTwapOrderRetainedAllowance(order, allOrders)
        : '0',
    [allOrders, order],
  );

  // List data can show a warning, but only a detail check can enable approval.
  const displayAllowance =
    !allowanceCheck &&
    initialOrder &&
    getTwapOrderSpender(initialOrder) === spender
      ? initialFunding?.allowance
      : allowance;
  const displayRetainedAllowance =
    !allOrders && initialFunding
      ? initialFunding.retainedAllowance
      : retainedAllowance;
  const getWarning = useCallback(
    (time: number) =>
      order && !isCancelPending
        ? evaluateTwapNextPartWarning({
            order,
            walletBalance,
            allowance: displayAllowance,
            retainedAllowance: displayRetainedAllowance,
            nowMs: time,
          })
        : undefined,
    [
      displayAllowance,
      displayRetainedAllowance,
      isCancelPending,
      order,
      walletBalance,
    ],
  );
  const nextPartWarning = useMemo(() => getWarning(nowMs), [getWarning, nowMs]);
  const seenDetail = useRef(false);
  const seenWarnings = useRef(new Set<'balance' | 'allowance'>());
  useEffect(() => {
    if (!isFocused || !order || !effectiveState || !progress) return;
    const { networkId } = order;
    if (!seenDetail.current) {
      seenDetail.current = true;
      logTwapOrderAction({
        action: 'detail',
        source: analyticsSource ?? 'unknown',
        tab: isEnded || order.manualCancel ? 'history' : 'open',
        networkId,
        orderStatus: effectiveState.status,
      });
    }
    if (
      !isEnded &&
      nextPartWarning &&
      !seenWarnings.current.has(nextPartWarning.kind)
    ) {
      seenWarnings.current.add(nextPartWarning.kind);
      logTwapOrderAction({
        action: 'warning',
        networkId,
        reason:
          nextPartWarning.kind === 'balance'
            ? 'insufficient balance'
            : nextPartWarning.kind,
      });
    }
  }, [
    analyticsSource,
    effectiveState,
    isEnded,
    isFocused,
    nextPartWarning,
    order,
    progress,
  ]);

  const { funds, onOpen } = useSwapStockIncomingFunds({
    token: isEnded || isCancelPending ? undefined : order?.fromToken,
    receiverAddress: order?.userAddress,
  });
  const arrivals = funds?.arrivedKeys;
  const previousArrivals = usePrevious(arrivals);
  const firstSeen = useMemo(
    () => arrivals?.filter((key) => !previousArrivals?.includes(key)),
    [arrivals, previousArrivals],
  );
  useEffect(() => {
    if (!firstSeen?.length) return;
    // The transfer left the pending total but may not be in the balance yet.
    setFunding((prev) => ({ ...prev, awaitingBalance: true }));
    void loadOrderData();
  }, [firstSeen, loadOrderData]);

  const stockFundingAccount = useSwapStockFundingAccount();
  const { accountInfo } = fromAddressInfo;
  const targetAccountId = accountInfo?.account?.id;
  const matchesSelection = stockFundingAccount.indexedAccountId
    ? stockFundingAccount.indexedAccountId === accountInfo?.indexedAccount?.id
    : stockFundingAccount.otherWalletTypeAccountId ===
      (accountInfo?.dbAccount?.id ?? targetAccountId);
  const isOrderSellVerified = Boolean(
    order &&
    ((order.accountId && order.twapSalt && order.twapStaticInput) ||
      (verifiedSellToken &&
        verifiedSellToken.orderId === order.id &&
        equalsIgnoreCase(
          verifiedSellToken.contractAddress,
          order.fromToken.contractAddress,
        ) &&
        verifiedSellToken.decimals === order.fromToken.decimals)),
  );
  const canDeposit =
    !isEnded &&
    isOrderSellVerified &&
    nextPartWarning?.kind === 'balance' &&
    matchesSelection &&
    !!targetAccountId &&
    !!order?.userAddress &&
    order.networkId === order.fromToken.networkId &&
    accountInfo?.account?.addressDetail?.networkId === order.networkId &&
    equalsIgnoreCase(order.userAddress, fromAddressInfo.address);
  useSwapStockTopUpSourcePrewarm({
    enabled: canDeposit,
    payToken: order?.fromToken,
  });
  const handleDepositPress = useSwapDepositEntryPress({
    enabled: canDeposit,
    twapEntry: 'orderDetail',
    token: order?.fromToken,
    preserveAccountForNetwork: true,
    accountInfo,
    activeAccount: fromAddressInfo.activeAccount,
    onClose: () => {
      void loadOrderData();
    },
    getStockTopUp: () => {
      if (!order || !canDeposit) return undefined;
      const warning = getWarning(Date.now());
      if (warning?.kind !== 'balance') return undefined;
      const awaitingBalance = Boolean(
        funding.awaitingBalance || firstSeen?.length,
      );
      return buildSwapTwapTopUpRequest({
        account: {
          ...stockFundingAccount,
          twapTarget: {
            accountId: targetAccountId,
            networkId: order.networkId,
            address: order.userAddress,
          },
        },
        payToken: order.fromToken,
        buyToken: order.toToken,
        deficit: awaitingBalance ? undefined : warning.deficit,
        pendingAmount:
          funds?.phase === 'pending' ? funds.totalAmount : undefined,
        payTokenUsdPrice: funding.price,
      });
    },
  });
  const handleApproveMissingAllowance = useCallback(async () => {
    if (
      !order ||
      nextPartWarning?.kind !== 'allowance' ||
      allowance === undefined ||
      !resolvedAccountId ||
      approvingNextPart
    ) {
      return;
    }
    setApprovingNextPart(true);
    const { networkId } = order;
    logTwapOrderAction({ action: 'approveConfirm', networkId });
    let reported = false;
    try {
      // Detail polling updates one order. Refresh sibling reservations only on
      // explicit approval, before the background verifies the displayed total.
      const snapshot = await backgroundApiProxy.serviceSwap.refreshTwapOrders({
        networkId,
        userAddress: order.userAddress,
      });
      setAllOrders(snapshot);
      const approveInfo =
        await backgroundApiProxy.serviceSwap.prepareTwapOrderApproval({
          orderId: order.id,
          accountId: resolvedAccountId,
          expectedToken: order.fromToken.contractAddress,
          expectedSpender: getTwapOrderSpender(order),
          retainedAmount: retainedAllowance,
          additionalSellAmount: nextPartWarning.unsoldAmount,
        });
      if (!approveInfo) {
        logTwapOrderAction({
          action: 'approveResult',
          status: 'unnecessary',
          networkId,
        });
        reported = true;
        await loadOrderData();
        return;
      }
      const result = await sendTwapDirectTransaction({
        networkId: order.networkId,
        accountId: resolvedAccountId,
        userAddress: order.userAddress,
        approveInfo,
      });
      logTwapOrderAction({
        action: 'approveResult',
        status: result.txid ? 'submitted' : 'unverified',
        networkId,
      });
      reported = true;
      await loadOrderData();
    } catch (err) {
      if (!reported)
        logTwapOrderAction({
          action: 'approveResult',
          status: isTwapUserCancelledError(err) ? 'rejected' : 'failed',
          networkId,
        });
      if (
        !isTwapUserCancelledError(err) &&
        (err as { autoToast?: boolean } | undefined)?.autoToast !== true
      ) {
        Toast.error({
          title: getSafeTwapErrorToastTitle(
            err,
            intl.formatMessage({ id: ETranslations.global_failed }),
          ),
        });
      }
      // The shown total may be out of date.
      void loadOrderData();
    } finally {
      setApprovingNextPart(false);
    }
  }, [
    allowance,
    approvingNextPart,
    intl,
    loadOrderData,
    nextPartWarning,
    order,
    resolvedAccountId,
    retainedAllowance,
  ]);

  const handleOpenCancelDialog = useCallback(() => {
    if (!canCancel || !order) return;
    setCancelOpen(true);
    logTwapOrderAction({ action: 'cancelOpen', networkId: order.networkId });
  }, [canCancel, order]);

  const handleTradeAgain = useCallback(() => {
    if (!order) return;
    if (effectiveState) {
      safelyLogSwapEvent(() =>
        defaultLogger.swap.swapHistoryTradeAgain.swapHistoryTradeAgainClick({
          swapType: 'twap',
          status: effectiveState.status,
          source: 'twapOrderDetail',
          fromNetworkId: order.networkId,
          toNetworkId: order.networkId,
          fromTokenSymbol: order.fromToken.symbol,
          toTokenSymbol: order.toToken.symbol,
        }),
      );
    }
    if (onTradeAgain) {
      onTradeAgain(order);
      // Close the whole modal stack (history list included) so the
      // prefilled form is in front, as Limit does.
      navigation.popStack();
      return;
    }
    navigation.replace(
      EModalSwapRoutes.SwapMainLand,
      buildTwapOrderTradeAgainParams(order),
    );
  }, [effectiveState, navigation, onTradeAgain, order]);

  const retry = (
    <Button
      testID="swap-twap-detail-retry-btn"
      size="small"
      variant="secondary"
      onPress={() => {
        void loadOrderData();
      }}
    >
      {intl.formatMessage({ id: ETranslations.global_retry })}
    </Button>
  );
  if (!order || !effectiveState || !progress) {
    return (
      <Page>
        <Page.Header
          title={intl.formatMessage({
            id: ETranslations.swap_twap_order__title,
          })}
        />
        <Page.Body p="$5">
          {loadPhase === 'loading' ? (
            <Spinner />
          ) : (
            <YStack gap="$3" alignItems="flex-start">
              <SizableText size="$bodyMd" color="$textSubdued">
                --
              </SizableText>
              {retry}
            </YStack>
          )}
        </Page.Body>
      </Page>
    );
  }

  const partTimes = formatTwapPartTimes(
    effectiveState.parts.map((part) => part.validFrom),
  );
  const renderNextPartWarning = () => {
    if (isEnded || !nextPartWarning) return null;
    const { title, description } = formatTwapNextPartWarning({
      intl,
      warning: nextPartWarning,
      tokenSymbol: order.fromToken.symbol,
    });
    if (nextPartWarning.kind === 'allowance') {
      return (
        <Notice
          type="warning"
          title={title}
          description={description}
          action={{
            primary: intl.formatMessage({ id: ETranslations.global_approve }),
            isPrimaryLoading: approvingNextPart,
            isPrimaryDisabled: allowance === undefined,
            onPrimaryPress: () => {
              void handleApproveMissingAllowance();
            },
          }}
        />
      );
    }

    return (
      <YStack
        borderWidth={1}
        borderColor={funds ? '$borderSubdued' : '$bgStrong'}
        borderRadius="$3"
        overflow="hidden"
      >
        <XStack px="$4" py="$3.5" bg="$bgStrong" alignItems="center" gap="$2">
          <XStack flex={1} gap="$2" alignItems="flex-start">
            <Icon name="ErrorOutline" size="$5" color="$iconCaution" />
            <YStack flex={1} gap="$0.5">
              <SizableText size="$bodyMdMedium">{title}</SizableText>
              <SizableText size="$bodySm" color="$textSubdued">
                {description}
              </SizableText>
            </YStack>
          </XStack>
          <Button
            testID="swap-twap-detail-top-up-btn"
            disabled={!canDeposit}
            size="small"
            variant="secondary"
            bg="$neutral5"
            hoverStyle={{ bg: '$neutral6' }}
            pressStyle={{ bg: '$neutral7' }}
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={handleDepositPress}
          >
            {intl.formatMessage({ id: ETranslations.global_top_up })}
          </Button>
        </XStack>
        {funds ? (
          <>
            <Divider />
            <SwapStockIncomingFunds
              layout="row"
              token={order.fromToken}
              funds={funds}
              onOpen={onOpen}
            />
          </>
        ) : null}
      </YStack>
    );
  };

  const renderCancelledNotice = () => {
    if (effectiveState.status !== ESwapTwapOrderStatus.CANCELLED) return null;
    const unfilledParts = Math.max(
      1,
      effectiveState.numberOfParts - effectiveState.filledParts,
    );
    const title = intl.formatMessage({
      id: ETranslations.limit_toast_order_cancelled,
    });
    const description = intl.formatMessage(
      { id: ETranslations.swap_twap_parts_left_stay__desc },
      { count: unfilledParts },
    );
    return <Notice type="info" title={title} description={description} />;
  };

  const renderPartSubtitle = (
    part: ISwapTwapOrderPart,
    status: ESwapTwapPartStatus,
  ) => {
    const partSellText = `${formatTwapAtomAmount(
      part.sellAmount,
      order.fromToken.decimals,
      6,
    )} ${order.fromToken.symbol}`;

    if (status === ESwapTwapPartStatus.FILLED && part.executedBuyAmount) {
      const partBuyText = `${formatTwapAtomAmount(
        part.executedBuyAmount,
        order.toToken.decimals,
        6,
      )} ${order.toToken.symbol}`;
      return `${partSellText} → ${partBuyText}`;
    }

    if (
      isCancelPending &&
      (status === ESwapTwapPartStatus.PENDING ||
        status === ESwapTwapPartStatus.OPEN)
    )
      return partSellText;

    if (status === ESwapTwapPartStatus.SKIPPED) {
      // CoW Protocol reports `not_posted` or `not_filled_in_window` without
      // distinguishing balance/allowance/price-cap sub-causes; both map to
      // Figma B4's generic window fallback copy.
      return intl.formatMessage({
        id: ETranslations.swap_twap_skip_reason_not_filled__desc,
      });
    }

    // A warned part is not waiting on a match: the notice above says what
    // it needs. Only a short balance has its own wording here.
    if (nextPartWarning?.partNumber === part.index) {
      return nextPartWarning.kind === 'balance'
        ? intl.formatMessage(
            { id: ETranslations.swap_twap_part_balance_too_low__desc },
            { amount: partSellText },
          )
        : partSellText;
    }

    if (status === ESwapTwapPartStatus.OPEN) {
      return intl.formatMessage(
        { id: ETranslations.swap_twap_part_waiting_for_match__desc },
        { amount: partSellText },
      );
    }

    return partSellText;
  };

  const renderFooter = () => {
    if (isEnded)
      return (
        <SwapHistoryFooter
          canTradeAgain={
            canTradeAgain &&
            isSwapTwapSupportedNetwork(
              swapNetworks.find(
                (network) => network.networkId === order.fromToken.networkId,
              ),
            )
          }
          hasSupport
          tradeAgainTestID="swap-twap-detail-trade-again-btn"
          onTradeAgain={handleTradeAgain}
          onSupport={() => {
            logTwapOrderAction({
              action: 'support',
              networkId: order.networkId,
            });
            void showIntercom();
          }}
        />
      );
    if (order.manualCancel) {
      if (!getTwapExplorerUrl(order.twapSupportUrl)) return null;
      return (
        <Page.Footer>
          <YStack px="$5" pt="$3" pb="$5">
            <TwapOrderExplorerButton
              order={order}
              label={
                intl.locale?.startsWith('zh')
                  ? '查看订单状态'
                  : intl.formatMessage({
                      id: ETranslations.buy_view_order__action,
                    })
              }
            />
          </YStack>
        </Page.Footer>
      );
    }
    return (
      <Page.Footer>
        <YStack px="$5" pt="$3" pb="$5" gap="$2" width="100%">
          <Button
            testID="swap-twap-detail-cancel-btn"
            variant="destructive"
            size="large"
            borderRadius="$full"
            loading={isCancelPending}
            disabled={!canCancel}
            onPress={handleOpenCancelDialog}
          >
            {isCancelPending
              ? intl.formatMessage({
                  id: ETranslations.swap_history_status_cancelling,
                })
              : intl.formatMessage(
                  {
                    id: ETranslations.swap_twap_cancel_remaining_parts__action,
                  },
                  { count: Math.max(1, progress.remainingParts) },
                )}
          </Button>
        </YStack>
      </Page.Footer>
    );
  };

  return (
    <>
      <Page scrollEnabled>
        <Page.Header
          title={intl.formatMessage({
            id: ETranslations.swap_twap_order__title,
          })}
        />
        <Page.Body px="$5" pt="$2" pb="$5" gap="$5">
          <YStack minHeight={44} py="$1" justifyContent="center">
            <TwapOrderSummary
              order={order}
              state={effectiveState}
              variant="detail"
              compact={sm && !isEnded && !order.manualCancel}
              networkAction={<TwapOrderExplorerButton order={order} />}
            />
          </YStack>

          {renderNextPartWarning()}
          {renderCancelledNotice()}

          <TwapOrderStatsCard
            order={order}
            state={effectiveState}
            progress={progress}
            isEnded={isEnded}
            isCancelPending={isCancelPending}
          />

          <YStack gap="$3">
            <XStack alignItems="center" justifyContent="space-between">
              <SizableText size="$bodyMdMedium" color="$text">
                {intl.formatMessage({
                  id: ETranslations.swap_twap_parts__title,
                })}
              </SizableText>
              {loadPhase === 'failed' ? retry : null}
            </XStack>

            <YStack
              borderRadius="$3"
              borderWidth={effectiveState.parts.length ? 1 : 0}
              borderColor="$borderSubdued"
              overflow="hidden"
            >
              {!effectiveState.parts.length && loadPhase === 'loading' ? (
                <Spinner />
              ) : null}
              {effectiveState.parts.map((part, idx) => {
                const effectivePartStatus = isEnded
                  ? part.status
                  : getTwapPartDisplayStatus(part, nowMs);
                const hasPartWarning =
                  nextPartWarning?.partNumber === part.index;
                const partBadge = getTwapPartStatusBadgeConfig(
                  effectivePartStatus,
                  hasPartWarning,
                  isCancelPending,
                );
                const partTitle = `${intl.formatMessage(
                  { id: ETranslations.swap_twap_part_number__title },
                  { number: part.index },
                )} · ${partTimes[idx]}`;

                return (
                  <YStack key={part.index}>
                    <XStack
                      px="$4"
                      py="$3"
                      alignItems="center"
                      justifyContent="space-between"
                      gap="$3"
                    >
                      <YStack gap="$0.5" flex={1}>
                        <SizableText size="$bodyMdMedium" color="$text">
                          {partTitle}
                        </SizableText>
                        <SizableText
                          size="$bodySm"
                          color="$textSubdued"
                          numberOfLines={2}
                        >
                          {renderPartSubtitle(part, effectivePartStatus)}
                        </SizableText>
                      </YStack>
                      <Badge badgeSize="sm" badgeType={partBadge.badgeType}>
                        {intl.formatMessage({ id: partBadge.labelKey })}
                      </Badge>
                    </XStack>
                    {idx < effectiveState.parts.length - 1 ? <Divider /> : null}
                  </YStack>
                );
              })}
            </YStack>
          </YStack>
        </Page.Body>

        {renderFooter()}
      </Page>
      <DialogContainer
        open={cancelOpen}
        title={intl.formatMessage({
          id: ETranslations.swap_twap_cancel_order__title,
        })}
        disableDrag
        showFooter={false}
        showConfirmButton={false}
        showCancelButton={false}
        onClose={async () => setCancelOpen(false)}
        renderContent={
          cancelOpen ? (
            <TwapCancelDialog
              order={order}
              accountId={resolvedAccountId}
              canCancel={canCancel}
              isCancelPending={isCancelPending}
              isSellVerified={isOrderSellVerified}
              onSubmitted={() => {
                setAwaitingCancelSync(true);
                void loadOrderData();
              }}
              onSubmitError={loadOrderData}
              onDone={() => {
                setCancelOpen(false);
                if (routeNavigation.isFocused()) {
                  onViewHistory?.();
                  navigation.pop();
                }
              }}
            />
          ) : null
        }
      />
    </>
  );
}

export default function TwapOrderDetailModal() {
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.TwapOrderDetail>
    >();
  const {
    orderId,
    orderItem,
    initialFunding,
    storeName = EJotaiContextStoreNames.swap,
    onTradeAgain,
    canTradeAgain = true,
  } = route.params;

  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
        sceneUrl: '',
      }}
      enabledNum={[0, 1]}
    >
      <SwapProviderMirror storeName={storeName}>
        <TwapOrderDetailContent
          key={orderId}
          orderId={orderId}
          initialOrder={orderItem}
          analyticsSource={route.params.analyticsSource}
          initialFunding={initialFunding}
          onViewHistory={route.params.onViewHistory}
          onTradeAgain={onTradeAgain}
          canTradeAgain={canTradeAgain}
        />
      </SwapProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
