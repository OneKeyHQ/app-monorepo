import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useNavigation, useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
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
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EJotaiContextStoreNames,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  getSwapTwapAveragePrice,
  getSwapTwapOrderProgress,
  getSwapTwapOrderRetainedAllowance,
  getSwapTwapPriceCap,
  isSwapTwapOrderEnded,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapEvmTx,
  ISwapTwapLocalOrder,
  ISwapTwapOrderFunding,
  ISwapTwapOrderPart,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  EProtocolOfExchange,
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
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  COW_SWAP_PROVIDER_NAME,
  evaluateTwapNextPartWarning,
  formatTwapAtomAmount,
  formatTwapDateTime,
  formatTwapNextPartCountdown,
  formatTwapNumber,
  formatTwapPartTimes,
  getTwapOrderStatusBadgeConfig,
  getTwapPartStatusBadgeConfig,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

import type { RouteProp } from '@react-navigation/core';

const DETAIL_POLL_MS = 15_000;

function getOrderSpender(order: ISwapTwapLocalOrder) {
  return order.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS;
}

function hasCancelEvidence(order: ISwapTwapLocalOrder) {
  if (order.accountId && order.twapSalt && order.twapStaticInput) return true;
  return (
    Boolean(order.cowTwapHash || order.lastState?.singleOrderHash) &&
    /^0x[0-9a-fA-F]{64}$/.test(order.createTxId)
  );
}

