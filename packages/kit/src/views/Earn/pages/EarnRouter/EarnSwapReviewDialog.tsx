import { Dialog, Toast, rootNavigationRef } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  buildMarketGasInfoFeeInfo,
  estimateMarketApproveGasInfos,
  estimateMarketDirectGasInfos,
  prepareMarketDirectUnsignedTx,
  sendMarketDirectUnsignedTxs,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx';
import {
  buildMarketReviewRateDifference,
  buildMarketReviewState,
  shouldSkipMarketSignedPrebuild,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketReviewExecutionUtils';
import { buildMarketReviewShouldFallback } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketSwapBuildUtils';
import {
  buildMarketSwapApprovingTransaction,
  normalizeMarketReviewQuoteResult,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketSwapReviewUtils';
import {
  getGasAccountErrorEntryForError,
  getGasAccountErrorMessageKey,
} from '@onekeyhq/kit/src/views/SignatureConfirm/constants/gasAccountErrorCodes';
import { SwapReviewDialog } from '@onekeyhq/kit/src/views/Swap/pages/components/SwapReviewDialog';
import type { ISwapReviewStepTexts } from '@onekeyhq/kit/src/views/Swap/utils/buildSwapReviewState';
import { checkSwapLatestBalanceSufficient } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import {
  createSwapReviewAnalytics,
  measureSwapReviewStage,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import type {
  ISwapReviewAnalytics,
  ISwapReviewPreparation,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewAnalytics';
import { ESwapReviewRebuildPhase } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewRebuildStateMachine';
import { ESwapReviewApproveTransactionSource } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import type {
  ISwapReviewAdapter,
  ISwapReviewCustomPriorityFee,
  ISwapReviewState,
} from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IApproveInfo,
  IBuildUnsignedTxParams,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { getBroadcastTxContext } from '@onekeyhq/shared/src/errors/utils/broadcastTxErrorUtils';
import { isOneKeyHardwareError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  getGasAccountRequestStage,
  isGasAccountSubmitResultUnknownError,
} from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EScanQrCodeModalPages } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { ICurrencyItem } from '@onekeyhq/shared/types';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IEarnSwapRecovery } from '@onekeyhq/shared/types/earn/funding';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import {
  ESwapApproveTransactionStatus,
  ESwapNetworkFeeLevel,
  ESwapSource,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IBroadcastAcceptedFact,
  ISendTxBaseParams,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import type { IEarnSwapPrepared, IEarnSwapReason } from './earnRouterSwap';
import type { IntlShape } from 'react-intl';

const APPROVAL_POST_MINED_VALIDITY_MS = 60_000;

const EARN_SWAP_REBUILD_REASON_MESSAGE: Record<
  IEarnSwapReason,
  ETranslations | undefined
> = {
  noRoute: ETranslations.swap_page_alert_no_provider_supports_trade,
  unsupported: ETranslations.swap_page_alert_no_provider_supports_trade,
  failed: ETranslations.swap_page_toast_swap_failed,
  expired: ETranslations.global_try_again,
  cancelled: undefined,
  unknown: ETranslations.global_an_error_occurred,
};

function normalizeEarnSwapRebuildError(error: unknown, intl: IntlShape) {
  if (
    !error ||
    typeof error !== 'object' ||
    !('reason' in error) ||
    typeof (error as { reason?: unknown }).reason !== 'string'
  ) {
    return error;
  }
  const reason = (error as { reason: string }).reason as IEarnSwapReason;
  if (!(reason in EARN_SWAP_REBUILD_REASON_MESSAGE)) {
    return error;
  }
  const messageId = EARN_SWAP_REBUILD_REASON_MESSAGE[reason];
  const explicitAutoToast = (error as IOneKeyError).autoToast;
  const localizedError = new OneKeyLocalError(
    intl.formatMessage({
      id: messageId ?? ETranslations.global_an_error_occurred,
    }),
  );
  if (typeof explicitAutoToast === 'boolean') {
    localizedError.autoToast = explicitAutoToast;
  } else if (!messageId) {
    localizedError.autoToast = false;
  }
  return localizedError;
}

export type IEarnSwapReviewDialogOptions = {
  intl: IntlShape;
  currencyInfo: { id: string; symbol: string };
  currencyMap?: Record<string, ICurrencyItem>;
  useGasAccountByDefault?: boolean;
  batchApproveAndSwapEnabled?: boolean;
  rebuildPrepared?: (slippagePercentage: number) => Promise<{
    prepared: IEarnSwapPrepared;
    swapRecovery?: IEarnSwapRecovery;
  }>;
};

type IEarnSwapReviewDialogProps = {
  reviewAnalytics?: ISwapReviewAnalytics;
  onDone: () => void;
  adapter: ISwapReviewAdapter;
  reviewState: ISwapReviewState;
};

export function EarnSwapReviewDialog({
  reviewAnalytics,
  onDone,
  adapter,
  reviewState,
}: IEarnSwapReviewDialogProps) {
  return (
    <SwapReviewDialog
      reviewAnalytics={reviewAnalytics}
      onDone={onDone}
      adapter={adapter}
      reviewState={reviewState}
      storeName={EJotaiContextStoreNames.earnSwapReview}
      disableGlobalApproveSync
      disableSaveSlippageForFutureOrders
      approveTransactionSource={ESwapReviewApproveTransactionSource.SpeedSwap}
      accountSelectorConfig={{
        config: {
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
        },
        enabledNum: [0],
      }}
    />
  );
}

function isUserCancelledSendError(error: unknown) {
  const normalized = error as
    | {
        code?: number;
        key?: string;
        message?: string;
      }
    | undefined;
  return (
    normalized?.key === 'global.cancel' ||
    normalized?.code === 803 ||
    normalized?.message?.toLowerCase().includes('reject') === true
  );
}

function dismissQrCodeModalIfNeeded(accountId: string) {
  if (!accountUtils.isQrAccount({ accountId })) {
    return;
  }
  if (
    rootNavigationRef.current?.canGoBack() &&
    rootNavigationRef.current?.getCurrentRoute()?.name ===
      EScanQrCodeModalPages.ScanQrCodeStack
  ) {
    rootNavigationRef.current?.goBack();
  }
}

function buildReviewStepTexts(
  intl: IntlShape,
  fromSymbol: string,
  providerName?: string,
): ISwapReviewStepTexts {
  return {
    wrap: intl.formatMessage({
      id: ETranslations.swap_page_button_wrap,
    }),
    approveAndSwap: intl.formatMessage({
      id: ETranslations.swap_page_approve_and_swap,
    }),
    approveAndSign: intl.formatMessage({
      id: ETranslations.swap_page_approve_and_sign,
    }),
    revokeApprove: intl.formatMessage(
      {
        id: ETranslations.global_revoke_approve,
      },
      {
        symbol: fromSymbol,
      },
    ),
    approveToken: intl.formatMessage(
      {
        id: ETranslations.swap_page_approve_button,
      },
      {
        token: fromSymbol,
      },
    ),
    approveTokenWithTarget: intl.formatMessage(
      {
        id: ETranslations.swap_page_approve_button,
      },
      {
        token: fromSymbol,
        target: providerName,
      },
    ),
    signAndSubmit: intl.formatMessage({
      id: ETranslations.swap_review_sign_and_submit,
    }),
    sign: intl.formatMessage({
      id: ETranslations.global_sign,
    }),
    confirmSwap: intl.formatMessage({
      id: ETranslations.swap_review_confirm_swap,
    }),
    swap: intl.formatMessage({
      id: ETranslations.global_swap,
    }),
  };
}

async function buildApproveUnsignedTxs({
  approveInfos,
  accountId,
  networkId,
}: {
  approveInfos?: IApproveInfo[];
  accountId: string;
  networkId: string;
}) {
  if (!accountId || !networkId || !approveInfos?.length) {
    return undefined;
  }
  const unsignedTxArr = [];
  let prevNonce: number | undefined;
  for (const approveInfo of approveInfos) {
    const unsignedTx =
      await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx({
        networkId,
        accountId,
        approveInfo,
        prevNonce,
        isInternalSwap: true,
      });
    prevNonce = unsignedTx.nonce;
    unsignedTxArr.push(unsignedTx);
  }
  return unsignedTxArr;
}

async function assertFromTokenBalanceSufficient({
  intl,
  token,
  amount,
  accountAddress,
  accountId,
}: {
  intl: IntlShape;
  token: ISwapToken;
  amount: string;
  accountAddress: string;
  accountId: string;
}) {
  const check = (await checkSwapLatestBalanceSufficient({
    token,
    amount,
    accountAddress,
    accountId,
  })) as
    | { isSufficient: true }
    | {
        isSufficient: false;
        tokenSymbol: string;
      };
  if (!check.isSufficient) {
    throw new OneKeyLocalError(
      intl.formatMessage(
        { id: ETranslations.swap_page_toast_insufficient_balance_title },
        { token: check.tokenSymbol || token.symbol },
      ),
    );
  }
}

export type IEarnSwapFallbackConfirmRequest = {
  approvesInfo?: IApproveInfo[];
  feeInfo?: IFeeInfoUnit;
  feeInfos?: IFeeInfoUnit[];
};

export async function openEarnSwapReviewConfirm({
  prepared: initialPrepared,
  options,
  signal,
  canOpen,
  assertSendable,
  onPreparedUpdated,
  onBeforeSwapSend,
  onSwapSent,
  onLateBroadcastAccepted,
  onUncertainSwapSend,
  onSafePreSendFail,
  onFallbackToTxConfirm,
  onDialogClosed,
}: {
  prepared: IEarnSwapPrepared;
  options: IEarnSwapReviewDialogOptions;
  signal: AbortSignal;
  canOpen?: () => boolean;
  assertSendable: () => Promise<void>;
  onPreparedUpdated: (
    nextPrepared: IEarnSwapPrepared,
    nextSwapRecovery?: IEarnSwapRecovery,
  ) => void;
  onBeforeSwapSend: (swapTxUuid?: string) => Promise<void>;
  onSwapSent: (txId: string, sent?: ISendTxOnSuccessData) => Promise<void>;
  onLateBroadcastAccepted?: (fact: IBroadcastAcceptedFact) => Promise<void>;
  onUncertainSwapSend: () => void;
  onSafePreSendFail: () => void;
  onFallbackToTxConfirm: (
    request: IEarnSwapFallbackConfirmRequest,
  ) => Promise<void>;
  onDialogClosed: () => void;
}) {
  const { intl, currencyInfo, currencyMap, useGasAccountByDefault } = options;
  let currentPrepared = initialPrepared;
  let dialog: IDialogInstance | null = null;
  let startedSpeedApprove = false;
  let bypassCloseSettlement = false;
  let closed = false;
  let nativeBalanceSnapshot: string | undefined;
  let stableSwapUuid: string | undefined;
  let swapAcceptedDirectly = false;
  let lateBroadcastArmed = false;

  const lateBroadcastCandidates = new Map<string, IBroadcastAcceptedFact>();
  const lateBroadcastVerified = new Set<string>();
  const lateBroadcastChecking = new Set<string>();

  const verifyLateBroadcastCandidate = (candidate: IBroadcastAcceptedFact) => {
    const key = `${candidate.uuid}:${candidate.txid}`;
    if (
      !lateBroadcastArmed ||
      swapAcceptedDirectly ||
      !onLateBroadcastAccepted ||
      lateBroadcastVerified.has(key) ||
      lateBroadcastChecking.has(key)
    ) {
      return;
    }
    const checkFact =
      backgroundApiProxy.serviceSend?.getBroadcastAcceptanceFact?.bind(
        backgroundApiProxy.serviceSend,
      );
    if (!checkFact) {
      return;
    }
    lateBroadcastChecking.add(key);
    void checkFact(candidate)
      .then(async (fact) => {
        if (
          swapAcceptedDirectly ||
          fact.status !== 'accepted' ||
          fact.uuid !== candidate.uuid ||
          fact.accountId !== currentPrepared.payer.accountId ||
          fact.networkId !== currentPrepared.payer.networkId ||
          fact.txid !== candidate.txid ||
          lateBroadcastVerified.has(key)
        ) {
          return;
        }
        lateBroadcastVerified.add(key);
        await onLateBroadcastAccepted(candidate);
      })
      .catch(() => undefined)
      .finally(() => {
        lateBroadcastChecking.delete(key);
      });
  };

  const observeLateBroadcastCandidate = (candidate: IBroadcastAcceptedFact) => {
    if (
      !candidate.uuid ||
      !candidate.txid ||
      candidate.accountId !== currentPrepared.payer.accountId ||
      candidate.networkId !== currentPrepared.payer.networkId ||
      (stableSwapUuid && candidate.uuid !== stableSwapUuid)
    ) {
      return;
    }
    const key = `${candidate.uuid}:${candidate.txid}`;
    lateBroadcastCandidates.set(key, candidate);
    verifyLateBroadcastCandidate(candidate);
  };

  const armLateBroadcastVerification = () => {
    if (!onLateBroadcastAccepted || swapAcceptedDirectly) {
      return;
    }
    lateBroadcastArmed = true;
    lateBroadcastCandidates.forEach(verifyLateBroadcastCandidate);
    const checkByUuid =
      backgroundApiProxy.serviceSend?.getBroadcastAcceptanceFactByUuid?.bind(
        backgroundApiProxy.serviceSend,
      );
    if (stableSwapUuid && checkByUuid) {
      const targetUuid = stableSwapUuid;
      void checkByUuid({
        uuid: targetUuid,
        accountId: currentPrepared.payer.accountId,
        networkId: currentPrepared.payer.networkId,
      })
        .then((fact) => {
          if (fact.status === 'accepted' && fact.uuid === targetUuid) {
            observeLateBroadcastCandidate({
              uuid: fact.uuid,
              accountId: fact.accountId,
              networkId: fact.networkId,
              txid: fact.txid,
            });
          }
        })
        .catch(() => undefined);
    }
  };

  let lateObserverActive = false;
  const disposeLateBroadcastObserver = () => {
    if (!lateObserverActive) {
      return;
    }
    lateObserverActive = false;
    appEventBus.off(
      EAppEventBusNames.BatchSendTxBroadcasted,
      observeLateBroadcastCandidate,
    );
  };

  const readAcceptedSwapBroadcastTxId = async () => {
    if (!stableSwapUuid) {
      return undefined;
    }
    const checkByUuid =
      backgroundApiProxy.serviceSend?.getBroadcastAcceptanceFactByUuid?.bind(
        backgroundApiProxy.serviceSend,
      );
    if (!checkByUuid) {
      return undefined;
    }
    try {
      const fact = await checkByUuid({
        uuid: stableSwapUuid,
        accountId: currentPrepared.payer.accountId,
        networkId: currentPrepared.payer.networkId,
      });
      if (
        fact.status === 'accepted' &&
        fact.uuid === stableSwapUuid &&
        fact.txid.trim()
      ) {
        return fact.txid;
      }
    } catch {
      return undefined;
    }
    return undefined;
  };

  const buildRecoveredSentData = (
    txId: string,
    target: IEarnSwapPrepared,
  ): ISendTxOnSuccessData =>
    ({
      signedTx: {
        txid: txId,
        rawTx: '',
        swapInfo: target.execution.swapInfo,
      },
      decodedTx: {
        txid: txId,
        accountId: target.payer.accountId,
        networkId: target.payer.networkId,
      },
    }) as unknown as ISendTxOnSuccessData;

  const isFallbackRequired = (target: IEarnSwapPrepared) =>
    buildMarketReviewShouldFallback({
      networkId: target.payer.networkId,
    }) ||
    accountUtils.isExternalAccount({
      accountId: target.payer.accountId,
    });

  const buildNormalizedQuote = (
    target: IEarnSwapPrepared,
  ): IFetchQuoteResult => {
    const rawQuote =
      target.execution.swapInfo.swapBuildResData?.result ??
      target.buildRes.result;
    const shouldApprove = target.approvesInfo.length > 0;
    const shouldResetApprove =
      target.approvesInfo.length > 1 && target.approvesInfo[0]?.amount === '0';
    const spenderAddress =
      target.approvesInfo[target.approvesInfo.length - 1]?.spender;
    return normalizeMarketReviewQuoteResult({
      quoteResult: rawQuote,
      shouldApprove,
      shouldResetApprove,
      spenderAddress,
      amount: rawQuote.fromAmount ?? target.execution.swapInfo.sender.amount,
    });
  };

  const buildUnsignedParamsFor = (
    target: IEarnSwapPrepared,
  ): ISendTxBaseParams & IBuildUnsignedTxParams =>
    ({
      networkId: target.payer.networkId,
      accountId: target.payer.accountId,
      transfersInfo: target.execution.transferInfo
        ? [target.execution.transferInfo]
        : undefined,
      encodedTx: target.execution.encodedTx,
      swapInfo: target.execution.swapInfo,
      isInternalSwap: true,
    }) as ISendTxBaseParams & IBuildUnsignedTxParams;

  const createBaseReviewState = (
    target: IEarnSwapPrepared,
    estimateNetworkFeeLoading: boolean,
    netWorkFee?: ISwapReviewState['preSwapData']['netWorkFee'],
  ): ISwapReviewState => {
    const quoteResult = buildNormalizedQuote(target);
    const { swapInfo } = target.execution;
    const fromToken = swapInfo.sender.token;
    const toToken = swapInfo.receiver.token;
    const shouldFallback = isFallbackRequired(target);
    const nextState = buildMarketReviewState({
      accountId: target.payer.accountId,
      networkId: target.payer.networkId,
      fromToken,
      toToken,
      fromTokenAmount: quoteResult.fromAmount ?? swapInfo.sender.amount,
      toTokenAmount: quoteResult.toAmount ?? swapInfo.receiver.amount,
      quoteResult,
      shouldFallback,
      slippage: quoteResult.slippage,
      rateDifference: buildMarketReviewRateDifference({
        quoteResult,
        swapInfo,
        defaultTokenCurrency: 'usd',
        currencyMap,
      }),
      texts: buildReviewStepTexts(
        intl,
        fromToken.symbol,
        quoteResult.info.providerName,
      ),
    });
    return {
      steps: nextState.steps,
      preSwapData: {
        ...nextState.preSwapData,
        swapBuildLoading: false,
        estimateNetworkFeeLoading,
        swapBuildResultData: {
          swapInfo,
          encodedTx: target.execution.encodedTx,
          transferInfo: target.execution.transferInfo,
        },
        netWorkFee,
      },
      quoteResult,
    };
  };

  const estimateReviewState = async ({
    target,
    networkFeeLevel = ESwapNetworkFeeLevel.MEDIUM,
    customPriorityFee,
    reviewPreparation,
    onExecutionReady,
  }: {
    target: IEarnSwapPrepared;
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
    reviewPreparation?: ISwapReviewPreparation;
    onExecutionReady?: (reviewState: ISwapReviewState) => void;
  }): Promise<ISwapReviewState> => {
    const quoteResult = buildNormalizedQuote(target);
    let netWorkFee: ISwapReviewState['preSwapData']['netWorkFee'];
    const previousFailedStage = reviewPreparation?.failedStage;
    const previousMessage = reviewPreparation?.message;
    try {
      const approveUnsignedTxArr = await measureSwapReviewStage(
        quoteResult.allowanceResult ? reviewPreparation : undefined,
        'approveTx',
        () =>
          buildApproveUnsignedTxs({
            approveInfos: target.approvesInfo,
            accountId: target.payer.accountId,
            networkId: target.payer.networkId,
          }),
      );
      const shouldEstimateApproveOnly = Boolean(
        quoteResult.swapShouldSignedData && approveUnsignedTxArr?.length,
      );
      const shouldSkipSignedPrebuild = shouldSkipMarketSignedPrebuild({
        quoteResult,
        approveUnsignedTxCount: approveUnsignedTxArr?.length,
      });
      const buildUnsignedParams = buildUnsignedParamsFor(target);
      const preparedUnsignedTx =
        !shouldEstimateApproveOnly && !shouldSkipSignedPrebuild
          ? await measureSwapReviewStage(reviewPreparation, 'prepareTx', () =>
              prepareMarketDirectUnsignedTx({
                accountId: target.payer.accountId,
                networkId: target.payer.networkId,
                buildUnsignedParams,
                approveUnsignedTxArr,
              }),
            )
          : undefined;
      if (!target.execution.encodedTx && preparedUnsignedTx?.encodedTx) {
        target.execution = {
          ...target.execution,
          encodedTx: preparedUnsignedTx.encodedTx,
        };
      }
      onExecutionReady?.(createBaseReviewState(target, true, undefined));
      if (shouldEstimateApproveOnly) {
        const feeState = await estimateMarketApproveGasInfos({
          analyticsSwapInfo: target.execution.swapInfo,
          reviewPreparation,
          accountAddress: target.payer.address,
          accountId: target.payer.accountId,
          networkId: target.payer.networkId,
          approveUnsignedTxArr: approveUnsignedTxArr ?? [],
          networkFeeLevel,
          customPriorityFee,
        });
        netWorkFee = {
          gasInfos: feeState.gasInfos,
          gasFeeFiatValue: feeState.gasFeeFiatValue,
        };
      } else if (!shouldSkipSignedPrebuild) {
        const feeState = await estimateMarketDirectGasInfos({
          reviewPreparation,
          accountAddress: target.payer.address,
          accountId: target.payer.accountId,
          networkId: target.payer.networkId,
          buildUnsignedParams: buildUnsignedParamsFor(target),
          approveUnsignedTxArr,
          quoteResult,
          networkFeeLevel,
          customPriorityFee,
          preparedUnsignedTx,
          gasAccountAnalytics: {
            fiatCurrency: currencyInfo.id,
            useGasAccountByDefault,
          },
        });
        if (
          !target.execution.encodedTx &&
          feeState.preparedUnsignedTx.encodedTx
        ) {
          target.execution = {
            ...target.execution,
            encodedTx: feeState.preparedUnsignedTx.encodedTx,
          };
        }
        if (target === currentPrepared) {
          nativeBalanceSnapshot = feeState.gasAccountAnalyticsNativeBalance;
        }
        netWorkFee = {
          gasInfos: feeState.gasInfos,
          gasFeeFiatValue: feeState.gasFeeFiatValue,
        };
      }
    } catch {
      if (reviewPreparation) {
        reviewPreparation.failedStage = previousFailedStage;
        reviewPreparation.message = previousMessage;
      }
      netWorkFee = undefined;
    }
    return createBaseReviewState(target, false, netWorkFee);
  };

  const closeDialogOnly = async () => {
    bypassCloseSettlement = true;
    closed = true;
    disposeLateBroadcastObserver();
    if (startedSpeedApprove) {
      startedSpeedApprove = false;
      void backgroundApiProxy.serviceSwap.closeSpeedSwapApproving();
    }
    await dialog?.close();
  };

  const runGuardCheck = async () => {
    try {
      await assertSendable();
    } catch (error) {
      if (error instanceof BeforeSendAbortError) {
        await closeDialogOnly();
        error.onAbort();
      }
      throw error;
    }
  };

  const handOffToFallbackConfirm = async ({
    approvesInfo,
    networkFeeLevel,
    customPriorityFee,
  }: {
    approvesInfo?: IApproveInfo[];
    networkFeeLevel?: ESwapNetworkFeeLevel;
    customPriorityFee?: ISwapReviewCustomPriorityFee;
  }) => {
    let feeInfo: IFeeInfoUnit | undefined;
    let feeInfos: IFeeInfoUnit[] | undefined;
    const isTronTx = networkUtils.isTronNetworkByNetworkId(
      currentPrepared.payer.networkId,
    );
    const canAttachPresetFeeInfo =
      !isTronTx && Boolean(networkFeeLevel || customPriorityFee);
    if (canAttachPresetFeeInfo) {
      try {
        const quoteResult = buildNormalizedQuote(currentPrepared);
        const approveUnsignedTxArr = await buildApproveUnsignedTxs({
          approveInfos: approvesInfo,
          accountId: currentPrepared.payer.accountId,
          networkId: currentPrepared.payer.networkId,
        });
        if (approveUnsignedTxArr?.length) {
          const feeState = await estimateMarketDirectGasInfos({
            accountAddress: currentPrepared.payer.address,
            accountId: currentPrepared.payer.accountId,
            networkId: currentPrepared.payer.networkId,
            buildUnsignedParams: buildUnsignedParamsFor(currentPrepared),
            approveUnsignedTxArr,
            networkFeeLevel,
            customPriorityFee,
            quoteResult,
          });
          const resolved = feeState.gasInfos.map((entry) =>
            buildMarketGasInfoFeeInfo(entry.gasInfo),
          );
          if (
            resolved.length === approveUnsignedTxArr.length + 1 &&
            resolved.every((item) => item.gas || item.gasEIP1559)
          ) {
            feeInfos = resolved;
          }
        } else {
          const feeState = await estimateMarketDirectGasInfos({
            accountAddress: currentPrepared.payer.address,
            accountId: currentPrepared.payer.accountId,
            networkId: currentPrepared.payer.networkId,
            buildUnsignedParams: buildUnsignedParamsFor(currentPrepared),
            networkFeeLevel,
            customPriorityFee,
            quoteResult,
          });
          const gasInfo =
            feeState.gasInfos[feeState.gasInfos.length - 1]?.gasInfo;
          const nextFeeInfo = gasInfo
            ? buildMarketGasInfoFeeInfo(gasInfo)
            : undefined;
          if (nextFeeInfo && (nextFeeInfo.gas || nextFeeInfo.gasEIP1559)) {
            feeInfo = nextFeeInfo;
          }
        }
      } catch {
        feeInfo = undefined;
        feeInfos = undefined;
      }
    }
    await closeDialogOnly();
    await onFallbackToTxConfirm({
      approvesInfo,
      feeInfo,
      feeInfos,
    });
  };

  const reviewAnalytics = createSwapReviewAnalytics({
    swapSource: ESwapSource.EARN,
  });

  const adapter: ISwapReviewAdapter = {
    prepareReview: ({
      reviewPreparation,
      networkFeeLevel,
      customPriorityFee,
    } = {}) =>
      estimateReviewState({
        target: currentPrepared,
        networkFeeLevel,
        customPriorityFee,
        reviewPreparation,
      }),
    rebuildReview: options.rebuildPrepared
      ? async ({
          slippagePercentage,
          networkFeeLevel,
          customPriorityFee,
          isCurrent,
          onPhaseChange,
          onExecutionReady,
        }) => {
          onPhaseChange(ESwapReviewRebuildPhase.BuildingTransaction);
          let rebuilt: Awaited<
            ReturnType<
              NonNullable<IEarnSwapReviewDialogOptions['rebuildPrepared']>
            >
          >;
          try {
            rebuilt = await options.rebuildPrepared!(slippagePercentage);
          } catch (error) {
            throw normalizeEarnSwapRebuildError(error, intl);
          }
          if (!isCurrent()) {
            const staleError = new OneKeyLocalError(
              'Swap review changed while rebuilding',
            );
            staleError.autoToast = false;
            throw staleError;
          }
          currentPrepared = rebuilt.prepared;
          onPreparedUpdated(rebuilt.prepared, rebuilt.swapRecovery);
          onPhaseChange(ESwapReviewRebuildPhase.PreparingExecution);
          return estimateReviewState({
            target: currentPrepared,
            networkFeeLevel,
            customPriorityFee,
            onExecutionReady,
          });
        }
      : undefined,
    buildApproveInfos: () => currentPrepared.approvesInfo,
    sendApproveTx: async ({
      amount,
      gasInfos,
      isResetApprove,
      networkFeeLevel,
      customPriorityFee,
      quoteResult,
      onBroadcast,
      onCancel,
    }) => {
      await runGuardCheck();
      if (isFallbackRequired(currentPrepared)) {
        await handOffToFallbackConfirm({
          approvesInfo: currentPrepared.approvesInfo,
          networkFeeLevel,
          customPriorityFee,
        });
        return;
      }
      const matchedApproveInfo = currentPrepared.approvesInfo.find((item) =>
        isResetApprove ? item.amount === '0' : item.amount !== '0',
      );
      const targetApproveAmount =
        currentPrepared.approvesInfo.find((item) => item.amount !== '0')
          ?.amount ?? amount;
      const spenderAddress =
        matchedApproveInfo?.spender ??
        quoteResult.allowanceResult?.allowanceTarget;
      if (!spenderAddress) {
        throw new OneKeyLocalError(
          'Earn swap review approve requires spender.',
        );
      }
      const approveInfo: IApproveInfo = matchedApproveInfo ?? {
        owner: currentPrepared.payer.address,
        spender: spenderAddress,
        amount: isResetApprove ? '0' : targetApproveAmount,
        isMax: false,
        tokenInfo: {
          ...quoteResult.fromTokenInfo,
          isNative: Boolean(quoteResult.fromTokenInfo.isNative),
          address: quoteResult.fromTokenInfo.contractAddress,
          name:
            quoteResult.fromTokenInfo.name ?? quoteResult.fromTokenInfo.symbol,
        },
        swapApproveRes: undefined,
      };
      const approvingTransaction = {
        ...buildMarketSwapApprovingTransaction({
          analyticsSwapInfo: currentPrepared.execution.swapInfo,
          quoteResult,
          amount: targetApproveAmount,
          useAddress: currentPrepared.payer.address,
          spenderAddress,
          isResetApprove,
        }),
        disableMarketResetAutoContinue: true,
      };
      try {
        startedSpeedApprove = true;
        await backgroundApiProxy.serviceSwap.setSpeedSwapApprovingTransaction(
          approvingTransaction,
        );
        const data = await sendMarketDirectUnsignedTxs({
          analyticsSwapInfo: approvingTransaction.analyticsSwapInfo,
          accountAddress: currentPrepared.payer.address,
          accountId: currentPrepared.payer.accountId,
          networkId: currentPrepared.payer.networkId,
          buildUnsignedParams: {
            accountId: currentPrepared.payer.accountId,
            networkId: currentPrepared.payer.networkId,
            approveInfo,
            isInternalSwap: true,
          } as ISendTxBaseParams & IBuildUnsignedTxParams,
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
        });
        const txId = data[0]?.signedTx.txid;
        const approveAmount =
          data[0]?.approveInfo?.amount ?? approveInfo.amount;
        if (!txId) {
          return;
        }
        currentPrepared.validUntil = Math.max(
          currentPrepared.validUntil,
          Date.now() + APPROVAL_POST_MINED_VALIDITY_MS,
        );
        if (!isResetApprove) {
          void backgroundApiProxy.serviceNotification.blockNotificationForTxId({
            networkId: currentPrepared.payer.networkId,
            tx: txId,
          });
        }
        await backgroundApiProxy.serviceSwap.setSpeedSwapApprovingTransaction({
          ...approvingTransaction,
          txId,
          amount: approveAmount,
          resetApproveIsMax: Boolean(data[0]?.approveInfo?.isMax),
        });
        onBroadcast?.({
          txHash: txId,
          amount: approveAmount,
        });
      } catch (error) {
        if (isUserCancelledSendError(error)) {
          await backgroundApiProxy.serviceSwap.setSpeedSwapApprovingTransaction(
            {
              ...approvingTransaction,
              status: ESwapApproveTransactionStatus.CANCEL,
            },
          );
          onCancel?.();
          return;
        }
        void backgroundApiProxy.serviceSwap.closeSpeedSwapApproving();
        throw error;
      } finally {
        dismissQrCodeModalIfNeeded(currentPrepared.payer.accountId);
      }
    },
    sendSwapTx: async ({
      approvesInfo,
      gasInfos,
      networkFeeLevel,
      customPriorityFee,
      onBroadcast,
      onCancel,
    } = {}) => {
      await runGuardCheck();
      await assertFromTokenBalanceSufficient({
        intl,
        token: currentPrepared.execution.swapInfo.sender.token,
        amount: currentPrepared.execution.swapInfo.sender.amount,
        accountAddress: currentPrepared.payer.address,
        accountId: currentPrepared.payer.accountId,
      });
      if (!approvesInfo?.length && currentPrepared.approvesInfo.length > 0) {
        currentPrepared = {
          ...currentPrepared,
          approvesInfo: [],
        };
        onPreparedUpdated(currentPrepared);
      }
      if (isFallbackRequired(currentPrepared)) {
        await handOffToFallbackConfirm({
          approvesInfo: approvesInfo?.length ? approvesInfo : undefined,
          networkFeeLevel,
          customPriorityFee,
        });
        return;
      }
      const quoteResult = buildNormalizedQuote(currentPrepared);
      let swapSignAttempted = false;
      let pendingSignIsApprove = false;
      let broadcastedSwapTxId: string | undefined;
      try {
        const approveUnsignedTxArr = await buildApproveUnsignedTxs({
          approveInfos: approvesInfo,
          accountId: currentPrepared.payer.accountId,
          networkId: currentPrepared.payer.networkId,
        });
        const data = await sendMarketDirectUnsignedTxs({
          shouldReportSendError: (error) => !isUserCancelledSendError(error),
          accountAddress: currentPrepared.payer.address,
          accountId: currentPrepared.payer.accountId,
          networkId: currentPrepared.payer.networkId,
          buildUnsignedParams: buildUnsignedParamsFor(currentPrepared),
          approveUnsignedTxArr,
          quoteResult,
          gasInfos,
          networkFeeLevel,
          customPriorityFee,
          preserveBroadcastTxIdOnError: true,
          validateFinalUnsignedTx: async (unsignedTxItem) => {
            pendingSignIsApprove = Boolean(unsignedTxItem.approveInfo);
            await runGuardCheck();
            if (pendingSignIsApprove) {
              return;
            }
            if (stableSwapUuid && unsignedTxItem.uuid !== stableSwapUuid) {
              unsignedTxItem.uuid = stableSwapUuid;
            }
            stableSwapUuid ??= unsignedTxItem.uuid;
          },
          onBeforeSignAndSend: async () => {
            if (pendingSignIsApprove) {
              return;
            }
            await runGuardCheck();
            swapSignAttempted = true;
            await onBeforeSwapSend(stableSwapUuid);
          },
          onBroadcast: (signedTx) => {
            if (
              signedTx.txid &&
              (signedTx.swapInfo || currentPrepared.approvesInfo.length === 0)
            ) {
              broadcastedSwapTxId = signedTx.txid;
            }
          },
          gasAccountAnalytics: {
            fiatCurrency: currencyInfo.id,
            nativeBalance: nativeBalanceSnapshot,
            useGasAccountByDefault,
          },
        });
        const swaps = data.filter(
          (item) =>
            !item.approveInfo &&
            item.signedTx.txid &&
            (item.signedTx.swapInfo ||
              currentPrepared.approvesInfo.length === 0),
        );
        if (swaps.length === 1) {
          const [sent] = swaps;
          swapAcceptedDirectly = true;
          await onSwapSent(sent.signedTx.txid, sent);
          onBroadcast?.({
            txHash: sent.signedTx.txid,
            gasFeeFiatValue: sent.decodedTx?.totalFeeFiatValue,
            gasFeeInNative: sent.decodedTx?.totalFeeInNative,
          });
        } else {
          onUncertainSwapSend();
          armLateBroadcastVerification();
        }
      } catch (error) {
        const directRecoveredTxId =
          broadcastedSwapTxId ??
          getBroadcastTxContext(error, currentPrepared.payer.networkId)?.txId;
        if (directRecoveredTxId) {
          swapAcceptedDirectly = true;
          const recoveredSent = buildRecoveredSentData(
            directRecoveredTxId,
            currentPrepared,
          );
          await onSwapSent(directRecoveredTxId, recoveredSent).catch(() => {
            onUncertainSwapSend();
          });
          onBroadcast?.({ txHash: directRecoveredTxId });
          return;
        }
        if (isUserCancelledSendError(error)) {
          onSafePreSendFail();
          onCancel?.();
          return;
        }
        const acceptedByUuidTxId = swapSignAttempted
          ? await readAcceptedSwapBroadcastTxId()
          : undefined;
        if (acceptedByUuidTxId) {
          swapAcceptedDirectly = true;
          const recoveredSent = buildRecoveredSentData(
            acceptedByUuidTxId,
            currentPrepared,
          );
          await onSwapSent(acceptedByUuidTxId, recoveredSent).catch(() => {
            onUncertainSwapSend();
          });
          onBroadcast?.({ txHash: acceptedByUuidTxId });
          return;
        }
        const failedOnHardwareDevice =
          !accountUtils.isExternalAccount({
            accountId: currentPrepared.payer.accountId,
          }) && isOneKeyHardwareError(error);
        if (!swapSignAttempted || failedOnHardwareDevice) {
          onSafePreSendFail();
        } else if (isGasAccountSubmitResultUnknownError(error)) {
          onUncertainSwapSend();
          armLateBroadcastVerification();
        } else {
          onUncertainSwapSend();
          armLateBroadcastVerification();
        }
        const gasAccountStage = getGasAccountRequestStage(error);
        const gasAccountEntry = getGasAccountErrorEntryForError(
          error,
          gasAccountStage,
        );
        if (gasAccountEntry) {
          (error as IOneKeyError).autoToast = false;
          if (!gasAccountEntry.suppressToast) {
            Toast.error({
              title: intl.formatMessage({
                id: getGasAccountErrorMessageKey(
                  gasAccountEntry,
                  gasAccountStage,
                ),
              }),
            });
          }
        }
        throw error;
      } finally {
        dismissQrCodeModalIfNeeded(currentPrepared.payer.accountId);
      }
    },
    sendWrappedTx: () =>
      Promise.reject(
        new OneKeyLocalError('Wrapped swap is handled directly by Earn.'),
      ),
    sendSignMessage: () =>
      Promise.reject(
        new OneKeyLocalError('Signed-order swap is unsupported in Earn.'),
      ),
  };

  let initialReviewState: ISwapReviewState;
  if (isFallbackRequired(currentPrepared)) {
    initialReviewState = createBaseReviewState(currentPrepared, false);
  } else {
    initialReviewState = await estimateReviewState({
      target: currentPrepared,
    });
  }

  if (signal.aborted || (canOpen && !canOpen())) {
    onDialogClosed();
    return;
  }

  if (onLateBroadcastAccepted) {
    lateObserverActive = true;
    appEventBus.on(
      EAppEventBusNames.BatchSendTxBroadcasted,
      observeLateBroadcastCandidate,
    );
  }

  const onAbort = () => {
    if (closed) return;
    closed = true;
    void dialog?.close();
  };
  signal.addEventListener('abort', onAbort, { once: true });

  dialog = Dialog.show({
    title: intl.formatMessage({
      id: ETranslations.global_review_order,
    }),
    showFooter: false,
    showCancelButton: false,
    showConfirmButton: false,
    onClose: () => {
      signal.removeEventListener('abort', onAbort);
      disposeLateBroadcastObserver();
      reviewAnalytics.close('user');
      if (startedSpeedApprove) {
        startedSpeedApprove = false;
        void backgroundApiProxy.serviceSwap.closeSpeedSwapApproving();
      }
      if (bypassCloseSettlement) {
        return;
      }
      closed = true;
      onDialogClosed();
    },
    renderContent: (
      <EarnSwapReviewDialog
        reviewAnalytics={reviewAnalytics}
        adapter={adapter}
        reviewState={initialReviewState}
        onDone={() => void dialog?.close()}
      />
    ),
  });
}
