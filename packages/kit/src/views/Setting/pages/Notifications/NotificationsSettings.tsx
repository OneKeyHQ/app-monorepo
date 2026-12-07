import { useState } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import {
  Button,
  Divider,
  Page,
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
  MARKET_UPDATE_TOPIC_KEYS,
  buildMarketingUpdate,
  buildNextNotificationSettings,
  getMarketingState,
  isSplitMarketingSupported,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import {
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
  NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INotificationPushSettings } from '@onekeyhq/shared/types/notification';
import { ENotificationPermission } from '@onekeyhq/shared/types/notification';

import NotificationsHelpCenterInstruction from '../../components/NotificationsHelpCenterInstruction';
import {
  NotificationHelperCtaButton,
  useNotificationHelperCta,
} from '../../components/NotificationsTestButton';
import { SETTINGS_PAGE_BODY_INSET_X } from '../Tab/settingsSurface';

import { NotificationSwitchRow } from './NotificationSettingRows';
import {
  formatDraftCopy,
  useNotificationSettingsDraftCopy,
} from './notificationSettingsDraftCopy';
import { useNotificationPushSettings } from './useNotificationPushSettings';

import type { INotificationSettingsDraftCopy } from './notificationSettingsDraftCopy';

function NotificationsSettingsHelper({ description }: { description: string }) {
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
          {description ||
            intl.formatMessage({
              id: ETranslations.notifications_test_message_desc,
            })}
        </SizableText>
        <NotificationsHelpCenterInstruction size="$bodySm" />
      </Stack>
    </ListItem>
  );
}

function getMarketUpdatesStatus(
  settings: INotificationPushSettings,
  copy: INotificationSettingsDraftCopy,
) {
  const state = getMarketingState(settings);
  const onCount = MARKET_UPDATE_TOPIC_KEYS.filter(
    (key) => state.topics[key],
  ).length;
  if (!state.marketUpdates || onCount === 0) {
    return copy.marketUpdatesOff;
  }
  if (onCount === MARKET_UPDATE_TOPIC_KEYS.length) {
    return copy.marketUpdatesAllOn;
  }
  return formatDraftCopy(copy.marketUpdatesSomeOn, { count: onCount });
}

