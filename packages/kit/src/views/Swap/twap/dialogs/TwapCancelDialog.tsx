import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Dialog,
  Divider,
  Icon,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Spinner,
  Toast,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { formatValue } from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getSwapTwapOrderProgress,
  isSwapTwapOrderEnded,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import type {
  ISwapTwapEvmTx,
  ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapStepStatus,
  ESwapStepType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapStep } from '@onekeyhq/shared/types/swap/types';

import PreSwapInfoItem from '../../components/PreSwapInfoItem';
import PreSwapStep from '../../components/PreSwapStep';
import { TwapOrderExplorerButton } from '../components/TwapOrderExplorerButton';
import { logTwapOrderAction } from '../utils/twapAnalytics';
import {
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  getTwapDialogScrollMaxHeight,
  getTwapKnownFillAmounts,
  getTwapOrderStatusBadgeConfig,
  isTwapOrderAtomAmount,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

// Use part of the divider gap below the row to contain the rotating spinner
// and the explorer button's hit area without increasing the scroll height.
const webStatusRowSpacing = { mt: '$-1.5', pb: '$1.5' } as const;

export function TwapCancelDialog({
  order,
  accountId,
  onDone,
  canCancel,
  isCancelPending,
  isSellVerified,
  onSubmitted,
  onSubmitError,
}: {
  order: ISwapTwapLocalOrder;
  accountId: string;
  onDone: () => void;
  canCancel: boolean;
  isCancelPending: boolean;
  isSellVerified?: boolean;
  onSubmitted: () => void;
  onSubmitError: () => Promise<boolean>;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();

  const effectiveState = useMemo(
    () => resolveTwapEffectiveOrderState(order),
    [order],
  );
  const progress = useMemo(
    () => getSwapTwapOrderProgress(effectiveState),
    [effectiveState],
  );

  const ended = isSwapTwapOrderEnded(effectiveState.status);
  const done = ended || order.manualCancel === true;
  const pending = !done && isCancelPending;
  const [preparing, setPreparing] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [preBuiltRemoveTx, setPreBuiltRemoveTx] = useState<
    ISwapTwapEvmTx | undefined
  >(undefined);
  const [feeSummaryText, setFeeSummaryText] = useState<string | undefined>(
    undefined,
  );
  const [stepStatus, setStepStatus] = useState(ESwapStepStatus.READY);
  const [verifiedSellDecimals, setVerifiedSellDecimals] = useState<
    number | undefined
  >();

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The list refreshes lastStateUpdatedAt even when the schedule is unchanged.
  // Rebuild the preview for a new fill, a retry or a different funding account.
  const latestOrder = useRef(order);
  useEffect(() => {
    latestOrder.current = order;
  }, [order]);
  useEffect(() => {
    if (!canCancel) return;
    const previewOrder = latestOrder.current;
    let cancelled = false;
    void (async () => {
      setPreparing(true);
      let removeTx: ISwapTwapEvmTx | undefined;
      let resolvedDecimals: number | undefined;
      try {
        const [builtTx, verifiedToken] = await Promise.all([
          backgroundApiProxy.serviceSwap.buildTwapRemoveTx(previewOrder, {
            autoHandleError: false,
          }),
          typeof backgroundApiProxy.serviceSwap.verifyTwapOrderSellToken ===
          'function'
            ? backgroundApiProxy.serviceSwap
                .verifyTwapOrderSellToken(previewOrder)
                .catch(() => undefined)
            : Promise.resolve(undefined),
        ]);
        removeTx = builtTx;
        resolvedDecimals = verifiedToken?.decimals;
      } catch {
        defaultLogger.app.error.log(
          '[twap-cancel] stage=prepare-remove outcome=unavailable',
        );
      }

      let feeText: string | undefined;
      if (removeTx) {
        try {
          const unsignedTx =
            await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
              networkId: previewOrder.networkId,
              accountId,
              encodedTx: {
                from: previewOrder.userAddress,
                to: removeTx.to,
                data: removeTx.data,
                value: removeTx.value,
              },
            });
          const builtEstimateParams =
            await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId: previewOrder.networkId,
              accountId,
              encodedTx: unsignedTx.encodedTx,
            });
          const feeResp = await backgroundApiProxy.serviceGas.estimateFee({
            ...builtEstimateParams,
            accountAddress: previewOrder.userAddress,
            networkId: previewOrder.networkId,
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
          if (fiatBN.isFinite() && fiatBN.gt(0)) {
            const { formattedValue, meta } = formatValue(calc.totalFiat);
            feeText = `${meta.leading ?? '~'}${settings.currencyInfo.symbol}${formattedValue}`;
          }
        } catch {
          defaultLogger.app.error.log(
            '[twap-cancel] stage=estimate-fee outcome=unavailable',
          );
        }
      }

      if (cancelled || !mountedRef.current) return;
      setPreBuiltRemoveTx(removeTx);
      setVerifiedSellDecimals(resolvedDecimals);
      setFeeSummaryText(feeText);
      setPreparing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    accountId,
    canCancel,
    effectiveState.filledParts,
    settings.currencyInfo.symbol,
  ]);

  const steps = useMemo<ISwapStep[] | undefined>(() => {
    if (stepStatus === ESwapStepStatus.READY) return undefined;
    return [
      {
        type: ESwapStepType.SEND_TX,
        status: stepStatus,
        stepTitle: intl.formatMessage({
          id: ETranslations.limit_cancel_order_title,
        }),
        stepSubTitle:
          stepStatus === ESwapStepStatus.LOADING
            ? intl.formatMessage({
                id: ETranslations.swap_process_sign_and_sent_tx,
              })
            : '',
        canRetry: stepStatus === ESwapStepStatus.FAILED,
      },
    ];
  }, [intl, stepStatus]);

  const hasLocalProvenance = Boolean(
    order.accountId && order.twapSalt && order.twapStaticInput,
  );
  const verifiedDecimals =
    verifiedSellDecimals ??
    (hasLocalProvenance || (isSellVerified && Boolean(preBuiltRemoveTx))
      ? order.fromToken.decimals
      : undefined);
  const canConfirmCancel = canCancel && verifiedDecimals !== undefined;

  // Orders selling the same token share one allowance, so canceling an order
  // must leave that allowance untouched.
  const executeCancel = useCallback(async () => {
    if (!canConfirmCancel || executing || preparing) return;
    setExecuting(true);
    setStepStatus(ESwapStepStatus.LOADING);
    const { networkId } = order;
    logTwapOrderAction({ action: 'cancelConfirm', networkId });

    try {
      const removeTx =
        preBuiltRemoveTx ??
        (await backgroundApiProxy.serviceSwap.buildTwapRemoveTx(order));
      await sendTwapDirectTransaction({
        cancelAttempt: {
          orderId: order.id,
          onSubmission: (txid) => {
            logTwapOrderAction({
              action: 'cancelResult',
              networkId,
              status: txid ? 'submitted' : 'unverified',
            });
            onSubmitted();
            if (mountedRef.current) {
              setStepStatus(ESwapStepStatus.READY);
              setExecuting(false);
            }
          },
        },
        networkId: order.networkId,
        accountId,
        userAddress: order.userAddress,
        encodedTx: {
          from: order.userAddress,
          to: removeTx.to,
          data: removeTx.data,
          value: removeTx.value,
        },
      });
    } catch (err) {
      const cancelledByUser = isTwapUserCancelledError(err);
      logTwapOrderAction({
        action: 'cancelResult',
        networkId,
        status: cancelledByUser ? 'rejected' : 'failed',
      });
      if (mountedRef.current) {
        setStepStatus(
          cancelledByUser ? ESwapStepStatus.READY : ESwapStepStatus.FAILED,
        );
      }
      if (
        !cancelledByUser &&
        (err as { autoToast?: boolean } | undefined)?.autoToast !== true
      ) {
        Toast.error({
          title: getSafeTwapErrorToastTitle(
            err,
            intl.formatMessage({ id: ETranslations.global_failed }),
          ),
        });
      }
      // A send error can still leave a broadcast marker. Check before retry.
      await onSubmitError();
      if (mountedRef.current) {
        setExecuting(false);
      }
    }
  }, [
    accountId,
    executing,
    intl,
    onSubmitError,
    onSubmitted,
    canConfirmCancel,
    order,
    preBuiltRemoveTx,
    preparing,
  ]);

  const verifiedOrder = useMemo<ISwapTwapLocalOrder | undefined>(() => {
    if (verifiedDecimals === undefined) return undefined;
    if (verifiedDecimals === order.fromToken.decimals) return order;
    return {
      ...order,
      fromToken: {
        ...order.fromToken,
        decimals: verifiedDecimals,
      },
      fromTokenAmount: new BigNumber(order.fromTokenAmount)
        .shiftedBy(order.fromToken.decimals - verifiedDecimals)
        .toFixed(),
    };
  }, [order, verifiedDecimals]);

  const { knownSold, hasFill } = useMemo(
    () =>
      verifiedOrder
        ? getTwapKnownFillAmounts(verifiedOrder, effectiveState)
        : { knownSold: undefined, hasFill: effectiveState.filledParts > 0 },
    [effectiveState, verifiedOrder],
  );

  const unsoldDecimal = useMemo(() => {
    if (
      verifiedDecimals === undefined ||
      !isTwapOrderAtomAmount(effectiveState.totalSellAmount) ||
      !isTwapOrderAtomAmount(effectiveState.executedSellAmount) ||
      (hasFill && !knownSold)
    ) {
      return undefined;
    }
    return new BigNumber(progress.unsoldSellAmount)
      .shiftedBy(-verifiedDecimals)
      .toFixed();
  }, [
    effectiveState.executedSellAmount,
    effectiveState.totalSellAmount,
    hasFill,
    knownSold,
    progress.unsoldSellAmount,
    verifiedDecimals,
  ]);

  const filledSummary = useMemo(() => {
    const partsText = intl.formatMessage(
      { id: ETranslations.swap_twap_filled_parts__desc },
      {
        filled: effectiveState.filledParts,
        total: effectiveState.numberOfParts,
      },
    );
    return knownSold
      ? `${partsText} · ${knownSold} ${order.fromToken.symbol}`
      : partsText;
  }, [
    effectiveState.filledParts,
    effectiveState.numberOfParts,
    intl,
    knownSold,
    order.fromToken.symbol,
  ]);

  const networkImageUri = useMemo(
    () =>
      order.fromToken.networkLogoURI ||
      networkUtils.getLocalNetworkInfo(order.networkId)?.logoURI ||
      '',
    [order.fromToken.networkLogoURI, order.networkId],
  );

  const isHardware = useMemo(
    () => accountUtils.isHwAccount({ accountId }),
    [accountId],
  );

  const confirmCancellation = intl.locale?.startsWith('zh')
    ? '确认取消'
    : 'Confirm cancellation';
  const confirmLabel = isHardware
    ? intl.formatMessage({ id: ETranslations.global_confirm_on_device })
    : confirmCancellation;
  const { height: windowHeight } = useWindowDimensions();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  const cancelScrollMaxHeight = getTwapDialogScrollMaxHeight({
    windowHeight,
    safeAreaBottom,
    hasFooterButton: !pending,
    isNative: Boolean(platformEnv.isNative),
  });

  const renderStatusSection = () => {
    if (done) {
      const message = intl.locale?.startsWith('zh')
        ? '取消请求已确认，待 CoW Swap 更新最终状态'
        : 'Cancellation request confirmed. Waiting for the final order status from CoW Swap.';
      return (
        <XStack
          alignItems="center"
          gap="$2"
          $platform-web={webStatusRowSpacing}
        >
          <Icon name="CheckRadioSolid" size="$4" color="$iconSuccess" />
          <SizableText flexShrink={1} size="$bodySm" color="$textSubdued">
            {ended
              ? intl.formatMessage({
                  id: getTwapOrderStatusBadgeConfig(effectiveState.status)
                    .labelKey,
                })
              : message}
          </SizableText>
          {!ended ? <TwapOrderExplorerButton order={order} /> : null}
        </XStack>
      );
    }
    if (pending)
      return (
        <XStack
          alignItems="center"
          gap="$2"
          $platform-web={webStatusRowSpacing}
        >
          <Spinner size="small" />
          <SizableText flexShrink={1} size="$bodySm" color="$textSubdued">
            {intl.locale?.startsWith('zh')
              ? '正在提交取消指令，可关闭查看详情'
              : 'Submitting cancellation. Close to view order details.'}
          </SizableText>
        </XStack>
      );
    return steps ? (
      <PreSwapStep
        steps={steps}
        onRetry={() => {
          void executeCancel();
        }}
      />
    ) : null;
  };

  const renderActionButton = () => {
    if (done) {
      return (
        <Button
          testID="swap-twap-cancel-done"
          flexShrink={0}
          variant="primary"
          size={platformEnv.isNative ? 'large' : 'medium'}
          onPress={onDone}
        >
          {intl.formatMessage({ id: ETranslations.global_done })}
        </Button>
      );
    }
    if (pending) return null;
    return (
      <Button
        testID="swap-twap-cancel-confirm-btn"
        flexShrink={0}
        variant="primary"
        size={platformEnv.isNative ? 'large' : 'medium'}
        loading={executing || preparing}
        disabled={!canConfirmCancel || executing || preparing}
        onPress={() => {
          void executeCancel();
        }}
      >
        {confirmLabel}
      </Button>
    );
  };

  const statusSection = renderStatusSection();

  return (
    <YStack gap="$5">
      <Dialog.ScrollView
        testID="swap-twap-cancel-scroll"
        maxHeight={cancelScrollMaxHeight}
        flexGrow={0}
        mx="$-5"
        px="$5"
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
      >
        <YStack gap="$5">
          <XStack alignItems="center" justifyContent="space-between" gap="$3">
            <YStack gap="$1" flex={1}>
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.swap_twap_not_sold_yet__title,
                })}
              </SizableText>
              {unsoldDecimal !== undefined ? (
                <NumberSizeableText
                  size="$heading3xl"
                  formatter="balance"
                  formatterOptions={{ tokenSymbol: order.fromToken.symbol }}
                >
                  {unsoldDecimal}
                </NumberSizeableText>
              ) : (
                <SizableText size="$heading3xl">
                  {`– ${order.fromToken.symbol}`}
                </SizableText>
              )}
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage(
                  { id: ETranslations.swap_twap_parts_left__desc },
                  {
                    count: ended
                      ? Math.max(
                          0,
                          effectiveState.numberOfParts -
                            effectiveState.filledParts,
                        )
                      : progress.remainingParts,
                  },
                )}
              </SizableText>
            </YStack>
            <Token
              tokenImageUri={
                effectiveState.fromTokenInfo?.logoURI || order.fromToken.logoURI
              }
              symbol={order.fromToken.symbol}
              networkImageUri={networkImageUri}
              size="lg"
            />
          </XStack>

          <Divider />

          <YStack gap="$2.5">
            <PreSwapInfoItem
              title={intl.formatMessage({
                id: ETranslations.Limit_order_status_filled,
              })}
              value={filledSummary}
            />

            <PreSwapInfoItem
              title={intl.formatMessage({
                id: ETranslations.global_est_network_fee,
              })}
              value={
                preparing && canCancel ? (
                  <Skeleton width={80} height={18} />
                ) : (
                  <SizableText size="$bodyMd">
                    {feeSummaryText ?? '--'}
                  </SizableText>
                )
              }
            />
          </YStack>

          {statusSection ? (
            <>
              <Divider />
              {statusSection}
            </>
          ) : null}
        </YStack>
      </Dialog.ScrollView>
      {renderActionButton()}
    </YStack>
  );
}
