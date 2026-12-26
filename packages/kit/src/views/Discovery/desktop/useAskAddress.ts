import { useCallback } from 'react';

import {
  EDiscoveryModalRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import useAppNavigation from '../../../hooks/useAppNavigation';

// Asks for an address, or for what to change this tab's to. What is chosen opens in that tab, else in a new one.
export function useAskAddress(tab?: IWebTab) {
  const navigation = useAppNavigation();
  const { id, url, isPinned } = tab ?? ({} as Partial<IWebTab>);
  return useCallback(
    () =>
      navigation.pushModal(EModalRoutes.DiscoveryModal, {
        screen: EDiscoveryModalRoutes.SearchModal,
        params: id
          ? { useCurrentWindow: !isPinned, tabId: id, url: url ?? '' }
          : undefined,
      }),
    [id, isPinned, navigation, url],
  );
}
