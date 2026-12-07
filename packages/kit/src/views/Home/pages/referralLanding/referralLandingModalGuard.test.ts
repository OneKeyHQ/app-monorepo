import type { IAppNavigation } from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  type IReferralBlockingOverlayContinueParams,
  showReferralBlockingOverlayToast,
} from '@onekeyhq/kit/src/routes/config/deeplink/referralLandingOverlayGuard';
import { showAcceptInviteDialog } from '@onekeyhq/kit/src/views/ReferFriends/components/AcceptInviteDialog';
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
  });

  afterEach(() => {
    appGlobals.$navigationRef = originalNavigationRef;
  });

  it('opens the accept-invite dialog immediately when no overlay blocks it', () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
    const navigation = createNavigation();

    const blocked = openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      navigation: asAppNavigation(navigation),
      shouldContinue: () => true,
    });

    expect(blocked).toBe(false);
    expect(mockedShowAcceptInviteDialog).toHaveBeenCalledWith({
      referralCode: 'R7EKUT',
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

    const blocked = openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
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
    });
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: ETabHomeRoutes.TabHome }],
    });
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

    const blocked = openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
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

  it('does not open the accept-invite dialog after unmount', () => {
    mockedShowReferralBlockingOverlayToast.mockReturnValue(false);
    const navigation = createNavigation();

    const blocked = openReferralAcceptInviteWithGuard({
      code: 'R7EKUT',
      navigation: asAppNavigation(navigation),
      shouldContinue: () => false,
    });

    expect(blocked).toBe(true);
    expect(mockedShowReferralBlockingOverlayToast).not.toHaveBeenCalled();
    expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
    expect(navigation.reset).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'unmounted before the toast action continues',
      shouldContinueModal: () => false,
      shouldContinueToast: () => true,
    },
    {
      name: 'the referral request is stale',
      shouldContinueModal: () => true,
      shouldContinueToast: () => false,
    },
  ])(
    'does not open the accept-invite dialog when $name',
    async ({ shouldContinueModal, shouldContinueToast }) => {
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

      openReferralAcceptInviteWithGuard({
        code: 'R7EKUT',
        navigation: asAppNavigation(navigation),
        shouldContinue: shouldContinueModal,
      });

      await continueBinding?.({ shouldContinue: shouldContinueToast });

      expect(mockedShowAcceptInviteDialog).not.toHaveBeenCalled();
      expect(navigation.reset).not.toHaveBeenCalled();
    },
  );
});
