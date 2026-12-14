/** @jest-environment jsdom */

import type { ReactNode, Ref } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import { usePerpsChartCompareSymbolProvider } from '../../hooks/usePerpsChartCompareSymbolProvider';

import {
  PerpChartTokenSelector,
  addLatePerpChartSpotItems,
} from './PerpChartTokenSelector';

import type {
  IPerpChartTokenItem,
  IPerpChartTokenUniverse,
} from './PerpChartTokenSelector';

type ISpotVolumes = IPerpChartTokenUniverse['spotAssetCtxs'];
type IMockStackProps = {
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  testID?: string;
  role?: string;
  'aria-selected'?: boolean;
  h?: unknown;
};

let mockPopover: { onOpenChange: (open: boolean) => void } | undefined;
const mockSelectToken = jest.fn();
// PURR and SPUR match `pur`, only PURR from its start.
const mockPerps = ['PURR', 'SPUR', 'BTC', 'ETH'].map(
  (name, assetId) => ({ name, assetId }) as IPerpsUniverse,
);
// By 24h volume, in the order above.
const mockPerpCtxs = [
  mockPerps.map((_, index) => ({ dayNtlVlm: String(400 - index * 100) })),
];
const mockPairs = [
  { name: '@1', baseName: 'PURR', quoteName: 'USDC' },
  { name: '@2', baseName: 'HFUN', quoteName: 'USDC' },
  { name: '@3', baseName: 'PURR', quoteName: 'USDH' },
] as ISpotUniverse[];
// The volumes the page holds: only the second pair trades the selector's
// minimum.
const mockCachedVolumes: ISpotVolumes = {
  '@1': { markPx: '1', dayNtlVlm: '10' },
  '@2': { markPx: '1', dayNtlVlm: '2000' },
  '@3': { markPx: '1', dayNtlVlm: '0' },
};
// A minute later the PURR pairs trade it and the second pair no longer does.
const newerVolumes: ISpotVolumes = {
  '@1': { markPx: '1', dayNtlVlm: '1500' },
  '@2': { markPx: '1', dayNtlVlm: '5' },
  '@3': { markPx: '1', dayNtlVlm: '1200' },
};
let mockSpotFavorites: string[] = [];
const mockGetRecentSpotAssetCtxsMap = jest.fn<
  Promise<ISpotVolumes>,
  [unknown]
>();
const mockDefer = {
  resolve: () => undefined,
  reset: () => undefined,
  promise: Promise.resolve(null),
};
const mockLogError = jest.fn<void, [string]>();

jest.mock('@onekeyhq/components', () => {
  const Stack = ({
    children,
    ref,
    testID,
    role,
    'aria-selected': selected,
    h,
  }: IMockStackProps) => (
    <div
      ref={ref}
      data-testid={testID}
      role={role}
      aria-selected={selected}
      data-height={typeof h === 'number' ? h : undefined}
    >
      {children}
    </div>
  );
  return {
    // For `usePromiseResult`, which runs as in the app.
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: () => mockDefer,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    Divider: () => null,
    Icon: () => null,
    Spinner: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => children,
    XStack: Stack,
    YStack: Stack,
    ScrollView: ({ children }: { children?: ReactNode }) => (
      <div>{children}</div>
    ),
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
      getTradingUniverse: async () => ({ universesByDex: [mockPerps] }),
      getSpotMeta: async () => ({ tokens: [], universes: mockPairs }),
      getTokenSearchAliases: async () => undefined,
      getRecentSpotAssetCtxsMap: (params: unknown) =>
        mockGetRecentSpotAssetCtxsMap(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/TradingModeBadge', () => ({
  TradingModeBadge: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  getTradingViewNativeSourceKey: ({ coin }: { coin: string }) =>
    `hyperliquid:mainnet:${coin}`,
}));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => ({
  __esModule: true,
  default: () => undefined,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsAllAssetCtxsAtom: () => [{ assetCtxsByDex: mockPerpCtxs }],
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  spotAssetCtxsMapAtom: { get: async () => mockCachedVolumes },
  usePerpTokenFavoritesPersistAtom: () => [{ favorites: [] }],
  useSpotTokenFavoritesPersistAtom: () => [{ favorites: mockSpotFavorites }],
  usePerpsFavoritesOrderPersistAtom: () => [{ sequence: [] }],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

// Until everything already settled has been handled and rendered.
function settle() {
  return act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve);
    });
  });
}

// The panel shows BTC. With the trigger 68 px from the bottom of the window
// there is no room for three rows below it, so the list opens upwards.
async function openPicker({ upwards = false } = {}) {
  const triggerTop = upwards ? window.innerHeight - 68 : 0;
  const view = render(
    <PerpChartTokenSelector
      coin="BTC"
      display={{ label: 'BTCUSDC', tokenImageUris: [] }}
      onSelectToken={mockSelectToken}
      testID="picker"
    />,
  );
  jest
    .spyOn(screen.getByTestId('picker'), 'getBoundingClientRect')
    .mockReturnValue({ top: triggerTop } as DOMRect);
  act(() => mockPopover?.onOpenChange(true));
  await settle();
  return view;
}

