/** @jest-environment jsdom */

import { createStore } from 'jotai';

import {
  accountSelectorStorageInitDoneAtom,
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import type { IDBAccount } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { createExternalEarnReturnGuard } from './externalEarnReturnGuard';
import {
  disproveExternalWalletOwner,
  getExternalAccountIdentity,
  invalidateExternalWalletOwner,
  rememberExternalWalletOwner,
} from './hooks/externalWalletOwnerRegistry';

const mockStore = createStore();
let mockRegistered = true;
let mockStoreCurrent = true;
const mockGetDBAccount = jest.fn<Promise<IDBAccount>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getDBAccount: (args: unknown) => mockGetDBAccount(args) },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore', () => ({
  buildJotaiContextStoreId: () => 'home',
  jotaiContextStore: {
    getStore: () => (mockStoreCurrent ? mockStore : undefined),
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit-bg/src/states/jotai/atoms')
  >('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  getJotaiContextTrackerMap: () =>
    mockRegistered ? { home: { count: 1 } } : {},
}));

const accountId = 'external--wc--return-test--0';
const account = {
  id: accountId,
  name: 'External',
  type: undefined,
  path: '',
  coinType: '60',
  impl: 'evm',
  pub: '',
  address: '',
  addresses: {},
  connectedAddresses: { evm: '0xaaa,0xbbb' },
  selectedAddress: { evm: 0 },
} as IDBAccount;

function readIdentity(target: IDBAccount) {
  const identity = getExternalAccountIdentity(target, accountId);
  if (!identity) throw new OneKeyLocalError('Missing account identity');
  return identity;
}

// The owner the window scope carries: the token the owner check minted
function createOwner() {
  return {
    accountId,
    ownerToken: rememberExternalWalletOwner(accountId, readIdentity(account)),
  };
}

function showAccount(next: IDBAccount) {
  const active =
    mockStore.get(activeAccountsAtom())[0] ?? defaultActiveAccountInfo();
  mockStore.set(activeAccountsAtom(), { 0: { ...active, dbAccount: next } });
}

beforeEach(() => {
  void appEventBus.emit(EAppEventBusNames.WalletClear, undefined);
  mockRegistered = true;
  mockStoreCurrent = true;
  mockGetDBAccount.mockReset().mockResolvedValue(account);
  mockStore.set(accountSelectorStorageInitDoneAtom(), true);
  mockStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: accountId,
    },
  });
  mockStore.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet: {
        id: 'external',
        name: 'External',
        type: 'external',
        backuped: true,
        accounts: [],
        nextIds: {},
        walletNo: 0,
      },
      dbAccount: account,
    },
  });
  mockStore.set(activeAccountEpochAtom(), { 0: 1 });
});

it('rejects A to B to A even if the same selection returns', async () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  expect(guard?.isCurrent()).toBe(true);
  const original =
    mockStore.get(selectedAccountsAtom())[0] ?? defaultSelectedAccount();
  mockStore.set(selectedAccountsAtom(), {
    0: { ...original, othersWalletAccountId: 'external--wc--other--0' },
  });
  mockStore.set(selectedAccountsAtom(), { 0: original });
  expect(guard?.isCurrent()).toBe(false);
  await expect(guard?.verify()).resolves.toBe(false);
});

it('rejects an identity change while the database check is pending', async () => {
  const pending = Promise.withResolvers<IDBAccount>();
  mockGetDBAccount.mockReturnValueOnce(pending.promise);
  const guard = createExternalEarnReturnGuard(createOwner());
  const verification = guard?.verify();
  mockStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: 'external',
      othersWalletAccountId: 'external--wc--other--0',
    },
  });
  pending.resolve(account);
  await expect(verification).resolves.toBe(false);
});

it('requires the same live registered selector store', () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  expect(guard?.isCurrent()).toBe(true);
  mockRegistered = false;
  expect(guard?.isCurrent()).toBe(false);
  mockRegistered = true;
  mockStoreCurrent = false;
  expect(guard?.isCurrent()).toBe(false);
  guard?.dispose();
});

it('keeps the same owner when only the selector network epoch changes', () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  mockStore.set(activeAccountEpochAtom(), { 0: 2 });
  expect(guard?.isCurrent()).toBe(true);
  guard?.dispose();
});

it('keeps the way back through a chain switch and a routine owner check', async () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  // MetaMask files the same addresses under the new chain
  const switched = {
    ...account,
    createAtNetwork: 'evm--8453',
    connectedAddresses: { 'evm--8453': '0xaaa,0xbbb' },
    selectedAddress: { 'evm--8453': 0 },
  } as IDBAccount;
  mockGetDBAccount.mockResolvedValue(switched);
  showAccount(switched);
  void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  invalidateExternalWalletOwner(accountId);
  expect(guard?.isCurrent()).toBe(true);
  await expect(guard?.verify()).resolves.toBe(true);
  guard?.dispose();
});

it('drops the way back once the wallet resolves another address', async () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  const moved = { ...account, selectedAddress: { evm: 1 } } as IDBAccount;
  mockGetDBAccount.mockResolvedValue(moved);
  showAccount(moved);
  expect(guard?.isCurrent()).toBe(false);
  await expect(guard?.verify()).resolves.toBe(false);
});

it('drops the way back once a check finds the wallet holding another identity', async () => {
  const guard = createExternalEarnReturnGuard(createOwner());
  disproveExternalWalletOwner(accountId, readIdentity(account));
  expect(guard?.isCurrent()).toBe(false);
  await expect(guard?.verify()).resolves.toBe(false);
});

// Native reaches this module too now: with no home account selector store
// (none registered yet) there is no guard, as the native stub answered
it('gives no guard while the home selector store is missing', () => {
  mockStoreCurrent = false;
  expect(createExternalEarnReturnGuard(createOwner())).toBeUndefined();
  mockStoreCurrent = true;
});
