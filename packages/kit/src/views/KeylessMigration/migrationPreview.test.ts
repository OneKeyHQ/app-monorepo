import { migrationFeeRisk } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { getMigrationFeeOrder } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  filterMigrationRows,
  migrationSummary,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  buildPreviewRows,
  filterPreviewItems,
  formatPreviewValue,
  getDisplayFeeQuote,
  sumPreviewValue,
} from './migrationPreview';

function asset(
  id: string,
  overrides: Partial<IKeylessMigrationAssetItem> = {},
): IKeylessMigrationAssetItem {
  return {
    id,
    networkId: 'evm--1',
    networkName: 'Ethereum',
    sourceWalletId: 'demo',
    sourceAccountId: 'source',
    sourceAccountName: 'Savings',
    sourceAddress: '0xabc',
    tokenAddress: id,
    symbol: id,
    name: id,
    decimals: 18,
    balance: '1',
    balanceParsed: '1',
    fiatValue: '1',
    isNative: false,
    isNativeMaxSweep: false,
    status: EKeylessMigrationItemStatus.Ready,
    payer: 'user',
    ...overrides,
  };
}

describe('Migration preview', () => {
  const usdt = asset('USDT', { balanceParsed: '100', fiatValue: '100' });
  const eth = asset('ETH', { balanceParsed: '0.5', fiatValue: '1500' });
  const other = asset('USDC', {
    sourceAccountId: 'other',
    sourceAddress: '0xdef',
    fiatValue: '200',
  });
  const btc = asset('BTC', {
    networkName: 'Bitcoin',
    networkId: 'btc--0',
    isNative: true,
    isNativeMaxSweep: true,
    sourceDeriveLabel: 'Taproot',
    fiatValue: '300',
  });
  const items = [btc, usdt, eth, other];
  const grouped = {
    items,
    collapsed: new Set<string>(),
    flat: false,
    sort: { field: 'fiatValue', descending: true },
  } as const;
  it.each([true, false])(
    'sorts network fees by actual fiat cost and leaves unknowns at the end (descending=%s)',
    (descending) => {
      const rows = [
        asset('missing', { estimatedFeeNative: '2' }),
        asset('costly', { estimatedFeeNative: '0.001', estimatedFeeFiat: '2' }),
        asset('sponsored', {
          payer: 'gasAccount',
          sponsoredFee: { native: '1', fiat: '3000' },
        }),
        asset('cheaper', { estimatedFeeNative: '1', estimatedFeeFiat: '0.50' }),
        asset('free', { estimatedFeeNative: '0' }),
        asset('failed', {
          status: EKeylessMigrationItemStatus.FeeEstimateFailed,
        }),
      ];
      const queue = getMigrationFeeOrder(rows);
      const expected = descending
        ? ['costly', 'cheaper', 'sponsored', 'free']
        : ['sponsored', 'free', 'cheaper', 'costly'];
      for (const flat of [true, false]) {
        const visible = buildPreviewRows({
          ...grouped,
          items: rows,
          flat,
          sort: { field: 'fee', descending },
        });
        expect(
          visible.filter((row) => row.type === 'token').map((row) => row.id),
        ).toEqual([...expected, 'missing', 'failed']);
      }
      expect(getMigrationFeeOrder(rows)).toEqual(queue);
    },
  );

  it('orders grouped networks and accounts by their fee totals without changing the displayed asset value', () => {
    const rows = [
      asset('a', {
        estimatedFeeNative: '1',
        estimatedFeeFiat: '1',
        fiatValue: '100',
      }),
      asset('b', {
        sourceAccountId: 'other',
        estimatedFeeNative: '1',
        estimatedFeeFiat: '4',
      }),
      asset('c', {
        networkId: 'evm--56',
        estimatedFeeNative: '1',
        estimatedFeeFiat: '2',
      }),
      asset('d', { networkId: 'evm--10', usesTronEnergySubsidy: true }),
    ];
    for (const descending of [true, false]) {
      const visible = buildPreviewRows({
        ...grouped,
        items: rows,
        sort: { field: 'fee', descending },
      });
      expect(
        visible.filter((row) => row.type === 'token').map((row) => row.id),
      ).toEqual(descending ? ['b', 'a', 'c', 'd'] : ['d', 'c', 'a', 'b']);
      expect(visible.find((row) => row.id === 'network-evm--1')).toMatchObject({
        value: sumPreviewValue(rows.slice(0, 2)),
      });
    }
  });

  it('queues every native coin last across networks while leaving the user-facing order untouched', () => {
    const makeItem = (
      id: string,
      account: string,
      address: string,
      fiatValue: string,
    ) =>
      asset(id, {
        sourceIndexedAccountId: account,
        sourceAccountId: address,
        fiatValue,
      });
    const selected = [
      btc,
      makeItem('unpriced', 'a', 'a1', '0'),
      makeItem('USDT', 'a', 'a1', '120'),
      makeItem('B', 'b', 'b1', '400'),
      {
        ...makeItem('ETH', 'a', 'a1', '200'),
        isNative: true,
        isNativeMaxSweep: true,
      },
      makeItem('A', 'a', 'a2', '80'),
    ];
    const displayed = buildPreviewRows({ ...grouped, items: selected })
      .filter((row) => row.type === 'token')
      .map((row) => row.asset);
    expect(displayed.map((item) => item.id)).toEqual([
      'ETH',
      'USDT',
      'unpriced',
      'A',
      'B',
      'BTC',
    ]);
    expect(getMigrationFeeOrder(selected).map((item) => item.id)).toEqual([
      'USDT',
      'unpriced',
      'A',
      'B',
      'ETH',
      'BTC',
    ]);
    expect(displayed[0].id).toBe('ETH');
    expect(selected[0]).toBe(btc);
  });
  it('keeps addresses together, totals each network and does not reorder execution input', () => {
    const rows = buildPreviewRows(grouped);
    expect(rows.map((row) => row.type)).toEqual([
      'network',
      'address',
      'token',
      'token',
      'address',
      'token',
      'network',
      'address',
      'token',
    ]);
    expect(rows[0]).toMatchObject({ asset: { networkName: 'Ethereum' } });
    expect(rows[0].type === 'network' && rows[0].value.toFixed()).toBe('1800');
    expect(
      rows.filter((r) => r.type === 'token').map((r) => r.asset.id),
    ).toEqual(['ETH', 'USDT', 'USDC', 'BTC']);
    expect(items.map((item) => item.id)).toEqual([
      'BTC',
      'USDT',
      'ETH',
      'USDC',
    ]);
    const collapsed = buildPreviewRows({
      ...grouped,
      collapsed: new Set(['evm--1']),
    });
    expect(collapsed.map((r) => r.type)).toEqual([
      'network',
      'network',
      'address',
      'token',
    ]);
  });
  it('keeps fee rows in place and only totals assets that will transfer', () => {
    const feeItems = [
      { ...eth, isNative: true, isNativeMaxSweep: true },
      usdt,
      { ...other, status: EKeylessMigrationItemStatus.InsufficientGas },
      { ...btc, status: EKeylessMigrationItemStatus.FeeEstimateFailed },
    ];
    const before = buildPreviewRows({ ...grouped, items: feeItems });
    const ready = feeItems.filter(
      (item) => item.status === EKeylessMigrationItemStatus.Ready,
    );
    for (const itemsToSend of [ready.filter((item) => !item.isNative), ready]) {
      const totals = migrationSummary(itemsToSend);
      expect(totals.amount.toFixed()).toBe(
        itemsToSend.length === 1 ? '100' : '1600',
      );
      const after = buildPreviewRows({ ...grouped, items: feeItems });
      expect(after.map((row) => row.id)).toEqual(before.map((row) => row.id));
    }
  });

  it('collapses only the chosen address and keeps its assets in network totals and All assets', () => {
    const rows = buildPreviewRows(grouped);
    const address = rows[1];
    expect(address).toMatchObject({ type: 'address', asset: { id: 'USDT' } });
    const folded = { ...grouped, collapsed: new Set([address.id]) };
    const result = buildPreviewRows(folded);
    expect(result[0].type === 'network' && result[0].value.toFixed()).toBe(
      '1800',
    );
    expect(result.filter((row) => row.type === 'address')).toHaveLength(3);
    expect(
      result.filter((row) => row.type === 'token').map((row) => row.id),
    ).toEqual(['USDC', 'BTC']);
    expect(buildPreviewRows({ ...folded, flat: true })).toHaveLength(
      items.length,
    );
  });
  it('keeps other derivations of the same account visible', () => {
    const derived = [
      btc,
      { ...btc, id: 'legacy', sourceAccountId: 'legacy' },
    ].map((item) => ({ ...item, sourceIndexedAccountId: 'one-account' }));
    const list = buildPreviewRows({ ...grouped, items: derived });
    const result = buildPreviewRows({
      ...grouped,
      items: derived,
      collapsed: new Set([list[1].id]),
    });
    expect(result.map(({ type }) => type)).toEqual([
      'network',
      'address',
      'address',
      'token',
    ]);
    expect(result.at(-1)?.id).toBe('legacy');
  });
  it('ends the indentation guide at the last sorted token of each address, only in grouped mode', () => {
    const ends = (flat: boolean) =>
      buildPreviewRows({ ...grouped, flat })
        .filter((row) => row.type === 'token' && row.lastInAddress)
        .map((row) => row.id);
    expect(ends(false)).toEqual(['USDT', 'USDC', 'BTC']);
    expect(ends(true)).toEqual([]);
  });
  it('compares unrounded values globally in either direction, with missing prices last', () => {
    const tiny = asset('DUST', {
      fiatValue: '0.0091',
      balanceParsed: '100.000000000000000001',
    });
    const unknown = asset('UNPRICED', { fiatValue: '0' });
    const data = { ...grouped, flat: true, items: [unknown, ...items, tiny] };
    expect(
      buildPreviewRows({
        ...data,
        sort: { field: 'fiatValue', descending: false },
      }).map((r) => r.id),
    ).toEqual(['DUST', 'USDT', 'USDC', 'BTC', 'ETH', 'UNPRICED']);
    expect(
      buildPreviewRows({
        ...data,
        sort: { field: 'balanceParsed', descending: true },
      })[0].id,
    ).toBe('DUST');
    expect(formatPreviewValue(tiny.fiatValue)).toBe('<$0.01');
    expect(formatPreviewValue(unknown.fiatValue)).toBe('--');
    expect(sumPreviewValue(data.items).toFixed()).toBe('2100.0091');
  });
  it('uses a strict threshold, never drops unpriced assets automatically and searches by source', () => {
    const small = (rows: IKeylessMigrationAssetItem[], limit: string) =>
      filterMigrationRows(rows, new Set(), 'small', limit);
    expect(small(filterPreviewItems(items, 'sAvinGs'), '200')).toEqual([usdt]);
    expect(filterPreviewItems(items, '0xDef')).toEqual([other]);
    expect(filterPreviewItems(items, 'taproot')).toEqual([btc]);
    expect(small([usdt], '100')).toEqual([]);
    for (const value of ['0', '', 'NaN', '-1', 'Infinity']) {
      expect(small([asset('X', { fiatValue: value })], '1')).toEqual([]);
    }
    expect(buildPreviewRows({ ...grouped, items: [] })).toEqual([]);
  });
  it('groups break-even and losing transfers together, separate from unavailable balances and unpriced rows', () => {
    const costly = {
      ...usdt,
      estimatedFeeNative: '0.001',
      estimatedFeeFiat: '100.01',
    };
    const even = { ...costly, estimatedFeeFiat: '100' };
    const unavailable = {
      ...costly,
      status: EKeylessMigrationItemStatus.UnsupportedTarget,
    };
    const unpriced = { ...costly, fiatValue: '0' };
    const rows = [
      costly,
      even,
      unavailable,
      unpriced,
      { ...costly, payer: 'gasAccount' as const },
      { ...costly, usesTronEnergySubsidy: true },
    ];
    expect(filterMigrationRows(rows, new Set(), 'uneconomic')).toEqual([
      costly,
      even,
    ]);
    expect(filterMigrationRows(rows, new Set(), 'unpriced')).toEqual([
      unpriced,
    ]);
    expect(filterMigrationRows(rows, new Set(), 'blocked')).toEqual([
      unavailable,
    ]);
  });
  it('compares exact fees but lists low-balance transfers only once under unavailable', () => {
    const lowGas = {
      ...usdt,
      fiatValue: '0.00000011',
      estimatedFeeNative: '0.00001',
      estimatedFeeFiat: '0.00000012',
      status: EKeylessMigrationItemStatus.InsufficientGas,
    };
    expect(migrationFeeRisk(lowGas)).toBe('uneconomic');
    expect(
      migrationFeeRisk({ ...lowGas, estimatedFeeFiat: lowGas.fiatValue }),
    ).toBe('uneconomic');
    expect(filterMigrationRows([lowGas], new Set(), 'uneconomic')).toEqual([
      lowGas,
    ]);
    expect(
      filterMigrationRows(
        [{ ...lowGas, status: EKeylessMigrationItemStatus.FeeEstimateFailed }],
        new Set(),
        'uneconomic',
      ),
    ).toEqual([]);
    expect(filterMigrationRows([lowGas], new Set(), 'insufficient')).toEqual([
      lowGas,
    ]);
    for (const overrides of [
      { estimatedFeeFiat: '0.00000010' },
      { payer: 'gasAccount' as const },
      { usesTronEnergySubsidy: true },
    ])
      expect(migrationFeeRisk({ ...lowGas, ...overrides })).toBeUndefined();
    for (const estimatedFeeFiat of [undefined, 'Infinity'])
      expect(migrationFeeRisk({ ...lowGas, estimatedFeeFiat })).toBe(
        'feeUnpriced',
      );
    for (const fiatValue of ['0', 'NaN'])
      expect(migrationFeeRisk({ ...lowGas, fiatValue })).toBe('assetUnpriced');
  });

  it('distinguishes unpriced quotes from zero, absent and sponsored fees', () => {
    const fee = { ...usdt, estimatedFeeNative: '0.0001' };
    expect(getDisplayFeeQuote(fee).unpriced).toBe(true);
    expect(getDisplayFeeQuote({ ...fee, estimatedFeeFiat: '0' }).unpriced).toBe(
      true,
    );
    expect(
      getDisplayFeeQuote({ ...fee, estimatedFeeNative: '0.00' }).unpriced,
    ).toBe(false);
    expect(getDisplayFeeQuote(usdt).unpriced).toBe(false);
    expect(
      getDisplayFeeQuote({
        ...fee,
        usesTronEnergySubsidy: true,
        sponsoredFee: { native: '13', fiat: '2.6' },
      }).unpriced,
    ).toBe(false);
  });
});
