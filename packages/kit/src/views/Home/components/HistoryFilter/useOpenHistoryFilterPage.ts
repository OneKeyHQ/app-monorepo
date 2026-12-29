import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';

import { useHistoryFilterOwner } from './HistoryFilterContext';

// Small screens set the History filters on a page of their own; wide web
// layouts use the filter row.
export function useOpenHistoryFilterPage() {
  const navigation = useAppNavigation();
  const owner = useHistoryFilterOwner();
  return useCallback(() => {
    if (!owner) return;
    navigation.pushModal(EModalRoutes.MainModal, {
      screen: EModalAssetDetailRoutes.HistoryFilter,
      params: owner,
    });
  }, [navigation, owner]);
}
