/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';

// The catalog the list reads for the networks picked
const mockFilteredCatalog = {
  current: {
    rows: [] as unknown[],
    isLoading: false,
    failed: false,
    retry: jest.fn(async () => undefined),
  },
};

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    ref,
    testID,
    display,
    position,
  }: {
    children?: ReactNode;
    ref?: ComponentProps<'div'>['ref'];
    testID?: string;
    display?: string;
    position?: string;
  }) => (
    <div
      ref={ref}
      data-testid={testID}
      data-position={position}
      hidden={display === 'none'}
    >
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    View: Box,
    SizableText: Box,
    // A part of a row still loading
    Skeleton: () => <div data-testid="earn-loading-part" />,
    Icon: () => null,
    SearchBar: ({
      value,
      onChangeText,
    }: {
      value: string;
      onChangeText: (value: string) => void;
    }) => (
      <input
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: jest.requireMock<{
    Stack: typeof import('@onekeyhq/components').Stack;
  }>('@onekeyhq/components').Stack,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
  useIsEarnDesktopDesign: () => true,
  useIsEarnWindowColumns: () => true,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatarGroup: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/NumberSizeableTextWrapper',
  () =>
    ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      testID ? <span data-testid={testID}>{children}</span> : null,
);
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector',
  () => ({}),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock('../../earnUtils', () => ({}));
jest.mock('../../hooks/useEarnAllProtocols', () => ({
  useEarnAllProtocols: () => ({ providers: [], isSettled: true }),
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({}));
jest.mock('../AprText', () => ({ AprText: () => null }));
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: ({
    onSelectionChange,
  }: {
    onSelectionChange: (networkIds: string[]) => void;
  }) => (
    <button
      type="button"
      data-testid="pick-network"
      onClick={() => onSelectionChange(['evm--1'])}
    >
      network
    </button>
  ),
}));
jest.mock('../EarnListEmptyState', () => ({
  EarnEmptyPlaceholder: () => null,
  EarnListEmptyState: ({ isFiltered }: { isFiltered?: boolean }) => (
    <div
      data-testid="earn-list-empty"
      data-filtered={String(Boolean(isFiltered))}
    />
  ),
  // What a search that found nothing is shown in
  EarnEmptyFrame: ({
    kind,
    title,
    action,
  }: {
    kind?: string;
    title: string;
    action?: { testID?: string; label: string; onPress?: () => void };
  }) => (
    <div data-testid="earn-search-empty" data-kind={kind}>
      {title}
      {action ? (
        <button
          type="button"
          data-testid={action.testID}
          onClick={action.onPress}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({
    testID,
    title,
    onRetry,
  }: {
    testID?: string;
    title?: string;
    onRetry: () => Promise<void>;
  }) => (
    <button
      type="button"
      data-testid={testID}
      data-title={title ?? 'its own'}
      onClick={() => {
        void onRetry();
      }}
    >
      retry
    </button>
  ),
}));
jest.mock('./EarnDesktopPillScroller', () => ({
  EarnDesktopPillScroller: jest.requireMock<{
    Stack: typeof import('@onekeyhq/components').Stack;
  }>('@onekeyhq/components').Stack,
}));
jest.mock('./EarnDesktopSortLabel', () => ({
  EarnDesktopSortLabel: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));
jest.mock('./earnDesktopWarm', () => ({}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('./useDesktopCatalog', () => ({
  useDesktopCatalog: ({ enabled }: { enabled: boolean }) =>
    enabled
      ? mockFilteredCatalog.current
      : { rows: [], isLoading: false, failed: false, retry: jest.fn() },
}));
jest.mock('./useEarnPageAvailableAssets', () => ({
  useEarnStableAssetList: () => ({
    stableSymbols: new Set(['USDC']),
    isStableListIn: true,
  }),
}));
jest.mock('./useTokenOfferProtocols', () => ({}));

const props: ComponentProps<typeof EarnDesktopEarnTab> = {
  trendingAssets: ['ETH', 'USDC'].map((symbol) => ({
    symbol,
    name: symbol,
    logoURI: '',
    apr: '1',
    aprWithoutFee: '1',
    tags: [],
    rewardUnit: '',
    protocols: [],
  })),
  fixedRateAssets: [],
  catalogStates: { all: 'ready', trending: 'ready', fixedIncome: 'ready' },
  onRetryCatalog: jest.fn(async () => undefined),
  isRetryingCatalog: false,
  deposits: {
    byToken: new Map(),
    byPosition: new Map(),
    byProtocolToken: new Map(),
  },
  lendingOffers: new Map(),
  walletHoldings: new Map(),
  accountScope: 'first',
  accountRankReady: true,
  accountMarketsSettled: true,
  showWalletColumn: false,
  isWalletKnown: false,
};
const deposits = { ...props.deposits, byToken: new Map([['usdc', 10]]) };
const getRows = () => screen.getAllByTestId(/^earn-desktop-row-earn:/);

const animated: HTMLElement[] = [];
const originalAnimate = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'animate',
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement) {
      animated.push(this);
    },
  });
});
beforeEach(() => {
  animated.length = 0;
});
afterAll(() => {
  if (originalAnimate)
    Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
  else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

it('keeps the catalog order until account ranking is ready', () => {
  const view = render(
    <EarnDesktopEarnTab {...props} accountRankReady={false} />,
  );
  const [eth, usdc] = getRows();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      deposits={deposits}
      accountRankReady={false}
    />,
  );
  const rows = getRows();
  expect(rows).toHaveLength(2);
  expect(rows[0]).toBe(eth);
  expect(rows[1]).toBe(usdc);
});

it('switches asset categories without fading the entire list', () => {
  const view = render(<EarnDesktopEarnTab {...props} />);
  const [eth, usdc] = getRows();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      categoryRequest={{ category: 'stable', at: 1 }}
    />,
  );
  expect(eth.closest('[hidden]')).toBeTruthy();
  expect(usdc.closest('[hidden]')).toBeNull();
  view.rerender(
    <EarnDesktopEarnTab
      {...props}
      categoryRequest={{ category: 'all', at: 2 }}
    />,
  );
  expect(eth.closest('[hidden]')).toBeNull();
  expect(animated).toHaveLength(0);
});

it('keeps painted rows through a background ranking change and fades a user search', () => {
  const view = render(<EarnDesktopEarnTab {...props} />);
  const [eth, usdc] = getRows();
  expect(eth.dataset.testid).toBe('earn-desktop-row-earn:ETH');
  expect(usdc.dataset.testid).toBe('earn-desktop-row-earn:USDC');
  view.rerender(<EarnDesktopEarnTab {...props} deposits={deposits} />);
  const ranked = getRows();
  expect(ranked).toHaveLength(2);
  expect(ranked[0]).toBe(usdc);
  expect(ranked[1]).toBe(eth);
  expect(animated).toHaveLength(0);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'USDC' },
  });
  expect(eth.closest('[hidden]')).toBeTruthy();
  expect(usdc.closest('[hidden]')).toBeNull();
  expect(animated).toHaveLength(1);
  expect(animated[0].contains(usdc)).toBe(true);
});

