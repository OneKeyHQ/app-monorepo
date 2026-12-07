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
  isNotificationSwitchOn,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import {
  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
  NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT,
} from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { INotificationPushSettings } from '@onekeyhq/shared/types/notification';
import {
  ENotificationPermission,
  ENotificationSwitchId,
} from '@onekeyhq/shared/types/notification';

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

// v1 fields behind the switches the current server already has.
const LEGACY_SWITCH_FIELDS: Partial<
  Record<ENotificationSwitchId, keyof INotificationPushSettings>
> = {
  [ENotificationSwitchId.walletActivity]: 'accountActivityPushEnabled',
  [ENotificationSwitchId.perps]: 'perpsEnabled',
  [ENotificationSwitchId.priceAlerts]: 'priceAlertsEnabled',
  [ENotificationSwitchId.announcements]: 'announcementEnabled',
};

function NotificationGroupHeader({ title }: { title: string }) {
  return <SectionList.SectionHeader title={title} bg="transparent" />;
}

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

export default function NotificationsSettings() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const copy = useNotificationSettingsDraftCopy();
  const {
    data,
    updateLegacySettings,
    updateSettingsV2,
    isPrimeActive,
    isOneKeyIdLoggedIn,
  } = useNotificationPushSettings();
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

  const isLoading = data === undefined;
  const isV2 = data?.kind === 'v2';
  // An unregistered v1 client gets a config without switches; show the
  // defaults that the first write will send.
  const legacySettings =
    data?.kind === 'legacy'
      ? buildNextNotificationSettings(data.settings, {})
      : undefined;
  const isMasterOn = isV2
    ? data.settings.pushEnabled
    : !!legacySettings?.pushEnabled;
  const isCategoryDisabled = !isLoading && !isMasterOn;

  const isOn = (id: ENotificationSwitchId) => {
    if (isV2) {
      return isNotificationSwitchOn(data.settings.switches, id);
    }
    const field = LEGACY_SWITCH_FIELDS[id];
    return field ? !!legacySettings?.[field] : false;
  };
  const setSwitch = (id: ENotificationSwitchId, checked: boolean) => {
    if (isV2) {
      updateSettingsV2({ switches: { [id]: checked } });
      return;
    }
    const field = LEGACY_SWITCH_FIELDS[id];
    if (field) {
      updateLegacySettings({ [field]: checked });
    }
  };
  const setMaster = (checked: boolean) => {
    if (isV2) {
      updateSettingsV2({ pushEnabled: checked });
    } else {
      updateLegacySettings({ pushEnabled: checked });
    }
  };
  const switchRowProps = (id: ENotificationSwitchId) => ({
    testID: `notifications-${id}-switch`,
    isLoading,
    disabled: isCategoryDisabled,
    value: isOn(id),
    onChange: (checked: boolean) => setSwitch(id, checked),
  });

  const accountLimit =
    (isV2 ? data.settings.maxAccount : legacySettings?.maxAccount) ??
    maxAccountCount ??
    NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT;
  const notificationAccountsDesc =
    !isPrimeActive &&
    accountLimit < NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT
      ? formatDraftCopy(copy.notificationAccountsPrimeHint, {
          primeCount: NOTIFICATION_ACCOUNT_ACTIVITY_PRIME_MAX_ACCOUNT_COUNT,
        })
      : copy.notificationAccountsDesc;
  // The current server does not send manual pushes to the extension; v2
  // sends announcements there but still keeps marketing out.
  const showAnnouncements = isV2 || !platformEnv.isExtension;
  const showMarketing = !platformEnv.isExtension;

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
            setMaster(checked);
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
          {...switchRowProps(ENotificationSwitchId.walletActivity)}
          title={copy.walletActivity}
          description={
            isV2
              ? copy.walletActivityDesc
              : intl.formatMessage({
                  id: ETranslations.notifications_notifications_account_activity_desc,
                })
          }
        />
        {isLoading || isOn(ENotificationSwitchId.walletActivity) ? (
          <ListItem
            testID="notifications-manage-accounts"
            title={copy.notificationAccounts}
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
                {formatDraftCopy(copy.accountCount, {
                  enabled: enabledAccountCount,
                  max: accountLimit,
                })}
              </SizableText>
            )}
          </ListItem>
        ) : null}
        <NotificationSwitchRow
          {...switchRowProps(ENotificationSwitchId.perps)}
          title={intl.formatMessage({ id: ETranslations.global_perps_trading })}
          description={copy.perpsDesc}
        />
        {/* Referral rewards follow the OneKey ID, so there is nothing to
            receive before signing in. */}
        {isV2 && isOneKeyIdLoggedIn ? (
          <NotificationSwitchRow
            {...switchRowProps(ENotificationSwitchId.referral)}
            title={copy.referral}
            description={copy.referralDesc}
          />
        ) : null}
        {isV2 ? (
          <NotificationSwitchRow
            {...switchRowProps(ENotificationSwitchId.service)}
            title={copy.service}
            description={copy.serviceDesc}
          />
        ) : null}

        <Divider m="$5" />

        {/* Market and OneKey broadcasts; matches the Alerts & updates tab */}
        <NotificationGroupHeader title={copy.alertsGroup} />
        <NotificationSwitchRow
          {...switchRowProps(ENotificationSwitchId.priceAlerts)}
          title={intl.formatMessage({ id: ETranslations.global_price_alerts })}
          description={copy.priceAlertsDesc}
        />
        {showAnnouncements ? (
          <NotificationSwitchRow
            {...switchRowProps(ENotificationSwitchId.announcements)}
            title={intl.formatMessage({
              id: ETranslations.global_important_announcement,
            })}
            description={copy.announcementsDesc}
          />
        ) : null}
        {showMarketing && isV2 ? (
          <>
            <NotificationSwitchRow
              {...switchRowProps(ENotificationSwitchId.marketUpdates)}
              title={copy.marketUpdates}
              description={copy.marketUpdatesDesc}
            />
            <NotificationSwitchRow
              {...switchRowProps(ENotificationSwitchId.campaigns)}
              title={copy.campaigns}
              description={copy.campaignsDesc}
            />
          </>
        ) : null}
        {showMarketing && !isV2 ? (
          <NotificationSwitchRow
            testID="notifications-marketing-switch"
            title={copy.marketingLegacy}
            description={copy.marketingLegacyDesc}
            isLoading={isLoading}
            disabled={isCategoryDisabled}
            value={!!legacySettings?.dailyUpdateEnabled}
            onChange={(checked) => {
              updateLegacySettings({ dailyUpdateEnabled: checked });
            }}
          />
        ) : null}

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
