import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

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
  useSafeAreaInsets,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IWrappedInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { ISendSelectedFeeInfo } from '@onekeyhq/shared/types/fee';
import type { ISwapReviewOpen } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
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
  type ISwapReviewAnalytics,
  createSwapReviewAnalytics,
} from '../../utils/swapReviewAnalytics';
import {
  ESwapReviewRebuildPhase,
  isSwapReviewConfirmBlocked,
} from '../../utils/swapReviewRebuildStateMachine';
import {
  createTwapSubmissionTracker,
  getTwapTradeFields,
} from '../utils/twapAnalytics';
import {
  type ISendTwapDirectTransactionResult,
  type ITwapFeePresetIndex,
  calculateTwapFee,
  getSafeTwapErrorToastTitle,
  isTwapUserCancelledError,
  selectTwapFee,
  sendTwapDirectTransaction,
} from '../utils/twapDirectSendTx';
import {
  COW_SWAP_DEFAULT_LOGO_URI,
  COW_SWAP_PROVIDER_NAME,
  formatTwapNumber,
  formatTwapPriceBound,
  formatTwapScheduleSummary,
  getTwapDialogScrollMaxHeight,
} from '../utils/twapDisplayUtils';

export interface ITwapReviewSnapshot {
  visitId?: string;
  swapSource?: ISwapReviewOpen['swapSource'];
  protectionMode?: ISwapReviewOpen['protectionMode'];
  walletType?: string;
  createFrom?: 'modal' | 'swapPage';
  highProtectionConfirmedAtMs?: number;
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
  requiredApproveAmount: string;
  wrappedToken?: ISwapToken;
  effectiveSellToken: ISwapToken;
  gasAfterWrap?: { estimated: BigNumber; missingSteps: number };
}

function hasAutoToast(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'autoToast' in error &&
    error.autoToast === true
  );
}

const STEP_TYPE_BY_KIND: Record<ITwapInternalStepKind, ESwapStepType> = {
  wrap: ESwapStepType.WRAP_TX,
  approve: ESwapStepType.APPROVE_TX,
  create: ESwapStepType.SEND_TX,
};

async function pollTransactionStatus(
  read: () => Promise<ESwapTxHistoryStatus | 'unseen'>,
) {
  const maxAttempts = 20;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const state = await read();
      if (
        state === ESwapTxHistoryStatus.SUCCESS ||
        state === ESwapTxHistoryStatus.FAILED
      ) {
        return state;
      }
    } catch {
      // A failed status read is retried on the next attempt.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return ESwapTxHistoryStatus.PENDING;
}

function transactionFailed() {
  // Toast formats the title as a message ID on both native and web.
  return new OneKeyLocalError(ETranslations.swap_review_transaction_failed);
}

async function reserveForMissingSteps(networkId: string, count: number) {
  if (!count) return new BigNumber(0);
  const config =
    await backgroundApiProxy.serviceSwap.fetchSwapNativeTokenConfig({
      networkId,
      throwOnError: true,
    });
  const reserve = new BigNumber(config?.reserveGas ?? 0);
  if (!reserve.isFinite() || !reserve.gt(0)) throw transactionFailed();
  return reserve.multipliedBy(count);
}

async function waitForApproval(networkId: string, txId: string) {
  const state = await pollTransactionStatus(
    async () =>
      (await backgroundApiProxy.serviceSwap.fetchTxState({ txId, networkId }))
        .state,
  );
  if (state === ESwapTxHistoryStatus.FAILED) throw transactionFailed();
}

