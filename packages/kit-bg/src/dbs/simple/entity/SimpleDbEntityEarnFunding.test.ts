import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { getEarnLegacyEntityKey } from '../base/earnLegacyStorage';
import { createTableStore } from '../tableStore/createTableStore';

import { SimpleDbEntityEarnFunding } from './SimpleDbEntityEarnFunding';

import type { IKnownTableStoreName, ITableStore } from '../tableStore/types';

interface ITestFundingRow {
  scope: string;
  groupId?: string;
  status: string;
  updatedAt: number;
  swapTxUuid?: string;
  destinationUuid?: string;
  sourceScope?: string;
  byteLength: number;
  recordJson: string;
}

let testFundingTableSeq = 0;
const storesByLegacyStorage = new WeakMap<
  object,
  ITableStore<ITestFundingRow>
>();

function createFundingEntity(storage = createMemoryStorage(null)) {
  let store = storesByLegacyStorage.get(storage);
  if (!store) {
    testFundingTableSeq += 1;
    store = createTableStore<ITestFundingRow>({
      tableName:
        `earn_funding_test_${testFundingTableSeq}` as IKnownTableStoreName,
      primaryKey: 'scope',
      columns: {
        scope: 'TEXT',
        groupId: 'TEXT',
        status: 'TEXT',
        updatedAt: 'INTEGER',
        swapTxUuid: 'TEXT',
        destinationUuid: 'TEXT',
        sourceScope: 'TEXT',
        byteLength: 'INTEGER',
        recordJson: 'TEXT',
      },
      indexes: [
        'groupId',
        'status',
        'updatedAt',
        'swapTxUuid',
        'destinationUuid',
        'sourceScope',
      ],
      defaultOrderBy: { column: 'updatedAt', direction: 'desc' },
    });
    storesByLegacyStorage.set(storage, store);
  }
  const entity = new SimpleDbEntityEarnFunding({
    store,
    legacyStorage: storage,
  });
  return { entity, storage, store };
}

const scope = 'wallet-a|evm--1|wallet-a-base|evm--8453|vault-a';

it('rechecks conflicting supplies inside the claim after an older window writes (OK-70213)', async () => {
  const { entity, storage, store } = createFundingEntity();
  const older = createFundingEntity(storage).entity;
  await expect(entity.getFunding('weth')).resolves.toBeNull();
  await older.changeFunding('weth', { type: 'claim', attemptId: 'old' });
  const claim = { type: 'claim', attemptId: 'new' } as const;
  await expect(
    entity.changeFunding('eth', { ...claim, conflictScopes: ['weth'] }),
  ).resolves.toMatchObject({ applied: false });
  await expect(entity.getFunding('eth')).resolves.toBeNull();
  await expect(
    entity.changeFunding('transfer', {
      ...claim,
      conflictScopes: ['eth', 'weth'],
    }),
  ).resolves.toMatchObject({ applied: false });
  await expect(older.getFunding('weth')).resolves.toMatchObject({
    status: 'unknown',
  });
  await older.changeFunding('weth', { type: 'cancelled', attemptId: 'old' });
  await expect(
    entity.changeFunding('transfer', {
      ...claim,
      conflictScopes: ['eth', 'weth'],
    }),
  ).resolves.toMatchObject({ applied: true });
  expect((await store.getById('transfer'))?.recordJson).not.toContain(
    'conflictScopes',
  );
});

it('rejects invalid conflict scopes without creating a claim', async () => {
  const { entity } = createFundingEntity();
  for (const conflictScopes of [
    [],
    [' '],
    ['a'.repeat(2049)],
    ['a', 'b', 'c'],
  ]) {
    await expect(
      entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'a',
        conflictScopes,
      }),
    ).resolves.toMatchObject({ applied: false });
  }
  await expect(entity.getFunding(scope)).resolves.toBeNull();
});

it('rejects new claims at capacity without dropping sent records', async () => {
  const { entity } = createFundingEntity();
  await entity.setRawData(
    Object.fromEntries(
      Array.from({ length: 256 }, (_, index) => [
        `active-${index}`,
        {
          attemptId: `attempt-${index}`,
          updatedAt: 1,
          state: { status: 'submitted' as const, txId: `tx-${index}` },
        },
      ]),
    ),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).rejects.toThrow('Earn funding recovery storage is full');
  await expect(entity.getFunding('active-0')).resolves.toEqual({
    status: 'submitted',
    txId: 'tx-0',
  });
  await entity.changeFunding('active-0', {
    type: 'clear',
    status: 'submitted',
    txId: 'tx-0',
  });
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).resolves.toMatchObject({ applied: true });
});

it('never evicts unconfirmed sends merely because they are old', async () => {
  const { entity } = createFundingEntity();
  await entity.setRawData({
    ...Object.fromEntries(
      Array.from({ length: 255 }, (_, index) => [
        `stale-${index}`,
        {
          attemptId: `attempt-${index}`,
          updatedAt: 1,
          state: { status: 'unknown' as const },
        },
      ]),
    ),
    recent: {
      attemptId: 'recent',
      updatedAt: Date.now(),
      state: { status: 'unknown' as const },
    },
  });
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).rejects.toThrow('Earn funding recovery storage is full');
  await expect(entity.getFunding('stale-0')).resolves.toEqual({
    status: 'unknown',
  });
  await expect(entity.getFunding('recent')).resolves.toEqual({
    status: 'unknown',
  });
});

it('preserves failed sends of unknown origin alongside submitted and funded records', async () => {
  const { entity } = createFundingEntity();
  await entity.setRawData({
    failed: {
      attemptId: 'old-failed',
      updatedAt: 1,
      state: { status: 'submitted', txId: 'failed-tx', sourceTxFailed: true },
    },
    pending: {
      attemptId: 'old-pending',
      updatedAt: 1,
      state: { status: 'submitted', txId: 'pending-tx' },
    },
    funded: {
      attemptId: 'old-funded',
      updatedAt: 1,
      state: { status: 'funded', txId: 'funded-tx', receivedAmount: '2' },
    },
  });
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'new-attempt',
  });
  await expect(entity.getFunding('failed')).resolves.toMatchObject({
    status: 'submitted',
    sourceTxFailed: true,
  });
  await expect(entity.getFunding('pending')).resolves.toMatchObject({
    status: 'submitted',
    txId: 'pending-tx',
  });
  await expect(entity.getFunding('funded')).resolves.toMatchObject({
    status: 'funded',
    txId: 'funded-tx',
  });
});

