import { useCallback, useEffect, useMemo, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { cloneDeep } from 'lodash';
import { useIntl } from 'react-intl';

import type { IToastAction } from '@onekeyhq/components';
import { Toast, rootNavigationRef, switchTabAsync } from '@onekeyhq/components';
import { isForceUpdateUiActive } from '@onekeyhq/kit/src/views/AppUpdate/hooks/forceUpdateSurfaces';
import { useInAppNotificationAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/InAppNotification';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalSwapRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { noopObject } from '@onekeyhq/shared/src/utils/miscUtils';
import notificationsUtils from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type {
  ENotificationPushTopicTypes,
  INotificationPushMessageInfo,
} from '@onekeyhq/shared/types/notification';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import {
  ESwapApproveTransactionStatus,
  ESwapSource,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector/AccountSelectorProvider';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useDebouncedCallback } from '../../../hooks/useDebounce';
import { runAfterTokensDone } from '../../../hooks/useRunAfterTokensDone';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector/atoms';
import { whenAppUnlocked } from '../../../utils/passwordUtils';
import { BorrowNavigation } from '../../../views/Borrow/borrowUtils';
import { useEarnPhonePhase } from '../../../views/Earn/earnPhoneRollout';
import { EarnNavigation } from '../../../views/Earn/earnUtils';
import {
  openExtensionEarnInExpandTab,
  shouldHandEarnPagesToExpandTab,
} from '../../../views/Earn/openExtensionEarnHomeInExpandTab';
import { isSwapApprovalFlowActive } from '../../../views/Swap/hooks/swapNavigationUtils';
import { handleSwapNavigation } from '../../../views/Swap/hooks/useSwapNavigation';

import { getNotificationBadgeIcon } from './notificationBadgeIcon';

const InAppNotification = () => {
  const [
    {
      swapHistoryPendingList,
      swapApprovingTransaction,
      speedSwapApprovingTransaction,
    },
    setInAppNotificationAtom,
  ] = useInAppNotificationAtom();
  const swapApprovingTransactionRef = useRef(swapApprovingTransaction);
  if (
    swapApprovingTransactionRef.current !== swapApprovingTransaction ||
    swapApprovingTransactionRef.current?.status !==
      swapApprovingTransaction?.status ||
    swapApprovingTransactionRef.current?.txId !== swapApprovingTransaction?.txId
  ) {
    swapApprovingTransactionRef.current = swapApprovingTransaction
      ? {
          ...swapApprovingTransaction,
        }
      : undefined;
  }

  const speedSwapApprovingTransactionRef = useRef(
    speedSwapApprovingTransaction,
  );
  if (
    speedSwapApprovingTransactionRef.current !==
      speedSwapApprovingTransaction ||
    speedSwapApprovingTransactionRef.current?.status !==
      speedSwapApprovingTransaction?.status ||
    speedSwapApprovingTransactionRef.current?.txId !==
      speedSwapApprovingTransaction?.txId
  ) {
    speedSwapApprovingTransactionRef.current = speedSwapApprovingTransaction
      ? {
          ...speedSwapApprovingTransaction,
        }
      : undefined;
  }

  const intl = useIntl();
  const navigation = useAppNavigation();
  // Read as the Borrow button is pressed, the listener kept as it is
  const isLoansPhase = useEarnPhonePhase('loans');
  const isLoansPhaseRef = useRef(isLoansPhase);
  isLoansPhaseRef.current = isLoansPhase;
  useEffect(() => {
    void backgroundApiProxy.serviceSwap.swapHistoryStatusFetchLoop();
  }, [swapHistoryPendingList]);

  const { activeAccount } = useActiveAccount({ num: 0 });

  const swapLimitOrdersFetchLoopReload = useDebouncedCallback(
    () => {
      if (!activeAccount?.ready) {
        return;
      }
      void backgroundApiProxy.serviceSwap.swapLimitOrdersFetchLoop(
        activeAccount?.indexedAccount?.id,
        !activeAccount?.indexedAccount?.id
          ? (activeAccount?.account?.id ?? activeAccount?.dbAccount?.id)
          : undefined,
      );
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  useEffect(() => {
    noopObject([
      activeAccount?.indexedAccount?.id,
      activeAccount?.account?.id,
      activeAccount?.dbAccount?.id,
      activeAccount?.ready,
      activeAccount,
      swapLimitOrdersFetchLoopReload,
    ]);

    return runAfterTokensDone({
      onRun: () => swapLimitOrdersFetchLoopReload(),
    });
  }, [
    activeAccount?.indexedAccount?.id,
    activeAccount?.account?.id,
    activeAccount?.dbAccount?.id,
    activeAccount?.ready,
    activeAccount,
    swapLimitOrdersFetchLoopReload,
  ]);

  const toastRef = useRef<{ close: () => void } | undefined>(undefined);

  const approvingSuccessActionConfirm = useCallback(async () => {
    toastRef.current?.close();
    handleSwapNavigation(
      ({
        isInSwapTab,
        isHasSwapModal,
        isSwapModalOnTheTop,
        isStockFundingModal,
        hasModal,
      }) => {
        if (isInSwapTab && !isStockFundingModal) {
          if (hasModal) {
            // 2.swap tab have modal   关闭当前的所有 modal  通知 swap 进行询价
            rootNavigationRef.current?.goBack();
            setTimeout(async () => {
              await approvingSuccessActionConfirm();
            }, 50);
          } else if (swapApprovingTransactionRef.current) {
            // 1.swap tab no modal
            // 不用做任何动作，直接给 swap 发 event 进行询价
            appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
              approvedSwapInfo: swapApprovingTransactionRef.current,
              enableFilled: true,
            });
          }
        } else if (isHasSwapModal) {
          if (isSwapModalOnTheTop) {
            // 4.no swap tab have swap modal no other modal    最外层是 swap modal 不需要做任何动作通知 swap modal 进行询价
            if (swapApprovingTransactionRef.current) {
              appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
                approvedSwapInfo: swapApprovingTransactionRef.current,
                enableFilled: true,
              });
            }
          } else {
            // 5.no swap tab have swap modal have other modal   退回到 swap modal  再通知 swap modal 进行询价
            rootNavigationRef.current?.goBack();
            setTimeout(async () => {
              await approvingSuccessActionConfirm();
            }, 50);
          }
        } else if (swapApprovingTransactionRef.current) {
          // 3.no swap tab no swap modal 打开 swap modal 通知 swap 进行询价
          const approvedSwapInfoCopyData = cloneDeep(
            swapApprovingTransactionRef.current,
          );
          navigation.pushModal(EModalRoutes.SwapModal, {
            screen: EModalSwapRoutes.SwapMainLand,
            params: {
              swapTabSwitchType: swapApprovingTransactionRef.current.swapType,
              swapSource: ESwapSource.APPROVING_SUCCESS,
              importFromToken: swapApprovingTransactionRef.current.fromToken,
              importToToken: swapApprovingTransactionRef.current.toToken,
            },
          });
          setTimeout(() => {
            if (approvedSwapInfoCopyData) {
              appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
                approvedSwapInfo: approvedSwapInfoCopyData,
                enableFilled: true,
              });
            }
          }, 200);
        }
      },
    );
  }, [navigation]);

  const approvingSuccessAction = useMemo<IToastAction>(() => {
    return {
      testID: 'provider-approving-success-action-btn',
      variant: 'primary',
      label: intl.formatMessage({ id: ETranslations.swap_toast_go_to_swap }),
      onPress: approvingSuccessActionConfirm,
    };
  }, [approvingSuccessActionConfirm, intl]);

  useEffect(() => {
    if (
      swapApprovingTransaction?.txId &&
      swapApprovingTransaction?.status === ESwapApproveTransactionStatus.PENDING
    ) {
      void backgroundApiProxy.serviceSwap.approvingStateAction();
    } else {
      void backgroundApiProxy.serviceSwap.cleanApprovingInterval();
    }
  }, [swapApprovingTransaction?.txId, swapApprovingTransaction?.status]);

  useEffect(() => {
    if (
      swapApprovingTransaction?.status === ESwapApproveTransactionStatus.FAILED
    ) {
      setInAppNotificationAtom((prev) => ({
        ...prev,
        swapApprovingLoading: false,
        swapApprovingTransaction: undefined,
      }));
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_approve_failed,
        }),
      });
    } else if (
      swapApprovingTransaction?.status === ESwapApproveTransactionStatus.CANCEL
    ) {
      setInAppNotificationAtom((prev) => ({
        ...prev,
        swapApprovingLoading: false,
        swapApprovingTransaction: undefined,
      }));
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_approve_canceled,
        }),
      });
    } else if (
      swapApprovingTransaction?.status === ESwapApproveTransactionStatus.SUCCESS
    ) {
      if (
        !(
          swapApprovingTransactionRef.current?.resetApproveValue &&
          Number(swapApprovingTransactionRef.current?.resetApproveValue) > 0
        )
      ) {
        let title = intl.formatMessage({
          id: ETranslations.swap_page_toast_approve_successful,
        });
        let message = intl.formatMessage(
          {
            id: ETranslations.swap_toast_go_to_swap_desc,
          },
          {
            num: tokenRebaseUtils.applyBalanceMultiplier({
              amount: swapApprovingTransactionRef.current?.amount,
              balanceMultiplier:
                swapApprovingTransactionRef.current?.fromToken
                  .balanceMultiplier,
            }),
            token: swapApprovingTransactionRef.current?.fromToken.symbol,
            provider: swapApprovingTransactionRef.current?.providerName,
          },
        );
        if (swapApprovingTransactionRef.current?.resetApproveIsMax) {
          message = intl.formatMessage(
            {
              id: ETranslations.swap_toast_go_to_swap_desc_unlimited_approve,
            },
            {
              token: swapApprovingTransactionRef.current?.fromToken.symbol,
              provider: swapApprovingTransactionRef.current?.providerName,
            },
          );
        }
        if (
          new BigNumber(
            swapApprovingTransactionRef.current?.amount ?? 0,
          ).isZero()
        ) {
          message = intl.formatMessage(
            {
              id: ETranslations.global_revoke_approve,
            },
            {
              symbol: swapApprovingTransactionRef.current?.fromToken.symbol,
            },
          );
          title = intl.formatMessage({
            id: ETranslations.swap_revoke_successful,
          });
        }
        handleSwapNavigation(
          ({
            isInSwapTab,
            isInMarketDetail,
            isInHomeTab,
            isHasSwapModal,
            isSwapModalOnTheTop,
            isStockFundingModal,
            hasModal,
          }) => {
            if (
              isSwapApprovalFlowActive({
                isInSwapTab,
                isInMarketDetail,
                isInHomeTab,
                isHasSwapModal,
                isSwapModalOnTheTop,
                isStockFundingModal,
                hasModal,
                marketSwapApprovalFlowId:
                  swapApprovingTransactionRef.current?.marketSwapApprovalFlowId,
              })
            ) {
              if (swapApprovingTransactionRef.current) {
                appEventBus.emit(EAppEventBusNames.SwapApprovingSuccess, {
                  approvedSwapInfo: swapApprovingTransactionRef.current,
                  enableFilled: false,
                });
              }
              Toast.success({
                title,
                message,
              });
            } else {
              const approvalRequestId =
                swapApprovingTransactionRef.current?.approvalRequestId;
              const txId = swapApprovingTransactionRef.current?.txId;
              const networkId =
                swapApprovingTransactionRef.current?.fromToken.networkId;
              toastRef.current = Toast.success({
                title,
                message,
                duration: 10_000,
                actions: approvingSuccessAction,
                actionsAlign: 'left',
                onClose: () => {
                  setInAppNotificationAtom((prev) => {
                    const approval = prev.swapApprovingTransaction;
                    if (
                      !approval ||
                      approval.approvalRequestId !== approvalRequestId ||
                      approval.txId !== txId ||
                      approval.fromToken.networkId !== networkId
                    ) {
                      return prev;
                    }
                    return {
                      ...prev,
                      swapApprovingLoading: false,
                      swapApprovingTransaction: undefined,
                    };
                  });
                },
              });
            }
          },
        );
      }
    }
  }, [
    intl,
    setInAppNotificationAtom,
    swapApprovingTransaction?.status,
    approvingSuccessAction,
  ]);

  // speed swap approving state
  useEffect(() => {
    if (
      speedSwapApprovingTransaction?.txId &&
      speedSwapApprovingTransaction?.status ===
        ESwapApproveTransactionStatus.PENDING
    ) {
      void backgroundApiProxy.serviceSwap.speedSwapApprovingStateAction();
    } else {
      void backgroundApiProxy.serviceSwap.cleanSpeedSwapApprovingInterval();
    }
  }, [
    speedSwapApprovingTransaction?.txId,
    speedSwapApprovingTransaction?.status,
  ]);

  useEffect(() => {
    if (
      speedSwapApprovingTransaction?.status ===
      ESwapApproveTransactionStatus.FAILED
    ) {
      setInAppNotificationAtom((prev) => ({
        ...prev,
        speedSwapApprovingLoading: false,
        speedSwapApprovingTransaction: undefined,
      }));
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_approve_failed,
        }),
      });
    } else if (
      speedSwapApprovingTransaction?.status ===
      ESwapApproveTransactionStatus.CANCEL
    ) {
      setInAppNotificationAtom((prev) => ({
        ...prev,
        speedSwapApprovingLoading: false,
        speedSwapApprovingTransaction: undefined,
      }));
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.swap_page_toast_approve_canceled,
        }),
      });
    } else if (
      speedSwapApprovingTransaction?.status ===
      ESwapApproveTransactionStatus.SUCCESS
    ) {
      if (
        !(
          speedSwapApprovingTransactionRef.current?.resetApproveValue &&
          Number(speedSwapApprovingTransactionRef.current?.resetApproveValue) >
            0
        )
      ) {
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.swap_page_toast_approve_successful,
          }),
        });
      } else {
        appEventBus.emit(EAppEventBusNames.SwapSpeedApprovingReset, {
          approvedSwapInfo: speedSwapApprovingTransactionRef.current,
        });
      }
    }
  }, [intl, setInAppNotificationAtom, speedSwapApprovingTransaction?.status]);

  useEffect(() => {
    const callback = async ({
      notificationId,
      title,
      description,
      remotePushMessageInfo,
    }: {
      notificationId: string | undefined;
      title: string;
      description: string;
      icon: string | undefined;
      remotePushMessageInfo: INotificationPushMessageInfo;
    }) => {
      if (isForceUpdateUiActive()) return;
      // `extras.topic` is typed as account activity but carries any topic.
      const topicType = remotePushMessageInfo?.extras?.topic as
        | ENotificationPushTopicTypes
        | undefined;

      // Check if this is an Earn/Borrow transaction by looking up local history
      let earnAction: IToastAction | undefined;
      const { transactionHash, networkId, accountAddress } =
        remotePushMessageInfo?.extras?.params || {};

      if (transactionHash && networkId && accountAddress) {
        try {
          const historyId = `${networkId}_${transactionHash}_${accountAddress}_`;
          const localTx =
            await backgroundApiProxy.simpleDb.localHistory.getLocalHistoryTxById(
              {
                networkId,
                accountAddress,
                historyId,
              },
            );

          const label = localTx?.stakingInfo?.label;
          const isEarnTransaction =
            label &&
            [
              EEarnLabels.Stake,
              EEarnLabels.Claim,
              EEarnLabels.Redeem,
              EEarnLabels.Withdraw,
              EEarnLabels.Supply,
            ].includes(label);
          const isBorrowTransaction =
            label && [EEarnLabels.Borrow, EEarnLabels.Repay].includes(label);

          if (isEarnTransaction || isBorrowTransaction) {
            earnAction = {
              testID: 'provider-is-borrow-transaction-btn',
              variant: 'primary',
              label: intl.formatMessage({
                id: isBorrowTransaction
                  ? ETranslations.global_borrow
                  : ETranslations.global_earn,
              }),
              onPress: async () => {
                if (isForceUpdateUiActive()) return;
                const mode = isBorrowTransaction ? 'borrow' : 'earn';
                // The extension shows no tab bar there: the home, on the
                // Loans tab for a loan, opens in the expand tab
                if (shouldHandEarnPagesToExpandTab()) {
                  void openExtensionEarnInExpandTab({ kind: 'home', mode });
                  return;
                }
                // The phone apps have no Earn tab: the home sits in
                // Discovery, and the mode goes with it. Before the Loans
                // phase a loan's page there is Borrow's own
                if (platformEnv.isNative) {
                  if (mode === 'borrow' && !isLoansPhaseRef.current) {
                    BorrowNavigation.pushToBorrowHome(navigation);
                    return;
                  }
                  void EarnNavigation.popToEarnHome(navigation, { mode });
                  return;
                }
                await switchTabAsync(ETabRoutes.Earn, {
                  shouldContinue: () => !isForceUpdateUiActive(),
                });
                await timerUtils.wait(50);
                if (isForceUpdateUiActive()) return;
                appEventBus.emit(EAppEventBusNames.SwitchEarnMode, { mode });
              },
            };
          }
        } catch {
          // Ignore errors when looking up local history
        }
      }

      // The event's icon is the thumbnail URL. The badge uses an app icon name.
      const { icon, source, fallbackReason } = getNotificationBadgeIcon(
        remotePushMessageInfo?.extras,
      );
      defaultLogger.notification.common.pushBadgeIconSelected({
        source,
        fallbackReason,
      });
      if (isForceUpdateUiActive()) return;
      const toast = Toast.notification({
        title,
        message: description,
        icon,
        duration: 10 * 1000,
        imageUri: remotePushMessageInfo?.extras?.image,
        actions: earnAction,
        actionsAlign: 'left',
        onPress: async () => {
          if (isForceUpdateUiActive()) return;
          setTimeout(async () => {
            await whenAppUnlocked();
            if (isForceUpdateUiActive()) {
              return;
            }
            await notificationsUtils.navigateToNotificationDetail({
              message: remotePushMessageInfo,
              isFromNotificationClick: true,
              notificationId: notificationId || '',
              notificationAccountId:
                remotePushMessageInfo?.extras?.params?.accountId,
              topicType,
              navigation,
              mode: remotePushMessageInfo?.extras?.mode,
              payload: remotePushMessageInfo?.extras?.payload,
              isRead: false,
            });
          }, 80);
          toast?.close();
        },
      });
    };
    appEventBus.on(EAppEventBusNames.ShowInAppPushNotification, callback);
    return () => {
      appEventBus.off(EAppEventBusNames.ShowInAppPushNotification, callback);
    };
  }, [intl, navigation]);

  return null;
};

export default function InAppNotificationWithAccount() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
      }}
      enabledNum={[0]}
    >
      <InAppNotification />
    </AccountSelectorProviderMirror>
  );
}
