import 'fake-indexeddb/auto';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import type { IEarnFinalizedTxRead } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import ServiceStaking from '../../../services/ServiceStaking';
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

it('rejects new claims at capacity without dropping protected recovery records', async () => {
  const { entity } = createFundingEntity();
  await entity.setRawData(
    Object.fromEntries(
      Array.from({ length: 256 }, (_, index) => [
        `active-${index}`,
        {
          attemptId: `attempt-${index}`,
          updatedAt: 1,
          state: { status: 'unknown' as const },
        },
      ]),
    ),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).rejects.toThrow('Earn funding recovery storage is full');
  await expect(entity.getFunding('active-0')).resolves.toEqual({
    status: 'unknown',
  });
  await entity.changeFunding('active-0', {
    type: 'cancelled',
    attemptId: 'attempt-0',
  });
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'new-attempt' }),
  ).resolves.toMatchObject({ applied: true });
});

it('prunes aged failed source records while preserving submitted and funded records', async () => {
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
  await expect(entity.getFunding('failed')).resolves.toBeNull();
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

it('retains an external swap acceptance for its unique account and attempt across restart', async () => {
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
  ).toMatchObject({ recorded: true });
  expect(
    await createFundingEntity(storage).entity.getExternalSwapAcceptance(
      identity,
    ),
  ).toEqual(
    expect.objectContaining({ txid: '0xABC', scope, attemptId: 'owner' }),
  );
  expect(
    await entity.recordExternalSwapAcceptance({ ...identity, txid: '0xabc' }),
  ).toMatchObject({ recorded: true });
  expect(await entity.getExternalSwapAcceptance(identity)).toMatchObject({
    txid: '0xABC',
  });
  expect(
    await entity.getExternalSwapAcceptance({
      ...identity,
      senderAddress: '0xother',
    }),
  ).toBeUndefined();
  await entity.changeFunding(scope, { type: 'cancelled', attemptId: 'owner' });
  expect((await entity.getFunding(scope))?.status).toBe('unknown');
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'stale-owner',
    txId: '0xother',
  });
  await entity.recoverSwapFunding(scope, 'old-uuid', '0xother');
  expect(await entity.getExternalSwapAcceptance(identity)).toBeDefined();
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'owner',
    txId: '0xabc',
  });
  expect((await entity.getFunding(scope))?.status).toBe('submitted');
  expect(
    await entity.recordExternalSwapAcceptance({ ...identity, txid: '0xdef' }),
  ).toMatchObject({ recorded: false, changedScope: scope });
  expect(await entity.getFunding(scope)).toMatchObject({
    status: 'unknown',
    txIdConflict: true,
  });
  expect(await entity.getExternalSwapAcceptance(identity)).toBeUndefined();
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

it('recovers only the persisted swap UUID after a restart and rejects conflicts', async () => {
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
    expect.objectContaining({ status: 'unknown', txIdConflict: true }),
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

it('keeps conflicting broadcasts blocked with their original recovery context', async () => {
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
      status: 'unknown',
      txIdConflict: true,
      swapRecovery,
    }),
  );
});

