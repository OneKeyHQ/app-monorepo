/** @jest-environment jsdom */

import type { ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { toAssetId } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import type {
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import {
  PerpChartTokenSelector,
  getPerpChartTokenItems,
  loadPerpChartTokenUniverse,
} from './PerpChartTokenSelector';

import type { IPerpChartTokenUniverse } from './PerpChartTokenSelector';

type IMockStackProps = {
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  testID?: string;
  role?: string;
  'aria-selected'?: boolean;
};
let mockPopover: { onOpenChange: (open: boolean) => void } | undefined;
const mockScrollTo = jest.fn();
const mockSelectToken = jest.fn();
// T0 to T59 on the main dex, T0 trading the most.
const mockPickerUniverse = {
  perpsByDex: [
    Array.from({ length: 60 }, (_, index) => ({
      name: `T${index}`,
      assetId: index,
    })),
  ],
  spot: [],
  spotAssetCtxs: {},
};
const mockPickerCtxs = [
  Array.from({ length: 60 }, (_, index) => ({ dayNtlVlm: String(60 - index) })),
];
// The volumes the page holds, and newer ones the background fetches.
const mockCachedSpotCtxs = { '@1': { markPx: '1', dayNtlVlm: '10' } };
const mockGetRecentSpotAssetCtxsMap = jest.fn(async (_params: unknown) => ({
  '@1': { markPx: '1', dayNtlVlm: '1500' },
}));

jest.mock('@onekeyhq/components', () => {
  const { useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const Stack = ({
    children,
    ref,
    testID,
    role,
    'aria-selected': selected,
  }: IMockStackProps) => (
    <div ref={ref} data-testid={testID} role={role} aria-selected={selected}>
      {children}
    </div>
  );
  return {
    Divider: () => null,
    Icon: () => null,
    Spinner: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => children,
    XStack: Stack,
    YStack: Stack,
    ScrollView: ({
      children,
      ref,
    }: {
      children?: ReactNode;
      ref?: Ref<{ scrollTo: typeof mockScrollTo }>;
    }) => {
      useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
      return <div>{children}</div>;
    },
    SearchBar: ({
      value,
      onSearchTextChange,
      onKeyPress,
      onSubmitEditing,
    }: {
      value: string;
      onSearchTextChange: (text: string) => void;
      onKeyPress: (event: unknown) => void;
      onSubmitEditing: () => void;
    }) => (
      <input
        data-testid="search"
        value={value}
        onChange={(event) => onSearchTextChange(event.target.value)}
        onKeyDown={(event) =>
          event.key === 'Enter' ? onSubmitEditing() : onKeyPress(event)
        }
      />
    ),
    Popover: (props: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => {
      mockPopover = props;
      return (
        <>
          {props.renderTrigger}
          {props.open ? props.renderContent : null}
        </>
      );
    },
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingUniverse: async () => ({ universesByDex: [] }),
      getSpotMeta: async () => ({ tokens: [], universes: [] }),
      getTokenSearchAliases: async () => undefined,
      getRecentSpotAssetCtxsMap: (params: unknown) =>
        mockGetRecentSpotAssetCtxsMap(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: mockPickerUniverse }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsAllAssetCtxsAtom: () => [{ assetCtxsByDex: mockPickerCtxs }],
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  spotAssetCtxsMapAtom: { get: async () => mockCachedSpotCtxs },
  usePerpTokenFavoritesPersistAtom: () => [{ favorites: [] }],
  useSpotTokenFavoritesPersistAtom: () => [{ favorites: [] }],
  usePerpsFavoritesOrderPersistAtom: () => [{ sequence: [] }],
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

function perp(name: string, assetId: number, isDelisted?: boolean) {
  return { name, assetId, isDelisted } as IPerpsUniverse;
}

function spot(name: string, baseName: string) {
  return { name, baseName, quoteName: 'USDC' } as ISpotUniverse;
}

function volumes(...values: number[]) {
  return values.map((dayNtlVlm) => ({
    dayNtlVlm: String(dayNtlVlm),
  })) as IPerpsAssetCtx[];
}

const universe: IPerpChartTokenUniverse = {
  perpsByDex: [
    [
      perp('BTC', 0),
      perp('ETH', 1),
      perp('SOL', 2),
      perp('OLD', 3, true),
      perp('SOPH', 4),
      perp('THE', 5),
    ],
    [
      perp('xyz:SOXL', toAssetId({ dexIndex: 1, index: 0 })),
      perp('xyz:NVDA', toAssetId({ dexIndex: 1, index: 1 })),
    ],
  ],
  spot: [spot('@1', 'SOLV'), spot('PURR/USDC', 'PURR')],
  spotAssetCtxs: {},
  aliases: { BTC: { aliases: ['bitcoin'] } },
};

// The delisted OLD trades the most, so it would lead if it were listed.
const assetCtxsByDex = [volumes(100, 80, 10, 1000, 1, 2), volumes(50, 60)];

function labels({
  query = '',
  perpFavorites = [],
  spotFavorites = [],
  ctxs = assetCtxsByDex,
  spotAssetCtxs = universe.spotAssetCtxs,
  favoritesOrder = [],
}: {
  query?: string;
  perpFavorites?: string[];
  spotFavorites?: string[];
  ctxs?: IPerpsAssetCtx[][];
  spotAssetCtxs?: IPerpChartTokenUniverse['spotAssetCtxs'];
  favoritesOrder?: { mode: 'perp' | 'spot'; coinName: string }[];
}) {
  return getPerpChartTokenItems({
    universe: { ...universe, spotAssetCtxs },
    assetCtxsByDex: ctxs,
    query,
    perpFavorites,
    spotFavorites,
    favoritesOrder,
  }).map((item) => item.label);
}

it('lists the favorites in the favorites bar order, then the perps by 24h volume', () => {
  expect(
    labels({
      // GONE is no longer listed, and a favorite is not listed twice.
      perpFavorites: ['SOL', 'GONE'],
      spotFavorites: ['PURR/USDC'],
      favoritesOrder: [
        { mode: 'spot', coinName: 'PURR/USDC' },
        { mode: 'perp', coinName: 'SOL' },
      ],
    }),
  ).toEqual([
    'PURR/USDC',
    'SOLUSDC',
    'BTCUSDC',
    'ETHUSDC',
    'NVDAUSDC',
    'SOXLUSDC',
    'THEUSDC',
    'SOPHUSDC',
  ]);
});

it('keeps the listing order while no volumes have arrived', () => {
  expect(labels({ ctxs: [] })).toEqual([
    'BTCUSDC',
    'ETHUSDC',
    'SOLUSDC',
    'SOPHUSDC',
    'THEUSDC',
    'SOXLUSDC',
    'NVDAUSDC',
  ]);
});

it('carries what a pick and its row need', () => {
  const [nvda] = getPerpChartTokenItems({
    universe,
    assetCtxsByDex,
    query: 'nvda',
    perpFavorites: [],
    spotFavorites: [],
    favoritesOrder: [],
  });
  expect(nvda).toMatchObject({
    mode: 'perp',
    coin: 'xyz:NVDA',
    label: 'NVDAUSDC',
    dexLabel: 'xyz',
  });
  const [pair] = getPerpChartTokenItems({
    universe,
    assetCtxsByDex,
    query: 'SOLV',
    perpFavorites: [],
    spotFavorites: [],
    favoritesOrder: [],
  });
  expect(pair).toMatchObject({ mode: 'spot', coin: '@1', label: 'SOLV/USDC' });
});

it.each([
  // Prefix matches first; perps by volume, then spot pairs.
  ['so', ['SOXLUSDC', 'SOLUSDC', 'SOPHUSDC', 'SOLV/USDC']],
  ['th', ['THEUSDC', 'ETHUSDC']],
  // The pair as the header shows it.
  [' ETHUSDC ', ['ETHUSDC']],
  // A server alias.
  ['bitcoin', ['BTCUSDC']],
  // A sub-DEX by its prefix.
  ['xyz', ['NVDAUSDC', 'SOXLUSDC']],
  // Neither favorites nor delisted perps join a search on their own.
  ['old', []],
])('matches %j', (query, expected) => {
  expect(labels({ query, perpFavorites: ['SOL'] })).toEqual(expected);
});

it('finds the spot pairs the token selector offers', () => {
  // The first pair trades under the selector's minimum, the second at it.
  const spotAssetCtxs = {
    '@1': { markPx: '1', dayNtlVlm: '999.99' },
    'PURR/USDC': { markPx: '1', dayNtlVlm: '1000' },
  };
  expect(labels({ query: 'solv', spotAssetCtxs })).toEqual([]);
  expect(labels({ query: 'purr', spotAssetCtxs })).toEqual(['PURR/USDC']);
  // The selector lists a favorite whatever it trades.
  expect(
    labels({ query: 'solv', spotAssetCtxs, spotFavorites: ['@1'] }),
  ).toEqual(['SOLV/USDC']);
});

it('finds every spot pair while no spot volume has arrived', () => {
  // Mids alone carry prices only.
  const spotAssetCtxs = { '@1': { markPx: '1' } };
  expect(labels({ query: 'solv', spotAssetCtxs })).toEqual(['SOLV/USDC']);
});

it('stops at 50 rows', () => {
  const many: IPerpChartTokenUniverse = {
    ...universe,
    perpsByDex: [
      Array.from({ length: 80 }, (_, index) => perp(`T${index}`, index)),
    ],
  };
  const items = getPerpChartTokenItems({
    universe: many,
    assetCtxsByDex: [],
    query: 't',
    perpFavorites: [],
    spotFavorites: [],
    favoritesOrder: [],
  });
  expect(items).toHaveLength(50);
  expect(items[0].label).toBe('T0USDC');
});

it('picks perps or spot pairs before it cuts the list at 50 rows', () => {
  const many: IPerpChartTokenUniverse = {
    ...universe,
    perpsByDex: [
      Array.from({ length: 60 }, (_, index) => perp(`T${index}`, index)),
    ],
    spot: [spot('PURR/USDC', 'PURR')],
  };
  // Every perp and the pair match the quote currency.
  const search = (onlyMode?: 'perp' | 'spot', query = 'usdc') =>
    getPerpChartTokenItems({
      universe: many,
      assetCtxsByDex: [],
      query,
      perpFavorites: [],
      spotFavorites: [],
      favoritesOrder: [],
      onlyMode,
    }).map((item) => item.label);
  expect(search('spot', '')).toEqual(['PURR/USDC']);
  expect(search()).toHaveLength(50);
  expect(search()).not.toContain('PURR/USDC');
  expect(search('spot')).toEqual(['PURR/USDC']);
  expect(search('perp')).toHaveLength(50);
  expect(search('perp')).not.toContain('PURR/USDC');
});

it('carries the size decimals that set the price precision', () => {
  const items = getPerpChartTokenItems({
    universe: {
      ...universe,
      perpsByDex: [[{ ...perp('HYPE', 0), szDecimals: 2 }]],
      spot: [{ ...spot('@107', 'HYPE'), baseSzDecimals: 2 }],
    },
    assetCtxsByDex: [],
    query: 'hype',
    perpFavorites: [],
    spotFavorites: [],
    favoritesOrder: [],
  });
  expect(
    items.map(({ coin, mode, szDecimals }) => ({ coin, mode, szDecimals })),
  ).toEqual([
    { coin: 'HYPE', mode: 'perp', szDecimals: 2 },
    { coin: '@107', mode: 'spot', szDecimals: 2 },
  ]);
});

it('reads the spot volumes the page holds, or ones at most a given age', async () => {
  // The split-view picker.
  await expect(loadPerpChartTokenUniverse()).resolves.toMatchObject({
    spotAssetCtxs: mockCachedSpotCtxs,
  });
  expect(mockGetRecentSpotAssetCtxsMap).not.toHaveBeenCalled();
  // The compare dialog.
  await expect(
    loadPerpChartTokenUniverse({ spotVolumeMaxAgeMs: 60_000 }),
  ).resolves.toMatchObject({
    spotAssetCtxs: { '@1': { dayNtlVlm: '1500' } },
  });
  expect(mockGetRecentSpotAssetCtxsMap).toHaveBeenCalledWith({
    maxAgeMs: 60_000,
  });
});

describe('picker', () => {
  // The panel is on T30, far down the default list.
  function openPicker() {
    render(
      <PerpChartTokenSelector
        coin="T30"
        display={{ label: 'T30USDC', tokenImageUris: [] }}
        onSelectToken={mockSelectToken}
        testID="picker"
      />,
    );
    act(() => mockPopover?.onOpenChange(true));
  }

  function activeRow() {
    return screen
      .getAllByRole('option')
      .findIndex((row) => row.getAttribute('aria-selected') === 'true');
  }

  function search(text: string) {
    fireEvent.change(screen.getByTestId('search'), {
      target: { value: text },
    });
  }

  beforeAll(() => {
    // jsdom has no scrolling; the keyboard path scrolls rows into view.
    Element.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    mockScrollTo.mockClear();
    mockSelectToken.mockClear();
  });

  it('shows the first result of a query, not the scroll it opened with', () => {
    openPicker();
    // Opens on the panel's token, mid-list.
    expect(activeRow()).toBe(30);
    expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 832, animated: false });

    // A query keeping the same rows in the same order: the list must go back
    // to the top, or Enter picks a row out of view.
    search('usdc');
    expect(activeRow()).toBe(0);
    expect(mockScrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false });

    fireEvent.keyDown(screen.getByTestId('search'), { key: 'Enter' });
    expect(mockSelectToken).toHaveBeenCalledWith({ mode: 'perp', coin: 'T0' });
  });

  it('starts every edit of the query from its first result', () => {
    openPicker();
    search('t1');
    for (let i = 0; i < 3; i += 1) {
      fireEvent.keyDown(screen.getByTestId('search'), { key: 'ArrowDown' });
    }
    expect(activeRow()).toBe(3);

    // Back to the earlier query: its old row must not come back.
    search('t');
    search('t1');
    expect(activeRow()).toBe(0);
  });
});

it('lists every perp but only the spot pairs the token selector offers in the compare catalog and search', () => {
  // @1 and @2 trade under the selector's minimum, but @2 is a favorite;
  // PURR trades above it.
  const catalog = {
    ...universe,
    perpsByDex: [
      [
        ...Array.from({ length: 65 }, (_, index) => perp(`T${index}`, index)),
        perp('OLD', 65, true),
      ],
    ],
    spot: [...universe.spot, spot('@2', 'HFUN')],
  };
  const spotAssetCtxs = {
    '@1': { markPx: '1', dayNtlVlm: '10' },
    'PURR/USDC': { markPx: '1', dayNtlVlm: '2000' },
    '@2': { markPx: '1', dayNtlVlm: '5' },
  };
  const list = (
    query: string,
    onlyMode?: 'spot' | 'perp',
    ctxs: IPerpChartTokenUniverse['spotAssetCtxs'] = spotAssetCtxs,
  ) =>
    getPerpChartTokenItems({
      universe: { ...catalog, spotAssetCtxs: ctxs },
      query,
      onlyMode,
      fullCatalog: true,
      assetCtxsByDex: [],
      perpFavorites: ['T64'],
      spotFavorites: ['@2'],
      favoritesOrder: [],
    }).map((item) => item.coin);
  // The 65 listed perps, PURR and the favorite @2, past the picker's 50 rows.
  expect(new Set(list('')).size).toBe(67);
  expect(list('')).toHaveLength(67);
  expect(list('')).not.toContain('OLD');
  expect(list('')).not.toContain('@1');
  expect(list('', 'spot')).toEqual(['@2', 'PURR/USDC']);
  expect(list('usdc')).toHaveLength(67);
  expect(list('usdc')).not.toContain('@1');
  expect(list('solv', 'spot')).toEqual([]);
  expect(list('hfun', 'spot')).toEqual(['@2']);
  // Every pair while no spot volume has arrived, as in the selector.
  expect(list('', 'spot', {})).toEqual(['@2', '@1', 'PURR/USDC']);
  expect(list('solv', 'spot', {})).toEqual(['@1']);
});
