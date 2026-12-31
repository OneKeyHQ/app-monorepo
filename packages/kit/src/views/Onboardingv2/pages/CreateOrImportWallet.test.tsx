/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { OnboardingTestIDs } from '../testIDs';

import CreateOrImportWallet from './CreateOrImportWallet';

const mockFetchKeylessSunsetConfig = jest.fn<Promise<void>, []>();
const mockOpenKeylessLoginPage = jest.fn<void, []>();
let mockAccess = { canCreate: false, canRecover: false };
let mockIsSigningIn = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SizableText: () => null,
  useMedia: () => ({}),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      fetchKeylessSunsetConfig: () => mockFetchKeylessSunsetConfig(),
    },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../../../components/KeylessWallet/useKeylessSunset', () => ({
  useKeylessSunset: () => mockAccess,
}));
jest.mock('../../../components/ListItem', () => ({
  ListItem: ({
    title,
    onPress,
    testID,
    disabled,
  }: {
    title: string;
    onPress?: () => void;
    testID?: string;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      data-testid={testID}
      onClick={onPress}
      disabled={disabled}
    >
      {title}
    </button>
  ),
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock('../../../hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('../../LiteCard/hooks/useLiteCard', () => ({
  __esModule: true,
  default: () => ({}),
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
  OnboardingPage: ({ children }: { children: ReactNode }) => children,
  OnboardingSidebar: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../hooks/useCloudBackup', () => ({ useCloudBackup: () => ({}) }));
jest.mock('../hooks/useKeylessLocalExistenceLogin', () => ({
  useKeylessLocalExistenceLogin: () => ({
    enableKeylessWalletLoading: mockIsSigningIn,
    loadingProvider: null,
    openKeylessLoginPage: () => mockOpenKeylessLoginPage(),
  }),
}));
jest.mock('./KeylessOnboardingDebugPanel', () => ({
  KeylessOnboardingDebugPanel: () => null,
}));

describe('CreateOrImportWallet Keyless access', () => {
  it('updates the Keyless options as the phase changes', () => {
    const option = (key: string) =>
      screen.queryByTestId(
        OnboardingTestIDs.createOrImportWalletOptionBtn(key),
      );

    mockAccess = { canCreate: true, canRecover: true };
    const { rerender } = render(<CreateOrImportWallet />);
    expect(mockFetchKeylessSunsetConfig).toHaveBeenCalledTimes(1);
    expect(option('google')).toBeTruthy();
    expect(option('apple')).toBeTruthy();
    expect(option('keyless')).toBeNull();

    mockAccess = { canCreate: false, canRecover: true };
    rerender(<CreateOrImportWallet />);
    expect(option('google')).toBeNull();
    expect(option('apple')).toBeNull();
    // Import comes first, then Keyless leads the other options.
    const [importButton, keylessRow] = screen.getAllByRole('button');
    expect(importButton).toBe(option('phraseOrPrivateKey'));
    expect(keylessRow).toBe(option('keyless'));
    fireEvent.click(keylessRow);
    expect(mockOpenKeylessLoginPage).toHaveBeenCalledTimes(1);
    // A sign-in that began before the phase changed is still running.
    mockIsSigningIn = true;
    rerender(<CreateOrImportWallet />);
    expect(option('keyless')).toHaveProperty('disabled', true);
    mockIsSigningIn = false;

    mockAccess = { canCreate: false, canRecover: false };
    rerender(<CreateOrImportWallet />);
    expect(option('google')).toBeNull();
    expect(option('apple')).toBeNull();
    expect(option('keyless')).toBeNull();
  });
});
