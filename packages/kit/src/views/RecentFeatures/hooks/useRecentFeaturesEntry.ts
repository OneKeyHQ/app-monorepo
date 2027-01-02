import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IKeyOfIcons } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRecentFeaturesRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';

const ICON: IKeyOfIcons = 'ClockTimeHistoryOutline';

/**
 * The profile menus' entry to the Recent page. None in the extension, whose
 * full tab shares the desktop menu.
 */
export function useRecentFeaturesEntry() {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const open = useCallback(() => {
    navigation.pushModal(EModalRoutes.MainModal, {
      screen: EModalRecentFeaturesRoutes.RecentFeatures,
    });
  }, [navigation]);
  const label = intl.formatMessage({
    id: ETranslations.recent_features__title,
  });
  return useMemo(
    () => (platformEnv.isExtension ? undefined : { icon: ICON, label, open }),
    [label, open],
  );
}
