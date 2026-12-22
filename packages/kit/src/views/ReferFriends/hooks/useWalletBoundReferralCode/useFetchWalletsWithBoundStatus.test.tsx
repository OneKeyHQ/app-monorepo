/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { EHardwareVendor } from '@onekeyhq/shared/types/device';

type IWalletInfoGetter = (walletId: string) => Promise<unknown>;

type IDeferredPromise = {
  promise: Promise<null>;
  resolve: jest.Mock;
  reset: jest.Mock;
};

const globalMockBag = globalThis as typeof globalThis & {
  __referralFetchBg?: {
    serviceAccount: {
      getWallets: jest.Mock;
    };
    serviceReferralCode: {
      migrateCreationRecordsIfNeeded: jest.Mock;
      batchCheckWalletsBoundReferralCodeV2: jest.Mock;
      getWalletReferralCode: jest.Mock;
      setWalletReferralCode: jest.Mock;
    };
  };
  __referralFetchWalletInfoMock?: jest.Mock;
};

function getFetchWalletInfoMock(): IWalletInfoGetter {
  const mockBag = globalThis as typeof globalThis & {
    __referralFetchWalletInfoMock?: IWalletInfoGetter;
  };
  return mockBag.__referralFetchWalletInfoMock ?? (async () => null);
}

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: false,
    isDesktop: false,
    isWeb: true,
    isRuntimeBrowser: true,
    isRuntimeChrome: false,
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => true,
}));

jest.mock('@onekeyhq/components', () => ({
  __esModule: true,
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: (): IDeferredPromise => ({
    promise: Promise.resolve(null),
    resolve: jest.fn(),
    reset: jest.fn(),
  }),
  useNetInfo: () => ({
    isRawInternetReachable: true,
  }),
}));