it('pins the asset and network labels above the token rows', () => {
  render(<EarnDesktopEarnTab {...props} />);
  const header = screen.getByTestId('earn-desktop-earn-header');
  // Sticks to the top of the page once scrolled past (HOME-21)
  expect(header.dataset.position).toBe('sticky');
  expect(header.textContent).toContain('global.network');
  expect(header.textContent).toContain('global.asset');
});

it('keeps the header over an empty list, the empty state where the rows go', () => {
  render(
    <EarnDesktopEarnTab {...props} trendingAssets={[]} fixedRateAssets={[]} />,
  );
  expect(screen.getByTestId('earn-desktop-earn-header')).toBeTruthy();
  const empty = screen.getByTestId('earn-list-empty');
  expect(empty.dataset.filtered).toBe('false');
  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'z' } });
  fireEvent.change(search, { target: { value: 'zz' } });
  expect(screen.getByTestId('earn-list-empty')).toBe(empty);
  expect(animated).toHaveLength(0);
  // Grey rows are for a list still on its way
  expect(screen.queryAllByTestId('earn-loading-part')).toHaveLength(0);
});

it('draws its grey rows only while the list is on its way', () => {
  render(
    <EarnDesktopEarnTab
      {...props}
      trendingAssets={[]}
      fixedRateAssets={[]}
      catalogStates={{
        all: 'loading',
        trending: 'loading',
        fixedIncome: 'loading',
      }}
    />,
  );
  expect(screen.getAllByTestId('earn-loading-part').length).toBeGreaterThan(0);
  expect(screen.queryByTestId('earn-list-empty')).toBeNull();
  expect(screen.queryByTestId('earn-tokens-retry')).toBeNull();
});

it('keeps a miss outside the preceding search fade when typing quickly', () => {
  render(<EarnDesktopEarnTab {...props} />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'us' } });
  expect(animated).toHaveLength(1);
  fireEvent.change(input, { target: { value: 'uszz' } });
  const miss = screen.getByTestId('earn-search-empty');
  expect(animated.some((element) => element.contains(miss))).toBe(false);
});

