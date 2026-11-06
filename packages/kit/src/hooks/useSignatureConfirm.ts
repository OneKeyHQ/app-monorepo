/* eslint-disable @typescript-eslint/no-shadow */
import { useCallback } from 'react';

import { isEmpty, noop } from 'lodash';
import { useIntl } from 'react-intl';

import type {
  IEncodedTx,
  IUnsignedMessage,
  IUnsignedTxPro,
} from '@onekeyhq/core/src/types';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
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
  ISignatureConfirmOpening,
} from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type {
  IFeeInfoUnit,
  IGasAccountScenario,
} from '@onekeyhq/shared/types/fee';
import type { IPrimeInfiniBeforeBroadcastAction } from '@onekeyhq/shared/types/prime/primeTypes';
import type { IStakingInfo } from '@onekeyhq/shared/types/staking';
import type { ISwapTxInfo } from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';
import { getWalletSendPreview } from '../views/SignatureConfirm/pageModel/signatureConfirmPageModel';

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
  onFail?: (error: Error) => void;
  onCancel?: () => void;
  onBeforeSend?: () => void | Promise<void>;
  isNavigationCurrent?: () => boolean;
  broadcastDeadline?: number;
  beforeBroadcastAction?: IPrimeInfiniBeforeBroadcastAction;
  sameModal?: boolean;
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
  };
  const settle = (built: ITxConfirmParams | undefined) => {
    if (hasLeft) {
      if (built) {
        onLeftBuilt(built);
      }
      resolveRequest(undefined);
      return;
    }
    builtParams = built;
    resolveRequest(built);
  };
  return { opening, settle };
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

// iPhone floats the new confirm page in its own sheet and Android attaches one to the bottom, behind the dev setting for
// now.
export function useIsConfirmSheetEnabled() {
  const [devSettings] = useDevSettingsPersistAtom();
  return (
    Boolean(
      (platformEnv.isNativeIOS && !platformEnv.isNativeIOSPad) ||
      platformEnv.isNativeAndroid,
    ) && Boolean(devSettings.enabled && devSettings.settings?.newConfirmLayout)
  );
}

function useSignatureConfirm(params: IParams): IUseSignatureConfirmResult {
  const { accountId, networkId } = params;

  const navigation = useAppNavigation();
  const intl = useIntl();
  const isConfirmSheetEnabled = useIsConfirmSheetEnabled();

  const normalizeTxConfirm: INavigationToTxConfirm = useCallback(
    async (params: IBuildUnsignedTxParams) => {
      const {
        sameModal,
        onSuccess,
        onFail,
        onCancel,
        onBeforeSend,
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
      const floatsOverForm = Boolean(
        sameModal && isConfirmSheetEnabled && params.isInternalTransfer,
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
        | ((confirmParams: ITxConfirmParams | undefined) => void)
        | undefined;
      if (preview) {
        // The form stays on screen under the sheet, and so would its keyboard.
        await dismissKeyboardWithDelay();
        const { opening, settle } = createConfirmOpening({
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
        navigation.push(ERootRoutes.ConfirmSheet, {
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
          onFail,
          onCancel,
          onBeforeSend,
          broadcastDeadline,
          beforeBroadcastAction,
          transferPayload,
          signOnly,
          useFeeInTx,
          feeInfoEditable,
          gasAccountScenario,
        };

        // The new confirm page reads one request: the wallet's own send of one floats over its form instead of taking
        // its place (T1.3).
        if (settleOpening) {
          settleOpening({ ...confirmParams, isOverSendForm: true });
        } else if (floatsOverForm && unsignedTxs.length === 1) {
          // The form stays on screen under the sheet, and so would its keyboard.
          await dismissKeyboardWithDelay();
          navigation.push(ERootRoutes.ConfirmSheet, {
            screen: EModalRoutes.SignatureConfirmModal,
            params: {
              screen: target,
              params: { ...confirmParams, isOverSendForm: true },
            },
          });
        } else if (sameModal) {
          navigation.push(target, confirmParams);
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
      const { onSuccess, onFail, onCancel } = params;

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
                onFail,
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
                onFail,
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
        navigation.pushModal(EModalRoutes.SignatureConfirmModal, {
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
        });
      }
    },
    [navigation],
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
