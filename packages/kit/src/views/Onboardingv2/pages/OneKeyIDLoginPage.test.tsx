/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import { EOnboardingV2OneKeyIDLoginMode } from '@onekeyhq/shared/src/routes';

import OneKeyIDLoginPage from './OneKeyIDLoginPage';

const { Google, Apple } = EOAuthSocialLoginProvider;
const mockSignIn = jest.fn();
const mockStart = jest.fn<
  void,
  [
    {
      signInProvider: EOAuthSocialLoginProvider;
      onTryOtherProvider: (provider: EOAuthSocialLoginProvider) => void;
    },
  ]
>();
let mockCanRecover = true;
let mockMode = EOnboardingV2OneKeyIDLoginMode.KeylessCreateOrRestore;

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Anchor: () => null,
  AnimatePresence: () => null,
  Icon: () => null,
  SizableText: ({ children }: { children: ReactNode }) => children,
  Toast: { error: jest.fn() },
  YStack: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      wallet: { addWalletStarted: jest.fn(), walletAdded: jest.fn() },
    },
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({}));
jest.mock(
  '../../../components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../components/KeylessWallet/useKeylessSunset', () => ({
  useKeylessSunset: () => ({ canCreate: false, canRecover: mockCanRecover }),
}));
jest.mock('../../../components/KeylessWallet/useKeylessWallet', () => ({
  useKeylessWallet: () => ({ checkKeylessWalletLocalExistence: mockStart }),
}));
jest.mock('../../../components/ListItem', () => ({
  ListItem: ({
    children,
    disabled,
    onPress,
  }: {
    children: ReactNode;
    disabled?: boolean;
    onPress?: () => void;
  }) => (
    <button type="button" disabled={disabled || !onPress} onClick={onPress}>
      {children}
    </button>
  ),
}));
jest.mock('../../../components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({ signInWithSocialLogin: mockSignIn }),
}));
jest.mock('../../../hooks/useAppRoute', () => ({
  useAppRoute: () => ({ params: { mode: mockMode } }),
}));
jest.mock('../components/Layout', () => ({
  OnboardingPage: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('./KeylessOnboardingDebugPanel', () => ({
  KeylessOnboardingDebugPanel: () => null,
}));

describe('OneKeyIDLoginPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanRecover = true;
    mockMode = EOnboardingV2OneKeyIDLoginMode.KeylessCreateOrRestore;
  });

  it.each([true, false])(
    'uses live recovery access when the dialog retries (canRecover=%s)',
    async (canRecover) => {
      const { rerender } = render(<OneKeyIDLoginPage />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Google' }));
      });
      const { signInProvider, onTryOtherProvider } = mockStart.mock.calls[0][0];
      expect(signInProvider).toBe(Google);
      mockCanRecover = canRecover;
      rerender(<OneKeyIDLoginPage />);
      await act(async () => {
        onTryOtherProvider(Apple);
      });
      if (canRecover) {
        expect(mockStart).toHaveBeenCalledTimes(2);
        expect(mockStart.mock.calls[1][0].signInProvider).toBe(Apple);
        expect(Toast.error).not.toHaveBeenCalled();
        return;
      }
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(Toast.error).toHaveBeenCalledWith({
        title: ETranslations.global_not_available,
      });
      for (const name of ['Google', 'Apple']) {
        expect(screen.getByRole('button', { name })).toHaveProperty(
          'disabled',
          true,
        );
      }
    },
  );

  it.each([
    EOnboardingV2OneKeyIDLoginMode.KeylessResetPin,
    EOnboardingV2OneKeyIDLoginMode.KeylessVerifyPinOnly,
  ])('keeps identity verification available for %s', async (mode) => {
    mockCanRecover = false;
    mockMode = mode;
    render(<OneKeyIDLoginPage />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apple' }));
    });
    expect(mockSignIn).toHaveBeenCalledWith(Apple);
    expect(mockStart).not.toHaveBeenCalled();
  });
});
