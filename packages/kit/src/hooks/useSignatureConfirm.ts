/* eslint-disable @typescript-eslint/no-shadow */
import { useCallback } from 'react';

import { StackActions } from '@react-navigation/native';
import { isEmpty, noop } from 'lodash';
import { useIntl } from 'react-intl';

import { isNativeTablet } from '@onekeyhq/components';
import type {
  IEncodedTx,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import {
  getDevSettingsNewConfirmLayout,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IApproveInfo,
  ITransferInfo,
  ITransferPayload,
  IWrappedInfo,
} from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { dismissKeyboardWithDelay } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalSignatureConfirmRoutes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';
import type {
  IModalSignatureConfirmParamList,
  IPreSendActionContext,
  ISignatureConfirmOpening,
} from '@onekeyhq/shared/src/routes';
import type { IPreActionsLifecycleEvent } from '@onekeyhq/shared/src/routes/signatureConfirm';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type {
  IFeeInfoUnit,
  IGasAccountScenario,
} from '@onekeyhq/shared/types/fee';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISwapTxInfo } from '@onekeyhq/shared/types/swap/types';
import type {
  IBroadcastAcceptedFact,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';
import { captureEarnWindowReturnOnSend } from '../views/Earn/earnWindowReturn';
import { getWalletSendPreview } from '../views/SignatureConfirm/pageModel/signatureConfirmPageModel';

import {
  requestTxConfirmation,
  waitForSendPrerequisite,
} from './transactionConfirmationUtils';
import useAppNavigation from './useAppNavigation';

type IParams = {
  accountId: string;
  networkId: string;
};

type IBuildUnsignedTxParams = {
  encodedTx?: IEncodedTx;
  unsignedTx?: IUnsignedTxPro;
  unsignedTxs?: IUnsignedTxPro[];
  transfersInfo?: ITransferInfo[];
  approvesInfo?: IApproveInfo[];
  wrappedInfo?: IWrappedInfo;
  swapInfo?: ISwapTxInfo;
  stakingInfo?: IStakingInfo;
  onSuccess?: (data: ISendTxOnSuccessData[]) => void;
  onLateBroadcastAccepted?: (
    fact: IBroadcastAcceptedFact,
  ) => void | Promise<void>;
  onFail?: (error: Error) => void;
  // Confirmation-only observer; setup errors retain onFail's existing semantics.
  onConfirmationFail?: (error: Error) => void;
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
  isNavigationCurrent?: () => boolean;
  broadcastDeadline?: number;
  beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
  sameModal?: boolean;
  // With sameModal, on a phone with the new layout: the confirmation floats over the form it is opened from and leaves
  // with it once sent, as the wallet's own send does (isInternalTransfer), for a form whose request isn't one (a private
  // send, a Lightning address). A form whose cancel answers a site must not: the sheet's ✕ goes back to the form.
  floatsOverForm?: boolean;
  popStack?: boolean;
  transactionStep?: { step: number; total: number };
  prerequisites?: { isCurrent: () => boolean };
  transferPayload?: ITransferPayload;
  signOnly?: boolean;
  useFeeInTx?: boolean;
  feeInfoEditable?: boolean;
  feeInfo?: IFeeInfoUnit;
  feeInfos?: IFeeInfoUnit[];
  isInternalSwap?: boolean;
  isInternalTransfer?: boolean;
  disableMev?: boolean;
  // Gas Account scenario code for backend scenario gate.
  // When omitted, resolved from transferPayload.isPrivateSend and
  // stakingInfo/swapInfo/isInternalSwap flags; defaults to 'send'.
  // Callers with scenarios not derivable from those flags (perps, dapp) must set it explicitly.
  gasAccountScenario?: IGasAccountScenario;
};

type ITxConfirmParams =
  IModalSignatureConfirmParamList[EModalSignatureConfirmRoutes.TxConfirm];

// How long a request that comes first waits for the sheet before it to be gone. The sheet takes 250 ms to slide down on
// Android and leaves at once on iPhone.
const OPENING_CLOSE_TIMEOUT_MS = 1000;

// The sheet the wallet's own send opens on at once (S1.3): its page waits for the built request, which settles it once.
function createConfirmOpening({
  preview,
  onLeftBuilt,
}: {
  preview: ISignatureConfirmOpening['preview'];
  // The page was left with its request built but not yet taken over: nothing is sent.
  onLeftBuilt: (built: ITxConfirmParams) => void;
}) {
  let resolveRequest: (built: ITxConfirmParams | undefined) => void = noop;
  const request = new Promise<ITxConfirmParams | undefined>((resolve) => {
    resolveRequest = resolve;
  });
  let resolveClosed: () => void = noop;
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve;
  });
  let hasLeft = false;
  let builtParams: ITxConfirmParams | undefined;
  const opening: ISignatureConfirmOpening = {
    preview,
    request,
    onLeave: () => {
      hasLeft = true;
      if (builtParams) {
        onLeftBuilt(builtParams);
      }
    },
    onClosed: () => resolveClosed(),
  };
  // Whether the page was still there to take it.
  const settle = (built: ITxConfirmParams | undefined) => {
    if (hasLeft) {
      if (built) {
        onLeftBuilt(built);
      }
      resolveRequest(undefined);
      return false;
    }
    builtParams = built;
    resolveRequest(built);
    return true;
  };
  // A page that never got to the screen never leaves it either, so the wait for it ends on its own.
  const waitClosed = () =>
    Promise.race([closed, timerUtils.wait(OPENING_CLOSE_TIMEOUT_MS)]);
  return { opening, settle, waitClosed };
}

