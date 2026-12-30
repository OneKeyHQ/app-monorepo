/** @jest-environment jsdom */

import { createIntl } from 'react-intl';

import { Dialog } from '@onekeyhq/components';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';

import {
  showKeylessOAuthRefreshRecoveryDialog,
  showKeylessWalletNotFoundDialog,
  showOneKeyIdOAuthAccountMismatchDialog,
} from './AccountMismatchDialog';

import type { IntlShape } from 'react-intl';

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    Description: 'DialogDescription',
    Footer: 'DialogFooter',
    show: jest.fn(() => ({
      close: jest.fn(),
      getForm: jest.fn(),
      isExist: jest.fn(() => true),
    })),
  },
  SizableText: 'SizableText',
  Toast: {
    error: jest.fn(),
  },
  YStack: 'YStack',
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceCloudBackup: {
      logoutFromGoogleDrive: jest.fn(),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNativeAndroid: false,
    isNativeIOS: false,
  },
}));

const mockFormatMessage = jest.fn(({ id }: { id: string }) => id);
const intl = {
  formatMessage: mockFormatMessage,
} as unknown as IntlShape;

const mockedDialogShow = Dialog.show as jest.MockedFunction<typeof Dialog.show>;

describe('showKeylessOAuthRefreshRecoveryDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('offers retry and provider reauthentication', async () => {
    const resultPromise = showKeylessOAuthRefreshRecoveryDialog({
      intl,
      provider: EOAuthSocialLoginProvider.Google,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options).toEqual(
      expect.objectContaining({
        title: ETranslations.global_connection_failed,
        description: ETranslations.keyless_verify_identity_desc,
        showCancelButton: true,
        onConfirmText: ETranslations.global_retry,
        onCancelText: ETranslations.continue_with_social_platform,
      }),
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.keyless_verify_identity_desc,
      },
      { provider: 'Google' },
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.continue_with_social_platform,
      },
      { platform: 'Google' },
    );

    (options.onConfirm as () => void)();

    await expect(resultPromise).resolves.toBe('retry');
  });

  test('returns reauthenticate when the fallback action is selected', async () => {
    const resultPromise = showKeylessOAuthRefreshRecoveryDialog({
      intl,
      provider: EOAuthSocialLoginProvider.Apple,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options.onCancelText).toBe(
      ETranslations.continue_with_social_platform,
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.continue_with_social_platform,
      },
      { platform: 'Apple' },
    );
    (options.onCancel as () => void)();

    await expect(resultPromise).resolves.toBe('reauthenticate');
  });

  test('returns dismiss when the dialog is closed', async () => {
    const resultPromise = showKeylessOAuthRefreshRecoveryDialog({
      intl,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options.onCancelText).toBe(
      ETranslations.continue_with_social_platform,
    );
    expect(mockFormatMessage).toHaveBeenCalledWith({
      id: ETranslations.google_or_apple__label,
    });
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.continue_with_social_platform,
      },
      { platform: ETranslations.google_or_apple__label },
    );
    await options.onClose?.();

    await expect(resultPromise).resolves.toBe('dismiss');
  });
});

