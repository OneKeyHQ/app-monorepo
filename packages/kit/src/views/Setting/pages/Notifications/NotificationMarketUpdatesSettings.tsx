import { Divider, Page } from '@onekeyhq/components';
import {
  MARKET_UPDATE_TOPIC_KEYS,
  buildMarketingUpdate,
  buildNextNotificationSettings,
  getMarketingState,
} from '@onekeyhq/shared/src/utils/notificationSettingsUtils';

import { SETTINGS_PAGE_BODY_INSET_X } from '../Tab/settingsSurface';

import { NotificationSwitchRow } from './NotificationSettingRows';
import { useNotificationSettingsDraftCopy } from './notificationSettingsDraftCopy';
import { useNotificationPushSettings } from './useNotificationPushSettings';

export default function NotificationMarketUpdatesSettings() {
  const copy = useNotificationSettingsDraftCopy();
  const { settings, updateSettings } = useNotificationPushSettings();
  const isLoading = settings === undefined;
  const displaySettings = settings
    ? buildNextNotificationSettings(settings, {})
    : undefined;
  const marketing = displaySettings
    ? getMarketingState(displaySettings)
    : undefined;
  // The page is reached only with the master switch on, but it may be turned
  // off elsewhere while this page stays open.
  const isMasterOn = !!displaySettings?.pushEnabled;

  return (
    <Page scrollEnabled>
      <Page.Header title={copy.marketUpdates} />
      <Page.Body px={SETTINGS_PAGE_BODY_INSET_X}>
        <NotificationSwitchRow
          testID="notifications-market-updates-switch"
          title={copy.marketUpdates}
          description={copy.marketUpdatesDesc}
          isLoading={isLoading}
          disabled={!isLoading && !isMasterOn}
          value={!!marketing?.marketUpdates}
          onChange={(checked) => {
            if (displaySettings) {
              updateSettings(
                buildMarketingUpdate(displaySettings, {
                  marketUpdatesEnabled: checked,
                  // Turning the parent on with every topic off would still
                  // deliver nothing, so bring all topics back.
                  ...(checked &&
                  marketing &&
                  !Object.values(marketing.topics).some(Boolean)
                    ? Object.fromEntries(
                        MARKET_UPDATE_TOPIC_KEYS.map((key) => [key, true]),
                      )
                    : {}),
                }),
              );
            }
          }}
        />
        <Divider m="$5" />
        {MARKET_UPDATE_TOPIC_KEYS.map((key) => (
          <NotificationSwitchRow
            key={key}
            testID={`notifications-${key}`}
            title={copy.topics[key].title}
            description={copy.topics[key].description}
            isLoading={isLoading}
            // Topic states are kept while the parent switch is off.
            disabled={!isLoading && (!isMasterOn || !marketing?.marketUpdates)}
            value={!!marketing?.topics[key]}
            onChange={(checked) => {
              if (displaySettings) {
                const isLastTopicOn =
                  !checked &&
                  MARKET_UPDATE_TOPIC_KEYS.every(
                    (topicKey) =>
                      topicKey === key || !marketing?.topics[topicKey],
                  );
                updateSettings(
                  buildMarketingUpdate(displaySettings, {
                    [key]: checked,
                    // Closing the last topic closes the parent too, so the
                    // page never shows market updates on with nothing in it.
                    ...(isLastTopicOn ? { marketUpdatesEnabled: false } : {}),
                  }),
                );
              }
            }}
          />
        ))}
      </Page.Body>
    </Page>
  );
}
