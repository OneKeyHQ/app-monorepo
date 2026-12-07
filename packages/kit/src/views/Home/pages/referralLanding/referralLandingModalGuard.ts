import { CommonActions } from '@react-navigation/native';

import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { showReferralBlockingOverlayToast } from '@onekeyhq/kit/src/routes/config/deeplink/referralLandingOverlayGuard';
import { showAcceptInviteDialog } from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  ERootRoutes,
  ETabHomeRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

type IReferralNavigationRoute = {
  key?: string;
  name: string;
  params?: unknown;
  state?: IReferralNavigationState;
};

type IReferralNavigationState = {
  index?: number;
  routes: IReferralNavigationRoute[];
  [key: string]: unknown;
};

function resetReferralLandingHomeRoute(route: IReferralNavigationRoute) {
  if (route.name !== ETabRoutes.Home || !route.state) {
    return route;
  }

  const tabHomeRoute = route.state.routes.find(
    (item) => item.name === ETabHomeRoutes.TabHome,
  );
  if (!tabHomeRoute) {
    return route;
  }

  return {
    ...route,
    state: {
      ...route.state,
      index: 0,
      routes: [tabHomeRoute],
    },
  };
}

function resetReferralLandingMainRoute(route: IReferralNavigationRoute) {
  if (route.name !== ERootRoutes.Main || !route.state) {
    return route;
  }

  return {
    ...route,
    state: {
      ...route.state,
      routes: route.state.routes.map(resetReferralLandingHomeRoute),
    },
  };
}

// Drops the landing route from the Home stack through root navigation: once
// the blocking overlays are closed, the landing page's own navigation may be
// stale.
function resetReferralLandingFromRootNavigation() {
  const rootNavigation = appGlobals.$navigationRef?.current;
  const rootState = rootNavigation?.getRootState() as
    | IReferralNavigationState
    | undefined;
  if (!rootNavigation || !rootState) {
    return false;
  }

  if (!rootState.routes.some((route) => route.name === ERootRoutes.Main)) {
    return false;
  }

  rootNavigation.dispatch(
    CommonActions.reset({
      ...rootState,
      routes: rootState.routes.map(resetReferralLandingMainRoute),
    } as Parameters<typeof CommonActions.reset>[0]),
  );
  return true;
}

export function openReferralAcceptInviteWithGuard({
  code,
  navigation,
  shouldContinue,
}: {
  code: string | undefined;
  navigation: IAppNavigation;
  shouldContinue: () => boolean;
}) {
  const openAcceptInviteDialog = ({
    resetLanding,
  }: {
    resetLanding: () => void;
  }) => {
    if (!shouldContinue() || !code) {
      return;
    }
    resetLanding();
    showAcceptInviteDialog({ referralCode: code });
  };
  const resetLandingWithLocalNavigation = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: ETabHomeRoutes.TabHome }],
    });
  };

  if (!shouldContinue()) {
    return true;
  }

  if (
    showReferralBlockingOverlayToast({
      shouldContinue,
      onContinue: ({ shouldContinue: shouldContinueToast }) => {
        if (!shouldContinueToast()) {
          return;
        }
        openAcceptInviteDialog({
          resetLanding: () => {
            if (!resetReferralLandingFromRootNavigation()) {
              resetLandingWithLocalNavigation();
            }
          },
        });
      },
    })
  ) {
    return true;
  }

  openAcceptInviteDialog({ resetLanding: resetLandingWithLocalNavigation });
  return false;
}
