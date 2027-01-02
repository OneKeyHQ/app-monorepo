import { useCallback } from 'react';

import { StackActions } from '@react-navigation/native';

import { rootNavigationRef } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EPrimePages } from '@onekeyhq/shared/src/routes/prime';
import type { IPrimeDashboardFreeTrialReason } from '@onekeyhq/shared/src/routes/prime';
import type { IPrimeFreeTrialFeatureId } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

// On iOS a full-screen modal opens under any modal that is already open, so
// the dashboard has to open as a modal there too.
function getRootKeyIfModalOpenOnIOS() {
  if (!platformEnv.isNativeIOS) {
    return undefined;
  }
  const rootState = rootNavigationRef.current?.getRootState();
  return rootState?.routes.some(({ name }) => name === ERootRoutes.Modal)
    ? rootState.key
    : undefined;
}

// Opening the Prime dashboard from the free-trial feedback. Needs no auth
// provider, so the remaining-uses hint can use it inside dialogs.
export function usePrimeFreeTrialUpgrade() {
  const navigation = useAppNavigation();

  const openPrimeDashboard = useCallback(
    ({
      featureId,
      networkId,
      freeTrialReason,
      afterPageExit,
    }: {
      featureId: IPrimeFreeTrialFeatureId;
      networkId?: string;
      freeTrialReason?: IPrimeDashboardFreeTrialReason;
      // The calling page was just closed: its navigation object may no
      // longer resolve the root stack, so navigate from the root ref.
      afterPageExit?: boolean;
    }) => {
      const params = {
        fromFeature: featureId,
        networkId,
        freeTrialReason,
      };
      const modalParams = { screen: EPrimePages.PrimeDashboard, params };
      const rootKey = getRootKeyIfModalOpenOnIOS();
      if (afterPageExit) {
        const rootParams = {
          screen: EModalRoutes.PrimeModal,
          params: modalParams,
        };
        if (rootKey) {
          // Pushed, not navigated to: closing it returns to the open modal.
          rootNavigationRef.current?.dispatch({
            ...StackActions.push(ERootRoutes.Modal, rootParams),
            target: rootKey,
          });
          return;
        }
        rootNavigationRef.current?.navigate(
          ERootRoutes.iOSFullScreen,
          rootParams,
        );
        return;
      }
      if (rootKey) {
        navigation.pushModal(EModalRoutes.PrimeModal, modalParams);
        return;
      }
      navigation.pushFullModal(EModalRoutes.PrimeModal, modalParams);
    },
    [navigation],
  );

  // "Get Prime" of a rejection toast that stays on its page (translate, a
  // quota held by an earlier use, details not eligible).
  const getPrime = useCallback(
    ({
      featureId,
      networkId,
      afterPageExit,
      freeTrialReason = 'exhausted',
    }: {
      featureId: IPrimeFreeTrialFeatureId;
      networkId?: string;
      afterPageExit?: boolean;
      freeTrialReason?: 'exhausted' | 'notOpen';
    }) => {
      defaultLogger.prime.subscription.primeFreeTrialUpgradeClick({
        featureName: featureId,
        featureId,
      });
      openPrimeDashboard({
        featureId,
        networkId,
        freeTrialReason,
        afterPageExit,
      });
    },
    [openPrimeDashboard],
  );

  return { openPrimeDashboard, getPrime };
}