it('recovers a source-less transaction only for its original identity and attempt', async () => {
  const { entity, storage } = createFundingEntity();
  const recovery = {
    uuid: 'direct-uuid',
    accountId: 'wallet-a',
    networkId: 'evm--1',
    accountAddress: '0xowner',
  };
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'direct',
        destinationRecovery: recovery,
      })
    ).applied,
  ).toBe(true);
  const restarted = createFundingEntity(storage).entity;
  const candidate = await restarted.getDestinationRecoveryCandidate(scope);
  if (!candidate) throw new OneKeyLocalError('Missing candidate');
  expect(
    (
      await restarted.recoverDestinationFunding(
        scope,
        { ...candidate, attemptId: 'other' },
        'tx',
      )
    ).applied,
  ).toBe(false);
  expect(
    (await restarted.recoverDestinationFunding(scope, candidate, 'tx')).funding,
  ).toMatchObject({
    status: 'submitted',
    txId: 'tx',
    destinationRecovery: recovery,
  });
});

// #99: the order a recovered transaction reports to is kept with its
// recovery identity, and a malformed one is refused before the send
it('keeps a valid order with the recovery identity and refuses a malformed one', async () => {
  const { entity, storage } = createFundingEntity();
  const recovery = {
    uuid: 'order-uuid',
    accountId: 'wallet-a',
    networkId: 'evm--1',
    accountAddress: '0xowner',
    order: {
      orderId: 'order-1',
      label: EEarnLabels.Borrow,
      protocol: 'aave',
      tags: ['loan'],
    },
  };
  for (const order of [
    { orderId: '' },
    { orderId: 'order-1', label: 'Lend' },
    { orderId: 'order-1', tags: Array.from({ length: 17 }, () => 'tag') },
    { orderId: 'order-1', tags: [''] },
  ]) {
    await expect(
      entity.changeFunding('bad', {
        type: 'claim',
        attemptId: 'bad',
        // A record written by another build may hold anything
        destinationRecovery: {
          ...recovery,
          order,
        } as unknown as typeof recovery,
      }),
    ).resolves.toMatchObject({ applied: false });
  }
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'with-order',
    destinationRecovery: recovery,
  });
  const restarted = createFundingEntity(storage).entity;
  const candidate = await restarted.getDestinationRecoveryCandidate(scope);
  if (!candidate) throw new OneKeyLocalError('Missing candidate');
  expect(candidate.recovery.order).toEqual(recovery.order);
  expect(
    (await restarted.recoverDestinationFunding(scope, candidate, 'tx')).funding,
  ).toMatchObject({
    status: 'submitted',
    txId: 'tx',
    destinationRecovery: recovery,
  });
});

it('recovers only the original destination attempt and source from its unique UUID', async () => {
  const { entity, storage } = createFundingEntity();
  await entity.changeFunding('source', { type: 'claim', attemptId: 'swap' });
  await entity.changeFunding('source', {
    type: 'submitted',
    attemptId: 'swap',
    txId: 'swap-tx',
  });
  await entity.changeFunding('source', {
    type: 'settled',
    txId: 'swap-tx',
    receivedAmount: '2',
  });
  const recovery = {
    uuid: 'destination-uuid',
    accountId: 'wallet-a',
    networkId: 'evm--1',
    accountAddress: '0xowner',
  };
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'destination-attempt',
    intentAmount: '1',
    source: { scope: 'source', txId: 'swap-tx' },
    destinationRecovery: recovery,
  });
  const restarted = createFundingEntity(storage).entity;
  const candidate = await restarted.getDestinationRecoveryCandidate(scope);
  if (!candidate) throw new OneKeyLocalError('Missing destination candidate');
  await restarted.changeFunding('other', {
    type: 'claim',
    attemptId: 'other',
    swapTxUuid: recovery.uuid,
  });
  expect(
    await restarted.getDestinationRecoveryCandidate(scope),
  ).toBeUndefined();
  expect(
    (await restarted.recoverDestinationFunding(scope, candidate, 'deposit-tx'))
      .applied,
  ).toBe(false);
  await restarted.changeFunding('other', {
    type: 'cancelled',
    attemptId: 'other',
  });
  expect(
    (
      await restarted.recoverDestinationFunding(
        scope,
        { ...candidate, attemptId: 'old' },
        'deposit-tx',
      )
    ).applied,
  ).toBe(false);
  expect(
    (
      await restarted.recoverDestinationFunding(
        scope,
        { ...candidate, recovery: { ...recovery, uuid: 'wrong' } },
        'deposit-tx',
      )
    ).applied,
  ).toBe(false);
  expect(
    (await restarted.recoverDestinationFunding(scope, candidate, 'deposit-tx'))
      .funding,
  ).toMatchObject({
    status: 'submitted',
    txId: 'deposit-tx',
    source: { scope: 'source', txId: 'swap-tx' },
    destinationRecovery: recovery,
  });
  expect(
    (
      await restarted.changeFunding(scope, {
        type: 'submitted',
        attemptId: 'destination-attempt',
        txId: 'DEPOSIT-TX',
      })
    ).funding,
  ).toMatchObject({ status: 'submitted', txId: 'deposit-tx' });
  expect((await restarted.getFunding('source'))?.status).toBe('funded');
});

const swapRecovery = {
  sender: {
    accountId: 'wallet-a',
    networkId: 'evm--1',
    address: '0xa',
    amount: '1',
    token: {
      networkId: 'evm--1',
      contractAddress: '0x1',
      symbol: 'A',
      decimals: 18,
    },
  },
  receiver: {
    accountId: 'wallet-b',
    networkId: 'evm--8453',
    address: '0xb',
    amount: '2',
    token: {
      networkId: 'evm--8453',
      contractAddress: '0x2',
      symbol: 'B',
      decimals: 6,
    },
  },
  provider: { provider: 'p', providerName: 'Provider' },
  useOrderId: false,
  ctx: { route: 'x' },
  currency: { id: 'usd', symbol: '$' },
  createdAt: 1,
};

