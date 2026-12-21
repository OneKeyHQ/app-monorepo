/** @jest-environment jsdom */
import React from 'react';

import { NavigationContext } from '@react-navigation/native';
import { act, render } from '@testing-library/react';

import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';

import { BasicPage } from './BasicPage.native';
import { PageContainer } from './PageContainer.native';

const mockState: {
  platformOS: 'ios' | 'android';
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  appStateListeners: Set<(state: string) => void>;
  lastStackOnLayout: ((event: IBootRecoveryLayoutEvent) => void) | undefined;
} = {
  platformOS: 'ios',
  nativeModules: {},
  appStateListeners: new Set(),
  lastStackOnLayout: undefined,
};

const mockAddAppStateListener = jest.fn(
  (_event: string, listener: (state: string) => void) => {
    mockState.appStateListeners.add(listener);
    return {
      remove: jest.fn(() => {
        mockState.appStateListeners.delete(listener);
      }),
    };
  },
);

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    markBootSuccess: jest.fn(),
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.platformOS;
    },
  },
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
  AppState: {
    addEventListener: (event: string, listener: (state: string) => void) =>
      mockAddAppStateListener(event, listener),
  },
  StatusBar: () => null,
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOS() {
      return mockState.platformOS === 'ios';
    },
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
  usePropsAndStyle: (props: Record<string, unknown>) => [props, {}],
  useStyle: (style: Record<string, unknown>) => style,
}));

jest.mock('react-native-keyboard-controller', () => ({
  KeyboardAwareScrollView: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  useKeyboardState: () => 0,
}));

jest.mock('../ScrollView', () => ({
  ScrollViewRefProvider: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock('./BasicPage', () =>
  jest.requireActual<typeof import('./BasicPage.native')>('./BasicPage.native'),
);

jest.mock('./PageFooter', () => ({
  BasicPageFooter: () => null,
}));

jest.mock('../../hocs', () => ({
  useIsModalPage: () => false,
}));

jest.mock('../../primitives', () => ({
  Stack: ({
    children,
    onLayout,
  }: {
    children?: React.ReactNode;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
  }) => {
    mockState.lastStackOnLayout = onLayout;
    return <div data-testid="basic-page-stack">{children}</div>;
  },
  YStack: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('./hooks', () => ({
  useIsIpadModalPage: () => false,
}));

jest.mock('./iPadModalPageContext', () => ({
  iPadModalPageContext: React.createContext(undefined),
  useIPadModalPageSizeChange: () => ({
    layout: undefined,
    onPageLayout: undefined,
  }),
}));

jest.mock('./PageOverlayOwner', () => ({
  PageOverlayOwner: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
}));

function createMockNavigation(initiallyFocused: boolean) {
  let focused = initiallyFocused;
  const listeners = new Map<string, Set<() => void>>();
  const addListener = jest.fn((event: string, listener: () => void) => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  });
  return {
    addListener,
    isFocused: jest.fn(() => focused),
    setFocused(next: boolean, emitEvent?: 'focus' | 'blur') {
      focused = next;
      if (emitEvent) {
        listeners.get(emitEvent)?.forEach((fn) => fn());
      }
    },
    emitRaw(event: 'focus' | 'blur') {
      listeners.get(event)?.forEach((fn) => fn());
    },
  };
}

describe('BasicPage iOS boot recovery readiness', () => {
  beforeEach(() => {
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};
    mockState.appStateListeners.clear();
    mockState.lastStackOnLayout = undefined;
    mockAddAppStateListener.mockClear();
  });

  it('does not report while unfocused, rejects false focus, and reports once layout-before-focus becomes truly focused', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 4),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createMockNavigation(false);

    const { unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage>
          <div>home</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );

    expect(typeof mockState.lastStackOnLayout).toBe('function');
    expect(mockAddAppStateListener).not.toHaveBeenCalled();

    // Offscreen page lays out while another route (e.g. loading Onboarding or TravelMode redirect) is on top.
    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // False focus event while navigation.isFocused() is still false must not report.
    await act(async () => {
      navigation.emitRaw('focus');
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Real focus arrives later without a second onLayout (layout before focus).
    await act(async () => {
      navigation.setFocused(true, 'focus');
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      4,
      'BasicPage',
      true,
      token,
    );

    // Blur revokes the active readiness token; unmount does not double-revoke.
    act(() => {
      navigation.setFocused(false, 'blur');
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(4, token);

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(mockState.appStateListeners.size).toBe(0);
  });

  it('installs no navigation/AppState listeners and attaches no onLayout on old iOS or Android', () => {
    const navigation = createMockNavigation(true);

    // Old iOS binary without OneKeyBootRecovery
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};
    const { unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage>
          <div>home</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );
    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(navigation.addListener).not.toHaveBeenCalled();
    expect(mockAddAppStateListener).not.toHaveBeenCalled();
    unmount();

    // Android even if module exists
    mockState.platformOS = 'android';
    mockState.nativeModules = {
      OneKeyBootRecovery: {
        markMainUIReady: jest.fn(async () => true),
        getRuntimeGeneration: jest.fn(async () => 1),
      },
    };
    render(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage>
          <div>home</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );
    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(navigation.addListener).not.toHaveBeenCalled();
    expect(mockAddAppStateListener).not.toHaveBeenCalled();
  });

  it('revokes synchronously on freezeOnBlur without a React commit, suppresses late layout/AppState while blurred, and re-reports with a fresh token on real focus', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 6),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createMockNavigation(true);

    const { unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage>
          <div>home</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Direct navigation blur (freezeOnBlur) revokes synchronously without any React commit/act.
    navigation.setFocused(false, 'blur');
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(6, firstToken);
    expect(mockState.appStateListeners.size).toBe(0);

    // Late layout and false focus while blurred must not re-report.
    mockState.lastStackOnLayout?.({
      nativeEvent: { layout: { width: 390, height: 844 } },
    });
    navigation.emitRaw('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    // Real focus re-reports synchronously with a brand-new token.
    navigation.setFocused(true, 'focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      6,
      'BasicPage',
      true,
      secondToken,
    );

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(6, secondToken);
  });

  it('opts out of readiness tracking and reporting when reportIOSBootRecoveryReady is false', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 9),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createMockNavigation(true);

    const { rerender, unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage reportIOSBootRecoveryReady={false}>
          <div>loading fallback</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(navigation.addListener).not.toHaveBeenCalled();
    expect(mockAddAppStateListener).not.toHaveBeenCalled();
    expect(iosMod.getRuntimeGeneration).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Default actionable page still tracks and reports readiness.
    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <BasicPage>
          <div>actionable page</div>
        </BasicPage>
      </NavigationContext.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(typeof mockState.lastStackOnLayout).toBe('function');

    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      9,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );

    unmount();
  });

  it('forwards reportIOSBootRecoveryReady from PageContainer.native into BasicPage.native for false and default', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 12),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    const navigation = createMockNavigation(true);

    const { rerender, unmount } = render(
      <NavigationContext.Provider value={navigation as never}>
        <PageContainer reportIOSBootRecoveryReady={false}>
          <div>loading shell</div>
        </PageContainer>
      </NavigationContext.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    rerender(
      <NavigationContext.Provider value={navigation as never}>
        <PageContainer>
          <div>actionable screen</div>
        </PageContainer>
      </NavigationContext.Provider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(typeof mockState.lastStackOnLayout).toBe('function');
    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      12,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );

    unmount();
  });
});
