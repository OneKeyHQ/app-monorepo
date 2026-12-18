/** @jest-environment jsdom */

import type { ComponentProps } from 'react';
import { useEffect } from 'react';

import { act, render } from '@testing-library/react';

import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';
import { isTabBarHiddenByRequest } from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import {
  finishMarketDetailTabBarTransition,
  prepareMarketDetailTabBarTransition,
} from '../utils/marketDetailNavigation';

import { createMarketDetailV2Route } from './MarketDetailV2Route';

type IRouteProps = ComponentProps<ReturnType<typeof createMarketDetailV2Route>>;

const mockLazyMounts = { mounted: 0, unmounted: 0 };
const mockDirectMounts = { mounted: 0, unmounted: 0 };
const mockNavigation = {
  isFocused: () => true,
  addListener: () => () => undefined,
};
let mockPreloadedComponent:
  | ((props: {
      route: { params: { tokenAddress: string } };
    }) => React.ReactNode)
  | undefined;

jest.mock('../../../components/LazyLoadPage', () => ({
  LazyLoadPageBackdrop: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="page-backdrop">{children}</div>
  ),
  LazyLoadPage: () =>
    function MockLazyRoute(props: {
      route: { params: { tokenAddress: string } };
    }) {
      useEffect(() => {
        mockLazyMounts.mounted += 1;
        return () => {
          mockLazyMounts.unmounted += 1;
        };
      }, []);
      return (
        <div data-testid="lazy-route">{props.route.params?.tokenAddress}</div>
      );
    },
}));

jest.mock('./utils/marketDetailPagePreload', () => ({
  getPreloadedMarketDetailV2Shell: () =>
    mockPreloadedComponent ? { default: mockPreloadedComponent } : undefined,
  loadMarketDetailV2Shell: jest.fn(),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));

jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => false,
  rootNavigationRef: {
    get current() {
      return mockNavigation;
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  getRootRoutersLength: () => 1,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: true,
    isWeb: false,
    isNative: false,
  },
}));

const mockedPlatformEnv = platformEnv as typeof platformEnv & {
  isDesktop: boolean;
  isWeb: boolean;
  isNative: boolean;
};

function MockDirectRoute(props: {
  route: { params: { tokenAddress: string } };
}) {
  useEffect(() => {
    mockDirectMounts.mounted += 1;
    return () => {
      mockDirectMounts.unmounted += 1;
    };
  }, []);
  return (
    <div data-testid="direct-route">{props.route.params.tokenAddress}</div>
  );
}

function buildRouteProps(
  tokenAddress: string,
  params?: Partial<IRouteProps['route']['params']>,
): IRouteProps {
  return {
    navigation: {} as IRouteProps['navigation'],
    route: {
      key: 'market-detail',
      name: ETabMarketRoutes.MarketDetailV2,
      params: { network: 'eth', tokenAddress, ...params },
    },
  };
}