it('rejects new claims above the UTF-8 capacity while preserving recovery', async () => {
  const { entity } = createFundingEntity();
  const largeRecovery = { ...swapRecovery, ctx: '额'.repeat(30_000) };
  await entity.setRawData(
    Object.fromEntries(
      Array.from({ length: 96 }, (_, index) => [
        `large-${index}`,
        {
          attemptId: `attempt-${index}`,
          state: { status: 'unknown' as const, swapRecovery: largeRecovery },
        },
      ]),
    ),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).rejects.toThrow('Earn funding recovery storage is full');
  await expect(entity.getFunding('large-0')).resolves.toMatchObject({
    status: 'unknown',
  });
  await expect(entity.getFunding(scope)).resolves.toBeNull();
});

it('promotes a claim to a submitted swap when an external wallet returns its hash', async () => {
  const { entity, storage } = createFundingEntity();
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'owner',
    swapRecovery,
    swapTxUuid: 'swap-uuid',
  });
  const identity = {
    uuid: 'swap-uuid',
    accountId: 'wallet-a',
    networkId: 'evm--1',
    senderAddress: '0xA',
  };
  expect(
    await entity.recordExternalSwapAcceptance({ ...identity, txid: '0xABC' }),
  ).toEqual({ recorded: true, changedScope: scope });
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'submitted',
    txId: '0xABC',
    swapTxUuid: 'swap-uuid',
  });
  expect(
    await createFundingEntity(storage).entity.getExternalSwapAcceptance(
      identity,
    ),
  ).toEqual(
    expect.objectContaining({ txid: '0xABC', scope, attemptId: 'owner' }),
  );
  // The same hash again changes nothing
  expect(
    await entity.recordExternalSwapAcceptance({ ...identity, txid: '0xabc' }),
  ).toEqual({ recorded: true, changedScope: undefined });
  expect(
    await entity.getExternalSwapAcceptance({
      ...identity,
      senderAddress: '0xother',
    }),
  ).toBeUndefined();
  // The page that started it closing takes nothing back
  await entity.changeFunding(scope, { type: 'cancelled', attemptId: 'owner' });
  expect((await entity.getFunding(scope))?.status).toBe('submitted');
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'stale-owner',
    txId: '0xother',
  });
  await entity.recoverSwapFunding(scope, 'old-uuid', '0xother');
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'submitted',
    txId: '0xABC',
  });
  // A second hash for the same send is kept beside the first, with no lock
  expect(
    await entity.recordExternalSwapAcceptance({ ...identity, txid: '0xdef' }),
  ).toEqual({ recorded: true, changedScope: scope });
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'submitted',
    txId: '0xABC',
    replacements: [{ txId: '0xdef' }],
  });
  expect(await entity.getExternalSwapAcceptance(identity)).toMatchObject({
    txid: '0xABC',
  });
  // Either may be the one that ran
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'settled',
        txId: '0xdef',
        receivedAmount: '2',
      })
    ).applied,
  ).toBe(true);
});

it('refuses an external acceptance if active funding scopes share a UUID', async () => {
  const { entity } = createFundingEntity();
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'a',
    swapRecovery,
    swapTxUuid: 'same-uuid',
  });
  await entity.changeFunding('another', {
    type: 'claim',
    attemptId: 'b',
    swapRecovery: {
      ...swapRecovery,
      sender: { ...swapRecovery.sender, accountId: 'wallet-b' },
    },
    swapTxUuid: 'same-uuid',
  });
  expect(
    await entity.recordExternalSwapAcceptance({
      uuid: 'same-uuid',
      accountId: 'wallet-a',
      networkId: 'evm--1',
      senderAddress: '0xa',
      txid: '0xtx',
    }),
  ).toMatchObject({ recorded: false });
});

it('recovers only the persisted swap UUID after a restart and keeps a second hash beside the first', async () => {
  const { entity, storage } = createFundingEntity();
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'owner',
    intentAmount: '1',
    swapRecovery,
    swapTxUuid: 'swap-uuid',
  });
  const restarted = createFundingEntity(storage).entity;
  expect(
    (await restarted.recoverSwapFunding(scope, 'other', 'tx')).applied,
  ).toBe(false);
  expect((await restarted.getFunding(scope))?.status).toBe('unknown');
  expect(
    (await restarted.recoverSwapFunding(scope, 'swap-uuid', 'tx')).applied,
  ).toBe(true);
  expect(await restarted.getFunding(scope)).toEqual(
    expect.objectContaining({
      status: 'submitted',
      txId: 'tx',
      swapTxUuid: 'swap-uuid',
    }),
  );
  await restarted.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'other-tx',
  });
  expect(
    (await restarted.recoverSwapFunding(scope, 'swap-uuid', 'tx')).applied,
  ).toBe(false);
  expect(await restarted.getFunding(scope)).toEqual(
    expect.objectContaining({
      status: 'submitted',
      txId: 'tx',
      replacements: [{ txId: 'other-tx' }],
    }),
  );
});

it('retains a later chain failure when the same attempt was already marked submitted', async () => {
  const { entity } = createFundingEntity();
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'owner',
    swapRecovery,
    swapTxUuid: 'swap-uuid',
  });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'tx',
  });
  expect(
    (await entity.recoverSwapFunding(scope, 'swap-uuid', 'tx', true)).applied,
  ).toBe(true);
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'submitted',
    txId: 'tx',
    sourceTxFailed: true,
  });
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'settled',
        txId: 'tx',
        receivedAmount: '5',
      })
    ).applied,
  ).toBe(false);
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'submitted',
    txId: 'tx',
    sourceTxFailed: true,
  });
  expect(
    (await entity.recoverSwapFunding(scope, 'swap-uuid', 'other', true))
      .applied,
  ).toBe(false);
});

