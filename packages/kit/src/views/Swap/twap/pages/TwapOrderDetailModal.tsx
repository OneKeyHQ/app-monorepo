import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  ButtonFrame,
  Divider,
  Icon,
  Notice,
  Page,
  Popover,
  Progress,
  SizableText,
  Spinner,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePrevious } from '@onekeyhq/kit/src/hooks/usePrevious';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { useSwapNetworksAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { equalsIgnoreCase } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  getSwapTwapOrderRetainedAllowance,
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
  ISwapTwapOrderState,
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
import { buildTwapOrderTradeAgainParams } from '../../utils/swapHistoryTradeAgain';
import { buildSwapTwapTopUpRequest } from '../../utils/swapStockFundingEntryUtils';
import { TwapOrderExplorerButton } from '../components/TwapOrderExplorerButton';
import { TwapOrderSummary } from '../components/TwapOrderSummary';
import { showTwapCancelDialog } from '../dialogs/TwapCancelDialog';
import {
  fetchTwapOrderFunding,
  getTwapOrderSpender,
} from '../hooks/useSwapTwapOrders';
import {
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  evaluateTwapNextPartWarning,
  formatTwapAtomAmount,
  formatTwapAveragePrice,
  formatTwapNextPartWarning,
  formatTwapPartTimes,
  formatTwapPriceBound,
  formatTwapSurplusPercent,
  getNextTwapWindowTime,
  getTwapBalanceAtoms,
  getTwapDisplayProgress,
  getTwapOrderStatusBadgeConfig,
  getTwapPartDisplayStatus,
  getTwapPartStatusBadgeConfig,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

import type { RouteProp } from '@react-navigation/core';

const DETAIL_POLL_MS = 15_000;

function hasCancelEvidence(order: ISwapTwapLocalOrder) {
  if (order.accountId && order.twapSalt && order.twapStaticInput) return true;
  return (
    Boolean(order.cowTwapHash || order.lastState?.singleOrderHash) &&
    /^0x[0-9a-fA-F]{64}$/.test(order.createTxId)
  );
}

function TwapAveragePriceCell({
  order,
  state,
}: {
  order: ISwapTwapLocalOrder;
  state: ISwapTwapOrderState;
}) {
  const intl = useIntl();
  const [inverted, setInverted] = useState(false);
  const label = intl.formatMessage({
    id: ETranslations.swap_twap_avg_price__title,
  });
  const value = formatTwapAveragePrice({
    state,
    fromToken: order.fromToken,
    toToken: order.toToken,
    inverted,
  });

  return (
    <YStack gap="$0.5">
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      {value ? (
        <ButtonFrame
          testID="swap-twap-detail-average-direction"
          focusable
          bg="$transparent"
          borderWidth={0}
          borderRadius="$1"
          p="$0"
          gap="$1"
          alignSelf="flex-start"
          maxWidth="100%"
          cursor="pointer"
          userSelect="none"
          accessibilityLabel={`${value}. ${intl.formatMessage({ id: ETranslations.global_switch })} ${label}`}
          onPress={() => setInverted((prev) => !prev)}
        >
          <SizableText
            size="$bodyMdMedium"
            color="$text"
            flexShrink={1}
            numberOfLines={1}
            adjustsFontSizeToFit
            textAlign="left"
          >
            {value}
          </SizableText>
          <Icon name="RepeatOutline" size="$4" color="$iconSubdued" />
        </ButtonFrame>
      ) : (
        <SizableText size="$bodyMdMedium" color="$text">
          –
        </SizableText>
      )}
    </YStack>
  );
}

function TwapOrderDetailContent({
  orderId,
  initialOrder,
  initialFunding,
  storeName,
  onTradeAgain,
  canTradeAgain,
}: {
  orderId: string;
  initialOrder?: ISwapTwapLocalOrder;
  initialFunding?: ISwapTwapOrderFunding;
  storeName: EJotaiContextStoreNames;
  onTradeAgain?: (order: ISwapTwapLocalOrder) => void;
  canTradeAgain: boolean;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const routeNavigation = useNavigation();
  const isFocused = useRouteIsFocused();
  const [swapNetworks] = useSwapNetworksAtom();

  const [order, setOrder] = useState<ISwapTwapLocalOrder | undefined>(
    initialOrder,
  );
  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM, {
    twapOrder: order,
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
  const [loadPhase, setLoadPhase] = useState<'loading' | 'ready' | 'failed'>(
    initialOrder ? 'ready' : 'loading',
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const resolvedAccountId =
    order?.accountId ?? fromAddressInfo.accountInfo?.account?.id ?? '';

  const requestIdRef = useRef(0);

  const loadOrderData = useCallback(async (): Promise<boolean> => {
    const targetAddress = order?.userAddress ?? fromAddressInfo.address;
    if (!targetAddress) {
      setLoadPhase((prev) => (prev === 'ready' ? prev : 'failed'));
      return false;
    }

    requestIdRef.current += 1;
    const generation = requestIdRef.current;
    setLoadPhase((prev) => (prev === 'ready' ? prev : 'loading'));

    try {
      const localOrders = await backgroundApiProxy.serviceSwap.getTwapOrders({
        userAddress: targetAddress,
      });
      if (generation !== requestIdRef.current) return true;
      // The bounded cache can omit other orders sharing this allowance.
      const matchedLocal = localOrders.find((item) => item.id === orderId);
      if (matchedLocal) {
        // Avoid estimating the same cancellation twice on each cache + server poll.
        setOrder((prev) => (isEqual(prev, matchedLocal) ? prev : matchedLocal));
        setLoadPhase('ready');
      }

      const refreshedOrders =
        await backgroundApiProxy.serviceSwap.refreshTwapOrders({
          userAddress: targetAddress,
        });
      if (generation !== requestIdRef.current) return true;
      const currentOrder = refreshedOrders.find((item) => item.id === orderId);
      if (currentOrder) {
        setAllOrders(refreshedOrders);
        setOrder(currentOrder);
        setLoadPhase('ready');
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
        return true;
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
        setLoadPhase((prev) => (prev === 'ready' ? prev : 'failed'));
      }
      return false;
    }
  }, [fromAddressInfo.address, order?.userAddress, orderId, resolvedAccountId]);

  useEffect(() => {
    void loadOrderData();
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
  const isCancelPending = Boolean(order?.cancelTxId && !isEnded);

  useEffect(() => {
    if (!isFocused || isEnded) return;
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      pollTimer = setTimeout(async () => {
        const ok = await loadOrderData();
        scheduleNext(ok ? DETAIL_POLL_MS : DETAIL_POLL_MS * 2);
      }, delayMs);
    };
    scheduleNext(DETAIL_POLL_MS);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [isEnded, isFocused, loadOrderData]);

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
      order
        ? evaluateTwapNextPartWarning({
            order,
            walletBalance,
            allowance: displayAllowance,
            retainedAllowance: displayRetainedAllowance,
            nowMs: time,
          })
        : undefined,
    [displayAllowance, displayRetainedAllowance, order, walletBalance],
  );
  const nextPartWarning = useMemo(() => getWarning(nowMs), [getWarning, nowMs]);

  const { funds, onOpen } = useSwapStockIncomingFunds({
    token: isEnded ? undefined : order?.fromToken,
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
  const canDeposit =
    !isEnded &&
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
    try {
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
        await loadOrderData();
        return;
      }
      await sendTwapDirectTransaction({
        networkId: order.networkId,
        accountId: resolvedAccountId,
        userAddress: order.userAddress,
        approveInfo,
      });
      await loadOrderData();
    } catch (err) {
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
    showTwapCancelDialog({
      title: intl.formatMessage({
        id: ETranslations.swap_twap_cancel_order__title,
      }),
      storeName,
      accountId: resolvedAccountId,
      order,
      onOrderUpdated: () => {
        void loadOrderData();
      },
      onSubmitted: () => {
        if (routeNavigation.isFocused()) {
          navigation.pop();
        }
      },
    });
  }, [
    canCancel,
    intl,
    loadOrderData,
    navigation,
    order,
    resolvedAccountId,
    routeNavigation,
    storeName,
  ]);

  const handleTradeAgain = useCallback(() => {
    if (!order) return;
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
  }, [navigation, onTradeAgain, order]);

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
            </YStack>
          )}
        </Page.Body>
      </Page>
    );
  }

  const displayStatus = effectiveState.status;
  const partTimes = formatTwapPartTimes(
    effectiveState.parts.map((part) => part.validFrom),
  );
  const orderBadge = getTwapOrderStatusBadgeConfig(displayStatus);
  const surplus = formatTwapSurplusPercent(effectiveState);
  const surplusTitle = intl.formatMessage({
    id: ETranslations.swap_twap_surplus__title,
  });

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
    if (displayStatus !== ESwapTwapOrderStatus.CANCELLED) return null;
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

  return (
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
            networkAction={
              <TwapOrderExplorerButton key={order.id} order={order} />
            }
          />
        </YStack>

        {renderNextPartWarning()}
        {renderCancelledNotice()}

        <YStack px="$4" py="$3.5" gap="$3" bg="$bgSubdued" borderRadius="$3">
          <XStack alignItems="center" justifyContent="space-between" gap="$2">
            <SizableText flex={1} size="$bodyMdMedium" color="$text">
              {isEnded
                ? intl.formatMessage(
                    { id: ETranslations.swap_twap_parts_filled__desc },
                    {
                      filled: effectiveState.filledParts,
                      total: effectiveState.numberOfParts,
                    },
                  )
                : intl.formatMessage(
                    { id: ETranslations.swap_twap_part_progress__desc },
                    {
                      current: progress.currentPartIndex,
                      total: effectiveState.numberOfParts,
                    },
                  )}
            </SizableText>
            {orderBadge ? (
              <Badge badgeSize="sm" badgeType={orderBadge.badgeType}>
                {intl.formatMessage({ id: orderBadge.labelKey })}
              </Badge>
            ) : null}
          </XStack>

          <Progress
            value={progress.progressPercent}
            size="small"
            animated={false}
          />

          <XStack flexWrap="wrap" columnGap="$5" rowGap="$3">
            <YStack flexBasis={244} flexGrow={1} minWidth={0} gap="$3">
              <TwapAveragePriceCell order={order} state={effectiveState} />
              <YStack gap="$0.5">
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.swap_twap_price_protection__title,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium" color="$text">
                  {formatTwapPriceBound({
                    part: effectiveState,
                    fromToken: order.fromToken,
                    toToken: order.toToken,
                  }) ?? '–'}
                </SizableText>
              </YStack>
            </YStack>
            <YStack
              flexBasis={180}
              flexGrow={1}
              minWidth={0}
              gap="$3"
              $md={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
              }}
            >
              <YStack gap="$0.5">
                <XStack alignItems="center" gap="$1">
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    flexShrink={1}
                  >
                    {surplusTitle}
                  </SizableText>
                  <Popover.Tooltip
                    title={surplusTitle}
                    renderContent={
                      <YStack p="$5">
                        <SizableText size="$bodyMd">
                          {intl.formatMessage({
                            id: ETranslations.swap_twap_surplus__desc,
                          })}
                        </SizableText>
                      </YStack>
                    }
                    placement="top"
                    iconSize="$3.5"
                    triggerProps={{
                      testID: 'swap-twap-detail-surplus-info',
                      accessibilityLabel: surplusTitle,
                      size: 'small',
                    }}
                  />
                </XStack>
                <SizableText
                  size="$bodyMdMedium"
                  color={surplus && surplus !== '0%' ? '$textSuccess' : '$text'}
                >
                  {surplus ?? '–'}
                </SizableText>
              </YStack>
              <YStack gap="$0.5">
                <SizableText size="$bodySm" color="$textSubdued">
                  {intl.formatMessage({
                    id: ETranslations.tx_confirm_order_valid_until__title,
                  })}
                </SizableText>
                <SizableText size="$bodyMdMedium" color="$text">
                  {effectiveState.endTime > 0
                    ? formatDate(new Date(effectiveState.endTime * 1000))
                    : '–'}
                </SizableText>
              </YStack>
            </YStack>
          </XStack>
        </YStack>

        <YStack gap="$3">
          <SizableText size="$bodyMdMedium" color="$text">
            {intl.formatMessage({ id: ETranslations.swap_twap_parts__title })}
          </SizableText>

          <YStack
            borderRadius="$3"
            borderWidth={1}
            borderColor="$borderSubdued"
            overflow="hidden"
          >
            {effectiveState.parts.map((part, idx) => {
              const effectivePartStatus = isEnded
                ? part.status
                : getTwapPartDisplayStatus(part, nowMs);
              const hasPartWarning = nextPartWarning?.partNumber === part.index;
              const partBadge = getTwapPartStatusBadgeConfig(
                effectivePartStatus,
                hasPartWarning,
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

      {isEnded ? (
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
            void showIntercom();
          }}
        />
      ) : (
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
              {intl.formatMessage(
                { id: ETranslations.swap_twap_cancel_remaining_parts__action },
                { count: Math.max(1, progress.remainingParts) },
              )}
            </Button>
          </YStack>
        </Page.Footer>
      )}
    </Page>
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
          initialFunding={initialFunding}
          storeName={storeName}
          onTradeAgain={onTradeAgain}
          canTradeAgain={canTradeAgain}
        />
      </SwapProviderMirror>
    </AccountSelectorProviderMirror>
  );
}
