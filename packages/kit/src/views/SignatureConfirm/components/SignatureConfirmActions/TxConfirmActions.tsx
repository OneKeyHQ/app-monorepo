/* cspell:ignore Infini */
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { findLastIndex, isNil, isUndefined } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  Page,
  Stack,
  Toast,
  YStack,
  rootNavigationRef,
  usePageUnMounted,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IPageNavigationProp } from '@onekeyhq/components';
import type { IEncodedTxEvm } from '@onekeyhq/core/src/chains/evm/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import useDappApproveAction from '@onekeyhq/kit/src/hooks/useDappApproveAction';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import type { IHasId, LinkedDeck } from '@onekeyhq/kit/src/hooks/useLinkedList';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useScopedAcknowledgement } from '@onekeyhq/kit/src/hooks/useScopedAcknowledgement';
import useShouldRejectDappAction from '@onekeyhq/kit/src/hooks/useShouldRejectDappAction';
import {
  useCustomRpcStatusAtom,
  useDecodedTxsAtom,
  useDecodedTxsInitAtom,
  useEffectiveFeePayerAtom,
  useFeeCustomSaveAtom,
  useGasAccountUiStateAtom,
  useIsGasAccountSubmitResultUnknown,
  useMegafuelEligibleAtom,
  useNativeTokenInfoAtom,
  useNativeTokenTransferAmountToUpdateAtom,
  usePayWithTokenInfoAtom,
  usePreCheckTxStatusAtom,
  useSendFeeStatusAtom,
  useSendSelectedFeeInfoAtom,
  useSendTxStatusAtom,
  useSignatureConfirmActions,
  useTronResourceRentalInfoAtom,
  useTxAdvancedSettingsAtom,
  useTxFeeInfoInitAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useGasAccountAnalyticsContext } from '@onekeyhq/kit/src/views/SignatureConfirm/hooks/useGasAccountAnalyticsContext';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { isSwapReviewQuoteExpiredWithoutSubmission } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import {
  EGasAccountRequestStage,
  getGasAccountErrorCode,
  isGasAccountSubmitCancelledError,
} from '@onekeyhq/shared/src/errors/utils/gasAccountErrorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IGasAccountActionParams,
  IGasAccountAnalyticsContext,
} from '@onekeyhq/shared/src/logger/scopes/transaction/types';
import {
  ERootRoutes,
  EScanQrCodeModalPages,
} from '@onekeyhq/shared/src/routes';
import type { IModalSendParamList } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsEmptyData } from '@onekeyhq/shared/src/utils/evmUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getTxnType } from '@onekeyhq/shared/src/utils/txActionUtils';
import type { IWcPayPreBroadcastRecord } from '@onekeyhq/shared/src/walletConnect/payTypes';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';
import type { IGasAccountScenario } from '@onekeyhq/shared/types/fee';
import type { IEncodedTxLightning } from '@onekeyhq/shared/types/lightning';
import type { IPrimeFreeTrialBroadcastUsage } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import { ESendPreCheckTimingEnum } from '@onekeyhq/shared/types/send';
import {
  EReplaceTxType,
  type IBroadcastAcceptedFact,
  type IReplaceTxInfo,
  type ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import {
  EGasAccountErrorStrategy,
  getGasAccountErrorEntryForError,
} from '../../constants/gasAccountErrorCodes';
import { usePreCheckFeeInfo } from '../../hooks/usePreCheckFeeInfo';
import { SignatureConfirmTestIDs } from '../../testIDs';
import { isGasSponsoredAnalyticsContext } from '../../utils/gasAccountAnalytics';
import {
  CONFIRM_WIDE_BUTTON,
  useConfirmModalFooterProps,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  ConfirmSheetFooterCurtain,
  useConfirmSheetFooterProps,
} from '../ConfirmSheet/ConfirmSheetHeight';
import { showCustomHexDataAlert } from '../CustomHexDataAlert';
import { SignGuardConfirmButton } from '../SignatureConfirmPage/SignGuardButton';
import {
  GoAheadButton,
  LookButton,
  SIGN_GUARD_FINDING_SURFACE,
  SignGuardFindingFooter,
} from '../SignatureConfirmPage/SignGuardFindingFooter';
import { useSignGuardPushFooter } from '../SignatureConfirmPage/SignGuardPush';
import {
  showSignGuardNotSent,
  useSignGuardHardwareCancel,
  useSignGuardWait,
} from '../SignatureConfirmPage/signGuardTiming';
import { useSignGuardPreviousSurface } from '../SignatureConfirmPage/SignGuardWords';
import TxFeeInfo from '../TxFee';

import { useConfirmGlyph } from './useConfirmGlyph';

import type { ISecurityCheckConfirmation } from '../SecurityCheckCard';
import type { ISignGuardSurface } from '../SignatureConfirmPage/SignGuardWords';
import type { ISignGuardFooterState } from '../SignatureConfirmPage/useSignGuardDetails';

function muteHandledErrorToast(error: unknown) {
  const e = error as IOneKeyError | undefined;
  if (e) {
    e.autoToast = false;
  }
}

// The wallet's own send floats in the confirm sheet over its form (T1.3). Once it is sent, the sheet and the form under
// it leave in one change, so iOS dismisses them together. False when they aren't both there.
function closeConfirmSheetWithSendForm() {
  const state = rootNavigationRef.current?.getRootState();
  if (!state) {
    return false;
  }
  const sheetIndex = findLastIndex(
    state.routes,
    (route) => route.name === ERootRoutes.ConfirmSheet,
  );
  if (
    sheetIndex < 1 ||
    state.routes[sheetIndex - 1].name !== ERootRoutes.Modal
  ) {
    return false;
  }
  const routes = state.routes.filter(
    (_route, index) => index !== sheetIndex && index !== sheetIndex - 1,
  );
  rootNavigationRef.current?.reset({
    ...state,
    routes,
    index: routes.length - 1,
  });
  return true;
}

// Going ahead with an unusually high fee takes a hold, as a warning does (T3.10).
const HIGH_FEE_HOLD_MS = 1000;

type IProps = {
  accountId: string;
  networkId: string;
  // A site's request from a wallet that isn't backed up waits for the backup (S5.2).
  isWalletNotBackedUp?: boolean;
  onSuccess?: (data: ISendTxOnSuccessData[]) => void;
  onLateBroadcastAccepted?: (
    fact: IBroadcastAcceptedFact,
  ) => void | Promise<void>;
  onFail?: (error: Error) => void;
  onSafePreSendFail?: (error: Error) => void;
  onCancel?: () => void;
  onBeforeSend?: (params?: {
    preSendTx?: { txid: string; orderId?: string };
  }) => void | Promise<void>;
  onBeforePreActions?: () => void | Promise<void>;
  reviewQuoteValidUntil?: number;
  broadcastDeadline?: number;
  beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
  freeTrialUsage?: IPrimeFreeTrialBroadcastUsage;
  wcPayPreBroadcastRecord?: IWcPayPreBroadcastRecord;
  sourceInfo?: IDappSourceInfo;
  signOnly?: boolean;
  transferPayload?: ITransferPayload;
  useFeeInTx?: boolean;
  feeInfoEditable?: boolean;
  popStack?: boolean;
  // Review-only: hide the confirm action entirely (batch psbt drill-down
  // for an already-signed item — re-signing must not be offered).
  readOnly?: boolean;
  // Label the cancel button "Back" when the page was pushed onto a stack
  // that cancel simply returns to.
  cancelAsBack?: boolean;
  isQueueMode?: boolean;
  unsignedTxQueue?: LinkedDeck<IUnsignedTxPro & IHasId>;
  gasAccountScenario?: IGasAccountScenario;
  securityCheckConfirmation: ISecurityCheckConfirmation;
  securityCheckAcknowledgementKey: string;
  // SignGuard looked and found nothing: the button says "Checked" as the check ends.
  isSecurityCheckNothingFound?: boolean;
  // The new confirm page: one button carries SignGuard's check.
  isNewLayout?: boolean;
  // A page open in place of the request: the network fee's choices have no button until a pick brings the request back
  // (T3.2), their custom fields have Save (T3.3), the raw data has none (S7.2).
  inPlacePage?:
    | 'feeChoices'
    | 'feeCustom'
    | 'approvalChoices'
    | 'approvalCustom'
    | 'data';
  // The approval amount's Custom: its Save, while its field is open (T4.2).
  approvalCustomSave?: ITxFeeCustomSave;
  // The fee's choices were opened for an unusually high fee: a hold goes ahead with it (T3.10).
  isHighFeeReview?: boolean;
  onReviewHighFee?: () => void;
  signGuard?: ISignGuardFooterState;
  // What there is to accept so far, so a confirmed request still waiting for the check can tell a new finding.
  securityCheckRiskKey?: string;
  // The check ran past its limit: the button confirms as usual while it carries on.
  isSignGuardPastLimit?: boolean;
  // iPhone: the wallet's own send floats over its form, and both close once it is sent (T1.3).
  isOverSendForm?: boolean;
};

const FOOTER_SLOT_GROW = { flexGrow: 1, flexBasis: 0 } as const;

type IGasAccountActionDetails = Omit<
  IGasAccountActionParams,
  keyof IGasAccountAnalyticsContext
>;

function TxConfirmActions(props: IProps) {
  // In the confirm sheet, iOS keeps the bottom inset under the page; the footer only adds what that leaves short.
  const confirmSheetFooterProps = useConfirmSheetFooterProps();
  // In the desktop modal the footer's button sits at its right.
  const confirmModalFooterProps = useConfirmModalFooterProps(
    Boolean(props.isNewLayout),
  );
  // In the desktop modal, a footer button keeps its own width at the right instead of running across.
  const isWide = useIsConfirmWide();
  const footerSlotProps = isWide ? undefined : FOOTER_SLOT_GROW;
  const {
    accountId,
    networkId,
    onSuccess,
    onLateBroadcastAccepted,
    onFail,
    onSafePreSendFail,
    onCancel,
    onBeforeSend,
    onBeforePreActions,
    reviewQuoteValidUntil,
    broadcastDeadline,
    beforeBroadcastAction,
    freeTrialUsage,
    wcPayPreBroadcastRecord,
    sourceInfo,
    signOnly,
    transferPayload,
    useFeeInTx,
    feeInfoEditable,
    popStack = true,
    readOnly,
    cancelAsBack,
    isQueueMode,
    unsignedTxQueue,
    gasAccountScenario,
    securityCheckConfirmation,
    securityCheckAcknowledgementKey,
    isSecurityCheckNothingFound,
    isNewLayout,
    inPlacePage,
    approvalCustomSave,
    isHighFeeReview,
    onReviewHighFee,
    signGuard,
    securityCheckRiskKey,
    isSignGuardPastLimit,
    isOverSendForm,
  } = props;
  const intl = useIntl();
  const route = useContext(NavigationRouteContext);
  const routeNavigation = useContext(NavigationContext);
  const isSubmitted = useRef(false);
  // The unusually high fee held past on the new page: the check at the tap doesn't ask again about that same fee.
  const feeOverflowAcceptedRef = useRef<string | undefined>(undefined);
  const preActionsMayHaveSideEffects = useRef(false);
  const isExitHandledRef = useRef(false);
  const returnAfterFocusRef = useRef(false);

  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSendParamList>>();
  useEffect(() => {
    if (!route?.key) return;
    return routeNavigation?.addListener('focus', () => {
      if (
        returnAfterFocusRef.current &&
        rootNavigationRef.current?.getCurrentRoute()?.key === route.key
      ) {
        returnAfterFocusRef.current = false;
        if (popStack) {
          navigation.popStack();
        } else {
          navigation.pop();
        }
      }
    });
  }, [navigation, popStack, route?.key, routeNavigation]);
  const [sendSelectedFeeInfo] = useSendSelectedFeeInfoAtom();
  const [sendFeeStatus] = useSendFeeStatusAtom();
  const [sendTxStatus] = useSendTxStatusAtom();
  const [feeCustomSave] = useFeeCustomSaveAtom();
  // A hardware wallet's request that went on with the check still running is cancelled on the device by a finding (S3.2).
  const takeSignGuardCancel = useSignGuardHardwareCancel({
    isEnabled:
      Boolean(isNewLayout) &&
      (accountUtils.isHwAccount({ accountId }) ||
        accountUtils.isQrAccount({ accountId })),
    isSigning: Boolean(sendTxStatus.isSubmitting),
    riskKey: securityCheckRiskKey ?? '',
    findingKind: signGuard?.finding.kind,
  });
  const [effectiveFeePayer] = useEffectiveFeePayerAtom();
  const [gasAccountUiState] = useGasAccountUiStateAtom();
  const [megafuelEligible] = useMegafuelEligibleAtom();
  const [unsignedTxs] = useUnsignedTxsAtom();
  const gasAccountSubmitResultUnknown = useIsGasAccountSubmitResultUnknown(
    unsignedTxs[0]?.uuid,
  );
  const { isAccepted: continueOperate, setAccepted: setSecurityCheckAccepted } =
    useScopedAcknowledgement(securityCheckAcknowledgementKey);
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  const [payWithTokenInfo] = usePayWithTokenInfoAtom();
  const [nativeTokenTransferAmountToUpdate] =
    useNativeTokenTransferAmountToUpdateAtom();
  const [preCheckTxStatus] = usePreCheckTxStatusAtom();
  const [txAdvancedSettings] = useTxAdvancedSettingsAtom();
  const [{ isBuildingDecodedTxs, decodedTxs }] = useDecodedTxsAtom();
  const {
    updateEffectiveFeePayer,
    updateGasAccountTemporarilyDisabled,
    resetGasAccountTemporarilyDisabled,
    markGasAccountSubmitResultUnknown,
    updateGasAccountUiState,
    resetGasAccountUiState,
    updateSendFeeStatus,
    updateSendTxStatus,
    updateTxFeeInfoInit,
    updateUnsignedTxs,
    updateDecodedTxsInit,
  } = useSignatureConfirmActions().current;
  const [sentTxsTrackingId] = useState(() => generateUUID());
  // Identifies the current submit attempt so the background retry loop can be
  // aborted from the cancel handler. Rotated on every fresh submit; cleared
  // once the attempt has terminated (success / failure / cancel).
  const gasAccountSubmitIdRef = useRef<string | null>(null);
  const cancelLateBroadcastObserverRef = useRef<(() => void) | undefined>(
    undefined,
  );
  const { bottom } = useSafeAreaInsets();
  const [tronResourceRentalInfo] = useTronResourceRentalInfoAtom();
  const [txFeeInfoInit] = useTxFeeInfoInitAtom();
  const [decodedTxsInit] = useDecodedTxsInitAtom();
  const [customRpcStatus] = useCustomRpcStatusAtom();
  const isWatchOnly = accountUtils.isWatchingAccount({ accountId });
  const confirmGlyph = useConfirmGlyph({
    accountId,
    isEnabled: Boolean(props.isNewLayout),
  });
  const [settings] = useSettingsPersistAtom();
  const [gasAccountNow, setGasAccountNow] = useState(Date.now());
  const [gasAccountRetryState, setGasAccountRetryState] = useState<{
    attempt: number;
    maxAttempts: number;
    retryAfterSec: number;
    scheduledAt: number;
  } | null>(null);

  const toAddress = transferPayload?.originalRecipient;
  const unsignedTx = unsignedTxs[0];
  const isMegafuelSponsored =
    effectiveFeePayer === 'megafuel' || megafuelEligible.sponsorable;
  const isGasAccountSponsored =
    effectiveFeePayer === 'gasAccount' &&
    gasAccountUiState.selectedPayer === 'gasAccount' &&
    !!gasAccountUiState.gasAccountQuote?.quoteId;
  const isFeeSponsored = isMegafuelSponsored || isGasAccountSponsored;
  const gasAccountAnalyticsContext = useGasAccountAnalyticsContext({
    networkId,
    gasAccountScenario,
  });
  const gasAccountActionSessionKey =
    unsignedTx?.uuid ??
    `${networkId}:${gasAccountAnalyticsContext?.scenario ?? gasAccountScenario ?? 'unknown'}`;
  const gasAccountActionSessionRef = useRef<{
    key: string;
    context?: IGasAccountAnalyticsContext;
    effectiveFeePayer?: IGasAccountAnalyticsContext['effectiveFeePayer'];
  }>({ key: gasAccountActionSessionKey });
  if (gasAccountActionSessionRef.current.key !== gasAccountActionSessionKey) {
    gasAccountActionSessionRef.current = { key: gasAccountActionSessionKey };
  }
  if (isGasSponsoredAnalyticsContext(gasAccountAnalyticsContext)) {
    gasAccountActionSessionRef.current.context = gasAccountAnalyticsContext;
    gasAccountActionSessionRef.current.effectiveFeePayer =
      gasAccountAnalyticsContext.effectiveFeePayer;
  }

  const logGasAccountAction = useCallback(
    (details: IGasAccountActionDetails) => {
      const session = gasAccountActionSessionRef.current;
      if (!session.context) {
        return;
      }
      defaultLogger.transaction.send.gasAccountAction({
        ...session.context,
        effectiveFeePayer:
          session.effectiveFeePayer ?? session.context.effectiveFeePayer,
        ...details,
      });
      if (details.action === 'payerChanged' && details.toPayer) {
        session.effectiveFeePayer = details.toPayer;
      }
    },
    [],
  );

  const logGasAccountSubmitFailed = useCallback(
    (
      error: unknown,
      failureStage: NonNullable<IGasAccountActionParams['failureStage']>,
    ) => {
      logGasAccountAction({
        action: 'submitFailed',
        failureStage,
        errorCode: getGasAccountErrorCode(error),
      });
    },
    [logGasAccountAction],
  );

  const gasAccountDecisionKeyRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!gasAccountAnalyticsContext) {
      return;
    }
    if (gasAccountDecisionKeyRef.current === gasAccountActionSessionKey) {
      return;
    }
    gasAccountDecisionKeyRef.current = gasAccountActionSessionKey;
    defaultLogger.transaction.send.gasAccountDecision(
      gasAccountAnalyticsContext,
    );
  }, [gasAccountActionSessionKey, gasAccountAnalyticsContext]);

  const dappApprove = useDappApproveAction({
    id: sourceInfo?.id ?? '',
    closeWindowAfterResolved: true,
  });
  const { shouldRejectDappAction } = useShouldRejectDappAction();

  const vaultSettings = usePromiseResult(
    () =>
      backgroundApiProxy.serviceNetwork.getVaultSettings({
        networkId,
      }),
    [networkId],
  ).result;

  const { checkFeeInfoIsOverflow, showFeeInfoOverflowConfirm } =
    usePreCheckFeeInfo();

  const handleGasAccountSubmitError = useCallback(
    (error: unknown): EGasAccountErrorStrategy | undefined => {
      if (gasAccountUiState.selectedPayer !== 'gasAccount') {
        return undefined;
      }

      const code = getGasAccountErrorCode(error);
      // Only send-transaction runs under this handler: the estimate poll has
      // its own classifier in TxFeeInfo.
      const entry = getGasAccountErrorEntryForError(
        error,
        EGasAccountRequestStage.Send,
      );
      if (!entry) {
        if (typeof code === 'number') {
          // Unknown-but-numeric code — surface in dev so contract drift
          // against the backend spec is visible, but don't alter UX.
          console.warn(
            `[GasAccount] unhandled submit error code ${code} on network ${networkId}`,
          );
        }
        return undefined;
      }

      const message = intl.formatMessage({ id: entry.messageKey });

      if (entry.strategy === EGasAccountErrorStrategy.Refresh) {
        muteHandledErrorToast(error);
        resetGasAccountTemporarilyDisabled();
        resetGasAccountUiState();
        updateTxFeeInfoInit(false);
        updateSendFeeStatus({
          status: ESendFeeStatus.Loading,
          errMessage: '',
          discountPercent: 0,
        });
        // The new page refreshes the fee in place, and its button says so (T3.6).
        if (!isNewLayout) {
          Toast.warning({ title: message });
        }
        appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
        return EGasAccountErrorStrategy.Refresh;
      }

      if (entry.strategy === EGasAccountErrorStrategy.Fallback) {
        muteHandledErrorToast(error);
        logGasAccountAction({
          action: 'payerChanged',
          fromPayer: 'gasAccount',
          toPayer: 'user',
          changeSource: 'system',
          changeReason: 'submitFailed',
          errorCode: code,
        });
        updateEffectiveFeePayer('user');
        updateGasAccountTemporarilyDisabled(true);
        resetGasAccountUiState();
        updateGasAccountUiState({ payer: 'user' });
        updateTxFeeInfoInit(false);
        updateSendFeeStatus({
          status: ESendFeeStatus.Loading,
          errMessage: '',
          discountPercent: 0,
        });
        if (!entry.suppressToast) {
          // The new page says why under the fee it now shows (T3.7).
          if (isNewLayout) {
            updateSendTxStatus({ sponsorFallbackReason: message });
          } else {
            Toast.warning({ title: message });
          }
        }
        appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
        return EGasAccountErrorStrategy.Fallback;
      }

      // Hint: suppress the generic toast, show our specific copy, but let the
      // caller still invoke onFail / dappApprove.reject — the current attempt
      // is terminal and the dApp needs to know. Entries flagged suppressToast
      // skip the user-facing copy entirely while preserving the reject path.
      if (entry.resultUnknown) {
        // The tx may already be on chain (OK-64746). Latch this tx for the
        // rest of the page: the confirm button stays disabled and TxFeeInfo
        // stops re-estimating it, so neither a poll tick nor a second tap can
        // move on to a new nonce / quote and send a second tx. Queue
        // navigation to another tx and back keeps the latch.
        markGasAccountSubmitResultUnknown(unsignedTx?.uuid);
      }
      muteHandledErrorToast(error);
      if (!entry.suppressToast) {
        Toast.warning({ title: message });
      }
      return EGasAccountErrorStrategy.Hint;
    },
    [
      gasAccountUiState.selectedPayer,
      logGasAccountAction,
      networkId,
      resetGasAccountTemporarilyDisabled,
      resetGasAccountUiState,
      updateEffectiveFeePayer,
      markGasAccountSubmitResultUnknown,
      unsignedTx?.uuid,
      updateGasAccountTemporarilyDisabled,
      updateGasAccountUiState,
      updateSendFeeStatus,
      updateTxFeeInfoInit,
      intl,
      isNewLayout,
      updateSendTxStatus,
    ],
  );

  const submitTxs = useCallback(async () => {
    const { serviceSend, serviceAccount } = backgroundApiProxy;

    if (sourceInfo) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId,
      });
      if (
        await serviceAccount.checkIsWalletNotBackedUp({
          walletId,
        })
      ) {
        return;
      }
    }

    if (gasAccountSubmitIdRef.current || isExitHandledRef.current) {
      return;
    }
    updateSendTxStatus({ isSubmitting: true });
    // Rotate the submit token so the background retry loop knows which
    // attempt this is and the cancel handler can target it precisely.
    const submitId = generateUUID();
    gasAccountSubmitIdRef.current = submitId;
    const handleInfiniFailureExit = (error: unknown) => {
      if (gasAccountSubmitIdRef.current !== submitId) return true;
      if (beforeBroadcastAction?.type !== 'primeInfiniPayment') return false;
      // Recovery owns the payment state, including ambiguous send outcomes.
      // Mark exit before notifying it so a late unmount cannot cancel recovery.
      isExitHandledRef.current = true;
      updateSendTxStatus({ isSubmitting: false });
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      onFail?.(error as Error);
      if (popStack) {
        navigation.popStack();
      } else {
        navigation.pop();
      }
      return true;
    };
    // Pre-check before submit

    let accountAddress: string;
    try {
      accountAddress =
        await backgroundApiProxy.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
      if (gasAccountSubmitIdRef.current !== submitId) return;
      if (
        unsignedTx?.isInternalTransfer &&
        networkId &&
        accountAddress &&
        toAddress
      ) {
        await serviceSend.checkAddressBeforeSending({
          networkId,
          fromAddress: accountAddress,
          toAddress,
        });
        if (gasAccountSubmitIdRef.current !== submitId) return;
      }
      await serviceSend.precheckUnsignedTxs({
        networkId,
        accountId,
        unsignedTxs,
        nativeAmountInfo: nativeTokenTransferAmountToUpdate.isMaxSend
          ? {
              maxSendAmount: nativeTokenTransferAmountToUpdate.amountToUpdate,
            }
          : undefined,
        precheckTiming: ESendPreCheckTimingEnum.Confirm,
        feeInfos: sendSelectedFeeInfo?.feeInfos,
      });
    } catch (e: any) {
      if (handleInfiniFailureExit(e)) return;
      logGasAccountSubmitFailed(e, 'precheck');
      updateSendTxStatus({ isSubmitting: false });
      (onSafePreSendFail ?? onFail)?.(e as Error);
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      void dappApprove.reject(e);
      throw e;
    }

    const handleBeforeSendAbort = (error: unknown) => {
      if (!(error instanceof BeforeSendAbortError) || !error.onAbort()) {
        return false;
      }
      updateSendTxStatus({ isSubmitting: false });
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      isExitHandledRef.current = true;
      if (
        route?.key &&
        rootNavigationRef.current?.getCurrentRoute()?.key === route.key
      ) {
        if (popStack) {
          navigation.popStack();
        } else {
          navigation.pop();
        }
      } else {
        returnAfterFocusRef.current = true;
      }
      return true;
    };

    let preSendTx: { txid: string; orderId?: string } | undefined;
    if (gasAccountSubmitIdRef.current !== submitId) return;
    let hadPreSendTx = false;
    try {
      if (onSafePreSendFail && preActionsMayHaveSideEffects.current) {
        throw new OneKeyLocalError(
          'The previous pre-send action may have completed; this confirmation cannot be retried.',
        );
      }
      await onBeforePreActions?.();
      if (gasAccountSubmitIdRef.current !== submitId) return;
      const resp =
        await backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeSending(
          {
            accountId,
            networkId,
            unsignedTxs,
            tronResourceRentalInfo,
            // What the send below gets: the step pays for a tx signed next
            // and is skipped when the send settles an earlier attempt.
            signOnly,
            beforeBroadcastAction,
            wcPayPreBroadcastRecord,
            reviewQuoteValidUntil,
          },
        );

      preSendTx = resp?.preSendTx;

      if (gasAccountSubmitIdRef.current !== submitId) return;
      hadPreSendTx = Boolean(resp?.preSendTx);
      if (hadPreSendTx) preActionsMayHaveSideEffects.current = true;
      if (resp?.reviewQuoteExpiredBeforeSubmit) {
        await onBeforePreActions?.();
        throw new OneKeyLocalError(
          'Swap review quote expired before preparation',
        );
      }
      // DeviceStage owns its overlay lifecycle. Only the legacy QR scanner
      // needs this navigation handoff; popping the confirm page cancels sending.
      if (
        resp?.preSendTx &&
        accountUtils.isQrAccount({ accountId }) &&
        rootNavigationRef.current?.getCurrentRoute()?.name ===
          EScanQrCodeModalPages.ScanQrCodeStack
      ) {
        navigation.popStack();
      }
    } catch (e: any) {
      if (handleInfiniFailureExit(e)) return;
      if (onSafePreSendFail) preActionsMayHaveSideEffects.current = true;
      if (handleBeforeSendAbort(e)) return;
      logGasAccountSubmitFailed(e, 'prepare');
      updateSendTxStatus({ isSubmitting: false });
      onFail?.(e as Error);
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      void dappApprove.reject(e);
      throw e;
    }

    if (gasAccountSubmitIdRef.current !== submitId) return;
    let newUnsignedTxs: IUnsignedTxPro[];
    let nonceInfo: undefined | { nonce: number };

    try {
      if (isUndefined(unsignedTxs[0].nonce) && vaultSettings?.nonceRequired) {
        nonceInfo = {
          nonce: await serviceSend.getNextNonce({
            accountId,
            networkId,
            accountAddress,
          }),
        };
      }

      if (gasAccountSubmitIdRef.current !== submitId) return;
      newUnsignedTxs = await serviceSend.updateUnSignedTxBeforeSending({
        accountId,
        networkId,
        unsignedTxs,
        feeInfos: sendSelectedFeeInfo?.feeInfos,
        nonceInfo: txAdvancedSettings.nonce
          ? { nonce: Number(txAdvancedSettings.nonce) }
          : nonceInfo,
        nativeAmountInfo: nativeTokenTransferAmountToUpdate.isMaxSend
          ? {
              maxSendAmount: nativeTokenTransferAmountToUpdate.amountToUpdate,
            }
          : undefined,
        feeInfoEditable,
        tronResourceRentalInfo,
      });
    } catch (e: any) {
      if (handleInfiniFailureExit(e)) return;
      logGasAccountSubmitFailed(e, 'prepare');
      updateSendTxStatus({ isSubmitting: false });
      (hadPreSendTx ? onFail : (onSafePreSendFail ?? onFail))?.(e as Error);
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      void dappApprove.reject(e);
      throw e;
    }

    if (gasAccountSubmitIdRef.current !== submitId) return;
    try {
      // fee info pre-check
      const acceptedFeeOverflowKey = feeOverflowAcceptedRef.current;
      feeOverflowAcceptedRef.current = undefined;
      if (
        sendSelectedFeeInfo &&
        gasAccountUiState.selectedPayer !== 'gasAccount'
      ) {
        const feeAmount = sendSelectedFeeInfo.feeInfos?.[0]?.totalNative;
        const feeSymbol =
          sendSelectedFeeInfo.feeInfos?.[0]?.feeInfo?.common?.nativeSymbol;
        const isFeeInfoOverflow =
          acceptedFeeOverflowKey !== `${feeAmount} ${feeSymbol}` &&
          (await checkFeeInfoIsOverflow({
            accountId,
            networkId,
            feeAmount,
            feeSymbol,
            encodedTx: newUnsignedTxs[0].encodedTx,
          }));
        if (gasAccountSubmitIdRef.current !== submitId) return;

        if (isFeeInfoOverflow) {
          const isConfirmed = await showFeeInfoOverflowConfirm();
          if (gasAccountSubmitIdRef.current !== submitId) return;
          if (!isConfirmed) {
            isSubmitted.current = false;
            gasAccountSubmitIdRef.current = null;
            updateSendTxStatus({ isSubmitting: false });
            return;
          }
        }
      }
    } catch (error) {
      if (handleInfiniFailureExit(error)) return;
      throw error;
    }

    if (gasAccountSubmitIdRef.current !== submitId) return;
    let transactionSubmitted = false;
    let beforeSendFailed = false;
    let disposeLateBroadcastObserver: (() => void) | undefined;
    let checkLateBroadcastCandidates: (() => void) | undefined;
    let successCommitted = false;
    try {
      let replaceTxInfo: IReplaceTxInfo | undefined;
      if (
        vaultSettings?.replaceTxEnabled &&
        newUnsignedTxs.length === 1 &&
        !isNil(newUnsignedTxs[0].nonce)
      ) {
        const encodedTx = unsignedTxs[0].encodedTx as IEncodedTxEvm;
        const localPendingTxs =
          await backgroundApiProxy.serviceHistory.getAccountsLocalHistoryTxs({
            accountId,
            networkId,
          });
        if (gasAccountSubmitIdRef.current !== submitId) return;
        const localPendingTxWithSameNonce = localPendingTxs.find((tx) =>
          new BigNumber(tx.decodedTx.nonce).isEqualTo(
            newUnsignedTxs[0].nonce as number,
          ),
        );
        if (localPendingTxWithSameNonce) {
          replaceTxInfo = {
            replaceType:
              new BigNumber(encodedTx.value).isZero() &&
              checkIsEmptyData(encodedTx.data)
                ? EReplaceTxType.Cancel
                : EReplaceTxType.SpeedUp,
            replaceHistoryId: localPendingTxWithSameNonce.id,
          };
        }
      }

      if (gasAccountSubmitIdRef.current !== submitId) return;
      try {
        await onBeforeSend?.({ preSendTx });
      } catch (error) {
        if (handleInfiniFailureExit(error)) return;
        const sendError = error as Error;
        updateSendTxStatus({ isSubmitting: false });
        if (handleBeforeSendAbort(sendError)) return;
        (hadPreSendTx ? onFail : (onSafePreSendFail ?? onFail))?.(sendError);
        isSubmitted.current = false;
        gasAccountSubmitIdRef.current = null;
        void dappApprove.reject({ error: sendError });
        beforeSendFailed = true;
        throw error;
      }

      if (gasAccountSubmitIdRef.current !== submitId) return;
      const candidates = new Map<string, IBroadcastAcceptedFact>();
      const verified = new Set<string>();
      const checking = new Set<string>();
      const txUuids = new Set(
        newUnsignedTxs.map((tx) => tx.uuid).filter(Boolean),
      );
      let wasAbandoned = false;
      const verifyCandidate = (candidate: IBroadcastAcceptedFact) => {
        const key = JSON.stringify([candidate.uuid, candidate.txid]);
        if (
          !wasAbandoned ||
          !onLateBroadcastAccepted ||
          verified.has(key) ||
          checking.has(key)
        )
          return;
        checking.add(key);
        void backgroundApiProxy.serviceSend
          .getBroadcastAcceptanceFact(candidate)
          .then(async (fact) => {
            if (
              fact.status !== 'accepted' ||
              fact.uuid !== candidate.uuid ||
              fact.accountId !== accountId ||
              fact.networkId !== networkId ||
              fact.txid !== candidate.txid ||
              verified.has(key)
            )
              return;
            verified.add(key);
            try {
              await onLateBroadcastAccepted(candidate);
            } catch {
              console.error('Unable to notify late broadcast observer');
            }
          })
          .catch(() => undefined)
          .finally(() => checking.delete(key));
      };
      const observeCandidate = (candidate: IBroadcastAcceptedFact) => {
        if (
          !candidate.uuid ||
          !candidate.txid ||
          candidate.accountId !== accountId ||
          candidate.networkId !== networkId ||
          !txUuids.has(candidate.uuid)
        )
          return;
        const key = JSON.stringify([candidate.uuid, candidate.txid]);
        candidates.set(key, candidate);
        verifyCandidate(candidate);
      };
      const markAbandoned = () => {
        wasAbandoned = true;
        candidates.forEach(verifyCandidate);
      };
      const observeLateBroadcast = Boolean(
        onLateBroadcastAccepted && !signOnly,
      );
      if (observeLateBroadcast) {
        checkLateBroadcastCandidates = () => {
          markAbandoned();
          txUuids.forEach((uuid) => {
            if (!uuid) return;
            void backgroundApiProxy.serviceSend
              .getBroadcastAcceptanceFactByUuid({ uuid, accountId, networkId })
              .then((fact) => {
                if (fact.status === 'accepted' && fact.uuid === uuid)
                  observeCandidate({
                    uuid: fact.uuid,
                    accountId: fact.accountId,
                    networkId: fact.networkId,
                    txid: fact.txid,
                  });
              })
              .catch(() => undefined);
          });
        };
        cancelLateBroadcastObserverRef.current = markAbandoned;
        appEventBus.on(
          EAppEventBusNames.BatchSendTxBroadcasted,
          observeCandidate,
        );
        disposeLateBroadcastObserver = () => {
          appEventBus.off(
            EAppEventBusNames.BatchSendTxBroadcasted,
            observeCandidate,
          );
          if (cancelLateBroadcastObserverRef.current === markAbandoned)
            cancelLateBroadcastObserverRef.current = undefined;
        };
      }
      const result =
        await backgroundApiProxy.serviceSend.batchSignAndSendTransaction({
          accountId,
          networkId,
          unsignedTxs: newUnsignedTxs,
          feeInfos: sendSelectedFeeInfo?.feeInfos,
          signOnly,
          sourceInfo,
          replaceTxInfo,
          transferPayload,
          sentTxsTrackingId,
          tronResourceRentalInfo,
          gasAccountUiState,
          gasAccountSubmitId: submitId,
          broadcastDeadline,
          reviewQuoteValidUntil,
          beforeBroadcastAction,
          freeTrialUsage,
          wcPayPreBroadcastRecord,
          useDefaultRpc: customRpcStatus?.useDefaultRpcOnce,
        });
      if (observeLateBroadcast) {
        result.forEach(({ signedTx }) => {
          if (signedTx.uuid && signedTx.txid)
            observeCandidate({
              uuid: signedTx.uuid,
              txid: signedTx.txid,
              accountId,
              networkId,
            });
        });
      }

      // If the user clicked Cancel while `broadcastOnce` was mid-HTTP, the
      // abort signal only unblocks `abortableWait` sleeps — the in-flight
      // request completes normally and we land here with a successful
      // result. `handleOnCancel` already rejected the dApp and nulled the
      // submitId ref, so comparing against the submitId we captured at the
      // start of this attempt is how we detect that race. Skip all success
      // side-effects (toast, dapp resolve, onSuccess, history save,
      // navigation) so the UI stays consistent with the cancel intent.
      // The tx may still land on chain — Prime idempotency prevents any
      // double-charge and the user will see it in their activity.
      if (gasAccountSubmitIdRef.current !== submitId) {
        return;
      }

      transactionSubmitted = true;
      logGasAccountAction({ action: 'submitSucceeded' });

      if (vaultSettings?.afterSendTxActionEnabled) {
        await backgroundApiProxy.serviceSignatureConfirm.afterSendTxAction({
          networkId,
          accountId,
          result,
        });
        if (gasAccountSubmitIdRef.current !== submitId) return;
      }

      const transferInfo = newUnsignedTxs?.[0].transfersInfo?.[0];
      const swapInfo = newUnsignedTxs?.[0].swapInfo;
      const stakingInfo = newUnsignedTxs?.[0].stakingInfo;
      const isTronNetwork = networkUtils.isTronNetworkByNetworkId(networkId);
      const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
      const [wallet, device] = await Promise.all([
        serviceAccount.getWallet({ walletId }).catch(() => undefined),
        serviceAccount
          .getAccountDeviceSafe({ accountId })
          .catch(() => undefined),
      ]);
      if (gasAccountSubmitIdRef.current !== submitId) return;
      defaultLogger.transaction.send.sendConfirm({
        walletType: wallet?.type ?? 'unknown',
        deviceType: device?.deviceType,
        network: networkId,
        txnType: getTxnType({
          actions: result?.[0].decodedTx.actions,
          swapInfo,
          stakingInfo,
        }),
        txnParseType: isUndefined(result?.[0].decodedTx.txParseType)
          ? undefined
          : result?.[0].decodedTx.txParseType,
        txnOrigin: isUndefined(sourceInfo?.origin)
          ? undefined
          : sourceInfo.origin,
        feeToken: isUndefined(sendSelectedFeeInfo?.feeInfos?.[0]?.totalNative)
          ? undefined
          : `${sendSelectedFeeInfo?.feeInfos?.[0]?.totalNative} ${nativeTokenInfo.info?.symbol}`,
        feeFiatValue: isUndefined(sendSelectedFeeInfo?.feeInfos?.[0]?.totalFiat)
          ? undefined
          : `${sendSelectedFeeInfo?.feeInfos?.[0]?.totalFiat} ${settings?.currencyInfo.id}`,
        tokenAddress: transferInfo?.tokenInfo?.address,
        tokenSymbol: transferInfo?.tokenInfo?.symbol,
        tokenType: transferInfo?.nftInfo ? 'NFT' : 'Token',
        interactContract: undefined,
        tronIsResourceRentalNeeded: isTronNetwork
          ? tronResourceRentalInfo?.isResourceRentalNeeded
          : undefined,
        tronIsResourceRentalEnabled: isTronNetwork
          ? tronResourceRentalInfo?.isResourceRentalEnabled
          : undefined,
        tronIsSwapTrxEnabled: isTronNetwork
          ? tronResourceRentalInfo?.isSwapTrxEnabled
          : undefined,
        tronPayCoinCode: isTronNetwork
          ? tronResourceRentalInfo?.payTokenInfo?.symbol
          : undefined,
        tronUseCredit: isTronNetwork
          ? tronResourceRentalInfo?.isResourceClaimed
          : undefined,
        tronUseRedemptionCode: isTronNetwork
          ? tronResourceRentalInfo?.isResourceRedeemed
          : undefined,
        tronIsCreditAutoClaimed: isTronNetwork
          ? transferPayload?.isTronResourceAutoClaimed
          : undefined,
      });

      successCommitted = true;
      Toast.success({
        title: isFeeSponsored
          ? intl.formatMessage({
              id: ETranslations.wallet_gas_sponsored_transaction_submitted__msg,
            })
          : intl.formatMessage({
              id: ETranslations.feedback_transaction_submitted,
            }),
        icon: isFeeSponsored ? 'GiftSolid' : undefined,
      });

      const signedTx = result[0].signedTx;

      isSubmitted.current = true;
      gasAccountSubmitIdRef.current = null;

      void dappApprove.resolve({ result: signedTx });

      if (accountUtils.isQrAccount({ accountId })) {
        navigation.popStack();
      }

      updateSendTxStatus({ isSubmitting: false });
      onSuccess?.(
        result.map((item) => ({
          ...item,
          isNetworkFeeSponsored: isFeeSponsored,
        })),
      );

      // Save recent recipient for all transfer types
      const isLightningNetwork =
        networkUtils.isLightningNetworkByNetworkId(networkId);
      let addressToSave: undefined | string | null =
        transferPayload?.originalRecipient;

      if (isLightningNetwork) {
        addressToSave = (unsignedTxs[0].encodedTx as IEncodedTxLightning)
          ?.lightningAddress;

        if (!addressToSave) {
          addressToSave = transferInfo?.lnurl;
        }
      }

      // Fallback to transferInfo.to only for send flows (transferPayload present)
      // to avoid saving contract addresses from dApp interactions
      if (!addressToSave && transferInfo?.to && transferPayload) {
        addressToSave = transferInfo.to;
      }

      if (addressToSave) {
        void backgroundApiProxy.serviceSignatureConfirm.updateRecentRecipients({
          networkId,
          accountId,
          address: addressToSave,
          memo:
            transferPayload?.memo ||
            transferPayload?.note ||
            (transferPayload?.paymentId
              ? String(transferPayload.paymentId)
              : undefined),
        });
      }

      if (isQueueMode && unsignedTxQueue && unsignedTxQueue.size > 1) {
        unsignedTxQueue.removeCurrent();
        if (unsignedTxQueue.current) {
          // The next request is unread from the same render, so the button can't send it before it is read.
          updateDecodedTxsInit(false);
          updateUnsignedTxs([unsignedTxQueue.current]);
        }
        return;
      }

      if (isOverSendForm && closeConfirmSheetWithSendForm()) {
        return;
      }
      if (popStack) {
        navigation.popStack();
      } else {
        navigation.pop();
      }
    } catch (e: any) {
      // Taken first, so a cancel from the device never outlives the attempt it belongs to.
      const cancelledFor = takeSignGuardCancel();
      if (beforeSendFailed) throw e;
      // Broadcasting can succeed before local transaction bookkeeping fails.
      if (!successCommitted) checkLateBroadcastCandidates?.();
      // An abandoned attempt must not update a newer confirmation's state.
      if (!successCommitted && gasAccountSubmitIdRef.current !== submitId) {
        if (isGasAccountSubmitCancelledError(e)) muteHandledErrorToast(e);
        return;
      }
      // SignGuard found a risk while the device asked and cancelled the request there (S3.2): it is not sent, and the
      // request stays, its button naming the finding as before a tap (S3.3).
      if (cancelledFor && !transactionSubmitted) {
        muteHandledErrorToast(e);
        updateSendTxStatus({ isSubmitting: false });
        isSubmitted.current = false;
        gasAccountSubmitIdRef.current = null;
        showSignGuardNotSent(intl, cancelledFor);
        return;
      }
      if (
        !transactionSubmitted &&
        (Boolean(preSendTx) || unsignedTxs.length === 1) &&
        isSwapReviewQuoteExpiredWithoutSubmission(e)
      ) {
        try {
          await onBeforeSend?.({ preSendTx });
        } catch (error) {
          if (handleBeforeSendAbort(error)) return;
        }
      }
      // User aborted a 90212 retry via Cancel: modal is closing, dappApprove
      // was already rejected in handleOnCancel. Skip toast, skip re-estimate,
      // skip dappApprove propagation — just unwind submit state.
      if (isGasAccountSubmitCancelledError(e)) {
        muteHandledErrorToast(e);
        updateSendTxStatus({ isSubmitting: false });
        setGasAccountRetryState(null);
        isSubmitted.current = false;
        gasAccountSubmitIdRef.current = null;
        return;
      }
      if (!transactionSubmitted) {
        logGasAccountSubmitFailed(e, 'submit');
      }
      const gasAccountStrategy = handleGasAccountSubmitError(e);
      if (!transactionSubmitted && handleInfiniFailureExit(e)) return;
      // Ordinary sends can retry after fee refresh or payer fallback.
      if (
        gasAccountStrategy === EGasAccountErrorStrategy.Refresh ||
        gasAccountStrategy === EGasAccountErrorStrategy.Fallback
      ) {
        updateSendTxStatus({ isSubmitting: false });
        isSubmitted.current = false;
        gasAccountSubmitIdRef.current = null;
        return;
      }
      if (accountUtils.isQrAccount({ accountId })) {
        navigation.popStack();
      }
      updateSendTxStatus({ isSubmitting: false });
      // show toast by @toastIfError() in background method
      // Toast.error({
      //   title: (e as Error).message,
      // });
      onFail?.(e as Error);
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      if (shouldRejectDappAction()) {
        void dappApprove.reject(e);
      }
      throw e;
    } finally {
      disposeLateBroadcastObserver?.();
    }
  }, [
    sourceInfo,
    updateSendTxStatus,
    takeSignGuardCancel,
    accountId,
    networkId,
    unsignedTxs,
    vaultSettings?.nonceRequired,
    vaultSettings?.replaceTxEnabled,
    vaultSettings?.afterSendTxActionEnabled,
    sendSelectedFeeInfo,
    gasAccountUiState,
    unsignedTx?.isInternalTransfer,
    toAddress,
    nativeTokenTransferAmountToUpdate.isMaxSend,
    nativeTokenTransferAmountToUpdate.amountToUpdate,
    onBeforeSend,
    onBeforePreActions,
    reviewQuoteValidUntil,
    broadcastDeadline,
    beforeBroadcastAction,
    freeTrialUsage,
    wcPayPreBroadcastRecord,
    onFail,
    onSafePreSendFail,
    dappApprove,
    tronResourceRentalInfo,
    navigation,
    route?.key,
    txAdvancedSettings.nonce,
    feeInfoEditable,
    checkFeeInfoIsOverflow,
    showFeeInfoOverflowConfirm,
    signOnly,
    transferPayload,
    sentTxsTrackingId,
    handleGasAccountSubmitError,
    logGasAccountAction,
    logGasAccountSubmitFailed,
    intl,
    onSuccess,
    onLateBroadcastAccepted,
    isQueueMode,
    isOverSendForm,
    unsignedTxQueue,
    popStack,
    updateDecodedTxsInit,
    updateUnsignedTxs,
    shouldRejectDappAction,
    customRpcStatus?.useDefaultRpcOnce,
    settings?.currencyInfo.id,
    nativeTokenInfo.info?.symbol,
    isFeeSponsored,
  ]);

  const waitForSignGuard = useSignGuardWait({
    isEnabled: Boolean(isNewLayout),
    isChecking: securityCheckConfirmation === 'pending',
    riskKey: securityCheckRiskKey ?? '',
    findingKind: signGuard?.finding.kind,
  });
  // The request waits for SignGuard behind the button's spinner; a stop leaves the button on the finding it names.
  const [isAwaitingSignGuard, setIsAwaitingSignGuard] = useState(false);

  const handleOnConfirm = useCallback(async () => {
    logGasAccountAction({ action: 'confirmClicked' });
    setIsAwaitingSignGuard(true);
    try {
      // Confirmed while SignGuard's check still runs (past its limit): the request waits for it, and a finding stops it.
      const { isStopped, findingKind } = await waitForSignGuard();
      if (isStopped) {
        showSignGuardNotSent(intl, findingKind);
        return;
      }
      if (isExitHandledRef.current) {
        return;
      }
      if (decodedTxs[0]?.isCustomHexData) {
        showCustomHexDataAlert({
          decodedTx: decodedTxs[0],
          toAddress:
            transferPayload?.originalRecipient ?? decodedTxs[0].to ?? '',
          onConfirm: async () => {
            await submitTxs();
          },
        });
      } else {
        await submitTxs();
      }
    } finally {
      setIsAwaitingSignGuard(false);
    }
  }, [
    decodedTxs,
    intl,
    logGasAccountAction,
    submitTxs,
    transferPayload?.originalRecipient,
    waitForSignGuard,
  ]);

  // If a 90212 retry loop is in flight, tear it down before the flow
  // unwinds. Otherwise the background would keep sleeping/broadcasting
  // after the user already chose to abandon — with Prime idempotency it
  // wouldn't double-charge, but the tx could still land on-chain after
  // the dApp saw a rejection, which is the UX we're explicitly avoiding.
  // Shared between the explicit Cancel button and `usePageUnMounted`, so
  // system-back / popStack paths also tear down the loop.
  const abortPendingGasAccountSubmit = useCallback(() => {
    const pendingSubmitId = gasAccountSubmitIdRef.current;
    if (pendingSubmitId) {
      gasAccountSubmitIdRef.current = null;
      cancelLateBroadcastObserverRef.current?.();
      void backgroundApiProxy.serviceSend.abortGasAccountSubmit(
        pendingSubmitId,
      );
    }
  }, []);
  const onCancelOnce = useCallback(() => {
    if (isExitHandledRef.current) {
      return;
    }
    isExitHandledRef.current = true;
    if (!isSubmitted.current) {
      logGasAccountAction({ action: 'exited' });
    }
    abortPendingGasAccountSubmit();
    onCancel?.();
  }, [abortPendingGasAccountSubmit, logGasAccountAction, onCancel]);

  const handleOnCancel = useCallback(
    (close: () => void, closePageStack: () => void) => {
      if (isQueueMode && unsignedTxQueue && unsignedTxQueue.size > 1) {
        unsignedTxQueue.removeCurrent();
        if (unsignedTxQueue.current) {
          updateDecodedTxsInit(false);
          updateUnsignedTxs([unsignedTxQueue.current]);
        }
        return;
      }

      abortPendingGasAccountSubmit();

      dappApprove.reject();
      // A page pushed onto an existing stack (popStack: false — batch psbt
      // drill-down, BulkSend/Swap sequential confirms) must pop back to that
      // stack on cancel, matching the success path above, instead of tearing
      // the whole modal down.
      if (!sourceInfo && popStack) {
        closePageStack();
      } else {
        close();
      }
      onCancelOnce();
    },
    [
      abortPendingGasAccountSubmit,
      dappApprove,
      isQueueMode,
      onCancelOnce,
      popStack,
      sourceInfo,
      unsignedTxQueue,
      updateDecodedTxsInit,
      updateUnsignedTxs,
    ],
  );

  const isSecurityCheckPending = securityCheckConfirmation === 'pending';
  const showTakeRiskAlert = securityCheckConfirmation === 'risk';

  const isGasAccountQuoteExpired = useMemo(() => {
    if (gasAccountUiState.selectedPayer !== 'gasAccount') {
      return false;
    }

    const expiresAt = gasAccountUiState.gasAccountQuote?.expiresAt;
    // Treat missing or invalid `expiresAt` as "no client-side expiry
    // signal" rather than "already expired". Otherwise the expiry
    // `useEffect` would auto-reset + re-estimate; if the server keeps
    // returning quotes with an empty or invalid expiresAt, the
    // `quoteExpiredHandledRef` reset path creates an infinite loop of
    // network requests and UI flicker. Falling through to the submit
    // flow lets the backend reject (routed through handleGasAccountSubmitError)
    // or succeed — which requires user action and cannot auto-loop.
    if (!expiresAt) {
      return false;
    }

    const numericValue = Number(expiresAt);
    let expiresAtMs = new Date(expiresAt).getTime();
    if (Number.isFinite(numericValue)) {
      expiresAtMs =
        numericValue > 10 ** 12 ? numericValue : numericValue * 1000;
    }
    if (!Number.isFinite(expiresAtMs)) {
      return false;
    }

    return expiresAtMs <= gasAccountNow;
  }, [
    gasAccountNow,
    gasAccountUiState.gasAccountQuote?.expiresAt,
    gasAccountUiState.selectedPayer,
  ]);

  useInterval(
    () => {
      setGasAccountNow(Date.now());
    },
    gasAccountUiState.selectedPayer === 'gasAccount' ||
      gasAccountRetryState !== null
      ? 1000
      : null,
  );

  // Gate by the local `isSubmitting` state to ignore orphan retry events
  // from another TxConfirmActions instance whose background loop is still
  // running (e.g. stacked confirm flows, side panel, tablet detail view).
  // `Cleared` is idempotent so we don't gate it — worst case it clears an
  // already-null state.
  const isSubmittingRef = useRef(sendTxStatus.isSubmitting);
  useEffect(() => {
    isSubmittingRef.current = sendTxStatus.isSubmitting;
  }, [sendTxStatus.isSubmitting]);

  useEffect(() => {
    const onScheduled = (payload: {
      attempt: number;
      maxAttempts: number;
      retryAfterSec: number;
      scheduledAt: number;
    }) => {
      if (!isSubmittingRef.current) return;
      setGasAccountRetryState(payload);
      setGasAccountNow(Date.now());
    };
    const onCleared = () => {
      setGasAccountRetryState(null);
    };
    appEventBus.on(
      EAppEventBusNames.GasAccountSubmitRetryScheduled,
      onScheduled,
    );
    appEventBus.on(EAppEventBusNames.GasAccountSubmitRetryCleared, onCleared);
    return () => {
      appEventBus.off(
        EAppEventBusNames.GasAccountSubmitRetryScheduled,
        onScheduled,
      );
      appEventBus.off(
        EAppEventBusNames.GasAccountSubmitRetryCleared,
        onCleared,
      );
    };
  }, []);

  const gasAccountRetryRemainingSec = useMemo(() => {
    if (!gasAccountRetryState) return 0;
    const dueAt =
      gasAccountRetryState.scheduledAt +
      gasAccountRetryState.retryAfterSec * 1000;
    return Math.max(0, Math.ceil((dueAt - gasAccountNow) / 1000));
  }, [gasAccountRetryState, gasAccountNow]);

  // Safety net in case the `Cleared` event is dropped (e.g. transport hiccup
  // between bg and ui). The retry loop only runs while `isSubmitting` is true,
  // so any false transition is a terminal signal for the current submit.
  useEffect(() => {
    if (!sendTxStatus.isSubmitting && gasAccountRetryState) {
      setGasAccountRetryState(null);
    }
  }, [sendTxStatus.isSubmitting, gasAccountRetryState]);

  // When the quote expires while the user is still on the confirm page, kick
  // off a silent re-estimate instead of leaving the submit button disabled
  // indefinitely. The ref gates this to a single shot per expiry transition.
  const quoteExpiredHandledRef = useRef(false);
  useEffect(() => {
    // After a result-unknown send the quote is the record of what was
    // attempted; expiring it would re-estimate onto a new nonce / quote.
    if (gasAccountSubmitResultUnknown) return;
    if (isGasAccountQuoteExpired) {
      if (quoteExpiredHandledRef.current) return;
      quoteExpiredHandledRef.current = true;
      logGasAccountAction({
        action: 'payerChanged',
        fromPayer: 'gasAccount',
        toPayer: 'user',
        changeSource: 'system',
        changeReason: 'quoteExpired',
      });
      resetGasAccountUiState();
      updateTxFeeInfoInit(false);
      appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
    } else {
      quoteExpiredHandledRef.current = false;
    }
  }, [
    gasAccountSubmitResultUnknown,
    isGasAccountQuoteExpired,
    logGasAccountAction,
    resetGasAccountUiState,
    updateTxFeeInfoInit,
  ]);

  const isConfirmInitializing = useMemo(
    () => !txFeeInfoInit || !decodedTxsInit || isBuildingDecodedTxs,
    [txFeeInfoInit, decodedTxsInit, isBuildingDecodedTxs],
  );
  // A fee that couldn't be estimated names the button until an estimate lands, through the retries in between (T3.8).
  const [isFeeUnavailable, setIsFeeUnavailable] = useState(false);
  useEffect(() => {
    if (sendFeeStatus.status === ESendFeeStatus.Error) {
      setIsFeeUnavailable(true);
    } else if (
      sendFeeStatus.status === ESendFeeStatus.Success ||
      sendFeeStatus.status === ESendFeeStatus.Idle
    ) {
      setIsFeeUnavailable(false);
    }
  }, [sendFeeStatus.status]);
  // The fee picked lands a moment after the request has loaded, and is only ever missing before it first does. The
  // button waits for it too, so the check's Checked never follows a flash of the blocked look. A fee that couldn't be
  // estimated has landed as far as the button goes: the page estimates it again every few seconds, and the button stays
  // on its words through those instead of going back to waiting each time.
  const isWaitingForPickedFee =
    !sendSelectedFeeInfo &&
    !sendFeeStatus.errMessage &&
    !(isFeeUnavailable && txFeeInfoInit);
  // The network's own token can still be loading after both, and it blocks the button while it does; the button waits
  // for it as well, or the check's Checked passes behind the blocked look.
  const isButtonLoading =
    isConfirmInitializing || isWaitingForPickedFee || nativeTokenInfo.isLoading;

  // Reasons the request can't be sent other than the check itself and a risk to accept.
  const isSubmitBlocked = useMemo(() => {
    // A page that opened before its request was built has nothing to send yet.
    if (unsignedTxs.length === 0) return true;
    if (isNewLayout && (isWatchOnly || props.isWalletNotBackedUp)) return true;
    if (!txFeeInfoInit || !decodedTxsInit) return true;

    if (sendTxStatus.isSubmitting) return true;
    // A result-unknown Gas Account send may already be on chain: never allow
    // a second attempt from this page.
    if (gasAccountSubmitResultUnknown) return true;
    if (
      nativeTokenInfo.isLoading ||
      sendTxStatus.isInsufficientNativeBalance ||
      sendTxStatus.isInsufficientTokenBalance
    )
      return true;
    if (isBuildingDecodedTxs) return true;

    if (!sendSelectedFeeInfo || sendFeeStatus.errMessage) return true;
    if (isGasAccountQuoteExpired) return true;
    if (preCheckTxStatus.errorMessage) return true;
    if (txAdvancedSettings.dataChanged) return true;
    // Disable if custom RPC is unavailable AND user hasn't chosen to use OneKey RPC
    if (
      customRpcStatus?.isCustomRpcUnavailable &&
      !customRpcStatus?.useDefaultRpcOnce
    )
      return true;
    return false;
  }, [
    unsignedTxs.length,
    isNewLayout,
    isWatchOnly,
    props.isWalletNotBackedUp,
    txFeeInfoInit,
    decodedTxsInit,
    sendTxStatus.isSubmitting,
    gasAccountSubmitResultUnknown,
    sendTxStatus.isInsufficientNativeBalance,
    sendTxStatus.isInsufficientTokenBalance,
    nativeTokenInfo.isLoading,
    isBuildingDecodedTxs,
    sendSelectedFeeInfo,
    sendFeeStatus.errMessage,
    isGasAccountQuoteExpired,
    preCheckTxStatus.errorMessage,
    txAdvancedSettings.dataChanged,
    customRpcStatus?.isCustomRpcUnavailable,
    customRpcStatus?.useDefaultRpcOnce,
  ]);
  const isSubmitDisabled =
    isSubmitBlocked ||
    isSecurityCheckPending ||
    (showTakeRiskAlert && !continueOperate);

  const unsignedTxsRef = useRef(unsignedTxs);
  unsignedTxsRef.current = unsignedTxs;
  usePageUnMounted(() => {
    if (!isSubmitted.current) {
      // Inputs the build reserved (Zcash) would otherwise stay locked for
      // the reservation's whole lifetime. Only local-wallet chains reserve;
      // settings still loading keeps the call.
      if (!vaultSettings || vaultSettings.localWallet) {
        void backgroundApiProxy.serviceSend
          .releaseUnsignedTxs({
            networkId,
            accountId,
            unsignedTxs: unsignedTxsRef.current,
          })
          .catch((error: unknown) => {
            console.error('releaseUnsignedTxs failed', error);
          });
      }
      onCancelOnce();
    }
  });

  // Once the fee has been on screen, estimating it again is an update of the fee, not the page loading (T3.6).
  const [hasHadFee, setHasHadFee] = useState(false);
  if (txFeeInfoInit && !hasHadFee) {
    setHasHadFee(true);
  }
  const isFeeRefreshing =
    Boolean(isNewLayout) && hasHadFee && !txFeeInfoInit && decodedTxsInit;

  const confirmText = useMemo(() => {
    if (gasAccountRetryState && gasAccountRetryRemainingSec > 0) {
      return intl.formatMessage(
        {
          id: ETranslations.wallet_gas_sponsor_retrying_in_seconds__desc,
        },
        {
          seconds: gasAccountRetryRemainingSec,
        },
      );
    }

    if (signOnly) {
      return intl.formatMessage({ id: ETranslations.global_sign });
    }

    // The new page's button names what stands in the way; a sponsored or discounted fee still reads Confirm, the fee
    // row says it is free (T3.1, T3.5, T3.8).
    if (isNewLayout) {
      // A watch-only account can't sign at all; the button says so before the tap (S5.3, today an error after it).
      if (isWatchOnly) {
        return intl.formatMessage({
          id: ETranslations.tx_confirm_watch_only_cant_sign__title,
        });
      }
      if (props.isWalletNotBackedUp) {
        return intl.formatMessage({
          id: ETranslations.tx_confirm_wallet_not_backed_up__title,
        });
      }
      if (
        customRpcStatus?.isCustomRpcUnavailable &&
        !customRpcStatus.useDefaultRpcOnce
      ) {
        return intl.formatMessage({
          id: ETranslations.transfer_custom_rpc_fail_title,
        });
      }
      if (sendTxStatus.isInsufficientNativeBalance) {
        return intl.formatMessage(
          { id: ETranslations.send_error_insufficient_balance },
          { token: nativeTokenInfo.info?.symbol ?? '' },
        );
      }
      if (sendTxStatus.isInsufficientTokenBalance) {
        return intl.formatMessage(
          { id: ETranslations.send_error_insufficient_balance },
          { token: payWithTokenInfo.symbol ?? '' },
        );
      }
      if (isFeeUnavailable) {
        return intl.formatMessage({
          id: ETranslations.tx_confirm_fee_unavailable__title,
        });
      }
      return intl.formatMessage({ id: ETranslations.global_confirm });
    }

    if (isFeeSponsored) {
      return intl.formatMessage({ id: ETranslations.wallet_send_free });
    }

    if (sendFeeStatus.discountPercent === 100) {
      return intl.formatMessage({ id: ETranslations.wallet_send_free });
    }

    if (sendFeeStatus.discountPercent && sendFeeStatus.discountPercent > 0) {
      return intl.formatMessage({
        id: ETranslations.wallet_discounted_send,
      });
    }

    return intl.formatMessage({ id: ETranslations.global_confirm });
  }, [
    gasAccountRetryState,
    gasAccountRetryRemainingSec,
    intl,
    isFeeSponsored,
    sendFeeStatus.discountPercent,
    signOnly,
    isNewLayout,
    sendTxStatus.isInsufficientNativeBalance,
    sendTxStatus.isInsufficientTokenBalance,
    nativeTokenInfo.info?.symbol,
    payWithTokenInfo.symbol,
    isFeeUnavailable,
    customRpcStatus?.isCustomRpcUnavailable,
    customRpcStatus?.useDefaultRpcOnce,
    isWatchOnly,
    props.isWalletNotBackedUp,
  ]);

  // A risk to accept goes through SignGuard's own footer; without its finding, or for a review-only page, the page keeps
  // today's buttons. One by one has the same button: Skip is in the header (T1.7).
  const isGuardButton =
    Boolean(isNewLayout) &&
    !readOnly &&
    (!showTakeRiskAlert || Boolean(signGuard));

  const isGuardSending = Boolean(
    sendTxStatus.isSubmitting || isAwaitingSignGuard,
  );
  // An unfinished check that ends with nothing found, its details still open, confirms as usual from there; one whose site
  // check didn't answer never ends.
  const isIncompleteDone =
    signGuard?.finding.kind === 'incomplete' &&
    !signGuard.finding.isSiteUnanswered &&
    !isSecurityCheckPending;
  const isFindingShown = Boolean(
    signGuard && !isGuardSending && !isIncompleteDone,
  );
  // An unusually high fee, once SignGuard has spoken, takes the button the way a warning does (T3.9).
  const isHighFee =
    Boolean(isNewLayout && sendTxStatus.isFeeOverflow) &&
    !isFindingShown &&
    !isSubmitBlocked &&
    !isGuardSending &&
    (!isSecurityCheckPending || Boolean(isSignGuardPastLimit));
  // A finding takes over whatever button was on screen, and eases from its surface.
  let guardSurface: ISignGuardSurface = 'waiting';
  if (isFindingShown && signGuard) {
    // A malicious finding's details put Reject, on the action's surface, where its light red button was.
    guardSurface =
      signGuard.finding.kind === 'critical' && signGuard.isDetailsOpen
        ? 'action'
        : SIGN_GUARD_FINDING_SURFACE[signGuard.finding.kind];
  } else if (isHighFee) {
    guardSurface = 'caution';
  } else if (
    isGuardSending ||
    isSignGuardPastLimit ||
    !isSecurityCheckPending
  ) {
    guardSurface = 'action';
  }
  const previousGuardSurface = useSignGuardPreviousSurface(guardSurface);
  const renderGuardButton = (page: IProps['inPlacePage']) => {
    // Words to read, not a choice: no button until back on the request.
    if (page === 'data') {
      return undefined;
    }
    if (page === 'feeCustom' || page === 'approvalCustom') {
      const customSave =
        page === 'feeCustom' ? feeCustomSave : approvalCustomSave;
      return customSave ? (
        <YStack {...footerSlotProps}>
          <Button
            testID={
              page === 'feeCustom'
                ? SignatureConfirmTestIDs.TxFeeCustomSave
                : SignatureConfirmTestIDs.ApprovalAmountCustomSave
            }
            variant="primary"
            size="large"
            h="$14"
            py="$0"
            {...(isWide ? CONFIRM_WIDE_BUTTON : null)}
            disabled={customSave.isDisabled}
            onPress={customSave.onSave}
          >
            {intl.formatMessage({ id: ETranslations.action_save })}
          </Button>
        </YStack>
      ) : undefined;
    }
    // The approval's choices have no button: a tap picks one and goes back.
    if (page === 'approvalChoices') {
      return undefined;
    }
    if (page === 'feeChoices') {
      // The choices themselves have no button; reviewing a high fee, a hold goes ahead with it.
      if (!isHighFeeReview || !isHighFee) {
        return undefined;
      }
      return (
        <YStack {...footerSlotProps}>
          <GoAheadButton
            tone="caution"
            icon="GasSolid"
            holdMs={HIGH_FEE_HOLD_MS}
            reason={intl.formatMessage({
              id: ETranslations.tx_confirm_fee_high__title,
            })}
            onHeld={() => {
              feeOverflowAcceptedRef.current = sendTxStatus.feeOverflowKey;
              void handleOnConfirm();
            }}
          />
        </YStack>
      );
    }
    if (isFindingShown && signGuard) {
      return (
        <SignGuardFindingFooter
          // Each new risk is a new button: it eases in afresh and ignores taps for a moment.
          key={securityCheckRiskKey}
          finding={signGuard.finding}
          isDetailsOpen={signGuard.isDetailsOpen}
          hasLooked={signGuard.hasLooked}
          isStatementTicked={signGuard.isStatementTicked}
          goAheadSlot={signGuard.goAheadSlot}
          setGoAhead={signGuard.setGoAhead}
          isBlocked={isSubmitBlocked}
          enteredFrom={previousGuardSurface}
          onOpenDetails={signGuard.onOpenDetails}
          onConfirm={() => {
            // The hold is the acceptance.
            setSecurityCheckAccepted(true);
            void handleOnConfirm();
          }}
          onReject={handleOnCancel}
        />
      );
    }
    if (isHighFee) {
      return (
        <YStack {...footerSlotProps}>
          <LookButton
            title={intl.formatMessage({
              id: ETranslations.tx_confirm_fee_high__title,
            })}
            icon="GasSolid"
            enteredFrom={previousGuardSurface}
            isGuarded={false}
            onPress={() => onReviewHighFee?.()}
          />
        </YStack>
      );
    }
    return (
      <SignGuardConfirmButton
        label={confirmText}
        glyph={confirmGlyph}
        isChecking={isSecurityCheckPending}
        isLoading={isButtonLoading}
        isInternalRequest={!sourceInfo?.origin}
        isPastCheckLimit={Boolean(isSignGuardPastLimit)}
        isNothingFound={Boolean(isSecurityCheckNothingFound)}
        isSending={isGuardSending}
        isBlocked={isSubmitBlocked}
        refreshingLabel={
          isFeeRefreshing && !isSecurityCheckPending
            ? intl.formatMessage({
                id: ETranslations.tx_confirm_fee_updating__title,
              })
            : undefined
        }
        labelRollKey={
          gasAccountRetryState && gasAccountRetryRemainingSec > 0
            ? 'gasSponsorRetry'
            : undefined
        }
        onConfirm={() => {
          void handleOnConfirm();
        }}
      />
    );
  };
  const guardFooter = useSignGuardPushFooter({
    page: inPlacePage,
    isWide,
    renderButton: renderGuardButton,
  });

  return (
    <Page.Footer
      disableKeyboardAnimation
      safeAreaBottomMode="content"
      testID={SignatureConfirmTestIDs.TxConfirmFooter}
    >
      <Page.FooterActions
        testID={SignatureConfirmTestIDs.TxConfirmActions}
        {...confirmSheetFooterProps}
        // While a page's button waits for the sheet to fit it, the footer lets the page show through.
        {...(isGuardButton && guardFooter.isClear
          ? { bg: 'transparent' }
          : null)}
        // readOnly: omit both confirm props so FooterActions renders no
        // confirm button at all (an already-signed batch item must not offer
        // signing again).
        confirmButton={isGuardButton ? guardFooter.button : undefined}
        confirmButtonProps={
          readOnly || isGuardButton
            ? undefined
            : {
                disabled: isSubmitDisabled,
                loading: sendTxStatus.isSubmitting || isConfirmInitializing,
                variant: showTakeRiskAlert ? 'destructive' : 'primary',
              }
        }
        cancelButtonProps={
          isGuardButton
            ? undefined
            : {
                // Keep Cancel enabled during the 90212 retry wait so the user can
                // abandon the flow instead of being parked on a disabled screen for
                // up to 3 × retryAfterSec. The background retry loop is not torn
                // down (handoff §10.2 allows background completion), but the user
                // regains control of the UI.
                disabled:
                  sendTxStatus.isSubmitting && gasAccountRetryState === null,
              }
        }
        onConfirmText={confirmText}
        onConfirm={readOnly || isGuardButton ? undefined : handleOnConfirm}
        onCancelText={
          cancelAsBack
            ? intl.formatMessage({ id: ETranslations.global_back })
            : undefined
        }
        // ✕ in the header rejects when the button stands alone.
        onCancel={isGuardButton ? undefined : handleOnCancel}
        $gtMd={{
          flexDirection: 'row',
          alignItems: 'flex-end',
        }}
        {...(bottom && {
          mb: bottom,
        })}
        {...confirmModalFooterProps}
      >
        <ConfirmSheetFooterCurtain />
        {/* The new page shows its fee as one of its rows. */}
        {isNewLayout &&
        !(showTakeRiskAlert && !readOnly && !isGuardButton) ? null : (
          <Stack
            gap="$2.5"
            pb="$5"
            $gtMd={{
              pb: '$0',
            }}
          >
            {isNewLayout ? null : (
              <TxFeeInfo
                accountId={accountId}
                networkId={networkId}
                useFeeInTx={useFeeInTx}
                feeInfoEditable={feeInfoEditable}
                transferPayload={transferPayload}
                gasAccountScenario={gasAccountScenario}
              />
            )}
            {/* The checkbox only gates the confirm action, which readOnly
              removes entirely. */}
            {showTakeRiskAlert && !readOnly && !isGuardButton ? (
              <Checkbox
                testID={SignatureConfirmTestIDs.TxConfirmRiskCheckbox}
                label={intl.formatMessage({
                  id: ETranslations.dapp_connect_proceed_at_my_own_risk,
                })}
                value={continueOperate}
                onChange={(checked) => {
                  setSecurityCheckAccepted(Boolean(checked));
                }}
              />
            ) : null}
          </Stack>
        )}
      </Page.FooterActions>
    </Page.Footer>
  );
}

export default memo(TxConfirmActions);
