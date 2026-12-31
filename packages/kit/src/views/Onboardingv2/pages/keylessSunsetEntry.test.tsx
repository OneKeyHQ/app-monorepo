/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { EOnboardingV2OneKeyIDLoginMode } from '@onekeyhq/shared/src/routes';

import { OnboardingTestIDs } from '../testIDs';

import CreateNewWallet from './CreateNewWallet';
import GetStarted from './GetStarted';
import OneKeyIDLoginPage from './OneKeyIDLoginPage';

const { Google, Apple } = EOAuthSocialLoginProvider;
const { KeylessCreateOrRestore, KeylessVerifyPinOnly } =
  EOnboardingV2OneKeyIDLoginMode;

const ACTIVE = { canCreate: true, canRecover: true };
const RECOVERY_ONLY = { canCreate: false, canRecover: true };
const RETIRED = { canCreate: false, canRecover: false };

let mockAccess = RECOVERY_ONLY;
let mockRouteParams: Record<string, unknown> = {};
const mockNavigation = { push: jest.fn() };
const mockFetchPhase = jest.fn<void, []>();
const mockCreateSeedPhraseWallet = jest.fn();
const mockHandleGoogleLogin = jest.fn();
const mockCheckKeylessWalletLocalExistence = jest.fn<
  Promise<void> | undefined,
  [
    {
      signInProvider: EOAuthSocialLoginProvider;
      onTryOtherProvider?: (provider: EOAuthSocialLoginProvider) => void;
    },
  ]
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  StyleSheet: {},
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
jest.mock('moti', () => ({ MotiView: () => null }));
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    <div data-testid={testID} onClick={onPress} role="presentation">
      {children}
    </div>
  );
  return {
    Anchor: Box,
    AnimatePresence: Box,
    Button: Box,
    Icon: () => null,
    SizableText: Box,
    Spinner: () => <span data-testid="spinner" />,
    Toast: {},
    XStack: Box,
    YStack: Box,
    useMedia: () => ({}),
  };
});
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      wallet: { addWalletStarted: jest.fn(), walletAdded: jest.fn() },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      acceptTermsConsent: async () => undefined,
      fetchKeylessSunsetConfig: () => mockFetchPhase(),
    },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock(
  '../../../components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../components/KeylessWallet/useKeylessSunset', () => ({
  useKeylessSunset: () => mockAccess,
}));
jest.mock('../../../components/KeylessWallet/useKeylessWallet', () => ({
  useKeylessWallet: () => ({
    checkKeylessWalletLocalExistence: mockCheckKeylessWalletLocalExistence,
  }),
}));
jest.mock('../../../components/ListItem', () => {
  const ListItem = ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  );
  ListItem.Text = ({ primary }: { primary?: ReactNode }) => primary;
  return { ListItem };
});
jest.mock('../../../components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({}),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../../hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('../../../routes/config/coldStartOnboardingState', () => ({
  useColdStart: () => undefined,
}));
jest.mock('../../Onboarding/pages/GetStarted/components', () => ({
  TermsAndPrivacy: () => null,
}));
jest.mock('../components/HeroAtmosphere', () => ({
  HeroAtmosphere: () => null,
}));
jest.mock('../components/Layout', () => ({
  OnboardingHeading: () => null,
  OnboardingIconButton: ({
    children,
    onPress,
    testID,
  }: {
    children: string;
    onPress: () => void;
    testID: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ),
  OnboardingOrDivider: () => null,
  OnboardingPage: ({ children }: { children: ReactNode }) => children,
  OnboardingSidebar: () => <div data-testid="sidebar" />,
}));
jest.mock('../hooks/useCreateSeedPhraseWallet', () => ({
  useCreateSeedPhraseWallet: () => mockCreateSeedPhraseWallet,
}));
jest.mock('../hooks/useKeylessLocalExistenceLogin', () => ({
  useKeylessLocalExistenceLogin: () => ({
    enableKeylessWalletLoading: false,
    loadingProvider: null,
    handleGoogleLogin: mockHandleGoogleLogin,
  }),
}));
jest.mock('./KeylessOnboardingDebugPanel', () => ({
  KeylessOnboardingDebugPanel: () => null,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
});

describe('GetStarted', () => {
  it.each([
    ['opens the create page while Keyless can be created', ACTIVE, 1, 0],
    ['creates a wallet right away afterwards', RECOVERY_ONLY, 0, 1],
    ['creates a wallet right away once retired', RETIRED, 0, 1],
  ])('%s', (_, access, pushed, created) => {
    mockAccess = access;
    render(<GetStarted />);
    // A first launch does not know the phase yet.
    expect(mockFetchPhase).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId(OnboardingTestIDs.createWalletButton));

    expect(mockNavigation.push).toHaveBeenCalledTimes(pushed);
    expect(mockCreateSeedPhraseWallet).toHaveBeenCalledTimes(created);
  });
});

describe('CreateNewWallet opened by a website', () => {
  beforeEach(() => {
    mockRouteParams = { fromExt: true, autoLoginKeylessProvider: Google };
  });

  it('starts the sign-in while Keyless can be created', () => {
    mockAccess = ACTIVE;
    render(<CreateNewWallet />);

    expect(mockHandleGoogleLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('sidebar')).toBeTruthy();
    expect(screen.queryByText('Apple')).toBeNull();
  });

  it('shows the sign-in page in its place when only recovery is left', async () => {
    mockAccess = RECOVERY_ONLY;
    render(<CreateNewWallet />);

    expect(
      screen.queryByTestId(OnboardingTestIDs.createNewWalletSeedPhraseBtn),
    ).toBeNull();
    expect(mockHandleGoogleLogin).not.toHaveBeenCalled();
    expect(mockCheckKeylessWalletLocalExistence).not.toHaveBeenCalled();
    expect(screen.queryByText('Google')).toBeTruthy();
    expect(screen.queryByText('Apple')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByText('Google'));
    });
    expect(mockCheckKeylessWalletLocalExistence.mock.calls[0][0]).toMatchObject(
      { signInProvider: Google, onTryOtherProvider: undefined },
    );
  });

  it('offers a recovery phrase wallet once retired', () => {
    mockAccess = RETIRED;
    render(<CreateNewWallet />);

    expect(mockHandleGoogleLogin).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByTestId(OnboardingTestIDs.createNewWalletSeedPhraseBtn),
    );
    expect(mockCreateSeedPhraseWallet).toHaveBeenCalledTimes(1);
  });

  it('only offers a recovery phrase wallet when no provider was requested', () => {
    mockAccess = RECOVERY_ONLY;
    mockRouteParams = {};
    render(<CreateNewWallet />);

    expect(
      screen.queryByTestId(OnboardingTestIDs.createNewWalletSeedPhraseBtn),
    ).toBeTruthy();
    expect(screen.queryByTestId('sidebar')).toBeNull();
    expect(screen.queryByText('Google')).toBeNull();
  });
});