function search(text: string) {
  fireEvent.change(screen.getByTestId('search'), { target: { value: text } });
}

function rows() {
  return screen.queryAllByRole('option').map((row) => row.textContent);
}

function activeRow() {
  return screen
    .queryAllByRole('option')
    .findIndex((row) => row.getAttribute('aria-selected') === 'true');
}

// The height the picker gives the box around its rows.
function listHeight() {
  const box = screen.getByTestId('search').parentElement?.lastElementChild;
  return Number((box as HTMLElement).dataset.height);
}

// An opening whose fetch of newer volumes answers when the test says.
function holdRefresh() {
  const refresh = Promise.withResolvers<ISpotVolumes>();
  mockGetRecentSpotAssetCtxsMap.mockReturnValueOnce(refresh.promise);
  return {
    answer: async (volumes: ISpotVolumes) => {
      refresh.resolve(volumes);
      await settle();
    },
    fail: async () => {
      refresh.reject(new OneKeyLocalError('Spot contexts unavailable'));
      await settle();
    },
  };
}

beforeAll(() => {
  // jsdom has no scrolling; the keyboard path scrolls rows into view.
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  mockSpotFavorites = [];
  mockSelectToken.mockClear();
  mockLogError.mockClear();
  // Answers at once unless a test holds the fetch.
  mockGetRecentSpotAssetCtxsMap.mockReset().mockResolvedValue(newerVolumes);
});

it('lists at once by the volumes the page holds while newer ones are fetched', async () => {
  // A favorite is listed whatever it trades.
  mockSpotFavorites = ['@1'];
  holdRefresh();
  await openPicker();
  // One request for volumes at most a minute old, not yet answered.
  expect(mockGetRecentSpotAssetCtxsMap.mock.calls).toEqual([
    [{ maxAgeMs: 60_000 }],
  ]);
  expect(rows()).toEqual([
    'PURR/USDC',
    'PURRUSDC',
    'SPURUSDC',
    'BTCUSDC',
    'ETHUSDC',
  ]);
  search('spur');
  expect(rows()).toEqual(['SPURUSDC']);
  search('hfun');
  expect(rows()).toEqual(['HFUN/USDC']);
  // Every query of this opening shares that one request.
  expect(mockGetRecentSpotAssetCtxsMap).toHaveBeenCalledTimes(1);
});

it('adds a pair that has passed the minimum under the rows on screen, which keep their place', async () => {
  const refresh = holdRefresh();
  await openPicker();
  search('pur');
  expect(rows()).toEqual(['PURRUSDC', 'SPURUSDC']);
  fireEvent.keyDown(screen.getByTestId('search'), { key: 'ArrowDown' });
  expect(activeRow()).toBe(1);

  await refresh.answer(newerVolumes);
  // PURR/USDC ranks above the SPUR perp, but that row would move.
  expect(rows()).toEqual(['PURRUSDC', 'SPURUSDC', 'PURR/USDC', 'PURR/USDH']);
  expect(activeRow()).toBe(1);
  expect(listHeight()).toBe(4 * 32 + 8);
  fireEvent.keyDown(screen.getByTestId('search'), { key: 'Enter' });
  expect(mockSelectToken).toHaveBeenCalledWith({ mode: 'perp', coin: 'SPUR' });
});

it('ranks by the newer volumes from the next edit of the query on', async () => {
  const refresh = holdRefresh();
  await openPicker();
  search('hfun');
  await refresh.answer(newerVolumes);
  // No longer trading the minimum, but on screen: it stays.
  expect(rows()).toEqual(['HFUN/USDC']);
  search('hfu');
  expect(rows()).toEqual([]);
  search('pur');
  expect(rows()).toEqual(['PURRUSDC', 'PURR/USDC', 'PURR/USDH', 'SPURUSDC']);
  expect(activeRow()).toBe(0);
});

it('asks for newer volumes once per opening', async () => {
  await openPicker();
  search('pur');
  search('hfun');
  search('');
  expect(mockGetRecentSpotAssetCtxsMap).toHaveBeenCalledTimes(1);
  // Whether an opening fetches is the background's call: it does not while
  // its volumes are under a minute old.
  act(() => mockPopover?.onOpenChange(false));
  act(() => mockPopover?.onOpenChange(true));
  await settle();
  expect(mockGetRecentSpotAssetCtxsMap).toHaveBeenCalledTimes(2);
});

