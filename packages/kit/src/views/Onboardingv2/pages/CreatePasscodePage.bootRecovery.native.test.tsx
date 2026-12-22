/** @jest-environment jsdom */
import React, { useEffect, useRef } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/native';
import { act, cleanup, render, screen } from '@testing-library/react';

import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';

import { OnboardingPage } from '../components/Layout';

import CreatePasscodePage from './CreatePasscodePage';

const mockState: {
  platformOS: 'ios' | 'android';
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  checkPasswordSet: jest.Mock<Promise<boolean>, []>;
  setupSuspendPromise: Promise<void> | null;
  verifySuspendPromise: Promise<void> | null;
  formLayoutDimensions: { width: number; height: number };
  latestFormOnLayout?: (event: IBootRecoveryLayoutEvent) => void;
  basicPageLayoutFireCount: number;
} = {
  platformOS: 'ios',
  nativeModules: {},
  checkPasswordSet: jest.fn<Promise<boolean>, []>(),
  setupSuspendPromise: null,
  verifySuspendPromise: null,
  formLayoutDimensions: { width: 390, height: 320 },
  latestFormOnLayout: undefined,
  basicPageLayoutFireCount: 0,
};

const mockMarkBootSuccess = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.platformOS;
    },
  },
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
    markBootSuccess: (...args: unknown[]) => {
      mockMarkBootSuccess(...args);
    },
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNative() {
      return true;
    },
    get isNativeIOS() {
      return mockState.platformOS === 'ios';
    },
    isNativeIOS26Plus: false,
    isNativeBackgroundThread: false,
    isWeb: false,
    isDesktop: false,
    isExtension: false,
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
  useNavigationState: (selector: (state: { index: number }) => unknown) =>
    selector({ index: 1 }),
}));

jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  useThemeName: () => 'dark',
}));

jest.mock('@onekeyhq/components/src/utils/animationConstants', () => ({
  ANIMATE_ONLY_OPACITY_TRANSFORM: [],
}));

jest.mock('../../../../../components/src/hocs', () => ({
  useIsModalPage: () => false,
}));

jest.mock('../../../../../components/src/layouts/Page/hooks', () => ({
  useIsIpadModalPage: () => false,
}));

jest.mock(
  '../../../../../components/src/layouts/Page/iPadModalPageContext',
  () => ({
    iPadModalPageContext: React.createContext(undefined),
    useIPadModalPageSizeChange: () => ({
      layout: undefined,
      onPageLayout: undefined,
    }),
  }),
);

jest.mock(
  '../../../../../components/src/layouts/Page/PageOverlayOwner',
  () => ({
    PageOverlayOwner: ({ children }: { children?: ReactNode }) => (
      <>{children}</>
    ),
  }),
);

