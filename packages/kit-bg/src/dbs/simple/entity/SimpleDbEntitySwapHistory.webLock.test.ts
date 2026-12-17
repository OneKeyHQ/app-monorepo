import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';

import {
  getEarnLegacyEntityKey,
  parseLegacySimpleDbEnvelope,
} from '../base/earnLegacyStorage';

import { SimpleDbEntityBroadcastRecords } from './SimpleDbEntityBroadcastRecords';
import { SimpleDbEntityEarnFunding } from './SimpleDbEntityEarnFunding';
import { SimpleDbEntitySwapHistory } from './SimpleDbEntitySwapHistory';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('@onekeyhq/shared/src/platformEnv')>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isWeb: true,
  },
}));

function history(txId: string): ISwapTxHistory {
  const token = {
    networkId: 'evm--1',
    contractAddress: '0x1',
    symbol: 'A',
    decimals: 18,
  };
  return {
    protocol: EProtocolOfExchange.SWAP,
    status: ESwapTxHistoryStatus.PENDING,
    currency: '$',
    accountInfo: {
      sender: { networkId: 'evm--1' },
      receiver: { networkId: 'evm--1' },
    },
    baseInfo: {
      fromToken: token,
      toToken: token,
      fromAmount: '1',
      toAmount: '1',
    },
    txInfo: { txId, sender: '0xa', receiver: '0xb' },
    swapInfo: {
      provider: { provider: 'p', providerName: 'P' },
      instantRate: '',
    },
    date: { created: 1, updated: 1 },
  };
}

const previousNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);
const previousBackground = globalThis.$onekeyIsInBackground;

beforeEach(() => {
  globalThis.$onekeyIsInBackground = true;
  const queues = new Map<string, Promise<unknown>>();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        request: <T>(name: string, callback: () => Promise<T>) => {
          const result = (queues.get(name) ?? Promise.resolve()).then(callback);
          queues.set(
            name,
            result.catch(() => undefined),
          );
          return result;
        },
      },
    },
  });
});
afterEach(() => {
  globalThis.$onekeyIsInBackground = previousBackground;
  if (previousNavigator)
    Object.defineProperty(globalThis, 'navigator', previousNavigator);
  else Reflect.deleteProperty(globalThis, 'navigator');
});

it('serializes history mutations across separate background instances', async () => {
  const storage = createMemoryStorage(null);
  const first = new SimpleDbEntitySwapHistory();
  const second = new SimpleDbEntitySwapHistory();
  Reflect.set(first, 'appStorage', storage);
  Reflect.set(second, 'appStorage', storage);
  await Promise.all([
    first.addSwapHistoryItem(history('first')),
    second.addSwapHistoryItem(history('second')),
  ]);
  expect(
    (await first.getSwapHistoryList())
      .map((item) => item.txInfo.txId)
      .toSorted(),
  ).toEqual(['first', 'second']);
});

it('keeps a source failure another Web instance marks during a guarded update', async () => {
  const storage = createMemoryStorage(null);
  const seed = new SimpleDbEntitySwapHistory();
  Reflect.set(seed, 'appStorage', storage);
  await seed.addSwapHistoryItem(history('tx'));
  // This instance reads the pending history, then stalls before its write
  const stall = Promise.withResolvers<void>();
  const read = Promise.withResolvers<void>();
  let stalls = true;
  const first = new SimpleDbEntitySwapHistory();
  Reflect.set(first, 'appStorage', {
    ...storage,
    getItem: async () => {
      const value: unknown = await storage.getItem();
      if (stalls) {
        stalls = false;
        read.resolve();
        await stall.promise;
      }
      return value;
    },
  });
  const second = new SimpleDbEntitySwapHistory();
  Reflect.set(second, 'appStorage', storage);
  const update = first.updateSwapHistoryItemIfCurrent(
    { ...history('tx'), date: { created: 1, updated: 2 } },
    () => true,
  );
  await read.promise;
  const marked = second.markEarnSwapSourceFailed(history('tx'));
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  stall.resolve();
  await Promise.all([update, marked]);
  await expect(second.getSwapHistoryList()).resolves.toMatchObject([
    {
      txInfo: { txId: 'tx' },
      status: ESwapTxHistoryStatus.FAILED,
      sourceTxFailed: true,
    },
  ]);
});

