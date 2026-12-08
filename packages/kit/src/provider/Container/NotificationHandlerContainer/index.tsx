import { useCallback, useEffect, useMemo, useRef } from 'react';

import { Dialog, useIsSplitView } from '@onekeyhq/components';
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
import { getCurrentVisibilityState } from '@onekeyhq/shared/src/utils/appVisibility';
import {
  type INotificationPageNavigationEvent,
  navigateToNotificationDetailByLocalParams,
  registerNotificationPageNavigationProcessor,
  transferTabletSwapPrefill,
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
import { usePerpsNavigation } from '../../../views/Market/hooks/usePerpsNavigation';
import { openWebView } from '../../../views/WebView/utils/webViewNavigation';

import { executeNotificationCommand } from './commandRegistry';
import { useInitialNotification } from './hooks';
import {
  NotificationHandlerDiscoveryProvider,
  useNotificationDappNavigation,
} from './NotificationDappNavigation';
import { recoverPerpsSubscriptionsAfterNavigation } from './perpsSubscriptionRecovery';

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
  const isSplitViewActive = useIsSplitView();
  const isSplitViewActiveRef = useRef(isSplitViewActive);
  isSplitViewActiveRef.current = isSplitViewActive;

  useEffect(() => {
    transferTabletSwapPrefill(isSplitViewActive);
  }, [isSplitViewActive]);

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
    const getIsSplitViewActive = () => isSplitViewActiveRef.current;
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
    const handleShowNotificationPageNavigation = async ({
      payload: payloadObj,
      extras,
      navigationAction,
    }: INotificationPageNavigationEvent) => {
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
          const token =
            target?.token?.trim() ||
            target?.params?.token?.trim() ||
            extras?.params?.coin?.trim();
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
          await navigateToPerpsAsync(token, { dismissOverlays: true });
        } else {
          await navigateToNotificationDetailByLocalParams({
            payload: payloadObj,
            navigationAction,
            localParams: getLocalParams(),
            getEarnAccount: (props) =>
              backgroundApiProxy.serviceStaking.getEarnAccount(props),
            getIsSplitViewActive,
          });
        }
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
        console.error(error);
        showFallbackUpdateDialog(null);
      }
    };
    const handleShowNotificationViewDialog = ({
      payload: payloadObj,
    }: {
      payload: INotificationViewDialogPayload;
    }) => {
      const { onConfirm, ...rest } = payloadObj;
      Dialog.show({
        ...rest,
        onConfirm: async () => {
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
      openWebView(params);
    };
    // Pull the BG-owned legacy intent after the UI processor registers. The
    // event wake may have arrived before main installed its SharedRPC observer.
    const unregisterPageNavigationProcessor =
      registerNotificationPageNavigationProcessor(
        handleShowNotificationPageNavigation,
        platformEnv.isNativeMainThread &&
          platformEnv.enableNativeBackgroundThread
          ? () =>
              backgroundApiProxy.serviceNotification.consumePendingLegacyNavigation()
          : undefined,
      );
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInDappPage,
      handleShowNotificationDappNavigation,
    );
    appEventBus.on(
      EAppEventBusNames.ShowNotificationInWebViewOverlay,
      handleShowNotificationInWebViewOverlay,
    );

    const handleExecuteCommand = async ({
      action,
      data,
    }: {
      action: string;
      data?: Record<string, unknown>;
    }) => {
      try {
        const success = await executeNotificationCommand(
          action,
          {
            toInviteRewardPage,
            openHardwareSalesOrderDetail,
          },
          data,
        );
        if (!success) {
          showFallbackUpdateDialog(null);
        }
      } catch (error) {
        errorToastUtils.showToastOfError(error);
      }
    };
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
