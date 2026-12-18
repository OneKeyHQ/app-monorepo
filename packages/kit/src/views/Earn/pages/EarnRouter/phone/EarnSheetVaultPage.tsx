import { useEffect, useMemo } from 'react';

import { useIsFocused, useNavigation } from '@react-navigation/core';

import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { ETabEarnRoutes } from '@onekeyhq/shared/src/routes';
import type {
  EModalStakingRoutes,
  IModalStakingParamList,
  ITabEarnParamList,
} from '@onekeyhq/shared/src/routes';

import { useIsEarnPhoneSheet } from '../../../earnPhoneRollout';
import EarnProtocolDetailsPage from '../../EarnProtocolDetails';

import { EarnSheetPageContext } from './earnSheetPageContext';

import type { RouteProp } from '@react-navigation/core';

// A vault's page pushed in the Earn panel (P490), as the strip under the form
// opens it: the panel stays under it, so Back returns to the form with what
// was typed
function EarnSheetVaultPage() {
  // The page's own stack, under the panel's modal: Back here is the form
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  // A web window widened past 768 px leaves the phone panel, and the
  // desktop panel has no page in it: the page gives the form back rather
  // than switch to its wide layout, which has a deposit form of its own
  const isPhoneSheet = useIsEarnPhoneSheet();
  const leavesPanel = !isPhoneSheet && navigation.canGoBack();
  useEffect(() => {
    if (leavesPanel && isFocused) {
      navigation.goBack();
    }
  }, [isFocused, leavesPanel, navigation]);
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnSheetVaultDetails
  >();
  const vaultRoute = useMemo<
    RouteProp<ITabEarnParamList, ETabEarnRoutes.EarnProtocolDetails>
  >(
    () => ({
      key: route.key,
      name: ETabEarnRoutes.EarnProtocolDetails,
      params: route.params,
    }),
    [route.key, route.params],
  );
  if (leavesPanel) {
    return null;
  }
  return (
    <EarnSheetPageContext.Provider value>
      <EarnProtocolDetailsPage route={vaultRoute} />
    </EarnSheetPageContext.Provider>
  );
}

export default EarnSheetVaultPage;
