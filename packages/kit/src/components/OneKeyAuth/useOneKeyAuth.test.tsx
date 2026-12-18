/** @jest-environment jsdom */

import { isValidElement } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import {
  OneKeyLocalError,
  PrimeLoginDialogCancelError,
  PrimeLoginDialogViewPrimeError,
} from '@onekeyhq/shared/src/errors';
import {
  EOneKeyIdLoginWithLocalKeylessPrepareStatus,
  type IOneKeyIdLoginWithLocalKeylessPrepareResult,
} from '@onekeyhq/shared/src/keylessWallet/keylessWalletTypes';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useOneKeyAuth } from './useOneKeyAuth';

const mockIsLoggedIn = jest.fn<Promise<boolean>, []>();
const mockPrepareOneKeyIdLoginWithLocalKeyless = jest.fn<
  Promise<IOneKeyIdLoginWithLocalKeylessPrepareResult>,
  []
>();
const mockDialogCloses: jest.Mock[] = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children);

  return {
    Dialog: {
      show: jest.fn(),
    },
    Spinner: () => null,
    Stack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceKeylessWallet: {
      prepareOneKeyIdLoginWithLocalKeyless: () =>
        mockPrepareOneKeyIdLoginWithLocalKeyless(),
    },
    servicePrime: {
      isLoggedIn: () => mockIsLoggedIn(),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/LazyLoadPage', () => ({
  LazyLoadPage: () =>
    function MockLazyPage() {
      return null;
    },
}));

jest.mock(
  '@onekeyhq/kit/src/components/OneKeyAuth/supabase/useSupabaseAuth',
  () => ({
    useSupabaseAuth: () => ({
      getAccessToken: jest.fn(),
      getSupabaseClient: jest.fn(),
      isLoggedIn: false,
      isReady: true,
      persistKeylessOAuthSession: jest.fn(),
      signInWithOtp: jest.fn(),
      signInWithSocialLogin: jest.fn(),
      supabaseUser: undefined,
      verifyOtp: jest.fn(),
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/Prime/components/oneKeyIdLoginToastUtils',
  () => ({
    getSanitizedAuthErrorText: jest.fn(() => ''),
    logOneKeyIdLoginFailureReason: jest.fn(),
  }),
);

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({
  usePrimePersistAtom: () => [undefined],
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: false,
    isNative: false,
  },
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: {
    wait: jest.fn(async () => undefined),
  },
}));

jest.mock('../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: jest.fn(),
  }),
}));

jest.mock('./extOneKeyIdAuthExpandTab', () => ({
  redirectOneKeyIdAuthToExtExpandTab: jest.fn(),
  shouldRunOneKeyIdAuthInExtExpandTab: () => false,
}));

type ILoginDialogContentProps = {
  initialShowKeylessLogoutAction?: boolean;
  onCancel: () => void;
  onComplete: () => Promise<void>;
  onLoginSuccess: () => Promise<void>;
  onReopenAfterOAuthFailure: (options?: {
    showKeylessLogoutAction?: boolean;
  }) => void;
  onViewPrime: () => Promise<void>;
};

function getDialogContentProps(index: number): ILoginDialogContentProps {
  const options = jest.mocked(Dialog.show).mock.calls[index]?.[0];
  if (!isValidElement<ILoginDialogContentProps>(options?.renderContent)) {
    throw new OneKeyLocalError(`Dialog content ${index} was not rendered`);
  }
  return options.renderContent.props;
}

