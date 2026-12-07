import { useCallback, useEffect, useRef, useState } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';
import { useDebouncedCallback } from 'use-debounce';

import {
  Button,
  Divider,
  Page,
  SizableText,
  Skeleton,
  Stack,
  Switch,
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
  usePrimePersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalSettingRoutes } from '@onekeyhq/shared/src/routes';
import { EModalNotificationsRoutes } from '@onekeyhq/shared/src/routes/notifications';
import {
  buildMarketingGroupUpdate,
  buildNextNotificationSettings,
  getMarketingGroups,
  isSplitMarketingSupported,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';
import { NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT } from '@onekeyhq/shared/src/utils/notificationsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  ENotificationPermission,
  type INotificationPushSettings,
} from '@onekeyhq/shared/types/notification';

import NotificationsHelpCenterInstruction from '../../components/NotificationsHelpCenterInstruction';
import {
  NotificationHelperCtaButton,
  useNotificationHelperCta,
} from '../../components/NotificationsTestButton';
import { SETTINGS_PAGE_BODY_INSET_X } from '../Tab/settingsSurface';

import { useNotificationSettingsDraftCopy } from './notificationSettingsDraftCopy';

type INotificationSettingsCache = {
  identityKey: string;
  settings: INotificationPushSettings;
};

type INotificationSettingsState = {
  identityKey: string | undefined;
  settings: INotificationPushSettings | undefined;
};

let cachedNotificationSettings: INotificationSettingsCache | undefined;

function getCachedNotificationSettings(identityKey: string | undefined) {
  return identityKey && cachedNotificationSettings?.identityKey === identityKey
    ? cachedNotificationSettings.settings
    : undefined;
}

function hasNotificationSettings(
  settings: INotificationPushSettings | undefined,
) {
  return Boolean(settings && Object.keys(settings).length > 0);
}

function updateCachedNotificationSettings({
  identityKey,
  settings,
}: {
  identityKey: string;
  settings: INotificationPushSettings;
}) {
  cachedNotificationSettings = { identityKey, settings };
}

function NotificationSettingsSwitchSkeleton() {
  return <Skeleton w={38} h="$6" radius="round" flexShrink={0} />;
}