it('persists the swap recovery context with its claim and submitted hash across restart', async () => {
  const { entity, storage } = createFundingEntity();
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'owner',
        intentAmount: '1',
        swapRecovery,
      })
    ).applied,
  ).toBe(true);
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'submitted',
        attemptId: 'owner',
        txId: 'swap-tx',
      })
    ).applied,
  ).toBe(true);
  const restarted = createFundingEntity(storage).entity;
  expect(await restarted.getFunding(scope)).toEqual(
    expect.objectContaining({
      status: 'submitted',
      txId: 'swap-tx',
      swapRecovery,
    }),
  );
});

it('rejects an oversized recovery claim without damaging existing records', async () => {
  const { entity } = createFundingEntity();
  await entity.changeFunding('existing', {
    type: 'claim',
    attemptId: 'existing-owner',
  });
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'owner',
        swapRecovery: { ...swapRecovery, ctx: 'x'.repeat(40_000) },
      })
    ).applied,
  ).toBe(false);
  expect(await entity.getFunding('existing')).toEqual(
    expect.objectContaining({ status: 'unknown' }),
  );
  expect(await entity.getFunding(scope)).toBeNull();
});

it('keeps a second hash for one send beside the first, with its recovery context', async () => {
  const { entity } = createFundingEntity();
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'owner',
    swapRecovery,
  });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'first',
  });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'second',
  });
  expect(await entity.getFunding(scope)).toEqual(
    expect.objectContaining({
      status: 'submitted',
      txId: 'first',
      replacements: [{ txId: 'second' }],
      swapRecovery,
    }),
  );
});

// LOANS-33's market-wide hold is gone: each step holds its own scope only
it('lets distinct loan steps of one market claim side by side', async () => {
  const { entity } = createFundingEntity();
  const [supply, borrow] = await Promise.all([
    entity.changeFunding('supply', {
      type: 'claim',
      attemptId: 'supply-action',
    }),
    entity.changeFunding('borrow', {
      type: 'claim',
      attemptId: 'direct-borrow-action',
    }),
  ]);
  expect(supply.applied).toBe(true);
  expect(borrow.applied).toBe(true);
  await entity.changeFunding('supply', {
    type: 'submitted',
    attemptId: 'supply-action',
    txId: 'supply-tx',
  });
  expect(
    (
      await entity.changeFunding('bridge', {
        type: 'claim',
        attemptId: 'another-window',
      })
    ).applied,
  ).toBe(true);
  // The supply on its way still holds its own scope
  expect(
    (
      await entity.changeFunding('supply', {
        type: 'claim',
        attemptId: 'second-supply',
      })
    ).applied,
  ).toBe(false);
});

it('consumes a bridge receipt once the supply settles and keeps the evidence needed to borrow', async () => {
  const { entity } = createFundingEntity();
  const source = { scope: 'bridge', txId: 'bridge-tx' };
  await entity.changeFunding(source.scope, {
    type: 'claim',
    attemptId: 'bridge-window',
  });
  await entity.changeFunding(source.scope, {
    type: 'submitted',
    attemptId: 'bridge-window',
    txId: source.txId,
  });
  await entity.changeFunding(source.scope, {
    type: 'settled',
    txId: source.txId,
    receivedAmount: '5',
  });
  expect(
    (
      await entity.changeFunding('supply', {
        type: 'claim',
        attemptId: 'supply-window',
        source,
      })
    ).applied,
  ).toBe(true);
  // One receipt funds one step
  expect(
    (
      await entity.changeFunding('second-supply', {
        type: 'claim',
        attemptId: 'other-window',
        source,
      })
    ).applied,
  ).toBe(false);
  await entity.changeFunding('supply', {
    type: 'submitted',
    attemptId: 'supply-window',
    txId: 'supply-tx',
  });
  const consume = {
    type: 'complete',
    txId: 'supply-tx',
    keepDestination: true,
  } as const;
  expect((await entity.changeFunding('supply', consume)).applied).toBe(false);
  await entity.changeFunding('supply', {
    type: 'settled',
    txId: 'supply-tx',
    receivedAmount: '5',
  });
  const suppliedReceipt = { scope: 'supply', txId: 'supply-tx' };
  const claimBorrow = {
    type: 'claim',
    attemptId: 'borrow-window',
    source: suppliedReceipt,
  } as const;
  expect(await entity.getFunding('supply')).toEqual(
    expect.objectContaining({ source }),
  );
  expect((await entity.changeFunding('borrow', claimBorrow)).applied).toBe(
    false,
  );
  expect((await entity.changeFunding('supply', consume)).applied).toBe(true);
  expect(await entity.getFunding(source.scope)).toBeNull();
  expect(await entity.getFunding('supply')).toEqual({
    status: 'funded',
    txId: 'supply-tx',
    receivedAmount: '5',
  });
  expect((await entity.changeFunding('supply', consume)).applied).toBe(false);
  expect((await entity.changeFunding('borrow', claimBorrow)).applied).toBe(
    true,
  );
  expect(
    (
      await entity.changeFunding('supply', {
        type: 'clear',
        status: 'funded',
        txId: 'supply-tx',
      })
    ).applied,
  ).toBe(false);
  expect((await entity.getFunding('supply'))?.status).toBe('funded');
  await entity.changeFunding('borrow', {
    type: 'submitted',
    attemptId: 'borrow-window',
    txId: 'borrow-tx',
  });
  expect(await entity.getFunding('borrow')).toEqual(
    expect.objectContaining({ status: 'submitted', source: suppliedReceipt }),
  );
  await entity.changeFunding('borrow', {
    type: 'settled',
    txId: 'borrow-tx',
    receivedAmount: '3',
  });
  expect(
    (
      await entity.changeFunding('borrow', {
        type: 'complete',
        txId: 'borrow-tx',
      })
    ).applied,
  ).toBe(true);
  expect(await entity.getFunding('borrow')).toBeNull();
  expect(await entity.getFunding('supply')).toBeNull();
});