describe('createMarketDetailV2Route', () => {
  beforeEach(() => {
    mockLazyMounts.mounted = 0;
    mockLazyMounts.unmounted = 0;
    mockDirectMounts.mounted = 0;
    mockDirectMounts.unmounted = 0;
    mockPreloadedComponent = undefined;
    mockedPlatformEnv.isDesktop = true;
    mockedPlatformEnv.isWeb = false;
    mockedPlatformEnv.isNative = false;
    Object.assign(mockedPlatformEnv, {
      isNativeIOS: false,
      isNativeAndroid: false,
    });
  });

  it('keeps a cold-loaded route mounted after preload finishes', () => {
    const MarketDetailRoute = createMarketDetailV2Route();
    const view = render(<MarketDetailRoute {...buildRouteProps('first')} />);

    mockPreloadedComponent = MockDirectRoute;
    view.rerender(<MarketDetailRoute {...buildRouteProps('second')} />);

    expect(view.getByTestId('lazy-route').textContent).toBe('second');
    expect(view.queryByTestId('direct-route')).toBeNull();
    expect(mockLazyMounts).toEqual({ mounted: 1, unmounted: 0 });
    expect(mockDirectMounts).toEqual({ mounted: 0, unmounted: 0 });
  });

  it('uses the direct component when preload finished before first render', () => {
    mockPreloadedComponent = MockDirectRoute;
    const MarketDetailRoute = createMarketDetailV2Route();
    const view = render(<MarketDetailRoute {...buildRouteProps('ready')} />);

    expect(view.getByTestId('direct-route').textContent).toBe('ready');
    expect(view.queryByTestId('lazy-route')).toBeNull();
    expect(mockDirectMounts).toEqual({ mounted: 1, unmounted: 0 });
  });

  it('keeps the Android tab bar hidden while a cold route outlasts the transition timeout', () => {
    jest.useFakeTimers();
    Object.assign(mockedPlatformEnv, {
      isDesktop: false,
      isNative: true,
      isNativeAndroid: true,
    });
    const MarketDetailRoute = createMarketDetailV2Route();
    try {
      prepareMarketDetailTabBarTransition();
      expect(isTabBarHiddenByRequest()).toBe(true);

      const view = render(
        <MarketDetailRoute
          {...buildRouteProps('cold', { from: EEnterWay.MarketList })}
        />,
      );
      expect(view.getByTestId('lazy-route')).toBeDefined();

      act(() => {
        jest.advanceTimersByTime(2000);
      });
      expect(isTabBarHiddenByRequest()).toBe(true);

      view.unmount();
      expect(isTabBarHiddenByRequest()).toBe(false);
    } finally {
      finishMarketDetailTabBarTransition();
      jest.useRealTimers();
    }
  });

  it.each(['iOS', 'Android'])(
    'keeps a cold-loaded list detail on %s mounted after its params change',
    (platform) => {
      Object.assign(mockedPlatformEnv, {
        isDesktop: false,
        isNative: true,
        isNativeIOS: platform === 'iOS',
        isNativeAndroid: platform === 'Android',
      });
      const MarketDetailRoute = createMarketDetailV2Route();
      const view = render(
        <MarketDetailRoute
          {...buildRouteProps('first', { from: EEnterWay.MarketList })}
        />,
      );

      mockPreloadedComponent = MockDirectRoute;
      view.rerender(
        <MarketDetailRoute
          {...buildRouteProps('second', { from: EEnterWay.DetailSwitch })}
        />,
      );

      expect(view.getByTestId('lazy-route').textContent).toBe('second');
      expect(mockLazyMounts).toEqual({ mounted: 1, unmounted: 0 });
      expect(mockDirectMounts).toEqual({ mounted: 0, unmounted: 0 });
    },
  );

  it('keeps the page backdrop around the preloaded shell on desktop and web', () => {
    mockPreloadedComponent = MockDirectRoute;
    const MarketDetailRoute = createMarketDetailV2Route();
    const view = render(<MarketDetailRoute {...buildRouteProps('ready')} />);

    expect(
      view
        .getByTestId('page-backdrop')
        .contains(view.getByTestId('direct-route')),
    ).toBe(true);
  });

  it('keeps the native detail mounted when a pending asset resolves', () => {
    mockedPlatformEnv.isDesktop = false;
    mockedPlatformEnv.isNative = true;
    const MarketDetailRoute = createMarketDetailV2Route();
    const props = buildRouteProps('');
    const view = render(
      <MarketDetailRoute
        {...props}
        route={{
          ...props.route,
          params: {
            network: '',
            tokenAddress: '',
            marketTokenId: 'shib',
            pendingMarketAsset: { symbol: 'SHIB' },
          },
        }}
      />,
    );

    mockPreloadedComponent = MockDirectRoute;
    view.rerender(<MarketDetailRoute {...buildRouteProps('0xshib')} />);

    expect(view.getByTestId('lazy-route').textContent).toBe('0xshib');
    expect(mockLazyMounts).toEqual({ mounted: 1, unmounted: 0 });
    expect(mockDirectMounts).toEqual({ mounted: 0, unmounted: 0 });
  });

  it('keeps the preloaded native detail mounted when switching to a pending asset', () => {
    mockedPlatformEnv.isDesktop = false;
    mockedPlatformEnv.isNative = true;
    const MarketDetailRoute = createMarketDetailV2Route();
    const view = render(<MarketDetailRoute {...buildRouteProps('first')} />);

    mockPreloadedComponent = MockDirectRoute;
    view.rerender(<MarketDetailRoute {...buildRouteProps('second')} />);

    expect(view.getByTestId('direct-route').textContent).toBe('second');
    expect(view.queryByTestId('page-backdrop')).toBeNull();
    expect(mockLazyMounts).toEqual({ mounted: 1, unmounted: 1 });
    expect(mockDirectMounts).toEqual({ mounted: 1, unmounted: 0 });

    const detail = view.getByTestId('direct-route');
    view.rerender(
      <MarketDetailRoute
        {...buildRouteProps('', {
          network: '',
          marketTokenId: 'shib',
          pendingMarketAsset: { symbol: 'SHIB' },
        })}
      />,
    );
    expect(view.getByTestId('direct-route')).toBe(detail);

    view.rerender(
      <MarketDetailRoute
        {...buildRouteProps('0xshib', { marketTokenId: 'shib' })}
      />,
    );
    expect(view.getByTestId('direct-route')).toBe(detail);
    expect(detail.textContent).toBe('0xshib');
  });

  it('does not throw when route params are missing or not an object', () => {
    const MarketDetailRoute = createMarketDetailV2Route();
    const props = buildRouteProps('eth');

    expect(() =>
      render(
        <MarketDetailRoute
          {...props}
          route={{
            ...props.route,
            params: undefined as unknown as IRouteProps['route']['params'],
          }}
        />,
      ),
    ).not.toThrow();

    expect(() =>
      render(
        <MarketDetailRoute
          {...props}
          route={{
            ...props.route,
            params: 'invalid' as unknown as IRouteProps['route']['params'],
          }}
        />,
      ),
    ).not.toThrow();
  });
});
