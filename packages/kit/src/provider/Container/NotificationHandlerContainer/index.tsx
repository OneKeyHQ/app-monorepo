import { useCallback, useEffect, useMemo, useRef } from 'react';

import { Dialog } from '@onekeyhq/components';
import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ETabRoutes,
  type IWebViewPageParams,
} from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { getCurrentVisibilityState } from '@onekeyhq/shared/src/utils/appVisibility';
import {
  type INotificationPageNavigationEvent,
  navigateToNotificationDetailByLocalParams,
  registerNotificationPageNavigationProcessor,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  ENotificationCommand,
  ENotificationViewDialogActionType,
  type INotificationViewDialogPayload,
} from '@onekeyhq/shared/types/notification';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector/AccountSelectorProvider';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useReferFriends } from '../../../hooks/useReferFriends';
import { useVersionCompatible } from '../../../hooks/useVersionCompatible';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector/atoms';
import { isForceUpdateUiActive } from '../../../views/AppUpdate/hooks/forceUpdateSurfaces';
import { usePerpsNavigation } from '../../../views/Market/hooks/usePerpsNavigation';
import { openWebView } from '../../../views/WebView/utils/webViewNavigation';

import { executeNotificationCommand } from './commandRegistry';
import { useInitialNotification } from './hooks';
import {
  NotificationHandlerDiscoveryProvider,
  useNotificationDappNavigation,
} from './NotificationDappNavigation';
import { recoverPerpsSubscriptionsAfterNavigation } from './perpsSubscriptionRecovery';

const canPresentNotification = () => !isForceUpdateUiActive();

