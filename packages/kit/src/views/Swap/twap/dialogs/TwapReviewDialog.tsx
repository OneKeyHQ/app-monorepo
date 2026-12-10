import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Divider,
  Icon,
  Image,
  Notice,
  NumberSizeableText,
  Select,
  SizableText,
  Skeleton,
  Toast,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IApproveInfo,
  IWrappedInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  formatSwapTwapDuration,
  getSwapTwapPriceCap,
  getSwapTwapTotalDurationSeconds,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import { COW_VAULT_RELAYER_ADDRESS } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapBuildTxResult,
  ISwapTwapLocalOrder,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapStepStatus,
  ESwapStepType,
  ESwapTxHistoryStatus,
  EWrappedType,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapStep, ISwapToken } from '@onekeyhq/shared/types/swap/types';

import PreSwapInfoItem from '../../components/PreSwapInfoItem';
import PreSwapStep from '../../components/PreSwapStep';
import { PreSwapTipInfo } from '../../components/PreSwapTipInfo';
import PreSwapTokenItem from '../../components/PreSwapTokenItem';
import { SwapProviderMirror } from '../../pages/SwapProviderMirror';
import { resolveQuoteShowTip } from '../../utils/quoteShowTipUtils';
import {
  type ITwapFeePresetIndex,
  isTwapUserCancelledError,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  COW_SWAP_DEFAULT_LOGO_URI,
  COW_SWAP_PROVIDER_NAME,
  formatTwapNumber,
} from '../utils/twapDisplayUtils';

export interface ITwapReviewSnapshot {
  storeName: EJotaiContextStoreNames;
  accountId: string;
  userAddress: string;
  receivingAddress?: string;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromAmount: string;
  numberOfParts: number;
  intervalSeconds: number;
  priceProtectionPercent: number;
  quote: ISwapTwapQuoteResult;
}

type ITwapInternalStepKind = 'wrap' | 'approve' | 'create';

interface ITwapExecutionPlan {
  kinds: ITwapInternalStepKind[];
  shouldResetApprove: boolean;
  allowanceTarget: string;
  preBuiltCreate?: ISwapTwapBuildTxResult;
  preBuiltAtMs?: number;
}

const STEP_TYPE_BY_KIND: Record<ITwapInternalStepKind, ESwapStepType> = {
  wrap: ESwapStepType.WRAP_TX,
  approve: ESwapStepType.APPROVE_TX,
  create: ESwapStepType.SEND_TX,
};