// OK-69504: the miss drew three of the list's rows as grey outlines over its
// line, which read as a search still running
it('shows a search that found nothing as its line and the way back, with no grey rows, and the list again once cleared', () => {
  render(<EarnDesktopEarnTab {...props} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'usd.ai' },
  });
  const miss = screen.getByTestId('earn-search-empty');
  expect(miss.dataset.kind).toBe('miss');
  expect(miss.textContent).toContain(
    ETranslations.global_search_no_results_title,
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'usd.ai-more-letters' },
  });
  expect(screen.getByTestId('earn-search-empty')).toBe(miss);
  expect(animated).toHaveLength(0);
  expect(screen.queryAllByTestId('earn-loading-part')).toHaveLength(0);
  expect(screen.queryAllByTestId(/^earn-desktop-row-earn:/)).toHaveLength(0);
  // What the list is filtered with stays over the miss
  expect(screen.getByTestId('earn-desktop-earn-header')).toBeTruthy();
  expect(screen.getByRole('textbox')).toBeTruthy();
  fireEvent.click(screen.getByTestId('earn-desktop-earn-clear-search'));
  expect(screen.queryByTestId('earn-search-empty')).toBeNull();
  expect(getRows()).toHaveLength(2);
});

// OK-69806: the failed list drew its rows as grey outlines over a second
// Retry, worded unlike the page's other failed reads
it('says a token list that could not be read under its header, in the line every failed read has, with Retry', () => {
  const onRetryCatalog = jest.fn(async () => undefined);
  render(
    <EarnDesktopEarnTab
      {...props}
      trendingAssets={[]}
      fixedRateAssets={[]}
      catalogStates={{
        all: 'unavailable',
        trending: 'unavailable',
        fixedIncome: 'unavailable',
      }}
      onRetryCatalog={onRetryCatalog}
    />,
  );
  expect(screen.getByTestId('earn-desktop-earn-header')).toBeTruthy();
  const retry = screen.getByTestId('earn-tokens-retry');
  expect(retry.dataset.title).toBe('its own');
  // An error is no empty list, and no list on its way
  expect(screen.queryByTestId('earn-list-empty')).toBeNull();
  expect(screen.queryAllByTestId('earn-loading-part')).toHaveLength(0);
  fireEvent.click(retry);
  expect(onRetryCatalog).toHaveBeenCalledTimes(1);
});

// With a network picked the list reads that network's catalog alone. The
// whole catalog failing (a refresh, say) was said nowhere then: the line over
// the tabs leaves it to this list, and this list's Retry read only its own
describe('a network picked while the whole catalog could not be read', () => {
  const failedCatalog = {
    catalogRows: [],
    catalogStates: {
      all: 'unavailable',
      trending: 'unavailable',
      fixedIncome: 'unavailable',
    } as const,
  };
  beforeEach(() => {
    mockFilteredCatalog.current = {
      rows: [],
      isLoading: false,
      failed: false,
      retry: jest.fn(async () => undefined),
    };
  });

  it('still says it, and Retry reads the whole catalog again', () => {
    const onRetryCatalog = jest.fn(async () => undefined);
    render(
      <EarnDesktopEarnTab
        {...props}
        {...failedCatalog}
        onRetryCatalog={onRetryCatalog}
      />,
    );
    fireEvent.click(screen.getByTestId('pick-network'));
    fireEvent.click(screen.getByTestId('earn-tokens-retry'));
    expect(onRetryCatalog).toHaveBeenCalledTimes(1);
    expect(mockFilteredCatalog.current.retry).not.toHaveBeenCalled();
    expect(screen.queryByTestId('earn-list-empty')).toBeNull();
  });

  it("reads both again when the network's catalog failed too", () => {
    mockFilteredCatalog.current.failed = true;
    const onRetryCatalog = jest.fn(async () => undefined);
    render(
      <EarnDesktopEarnTab
        {...props}
        {...failedCatalog}
        onRetryCatalog={onRetryCatalog}
      />,
    );
    fireEvent.click(screen.getByTestId('pick-network'));
    fireEvent.click(screen.getByTestId('earn-tokens-retry'));
    expect(onRetryCatalog).toHaveBeenCalledTimes(1);
    expect(mockFilteredCatalog.current.retry).toHaveBeenCalledTimes(1);
  });

  // Retry turned the line into "nothing found" with Reset while the whole
  // catalog was read again, as if the network picked had no token
  it('shows the list on its way while the whole catalog is read again', () => {
    const view = render(<EarnDesktopEarnTab {...props} {...failedCatalog} />);
    fireEvent.click(screen.getByTestId('pick-network'));
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        {...failedCatalog}
        catalogStates={{
          all: 'loading',
          trending: 'loading',
          fixedIncome: 'loading',
        }}
        isRetryingCatalog
      />,
    );
    expect(screen.queryByTestId('earn-list-empty')).toBeNull();
    expect(screen.queryAllByTestId('earn-loading-part').length).toBeGreaterThan(
      0,
    );

    // In, with nothing on that network: now it is empty
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        {...failedCatalog}
        catalogStates={props.catalogStates}
      />,
    );
    expect(screen.getByTestId('earn-list-empty')).toBeTruthy();
    expect(screen.queryAllByTestId('earn-loading-part')).toHaveLength(0);
  });

  it("reads only the network's catalog again when the whole one is in", () => {
    mockFilteredCatalog.current.failed = true;
    const onRetryCatalog = jest.fn(async () => undefined);
    render(
      <EarnDesktopEarnTab
        {...props}
        catalogRows={[]}
        onRetryCatalog={onRetryCatalog}
      />,
    );
    fireEvent.click(screen.getByTestId('pick-network'));
    fireEvent.click(screen.getByTestId('earn-tokens-retry'));
    expect(mockFilteredCatalog.current.retry).toHaveBeenCalledTimes(1);
    expect(onRetryCatalog).not.toHaveBeenCalled();
  });
});