it('allows only one continuation for a funded swap and consumes both receipts atomically', async () => {
  const { entity, storage } = createFundingEntity();
  const source = { scope, txId: 'swap-tx' };
  const depositScope = 'vault-deposit';
  const competingScope = 'other-vault-option';
  await entity.changeFunding(scope, { type: 'claim', attemptId: 'swap-owner' });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'swap-owner',
    txId: source.txId,
  });
  await entity.changeFunding(scope, {
    type: 'settled',
    txId: source.txId,
    receivedAmount: '12.25',
  });
  const [deposit, competitor] = await Promise.all([
    entity.changeFunding(depositScope, {
      type: 'claim',
      attemptId: 'form-a',
      source,
    }),
    entity.changeFunding(competingScope, {
      type: 'claim',
      attemptId: 'form-b',
      source,
    }),
  ]);
  expect(deposit.applied).toBe(true);
  expect(competitor.applied).toBe(false);
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'clear',
        txId: source.txId,
        status: 'funded',
      })
    ).applied,
  ).toBe(false);

  await entity.changeFunding(depositScope, {
    type: 'submitted',
    attemptId: 'form-a',
    txId: 'deposit-tx',
  });
  const reopenedPair = createFundingEntity(storage);
  const reopened = reopenedPair.entity;
  expect(
    (
      await reopened.changeFunding(depositScope, {
        type: 'complete',
        txId: 'deposit-tx',
      })
    ).applied,
  ).toBe(false);
  expect((await reopened.getFunding(depositScope))?.status).toBe('submitted');
  expect((await reopened.getFunding(scope))?.status).toBe('funded');

  await reopened.changeFunding(depositScope, {
    type: 'settled',
    txId: 'deposit-tx',
    receivedAmount: '12.25',
  });
  expect(
    (
      await reopened.changeFunding(depositScope, {
        type: 'complete',
        txId: 'wrong-tx',
      })
    ).applied,
  ).toBe(false);

  jest
    .spyOn(reopenedPair.store, 'mutateBatch')
    .mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(
    reopened.changeFunding(depositScope, {
      type: 'complete',
      txId: 'deposit-tx',
    }),
  ).rejects.toThrow('storage unavailable');
  expect((await reopened.getFunding(depositScope))?.status).toBe('funded');
  expect((await reopened.getFunding(scope))?.status).toBe('funded');

  expect(
    await reopened.changeFunding(depositScope, {
      type: 'complete',
      txId: 'deposit-tx',
    }),
  ).toEqual({ applied: true, funding: null, consumedScope: scope });
  expect(await reopened.getFunding(depositScope)).toBeNull();
  expect(await reopened.getFunding(scope)).toBeNull();
  expect(
    (
      await reopened.changeFunding(competingScope, {
        type: 'claim',
        attemptId: 'late-form',
        source,
      })
    ).applied,
  ).toBe(false);
});

it('releases only the reverted deposit and lets a retry use the original bridge receipt', async () => {
  const { entity } = createFundingEntity();
  const source = { scope, txId: 'swap-tx' };
  const depositScope = 'deposit';
  await entity.changeFunding(scope, { type: 'claim', attemptId: 'swap-owner' });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'swap-owner',
    txId: source.txId,
  });
  await entity.changeFunding(scope, {
    type: 'settled',
    txId: source.txId,
    receivedAmount: '1',
  });
  await entity.changeFunding(depositScope, {
    type: 'claim',
    attemptId: 'deposit-owner',
    source,
  });
  await entity.changeFunding(depositScope, {
    type: 'submitted',
    attemptId: 'deposit-owner',
    txId: 'deposit-tx',
  });
  expect(
    (
      await entity.changeFunding(depositScope, {
        type: 'clear',
        txId: 'deposit-tx',
        status: 'submitted',
      })
    ).applied,
  ).toBe(true);
  expect(await entity.getFunding(scope)).toEqual({
    status: 'funded',
    txId: source.txId,
    receivedAmount: '1',
  });
  expect(
    (
      await entity.changeFunding(depositScope, {
        type: 'claim',
        attemptId: 'retry-deposit-owner',
        source,
      })
    ).applied,
  ).toBe(true);
});

it('rejects a second claim both before and after the original hash arrives', async () => {
  const { entity, storage } = createFundingEntity();
  // A confirmation that was closed, failed or lost leaves its claim behind
  const first = await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'window-a',
    intentAmount: '12.25',
    positionBefore: '0',
  });
  const second = await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'window-b',
    intentAmount: '50',
  });
  expect(first.applied).toBe(true);
  expect(second.applied).toBe(false);
  // A competing tab cannot submit or cancel the original attempt.
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'submitted',
        attemptId: 'window-b',
        txId: 'tx-old',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'cancelled',
        attemptId: 'window-b',
      })
    ).applied,
  ).toBe(false);
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'window-a',
    txId: 'tx-a',
  });
  // Sent: nothing takes its place now
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'window-c',
      })
    ).applied,
  ).toBe(false);

  const reopened = createFundingEntity(storage).entity;
  expect(await reopened.getFunding(scope)).toEqual({
    status: 'submitted',
    txId: 'tx-a',
    intentAmount: '12.25',
    positionBefore: '0',
  });
  expect(await reopened.getFunding('other-wallet')).toBeNull();
  expect(
    (
      await reopened.changeFunding(scope, {
        type: 'settled',
        txId: 'tx-b',
        receivedAmount: '50',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await reopened.changeFunding(scope, {
        type: 'cancelled',
        attemptId: 'window-b',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await reopened.changeFunding(scope, {
        type: 'settled',
        txId: 'tx-a',
        receivedAmount: '10',
      })
    ).funding,
  ).toEqual({
    status: 'funded',
    txId: 'tx-a',
    receivedAmount: '10',
    intentAmount: '12.25',
    positionBefore: '0',
  });
  expect(
    (
      await reopened.changeFunding(scope, {
        type: 'clear',
        txId: 'tx-a',
        status: 'submitted',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await reopened.changeFunding(scope, {
        type: 'clear',
        txId: 'tx-a',
        status: 'funded',
      })
    ).applied,
  ).toBe(true);
});

it('settles a send reported under two hashes on the one that ran', async () => {
  const { entity } = createFundingEntity();
  await entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'tx-a',
  });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: 'tx-b',
  });
  expect(await entity.getFunding(scope)).toEqual({
    status: 'submitted',
    txId: 'tx-a',
    replacements: [{ txId: 'tx-b' }],
  });
  await entity.changeFunding(scope, {
    type: 'settled',
    txId: 'tx-b',
    receivedAmount: '12.25',
  });
  expect(await entity.getFunding(scope)).toEqual({
    status: 'funded',
    txId: 'tx-b',
    receivedAmount: '12.25',
  });
});

