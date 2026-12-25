import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Toast,
  rootNavigationRef,
  useOnRouterChange,
} from '@onekeyhq/components';
import {
  dismissIntercomNotification,
  getIntercomNotification,
  openIntercomNotification,
  refreshIntercomNotifications,
  setIntercomInAppMessageVisibility,
  subscribeToIntercomNotifications,
} from '@onekeyhq/kit/src/views/Intercom/client';
import {
  isSupportPanelOpen,
  subscribeToSupportPanel,
} from '@onekeyhq/kit/src/views/Intercom/client/supportPanel';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';

import {
  type IIntercomNavigationState,
  shouldShowIntercomInAppMessages,
} from './visibility';

export function IntercomNotificationContainer() {
  const intl = useIntl();
  const [isLocked] = useAppIsLockedAtom();
  const [isRouteAllowed, setIsRouteAllowed] = useState(false);
  const [foreground, setForeground] = useState(getCurrentVisibilityState);
  const notification = useSyncExternalStore(
    subscribeToIntercomNotifications,
    getIntercomNotification,
    getIntercomNotification,
  );
  const isPanelOpen = useSyncExternalStore(
    subscribeToSupportPanel,
    isSupportPanelOpen,
  );
  useEffect(() => {
    // Its popup leaves the upload of diagnostic logs to this tab.
    if (platformEnv.isExtensionUiExpandTab)
      void import('@onekeyhq/kit/src/views/Intercom/client/supportLogHandoff').then(
        ({ listenForLogsHandoff }) => listenForLogsHandoff(),
      );
  }, []);
  useEffect(() => onVisibilityStateChange(setForeground), []);
  useEffect(() => {
    const onPush = ({ conversationId }: { conversationId?: string }) => {
      refreshIntercomNotifications(conversationId);
    };
    appEventBus.on(EAppEventBusNames.SupportConversationUpdated, onPush);
    return () => {
      appEventBus.off(EAppEventBusNames.SupportConversationUpdated, onPush);
    };
  }, []);
  const handleRouterChange = useCallback(
    (state: IIntercomNavigationState | undefined) => {
      setIsRouteAllowed(shouldShowIntercomInAppMessages(state));
    },
    [],
  );
  useOnRouterChange(handleRouterChange);

  useEffect(() => {
    const navigation = rootNavigationRef.current;
    if (!navigation) {
      return;
    }
    // useOnRouterChange syncs a ready container; this covers a later ready.
    return navigation.addListener('ready', () =>
      handleRouterChange(navigation.getRootState()),
    );
  }, [handleRouterChange]);

  const visible = foreground && !isLocked && isRouteAllowed && !isPanelOpen;
  useLayoutEffect(() => {
    setIntercomInAppMessageVisibility(visible);
    return () => setIntercomInAppMessageVisibility(false);
  }, [visible]);

  useLayoutEffect(() => {
    if (!visible || !notification) return;
    let disposed = false;
    const open = () => {
      void openIntercomNotification(notification.id);
    };
    const support = intl.formatMessage({ id: ETranslations.global_support });
    const toast = Toast.notification({
      toastId: `support-${notification.id}`,
      title: notification.author
        ? `${support} · ${notification.author.slice(0, 80)}`
        : support,
      message: notification.message || undefined,
      icon: 'HelpSupportOutline',
      iconImageUri: notification.avatarUrl,
      duration: 10_000,
      onPress: open,
      onClose: () => {
        if (!disposed) dismissIntercomNotification(notification.id);
      },
      // The whole card opens the conversation, as a message banner does.
    });
    return () => {
      disposed = true;
      void toast?.close();
    };
  }, [intl, notification, visible]);

  return null;
}
