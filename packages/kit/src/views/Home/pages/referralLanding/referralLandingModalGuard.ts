import { CommonActions } from '@react-navigation/native';

import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { showReferralBlockingOverlayToast } from '@onekeyhq/kit/src/routes/config/deeplink/referralLandingOverlayGuard';
import {
  prefetchAcceptInvite,
  showAcceptInviteDialog,
  takeAcceptInvitePrefetch,
} from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog';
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

// The "close the current popup" toast can wait up to an hour. A rate read
// longer ago than this may since have been paused, so it is read again.
const DEFERRED_PREFETCH_MAX_AGE_MS = 60_000;

// Resolves `true` when the dialog was not opened right away (stale
// request, or an open overlay put the decision in a toast).
export async function openReferralAcceptInviteWithGuard({
  code,
  isPerpsInvite,
  navigation,
  shouldContinue,
}: {
  code: string | undefined;
  // The link opened Perps: accepting also stores the code for Perps.
  isPerpsInvite: boolean;
  navigation: IAppNavigation;
  shouldContinue: () => boolean;
}): Promise<boolean> {
  if (!shouldContinue() || !code) {
    return true;
  }
  // Read the header data before anything else: the overlay check below must
  // see the screen as it is when the dialog would appear, and leaving the
  // landing page (the reset) unmounts the request that may continue.
  const prefetched = await takeAcceptInvitePrefetch(code);
  const prefetchedAt = Date.now();
  if (!shouldContinue()) {
    return true;
  }

  const openAcceptInviteDialog = ({
    resetLanding,
    header = prefetched,
  }: {
    resetLanding: () => void;
    header?: typeof prefetched;
  }) => {
    resetLanding();
    showAcceptInviteDialog({
      referralCode: code,
      isPerpsInvite,
      prefetched: header,
    });
  };
  const resetLandingWithLocalNavigation = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: ETabHomeRoutes.TabHome }],
    });
  };

  // Puts the decision in a toast while an overlay is open; `false` when none is.
  const deferUntilOverlaysClosed = (): boolean =>
    showReferralBlockingOverlayToast({
      shouldContinue,
      onContinue: async ({ shouldContinue: shouldContinueToast }) => {
        if (!shouldContinueToast() || !shouldContinue()) {
          return;
        }
        const isStale =
          Date.now() - prefetchedAt > DEFERRED_PREFETCH_MAX_AGE_MS;
        const header = isStale
          ? await takeAcceptInvitePrefetch(code)
          : prefetched;
        if (!shouldContinueToast() || !shouldContinue()) {
          return;
        }
        // The read takes a moment: an overlay opened meanwhile asks again
        // rather than having the dialog open on top of it.
        if (isStale && deferUntilOverlaysClosed()) {
          return;
        }
        openAcceptInviteDialog({
          header,
          resetLanding: () => {
            if (!resetReferralLandingFromRootNavigation()) {
              resetLandingWithLocalNavigation();
            }
          },
        });
      },
    });

  if (deferUntilOverlaysClosed()) {
    return true;
  }

  openAcceptInviteDialog({ resetLanding: resetLandingWithLocalNavigation });
  return false;
}

// Starts reading the dialog's header data while the landing page switches
// tabs, so the dialog opens with it in hand.
export function prefetchReferralAcceptInvite(code: string | undefined) {
  if (code) {
    void prefetchAcceptInvite(code);
  }
}
