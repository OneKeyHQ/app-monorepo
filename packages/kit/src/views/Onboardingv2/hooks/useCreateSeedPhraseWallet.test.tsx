/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EOnboardingPagesV2 } from '@onekeyhq/shared/src/routes';

import { useCreateSeedPhraseWallet } from './useCreateSeedPhraseWallet';

let mockIsFocused = true;
const mockPush = jest.fn();
const mockOnboard = jest.fn<void, [unknown]>();
const mockGenerateMnemonic = jest.fn<Promise<string>, []>();
const mockHasCachedPassword = jest.fn<Promise<boolean>, []>();

jest.mock('@react-navigation/core', () => ({
  useNavigation: () => ({ isFocused: () => mockIsFocused }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: { wallet: { onboard: (event: unknown) => mockOnboard(event) } },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { generateMnemonic: () => mockGenerateMnemonic() },
    servicePassword: {
      encodeSensitiveText: async ({ text }: { text: string }) =>
        `encoded:${text}`,
      hasCachedPassword: () => mockHasCachedPassword(),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: mockPush }),
}));

const params = { mnemonic: 'encoded:words', isWalletBackedUp: false };

describe('useCreateSeedPhraseWallet', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockIsFocused = true;
    mockGenerateMnemonic.mockResolvedValue('words');
    mockHasCachedPassword.mockResolvedValue(false);
  });

  it('asks for a new password when none is cached', async () => {
    const { result } = renderHook(() => useCreateSeedPhraseWallet());
    await act(() => result.current());

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      EOnboardingPagesV2.CreatePasscode,
      params,
    );
    expect(mockOnboard).not.toHaveBeenCalled();
  });

  it('creates the wallet right away when the password is cached', async () => {
    mockHasCachedPassword.mockResolvedValue(true);
    const { result } = renderHook(() => useCreateSeedPhraseWallet());
    await act(() => result.current());

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      EOnboardingPagesV2.FinalizeWalletSetup,
      params,
    );
    expect(mockOnboard).toHaveBeenCalledWith({ onboardMethod: 'createWallet' });
  });

  it('creates nothing once the user has opened another page', async () => {
    mockHasCachedPassword.mockImplementation(async () => {
      mockIsFocused = false;
      return true;
    });
    const { result } = renderHook(() => useCreateSeedPhraseWallet());
    await act(() => result.current());

    expect(mockPush).not.toHaveBeenCalled();
    expect(mockOnboard).not.toHaveBeenCalled();
  });

  it('ignores a second press while the first is running, then allows a retry', async () => {
    mockGenerateMnemonic.mockRejectedValueOnce(new Error('failed'));
    const { result } = renderHook(() => useCreateSeedPhraseWallet());
    await act(async () => {
      const first = result.current();
      await result.current();
      await expect(first).rejects.toThrow('failed');
    });
    expect(mockGenerateMnemonic).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await act(() => result.current());
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
