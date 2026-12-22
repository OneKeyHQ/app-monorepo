/** @jest-environment jsdom */
import React, { useEffect, useRef } from 'react';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import NativeMarketDetail from '.';

import { NavigationContext } from '@react-navigation/native';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { EModalAssetDetailRoutes } from '@onekeyhq/shared/src/routes/assetDetails';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';

const mockState: {
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  stackMountCount: number;
  layoutFireCount: number;
} = {
  nativeModules: {},
  stackMountCount: 0,
  layoutFireCount: 0,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  StatusBar: () => null,
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
}));

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    markBootSuccess: jest.fn(),
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    isNativeIOS: true,
    isNativeBackgroundThread: false,
  },
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/BootRecovery/index.native')
  >('@onekeyhq/shared/src/modules/BootRecovery/index.native'),
);

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () =>
    jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native')
    >(
      '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native',
    ),
);

jest.mock('@react-navigation/native', () => ({
  NavigationContext: React.createContext(undefined),
}));

jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  useThemeName: () => 'dark',
}));

jest.mock('../../../../../../components/src/hocs', () => ({
  useIsModalPage: () => false,
}));

jest.mock('../../../../../../components/src/layouts/Page/hooks', () => ({
  useIsIpadModalPage: () => false,
}));

jest.mock(
  '../../../../../../components/src/layouts/Page/iPadModalPageContext',
  () => ({
    iPadModalPageContext: React.createContext(undefined),
    useIPadModalPageSizeChange: () => ({
      layout: undefined,
      onPageLayout: undefined,
    }),
  }),
);

jest.mock(
  '../../../../../../components/src/layouts/Page/PageOverlayOwner',
  () => ({
    PageOverlayOwner: ({ children }: { children?: ReactNode }) => (
      <>{children}</>
    ),
  }),
);

jest.mock('../../../../../../components/src/primitives', () => {
  const Stack = ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
  }) => {
    const firedRef = useRef(false);
    const onLayoutRef = useRef(onLayout);
    onLayoutRef.current = onLayout;
    useEffect(() => {
      mockState.stackMountCount += 1;
      if (!firedRef.current && onLayoutRef.current) {
        firedRef.current = true;
        mockState.layoutFireCount += 1;
        onLayoutRef.current({
          nativeEvent: { layout: { width: 390, height: 844 } },
        });
      }
    }, []);
    return <div data-testid="basic-page-stack">{children}</div>;
  };
  return {
    Stack,
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const View = ({
    children,
    testID,
  }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  );
  const Page = Object.assign(
    ({
      children,
      reportIOSBootRecoveryReady,
    }: PropsWithChildren<{ reportIOSBootRecoveryReady?: boolean }>) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BasicPage } =
        require('../../../../../../components/src/layouts/Page/BasicPage.native') as typeof import('../../../../../../components/src/layouts/Page/BasicPage.native');
      return (
        <BasicPage reportIOSBootRecoveryReady={reportIOSBootRecoveryReady}>
          {children}
        </BasicPage>
      );
    },
    { Header: () => null, Body: View },
  );

  return {
    useThemeName: () => 'dark',
    Button: ({
      children,
      onPress,
      testID,
    }: PropsWithChildren<{ onPress?: () => void; testID?: string }>) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    NumberSizeableText: View,
    Page,
    ScrollView: View,
    SizableText: View,
    Spinner: () => <div data-testid="spinner" />,
    Stack: View,
    XStack: View,
    YStack: View,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceMarket: { fetchMarketTokenDetail: jest.fn() } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheUtils: {},
}));
jest.mock('../../../Market/components/MarketTokenIcon', () => ({
  MarketTokenIcon: () => null,
}));
jest.mock('../../../Market/components/PriceChangePercentage', () => ({
  PriceChangePercentage: () => null,
}));
jest.mock('../../../Market/components/TokenPriceChart', () => ({
  TokenPriceChart: () => <div data-testid="token-price-chart" />,
}));

