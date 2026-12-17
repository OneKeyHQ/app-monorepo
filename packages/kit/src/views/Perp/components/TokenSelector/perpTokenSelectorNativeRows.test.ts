import { formatAssetCtx } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';
import type { IWsActiveAssetCtx } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  buildPerpTokenSelectorNativeRow,
  buildPerpTokenSelectorNativeSnapshot,
  createPerpTokenSelectorRowCache,
  getPerpTokenSelectorNativeQuote,
  getSpotTokenSelectorNativeQuote,
} from './perpTokenSelectorNativeRows';

import type { IPerpTokenSelectorNativePresentation } from './perpTokenSelectorNativeRows';

const presentation: IPerpTokenSelectorNativePresentation = {
  theme: {
    background: '#000000',
    rowBackground: '#000000',
    rowSelectedBackground: '#111111',
    primaryText: '#ffffff',
    secondaryText: '#aaaaaa',
    separator: '#222222',
    accent: '#ffaa00',
    positive: '#00ff00',
    negative: '#ff0000',
    iconSubdued: '#999999',
  },
  favoriteActiveColor: '#ffaa00',
  favoriteInactiveColor: '#888888',
  labels: { spot: 'Spot', favorite: 'Add', unfavorite: 'Remove' },
};

const perpInput = {
  kind: 'perp' as const,
  key: 'perp-0-1-ETH',
  coin: 'ETH',
  maxLeverage: 25,
};

describe('buildPerpTokenSelectorNativeRow', () => {
  it('draws a perp row with leverage badge, volume subtitle and quote', () => {
    const row = buildPerpTokenSelectorNativeRow({
      input: { ...perpInput, subtitle: 'Ethereum' },
      quote: { price: '2500.5', change24hPercent: 1.5, volume24h: '1200000' },
      isFavorite: false,
      presentation,
    });
    expect(row.height).toBe(60);
    expect(row.style?.title?.fontSize).toBe(14);
    expect(row.title).toBe('ETH');
    expect(row.testID).toBe('perp-token-selector-row-eth');
    expect(row.badges).toEqual([
      { key: 'leverage', text: '25x', tone: 'info' },
    ]);
    expect(row.subtitle?.startsWith('Ethereum ')).toBe(true);
    expect(row.subtitle).toContain('$');
    expect(row.leadingAction).toMatchObject({
      name: 'StarOutline',
      tintColor: '#888888',
      actionKey: 'favorite',
    });
    const trailing = row.trailing?.[0];
    expect(trailing).toMatchObject({
      kind: 'valuePair',
      secondaryTone: 'positive',
    });
    expect(trailing && 'secondary' in trailing && trailing.secondary).toMatch(
      /^\+/,
    );
  });

  it.each(['W'.repeat(60), '以太坊'.repeat(20)])(
    'bounds the alias independently of changing volume for %s',
    (subtitle) => {
      const getRow = createPerpTokenSelectorRowCache(presentation);
      const input = { ...perpInput, subtitle };
      const before = getRow(
        input,
        { markPx: '100', dayNtlVlm: '10000' },
        false,
      );
      const after = getRow(input, { markPx: '101', dayNtlVlm: '20000' }, false);
      expect(before.subtitleSegments).toHaveLength(2);
      const alias = before.subtitleSegments?.[0].text;
      expect(alias).toMatch(/…$/);
      expect(alias?.length).toBeLessThanOrEqual(10);
      expect(after.subtitleSegments?.[0].text).toBe(alias);
      expect(after.subtitleSegments?.[1].text).toContain('$');
      expect(after.subtitleSegments?.[1].text).not.toBe(
        before.subtitleSegments?.[1].text,
      );
    },
  );

  it('marks a builder-dex perp and a favorite', () => {
    const row = buildPerpTokenSelectorNativeRow({
      input: { ...perpInput, key: 'k', coin: 'xyz:TSLA', maxLeverage: 0 },
      quote: undefined,
      isFavorite: true,
      presentation,
    });
    expect(row.title).toBe('TSLA');
    expect(row.testID).toBe('perp-token-selector-row-xyz-tsla');
    expect(row.badges).toEqual([{ key: 'dex', text: 'xyz', tone: 'info' }]);
    expect(row.leadingAction).toMatchObject({
      name: 'StarSolid',
      tintColor: '#ffaa00',
    });
    expect(row.subtitle).toBe('--');
    expect(row.trailing?.[0]).toMatchObject({ primary: '--', secondary: '' });
  });

  it('draws a spot pair with its formatted price', () => {
    const spotUniverse = {
      name: '@107',
      baseName: 'HYPE',
      quoteName: 'USDC',
      baseSzDecimals: 2,
    } as ISpotUniverse;
    const quote = getSpotTokenSelectorNativeQuote(spotUniverse, {
      markPx: '40.123',
      prevDayPx: '50',
      dayNtlVlm: '1000',
    });
    const row = buildPerpTokenSelectorNativeRow({
      input: { kind: 'spot', key: 'spot-@107', spotUniverse },
      quote,
      isFavorite: false,
      presentation,
    });
    expect(row.title).toBe('HYPE/USDC');
    expect(row.key).toBe('spot-@107');
    expect(row.testID).toBe('perp-token-selector-row-hype');
    expect(row.badges).toEqual([
      { key: 'spot', text: 'Spot', tone: 'neutral' },
    ]);
    expect(row.trailing?.[0]).toMatchObject({
      primary: quote?.price,
      secondaryTone: 'negative',
    });
  });
});

