// cspell:words tokenholder
import {
  formatStockTokenholderProtectionCount,
  hasStockTokenholderProtections,
  normalizeStockTokenholderProtections,
} from './protections';

describe('stock tokenholder protections helpers', () => {
  it('returns empty for undefined, empty, or unknown-only protections', () => {
    expect(normalizeStockTokenholderProtections(undefined)).toEqual([]);
    expect(normalizeStockTokenholderProtections([])).toEqual([]);
    expect(
      normalizeStockTokenholderProtections([
        { type: 'unknown_protection' },
        { type: '  ' },
      ]),
    ).toEqual([]);
    expect(hasStockTokenholderProtections([{ type: 'unknown_only' }])).toBe(
      false,
    );
  });

  it('normalizes Ondo, xStocks, and bStocks protection payloads', () => {
    const ondo = normalizeStockTokenholderProtections([
      { type: 'real_asset_backing' },
      { type: 'dividend_reinvestment' },
      { type: 'security_interest_in_collateral' },
      { type: 'bankruptcy_remote' },
      { type: 'daily_attestation_reports' },
      { type: 'monthly_attestation_reports' },
    ]);
    expect(ondo).toEqual([
      { type: 'real_asset_backing', label: 'Real Asset Backing' },
      { type: 'dividend_reinvestment', label: 'Dividend Reinvestment' },
      {
        type: 'security_interest_in_collateral',
        label: 'Security Interest in Collateral',
      },
      { type: 'bankruptcy_remote', label: 'Bankruptcy remote' },
      { type: 'daily_attestation_reports', label: 'Daily attestation reports' },
      {
        type: 'monthly_attestation_reports',
        label: 'Monthly attestation reports',
      },
    ]);

    const xStocks = normalizeStockTokenholderProtections([
      { type: 'real_asset_backing' },
      {
        type: 'proof_of_reserves',
        url: 'https://defi.xstocks.fi/proof-of-reserves',
      },
    ]);
    expect(xStocks).toEqual([
      { type: 'real_asset_backing', label: 'Real Asset Backing' },
      {
        type: 'proof_of_reserves',
        label: 'Proof of Reserves',
        url: 'https://defi.xstocks.fi/proof-of-reserves',
      },
    ]);

    const bStocks = normalizeStockTokenholderProtections([
      { type: 'real_asset_backing' },
      { type: 'dividend_reinvestment' },
      {
        type: 'proof_of_collateral',
        url: 'https://www.binance.com/en/proof-of-collateral/bstocks',
      },
    ]);
    expect(bStocks).toEqual([
      { type: 'real_asset_backing', label: 'Real Asset Backing' },
      { type: 'dividend_reinvestment', label: 'Dividend Reinvestment' },
      {
        type: 'proof_of_collateral',
        label: 'Proof of Collateral',
        url: 'https://www.binance.com/en/proof-of-collateral/bstocks',
      },
    ]);
  });

  it('filters unsafe URLs and deduplicates repeated types while preferring a valid URL', () => {
    const unsafeUrl = ['javascript', 'alert(1)'].join(':');
    const normalized = normalizeStockTokenholderProtections([
      { type: 'proof_of_reserves', url: unsafeUrl },
      {
        type: 'proof_of_reserves',
        url: ' https://defi.xstocks.fi/proof-of-reserves ',
      },
      { type: 'daily_attestation_reports', url: '   ' },
      { type: 'unknown_future_item', url: 'https://example.com' },
    ]);

    expect(normalized).toEqual([
      {
        type: 'proof_of_reserves',
        label: 'Proof of Reserves',
        url: 'https://defi.xstocks.fi/proof-of-reserves',
      },
      { type: 'daily_attestation_reports', label: 'Daily attestation reports' },
    ]);
  });

  it('ignores non-string URLs without throwing so malformed items degrade to Yes', () => {
    const normalized = normalizeStockTokenholderProtections([
      {
        type: 'proof_of_reserves',
        url: false as unknown as string,
      },
      {
        type: 'proof_of_collateral',
        url: 123 as unknown as string,
      },
      {
        type: 'daily_attestation_reports',
        url: {} as unknown as string,
      },
    ]);

    expect(normalized).toEqual([
      { type: 'proof_of_reserves', label: 'Proof of Reserves' },
      { type: 'proof_of_collateral', label: 'Proof of Collateral' },
      { type: 'daily_attestation_reports', label: 'Daily attestation reports' },
    ]);
  });

  it('formats singular and plural item counts', () => {
    expect(formatStockTokenholderProtectionCount(1)).toBe('1 item');
    expect(formatStockTokenholderProtectionCount(3)).toBe('3 items');
    expect(formatStockTokenholderProtectionCount(6)).toBe('6 items');
  });
});
