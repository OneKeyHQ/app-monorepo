/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import {
  OneKeyErrorPrimeUserBanned,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import type { IPrimeFreeTrialPublicConfig } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';

import PrimeLoginOAuthDialog from './PrimeLoginOAuthDialog';

const mockUsageOpenChange: { current?: (open: boolean) => void } = {};
const mockUsageContent: { current?: ReactNode } = {};
let mockIsKeylessSunset = false;
const mockFirstEmailChange: {
  current?: (email: string | undefined) => void;
} = {};
const mockEmailDialogMount = jest.fn();
const mockEmailDialogUnmount = jest.fn();
let mockDevSettingsEnabled = true;
let mockFreeTrialConfig: IPrimeFreeTrialPublicConfig | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    // Rich-text messages return their parts, like react-intl does.
    formatMessage: (
      { id }: { id: string },
      values?: { link?: (chunks: string[]) => import('react').ReactNode },
    ) => (values?.link ? [`${id} `, values.link([`${id}:link`])] : id),
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const AccordionContext = React.createContext<{
    value: string;
    onValueChange: (value: string) => void;
  }>({
    value: '',
    onValueChange: () => undefined,
  });
  const AccordionItemContext = React.createContext('');

  function Container({
    children,
    onPress,
    testID,
  }: {
    children?: import('react').ReactNode;
    onPress?: () => void;
    testID?: string;
  }) {
    return React.createElement(
      'div',
      { 'data-testid': testID, onClick: onPress },
      children,
    );
  }

  function AccordionHeightAnimator({
    children,
  }: {
    children?: import('react').ReactNode;
  }) {
    const accordion = React.useContext(AccordionContext);
    const itemValue = React.useContext(AccordionItemContext);
    const open = accordion.value === itemValue;
    const [height, setHeight] = React.useState(0);
    const hasMeasured = React.useRef(false);

    React.useEffect(() => {
      if (!open) {
        setHeight(0);
      }
    }, [open]);

    // Tamagui measures force-mounted content after the closed-state effect.
    React.useEffect(() => {
      if (!hasMeasured.current) {
        hasMeasured.current = true;
        setHeight(240);
      }
    }, []);

    return React.createElement(
      'div',
      {
        'data-height': String(height),
        'data-testid': 'prime-login-more-methods-height-transition',
      },
      children,
    );
  }

  function HeightTransition({
    children,
    hide,
  }: {
    children?: import('react').ReactNode;
    hide?: boolean;
  }) {
    return React.createElement(
      'div',
      {
        'data-height': hide ? '0' : '240',
        'data-testid': 'prime-login-more-methods-height-transition',
      },
      children,
    );
  }

  function AccordionRoot({
    children,
    value,
    onValueChange,
  }: {
    children?: import('react').ReactNode;
    value: string;
    onValueChange: (value: string) => void;
  }) {
    return React.createElement(
      AccordionContext.Provider,
      { value: { value, onValueChange } },
      children,
    );
  }

  function AccordionItem({
    children,
    value,
  }: {
    children?: import('react').ReactNode;
    value: string;
  }) {
    return React.createElement(
      AccordionItemContext.Provider,
      { value },
      children,
    );
  }

  function AccordionTrigger({
    children,
    disabled,
    testID,
  }: {
    children?:
      | import('react').ReactNode
      | ((state: { open: boolean }) => import('react').ReactNode);
    disabled?: boolean;
    testID?: string;
  }) {
    const accordion = React.useContext(AccordionContext);
    const itemValue = React.useContext(AccordionItemContext);
    const open = accordion.value === itemValue;

    return React.createElement(
      'button',
      {
        'data-testid': testID,
        disabled,
        onClick: () => accordion.onValueChange(open ? '' : itemValue),
        type: 'button',
      },
      typeof children === 'function' ? children({ open }) : children,
    );
  }

  function AccordionContent({
    children,
    forceMount,
    inert,
    pointerEvents,
    testID,
    accessibilityElementsHidden,
    importantForAccessibility,
    'aria-hidden': ariaHidden,
  }: {
    children?: import('react').ReactNode;
    forceMount?: boolean;
    inert?: boolean;
    pointerEvents?: 'auto' | 'none';
    testID?: string;
    accessibilityElementsHidden?: boolean;
    importantForAccessibility?: string;
    'aria-hidden'?: boolean;
  }) {
    const accordion = React.useContext(AccordionContext);
    const itemValue = React.useContext(AccordionItemContext);
    const open = accordion.value === itemValue;

    if (!forceMount && !open) {
      return null;
    }

    return React.createElement(
      'div',
      {
        'aria-hidden': ariaHidden,
        'data-accessibility-elements-hidden': String(
          accessibilityElementsHidden,
        ),
        'data-important-for-accessibility': importantForAccessibility,
        'data-inert': String(inert),
        'data-pointer-events': pointerEvents,
        'data-testid': testID,
      },
      children,
    );
  }

  const Accordion = Object.assign(AccordionRoot, {
    Content: AccordionContent,
    HeightAnimator: AccordionHeightAnimator,
    Item: AccordionItem,
    Trigger: AccordionTrigger,
  });

  return {
    Accordion,
    Button: ({
      children,
      disabled,
      onPress,
      testID,
    }: {
      children?: import('react').ReactNode;
      disabled?: boolean;
      onPress?: () => void;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        {
          'data-testid': testID,
          disabled,
          onClick: onPress,
          type: 'button',
        },
        children,
      ),
    DashText: (props: { leadingText?: ReactNode; children?: ReactNode }) =>
      React.createElement('div', null, props.leadingText, props.children),
    Dialog: {
      Description: Container,
      Footer: () => null,
      Header: Container,
      Icon: () => null,
      Title: Container,
    },
    Divider: () => null,
    HeightTransition,
    Icon: () => null,
    // Keeps the latest onOpenChange: the popover's own closes reach the
    // dialog through it.
    Popover: (props: {
      onOpenChange: (open: boolean) => void;
      renderContent: ReactNode;
    }) => {
      mockUsageOpenChange.current = props.onOpenChange;
      mockUsageContent.current = props.renderContent;
      return null;
    },
    SizableText: Container,
    Stack: Container,
    Toast: {
      error: jest.fn(),
    },
    XStack: Container,
    YStack: Container,
    useMedia: () => ({ md: false }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const servicePrime = {
    apiOAuthLogin: jest.fn(),
  };
  return {
    __esModule: true,
    __servicePrime: servicePrime,
    default: { servicePrime },
  };
});

jest.mock(
  '@onekeyhq/kit/src/components/KeylessWallet/useKeylessSunset',
  () => ({
    useKeylessSunset: () => ({ isSunset: mockIsKeylessSunset }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/components/OneKeyAuth/extOneKeyIdAuthExpandTab',
  () => ({
    redirectOneKeyIdAuthToExtExpandTab: jest.fn(),
    shouldRunOneKeyIdAuthInExtExpandTab: () => false,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/components/OneKeyAuth/useIdentityExitFlow',
  () => ({
    useIdentityExitFlow: () => ({ run: jest.fn() }),
  }),
);

jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const platformEnv = {
    isDev: false,
    isNative: false,
    isNativeIOS: false,
  };
  return {
    __esModule: true,
    __platformEnv: platformEnv,
    default: platformEnv,
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: mockDevSettingsEnabled }],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({
  usePrimeFreeTrialAtom: () => [{ config: { data: mockFreeTrialConfig } }],
}));

jest.mock('../oneKeyIdLoginToastUtils', () => ({
  getSanitizedAuthErrorText: jest.fn(),
  scrubSensitiveErrorMessageText: jest.fn(),
  showOneKeyIdLoginFailedToast: jest.fn(),
  showOneKeyIdLoginSuccessToast: jest.fn(),
  throwLocalizedOneKeyIdLoginError: jest.fn(),
}));

jest.mock('../PrimeLoginEmailDialogV2/PrimeLoginEmailDialogV2', () => {
  const React = jest.requireActual('react') as typeof import('react');

  function MockPrimeLoginEmailDialog({
    debugPanelOpenCount = 0,
    onEmbeddedVerificationEmailChange,
  }: {
    debugPanelOpenCount?: number;
    onEmbeddedVerificationEmailChange?: (email: string | undefined) => void;
  }) {
    // The real dialog calls back after an awaited write, with the callback of
    // the render that started the submit.
    const [firstEmailChange] = React.useState(
      () => onEmbeddedVerificationEmailChange,
    );
    mockFirstEmailChange.current = firstEmailChange;
    React.useEffect(() => {
      mockEmailDialogMount();
      return () => {
        mockEmailDialogUnmount();
      };
    }, []);
    return React.createElement('div', {
      'data-testid': 'mock-prime-login-email-dialog',
      'data-debug-panel-open-count': String(debugPanelOpenCount),
    });
  }

  return {
    __esModule: true,
    default: MockPrimeLoginEmailDialog,
  };
});

jest.mock('../useOneKeyIdLocalKeylessOAuth', () => {
  let onAccountMismatch: (() => void) | undefined;
  const oauthMocks = {
    getFreshOAuthTokensForRegularLogin: jest.fn(),
    getOAuthAccessToken: jest.fn(),
    rollbackProvisionalOAuthSession: jest.fn(),
    triggerAccountMismatch: () => onAccountMismatch?.(),
  };
  return {
    __oauthMocks: oauthMocks,
    useOneKeyIdLocalKeylessOAuth: (options: {
      onAccountMismatch?: () => void;
    }) => {
      onAccountMismatch = options.onAccountMismatch;
      return {
        ...oauthMocks,
        isLocalKeylessOAuthMode: false,
        localKeylessProvider: undefined,
        localKeylessProviderName: '',
        localKeylessWalletId: undefined,
      };
    },
  };
});

function getPlatformEnvMock() {
  return jest.requireMock('@onekeyhq/shared/src/platformEnv').__platformEnv as {
    isDev: boolean;
    isNative: boolean;
    isNativeIOS: boolean;
  };
}

function getOAuthMocks() {
  return jest.requireMock('../useOneKeyIdLocalKeylessOAuth').__oauthMocks as {
    getOAuthAccessToken: jest.Mock;
    triggerAccountMismatch: () => void;
  };
}

function getBackgroundApiMocks() {
  return jest.requireMock(
    '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  ).__servicePrime as {
    apiOAuthLogin: jest.Mock;
  };
}

describe('PrimeLoginOAuthDialog', () => {
  test.each([
    ['lists Keyless among the uses of OneKey ID', false],
    ['drops Keyless from the uses once the sunset starts', true],
  ])('%s', (_, isSunset) => {
    mockIsKeylessSunset = isSunset;
    render(<PrimeLoginOAuthDialog onComplete={jest.fn()} />);
    render(<>{mockUsageContent.current}</>);
    mockIsKeylessSunset = false;

    const uses = [
      ETranslations.keyless_wallet,
      ETranslations.global_prime,
      ETranslations.id_refer_a_friend,
    ];
    expect(uses.filter((id) => screen.queryByText(id))).toEqual(
      isSunset ? uses.slice(1) : uses,
    );
  });

  describe('free use login', () => {
    beforeEach(() => {
      mockFreeTrialConfig = {
        enabled: true,
        features: [
          {
            featureId: EPrimeFeatures.AddressRiskCheck,
            unit: 'count',
            monthlyQuota: 5,
          },
          {
            featureId: EPrimeFeatures.DAppTranslate,
            unit: 'token',
            monthlyQuota: 10_000,
          },
        ],
      };
    });

    afterEach(() => {
      mockFreeTrialConfig = undefined;
    });

    test('names the feature and its monthly free uses, and offers Prime', () => {
      const onViewPrime = jest.fn();
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn()}
          freeTrialFeatureId={EPrimeFeatures.AddressRiskCheck}
          onViewPrime={onViewPrime}
        />,
      );

      expect(screen.getByTestId('prime-login-title').textContent).toBe(
        'prime_free_use_try_address_risk_check__title',
      );
      expect(
        screen.getByTestId('prime-login-free-use-get-prime').textContent,
      ).toBe('prime_free_use_login_monthly_uses__desc:link');
      expect(screen.queryByTestId('prime-login-usage-link')).toBeNull();

      fireEvent.click(screen.getByTestId('prime-login-free-use-get-prime'));
      expect(onViewPrime).toHaveBeenCalledTimes(1);
    });

    test('drops the count for a feature metered in tokens', () => {
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn()}
          freeTrialFeatureId={EPrimeFeatures.DAppTranslate}
          onViewPrime={jest.fn()}
        />,
      );

      expect(
        screen.getByTestId('prime-login-free-use-get-prime').textContent,
      ).toBe('prime_free_use_login__desc:link');
    });

    test('hides the Prime row on the email code step', () => {
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn()}
          freeTrialFeatureId={EPrimeFeatures.AddressRiskCheck}
          onViewPrime={jest.fn()}
        />,
      );
      act(() => mockFirstEmailChange.current?.('a@example.com'));

      expect(screen.queryByTestId('prime-login-free-use-get-prime')).toBeNull();
    });

    test('keeps the OneKey ID purpose without a free-trial feature', () => {
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn()}
          onViewPrime={jest.fn()}
        />,
      );

      expect(screen.getByTestId('prime-login-usage-link')).toBeTruthy();
      expect(screen.queryByTestId('prime-login-free-use-get-prime')).toBeNull();
    });
  });

  test('logs one usage panel open per tap, and its close when the email code step takes over', () => {
    const popoverOpen = jest
      .spyOn(defaultLogger.ui.popover, 'popoverOpen')
      .mockImplementation((params) => params);
    const popoverClose = jest
      .spyOn(defaultLogger.ui.popover, 'popoverClose')
      .mockImplementation((params) => params);
    render(<PrimeLoginOAuthDialog onComplete={jest.fn()} />);
    const lateEmailChange = mockFirstEmailChange.current;

    const link = screen.getByTestId('prime-login-usage-link');
    fireEvent.click(link);
    fireEvent.click(link);
    expect(popoverOpen).toHaveBeenCalledTimes(1);

    act(() => lateEmailChange?.('a@example.com'));
    expect(screen.queryByTestId('prime-login-usage-link')).toBeNull();
    expect(popoverClose).toHaveBeenCalledTimes(1);
    popoverOpen.mockRestore();
    popoverClose.mockRestore();
  });

  test('logs the usage panel close when the dialog closes over it', () => {
    const popoverClose = jest
      .spyOn(defaultLogger.ui.popover, 'popoverClose')
      .mockImplementation((params) => params);
    const view = render(<PrimeLoginOAuthDialog onComplete={jest.fn()} />);
    const lateEmailChange = mockFirstEmailChange.current;
    expect(lateEmailChange).toBeDefined();
    fireEvent.click(screen.getByTestId('prime-login-usage-link'));
    const usageOpenChange = mockUsageOpenChange.current;
    view.unmount();
    expect(popoverClose).toHaveBeenCalledTimes(1);
    // Neither the native sheet's own close nor the email dialog's late
    // callback logs this close again.
    act(() => usageOpenChange?.(false));
    act(() => lateEmailChange?.('a@example.com'));
    expect(popoverClose).toHaveBeenCalledTimes(1);
    popoverClose.mockRestore();
  });

  test.each(['google', 'apple'])(
    'stops a banned %s login without completing or offering account merging',
    async (provider) => {
      getOAuthMocks().getOAuthAccessToken.mockResolvedValue({
        accessToken: 'banned-account-token',
        didUseOAuthSignIn: true,
      });
      const error = new OneKeyErrorPrimeUserBanned();
      getBackgroundApiMocks().apiOAuthLogin.mockRejectedValue(error);
      const onLoginSuccess = jest.fn();
      const onComplete = jest.fn();
      render(
        <PrimeLoginOAuthDialog
          onComplete={onComplete}
          onLoginSuccess={onLoginSuccess}
        />,
      );
      fireEvent.click(screen.getByTestId(`prime-login-oauth-${provider}-btn`));
      const { showOneKeyIdLoginFailedToast } = jest.requireMock(
        '../oneKeyIdLoginToastUtils',
      );
      await waitFor(() =>
        expect(showOneKeyIdLoginFailedToast).toHaveBeenCalledWith(
          expect.objectContaining({ error }),
        ),
      );
      expect(onLoginSuccess).not.toHaveBeenCalled();
      expect(onComplete).not.toHaveBeenCalled();
    },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockDevSettingsEnabled = true;
    const platformEnv = getPlatformEnvMock();
    platformEnv.isDev = false;
    platformEnv.isNative = false;
    platformEnv.isNativeIOS = false;
    getOAuthMocks().getOAuthAccessToken.mockReset();
    getBackgroundApiMocks().apiOAuthLogin.mockReset();
  });

  test.each(['google', 'apple'])(
    'does not reopen the iOS login dialog over the banned %s error',
    async (provider) => {
      getPlatformEnvMock().isNativeIOS = true;
      getPlatformEnvMock().isNative = true;
      getOAuthMocks().getOAuthAccessToken.mockResolvedValue({
        accessToken: 'banned-account-token',
        didUseOAuthSignIn: true,
      });
      getBackgroundApiMocks().apiOAuthLogin.mockRejectedValue(
        new OneKeyErrorPrimeUserBanned(),
      );
      const onComplete = jest.fn(async () => undefined);
      const onLoginSuccess = jest.fn();
      const onReopenAfterOAuthFailure = jest.fn();
      const onCancel = jest.fn();
      render(
        <PrimeLoginOAuthDialog
          onComplete={onComplete}
          onLoginSuccess={onLoginSuccess}
          onReopenAfterOAuthFailure={onReopenAfterOAuthFailure}
          onCancel={onCancel}
        />,
      );
      fireEvent.click(screen.getByTestId(`prime-login-oauth-${provider}-btn`));
      await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onLoginSuccess).not.toHaveBeenCalled();
      expect(onReopenAfterOAuthFailure).not.toHaveBeenCalled();
    },
  );

  test.each([
    { isDev: true, clickCount: 3 },
    { isDev: false, clickCount: 10 },
  ])(
    'uses the shared $clickCount-click threshold with isDev=$isDev only while expanded',
    ({ isDev, clickCount }) => {
      getPlatformEnvMock().isDev = isDev;
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn().mockResolvedValue(undefined)}
        />,
      );
      const clickTitle = (count: number) => {
        for (let index = 0; index < count; index += 1) {
          fireEvent.click(screen.getByTestId('prime-login-title'));
        }
      };
      const openCount = () =>
        screen
          .getByTestId('mock-prime-login-email-dialog')
          .getAttribute('data-debug-panel-open-count');

      clickTitle(clickCount);
      expect(openCount()).toBe('0');
      fireEvent.click(screen.getByTestId('prime-login-more-methods-trigger'));
      clickTitle(clickCount - 1);
      expect(openCount()).toBe('0');
      clickTitle(1);
      expect(openCount()).toBe('1');
      clickTitle(clickCount - 1);
      expect(openCount()).toBe('1');
      clickTitle(1);
      expect(openCount()).toBe('2');
      expect(getOAuthMocks().getOAuthAccessToken).not.toHaveBeenCalled();
    },
  );

  test.each([true, false])(
    'does not open OTP debug controls with developer mode disabled (isDev=%s)',
    (isDev) => {
      getPlatformEnvMock().isDev = isDev;
      mockDevSettingsEnabled = false;
      render(
        <PrimeLoginOAuthDialog
          onComplete={jest.fn().mockResolvedValue(undefined)}
        />,
      );
      fireEvent.click(screen.getByTestId('prime-login-more-methods-trigger'));
      for (let index = 0; index < 20; index += 1) {
        fireEvent.click(screen.getByTestId('prime-login-title'));
      }
      expect(
        screen
          .getByTestId('mock-prime-login-email-dialog')
          .getAttribute('data-debug-panel-open-count'),
      ).toBe('0');
    },
  );

  test('resets an incomplete title click sequence when email is collapsed', () => {
    render(
      <PrimeLoginOAuthDialog
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />,
    );
    const trigger = screen.getByTestId('prime-login-more-methods-trigger');
    fireEvent.click(trigger);
    for (let index = 0; index < 9; index += 1) {
      fireEvent.click(screen.getByTestId('prime-login-title'));
    }
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    fireEvent.click(screen.getByTestId('prime-login-title'));
    expect(
      screen
        .getByTestId('mock-prime-login-email-dialog')
        .getAttribute('data-debug-panel-open-count'),
    ).toBe('0');
  });

  test('completes native Google OAuth after closing the iOS dialog', async () => {
    const callOrder: string[] = [];
    const platformEnv = getPlatformEnvMock();
    const { getOAuthAccessToken } = getOAuthMocks();
    let finishClosingDialog!: () => void;
    const closingDialog = new Promise<void>((resolve) => {
      finishClosingDialog = resolve;
    });
    platformEnv.isNative = true;
    platformEnv.isNativeIOS = true;
    getOAuthAccessToken.mockImplementation(async () => {
      callOrder.push('launchOAuth');
      return {
        accessToken: 'access-token',
        didUseOAuthSignIn: true,
        rollbackHandle: undefined,
      };
    });
    getBackgroundApiMocks().apiOAuthLogin.mockImplementation(async () => {
      callOrder.push('apiLogin');
    });
    const onComplete = jest.fn(() => {
      callOrder.push('closeDialog');
      return closingDialog;
    });
    const onLoginSuccess = jest.fn(async () => {
      callOrder.push('loginSuccess');
    });
    const onReopenAfterOAuthFailure = jest.fn();

    render(
      <PrimeLoginOAuthDialog
        onComplete={onComplete}
        onLoginSuccess={onLoginSuccess}
        onReopenAfterOAuthFailure={onReopenAfterOAuthFailure}
      />,
    );
    fireEvent.click(screen.getByTestId('prime-login-oauth-google-btn'));

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    expect(getOAuthAccessToken).not.toHaveBeenCalled();

    await act(async () => {
      finishClosingDialog();
      await closingDialog;
    });
    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalledTimes(1);
    });
    expect(callOrder).toEqual([
      'closeDialog',
      'launchOAuth',
      'apiLogin',
      'loginSuccess',
    ]);
    expect(onReopenAfterOAuthFailure).not.toHaveBeenCalled();
  });

  test('reopens the iOS dialog with recovery after account mismatch', async () => {
    const platformEnv = getPlatformEnvMock();
    const oauthMocks = getOAuthMocks();
    platformEnv.isNative = true;
    platformEnv.isNativeIOS = true;
    oauthMocks.getOAuthAccessToken.mockImplementation(async () => {
      oauthMocks.triggerAccountMismatch();
      throw new OneKeyLocalError('Account mismatch');
    });
    const onComplete = jest.fn().mockResolvedValue(undefined);
    const onCancel = jest.fn();
    const onReopenAfterOAuthFailure = jest.fn();

    render(
      <PrimeLoginOAuthDialog
        onComplete={onComplete}
        onCancel={onCancel}
        onReopenAfterOAuthFailure={onReopenAfterOAuthFailure}
      />,
    );
    fireEvent.click(screen.getByTestId('prime-login-oauth-google-btn'));

    await waitFor(() => {
      expect(onReopenAfterOAuthFailure).toHaveBeenCalledWith({
        showKeylessLogoutAction: true,
      });
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  test('keeps the existing success-then-close order outside iOS', async () => {
    const callOrder: string[] = [];
    const { getOAuthAccessToken } = getOAuthMocks();
    getOAuthAccessToken.mockImplementation(async () => {
      callOrder.push('launchOAuth');
      return {
        accessToken: 'access-token',
        didUseOAuthSignIn: true,
        rollbackHandle: undefined,
      };
    });
    getBackgroundApiMocks().apiOAuthLogin.mockImplementation(async () => {
      callOrder.push('apiLogin');
    });
    const onComplete = jest.fn(async () => {
      callOrder.push('closeDialog');
    });
    const onLoginSuccess = jest.fn(async () => {
      callOrder.push('loginSuccess');
    });

    render(
      <PrimeLoginOAuthDialog
        onComplete={onComplete}
        onLoginSuccess={onLoginSuccess}
      />,
    );
    fireEvent.click(screen.getByTestId('prime-login-oauth-google-btn'));

    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalledTimes(1);
    });
    expect(callOrder).toEqual([
      'launchOAuth',
      'apiLogin',
      'closeDialog',
      'loginSuccess',
    ]);
  });

  test('starts collapsed and can reopen without remounting the email flow', () => {
    render(
      <PrimeLoginOAuthDialog
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    const trigger = screen.getByTestId('prime-login-more-methods-trigger');
    const getContent = () =>
      screen.getByTestId('prime-login-more-methods-content');
    const getTransitionHeight = () =>
      screen
        .getByTestId('prime-login-more-methods-height-transition')
        .getAttribute('data-height');

    expect(mockEmailDialogMount).toHaveBeenCalledTimes(1);
    expect(mockEmailDialogUnmount).not.toHaveBeenCalled();
    expect(getTransitionHeight()).toBe('0');
    expect(getContent().getAttribute('aria-hidden')).toBe('true');
    expect(getContent().getAttribute('data-pointer-events')).toBe('none');
    expect(getContent().getAttribute('data-inert')).toBe('true');
    expect(
      getContent().getAttribute('data-accessibility-elements-hidden'),
    ).toBe('true');
    expect(getContent().getAttribute('data-important-for-accessibility')).toBe(
      'no-hide-descendants',
    );

    fireEvent.click(trigger);

    expect(getTransitionHeight()).toBe('240');
    expect(getContent().getAttribute('aria-hidden')).toBe('false');
    expect(getContent().getAttribute('data-pointer-events')).toBe('auto');
    expect(getContent().getAttribute('data-inert')).toBe('false');

    fireEvent.click(trigger);

    expect(getTransitionHeight()).toBe('0');
    expect(getContent().getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(trigger);

    expect(getTransitionHeight()).toBe('240');
    expect(getContent().getAttribute('aria-hidden')).toBe('false');
    expect(mockEmailDialogMount).toHaveBeenCalledTimes(1);
    expect(mockEmailDialogUnmount).not.toHaveBeenCalled();
    expect(screen.getByTestId('mock-prime-login-email-dialog')).toBeTruthy();
  });
});
