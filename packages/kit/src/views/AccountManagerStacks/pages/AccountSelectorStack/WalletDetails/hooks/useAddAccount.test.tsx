/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  WALLET_TYPE_IMPORTED,
  WALLET_TYPE_WATCHING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { PasswordPromptDialogCancel } from '@onekeyhq/shared/src/errors/errors/appErrors';
import {
  EModalRoutes,
  EOnboardingPages,
  EOnboardingPagesV2,
  EOnboardingV2ImportPhraseOrPrivateKeyTab,
  EOnboardingV2Routes,
  ERootRoutes,
} from '@onekeyhq/shared/src/routes';

import { useAddAccount } from './useAddAccount';

const mockPromptPasswordVerify = jest.fn<Promise<void>, []>();
const mockResetToRoute = jest.fn<void, unknown[]>();
const mockPushModal = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  resetToRoute: (...args: unknown[]) => mockResetToRoute(...args),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    servicePassword: { promptPasswordVerify: () => mockPromptPasswordVerify() },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useCreateQrWallet',
  () => ({ useCreateQrWallet: () => ({}) }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({}),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({ useAccountSelectorActions: () => ({}) }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({}));

function renderAddAccount(walletId: string) {
  return renderHook(() =>
    useAddAccount({
      num: 0,
      isOthersUniversal: true,
      focusedWalletInfo: {
        wallet: { id: walletId } as IDBWallet,
        device: undefined,
      },
    }),
  );
}

describe('useAddAccount password check', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('waits for the password before opening the private key tab', async () => {
    const passwordPrompt = Promise.withResolvers<void>();
    mockPromptPasswordVerify.mockReturnValueOnce(passwordPrompt.promise);
    const { result } = renderAddAccount(WALLET_TYPE_IMPORTED);

    const addAccount = result.current.handleAddAccount();
    expect(mockPromptPasswordVerify).toHaveBeenCalledTimes(1);
    expect(mockResetToRoute).not.toHaveBeenCalled();

    passwordPrompt.resolve();
    await addAccount;

    expect(mockResetToRoute).toHaveBeenCalledWith(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.ImportPhraseOrPrivateKey,
        params: {
          defaultTab: EOnboardingV2ImportPhraseOrPrivateKeyTab.PrivateKey,
        },
      },
    });
  });

  it('stays in account management when the password prompt is canceled', async () => {
    mockPromptPasswordVerify.mockRejectedValueOnce(
      new PasswordPromptDialogCancel(),
    );
    const { result } = renderAddAccount(WALLET_TYPE_IMPORTED);

    await result.current.handleAddAccount();

    expect(mockPromptPasswordVerify).toHaveBeenCalledTimes(1);
    expect(mockResetToRoute).not.toHaveBeenCalled();
  });

  it('opens watch-only import without a password prompt', async () => {
    const { result } = renderAddAccount(WALLET_TYPE_WATCHING);

    await result.current.handleAddAccount();

    expect(mockPromptPasswordVerify).not.toHaveBeenCalled();
    expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.OnboardingModal, {
      screen: EOnboardingPages.ImportAddress,
    });
  });
});