function resolveGasAccountScenario(
  params: IBuildUnsignedTxParams,
): IGasAccountScenario {
  if (params.gasAccountScenario) return params.gasAccountScenario;
  // Private Send rides the internal-swap pipeline (isInternalSwap=true), so
  // this branch must run before the swap one.
  if (params.transferPayload?.isPrivateSend) return 'privateSend';
  if (params.isInternalSwap || params.swapInfo) return 'swap';
  if (params.stakingInfo) return 'earn';
  return 'send';
}

export type INavigationToMessageConfirmParams = {
  unsignedMessage: IUnsignedMessage;
  accountId: string;
  networkId: string;
  walletInternalSign?: boolean;
  sameModal?: boolean;
  swapInfo?: ISwapTxInfo;
  sourceInfo?: IDappSourceInfo;
  onSuccess?: (result: string) => void;
  onFail?: (error: Error) => void;
  onCancel?: () => void;
  skipBackupCheck?: boolean;
};

export type INavigationToMessageConfirmAsyncParams = Omit<
  INavigationToMessageConfirmParams,
  'onSuccess' | 'onFail' | 'onCancel'
>;

type INavigationToTxConfirm = (params: IBuildUnsignedTxParams) => Promise<void>;

type INavigationToMessageConfirm = (
  params: INavigationToMessageConfirmParams,
) => void;

type INavigationToMessageConfirmAsync = (
  params: INavigationToMessageConfirmAsyncParams,
) => Promise<string>;

type IUseSignatureConfirmResult = {
  navigationToMessageConfirm: INavigationToMessageConfirm;
  navigationToMessageConfirmAsync: INavigationToMessageConfirmAsync;
  navigationToTxConfirm: INavigationToTxConfirm;
  normalizeTxConfirm: INavigationToTxConfirm;
};

// A confirmation the wallet opens itself gets a sheet of its own, as a site's request does
// (navigateModalFromBackground). Navigating to the sheet's route would reuse a sheet already on top (a site's request
// that arrived while this one was built, or the wallet's last one still sliding away) and put this request in its place.
export function pushOwnConfirmSheet(
  navigation: Pick<ReturnType<typeof useAppNavigation>, 'dispatch'>,
  params: object,
) {
  navigation.dispatch(StackActions.push(ERootRoutes.ConfirmSheet, params));
}

// iPhone floats the new confirm page in its own sheet and Android phones attach one to the bottom. Tablets keep the
// modal: their split view pushes into its detail pane, where a root sheet has no place. The page from before the
// redesign, which a developer can switch back to, keeps the modal everywhere.
export function useIsConfirmSheetEnabled() {
  const [devSettings] = useDevSettingsPersistAtom();
  return (
    Boolean(
      (platformEnv.isNativeIOS && !platformEnv.isNativeIOSPad) ||
      (platformEnv.isNativeAndroid && !isNativeTablet()),
    ) && getDevSettingsNewConfirmLayout(devSettings)
  );
}

