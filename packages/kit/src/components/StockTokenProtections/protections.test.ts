// cspell:words tokenholder
import IntlMessageFormat from 'intl-messageformat';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import zhCnMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';

import {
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
      {
        type: 'real_asset_backing',
        labelId: ETranslations.stock_protection_real_asset_backing__title,
      },
      {
        type: 'dividend_reinvestment',
        labelId: ETranslations.stock_protection_dividend_reinvestment__title,
      },
      {
        type: 'security_interest_in_collateral',
        labelId:
          ETranslations.stock_protection_security_interest_in_collateral__title,
      },
      {
        type: 'bankruptcy_remote',
        labelId: ETranslations.stock_protection_bankruptcy_remote__title,
      },
      {
        type: 'daily_attestation_reports',
        labelId:
          ETranslations.stock_protection_daily_attestation_reports__title,
      },
      {
        type: 'monthly_attestation_reports',
        labelId:
          ETranslations.stock_protection_monthly_attestation_reports__title,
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
      {
        type: 'real_asset_backing',
        labelId: ETranslations.stock_protection_real_asset_backing__title,
      },
      {
        type: 'proof_of_reserves',
        labelId: ETranslations.stock_protection_proof_of_reserves__title,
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
      {
        type: 'real_asset_backing',
        labelId: ETranslations.stock_protection_real_asset_backing__title,
      },
      {
        type: 'dividend_reinvestment',
        labelId: ETranslations.stock_protection_dividend_reinvestment__title,
      },
      {
        type: 'proof_of_collateral',
        labelId: ETranslations.stock_protection_proof_of_collateral__title,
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
        labelId: ETranslations.stock_protection_proof_of_reserves__title,
        url: 'https://defi.xstocks.fi/proof-of-reserves',
      },
      {
        type: 'daily_attestation_reports',
        labelId:
          ETranslations.stock_protection_daily_attestation_reports__title,
      },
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
      {
        type: 'proof_of_reserves',
        labelId: ETranslations.stock_protection_proof_of_reserves__title,
      },
      {
        type: 'proof_of_collateral',
        labelId: ETranslations.stock_protection_proof_of_collateral__title,
      },
      {
        type: 'daily_attestation_reports',
        labelId:
          ETranslations.stock_protection_daily_attestation_reports__title,
      },
    ]);
  });

  it('formats singular and plural item counts per locale', () => {
    const formatCount = (
      messages: Record<string, string>,
      locale: string,
      count: number,
    ) =>
      new IntlMessageFormat(
        messages[ETranslations.stock_protection_count__title],
        locale,
      ).format({ count });

    expect(formatCount(enMessages, 'en-US', 1)).toBe('1 item');
    expect(formatCount(enMessages, 'en-US', 3)).toBe('3 items');
    expect(formatCount(zhCnMessages, 'zh-CN', 1)).toBe('1 项');
    expect(formatCount(zhCnMessages, 'zh-CN', 6)).toBe('6 项');
  });

  it('has a translated label for every protection type', () => {
    const normalized = normalizeStockTokenholderProtections([
      { type: 'real_asset_backing' },
      { type: 'dividend_reinvestment' },
      { type: 'security_interest_in_collateral' },
      { type: 'bankruptcy_remote' },
      { type: 'daily_attestation_reports' },
      { type: 'monthly_attestation_reports' },
      { type: 'proof_of_reserves' },
      { type: 'proof_of_collateral' },
    ]);

    expect(normalized).toHaveLength(8);
    for (const { labelId } of normalized) {
      expect((zhCnMessages as Record<string, string>)[labelId]).toBeTruthy();
    }
  });
});
