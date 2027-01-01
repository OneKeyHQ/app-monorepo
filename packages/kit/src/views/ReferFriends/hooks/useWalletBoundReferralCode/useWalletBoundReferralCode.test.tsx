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
      autoSignBoundReferralCodeMessageByHDWallet: jest.Mock;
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
      autoSignBoundReferralCodeMessageByHDWallet: jest.fn(),
      boundReferralCodeWithSignedMessage: jest.fn(),
    },
  };
  (globalThis as any).__referralBg = proxy;
  return {
    __esModule: true,
    default: proxy,
  };
});

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IReferralBindSource } from '@onekeyhq/shared/src/logger/scopes/referral/scenes/page';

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

  // A Ledger with only Bitcoin can take a code once its EVM address exists:
  // not unsupported, and no server check for an address it does not have.
  it('reports a third-party wallet without an EVM address as noAddress', async () => {
    globalMockBag.__referralWalletLookupMock?.mockResolvedValue({
      status: 'noAddress',
    });

    const { result } = renderHook(() => useWalletBoundReferralCode());

    let displayStatus = 'unknown';
    let shouldBind = true;
    await act(async () => {
      displayStatus = await result.current.getReferralCodeBindDisplayStatus({
        walletId: 'hw-ledger',
      });
      shouldBind = await result.current.getReferralCodeBondStatus({
        walletId: 'hw-ledger',
      });
    });

    expect(displayStatus).toBe('noAddress');
    expect(shouldBind).toBe(false);
    expect(
      globalMockBag.__referralBg?.serviceReferralCode.checkWalletBindStatus,
    ).not.toHaveBeenCalled();
  });
});

describe('useWalletBoundReferralCode.confirmBindReferralCode', () => {
  const bg = () => {
    const service = globalMockBag.__referralBg?.serviceReferralCode;
    if (!service) {
      throw new OneKeyLocalError('backgroundApiProxy mock is missing');
    }
    return service;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    bg().getBoundReferralCodeUnsignedMessage.mockResolvedValue('bind message');
    bg().autoSignBoundReferralCodeMessageByHDWallet.mockResolvedValue('0xsig');
    bg().boundReferralCodeWithSignedMessage.mockResolvedValue(true);
    bg().setWalletReferralCode.mockResolvedValue(undefined);
    bg().setCachedInviteCode.mockResolvedValue(undefined);
  });

  async function confirmBind({
    onBound,
    onSuccess,
    source,
  }: {
    onBound: () => Promise<void>;
    onSuccess: () => void;
    source?: IReferralBindSource;
  }) {
    const { result } = renderHook(() => useWalletBoundReferralCode());
    let error: unknown;
    await act(async () => {
      try {
        await result.current.confirmBindReferralCode({
          referralCode: 'R7EKUT',
          walletInfo: createWalletInfo(),
          navigationToMessageConfirmAsync: jest.fn(),
          suppressErrorToast: true,
          onBound,
          onSuccess,
          source,
        });
      } catch (e) {
        error = e;
      }
    });
    return { error };
  }

  async function bindOnConfirmationPage(
    wallet?: Partial<ReturnType<typeof createWalletInfo>>,
  ) {
    bg().autoSignBoundReferralCodeMessageByHDWallet.mockResolvedValue(null);
    bg().boundReferralCodeWithSignedMessage.mockResolvedValue(false);
    const navigationToMessageConfirmAsync = jest.fn(async () => '0xconfirmed');
    const { result } = renderHook(() => useWalletBoundReferralCode());

    await act(async () => {
      await result.current.confirmBindReferralCode({
        referralCode: 'R7EKUT',
        walletInfo: { ...createWalletInfo(), ...wallet },
        navigationToMessageConfirmAsync,
      });
    });
    return navigationToMessageConfirmAsync;
  }

  it('asks the user to confirm a message that is not signed automatically', async () => {
    const navigationToMessageConfirmAsync = await bindOnConfirmationPage();

    expect(
      bg().autoSignBoundReferralCodeMessageByHDWallet,
    ).toHaveBeenCalledWith(expect.objectContaining({ referralCode: 'R7EKUT' }));
    expect(navigationToMessageConfirmAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        unsignedMessage: expect.objectContaining({ message: 'bind message' }),
      }),
    );
    expect(bg().boundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ signature: '0xconfirmed' }),
    );
  });

  const code = 'R7EKUT';
  const address = '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf';
  const bindText = `
Onekey wants you to sign in with your account:
${address}

Bind current wallet to invite code: ${code}

Nonce: 49d2e008900e33585c255346de1ee9e4
Issued At: 2026-12-23T02:28:52.731Z
`;
  const btcOnly = { networkId: 'btc--0', isBtcOnlyWallet: true };

  // The page hides its findings about an internal message.
  it.each([
    ['the expected text', true, bindText, { address }],
    ['the expected text and more', false, `${bindText}Hello`, { address }],
    ['the text for another wallet', false, bindText, {}],
    ['a message for a BTC-only wallet', true, 'bind message', btcOnly],
  ])(
    'opens the page for %s with walletInternalSign: %s',
    async (_name, walletInternalSign, message, wallet) => {
      bg().getBoundReferralCodeUnsignedMessage.mockResolvedValue(message);

      expect(await bindOnConfirmationPage(wallet)).toHaveBeenCalledWith(
        expect.objectContaining({ walletInternalSign }),
      );
    },
  );

  it('runs onBound before the local bookkeeping, even when a local write fails', async () => {
    const calls: string[] = [];
    const localWriteError = new OneKeyLocalError('local write failed');
    bg().setWalletReferralCode.mockImplementation(async () => {
      calls.push('setWalletReferralCode');
      throw localWriteError;
    });
    const onBound = jest.fn(async () => {
      calls.push('onBound');
    });
    const onSuccess = jest.fn();

    const { error } = await confirmBind({ onBound, onSuccess });

    expect(error).toBe(localWriteError);
    expect(calls).toEqual(['onBound', 'setWalletReferralCode']);
    expect(onBound).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('does not run onBound when the server does not bind', async () => {
    bg().boundReferralCodeWithSignedMessage.mockResolvedValue(false);
    const onBound = jest.fn(async () => undefined);
    const onSuccess = jest.fn();

    const { error } = await confirmBind({ onBound, onSuccess });

    expect(error).toBeUndefined();
    expect(onBound).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(bg().setWalletReferralCode).not.toHaveBeenCalled();
  });

  it('reports the completed bind without the wallet address', async () => {
    const emitLog = jest
      .spyOn(defaultLogger.referral.page, '_emitLog')
      .mockImplementation(() => undefined);
    const onSuccess = jest.fn();

    const { error } = await confirmBind({
      onBound: jest.fn(async () => undefined),
      onSuccess,
      source: 'settings',
    });

    expect(error).toBeUndefined();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(bg().boundReferralCodeWithSignedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ address: '0xabc' }),
    );
    expect(emitLog.mock.calls).toEqual([
      [
        'referralBindingCompleted',
        [{ referralCode: 'R7EKUT', networkId: 'evm--1', source: 'settings' }],
        expect.anything(),
      ],
    ]);
    emitLog.mockRestore();
  });
});