type ISignatureConfirmModalParams = {
  screen: keyof IModalSignatureConfirmParamList;
  params?: IModalSignatureConfirmParamList[keyof IModalSignatureConfirmParamList];
};

// For a confirmation opened on its own, over the page it comes from: in the confirm sheet on a phone, as every
// confirmation is there; a modal elsewhere.
export function usePushSignatureConfirmModal() {
  const navigation = useAppNavigation();
  const isConfirmSheetEnabled = useIsConfirmSheetEnabled();
  return useCallback(
    (params: ISignatureConfirmModalParams) => {
      if (isConfirmSheetEnabled) {
        navigation.pushConfirmSheet(EModalRoutes.SignatureConfirmModal, params);
      } else {
        navigation.pushModal(EModalRoutes.SignatureConfirmModal, params);
      }
    },
    [isConfirmSheetEnabled, navigation],
  );
}

function useSignatureConfirm(params: IParams): IUseSignatureConfirmResult {
  const { accountId, networkId } = params;

  const navigation = useAppNavigation();
  const intl = useIntl();
  const isConfirmSheetEnabled = useIsConfirmSheetEnabled();

  const normalizeTxConfirm: INavigationToTxConfirm = useCallback(
    async function confirm(
      params: IBuildUnsignedTxParams,
      hasConfirmedPrerequisite = false,
    ) {
      const {
        sameModal,
        floatsOverForm: floatsOverOtherForm,
        popStack,
        transactionStep,
        prerequisites,
        onSuccess: onSuccessBase,
        onLateBroadcastAccepted: onLateBroadcastAcceptedBase,
        onFail,
        onConfirmationFail,
        onSafePreSendFail,
        onCancel,
        onBeforeSend,
        preserveBatchTxIds,
        onBeforePreActions,
        onPreActionsLifecycle,
        reviewQuoteValidUntil,
        isNavigationCurrent,
        broadcastDeadline,
        beforeBroadcastAction,
        transferPayload: transferPayloadBase,
        signOnly,
        useFeeInTx,
        feeInfoEditable,
        feeInfos,
        approvesInfo,
        swapInfo,
        stakingInfo,
        encodedTx,
        unsignedTxs: unsignedTxsFromParams,
        transfersInfo,
        ...rest
      } = params;
      let transferPayload = transferPayloadBase;
      if (isNavigationCurrent && !isNavigationCurrent()) {
        return;
      }
      const markEarnSent =
        stakingInfo && !signOnly
          ? captureEarnWindowReturnOnSend(stakingInfo.label, {
              accountId,
              networkId,
            })
          : undefined;
      const onSuccess: typeof onSuccessBase = markEarnSent
        ? (data) => {
            markEarnSent();
            onSuccessBase?.(data);
          }
        : onSuccessBase;
      const onLateBroadcastAccepted: typeof onLateBroadcastAcceptedBase =
        markEarnSent
          ? (fact) => {
              if (
                fact.accountId === accountId &&
                fact.networkId === networkId &&
                fact.txid
              ) {
                markEarnSent();
              }
              return onLateBroadcastAcceptedBase?.(fact);
            }
          : onLateBroadcastAcceptedBase;
      const floatsOverForm = Boolean(
        sameModal &&
        isConfirmSheetEnabled &&
        (params.isInternalTransfer || floatsOverOtherForm),
      );
      // The wallet's own send of a token opens its sheet at once, on what its form knew, while the request is built
      // (S1.3).
      const preview =
        floatsOverForm &&
        !params.isInternalSwap &&
        !approvesInfo?.length &&
        (unsignedTxsFromParams?.length ?? 1) === 1
          ? getWalletSendPreview({
              transferPayload: transferPayloadBase,
              transferInfo: transfersInfo?.[0],
            })
          : undefined;
      let settleOpening:
        | ((confirmParams: ITxConfirmParams | undefined) => boolean)
        | undefined;
      let waitOpeningClosed: (() => Promise<unknown>) | undefined;
      if (preview) {
        // The form stays on screen under the sheet, and so would its keyboard.
        await dismissKeyboardWithDelay();
        const { opening, settle, waitClosed } = createConfirmOpening({
          preview,
          onLeftBuilt: (built) => {
            void backgroundApiProxy.serviceSend
              .releaseUnsignedTxs({
                networkId,
                accountId,
                unsignedTxs: built.unsignedTxs,
              })
              .catch(noop);
            onCancel?.();
          },
        });
        settleOpening = settle;
        waitOpeningClosed = waitClosed;
        pushOwnConfirmSheet(navigation, {
          screen: EModalRoutes.SignatureConfirmModal,
          params: {
            screen: EModalSignatureConfirmRoutes.TxConfirm,
            params: { accountId, networkId, unsignedTxs: [], opening },
          },
        });
      }
      try {
        let unsignedTxs: IUnsignedTxPro[] = [];
        if (unsignedTxsFromParams?.length) {
          unsignedTxs = [...unsignedTxsFromParams];
        } else {
          // for batch approve&swap
          if (
            approvesInfo &&
            !isEmpty(approvesInfo) &&
            (encodedTx || !isEmpty(transfersInfo))
          ) {
            let prevNonce: number | undefined;
            for (const approveInfo of approvesInfo) {
              const unsignedTx =
                await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
                  {
                    networkId,
                    accountId,
                    approveInfo,
                    prevNonce,
                    ...rest,
                  },
                );
              prevNonce = unsignedTx.nonce;
              unsignedTxs.push(unsignedTx);
            }
            unsignedTxs.push(
              await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
                {
                  networkId,
                  accountId,
                  encodedTx,
                  transfersInfo,
                  transferPayload,
                  swapInfo,
                  stakingInfo,
                  prevNonce,
                  ...rest,
                },
              ),
            );
          } else {
            unsignedTxs.push(
              await backgroundApiProxy.serviceSend.prepareSendConfirmUnsignedTx(
                {
                  networkId,
                  accountId,
                  approveInfo: approvesInfo?.[0],
                  swapInfo,
                  stakingInfo,
                  encodedTx,
                  transfersInfo,
                  transferPayload,
                  ...rest,
                },
              ),
            );
          }
        }

        if (unsignedTxs.length === 0) {
          throw new OneKeyLocalError('Unsigned transaction is missing');
        }

        if (feeInfos?.length) {
          unsignedTxs.forEach((unsignedTx, index) => {
            const feeInfo = feeInfos[index];
            if (feeInfo) {
              unsignedTx.feeInfo = feeInfo;
            }
          });
        }

        const settings =
          await backgroundApiProxy.serviceNetwork.getVaultSettings({
            networkId,
          });
        const prepared = settings.prepareSendConfirmation
          ? await backgroundApiProxy.serviceSend.prepareSendConfirmation({
              accountId,
              networkId,
              unsignedTxs,
              confirmPrerequisites: Boolean(prerequisites),
            })
          : undefined;
        if (prepared) unsignedTxs = prepared.unsignedTxs;

        if (prepared?.prerequisite) {
          if (hasConfirmedPrerequisite) {
            throw new OneKeyLocalError({
              key: ETranslations.tx_confirm_waiting__desc,
            });
          }
          // Another request comes first: the sheet this one opened on closes, and each opens one of its own. Left
          // meanwhile, neither does.
          if (settleOpening && !settleOpening(undefined)) {
            onCancel?.();
            return;
          }
          // The request that comes first opens in the form's own modal, under the sheet. Opened while the sheet is still
          // sliding down (Android), it would take the focus back to the modal and the stack would drop the sheet
          // mid-way; so it opens once the sheet has gone.
          await waitOpeningClosed?.();
          const isCurrent =
            prerequisites?.isCurrent ?? isNavigationCurrent ?? (() => true);
          const { unsignedTx: prerequisite, pendingTxid } =
            prepared.prerequisite;
          if (!isCurrent()) return;

          let prerequisiteTxid = pendingTxid;
          if (prerequisite) {
            const result = await requestTxConfirmation(
              (callbacks) =>
                confirm({
                  sameModal,
                  popStack: sameModal ? false : undefined,
                  transactionStep: { step: 1, total: 2 },
                  unsignedTxs: [prerequisite],
                  isNavigationCurrent: isCurrent,
                  ...callbacks,
                  // The open confirmation still owns retry after a send failure.
                  onConfirmationFail: noop,
                }),
              isCurrent,
            );
            prerequisiteTxid = result?.[0]?.signedTx.txid;
            if (!prerequisiteTxid) {
              if (isCurrent()) onCancel?.();
              return;
            }
          }
          if (
            prerequisiteTxid &&
            !(await waitForSendPrerequisite({
              accountId,
              networkId,
              txid: prerequisiteTxid,
              isCurrent,
            }))
          )
            return;
          if (!isCurrent()) return;
          await confirm(
            {
              ...params,
              isNavigationCurrent: isCurrent,
              encodedTx: undefined,
              unsignedTxs: undefined,
              feeInfos: undefined,
              transfersInfo: prepared.prerequisite.transfersInfo,
              transactionStep: { step: 2, total: 2 },
            },
            true,
          );
          return;
        }

        const target =
          params.isInternalSwap && !transferPayloadBase?.isPrivateSend
            ? EModalSignatureConfirmRoutes.TxConfirmFromSwap
            : EModalSignatureConfirmRoutes.TxConfirm;

        try {
          const preActionsBeforeConfirmResult =
            await backgroundApiProxy.serviceSignatureConfirm.preActionsBeforeConfirm(
              {
                accountId,
                networkId,
                unsignedTxs,
              },
            );

          transferPayload = {
            ...transferPayload,
            ...preActionsBeforeConfirmResult,
          } as ITransferPayload;
        } catch (_error) {
          noop();
        }

        if (isNavigationCurrent && !isNavigationCurrent()) {
          settleOpening?.(undefined);
          return;
        }
        const gasAccountScenario = resolveGasAccountScenario(params);
        const confirmParams = {
          accountId,
          networkId,
          unsignedTxs,
          onSuccess,
          onLateBroadcastAccepted,
          onFail: onConfirmationFail ?? onFail,
          onSafePreSendFail,
          onCancel,
          onBeforeSend,
          preserveBatchTxIds,
          onBeforePreActions,
          onPreActionsLifecycle,
          reviewQuoteValidUntil,
          broadcastDeadline,
          beforeBroadcastAction,
          transferPayload,
          signOnly,
          useFeeInTx,
          feeInfoEditable,
          gasAccountScenario,
          ...(popStack !== undefined ? { popStack } : {}),
          ...(transactionStep ? { transactionStep } : {}),
        };

        // The wallet's own send floats over its form instead of taking its place (T1.3), several requests at once in
        // today's list.
        if (settleOpening) {
          settleOpening({ ...confirmParams, isOverSendForm: true });
        } else if (floatsOverForm) {
          // The form stays on screen under the sheet, and so would its keyboard.
          await dismissKeyboardWithDelay();
          pushOwnConfirmSheet(navigation, {
            screen: EModalRoutes.SignatureConfirmModal,
            params: {
              screen: target,
              params: { ...confirmParams, isOverSendForm: true },
            },
          });
        } else if (sameModal) {
          navigation.push(target, confirmParams);
        } else if (isConfirmSheetEnabled) {
          // On a phone every other confirmation floats too, over the page it is opened from (an Earn page, a swap), that
          // page's keyboard put away first.
          await dismissKeyboardWithDelay();
          navigation.pushConfirmSheet(EModalRoutes.SignatureConfirmModal, {
            screen: target,
            params: confirmParams,
          });
        } else {
          navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
            screen: target,
            params: confirmParams,
          });
        }
      } catch (e: any) {
        // The sheet the request opened on closes; the error shows on the form as before.
        settleOpening?.(undefined);
        if (onFail) {
          onFail(e);
        } else {
          throw e;
        }
      }
    },
    [accountId, isConfirmSheetEnabled, navigation, networkId],
  );

  const lightningSignatureConfirm: INavigationToTxConfirm = useCallback(
    async (params: IBuildUnsignedTxParams) => {
      const { onSuccess, onFail, onConfirmationFail, onCancel } = params;

      const { transfersInfo } = params;
      if (!transfersInfo?.length || transfersInfo?.length > 1) {
        throw new OneKeyLocalError(
          'Only one transfer is supported for lightning send',
        );
      }
      const [transferInfo] = transfersInfo;
      const { to: toVal } = transferInfo;

      try {
        const lnurlDetails =
          await backgroundApiProxy.serviceLightning.findAndValidateLnurl({
            toVal,
            networkId,
          });

        if (lnurlDetails) {
          switch (lnurlDetails.tag) {
            case 'login':
              navigation.push(EModalSignatureConfirmRoutes.LnurlAuth, {
                networkId,
                accountId,
                lnurlDetails,
                isSendFlow: true,
              });
              break;
            case 'payRequest':
              navigation.push(EModalSignatureConfirmRoutes.LnurlPayRequest, {
                networkId,
                accountId,
                transfersInfo,
                lnurlDetails,
                onSuccess,
                onFail: onConfirmationFail ?? onFail,
                onCancel,
                isSendFlow: true,
              });
              break;
            case 'withdrawRequest':
              navigation.push(EModalSignatureConfirmRoutes.LnurlWithdraw, {
                networkId,
                accountId,
                lnurlDetails,
                onSuccess,
                onFail: onConfirmationFail ?? onFail,
                onCancel,
                isSendFlow: true,
              });
              break;
            default:
              throw new OneKeyLocalError('Unsupported LNURL tag');
          }
          return;
        }
      } catch (e: any) {
        console.log('lightningSendConfirm error: ', e);
        if (onFail) {
          onFail(e);
        } else {
          throw e;
        }
      }

      // send invoice
      await normalizeTxConfirm(params);
    },
    [accountId, navigation, networkId, normalizeTxConfirm],
  );

  const navigationToTxConfirm: INavigationToTxConfirm = useCallback(
    async (params: IBuildUnsignedTxParams) => {
      if (networkUtils.isLightningNetworkByNetworkId(networkId)) {
        await lightningSignatureConfirm(params);
      } else {
        await normalizeTxConfirm(params);
      }
    },
    [networkId, normalizeTxConfirm, lightningSignatureConfirm],
  );

  const navigationToMessageConfirm: INavigationToMessageConfirm = useCallback(
    (params: INavigationToMessageConfirmParams) => {
      const {
        unsignedMessage,
        accountId,
        networkId,
        sameModal,
        walletInternalSign,
        swapInfo,
        sourceInfo,
        skipBackupCheck,
        onSuccess,
        onFail,
        onCancel,
      } = params;
      const target = EModalSignatureConfirmRoutes.MessageConfirm;
      if (sameModal) {
        navigation.push(target, {
          accountId,
          networkId,
          unsignedMessage,
          walletInternalSign,
          swapInfo,
          sourceInfo,
          skipBackupCheck,
          onSuccess,
          onFail,
          onCancel,
        });
      } else {
        const modalParams = {
          screen: target,
          params: {
            accountId,
            networkId,
            unsignedMessage,
            walletInternalSign,
            swapInfo,
            sourceInfo,
            skipBackupCheck,
            onSuccess,
            onFail,
            onCancel,
          },
        };
        if (isConfirmSheetEnabled) {
          // A message the wallet asks for floats as a site's does (T1.14), over the page it is asked from.
          void dismissKeyboardWithDelay().then(() =>
            navigation.pushConfirmSheet(
              EModalRoutes.SignatureConfirmModal,
              modalParams,
            ),
          );
        } else {
          navigation.pushModal(EModalRoutes.SignatureConfirmModal, modalParams);
        }
      }
    },
    [isConfirmSheetEnabled, navigation],
  );

  // Promise-based version of navigationToMessageConfirm
  const navigationToMessageConfirmAsync: INavigationToMessageConfirmAsync =
    useCallback(
      async (
        params: INavigationToMessageConfirmAsyncParams,
      ): Promise<string> => {
        return new Promise((resolve, reject) => {
          navigationToMessageConfirm({
            ...params,
            onSuccess: (result) => resolve(result),
            onFail: (error) => reject(error),
            onCancel: () =>
              reject(
                new OneKeyLocalError(
                  intl.formatMessage({
                    id: ETranslations.feedback_user_rejected,
                  }),
                ),
              ),
          });
        });
      },
      [navigationToMessageConfirm, intl],
    );

  return {
    navigationToMessageConfirm,
    navigationToMessageConfirmAsync,
    navigationToTxConfirm,
    normalizeTxConfirm,
  };
}

export { useSignatureConfirm };
