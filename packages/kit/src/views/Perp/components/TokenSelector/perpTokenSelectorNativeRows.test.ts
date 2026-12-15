import type { ISpotUniverse } from '@onekeyhq/shared/types/hyperliquid';

import {
  buildPerpTokenSelectorNativeRow,
  buildPerpTokenSelectorNativeSnapshot,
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
    expect(row.title).toBe('ETH');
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

  it('marks a builder-dex perp and a favorite', () => {
    const row = buildPerpTokenSelectorNativeRow({
      input: { ...perpInput, key: 'k', coin: 'xyz:TSLA', maxLeverage: 0 },
      quote: undefined,
      isFavorite: true,
      presentation,
    });
    expect(row.title).toBe('TSLA');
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