// NativeList patches an identity row in place only when `subtitle` and
// `trailing` are the sole fields that changed; anything else needs a complete
// snapshot. A quote push must stay on the patch path.
describe('native token selector row updates', () => {
  const build = (price: string, isFavorite = false) =>
    buildPerpTokenSelectorNativeRow({
      input: perpInput,
      quote: { price, change24hPercent: 1, volume24h: '10' },
      isFavorite,
      presentation,
    });
  const withoutValues = ({
    subtitle: _subtitle,
    trailing: _trailing,
    ...rest
  }: ReturnType<typeof build>) => rest;

  it('changes only patchable fields when the quote moves', () => {
    const before = build('100');
    const after = build('101');
    expect(after.trailing).not.toEqual(before.trailing);
    expect(withoutValues(after)).toEqual(withoutValues(before));
  });

  it('changes the row metadata when the favorite star changes', () => {
    expect(withoutValues(build('100', true))).not.toEqual(
      withoutValues(build('100')),
    );
  });

  it('wraps rows in a linear snapshot', () => {
    const snapshot = buildPerpTokenSelectorNativeSnapshot({
      rows: [build('100')],
      generation: 2,
      theme: presentation.theme,
      contentPaddingBottom: 10,
    });
    expect(snapshot).toMatchObject({
      generation: 2,
      layout: { kind: 'linear', contentPaddingBottom: 10 },
    });
  });
});

describe('selector row cache', () => {
  const quotes = { markPx: '123.4567', prevDayPx: '120' };

  it('refreshes changed metadata and retains unchanged rows through reordering', () => {
    const getRow = createPerpTokenSelectorRowCache(presentation);
    const otherInput = { ...perpInput, key: 'BTC', coin: 'BTC' };
    const first = getRow(perpInput, quotes, false);
    const other = getRow(otherInput, quotes, true);
    const changedInput = { ...perpInput, maxLeverage: 50, subtitle: 'Ether' };
    const reordered = [
      getRow({ ...otherInput }, { ...quotes }, true),
      getRow(changedInput, { ...quotes }, false),
    ];
    expect(reordered[0]).toBe(other);
    expect(reordered[1]).not.toBe(first);
    expect(reordered[1].badges?.[0].text).toBe('50x');
    expect(reordered[1].subtitle).toMatch(/^Ether /);
    expect(getRow(changedInput, quotes, false)).toBe(reordered[1]);
  });

  it('refreshes spot precision and names without changing the selection key', () => {
    const spotQuotes = { markPx: '1.23456', prevDayPx: '1' };
    const getRow = createPerpTokenSelectorRowCache(presentation);
    const spotUniverse = {
      name: '@1',
      baseName: 'HYPE',
      quoteName: 'USDC',
      baseSzDecimals: 2,
    };
    const input = { kind: 'spot' as const, key: 'spot-@1', spotUniverse };
    const before = getRow(input, spotQuotes, false);
    const precisionChanged = getRow(
      {
        ...input,
        spotUniverse: { ...spotUniverse, baseSzDecimals: 6 },
      },
      spotQuotes,
      false,
    );
    expect(precisionChanged.trailing).not.toEqual(before.trailing);
    const renamed = getRow(
      {
        ...input,
        spotUniverse: { ...spotUniverse, baseName: 'UBTC', quoteName: 'USDT0' },
      },
      spotQuotes,
      false,
    );
    expect(renamed.title).toBe('BTC/USDT0');
    expect(renamed.testID).toBe('perp-token-selector-row-btc');
    expect(renamed.key).toBe(before.key);
  });
});

