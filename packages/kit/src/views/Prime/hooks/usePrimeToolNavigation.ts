import { useCallback } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalAddressRiskCheckRoutes } from '@onekeyhq/shared/src/routes/addressRiskCheck';
import { EModalBulkCopyAddressesRoutes } from '@onekeyhq/shared/src/routes/bulkCopyAddresses';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EPrimeFreeTrialPendingActionType } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

import { usePrimeFeatureAccess } from './usePrimeFeatureAccess';

type IPrimeToolParams = {
  walletId?: string;
  networkId?: string;
  // Whether the wallet and network are still the ones the user pressed with,
  // asked after the gate's async steps.
  isContextValid: () => boolean | Promise<boolean>;
};

// Opens the Prime tools the menus share, through the Prime gate: free trial
// when there is quota, else login or the Prime page.
export function usePrimeToolNavigation() {
  const navigation = useAppNavigation();
  const { ensureFeatureAccess } = usePrimeFeatureAccess();

  const openBulkCopyAddresses = useCallback(
    async ({
      walletId,
      networkId: activeNetworkId,
      isContextValid,
    }: IPrimeToolParams) => {
      const networkId = networkUtils.toNetworkIdFallback({
        networkId: activeNetworkId,
        allNetworkFallbackToBtc: true,
      });
      if (!networkId) return;
      const access = await ensureFeatureAccess({
        featureId: EPrimeFeatures.BulkCopyAddresses,
        networkId: activeNetworkId,
        isContextValid,
        extPopup: {
          mode: 'pendingAction',
          action: {
            type: EPrimeFreeTrialPendingActionType.BulkCopyAddresses,
            walletId,
            networkId,
          },
        },
      });
      if (!access.granted) return;
      navigation.pushModal(EModalRoutes.BulkCopyAddressesModal, {
        screen: EModalBulkCopyAddressesRoutes.BulkCopyAddressesModal,
        params: { walletId, networkId },
      });
    },
    [ensureFeatureAccess, navigation],
  );

  const openAddressRiskCheck = useCallback(
    async ({
      networkId,
      isContextValid,
    }: Omit<IPrimeToolParams, 'walletId'>) => {
      const access = await ensureFeatureAccess({
        featureId: EPrimeFeatures.AddressRiskCheck,
        networkId,
        loginOnly: true,
        isContextValid,
        extPopup: {
          mode: 'pendingAction',
          action: {
            type: EPrimeFreeTrialPendingActionType.AddressRiskCheck,
            networkId,
          },
        },
      });
      if (!access.granted) return;
      navigation.pushModal(EModalRoutes.AddressRiskCheckModal, {
        screen: EModalAddressRiskCheckRoutes.AddressRiskCheckInput,
        params: { networkId },
      });
    },
    [ensureFeatureAccess, navigation],
  );

  return { openBulkCopyAddresses, openAddressRiskCheck };
}
