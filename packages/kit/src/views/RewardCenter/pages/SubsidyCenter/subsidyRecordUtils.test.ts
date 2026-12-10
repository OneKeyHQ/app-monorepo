/*
yarn jest packages/kit/src/views/RewardCenter/pages/SubsidyCenter/subsidyRecordUtils.test.ts
*/
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESubsidyRecordKind,
  ESubsidyTronState,
} from '@onekeyhq/shared/types/subsidy';
import type {
  ISubsidyFiatAmount,
  ISubsidyGaRecord,
  ISubsidyRecord,
  ISubsidySummary,
  ISubsidyTronRecord,
} from '@onekeyhq/shared/types/subsidy';

import {
  buildSubsidyRecordRow,
  buildSubsidySummaryView,
  formatSubsidyCount,
  getSubsidyCurrencyUnit,
  getSubsidyPageCount,
  getSubsidyPageSize,
  hasPendingSubsidyRecord,
  isSubsidyPagePastEnd,
} from './subsidyRecordUtils';

function gaRecord(ga: Partial<ISubsidyGaRecord['ga']> = {}): ISubsidyGaRecord {
  return {
    id: 'ga_sponsorship:intent-1',
    kind: ESubsidyRecordKind.GaSponsorship,
    operation: 'sponsored_transaction',
    networkId: 'evm--8453',
    address: '0xabc',
    createdAt: '2026-11-10T02:24:00.000Z',
    resolvedAt: '2026-11-10T02:25:00.000Z',
    state: 'settled',
    transaction: { hash: '0xhash', blockNumber: 1 },
    ga: {
      settlementStage: 'final',
      amountStatus: 'evidenced',
      userTxFee: { value: '1000', unit: 'wei' },
      fundingTxFee: null,
      sponsorCostUsd: { value: '0.08', basis: 'reconcile_time_valuation' },
      netSubsidy: null,
      ...ga,
    },
  };
}

function tronRecord(
  overrides: Partial<ISubsidyTronRecord> = {},
): ISubsidyTronRecord {
  return {
    id: 'tron_energy:attempt-1',
    kind: ESubsidyRecordKind.TronEnergy,
    operation: 'free_claim',
    networkId: 'tron--0x2b6653dc',
    address: 'TAddress',
    createdAt: '2026-11-09T01:41:00.000Z',
    resolvedAt: null,
    state: 'supplier_accepted',
    transaction: null,
    ...overrides,
  };
}

// The sponsor cost in the currency of the request, as the server converts it.
function fiatCost(
  overrides: Partial<ISubsidyFiatAmount> = {},
): ISubsidyFiatAmount {
  return {
    value: '0.57',
    currency: 'cny',
    rate: '7.125',
    rateUpdatedAt: '2026-12-08T09:00:00.000Z',
    basis: 'reconcile_time_usd_at_current_rate',
    ...overrides,
  };
}

