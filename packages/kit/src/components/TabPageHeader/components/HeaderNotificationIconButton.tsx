import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IIconButtonProps } from '@onekeyhq/components';
import {
  Popover,
  Tooltip,
  useIsDesktopModeUIInTabPages,
} from '@onekeyhq/components';
import { HeaderNotificationButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import { useNotificationsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { NotificationListViewPopover } from '../../../views/Notifications/components/NotificationListView';
import { recordRecentFeature } from '../../../views/RecentFeatures/utils/recordRecentFeature';

export interface IHeaderNotificationIconButtonProps {
  size?: IIconButtonProps['size'];
  iconSize?: IIconButtonProps['iconSize'];
  testID?: string;
}

export function HeaderNotificationIconButton({
  size,
  iconSize,
  testID,
}: IHeaderNotificationIconButtonProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const isTravelMode = shouldRedirectOnboardingToTravelMode();
  const [{ firstTimeGuideOpened, badge }] = useNotificationsAtom();

  const notificationBadge = useMemo(() => {
    // Web dapp mode disables the first-time notification guide
    // (`canShowNotificationSettings` is hardcoded false in NotificationListView),
    // so `firstTimeGuideOpened` never flips to true and the guide red dot would
    // never clear — even after marking all read. Drive the badge purely off the
    // unread count there, so it disappears once everything is read.
    if (platformEnv.isWebDappMode) {
      return { show: !!badge, count: badge };
    }
    return {
      show: !firstTimeGuideOpened || !!badge,
      count: firstTimeGuideOpened ? badge : undefined,
    };
  }, [firstTimeGuideOpened, badge]);

  const handleNotificationPress = useCallback(() => {
    if (isTravelMode) {
      return;
    }
    navigation.pushModal(EModalRoutes.NotificationsModal, {
      screen: EModalNotificationsRoutes.NotificationList,
    });
  }, [isTravelMode, navigation]);

  const handlePopoverOpenChange = useCallback((isOpen: boolean) => {
    // The popover is not a page, so navigation does not show its opening.
    if (isOpen) recordRecentFeature('notif');
  }, []);

  const isDesktopModeUI = useIsDesktopModeUIInTabPages();

  return isDesktopModeUI && !isTravelMode ? (
    <Popover
      title=""
      showHeader={false}
      placement="bottom-end"
      offset={6}
      keepChildrenMounted
      onOpenChange={handlePopoverOpenChange}
      renderTrigger={
        <Tooltip
          triggerAsChild
          placement="bottom"
          renderTrigger={
            <HeaderNotificationButton
              size={size}
              iconSize={iconSize}
              showBadge={notificationBadge.show}
              badgeCount={notificationBadge.count}
              testID={testID ?? 'dex-notification-button'}
            />
          }
          renderContent={intl.formatMessage({
            id: ETranslations.global_notifications,
          })}
        />
      }
      floatingPanelProps={{
        width: 434,
        maxWidth: 434,
        height: 592,
        px: 0,
        overflow: 'hidden',
      }}
      renderContent={
        <NotificationListViewPopover
          showPageHeader={false}
          containerStyle={{ width: 434, maxWidth: 434, height: 592 }}
        />
      }
    />
  ) : (
    <HeaderNotificationButton
      size={size}
      iconSize={iconSize}
      showBadge={notificationBadge.show}
      badgeCount={notificationBadge.count}
      onPress={handleNotificationPress}
      disabled={isTravelMode}
      testID={testID ?? 'dex-notification-button'}
    />
  );
}
