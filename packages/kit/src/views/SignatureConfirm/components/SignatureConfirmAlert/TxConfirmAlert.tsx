import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IAlertType } from '@onekeyhq/components';
import { Alert, YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { showWalletBackupDialog } from '@onekeyhq/kit/src/components/WalletBackup/WalletBackupDialog';
import { useAccountData } from '@onekeyhq/kit/src/hooks/useAccountData';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useCustomRpcStatusAtom,
  useNativeTokenInfoAtom,
  usePayWithTokenInfoAtom,
  usePreCheckTxStatusAtom,
  useSendFeeStatusAtom,
  useSendSelectedFeeInfoAtom,
  useSendTxStatusAtom,
  useSignatureConfirmActions,
  useTronResourceRentalInfoAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { showCustomRpcFallbackDialog } from '@onekeyhq/kit/src/views/Send/components/CustomRpcFallbackDialog';
import { useGasAccountAnalyticsContext } from '@onekeyhq/kit/src/views/SignatureConfirm/hooks/useGasAccountAnalyticsContext';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import type { ITransferPayload } from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { ESendFeeStatus } from '@onekeyhq/shared/types/fee';
import type { IGasAccountScenario } from '@onekeyhq/shared/types/fee';
import type { IToken } from '@onekeyhq/shared/types/token';

import { SIGNATURE_CONFIRM_PENDING_COPY } from '../SignatureConfirmPage/pendingCopy';
import { SignatureConfirmRowNote } from '../SignatureConfirmPage/SignatureConfirmRow';

interface IProps {
  accountId: string;
  networkId: string;
  transferPayload?: ITransferPayload;
  gasAccountScenario?: IGasAccountScenario;
  // The new confirm page says a fee it can't estimate, and a balance short of it, under its network fee row.
  isNewLayout?: boolean;
}

// Topping up the token that pays the network fee: the receive page for it, and a fresh balance when it closes. A fee paid
// in a token other than the one sent has no top-up here.
export function useFeeTokenTopUp({
  accountId,
  networkId,
  transferPayload,
}: {
  accountId: string;
  networkId: string;
  transferPayload?: ITransferPayload;
}) {
  const navigation = useAppNavigation();
  const [sendTxStatus] = useSendTxStatusAtom();
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  const [payWithTokenInfo] = usePayWithTokenInfoAtom();
  const isTokenFee =
    payWithTokenInfo.enabled && sendTxStatus.isInsufficientTokenBalance;
  let token: IToken | undefined = nativeTokenInfo.info;
  if (isTokenFee) {
    token =
      transferPayload?.tokenInfo?.address === payWithTokenInfo.address
        ? transferPayload.tokenInfo
        : undefined;
  }
  return useMemo(
    () =>
      token
        ? () =>
            navigation.pushModal(EModalRoutes.ReceiveModal, {
              screen: EModalReceiveRoutes.ReceiveSelector,
              params: {
                networkId,
                accountId,
                walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
                token,
                onClose: () => {
                  appEventBus.emit(
                    EAppEventBusNames.RefreshNativeTokenInfo,
                    undefined,
                  );
                },
              },
            })
        : undefined,
    [accountId, navigation, networkId, token],
  );
}

// A site's request from a wallet whose recovery phrase isn't backed up waits for the backup (S5.2). The page knows it
// when it opens, so the button says it before the tap (today a dialog after it); a backup made meanwhile clears it.
export function useSiteRequestBackupBlock({
  accountId,
  isSiteRequest,
}: {
  accountId: string;
  isSiteRequest: boolean;
}) {
  const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
  const isHdWallet = accountUtils.isHdWallet({ walletId });
  const { result: wallet, run } = usePromiseResult(async () => {
    if (!isSiteRequest || !isHdWallet) {
      return undefined;
    }
    return backgroundApiProxy.serviceAccount.getWallet({ walletId });
  }, [isHdWallet, isSiteRequest, walletId]);
  useEffect(() => {
    const refresh = () => {
      void run();
    };
    appEventBus.on(EAppEventBusNames.WalletUpdate, refresh);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, refresh);
    };
  }, [run]);
  return { isNotBackedUp: Boolean(wallet && !wallet.backuped), wallet };
}

// Under the From row: what the backup is for, and a tap that starts it.
export function WalletBackupNote({
  wallet,
}: {
  wallet: IDBWallet | undefined;
}) {
  const intl = useIntl();
  return (
    <YStack pb="$3">
      <SignatureConfirmRowNote
        icon="ErrorOutline"
        title={SIGNATURE_CONFIRM_PENDING_COPY.backupNoteTitle}
        description={SIGNATURE_CONFIRM_PENDING_COPY.backupNoteDesc}
        onPress={() => showWalletBackupDialog({ wallet, intl })}
      />
    </YStack>
  );
}