jest.mock('../../../../../components/src/primitives', () => {
  const Stack = ({
    children,
    onLayout,
    testID,
  }: {
    children?: ReactNode;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
    testID?: string;
  }) => {
    const onLayoutRef = useRef(onLayout);
    onLayoutRef.current = onLayout;
    useEffect(() => {
      if (onLayoutRef.current) {
        mockState.basicPageLayoutFireCount += 1;
        onLayoutRef.current({
          nativeEvent: { layout: { width: 390, height: 844 } },
        });
      }
    }, []);
    return <div data-testid={testID ?? 'basic-page-stack'}>{children}</div>;
  };
  return {
    Stack,
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

jest.mock('@onekeyhq/components', () => {
  const LayoutView = ({
    children,
    onLayout,
    testID,
  }: PropsWithChildren<{
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
    testID?: string;
  }>) => {
    const onLayoutRef = useRef(onLayout);
    onLayoutRef.current = onLayout;
    useEffect(() => {
      if (onLayoutRef.current) {
        mockState.latestFormOnLayout = onLayoutRef.current;
        onLayoutRef.current({
          nativeEvent: { layout: mockState.formLayoutDimensions },
        });
      }
    }, []);
    return <div data-testid={testID}>{children}</div>;
  };
  const Page = Object.assign(
    ({
      children,
      reportIOSBootRecoveryReady,
      testID,
    }: PropsWithChildren<{
      reportIOSBootRecoveryReady?: boolean;
      testID?: string;
    }>) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BasicPage } =
        require('../../../../../components/src/layouts/Page/BasicPage.native') as typeof import('../../../../../components/src/layouts/Page/BasicPage.native');
      return (
        <BasicPage
          reportIOSBootRecoveryReady={reportIOSBootRecoveryReady}
          testID={testID}
        >
          {children}
        </BasicPage>
      );
    },
    { Header: () => null },
  );

  return {
    useThemeName: () => 'dark',
    Button: ({ children }: PropsWithChildren) => (
      <button type="button">{children}</button>
    ),
    Divider: () => <hr />,
    Icon: () => null,
    IconButton: () => <button aria-label="icon-button" type="button" />,
    KEYBOARD_AWARE_SCROLL_BOTTOM_OFFSET: 0,
    Keyboard: {
      AwareScrollView: ({ children }: PropsWithChildren) => (
        <div>{children}</div>
      ),
    },
    LinearGradient: () => null,
    Page,
    SELECT_SEARCHABLE_PANEL_HEIGHT: 300,
    Select: () => null,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Spinner: () => <div data-testid="passcode-spinner" />,
    Stack: LayoutView,
    XStack: LayoutView,
    YStack: LayoutView,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: () => ({
      promise: Promise.resolve(null),
      resolve: jest.fn(),
      reset: jest.fn(),
    }),
    useLiquidGlassHeaderTopInset: () => 0,
    useMedia: () => ({ gtMd: false, md: true }),
    useNetInfo: () => ({ isRawInternetReachable: true }),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    useTheme: () => ({ bgApp: { val: '#000000' } }),
  };
});

jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: jest.fn(),
    pop: jest.fn(),
  }),
}));

jest.mock('../../../hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: {} }),
}));

jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));

jest.mock('../../../components/KeylessWallet/useKeylessWallet', () => ({
  useKeylessWallet: () => ({
    finalizeKeylessWalletV2: jest.fn(async () => undefined),
  }),
}));

jest.mock('../../Setting/hooks/useLanguageSelector', () => ({
  useLanguageSelectorWithoutAuto: () => ({
    options: [],
    value: 'en',
    onChange: jest.fn(),
  }),
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      checkPasswordSet: () => mockState.checkPasswordSet(),
    },
  },
}));

jest.mock(
  '../../../components/Password/container/PasswordSetupContainer',
  () => ({
    __esModule: true,
    default: function MockPasswordSetupContainer() {
      if (mockState.setupSuspendPromise) {
        throw mockState.setupSuspendPromise;
      }
      return <div data-testid="password-setup-form">Setup Form</div>;
    },
  }),
);

jest.mock(
  '../../../components/Password/container/PasswordVerifyContainer',
  () => ({
    __esModule: true,
    default: function MockPasswordVerifyContainer() {
      if (mockState.verifySuspendPromise) {
        throw mockState.verifySuspendPromise;
      }
      return <div data-testid="password-verify-form">Verify Form</div>;
    },
  }),
);

function createMockNavigation(initialFocused = true) {
  let focused = initialFocused;
  const listeners = new Map<'focus' | 'blur', Set<() => void>>([
    ['focus', new Set()],
    ['blur', new Set()],
  ]);
  return {
    isFocused: () => focused,
    addListener: (type: 'focus' | 'blur', callback: () => void) => {
      listeners.get(type)?.add(callback);
      return () => {
        listeners.get(type)?.delete(callback);
      };
    },
    emitFocus: () => {
      focused = true;
      listeners.get('focus')?.forEach((cb) => cb());
    },
    emitBlur: () => {
      focused = false;
      listeners.get('blur')?.forEach((cb) => cb());
    },
  };
}