// QA 069: rows with a balance beside rows without one read as a list half
// loaded; a wallet with none on a network, as a column that never came
it('says none of a token as a quiet 0 once the balances are read, and nothing before', () => {
  const { rerender } = render(
    <EarnDesktopEarnTab {...props} showWalletColumn isWalletKnown={false} />,
  );
  expect(screen.queryAllByTestId('earn-desktop-wallet-none')).toHaveLength(0);
  rerender(<EarnDesktopEarnTab {...props} showWalletColumn isWalletKnown />);
  expect(
    screen
      .getAllByTestId('earn-desktop-wallet-none')
      .map((node) => node.textContent),
  ).toEqual(['0', '0']);
  // A token the wallet holds shows its balance, not the 0
  rerender(
    <EarnDesktopEarnTab
      {...props}
      showWalletColumn
      isWalletKnown
      walletHoldings={
        new Map([
          ['usdc', { amount: '12', fiatValueUsd: '12' }],
        ]) as typeof props.walletHoldings
      }
    />,
  );
  expect(screen.getAllByTestId('earn-desktop-wallet-none')).toHaveLength(1);
});

it('slices large token lists across short batches on cold start and mounts all rows immediately on search', () => {
  jest.useFakeTimers();
  try {
    const manyAssets = Array.from({ length: 25 }, (_, i) => ({
      symbol: `TOK${i}`,
      name: `Token ${i}`,
      logoURI: '',
      apr: '1',
      aprWithoutFee: '1',
      tags: [],
      rewardUnit: '',
      protocols: [],
    }));
    const { unmount } = render(
      <EarnDesktopEarnTab {...props} trendingAssets={manyAssets} />,
    );
    expect(screen.getByTestId('earn-desktop-row-earn:TOK0')).toBeTruthy();
    expect(screen.getByTestId('earn-desktop-row-earn:TOK11')).toBeTruthy();
    expect(screen.queryByTestId('earn-desktop-row-earn:TOK12')).toBeNull();
    expect(
      screen.getByTestId('earn-desktop-unmounted-rows-spacer'),
    ).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(screen.getByTestId('earn-desktop-row-earn:TOK21')).toBeTruthy();
    expect(screen.queryByTestId('earn-desktop-row-earn:TOK24')).toBeNull();
    // The rows still to mount are past the first twenty: no room for them
    expect(
      screen.queryByTestId('earn-desktop-unmounted-rows-spacer'),
    ).toBeNull();

    act(() => {
      jest.advanceTimersByTime(16);
    });
    expect(screen.getByTestId('earn-desktop-row-earn:TOK24')).toBeTruthy();
    unmount();

    // Searching before batches finish mounts the full list synchronously
    render(<EarnDesktopEarnTab {...props} trendingAssets={manyAssets} />);
    expect(screen.queryByTestId('earn-desktop-row-earn:TOK24')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'TOK24' },
    });
    expect(screen.getByTestId('earn-desktop-row-earn:TOK24')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});
