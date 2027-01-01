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
import {
  useDevSettingsPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getDevSettingsSkipInsufficientBalanceCheck } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { SafePreActionsGuardError } from '@onekeyhq/shared/src/errors/SafePreActionsGuardError';
import { isSwapReviewQuoteExpiredWithoutSubmission } from '@onekeyhq/shared/src/errors/swapReviewQuoteExpired';
import type { IOneKeyError } from '@onekeyhq/shared/src/errors/types/errorTypes';
import { isOneKeyHardwareError } from '@onekeyhq/shared/src/errors/utils/deviceErrorUtils';
import {
  isExternalWalletRejection,
  isLocalSignCancellation,
} from '@onekeyhq/shared/src/errors/utils/errorUtils';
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
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ERootRoutes,
  EScanQrCodeModalPages,
} from '@onekeyhq/shared/src/routes';
import type {
  IModalSendParamList,
  IPreSendActionContext,
} from '@onekeyhq/shared/src/routes';
import type { IPreActionsLifecycleEvent } from '@onekeyhq/shared/src/routes/signatureConfirm';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsEmptyData } from '@onekeyhq/shared/src/utils/evmUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { getTxnType } from '@onekeyhq/shared/src/utils/txActionUtils';
import type { IWcPayPreBroadcastRecord } from '@onekeyhq/shared/src/walletConnect/payTypes';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';
import type { IGasAccountScenario } from '@onekeyhq/shared/types/fee';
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
import { resolveSendFeePayment } from '../../utils/gasAccountPayerSelection';
import { getMaxSweepAmount } from '../../utils/maxSweep';
import {
  ConfirmFooterBox,
  useConfirmFooterOverProps,
} from '../ConfirmSheet/ConfirmFooterRoom';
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
import { getSignGuardCardTop } from '../SignatureConfirmPage/signGuardCard';
import { SignGuardHeard } from '../SignatureConfirmPage/SignGuardCardParts';
import {
  SignGuardFooter,
  useSignGuardFooter,
} from '../SignatureConfirmPage/SignGuardFooter';
import { useSignGuardPushFooter } from '../SignatureConfirmPage/SignGuardPush';
import TxFeeInfo from '../TxFee';

import { useConfirmGlyph } from './useConfirmGlyph';

import type { ISecurityCheckConfirmation } from '../SecurityCheckCard';
import type { ISignGuardVerdict } from '../SignatureConfirmPage/signGuardVerdict';

function muteHandledErrorToast(error: unknown) {
  const e = error as IOneKeyError | undefined;
  if (!e || typeof e !== 'object') return;
  try {
    e.autoToast = false;
  } catch {
    // A frozen error keeps its toast: the failure handling after this call
    // still has to run
  }
}