async function estimateCancelFee(
  { networkId, userAddress }: ISwapTwapLocalOrder,
  accountId: string,
  removeTx: ISwapTwapEvmTx,
) {
  const unsignedTx =
    await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
      networkId,
      accountId,
      encodedTx: {
        from: userAddress,
        to: removeTx.to,
        data: removeTx.data,
        value: removeTx.value,
      },
    });
  const builtEstimateParams =
    await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
      networkId,
      accountId,
      encodedTx: unsignedTx.encodedTx,
    });
  const feeResp = await backgroundApiProxy.serviceGas.estimateFee({
    ...builtEstimateParams,
    accountAddress: userAddress,
    networkId,
    accountId,
    scenario: 'swap',
  });
  const unit: IFeeInfoUnit = {
    common: feeResp.common,
    gas: feeResp.gas?.[1] ?? feeResp.gas?.[0],
    gasEIP1559: feeResp.gasEIP1559?.[1] ?? feeResp.gasEIP1559?.[0],
  };
  const calc = calculateFeeForSend({
    feeInfo: unit,
    nativeTokenPrice: feeResp.common?.nativeTokenPrice ?? 0,
    txSize: unsignedTx.txSize,
  });
  const fiatBN = new BigNumber(calc.totalFiat || '0');
  if (!fiatBN.isFinite() || !fiatBN.gt(0)) return undefined;
  return fiatBN.gte(1) ? fiatBN.toFixed(0) : fiatBN.toFixed(2);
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
  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);

  const [order, setOrder] = useState<ISwapTwapLocalOrder | undefined>(
    initialOrder,
  );
  const [allOrders, setAllOrders] = useState<ISwapTwapLocalOrder[]>();
  const [walletBalance, setWalletBalance] = useState(initialFunding?.balance);
  const [fromTokenUsdPrice, setFromTokenUsdPrice] = useState<string>();
  const [allowanceCheck, setAllowanceCheck] = useState<{
    spender: string;
    value?: string;
  }>();
  const spender = order && getOrderSpender(order);
  const allowance =
    allowanceCheck?.spender === spender ? allowanceCheck?.value : undefined;
  const [settings] = useSettingsPersistAtom();
  const [revoking, setRevoking] = useState(false);
  const [approvingNextPart, setApprovingNextPart] = useState(false);
  const [cancelFee, setCancelFee] = useState<{
    scope: string;
    text: string;
  }>();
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
        const [tokenDetailsRes, allowanceRes] = await Promise.allSettled([
          backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
            networkId: currentOrder.networkId,
            contractAddress: currentOrder.fromToken.contractAddress,
            accountAddress: currentOrder.userAddress,
            accountId: resolvedAccountId || undefined,
            protocol: EProtocolOfExchange.TWAP,
            // Priced in dollars for the top-up swap's amount.
            currency: USD_CURRENCY_ID,
          }),
          currentOrder.fromToken.isNative ||
          !currentOrder.fromToken.contractAddress
            ? Promise.resolve(undefined)
            : backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay({
                networkId: currentOrder.networkId,
                tokenAddress: currentOrder.fromToken.contractAddress,
                spenderAddress: getOrderSpender(currentOrder),
                walletAddress: currentOrder.userAddress,
                accountId: resolvedAccountId || undefined,
                amount: '0',
              }),
        ]);

        if (generation !== requestIdRef.current) return true;
        if (tokenDetailsRes.status === 'fulfilled') {
          const matchedToken = tokenDetailsRes.value?.find((candidate) =>
            equalTokenNoCaseSensitive({
              token1: candidate,
              token2: currentOrder.fromToken,
            }),
          );
          setWalletBalance(matchedToken?.balanceParsed);
          setFromTokenUsdPrice(matchedToken?.price);
        }
        if (allowanceRes.status === 'fulfilled') {
          setAllowanceCheck({
            spender: getOrderSpender(currentOrder),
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
    const countdownTimer = setInterval(() => {
      setNowMs(Date.now());
    }, 10_000);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      clearInterval(countdownTimer);
    };
  }, [isEnded, isFocused, loadOrderData]);

  const progress = useMemo(
    () =>
      effectiveState ? getSwapTwapOrderProgress(effectiveState) : undefined,
    [effectiveState],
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

  // The order ID includes the network, owner address and order hash.
  const cancelPreviewRef = useRef<
    | {
        orderId: string;
        accountId: string;
        tx: Promise<ISwapTwapEvmTx | undefined>;
        estimate?: {
          generation: number;
          scope: string;
          amount: Promise<string | undefined>;
        };
      }
    | undefined
  >(undefined);
  const { id: currencyId, symbol: currencySymbol } = settings.currencyInfo;
  const cancelFeeScope = canCancel
    ? `${orderId}:${resolvedAccountId}:${currencyId}:${currencySymbol}`
    : undefined;
  const estimatedCancelFeeText =
    cancelFee?.scope === cancelFeeScope ? cancelFee?.text : undefined;

  useEffect(() => {
    if (!cancelFeeScope || !order) {
      cancelPreviewRef.current = undefined;
      setCancelFee(undefined);
      return;
    }
    // Share even an in-flight preview across snapshots. The confirmation dialog
    // builds its own transaction with fresh authorization data.
    if (
      cancelPreviewRef.current?.orderId !== order.id ||
      cancelPreviewRef.current.accountId !== resolvedAccountId
    ) {
      cancelPreviewRef.current = {
        orderId: order.id,
        accountId: resolvedAccountId,
        tx: backgroundApiProxy.serviceSwap
          .buildTwapRemoveTx(order, { autoHandleError: false })
          .catch(() => {
            defaultLogger.app.error.log(
              '[twap-detail] stage=cancel-preview outcome=unavailable',
            );
            return undefined;
          }),
      };
    }
    const preview = cancelPreviewRef.current;
    const generation = requestIdRef.current;
    let cancelled = false;
    void (async () => {
      try {
        const removeTx = await preview.tx;
        if (cancelled || !removeTx) return;
        // The route, local cache and server can each render the same poll.
        // Share its estimate, but always price the next poll afresh.
        if (
          preview.estimate?.generation !== generation ||
          preview.estimate.scope !== cancelFeeScope
        ) {
          preview.estimate = {
            generation,
            scope: cancelFeeScope,
            amount: estimateCancelFee(order, resolvedAccountId, removeTx),
          };
        }
        const amount = await preview.estimate.amount;
        if (!cancelled && amount !== undefined) {
          setCancelFee({
            scope: cancelFeeScope,
            text: `${currencySymbol}${amount}`,
          });
        }
      } catch {
        // A failed refresh leaves the last estimate for this order visible.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cancelFeeScope, currencySymbol, order, resolvedAccountId]);

  const retainedAllowance = useMemo(
    () =>
      order && allOrders
        ? getSwapTwapOrderRetainedAllowance(order, allOrders)
        : '0',
    [allOrders, order],
  );

  const canRevokeUnusedAllowance = useMemo(() => {
    if (
      !order ||
      order.fromToken.isNative ||
      !isEnded ||
      allowance === undefined
    ) {
      return false;
    }
    const allowanceBN = new BigNumber(allowance);
    return allowanceBN.isFinite() && allowanceBN.gt(retainedAllowance);
  }, [allowance, isEnded, order, retainedAllowance]);

  // List data can show a warning, but only a detail check can enable approval.
  const displayAllowance =
    !allowanceCheck && initialOrder && getOrderSpender(initialOrder) === spender
      ? initialFunding?.allowance
      : allowance;
  const displayRetainedAllowance =
    !allOrders && initialFunding
      ? initialFunding.retainedAllowance
      : retainedAllowance;
  const nextPartWarning = useMemo(
    () =>
      order
        ? evaluateTwapNextPartWarning({
            order,
            walletBalance,
            allowance: displayAllowance,
            retainedAllowance: displayRetainedAllowance,
          })
        : undefined,
    [displayAllowance, displayRetainedAllowance, order, walletBalance],
  );

  const stockFundingAccount = useSwapStockFundingAccount();
  // Without the bought asset the lookup reads every network, which takes
  // seconds from cold, so it starts while the shortfall is on screen.
  useSwapStockTopUpSourcePrewarm({
    enabled: !isEnded && nextPartWarning?.kind === 'balance',
    payToken: order?.fromToken,
  });
  const handleDepositPress = useSwapDepositEntryPress({
    token: order?.fromToken,
    accountInfo: fromAddressInfo.accountInfo,
    activeAccount: fromAddressInfo.activeAccount,
    onClose: () => {
      void loadOrderData();
    },
    getStockTopUp: () =>
      order
        ? buildSwapTwapTopUpRequest({
            account: stockFundingAccount,
            payToken: order.fromToken,
            buyToken: order.toToken,
            deficit:
              nextPartWarning?.kind === 'balance'
                ? nextPartWarning.deficit
                : undefined,
            payTokenUsdPrice: fromTokenUsdPrice,
          })
        : undefined,
  });
  // A top-up swap still on its way, often across networks.
  const incomingFunds = useSwapStockIncomingFunds({
    token: isEnded ? undefined : order?.fromToken,
    receiverAddress: order?.userAddress,
  });
  const incomingFundsArrived = incomingFunds.funds?.arrivedKeys.join('|');
  useEffect(() => {
    // Funds that landed change what the next part is short of.
    if (incomingFundsArrived) void loadOrderData();
  }, [incomingFundsArrived, loadOrderData]);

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
          expectedSpender: getOrderSpender(order),
          action: {
            type: 'approve',
            retainedAmount: retainedAllowance,
            additionalSellAmount: nextPartWarning.unsoldAmount,
          },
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

  const handleRevokeAllowance = useCallback(async () => {
    if (!order || !resolvedAccountId || revoking) return;
    setRevoking(true);
    try {
      const approveInfo =
        await backgroundApiProxy.serviceSwap.prepareTwapOrderApproval({
          orderId: order.id,
          accountId: resolvedAccountId,
          expectedToken: order.fromToken.contractAddress,
          expectedSpender: getOrderSpender(order),
          action: { type: 'revoke', retainedAmount: retainedAllowance },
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
      Toast.success({
        title: intl.formatMessage({
          id: ETranslations.swap_revoke_successful,
        }),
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
    } finally {
      setRevoking(false);
    }
  }, [
    intl,
    loadOrderData,
    order,
    resolvedAccountId,
    retainedAllowance,
    revoking,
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
  const unsoldFormatted = formatTwapAtomAmount(
    progress.unsoldSellAmount,
    order.fromToken.decimals,
    6,
  );

  const avgPrice = getSwapTwapAveragePrice({
    executedSellAmount: effectiveState.executedSellAmount,
    executedBuyAmount: effectiveState.executedBuyAmount,
    fromDecimals: order.fromToken.decimals,
    toDecimals: order.toToken.decimals,
  });

  const protection = order.priceProtectionPercent
    ? `${order.priceProtectionPercent}%`
    : undefined;
  const priceCap =
    effectiveState.minPartLimit !== '0'
      ? getSwapTwapPriceCap({
          cowTwap: {
            partSellAmount: effectiveState.partSellAmount,
            minPartLimit: effectiveState.minPartLimit,
          },
          fromDecimals: order.fromToken.decimals,
          toDecimals: order.toToken.decimals,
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
    const isBalance = nextPartWarning.kind === 'balance';
    const title = intl.formatMessage(
      {
        id: isBalance
          ? ETranslations.swap_twap_insufficient_balance_for_part__title
          : ETranslations.swap_twap_insufficient_allowance_for_part__title,
      },
      { token: order.fromToken.symbol, number: nextPartWarning.partNumber },
    );
    const description = intl.formatMessage(
      {
        id: isBalance
          ? ETranslations.swap_twap_insufficient_balance_for_part__desc
          : ETranslations.swap_twap_insufficient_allowance_for_part__desc,
      },
      {
        amount: nextPartWarning.deficitDisplayAmount,
        time: formatTwapPartTimes([nextPartWarning.validFrom])[0],
      },
    );
    if (!isBalance) {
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
        borderColor={incomingFunds.funds ? '$borderSubdued' : '$bgStrong'}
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
        {incomingFunds.funds ? (
          <>
            <Divider />
            <SwapStockIncomingFunds
              layout="row"
              token={order.fromToken}
              funds={incomingFunds.funds}
              onOpen={incomingFunds.onOpen}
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
        {
          count: Math.max(
            1,
            effectiveState.numberOfParts - effectiveState.filledParts,
          ),
        },
      );
    }
    const unsoldTokenText = `${unsoldFormatted} ${order.fromToken.symbol}`;
    const description = canRevokeUnusedAllowance
      ? intl.formatMessage(
          { id: ETranslations.swap_twap_unsold_revoke__desc },
          { amount: unsoldTokenText },
        )
      : intl.formatMessage(
          { id: ETranslations.swap_twap_unsold_allowance_reset__desc },
          {
            amount: unsoldTokenText,
            token: order.fromToken.symbol,
          },
        );
    return <Notice type="info" title={title} description={description} />;
  };

  const renderPartSubtitle = (part: ISwapTwapOrderPart) => {
    const partSellText = `${formatTwapAtomAmount(
      part.sellAmount,
      order.fromToken.decimals,
      6,
    )} ${order.fromToken.symbol}`;

    if (part.status === ESwapTwapPartStatus.FILLED) {
      const partBuyText = `${formatTwapAtomAmount(
        part.executedBuyAmount || part.buyAmount,
        order.toToken.decimals,
        6,
      )} ${order.toToken.symbol}`;
      return `${partSellText} → ${partBuyText}`;
    }

    if (part.status === ESwapTwapPartStatus.SKIPPED) {
      // CoW Protocol reports `not_posted` or `not_filled_in_window` without
      // distinguishing balance/allowance/price-cap sub-causes; both map to
      // Figma B4's generic window fallback copy.
      return intl.formatMessage({
        id: ETranslations.swap_twap_skip_reason_not_filled__desc,
      });
    }

    if (part.status === ESwapTwapPartStatus.OPEN) {
      return intl.formatMessage(
        { id: ETranslations.swap_twap_part_waiting_for_match__desc },
        { amount: partSellText },
      );
    }

    if (
      part.status === ESwapTwapPartStatus.PENDING &&
      nextPartWarning?.partNumber === part.index &&
      nextPartWarning.kind === 'balance'
    ) {
      return intl.formatMessage(
        { id: ETranslations.swap_twap_part_balance_too_low__desc },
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
                {`${networkName} · ${COW_SWAP_PROVIDER_NAME}`}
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
              value={
                avgPrice
                  ? `${formatTwapNumber(avgPrice, 6)} ${order.fromToken.symbol}`
                  : '–'
              }
              flexBasis={gtMd ? undefined : '47%'}
            />
            <TwapStatCell
              label={intl.formatMessage({
                id: ETranslations.swap_twap_price_protection__title,
              })}
              value={
                !isEnded && priceCap && gtMd
                  ? [protection, `≤ ${formatTwapNumber(priceCap, 4)}`]
                      .filter(Boolean)
                      .join(' · ')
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
              const effectivePartStatus = part.status;
              const hasPartWarning =
                effectivePartStatus === ESwapTwapPartStatus.PENDING &&
                nextPartWarning?.partNumber === part.index;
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
                        {renderPartSubtitle({
                          ...part,
                          status: effectivePartStatus,
                        })}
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
            {canCancel ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                textAlign="center"
              >
                {intl.formatMessage(
                  { id: ETranslations.swap_twap_cancel_remaining_parts__desc },
                  { fee: estimatedCancelFeeText ?? '—' },
                )}
              </SizableText>
            ) : null}
          </YStack>
        </Page.Footer>
      ) : null}
      {isEnded && (canTradeAgain || canRevokeUnusedAllowance) ? (
        <Page.Footer
          onCancel={
            canRevokeUnusedAllowance
              ? (_close) => {
                  void handleRevokeAllowance();
                }
              : undefined
          }
          onCancelText={
            canRevokeUnusedAllowance
              ? intl.formatMessage({ id: ETranslations.global_revoke })
              : undefined
          }
          cancelButtonProps={
            canRevokeUnusedAllowance
              ? {
                  testID: 'swap-twap-detail-revoke-btn',
                  variant: 'secondary',
                  loading: revoking,
                  disabled: revoking || !resolvedAccountId,
                }
              : undefined
          }
          onConfirm={canTradeAgain ? handleTradeAgain : undefined}
          onConfirmText={
            canTradeAgain
              ? intl.formatMessage({
                  id: ETranslations.swap_button_trade_again,
                })
              : undefined
          }
          confirmButtonProps={
            canTradeAgain
              ? { testID: 'swap-twap-detail-trade-again-btn' }
              : undefined
          }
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