it('reads accepted broadcast records written by another Web instance', async () => {
  const storage = createMemoryStorage(null);
  const first = new SimpleDbEntityBroadcastRecords();
  const second = new SimpleDbEntityBroadcastRecords();
  Reflect.set(first, 'appStorage', storage);
  Reflect.set(second, 'appStorage', storage);
  expect(await second.getRecord('swap')).toBeUndefined();
  await first.upsertRecord({
    uuid: 'swap',
    accountId: 'account',
    networkId: 'evm--1',
    signedTx: { txid: 'tx', rawTx: 'signed', encodedTx: null },
    attemptedAt: 1,
    isBroadcast: true,
    isSettled: false,
  });
  expect(await second.getRecord('swap')).toMatchObject({
    isBroadcast: true,
    signedTx: { txid: 'tx' },
  });
});

it('keeps simple_db_v5:earnFunding shared across older and newer Web tabs without deleting the legacy key', async () => {
  const legacyKey = getEarnLegacyEntityKey('earnFunding');
  const scopeFromOldTab = 'wallet-a|evm--1|wallet-a|evm--1|vault-old';
  const scopeFromNewTab = 'wallet-a|evm--1|wallet-a|evm--1|vault-new';
  const sharedStorage = createMemoryStorage({
    data: {
      [scopeFromOldTab]: {
        attemptId: 'old-tab-attempt',
        updatedAt: 100,
        state: {
          status: 'submitted',
          txId: '0xold',
          intentAmount: '10',
        },
      },
    },
    updatedAt: 100,
  });

  const newTabFunding = new SimpleDbEntityEarnFunding({
    legacyStorage: sharedStorage,
  });

  // New tab sees the transaction the old tab sent, rejects a duplicate claim, and never deletes the shared key
  await expect(newTabFunding.getFunding(scopeFromOldTab)).resolves.toEqual({
    status: 'submitted',
    txId: '0xold',
    intentAmount: '10',
  });
  await expect(
    newTabFunding.changeFunding(scopeFromOldTab, {
      type: 'claim',
      attemptId: 'new-tab-duplicate',
    }),
  ).resolves.toMatchObject({ applied: false });
  expect(sharedStorage.removeItem).not.toHaveBeenCalled();

  // New tab writes a new claim directly into the shared legacy key so an older tab sees it immediately
  await expect(
    newTabFunding.changeFunding(scopeFromNewTab, {
      type: 'claim',
      attemptId: 'new-tab-attempt',
      intentAmount: '25',
    }),
  ).resolves.toMatchObject({ applied: true });

  expect(sharedStorage.setItem).toHaveBeenLastCalledWith(
    legacyKey,
    expect.anything(),
  );
  const rawPersisted = await sharedStorage.getItem();
  const parsedEnvelope =
    typeof rawPersisted === 'string'
      ? (JSON.parse(rawPersisted) as { data: Record<string, unknown> })
      : (rawPersisted as { data: Record<string, unknown> });
  expect(parsedEnvelope.data[scopeFromOldTab]).toMatchObject({
    attemptId: 'old-tab-attempt',
  });
  expect(parsedEnvelope.data[scopeFromNewTab]).toMatchObject({
    attemptId: 'new-tab-attempt',
    state: { status: 'unknown', intentAmount: '25' },
  });
});