describe('buildSubsidyRecordRow: Gas Account sponsorship', () => {
  it('shows the sponsor cost and the generic title when no scenario is returned', () => {
    expect(buildSubsidyRecordRow(gaRecord())).toEqual({
      id: 'ga_sponsorship:intent-1',
      icon: 'GasOutline',
      titleId: ETranslations.subsidy_network_fee__title,
      networkId: 'evm--8453',
      createdAt: '2026-11-10T02:24:00.000Z',
      amount: { value: '0.08', currency: 'usd' },
    });
  });

  it.each([
    ['send', ETranslations.subsidy_transfer_fee__title],
    ['swap', ETranslations.subsidy_swap_fee__title],
    ['perps', ETranslations.subsidy_network_fee__title],
    ['a-scenario-added-later', ETranslations.subsidy_network_fee__title],
  ])('titles the %s scenario as %s', (scenario, title) => {
    expect(buildSubsidyRecordRow(gaRecord({ scenario })).titleId).toBe(title);
  });

  it('shows the sponsor cost in the currency the server converted it to', () => {
    expect(
      buildSubsidyRecordRow(gaRecord({ sponsorCostFiat: fiatCost() })).amount,
    ).toEqual({ value: '0.57', currency: 'cny' });
  });

  // The server answers in USD when it cannot convert, whatever was asked for.
  it('shows the sponsor cost in USD when the server fell back to it', () => {
    const sponsorCostFiat = fiatCost({
      value: '0.08',
      currency: 'usd',
      rate: '1',
      rateUpdatedAt: null,
      fallback: { requested: 'cny', reason: 'rate_unavailable' },
    });
    expect(buildSubsidyRecordRow(gaRecord({ sponsorCostFiat })).amount).toEqual(
      { value: '0.08', currency: 'usd' },
    );
  });

  it('keeps the USD cost of a server that does not convert yet', () => {
    expect(buildSubsidyRecordRow(gaRecord()).amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(
      buildSubsidyRecordRow(gaRecord({ sponsorCostFiat: null })).amount,
    ).toEqual({ value: '0.08', currency: 'usd' });
  });

  it('reports a pending settlement instead of an amount', () => {
    const row = buildSubsidyRecordRow(
      gaRecord({ sponsorCostUsd: null, amountStatus: 'pending' }),
    );
    expect(row.amount).toBeUndefined();
    expect(row.statusId).toBe(ETranslations.subsidy_settling__title);
    expect(row.isPending).toBe(true);
  });

  it('does not mark a record with an amount as pending', () => {
    expect(buildSubsidyRecordRow(gaRecord()).isPending).toBeUndefined();
    // The amount is what the row shows, so there is nothing left to wait for.
    expect(
      buildSubsidyRecordRow(gaRecord({ amountStatus: 'pending' })).isPending,
    ).toBeUndefined();
  });

  it.each(['unavailable', 'evidenced', 'a-status-added-later'])(
    'leaves a missing amount blank when the status is %s, never 0',
    (amountStatus) => {
      const row = buildSubsidyRecordRow(
        gaRecord({ sponsorCostUsd: null, sponsorCostFiat: null, amountStatus }),
      );
      expect(row.amount).toBeUndefined();
      expect(row.statusId).toBeUndefined();
      expect(row.isPending).toBeUndefined();
    },
  );
});

describe('buildSubsidyRecordRow: TRON energy', () => {
  it.each([
    ['free_claim', ETranslations.subsidy_free_claim__title],
    ['code_redeem', ETranslations.subsidy_code_energy__title],
    ['other', ETranslations.subsidy_other__title],
  ])('titles the %s operation as %s', (operation, title) => {
    expect(buildSubsidyRecordRow(tronRecord({ operation })).titleId).toBe(
      title,
    );
  });

  it.each([
    ['dispatching', ETranslations.global_processing],
    ['supplier_accepted', ETranslations.subsidy_claimed__title],
    ['supplier_rejected', ETranslations.subsidy_not_accepted__title],
    ['unknown', ETranslations.subsidy_unconfirmed__title],
    ['a-state-added-later', ETranslations.global_others],
  ])('labels the %s state as %s and never shows an amount', (state, label) => {
    const row = buildSubsidyRecordRow(tronRecord({ state }));
    expect(row.statusId).toBe(label);
    expect(row.amount).toBeUndefined();
    expect(row.icon).toBe('FlashSolid');
  });

  it('marks only an issuance on its way to the supplier as pending', () => {
    expect(
      buildSubsidyRecordRow(tronRecord({ state: 'dispatching' })).isPending,
    ).toBe(true);
    ['supplier_accepted', 'supplier_rejected', 'unknown'].forEach((state) => {
      expect(
        buildSubsidyRecordRow(tronRecord({ state })).isPending,
      ).toBeUndefined();
    });
  });
});

describe('hasPendingSubsidyRecord', () => {
  it('is true as soon as one record of the list is pending', () => {
    const settled = buildSubsidyRecordRow(gaRecord());
    const pending = buildSubsidyRecordRow(
      gaRecord({ sponsorCostUsd: null, amountStatus: 'pending' }),
    );
    expect(hasPendingSubsidyRecord([settled, pending])).toBe(true);
    expect(hasPendingSubsidyRecord([settled])).toBe(false);
    expect(hasPendingSubsidyRecord([])).toBe(false);
    expect(hasPendingSubsidyRecord(undefined)).toBe(false);
  });
});

// The server may send values the App does not know. One that happens to
// name a member every object inherits must still reach the generic label,
// not hand that member to `formatMessage` as a message ID.
describe('buildSubsidyRecordRow: values named like inherited members', () => {
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])(
    'falls back to the generic labels for %s',
    (value) => {
      expect(buildSubsidyRecordRow(gaRecord({ scenario: value })).titleId).toBe(
        ETranslations.subsidy_network_fee__title,
      );
      const row = buildSubsidyRecordRow(
        tronRecord({ operation: value, state: value }),
      );
      expect(row.titleId).toBe(ETranslations.subsidy_other__title);
      expect(row.statusId).toBe(ETranslations.global_others);
    },
  );
});