// Whether a send that failed left nothing behind, so that the flow it belongs
// to can simply be tried again. The background keeps a record of every payload
// that left this device until the chain settles it, and of the txs a page has
// sent: with no record of any tx of the request, none went out. An external
// wallet sends as it signs and a chain scanned on the device stores no
// payload, so neither has a record of the tx that failed. There, only a
// signature that was never given shows it.
async function isNothingSentByFailedSend({
  unsignedTxs,
  sentTxsTrackingId,
  isSignatureWithheld,
  keepsBroadcastRecords,
}: {
  unsignedTxs: IUnsignedTxPro[];
  sentTxsTrackingId: string;
  isSignatureWithheld: boolean;
  keepsBroadcastRecords: boolean;
}) {
  if (isSignatureWithheld && unsignedTxs.length === 1) return true;
  if (!isSignatureWithheld && !keepsBroadcastRecords) return false;
  const uuids = unsignedTxs.flatMap(({ uuid }) => (uuid ? [uuid] : []));
  if (uuids.length !== unsignedTxs.length) return false;
  try {
    const sent =
      await backgroundApiProxy.serviceSend.getBatchBroadcastedTxUuids({
        sentTxsTrackingId,
        uuids,
      });
    return !sent.some(({ uuid }) => uuids.includes(uuid));
  } catch {
    return false;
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
    // The native amount a Max send carries once its fee is taken out here.
    nativeMaxSendAmount?: string;
    // The transactions as they are about to be signed.
    unsignedTxs?: readonly IUnsignedTxPro[];
  }) => void | Promise<void>;
  preserveBatchTxIds?: boolean;
  onBeforePreActions?: (
    context?: IPreSendActionContext,
  ) => void | Promise<void>;
  onPreActionsLifecycle?: (event: IPreActionsLifecycleEvent) => void;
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
  decodeFailed?: boolean;
  // Label the cancel button "Back" when the page was pushed onto a stack
  // that cancel simply returns to.
  cancelAsBack?: boolean;
  isQueueMode?: boolean;
  unsignedTxQueue?: LinkedDeck<IUnsignedTxPro & IHasId>;
  gasAccountScenario?: IGasAccountScenario;
  securityCheckConfirmation: ISecurityCheckConfirmation;
  securityCheckAcknowledgementKey: string;
  // The new confirm page: one button carries SignGuard's check, and grows into a card when something was found.
  isNewLayout?: boolean;
  // A page open in place of the request: the network fee's choices have no button until a pick brings the request back
  // (T3.2), their custom fields have Save (T3.3), the raw data has none (S7.2), and neither has a finding's own page.
  inPlacePage?:
    | 'feeChoices'
    | 'feeCustom'
    | 'approvalChoices'
    | 'approvalCustom'
    | 'data'
    | 'finding';
  // The approval amount's Custom: its Save, while its field is open (T4.2).
  approvalCustomSave?: ITxFeeCustomSave;
  // What SignGuard said about the request, once its check has ended, and the request it is about.
  signGuardVerdict?: ISignGuardVerdict;
  signGuardRequestKey?: string;
  // iPhone: the wallet's own send floats over its form, and both close once it is sent (T1.3).
  isOverSendForm?: boolean;
};

const FOOTER_SLOT_GROW = { flexGrow: 1, flexBasis: 0 } as const;

type IGasAccountActionDetails = Omit<
  IGasAccountActionParams,
  keyof IGasAccountAnalyticsContext
>;