describe('showKeylessWalletNotFoundDialog', () => {
  // Real English copy, so a value the message does not expect shows up here.
  const messages: Record<string, string> = enMessages;
  const enIntl = createIntl({ locale: 'en-US', messages });
  const text = (id: ETranslations, values?: Record<string, string>) =>
    enIntl.formatMessage({ id }, values);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('offers the other provider after the first miss', async () => {
    const onTryNextProvider = jest.fn();
    showKeylessWalletNotFoundDialog({
      intl: enIntl,
      email: 'alex@example.com',
      provider: EOAuthSocialLoginProvider.Google,
      nextProvider: EOAuthSocialLoginProvider.Apple,
      onTryNextProvider,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options).toEqual(
      expect.objectContaining({
        title: text(ETranslations.keyless_wallet_not_found__title),
        description: [
          text(ETranslations.keyless_wallet_not_found__desc, {
            email: 'alex@example.com',
            provider: 'Google',
          }),
          text(ETranslations.keyless_wallet_not_found_other_provider__desc, {
            provider: 'Apple',
          }),
        ].join('\n\n'),
        showCancelButton: false,
        onConfirmText: text(ETranslations.continue_with_social_platform, {
          platform: 'Apple',
        }),
      }),
    );

    let finishClosing: () => void = () => undefined;
    const close = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishClosing = resolve;
        }),
    );
    const confirming = (
      options.onConfirm as (dialog: {
        close: () => Promise<void>;
      }) => Promise<void>
    )({ close });
    expect(close).toHaveBeenCalledTimes(1);
    expect(onTryNextProvider).not.toHaveBeenCalled();
    finishClosing();
    await confirming;
    expect(onTryNextProvider).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['both accounts it checked', 'alex@example.com', undefined],
    ['only the account it checked', 'alex@example.com', 'Apple'],
    ['no account when it has no email', undefined, 'Apple'],
  ])('only closes when nothing is left to try, naming %s', (...args) => {
    const [, email, providerName] = args;
    showKeylessWalletNotFoundDialog({
      intl: enIntl,
      email,
      provider: providerName ? EOAuthSocialLoginProvider.Apple : undefined,
    });

    const discontinued = text(
      ETranslations.keyless_wallet_creation_discontinued__desc,
    );
    const notFound = text(ETranslations.keyless_wallet_not_found__desc, {
      email: 'alex@example.com',
      provider: providerName ?? text(ETranslations.google_or_apple__label),
    });
    expect(mockedDialogShow.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        description: email ? `${notFound}\n\n${discontinued}` : discontinued,
        showCancelButton: false,
        onConfirmText: text(ETranslations.global_close),
        onConfirm: undefined,
      }),
    );
  });
});

describe('showOneKeyIdOAuthAccountMismatchDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses the shared localized copy and directs provider mismatch to the linked provider', async () => {
    const resultPromise = showOneKeyIdOAuthAccountMismatchDialog({
      intl,
      mismatchedProvider: EOAuthSocialLoginProvider.Apple,
      continueProvider: EOAuthSocialLoginProvider.Google,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options).toEqual(
      expect.objectContaining({
        title: ETranslations.keyless_wallet_verify_pin_account_mismatch,
        description:
          ETranslations.onekey_id_oauth_reauth_account_mismatch__desc,
        showCancelButton: false,
        onConfirmText: ETranslations.continue_with_social_platform,
      }),
    );
    expect(options.onCancelText).toBeUndefined();
    expect(options.onCancel).toBeUndefined();
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.onekey_id_oauth_reauth_account_mismatch__desc,
      },
      { provider: 'Apple' },
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      { id: ETranslations.continue_with_social_platform },
      { platform: 'Google' },
    );

    (options.onConfirm as () => void)();

    await expect(resultPromise).resolves.toBe(true);
  });

  test('uses the same copy when the provider is correct but the account is not linked', async () => {
    const resultPromise = showOneKeyIdOAuthAccountMismatchDialog({
      intl,
      mismatchedProvider: EOAuthSocialLoginProvider.Google,
      continueProvider: EOAuthSocialLoginProvider.Google,
    });
    const options = mockedDialogShow.mock.calls[0][0];

    expect(options).toEqual(
      expect.objectContaining({
        description:
          ETranslations.onekey_id_oauth_reauth_account_mismatch__desc,
        onConfirmText: ETranslations.continue_with_social_platform,
      }),
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      {
        id: ETranslations.onekey_id_oauth_reauth_account_mismatch__desc,
      },
      { provider: 'Google' },
    );
    expect(mockFormatMessage).toHaveBeenCalledWith(
      { id: ETranslations.continue_with_social_platform },
      { platform: 'Google' },
    );

    await options.onClose?.();

    await expect(resultPromise).resolves.toBe(false);
  });
});