function TwapReviewDialogContent({
  analytics,
  beginAttempt,
  snapshot,
  onOrderCreated,
  onDismiss,
}: {
  snapshot: ITwapReviewSnapshot;
  onOrderCreated: (order: ISwapTwapLocalOrder) => void;
  onDismiss: () => void;
  analytics: ISwapReviewAnalytics;
  beginAttempt: ReturnType<typeof createTwapSubmissionTracker>;
}) {
  const intl = useIntl();
  const { height: windowHeight } = useWindowDimensions();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  const [settings] = useSettingsPersistAtom();
  const tipScrollMaxHeight = getTwapDialogScrollMaxHeight({
    windowHeight,
    safeAreaBottom,
    hasFooterButton: false,
    isNative: Boolean(platformEnv.isNative),
  });
  const reviewScrollMaxHeight = getTwapDialogScrollMaxHeight({
    windowHeight,
    safeAreaBottom,
    hasFooterButton: true,
    isNative: Boolean(platformEnv.isNative),
  });
  const networkId = snapshot.fromToken.networkId;

  const cowTwap = snapshot.quote.quoteResultCtx?.cowTwap;
  const reviewParams = useMemo(
    () => ({
      quote: snapshot.quote,
      fromToken: snapshot.fromToken,
      toToken: snapshot.toToken,
      fromTokenAmount: snapshot.fromAmount,
      numberOfParts: snapshot.numberOfParts,
      timeBetweenParts: snapshot.intervalSeconds,
      priceProtectionPercent: snapshot.priceProtectionPercent,
      userAddress: snapshot.userAddress,
      receivingAddress: snapshot.receivingAddress || snapshot.userAddress,
      accountId: snapshot.accountId,
    }),
    [snapshot],
  );
  const sessionId = useMemo(() => generateUUID(), []);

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

  const [phase, setPhase] = useState(
    ESwapReviewRebuildPhase.PreparingExecution,
  );
  const [executing, setExecuting] = useState(false);
  const executionLock = useRef(false);
  // An external submission with no hash cannot be retried safely in this review.
  const [wrapAttemptId, setWrapAttemptId] = useState<string | undefined>(() =>
    generateUUID(),
  );
  const broadcastWrap = useRef<
    ISendTwapDirectTransactionResult | 'unresolved' | undefined
  >(undefined);
  // Resolve a lost bridge response before either repricing or retrying.
  const recoverWrap = useCallback(async () => {
    if (broadcastWrap.current !== 'unresolved') return broadcastWrap.current;
    if (!wrapAttemptId) return undefined;
    const txid = await backgroundApiProxy.serviceSwap.getTwapWrapAttemptTxId({
      uuid: wrapAttemptId,
      networkId,
      accountId: snapshot.accountId,
    });
    // An absent or evicted record does not prove that nothing was sent.
    if (txid) broadcastWrap.current = { txid };
    return broadcastWrap.current;
  }, [networkId, snapshot.accountId, wrapAttemptId]);
  const readWrapReceipt = useCallback(
    (txId: string, uuid: string) =>
      backgroundApiProxy.serviceSwap.fetchTwapWrapReceipt({
        uuid,
        accountId: snapshot.accountId,
        networkId,
        userAddress: snapshot.userAddress,
        amount: snapshot.fromAmount,
        txId,
      }),
    [networkId, snapshot.accountId, snapshot.fromAmount, snapshot.userAddress],
  );
  const readNativeBalance = useCallback(async () => {
    const [token] = await backgroundApiProxy.serviceToken.fetchTokensDetails({
      accountId: snapshot.accountId,
      networkId,
      contractList: [''],
    });
    return {
      balance: new BigNumber(token?.balanceParsed ?? ''),
      symbol: token?.info?.symbol,
    };
  }, [networkId, snapshot.accountId]);
  const showGasShortfall = useCallback(
    (nativeSymbol: string, reserveText: string) => {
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
    },
    [intl, networkId],
  );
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
    kinds: [
      ...(snapshot.fromToken.isNative ? (['wrap'] as const) : []),
      'approve',
      'create',
    ],
    shouldResetApprove: false,
    allowanceTarget:
      snapshot.quote.allowanceResult?.allowanceTarget ||
      snapshot.quote.approvedInfo?.allowanceTarget ||
      COMPOSABLE_COW_POLLER_ADDRESS,
    requiredApproveAmount: snapshot.fromAmount,
    wrappedToken: snapshot.quote.shouldWrappedToken,
    effectiveSellToken: snapshot.quote.shouldWrappedToken ?? snapshot.fromToken,
  }));
  const { effectiveSellToken } = plan;
  const getWrapInfo = useCallback(
    (token: ISwapToken): IWrappedInfo => ({
      from: snapshot.userAddress,
      type: EWrappedType.DEPOSIT,
      contract: token.contractAddress,
      amount: snapshot.fromAmount,
    }),
    [snapshot.fromAmount, snapshot.userAddress],
  );

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void backgroundApiProxy.serviceSwap.discardPendingTwapRegistration(
        sessionId,
      );
    };
  }, [sessionId]);

  useLayoutEffect(() => {
    if (!wrapAttemptId) return;
    let cancelled = false;
    void (async () => {
      setPhase(ESwapReviewRebuildPhase.PreparingExecution);
      let prepared;
      try {
        prepared =
          await backgroundApiProxy.serviceSwap.prepareTwapReviewPlan(
            reviewParams,
          );
        if (!cancelled && prepared.wrappedToken) {
          const previous = await recoverWrap();
          if (
            previous &&
            previous !== 'unresolved' &&
            previous.replay &&
            // A preview may reserve the signed fee without a receipt.
            // Execution always reads it again before relaying.
            (await readWrapReceipt(previous.txid, wrapAttemptId).catch(
              () => ESwapTxHistoryStatus.PENDING,
            )) === ESwapTxHistoryStatus.SUCCESS &&
            !cancelled
          ) {
            broadcastWrap.current = { txid: previous.txid };
          }
        }
      } catch (err) {
        if (cancelled || !mountedRef.current) {
          errorToastUtils.toastIfErrorDisable(err);
          return;
        }
        setPhase(ESwapReviewRebuildPhase.Error);
        if (!hasAutoToast(err)) {
          Toast.error({
            title: getSafeTwapErrorToastTitle(
              err,
              intl.formatMessage({ id: ETranslations.global_failed }),
            ),
          });
        }
        return;
      }
      if (cancelled || !mountedRef.current) return;
      const {
        wrappedToken: resolvedWrapped,
        effectiveSellToken: resolvedSellToken,
        allowanceTarget,
        requiredApproveAmount,
        needsApprove,
        shouldResetApprove,
        preBuiltCreate,
      } = prepared;
      const kinds: ITwapInternalStepKind[] = [
        ...(resolvedWrapped ? (['wrap'] as const) : []),
        ...(needsApprove ? (['approve'] as const) : []),
        'create',
      ];
      // Count a separate reset approval, but never budget an existing deposit twice.
      const replay =
        broadcastWrap.current !== 'unresolved'
          ? broadcastWrap.current?.replay
          : undefined;
      const needsDeposit = !broadcastWrap.current || Boolean(replay);
      const gasAfterWrap = {
        estimated: new BigNumber(0),
        missingSteps:
          kinds.filter((kind) => kind !== 'wrap').length +
          (needsApprove && shouldResetApprove ? 1 : 0),
      };

      let totalNativeFee = new BigNumber(0);
      let totalFiatFee = new BigNumber(0);
      let nativeSymbol = 'ETH';
      let missingSteps =
        gasAfterWrap.missingSteps + (resolvedWrapped && needsDeposit ? 1 : 0);

      const recordFee = (
        { feeInfo, totalNative, totalFiat }: ISendSelectedFeeInfo,
        isWrap = false,
      ) => {
        if (feeInfo.common?.nativeSymbol)
          nativeSymbol = feeInfo.common.nativeSymbol;
        const nativeBN = new BigNumber(totalNative);
        const fiatBN = new BigNumber(totalFiat);
        if (nativeBN.isFinite() && nativeBN.gt(0)) {
          totalNativeFee = totalNativeFee.plus(nativeBN);
          missingSteps -= 1;
          if (!isWrap) {
            gasAfterWrap.estimated = gasAfterWrap.estimated.plus(nativeBN);
            gasAfterWrap.missingSteps -= 1;
          }
        }
        if (fiatBN.isFinite() && fiatBN.gt(0)) {
          totalFiatFee = totalFiatFee.plus(fiatBN);
        }
      };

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
        recordFee(
          calculateTwapFee(
            selectTwapFee(feeResp, feePresetIndex),
            unsignedTx.txSize,
          ),
          Boolean(buildParams.wrappedInfo),
        );
      };

      const estimateApproveFees = async () => {
        const tokenInfo = {
          ...resolvedSellToken,
          isNative: false,
          address: resolvedSellToken.contractAddress,
          name: resolvedSellToken.name ?? resolvedSellToken.symbol,
        };
        const approveBuild = {
          networkId,
          accountId: snapshot.accountId,
          approveInfo: {
            owner: snapshot.userAddress,
            spender: allowanceTarget,
            amount: requiredApproveAmount,
            isMax: false,
            tokenInfo,
          },
        };
        if (!shouldResetApprove) {
          await estimateSingleTx(approveBuild);
          return;
        }
        // Same order as other providers: approve(0), then the real amount,
        // estimated together so the second call sees a zero allowance.
        const resetUnsigned =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
            ...approveBuild,
            approveInfo: { ...approveBuild.approveInfo, amount: '0' },
          });
        const approveUnsigned =
          await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
            ...approveBuild,
            prevNonce: resetUnsigned.nonce,
          });
        const unsignedTxs = [resetUnsigned, approveUnsigned];
        const built = await Promise.all(
          unsignedTxs.map((unsignedTx) =>
            backgroundApiProxy.serviceGas.buildEstimateFeeParams({
              networkId,
              accountId: snapshot.accountId,
              encodedTx: unsignedTx.encodedTx,
            }),
          ),
        );
        const batch = await backgroundApiProxy.serviceGas.batchEstimateFee({
          networkId,
          accountId: snapshot.accountId,
          accountAddress: snapshot.userAddress,
          encodedTxs: built.map((item) => item.encodedTx ?? {}),
          scenario: 'swap',
          ...(typeof resetUnsigned.nonce === 'number'
            ? { lockedUserNonce: resetUnsigned.nonce }
            : {}),
        });
        unsignedTxs.forEach((unsignedTx, index) => {
          const fee = batch.txFees[index];
          if (!fee) return;
          recordFee(
            calculateTwapFee(
              selectTwapFee({ ...fee, common: batch.common }, feePresetIndex),
              unsignedTx.txSize,
            ),
          );
        });
      };

      // Repricing subsequent steps cannot change the already signed gas.
      if (replay) recordFee(replay.fee, true);
      await Promise.allSettled([
        ...(resolvedWrapped && needsDeposit && !replay
          ? [
              estimateSingleTx({
                networkId,
                accountId: snapshot.accountId,
                wrappedInfo: getWrapInfo(resolvedWrapped),
              }),
            ]
          : []),
        ...(needsApprove ? [estimateApproveFees()] : []),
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
      ]);

      let shortfall: { symbol: string; requiredReserve: string } | undefined;
      const [balanceResult, reserveResult] = await Promise.allSettled([
        readNativeBalance(),
        reserveForMissingSteps(networkId, missingSteps),
      ]);
      // Preview is best-effort. Retry must cover every remaining step, even
      // when its estimate or the initial balance read was unavailable.
      if (balanceResult.status === 'fulfilled') {
        const { balance: nativeBalance, symbol } = balanceResult.value;
        if (symbol) nativeSymbol = symbol;
        const requiredGasNative =
          reserveResult.status === 'fulfilled'
            ? totalNativeFee.plus(reserveResult.value)
            : totalNativeFee;
        const sellNative =
          snapshot.fromToken.isNative && needsDeposit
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
            showGasShortfall(nativeSymbol, reserveText);
          }
        }
      }

      if (cancelled || !mountedRef.current) return;
      setPlan({
        kinds,
        shouldResetApprove,
        allowanceTarget,
        requiredApproveAmount,
        wrappedToken: resolvedWrapped,
        effectiveSellToken: resolvedSellToken,
        gasAfterWrap,
      });
      setEstimatedFiatFee(
        totalNativeFee.gt(0) && totalFiatFee.gt(0)
          ? totalFiatFee.toFixed(2)
          : undefined,
      );
      setEstimatedNativeFee(
        totalNativeFee.gt(0)
          ? `${formatTwapNumber(totalNativeFee, 5)} ${nativeSymbol}`
          : undefined,
      );
      // A low balance can mean the first wrap already landed. Keep the
      // receipt check reachable and enforce this reserve before any relay.
      setGasShortfallInfo(replay ? undefined : shortfall);
      setPhase(ESwapReviewRebuildPhase.Ready);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    feePresetIndex,
    getWrapInfo,
    intl,
    networkId,
    showGasShortfall,
    readNativeBalance,
    readWrapReceipt,
    recoverWrap,
    reviewParams,
    snapshot.accountId,
    snapshot.fromAmount,
    snapshot.fromToken,
    snapshot.userAddress,
    wrapAttemptId,
  ]);

  const scheduleSummary = useMemo(
    () =>
      formatTwapScheduleSummary(intl, {
        numberOfParts: cowTwap?.numberOfParts ?? snapshot.numberOfParts,
        intervalSeconds: cowTwap?.timeBetweenParts ?? snapshot.intervalSeconds,
      }),
    [
      cowTwap?.numberOfParts,
      cowTwap?.timeBetweenParts,
      intl,
      snapshot.intervalSeconds,
      snapshot.numberOfParts,
    ],
  );

  const priceProtectionSummary = useMemo(() => {
    const bound = formatTwapPriceBound({
      part: cowTwap,
      fromToken: effectiveSellToken,
      toToken: snapshot.toToken,
    });
    const protection = `${snapshot.priceProtectionPercent}%`;
    return bound ? `${protection} · ${bound}` : protection;
  }, [
    cowTwap,
    effectiveSellToken,
    snapshot.priceProtectionPercent,
    snapshot.toToken,
  ]);

  const confirmBlocked =
    !wrapAttemptId ||
    executing ||
    isSwapReviewConfirmBlocked(phase) ||
    Boolean(gasShortfallInfo);
  const visibleTip = tipConfirmed ? undefined : resolvedQuoteShowTip;
  useLayoutEffect(() => {
    if (visibleTip) {
      analytics.tipShown();
      return;
    }
    analytics.open({
      swapType: 'TWAP',
      visitId: snapshot.visitId,
      swapProvider: SWAP_TWAP_PROVIDER,
      ...getTwapTradeFields(snapshot),
      walletType: snapshot.walletType ?? 'unknown',
      createFrom: snapshot.createFrom ?? 'swapPage',
      supportPreBuild: true,
      numberOfParts: snapshot.numberOfParts,
      intervalSeconds: snapshot.intervalSeconds,
    });
    const failed = phase === ESwapReviewRebuildPhase.Error;
    const prepared = phase === ESwapReviewRebuildPhase.Ready;
    const gasBlocked = prepared && Boolean(gasShortfallInfo);
    const blockedReason = gasBlocked ? 'gasShortfall' : undefined;
    analytics.observe({
      ready: !confirmBlocked,
      error: failed || gasBlocked,
      loading: !prepared && !failed,
      fallback: false,
      supportPreBuild: true,
      twapPlan: {
        needApprove: prepared ? plan.kinds.includes('approve') : undefined,
        needWrap: prepared ? plan.kinds.includes('wrap') : undefined,
        blockedReason: failed ? 'preparationFailed' : blockedReason,
      },
    });
  }, [
    analytics,
    confirmBlocked,
    gasShortfallInfo,
    phase,
    plan.kinds,
    visibleTip,
    snapshot,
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
          canRetry: !confirmBlocked && status === ESwapStepStatus.FAILED,
        };
      }),
    [
      confirmBlocked,
      effectiveSellToken.symbol,
      intl,
      plan.kinds,
      snapshot.fromToken.symbol,
      stepStatuses,
    ],
  );

  const executeSteps = useCallback(async () => {
    if (confirmBlocked || executionLock.current) return;
    executionLock.current = true;
    setExecuting(true);
    analytics.confirm();
    const attempt = beginAttempt();

    let activeKind: ITwapInternalStepKind | undefined;
    let lastBroadcastNonce: number | undefined;
    try {
      // Validate create tx against locally reviewed tokens/total/schedule and
      // persist one background registration BEFORE any prerequisite tx runs.
      const registration =
        await backgroundApiProxy.serviceSwap.prepareTwapCreateRegistration({
          sessionId,
          ...reviewParams,
        });
      if (registration.alreadyBroadcastTxId) {
        activeKind = 'create';
        attempt.stage = 'persist';
        const persisted =
          await backgroundApiProxy.serviceSwap.recordTwapCreateBroadcast({
            sessionId,
            createTxId: registration.alreadyBroadcastTxId,
          });
        if (mountedRef.current) {
          setStepStatuses((prev) => ({
            ...prev,
            create: ESwapStepStatus.SUCCESS,
          }));
        }
        attempt.finish(
          'recorded',
          registration.alreadyBroadcastTxId.startsWith('0x'),
        );
        onOrderCreated(persisted);
        return;
      }

      const remainingKinds = plan.kinds.filter(
        (kind) => stepStatuses[kind] !== ESwapStepStatus.SUCCESS,
      );
      for (let idx = 0; idx < remainingKinds.length; idx += 1) {
        const kind = remainingKinds[idx];
        const stepNumber = plan.kinds.indexOf(kind) + 1;
        activeKind = kind;
        attempt.stage = kind;
        setStepStatuses((prev) => ({
          ...prev,
          [kind]: ESwapStepStatus.LOADING,
        }));

        if (kind === 'wrap' && plan.wrappedToken) {
          // A second deposit spends native funds again. Both actions must
          // reconcile the same attempt for the lifetime of this review.
          const previous = await recoverWrap();
          if (!mountedRef.current) return;
          if (previous === 'unresolved') {
            attempt.finish('pending');
            setStepStatuses((prev) => ({
              ...prev,
              wrap: ESwapStepStatus.PENDING,
            }));
            return;
          }
          const wrapRes =
            previous ??
            (await sendTwapDirectTransaction({
              networkId,
              wrapAttempt: {
                uuid: wrapAttemptId,
                onSubmission: (result) => {
                  if (result) {
                    broadcastWrap.current = result;
                  } else if (
                    accountUtils.isExternalAccount({
                      accountId: snapshot.accountId,
                    })
                  ) {
                    // External wallets submit during signing and have no local replay record.
                    if (mountedRef.current) setWrapAttemptId(undefined);
                  } else {
                    broadcastWrap.current = 'unresolved';
                  }
                },
              },
              accountId: snapshot.accountId,
              userAddress: snapshot.userAddress,
              feePresetIndex,
              prevNonce: lastBroadcastNonce,
              wrappedInfo: getWrapInfo(plan.wrappedToken),
            }));
          if (!mountedRef.current) return;
          // onSubmission keeps the hash across clicks. Another transfer can
          // consume the next nonce before this review resumes.
          if (!previous) lastBroadcastNonce = wrapRes.nonce;
          const readWrap = () => readWrapReceipt(wrapRes.txid, wrapAttemptId);
          let state = previous?.replay ? await readWrap() : undefined;
          if (!mountedRef.current) return;
          if (previous?.replay && state === 'unseen') {
            // Signing re-estimates the wrap even if the user never reprices.
            const signedGas = new BigNumber(previous.replay.fee.totalNative);
            if (!signedGas.gt(0) || !plan.gasAfterWrap)
              throw transactionFailed();
            const [{ balance }, reserve] = await Promise.all([
              readNativeBalance(),
              reserveForMissingSteps(networkId, plan.gasAfterWrap.missingSteps),
            ]);
            if (!mountedRef.current) return;
            const gasReserve = signedGas
              .plus(plan.gasAfterWrap.estimated)
              .plus(reserve);
            const required = new BigNumber(snapshot.fromAmount).plus(
              gasReserve,
            );
            if (!balance.isFinite() || !required.isFinite())
              throw transactionFailed();
            if (balance.lt(required)) {
              attempt.finish('gasShortfall');
              showGasShortfall(
                snapshot.fromToken.symbol,
                formatTwapNumber(gasReserve, 4),
              );
              setStepStatuses((prev) => ({
                ...prev,
                wrap: ESwapStepStatus.FAILED,
              }));
              return;
            }
            // Consume the one-time relay before dispatch. A lost response
            // must return to receipt checks, even if RPC settings change.
            broadcastWrap.current = { txid: previous.txid };
            await previous.replay.send();
          }
          if (!mountedRef.current) return;
          if (state !== ESwapTxHistoryStatus.SUCCESS) {
            state = await pollTransactionStatus(readWrap);
          }
          if (!mountedRef.current) return;
          const confirmed = state === ESwapTxHistoryStatus.SUCCESS;
          setStepStatuses((prev) => ({
            ...prev,
            wrap: confirmed ? ESwapStepStatus.SUCCESS : ESwapStepStatus.PENDING,
          }));
          if (!confirmed) {
            attempt.finish('pending');
            return;
          }
        } else if (kind === 'approve') {
          const sellTokenInfo = {
            ...plan.effectiveSellToken,
            isNative: false,
            address: plan.effectiveSellToken.contractAddress,
            name:
              plan.effectiveSellToken.name ?? plan.effectiveSellToken.symbol,
          };
          if (plan.shouldResetApprove) {
            attempt.stage = 'resetApprove';
            const resetRes = await sendTwapDirectTransaction({
              networkId,
              accountId: snapshot.accountId,
              userAddress: snapshot.userAddress,
              feePresetIndex,
              prevNonce: lastBroadcastNonce,
              approveInfo: {
                owner: snapshot.userAddress,
                spender: plan.allowanceTarget,
                amount: '0',
                isMax: false,
                tokenInfo: sellTokenInfo,
              },
            });
            lastBroadcastNonce = resetRes.nonce ?? lastBroadcastNonce;
            if (resetRes.txid) {
              await waitForApproval(networkId, resetRes.txid);
            }
          }
          attempt.stage = 'approve';
          const approveRes = await sendTwapDirectTransaction({
            networkId,
            accountId: snapshot.accountId,
            userAddress: snapshot.userAddress,
            feePresetIndex,
            prevNonce: lastBroadcastNonce,
            approveInfo: {
              owner: snapshot.userAddress,
              spender: plan.allowanceTarget,
              amount: plan.requiredApproveAmount,
              isMax: false,
              tokenInfo: sellTokenInfo,
            },
          });
          lastBroadcastNonce = approveRes.nonce ?? lastBroadcastNonce;
          if (approveRes.txid && stepNumber < plan.kinds.length) {
            await waitForApproval(networkId, approveRes.txid);
          }
          if (!mountedRef.current) return;
          setStepStatuses((prev) => ({
            ...prev,
            approve: ESwapStepStatus.SUCCESS,
          }));
        } else if (kind === 'create') {
          const createRes = await sendTwapDirectTransaction({
            networkId,
            accountId: snapshot.accountId,
            userAddress: snapshot.userAddress,
            feePresetIndex,
            prevNonce: lastBroadcastNonce,
            encodedTx: {
              from: snapshot.userAddress,
              to: registration.built.tx.to,
              data: registration.built.tx.data,
              value: registration.built.tx.value,
            },
          });
          attempt.stage = 'persist';
          const createTxId = createRes.txid || generateUUID();
          const localOrder =
            await backgroundApiProxy.serviceSwap.recordTwapCreateBroadcast({
              sessionId,
              createTxId,
            });
          if (mountedRef.current) {
            setStepStatuses((prev) => ({
              ...prev,
              create: ESwapStepStatus.SUCCESS,
            }));
          }
          attempt.finish('recorded', Boolean(createRes.txid));
          onOrderCreated(localOrder);
          return;
        }
      }
    } catch (err) {
      const cancelledByUser = isTwapUserCancelledError(err);
      // A bridge error may contain cancellation text even after a broadcast.
      if (activeKind === 'wrap' && broadcastWrap.current) {
        attempt.finish('pending');
      } else {
        attempt.finish(cancelledByUser ? 'rejected' : 'failed');
      }
      if (mountedRef.current && activeKind) {
        const failedKind = activeKind;
        setStepStatuses((prev) => ({
          ...prev,
          [failedKind]: cancelledByUser
            ? ESwapStepStatus.READY
            : ESwapStepStatus.FAILED,
        }));
      }
      if (!cancelledByUser && !hasAutoToast(err)) {
        Toast.error({
          title: getSafeTwapErrorToastTitle(
            err,
            intl.formatMessage({ id: ETranslations.global_failed }),
          ),
        });
      }
    } finally {
      attempt.finish('interrupted');
      executionLock.current = false;
      if (mountedRef.current) {
        setExecuting(false);
      }
    }
  }, [
    analytics,
    beginAttempt,
    confirmBlocked,
    feePresetIndex,
    getWrapInfo,
    intl,
    networkId,
    onOrderCreated,
    plan,
    showGasShortfall,
    readNativeBalance,
    readWrapReceipt,
    recoverWrap,
    reviewParams,
    sessionId,
    snapshot,
    stepStatuses,
    wrapAttemptId,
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
    if (phase === ESwapReviewRebuildPhase.PreparingExecution) {
      return <Skeleton width={64} height={18} />;
    }
    // Keep the preset selector available without showing the previous preset's fee.
    const fee =
      phase === ESwapReviewRebuildPhase.Error
        ? '--'
        : (estimatedFiatFee ?? estimatedNativeFee ?? '--');
    if (estimatedFiatFee) {
      return (
        <XStack alignItems="center" gap="$2">
          <Select
            testID="swap-twap-fee-preset-select"
            disabled={executing}
            title={intl.formatMessage({
              id: ETranslations.global_est_network_fee,
            })}
            items={feePresetItems}
            value={String(feePresetIndex)}
            onChange={(val) => {
              if (executionLock.current) return;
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
            {fee}
          </NumberSizeableText>
        </XStack>
      );
    }
    return <SizableText size="$bodyMd">{fee}</SizableText>;
  };

  if (visibleTip) {
    return (
      <Dialog.ScrollView
        testID="swap-twap-tip-scroll"
        maxHeight={tipScrollMaxHeight}
        flexGrow={0}
        mx="$-5"
        px="$5"
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
      >
        <PreSwapTipInfo
          isTwap
          quoteShowTip={visibleTip}
          fromToken={snapshot.fromToken}
          toToken={snapshot.toToken}
          fromAmount={snapshot.quote.fromAmount ?? snapshot.fromAmount}
          toAmount={snapshot.quote.toAmount ?? '0'}
          onConfirm={() => {
            analytics.tipContinued();
            setTipConfirmed(true);
          }}
          onCancel={onDismiss}
        />
      </Dialog.ScrollView>
    );
  }

  return (
    <YStack gap="$5">
      <Dialog.ScrollView
        testID="swap-twap-review-scroll"
        maxHeight={reviewScrollMaxHeight}
        flexGrow={0}
        mx="$-5"
        px="$5"
        showsVerticalScrollIndicator
        keyboardShouldPersistTaps="handled"
      >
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
                  <SizableText size="$bodyMd">
                    {COW_SWAP_PROVIDER_NAME}
                  </SizableText>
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

          {plan.wrappedToken ? (
            <Notice
              type="info"
              title={intl.formatMessage(
                { id: ETranslations.swap_twap_unsold_wrapped__title },
                { token: plan.wrappedToken.symbol },
              )}
              description={intl.formatMessage(
                { id: ETranslations.swap_twap_unsold_wrapped__desc },
                {
                  wrappedToken: plan.wrappedToken.symbol,
                  nativeToken: snapshot.fromToken.symbol,
                },
              )}
            />
          ) : null}
        </YStack>
      </Dialog.ScrollView>

      <Button
        testID="swap-twap-confirm-btn"
        flexShrink={0}
        variant="primary"
        size={platformEnv.isNative ? 'large' : 'medium'}
        loading={executing}
        disabled={confirmBlocked}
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
  onDismissStart,
  onClose,
}: {
  title: string;
  snapshot: ITwapReviewSnapshot;
  onOrderCreated: (order: ISwapTwapLocalOrder) => void;
  onDismissStart?: () => void;
  onClose?: () => void;
}) {
  const { highProtectionConfirmedAtMs } = snapshot;
  const twapProtection = {
    protectionMode: snapshot.protectionMode,
    protectionRange: snapshot.priceProtectionPercent,
    ...(highProtectionConfirmedAtMs === undefined
      ? { highProtectionConfirmed: false }
      : { highProtectionConfirmed: true, highProtectionConfirmedAtMs }),
  };
  const analytics = createSwapReviewAnalytics({
    swapSource: snapshot.swapSource,
    twapProtection,
  });
  const beginAttempt = createTwapSubmissionTracker(
    analytics.context().reviewSessionId,
    twapProtection,
  );
  let created = false;
  const dialog = Dialog.show({
    title,
    disableDrag: true,
    showFooter: false,
    showCancelButton: false,
    showConfirmButton: false,
    onCloseStart: () => {
      if (!created) onDismissStart?.();
    },
    onClose: () => {
      analytics.close();
      onClose?.();
    },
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
            analytics={analytics}
            beginAttempt={beginAttempt}
            snapshot={snapshot}
            onDismiss={() => {
              void dialog.close();
            }}
            onOrderCreated={(order) => {
              created = true;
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
