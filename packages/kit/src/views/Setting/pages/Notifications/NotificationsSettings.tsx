import { useState } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  Page,
  SectionList,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { MultipleClickStack } from '@onekeyhq/kit/src/components/MultipleClickStack';
import { NotificationPermissionRecoveryAlert } from '@onekeyhq/kit/src/components/NotificationPermissionRecoveryAlert';
import { showNotificationPermissionsDialog } from '@onekeyhq/kit/src/components/PermissionsDialog';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useDevSettingsPersistAtom,
  useNotificationsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSettingRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import {
  buildNextNotificationSettings,
  isNotificationCategorySettings,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import {
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
  NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { ENotificationPermission } from '@onekeyhq/shared/types/notification';
import type { INotificationPushToggleKey } from '@onekeyhq/shared/types/notification';

import NotificationsHelpCenterInstruction from '../../components/NotificationsHelpCenterInstruction';
import {
  NotificationHelperCtaButton,
  useNotificationHelperCta,
} from '../../components/NotificationsTestButton';
import { logSettingValueChanged } from '../Tab/settingsAnalytics';
import { SETTINGS_PAGE_BODY_INSET_X } from '../Tab/settingsSurface';

import { NotificationSwitchRow } from './NotificationSettingRows';
import { useNotificationPushSettings } from './useNotificationPushSettings';

type ICategorySwitchKey = Exclude<INotificationPushToggleKey, 'pushEnabled'>;

// `settingValueChanged` item ids, kebab-case like the rest of Settings.
const SWITCH_ANALYTICS_IDS: Record<INotificationPushToggleKey, string> = {
  pushEnabled: 'notifications-master',
  accountActivityPushEnabled: 'notifications-wallet-activity',
  perpsEnabled: 'notifications-perps',
  referralEnabled: 'notifications-referral',
  serviceNotificationEnabled: 'notifications-service',
  priceAlertsEnabled: 'notifications-price-alerts',
  announcementEnabled: 'notifications-announcements',
  marketUpdatesEnabled: 'notifications-market-updates',
  campaignsEnabled: 'notifications-campaigns',
  dailyUpdateEnabled: 'notifications-marketing',
};

function NotificationGroupHeader({ title }: { title: string }) {
  return <SectionList.SectionHeader title={title} bg="transparent" />;
}

function NotificationsSettingsHelper() {
  const intl = useIntl();
  const cta = useNotificationHelperCta();
  let titleId = ETranslations.notifications_settings_helper_title;
  if (!cta.isPending) {
    titleId =
      cta.action === 'none'
        ? ETranslations.notification_preview__title
        : ETranslations.notifications_intro_title;
  }

  return (
    <ListItem flexDirection="column" alignItems="stretch" gap="$2">
      <XStack alignItems="center" gap="$3">
        <ListItem.Text
          flex={1}
          minWidth={0}
          primary={intl.formatMessage({ id: titleId })}
        />
        <NotificationHelperCtaButton cta={cta} size="small" flexShrink={0} />
      </XStack>
      <Stack gap="$1.5">
        <SizableText maxWidth="$96" size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.notifications_test_message_desc,
          })}
        </SizableText>
        <NotificationsHelpCenterInstruction size="$bodySm" />
      </Stack>
    </ListItem>
  );
}

