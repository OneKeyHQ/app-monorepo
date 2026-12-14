import {
  loadPerpSplitData,
  partitionPerpData,
  persistPerpSplitDiff,
} from './perpSplitStorage';
import { createFakePerpSplitStores } from './perpSplitStorage.testUtils';

describe('perpSplitStorage', () => {
  it('keeps settings in the core half and moves data the server can resend out', () => {
    const { core, split } = partitionPerpData({
      hyperliquidTermsAccepted: true,
      tradingUniverses: [[{ name: 'BTC' }]],
      l2BookSnapshotCache: { 'BTC::': { updatedAt: 1 } },
      spotTokens: undefined,
    });

    expect(core).toEqual({ hyperliquidTermsAccepted: true });
    expect(split).toEqual({
      tradingUniverses: [[{ name: 'BTC' }]],
      l2BookSnapshotCache: { 'BTC::': { updatedAt: 1 } },
    });
  });

  it('writes only the map entries whose reference changed', () => {
    const { stores, records } = createFakePerpSplitStores();
    const btc = { data: { coin: 'BTC' }, updatedAt: 1 };
    const spot = { data: { coin: '@107' }, updatedAt: 1 };
    const prev = { activeAssetCtxSnapshotCache: { BTC: btc } };
    const next = { activeAssetCtxSnapshotCache: { BTC: btc, '@107': spot } };

    const { writes } = persistPerpSplitDiff(stores, prev, next);

    expect(writes.map(({ key }) => key)).toEqual(['ctx/_40_107']);
    expect(records.meta.size).toBe(0);
    expect(records.account.size).toBe(0);
  });

  it('round-trips every kind of split field through the stores', () => {
    const { stores } = createFakePerpSplitStores();
    const next = {
      tradingUniverses: [[{ name: 'BTC' }]],
      tradingUniversesUpdatedAt: 10,
      spotTokens: [{ name: 'USDC' }],
      tokenSearchAliases: { BTC: { aliases: ['bitcoin'] } },
      l2BookSnapshotCache: { 'xyz:NVDA:5:': { updatedAt: 2 } },
      perpsAccountDisplayCacheByAddress: {
        '0xabc': { accountAddress: '0xabc' },
      },
      allDexsAssetCtxsSnapshotCache: { data: { ctxs: [] }, updatedAt: 3 },
    };

    persistPerpSplitDiff(stores, {}, next);

    expect(loadPerpSplitData(stores)).toEqual(next);
  });

  it('removes entries a builder trimmed away', () => {
    const { stores } = createFakePerpSplitStores();
    const a = { updatedAt: 1 };
    const b = { updatedAt: 2 };
    persistPerpSplitDiff(stores, {}, { l2BookSnapshotCache: { a, b } });

    persistPerpSplitDiff(
      stores,
      { l2BookSnapshotCache: { a, b } },
      { l2BookSnapshotCache: { b } },
    );

    expect(loadPerpSplitData(stores)).toEqual({ l2BookSnapshotCache: { b } });
  });

  it('does not require deleting a legacy key the snapshot store could never accept', () => {
    const { stores } = createFakePerpSplitStores();
    const coin = 'x'.repeat(481);
    const split = { l2BookSnapshotCache: { [coin]: { updatedAt: 1 } } };
    expect(
      persistPerpSplitDiff(stores, {}, split, { requireConfirmation: true })
        .accepted,
    ).toBe(false);
    const result = persistPerpSplitDiff(
      stores,
      {},
      {},
      {
        requireConfirmation: true,
        previousDesired: split,
      },
    );
    expect(result.accepted).toBe(true);
    expect(result.removals).toEqual([]);
  });

  it('rewrites a metadata group only when one of its fields changed', () => {
    const { stores, commits } = createFakePerpSplitStores();
    const universes = [[{ name: 'BTC' }]];
    persistPerpSplitDiff(stores, {}, { tradingUniverses: universes });
    const metaCommits = commits.meta;

    persistPerpSplitDiff(
      stores,
      { tradingUniverses: universes },
      { tradingUniverses: universes, spotTokens: [] },
    );

    // Only the spot group was written; the universe group kept its record.
    expect(commits.meta).toBe(metaCommits + 1);
    expect(loadPerpSplitData(stores)).toEqual({
      tradingUniverses: universes,
      spotTokens: [],
    });
  });
});