// The mock returns wallet info, null for an account that cannot be read,
// or a lookup result such as { status: 'noAddress' }.
jest.mock('./useGetReferralCodeWalletInfo', () => ({
  lookupReferralCodeWallet: async (walletId: string) => {
    const result = await getFetchWalletInfoMock()(walletId);
    if (result && typeof result === 'object' && 'status' in result) {
      return result;
    }
    return result
      ? { status: 'ready', walletInfo: result }
      : { status: 'unavailable' };
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const proxy = {
    serviceAccount: {
      getWallets: jest.fn(),
    },
    serviceReferralCode: {
      migrateCreationRecordsIfNeeded: jest.fn(),
      batchCheckWalletsBoundReferralCodeV2: jest.fn(),
      getWalletReferralCode: jest.fn(),
      setWalletReferralCode: jest.fn(),
    },
  };
  (globalThis as any).__referralFetchBg = proxy;
  return {
    __esModule: true,
    default: proxy,
  };
});

import { useFetchWalletsWithBoundStatus } from './useFetchWalletsWithBoundStatus';

function createWallet() {
  return {
    id: 'hd-1',
    name: 'Wallet 1',
    passphraseState: undefined,
  };
}

function createWalletInfo() {
  return {
    walletId: 'hd-1',
    wallet: createWallet(),
    accountId: "hd-1--m/44'/60'/0'/0/0",
    address: '0xabc',
    networkId: 'evm--1',
    pubkey: 'pubkey-1',
    isBtcOnlyWallet: false,
  };
}

describe('useFetchWalletsWithBoundStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    globalMockBag.__referralFetchWalletInfoMock = jest
      .fn()
      .mockResolvedValue(createWalletInfo());

    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockResolvedValue(
      {
        wallets: [createWallet()],
      },
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.migrateCreationRecordsIfNeeded.mockReset();
    globalMockBag.__referralFetchBg?.serviceReferralCode.migrateCreationRecordsIfNeeded.mockResolvedValue(
      undefined,
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      null,
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.setWalletReferralCode.mockResolvedValue(
      undefined,
    );
  });

  // Otherwise an old wallet whose creation time is still on its way to the
  // server is listed as bindable.
  it('checks the bind status after queued creation records were sent', async () => {
    const referral = globalMockBag.__referralFetchBg?.serviceReferralCode;
    let finishRecords: () => void = () => {};
    referral?.migrateCreationRecordsIfNeeded.mockReturnValue(
      new Promise<void>((resolve) => {
        finishRecords = resolve;
      }),
    );
    referral?.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue({
      'evm--1:0xabc': { bound: false, reason: 'exceeded_bind_window' },
    });

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());
    await waitFor(() =>
      expect(referral?.migrateCreationRecordsIfNeeded).toHaveBeenCalled(),
    );
    expect(
      referral?.batchCheckWalletsBoundReferralCodeV2,
    ).not.toHaveBeenCalled();

    await act(async () => finishRecords());
    await waitFor(() =>
      expect(result.current.walletsWithStatus?.[0].status).toBe('expired'),
    );
  });

  it('does not wait for creation records longer than the limit', async () => {
    jest.useFakeTimers();
    try {
      const referral = globalMockBag.__referralFetchBg?.serviceReferralCode;
      referral?.migrateCreationRecordsIfNeeded.mockReturnValue(
        new Promise(() => {}),
      );
      referral?.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue({
        'evm--1:0xabc': { bound: false, bindable: true },
      });

      const { result } = renderHook(() => useFetchWalletsWithBoundStatus());
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5000);
      });
      expect(result.current.walletsWithStatus?.[0].status).toBe('bindable');
    } finally {
      jest.useRealTimers();
    }
  });

  it('includes Ledger, Trezor and Keystone but not hidden or mocked wallets', async () => {
    const wallets = [
      createWallet(),
      {
        id: 'hw-onekey',
        associatedDeviceInfo: { vendor: EHardwareVendor.onekey },
      },
      { id: 'hw-legacy-onekey' },
      {
        id: 'hw-ledger',
        associatedDeviceInfo: { vendor: EHardwareVendor.ledger },
      },
      {
        id: 'hw-trezor',
        associatedDeviceInfo: { vendor: EHardwareVendor.trezor },
      },
      {
        id: 'hw-keystone',
        associatedDeviceInfo: { vendor: EHardwareVendor.keystone },
      },
      { id: 'hw-hidden', passphraseState: 'hidden' },
      {
        id: 'hw-trezor-hidden',
        passphraseState: 'trezor-passphrase',
        associatedDeviceInfo: { vendor: EHardwareVendor.trezor },
      },
      { id: 'watching' },
      // The empty standard parent a hidden-only Trezor setup leaves behind.
      {
        id: 'hw-trezor-mocked',
        isMocked: true,
        associatedDeviceInfo: { vendor: EHardwareVendor.trezor },
      },
    ];
    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockResolvedValue(
      { wallets },
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {
        'evm--1:0xabc': { bound: false, bindable: true },
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(
        result.current.walletsWithStatus?.map(({ wallet }) => wallet.id),
      ).toEqual([
        'hd-1',
        'hw-onekey',
        'hw-legacy-onekey',
        'hw-ledger',
        'hw-trezor',
        'hw-keystone',
      ]);
    });
    expect(globalMockBag.__referralFetchWalletInfoMock?.mock.calls).toEqual([
      ['hd-1'],
      ['hw-onekey'],
      ['hw-legacy-onekey'],
      ['hw-ledger'],
      ['hw-trezor'],
      ['hw-keystone'],
    ]);
  });

  // A Ledger with only Bitcoin, or BTC-only firmware, has no EVM address:
  // listed as such in wallet order, never as a failed read.
  it('lists a third-party wallet without an EVM address as noAddress', async () => {
    const ledger = {
      id: 'hw-ledger',
      associatedDeviceInfo: { vendor: EHardwareVendor.ledger },
    };
    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockResolvedValue(
      { wallets: [ledger, createWallet()] },
    );
    globalMockBag.__referralFetchWalletInfoMock = jest
      .fn()
      .mockImplementation(async (walletId: string) =>
        walletId === 'hw-ledger' ? { status: 'noAddress' } : createWalletInfo(),
      );
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      { 'evm--1:0xabc': { bound: false, bindable: true } },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        { wallet: ledger, isBound: false, status: 'noAddress' },
        expect.objectContaining({ status: 'bindable' }),
      ]);
    });
    expect(result.current.isWalletReadFailed).toBe(false);
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .batchCheckWalletsBoundReferralCodeV2,
    ).toHaveBeenCalledWith([{ address: '0xabc', networkId: 'evm--1' }]);
  });

  it('does not query referral status when only noAddress wallets remain', async () => {
    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockResolvedValue(
      {
        wallets: [
          {
            id: 'hw-trezor',
            associatedDeviceInfo: { vendor: EHardwareVendor.trezor },
          },
        ],
      },
    );
    globalMockBag.__referralFetchWalletInfoMock = jest
      .fn()
      .mockResolvedValue({ status: 'noAddress' });

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({ status: 'noAddress' }),
      ]);
    });
    expect(result.current.isWalletReadFailed).toBe(false);
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .batchCheckWalletsBoundReferralCodeV2,
    ).not.toHaveBeenCalled();
  });

  it('uses V2 for UI status even when local data says bound', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      {
        walletId: 'hd-1',
        isBound: true,
        bindable: false,
      },
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {
        'evm--1:0xabc': {
          bound: false,
          bindable: false,
          reason: 'exceeded_bind_window',
        },
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: false,
          bindable: false,
          reason: 'exceeded_bind_window',
          status: 'expired',
        }),
      ]);
    });

    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .batchCheckWalletsBoundReferralCodeV2,
    ).toHaveBeenCalled();
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('returns unknown and skips persistence when V2 fails', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockRejectedValue(
      new Error('server failed'),
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: false,
          status: 'unknown',
        }),
      ]);
    });
    expect(result.current.walletsWithStatus?.[0]).not.toEqual(
      expect.objectContaining({
        bindable: false,
      }),
    );
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('returns unknown and skips persistence when V2 omits the wallet', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {},
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: false,
          status: 'unknown',
        }),
      ]);
    });
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('shows expired only when V2 reports unbound expired', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {
        'evm--1:0xabc': {
          bound: false,
          bindable: false,
          reason: 'exceeded_bind_window',
        },
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: false,
          bindable: false,
          reason: 'exceeded_bind_window',
          status: 'expired',
        }),
      ]);
    });
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .setWalletReferralCode,
    ).not.toHaveBeenCalled();
  });

  it('keeps bound higher priority than expiration from V2', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {
        'evm--1:0xabc': {
          bound: true,
          bindable: false,
          reason: 'exceeded_bind_window',
        },
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: true,
          bindable: false,
          reason: undefined,
          status: 'bound',
        }),
      ]);
    });
  });

  // OK-68797: a failed wallet-list read used to leave the list undefined (a
  // spinner forever) and rethrow out of the hook.
  it('reports a read failure when the wallet list cannot be read', async () => {
    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockRejectedValue(
      new Error('db read failed'),
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.isWalletReadFailed).toBe(true);
    });
    expect(result.current.walletsWithStatus).toBeUndefined();
  });

  // A refresh that fails must not take away a list already loaded: the manual
  // invite-code dialog ignores the flag and would be left on a spinner.
  it('keeps the loaded list when a later refresh cannot read wallets', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      { 'evm--1:0xabc': { bound: false, bindable: true } },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());
    await waitFor(() => {
      expect(result.current.walletsWithStatus).toHaveLength(1);
    });

    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockRejectedValue(
      new Error('db read failed'),
    );
    await act(async () => {
      await result.current.refreshWalletsWithStatus();
    });

    expect(result.current.isWalletReadFailed).toBe(true);
    expect(result.current.walletsWithStatus).toEqual([
      expect.objectContaining({ status: 'bindable' }),
    ]);
  });

  // OK-68797: a wallet whose first account could not be read used to vanish,
  // so a user with only that wallet was told to create one.
  it('reports a read failure when a wallet account cannot be read', async () => {
    globalMockBag.__referralFetchWalletInfoMock = jest
      .fn()
      .mockResolvedValue(null);

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([]);
    });
    expect(result.current.isWalletReadFailed).toBe(true);
    expect(
      globalMockBag.__referralFetchBg?.serviceReferralCode
        .batchCheckWalletsBoundReferralCodeV2,
    ).not.toHaveBeenCalled();
  });

  // OK-68799: the signing account read with the list travels with it, so the
  // dialog needs no second read that could fail on its own.
  it('keeps the signing account read for each wallet', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      { 'evm--1:0xabc': { bound: false, bindable: true } },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          status: 'bindable',
          walletInfo: expect.objectContaining({
            walletId: 'hd-1',
            accountId: "hd-1--m/44'/60'/0'/0/0",
            networkId: 'evm--1',
          }),
        }),
      ]);
    });
    expect(result.current.isWalletReadFailed).toBe(false);
  });

  it('treats unbound non-expired V2 status as bindable', async () => {
    globalMockBag.__referralFetchBg?.serviceReferralCode.batchCheckWalletsBoundReferralCodeV2.mockResolvedValue(
      {
        'evm--1:0xabc': {
          bound: false,
          bindable: false,
        },
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([
        expect.objectContaining({
          wallet: expect.objectContaining({ id: 'hd-1' }),
          isBound: false,
          bindable: true,
          reason: undefined,
          status: 'bindable',
        }),
      ]);
    });
  });
});