describe('OneKeyIDLoginPage', () => {
  it.each([
    [
      'while Keyless can be created',
      ACTIVE,
      KeylessCreateOrRestore,
      'choose_keyless_account__desc',
    ],
    [
      'when the PIN page asks again',
      RECOVERY_ONLY,
      KeylessCreateOrRestore,
      'keyless_verify_identity_desc',
    ],
    [
      'when verifying the PIN',
      RECOVERY_ONLY,
      KeylessVerifyPinOnly,
      'keyless_verify_identity_desc',
    ],
  ])('keeps to the requested provider %s', (_, access, mode, description) => {
    mockAccess = access;
    mockRouteParams = { mode, provider: Google };
    render(<OneKeyIDLoginPage />);

    expect(screen.queryByText(description)).toBeTruthy();
    expect(screen.queryByText('Google')).toBeTruthy();
    expect(screen.queryByText('Apple')).toBeNull();
  });

  it.each([
    [Google, 'Google'],
    [Apple, 'Apple'],
  ] as const)(
    'does not offer another sign-in after a locked %s lookup',
    async (provider, label) => {
      mockAccess = RECOVERY_ONLY;
      mockRouteParams = { mode: KeylessCreateOrRestore, provider };
      render(<OneKeyIDLoginPage />);
      await act(async () => {
        fireEvent.click(screen.getByText(label));
      });
      expect(mockCheckKeylessWalletLocalExistence).toHaveBeenCalledWith({
        signInProvider: provider,
        onTryOtherProvider: undefined,
      });
    },
  );

  it('shows both providers for recovery and switches to the other on request', async () => {
    mockAccess = RECOVERY_ONLY;
    mockRouteParams = { mode: KeylessCreateOrRestore };
    render(<OneKeyIDLoginPage />);
    expect(
      screen.queryByText('keyless_wallet_linked_account__desc'),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByText('Google'));
    });
    expect(mockCheckKeylessWalletLocalExistence).toHaveBeenCalledTimes(1);
    const [{ signInProvider, onTryOtherProvider }] =
      mockCheckKeylessWalletLocalExistence.mock.calls[0];
    expect(signInProvider).toBe(Google);

    const secondSignIn = Promise.withResolvers<void>();
    mockCheckKeylessWalletLocalExistence.mockReturnValueOnce(
      secondSignIn.promise,
    );
    await act(async () => {
      onTryOtherProvider?.(Apple);
    });
    expect(mockCheckKeylessWalletLocalExistence).toHaveBeenCalledTimes(2);
    expect(mockCheckKeylessWalletLocalExistence.mock.calls[1][0]).toMatchObject(
      { signInProvider: Apple },
    );
    // The spinner belongs to the provider that is signing in now.
    expect(
      screen
        .getByText('Apple')
        .closest('button')
        ?.contains(screen.getByTestId('spinner')),
    ).toBe(true);

    await act(async () => {
      secondSignIn.resolve();
    });
    expect(screen.queryByTestId('spinner')).toBeNull();
  });
});
