import { useCallback, useEffect } from 'react';

import { useIntl } from 'react-intl';

import { Empty, Page, XStack } from '@onekeyhq/components';
import { HeaderIconButton } from '@onekeyhq/components/src/layouts/Navigation/Header';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { MoreActionProvider } from '@onekeyhq/kit/src/components/MoreActionButton';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { isTravelModeActive } from '@onekeyhq/kit/src/utils/isTravelModeActive';
import { selectVisibleRecentFeatures } from '@onekeyhq/shared/src/consts/recentFeatures';
import type { IRecentFeatureRecord } from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { RecentFeatureItem } from '../components/RecentFeatureItem';
import { useRecentFeatureActions } from '../hooks/useRecentFeatureActions';
import { RECENT_FEATURE_DISPLAY } from '../utils/recentFeatureDisplay';
import { isCategoryFeature } from '../utils/recentFeatureRoutes';
import { recordRecentFeature } from '../utils/recordRecentFeature';

const NO_RECORDS: IRecentFeatureRecord[] = [];

function useRecentFeatureRecords() {
  const isTravelMode = isTravelModeActive();
  const { result: records, run } = usePromiseResult(
    async () => {
      // Travel mode must not tell that there are records.
      if (isTravelMode) return NO_RECORDS;
      try {
        return await backgroundApiProxy.serviceSetting.getRecentFeatures();
      } catch {
        // Between switching travel mode on and the restart the background
        // refuses. Shown as no records, and not logged.
        return NO_RECORDS;
      }
    },
    [isTravelMode],
    // A page closed above this one may have been a feature.
    { revalidateOnFocus: true },
  );
  useEffect(() => {
    const reload = () => void run();
    appEventBus.on(EAppEventBusNames.RecentFeaturesChanged, reload);
    return () => {
      appEventBus.off(EAppEventBusNames.RecentFeaturesChanged, reload);
    };
  }, [run]);
  return records;
}

async function clearRecords() {
  try {
    await backgroundApiProxy.serviceSetting.clearRecentFeatures();
  } catch {
    // Refused like the read above; the records stay.
  }
}

function RecentFeaturesPage() {
  const intl = useIntl();
  const records = useRecentFeatureRecords();
  const { availability, openers } = useRecentFeatureActions();

  const hasRecords = !!records?.length;
  const visibleIds = selectVisibleRecentFeatures(
    records ?? NO_RECORDS,
    (id) => availability[id] !== false,
  );

  const renderHeaderRight = useCallback(() => {
    if (!hasRecords) return null;
    const label = intl.formatMessage({
      id: ETranslations.recent_features_clear_all__action,
    });
    return (
      <HeaderIconButton
        testID="recent-features-clear"
        icon="BroomOutline"
        title={label}
        aria-label={label}
        onPress={clearRecords}
      />
    );
  }, [hasRecords, intl]);

  let emptyCopy: { title: ETranslations; desc: ETranslations } | undefined;
  if (records && !hasRecords) {
    emptyCopy = {
      title: ETranslations.recent_features_empty__title,
      desc: ETranslations.recent_features_empty__desc,
    };
  } else if (records && !visibleIds.length) {
    emptyCopy = {
      title: ETranslations.recent_features_unavailable__title,
      desc: ETranslations.recent_features_unavailable__desc,
    };
  }

  return (
    <Page scrollEnabled>
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.recent_features__title,
        })}
        headerRight={renderHeaderRight}
      />
      <Page.Body>
        {emptyCopy ? (
          <Empty
            testID="recent-features-empty"
            py="$32"
            my="$4"
            icon="ClockTimeHistoryOutline"
            title={intl.formatMessage({ id: emptyCopy.title })}
            description={intl.formatMessage({ id: emptyCopy.desc })}
          />
        ) : (
          <XStack flexWrap="wrap" rowGap="$4" px="$5" pt="$2" pb="$5">
            {visibleIds.map((id) => {
              const { icon, title, shortTitle } = RECENT_FEATURE_DISPLAY[id];
              return (
                <RecentFeatureItem
                  key={id}
                  testID={`recent-features-item-${id}`}
                  icon={icon}
                  title={intl.formatMessage({ id: title })}
                  shortTitle={
                    shortTitle
                      ? intl.formatMessage({ id: shortTitle })
                      : undefined
                  }
                  onPress={() => {
                    if (!isTravelModeActive()) {
                      defaultLogger.wallet.profileDrawer.recentFeatureClicked({
                        featureId: id,
                      });
                    }
                    // Its page may be open under this one, and going back to
                    // it is not seen as opening it. A settings category always
                    // opens anew and is recorded when the user leaves it.
                    if (!isCategoryFeature(id)) recordRecentFeature(id);
                    openers[id]();
                  }}
                />
              );
            })}
          </XStack>
        )}
      </Page.Body>
    </Page>
  );
}

export default function RecentFeatures() {
  return (
    <MoreActionProvider>
      <RecentFeaturesPage />
    </MoreActionProvider>
  );
}