function TxConfirmActions(props: IProps) {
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
    preserveBatchTxIds,
    onBeforePreActions,
    onPreActionsLifecycle,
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
    decodeFailed,
    cancelAsBack,
    isQueueMode,
    unsignedTxQueue,
    gasAccountScenario,
    securityCheckConfirmation,
    securityCheckAcknowledgementKey,
    isNewLayout,
    inPlacePage,
    approvalCustomSave,
    signGuardVerdict,
    signGuardRequestKey,
    isOverSendForm,
  } = props;
  const intl = useIntl();
  const route = useContext(NavigationRouteContext);
  const routeNavigation = useContext(NavigationContext);
  const isSubmitted = useRef(false);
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
  const [effectiveFeePayer] = useEffectiveFeePayerAtom();
  const [gasAccountUiState] = useGasAccountUiStateAtom();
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
  const [tronRentalOffer] = useTronResourceRentalInfoAtom();
  const feePayment = useMemo(
    () =>
      resolveSendFeePayment({
        effectiveFeePayer,
        selectedPayer: gasAccountUiState.selectedPayer,
        tronResourceRentalInfo: tronRentalOffer,
      }),
    [effectiveFeePayer, gasAccountUiState.selectedPayer, tronRentalOffer],
  );
  const { tronResourceRentalInfo } = feePayment;
  const [devSettings] = useDevSettingsPersistAtom();
  // Developer setting for QA: a tx that is only signed needs no funds. A
  // TRON resource rental is paid before the signing whatever that setting
  // says, and an external account's connector sends the tx while signing
  // it, so the balance check stays for both. It stays for a request from a
  // site as well: the site is handed what was signed and can send it.
  const skipInsufficientBalanceCheck =
    getDevSettingsSkipInsufficientBalanceCheck(devSettings) &&
    !sourceInfo &&
    !accountUtils.isExternalAccount({ accountId }) &&
    !(
      tronResourceRentalInfo?.isResourceRentalNeeded &&
      tronResourceRentalInfo?.isResourceRentalEnabled
    );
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
  const isFeeSponsored =
    effectiveFeePayer === 'gasAccount' &&
    gasAccountUiState.selectedPayer === 'gasAccount' &&
    !!gasAccountUiState.gasAccountQuote?.quoteId;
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

  // A chain scanned on the device keeps no payload of a send at rest.
  const storesSentPayloads = vaultSettings ? !vaultSettings.localWallet : false;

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
    let preActionsMayHaveAffectedSend = false;
    let preActionsInFlight = false;
    // Only a step that pays for the send (TRON renting energy) leaves
    // something behind, and only once it was asked to run.
    const mayPayForPreSend = Boolean(
      tronResourceRentalInfo?.isResourceRentalNeeded &&
      tronResourceRentalInfo?.isResourceRentalEnabled,
    );
    try {
      if (onSafePreSendFail && preActionsMayHaveSideEffects.current) {
        throw new OneKeyLocalError(
          'The previous pre-send action may have completed; this confirmation cannot be retried.',
        );
      }
      await onBeforePreActions?.({ mayPayForPreSend });
      if (gasAccountSubmitIdRef.current !== submitId) return;
      try {
        onPreActionsLifecycle?.({ attemptId: submitId, status: 'started' });
      } catch {
        try {
          onPreActionsLifecycle?.({
            attemptId: submitId,
            status: 'noSideEffect',
          });
        } catch (error) {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'confirmation',
              step: 'notifyPreActionOutcome',
              networkId,
              attemptId: submitId,
            },
            error,
          );
        }
        throw new SafePreActionsGuardError(
          'Unable to begin pre-action tracking',
        );
      }
      if (gasAccountSubmitIdRef.current !== submitId) {
        try {
          onPreActionsLifecycle?.({
            attemptId: submitId,
            status: 'noSideEffect',
          });
        } catch (error) {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'confirmation',
              step: 'notifyPreActionOutcome',
              networkId,
              attemptId: submitId,
            },
            error,
          );
        }
        return;
      }
      preActionsInFlight = true;
      const resp =
        await backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeSending(
          {
            accountId,
            networkId,
            unsignedTxs,
            ...feePayment,
            // What the send below gets: the step pays for a tx signed next
            // and is skipped when the send settles an earlier attempt.
            signOnly,
            beforeBroadcastAction,
            wcPayPreBroadcastRecord,
            reviewQuoteValidUntil,
          },
        );

      preSendTx = resp?.preSendTx;
      preActionsInFlight = false;
      const preActionsOutcome = preSendTx
        ? 'sideEffect'
        : (resp?.preActionsOutcome ?? 'noSideEffect');
      preActionsMayHaveAffectedSend = preActionsOutcome !== 'noSideEffect';
      if (preActionsMayHaveAffectedSend)
        preActionsMayHaveSideEffects.current = true;
      onPreActionsLifecycle?.({
        attemptId: submitId,
        status: preActionsOutcome,
      });

      if (gasAccountSubmitIdRef.current !== submitId) return;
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
      // A request that failed while a paying step was due may have paid. With
      // no such step due, or before the request went out, nothing changed.
      const isPreActionsOutcomeUnknown = preActionsInFlight && mayPayForPreSend;
      if (preActionsInFlight) {
        try {
          onPreActionsLifecycle?.({
            attemptId: submitId,
            status: isPreActionsOutcomeUnknown ? 'unknown' : 'noSideEffect',
          });
        } catch (error) {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'confirmation',
              step: 'notifyPreActionOutcome',
              networkId,
              attemptId: submitId,
            },
            error,
          );
        }
      }
      if (handleInfiniFailureExit(e)) return;
      if (preActionsMayHaveAffectedSend || isPreActionsOutcomeUnknown)
        preActionsMayHaveSideEffects.current = true;
      // The page can be confirmed again unless a pre-send step may have paid.
      const isSafeFailure = !preActionsMayHaveSideEffects.current;
      if (handleBeforeSendAbort(e)) return;
      logGasAccountSubmitFailed(e, 'prepare');
      updateSendTxStatus({ isSubmitting: false });
      (isSafeFailure ? (onSafePreSendFail ?? onFail) : onFail)?.(e as Error);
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
      if (newUnsignedTxs[0]?.transfersInfo?.[0]?.maxSendUtxoKeys) {
        // Sign a "Max" sweep only for the amount on the page.
        const { decimals } = await backgroundApiProxy.serviceNetwork.getNetwork(
          { networkId },
        );
        const shownAmount = nativeTokenTransferAmountToUpdate.isMaxSend
          ? nativeTokenTransferAmountToUpdate.amountToUpdate
          : getMaxSweepAmount({ unsignedTx: unsignedTxs[0], decimals });
        if (
          getMaxSweepAmount({ unsignedTx: newUnsignedTxs[0], decimals }) !==
          shownAmount
        ) {
          throw new OneKeyLocalError({
            message: intl.formatMessage({
              id: ETranslations.privacy_error_review_expired__msg,
            }),
            autoToast: true,
          });
        }
      }
    } catch (e: any) {
      if (handleInfiniFailureExit(e)) return;
      logGasAccountSubmitFailed(e, 'prepare');
      updateSendTxStatus({ isSubmitting: false });
      (preActionsMayHaveAffectedSend
        ? onFail
        : (onSafePreSendFail ?? onFail))?.(e as Error);
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      void dappApprove.reject(e);
      throw e;
    }

    if (gasAccountSubmitIdRef.current !== submitId) return;
    try {
      // fee info pre-check
      if (
        sendSelectedFeeInfo &&
        gasAccountUiState.selectedPayer !== 'gasAccount'
      ) {
        const isFeeInfoOverflow = await checkFeeInfoIsOverflow({
          accountId,
          networkId,
          feeAmount: sendSelectedFeeInfo.feeInfos?.[0]?.totalNative,
          feeSymbol:
            sendSelectedFeeInfo.feeInfos?.[0]?.feeInfo?.common?.nativeSymbol,
          encodedTx: newUnsignedTxs[0].encodedTx,
        });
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
    let sendFailed = false;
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
        const localPendingTxWithSameNonce = localPendingTxs.find(
          (tx) =>
            !isNil(tx.decodedTx.nonce) &&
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
        await onBeforeSend?.({
          preSendTx,
          unsignedTxs: newUnsignedTxs,
          ...(nativeTokenTransferAmountToUpdate.isMaxSend
            ? {
                nativeMaxSendAmount:
                  nativeTokenTransferAmountToUpdate.amountToUpdate,
              }
            : undefined),
        });
      } catch (error) {
        if (handleInfiniFailureExit(error)) return;
        const sendError = error as Error;
        updateSendTxStatus({ isSubmitting: false });
        if (handleBeforeSendAbort(sendError)) return;
        (preActionsMayHaveAffectedSend
          ? onFail
          : (onSafePreSendFail ?? onFail))?.(sendError);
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
          preserveBatchTxIds,
          feeInfos: sendSelectedFeeInfo?.feeInfos,
          signOnly,
          devSignOnlyRequired: skipInsufficientBalanceCheck,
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
          ? tronRentalOffer?.isResourceClaimed
          : undefined,
        tronUseRedemptionCode: isTronNetwork
          ? tronRentalOffer?.isResourceRedeemed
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
        // The background says it as well when it cannot tell whether this page
        // is still open. The same id leaves one message.
        toastId: newUnsignedTxs[0].perpsDepositInfo
          ? result[0].signedTx.txid
          : undefined,
      });

      const signedTx = result[0].signedTx;

      isSubmitted.current = true;
      gasAccountSubmitIdRef.current = null;

      void dappApprove.resolve({ result: signedTx });

      // A QR account may still have the legacy scanner page on top, which
      // is closed here before the confirm page leaves below. A confirm page
      // pushed onto a flow that goes on (popStack: false, e.g. the txs of a
      // split bulk send) closes nothing else: with no scanner on top this
      // would take the confirm page, and the pop below the page under it.
      if (
        accountUtils.isQrAccount({ accountId }) &&
        (popStack ||
          rootNavigationRef.current?.getCurrentRoute()?.name ===
            EScanQrCodeModalPages.ScanQrCodeStack)
      ) {
        navigation.popStack();
      }

      updateSendTxStatus({ isSubmitting: false });
      onSuccess?.(
        result.map((item) => ({
          ...item,
          isNetworkFeeSponsored: isFeeSponsored,
        })),
      );

      // Invoices are single-use. Only fall back to the transfer destination
      // for send flows, to avoid saving contract addresses from dApps.
      const addressToSave =
        transferPayload?.originalRecipient ||
        (transferPayload && transferInfo?.to);
      if (
        addressToSave &&
        !networkUtils.isLightningNetworkByNetworkId(networkId)
      ) {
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

      // Only the send itself takes its form away; a step before it (a Starknet account's deployment) leaves the form,
      // which goes on to the send.
      if (popStack && isOverSendForm && closeConfirmSheetWithSendForm()) {
        return;
      }
      if (popStack) {
        navigation.popStack();
      } else {
        navigation.pop();
      }
    } catch (e: any) {
      if (beforeSendFailed) throw e;
      sendFailed = true;
      // An abandoned attempt must not update a newer confirmation's state.
      if (!successCommitted && gasAccountSubmitIdRef.current !== submitId) {
        if (isGasAccountSubmitCancelledError(e)) muteHandledErrorToast(e);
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
      const isExternal = accountUtils.isExternalAccount({ accountId });
      const walletRejected = isExternal
        ? isExternalWalletRejection(e)
        : isLocalSignCancellation(e);
      // The user turned the signature down, which is no error to show,
      // whatever the flow does with it. Muted before the lookup below: the
      // toast of a background error waits 50 ms.
      if (walletRejected) muteHandledErrorToast(e);
      // The device signs before the send is broadcast: one it failed (a lost
      // connection, a wrong PIN) sent nothing either, but keeps its toast
      const failedOnDevice = !isExternal && isOneKeyHardwareError(e);
      const failedBeforeBroadcast =
        !transactionSubmitted &&
        !preActionsMayHaveAffectedSend &&
        (await isNothingSentByFailedSend({
          unsignedTxs: newUnsignedTxs,
          sentTxsTrackingId,
          isSignatureWithheld: walletRejected || failedOnDevice,
          keepsBroadcastRecords: !isExternal && storesSentPayloads,
        }));
      // The page was left during the lookup: its state is no longer this
      // attempt's, the failure still is.
      const isAbandoned = gasAccountSubmitIdRef.current !== submitId;
      if (!isAbandoned) {
        if (accountUtils.isQrAccount({ accountId })) {
          navigation.popStack();
        }
        updateSendTxStatus({ isSubmitting: false });
      }
      // show toast by @toastIfError() in background method
      // Toast.error({
      //   title: (e as Error).message,
      // });
      (failedBeforeBroadcast ? (onSafePreSendFail ?? onFail) : onFail)?.(
        e as Error,
      );
      if (isAbandoned) return;
      isSubmitted.current = false;
      gasAccountSubmitIdRef.current = null;
      if (shouldRejectDappAction()) {
        void dappApprove.reject(e);
      }
      throw e;
    } finally {
      // Broadcasting can succeed before local transaction bookkeeping fails.
      // Asked once the failure is reported: an acceptance found late follows
      // the report, as it did before the report had a lookup to wait for.
      if (sendFailed && !successCommitted) checkLateBroadcastCandidates?.();
      disposeLateBroadcastObserver?.();
    }
  }, [
    sourceInfo,
    updateSendTxStatus,
    accountId,
    networkId,
    unsignedTxs,
    vaultSettings?.nonceRequired,
    vaultSettings?.replaceTxEnabled,
    vaultSettings?.afterSendTxActionEnabled,
    storesSentPayloads,
    sendSelectedFeeInfo,
    gasAccountUiState,
    unsignedTx?.isInternalTransfer,
    toAddress,
    nativeTokenTransferAmountToUpdate.isMaxSend,
    nativeTokenTransferAmountToUpdate.amountToUpdate,
    onBeforeSend,
    preserveBatchTxIds,
    onBeforePreActions,
    onPreActionsLifecycle,
    reviewQuoteValidUntil,
    broadcastDeadline,
    beforeBroadcastAction,
    freeTrialUsage,
    wcPayPreBroadcastRecord,
    onFail,
    onSafePreSendFail,
    dappApprove,
    feePayment,
    tronResourceRentalInfo,
    tronRentalOffer?.isResourceClaimed,
    tronRentalOffer?.isResourceRedeemed,
    navigation,
    route?.key,
    txAdvancedSettings.nonce,
    feeInfoEditable,
    checkFeeInfoIsOverflow,
    showFeeInfoOverflowConfirm,
    signOnly,
    skipInsufficientBalanceCheck,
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

  const handleOnConfirm = useCallback(async () => {
    // A request that couldn't be read has nothing verified to sign: its button is switched off, and nothing else that
    // reaches this sends it either.
    if (decodeFailed) {
      return;
    }
    logGasAccountAction({ action: 'confirmClicked' });
    if (decodedTxs[0]?.isCustomHexData) {
      showCustomHexDataAlert({
        decodedTx: decodedTxs[0],
        toAddress: transferPayload?.originalRecipient ?? decodedTxs[0].to ?? '',
        onConfirm: async () => {
          await submitTxs();
        },
      });
    } else {
      await submitTxs();
    }
  }, [
    decodeFailed,
    decodedTxs,
    logGasAccountAction,
    submitTxs,
    transferPayload?.originalRecipient,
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
  // The new page has no Cancel button: it is left by ✕, back, Esc, the scrim or a drag, and each only starts the page
  // on its way out. The unmount cleanup below runs after the leave animation (Android's sheet slides down first, the
  // web modal fades) and then waits for the transition again, by when the next broadcast of a waiting retry may have
  // gone out. So the retry is stopped as the page starts to leave, as Cancel stops it before it navigates.
  useEffect(
    () =>
      routeNavigation?.addListener('beforeRemove', () => {
        abortPendingGasAccountSubmit();
      }),
    [abortPendingGasAccountSubmit, routeNavigation],
  );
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
  // running (e.g. stacked confirm flows, side panel).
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
  // button waits for it too, so the action never follows a flash of the blocked look. A fee that couldn't be estimated
  // has landed as far as the button goes: the page estimates it again every few seconds, and the button stays on its words
  // through those instead of going back to waiting each time.
  const isWaitingForPickedFee =
    !sendSelectedFeeInfo &&
    !sendFeeStatus.errMessage &&
    !(isFeeUnavailable && txFeeInfoInit);
  // The network's own token can still be loading after both, and it blocks the button while it does; the button waits
  // for it as well.
  const isButtonLoading =
    isConfirmInitializing || isWaitingForPickedFee || nativeTokenInfo.isLoading;

  // Reasons the request can't be sent other than the check itself and a risk to accept.
  const isSubmitBlocked = useMemo(() => {
    // A page that opened before its request was built has nothing to send yet.
    if (unsignedTxs.length === 0) return true;
    // A watch-only account can't sign on either page: the send would only
    // fail after the tap.
    if (isWatchOnly) return true;
    if (isNewLayout && props.isWalletNotBackedUp) return true;
    if (!txFeeInfoInit || !decodedTxsInit) return true;

    if (sendTxStatus.isSubmitting || sendTxStatus.isSubsidyLoginPending)
      return true;
    // A result-unknown Gas Account send may already be on chain: never allow
    // a second attempt from this page.
    if (gasAccountSubmitResultUnknown) return true;
    if (nativeTokenInfo.isLoading) return true;
    if (
      !skipInsufficientBalanceCheck &&
      (sendTxStatus.isInsufficientNativeBalance ||
        sendTxStatus.isInsufficientTokenBalance)
    )
      return true;
    if (isBuildingDecodedTxs) return true;

    // A fee that couldn't be estimated stays unavailable through the retries after it, until one lands: the fee picked
    // until then is the last one that did, which the page no longer shows.
    if (!sendSelectedFeeInfo || sendFeeStatus.errMessage || isFeeUnavailable)
      return true;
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
    sendTxStatus.isSubsidyLoginPending,
    gasAccountSubmitResultUnknown,
    sendTxStatus.isInsufficientNativeBalance,
    sendTxStatus.isInsufficientTokenBalance,
    skipInsufficientBalanceCheck,
    nativeTokenInfo.isLoading,
    isBuildingDecodedTxs,
    sendSelectedFeeInfo,
    sendFeeStatus.errMessage,
    isFeeUnavailable,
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

    if (unsignedTx?.revokeDelegation) {
      return intl.formatMessage({
        id: ETranslations.approval__eip7702_revoke__action,
      });
    }
    if (signOnly) {
      return intl.formatMessage({ id: ETranslations.global_sign });
    }

    // A watch-only account can't sign at all; the button says so before the tap, on either page (S5.3).
    if (isWatchOnly) {
      return intl.formatMessage({
        id: ETranslations.tx_confirm_watch_only_cant_sign__title,
      });
    }

    // The new page's button names what stands in the way; a sponsored or discounted fee still reads Confirm, the fee
    // row says it is free (T3.1, T3.5, T3.8).
    if (isNewLayout) {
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
    unsignedTx?.revokeDelegation,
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

  // A review-only page keeps today's buttons. One by one has the same button as a single request: Skip is in the header
  // (T1.7).
  // A request that couldn't be read (an EIP-7702 revocation the parser didn't verify) has no verdict to wait for and
  // nothing to sign: it keeps today's buttons, Confirm switched off beside the way out.
  const isGuardButton = Boolean(isNewLayout) && !readOnly && !decodeFailed;
  const isGuardSending = sendTxStatus.isSubmitting === true;
  const guard = useSignGuardFooter({
    verdict: signGuardVerdict,
    isPending: isSecurityCheckPending,
    isLoading: isButtonLoading,
    requestKey: signGuardRequestKey ?? '',
    isInFront: !inPlacePage,
  });
  const { isAccepted: isTicked, setAccepted: setTicked } =
    useScopedAcknowledgement(guard.key);
  const handleGuardedConfirm = () => {
    // Whatever the button shows, nothing is sent before the check has ended and what it found is accepted.
    if (
      guard.isChecking ||
      guard.isWaiting ||
      (guard.isTickNeeded && !isTicked)
    ) {
      return;
    }
    void handleOnConfirm();
  };
  const isCardShown = isGuardButton && guard.isCard && !inPlacePage;
  const renderGuardButton = (page: IProps['inPlacePage']) => {
    // Words to read, not a choice: no button until back on the request.
    if (page === 'data' || page === 'finding') {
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
    // The approval's and the fee's choices have no button: a tap picks one and goes back.
    if (page === 'approvalChoices' || page === 'feeChoices') {
      return undefined;
    }
    return (
      <SignGuardFooter
        state={guard}
        label={confirmText}
        labelRollKey={
          gasAccountRetryState && gasAccountRetryRemainingSec > 0
            ? 'gasSponsorRetry'
            : undefined
        }
        glyph={confirmGlyph}
        waitingLabel={
          isFeeRefreshing && !isSecurityCheckPending
            ? intl.formatMessage({
                id: ETranslations.tx_confirm_fee_updating__title,
              })
            : undefined
        }
        isInternalRequest={!sourceInfo?.origin}
        isSending={isGuardSending}
        isBlocked={isSubmitBlocked}
        isTicked={isTicked}
        tickTestID={SignatureConfirmTestIDs.TxConfirmRiskCheckbox}
        onTick={setTicked}
        onConfirm={handleGuardedConfirm}
        onReject={handleOnCancel}
      />
    );
  };
  const guardFooter = useSignGuardPushFooter({
    page: inPlacePage,
    isWide: isWide && !isCardShown,
    renderButton: renderGuardButton,
  });
  const confirmFooterOverProps = useConfirmFooterOverProps({
    hasButton: guardFooter.hasButton,
  });
  let cancelText;
  if (unsignedTx?.revokeDelegation) {
    cancelText = intl.formatMessage({ id: ETranslations.global_not_now });
  } else if (cancelAsBack) {
    cancelText = intl.formatMessage({ id: ETranslations.global_back });
  }

  return (
    <Page.Footer
      disableKeyboardAnimation
      safeAreaBottomMode="content"
      testID={SignatureConfirmTestIDs.TxConfirmFooter}
    >
      <Page.FooterActions
        testID={SignatureConfirmTestIDs.TxConfirmActions}
        {...confirmSheetFooterProps}
        // A card stands over the page, and while a page's button waits for the sheet to fit it, the footer lets the page
        // show through.
        {...(isCardShown || (isGuardButton && guardFooter.isClear)
          ? { bg: '$transparent' }
          : null)}
        // readOnly: omit both confirm props so FooterActions renders no
        // confirm button at all (an already-signed batch item must not offer
        // signing again).
        confirmButton={isGuardButton ? guardFooter.button : undefined}
        confirmButtonProps={
          readOnly || isGuardButton
            ? undefined
            : {
                // 2026-12-30, Android 16 emulator, RN 0.88.0 (REACT-NATIVE-3RP).
                // When fees arrive but Confirm stays disabled, opacity returns from 0.4 to 1.
                // Fabric can lift the label into the footer while the exiting screen still
                // owns it, so addViewAt throws. Keep the parent stable across both states.
                // Same-frame dismissal passed 8/8 on 6.8.0 and 5/5 in the 6.9.0 footer repro.
                // A later RN may fix this. Retest without the guard on upgrade.
                collapsable: platformEnv.isNativeAndroid ? false : undefined,
                disabled: decodeFailed || isSubmitDisabled,
                loading:
                  sendTxStatus.isSubmitting ||
                  (!decodeFailed && isConfirmInitializing),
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
        onCancelText={cancelText}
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
        {...(isGuardButton ? confirmFooterOverProps : null)}
      >
        {isGuardButton ? (
          <>
            <ConfirmFooterBox
              page={inPlacePage ?? 'request'}
              isCard={isCardShown}
              isGrowing={guard.isGrowing}
              cardTop={getSignGuardCardTop(isWide)}
              isAboutRow={guard.hasFlaggedRow}
            />
            <SignGuardHeard words={guard.heard} isRed={guard.isRed} />
          </>
        ) : null}
        <ConfirmSheetFooterCurtain />
        {/* The new page shows its fee as one of its rows. */}
        {isNewLayout ? null : (
          <Stack
            gap="$2.5"
            pb="$5"
            $gtMd={{
              pb: '$0',
            }}
          >
            <TxFeeInfo
              accountId={accountId}
              networkId={networkId}
              useFeeInTx={useFeeInTx}
              feeInfoEditable={feeInfoEditable}
              transferPayload={transferPayload}
              gasAccountScenario={gasAccountScenario}
            />
            {/* The checkbox only gates the confirm action, which readOnly
              removes entirely. */}
            {showTakeRiskAlert && !readOnly ? (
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
