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
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { getSwapTwapOrderProgress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import { COMPOSABLE_COW_POLLER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapEvmTx,
  ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapStepStatus,
  ESwapStepType,
  ESwapTxHistoryStatus,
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

import type { IntlShape } from 'react-intl';

type ITwapCancelStepKind = 'cancel' | 'revoke';
type ITwapCancelAllowance = {
  afterCancel: string;
  needsRevoke: boolean;
};

async function waitForCancelSettled(
  intl: IntlShape,
  networkId: string,
  txId: string,
) {
  let readFailures = 0;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    let state: ESwapTxHistoryStatus | undefined;
    try {
      const receipt = await backgroundApiProxy.serviceSwap.fetchTxState({
        txId,
        networkId,
        requireValidStatus: true,
      });
      state = receipt.state;
    } catch {
      readFailures += 1;
      if (readFailures === 1) {
        defaultLogger.app.error.log(
          `[twap-cancel] stage=cancel-receipt outcome=retry reason=read-failed attempt=${attempt + 1}`,
        );
      }
    }
    if (state === ESwapTxHistoryStatus.SUCCESS) return true;
    if (state === ESwapTxHistoryStatus.FAILED) {
      defaultLogger.app.error.log(
        '[twap-cancel] stage=cancel-receipt outcome=reverted',
      );
      throw new OneKeyLocalError(
        intl.formatMessage({
          id: ETranslations.swap_review_transaction_failed,
        }),
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  defaultLogger.app.error.log(
    `[twap-cancel] stage=cancel-receipt outcome=timeout readFailures=${readFailures}`,
  );
  return false;
}

function TwapCancelDialogContent({
  order,
  accountId,
  onClose,
  onOrderUpdated,
}: {
  order: ISwapTwapLocalOrder;
  accountId: string;
  onClose: (result: 'pending' | 'submitted') => void;
  onOrderUpdated?: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();

  const effectiveState = useMemo(
    () => resolveTwapEffectiveOrderState(order),
    [order],
  );
  const spenderAddress = order.allowanceTarget || COMPOSABLE_COW_POLLER_ADDRESS;
  const providerLogoUri = order.providerLogo || COW_SWAP_DEFAULT_LOGO_URI;
  const progress = useMemo(
    () => getSwapTwapOrderProgress(effectiveState),
    [effectiveState],
  );

  const [allowancePreview, setAllowancePreview] =
    useState<ITwapCancelAllowance>();
  const needsRevoke = allowancePreview?.needsRevoke;
  const afterCancel = allowancePreview?.afterCancel;

  const [preparing, setPreparing] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [preBuiltRemoveTx, setPreBuiltRemoveTx] = useState<
    ISwapTwapEvmTx | undefined
  >(undefined);
  const [feeSummaryText, setFeeSummaryText] = useState<string | undefined>(
    undefined,
  );
  const [stepStatuses, setStepStatuses] = useState<
    Record<ITwapCancelStepKind, ESwapStepStatus>
  >({
    cancel: order.cancelTxId ? ESwapStepStatus.SUCCESS : ESwapStepStatus.READY,
    revoke: ESwapStepStatus.READY,
  });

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
      setAllowancePreview(undefined);
      let preview: ITwapCancelAllowance | undefined;
      if (!order.fromToken.isNative && order.fromToken.contractAddress) {
        try {
          const [allowanceRes, required] = await Promise.all([
            backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay({
              networkId: order.networkId,
              tokenAddress: order.fromToken.contractAddress,
              spenderAddress,
              walletAddress: order.userAddress,
              accountId,
              amount: '0',
            }),
            backgroundApiProxy.serviceSwap.computeTwapRequiredAllowance({
              networkId: order.networkId,
              userAddress: order.userAddress,
              tokenAddress: order.fromToken.contractAddress,
              tokenDecimals: order.fromToken.decimals,
              additionalSellAmount: '0',
              excludeOrderId: order.id,
              candidateSpender: spenderAddress,
            }),
          ]);
          const value = new BigNumber(allowanceRes?.approveAmounted ?? '');
          const retained = new BigNumber(required.retainedAmount);
          if (
            value.isFinite() &&
            value.gte(0) &&
            retained.isFinite() &&
            retained.gte(0) &&
            required.spender.toLowerCase() === spenderAddress.toLowerCase() &&
            allowanceRes?.allowanceTarget?.toLowerCase() ===
              spenderAddress.toLowerCase()
          ) {
            preview = {
              afterCancel: BigNumber.min(value, retained).toFixed(),
              needsRevoke: value.gt(retained),
            };
          }
        } catch {
          defaultLogger.app.error.log(
            '[twap-cancel] stage=allowance outcome=unavailable',
          );
        }
      }
      if (cancelled) return;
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

      const estimateFiat = async (
        params: Parameters<
          typeof backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx
        >[0],
      ) => {
        const unsignedTx =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
            params,
          );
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
        return fiatBN.isFinite() && fiatBN.gt(0)
          ? `~${settings.currencyInfo.symbol}${fiatBN.toFixed(2)}`
          : undefined;
      };

      const [cancelFeeRes, revokeFeeRes] = await Promise.allSettled([
        removeTx
          ? estimateFiat({
              networkId: order.networkId,
              accountId,
              encodedTx: {
                from: order.userAddress,
                to: removeTx.to,
                data: removeTx.data,
                value: removeTx.value,
              },
            })
          : Promise.resolve(undefined),
        preview?.needsRevoke
          ? estimateFiat({
              networkId: order.networkId,
              accountId,
              approveInfo: {
                owner: order.userAddress,
                spender: spenderAddress,
                amount: preview.afterCancel,
                isMax: false,
                tokenInfo: {
                  ...order.fromToken,
                  isNative: false,
                  address: order.fromToken.contractAddress,
                  name: order.fromToken.name ?? order.fromToken.symbol,
                },
              },
            })
          : Promise.resolve(undefined),
      ]);

      if (
        cancelFeeRes.status === 'rejected' ||
        revokeFeeRes.status === 'rejected'
      ) {
        defaultLogger.app.error.log(
          `[twap-cancel] stage=estimate-fee cancel=${cancelFeeRes.status} revoke=${revokeFeeRes.status}`,
        );
      }
      const feeParts = [
        cancelFeeRes.status === 'fulfilled' ? cancelFeeRes.value : undefined,
        revokeFeeRes.status === 'fulfilled' ? revokeFeeRes.value : undefined,
      ].filter((part): part is string => Boolean(part));

      if (cancelled || !mountedRef.current) return;
      setAllowancePreview(preview);
      setPreBuiltRemoveTx(removeTx);
      setFeeSummaryText(feeParts.length ? feeParts.join(' + ') : undefined);
      setPreparing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, order, settings.currencyInfo.symbol, spenderAddress]);

  const stepKinds = useMemo<ITwapCancelStepKind[]>(
    () => (needsRevoke ? ['cancel', 'revoke'] : ['cancel']),
    [needsRevoke],
  );

  const steps = useMemo<ISwapStep[]>(
    () =>
      stepKinds.map((kind) => {
        const status = stepStatuses[kind];
        return {
          type:
            kind === 'cancel'
              ? ESwapStepType.SEND_TX
              : ESwapStepType.APPROVE_TX,
          status,
          stepTitle:
            kind === 'cancel'
              ? intl.formatMessage({
                  id: ETranslations.limit_cancel_order_title,
                })
              : intl.formatMessage(
                  { id: ETranslations.global_revoke_approve },
                  { symbol: order.fromToken.symbol },
                ),
          stepSubTitle:
            status === ESwapStepStatus.LOADING ||
            status === ESwapStepStatus.PENDING
              ? intl.formatMessage({
                  id: ETranslations.swap_process_sign_and_sent_tx,
                })
              : '',
          canRetry: status === ESwapStepStatus.FAILED,
        };
      }),
    [intl, order.fromToken.symbol, stepKinds, stepStatuses],
  );

  const executeCancelFlow = useCallback(async () => {
    if (executing || preparing) return;
    setExecuting(true);

    let activeKind: ITwapCancelStepKind | undefined;
    let lastBroadcastNonce: number | undefined;
    try {
      const remainingKinds = stepKinds.filter(
        (kind) => stepStatuses[kind] !== ESwapStepStatus.SUCCESS,
      );
      for (let idx = 0; idx < remainingKinds.length; idx += 1) {
        const kind = remainingKinds[idx];
        const stepNumber = stepKinds.indexOf(kind) + 1;
        activeKind = kind;
        setStepStatuses((prev) => ({
          ...prev,
          [kind]: ESwapStepStatus.LOADING,
        }));

        if (kind === 'cancel') {
          const removeTx =
            preBuiltRemoveTx ??
            (await backgroundApiProxy.serviceSwap.buildTwapRemoveTx(order));
          const cancelRes = await sendTwapDirectTransaction({
            networkId: order.networkId,
            accountId,
            userAddress: order.userAddress,
            prevNonce: lastBroadcastNonce,
            encodedTx: {
              from: order.userAddress,
              to: removeTx.to,
              data: removeTx.data,
              value: removeTx.value,
            },
          });
          lastBroadcastNonce = cancelRes.nonce ?? lastBroadcastNonce;
          const cancelTxId = cancelRes.txid || 'cancelled';
          await backgroundApiProxy.serviceSwap.markTwapOrderCancelSent({
            orderId: order.id,
            cancelTxId,
          });
          onOrderUpdated?.();
          if (
            stepNumber < stepKinds.length &&
            (cancelTxId === 'cancelled' ||
              !(await waitForCancelSettled(intl, order.networkId, cancelTxId)))
          ) {
            // Keep the pending cancel. Do not revoke or offer to broadcast it twice.
            if (mountedRef.current) onClose('pending');
            return;
          }
          if (!mountedRef.current) return;
          setStepStatuses((prev) => ({
            ...prev,
            cancel: ESwapStepStatus.SUCCESS,
          }));
        } else if (kind === 'revoke' && allowancePreview?.needsRevoke) {
          const approveInfo =
            await backgroundApiProxy.serviceSwap.prepareTwapOrderApproval({
              orderId: order.id,
              accountId,
              expectedToken: order.fromToken.contractAddress,
              expectedSpender: spenderAddress,
              action: {
                type: 'revoke',
                retainedAmount: allowancePreview.afterCancel,
              },
            });
          if (!approveInfo) break;
          await sendTwapDirectTransaction({
            networkId: order.networkId,
            accountId,
            userAddress: order.userAddress,
            prevNonce: lastBroadcastNonce,
            approveInfo,
          });
          if (mountedRef.current) {
            setStepStatuses((prev) => ({
              ...prev,
              revoke: ESwapStepStatus.SUCCESS,
            }));
          }
          Toast.success({
            title: intl.formatMessage({
              id: ETranslations.swap_revoke_successful,
            }),
          });
        }
      }
      onOrderUpdated?.();
      onClose('submitted');
    } catch (err) {
      const cancelledByUser = isTwapUserCancelledError(err);
      if (mountedRef.current && activeKind) {
        const failedKind = activeKind;
        setStepStatuses((prev) => ({
          ...prev,
          [failedKind]: cancelledByUser
            ? ESwapStepStatus.READY
            : ESwapStepStatus.FAILED,
        }));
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
    allowancePreview,
    executing,
    intl,
    onClose,
    onOrderUpdated,
    order,
    preBuiltRemoveTx,
    preparing,
    spenderAddress,
    stepKinds,
    stepStatuses,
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

        {!order.fromToken.isNative ? (
          <PreSwapInfoItem
            title={intl.formatMessage(
              { id: ETranslations.swap_twap_allowance_after_cancel__title },
              { token: order.fromToken.symbol },
            )}
            value={
              // It is approved as shown: no rounding, no abbreviation, no clipping.
              <SizableText
                size="$bodyMd"
                flex={1}
                pl="$2"
                textAlign="right"
                $platform-web={{ overflowWrap: 'anywhere' }}
              >
                {afterCancel && afterCancel !== '0'
                  ? `${formatLocalizedNumberString(afterCancel)} ${order.fromToken.symbol}`
                  : (afterCancel ?? '–')}
              </SizableText>
            }
          />
        ) : null}
      </YStack>

      <Divider />

      <PreSwapStep
        steps={steps}
        onRetry={() => {
          void executeCancelFlow();
        }}
      />

      <Button
        testID="swap-twap-cancel-confirm-btn"
        variant="primary"
        size={platformEnv.isNative ? 'large' : 'medium'}
        loading={executing || preparing}
        disabled={executing || preparing}
        onPress={() => {
          void executeCancelFlow();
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
            onClose={(result) => {
              void dialog.close({ flag: result });
            }}
          />
        </SwapProviderMirror>
      </AccountSelectorProviderMirror>
    ),
  });
  return dialog;
}
