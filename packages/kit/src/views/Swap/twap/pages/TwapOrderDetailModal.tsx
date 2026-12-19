import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Badge,
  Button,
  Divider,
  Icon,
  Notice,
  Page,
  Progress,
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
import { useSwapNetworksAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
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
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapStockIncomingFunds,
  useSwapStockIncomingFunds,
} from '../../components/SwapStockIncomingFunds';
import { SwapTxHistoryAvatar } from '../../components/SwapTxHistoryListCell';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapDepositEntryPress } from '../../hooks/useSwapDepositEntry';
import { useSwapStockFundingAccount } from '../../hooks/useSwapStockFundedNetworks';
import { useSwapStockTopUpSourcePrewarm } from '../../hooks/useSwapStockTopUp';
import { SwapProviderMirror } from '../../pages/SwapProviderMirror';
import { buildTwapOrderTradeAgainParams } from '../../utils/swapHistoryTradeAgain';
import { buildSwapTwapTopUpRequest } from '../../utils/swapStockFundingEntryUtils';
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
  formatTwapDateTime,
  formatTwapNextPartCountdown,
  formatTwapNextPartWarning,
  formatTwapPartTimes,
  formatTwapPriceBound,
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

// A fill moves tokens out of the wallet without undoing an incoming credit.
function getTwapFundedAtoms(order: ISwapTwapLocalOrder, balance?: string) {
  return getTwapBalanceAtoms(balance, order.fromToken.decimals)?.plus(
    order.lastState?.executedSellAmount ?? '0',
  );
}

function hasCancelEvidence(order: ISwapTwapLocalOrder) {
  if (order.accountId && order.twapSalt && order.twapStaticInput) return true;
  return (
    Boolean(order.cowTwapHash || order.lastState?.singleOrderHash) &&
    /^0x[0-9a-fA-F]{64}$/.test(order.createTxId)
  );
}

