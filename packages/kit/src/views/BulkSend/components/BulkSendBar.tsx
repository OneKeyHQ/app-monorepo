import { useCallback, useMemo } from 'react';

import { NavBackButton, XStack, useMedia } from '@onekeyhq/components';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { TabPageHeader } from '../../../components/TabPageHeader';
import useAppNavigation from '../../../hooks/useAppNavigation';

function BulkSendBar() {
  const navigation = useAppNavigation();
  const handleBackPress = useCallback(() => navigation.pop(), [navigation]);
  const media = useMedia();

  const customHeaderLeft = useMemo(
    () => (
      <XStack gap="$3" ai="center">
        <NavBackButton onPress={handleBackPress} />
      </XStack>
    ),
    [handleBackPress],
  );

  if (media.gtMd) {
    return (
      <TabPageHeader
        sceneName={EAccountSelectorSceneName.home}
        tabRoute={ETabRoutes.SubPage}
        customHeaderLeftItems={customHeaderLeft}
        hideSearch={!media.gtMd}
      />
    );
  }

  return null;
}

export default BulkSendBar;