async function waitForEvmTxSettled(networkId: string, txId: string) {
  const maxAttempts = 20;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const state = await backgroundApiProxy.serviceSwap.fetchTxState({
        txId,
        networkId,
      });
      if (state.state === ESwapTxHistoryStatus.SUCCESS) {
        return;
      }
      if (state.state === ESwapTxHistoryStatus.FAILED) {
        throw new OneKeyLocalError('Prerequisite transaction failed on-chain');
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.message === 'Prerequisite transaction failed on-chain'
      ) {
        throw err;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

function TwapReviewDialogContent({
  snapshot,
  onOrderCreated,
  onDismiss,
}: {
  snapshot: ITwapReviewSnapshot;
  onOrderCreated: (order: ISwapTwapLocalOrder) => void;
  onDismiss: () => void;
}) {
  const intl = useIntl();
  const [settings] = useSettingsPersistAtom();
  const networkId = snapshot.fromToken.networkId;

  const wrappedToken = snapshot.quote.shouldWrappedToken;
  const effectiveSellToken = wrappedToken ?? snapshot.fromToken;
  const cowTwap = snapshot.quote.quoteResultCtx?.cowTwap;
  const effectiveReceivingAddress =
    snapshot.receivingAddress || snapshot.userAddress;

  const [tipConfirmed, setTipConfirmed] = useState(false);
  const resolvedQuoteShowTip = useMemo(
    () =>
      resolveQuoteShowTip({
        quoteShowTip: snapshot.quote.quoteShowTip,
        fromToken: snapshot.fromToken,
        toToken: snapshot.toToken,
        fromAmount: snapshot.quote.fromAmount ?? snapshot.fromAmount,
        toAmount: snapshot.quote.toAmount,
      }),
    [
      snapshot.fromAmount,
      snapshot.fromToken,
      snapshot.quote.fromAmount,
      snapshot.quote.quoteShowTip,
      snapshot.quote.toAmount,
      snapshot.toToken,
    ],
  );

  const [preparing, setPreparing] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [feePresetIndex, setFeePresetIndex] = useState<ITwapFeePresetIndex>(1);
  const [gasShortfallInfo, setGasShortfallInfo] = useState<
    { symbol: string; requiredReserve: string } | undefined
  >(undefined);
  const [estimatedFiatFee, setEstimatedFiatFee] = useState<string | undefined>(
    undefined,
  );
  const [estimatedNativeFee, setEstimatedNativeFee] = useState<
    string | undefined
  >(undefined);
  const [stepStatuses, setStepStatuses] = useState<
    Record<ITwapInternalStepKind, ESwapStepStatus>
  >({
    wrap: ESwapStepStatus.READY,
    approve: ESwapStepStatus.READY,
    create: ESwapStepStatus.READY,
  });
  const [plan, setPlan] = useState<ITwapExecutionPlan>(() => ({
    kinds: [...(wrappedToken ? (['wrap'] as const) : []), 'approve', 'create'],
    shouldResetApprove: false,
    allowanceTarget:
      snapshot.quote.allowanceResult?.allowanceTarget ||
      snapshot.quote.approvedInfo?.allowanceTarget ||
      COW_VAULT_RELAYER_ADDRESS,
  }));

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
      const allowanceTarget =
        snapshot.quote.allowanceResult?.allowanceTarget ||
        snapshot.quote.approvedInfo?.allowanceTarget ||
        COW_VAULT_RELAYER_ADDRESS;
      const requiredApproveAmount =
        snapshot.quote.allowanceResult?.amount || snapshot.fromAmount;
      let needsApprove = snapshot.quote.approvedInfo?.isApproved
        ? false
        : Boolean(snapshot.quote.allowanceResult);
      let shouldResetApprove = Boolean(
        snapshot.quote.allowanceResult?.shouldResetApprove,
      );

      if (!effectiveSellToken.isNative && effectiveSellToken.contractAddress) {
        try {
          const allowanceRes =
            await backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay(
              {
                networkId,
                tokenAddress: effectiveSellToken.contractAddress,
                spenderAddress: allowanceTarget,
                walletAddress: snapshot.userAddress,
                accountId: snapshot.accountId,
                amount: requiredApproveAmount,
              },
            );
          if (allowanceRes) {
            needsApprove = !allowanceRes.isApproved;
            shouldResetApprove = Boolean(allowanceRes.shouldResetApprove);
          }
        } catch {
          if (!snapshot.quote.approvedInfo?.isApproved) {
            needsApprove = true;
          }
        }
      } else {
        needsApprove = false;
      }

      const kinds: ITwapInternalStepKind[] = [];
      if (wrappedToken) {
        kinds.push('wrap');
      }
      if (needsApprove) {
        kinds.push('approve');
      }
      kinds.push('create');

      let preBuiltCreate: ISwapTwapBuildTxResult | undefined;
      let preBuiltAtMs: number | undefined;
      try {
        preBuiltCreate = await backgroundApiProxy.serviceSwap.buildTwapCreateTx(
          {
            quote: snapshot.quote,
            fromTokenAmount: snapshot.fromAmount,
            userAddress: snapshot.userAddress,
            receivingAddress: effectiveReceivingAddress,
            accountId: snapshot.accountId,
          },
        );
        preBuiltAtMs = Date.now();
      } catch {
        preBuiltCreate = undefined;
      }

      let totalNativeFee = new BigNumber(0);
      let totalFiatFee = new BigNumber(0);
      let nativeSymbol = 'ETH';
      let hasFeeEstimate = false;

      const estimateSingleTx = async (
        buildParams: Parameters<
          typeof backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx
        >[0],
      ) => {
        const unsignedTx =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
            buildParams,
          );
        const builtEstimateParams =
          await backgroundApiProxy.serviceGas.buildEstimateFeeParams({
            networkId,
            accountId: snapshot.accountId,
            encodedTx: unsignedTx.encodedTx,
          });
        const feeResp = await backgroundApiProxy.serviceGas.estimateFee({
          ...builtEstimateParams,
          accountAddress: snapshot.userAddress,
          networkId,
          accountId: snapshot.accountId,
          scenario: 'swap',
        });
        const unit: IFeeInfoUnit = {
          common: feeResp.common,
          gas:
            feeResp.gas?.[feePresetIndex] ??
            feeResp.gas?.[1] ??
            feeResp.gas?.[0],
          gasEIP1559:
            feeResp.gasEIP1559?.[feePresetIndex] ??
            feeResp.gasEIP1559?.[1] ??
            feeResp.gasEIP1559?.[0],
        };
        const calc = calculateFeeForSend({
          feeInfo: unit,
          nativeTokenPrice: feeResp.common?.nativeTokenPrice ?? 0,
          txSize: unsignedTx.txSize,
        });
        nativeSymbol = feeResp.common?.nativeSymbol || nativeSymbol;
        const nativeBN = new BigNumber(calc.totalNative || '0');
        const fiatBN = new BigNumber(calc.totalFiat || '0');
        if (nativeBN.isFinite() && nativeBN.gt(0)) {
          totalNativeFee = totalNativeFee.plus(nativeBN);
          hasFeeEstimate = true;
        }
        if (fiatBN.isFinite() && fiatBN.gt(0)) {
          totalFiatFee = totalFiatFee.plus(fiatBN);
        }
      };

      await Promise.allSettled([
        ...(wrappedToken
          ? [
              estimateSingleTx({
                networkId,
                accountId: snapshot.accountId,
                wrappedInfo: {
                  from: snapshot.userAddress,
                  type: EWrappedType.DEPOSIT,
                  contract: wrappedToken.contractAddress,
                  amount: snapshot.fromAmount,
                },
              }),
            ]
          : []),
        ...(needsApprove
          ? [
              estimateSingleTx({
                networkId,
                accountId: snapshot.accountId,
                approveInfo: {
                  owner: snapshot.userAddress,
                  spender: allowanceTarget,
                  amount: snapshot.fromAmount,
                  isMax: false,
                  tokenInfo: {
                    ...effectiveSellToken,
                    isNative: false,
                    address: effectiveSellToken.contractAddress,
                    name: effectiveSellToken.name ?? effectiveSellToken.symbol,
                  },
                },
              }),
            ]
          : []),
        ...(preBuiltCreate
          ? [
              estimateSingleTx({
                networkId,
                accountId: snapshot.accountId,
                encodedTx: {
                  from: snapshot.userAddress,
                  to: preBuiltCreate.tx.to,
                  data: preBuiltCreate.tx.data,
                  value: preBuiltCreate.tx.value,
                },
              }),
            ]
          : []),
      ]);

      let shortfall: { symbol: string; requiredReserve: string } | undefined;
      try {
        const [nativeTokenRes, nativeConfig] = await Promise.all([
          backgroundApiProxy.serviceToken.fetchTokensDetails({
            accountId: snapshot.accountId,
            networkId,
            contractList: [''],
          }),
          backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
            networkId,
          }),
        ]);
        const nativeItem = nativeTokenRes?.[0];
        const nativeBalance = new BigNumber(nativeItem?.balanceParsed ?? '');
        if (nativeItem?.info?.symbol) {
          nativeSymbol = nativeItem.info.symbol;
        }
        const fallbackPerTx = new BigNumber(nativeConfig?.reserveGas ?? 0);
        const requiredGasNative = hasFeeEstimate
          ? totalNativeFee
          : fallbackPerTx.multipliedBy(kinds.length);
        const sellNative = snapshot.fromToken.isNative
          ? new BigNumber(snapshot.fromAmount)
          : new BigNumber(0);
        const totalRequiredNative = sellNative.plus(requiredGasNative);

        if (
          nativeBalance.isFinite() &&
          requiredGasNative.gt(0) &&
          nativeBalance.lt(totalRequiredNative)
        ) {
          const reserveText = formatTwapNumber(requiredGasNative, 4);
          shortfall = {
            symbol: nativeSymbol,
            requiredReserve: reserveText,
          };
          if (!cancelled) {
            Toast.error({
              toastId: `twap-insufficient-gas-${networkId}`,
              title: intl.formatMessage(
                {
                  id: ETranslations.swap_page_toast_insufficient_balance_title,
                },
                { token: nativeSymbol },
              ),
              message: intl.formatMessage(
                {
                  id: ETranslations.swap_page_toast_insufficient_balance_content,
                },
                {
                  number: reserveText,
                  token: nativeSymbol,
                },
              ),
            });
          }
        }
      } catch {
        // Ignore transient native balance check failure; tx confirm still enforces balance.
      }

      if (cancelled || !mountedRef.current) return;
      setPlan({
        kinds,
        shouldResetApprove,
        allowanceTarget,
        preBuiltCreate,
        preBuiltAtMs,
      });
      setEstimatedFiatFee(
        hasFeeEstimate && totalFiatFee.gt(0)
          ? totalFiatFee.toFixed(2)
          : undefined,
      );
      setEstimatedNativeFee(
        hasFeeEstimate && totalNativeFee.gt(0)
          ? `${formatTwapNumber(totalNativeFee, 5)} ${nativeSymbol}`
          : undefined,
      );
      setGasShortfallInfo(shortfall);
      setPreparing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    effectiveReceivingAddress,
    effectiveSellToken,
    feePresetIndex,
    intl,
    networkId,
    snapshot.accountId,
    snapshot.fromAmount,
    snapshot.fromToken.isNative,
    snapshot.quote,
    snapshot.userAddress,
    wrappedToken,
  ]);

  const scheduleSummary = useMemo(() => {
    const partsCount = cowTwap?.numberOfParts ?? snapshot.numberOfParts;
    const stepSeconds = cowTwap?.timeBetweenParts ?? snapshot.intervalSeconds;
    const totalDuration = getSwapTwapTotalDurationSeconds({
      numberOfParts: partsCount,
      intervalSeconds: stepSeconds,
    });
    return intl.formatMessage(
      { id: ETranslations.swap_twap_schedule_summary__desc },
      {
        count: partsCount,
        interval: formatSwapTwapDuration(stepSeconds),
        duration: formatSwapTwapDuration(totalDuration),
      },
    );
  }, [
    cowTwap?.numberOfParts,
    cowTwap?.timeBetweenParts,
    intl,
    snapshot.intervalSeconds,
    snapshot.numberOfParts,
  ]);

  const priceProtectionSummary = useMemo(() => {
    const cap = cowTwap
      ? getSwapTwapPriceCap({
          cowTwap,
          fromDecimals: effectiveSellToken.decimals,
          toDecimals: snapshot.toToken.decimals,
        })
      : undefined;
    if (!cap) {
      return `${snapshot.priceProtectionPercent}%`;
    }
    return `${snapshot.priceProtectionPercent}% · 1 ${snapshot.toToken.symbol} ≤ ${formatTwapNumber(cap, 6)} ${effectiveSellToken.symbol}`;
  }, [
    cowTwap,
    effectiveSellToken.decimals,
    effectiveSellToken.symbol,
    snapshot.priceProtectionPercent,
    snapshot.toToken.decimals,
    snapshot.toToken.symbol,
  ]);

  const steps = useMemo<ISwapStep[]>(
    () =>
      plan.kinds.map((kind) => {
        let stepTitle = intl.formatMessage({
          id: ETranslations.swap_twap_create_order__action,
        });
        if (kind === 'wrap') {
          stepTitle = intl.formatMessage(
            { id: ETranslations.swap_twap_wrap_token__action },
            { token: snapshot.fromToken.symbol },
          );
        } else if (kind === 'approve') {
          stepTitle = intl.formatMessage(
            { id: ETranslations.swap_page_approve_button },
            { token: effectiveSellToken.symbol },
          );
        }
        const status = stepStatuses[kind];
        return {
          type: STEP_TYPE_BY_KIND[kind],
          status,
          stepTitle,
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
    [
      effectiveSellToken.symbol,
      intl,
      plan.kinds,
      snapshot.fromToken.symbol,
      stepStatuses,
    ],
  );

  const executeSteps = useCallback(async () => {
    if (executing || preparing || gasShortfallInfo) return;
    setExecuting(true);

    let activeKind: ITwapInternalStepKind | undefined;
    let lastBroadcastNonce: number | undefined;
    try {
      const remainingKinds = plan.kinds.filter(
        (kind) => stepStatuses[kind] !== ESwapStepStatus.SUCCESS,
      );
      for (let idx = 0; idx < remainingKinds.length; idx += 1) {
        const kind = remainingKinds[idx];
        const stepNumber = plan.kinds.indexOf(kind) + 1;
        activeKind = kind;
        setStepStatuses((prev) => ({
          ...prev,
          [kind]: ESwapStepStatus.LOADING,
        }));

        if (kind === 'wrap' && wrappedToken) {
          const wrappedInfo: IWrappedInfo = {
            from: snapshot.userAddress,
            type: EWrappedType.DEPOSIT,
            contract: wrappedToken.contractAddress,
            amount: snapshot.fromAmount,
          };
          const wrapRes = await sendTwapDirectTransaction({
            networkId,
            accountId: snapshot.accountId,
            userAddress: snapshot.userAddress,
            feePresetIndex,
            prevNonce: lastBroadcastNonce,
            wrappedInfo,
          });
          lastBroadcastNonce = wrapRes.nonce ?? lastBroadcastNonce;
          if (wrapRes.txid && stepNumber < plan.kinds.length) {
            await waitForEvmTxSettled(networkId, wrapRes.txid);
          }
          if (!mountedRef.current) return;
          setStepStatuses((prev) => ({
            ...prev,
            wrap: ESwapStepStatus.SUCCESS,
          }));
        } else if (kind === 'approve') {
          if (plan.shouldResetApprove) {
            const resetInfo: IApproveInfo = {
              owner: snapshot.userAddress,
              spender: plan.allowanceTarget,
              amount: '0',
              isMax: false,
              tokenInfo: {
                ...effectiveSellToken,
                isNative: false,
                address: effectiveSellToken.contractAddress,
                name: effectiveSellToken.name ?? effectiveSellToken.symbol,
              },
            };
            const resetRes = await sendTwapDirectTransaction({
              networkId,
              accountId: snapshot.accountId,
              userAddress: snapshot.userAddress,
              feePresetIndex,
              prevNonce: lastBroadcastNonce,
              approveInfo: resetInfo,
            });
            lastBroadcastNonce = resetRes.nonce ?? lastBroadcastNonce;
            if (resetRes.txid) {
              await waitForEvmTxSettled(networkId, resetRes.txid);
            }
          }
          const approveInfo: IApproveInfo = {
            owner: snapshot.userAddress,
            spender: plan.allowanceTarget,
            amount:
              snapshot.quote.allowanceResult?.amount || snapshot.fromAmount,
            isMax: false,
            tokenInfo: {
              ...effectiveSellToken,
              isNative: false,
              address: effectiveSellToken.contractAddress,
              name: effectiveSellToken.name ?? effectiveSellToken.symbol,
            },
          };
          const approveRes = await sendTwapDirectTransaction({
            networkId,
            accountId: snapshot.accountId,
            userAddress: snapshot.userAddress,
            feePresetIndex,
            prevNonce: lastBroadcastNonce,
            approveInfo,
          });
          lastBroadcastNonce = approveRes.nonce ?? lastBroadcastNonce;
          if (approveRes.txid && stepNumber < plan.kinds.length) {
            await waitForEvmTxSettled(networkId, approveRes.txid);
          }
          if (!mountedRef.current) return;
          setStepStatuses((prev) => ({
            ...prev,
            approve: ESwapStepStatus.SUCCESS,
          }));
        } else if (kind === 'create') {
          const canReusePreBuilt =
            Boolean(plan.preBuiltCreate) &&
            plan.kinds.length === 1 &&
            Date.now() - (plan.preBuiltAtMs ?? 0) < 10_000;
          const built =
            canReusePreBuilt && plan.preBuiltCreate
              ? plan.preBuiltCreate
              : await backgroundApiProxy.serviceSwap.buildTwapCreateTx({
                  quote: snapshot.quote,
                  fromTokenAmount: snapshot.fromAmount,
                  userAddress: snapshot.userAddress,
                  receivingAddress: effectiveReceivingAddress,
                  accountId: snapshot.accountId,
                });
          const createRes = await sendTwapDirectTransaction({
            networkId,
            accountId: snapshot.accountId,
            userAddress: snapshot.userAddress,
            feePresetIndex,
            prevNonce: lastBroadcastNonce,
            encodedTx: {
              from: snapshot.userAddress,
              to: built.tx.to,
              data: built.tx.data,
              value: built.tx.value,
            },
          });
          const createTxId = createRes.txid || generateUUID();
          const localOrder: ISwapTwapLocalOrder = {
            id: built.twapSalt,
            networkId,
            userAddress: snapshot.userAddress,
            accountId: snapshot.accountId,
            twapSalt: built.twapSalt,
            twapStaticInput: built.twapStaticInput,
            createTxId,
            createTxStatus: ESwapTxHistoryStatus.PENDING,
            createdAt: Date.now(),
            fromToken: effectiveSellToken,
            toToken: snapshot.toToken,
            fromTokenAmount: snapshot.quote.fromAmount ?? snapshot.fromAmount,
            numberOfParts: cowTwap?.numberOfParts ?? snapshot.numberOfParts,
            timeBetweenParts:
              cowTwap?.timeBetweenParts ?? snapshot.intervalSeconds,
            priceProtectionPercent: snapshot.priceProtectionPercent,
            allowanceTarget: plan.allowanceTarget,
            providerLogo: snapshot.quote.providerLogo,
          };
          await backgroundApiProxy.serviceSwap.addTwapOrder(localOrder);
          if (mountedRef.current) {
            setStepStatuses((prev) => ({
              ...prev,
              create: ESwapStepStatus.SUCCESS,
            }));
          }
          onOrderCreated(localOrder);
          return;
        }
      }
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
          title:
            err instanceof Error && err.message
              ? err.message
              : intl.formatMessage({ id: ETranslations.global_failed }),
        });
      }
    } finally {
      if (mountedRef.current) {
        setExecuting(false);
      }
    }
  }, [
    cowTwap?.numberOfParts,
    cowTwap?.timeBetweenParts,
    effectiveReceivingAddress,
    effectiveSellToken,
    executing,
    feePresetIndex,
    gasShortfallInfo,
    intl,
    networkId,
    onOrderCreated,
    plan,
    preparing,
    snapshot,
    stepStatuses,
    wrappedToken,
  ]);

  const isHardware = useMemo(
    () => accountUtils.isHwAccount({ accountId: snapshot.accountId }),
    [snapshot.accountId],
  );

  const confirmButtonLabel = isHardware
    ? intl.formatMessage({ id: ETranslations.global_confirm_on_device })
    : intl.formatMessage({
        id: ETranslations.swap_twap_create_order__action,
      });

  const providerLogoUri =
    snapshot.quote.providerLogo || COW_SWAP_DEFAULT_LOGO_URI;

  const feePresetItems = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.transaction_slow }),
        value: '0',
      },
      {
        label: intl.formatMessage({ id: ETranslations.transaction_normal }),
        value: '1',
      },
      {
        label: intl.formatMessage({ id: ETranslations.transaction_fast }),
        value: '2',
      },
    ],
    [intl],
  );

  const feePresetLabel =
    feePresetItems.find((item) => item.value === String(feePresetIndex))
      ?.label ?? intl.formatMessage({ id: ETranslations.transaction_normal });

  const renderNetworkFeeValue = () => {
    if (preparing) {
      return <Skeleton width={64} height={18} />;
    }
    if (estimatedFiatFee) {
      return (
        <XStack alignItems="center" gap="$2">
          <Select
            testID="swap-twap-fee-preset-select"
            title={intl.formatMessage({
              id: ETranslations.global_est_network_fee,
            })}
            items={feePresetItems}
            value={String(feePresetIndex)}
            onChange={(val) => {
              const parsed = Number.parseInt(String(val), 10);
              if (parsed === 0 || parsed === 1 || parsed === 2) {
                setFeePresetIndex(parsed);
              }
            }}
            renderTrigger={() => (
              <XStack alignItems="center" gap="$1" cursor="pointer">
                <SizableText size="$bodyMd" color="$textSubdued">
                  {feePresetLabel}
                </SizableText>
                <Icon
                  name="ChevronGrabberVerOutline"
                  size="$4.5"
                  color="$iconSubdued"
                />
              </XStack>
            )}
          />
          <NumberSizeableText
            size="$bodyMd"
            formatter="value"
            formatterOptions={{ currency: settings.currencyInfo.symbol }}
          >
            {estimatedFiatFee}
          </NumberSizeableText>
        </XStack>
      );
    }
    return (
      <SizableText size="$bodyMd">{estimatedNativeFee ?? '--'}</SizableText>
    );
  };

  if (resolvedQuoteShowTip && !tipConfirmed) {
    return (
      <PreSwapTipInfo
        quoteShowTip={resolvedQuoteShowTip}
        fromToken={snapshot.fromToken}
        toToken={snapshot.toToken}
        fromAmount={snapshot.quote.fromAmount ?? snapshot.fromAmount}
        toAmount={snapshot.quote.toAmount ?? '0'}
        onConfirm={() => setTipConfirmed(true)}
        onCancel={onDismiss}
      />
    );
  }

  const hasCustomRecipient =
    effectiveReceivingAddress.toLowerCase() !==
    snapshot.userAddress.toLowerCase();

  return (
    <YStack gap="$5">
      <YStack gap="$4">
        <YStack gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.swap_review_you_pay })}
          </SizableText>
          <PreSwapTokenItem
            token={snapshot.fromToken}
            amount={snapshot.fromAmount}
          />
        </YStack>

        <YStack gap="$1">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.swap_twap_you_receive_est__title,
            })}
          </SizableText>
          <PreSwapTokenItem
            token={snapshot.toToken}
            amount={snapshot.quote.toAmount ?? '0'}
            isFloating
          />
        </YStack>
      </YStack>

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
            id: ETranslations.swap_twap_schedule__title,
          })}
          value={scheduleSummary}
        />

        <PreSwapInfoItem
          title={intl.formatMessage({
            id: ETranslations.swap_twap_price_protection__title,
          })}
          value={priceProtectionSummary}
        />

        {hasCustomRecipient ? (
          <PreSwapInfoItem
            title={intl.formatMessage({
              id: ETranslations.swap_page_recipient_send_to,
            })}
            value={
              <SizableText
                size="$bodyMd"
                maxWidth={220}
                numberOfLines={1}
                ellipsizeMode="middle"
              >
                {effectiveReceivingAddress}
              </SizableText>
            }
          />
        ) : null}

        <PreSwapInfoItem
          title={intl.formatMessage({
            id: ETranslations.global_est_network_fee,
          })}
          value={renderNetworkFeeValue()}
        />
      </YStack>

      <Divider />

      <PreSwapStep
        steps={steps}
        onRetry={() => {
          void executeSteps();
        }}
      />

      {wrappedToken ? (
        <Notice
          type="info"
          title={intl.formatMessage(
            { id: ETranslations.swap_twap_unsold_wrapped__title },
            { token: wrappedToken.symbol },
          )}
          description={intl.formatMessage(
            { id: ETranslations.swap_twap_unsold_wrapped__desc },
            {
              wrappedToken: wrappedToken.symbol,
              nativeToken: snapshot.fromToken.symbol,
            },
          )}
        />
      ) : null}

      <Button
        testID="swap-twap-confirm-btn"
        variant="primary"
        size={platformEnv.isNative ? 'large' : 'medium'}
        loading={executing || preparing}
        disabled={executing || preparing || Boolean(gasShortfallInfo)}
        onPress={() => {
          void executeSteps();
        }}
      >
        {confirmButtonLabel}
      </Button>
    </YStack>
  );
}

export function showTwapReviewDialog({
  title,
  snapshot,
  onOrderCreated,
  onClose,
}: {
  title: string;
  snapshot: ITwapReviewSnapshot;
  onOrderCreated: (order: ISwapTwapLocalOrder) => void;
  onClose?: () => void;
}) {
  const dialog = Dialog.show({
    title,
    disableDrag: true,
    showFooter: false,
    showCancelButton: false,
    showConfirmButton: false,
    onClose,
    renderContent: (
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.swap,
          sceneUrl: '',
        }}
        enabledNum={[0, 1]}
      >
        <SwapProviderMirror storeName={snapshot.storeName}>
          <TwapReviewDialogContent
            snapshot={snapshot}
            onDismiss={() => {
              void dialog.close();
            }}
            onOrderCreated={(order) => {
              void dialog.close();
              onOrderCreated(order);
            }}
          />
        </SwapProviderMirror>
      </AccountSelectorProviderMirror>
    ),
  });
  return dialog;
}
