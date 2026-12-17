import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Divider,
  Image,
  NumberSizeableText,
  SizableText,
  Skeleton,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getSwapTwapOrderProgress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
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
import { SwapProviderMirror } from '../../pages/SwapProviderMirror';
import {
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  COW_SWAP_DEFAULT_LOGO_URI,
  COW_SWAP_PROVIDER_NAME,
  formatTwapAtomAmount,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

function TwapCancelDialogContent({
  order,
  accountId,
  onSubmitted,
  onOrderUpdated,
}: {
  order: ISwapTwapLocalOrder;
  accountId: string;
  onSubmitted: () => void;
  onOrderUpdated?: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();

  const effectiveState = useMemo(
    () => resolveTwapEffectiveOrderState(order),
    [order],
  );
  const providerLogoUri = order.providerLogo || COW_SWAP_DEFAULT_LOGO_URI;
  const progress = useMemo(
    () => getSwapTwapOrderProgress(effectiveState),
    [effectiveState],
  );

  const [preparing, setPreparing] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [preBuiltRemoveTx, setPreBuiltRemoveTx] = useState<
    ISwapTwapEvmTx | undefined
  >(undefined);
  const [feeSummaryText, setFeeSummaryText] = useState<string | undefined>(
    undefined,
  );
  const [stepStatus, setStepStatus] = useState(ESwapStepStatus.READY);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setPreparing(true);
      let removeTx: ISwapTwapEvmTx | undefined;
      try {
        removeTx = await backgroundApiProxy.serviceSwap.buildTwapRemoveTx(
          order,
          { autoHandleError: false },
        );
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
              networkId: order.networkId,
              accountId,
              encodedTx: {
                from: order.userAddress,
                to: removeTx.to,
                data: removeTx.data,
                value: removeTx.value,
              },
            });
          const builtEstimateParams =
            await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId: order.networkId,
              accountId,
              encodedTx: unsignedTx.encodedTx,
            });
          const feeResp = await backgroundApiProxy.serviceGas.estimateFee({
            ...builtEstimateParams,
            accountAddress: order.userAddress,
            networkId: order.networkId,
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
            feeText = `~${settings.currencyInfo.symbol}${fiatBN.toFixed(2)}`;
          }
        } catch {
          defaultLogger.app.error.log(
            '[twap-cancel] stage=estimate-fee outcome=unavailable',
          );
        }
      }

      if (cancelled || !mountedRef.current) return;
      setPreBuiltRemoveTx(removeTx);
      setFeeSummaryText(feeText);
      setPreparing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, order, settings.currencyInfo.symbol]);

  const steps = useMemo<ISwapStep[]>(
    () => [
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
    ],
    [intl, stepStatus],
  );

  // Orders selling the same token share one allowance, so canceling an order
  // must leave that allowance untouched.
  const executeCancel = useCallback(async () => {
    if (executing || preparing) return;
    setExecuting(true);
    setStepStatus(ESwapStepStatus.LOADING);

    try {
      const removeTx =
        preBuiltRemoveTx ??
        (await backgroundApiProxy.serviceSwap.buildTwapRemoveTx(order));
      const cancelRes = await sendTwapDirectTransaction({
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
      await backgroundApiProxy.serviceSwap.markTwapOrderCancelSent({
        orderId: order.id,
        cancelTxId: cancelRes.txid || 'cancelled',
      });
      onOrderUpdated?.();
      if (!mountedRef.current) return;
      setStepStatus(ESwapStepStatus.SUCCESS);
      onSubmitted();
    } catch (err) {
      const cancelledByUser = isTwapUserCancelledError(err);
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
    } finally {
      if (mountedRef.current) {
        setExecuting(false);
      }
    }
  }, [
    accountId,
    executing,
    intl,
    onOrderUpdated,
    onSubmitted,
    order,
    preBuiltRemoveTx,
    preparing,
  ]);

  const unsoldDecimal = useMemo(
    () =>
      new BigNumber(progress.unsoldSellAmount)
        .shiftedBy(-order.fromToken.decimals)
        .toFixed(),
    [order.fromToken.decimals, progress.unsoldSellAmount],
  );

  const filledSummary = useMemo(() => {
    const partsText = intl.formatMessage(
      { id: ETranslations.swap_twap_filled_parts__desc },
      {
        filled: effectiveState.filledParts,
        total: effectiveState.numberOfParts,
      },
    );
    const bought = new BigNumber(effectiveState.executedBuyAmount);
    if (!bought.isFinite() || bought.lte(0)) {
      return partsText;
    }
    const receivedFormatted = formatTwapAtomAmount(
      effectiveState.executedBuyAmount,
      order.toToken.decimals,
      6,
    );
    return `${partsText} · ${receivedFormatted} ${order.toToken.symbol}`;
  }, [
    effectiveState.executedBuyAmount,
    effectiveState.filledParts,
    effectiveState.numberOfParts,
    intl,
    order.toToken.decimals,
    order.toToken.symbol,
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

  const confirmLabel = isHardware
    ? intl.formatMessage({ id: ETranslations.global_confirm_on_device })
    : intl.formatMessage({ id: ETranslations.swap_twap_cancel_order__title });

  return (
    <YStack gap="$5">
      <XStack alignItems="center" justifyContent="space-between" gap="$3">
        <YStack gap="$1" flex={1}>
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.swap_twap_not_sold_yet__title,
            })}
          </SizableText>
          <NumberSizeableText
            size="$heading3xl"
            formatter="balance"
            formatterOptions={{ tokenSymbol: order.fromToken.symbol }}
          >
            {unsoldDecimal}
          </NumberSizeableText>
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage(
              { id: ETranslations.swap_twap_parts_left_stay__desc },
              { count: progress.remainingParts },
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
            id: ETranslations.swap_page_provider_provider,
          })}
          value={
            <XStack alignItems="center" gap="$1">
              <Image
                src={providerLogoUri}
                width={20}
                height={20}
                borderRadius="$1"
                fallback={
                  <Image.Fallback
                    width={20}
                    height={20}
                    borderRadius="$1"
                    bg="$bgInfoSubdued"
                    alignItems="center"
                    justifyContent="center"
                  >
                    <SizableText size="$bodySmMedium" color="$textInfo">
                      C
                    </SizableText>
                  </Image.Fallback>
                }
              />
              <SizableText size="$bodyMd">{COW_SWAP_PROVIDER_NAME}</SizableText>
            </XStack>
          }
        />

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
            preparing ? (
              <Skeleton width={80} height={18} />
            ) : (
              <SizableText size="$bodyMd">{feeSummaryText ?? '--'}</SizableText>
            )
          }
        />
      </YStack>

      <Divider />

      <PreSwapStep
        steps={steps}
        onRetry={() => {
          void executeCancel();
        }}
      />

      <Button
        testID="swap-twap-cancel-confirm-btn"
        variant="primary"
        size={platformEnv.isNative ? 'large' : 'medium'}
        loading={executing || preparing}
        disabled={executing || preparing}
        onPress={() => {
          void executeCancel();
        }}
      >
        {confirmLabel}
      </Button>
    </YStack>
  );
}

export function showTwapCancelDialog({
  title,
  storeName,
  accountId,
  order,
  onOrderUpdated,
  onSubmitted,
}: {
  title: string;
  storeName: EJotaiContextStoreNames;
  accountId: string;
  order: ISwapTwapLocalOrder;
  onOrderUpdated?: () => void;
  onSubmitted: () => void;
}) {
  const dialog = Dialog.show({
    title,
    disableDrag: true,
    showFooter: false,
    showCancelButton: false,
    showConfirmButton: false,
    onClose: (extra) => {
      if (extra?.flag === 'submitted') {
        onSubmitted();
      }
    },
    renderContent: (
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.swap,
          sceneUrl: '',
        }}
        enabledNum={[0, 1]}
      >
        <SwapProviderMirror storeName={storeName}>
          <TwapCancelDialogContent
            order={order}
            accountId={accountId}
            onOrderUpdated={onOrderUpdated}
            onSubmitted={() => {
              void dialog.close({ flag: 'submitted' });
            }}
          />
        </SwapProviderMirror>
      </AccountSelectorProviderMirror>
    ),
  });
  return dialog;
}