export default function NotificationsSettings() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const copy = useNotificationSettingsDraftCopy();
  const { settings, updateSettings, isPrimeActive } =
    useNotificationPushSettings();
  const [devAppSettings] = useDevSettingsPersistAtom();
  const [appSettings] = useSettingsPersistAtom();
  const [{ maxAccountCount }, setNotificationsData] = useNotificationsAtom();
  const [shouldShowDevPanel, setShouldShowDevPanel] = useState(false);

  const { result: pushClient } = usePromiseResult(() => {
    noop(devAppSettings.enabled);
    return backgroundApiProxy.serviceNotification.getPushClient();
  }, [devAppSettings.enabled]);

  const isLoading = settings === undefined;
  // An unregistered client gets a config without switches; show the defaults
  // that the first write will send.
  const displaySettings = settings
    ? buildNextNotificationSettings(settings, {})
    : undefined;
  const isMasterOn = !!displaySettings?.pushEnabled;
  const isCategoryDisabled = !isLoading && !isMasterOn;
  const isSplitMarketing = isSplitMarketingSupported(settings);
  const accountLimit =
    settings?.maxAccount ??
    maxAccountCount ??
    NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT;
  const chooseAccountsDesc =
    !isPrimeActive &&
    accountLimit < NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT
      ? formatDraftCopy(copy.chooseAccountsPrimeDesc, {
          count: accountLimit,
          primeCount: NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT,
        })
      : formatDraftCopy(copy.chooseAccountsDesc, { count: accountLimit });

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
          description={copy.masterDesc}
          isLoading={isLoading}
          value={isMasterOn}
          onChange={async (checked) => {
            updateSettings({
              pushEnabled: checked,
            });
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

        {settings?.pushEnabled ? (
          <NotificationPermissionRecoveryAlert
            scene="settings"
            pushEnabled={settings.pushEnabled}
            showAlert={false}
          />
        ) : null}

        <Divider m="$5" />

        {/* Sent automatically for the user's own accounts and starred tokens */}
        <NotificationSwitchRow
          testID="notifications-account-activity-switch"
          title={intl.formatMessage({
            id: ETranslations.notifications_notifications_account_activity_label,
          })}
          // Payouts, orders and support replies move here with the split.
          description={
            isSplitMarketing
              ? copy.accountActivityDesc
              : intl.formatMessage({
                  id: ETranslations.notifications_notifications_account_activity_desc,
                })
          }
          isLoading={isLoading}
          disabled={isCategoryDisabled}
          value={!!displaySettings?.accountActivityPushEnabled}
          onChange={(checked) => {
            updateSettings({ accountActivityPushEnabled: checked });
          }}
        />
        {isLoading || displaySettings?.accountActivityPushEnabled ? (
          <ListItem
            testID="notifications-manage-accounts"
            title={copy.chooseAccounts}
            subtitle={chooseAccountsDesc}
            subtitleProps={{ maxWidth: '$96' }}
            drillIn
            disabled={isCategoryDisabled}
            onPress={() => {
              navigation.push(EModalSettingRoutes.SettingManageAccountActivity);
            }}
          />
        ) : null}
        <NotificationSwitchRow
          testID="notifications-perps-switch"
          title={intl.formatMessage({ id: ETranslations.global_perps_trading })}
          description={copy.perpsDesc}
          isLoading={isLoading}
          disabled={isCategoryDisabled}
          value={!!displaySettings?.perpsEnabled}
          onChange={(checked) => {
            updateSettings({ perpsEnabled: checked });
          }}
        />
        <NotificationSwitchRow
          testID="notifications-price-alerts-switch"
          title={intl.formatMessage({ id: ETranslations.global_price_alerts })}
          description={copy.priceAlertsDesc}
          isLoading={isLoading}
          disabled={isCategoryDisabled}
          value={!!displaySettings?.priceAlertsEnabled}
          onChange={(checked) => {
            updateSettings({ priceAlertsEnabled: checked });
          }}
        />

        {/* Sent by OneKey from the push dashboard, which skips the extension */}
        {platformEnv.isExtension ? null : (
          <>
            <Divider m="$5" />
            <NotificationSwitchRow
              testID="notifications-announcements-switch"
              title={intl.formatMessage({
                id: ETranslations.global_important_announcement,
              })}
              description={copy.announcementsDesc}
              isLoading={isLoading}
              disabled={isCategoryDisabled}
              value={!!displaySettings?.announcementEnabled}
              onChange={(checked) => {
                updateSettings({ announcementEnabled: checked });
              }}
            />
            {isSplitMarketing && displaySettings ? (
              <>
                <ListItem
                  testID="notifications-market-updates"
                  title={copy.marketUpdates}
                  subtitle={copy.marketUpdatesDesc}
                  subtitleProps={{ maxWidth: '$96' }}
                  drillIn
                  disabled={isCategoryDisabled}
                  onPress={() => {
                    navigation.push(
                      EModalSettingRoutes.SettingNotificationsMarketUpdates,
                    );
                  }}
                >
                  {isCategoryDisabled ? null : (
                    <SizableText
                      size="$bodyMd"
                      color="$textSubdued"
                      flexShrink={0}
                    >
                      {getMarketUpdatesStatus(displaySettings, copy)}
                    </SizableText>
                  )}
                </ListItem>
                <NotificationSwitchRow
                  testID="notifications-campaigns-switch"
                  title={copy.campaigns}
                  description={copy.campaignsDesc}
                  disabled={isCategoryDisabled}
                  value={getMarketingState(displaySettings).campaigns}
                  onChange={(checked) => {
                    updateSettings(
                      buildMarketingUpdate(displaySettings, {
                        campaignsEnabled: checked,
                      }),
                    );
                  }}
                />
              </>
            ) : (
              <NotificationSwitchRow
                testID="notifications-marketing-switch"
                title={copy.marketingLegacy}
                description={copy.marketingLegacyDesc}
                isLoading={isLoading}
                disabled={isCategoryDisabled}
                value={!!displaySettings?.dailyUpdateEnabled}
                onChange={(checked) => {
                  updateSettings({ dailyUpdateEnabled: checked });
                }}
              />
            )}
          </>
        )}

        {isMasterOn ? (
          <>
            <Divider m="$5" />
            <NotificationsSettingsHelper description={copy.previewDesc} />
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