// The new page's custom RPC that isn't responding (S5.1): a note under the network row, whose tap sends this one through
// OneKey RPC (today a dialog asks once or always; always stays in Settings). Until then the button says why it waits.
export function TxCustomRpcNote() {
  const intl = useIntl();
  const [customRpcStatus] = useCustomRpcStatusAtom();
  const { updateCustomRpcStatus } = useSignatureConfirmActions().current;
  if (
    !customRpcStatus?.isCustomRpcUnavailable ||
    customRpcStatus.useDefaultRpcOnce
  ) {
    return null;
  }
  return (
    <YStack pb="$3">
      <SignatureConfirmRowNote
        icon="ErrorOutline"
        title={intl.formatMessage({
          id: ETranslations.transfer_send_onekey_rpc_title,
        })}
        description={intl.formatMessage({
          id: ETranslations.transfer_custom_rpc_fail_desc,
        })}
        onPress={() =>
          updateCustomRpcStatus({
            ...customRpcStatus,
            isCustomRpcUnavailable: false,
            useDefaultRpcOnce: true,
          })
        }
      />
    </YStack>
  );
}

function TxConfirmAlert(props: IProps) {
  const {
    networkId,
    accountId,
    transferPayload,
    gasAccountScenario,
    isNewLayout,
  } = props;

  const intl = useIntl();
  const navigation = useAppNavigation();
  const [sendFeeStatus] = useSendFeeStatusAtom();
  const [sendTxStatus] = useSendTxStatusAtom();
  const [nativeTokenInfo] = useNativeTokenInfoAtom();
  const [sendSelectedFeeInfo] = useSendSelectedFeeInfoAtom();
  const [preCheckTxStatus] = usePreCheckTxStatusAtom();
  const { network } = useAccountData({
    networkId,
  });
  const [payWithTokenInfo] = usePayWithTokenInfoAtom();
  const [tronResourceRentalInfo] = useTronResourceRentalInfoAtom();
  const [customRpcStatus] = useCustomRpcStatusAtom();
  const { updateCustomRpcStatus, clearCustomRpcStatus } =
    useSignatureConfirmActions().current;
  const gasAccountAnalyticsContext = useGasAccountAnalyticsContext({
    networkId,
    gasAccountScenario,
  });

  // Single source of truth for the token-fee alert gate so logging and
  // rendering can't drift (pay-with-token disabled → native alert).
  const isTokenFeeAlert =
    payWithTokenInfo.enabled && sendTxStatus.isInsufficientTokenBalance;

  const insufficientFeeLoggedRef = useRef(false);
  useEffect(() => {
    const isInsufficient =
      sendTxStatus.isInsufficientNativeBalance ||
      sendTxStatus.isInsufficientTokenBalance;
    if (isInsufficient && !insufficientFeeLoggedRef.current) {
      insufficientFeeLoggedRef.current = true;
      defaultLogger.transaction.send.insufficientFeeOnConfirm({
        ...gasAccountAnalyticsContext,
        network: networkId,
        tokenSymbol: isTokenFeeAlert
          ? (payWithTokenInfo.symbol ?? network?.symbol)
          : network?.symbol,
        fillUpAmount: isTokenFeeAlert
          ? sendTxStatus.fillUpTokenBalance
          : sendTxStatus.fillUpNativeBalance,
        feeType: isTokenFeeAlert ? 'token' : 'native',
      });
    }
  }, [
    isTokenFeeAlert,
    sendTxStatus.isInsufficientNativeBalance,
    sendTxStatus.isInsufficientTokenBalance,
    sendTxStatus.fillUpNativeBalance,
    sendTxStatus.fillUpTokenBalance,
    gasAccountAnalyticsContext,
    networkId,
    network?.symbol,
    payWithTokenInfo.symbol,
  ]);

  // Keep the last error message across retry cycles. The estimate flow resets
  // `errMessage` to '' the moment it flips to Loading, which would otherwise
  // unmount this Alert between attempts and produce a flicker when the retry
  // fails again. We surface the sticky message throughout Loading and only
  // drop it once the estimate settles to Success (or the page resets to Idle).
  const [stickyFeeErrMessage, setStickyFeeErrMessage] = useState<string>('');
  useEffect(() => {
    if (
      sendFeeStatus.status === ESendFeeStatus.Error &&
      sendFeeStatus.errMessage
    ) {
      setStickyFeeErrMessage(sendFeeStatus.errMessage);
    } else if (
      sendFeeStatus.status === ESendFeeStatus.Success ||
      sendFeeStatus.status === ESendFeeStatus.Idle
    ) {
      setStickyFeeErrMessage('');
    }
  }, [sendFeeStatus.status, sendFeeStatus.errMessage]);

  const renderTxFeeAlert = useCallback(() => {
    if (!stickyFeeErrMessage) {
      return null;
    }
    return (
      <Alert
        icon="ErrorOutline"
        type="critical"
        title={stickyFeeErrMessage}
        action={{
          primary: intl.formatMessage({
            id: ETranslations.global_retry,
          }),
          isPrimaryLoading: sendFeeStatus.status === ESendFeeStatus.Loading,
          onPrimaryPress() {
            appEventBus.emit(EAppEventBusNames.EstimateTxFeeRetry, undefined);
          },
        }}
      />
    );
  }, [intl, stickyFeeErrMessage, sendFeeStatus.status]);

  const renderInsufficientNativeBalanceAlert = useCallback(() => {
    if (
      !sendTxStatus.isInsufficientNativeBalance &&
      !sendTxStatus.isInsufficientTokenBalance
    ) {
      return null;
    }

    if (isTokenFeeAlert) {
      const payToken: IToken | undefined =
        transferPayload?.tokenInfo?.address === payWithTokenInfo.address
          ? transferPayload.tokenInfo
          : undefined;

      return (
        <Alert
          icon="ErrorOutline"
          type="critical"
          title={intl.formatMessage(
            {
              id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
            },
            {
              symbol: payWithTokenInfo.symbol ?? '',
              amount: sendTxStatus.fillUpTokenBalance ?? '0',
            },
          )}
          action={
            payToken
              ? {
                  primary: intl.formatMessage({
                    id: ETranslations.global_top_up,
                  }),
                  onPrimaryPress() {
                    navigation.pushModal(EModalRoutes.ReceiveModal, {
                      screen: EModalReceiveRoutes.ReceiveSelector,
                      params: {
                        networkId,
                        accountId,
                        walletId: accountUtils.getWalletIdFromAccountId({
                          accountId,
                        }),
                        token: payToken,
                        onClose: () => {
                          appEventBus.emit(
                            EAppEventBusNames.RefreshNativeTokenInfo,
                            undefined,
                          );
                        },
                      },
                    });
                  },
                }
              : undefined
          }
        />
      );
    }

    return (
      <Alert
        icon="ErrorOutline"
        type="critical"
        title={`${intl.formatMessage(
          {
            id: ETranslations.msg__str_is_required_for_network_fees_top_up_str_to_make_tx,
          },
          {
            symbol: network?.symbol ?? '',
            amount: sendTxStatus.fillUpNativeBalance ?? '0',
          },
        )}${
          sendTxStatus.isBaseOnEstimateMaxFee
            ? `(${intl.formatMessage(
                {
                  id: ETranslations.insufficient_fee_append_desc,
                },
                {
                  amount: sendTxStatus.maxFeeNative ?? '0',
                  symbol: network?.symbol ?? '',
                },
              )})`
            : ''
        }`}
        action={{
          primary: intl.formatMessage({
            id: ETranslations.global_top_up,
          }),
          onPrimaryPress() {
            navigation.pushModal(EModalRoutes.ReceiveModal, {
              screen: EModalReceiveRoutes.ReceiveSelector,
              params: {
                networkId,
                accountId,
                walletId: accountUtils.getWalletIdFromAccountId({ accountId }),
                token: nativeTokenInfo.info,
                onClose: () => {
                  appEventBus.emit(
                    EAppEventBusNames.RefreshNativeTokenInfo,
                    undefined,
                  );
                },
              },
            });
          },
        }}
      />
    );
  }, [
    isTokenFeeAlert,
    sendTxStatus.isInsufficientNativeBalance,
    sendTxStatus.isInsufficientTokenBalance,
    sendTxStatus.fillUpNativeBalance,
    sendTxStatus.isBaseOnEstimateMaxFee,
    sendTxStatus.maxFeeNative,
    sendTxStatus.fillUpTokenBalance,
    payWithTokenInfo.symbol,
    payWithTokenInfo.address,
    transferPayload?.tokenInfo,
    intl,
    network?.symbol,
    navigation,
    networkId,
    accountId,
    nativeTokenInfo.info,
  ]);

  const renderPreCheckTxAlert = useCallback(() => {
    if (preCheckTxStatus.errorMessage) {
      return (
        <Alert
          icon="ErrorOutline"
          type="critical"
          title={preCheckTxStatus.errorMessage}
        />
      );
    }
    return null;
  }, [preCheckTxStatus]);

  const handleSwitchToOneKeyRpc = useCallback(() => {
    if (!customRpcStatus) return;

    showCustomRpcFallbackDialog({
      title: intl.formatMessage({
        id: ETranslations.transfer_send_onekey_rpc_title,
      }),
      confirmText: intl.formatMessage({
        id: ETranslations.transfer_send_onekey_rpc_button,
      }),
      cancelText: intl.formatMessage({
        id: ETranslations.global_cancel,
      }),
      networkId: customRpcStatus.networkId,
      onSwitchOnce: () => {
        updateCustomRpcStatus({
          ...customRpcStatus,
          isCustomRpcUnavailable: false,
          useDefaultRpcOnce: true,
        });
      },
      onSwitchPermanently: () => {
        clearCustomRpcStatus();
      },
      onCancel: () => {},
    });
  }, [intl, customRpcStatus, updateCustomRpcStatus, clearCustomRpcStatus]);

  const renderCustomRpcUnavailableAlert = useCallback(() => {
    if (
      !customRpcStatus?.isCustomRpcUnavailable ||
      customRpcStatus?.useDefaultRpcOnce
    ) {
      return null;
    }
    return (
      <Alert
        icon="InfoCircleOutline"
        type="critical"
        title={intl.formatMessage({
          id: ETranslations.transfer_custom_rpc_fail_title,
        })}
        description={intl.formatMessage({
          id: ETranslations.transfer_custom_rpc_fail_desc,
        })}
        action={{
          primary: intl.formatMessage({
            id: ETranslations.transfer_custom_rpc_fail_button,
          }),
          onPrimaryPress: handleSwitchToOneKeyRpc,
        }}
      />
    );
  }, [intl, customRpcStatus, handleSwitchToOneKeyRpc]);

  const renderChainSpecialAlert = useCallback(() => {
    // Solana mainnet runs 200 ms slots since 2026-10-09, so a blockhash stays
    // valid for only ~30 s; a hardware or QR signing round trip that takes
    // longer is rejected at broadcast ("Blockhash not found").
    if (
      networkUtils.isSolanaNetworkByNetworkId(networkId) &&
      accountUtils.isHwOrQrAccount({ accountId })
    ) {
      return (
        <Alert
          type="warning"
          title={intl.formatMessage({
            id: ETranslations.wallet_sol_hw_sign_time_limit__desc,
          })}
        />
      );
    }

    if (
      networkId === getNetworkIdsMap().kaspa &&
      accountUtils.isHwAccount({ accountId }) &&
      transferPayload?.tokenInfo &&
      !transferPayload.tokenInfo.isNative
    ) {
      return (
        <Alert
          type="warning"
          title={intl.formatMessage({
            id: ETranslations.sending_krc20_warning_text,
          })}
        />
      );
    }

    if (networkUtils.isTronNetworkByNetworkId(networkId)) {
      const alerts: {
        title: string;
        type: IAlertType;
      }[] = [];
      if (
        tronResourceRentalInfo.isResourceRentalNeeded &&
        tronResourceRentalInfo.isResourceRentalEnabled &&
        (accountUtils.isHwAccount({ accountId }) ||
          accountUtils.isQrAccount({ accountId }))
      ) {
        alerts.push({
          title: intl.formatMessage({
            id: ETranslations.wallet_energy_confirmations_required,
          }),
          type: 'warning',
        });
      }

      if (transferPayload?.isTronResourceAutoClaimed) {
        alerts.push({
          title: intl.formatMessage({
            id: new BigNumber(sendSelectedFeeInfo?.totalNative ?? '0').isZero()
              ? ETranslations.wallet_banner_send_free
              : ETranslations.wallet_banner_discounted_send,
          }),
          type: 'info',
        });
      }

      return (
        <>
          {alerts.map((alert, index) => (
            <Alert key={index} type={alert.type} title={alert.title} />
          ))}
        </>
      );
    }

    return null;
  }, [
    accountId,
    intl,
    networkId,
    sendSelectedFeeInfo?.totalNative,
    transferPayload?.isTronResourceAutoClaimed,
    transferPayload?.tokenInfo,
    tronResourceRentalInfo.isResourceRentalEnabled,
    tronResourceRentalInfo.isResourceRentalNeeded,
  ]);

  return (
    <>
      {isNewLayout ? null : renderCustomRpcUnavailableAlert()}
      {isNewLayout ? null : renderTxFeeAlert()}
      {isNewLayout ? null : renderInsufficientNativeBalanceAlert()}
      {renderPreCheckTxAlert()}
      {renderChainSpecialAlert()}
    </>
  );
}

export default memo(TxConfirmAlert);
