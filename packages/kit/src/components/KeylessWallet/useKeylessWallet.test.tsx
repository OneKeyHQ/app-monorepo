/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import {
  OAuthLoginCancelError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { EKeylessCreateWithOneKeyIdPrepareStatus } from '@onekeyhq/shared/src/keylessWallet/keylessWalletTypes';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import {
  EOnboardingPagesV2,
  EOnboardingV2OneKeyIDLoginMode,
  EOnboardingV2Routes,
} from '@onekeyhq/shared/src/routes/onboardingv2';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { keylessOnboardingCache, useKeylessWallet } from './useKeylessWallet';

import type { showKeylessWalletNotFoundDialog } from './AccountMismatchDialog';

type IAsyncCall = [params?: unknown];

const { Google, Apple } = EOAuthSocialLoginProvider;
const { ConfirmCurrentOneKeyId, NeedLegacyOAuthBind, NeedOneKeyIdOAuthLogin } =
  EKeylessCreateWithOneKeyIdPrepareStatus;

const ACTIVE = {
  canCreate: true,
  canRecover: true,
  phase: EKeylessSunsetPhase.Active,
};
const RECOVERY_ONLY = {
  canCreate: false,
  canRecover: true,
  phase: EKeylessSunsetPhase.RecoveryOnly,
};

let mockAccess = RECOVERY_ONLY;
let mockRetired = false;
const mockNavigate = jest.fn();
const mockSignInWithSocialLogin = jest.fn<Promise<unknown>, IAsyncCall>();
const mockPersistKeylessOAuthSession = jest.fn<Promise<unknown>, IAsyncCall>();
const mockRunIdentityExit = jest.fn<Promise<unknown>, IAsyncCall>();
const mockShowNotFoundDialog = jest.fn<
  void,
  Parameters<typeof showKeylessWalletNotFoundDialog>
>();
const mockShowSessionConflictDialog = jest.fn<Promise<boolean>, IAsyncCall>();
const mockPrepare = jest.fn<Promise<unknown>, IAsyncCall>();
const mockIsCreatedOnServer = jest.fn<Promise<boolean>, IAsyncCall>();
const mockGetConflictInfo = jest.fn<Promise<unknown>, IAsyncCall>();
const mockGetSameEmailAccountStatus = jest.fn<Promise<unknown>, IAsyncCall>();
const mockGetLocalUserInfo = jest.fn<Promise<unknown>, []>();
const mockIsLoggedIn = jest.fn<Promise<boolean>, []>();
const mockIsIdentityBound = jest.fn<Promise<boolean>, IAsyncCall>();
const mockClearLostSignIn = jest.fn<Promise<unknown>, IAsyncCall>();
const mockApiOAuthLogin = jest.fn<Promise<void>, IAsyncCall>();
const mockRollbackSession = jest.fn<Promise<void>, IAsyncCall>();
const mockThrowLoginError = jest.fn<never, [{ reason: string }]>();

const mockIntl = {
  locale: 'en-US',
  formatMessage: ({ id }: { id: string }) => id,
};
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@onekeyhq/components', () => ({
  Dialog: { show: jest.fn() },
  Toast: { error: jest.fn(), success: jest.fn() },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
  useKeylessLastCancelVerifyPinTimeAtom: () => [undefined, jest.fn()],
  useKeylessPinConfirmStatusAtom: () => [undefined, jest.fn()],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: { get: async () => ({ enabled: false }) },
}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { withErrorAutoToast: (run: () => Promise<unknown>) => run() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({
        phase: mockRetired ? EKeylessSunsetPhase.Retired : mockAccess.phase,
      }),
    },
    serviceKeylessWallet: {
      apiGetKeylessSameEmailAccountStatus: (params: unknown) =>
        mockGetSameEmailAccountStatus(params),
      getIncomingKeylessOAuthSessionConflictInfo: (params: unknown) =>
        mockGetConflictInfo(params),
      isKeylessWalletCreatedOnServer: (params: unknown) =>
        mockIsCreatedOnServer(params),
      prepareKeylessCreateWithOneKeyId: (params: unknown) =>
        mockPrepare(params),
    },
    servicePassword: {
      decodeSensitiveText: async ({ encodedText }: { encodedText: string }) =>
        encodedText,
      encodeSensitiveText: async ({ text }: { text: string }) => text,
    },
    servicePrime: {
      apiOAuthLogin: (params: unknown) => mockApiOAuthLogin(params),
      clearOneKeyIdAuthStateIfNoActiveToken: (params: unknown) =>
        mockClearLostSignIn(params),
      getLocalUserInfo: () => mockGetLocalUserInfo(),
      isLoggedIn: () => mockIsLoggedIn(),
      isOAuthIdentityBoundToCurrentOneKeyId: (params: unknown) =>
        mockIsIdentityBound(params),
      rollbackProvisionalKeylessOAuthSession: (params: unknown) =>
        mockRollbackSession(params),
    },
  },
}));
jest.mock('../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ navigate: mockNavigate }),
}));
jest.mock('../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({}),
}));
jest.mock(
  '../../views/Prime/components/OneKeyIdLegacyOAuthBind/OneKeyIdLegacyOAuthBind',
  () => ({ showOneKeyIdLegacyOAuthBindDialog: jest.fn() }),
);
jest.mock('../../views/Prime/components/oneKeyIdLoginToastUtils', () => ({
  throwLocalizedOneKeyIdLoginError: (params: { reason: string }) =>
    mockThrowLoginError(params),
}));
jest.mock('../OneKeyAuth/extOneKeyIdAuthExpandTab', () => ({
  redirectKeylessOneKeyIdAuthToExtExpandTab: jest.fn(),
  shouldRunOneKeyIdAuthInExtExpandTab: () => false,
}));
jest.mock('../OneKeyAuth/useIdentityExitFlow', () => ({
  useIdentityExitFlow: () => ({
    run: (params: unknown) => mockRunIdentityExit(params),
  }),
}));
jest.mock('../OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    persistKeylessOAuthSession: mockPersistKeylessOAuthSession,
    signInWithSocialLogin: mockSignInWithSocialLogin,
  }),
}));
jest.mock('./AccountMismatchDialog', () => ({
  showKeylessOneKeyIdSessionConflictDialog: (params: unknown) =>
    mockShowSessionConflictDialog(params),
  showKeylessWalletNotFoundDialog: (
    ...args: Parameters<typeof showKeylessWalletNotFoundDialog>
  ) => mockShowNotFoundDialog(...args),
}));
jest.mock('./useKeylessSunset', () => ({
  useKeylessSunset: () => mockAccess,
}));

