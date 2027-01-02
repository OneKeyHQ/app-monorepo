import {
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '../../types/keylessMigration';

import {
  buildApprovedFeeCaps,
  computeApprovedMaxFee,
  migrationFeeRisk,
  migrationFundingKey,
  migrationNetAsset,
  migrationQuoteChange,
} from './keylessMigrationFees';
import { getMigrationFeeOrder } from './keylessMigrationOrder';
import {
  evaluateMigrationSelection,
  filterMigrationRows,
  migrationCanCheck,
  migrationFilterGroups,
  migrationNativeRisks,
  migrationRiskGroups,
  migrationSummary,
} from './keylessMigrationSelection';

function row(id: string, overrides: Partial<IAsset> = {}): IAsset {
  return {
    id,
    networkId: 'evm--1',
    networkName: 'Ethereum',
    sourceWalletId: 'wallet',
    sourceAccountId: 'account',
    sourceAccountName: 'account',
    sourceAddress: '0x1',
    targetAddress: '0x2',
    tokenAddress: id,
    symbol: id,
    name: id,
    decimals: 18,
    balance: '1000000000000000000',
    balanceParsed: '1',
    fiatValue: '12',
    isNative: false,
    isNativeMaxSweep: false,
    status: Status.Ready,
    payer: 'user',
    estimatedFeeNative: '0.001',
    estimatedFeeSymbol: 'ETH',
    estimatedFeeFiat: '3',
    ...overrides,
  };
}

describe('migration selection', () => {
  const native = row('ETH', {
    isNative: true,
    isNativeMaxSweep: true,
    fiatValue: '3000',
  });
  const rows = [
    row('safe'),
    row('loss', { fiatValue: '1' }),
    row('equal', { fiatValue: '3' }),
    row('noAssetPrice', { fiatValue: '0' }),
    row('noFeePrice', { estimatedFeeFiat: undefined }),
    row('zero', { estimatedFeeNative: '0', estimatedFeeFiat: undefined }),
    row('free', { payer: 'gasAccount', estimatedFeeFiat: undefined }),
    row('estimate', { status: Status.FeeEstimateFailed }),
    row('short', { status: Status.InsufficientGas }),
    row('low', { ...native, id: 'low', balanceParsed: '0.001' }),
    native,
  ];
  it('keeps the same filter sections and limits fee conditions to quoted rows', () => {
    const inventory = [
      { label: 'selection', keys: ['all', 'selected', 'unselected'] },
      { label: 'assets', keys: ['token', 'native'] },
      { label: 'valuation', keys: ['small', 'unpriced'] },
    ];
    expect(migrationFilterGroups('preview')).toEqual([
      ...inventory,
      { label: 'outcome', keys: ['blocked', 'failed'] },
    ]);
    expect(migrationFilterGroups('ready')).toEqual([
      ...inventory.slice(0, 2),
      { label: 'valuation', keys: ['small', 'unpriced', 'uneconomic'] },
      {
        label: 'fee',
        keys: ['sponsored', 'insufficient', 'estimateFailed', 'low'],
      },
    ]);
    expect(migrationFilterGroups('result')).toEqual([
      ...inventory,
      { label: 'outcome', keys: ['failed'] },
    ]);
  });
  it('does not count pending or stale fee quotes as missing asset prices in preview', () => {
    const inventory = [
      row('priced', {
        estimatedFeeNative: undefined,
        estimatedFeeFiat: undefined,
      }),
      row('missingFeeRate', { estimatedFeeFiat: undefined }),
      row('tiny', { fiatValue: '0.001' }),
      row('missing', { fiatValue: '0' }),
      row('invalid', { fiatValue: 'NaN' }),
      row('native', { isNative: true, fiatValue: '0' }),
      row('net', {
        isNative: true,
        fiatValue: '1',
        estimatedFeeNative: '0.10',
      }),
    ];
    const selected = new Set<string>();
    expect(
      filterMigrationRows(inventory, selected, 'unpriced', '1', 'preview').map(
        ({ id }) => id,
      ),
    ).toEqual(['missing', 'invalid', 'native']);
    expect(
      filterMigrationRows(inventory, selected, 'small', '1', 'preview').map(
        ({ id }) => id,
      ),
    ).toEqual(['tiny']);
    expect(
      filterMigrationRows(inventory, selected, 'small', '1', 'ready').map(
        ({ id }) => id,
      ),
    ).toEqual(['tiny', 'net']);
  });
  it('keeps price filters independent of the confirmation groups and ignores free fees', () => {
    const blocked = row('blocked', {
      status: Status.UnsupportedTarget,
      fiatValue: '0',
    });
    const coin = { ...native, fiatValue: '0' };
    const token = row('noFeePrice', { estimatedFeeFiat: undefined });
    const failed = row('noQuote', {
      status: Status.Failed,
      estimatedFeeNative: undefined,
      estimatedFeeFiat: undefined,
    });
    const free = row('free', {
      estimatedFeeNative: '0',
      estimatedFeeFiat: undefined,
    });
    const sponsored = row('sponsored', {
      payer: 'gasAccount',
      estimatedFeeFiat: undefined,
    });
    const items = [blocked, coin, token, free, sponsored];
    expect(
      filterMigrationRows(items, new Set(), 'unpriced', '1', 'ready'),
    ).toEqual([blocked, coin, token]);
    expect(
      filterMigrationRows(
        [failed, token],
        new Set(),
        'unpriced',
        '1',
        'result',
      ),
    ).toEqual([token]);
    const { send, skip } = migrationRiskGroups(
      items,
      new Set([coin.id, token.id]),
    );
    expect(send).toEqual([{ key: 'unpriced', items: [token] }]);
    expect(skip).toEqual([{ key: 'blocked', items: [blocked] }]);
  });
  it('defaults only to positive, priced transfers, plus spendable native coins', () => {
    const { selected } = evaluateMigrationSelection(rows);
    expect([...selected].toSorted()).toEqual([
      'ETH',
      'free',
      'safe',
      'short',
      'zero',
    ]);
    expect(migrationFeeRisk(rows[4])).toBe('feeUnpriced');
    expect(migrationFeeRisk(rows[5])).toBeUndefined();
    expect(migrationNetAsset(native)).toMatchObject({
      balanceParsed: '0.999',
      fiatValue: '2997',
    });
  });
  it('keeps every unselectable item in the unchecked result and separates the review into just two groups', () => {
    const { selected } = evaluateMigrationSelection(
      rows,
      new Map([
        ['noFeePrice', true],
        ['equal', true],
        ['safe', false],
      ]),
    );
    const filter = (key: Parameters<typeof filterMigrationRows>[2]) =>
      filterMigrationRows(rows, selected, key).map((item) => item.id);
    expect(filter('selected').length + filter('unselected').length).toBe(
      rows.length,
    );
    expect(filter('unselected')).toEqual(
      expect.arrayContaining(['estimate', 'low', 'safe']),
    );
    expect(filter('unpriced')).toEqual(['noAssetPrice', 'noFeePrice']);
    expect(filter('uneconomic')).toEqual(['loss', 'equal']);
    const { send, skip } = migrationRiskGroups(rows, selected);
    expect(send.map((group) => group.key)).toEqual(['uneconomic', 'unpriced']);
    expect(skip.map((group) => group.key)).toEqual([
      'uneconomic',
      'unpriced',
      'blocked',
    ]);
    expect(skip.at(-1)?.items).toHaveLength(2);
  });
  it('shares a fee balance per full source address and network, including across different display accounts', () => {
    const a = row('A');
    const b = row('B', { sourceAccountId: 'other-account' });
    const c = row('C', { networkId: 'evm--10' });
    const d = row('D', { sourceAddress: '0x4' });
    const balances = new Map(
      [a, c, d].map((r) => [migrationFundingKey(r), '0.001']),
    );
    const result = evaluateMigrationSelection(
      [a, b, c, d],
      new Map(),
      balances,
    );
    expect(result.selected.size).toBe(4);
    expect(result.shortfalls).toHaveLength(1);
    expect(result.shortfalls[0].deficit).toBe('0.001');
    expect(result.shortfalls[0].skipped.map((item) => item.id)).toEqual(['B']);
    expect(result.payable.map((item) => item.id)).toEqual(['A', 'C', 'D']);
    expect(result.rows.find((r) => r.id === 'B')?.status).toBe(
      Status.InsufficientGas,
    );
    expect(
      evaluateMigrationSelection([a, b], new Map([['A', false]]), balances)
        .selected,
    ).toEqual(new Set(['B']));
  });
  it('keeps the checked set independent from affordability and only budgets selected, self-paid tokens', () => {
    const a = row('A', { fiatValue: '100', estimatedFeeNative: '0.0001' });
    const b = row('B', {
      status: Status.InsufficientGas,
      estimatedFeeNative: '0.0004',
    });
    const c = row('C', { estimatedFeeNative: '0.0001' });
    const d = row('D', { fiatValue: '1' });
    const e = row('E', { estimatedFeeNative: '12', payer: 'gasAccount' });
    const f = row('F', {
      estimatedFeeNative: '99',
      usesTronEnergySubsidy: true,
    });
    const items = [a, b, c, d, e, f, native];
    const balances = new Map([[migrationFundingKey(a), '0.0002']]);
    const result = evaluateMigrationSelection(items, new Map(), balances);
    expect(migrationCanCheck(b, 'ready')).toBe(true);
    expect(migrationCanCheck(b, 'preview')).toBe(false);
    expect(
      migrationCanCheck({ ...b, estimatedFeeNative: undefined }, 'ready'),
    ).toBe(false);
    expect(result.selected).toEqual(new Set(['A', 'B', 'C', 'E', 'F', 'ETH']));
    expect(result.payable.map((r) => r.id)).toEqual([
      'A',
      'C',
      'E',
      'F',
      'ETH',
    ]);
    expect(result.shortfalls).toHaveLength(1);
    expect(result.shortfalls[0].deficit).toBe('0.0004');
    expect(result.shortfalls[0].skipped.map((r) => r.id)).toEqual(['B']);
    expect(result.shortfalls[0].items.map((r) => r.id)).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(
      evaluateMigrationSelection(items, new Map([['B', false]]), balances)
        .shortfalls,
    ).toEqual([]);
    const explicit = evaluateMigrationSelection(
      items,
      new Map([['D', true]]),
      balances,
    );
    expect(explicit.shortfalls[0].deficit).toBe('0.0014');
    expect(explicit.shortfalls[0].skipped.map((r) => r.id)).toEqual(['B', 'D']);
    expect(explicit.selected.has('D')).toBe(true);
    expect(
      filterMigrationRows(explicit.rows, explicit.selected, 'uneconomic').map(
        (r) => r.id,
      ),
    ).toEqual(['D']);
    expect(
      filterMigrationRows(explicit.rows, explicit.selected, 'insufficient').map(
        (r) => r.id,
      ),
    ).toEqual(['B', 'D']);
  });
  it('allocates in queue order with exact precision, separates networks and sources, and never spends a skipped fee', () => {
    const first = row('A', {
      estimatedFeeNative: '0.000000000000000003',
      fiatValue: '30',
    });
    const second = row('B', { estimatedFeeNative: '0.000000000000000001' });
    const other = row('C', { sourceAddress: '0x2' });
    const side = row('D', { networkId: 'evm--56' });
    const items = [second, first, other, side];
    const balance = new Map([
      [migrationFundingKey(first), '0.000000000000000001'],
      [migrationFundingKey(other), '0'],
      [migrationFundingKey(side), '0'],
    ]);
    const result = evaluateMigrationSelection(items, new Map(), balance);
    expect(result.shortfalls.map((group) => group.deficit).toSorted()).toEqual([
      '0.000000000000000003',
      '0.001',
      '0.001',
    ]);
    expect(result.payable.map((r) => r.id)).toEqual(['B']);
    expect(
      result.shortfalls
        .flatMap((group) => group.skipped)
        .map((r) => r.id)
        .toSorted(),
    ).toEqual(['A', 'C', 'D']);
    const selectedNative = migrationNativeRisks(
      [native],
      items,
      new Map(),
      new Set(result.payable.map((r) => r.id)),
    );
    expect(selectedNative.omitted.map((r) => r.id)).toEqual(['A']);
    expect(first.status).toBe(Status.Ready);
  });
  it('enforces the 6-gate quote change ordering, approved fee cap, and unchanged-fee price jitter exemption', () => {
    // Unchanged native fee with missing fiat price is exempted from price jitter.
    expect(migrationQuoteChange(rows[0], rows[4])).toBeUndefined();
    // Higher native fee with missing fiat price is blocked as feeUnpriced.
    expect(
      migrationQuoteChange(
        rows[0],
        row('noFeePriceHigher', {
          estimatedFeeNative: '0.0011',
          estimatedFeeFiat: undefined,
        }),
      ),
    ).toBe('feeUnpriced');
    // Sponsorship loss and zero-self-pay degradation are blocked as 'subsidy' even with a positive cap.
    expect(
      migrationQuoteChange(
        { ...rows[6], approvedMaxFeeNative: '0.01' },
        rows[0],
      ),
    ).toBe('subsidy');
    expect(
      migrationQuoteChange(
        { ...rows[5], approvedMaxFeeNative: '0.01' },
        row('nowPaid', {
          estimatedFeeNative: '0.0001',
          estimatedFeeFiat: '0.3',
        }),
      ),
    ).toBe('subsidy');
    // Small increase within approvedMaxFeeNative passes when still economic.
    const withCap = {
      ...rows[0],
      ...computeApprovedMaxFee(rows[0]),
    };
    expect(withCap.approvedMaxFeeNative).toBe('0.00125');
    expect(withCap.approvedMaxFeeFiat).toBe('3.75');
    expect(
      migrationQuoteChange(
        withCap,
        row('slightIncrease', {
          estimatedFeeNative: '0.0012',
          estimatedFeeFiat: '3.6',
        }),
      ),
    ).toBeUndefined();
    // Exceeding approvedMaxFeeNative while still economic reports 'higher'.
    expect(
      migrationQuoteChange(
        withCap,
        row('largeIncrease', {
          estimatedFeeNative: '0.0013',
          estimatedFeeFiat: '3.9',
        }),
      ),
    ).toBe('higher');
    // Gate 4 precedes Gate 5: an increase that both exceeds cap and turns uneconomic reports 'uneconomic'.
    expect(
      migrationQuoteChange(
        withCap,
        row('bothHigherAndUneconomic', {
          estimatedFeeNative: '0.005',
          estimatedFeeFiat: '15',
        }),
      ),
    ).toBe('uneconomic');
    // User-forced already-uneconomic row is not re-blocked by Gate 4, only by approvedMaxFeeNative.
    const forcedLoss = row('loss', {
      fiatValue: '1',
      approvedMaxFeeNative: '0.00125',
    });
    expect(
      migrationQuoteChange(
        forcedLoss,
        row('lossWithinCap', {
          fiatValue: '1',
          estimatedFeeNative: '0.0012',
          estimatedFeeFiat: '3.6',
        }),
      ),
    ).toBeUndefined();
    expect(
      migrationQuoteChange(
        forcedLoss,
        row('lossOverCap', {
          fiatValue: '1',
          estimatedFeeNative: '0.0013',
          estimatedFeeFiat: '3.9',
        }),
      ),
    ).toBe('higher');
  });
  it('computes deterministic per-item fee caps across micro/high/rent/truncation/unpriced cases and summarizes totals', () => {
    // Sponsored & zero self-pay lock cap to '0'
    expect(computeApprovedMaxFee(rows[6])).toEqual({
      approvedMaxFeeNative: '0',
      approvedMaxFeeFiat: '0',
    });
    expect(computeApprovedMaxFee(rows[5])).toEqual({
      approvedMaxFeeNative: '0',
      approvedMaxFeeFiat: '0',
    });
    // L2 micro fee ($0.006 -> +$0.10 floor -> $0.106)
    const micro = row('l2', {
      fiatValue: '100',
      estimatedFeeNative: '0.000002',
      estimatedFeeFiat: '0.006',
    });
    expect(computeApprovedMaxFee(micro)?.approvedMaxFeeFiat).toBe('0.106');
    // L1 high fee ($15 -> +$2.00 ceiling -> $17)
    const high = row('l1', {
      fiatValue: '1000',
      estimatedFeeNative: '0.005',
      estimatedFeeFiat: '15',
    });
    expect(computeApprovedMaxFee(high)?.approvedMaxFeeFiat).toBe('17');
    // Solana fixed ATA rent excluded from proportional buffer ($0.40 rent + $0.001 variable -> +$0.10 -> $0.501)
    const sol = row('spl', {
      networkId: 'sol--101',
      decimals: 6,
      fiatValue: '50',
      estimatedFeeNative: '0.002005',
      estimatedFeeSymbol: 'SOL',
      estimatedFeeFiat: '0.401',
      fixedFeeNative: '0.002',
    });
    const solCap = computeApprovedMaxFee(sol, { feeDecimals: 9 });
    expect(solCap).toEqual({
      approvedMaxFeeNative: '0.002505',
      approvedMaxFeeFiat: '0.501',
    });
    // Profitable row truncated strictly below asset fiatValue ($3 fee on $3.6 asset -> < 3.6)
    const nearBreakEven = row('near', {
      fiatValue: '3.6',
      estimatedFeeNative: '0.001',
      estimatedFeeFiat: '3',
    });
    const truncated = computeApprovedMaxFee(nearBreakEven);
    expect(Number(truncated?.approvedMaxFeeFiat)).toBeLessThan(3.6);
    expect(Number(truncated?.approvedMaxFeeNative)).toBeGreaterThan(0.001);
    // Unpriced fee falls back to 1.25x native cap
    expect(computeApprovedMaxFee(rows[4])).toEqual({
      approvedMaxFeeNative: '0.00125',
      approvedMaxFeeFiat: undefined,
    });
    // Summary aggregates fee, maxFee, counts, and flags accurately
    const summary = migrationSummary([rows[0], rows[6], rows[4]]);
    expect(summary.fee.toFixed()).toBe('3');
    expect(summary.maxFee.toFixed()).toBe('3.75');
    expect(summary.unknownFee).toBe(true);
    expect(summary.unknownMaxFee).toBe(true);
    expect(summary.hasSelfPay).toBe(true);
    expect(summary.hasSponsored).toBe(true);
    expect(summary.selfPayCount).toBe(2);
    expect(summary.sponsoredCount).toBe(1);
    expect(summary.unpricedFeeCount).toBe(1);
    expect(buildApprovedFeeCaps([rows[0], rows[6]])).toEqual({
      safe: { maxFeeNative: '0.00125', sponsored: false },
      free: { maxFeeNative: '0', sponsored: true },
    });
  });
  it('does not reject an unchanged network fee for price drift, but still detects a newly uneconomic transfer', () => {
    expect(
      migrationQuoteChange(rows[0], row('safe', { estimatedFeeFiat: '3.001' })),
    ).toBeUndefined();
    expect(
      migrationQuoteChange(rows[0], row('safe', { estimatedFeeFiat: '12' })),
    ).toBe('uneconomic');
    expect(
      migrationQuoteChange(native, { ...native, estimatedFeeFiat: undefined }),
    ).toBeUndefined();
  });
  it('matches only the full source and network before releasing native coins', () => {
    const coin = { ...native, sourceAddress: '0x123456000011111111abcdef' };
    const same = { sourceAddress: coin.sourceAddress };
    const seen = row('ok', same),
      failed = row('failed', same),
      pending = row('pending', same),
      omitted = row('omitted', same);
    const history = new Map([
      ['ok', { ...seen, status: Status.Succeeded }],
      ['failed', { ...failed, status: Status.Failed }],
    ]);
    const items = [
      seen,
      failed,
      pending,
      omitted,
      row('other', { sourceAddress: '0x123456222211111111abcdef' }),
      row('network', { ...same, networkId: 'evm--10' }),
    ];
    const risks = migrationNativeRisks(
      [coin],
      items,
      history,
      new Set(['pending']),
    );
    expect(risks.omitted).toEqual([omitted]);
    expect(risks.failed.map((r) => r.id)).toEqual(['failed']);
    expect(risks.required).toEqual([
      'omitted',
      'failed',
      'external',
      'networkFee',
    ]);
    // A narrower preview cannot implicitly approve a failure from an earlier round.
    expect(migrationNativeRisks([coin], [seen], history).required).toEqual([
      'failed',
      'external',
      'networkFee',
    ]);
    const unresolved = row('unknown', {
      ...same,
      status: Status.Failed,
      failureReason: 'uncertain',
    });
    const otherSource = row('elsewhere', {
      sourceAddress: '0x123456222211111111abcdef',
      status: Status.Failed,
    });
    const otherChain = row('elsewhere2', {
      ...same,
      networkId: 'evm--10',
      status: Status.Failed,
    });
    const current = migrationNativeRisks(
      [{ ...coin, sourceAddress: coin.sourceAddress.toUpperCase() }],
      [seen, unresolved],
      new Map([
        ...history,
        [unresolved.id, unresolved],
        [otherSource.id, otherSource],
        [otherChain.id, otherChain],
      ]),
    );
    expect(current.failed.map((r) => r.id)).toEqual(['failed']);
    expect(current.omitted).toEqual([]);
    expect(
      migrationFundingKey({
        ...coin,
        networkId: 'sol--101',
        sourceAddress: 'Abc',
      }),
    ).not.toBe(
      migrationFundingKey({
        ...coin,
        networkId: 'sol--101',
        sourceAddress: 'abc',
      }),
    );
  });
  it('partitions the whole queue without mutating the interactive order', () => {
    const before = [native, row('A'), row('B', { networkId: 'evm--10' })];
    expect(getMigrationFeeOrder(before).map((r) => r.id)).toEqual([
      'A',
      'B',
      'ETH',
    ]);
    expect(before[0]).toBe(native);
  });
});
