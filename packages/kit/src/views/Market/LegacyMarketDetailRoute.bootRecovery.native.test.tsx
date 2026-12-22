/** @jest-environment jsdom */
import React, { useEffect, useRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/native';
import { act, render, screen } from '@testing-library/react';

import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';

import LegacyMarketDetailRoute from './LegacyMarketDetailRoute';

const mockState: {
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  stackMountCount: number;
  layoutFireCount: number;
} = {
  nativeModules: {},
  stackMountCount: 0,
  layoutFireCount: 0,
};

const mockUsePromiseResult = jest.mocked(usePromiseResult);
const mockRetry = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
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

jest.mock('../../../../components/src/shared/tamagui', () => ({
  useThemeName: () => 'dark',
}));

jest.mock('../../../../components/src/hocs', () => ({
  useIsModalPage: () => false,
}));

jest.mock('../../../../components/src/layouts/Page/hooks', () => ({
  useIsIpadModalPage: () => false,
}));

jest.mock(
  '../../../../components/src/layouts/Page/iPadModalPageContext',
  () => ({
    iPadModalPageContext: React.createContext(undefined),
    useIPadModalPageSizeChange: () => ({
      layout: undefined,
      onPageLayout: undefined,
    }),
  }),
);

jest.mock('../../../../components/src/layouts/Page/PageOverlayOwner', () => ({
  PageOverlayOwner: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

// Simulate RN's native View behavior when bounds do not change across re-renders:
// fire onLayout ONLY ONCE when a Stack instance mounts, and never again for
// subsequent re-renders of the same mounted instance.
jest.mock('../../../../components/src/primitives', () => {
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
  const Page = ({
    children,
    reportIOSBootRecoveryReady,
  }: {
    children?: ReactNode;
    reportIOSBootRecoveryReady?: boolean;
  }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BasicPage } =
      require('../../../../components/src/layouts/Page/BasicPage.native') as typeof import('../../../../components/src/layouts/Page/BasicPage.native');
    return (
      <BasicPage reportIOSBootRecoveryReady={reportIOSBootRecoveryReady}>
        {children}
      </BasicPage>
    );
  };
  Page.Header = () => <div />;
  Page.Body = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

  return {
    useThemeName: () => 'dark',
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    Page,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Spinner: () => <div data-testid="spinner" />,
    Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      fetchMarketTokenDetail: jest.fn(),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(),
}));

jest.mock('./MarketDetailV2', () => ({
  MarketDetailV2: () => <div data-testid="market-detail-v2" />,
}));

jest.mock('./utils/legacyMarketNetwork', () => ({
  getLegacyMarketDetailV2RouteParams: jest.fn(),
}));

function createIOSNativeModuleMock(generation = 11) {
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

async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('LegacyMarketDetailRoute iOS boot recovery readiness regression', () => {
  beforeEach(() => {
    mockRetry.mockReset();
    mockState.stackMountCount = 0;
    mockState.layoutFireCount = 0;
  });

  it('reports retry screen readiness after pending->error even when BasicPage Stack keeps unchanged bounds with no second onLayout', async () => {
    const iosMod = createIOSNativeModuleMock(11);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createFocusedNavigation();

    // 1. Cold legacy deep link starts in pending spinner state.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'pending' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'bitcoin' },
      },
      navigation,
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    // The BasicPage Stack laid out once on mount, while pending spinner must NOT report ready.
    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(mockState.stackMountCount).toBe(1);
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // 2. Request fails -> transitions pending -> error on the preserved BasicPage Stack
    //    with unchanged bounds (NO second onLayout event). Retry screen MUST report ready!
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('legacy-market-detail-retry')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      11,
      'BasicPage',
      true,
      firstToken,
    );

    // 3. Navigating to another token returns to pending spinner -> revokes token synchronously.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'pending' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    const nextProps = {
      ...props,
      route: {
        ...props.route,
        params: { token: 'ethereum' },
      },
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...nextProps} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(11, firstToken);

    // 4. Second token also fails -> reports readiness with a fresh token, still without a new onLayout.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...nextProps} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      11,
      'BasicPage',
      true,
      secondToken,
    );
  });

  it('revokes readiness while Retry is in flight with retained error result, then restores fresh token on failure or transitions to V2 on success', async () => {
    const iosMod = createIOSNativeModuleMock(11);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createFocusedNavigation();

    // 1. Initial error renders Retry and reports readiness token #1.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    const props = {
      route: {
        key: 'legacy-market-detail',
        name: 'MarketDetail',
        params: { token: 'bitcoin' },
      },
      navigation,
    } as unknown as ComponentProps<typeof LegacyMarketDetailRoute>;

    const { rerender } = render(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('legacy-market-detail-retry')).toBeTruthy();
    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token1 = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // 2. Retry starts in flight: usePromiseResult keeps the prior error result while isLoading=true.
    //    Readiness MUST be revoked synchronously so a stalled retry cannot mark startup healthy.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('legacy-market-detail-retry')).toBeTruthy();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(11, token1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    // 3. Retry fails again -> isLoading=false restores readiness with fresh token #2 (no second onLayout).
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(mockState.layoutFireCount).toBe(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const token2 = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // 4. Second Retry starts in flight -> revokes token #2 synchronously.
    mockUsePromiseResult.mockReturnValue({
      result: { status: 'error' },
      isLoading: true,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(11, token2);

    // 5. Second Retry succeeds -> transitions to MarketDetailV2 without re-reporting error shell.
    mockUsePromiseResult.mockReturnValue({
      result: {
        status: 'success',
        data: { symbol: 'BTC' },
        marketTokenId: 'bitcoin',
      },
      isLoading: false,
      run: mockRetry,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    });

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <LegacyMarketDetailRoute {...props} />
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('market-detail-v2')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
  });
});