export default function NotificationsSettings() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { settings, updateSettings, isPrimeActive, isOneKeyIdLoggedIn } =
    useNotificationPushSettings();
  const [devAppSettings] = useDevSettingsPersistAtom();
  const [appSettings] = useSettingsPersistAtom();
  const [{ maxAccountCount, lastSettingsUpdateTime }, setNotificationsData] =
    useNotificationsAtom();
  const [shouldShowDevPanel, setShouldShowDevPanel] = useState(false);

  const { result: pushClient } = usePromiseResult(() => {
    noop(devAppSettings.enabled);
    return backgroundApiProxy.serviceNotification.getPushClient();
  }, [devAppSettings.enabled]);
  const { result: enabledAccountCount } = usePromiseResult(() => {
    noop(lastSettingsUpdateTime);
    return backgroundApiProxy.simpleDb.notificationSettings.getEnabledAccountCount();
  }, [lastSettingsUpdateTime]);

  const isLoading = settings === undefined;
  // The split category switches need a switchesVersion 2 server; an older
  // one keeps the combined Marketing switch.
  const isCategoryServer = isNotificationCategorySettings(settings);
  // An unregistered client gets a config without switches; show the
  // defaults the server starts it with.
  const shownSettings = settings
    ? buildNextNotificationSettings(settings, {})
    : undefined;
  const isMasterOn = !!shownSettings?.pushEnabled;
  const isCategoryDisabled = !isLoading && !isMasterOn;

  const isOn = (key: INotificationPushToggleKey) => !!shownSettings?.[key];
  const setSwitch = (key: INotificationPushToggleKey, checked: boolean) => {
    logSettingValueChanged({
      itemId: SWITCH_ANALYTICS_IDS[key],
      from: String(isOn(key)),
      to: String(checked),
    });
    updateSettings({ [key]: checked });
  };
  const switchRowProps = (key: ICategorySwitchKey) => ({
    testID: `notifications-${key}-switch`,
    isLoading,
    disabled: isCategoryDisabled,
    value: isOn(key),
    onChange: (checked: boolean) => setSwitch(key, checked),
  });

  const accountLimit =
    shownSettings?.maxAccount ??
    maxAccountCount ??
    NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT;
  const notificationAccountsDesc =
    !isPrimeActive &&
    accountLimit < NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT
      ? intl.formatMessage(
          { id: ETranslations.notification_settings_accounts_prime__desc },
          { count: NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT },
        )
      : intl.formatMessage({
          id: ETranslations.notification_settings_accounts__desc,
        });
  // Manual pushes (announcements, marketing) are not sent to the extension.
  const showBroadcasts = !platformEnv.isExtension;

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_notifications })}
      />
      <Page.Body px={SETTINGS_PAGE_BODY_INSET_X}>
        <NotificationSwitchRow
          testID="notifications-master-switch"
          title={intl.formatMessage({
            id: ETranslations.notifications_notifications_switch_label,
          })}
          description={intl.formatMessage({
            id: ETranslations.notification_settings_master__desc,
          })}
          isLoading={isLoading}
          value={isMasterOn}
          onChange={async (checked) => {
            setSwitch('pushEnabled', checked);
            if (checked) {
              const permission =
                await backgroundApiProxy.serviceNotification.getPermission();
              await timerUtils.wait(300);
              if (
                permission.isSupported &&
                permission.permission !== ENotificationPermission.granted
              ) {
                navigation.pushModal(EModalRoutes.NotificationsModal, {
                  screen: EModalNotificationsRoutes.NotificationIntroduction,
                });
              }
            }
          }}
        />

        {isMasterOn ? (
          <NotificationPermissionRecoveryAlert
            scene="settings"
            pushEnabled={isMasterOn}
            showAlert={false}
          />
        ) : null}

        <Divider m="$5" />

        {/* Your assets and what you started; matches the Account activity tab */}
        <NotificationGroupHeader
          title={intl.formatMessage({
            id: ETranslations.notifications_notifications_account_activity_label,
          })}
        />
        <NotificationSwitchRow
          {...switchRowProps('accountActivityPushEnabled')}
          title={intl.formatMessage({
            id: ETranslations.notification_settings_wallet_activity__title,
          })}
          description={
            isCategoryServer
              ? intl.formatMessage({
                  id: ETranslations.notification_settings_wallet_activity__desc,
                })
              : intl.formatMessage({
                  id: ETranslations.notifications_notifications_account_activity_desc,
                })
          }
        />
        {isLoading || isOn('accountActivityPushEnabled') ? (
          <ListItem
            testID="notifications-manage-accounts"
            title={intl.formatMessage({
              id: ETranslations.notification_accounts__action,
            })}
            subtitle={notificationAccountsDesc}
            subtitleProps={{ maxWidth: '$96' }}
            drillIn
            disabled={isCategoryDisabled}
            onPress={() => {
              navigation.push(EModalSettingRoutes.SettingManageAccountActivity);
            }}
          >
            {enabledAccountCount === undefined ? null : (
              <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
                {`${enabledAccountCount}/${accountLimit}`}
              </SizableText>
            )}
          </ListItem>
        ) : null}
        <NotificationSwitchRow
          {...switchRowProps('perpsEnabled')}
          title={intl.formatMessage({ id: ETranslations.global_perps_trading })}
          description={intl.formatMessage({
            id: ETranslations.notification_settings_perps__desc,
          })}
        />
        {/* Referral rewards follow the OneKey ID, so there is nothing to
            receive before signing in. */}
        {isCategoryServer && isOneKeyIdLoggedIn ? (
          <NotificationSwitchRow
            {...switchRowProps('referralEnabled')}
            title={intl.formatMessage({
              id: ETranslations.notification_settings_referral__title,
            })}
            description={intl.formatMessage({
              id: ETranslations.notification_settings_referral__desc,
            })}
          />
        ) : null}
        {isCategoryServer ? (
          <NotificationSwitchRow
            {...switchRowProps('serviceNotificationEnabled')}
            title={intl.formatMessage({
              id: ETranslations.notification_settings_service__title,
            })}
            description={intl.formatMessage({
              id: ETranslations.notification_settings_service__desc,
            })}
          />
        ) : null}

        <Divider m="$5" />

        {/* Market and OneKey broadcasts; matches the Alerts & updates tab */}
        <NotificationGroupHeader
          title={intl.formatMessage({
            id: ETranslations.alerts_and_updates__action,
          })}
        />
        <NotificationSwitchRow
          {...switchRowProps('priceAlertsEnabled')}
          title={intl.formatMessage({ id: ETranslations.global_price_alerts })}
          description={intl.formatMessage({
            id: ETranslations.notification_settings_price_alerts__desc,
          })}
        />
        {showBroadcasts ? (
          <NotificationSwitchRow
            {...switchRowProps('announcementEnabled')}
            title={intl.formatMessage({
              id: ETranslations.global_important_announcement,
            })}
            description={intl.formatMessage({
              id: ETranslations.notification_settings_announcements__desc,
            })}
          />
        ) : null}
        {showBroadcasts && isCategoryServer ? (
          <>
            <NotificationSwitchRow
              {...switchRowProps('marketUpdatesEnabled')}
              title={intl.formatMessage({
                id: ETranslations.notification_settings_market_updates__title,
              })}
              description={intl.formatMessage({
                id: ETranslations.notification_settings_market_updates__desc,
              })}
            />
            <NotificationSwitchRow
              {...switchRowProps('campaignsEnabled')}
              title={intl.formatMessage({
                id: ETranslations.notification_settings_campaigns__title,
              })}
              description={intl.formatMessage({
                id: ETranslations.notification_settings_campaigns__desc,
              })}
            />
          </>
        ) : null}
        {showBroadcasts && !isCategoryServer ? (
          <NotificationSwitchRow
            {...switchRowProps('dailyUpdateEnabled')}
            title={intl.formatMessage({
              id: ETranslations.notification_settings_marketing__title,
            })}
            description={intl.formatMessage({
              id: ETranslations.notification_settings_marketing__desc,
            })}
          />
        ) : null}

        {isMasterOn ? (
          <>
            <Divider m="$5" />
            <NotificationsSettingsHelper />
          </>
        ) : null}

        <MultipleClickStack
          h="$12"
          showDevBgColor
          onPress={() => {
            setShouldShowDevPanel(true);
          }}
        />

        {shouldShowDevPanel ? (
          <Stack p="$5" m="$5" borderRadius="$3" gap="$2" bg="$bgSubdued">
            <SizableText>Dev tools</SizableText>
            <Button
              onPress={showNotificationPermissionsDialog}
              testID="setting-btn"
            >
              通知权限
            </Button>
            <Button
              testID="setting-btn"
              onPress={() => {
                navigation.pushModal(EModalRoutes.NotificationsModal, {
                  screen: EModalNotificationsRoutes.NotificationIntroduction,
                });
              }}
            >
              初次引导
            </Button>
            <Button
              testID="setting-btn"
              onPress={() => {
                setNotificationsData((v) => ({
                  ...v,
                  txHistoryAlertDismissed: undefined,
                  swapHistoryAlertDismissed: undefined,
                  perpHistoryAlertDismissed: undefined,
                  accountLimitAlertDismissedFor: undefined,
                }));
              }}
            >
              重置所有 Alert 状态
            </Button>
            <SizableText>
              InstanceId: {appSettings?.instanceId?.slice(0, 8)}...
            </SizableText>
            <SizableText>
              JPush: {pushClient?.jpushId?.slice(0, 8)}...
            </SizableText>
            <SizableText>
              WebSocket: {pushClient?.socketId?.slice(0, 8)}...
            </SizableText>
          </Stack>
        ) : null}
      </Page.Body>
    </Page>
  );
}
