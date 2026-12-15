/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { ETabRoutes } from '@onekeyhq/shared/src/routes';

import { useTabRouterConfig } from './router';

const mockGoBack = jest.fn<void, [unknown]>();
const mockIsCurrentlyInUrlAccountPage = jest.fn<boolean, []>(() => false);
const mockDispatch = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    current: {
      dispatch: (arg: unknown) => {
        mockDispatch(arg);
      },
    },
  },
  useMedia: () => ({ md: false }),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: true,
    isWeb: false,
    isExtension: false,
    isNative: false,
    isWebDappMode: false,
    isExtensionUiPopup: false,
    isExtensionUiSidePanel: false,
    isDev: false,
  },
}));

jest.mock('../../hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: true, perpTabShowWeb: false }),
}));

jest.mock(
  '../../views/DeviceManagement/hooks/useDeviceManagerModalStyle',
  () => ({
    useDeviceManagerModalStyle: () => ({ isModalStack: false }),
  }),
);

jest.mock('../../views/Home/router', () => ({ homeRouters: [] }));
jest.mock('../../views/Perp/router', () => ({ perpRouters: [] }));
jest.mock('../../views/PerpTrade/router', () => ({ perpTradeRouters: [] }));
jest.mock(
  '../../views/Market/MarketTabLayout/MarketTabNavigatorLayout',
  () => ({
    MarketTabNavigatorLayout: () => null,
  }),
);
jest.mock('../../views/Perp/PerpTabLayout/PerpTabNavigatorLayout', () => ({
  PerpTabNavigatorLayout: () => null,
}));
jest.mock('./DeviceManagement/router', () => ({ deviceManagementRouters: [] }));
jest.mock('./Discovery/router', () => ({ discoveryRouters: [] }));
jest.mock('./Earn/router', () => ({ earnRouters: [] }));
jest.mock('./Marktet/router', () => ({ marketRouters: [] }));
jest.mock('./MultiTabBrowser/router', () => ({ multiTabBrowserRouters: [] }));
jest.mock('./ReferFriends/router', () => ({ referFriendsRouters: [] }));
jest.mock('./Swap/router', () => ({ swapRouters: [] }));

jest.mock('../../views/Home/pages/urlAccount/urlAccountUtils', () => ({
  isCurrentlyInUrlAccountPage: () => mockIsCurrentlyInUrlAccountPage(),
  urlAccountNavigation: {
    goBack: (arg: unknown) => {
      mockGoBack(arg);
    },
  },
}));

describe('Home tab onPressWhenSelected on desktop', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('navigates back from URL Account page when Home tab is pressed while selected', () => {
    mockIsCurrentlyInUrlAccountPage.mockReturnValue(true);
    const { result } = renderHook(() => useTabRouterConfig());
    const homeTab = result.current.find((tab) => tab.name === ETabRoutes.Home);

    expect(homeTab?.onPressWhenSelected).toBeDefined();
    homeTab?.onPressWhenSelected?.();

    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch navigation when already on regular Home or non-URL subroutes', () => {
    mockIsCurrentlyInUrlAccountPage.mockReturnValue(false);
    const { result } = renderHook(() => useTabRouterConfig());
    const homeTab = result.current.find((tab) => tab.name === ETabRoutes.Home);

    homeTab?.onPressWhenSelected?.();

    expect(mockGoBack).not.toHaveBeenCalled();
  });
});
