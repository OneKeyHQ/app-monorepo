import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  type IReferralBlockingOverlayContinueParams,
  showReferralBlockingOverlayToast,
} from '@onekeyhq/kit/src/routes/config/deeplink/referralLandingOverlayGuard';
import {
  showAcceptInviteDialog,
  takeAcceptInvitePrefetch,
} from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  ERootRoutes,
  ETabHomeRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { openReferralAcceptInviteWithGuard } from './referralLandingModalGuard';

jest.mock(
  '@onekeyhq/kit/src/routes/config/deeplink/referralLandingOverlayGuard',
  () => ({
    showReferralBlockingOverlayToast: jest.fn(),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog',
  () => ({
    showAcceptInviteDialog: jest.fn(),
    prefetchAcceptInvite: jest.fn(),
    takeAcceptInvitePrefetch: jest.fn(),
  }),
);

jest.mock('@react-navigation/native', () => ({
  CommonActions: {
    reset: jest.fn((payload) => ({
      payload,
      type: 'RESET',
    })),
  },
}));

const PREFETCHED = {
  lookup: { validity: 'valid' as const, profile: null },
  postConfig: undefined,
};
const mockedTakeAcceptInvitePrefetch =
  takeAcceptInvitePrefetch as jest.MockedFunction<
    typeof takeAcceptInvitePrefetch
  >;
const flushPromises = () => new Promise((resolve) => setImmediate(resolve));
const mockedShowAcceptInviteDialog =
  showAcceptInviteDialog as jest.MockedFunction<typeof showAcceptInviteDialog>;
const mockedShowReferralBlockingOverlayToast =
  showReferralBlockingOverlayToast as jest.MockedFunction<
    typeof showReferralBlockingOverlayToast
  >;

type IReferralModalNavigationMock = Pick<IAppNavigation, 'reset'>;
type IRootNavigationRouteMock = {
  key?: string;
  name: string;
  params?: Record<string, unknown>;
  state?: IRootNavigationStateMock;
};
type IRootNavigationStateMock = {
  key: string;
  type: string;
  index: number;
  routeNames: string[];
  routes: IRootNavigationRouteMock[];
  stale: false;
};
type IRootNavigationRefMock = {
  current: {
    dispatch: jest.Mock;
    getRootState: jest.MockedFunction<() => IRootNavigationStateMock>;
  };
};
type IResetActionMock = {
  type: string;
  payload?: {
    index?: number;
    routes?: IRootNavigationRouteMock[];
  };
};

function createNavigation(): IReferralModalNavigationMock {
  return {
    reset: jest.fn(),
  };
}

function asAppNavigation(navigation: IReferralModalNavigationMock) {
  return navigation as IAppNavigation;
}

function createRootNavigationRef(
  rootState: IRootNavigationStateMock,
): IRootNavigationRefMock {
  return {
    current: {
      dispatch: jest.fn(),
      getRootState: jest.fn(() => rootState),
    },
  };
}

function createRootStateWithReferralLanding(): IRootNavigationStateMock {
  return {
    key: 'root-stack',
    type: 'stack',
    index: 0,
    routeNames: [ERootRoutes.Main, ERootRoutes.Modal],
    stale: false,
    routes: [
      {
        key: 'main-route',
        name: ERootRoutes.Main,
        state: {
          key: 'tab-state',
          type: 'tab',
          index: 1,
          routeNames: [ETabRoutes.Home, ETabRoutes.Perp],
          stale: false,
          routes: [
            {
              key: 'home-tab',
              name: ETabRoutes.Home,
              state: {
                key: 'home-stack',
                type: 'stack',
                index: 1,
                routeNames: [
                  ETabHomeRoutes.TabHome,
                  ETabHomeRoutes.TabHomeReferralLanding,
                ],
                stale: false,
                routes: [
                  {
                    key: 'tab-home',
                    name: ETabHomeRoutes.TabHome,
                  },
                  {
                    key: 'referral-landing',
                    name: ETabHomeRoutes.TabHomeReferralLanding,
                    params: {
                      code: 'R7EKUT',
                      page: 'perps',
                    },
                  },
                ],
              },
            },
            {
              key: 'perp-tab',
              name: ETabRoutes.Perp,
            },
          ],
        },
      },
    ],
  };
}

describe('openReferralAcceptInviteWithGuard', () => {
  const originalNavigationRef = appGlobals.$navigationRef;

  beforeEach(() => {
    appGlobals.$navigationRef =
      undefined as unknown as typeof appGlobals.$navigationRef;
    mockedShowReferralBlockingOverlayToast.mockReset();
    mockedShowAcceptInviteDialog.mockReset();
    mockedTakeAcceptInvitePrefetch.mockReset();
    mockedTakeAcceptInvitePrefetch.mockResolvedValue(PREFETCHED);
  });

  afterEach(() => {
    appGlobals.$navigationRef = originalNavigationRef;
  });

  it('opens the accept-invite dialog immediately when no overlay blocks it', async () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
    const navigation = createNavigation();

    const blocked = await openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: true,
      navigation: asAppNavigation(navigation),
      shouldContinue: () => true,
    });

    expect(blocked).toBe(false);
    expect(mockedTakeAcceptInvitePrefetch).toHaveBeenCalledWith('R7EKUT');
    expect(mockedShowAcceptInviteDialog).toHaveBeenCalledWith({
      referralCode: 'R7EKUT',
      isPerpsInvite: true,
      prefetched: PREFETCHED,
    });
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: ETabHomeRoutes.TabHome }],
    });
  });

  it('waits for the toast action before opening the accept-invite dialog', async () => {
    let continueBinding:
      | ((
          params: IReferralBlockingOverlayContinueParams,
        ) => void | Promise<void>)
      | undefined;
    mockedShowReferralBlockingOverlayToast.mockImplementation(
      ({ onContinue }) => {
        continueBinding = onContinue;
        return true;
      },
    );
    const navigation = createNavigation();

    const blocked = await openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: false,
      navigation: asAppNavigation(navigation),
      shouldContinue: () => true,
    });

    expect(blocked).toBe(true);
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
    expect(navigation.reset).not.toHaveBeenCalled();
    const toastGuardParams =
      mockedShowReferralBlockingOverlayToast.mock.calls[0]?.[0];
    expect(toastGuardParams?.shouldContinue?.()).toBe(true);

    await continueBinding?.({ shouldContinue: () => true });

    expect(mockedShowAcceptInviteDialog).toHaveBeenCalledWith({
      referralCode: 'R7EKUT',
      isPerpsInvite: false,
      prefetched: PREFETCHED,
    });
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: ETabHomeRoutes.TabHome }],
    });
  });

  // OK-68798: the toast can wait an hour; a rate read that long ago may
  // since have been paused, so the dialog reads it again.
  it('reads the header again when the toast action comes much later', async () => {
    let continueBinding:
      | ((
          params: IReferralBlockingOverlayContinueParams,
        ) => void | Promise<void>)
      | undefined;
    mockedShowReferralBlockingOverlayToast.mockImplementation(
      ({ onContinue }) => {
        continueBinding = onContinue;
        return true;
      },
    );
    const fresh = {
      lookup: { validity: 'unknown' as const, profile: null },
      postConfig: undefined,
    };
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      await openReferralAcceptInviteWithGuard({
        code: 'R7EKUT',
        isPerpsInvite: true,
        navigation: asAppNavigation(createNavigation()),
        shouldContinue: () => true,
      });
      mockedTakeAcceptInvitePrefetch.mockResolvedValue(fresh);
      mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
      now.mockReturnValue(1000 + 61_000);

      await continueBinding?.({ shouldContinue: () => true });
    } finally {
      now.mockRestore();
    }

    expect(mockedTakeAcceptInvitePrefetch).toHaveBeenCalledTimes(2);
    expect(mockedShowAcceptInviteDialog).toHaveBeenCalledWith({
      referralCode: 'R7EKUT',
      isPerpsInvite: true,
      prefetched: fresh,
    });
  });

  it('asks again when an overlay opened while the header was read again', async () => {
    let continueBinding:
      | ((
          params: IReferralBlockingOverlayContinueParams,
        ) => void | Promise<void>)
      | undefined;
    mockedShowReferralBlockingOverlayToast.mockImplementation(
      ({ onContinue }) => {
        continueBinding = onContinue;
        return true;
      },
    );
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      await openReferralAcceptInviteWithGuard({
        code: 'R7EKUT',
        isPerpsInvite: true,
        navigation: asAppNavigation(createNavigation()),
        shouldContinue: () => true,
      });
      now.mockReturnValue(1000 + 61_000);

      await continueBinding?.({ shouldContinue: () => true });
    } finally {
      now.mockRestore();
    }

    expect(mockedShowReferralBlockingOverlayToast).toHaveBeenCalledTimes(2);
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
  });

  it('uses root navigation after closing overlays instead of stale local navigation', async () => {
    let continueBinding:
      | ((
          params: IReferralBlockingOverlayContinueParams,
        ) => void | Promise<void>)
      | undefined;
    mockedShowReferralBlockingOverlayToast.mockImplementation(
      ({ onContinue }) => {
        continueBinding = onContinue;
        return true;
      },
    );
    const staleNavigation = createNavigation();
    const rootNavigationRef = createRootNavigationRef(
      createRootStateWithReferralLanding(),
    );
    appGlobals.$navigationRef =
      rootNavigationRef as unknown as typeof appGlobals.$navigationRef;

    const blocked = await openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: true,
      navigation: asAppNavigation(staleNavigation),
      shouldContinue: () => true,
    });

    expect(blocked).toBe(true);
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
    expect(staleNavigation.reset).not.toHaveBeenCalled();

    await continueBinding?.({ shouldContinue: () => true });

    expect(staleNavigation.reset).not.toHaveBeenCalled();
    expect(rootNavigationRef.current.dispatch).toHaveBeenCalledTimes(1);
    expect(mockedShowAcceptInviteDialog).toHaveBeenCalledWith({
      referralCode: 'R7EKUT',
      isPerpsInvite: true,
      prefetched: PREFETCHED,
    });

    const resetAction = rootNavigationRef.current.dispatch.mock
      .calls[0]?.[0] as IResetActionMock;
    expect(resetAction?.type).toBe('RESET');
    expect(resetAction?.payload?.routes).toHaveLength(1);
    const homeRoute = resetAction?.payload?.routes?.[0].state?.routes.find(
      (route) => route.name === ETabRoutes.Home,
    );
    expect(homeRoute?.state?.index).toBe(0);
    expect(homeRoute?.state?.routes).toEqual([
      {
        key: 'tab-home',
        name: ETabHomeRoutes.TabHome,
      },
    ]);
  });

  it('checks for blocking overlays only after the header data is read', async () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(true);
    let resolvePrefetch: (value: typeof PREFETCHED) => void = () => {};
    mockedTakeAcceptInvitePrefetch.mockReturnValue(
      new Promise((resolve) => {
        resolvePrefetch = resolve;
      }),
    );
    const navigation = createNavigation();

    const result = openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: true,
      navigation: asAppNavigation(navigation),
      shouldContinue: () => true,
    });
    await flushPromises();
    expect(mockedShowReferralBlockingOverlayToast).not.toHaveBeenCalled();

    resolvePrefetch(PREFETCHED);
    await expect(result).resolves.toBe(true);
    expect(mockedShowReferralBlockingOverlayToast).toHaveBeenCalledTimes(1);
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
  });

  it('stays on the landing page when the request goes stale while reading', async () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
    const navigation = createNavigation();
    let isActive = true;
    mockedTakeAcceptInvitePrefetch.mockImplementation(async () => {
      isActive = false;
      return PREFETCHED;
    });

    await openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: true,
      navigation: asAppNavigation(navigation),
      shouldContinue: () => isActive,
    });
    await flushPromises();

    expect(navigation.reset).not.toHaveBeenCalled();
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
  });

  it('does not open the accept-invite dialog after unmount', async () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
    const navigation = createNavigation();

    const blocked = await openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      isPerpsInvite: true,
      navigation: asAppNavigation(navigation),
      shouldContinue: () => false,
    });

    expect(blocked).toBe(true);
    expect(mockedTakeAcceptInvitePrefetch).not.toHaveBeenCalled();
    expect(mockedShowReferralBlockingOverlayToast).not.toHaveBeenCalled();
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
    expect(navigation.reset).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'the landing page unmounted before the toast action',
      unmountLanding: true,
      shouldContinueToast: () => true,
    },
    {
      name: 'the toast is stale',
      unmountLanding: false,
      shouldContinueToast: () => false,
    },
  ])(
    'does not open the accept-invite dialog when $name',
    async ({ unmountLanding, shouldContinueToast }) => {
      let continueBinding:
        | ((
            params: IReferralBlockingOverlayContinueParams,
          ) => void | Promise<void>)
        | undefined;
      mockedShowReferralBlockingOverlayToast.mockImplementation(
        ({ onContinue }) => {
          continueBinding = onContinue;
          return true;
        },
      );
      const navigation = createNavigation();
      let isLandingMounted = true;

      await openReferralAcceptInviteWithGuard({
        code: 'R7EKUT',
        isPerpsInvite: true,
        navigation: asAppNavigation(navigation),
        shouldContinue: () => isLandingMounted,
      });
      expect(continueBinding).toBeDefined();

      if (unmountLanding) {
        isLandingMounted = false;
      }
      await continueBinding?.({ shouldContinue: shouldContinueToast });
      await flushPromises();

      expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
      expect(navigation.reset).not.toHaveBeenCalled();
    },
  );
});