it('waits for storage to acknowledge a claim and propagates failure before sending', async () => {
  const { entity, store } = createFundingEntity();
  jest
    .spyOn(store, 'mutateBatch')
    .mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' }),
  ).rejects.toThrow('storage unavailable');
  expect(await entity.getFunding(scope)).toBeNull();
});

it('does not overwrite a malformed legacy envelope with a new claim', async () => {
  const { entity, storage } = createFundingEntity(
    createMemoryStorage('{broken state'),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' }),
  ).rejects.toThrow('invalid persisted data (earnFunding)');
  expect(storage.value).toBe('{broken state');
  expect(storage.removeItem).not.toHaveBeenCalled();
});

it('keeps unreadable rows occupied without holding other scopes', async () => {
  const { entity, store } = createFundingEntity();
  await entity.setRawData({
    good: {
      attemptId: 'good',
      state: { status: 'submitted', txId: 'good-tx' },
    },
  });
  await store.upsertMany([
    {
      scope: 'newer-schema',
      status: 'submitted',
      updatedAt: 5,
      byteLength: 10,
      recordJson: JSON.stringify({
        attemptId: 'newer',
        state: { status: 'settling', txId: 'x' },
      }),
    },
    {
      scope: 'damaged',
      status: 'unknown',
      updatedAt: 5,
      byteLength: 10,
      recordJson: '{broken',
    },
  ]);
  await expect(entity.getFunding('newer-schema')).resolves.toEqual({
    status: 'unknown',
  });
  await expect(entity.getFunding('damaged')).resolves.toEqual({
    status: 'unknown',
  });
  await expect(entity.getFunding('good')).resolves.toEqual({
    status: 'submitted',
    txId: 'good-tx',
  });
  await expect(entity.getRawData()).resolves.toEqual({
    good: expect.objectContaining({ attemptId: 'good' }),
  });
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' }),
  ).resolves.toMatchObject({ applied: true });
  // The rows it could not read stay for the build that wrote them
  await expect(store.count()).resolves.toBe(4);
  await expect(entity.getFunding('good')).resolves.toMatchObject({
    txId: 'good-tx',
  });
});

it('never evicts unreadable reservations to make room for a claim', async () => {
  const { entity, store } = createFundingEntity();
  await store.upsertMany(
    Array.from({ length: 256 }, (_, index) => ({
      scope: `newer-${index}`,
      status: 'submitted',
      updatedAt: 5,
      byteLength: 10,
      recordJson: JSON.stringify({
        attemptId: `newer-${index}`,
        state: { status: 'settling', txId: `tx-${index}` },
      }),
    })),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' }),
  ).rejects.toThrow('Earn funding recovery storage is full');
  await expect(entity.getFunding(scope)).resolves.toBeNull();
  await expect(store.count()).resolves.toBe(256);
  await expect(entity.getFunding('newer-0')).resolves.toEqual({
    status: 'unknown',
  });
});

it('keeps unresolved conflicts from earlier builds blocked', async () => {
  const { entity, store } = createFundingEntity();
  const row = (key: string, record: object) => ({
    scope: key,
    status: 'unknown',
    updatedAt: Date.now(),
    byteLength: 10,
    recordJson: JSON.stringify(record),
  });
  await store.upsertMany([
    row('two-hashes', {
      attemptId: 'a',
      updatedAt: Date.now(),
      state: { status: 'unknown', txIdConflict: true },
    }),
    row('accepted', {
      attemptId: 'b',
      updatedAt: Date.now(),
      externalAcceptedTxId: '0xabc',
      externalAcceptanceConflict: true,
      state: { status: 'unknown', swapRecovery, swapTxUuid: 'accepted-uuid' },
    }),
  ]);
  await expect(entity.getFunding('two-hashes')).resolves.toEqual({
    status: 'unknown',
  });
  // The hash the wallet reported is a submitted transaction
  await expect(entity.getFunding('accepted')).resolves.toMatchObject({
    status: 'submitted',
    txId: '0xabc',
  });
  await expect(
    entity.changeFunding('two-hashes', { type: 'claim', attemptId: 'retry' }),
  ).resolves.toMatchObject({ applied: false });
});

it('keeps the same scope blocked on reopen without blocking other scopes', async () => {
  const { entity, storage } = createFundingEntity();
  await entity.changeFunding(scope, { type: 'claim', attemptId: 'lost' });

  const reopened = createFundingEntity(storage).entity;
  await expect(reopened.getFunding(scope)).resolves.toMatchObject({
    status: 'unknown',
  });
  await expect(
    reopened.changeFunding(scope, { type: 'claim', attemptId: 'retry' }),
  ).resolves.toMatchObject({ applied: false });
  await expect(
    reopened.changeFunding('borrow', { type: 'claim', attemptId: 'next' }),
  ).resolves.toMatchObject({ applied: true });
});