function buildToken(email?: string) {
  const payload = Buffer.from(JSON.stringify({ email })).toString('base64url');
  return `header.${payload}.signature`;
}

function mockSignIn(email?: string) {
  const accessToken = buildToken(email);
  mockSignInWithSocialLogin.mockResolvedValueOnce({
    session: { accessToken, refreshToken: 'refresh-token' },
  });
  return accessToken;
}

// The OneKey ID that is signed in before the user picks an account.
function mockOneKeyId({
  status,
  hasSession = true,
}: {
  status: EKeylessCreateWithOneKeyIdPrepareStatus;
  hasSession?: boolean;
}) {
  let isLoggedIn = true;
  const signOut = async () => {
    isLoggedIn = false;
    return { status: 'completed' };
  };
  mockGetLocalUserInfo.mockImplementation(async () => ({
    isLoggedIn,
    isLoggedInOnServer: isLoggedIn,
  }));
  mockIsLoggedIn.mockImplementation(async () => isLoggedIn && hasSession);
  mockPrepare.mockImplementation(async () => ({
    status: isLoggedIn ? status : NeedOneKeyIdOAuthLogin,
    displayEmail: 'current@example.com',
  }));
  mockRunIdentityExit.mockImplementation(signOut);
  mockClearLostSignIn.mockImplementation(signOut);
}

function setup() {
  const onTryOtherProvider = jest.fn();
  const { result, rerender, unmount } = renderHook(() => useKeylessWallet());
  // Returns while the sign-in is still running, so that a test can change
  // something in the middle of it.
  const startSignIn = (signInProvider: EOAuthSocialLoginProvider) => {
    let pending = Promise.resolve();
    act(() => {
      pending = result.current.checkKeylessWalletLocalExistence({
        signInProvider,
        onTryOtherProvider,
      });
    });
    return pending;
  };
  return {
    onTryOtherProvider,
    rerender,
    unmount,
    startSignIn,
    signIn: async (signInProvider: EOAuthSocialLoginProvider) => {
      await act(async () => {
        await startSignIn(signInProvider);
      });
    },
  };
}

function expectNothingStored() {
  expect(mockPersistKeylessOAuthSession).not.toHaveBeenCalled();
  expect(mockApiOAuthLogin).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(keylessOnboardingCache.get('socialLoginToken')).toBeUndefined();
}

