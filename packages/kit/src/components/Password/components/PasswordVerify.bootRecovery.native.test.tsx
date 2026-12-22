/** @jest-environment jsdom */

import type { ComponentProps, ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';

import PasswordVerify from './PasswordVerify';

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

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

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
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    symbol: 'native-ios',
    isNative: true,
    get isNativeIOS() {
      return mockState.platformOS === 'ios';
    },
    isDesktopMac: false,
    isDesktopWin: false,
    isExtensionUiSidePanel: false,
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

jest.mock('@onekeyhq/components', () => {
  const { createElement, forwardRef } =
    jest.requireActual<typeof import('react')>('react');
  const Form = Object.assign(
    ({ children }: { children?: ReactNode }) => children ?? null,
    {
      Field: ({ children }: { children?: ReactNode }) => children ?? null,
    },
  );
  const Stack = forwardRef<
    unknown,
    {
      children?: ReactNode;
      onLayout?: (event: IBootRecoveryLayoutEvent) => void;
    }
  >(({ children, onLayout }, ref) => {
    mockState.lastStackOnLayout = onLayout;
    return createElement(
      'div',
      { ref, 'data-testid': 'password-verify' },
      children,
    );
  });
  Stack.displayName = 'Stack';
  return {
    Button: () => null,
    Dialog: { confirm: jest.fn() },
    Form,
    IconButton: () => null,
    Input: () => null,
    SizableText: () => null,
    Stack,
    XStack: ({ children }: { children?: ReactNode }) =>
      createElement('div', null, children),
    YStack: ({ children }: { children?: ReactNode }) =>
      createElement('div', null, children),
    onVisibilityStateChange: () => () => undefined,
    useThemeName: () => 'dark',
    useForm:
      jest.requireActual<typeof import('react-hook-form')>('react-hook-form')
        .useForm,
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordPersistManualLockStateAtom: () => [{ manualLocking: false }],
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_t, key: string) => key }),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    setting: { page: { biologyAuthDebug: jest.fn() } },
  },
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: {
      checkBiometricAuthChanged: jest.fn(async () => false),
    },
  },
}));

jest.mock('../../../hooks/useBiometricAuthInfo', () => ({
  useBiometricAuthInfo: () => ({ icon: 'FaceIdSolid', title: 'Face ID' }),
}));

jest.mock('../../../hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: jest.fn(),
}));

jest.mock('../../../views/Setting/hooks', () => ({
  inAppStateLockDialogProps: { portalContainer: 'app-state-lock-overlay' },
}));

jest.mock('../hooks/useClearInputValueAfterVerified', () => ({
  useClearInputValueAfterVerified: () => ({ current: null }),
}));

jest.mock('../utils', () => ({
  getPasswordKeyboardType: () => 'default',
}));

jest.mock('./PassCodeInput', () => () => null);

function renderPasswordVerify(
  overrides: Partial<ComponentProps<typeof PasswordVerify>> = {},
) {
  return render(
    <PasswordVerify
      authType={[]}
      isEnable={false}
      passwordMode={EPasswordMode.PASSWORD}
      onPasswordChange={jest.fn()}
      onBiologyAuth={jest.fn()}
      onInputPasswordAuth={jest.fn()}
      status={{ value: EPasswordVerifyStatus.DEFAULT }}
      {...overrides}
    />,
  );
}

describe('PasswordVerify iOS boot recovery readiness', () => {
  beforeEach(() => {
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};
    mockState.appStateListeners.clear();
    mockState.lastStackOnLayout = undefined;
    mockAddAppStateListener.mockClear();
  });

  it('reports readiness on positive layout, refocuses, and revokes on unmount only when inAppStateLock is true', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 7),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { unmount } = renderPasswordVerify({ inAppStateLock: true });
    await act(async () => {
      await Promise.resolve();
    });

    expect(typeof mockState.lastStackOnLayout).toBe('function');

    // Zero-size layout must not report ready.
    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 0, height: 0 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Positive layout reports AppStateLock ready with generation + token.
    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 320, height: 96 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      7,
      'AppStateLock',
      true,
      token,
    );

    // Returning to active refocus re-reports readiness with the same token.
    act(() => {
      mockState.appStateListeners.forEach((fn) => fn('active'));
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      7,
      'AppStateLock',
      true,
      token,
    );

    // Unmount (unlock) revokes synchronously and cleans up AppState listener.
    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(7, token);
    expect(mockState.appStateListeners.size).toBe(0);
  });

  it('revokes PasswordVerify token without unmounting when hidden during native storage recovery and restores with a fresh token', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 7),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const props: ComponentProps<typeof PasswordVerify> = {
      authType: [],
      isEnable: false,
      passwordMode: EPasswordMode.PASSWORD,
      onPasswordChange: jest.fn(),
      onBiologyAuth: jest.fn(),
      onInputPasswordAuth: jest.fn(),
      status: {
        value: EPasswordVerifyStatus.DEFAULT,
      },
      inAppStateLock: true,
    };

    const { rerender, unmount } = render(
      <IOSBootRecoveryMainUIVisibilityProvider visible={false}>
        <PasswordVerify {...props} />
      </IOSBootRecoveryMainUIVisibilityProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    // Hidden during storage recovery: positive layout must NOT report a token.
    act(() => {
      mockState.lastStackOnLayout?.({
        nativeEvent: { layout: { width: 320, height: 96 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Recovery dismissed: already-laid-out PasswordVerify reports immediately.
    rerender(
      <IOSBootRecoveryMainUIVisibilityProvider visible>
        <PasswordVerify {...props} />
      </IOSBootRecoveryMainUIVisibilityProvider>,
    );
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      7,
      'AppStateLock',
      true,
      firstToken,
    );

    // Storage recovery appears again: revokes synchronously without unmounting.
    rerender(
      <IOSBootRecoveryMainUIVisibilityProvider visible={false}>
        <PasswordVerify {...props} />
      </IOSBootRecoveryMainUIVisibilityProvider>,
    );
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(7, firstToken);

    // Restoring visibility mints a new token on the same captured generation.
    rerender(
      <IOSBootRecoveryMainUIVisibilityProvider visible>
        <PasswordVerify {...props} />
      </IOSBootRecoveryMainUIVisibilityProvider>,
    );
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      7,
      'AppStateLock',
      true,
      secondToken,
    );

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(7, secondToken);
  });

  it('does not attach onLayout or report readiness outside the app-state lock screen or on Android', () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 3),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { unmount } = renderPasswordVerify({ inAppStateLock: false });
    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(mockAddAppStateListener).not.toHaveBeenCalled();
    unmount();

    mockState.platformOS = 'android';
    renderPasswordVerify({ inAppStateLock: true });
    expect(mockState.lastStackOnLayout).toBeUndefined();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
  });
});