function createToken(name: string): IMarketTokenDetail {
  return {
    name,
    symbol: name.slice(0, 3).toUpperCase(),
    image: '',
    about: '',
    explorers: [],
    links: {
      homePageUrl: '',
      discordUrl: '',
      twitterUrl: '',
      whitepaper: '',
      telegramUrl: '',
    },
    stats: {
      currentPrice: '683.37',
      lastUpdated: '2026-11-11T00:00:00Z',
      performance: {
        priceChangePercentage1h: 0,
        priceChangePercentage24h: -0.89,
        priceChangePercentage7d: 0,
        priceChangePercentage14d: 0,
        priceChangePercentage30d: 0,
        priceChangePercentage1y: 0,
      },
      marketCap: 0,
      marketCapRank: 0,
      volume24h: 0,
      low24h: 0,
      high24h: 0,
      atl: { time: new Date(0), value: 0 },
      ath: { time: new Date(0), value: 0 },
      fdv: 0,
      circulatingSupply: 0,
      totalSupply: 0,
      maxSupply: 0,
    },
    fallbackToChart: true,
    detailPlatforms: {},
    platforms: {},
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createIOSNativeModuleMock(generation = 17) {
  return {
    getRuntimeGeneration: jest.fn(async () => generation),
    getRuntimeGenerationForRuntime: jest.fn(async () => generation),
    markMainUIReady: jest.fn(async () => true),
    markMainUIReadyWithToken: jest.fn<
      Promise<boolean>,
      [number, string, boolean, string]
    >(async () => true),
    revokeMainUIReady: jest.fn(async () => true),
    waitForMainUIStabilityProbe: jest.fn(() => new Promise(() => undefined)),
    ackMainUIStabilityProbe: jest.fn(async () => true),
  };
}

function createFocusedNavigation() {
  return {
    isFocused: () => true,
    addListener: () => () => undefined,
  };
}

function buildProps(
  token: string,
  navigation: ReturnType<typeof createFocusedNavigation>,
) {
  return {
    route: {
      key: `native-market-detail-${token}`,
      name: EModalAssetDetailRoutes.MarketDetail,
      params: { token },
    },
    navigation,
  } as unknown as ComponentProps<typeof NativeMarketDetail>;
}

async function flushMicrotasks() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

const mockFetchToken = jest.spyOn(
  backgroundApiProxy.serviceMarket,
  'fetchMarketTokenDetail',
);

describe('NativeMarketDetail iOS boot recovery readiness regression', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetchToken.mockReset();
    mockState.stackMountCount = 0;
    mockState.layoutFireCount = 0;
  });

  afterEach(() => {
    cleanup();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('gates initial spinner, reports content without a second onLayout, and stays ready across polling and route changes', async () => {
    const iosMod = createIOSNativeModuleMock(17);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createFocusedNavigation();

    const firstReq = createDeferred<IMarketTokenDetail>();
    const pollReq = createDeferred<IMarketTokenDetail>();
    const secondRouteReq = createDeferred<IMarketTokenDetail>();
    mockFetchToken
      .mockReturnValueOnce(firstReq.promise)
      .mockReturnValueOnce(pollReq.promise)
      .mockReturnValueOnce(secondRouteReq.promise);

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <NativeMarketDetail {...buildProps('bitcoin', navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(mockState.stackMountCount).toBe(1);
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Resolve initial request -> content renders on same Page with no second onLayout.
    firstReq.resolve(createToken('Bitcoin'));
    await flushMicrotasks();

    expect(screen.getByTestId('native-asset-market-detail')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Polling starts in-flight and then fails: preserved token keeps readiness active.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(45_000);
    });
    expect(mockFetchToken).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    pollReq.reject(new Error('polling failed'));
    await flushMicrotasks();
    expect(screen.getByTestId('native-asset-market-detail')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Deep-link / route token change remounts content: revokes old token and gates new spinner.
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <NativeMarketDetail {...buildProps('ethereum', navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(17, firstToken);
    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    secondRouteReq.resolve(createToken('Ethereum'));
    await flushMicrotasks();

    expect(screen.getByTestId('native-asset-market-detail')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });

  it('reports actionable retry after initial failure, revokes while retry is in-flight, and re-reports on recovery without a second onLayout', async () => {
    const iosMod = createIOSNativeModuleMock(19);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createFocusedNavigation();

    const initialReq = createDeferred<IMarketTokenDetail>();
    const retryReq = createDeferred<IMarketTokenDetail>();
    mockFetchToken
      .mockReturnValueOnce(initialReq.promise)
      .mockReturnValueOnce(retryReq.promise);

    render(
      <NavigationContext.Provider value={navigation as never}>
        <NativeMarketDetail {...buildProps('solana', navigation)} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Initial failure exposes actionable retry button -> reports ready without new layout.
    initialReq.reject(new Error('network error'));
    await flushMicrotasks();

    const retryButton = screen.getByTestId('native-asset-market-detail-retry');
    expect(retryButton).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const retryReadyToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Clicking retry re-enters spinner -> revokes readiness while in-flight.
    fireEvent.click(retryButton);
    await flushMicrotasks();

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(19, retryReadyToken);

    // Retry succeeds -> re-reports on same Page without a second onLayout.
    retryReq.resolve(createToken('Solana'));
    await flushMicrotasks();

    expect(screen.getByTestId('native-asset-market-detail')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });
});
