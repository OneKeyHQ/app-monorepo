import { Buffer } from 'buffer';

import {
  parseThemeBundle,
  portfolioPayloadHash,
  themeCatalog,
  themePackRequest,
} from './themeBundle';

const item = {
  guid: '550e8400-e29b-41d4-a716-446655440000',
  name: 'Orange',
  version: '1.0',
  portfolio_gradient: false,
  category: 'colors',
  previews: [
    { scene: 'portfolio', url: 'https://cdn.example.com/a.png' },
    { scene: 'home', url: 'https://cdn.example.com/b.png' },
  ],
};
const snapshot = {
  v: 1 as const,
  ts: 123,
  account: { label: '1', addressMasked: '' },
  totalFiat: '$0.00',
  tokenCount: 0,
  tokens: [],
  otherTokens: { count: 0, fiat: '$0.00', portfolioPercentage: 0 },
};
const theme = { packageBase64: 'AQID' };
const portfolio = { packageBase64: 'BAUG' };

describe('theme bundle contract', () => {
  test('preserves a zero snapshot and false gradient, sending only two theme fields', () => {
    const [entry] = themeCatalog.parse([item]);
    const extra = { guid: item.guid, portfolio_gradient: false };
    expect(themePackRequest(entry, snapshot)).toStrictEqual({
      ...snapshot,
      ...extra,
    });
    expect(themePackRequest(entry)).toStrictEqual(extra);
    expect(parseThemeBundle({ theme, portfolio }, true)).toStrictEqual({
      theme,
      portfolio,
    });
    expect(parseThemeBundle({ theme, portfolio: null }, false)).toStrictEqual({
      theme,
      portfolio: null,
    });
  });
  test('rejects missing or mismatched packages and download descriptors', () => {
    for (const data of [
      { theme },
      { theme, portfolio: null },
      { theme: { packageUrl: 'https://cdn.example.com' }, portfolio },
      { theme: { ...theme, guid: item.guid }, portfolio },
      { theme, portfolio: { packageBase64: 'no' } },
      { theme: { packageBase64: '' }, portfolio },
    ]) {
      expect(() => parseThemeBundle(data, true)).toThrow();
    }
    expect(() => parseThemeBundle({ theme, portfolio }, false)).toThrow();
  });
  test('rejects ambiguous catalogs', () => {
    expect(themeCatalog.safeParse([item, item]).success).toBe(false);
    expect(
      themeCatalog.safeParse([
        { ...item, previews: [item.previews[0], item.previews[0]] },
      ]).success,
    ).toBe(false);
  });
  test('extracts only the installed payload identifier', () => {
    const bytes = Buffer.alloc(24_464);
    bytes.write('OKPP');
    bytes.fill(7, 512, 576);
    expect(portfolioPayloadHash(bytes.toString('base64'))).toBe(
      '07'.repeat(64),
    );
    expect(portfolioPayloadHash('AQID')).toBeUndefined();
  });
});