// PR-30: a submitted record follows a transaction sped up or cancelled from
// History, and settles on whichever hash ran
describe('replacements of a submitted funding transaction', () => {
  const recovery = {
    uuid: 'replace-uuid',
    accountId: 'wallet-a',
    networkId: 'evm--1',
    accountAddress: '0xowner',
  };
  const submit = async (
    entity: SimpleDbEntityEarnFunding,
    key = scope,
    options: { networkId?: string; nonce?: number } = {},
  ) => {
    await entity.changeFunding(key, {
      type: 'claim',
      attemptId: `attempt-${key}`,
      intentAmount: '1',
      destinationRecovery: {
        ...recovery,
        uuid: `uuid-${key}`,
        networkId: options.networkId ?? recovery.networkId,
      },
    });
    await entity.changeFunding(key, {
      type: 'submitted',
      attemptId: `attempt-${key}`,
      txId: '0xA',
      nonce: options.nonce,
    });
  };

  it('adds each replacement, keeps a cancel a cancel and records the nonce once', async () => {
    const { entity } = createFundingEntity();
    await submit(entity);
    await expect(
      entity.recordReplacement({
        networkId: 'evm--1',
        prevTxId: '0xa',
        nextTxId: '0xB',
        nonce: 4,
      }),
    ).resolves.toEqual([scope]);
    await entity.recordReplacement({
      networkId: 'evm--1',
      prevTxId: '0xB',
      nextTxId: '0xC',
      cancel: true,
    });
    await entity.recordReplacement({
      networkId: 'evm--1',
      prevTxId: '0xC',
      nextTxId: '0xD',
      nonce: 9,
    });
    await expect(entity.getFunding(scope)).resolves.toMatchObject({
      status: 'submitted',
      txId: '0xA',
      nonce: 4,
      replacements: [
        { txId: '0xB' },
        { txId: '0xC', cancel: true },
        { txId: '0xD', cancel: true },
      ],
    });
    await expect(
      entity.recordReplacement({
        networkId: 'evm--1',
        prevTxId: '0xC',
        nextTxId: '0xd',
      }),
    ).resolves.toEqual([]);
  });

  it('stops at eight replacements', async () => {
    const { entity } = createFundingEntity();
    await submit(entity);
    let prev = '0xA';
    for (let index = 0; index < 9; index += 1) {
      const next = `0x${index}`;
      await entity.recordReplacement({
        networkId: 'evm--1',
        prevTxId: prev,
        nextTxId: next,
      });
      prev = next;
    }
    const funding = await entity.getFunding(scope);
    expect(
      funding?.status === 'submitted' ? funding.replacements : undefined,
    ).toHaveLength(8);
  });

  it('leaves unknown, funded and other-network records alone', async () => {
    const { entity } = createFundingEntity();
    await submit(entity, 'other-network', { networkId: 'evm--56' });
    await entity.changeFunding('unknown', {
      type: 'claim',
      attemptId: 'unknown',
    });
    await submit(entity, 'funded');
    await entity.changeFunding('funded', {
      type: 'settled',
      txId: '0xA',
      receivedAmount: '1',
    });
    await expect(
      entity.recordReplacement({
        networkId: 'evm--1',
        prevTxId: '0xA',
        nextTxId: '0xB',
      }),
    ).resolves.toEqual([]);
  });

  it('settles on a speed-up that ran but never on a cancel', async () => {
    const { entity } = createFundingEntity();
    await submit(entity);
    await entity.recordReplacement({
      networkId: 'evm--1',
      prevTxId: '0xA',
      nextTxId: '0xB',
    });
    await entity.recordReplacement({
      networkId: 'evm--1',
      prevTxId: '0xB',
      nextTxId: '0xC',
      cancel: true,
    });
    await expect(
      entity.changeFunding(scope, {
        type: 'settled',
        txId: '0xC',
        receivedAmount: '1',
      }),
    ).resolves.toMatchObject({ applied: false });
    await expect(
      entity.changeFunding(scope, {
        type: 'settled',
        txId: '0xb',
        receivedAmount: '1',
      }),
    ).resolves.toMatchObject({
      applied: true,
      funding: { status: 'funded', txId: '0xb', receivedAmount: '1' },
    });
  });

  it('keeps a nonce from History only for its own transaction and only where none is known', async () => {
    const { entity } = createFundingEntity();
    await submit(entity);
    await entity.recordNonce(scope, '0xb', 1);
    await entity.recordNonce(scope, '0xa', 3);
    await entity.recordNonce(scope, '0xA', 5);
    await expect(entity.getFunding(scope)).resolves.toMatchObject({
      nonce: 3,
    });
    await submit(entity, 'with-nonce', { nonce: 2 });
    await expect(entity.getFunding('with-nonce')).resolves.toMatchObject({
      status: 'submitted',
      nonce: 2,
    });
  });

  it('migrates old records without releasing a malformed replacement list', async () => {
    const valid = createFundingEntity().entity;
    await valid.setRawData({
      old: {
        attemptId: 'old',
        state: { status: 'submitted', txId: '0xA' },
      },
    });
    await expect(valid.getFunding('old')).resolves.toEqual({
      status: 'submitted',
      txId: '0xA',
    });
    const {
      entity: malformed,
      store,
      storage,
    } = createFundingEntity(
      createMemoryStorage({
        data: {
          bad: {
            attemptId: 'bad',
            state: {
              status: 'submitted',
              txId: '0xA',
              replacements: [{ txId: '' }],
            },
          },
          good: {
            attemptId: 'good',
            state: { status: 'submitted', txId: '0xB' },
          },
        },
        updatedAt: 1,
      }),
    );
    await expect(malformed.getFunding('bad')).resolves.toEqual({
      status: 'unknown',
    });
    await expect(
      malformed.changeFunding('bad', { type: 'claim', attemptId: 'retry' }),
    ).resolves.toMatchObject({ applied: false });
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
    await expect(store.getById('bad')).resolves.toMatchObject({
      recordJson: expect.stringContaining('0xA'),
    });
    await expect(malformed.getFunding('good')).resolves.toEqual({
      status: 'submitted',
      txId: '0xB',
    });
  });

  it('migrates linked in-flight funding reservations once from legacy shared MMKV and deletes the legacy key only after row verification', async () => {
    const sourceScope = 'wallet-a|evm--1|swap-source';
    const destScope = 'wallet-a|evm--1|deposit-dest';
    const legacyStorage = createMemoryStorage({
      data: {
        [sourceScope]: {
          attemptId: 'swap-attempt',
          updatedAt: 100,
          group: 'group-1',
          state: {
            status: 'funded' as const,
            txId: '0xswap',
            receivedAmount: '25',
          },
        },
        [destScope]: {
          attemptId: 'dest-attempt',
          updatedAt: 110,
          group: 'group-1',
          source: { scope: sourceScope, txId: '0xswap' },
          state: {
            status: 'submitted' as const,
            txId: '0xdeposit',
            nonce: 7,
          },
        },
      },
      updatedAt: 110,
    });

    const { entity, store } = createFundingEntity(legacyStorage);
    await expect(entity.getFunding(destScope)).resolves.toEqual({
      status: 'submitted',
      txId: '0xdeposit',
      nonce: 7,
      source: { scope: sourceScope, txId: '0xswap' },
    });
    expect(legacyStorage.removeItem).toHaveBeenCalledWith(
      getEarnLegacyEntityKey('earnFunding'),
    );
    await expect(store.count()).resolves.toBe(2);

    await expect(
      entity.changeFunding(destScope, {
        type: 'settled',
        txId: '0xdeposit',
        receivedAmount: '25',
      }),
    ).resolves.toMatchObject({ applied: true });
    await expect(
      entity.changeFunding(destScope, {
        type: 'complete',
        txId: '0xdeposit',
      }),
    ).resolves.toEqual({
      applied: true,
      funding: null,
      consumedScope: sourceScope,
    });
    await expect(store.count()).resolves.toBe(0);
  });

  // G3.7: stored facts only. Nothing is read from the chain under the storage
  // lock, so no 'finalized' block is asked for
  it('requires finality before releasing a failed EVM swap regardless of age', async () => {
    const txId = `0x${'a'.repeat(64)}`;
    const failedSwap = (updatedAt: number) => ({
      attemptId: 'failed-evm-swap',
      updatedAt,
      state: {
        status: 'submitted' as const,
        txId,
        sourceTxFailed: true as const,
        swapTxUuid: 'failed-uuid',
        swapRecovery,
      },
    });

    const aged = createFundingEntity().entity;
    await aged.setRawData({ [scope]: failedSwap(1) });
    await expect(
      aged.changeFunding(scope, { type: 'claim', attemptId: 'retry' }),
    ).resolves.toMatchObject({
      applied: false,
      funding: { status: 'submitted', txId },
    });

    const recent = createFundingEntity().entity;
    await recent.setRawData({ [scope]: failedSwap(Date.now()) });
    await expect(
      recent.changeFunding(scope, { type: 'claim', attemptId: 'retry' }),
    ).resolves.toMatchObject({ applied: false });
    await recent.changeFunding(scope, {
      type: 'clear',
      status: 'submitted',
      txId,
    });
    await expect(
      recent.changeFunding(scope, { type: 'claim', attemptId: 'retry' }),
    ).resolves.toMatchObject({ applied: true });
  });
});

