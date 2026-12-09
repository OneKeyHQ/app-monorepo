/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { EHardwareVendor } from '@onekeyhq/shared/types/device';

type IWalletInfoGetter = () => Promise<unknown>;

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

jest.mock('./useGetReferralCodeWalletInfo', () => ({
  useGetReferralCodeWalletInfo: () => getFetchWalletInfoMock(),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  const proxy = {
    serviceAccount: {
      getWallets: jest.fn(),
    },
    serviceReferralCode: {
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
    globalMockBag.__referralFetchBg?.serviceReferralCode.getWalletReferralCode.mockResolvedValue(
      null,
    );
    globalMockBag.__referralFetchBg?.serviceReferralCode.setWalletReferralCode.mockResolvedValue(
      undefined,
    );
  });

  it('excludes Ledger and Trezor before fetching referral wallet info', async () => {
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
      { id: 'hw-hidden', passphraseState: 'hidden' },
      { id: 'watching' },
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
      ).toEqual(['hd-1', 'hw-onekey', 'hw-legacy-onekey']);
    });
    expect(globalMockBag.__referralFetchWalletInfoMock?.mock.calls).toEqual([
      ['hd-1'],
      ['hw-onekey'],
      ['hw-legacy-onekey'],
    ]);
  });

  it('returns an empty list without querying referral status for only third-party wallets', async () => {
    globalMockBag.__referralFetchBg?.serviceAccount.getWallets.mockResolvedValue(
      {
        wallets: [
          {
            id: 'hw-ledger',
            associatedDeviceInfo: { vendor: EHardwareVendor.ledger },
          },
          {
            id: 'hw-trezor',
            associatedDeviceInfo: { vendor: EHardwareVendor.trezor },
          },
        ],
      },
    );

    const { result } = renderHook(() => useFetchWalletsWithBoundStatus());

    await waitFor(() => {
      expect(result.current.walletsWithStatus).toEqual([]);
    });
    expect(globalMockBag.__referralFetchWalletInfoMock).not.toHaveBeenCalled();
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