it('keeps the original Web claim across tabs and after closing with no known hash', async () => {
  const storage = createMemoryStorage(null);
  const first = new SimpleDbEntityEarnFunding({ legacyStorage: storage });
  const second = new SimpleDbEntityEarnFunding({ legacyStorage: storage });
  const scope = 'wallet|evm--1|vault';
  await expect(
    first.changeFunding(scope, {
      type: 'claim',
      attemptId: 'signing',
      swapTxUuid: 'uuid-a',
    }),
  ).resolves.toMatchObject({ applied: true });
  await expect(
    second.changeFunding(scope, {
      type: 'claim',
      attemptId: 'other',
      swapTxUuid: 'uuid-b',
    }),
  ).resolves.toMatchObject({
    applied: false,
    funding: { status: 'unknown', swapTxUuid: 'uuid-a' },
  });
  await expect(
    first.changeFunding(scope, {
      type: 'submitted',
      attemptId: 'signing',
      txId: 'late-hash',
    }),
  ).resolves.toMatchObject({ applied: true });
  await expect(second.getFunding(scope)).resolves.toMatchObject({
    status: 'submitted',
    txId: 'late-hash',
    swapTxUuid: 'uuid-a',
  });
});

it('preserves ordinary storage access without Web Locks', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {},
  });
  const historyEntity = new SimpleDbEntitySwapHistory();
  const broadcastEntity = new SimpleDbEntityBroadcastRecords();
  const fundingEntity = new SimpleDbEntityEarnFunding({
    legacyStorage: createMemoryStorage(null),
  });
  Reflect.set(historyEntity, 'appStorage', createMemoryStorage(null));
  Reflect.set(broadcastEntity, 'appStorage', createMemoryStorage(null));
  await expect(historyEntity.addSwapHistoryItem(history('tx'))).resolves.toBe(
    true,
  );
  await expect(historyEntity.getSwapHistoryList()).resolves.toMatchObject([
    { txInfo: { txId: 'tx' } },
  ]);
  await expect(broadcastEntity.getRecord('uuid')).resolves.toBeUndefined();
  await expect(
    fundingEntity.changeFunding('scope', {
      type: 'claim',
      attemptId: 'attempt',
    }),
  ).rejects.toThrow('Earn funding requires cross-tab storage locking');
  await expect(fundingEntity.getFunding('scope')).resolves.toBeNull();
});

it.each([true, false])(
  'admits at most one simultaneous funding claim across tabs (Web Locks: %s)',
  async (hasLocks) => {
    if (!hasLocks) {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {},
      });
    }
    const storage = createMemoryStorage(null);
    const tabs = ['first', 'second'].map((attemptId) => {
      const tab = new SimpleDbEntityEarnFunding({ legacyStorage: storage });
      return tab.changeFunding('same-intent', { type: 'claim', attemptId });
    });
    const results = await Promise.allSettled(tabs);
    const applied = results.filter(
      (result) => result.status === 'fulfilled' && result.value.applied,
    );
    expect(applied).toHaveLength(hasLocks ? 1 : 0);
    expect(storage.setItem).toHaveBeenCalledTimes(hasLocks ? 1 : 0);
  },
);

it('preserves an unreadable Web reservation across unrelated writes and tab reloads', async () => {
  const bad = {
    attemptId: 'first',
    state: {
      status: 'submitted',
      txId: 'original',
      replacements: [{ txId: '' }],
    },
  };
  const storage = createMemoryStorage({ data: { bad }, updatedAt: 1 });
  const tab = new SimpleDbEntityEarnFunding({ legacyStorage: storage });
  await expect(
    tab.changeFunding('other', { type: 'claim', attemptId: 'other' }),
  ).resolves.toMatchObject({ applied: true });
  const reopened = new SimpleDbEntityEarnFunding({ legacyStorage: storage });
  await expect(
    reopened.changeFunding('bad', { type: 'claim', attemptId: 'second' }),
  ).resolves.toMatchObject({
    applied: false,
    funding: { status: 'unknown' },
  });
  await expect(reopened.getFunding('bad')).resolves.toEqual({
    status: 'unknown',
  });
  expect(
    parseLegacySimpleDbEnvelope(storage.value, { entityName: 'earnFunding' }),
  ).toMatchObject({ bad });
});
