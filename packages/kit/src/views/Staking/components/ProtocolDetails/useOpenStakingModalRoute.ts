import { useCallback, useContext } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';

import { EarnSheetPageContext } from '../../../Earn/pages/EarnRouter/phone/earnSheetPageContext';

// A staking modal screen with its own params
export type IStakingModalRoute = {
  [S in keyof IModalStakingParamList]: {
    screen: S;
    params: IModalStakingParamList[S];
  };
}[keyof IModalStakingParamList];

/**
 * Opens a staking screen from a vault page. In the Earn panel's sheet (P490)
 * the page already sits on the staking modal's stack: the screen is pushed
 * there, Back returning to the page, where a modal of its own would stand
 * over the panel
 */
export function useOpenStakingModalRoute() {
  const appNavigation = useAppNavigation();
  const isInEarnSheet = useContext(EarnSheetPageContext);
  return useCallback(
    (route: IStakingModalRoute) => {
      if (isInEarnSheet) {
        // The stack's params are untyped here: the screen goes in as the
        // string it is, so the union of screens doesn't distribute
        const screen: string = route.screen;
        appNavigation.push(screen, route.params);
        return;
      }
      appNavigation.pushModal(EModalRoutes.StakingModal, route);
    },
    [appNavigation, isInEarnSheet],
  );
}