describe('native price formatting', () => {
  it.each([
    ['1.9997', '2', -0.015, '-0.02%', 'negative'],
    ['99.985', '100', -0.015, '-0.02%', 'negative'],
    ['100.005', '100', 0.005, '+0.01%', 'positive'],
    ['120', '100', 20, '+20.00%', 'positive'],
    ['100', '100', 0, '+0.00%', 'negative'],
    ['100', '0', 0, '+0.00%', 'negative'],
  ])(
    'formats %s against %s with decimal arithmetic',
    (markPx, prevDayPx, change, text, tone) => {
      const ctx = { markPx, prevDayPx };
      const quote = getPerpTokenSelectorNativeQuote(ctx);
      expect(quote?.change24hPercent).toBe(change);
      expect(quote?.change24hPercent).toBe(
        formatAssetCtx(ctx as IWsActiveAssetCtx['ctx']).change24hPercent,
      );
      expect(
        buildPerpTokenSelectorNativeRow({
          input: perpInput,
          quote,
          isFavorite: false,
          presentation,
        }).trailing?.[0],
      ).toMatchObject({ secondary: text, secondaryTone: tone });
    },
  );

  it('preserves empty quotes and price subscript segments', () => {
    const getRow = createPerpTokenSelectorRowCache(presentation);
    expect(getRow(perpInput, {}, false).trailing?.[0]).toMatchObject({
      primary: '--',
      secondary: '',
    });
    expect(
      getRow(perpInput, { markPx: '123.4567' }, false).trailing?.[0],
    ).toMatchObject({ primary: '123.46' });
    expect(
      getRow(perpInput, { markPx: '0.000000123' }, false).trailing?.[0],
    ).toMatchObject({
      primaryTextSegments: expect.arrayContaining([
        { text: '6', style: 'subscript' },
      ]),
    });
  });
});

it('scales native token rows on narrow Android screens', () => {
  jest.isolateModules(() => {
    // Jest maps the scale module to the identity functions in componentsMock.
    jest.doMock('@onekeyhq/components/src/utils/scale', () => ({
      fs: (value: number) => Math.round(value * 0.9),
      s: (value: number) => Math.round(value * 0.9 * 2) / 2,
    }));
    const rows = jest.requireActual<
      typeof import('./perpTokenSelectorNativeRows')
    >('./perpTokenSelectorNativeRows');
    const row = rows.buildPerpTokenSelectorNativeRow({
      input: perpInput,
      quote: undefined,
      isFavorite: false,
      presentation,
    });
    expect(row.height).toBe(54);
    expect(row.style).toMatchObject({
      horizontalPadding: 18,
      verticalPadding: 9,
      leadingActionSize: 18,
      image: { width: 36, height: 36, cornerRadius: 18 },
      title: { fontSize: 13, lineHeight: 18 },
      subtitle: { fontSize: 11, lineHeight: 14 },
      badge: { fontSize: 9, lineHeight: 14 },
      value: { fontSize: 13, lineHeight: 18 },
      valueSecondary: { fontSize: 11, lineHeight: 14 },
    });
    expect(row.leading).toMatchObject({
      image: { width: 36, height: 36 },
      fallbackIcon: { size: 25 },
    });
  });
  jest.dontMock('@onekeyhq/components/src/utils/scale');
});
