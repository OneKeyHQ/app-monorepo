import { useCallback, useEffect, useMemo, useRef } from 'react';

import { Dialog } from '@onekeyhq/components';
import { appIsLocked } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  type IAppEventBusPayload,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { getCurrentVisibilityState } from '@onekeyhq/shared/src/utils/appVisibility';
import {
  type INotificationPageNavigationEvent,
  ackNotificationRead,
  navigateToNotificationDetailByLocalParams,
  registerNotificationPageNavigationProcessor,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  ENotificationCommand,
  ENotificationViewDialogActionType,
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

  const handleShowNotificationDappNavigation =
    useNotificationDappNavigation(navigation);

  useEffect(() => {
    const handleShowFallbackUpdateDialog = ({
      version,
    }: {
      version: string | null | undefined;
    }) => {
      if (isForceUpdateUiActive()) {
        return;
      }
      showFallbackUpdateDialog(version);
    };
    appEventBus.on(
      EAppEventBusNames.ShowFallbackUpdateDialog,
      handleShowFallbackUpdateDialog,
    );
    const handleShowNotificationPageNavigation = async (
      event: INotificationPageNavigationEvent,
      isForegroundDelivery = false,
    ) => {
      if (!canPresentNotification()) return false;
      const { readNotificationId } = event;
      if (event.browserUrl !== undefined) {
        openUrlExternal(event.browserUrl, {
          useSystemBrowser: true,
          onNativeSystemBrowserOpened: () =>
            ackNotificationRead(readNotificationId),
        });
        return true;
      }
      const { payload: payloadObj, extras, navigationAction } = event;
      try {
        const isPerpNavigation =
          payloadObj.screen === 'main' &&
          payloadObj.params?.screen === ETabRoutes.Perp;

        const target = payloadObj.params?.params as
          | { screen?: string; token?: string; params?: { token?: string } }
          | undefined;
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
                locked || !canPresentNotification()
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
          const navigated = await navigateToPerpsAsync(token, {
            dismissOverlays: true,
            shouldContinue: canPresentNotification,
          });
          if (!navigated) return false;
        } else {
          const navigated = await navigateToNotificationDetailByLocalParams({
            payload: payloadObj,
            navigationAction,
            localParams: getLocalParams(),
            getEarnAccount: (props) =>
              backgroundApiProxy.serviceStaking.getEarnAccount(props),
          });
          if (!navigated) return false;
        }
        ackNotificationRead(readNotificationId);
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
        if (canPresentNotification()) showFallbackUpdateDialog(null);
        return false;
      }
      return true;
    };
    const handleShowNotificationViewDialog = ({
      payload: payloadObj,
      readNotificationId,
    }: IAppEventBusPayload[EAppEventBusNames.ShowNotificationViewDialog]) => {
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
      ackNotificationRead(readNotificationId);
    };
    appEventBus.on(
      EAppEventBusNames.ShowNotificationViewDialog,
      handleShowNotificationViewDialog,
    );
    const handleShowNotificationInWebViewOverlay = ({
      params,
      readNotificationId,
    }: IAppEventBusPayload[EAppEventBusNames.ShowNotificationInWebViewOverlay]) => {
      if (!canPresentNotification() || !openWebView(params)) return false;
      ackNotificationRead(readNotificationId);
      return true;
    };
    const handleShowNotificationInDappPage = (
      {
        url,
        readNotificationId,
      }: IAppEventBusPayload[EAppEventBusNames.ShowNotificationInDappPage],
      isForegroundDelivery = false,
    ) =>
      handleShowNotificationDappNavigation(url, isForegroundDelivery, {
        canPresent: canPresentNotification,
        onPresented: () => ackNotificationRead(readNotificationId),
      });
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInDappPage,
      handleShowNotificationInDappPage,
    );
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInWebViewOverlay,
      handleShowNotificationInWebViewOverlay,
    );

    const processCommand = async (
      {
        action,
        data,
        readNotificationId,
      }: IAppEventBusPayload[EAppEventBusNames.ExecuteNotificationCommand],
      isForegroundDelivery?: boolean,
    ) => {
      if (
        !canPresentNotification() &&
        action !== ENotificationCommand.openSupportConversation
      )
        return false;
      const result = await executeNotificationCommand(
        action,
        {
          toInviteRewardPage,
          openHardwareSalesOrderDetail,
          presentation: {
            canPresent: canPresentNotification,
            onPresented: () => ackNotificationRead(readNotificationId),
          },
        },
        data,
        isForegroundDelivery,
      );
      if (result === 'unsupported' && canPresentNotification()) {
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
        if (canPresentNotification()) errorToastUtils.showToastOfError(error);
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
          [EAppEventBusNames.ShowNotificationInDappPage]: (event) =>
            handleShowNotificationInDappPage(event, true),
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
        handleShowNotificationInDappPage,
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
    handleShowNotificationDappNavigation,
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
