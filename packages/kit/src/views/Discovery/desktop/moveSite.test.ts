import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IConnectionAccountInfoWithNum } from '@onekeyhq/shared/types/dappConnection';

import { moveSite } from './moveSite';

import type { IWalletAccount } from './relation';

const mockAccountFor = jest.fn();
const mockUpdate = jest.fn();
const mockNotify = jest.fn();
const mockOfKind = jest.fn();
const mockSave = jest.fn();
let mockDefault = 'default';

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getNetworkAccount: (...args: unknown[]) => mockOfKind(...args) as unknown,
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: async () => mockDefault,
      saveGlobalDeriveTypeForNetwork: (...args: unknown[]) =>
        mockSave(...args) as unknown,
    },
    serviceDApp: {
      getDappConnectNetworkAccount: (...args: unknown[]) =>
        mockAccountFor(...args) as unknown,
      updateConnectionSession: (...args: unknown[]) =>
        mockUpdate(...args) as unknown,
      notifyDAppAccountsChanged: (...args: unknown[]) =>
        mockNotify(...args) as unknown,
    },
  },
}));
jest.mock('../../../states/jotai/utils/jotaiContextStore', () => ({
  jotaiContextStore: { getStore: () => undefined },
}));

const ORIGIN = 'https://app.aave.com';
const walletOf = (patch: Partial<IWalletAccount> = {}) =>
  ({
    selectedAccount: {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--1',
      deriveType: 'default',
      focusedWallet: 'hd-1',
    },
    wallet: { id: 'hd-1', type: 'hd', backuped: true },
    account: { id: 'whatever is shown in the wallet' },
    ...patch,
  }) as unknown as IWalletAccount;
const siteOn = (patch: Partial<IConnectionAccountInfoWithNum> = {}) =>
  ({
    num: 0,
    walletId: 'hd-1',
    indexedAccountId: 'hd-1--0',
    networkId: 'evm--1',
    networkImpl: 'evm',
    deriveType: 'default',
    accountId: 'a0',
    address: '0x0',
    storageType: 'injectedProvider',
    ...patch,
  }) as IConnectionAccountInfoWithNum;

describe('moveSite', () => {
  const states: string[] = [];
  const listen = ({ state }: { state: string }) => {
    states.push(state);
  };
  beforeEach(() => {
    states.length = 0;
    mockDefault = 'default';
    mockOfKind.mockReset();
    mockSave.mockReset();
    mockAccountFor.mockReset().mockResolvedValue({ id: 'a1', address: '0x1' });
    mockUpdate.mockReset().mockResolvedValue(undefined);
    mockNotify.mockReset().mockResolvedValue(undefined);
    appEventBus.on(EAppEventBusNames.OnSwitchDAppNetwork, listen);
  });
  afterEach(() => {
    appEventBus.off(EAppEventBusNames.OnSwitchDAppNetwork, listen);
  });

  it('writes the account the wallet is on, on the chain the site is on', async () => {
    await expect(moveSite(ORIGIN, walletOf(), siteOn())).resolves.toBe('moved');
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: ORIGIN,
        accountSelectorNum: 0,
        updatedAccountInfo: expect.objectContaining({
          indexedAccountId: 'hd-1--1',
          networkId: 'evm--1',
          accountId: 'a1',
          address: '0x1',
        }) as unknown,
      }),
    );
    expect(mockNotify).toHaveBeenCalledWith(ORIGIN);
    expect(states).toEqual(['switching', 'completed']);
  });

  it('keeps the address type a Bitcoin site is on', async () => {
    await moveSite(
      ORIGIN,
      walletOf(),
      siteOn({
        networkId: 'btc--0',
        networkImpl: 'btc',
        deriveType: 'BIP86',
      }),
    );
    expect(mockUpdate.mock.calls[0]).toEqual([
      expect.objectContaining({
        updatedAccountInfo: expect.objectContaining({
          deriveType: 'BIP86',
        }) as unknown,
      }),
    ]);
  });

  it('gives the kind that is the default on its chain, not the wallet’s on another', async () => {
    mockDefault = 'ledgerLegacy';
    await moveSite(ORIGIN, walletOf(), siteOn());
    expect(mockAccountFor).toHaveBeenCalledWith(
      expect.objectContaining({ deriveType: 'ledgerLegacy' }),
    );
    expect(mockUpdate.mock.calls[0]).toEqual([
      expect.objectContaining({
        updatedAccountInfo: expect.objectContaining({
          deriveType: 'ledgerLegacy',
        }) as unknown,
      }),
    ]);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('gives another kind of address, the wallet changed before the site is told', async () => {
    const order: string[] = [];
    mockOfKind.mockResolvedValue({ id: 'a1-84', address: 'bc1q' });
    mockSave.mockImplementation(async () => {
      order.push('wallet');
    });
    mockUpdate.mockImplementation(async () => {
      order.push('site');
    });
    await expect(
      moveSite(
        ORIGIN,
        walletOf(),
        siteOn({
          networkId: 'btc--0',
          networkImpl: 'btc',
          deriveType: 'BIP86',
        }),
        'BIP84',
      ),
    ).resolves.toBe('moved');
    expect(mockOfKind).toHaveBeenCalledWith(
      expect.objectContaining({ networkId: 'btc--0', deriveType: 'BIP84' }),
    );
    expect(order).toEqual(['wallet', 'site']);
    expect(mockUpdate.mock.calls[0]).toEqual([
      expect.objectContaining({
        updatedAccountInfo: expect.objectContaining({
          deriveType: 'BIP84',
          address: 'bc1q',
        }) as unknown,
      }),
    ]);
  });

  it('changes neither where there is no address of that kind', async () => {
    mockOfKind.mockRejectedValue(new Error('no account'));
    await expect(
      moveSite(ORIGIN, walletOf(), siteOn(), 'ledgerLive'),
    ).resolves.toBe('no-address');
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('gives no address of a wallet that is not backed up', async () => {
    const wallet = walletOf({
      wallet: {
        id: 'hd-1',
        type: 'hd',
        backuped: false,
      } as IWalletAccount['wallet'],
    });
    await expect(moveSite(ORIGIN, wallet, siteOn())).resolves.toBe(
      'not-backed-up',
    );
    expect(mockAccountFor).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });

  it.each([null, { id: 'a1', address: '' }])(
    'leaves the site alone without an address on its chain: %j',
    async (account) => {
      mockAccountFor.mockResolvedValue(account);
      await expect(moveSite(ORIGIN, walletOf(), siteOn())).resolves.toBe(
        'no-address',
      );
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(states).toEqual([]);
    },
  );

  it('has the bar read again when nothing could be written', async () => {
    mockUpdate.mockRejectedValue(new Error('locked'));
    await expect(moveSite(ORIGIN, walletOf(), siteOn())).rejects.toThrow(
      'locked',
    );
    expect(states).toEqual(['switching', 'completed']);
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