describe('buildSubsidyRecordRow: unknown kind', () => {
  it('renders a record of a kind added later instead of throwing', () => {
    const record = {
      ...tronRecord(),
      id: 'energy_pack:1',
      kind: 'energy_pack',
    } as unknown as ISubsidyRecord;

    expect(buildSubsidyRecordRow(record)).toMatchObject({
      id: 'energy_pack:1',
      titleId: ETranslations.subsidy_other__title,
    });
  });
});

describe('buildSubsidySummaryView', () => {
  const summary: ISubsidySummary = {
    contractVersion: 1,
    subjectScope: 'canonical',
    asOf: '2026-11-18T00:00:00.000Z',
    ga: {
      operations: 20,
      sponsoredCount: 18,
      evidencedOperations: 12,
      feeTotals: [],
      sponsorCostUsd: {
        value: '12.86',
        basis: 'reconcile_time_valuation',
        coveredCount: 12,
      },
    },
    tron: {
      attempts: 5,
      byState: {
        [ESubsidyTronState.Dispatching]: 0,
        [ESubsidyTronState.SupplierAccepted]: 3,
        [ESubsidyTronState.SupplierRejected]: 1,
        [ESubsidyTronState.Unknown]: 1,
      },
    },
  };

  it('reads the sponsor cost, settled count and accepted TRON attempts', () => {
    expect(buildSubsidySummaryView(summary)).toEqual({
      sponsorCost: { value: '12.86', currency: 'usd' },
      gaSettledCount: 18,
      tronAcceptedCount: 3,
    });
  });

  // The total is the server's own: it converts the sum once, which is not the
  // sum of the converted records.
  it('reads the total in the currency the server converted it to', () => {
    const view = buildSubsidySummaryView({
      ...summary,
      ga: {
        ...summary.ga,
        sponsorCostFiat: { ...fiatCost({ value: '91.63' }), coveredCount: 12 },
      } as ISubsidySummary['ga'],
    });
    expect(view.sponsorCost).toEqual({ value: '91.63', currency: 'cny' });
  });

  it('keeps a zero count as 0', () => {
    const view = buildSubsidySummaryView({
      ...summary,
      ga: { ...summary.ga, sponsoredCount: 0 } as ISubsidySummary['ga'],
    });
    expect(view.gaSettledCount).toBe(0);
    expect(formatSubsidyCount(view.gaSettledCount)).toBe('0');
  });

  it('counts a state the TRON breakdown leaves out as 0', () => {
    const view = buildSubsidySummaryView({
      ...summary,
      tron: { attempts: 0, byState: {} },
    });
    expect(view.tronAcceptedCount).toBe(0);
    expect(formatSubsidyCount(view.tronAcceptedCount)).toBe('0');
  });

  it('keeps the TRON count unknown when the breakdown is missing or unreadable', () => {
    expect(
      buildSubsidySummaryView({
        ...summary,
        tron: { attempts: 5 } as ISubsidySummary['tron'],
      }).tronAcceptedCount,
    ).toBeUndefined();
    expect(
      buildSubsidySummaryView({
        ...summary,
        tron: {
          attempts: 5,
          byState: { [ESubsidyTronState.SupplierAccepted]: null },
        } as unknown as ISubsidySummary['tron'],
      }).tronAcceptedCount,
    ).toBeUndefined();
  });

  // The zero comes without a currency: nothing was converted, so it is shown
  // in the user's own.
  it('displays a null sponsor cost as zero even when there are settled records', () => {
    expect(
      buildSubsidySummaryView({
        ...summary,
        ga: {
          ...summary.ga,
          sponsorCostUsd: null,
          sponsorCostFiat: null,
        } as ISubsidySummary['ga'],
        tron: undefined,
      }),
    ).toEqual({
      sponsorCost: { value: '0' },
      gaSettledCount: 18,
      tronAcceptedCount: undefined,
    });
  });

  it('keeps missing responses and sources unknown', () => {
    expect(buildSubsidySummaryView({ ...summary, ga: undefined })).toEqual({
      sponsorCost: undefined,
      gaSettledCount: undefined,
      tronAcceptedCount: 3,
    });
    expect(buildSubsidySummaryView(undefined)).toEqual({
      sponsorCost: undefined,
      gaSettledCount: undefined,
      tronAcceptedCount: undefined,
    });
    expect(formatSubsidyCount(undefined)).toBe('--');
  });
});

