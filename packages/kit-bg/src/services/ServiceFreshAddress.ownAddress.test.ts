import type { IBtcFreshAddress } from '@onekeyhq/core/src/chains/btc/types';
import { EAddressEncodings } from '@onekeyhq/core/src/types';

import ServiceFreshAddress from './ServiceFreshAddress';

import type { IDBUtxoAccount } from '../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: { emit: jest.fn(), on: jest.fn() },
}));

let mockIsBtcNetwork = true;
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { isBTCNetwork: () => mockIsBtcNetwork },
}));

jest.mock('../states/jotai/atoms', () => ({
  settingsPersistAtom: {
    get: jest.fn(async () => ({ enableBTCFreshAddress: true })),
  },
}));

jest.mock('../dbs/local/localDb', () => ({ __esModule: true, default: {} }));

const mockDeriveAddressesByPaths = jest.fn<
  Promise<Record<string, string>>,
  [{ paths: string[] }]
>();
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: jest.fn(async () => ({
      validateAddress: async () => ({ encoding: EAddressEncodings.P2WPKH }),
      deriveAddressesByPaths: (params: { paths: string[] }) =>
        mockDeriveAddressesByPaths(params),
    })),
  },
}));

const NETWORK_ID = 'btc--0';
const ACCOUNT_ID = "hd-1--m/84'/0'/0'";
const RECEIVE_PATH = "m/84'/0'/0'/0/28";
const CHANGE_PATH = "m/84'/0'/0'/1/3";
const LISTED_PATH = "m/84'/0'/0'/0/5";
const CLAIMED_PATH = "m/84'/0'/0'/0/100";
const CUSTOM_PATH = "m/84'/0'/0'/0/7";

// What the account's own xpub gives at each path.
const DERIVED: Record<string, string> = {
  [RECEIVE_PATH]: 'bc1q-receive-28',
  [CHANGE_PATH]: 'bc1q-change-3',
  [LISTED_PATH]: 'bc1q-receive-5',
  [CLAIMED_PATH]: 'bc1q-claimed-100',
  [CUSTOM_PATH]: 'bc1q-receive-7',
};

function freshAddress(
  values: Pick<IBtcFreshAddress, 'name' | 'path'> & Partial<IBtcFreshAddress>,
): IBtcFreshAddress {
  return {
    address: values.name,
    transfers: 1,
    isDerivedByApp: false,
    ...values,
  };
}

function createService() {
  const dbAccount = {
    id: ACCOUNT_ID,
    path: "m/84'/0'/0'",
    address: 'bc1q-receive-0',
    xpub: 'zpub-account',
    addresses: { '0/0': 'bc1q-receive-0' },
    // A path kept with the wrong address never counts.
    customAddresses: { '0/7': 'bc1q-not-derived' },
    // Claimed off-gap addresses live on the account, not in the fresh lists (Copilot review on #15268).
    findAddresses: { '0/100': 'bc1q-claimed-100' },
  } as unknown as IDBUtxoAccount;
  return new ServiceFreshAddress({
    backgroundApi: {
      serviceAccount: { getDBAccount: jest.fn(async () => dbAccount) },
      simpleDb: {
        btcFreshAddress: {
          getBTCFreshAddresses: jest.fn(async () => ({
            fresh: {
              used: [
                freshAddress({ name: 'bc1q-receive-28', path: RECEIVE_PATH }),
                // A server can list any address under a path of the account.
                freshAddress({ name: 'bc1q-attacker', path: LISTED_PATH }),
              ],
              unused: [],
            },
            change: {
              used: [
                freshAddress({
                  name: 'bc1q-change-3',
                  address: undefined,
                  path: CHANGE_PATH,
                }),
              ],
              unused: [],
            },
          })),
        },
      },
    },
  } as any);
}

const isAccountAddress = (address: string) =>
  createService().isBtcAccountAddress({
    accountId: ACCOUNT_ID,
    networkId: NETWORK_ID,
    address,
  });

describe('ServiceFreshAddress.isBtcAccountAddress', () => {
  beforeEach(() => {
    mockIsBtcNetwork = true;
    mockDeriveAddressesByPaths
      .mockReset()
      .mockImplementation(async ({ paths }) =>
        Object.fromEntries(paths.map((path) => [path, DERIVED[path]])),
      );
  });

  it("accepts the account's stored address without deriving", async () => {
    await expect(isAccountAddress('bc1q-receive-0')).resolves.toBe(true);
    expect(mockDeriveAddressesByPaths).not.toHaveBeenCalled();
  });

  it('accepts a kept receive or change address that its path derives to', async () => {
    await expect(isAccountAddress('bc1q-receive-28')).resolves.toBe(true);
    await expect(isAccountAddress('bc1q-change-3')).resolves.toBe(true);
    expect(mockDeriveAddressesByPaths.mock.calls.map(([p]) => p.paths)).toEqual(
      [[RECEIVE_PATH], [CHANGE_PATH]],
    );
  });

  it('rejects an address listed under a path that derives to another address (review on #15268)', async () => {
    await expect(isAccountAddress('bc1q-attacker')).resolves.toBe(false);
    await expect(isAccountAddress('bc1q-not-derived')).resolves.toBe(false);
  });

  it('accepts a claimed off-gap address that its path derives to', async () => {
    await expect(isAccountAddress('bc1q-claimed-100')).resolves.toBe(true);
    expect(mockDeriveAddressesByPaths.mock.calls.map(([p]) => p.paths)).toEqual(
      [[CLAIMED_PATH]],
    );
  });

  it('rejects an address the wallet does not keep, without deriving', async () => {
    await expect(isAccountAddress('bc1q-someone-else')).resolves.toBe(false);
    expect(mockDeriveAddressesByPaths).not.toHaveBeenCalled();
  });

  it('rejects when derivation fails or the network is not Bitcoin', async () => {
    mockDeriveAddressesByPaths.mockRejectedValue(new Error('bad path'));
    await expect(isAccountAddress('bc1q-receive-28')).resolves.toBe(false);
    mockIsBtcNetwork = false;
    await expect(isAccountAddress('bc1q-receive-0')).resolves.toBe(false);
  });
});