it('blocks claims against an unreadable submitted row without losing its hash or blocking other scopes', async () => {
  const { entity, store, storage } = createFundingEntity();
  const recordJson = JSON.stringify({
    attemptId: 'first',
    group: 'g',
    state: {
      status: 'submitted',
      txId: 'original',
      replacements: [{ txId: '' }],
    },
  });
  await store.upsertMany([
    {
      scope,
      groupId: 'g',
      status: 'submitted',
      updatedAt: 5,
      byteLength: recordJson.length,
      recordJson,
    },
  ]);
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'second' }),
  ).resolves.toMatchObject({ applied: false, funding: { status: 'unknown' } });
  await expect(entity.getFunding(scope)).resolves.toEqual({
    status: 'unknown',
  });
  await expect(entity.getGroupFunding('g')).resolves.toEqual([
    { scope, funding: { status: 'unknown' } },
  ]);
  await expect(
    entity.changeFunding('conflicting', {
      type: 'claim',
      attemptId: 'other-window',
      conflictScopes: [scope],
    }),
  ).resolves.toMatchObject({ applied: false });
  await expect(
    entity.changeFunding('same-group', {
      type: 'claim',
      attemptId: 'third',
      group: 'g',
      startsGroup: true,
    }),
  ).resolves.toMatchObject({ applied: false });
  await expect(
    entity.changeFunding('other', { type: 'claim', attemptId: 'other' }),
  ).resolves.toMatchObject({ applied: true });
  await expect(store.getById(scope)).resolves.toMatchObject({ recordJson });
  await expect(
    createFundingEntity(storage).entity.getFunding(scope),
  ).resolves.toEqual({ status: 'unknown' });
});

it('keeps a receipt held when its legacy claimant has an unreadable transaction id', async () => {
  const source = { scope: 'swap', txId: 'swap-tx' };
  const { entity } = createFundingEntity(
    createMemoryStorage({
      data: {
        swap: {
          attemptId: 'first',
          state: { status: 'funded', txId: source.txId, receivedAmount: '2' },
        },
        deposit: {
          attemptId: 'sent',
          source: { scope: source.scope, txId: '' },
          state: { status: 'submitted', txId: 'deposit-tx' },
        },
      },
      updatedAt: 1,
    }),
  );
  await expect(
    entity.changeFunding('retry', {
      type: 'claim',
      attemptId: 'retry',
      source,
    }),
  ).resolves.toMatchObject({ applied: false });
  await expect(
    entity.changeFunding(source.scope, {
      type: 'clear',
      status: 'funded',
      txId: source.txId,
    }),
  ).resolves.toMatchObject({ applied: false });
});

it.each([
  { swapTxUuid: 'duplicate' },
  { destinationRecovery: { uuid: 'duplicate' } },
])(
  'keeps a recovery UUID ambiguous when an unreadable record also references it (%j)',
  async (state) => {
    const destinationRecovery = {
      uuid: 'duplicate',
      accountId: 'wallet',
      networkId: 'evm--1',
      accountAddress: '0xowner',
    };
    const { entity } = createFundingEntity(
      createMemoryStorage({
        data: {
          other: {
            attemptId: 'original',
            state: {
              status: 'submitted',
              txId: 'original-hash',
              replacements: [{ txId: '' }],
              ...state,
            },
          },
          target: {
            attemptId: 'target',
            state: { status: 'unknown', destinationRecovery },
          },
        },
        updatedAt: 1,
      }),
    );
    await expect(entity.getFunding('target')).resolves.toMatchObject({
      destinationRecovery,
    });
    await expect(
      entity.getDestinationRecoveryCandidate('target'),
    ).resolves.toBeUndefined();
  },
);
