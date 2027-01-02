/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { PasswordPromptDialogCancel } from '@onekeyhq/shared/src/errors/errors/appErrors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes';

import { OnboardingTestIDs } from '../testIDs';

import CreateOrImportWallet from './CreateOrImportWallet';

const mockPromptPasswordVerify = jest.fn<Promise<void>, []>();
const mockPush = jest.fn();
const mockAddWalletStarted = jest.fn<void, [unknown]>();
const mockFetchKeylessSunsetConfig = jest.fn<Promise<void>, []>();
const mockOpenKeylessLoginPage = jest.fn();
let mockKeylessCreationEnabled = false;
let mockKeylessRecoveryEnabled = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SizableText: () => null,
  useMedia: () => ({}),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      wallet: {
        addWalletStarted: (event: unknown) => mockAddWalletStarted(event),
      },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: { promptPasswordVerify: () => mockPromptPasswordVerify() },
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
  useKeylessSunset: () => ({
    canCreate: mockKeylessCreationEnabled,
    canRecover: mockKeylessRecoveryEnabled,
  }),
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
  default: () => ({ push: mockPush }),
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
    openKeylessLoginPage: mockOpenKeylessLoginPage,
    loadingProvider: null,
  }),
}));
jest.mock('./KeylessOnboardingDebugPanel', () => ({
  KeylessOnboardingDebugPanel: () => null,
}));

function pressImport() {
  fireEvent.click(
    screen.getByTestId(
      OnboardingTestIDs.createOrImportWalletOptionBtn('phraseOrPrivateKey'),
    ),
  );
}

function pressKeyTagImport() {
  fireEvent.click(screen.getByRole('button', { name: 'OneKey KeyTag' }));
}

describe('CreateOrImportWallet password check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockKeylessCreationEnabled = false;
    mockKeylessRecoveryEnabled = false;
  });

  it('waits for the password before navigating and ignores repeated presses', async () => {
    const passwordPrompt = Promise.withResolvers<void>();
    mockPromptPasswordVerify.mockReturnValueOnce(passwordPrompt.promise);
    render(<CreateOrImportWallet />);

    pressImport();
    pressImport();
    pressKeyTagImport();

    expect(mockPromptPasswordVerify).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockAddWalletStarted).not.toHaveBeenCalled();

    await act(async () => {
      passwordPrompt.resolve();
    });

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      EOnboardingPagesV2.ImportPhraseOrPrivateKey,
    );
    expect(mockAddWalletStarted).toHaveBeenCalledTimes(1);
  });

  it('stays on the options page when the password prompt is canceled and allows retry', async () => {
    mockPromptPasswordVerify
      .mockRejectedValueOnce(new PasswordPromptDialogCancel())
      .mockResolvedValueOnce(undefined);
    render(<CreateOrImportWallet />);

    await act(async () => {
      pressImport();
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockAddWalletStarted).not.toHaveBeenCalled();

    await act(async () => {
      pressImport();
    });
    expect(mockPromptPasswordVerify).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('checks the password before opening KeyTag import and stays on cancel', async () => {
    mockPromptPasswordVerify
      .mockRejectedValueOnce(new PasswordPromptDialogCancel())
      .mockResolvedValueOnce(undefined);
    render(<CreateOrImportWallet />);

    await act(async () => {
      pressKeyTagImport();
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockAddWalletStarted).not.toHaveBeenCalled();

    await act(async () => {
      pressKeyTagImport();
    });
    expect(mockPromptPasswordVerify).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(EOnboardingPagesV2.ImportKeyTag);
    expect(mockAddWalletStarted).toHaveBeenCalledWith({
      addMethod: 'ImportWallet',
      details: { importType: 'keyTag' },
      isSoftwareWalletOnlyUser: false,
    });
  });

  it('offers provider buttons when active, sign-in only during recovery, and neither after retirement', () => {
    const signIn = { name: ETranslations.keyless_wallet_sign_in__title };
    mockKeylessCreationEnabled = true;
    mockKeylessRecoveryEnabled = true;
    const { rerender } = render(<CreateOrImportWallet />);
    expect(
      screen.getByTestId(
        OnboardingTestIDs.createOrImportWalletOptionBtn('google'),
      ),
    ).toBeTruthy();
    expect(
      screen.getByTestId(
        OnboardingTestIDs.createOrImportWalletOptionBtn('apple'),
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', signIn)).toBeNull();

    mockKeylessCreationEnabled = false;
    mockKeylessRecoveryEnabled = true;
    rerender(<CreateOrImportWallet />);
    expect(
      screen.queryByTestId(
        OnboardingTestIDs.createOrImportWalletOptionBtn('google'),
      ),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', signIn));
    expect(mockOpenKeylessLoginPage).toHaveBeenCalledTimes(1);

    mockKeylessCreationEnabled = false;
    mockKeylessRecoveryEnabled = false;
    rerender(<CreateOrImportWallet />);
    expect(screen.queryByRole('button', signIn)).toBeNull();
  });
});
