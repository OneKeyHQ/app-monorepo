/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

import { act, renderHook, waitFor } from '@testing-library/react-native';

type IWalletLookup = (walletId: string | undefined) => Promise<unknown>;

const globalMockBag = globalThis as typeof globalThis & {
  __referralBg?: {
    serviceReferralCode: {
      getWalletReferralCode: jest.Mock;
      checkWalletBindStatus: jest.Mock;
      setWalletReferralCode: jest.Mock;
      setCachedInviteCode: jest.Mock;
      getBoundReferralCodeUnsignedMessage: jest.Mock;
      boundReferralCodeWithSignedMessage: jest.Mock;
    };
  };
  __referralDialog?: {
    show: jest.Mock;
  };
  __referralToast?: {
    success: jest.Mock;
    error: jest.Mock;
  };
  __referralWalletLookupMock?: jest.Mock;
};

function getWalletLookupMock(): IWalletLookup {
  const mockBag = globalThis as typeof globalThis & {
    __referralWalletLookupMock?: IWalletLookup;
  };
  return (
    mockBag.__referralWalletLookupMock ??
    (async () => ({
      status: 'unavailable',
    }))
  );
}

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const dialog = {
    show: jest.fn(),
  };
  const toast = {
    success: jest.fn(),
    error: jest.fn(),
  };
  (globalThis as any).__referralDialog = dialog;
  (globalThis as any).__referralToast = toast;
  return {
    __esModule: true,
    EInPageDialogType: {
      inModalPage: 'inModalPage',
      inTabPages: 'inTabPages',
    },
    Toast: toast,
    useInPageDialog: () => dialog,
  };
});

jest.mock('@onekeyhq/shared/src/utils/messageUtils', () => ({
  autoFixPersonalSignMessage: ({ message }: { message: string }) => message,
}));

jest.mock('./InviteCodeDialog', () => ({
  InviteCodeDialog: () => null,
}));