it.each([
  ['downwards', false],
  ['upwards', true],
])(
  'shows the pairs found since as the rows of an empty result that opens %s',
  async (_side, upwards) => {
    const refresh = holdRefresh();
    await openPicker({ upwards });
    search('purr/');
    const empty = ETranslations.perp_token_selector_empty;
    expect(rows()).toEqual([]);
    expect(screen.getByText(empty)).toBeTruthy();
    expect(listHeight()).toBe(32 + 8);

    await refresh.answer(newerVolumes);
    // No row was on screen, so the list takes the height of its rows.
    expect(rows()).toEqual(['PURR/USDC', 'PURR/USDH']);
    expect(screen.queryByText(empty)).toBeNull();
    expect(listHeight()).toBe(2 * 32 + 8);
    expect(activeRow()).toBe(0);
    fireEvent.keyDown(screen.getByTestId('search'), { key: 'Enter' });
    expect(mockSelectToken).toHaveBeenCalledWith({ mode: 'spot', coin: '@1' });
  },
);

it('keeps the height of a list that opens upwards when pairs are added', async () => {
  const refresh = holdRefresh();
  await openPicker({ upwards: true });
  search('pur');
  expect(listHeight()).toBe(2 * 32 + 8);
  await refresh.answer(newerVolumes);
  // Growing at its top would move the two rows; the pairs are scrolled to.
  expect(rows()).toEqual(['PURRUSDC', 'SPURUSDC', 'PURR/USDC', 'PURR/USDH']);
  expect(listHeight()).toBe(2 * 32 + 8);
  // The next edit fits the list to its rows again.
  search('pu');
  expect(listHeight()).toBe(4 * 32 + 8);
});

it.each([
  // What the background answers after a failed or slow fetch.
  ['the cached volumes come back', 'answer'],
  ['the load fails', 'fail'],
] as const)(
  'keeps listing by the volumes the page holds when %s',
  async (_case, outcome) => {
    const refresh = holdRefresh();
    await openPicker();
    search('pur');
    if (outcome === 'answer') {
      await refresh.answer(mockCachedVolumes);
      expect(mockLogError).not.toHaveBeenCalled();
    } else {
      // Left unhandled, the rejection would fail this test by itself.
      await refresh.fail();
      // What failed and the kind of error, without its message.
      expect(mockLogError.mock.calls).toEqual([
        [
          'Chart token search failed to refresh its catalog: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
        ],
      ]);
    }
    expect(rows()).toEqual(['PURRUSDC', 'SPURUSDC']);
    search('hfun');
    expect(rows()).toEqual(['HFUN/USDC']);
    expect(mockGetRecentSpotAssetCtxsMap).toHaveBeenCalledTimes(1);
  },
);

it('asks for volumes of the same maximum age as the compare dialog', async () => {
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  await result.current?.getDefaultSymbols('spot');
  await openPicker();
  expect(mockGetRecentSpotAssetCtxsMap.mock.calls).toEqual([
    [{ maxAgeMs: 60_000 }],
    [{ maxAgeMs: 60_000 }],
  ]);
});

describe('addLatePerpChartSpotItems', () => {
  const row = (
    mode: IPerpChartTokenItem['mode'],
    coin: string,
  ): IPerpChartTokenItem => ({ mode, coin, label: coin, tokenImageUris: [] });
  const coins = (items: IPerpChartTokenItem[]) =>
    items.map((item) => item.coin);
  const perps = (count: number) =>
    Array.from({ length: count }, (_, index) => row('perp', `T${index}`));

  it('keeps the rows on screen in their order and puts the late pairs under the last one', () => {
    const shown = [row('perp', 'PURR'), row('spot', '@2'), row('perp', 'SPUR')];
    // By the newer volumes @2 is gone, and @1 and @3 rank above SPUR.
    const refreshed = [
      row('perp', 'PURR'),
      row('spot', '@1'),
      row('spot', '@3'),
      row('perp', 'SPUR'),
    ];
    expect(coins(addLatePerpChartSpotItems({ shown, refreshed }))).toEqual([
      'PURR',
      '@2',
      'SPUR',
      '@1',
      '@3',
    ]);
  });

  it('adds spot pairs only, and returns the rows on screen when none is late', () => {
    const shown = [row('perp', 'PURR'), row('spot', '@1')];
    // A perp shares no name with a pair, and the cut of 50 can move perps.
    const refreshed = [row('spot', '@1'), row('perp', '@1'), row('perp', 'X')];
    expect(addLatePerpChartSpotItems({ shown, refreshed })).toBe(shown);
  });

  it('stops at 50 rows', () => {
    const late = [row('spot', '@1'), row('spot', '@2'), row('spot', '@3')];
    const almostFull = perps(49);
    expect(
      coins(addLatePerpChartSpotItems({ shown: almostFull, refreshed: late })),
    ).toEqual([...coins(almostFull), '@1']);
    const full = perps(50);
    expect(addLatePerpChartSpotItems({ shown: full, refreshed: late })).toBe(
      full,
    );
  });

  it('shows the late pairs as the rows of an empty result', () => {
    const refreshed = [row('perp', 'X'), row('spot', '@1'), row('spot', '@3')];
    expect(coins(addLatePerpChartSpotItems({ shown: [], refreshed }))).toEqual([
      '@1',
      '@3',
    ]);
  });
});