describe('Keyless sign-in after creating is turned off', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    keylessOnboardingCache.clear();
    mockAccess = RECOVERY_ONLY;
    mockRetired = false;
    mockPrepare.mockResolvedValue({ status: NeedOneKeyIdOAuthLogin });
    mockIsCreatedOnServer.mockResolvedValue(true);
    mockGetConflictInfo.mockResolvedValue({ hasConflict: false });
    mockGetSameEmailAccountStatus.mockResolvedValue({
      isSameEmailAccountAtOldVersion: false,
    });
    mockPersistKeylessOAuthSession.mockResolvedValue({
      rollbackHandle: 'rollback-handle',
    });
    mockGetLocalUserInfo.mockResolvedValue({
      isLoggedIn: false,
      isLoggedInOnServer: false,
    });
    mockThrowLoginError.mockImplementation(({ reason }) => {
      throw new OneKeyLocalError(reason);
    });
  });

  afterAll(() => {
    keylessOnboardingCache.clear();
  });

  it('signs in and asks for the PIN when the account has a wallet', async () => {
    const accessToken = mockSignIn('alex@example.com');
    const { signIn } = setup();
    await signIn(Google);

    expect(mockIsCreatedOnServer).toHaveBeenCalledWith({ token: accessToken });
    expect(mockPersistKeylessOAuthSession).toHaveBeenCalledWith({
      accessToken,
      refreshToken: 'refresh-token',
    });
    expect(mockApiOAuthLogin).toHaveBeenCalledWith({ accessToken });
    expect(mockRollbackSession).not.toHaveBeenCalled();
    // The wallet is looked up before anything is stored.
    expect(mockIsCreatedOnServer.mock.invocationCallOrder[0]).toBeLessThan(
      mockPersistKeylessOAuthSession.mock.invocationCallOrder[0],
    );
    expect(keylessOnboardingCache.get('socialLoginToken')).toBe(accessToken);
    expect(keylessOnboardingCache.get('realmTokenState')).toBe(
      'readyForNextExchange',
    );
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: {
        screen: EOnboardingPagesV2.VerifyPin,
        params: {
          mode: EOnboardingV2OneKeyIDLoginMode.KeylessCreateOrRestore,
        },
      },
    });
    expect(mockShowNotFoundDialog).not.toHaveBeenCalled();
  });

  it.each([
    ['with Google or Apple', ConfirmCurrentOneKeyId],
    ['by email', NeedLegacyOAuthBind],
  ])('keeps the same account signed in %s', async (_, status) => {
    mockOneKeyId({ status });
    mockIsIdentityBound.mockResolvedValue(true);
    mockSignIn('alex@example.com');
    const { signIn } = setup();
    await signIn(Google);

    expect(mockShowSessionConflictDialog).not.toHaveBeenCalled();
    expect(mockPersistKeylessOAuthSession).toHaveBeenCalledTimes(1);
    expect(mockApiOAuthLogin).not.toHaveBeenCalled();
    expect(mockRollbackSession).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  describe.each([
    ['with Google or Apple', ConfirmCurrentOneKeyId],
    ['by email', NeedLegacyOAuthBind],
  ])('when another account is signed in %s', (_, status) => {
    beforeEach(() => {
      mockOneKeyId({ status });
      mockIsIdentityBound.mockResolvedValue(false);
      mockGetConflictInfo.mockImplementation(async () => ({
        hasConflict:
          status === ConfirmCurrentOneKeyId && (await mockIsLoggedIn()),
        currentOneKeyIdEmail: 'current@example.com',
      }));
    });

    it('switches to the account of the wallet once the user agrees', async () => {
      mockShowSessionConflictDialog.mockResolvedValue(true);
      const accessToken = mockSignIn('alex@example.com');
      const { signIn } = setup();
      await signIn(Google);

      expect(mockShowSessionConflictDialog).toHaveBeenCalledTimes(1);
      expect(mockShowSessionConflictDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          currentOneKeyIdEmail: 'current@example.com',
        }),
      );
      expect(mockRunIdentityExit).toHaveBeenCalledWith({
        type: 'switchOneKeyIdAccount',
        scene: 'keylessOnboarding',
      });
      expect(mockRunIdentityExit.mock.invocationCallOrder[0]).toBeLessThan(
        mockPersistKeylessOAuthSession.mock.invocationCallOrder[0],
      );
      expect(mockApiOAuthLogin).toHaveBeenCalledWith({ accessToken });
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    });

    it('does not switch if recovery retires while awaiting confirmation', async () => {
      mockShowSessionConflictDialog.mockImplementation(async () => {
        mockRetired = true;
        return true;
      });
      mockSignIn('alex@example.com');
      const { signIn } = setup();
      await expect(signIn(Google)).rejects.toThrow(
        ETranslations.global_not_available,
      );
      expect(mockRunIdentityExit).not.toHaveBeenCalled();
      expectNothingStored();
    });

    it.each([
      ['declines', false, undefined, true],
      ['cancels signing out', true, 'cancelled', true],
      ['cannot be signed out', true, 'blocked', false],
    ])(
      'changes nothing when the user %s',
      async (__, confirmed, exitStatus, isCancel) => {
        mockShowSessionConflictDialog.mockResolvedValue(confirmed);
        mockRunIdentityExit.mockResolvedValue({ status: exitStatus });
        mockSignIn('alex@example.com');
        const { signIn } = setup();

        const error: unknown = await signIn(Google).catch((e: unknown) => e);
        // The sign-in page only counts other errors as failures.
        expect(error).toBeInstanceOf(Error);
        expect(error instanceof OAuthLoginCancelError).toBe(isCancel);
        expect(mockRunIdentityExit).toHaveBeenCalledTimes(confirmed ? 1 : 0);
        expectNothingStored();
      },
    );
  });

  it('replaces a OneKey ID sign-in that lost its session without asking', async () => {
    mockOneKeyId({ status: ConfirmCurrentOneKeyId, hasSession: false });
    const accessToken = mockSignIn('alex@example.com');
    const { signIn } = setup();
    await signIn(Google);

    expect(mockShowSessionConflictDialog).not.toHaveBeenCalled();
    expect(mockClearLostSignIn.mock.invocationCallOrder[0]).toBeLessThan(
      mockPersistKeylessOAuthSession.mock.invocationCallOrder[0],
    );
    expect(mockApiOAuthLogin).toHaveBeenCalledWith({ accessToken });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('stores nothing when the account has no wallet and offers the other provider', async () => {
    mockIsCreatedOnServer.mockResolvedValue(false);
    mockSignIn('alex@example.com');
    const { onTryOtherProvider, signIn } = setup();
    await signIn(Google);

    expectNothingStored();
    expect(mockShowNotFoundDialog).toHaveBeenCalledTimes(1);
    const params = mockShowNotFoundDialog.mock.calls[0][0];
    expect(params).toMatchObject({
      email: 'alex@example.com',
      provider: Google,
      nextProvider: Apple,
    });
    params.onTryNextProvider?.();
    expect(onTryOtherProvider).toHaveBeenCalledWith(Apple);
  });

  it('blocks an open dialog retry if the background retires before the page updates', async () => {
    mockIsCreatedOnServer.mockResolvedValueOnce(false);
    mockSignIn('alex@example.com');
    const { signIn, onTryOtherProvider } = setup();
    await signIn(Google);
    const { onTryNextProvider } = mockShowNotFoundDialog.mock.calls[0][0];
    mockRetired = true;
    onTryOtherProvider.mockImplementation(signIn);
    onTryNextProvider?.();
    await expect(onTryOtherProvider.mock.results[0].value).rejects.toThrow(
      ETranslations.global_not_available,
    );
    expect(mockSignInWithSocialLogin).toHaveBeenCalledTimes(1);
    expect(mockRunIdentityExit).not.toHaveBeenCalled();
    expectNothingStored();
  });

  it('checks again after conflict lookup before storing a session', async () => {
    mockGetConflictInfo.mockImplementation(async () => {
      mockRetired = true;
      return { hasConflict: false };
    });
    mockSignIn('alex@example.com');
    const { signIn } = setup();
    await expect(signIn(Google)).rejects.toThrow(
      ETranslations.global_not_available,
    );
    expectNothingStored();
  });

  it('rolls back if recovery retires while reading local user info before login', async () => {
    const lookup = Promise.withResolvers<unknown>();
    mockGetLocalUserInfo.mockReturnValueOnce(lookup.promise);
    mockSignIn('alex@example.com');
    const { startSignIn } = setup();
    const pending = startSignIn(Google);
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      mockPersistKeylessOAuthSession.mock.invocationCallOrder[0],
    ).toBeLessThan(mockGetLocalUserInfo.mock.invocationCallOrder[0]);
    mockRetired = true;
    await act(async () => {
      lookup.resolve({ isLoggedIn: false, isLoggedInOnServer: false });
      await expect(pending).rejects.toThrow(ETranslations.global_not_available);
    });
    expect(mockRollbackSession).toHaveBeenCalledTimes(1);
    expect(mockRollbackSession).toHaveBeenCalledWith({
      rollbackHandle: 'rollback-handle',
    });
    expect(mockApiOAuthLogin).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each(['login', 'reauthentication'])(
    'preserves the local user lookup error even if rollback fails during %s',
    async (operation) => {
      if (operation === 'reauthentication') {
        mockAccess = ACTIVE;
        mockPrepare.mockResolvedValue({
          status:
            EKeylessCreateWithOneKeyIdPrepareStatus.NeedOneKeyIdOAuthReauth,
        });
        mockGetLocalUserInfo.mockResolvedValueOnce({
          isLoggedIn: true,
          onekeyUserId: 'current',
        });
        mockIsIdentityBound.mockResolvedValue(true);
      }
      const error = new Error('Local user lookup failed');
      mockGetLocalUserInfo.mockRejectedValueOnce(error);
      mockRollbackSession.mockRejectedValueOnce(new Error('Rollback failed'));
      mockSignIn('alex@example.com');
      const { signIn } = setup();

      await expect(signIn(Google)).rejects.toBe(error);
      expect(mockRollbackSession).toHaveBeenCalledTimes(1);
      expect(mockRollbackSession).toHaveBeenCalledWith({
        rollbackHandle: 'rollback-handle',
      });
      expect(mockApiOAuthLogin).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it('discards the OAuth result if the page has just observed retirement', async () => {
    const login = Promise.withResolvers<unknown>();
    mockSignInWithSocialLogin.mockReturnValueOnce(login.promise);
    const { startSignIn, rerender } = setup();
    const pending = startSignIn(Apple);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockSignInWithSocialLogin).toHaveBeenCalledWith(Apple);
    mockAccess = { ...RECOVERY_ONLY, canRecover: false };
    rerender();
    await act(async () => {
      login.resolve({
        session: { accessToken: buildToken(), refreshToken: 'refresh-token' },
      });
      await expect(pending).rejects.toThrow(ETranslations.global_not_available);
    });
    expect(mockIsCreatedOnServer).not.toHaveBeenCalled();
    expectNothingStored();
  });

  it('stops before VerifyPin if recovery retires during the last account lookup', async () => {
    mockGetSameEmailAccountStatus.mockImplementation(async () => {
      mockRetired = true;
      return { isSameEmailAccountAtOldVersion: false };
    });
    mockSignIn('alex@example.com');
    const { signIn } = setup();
    await expect(signIn(Google)).rejects.toThrow(
      ETranslations.global_not_available,
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(keylessOnboardingCache.get('socialLoginToken')).toBeUndefined();
  });

  it.each([
    ['names both providers for one email', 'alex@example.com', undefined],
    ['names the last provider for two emails', 'alex@icloud.example', Apple],
    ['names the last provider without an email', undefined, Apple],
  ])(
    'stops offering a provider once both missed: %s',
    async (_, secondEmail, provider) => {
      mockIsCreatedOnServer.mockResolvedValue(false);
      const { signIn } = setup();
      mockSignIn('alex@example.com');
      await signIn(Google);
      mockSignIn(secondEmail);
      await signIn(Apple);

      expectNothingStored();
      expect(mockShowNotFoundDialog).toHaveBeenCalledTimes(2);
      expect(mockShowNotFoundDialog.mock.calls[1][0]).toMatchObject({
        email: secondEmail,
        provider,
        nextProvider: undefined,
        onTryNextProvider: undefined,
      });
    },
  );

  it('stores nothing when the sign-in or the lookup fails', async () => {
    const { signIn } = setup();
    mockSignInWithSocialLogin.mockResolvedValueOnce({ session: undefined });
    await expect(signIn(Google)).rejects.toThrow('session token not found');

    mockSignIn('alex@example.com');
    mockIsCreatedOnServer.mockRejectedValueOnce(new Error('offline'));
    await expect(signIn(Google)).rejects.toThrow('offline');

    expect(mockShowNotFoundDialog).not.toHaveBeenCalled();
    expectNothingStored();
  });

  it('can sign in again after the page was left during the lookup', async () => {
    const lookup = Promise.withResolvers<boolean>();
    mockIsCreatedOnServer.mockReturnValueOnce(lookup.promise);
    mockSignIn('alex@example.com');
    const { signIn, startSignIn, unmount } = setup();
    const first = startSignIn(Google);
    unmount();
    lookup.resolve(false);
    await first;

    mockSignIn('alex@example.com');
    await signIn(Apple);
    expect(mockSignInWithSocialLogin).toHaveBeenLastCalledWith(Apple);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('only recovers when creating is turned off during the sign-in', async () => {
    mockAccess = ACTIVE;
    mockIsCreatedOnServer.mockResolvedValue(false);
    const login = Promise.withResolvers<unknown>();
    mockSignInWithSocialLogin.mockReturnValueOnce(login.promise);
    const { startSignIn, rerender } = setup();
    const pending = startSignIn(Google);
    mockAccess = RECOVERY_ONLY;
    rerender();
    login.resolve({
      session: {
        accessToken: buildToken('alex@example.com'),
        refreshToken: 'refresh-token',
      },
    });
    await act(async () => {
      await pending;
    });

    expectNothingStored();
    expect(mockShowNotFoundDialog).toHaveBeenCalledTimes(1);
  });

  it('restores the previous session when signing in to OneKey ID is rejected', async () => {
    mockApiOAuthLogin.mockRejectedValue(
      Object.assign(new Error('Unauthorized'), { httpStatusCode: 401 }),
    );
    mockSignIn('alex@example.com');
    const { signIn } = setup();

    await expect(signIn(Google)).rejects.toThrow('Unauthorized');
    expect(mockRollbackSession).toHaveBeenCalledTimes(1);
    expect(mockRollbackSession).toHaveBeenCalledWith({
      rollbackHandle: 'rollback-handle',
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps the session for a retry after a transient login failure', async () => {
    const error = Object.assign(new Error('Unavailable'), {
      httpStatusCode: 503,
    });
    mockApiOAuthLogin.mockRejectedValueOnce(error);
    mockSignIn('alex@example.com');
    const { signIn } = setup();

    await expect(signIn(Google)).rejects.toBe(error);
    expect(mockRollbackSession).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([
    EKeylessCreateWithOneKeyIdPrepareStatus.LocalKeylessExists,
    EKeylessCreateWithOneKeyIdPrepareStatus.LocalKeylessDataUnavailable,
  ])(
    'stops before storing or restoring if preparation changes to %s during OAuth',
    async (status) => {
      const login = Promise.withResolvers<unknown>();
      mockSignInWithSocialLogin.mockReturnValueOnce(login.promise);
      const { startSignIn } = setup();
      const pending = startSignIn(Google);
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockPrepare).toHaveBeenCalledTimes(1);
      expect(mockSignInWithSocialLogin).toHaveBeenCalledWith(Google);
      mockPrepare.mockResolvedValue({ status, walletId: 'hd-keyless-1' });
      await act(async () => {
        login.resolve({
          session: { accessToken: buildToken(), refreshToken: 'refresh-token' },
        });
        if (
          status ===
          EKeylessCreateWithOneKeyIdPrepareStatus.LocalKeylessDataUnavailable
        ) {
          await expect(pending).rejects.toThrow('local data unavailable');
        } else {
          await pending;
          expect(Dialog.show).toHaveBeenCalledTimes(1);
        }
      });
      expect(mockPrepare).toHaveBeenCalledTimes(2);
      expect(mockClearLostSignIn).not.toHaveBeenCalled();
      expect(mockRunIdentityExit).not.toHaveBeenCalled();
      expect(mockGetConflictInfo).not.toHaveBeenCalled();
      expectNothingStored();
    },
  );

  it('does not ask to sign in when a wallet is already on this device', async () => {
    mockPrepare.mockResolvedValue({
      status: EKeylessCreateWithOneKeyIdPrepareStatus.LocalKeylessExists,
    });
    const { signIn } = setup();
    await signIn(Google);

    expect(mockSignInWithSocialLogin).not.toHaveBeenCalled();
    expectNothingStored();
  });

  it('still leads to a new PIN while creating is allowed', async () => {
    mockAccess = ACTIVE;
    mockIsCreatedOnServer.mockResolvedValue(false);
    const accessToken = mockSignIn('alex@example.com');
    const { signIn } = setup();
    await signIn(Google);

    expect(mockShowNotFoundDialog).not.toHaveBeenCalled();
    expect(mockApiOAuthLogin).toHaveBeenCalledWith({ accessToken });
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Onboarding, {
      screen: EOnboardingV2Routes.OnboardingV2,
      params: { screen: EOnboardingPagesV2.CreatePin },
    });
  });
});