jest.mock('./useGetReferralCodeWalletInfo', () => ({
  lookupReferralCodeWallet: (walletId: string | undefined) =>
    getWalletLookupMock()(walletId),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const proxy = {
    serviceReferralCode: {
      getWalletReferralCode: jest.fn(),
      checkWalletBindStatus: jest.fn(),
      setWalletReferralCode: jest.fn(),
      setCachedInviteCode: jest.fn(),
      getBoundReferralCodeUnsignedMessage: jest.fn(),
      boundReferralCodeWithSignedMessage: jest.fn(),
    },
  };
  (globalThis as any).__referralBg = proxy;
  return {
    __esModule: true,
    default: proxy,
  };
});

import { useWalletBoundReferralCode } from './useWalletBoundReferralCode';

function createWalletInfo() {
  return {
    walletId: 'hd-1',
    wallet: {
      id: 'hd-1',
      name: 'Wallet 1',
    } as never,
    accountId: "hd-1--m/44'/60'/0'/0/0",
    address: '0xabc',
    networkId: 'evm--1',
    pubkey: 'pubkey-1',
    isBtcOnlyWallet: false,
  };
}

describe('useWalletBoundReferralCode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();

    globalMockBag.__referralWalletLookupMock = jest.fn().mockResolvedValue({
      status: 'ready',
      walletInfo: createWalletInfo(),
    });

    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      null,
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockResolvedValue(
      {
        data: false,
        bindable: true,
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode.mockResolvedValue(
      undefined,
    );
  });

  it('requires confirmation of the server message before an HD wallet binds', async () => {
    const service = globalMockBag.__referralBg?.serviceReferralCode;
    service?.getBoundReferralCodeUnsignedMessage.mockResolvedValue('challenge');
    service?.boundReferralCodeWithSignedMessage.mockResolvedValue(true);
    const { result } = renderHook(() => useWalletBoundReferralCode());
    const walletInfo = createWalletInfo();
    const confirm = jest
      .fn()
      .mockRejectedValueOnce(new Error('cancelled'))
      .mockResolvedValueOnce('confirmed-signature');
    const bind = () =>
      result.current.confirmBindReferralCode({
        referralCode: 'ABC123',
        walletInfo,
        navigationToMessageConfirmAsync: confirm,
        suppressErrorToast: true,
      });

    await expect(bind()).rejects.toThrow('cancelled');
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: walletInfo.accountId,
        networkId: walletInfo.networkId,
        unsignedMessage: expect.objectContaining({ message: 'challenge' }),
      }),
    );
    expect(service?.boundReferralCodeWithSignedMessage).not.toHaveBeenCalled();

    await bind();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(service?.boundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        address: walletInfo.address,
        signature: 'confirmed-signature',
      }),
    );
  });

  it('opens the bind path for bindable wallets without writing local bind data', async () => {
    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = false;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(true);

    await waitFor(() => {
      expect(result.current.shouldBondReferralCode).toBe(true);
    });

    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('keeps local bind data untouched when the server check fails', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: false,
        bindable: false,
        bindWindowReason: 'exceeded_bind_window',
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockRejectedValue(
      new Error('server failed'),
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(false);
    expect(result.current.shouldBondReferralCode).toBeUndefined();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode,
    ).not.toHaveBeenCalled();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('does not write local bind data when the server reports already bound', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: false,
        bindable: false,
        bindWindowReason: 'exceeded_bind_window',
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockResolvedValue(
      {
        data: false,
        bindable: false,
        reason: 'already_bound',
      },
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(false);
    expect(result.current.shouldBondReferralCode).toBeUndefined();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('does not trust stale local bound status during status checks', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: true,
        bindable: false,
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockResolvedValue(
      {
        data: false,
        bindable: false,
        reason: 'exceeded_bind_window',
      },
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(false);
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus,
    ).toHaveBeenCalledWith({
      address: '0xabc',
      networkId: 'evm--1',
    });
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('returns expired display status from the server without trusting stale local bound status', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: true,
        bindable: false,
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockResolvedValue(
      {
        data: false,
        bindable: false,
        reason: 'exceeded_bind_window',
      },
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let displayStatus = 'unknown';
    await act(async () => {
      displayStatus = await result.current.getReferralCodeBindDisplayStatus({
        walletId: 'hd-1',
      });
    });

    expect(displayStatus).toBe('notApplicable');
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode,
    ).not.toHaveBeenCalled();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('does not write local bind data during bound status checks', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockResolvedValue(
      {
        data: true,
        bindable: false,
        reason: 'exceeded_bind_window',
      },
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(false);
    expect(result.current.shouldBondReferralCode).toBeUndefined();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('does not show bind path or write local bind data when the server check fails', async () => {
    globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: false,
        bindable: true,
      },
    );
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockRejectedValue(
      new Error('server failed'),
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
      });
    });

    expect(shouldBind).toBe(false);
    expect(result.current.shouldBondReferralCode).toBeUndefined();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.getWalletReferralCode,
    ).not.toHaveBeenCalled();
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('skips local persistence when the bind-status request times out', async () => {
    const setTimeoutSpy = jest.spyOn(
      globalThis,
      'setTimeout',
    ) as jest.SpiedFunction<typeof setTimeout>;
    setTimeoutSpy.mockImplementation(((callback: () => void) => {
      callback();
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout);
    globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus.mockImplementation(
      () => new Promise(() => undefined),
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let shouldBind = true;
    await act(async () => {
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hd-1',
        skipIfTimeout: true,
      });
    });
    setTimeoutSpy.mockRestore();

    expect(shouldBind).toBe(false);
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.setWalletReferralCode,
    ).not.toHaveBeenCalled();
    expect(result.current.shouldBondReferralCode).toBeUndefined();
  });

  it('keeps bind status unknown when the wallet or account lookup is not ready', async () => {
    globalMockBag.__referralWalletLookupMock?.mockResolvedValue({
      status: 'unavailable',
    });

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let displayStatus = 'unsupported';
    await act(async () => {
      displayStatus = await result.current.getReferralCodeBindDisplayStatus({
        walletId: 'hd-1',
      });
    });

    expect(displayStatus).toBe('unknown');
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus,
    ).not.toHaveBeenCalled();
  });

  it('keeps bind status unknown when the wallet id is missing', async () => {
    globalMockBag.__referralWalletLookupMock?.mockImplementation(
      async (walletId: string | undefined) => {
        if (!walletId) {
          return { status: 'unavailable' };
        }
        return {
          status: 'ready',
          walletInfo: createWalletInfo(),
        };
      },
    );

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let displayStatus = 'unsupported';
    await act(async () => {
      displayStatus = await result.current.getReferralCodeBindDisplayStatus({
        walletId: undefined,
      });
    });

    expect(displayStatus).toBe('unknown');
    expect(globalMockBag.__referralWalletLookupMock).toHaveBeenCalledWith(
      undefined,
    );
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus,
    ).not.toHaveBeenCalled();
  });

  it('reports a wallet that can never take a code as unsupported', async () => {
    globalMockBag.__referralWalletLookupMock?.mockResolvedValue({
      status: 'unsupported',
    });

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let displayStatus = 'unknown';
    await act(async () => {
      displayStatus = await result.current.getReferralCodeBindDisplayStatus({
        walletId: 'imported',
      });
    });

    expect(displayStatus).toBe('unsupported');
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus,
    ).not.toHaveBeenCalled();
  });
});