function BaseNotificationHandlerContainer() {
  const { showFallbackUpdateDialog } = useVersionCompatible();
  const navigation = useAppNavigation();
  const { navigateToPerpsAsync } = usePerpsNavigation(
    EPerpPageEnterSource.Notification,
  );
  const { toInviteRewardPage, openHardwareSalesOrderDetail } =
    useReferFriends();

  const { activeAccount } = useActiveAccount({ num: 0 });
  const activeAccountRef = useRef(activeAccount);
  activeAccountRef.current = activeAccount;

  const getLocalParams = useCallback(
    () => ({
      accountId: activeAccountRef.current?.account?.id,
      indexedAccountId: activeAccountRef.current?.indexedAccount?.id,
      networkId: activeAccountRef.current?.network?.id,
      walletId: activeAccountRef.current?.wallet?.id,
      accountName: activeAccountRef.current?.account?.name,
      deriveType: activeAccountRef.current?.deriveType,
      avatarUrl: activeAccountRef.current?.wallet?.avatar,
    }),
    [],
  );

  const openDapp = useNotificationDappNavigation(navigation);

  useEffect(() => {
    const handleShowNotificationDappNavigation = (
      ...args: Parameters<typeof openDapp>
    ) => (canPresentNotification() ? openDapp(...args) : false);
    const handleShowFallbackUpdateDialog = ({
      version,
    }: {
      version: string | null | undefined;
    }) => {
      showFallbackUpdateDialog(version);
    };
    appEventBus.on(
      EAppEventBusNames.ShowFallbackUpdateDialog,
      handleShowFallbackUpdateDialog,
    );
    const handleShowNotificationPageNavigation = async (
      {
        payload: payloadObj,
        extras,
        navigationAction,
      }: INotificationPageNavigationEvent,
      isForegroundDelivery = false,
    ) => {
      if (!canPresentNotification()) return false;
      try {
        const isPerpNavigation =
          payloadObj.screen === 'main' &&
          payloadObj.params?.screen === ETabRoutes.Perp;

        const target = payloadObj.params?.params as
          | { screen?: string; token?: string; params?: { token?: string } }
          | undefined;
        let result: boolean | undefined;
        if (
          isPerpNavigation &&
          (!target?.screen || target.screen === ETabRoutes.Perp)
        ) {
          const tokenCandidates: unknown[] = [
            target?.token,
            target?.params?.token,
            extras?.params?.coin,
          ];
          let token: string | undefined;
          for (const candidate of tokenCandidates) {
            if (candidate !== null && candidate !== undefined) {
              if (typeof candidate !== 'string') {
                showFallbackUpdateDialog(null);
                return false;
              }
              token = candidate.trim() || undefined;
              if (token) {
                break;
              }
            }
          }
          // The shared entry prepares the cold target before mounting the tab.
          // Warm subscriptions only when unlocked, concurrently with navigation.
          if (token) {
            void appIsLocked
              .get()
              .then((locked) =>
                locked
                  ? undefined
                  : backgroundApiProxy.serviceHyperliquidSubscription.resumeSubscriptions(),
              )
              .catch((error) => {
                defaultLogger.perp.hyperliquid.coldStartInitializationError({
                  type: 'prewarm_subscriptions',
                  coin: token,
                  error,
                });
              });
          }
          result = await navigateToPerpsAsync(token, {
            dismissOverlays: true,
            shouldContinue: canPresentNotification,
          });
        } else {
          result = await navigateToNotificationDetailByLocalParams({
            payload: payloadObj,
            navigationAction,
            localParams: getLocalParams(),
            getEarnAccount: (props) =>
              backgroundApiProxy.serviceStaking.getEarnAccount(props),
          });
        }
        if (result === false) return false;
        await timerUtils.wait(0);
        if (isPerpNavigation) {
          await recoverPerpsSubscriptionsAfterNavigation({
            isAppVisible: getCurrentVisibilityState,
            isAppLocked: () => appIsLocked.get(),
            readDisabledCount: () =>
              backgroundApiProxy.serviceHyperliquidSubscription.getSubscriptionsHandlerDisabledCount(),
            recover: (disabledCount) =>
              backgroundApiProxy.serviceHyperliquidSubscription.recoverSubscriptionsAfterLivenessProof(
                { disabledCount },
              ),
          });
        }
      } catch (error) {
        if (isForegroundDelivery) {
          throw error;
        }
        console.error(error);
        showFallbackUpdateDialog(null);
      }
    };
    const handleShowNotificationViewDialog = ({
      payload: payloadObj,
    }: {
      payload: INotificationViewDialogPayload;
    }) => {
      if (!canPresentNotification()) return false;
      const { onConfirm, ...rest } = payloadObj;
      Dialog.show({
        ...rest,
        onConfirm: async () => {
          if (!onConfirm || !canPresentNotification()) {
            return;
          }
          const { actionType, payload } = onConfirm;
          switch (actionType) {
            case ENotificationViewDialogActionType.navigate: {
              const target = typeof payload === 'object' ? payload : undefined;
              const screen: unknown = target?.screen;
              const { params = {} } = target ?? {};
              if (
                typeof screen !== 'string' ||
                !screen.trim() ||
                !params ||
                typeof params !== 'object' ||
                Array.isArray(params)
              ) {
                showFallbackUpdateDialog(null);
                break;
              }
              await handleShowNotificationPageNavigation({
                payload: { screen, params },
              });
              break;
            }
            case ENotificationViewDialogActionType.openInApp:
              openWebView({ url: payload as string, source: 'notification' });
              break;
            case ENotificationViewDialogActionType.openInBrowser:
              // The dialog protocol's openInBrowser action promises the OS
              // browser; openInApp above is the in-app counterpart.
              openUrlExternal(payload as string, {
                useSystemBrowser: true,
              });
              break;
            default:
              break;
          }
        },
      });
    };
    appEventBus.on(
      EAppEventBusNames.ShowNotificationViewDialog,
      handleShowNotificationViewDialog,
    );
    const handleShowNotificationInWebViewOverlay = (
      params: IWebViewPageParams,
    ) => {
      if (!canPresentNotification()) return false;
      openWebView(params);
    };
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInDappPage,
      handleShowNotificationDappNavigation,
    );
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInWebViewOverlay,
      handleShowNotificationInWebViewOverlay,
    );

    const processCommand = async (
      { action, data }: { action: string; data?: Record<string, unknown> },
      isForegroundDelivery?: boolean,
    ) => {
      // Support claims the pending conversation before checking the lock so
      // a blocked tap cannot be replayed on the next mount.
      if (
        action !== ENotificationCommand.openSupportConversation &&
        !canPresentNotification()
      ) {
        return false;
      }
      const result = await executeNotificationCommand(
        action,
        { toInviteRewardPage, openHardwareSalesOrderDetail },
        data,
        isForegroundDelivery,
      );
      if (result === 'unsupported') {
        try {
          showFallbackUpdateDialog(null);
        } catch (error) {
          if (!isForegroundDelivery) {
            throw error;
          }
          defaultLogger.app.error.log(
            'Failed to show notification update dialog',
          );
        }
      }
      return result === 'handled';
    };
    const handleExecuteCommand = async (
      command: Parameters<typeof processCommand>[0],
    ) => {
      try {
        await processCommand(command);
      } catch (error) {
        errorToastUtils.showToastOfError(error);
      }
    };
    // Pull the BG-owned legacy intent after registration because main can
    // miss its wake. Confirmed iOS delivery calls these processors directly.
    const unregisterPageNavigationProcessor =
      registerNotificationPageNavigationProcessor(
        handleShowNotificationPageNavigation,
        platformEnv.isNativeMainThread &&
          platformEnv.enableNativeBackgroundThread
          ? async () => {
              if (!travelModeManager.isMaskingDataSync()) {
                return backgroundApiProxy.serviceNotification.consumePendingLegacyNavigation();
              }
            }
          : undefined,
        {
          [EAppEventBusNames.ShowNotificationViewDialog]:
            handleShowNotificationViewDialog,
          [EAppEventBusNames.ShowNotificationInWebViewOverlay]:
            handleShowNotificationInWebViewOverlay,
          [EAppEventBusNames.ShowNotificationInDappPage]: (url) =>
            handleShowNotificationDappNavigation(url, true),
          [EAppEventBusNames.ExecuteNotificationCommand]: (command) =>
            processCommand(command, true),
        },
        canPresentNotification,
      );
    appEventBus.on(
      EAppEventBusNames.ExecuteNotificationCommand,
      handleExecuteCommand,
    );
    void handleExecuteCommand({
      action: ENotificationCommand.openSupportConversation,
    });

    return () => {
      appEventBus.off(
        EAppEventBusNames.ShowFallbackUpdateDialog,
        handleShowFallbackUpdateDialog,
      );
      appEventBus.off(
        EAppEventBusNames.ShowNotificationViewDialog,
        handleShowNotificationViewDialog,
      );
      unregisterPageNavigationProcessor();
      appEventBus.off(
        EAppEventBusNames.ShowNotificationInDappPage,
        handleShowNotificationDappNavigation,
      );
      appEventBus.off(
        EAppEventBusNames.ShowNotificationInWebViewOverlay,
        handleShowNotificationInWebViewOverlay,
      );
      appEventBus.off(
        EAppEventBusNames.ExecuteNotificationCommand,
        handleExecuteCommand,
      );
    };
  }, [
    getLocalParams,
    navigateToPerpsAsync,
    openDapp,
    showFallbackUpdateDialog,
    toInviteRewardPage,
    openHardwareSalesOrderDetail,
  ]);
  useInitialNotification();
  return null;
}

export function NotificationHandlerContainer() {
  const config = useMemo(
    () => ({
      sceneName: EAccountSelectorSceneName.home,
      sceneUrl: '',
    }),
    [],
  );
  return (
    <AccountSelectorProviderMirror config={config} enabledNum={[0]}>
      <NotificationHandlerDiscoveryProvider>
        <BaseNotificationHandlerContainer />
      </NotificationHandlerDiscoveryProvider>
    </AccountSelectorProviderMirror>
  );
}