function TwapStatCell({
  label,
  value,
  flexBasis,
}: {
  label: string;
  value: string;
  flexBasis?: number | `${number}%`;
}) {
  return (
    <YStack
      gap="$0.5"
      flex={flexBasis ? undefined : 1}
      flexBasis={flexBasis}
      minWidth={0}
    >
      <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
        {label}
      </SizableText>
      <SizableText size="$bodyMdMedium" color="$text" numberOfLines={1}>
        {value}
      </SizableText>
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
  const { gtMd } = useMedia();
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
    transfer?: { phase: 'pending' | 'arrived'; beforeAtoms: string };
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
        const fundedAtoms =
          token && getTwapFundedAtoms(currentOrder, token.balanceParsed);
        if (token && fundedAtoms) {
          setFunding((prev) => {
            const credited =
              prev.transfer?.phase === 'arrived' &&
              fundedAtoms.gt(prev.transfer.beforeAtoms);
            return {
              balance: token.balanceParsed,
              decimals: token.decimals,
              price: token.price,
              transfer: credited ? undefined : prev.transfer,
            };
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
        deficit:
          funding.transfer?.phase === 'arrived' ? undefined : warning.deficit,
        pendingAmount:
          funds?.phase === 'pending' ? funds.totalAmount : undefined,
        payTokenUsdPrice: funding.price,
      });
    },
  });
  const arrivals = funds?.arrivedKeys;
  const previousArrivals = usePrevious(arrivals);
  const pending = funds?.phase === 'pending';
  const { transfer } = funding;
  useEffect(() => {
    const arrived = arrivals?.some((key) => !previousArrivals?.includes(key));
    if (arrived) void loadOrderData();
    if (!order || transfer?.phase === 'arrived') return;
    if (!arrived && !pending) {
      if (transfer) setFunding((prev) => ({ ...prev, transfer: undefined }));
      return;
    }
    if (!arrived && transfer) return;
    // The indexer can show a credit before history reports settlement.
    const beforeAtoms =
      transfer?.beforeAtoms ??
      getTwapFundedAtoms(order, walletBalance)?.toFixed();
    if (beforeAtoms !== undefined) {
      setFunding((prev) => ({
        ...prev,
        transfer: { phase: arrived ? 'arrived' : 'pending', beforeAtoms },
      }));
    }
  }, [
    arrivals,
    loadOrderData,
    order,
    pending,
    previousArrivals,
    transfer,
    walletBalance,
  ]);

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

  const networkInfo = networkUtils.getLocalNetworkInfo(order.networkId);
  const networkName = networkInfo?.name ?? order.networkId;

  const soldFormatted = formatTwapAtomAmount(
    effectiveState.executedSellAmount,
    order.fromToken.decimals,
    6,
  );
  const totalFormatted = formatTwapAtomAmount(
    effectiveState.totalSellAmount,
    order.fromToken.decimals,
    6,
  );
  const receivedFormatted = formatTwapAtomAmount(
    effectiveState.executedBuyAmount,
    order.toToken.decimals,
    6,
  );

  const avgPrice = formatTwapAveragePrice({
    state: effectiveState,
    fromToken: order.fromToken,
    toToken: order.toToken,
  });

  const protection = order.priceProtectionPercent
    ? `${order.priceProtectionPercent}%`
    : undefined;
  const priceBound =
    !isEnded && gtMd
      ? formatTwapPriceBound({
          part: effectiveState,
          fromToken: order.fromToken,
          toToken: order.toToken,
          compact: true,
        })
      : undefined;

  const progressBarPercent =
    effectiveState.numberOfParts > 0
      ? Math.min(
          100,
          Math.round(
            ((effectiveState.filledParts +
              (isEnded ? 0 : progress.skippedParts)) /
              effectiveState.numberOfParts) *
              100,
          ),
        )
      : 0;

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

  const renderEndedNotice = () => {
    if (!isEnded || displayStatus === ESwapTwapOrderStatus.FILLED) {
      return null;
    }
    const unfilledParts = Math.max(
      1,
      effectiveState.numberOfParts - effectiveState.filledParts,
    );
    let title: string;
    if (displayStatus === ESwapTwapOrderStatus.CANCELLED) {
      title = intl.formatMessage({
        id: ETranslations.limit_toast_order_cancelled,
      });
    } else if (effectiveState.filledParts === 0) {
      title = intl.formatMessage({
        id: ETranslations.swap_twap_no_parts_filled__title,
      });
    } else {
      title = intl.formatMessage(
        { id: ETranslations.swap_twap_parts_skipped__title },
        { count: unfilledParts },
      );
    }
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
        <XStack
          alignItems="center"
          justifyContent="space-between"
          gap="$3"
          minHeight={44}
          py="$1"
        >
          <XStack alignItems="center" gap="$8" flex={1}>
            <SwapTxHistoryAvatar
              fromUri={
                effectiveState.fromTokenInfo?.logoURI ||
                order.fromToken.logoURI ||
                ''
              }
              toUri={
                effectiveState.toTokenInfo?.logoURI ||
                order.toToken.logoURI ||
                ''
              }
              fromSymbol={order.fromToken.symbol}
              toSymbol={order.toToken.symbol}
            />
            <YStack flex={1}>
              <SizableText size="$bodyLgMedium" color="$text" numberOfLines={1}>
                {`${order.fromToken.symbol} → ${order.toToken.symbol}`}
              </SizableText>
              <SizableText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={1}
              >
                {networkName}
              </SizableText>
            </YStack>
          </XStack>

          <YStack alignItems="flex-end">
            <SizableText size="$bodyLgMedium" color="$text" numberOfLines={1}>
              {gtMd
                ? `${soldFormatted} / ${totalFormatted} ${order.fromToken.symbol}`
                : `${soldFormatted} / ${totalFormatted}`}
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
              {gtMd
                ? intl.formatMessage({
                    id: isEnded
                      ? ETranslations.swap_twap_sold__title
                      : ETranslations.swap_twap_sold_so_far__title,
                  })
                : intl.formatMessage(
                    {
                      id: isEnded
                        ? ETranslations.swap_twap_token_sold__title
                        : ETranslations.swap_twap_token_sold_so_far__title,
                    },
                    { token: order.fromToken.symbol },
                  )}
            </SizableText>
          </YStack>
        </XStack>

        {renderNextPartWarning()}
        {renderEndedNotice()}

        <YStack px="$4" py="$3.5" gap="$3" bg="$bgSubdued" borderRadius="$3">
          <XStack alignItems="center" justifyContent="space-between" gap="$2">
            <SizableText size="$bodyMdMedium" color="$text">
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
            <Badge badgeSize="sm" badgeType={orderBadge.badgeType}>
              {intl.formatMessage({ id: orderBadge.labelKey })}
            </Badge>
          </XStack>

          <Progress value={progressBarPercent} size="small" animated={false} />

          <XStack flexWrap={gtMd ? 'nowrap' : 'wrap'} gap="$3">
            <TwapStatCell
              label={intl.formatMessage({
                id: ETranslations.swap_twap_received__title,
              })}
              value={`${receivedFormatted} ${order.toToken.symbol}`}
              flexBasis={gtMd ? undefined : '47%'}
            />
            <TwapStatCell
              label={intl.formatMessage({
                id: ETranslations.swap_twap_avg_price__title,
              })}
              value={avgPrice ?? '–'}
              flexBasis={gtMd ? undefined : '47%'}
            />
            <TwapStatCell
              label={intl.formatMessage({
                id: ETranslations.swap_twap_price_protection__title,
              })}
              value={
                priceBound
                  ? [protection, priceBound].filter(Boolean).join(' · ')
                  : (protection ?? '–')
              }
              flexBasis={gtMd ? undefined : '47%'}
            />
            <TwapStatCell
              label={intl.formatMessage({
                id: isEnded
                  ? ETranslations.swap_twap_ended__title
                  : ETranslations.swap_twap_next_part__title,
              })}
              value={
                isEnded
                  ? formatTwapDateTime(effectiveState.endTime)
                  : formatTwapNextPartCountdown({
                      intl,
                      validFromSeconds: progress.nextPartTime,
                      nowMs,
                    })
              }
              flexBasis={gtMd ? undefined : '47%'}
            />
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

      {!isEnded ? (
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
      ) : null}
      {isEnded &&
      canTradeAgain &&
      isSwapTwapSupportedNetwork(
        swapNetworks.find(
          (network) => network.networkId === order.fromToken.networkId,
        ),
      ) ? (
        <Page.Footer
          onConfirm={handleTradeAgain}
          onConfirmText={intl.formatMessage({
            id: ETranslations.swap_button_trade_again,
          })}
          confirmButtonProps={{ testID: 'swap-twap-detail-trade-again-btn' }}
        />
      ) : null}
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