it('serializes distinct loan steps in one market while allowing unrelated markets', async () => {
  const { entity } = createFundingEntity();
  const group = 'lending-market-a';
  const [supply, borrow, otherMarket] = await Promise.all([
    entity.changeFunding('supply', {
      type: 'claim',
      attemptId: 'supply-action',
      group,
    }),
    entity.changeFunding('borrow', {
      type: 'claim',
      attemptId: 'direct-borrow-action',
      group,
    }),
    entity.changeFunding('other-supply', {
      type: 'claim',
      attemptId: 'other-action',
      group: 'lending-market-b',
    }),
  ]);
  expect(supply.applied).toBe(true);
  expect(borrow.applied).toBe(false);
  expect(otherMarket.applied).toBe(true);
  await entity.changeFunding('supply', {
    type: 'submitted',
    attemptId: 'supply-action',
    txId: 'supply-tx',
  });
  expect(
    (
      await entity.changeFunding('borrow', {
        type: 'claim',
        attemptId: 'early-borrow-action',
        group,
      })
    ).applied,
  ).toBe(false);
  await entity.changeFunding('supply', {
    type: 'settled',
    txId: 'supply-tx',
    receivedAmount: '1',
  });
  expect(
    (
      await entity.changeFunding('bridge', {
        type: 'claim',
        attemptId: 'late-window',
        group,
        startsGroup: true,
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await entity.changeFunding('borrow', {
        type: 'claim',
        attemptId: 'confirmed-borrow-action',
        group,
      })
    ).applied,
  ).toBe(true);
});

it('lists what holds a market group without changing it (LOANS-33)', async () => {
  const { entity } = createFundingEntity();
  const group = 'lending-market-a';
  await entity.changeFunding('supply', {
    type: 'claim',
    attemptId: 'supply-action',
    group,
  });
  await entity.changeFunding('supply', {
    type: 'submitted',
    attemptId: 'supply-action',
    txId: 'supply-tx',
  });
  await entity.changeFunding('other-supply', {
    type: 'claim',
    attemptId: 'other-action',
    group: 'lending-market-b',
  });
  await entity.changeFunding('plain', {
    type: 'claim',
    attemptId: 'plain-action',
  });
  const stored = await entity.getRawData();

  expect(await entity.getGroupFunding(group)).toEqual([
    { scope: 'supply', funding: await entity.getFunding('supply') },
  ]);
  expect(await entity.getGroupFunding('lending-market-c')).toEqual([]);
  expect(await entity.getGroupFunding('')).toEqual([]);
  // A read only
  expect(await entity.getRawData()).toEqual(stored);
  // What it lists is what turns a new window's claim on the group down
  expect(
    (
      await entity.changeFunding('bridge', {
        type: 'claim',
        attemptId: 'late-window',
        group,
        startsGroup: true,
      })
    ).applied,
  ).toBe(false);
});

it('consumes a bridge receipt once the supply settles and keeps the evidence needed to borrow', async () => {
  const { entity } = createFundingEntity();
  const group = 'lending-market';
  const source = { scope: 'bridge', txId: 'bridge-tx' };
  await entity.changeFunding(source.scope, {
    type: 'claim',
    attemptId: 'bridge-window',
    group,
    startsGroup: true,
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
      await entity.changeFunding('foreign-supply', {
        type: 'claim',
        attemptId: 'other-market',
        source,
        group: 'other-market',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await entity.changeFunding('supply', {
        type: 'claim',
        attemptId: 'supply-window',
        source,
        group,
      })
    ).applied,
  ).toBe(true);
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
    group,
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

it('admits just one concurrent claim and recovers the immutable amount after restart', async () => {
  const { entity, storage } = createFundingEntity();
  const [first, second] = await Promise.all([
    entity.changeFunding(scope, {
      type: 'claim',
      attemptId: 'window-a',
      intentAmount: '12.25',
      positionBefore: '0',
    }),
    entity.changeFunding(scope, {
      type: 'claim',
      attemptId: 'window-b',
      intentAmount: '50',
    }),
  ]);
  expect(first.applied).toBe(true);
  expect(second.applied).toBe(false);
  await entity.changeFunding(scope, {
    type: 'cancelled',
    attemptId: 'window-b',
  });
  await entity.changeFunding(scope, {
    type: 'submitted',
    attemptId: 'window-a',
    txId: 'tx-a',
  });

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
        attemptId: 'window-a',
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

it('keeps an ambiguous receipt blocked even if the first transaction later settles', async () => {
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
  await entity.changeFunding(scope, {
    type: 'settled',
    txId: 'tx-a',
    receivedAmount: '12.25',
  });
  expect(await entity.getFunding(scope)).toEqual({
    status: 'unknown',
    txIdConflict: true,
  });
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'cancelled',
        attemptId: 'owner',
      })
    ).applied,
  ).toBe(false);
  expect(
    (
      await entity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'new-owner',
      })
    ).applied,
  ).toBe(false);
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

it('keeps unreadable data intact and refuses to send when existing state cannot be read', async () => {
  const { entity, storage } = createFundingEntity(
    createMemoryStorage('{broken state'),
  );
  await expect(
    entity.changeFunding(scope, { type: 'claim', attemptId: 'owner' }),
  ).rejects.toThrow('invalid persisted data');
  expect(storage.value).toBe('{broken state');
});

it('keeps a claim for an unresolved send when the client discards its view', async () => {
  const { entity, storage } = createFundingEntity();
  const group = 'lending-market-a';
  await entity.changeFunding(scope, {
    type: 'claim',
    attemptId: 'lost',
    group,
    startsGroup: true,
  });

  const reopened = createFundingEntity(storage).entity;
  await expect(reopened.getFunding(scope)).resolves.toMatchObject({
    status: 'unknown',
  });
  await expect(
    reopened.changeFunding(scope, { type: 'claim', attemptId: 'retry' }),
  ).resolves.toMatchObject({ applied: false });
  await expect(
    reopened.changeFunding('borrow', {
      type: 'claim',
      attemptId: 'next',
      group,
      startsGroup: true,
    }),
  ).resolves.toMatchObject({ applied: false });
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

  it('reads old records and refuses a malformed replacement list', async () => {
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
    const malformed = createFundingEntity(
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
        },
        updatedAt: 1,
      }),
    ).entity;
    await expect(malformed.getFunding('bad')).rejects.toThrow();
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

  it('requires finalized revert evidence for the saved network, sender, and hash before pruning an aged EVM swap reservation', async () => {
    const senderAddress = '0x1111111111111111111111111111111111111111';
    const txId = `0x${'a'.repeat(64)}`;
    const evmSwapRecovery = {
      ...swapRecovery,
      sender: {
        ...swapRecovery.sender,
        networkId: 'evm--1',
        address: senderAddress,
      },
    };
    const agedFailedRecord = {
      attemptId: 'aged-evm-swap',
      updatedAt: 1,
      state: {
        status: 'submitted' as const,
        txId,
        sourceTxFailed: true as const,
        swapTxUuid: 'aged-uuid',
        swapRecovery: evmSwapRecovery,
      },
    };

    // 1. Without a finalized reader, fail-closed: keep the EVM swap reservation
    const { entity: withoutReader, store } = createFundingEntity();
    await withoutReader.setRawData({ [scope]: agedFailedRecord });
    await expect(
      withoutReader.changeFunding(scope, {
        type: 'claim',
        attemptId: 'retry-without-reader',
      }),
    ).resolves.toMatchObject({ applied: false });

    // 2. Non-reverted outcomes (executed / pending / unreadable) keep the reservation
    for (const outcome of [
      'executed',
      'pending',
      'unreadable',
    ] as IEarnFinalizedTxRead[]) {
      const readFinalizedEvmTx = jest.fn(async () => outcome);
      const entity = new SimpleDbEntityEarnFunding({
        store,
        legacyStorage: createMemoryStorage(null),
        readFinalizedEvmTx,
      });
      await expect(
        entity.changeFunding(scope, {
          type: 'claim',
          attemptId: `retry-${outcome}`,
        }),
      ).resolves.toMatchObject({ applied: false });
      expect(readFinalizedEvmTx).toHaveBeenCalledWith({
        networkId: 'evm--1',
        address: senderAddress,
        txId,
      });
    }

    // 3. Replaced EVM swap chains are never background-pruned even if original hash reverted
    const replacedStore = createFundingEntity().store;
    const replacedReader = jest.fn(
      async (): Promise<IEarnFinalizedTxRead> => 'reverted',
    );
    const replacedEntity = new SimpleDbEntityEarnFunding({
      store: replacedStore,
      legacyStorage: createMemoryStorage(null),
      readFinalizedEvmTx: replacedReader,
    });
    await replacedEntity.setRawData({
      [scope]: {
        ...agedFailedRecord,
        state: {
          ...agedFailedRecord.state,
          replacements: [{ txId: `0x${'b'.repeat(64)}` }],
        },
      },
    });
    await expect(
      replacedEntity.changeFunding(scope, {
        type: 'claim',
        attemptId: 'retry-replaced',
      }),
    ).resolves.toMatchObject({ applied: false });
    expect(replacedReader).not.toHaveBeenCalled();

    // 4. End-to-end through ServiceStaking + proxyRPCCall: non-finalized or executed keeps claim; finalized 0x0 revert prunes it
    const finalizedBlockHash = `0x${'f'.repeat(64)}`;
    const receiptBlockHash = `0x${'c'.repeat(64)}`;
    let rpcReceiptStatus: '0x0' | '0x1' = '0x1';
    let rpcReceiptBlockNumber = '0x64';
    const proxyRPCCall = jest.fn(
      async ({
        request,
      }: {
        request: { method: string; params: unknown[] };
      }) => {
        if (request.method === 'eth_chainId') return ['0x1'];
        if (request.method === 'eth_getTransactionReceipt') {
          return [
            {
              status: rpcReceiptStatus,
              transactionHash: txId,
              from: senderAddress,
              blockHash: receiptBlockHash,
              blockNumber: rpcReceiptBlockNumber,
              logs: [],
            },
          ];
        }
        if (request.method === 'eth_getBlockByNumber') {
          const [tag] = request.params;
          if (tag === 'finalized') {
            return [{ number: '0x64', hash: finalizedBlockHash }];
          }
          return [
            {
              number: rpcReceiptBlockNumber,
              hash:
                rpcReceiptBlockNumber === '0x64'
                  ? finalizedBlockHash
                  : receiptBlockHash,
            },
          ];
        }
        return [null];
      },
    );

    const prevBg = globalThis.$onekeyIsInBackground;
    globalThis.$onekeyIsInBackground = true;
    try {
      const service = new ServiceStaking({
        backgroundApi: { serviceDApp: { proxyRPCCall } },
      });
      const serviceEntity = new SimpleDbEntityEarnFunding({
        store,
        legacyStorage: createMemoryStorage(null),
        readFinalizedEvmTx: (params) =>
          (
            service as unknown as {
              readFinalizedEarnFundingEvmTx: (
                p: typeof params,
              ) => Promise<IEarnFinalizedTxRead>;
            }
          ).readFinalizedEarnFundingEvmTx(params),
      });
      Reflect.set(service, 'earnFunding', serviceEntity);

      // Executed (0x1) on chain despite earlier History Failed -> must NOT prune
      await expect(
        service.changeEarnFunding(scope, {
          type: 'claim',
          attemptId: 'retry-after-executed',
        }),
      ).resolves.toMatchObject({ applied: false });

      // Reverted (0x0) but blockNumber (0x65) > finalized (0x64) -> must NOT prune
      rpcReceiptStatus = '0x0';
      rpcReceiptBlockNumber = '0x65';
      await expect(
        service.changeEarnFunding(scope, {
          type: 'claim',
          attemptId: 'retry-before-finality',
        }),
      ).resolves.toMatchObject({ applied: false });

      // Reverted (0x0) in canonical block (0x60) <= finalized (0x64) -> prunes and accepts claim
      rpcReceiptBlockNumber = '0x60';
      await expect(
        service.changeEarnFunding(scope, {
          type: 'claim',
          attemptId: 'retry-after-finalized-revert',
        }),
      ).resolves.toMatchObject({
        applied: true,
        funding: { status: 'unknown' },
      });
    } finally {
      globalThis.$onekeyIsInBackground = prevBg;
    }
  });
});