function installNewIOSBootRecoveryNative(generation = 42) {
  const nativeModule = {
    getRuntimeGenerationForRuntime: jest.fn<Promise<number>, [string]>(
      async () => generation,
    ),
    markMainUIReady: jest.fn<Promise<boolean>, [number, string, boolean]>(
      async () => true,
    ),
    markMainUIReadyWithToken: jest.fn<
      Promise<boolean>,
      [number, string, boolean, string]
    >(async () => true),
    revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
      async () => true,
    ),
    waitForMainUIStabilityProbe: jest.fn<
      Promise<string | null>,
      [number, string]
    >(() => new Promise<string | null>(() => undefined)),
    ackMainUIStabilityProbe: jest.fn<
      Promise<boolean>,
      [number, string, string]
    >(async () => true),
  };
  mockState.nativeModules.OneKeyBootRecovery = nativeModule;
  return nativeModule;
}

async function flushMicrotasks(turns = 8) {
  await act(async () => {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('CreatePasscodePage iOS boot recovery readiness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};
    mockState.checkPasswordSet = jest.fn<Promise<boolean>, []>();
    mockState.setupSuspendPromise = null;
    mockState.verifySuspendPromise = null;
    mockState.formLayoutDimensions = { width: 390, height: 320 };
    mockState.latestFormOnLayout = undefined;
    mockState.basicPageLayoutFireCount = 0;
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it('does not report readiness while checkPasswordSet() is pending >5s or while Setup form Suspense is pending, then reports BasicPage readiness once form commits and lays out', async () => {
    jest.useFakeTimers();
    const nativeModule = installNewIOSBootRecoveryNative(42);
    let resolveCheckPasswordSet!: (isSet: boolean) => void;
    mockState.checkPasswordSet.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveCheckPasswordSet = resolve;
        }),
    );

    let resolveSetupSuspense!: () => void;
    mockState.setupSuspendPromise = new Promise<void>((resolve) => {
      resolveSetupSuspense = resolve;
    });

    const navigation = createMockNavigation(true);
    render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    // Spinner is shown while checkPasswordSet() is pending; outer BasicPage must NOT report readiness even after >5s.
    expect(screen.getByTestId('passcode-spinner')).toBeTruthy();
    expect(mockState.basicPageLayoutFireCount).toBe(0);
    await act(async () => {
      jest.advanceTimersByTime(6000);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(nativeModule.markMainUIReady).not.toHaveBeenCalled();

    // checkPasswordSet() settles to false, but PasswordSetupContainer suspends -> still spinner, still no readiness >5s.
    await act(async () => {
      resolveCheckPasswordSet(false);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('passcode-spinner')).toBeTruthy();
    expect(screen.queryByTestId('password-setup-form')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(6000);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(nativeModule.markMainUIReady).not.toHaveBeenCalled();

    // Setup form Suspense settles -> form commits & lays out -> reports BasicPage readiness.
    await act(async () => {
      mockState.setupSuspendPromise = null;
      resolveSetupSuspense();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('password-setup-form')).toBeTruthy();
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledWith(
      42,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );
  });

  it('gates Verify form Suspense readiness and requires positive layout dimensions', async () => {
    jest.useFakeTimers();
    const nativeModule = installNewIOSBootRecoveryNative(42);
    mockState.checkPasswordSet.mockResolvedValueOnce(true);
    mockState.formLayoutDimensions = { width: 0, height: 0 };

    let resolveVerifySuspense!: () => void;
    mockState.verifySuspendPromise = new Promise<void>((resolve) => {
      resolveVerifySuspense = resolve;
    });

    const navigation = createMockNavigation(true);
    render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    expect(screen.getByTestId('passcode-spinner')).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(6000);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Settle Verify form with 0x0 layout -> still must NOT report readiness.
    await act(async () => {
      mockState.verifySuspendPromise = null;
      resolveVerifySuspense();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('password-verify-form')).toBeTruthy();
    expect(nativeModule.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Positive layout arrives -> reports BasicPage readiness.
    await act(async () => {
      mockState.latestFormOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 320 } },
      });
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledWith(
      42,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );
  });

  it('obeys navigation focus, inherited visibility, unmount/remount loading revocation, and Suspense re-loading revocation', async () => {
    jest.useFakeTimers();
    const nativeModule = installNewIOSBootRecoveryNative(42);
    mockState.checkPasswordSet.mockResolvedValueOnce(false);
    const navigation = createMockNavigation(false);

    const view = render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();

    // Blurred -> form mounted & laid out, but readiness stays withheld.
    expect(screen.getByTestId('password-setup-form')).toBeTruthy();
    expect(nativeModule.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Focus -> reports token #1.
    await act(async () => {
      navigation.emitFocus();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token1 = nativeModule.markMainUIReadyWithToken.mock.calls[0][3];

    // Inherited visibility false -> revokes token #1 synchronously.
    view.rerender(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible={false}>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    expect(nativeModule.revokeMainUIReady).toHaveBeenCalledWith(42, token1);

    // Inherited visibility restored -> re-reports fresh token #2.
    view.rerender(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const token2 = nativeModule.markMainUIReadyWithToken.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // Blur -> revokes token #2 synchronously; re-focus -> token #3.
    act(() => {
      navigation.emitBlur();
    });
    expect(nativeModule.revokeMainUIReady).toHaveBeenCalledWith(42, token2);
    await act(async () => {
      navigation.emitFocus();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);
    const token3 = nativeModule.markMainUIReadyWithToken.mock.calls[2][3];
    expect(token3).not.toBe(token2);

    // Re-suspending the form inside Suspense revokes token #3 while spinner is shown.
    let resolveReSuspend!: () => void;
    mockState.setupSuspendPromise = new Promise<void>((resolve) => {
      resolveReSuspend = resolve;
    });
    view.rerender(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    expect(nativeModule.revokeMainUIReady).toHaveBeenCalledWith(42, token3);
    expect(screen.getByTestId('passcode-spinner')).toBeTruthy();

    // Settling Suspense + layout reports fresh token #4.
    await act(async () => {
      mockState.setupSuspendPromise = null;
      resolveReSuspend();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    await act(async () => {
      mockState.latestFormOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 320 } },
      });
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);
    const token4 = nativeModule.markMainUIReadyWithToken.mock.calls[3][3];
    expect(token4).not.toBe(token3);

    // Remounting into pending checkPasswordSet() revokes token #4 and withholds readiness >5s until settled.
    let resolveRemountCheck!: (isSet: boolean) => void;
    mockState.checkPasswordSet.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveRemountCheck = resolve;
        }),
    );
    view.unmount();
    expect(nativeModule.revokeMainUIReady).toHaveBeenCalledWith(42, token4);

    render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();
    await act(async () => {
      jest.advanceTimersByTime(6000);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);

    await act(async () => {
      resolveRemountCheck(false);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(5);
  });

  it('stays a no-op on older iOS native without OneKeyBootRecovery and preserves default readiness for other OnboardingPage screens', async () => {
    // 1. Old native: no OneKeyBootRecovery module -> renders normally without BootRecovery calls.
    mockState.nativeModules.OneKeyBootRecovery = undefined;
    mockState.checkPasswordSet.mockResolvedValueOnce(false);
    const navigation = createMockNavigation(true);

    const oldNativeView = render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <CreatePasscodePage />
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();
    expect(screen.getByTestId('password-setup-form')).toBeTruthy();
    expect(mockMarkBootSuccess).not.toHaveBeenCalled();
    oldNativeView.unmount();

    // 2. Other OnboardingPage screens still inherit BasicPage default readiness.
    const nativeModule = installNewIOSBootRecoveryNative(42);
    render(
      <NavigationContext.Provider value={navigation as never}>
        <IOSBootRecoveryMainUIVisibilityProvider visible>
          <OnboardingPage testID="other-onboarding-page">
            <div>Other Onboarding Content</div>
          </OnboardingPage>
        </IOSBootRecoveryMainUIVisibilityProvider>
      </NavigationContext.Provider>,
    );
    await flushMicrotasks();
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(nativeModule.markMainUIReadyWithToken).toHaveBeenCalledWith(
      42,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );
  });
});
