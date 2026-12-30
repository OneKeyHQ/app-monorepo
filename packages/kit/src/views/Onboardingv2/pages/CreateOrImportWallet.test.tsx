/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { OnboardingTestIDs } from '../testIDs';

import CreateOrImportWallet from './CreateOrImportWallet';

const mockFetchKeylessSunsetConfig = jest.fn<Promise<void>, []>();
let mockAccess = { canCreate: false, canRecover: false };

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
  }: {
    title: string;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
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
  useKeylessLocalExistenceLogin: () => ({}),
}));
jest.mock('./KeylessOnboardingDebugPanel', () => ({
  KeylessOnboardingDebugPanel: () => null,
}));

describe('CreateOrImportWallet Keyless access', () => {
  it('updates the Keyless sign-in and restore options as the phase changes', () => {
    const socialButtons = () =>
      ['google', 'apple']
        .map((provider) =>
          screen.queryByTestId(
            OnboardingTestIDs.createOrImportWalletOptionBtn(provider),
          ),
        )
        .filter(Boolean);
    const restore = () =>
      screen.queryByRole('button', { name: 'Restore Legacy Keyless Wallet' });

    mockAccess = { canCreate: true, canRecover: true };
    const { rerender } = render(<CreateOrImportWallet />);
    expect(mockFetchKeylessSunsetConfig).toHaveBeenCalledTimes(1);
    expect(socialButtons()).toHaveLength(2);
    expect(restore()).toBeNull();

    mockAccess = { canCreate: false, canRecover: true };
    rerender(<CreateOrImportWallet />);
    expect(socialButtons()).toHaveLength(0);
    expect(restore()).toBeTruthy();

    mockAccess = { canCreate: false, canRecover: false };
    rerender(<CreateOrImportWallet />);
    expect(socialButtons()).toHaveLength(0);
    expect(restore()).toBeNull();
  });
});