describe('useOneKeyAuth login dialog lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNative = false;
    platformEnv.isDesktop = false;
    mockDialogCloses.length = 0;
    mockIsLoggedIn.mockResolvedValue(false);
    mockPrepareOneKeyIdLoginWithLocalKeyless.mockResolvedValue({
      status: EOneKeyIdLoginWithLocalKeylessPrepareStatus.NoLocalKeyless,
    });
    jest.mocked(Dialog.show).mockImplementation(() => {
      const close = jest.fn(async () => undefined);
      mockDialogCloses.push(close);
      return {
        close,
        getForm: () => undefined,
        isExist: () => true,
      };
    });
  });

  test('keeps a notification unread when mandatory update starts during the login lookup', async () => {
    let finishLookup: (loggedIn: boolean) => void = () => {};
    mockIsLoggedIn.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finishLookup = resolve;
        }),
    );
    const { result } = renderHook(() => useOneKeyAuth());
    const presentation = {
      canPresent: jest.fn(() => true),
      onPresented: jest.fn(),
    };

    const login = result.current.loginOneKeyId({ presentation });
    await waitFor(() => expect(mockIsLoggedIn).toHaveBeenCalledTimes(1));
    presentation.canPresent.mockReturnValue(false);
    finishLookup(false);

    await expect(login).resolves.toBeUndefined();
    expect(Dialog.show).not.toHaveBeenCalled();
    expect(presentation.onPresented).not.toHaveBeenCalled();
  });

  test('acknowledges a notification once its sign-in dialog opens', async () => {
    const { result } = renderHook(() => useOneKeyAuth());
    const presentation = { canPresent: () => true, onPresented: jest.fn() };
    const login = result.current.loginOneKeyId({ presentation });
    expect(presentation.onPresented).not.toHaveBeenCalled();
    await waitFor(() => expect(Dialog.show).toHaveBeenCalledTimes(1));
    expect(presentation.onPresented).toHaveBeenCalledTimes(1);
    expect(jest.mocked(Dialog.show).mock.invocationCallOrder[0]).toBeLessThan(
      presentation.onPresented.mock.invocationCallOrder[0],
    );
    await getDialogContentProps(0).onLoginSuccess();
    await expect(login).resolves.toBeUndefined();
  });

  test('reopens after OAuth failure and resolves through the new dialog', async () => {
    const { result } = renderHook(() => useOneKeyAuth());
    const onResolved = jest.fn();
    const onRejected = jest.fn();

    const loginPromise = result.current.loginOneKeyId();
    void loginPromise.then(onResolved, onRejected);

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(1);
    });
    const firstDialog = getDialogContentProps(0);

    await act(async () => {
      await firstDialog.onComplete();
    });
    expect(mockDialogCloses[0]).toHaveBeenCalledTimes(1);

    act(() => {
      firstDialog.onReopenAfterOAuthFailure({
        showKeylessLogoutAction: true,
      });
    });

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(2);
    });
    expect(onResolved).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();

    const reopenedDialog = getDialogContentProps(1);
    expect(reopenedDialog.initialShowKeylessLogoutAction).toBe(true);

    await act(async () => {
      await reopenedDialog.onLoginSuccess();
    });
    await expect(loginPromise).resolves.toBeUndefined();
    expect(onResolved).toHaveBeenCalledTimes(1);
    expect(onRejected).not.toHaveBeenCalled();
  });

  test('can report that the login prompt opened before the user responds', async () => {
    const failure = new Error('Synthetic login prompt failure');
    jest.mocked(Dialog.show).mockImplementationOnce(() => {
      throw failure;
    });
    const { result } = renderHook(() => useOneKeyAuth());
    const present = () =>
      result.current.loginOneKeyId({ resolveOnPresentation: true });
    await expect(present()).rejects.toBe(failure);
    await expect(present()).resolves.toBeUndefined();
    expect(Dialog.show).toHaveBeenCalledTimes(2);

    act(() => {
      getDialogContentProps(1).onCancel();
    });
  });

  test('rejects as cancel only when the reopened dialog is cancelled', async () => {
    const { result } = renderHook(() => useOneKeyAuth());
    const loginPromise = result.current.loginOneKeyId();

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(1);
    });
    const firstDialog = getDialogContentProps(0);

    await act(async () => {
      await firstDialog.onComplete();
    });
    act(() => {
      firstDialog.onReopenAfterOAuthFailure();
    });

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(2);
    });
    const reopenedDialog = getDialogContentProps(1);
    act(() => {
      reopenedDialog.onCancel();
    });

    await expect(loginPromise).rejects.toBeInstanceOf(
      PrimeLoginDialogCancelError,
    );
  });

  test('settles a Get Prime press as view Prime, not as a cancel', async () => {
    const { result } = renderHook(() => useOneKeyAuth());
    const loginError = result.current.loginOneKeyId().catch((e: unknown) => e);

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(1);
    });
    const dialog = getDialogContentProps(0);
    const options = jest.mocked(Dialog.show).mock.calls[0]?.[0];

    await act(async () => {
      await dialog.onViewPrime();
      // Closing the dialog reports its own close afterwards.
      await options?.onClose?.();
    });

    expect(mockDialogCloses[0]).toHaveBeenCalledTimes(1);
    expect(await loginError).toBeInstanceOf(PrimeLoginDialogViewPrimeError);
  });

  test.each([
    {
      name: 'enables bounded sheet layout only for native OneKey login',
      isNative: true,
      boundedSheetLayout: true,
      sheetDragArea: 'header' as const,
    },
    {
      name: 'preserves the default dialog layout and width on desktop',
      isNative: false,
      boundedSheetLayout: undefined,
      sheetDragArea: undefined,
    },
  ])('$name', async ({ isNative, boundedSheetLayout, sheetDragArea }) => {
    platformEnv.isNative = isNative;
    platformEnv.isDesktop = !isNative;
    const { result } = renderHook(() => useOneKeyAuth());
    void result.current.loginOneKeyId();

    await waitFor(() => {
      expect(Dialog.show).toHaveBeenCalledTimes(1);
    });
    const options = jest.mocked(Dialog.show).mock.calls[0]?.[0];
    expect(options?.boundedSheetLayout).toBe(boundedSheetLayout);
    expect(options?.sheetDragArea).toBe(sheetDragArea);
    expect(options?.floatingPanelProps?.width).toBe(isNative ? undefined : 440);
  });
});