describe('getSubsidyCurrencyUnit', () => {
  const currencyMap = {
    usd: { unit: '$' },
    cny: { unit: '¥' },
    twd: { unit: 'NT$' },
  };
  const userCurrency = { id: 'cny', symbol: '¥' };

  it('uses the symbol of the currency the amount is in', () => {
    expect(
      getSubsidyCurrencyUnit({ currency: 'twd', currencyMap, userCurrency }),
    ).toBe('NT$');
  });

  // The amount is in USD when the server could not convert it: the user's
  // own symbol on it would misstate the value.
  it('does not put the symbol of the user on an amount in another currency', () => {
    expect(
      getSubsidyCurrencyUnit({ currency: 'usd', currencyMap, userCurrency }),
    ).toBe('$');
  });

  it('shows an amount without a currency in the currency of the user', () => {
    expect(
      getSubsidyCurrencyUnit({
        currency: undefined,
        currencyMap,
        userCurrency,
      }),
    ).toBe('¥');
  });

  it('falls back to the saved symbol of the user while the currency list is empty', () => {
    expect(
      getSubsidyCurrencyUnit({
        currency: 'cny',
        currencyMap: {},
        userCurrency,
      }),
    ).toBe('¥');
    expect(
      getSubsidyCurrencyUnit({
        currency: 'usd',
        currencyMap: {},
        userCurrency,
      }),
    ).toBe('$');
  });

  it('names a currency it has no symbol for by its code', () => {
    expect(
      getSubsidyCurrencyUnit({ currency: 'xof', currencyMap, userCurrency }),
    ).toBe('XOF');
    // A code named like an inherited member finds no symbol either.
    expect(
      getSubsidyCurrencyUnit({
        currency: 'constructor',
        currencyMap,
        userCurrency,
      }),
    ).toBe('CONSTRUCTOR');
  });
});

describe('getSubsidyPageSize', () => {
  it('fits whole rows into the list area', () => {
    expect(getSubsidyPageSize(340, 52)).toBe(6);
    expect(getSubsidyPageSize(700, 64)).toBe(10);
  });

  it('stays within what the server accepts (1-50)', () => {
    expect(getSubsidyPageSize(10, 52)).toBe(1);
    expect(getSubsidyPageSize(5000, 52)).toBe(50);
  });
});

describe('getSubsidyPageCount', () => {
  it('rounds the last partial page up', () => {
    expect(getSubsidyPageCount(15, 7)).toBe(3);
    expect(getSubsidyPageCount(14, 7)).toBe(2);
  });

  it('is one page for an empty list', () => {
    expect(getSubsidyPageCount(0, 7)).toBe(1);
  });

  it('is unknown when the total or the page size is unknown', () => {
    expect(getSubsidyPageCount(null, 7)).toBeUndefined();
    expect(getSubsidyPageCount(undefined, 7)).toBeUndefined();
    expect(getSubsidyPageCount(15, undefined)).toBeUndefined();
  });
});

describe('isSubsidyPagePastEnd', () => {
  const emptyPage = {
    page: 3,
    isSettled: true,
    itemCount: 0,
    isPartial: false,
    hasMore: false,
  };

  it('is past the end for a settled, complete, empty later page', () => {
    expect(isSubsidyPagePastEnd(emptyPage)).toBe(true);
  });

  it('never applies to the first page, which is simply empty', () => {
    expect(isSubsidyPagePastEnd({ ...emptyPage, page: 1 })).toBe(false);
  });

  it('waits for the page to settle before judging a cached or kept copy', () => {
    expect(isSubsidyPagePastEnd({ ...emptyPage, isSettled: false })).toBe(
      false,
    );
    expect(isSubsidyPagePastEnd({ ...emptyPage, itemCount: undefined })).toBe(
      false,
    );
  });

  it('keeps an empty page whose source failed, so it can be retried in place', () => {
    expect(isSubsidyPagePastEnd({ ...emptyPage, isPartial: true })).toBe(false);
  });

  it('keeps an empty page that still has a successor', () => {
    expect(isSubsidyPagePastEnd({ ...emptyPage, hasMore: true })).toBe(false);
  });

  it('is not past the end while the page has records', () => {
    expect(isSubsidyPagePastEnd({ ...emptyPage, itemCount: 4 })).toBe(false);
  });
});