function NotificationSwitchRow({
  title,
  description,
  value,
  isLoading,
  disabled,
  onChange,
  testID,
}: {
  title: string;
  description: string;
  value: boolean;
  isLoading?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  testID: string;
}) {
  return (
    <ListItem testID={testID}>
      <ListItem.Text
        flex={1}
        // Dim the text only: a disabled Switch already dims itself.
        opacity={disabled ? 0.5 : 1}
        primary={title}
        secondary={description}
        secondaryTextProps={{
          maxWidth: '$96',
        }}
      />
      {isLoading ? (
        <NotificationSettingsSwitchSkeleton />
      ) : (
        <Switch
          testID="setting-switch"
          size="small"
          // Nothing is delivered while the master switch is off; the stored
          // value comes back when it is turned on again.
          value={disabled ? false : value}
          disabled={disabled}
          onChange={onChange}
        />
      )}
    </ListItem>
  );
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
  const [primePersistAtom] = usePrimePersistAtom();
  let notificationSettingsIdentityKey: string | undefined;
  if (primePersistAtom.onekeyUserId) {
    notificationSettingsIdentityKey = `onekey-id:${primePersistAtom.onekeyUserId}`;
  } else if (
    !primePersistAtom.isLoggedIn &&
    !primePersistAtom.isLoggedInOnServer
  ) {
    notificationSettingsIdentityKey = 'anonymous';
  }
  const [settingsState, setSettingsState] =
    useState<INotificationSettingsState>(() => ({
      identityKey: notificationSettingsIdentityKey,
      settings: getCachedNotificationSettings(notificationSettingsIdentityKey),
    }));
  const settings =
    settingsState.identityKey === notificationSettingsIdentityKey
      ? settingsState.settings
      : undefined;
  const [devAppSettings] = useDevSettingsPersistAtom();
  const [appSettings] = useSettingsPersistAtom();
  const [{ maxAccountCount }, setNotificationsData] = useNotificationsAtom();
  const copy = useNotificationSettingsDraftCopy();
  const isLoading = settings === undefined;
  // An unregistered client gets a config without switches; show the defaults
  // that the first write will send.
  const displaySettings = settings
    ? buildNextNotificationSettings(settings, {})
    : undefined;
  const isMasterOn = !!displaySettings?.pushEnabled;
  const isCategoryDisabled = !isLoading && !isMasterOn;
  const isSplitMarketing = isSplitMarketingSupported(settings);
  const navigation = useAppNavigation();

  const prevSettings = useRef<INotificationPushSettings | undefined>(
    settingsState.settings,
  );
  const [shouldShowDevPanel, setShouldShowDevPanel] = useState(false);
  const pendingSettings = useRef<INotificationPushSettings | undefined>(
    undefined,
  );
  const settingsMutationVersionRef = useRef(0);
  const notificationSettingsIdentityKeyRef = useRef(
    notificationSettingsIdentityKey,
  );
  const previousNotificationSettingsIdentityKeyRef = useRef(
    notificationSettingsIdentityKey,
  );

  useEffect(() => {
    notificationSettingsIdentityKeyRef.current =
      notificationSettingsIdentityKey;
  }, [notificationSettingsIdentityKey]);

  const { result: pushClient } = usePromiseResult(() => {
    noop(devAppSettings.enabled);
    return backgroundApiProxy.serviceNotification.getPushClient();
  }, [devAppSettings.enabled]);

  const reloadSettings = useCallback(
    async (updated?: INotificationPushSettings) => {
      if (!notificationSettingsIdentityKey) {
        return;
      }
      const requestMutationVersion = settingsMutationVersionRef.current;
      const result =
        updated ||
        (await backgroundApiProxy.serviceNotification.fetchServerNotificationSettings());
      if (
        !updated &&
        requestMutationVersion !== settingsMutationVersionRef.current
      ) {
        return;
      }
      if (
        notificationSettingsIdentityKeyRef.current !==
        notificationSettingsIdentityKey
      ) {
        return;
      }
      // An explicit empty object is a loaded empty config, not a missing payload.
      if (
        (result === undefined || result === null) &&
        hasNotificationSettings(
          getCachedNotificationSettings(notificationSettingsIdentityKey),
        )
      ) {
        return;
      }
      const nextSettings = result ?? {};
      updateCachedNotificationSettings({
        identityKey: notificationSettingsIdentityKey,
        settings: nextSettings,
      });
      setSettingsState({
        identityKey: notificationSettingsIdentityKey,
        settings: nextSettings,
      });
      prevSettings.current = nextSettings;
    },
    [notificationSettingsIdentityKey],
  );

  const isUpdating = useRef(false);
  const doUpdateSettingsToServerRef = useRef<(() => Promise<void>) | undefined>(
    undefined,
  );

  const doUpdateSettingsToServer = useCallback(async () => {
    if (
      !notificationSettingsIdentityKey ||
      notificationSettingsIdentityKeyRef.current !==
        notificationSettingsIdentityKey ||
      isUpdating.current ||
      !pendingSettings.current
    ) {
      return;
    }
    isUpdating.current = true;
    const settingsToUpdate = pendingSettings.current;
    pendingSettings.current = undefined;

    try {
      const updated =
        await backgroundApiProxy.serviceNotification.updateServerNotificationSettings(
          settingsToUpdate,
        );
      // Check if there are new pending settings during the request
      if (pendingSettings.current) {
        // If there are new pending settings, continue updating
        isUpdating.current = false;
        void doUpdateSettingsToServerRef.current?.();
      } else {
        await reloadSettings(updated);
        isUpdating.current = false;
      }
    } catch (e) {
      isUpdating.current = false;
      if (
        notificationSettingsIdentityKeyRef.current ===
          notificationSettingsIdentityKey &&
        prevSettings.current
      ) {
        updateCachedNotificationSettings({
          identityKey: notificationSettingsIdentityKey,
          settings: prevSettings.current,
        });
        setSettingsState({
          identityKey: notificationSettingsIdentityKey,
          settings: prevSettings.current,
        });
      }
      if (pendingSettings.current) {
        void doUpdateSettingsToServerRef.current?.();
      }
      throw e;
    }
  }, [notificationSettingsIdentityKey, reloadSettings]);

  useEffect(() => {
    doUpdateSettingsToServerRef.current = doUpdateSettingsToServer;
  }, [doUpdateSettingsToServer]);

  const updateSettingsToServer = useDebouncedCallback(
    () => {
      void doUpdateSettingsToServer();
    },
    2000,
    {
      leading: false,
      trailing: true,
    },
  );
  const updateSettingsToServerRef = useRef(updateSettingsToServer);

  useEffect(() => {
    updateSettingsToServerRef.current = updateSettingsToServer;
  }, [updateSettingsToServer]);

  const updateSettings = useCallback(
    (partSettings: INotificationPushSettings) => {
      if (!notificationSettingsIdentityKey) {
        return;
      }
      settingsMutationVersionRef.current += 1;
      setSettingsState((v) => {
        if (v.identityKey !== notificationSettingsIdentityKey || !v.settings) {
          return v;
        }
        const newValue = buildNextNotificationSettings(
          v.settings,
          partSettings,
        );
        updateCachedNotificationSettings({
          identityKey: notificationSettingsIdentityKey,
          settings: newValue,
        });
        pendingSettings.current = newValue;
        updateSettingsToServer();
        return {
          identityKey: notificationSettingsIdentityKey,
          settings: newValue,
        };
      });
    },
    [notificationSettingsIdentityKey, updateSettingsToServer],
  );

  useEffect(() => {
    const previousIdentityKey =
      previousNotificationSettingsIdentityKeyRef.current;
    const identityChanged =
      previousIdentityKey !== notificationSettingsIdentityKey;
    previousNotificationSettingsIdentityKeyRef.current =
      notificationSettingsIdentityKey;
    const hasOutstandingUpdate = Boolean(
      pendingSettings.current || isUpdating.current,
    );
    if (!identityChanged && hasOutstandingUpdate) {
      return;
    }
    settingsMutationVersionRef.current += 1;
    if (identityChanged) {
      if (
        previousIdentityKey &&
        hasOutstandingUpdate &&
        prevSettings.current !== undefined
      ) {
        updateCachedNotificationSettings({
          identityKey: previousIdentityKey,
          settings: prevSettings.current,
        });
      }
      updateSettingsToServer.cancel();
      pendingSettings.current = undefined;
      const cachedSettings = getCachedNotificationSettings(
        notificationSettingsIdentityKey,
      );
      setSettingsState({
        identityKey: notificationSettingsIdentityKey,
        settings: cachedSettings,
      });
      prevSettings.current = cachedSettings;
    }
    if (notificationSettingsIdentityKey) {
      void reloadSettings();
    }
  }, [
    notificationSettingsIdentityKey,
    primePersistAtom.isLoggedIn,
    primePersistAtom.isLoggedInOnServer,
    primePersistAtom.primeSubscription?.isActive,
    reloadSettings,
    updateSettingsToServer,
  ]);

  // Flush pending settings only when the component actually unmounts.
  useEffect(
    () => () => {
      if (pendingSettings.current) {
        updateSettingsToServerRef.current.flush();
      }
    },
    [],
  );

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
            void updateSettings({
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

        {/* Notifications about the user's own assets */}
        <NotificationSwitchRow
          testID="notifications-account-activity-switch"
          title={intl.formatMessage({
            id: ETranslations.notifications_notifications_account_activity_label,
          })}
          description={copy.accountActivityDesc}
          isLoading={isLoading}
          disabled={isCategoryDisabled}
          value={!!displaySettings?.accountActivityPushEnabled}
          onChange={(checked) => {
            void updateSettings({
              accountActivityPushEnabled: checked,
            });
          }}
        />
        {isLoading || displaySettings?.accountActivityPushEnabled ? (
          <ListItem
            testID="notifications-manage-accounts"
            title={copy.chooseAccounts}
            subtitle={copy.chooseAccountsDesc.replace(
              '{count}',
              String(
                maxAccountCount ??
                  NOTIFICATION_ACCOUNT_ACTIVITY_DEFAULT_MAX_ACCOUNT_COUNT,
              ),
            )}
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
            void updateSettings({
              perpsEnabled: checked,
            });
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
            void updateSettings({
              priceAlertsEnabled: checked,
            });
          }}
        />
        {isSplitMarketing ? (
          // Security alerts and service replies follow only the master switch
          // on servers that route them outside the closable categories.
          <ListItem testID="notifications-always-on">
            <ListItem.Text
              flex={1}
              opacity={isCategoryDisabled ? 0.5 : 1}
              primary={copy.alwaysOn}
              secondary={copy.alwaysOnDesc}
              secondaryTextProps={{ maxWidth: '$96' }}
            />
            {isCategoryDisabled ? null : (
              <SizableText size="$bodyMd" color="$textSubdued" flexShrink={0}>
                {copy.alwaysOnValue}
              </SizableText>
            )}
          </ListItem>
        ) : null}

        {/* Pushes sent by OneKey; manual pushes never reach the extension */}
        {platformEnv.isExtension ? null : (
          <>
            <Divider m="$5" />
            <NotificationSwitchRow
              testID="notifications-announcements-switch"
              title={copy.announcements}
              description={
                isSplitMarketing
                  ? copy.announcementsDesc
                  : copy.announcementsLegacyDesc
              }
              isLoading={isLoading}
              disabled={isCategoryDisabled}
              value={!!displaySettings?.announcementEnabled}
              onChange={(checked) => {
                void updateSettings({
                  announcementEnabled: checked,
                });
              }}
            />
            {isSplitMarketing && displaySettings ? (
              <>
                <NotificationSwitchRow
                  testID="notifications-market-updates-switch"
                  title={copy.marketUpdates}
                  description={copy.marketUpdatesDesc}
                  disabled={isCategoryDisabled}
                  value={getMarketingGroups(displaySettings).marketUpdates}
                  onChange={(checked) => {
                    void updateSettings(
                      buildMarketingGroupUpdate(displaySettings, {
                        marketUpdates: checked,
                      }),
                    );
                  }}
                />
                <NotificationSwitchRow
                  testID="notifications-campaigns-switch"
                  title={copy.campaigns}
                  description={copy.campaignsDesc}
                  disabled={isCategoryDisabled}
                  value={getMarketingGroups(displaySettings).campaigns}
                  onChange={(checked) => {
                    void updateSettings(
                      buildMarketingGroupUpdate(displaySettings, {
                        campaigns: checked,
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
                  void updateSettings({
                    dailyUpdateEnabled: checked,
                  });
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
