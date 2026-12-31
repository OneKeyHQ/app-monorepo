/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { parseEarnCatalog } from '@onekeyhq/shared/types/earn/desktopCatalog';

import { appendCatalogStrategies, projectCatalog } from './desktopCatalog';
import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';

import type { IEarnDesktopAccountMarket } from './useEarnDesktopHomeData';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    ref,
    testID,
    display,
    position,
    onPress,
    tabIndex,
    onKeyDown,
  }: {
    children?: ReactNode;
    ref?: ComponentProps<'div'>['ref'];
    testID?: string;
    display?: string;
    position?: string;
    onPress?: () => void;
    tabIndex?: number;
    onKeyDown?: ComponentProps<'div'>['onKeyDown'];
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div
      ref={ref}
      data-testid={testID}
      data-position={position}
      hidden={display === 'none'}
      onClick={onPress}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
  return {
    NumberSizeableText: jest.requireActual<
      typeof import('../../../../../../components/src/content/NumberSizeableText')
    >('../../../../../../components/src/content/NumberSizeableText')
      .NumberSizeableText,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    View: Box,
    Button: Box,
    SizableText: Box,
    Skeleton: () => null,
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
// A row that opens on a press and says whether it is open
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    children,
    testID,
    onPress,
    onKeyDown,
    'aria-expanded': expanded,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    onKeyDown?: ComponentProps<'div'>['onKeyDown'];
    'aria-expanded'?: boolean;
  }) => (
    <div
      role="button"
      tabIndex={0}
      data-testid={testID}
      aria-expanded={expanded}
      onClick={onPress}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { count?: number }) =>
      values?.count ? `${id} ${values.count}` : id,
  }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isRuntimeBrowser: true },
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
  useIsEarnDesktopDesign: () => true,
  useIsEarnWindowColumns: () => true,
}));
jest.mock('../../../../../../components/src/primitives/SizeableText', () => ({
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('../../../../../../components/src/utils/getFontSize', () => ({
  getFontSize: () => 14,
  getFontToken: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar/NetworkAvatar', () => ({
  NetworkAvatarGroup: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'btc', symbol: '₿' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
  useCurrencyPersistAtom: () => [
    {
      currencyMap: {
        usd: { unit: '$', value: '1' },
        btc: { unit: '₿', value: '0.00001' },
      },
    },
  ],
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock('../../earnUtils', () => ({}));
jest.mock('../../hooks/useEarnAllProtocols', () => ({
  useEarnAllProtocols: () => ({ providers: [], isSettled: true }),
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => () => undefined,
}));
jest.mock('../AprText', () => ({ AprText: () => null }));
const mockNetworkFilter = { onSelectionChange: (_ids: string[]) => {} };
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: (filter: typeof mockNetworkFilter) => {
    mockNetworkFilter.onSelectionChange = filter.onSelectionChange;
    return null;
  },
}));
jest.mock('../EarnListEmptyState', () => ({
  EarnListEmptyState: () => null,
  EarnEmptyFrame: ({
    action,
  }: {
    action?: { testID?: string; onPress?: () => void };
  }) => <div data-testid={action?.testID ?? 'earn-empty-frame'} />,
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: () => null,
}));
jest.mock('./EarnDesktopPillScroller', () => ({
  EarnDesktopPillScroller: jest.requireMock<{
    Stack: typeof import('@onekeyhq/components').Stack;
  }>('@onekeyhq/components').Stack,
}));
jest.mock('./EarnDesktopSortLabel', () => ({
  EarnDesktopSortLabel: ({ onPress }: { onPress: (sort: string) => void }) => (
    <button type="button" data-testid="sort" onClick={() => onPress('apr')}>
      sort
    </button>
  ),
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: jest.requireActual<
    typeof import('./earnDesktopPressable')
  >('./earnDesktopPressable').buildKeyboardPressProps,
  SurfaceToken: () => null,
  EarnDesktopSurfaceProvider: ({ children }: { children?: ReactNode }) =>
    children,
  usePressableSurface: () => ({}),
}));
jest.mock('./earnDesktopWarm', () => ({}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
// The catalog read for the networks picked
const mockNetworkCatalog = { rows: [] as unknown[] };
jest.mock('./useDesktopCatalog', () => ({
  useDesktopCatalog: ({ enabled }: { enabled: boolean }) => ({
    rows: enabled ? mockNetworkCatalog.rows : [],
    isLoading: false,
    failed: false,
  }),
}));
jest.mock('./useEarnPageAvailableAssets', () => ({
  useEarnStableAssetList: () => ({
    stableSymbols: new Set(['USDC']),
    isStableListIn: true,
  }),
}));
// An open row's offers, read and empty
jest.mock('./useTokenOfferProtocols', () => ({
  useTokenOfferProtocols: () => ({
    protocols: [],
    isLoading: false,
    hasError: false,
    run: async () => undefined,
  }),
}));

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
const getRows = () => screen.getAllByTestId(/^earn-desktop-row-earn:/);
const isOpen = (row: HTMLElement) =>
  row.getAttribute('aria-expanded') === 'true';

// A box across the page between two edges, as getBoundingClientRect gives it
const box = (top: number, bottom: number) => ({
  top,
  bottom,
  height: bottom - top,
  left: 0,
  right: 800,
  width: 800,
  x: 0,
  y: top,
  toJSON: () => ({}),
});

// Where the page has the rows: on screen, or scrolled above it. The list's
// header sits right above them unless placed, and the page's scroller where
// one is placed
type IEdges = readonly [top: number, bottom: number];
const placeRows = (
  top: number,
  spots: { header?: IEdges; scroller?: IEdges } = {},
) =>
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function spot(this: HTMLElement) {
      let edges: IEdges = [top, top + 56];
      if (this.dataset.testid === 'earn-desktop-earn-header') {
        edges = spots.header ?? [top - 48, top];
      } else if (
        this.dataset.testid === 'earn-page-scroller' &&
        spots.scroller
      ) {
        edges = spots.scroller;
      }
      const [y, bottom] = edges;
      return box(y, bottom);
    });
// The page's own scroller, as EarnPageContainer's ScrollView is on web
const PageScroller = ({ children }: { children?: ReactNode }) => (
  <div data-testid="earn-page-scroller" style={{ overflowY: 'auto' }}>
    {children}
  </div>
);

beforeAll(() => {
  // The list's fade-in, which jsdom has no Web Animations for
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: () => undefined,
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('keeps an expanded match painted as earlier results change (OK-70434)', () => {
  const animate = jest.spyOn(HTMLElement.prototype, 'animate');
  const assets = props.trendingAssets.map((asset, index) => ({
    ...asset,
    symbol: index === 0 ? 'SUI' : 'USDai',
    name: index === 0 ? 'SUI' : 'USDai',
  }));
  render(<EarnDesktopEarnTab {...props} trendingAssets={assets} />);
  const search = screen.getByRole('textbox');
  fireEvent.change(search, { target: { value: 'us' } });
  const [sui, match] = getRows();
  fireEvent.click(match);
  expect(isOpen(match)).toBe(true);
  animate.mockClear();

  for (const value of ['u', 'us', 'u', 'us']) {
    fireEvent.change(search, { target: { value } });
    expect(Boolean(sui.closest('[hidden]'))).toBe(value === 'us');
    expect(getRows()[1]).toBe(match);
    expect(match.closest('[hidden]')).toBeNull();
    expect(isOpen(match)).toBe(true);
    expect(animate).not.toHaveBeenCalled();
  }
});

// OK-69081: Compare all, pressed in the window an open row's offer opened,
// came back to the list with that row folded, the list jumping as it folded
describe('Compare all back on the list', () => {
  it('keeps the row it came from open where it is, in the kind asked for', () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [eth, usdc] = getRows();
    fireEvent.click(usdc);
    expect(isOpen(usdc)).toBe(true);

    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(usdc)).toBe(true);
    expect(eth.closest('[hidden]')).toBeTruthy();
    expect(usdc.closest('[hidden]')).toBeNull();
    expect(onShowList).not.toHaveBeenCalled();
  });

  // The page scrolled 400 px down a list taller than it: ETH's row at 300
  // under the pinned header, USDC's right below it until ETH's leaves. The
  // pin's frames run as the test moves the clock
  it('holds the kept row where it was on screen while the rows above it fold', () => {
    jest.useFakeTimers();
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
      { wrapper: PageScroller },
    );
    const [eth, usdc] = getRows();
    let scrollTop = 400;
    const scrollBy = jest.fn(({ top = 0 }: ScrollToOptions) => {
      scrollTop += top;
    });
    Object.defineProperties(screen.getByTestId('earn-page-scroller'), {
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 768 },
      scrollBy: { configurable: true, value: scrollBy },
    });
    const rowAt = (top: number) => box(top - scrollTop, top - scrollTop + 56);
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function spot(this: HTMLElement) {
        if (this.dataset.testid === 'earn-desktop-earn-header') {
          return box(252, 300);
        }
        if (this === eth) return rowAt(700);
        if (this === usdc) return rowAt(eth.closest('[hidden]') ? 700 : 756);
        return box(0, 768);
      });
    fireEvent.click(usdc);
    // The press's own pin, long over when Compare all comes
    act(() => jest.advanceTimersByTime(1000));

    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(eth.closest('[hidden]')).toBeTruthy();
    act(() => jest.advanceTimersByTime(1000));
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({ top: -56, behavior: 'instant' });
    expect(usdc.getBoundingClientRect().top).toBe(356);
    expect(isOpen(usdc)).toBe(true);
    expect(onShowList).not.toHaveBeenCalled();
  });

  it('shows the list when the open row is of another kind', () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [eth] = getRows();
    fireEvent.click(eth);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(eth)).toBe(false);
    expect(onShowList).toHaveBeenCalledTimes(1);
  });

  it('shows the list when the open row was scrolled out of view', () => {
    placeRows(-400);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [, usdc] = getRows();
    fireEvent.click(usdc);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(usdc)).toBe(false);
    expect(onShowList).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'went under the pinned header',
      0,
      { header: [0, 56], scroller: [0, 768] },
    ],
    [
      "is past the page's scroller",
      620,
      { header: [100, 148], scroller: [100, 600] },
    ],
  ] as const)('shows the list when the open row %s', (_case, top, spots) => {
    placeRows(top, spots);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
      { wrapper: PageScroller },
    );
    const [, usdc] = getRows();
    fireEvent.click(usdc);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1, keepsPlace: true }}
      />,
    );
    expect(isOpen(usdc)).toBe(false);
    expect(onShowList).toHaveBeenCalledTimes(1);
  });

  it("leaves a card title's request as it was: the open row folds, the home scrolls", () => {
    placeRows(300);
    const onShowList = jest.fn();
    const view = render(
      <EarnDesktopEarnTab {...props} onShowList={onShowList} />,
    );
    const [, usdc] = getRows();
    fireEvent.click(usdc);
    view.rerender(
      <EarnDesktopEarnTab
        {...props}
        onShowList={onShowList}
        categoryRequest={{ category: 'stable', at: 1 }}
      />,
    );
    expect(isOpen(usdc)).toBe(false);
    expect(onShowList).not.toHaveBeenCalled();
  });
});

const catalogProtocol = {
  kind: 'protocol',
  offerId: 'flex',
  networkId: 'evm--1',
  provider: 'morpho',
  symbol: 'USDG',
  logoURI: '',
  rate: { kind: 'apy', value: '3.1' },
  actions: ['deposit'],
  withdrawal: [{ kind: 'instant' }],
  token: { address: '', decimals: 6 },
  tvlFiatValue: '5.51990539455295382392',
};
function renderCatalog(offers: unknown[], tvlFiatValue: string | null) {
  const { items, currency } = parseEarnCatalog({
    currency: 'usd',
    items: [
      {
        assetId: 'usdg',
        symbol: 'USDG',
        logoURI: '',
        category: 'stable',
        productType: 'flexible',
        rateRange: null,
        tvlFiatValue,
        offers,
      },
    ],
  });
  render(
    <EarnDesktopEarnTab
      {...props}
      catalogRows={[projectCatalog(items[0], new Map(), currency)]}
    />,
  );
  const [row] = getRows();
  fireEvent.click(row);
  return row;
}

it('keeps small nonzero TVL distinct from zero after conversion on both levels (OK-69664)', () => {
  const row = renderCatalog(
    [
      catalogProtocol,
      { ...catalogProtocol, offerId: 'empty', tvlFiatValue: '0' },
      { ...catalogProtocol, offerId: 'large', tvlFiatValue: '111000000' },
      { ...catalogProtocol, offerId: 'boundary', tvlFiatValue: '1000' },
      { ...catalogProtocol, offerId: 'million', tvlFiatValue: '123456789000' },
      { ...catalogProtocol, offerId: 'missing', tvlFiatValue: null },
    ],
    '400',
  );
  expect(row.textContent).toContain('< ₿0.01');
  expect(screen.getByTestId('earn-desktop-offer-flex').textContent).toContain(
    '< ₿0.01',
  );
  expect(screen.getByTestId('earn-desktop-offer-empty').textContent).toContain(
    '₿0.00',
  );
  expect(screen.getByTestId('earn-desktop-offer-large').textContent).toContain(
    '₿1.11K',
  );
  expect(
    screen.getByTestId('earn-desktop-offer-boundary').textContent,
  ).toContain('₿0.01');
  expect(
    screen.getByTestId('earn-desktop-offer-boundary').textContent,
  ).not.toContain('<');
  expect(
    screen.getByTestId('earn-desktop-offer-million').textContent,
  ).toContain('₿1.23M');
  expect(
    screen.getByTestId('earn-desktop-offer-missing').textContent,
  ).not.toContain('₿');
});

it('labels a dated Pendle offer inside a flexible asset without renaming its siblings (OK-69813)', () => {
  const maturityAt = Date.UTC(2027, 2, 25, 12);
  const pendle = {
    ...catalogProtocol,
    provider: 'pendle',
    offerId: 'term',
    vaultName: 'PT-USDG-25MAR2027',
    maturityAt,
  };
  renderCatalog(
    [
      { ...catalogProtocol, vaultName: 'USDG Vault' },
      {
        ...catalogProtocol,
        offerId: 'other',
        vaultName: 'Other Vault',
        maturityAt,
      },
      pendle,
      {
        ...pendle,
        offerId: 'undated',
        vaultName: 'PT-USDG',
        maturityAt: undefined,
      },
    ],
    null,
  );
  const label = ETranslations.earn_pendle_sell_row_titles_1__desc;
  const date = formatDate(new Date(maturityAt), { hideTimeForever: true });
  expect(screen.getByTestId('earn-desktop-offer-term').textContent).toContain(
    `${label} ${date}`,
  );
  expect(screen.getByTestId('earn-desktop-offer-flex').textContent).toContain(
    'USDG Vault',
  );
  expect(screen.getByTestId('earn-desktop-offer-other').textContent).toContain(
    'Other Vault',
  );
  expect(
    screen.getByTestId('earn-desktop-offer-undated').textContent,
  ).toContain('PT-USDG');
  expect(screen.getAllByText(`${label} ${date}`)).toHaveLength(1);
});

// OK-69812: every token in one long column pushed the FAQ many screens down
describe('the list past its first twenty tokens', () => {
  // T1, T2 and so on, each paying a point more than the one before
  const catalog = (count: number, name = 'T', kind: object = {}) => {
    const { items, currency } = parseEarnCatalog({
      currency: 'usd',
      items: Array.from({ length: count }, (_, index) => {
        const symbol = `${name}${index + 1}`;
        return {
          assetId: symbol,
          symbol,
          logoURI: '',
          category: 'stable',
          productType: 'flexible',
          rateRange: { kind: 'apy', min: '0', max: `${index + 1}` },
          tvlFiatValue: null,
          offers: [{ ...catalogProtocol, symbol }],
          ...kind,
        };
      }),
    });
    return items.map((item) => projectCatalog(item, new Map(), currency));
  };
  const renderList = (list: Partial<typeof props>) => {
    const view = render(<EarnDesktopEarnTab {...props} {...list} />, {
      wrapper: PageScroller,
    });
    // The rows mount a batch at a time
    for (let batch = 0; batch < 10; batch += 1) {
      act(() => jest.advanceTimersByTime(16));
    }
    return (next: Partial<typeof props>) =>
      view.rerender(<EarnDesktopEarnTab {...props} {...list} {...next} />);
  };
  const shown = () =>
    screen
      .queryAllByTestId(/^earn-desktop-row-/)
      .filter((row) => !row.closest('[hidden]'))
      .map((row) => row.dataset.testid?.split(':')[1]);
  const names = (from: number, to: number, name = 'T') =>
    Array.from({ length: to - from + 1 }, (_, i) => `${name}${from + i}`);
  const press = (testID: string) => fireEvent.click(screen.getByTestId(testID));
  const search = (value: string) =>
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
  const pickNetworks = (ids: string[]) =>
    act(() => mockNetworkFilter.onSelectionChange(ids));
  const MORE = 'earn-desktop-earn-more';
  const LESS = ETranslations.global_show_less;
  const more = (count: number) =>
    `${ETranslations.address_risk_check_show_more_exposures__action} ${count}`;
  const label = () => screen.queryByTestId(MORE)?.textContent;
  const scrollIntoView = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    HTMLElement.prototype.scrollIntoView = scrollIntoView.mockClear();
  });

  it('lists twenty, all after one press, and the twenty again, the page still at their end', () => {
    renderList({ catalogRows: catalog(45) });
    expect(shown()).toEqual(names(1, 20));
    expect(label()).toBe(more(25));
    const toggle = screen.getByTestId(MORE);
    toggle.focus();
    press(MORE);
    expect(document.activeElement).toBe(toggle);
    expect(shown()).toEqual(names(1, 45));
    expect(label()).toBe(LESS);

    let scrollTop = 2000;
    const scrollBy = jest.fn(({ top = 0 }: ScrollToOptions) => {
      scrollTop += top;
    });
    Object.defineProperties(screen.getByTestId('earn-page-scroller'), {
      scrollHeight: { value: 4000 },
      scrollBy: { value: scrollBy },
    });
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => box(shown().length * 56 - scrollTop, 768));
    press(MORE);
    act(() => jest.advanceTimersByTime(1000));
    expect(shown()).toEqual(names(1, 20));
    expect(label()).toBe(more(25));
    expect(scrollBy.mock.calls).toEqual([
      [{ top: -25 * 56, behavior: 'instant' }],
    ]);
  });

  it.each([
    ['Enter', '{Enter}', 'T20', 'T21', 'T22'],
    ['Space after a sort', ' ', 'T6', 'T5', 'T4'],
  ])(
    'continues from the first revealed row with %s',
    async (_case, key, previous, first, next) => {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const row = (symbol: string) =>
        screen.getByTestId(`earn-desktop-row-earn:${symbol}`);
      // Enter can reach the control before the second mount batch.
      render(<EarnDesktopEarnTab {...props} catalogRows={catalog(25)} />, {
        wrapper: PageScroller,
      });
      if (key === ' ') press('sort');
      const toggle = screen.getByTestId(MORE);
      toggle.focus();
      await user.keyboard(key);
      expect(document.activeElement).toBe(row(first));
      act(() => jest.advanceTimersByTime(32));
      await user.tab();
      expect(document.activeElement).toBe(row(next));
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(row(first));
      await user.tab({ shift: true });
      expect(document.activeElement).toBe(row(previous));
      toggle.focus();
      await user.keyboard(key);
      expect(document.activeElement).toBe(toggle);
      expect(shown()).toHaveLength(20);
    },
  );

  it.each([
    ['twenty tokens', 20, 'ready'],
    ['no token', 0, 'ready'],
    ['a list on its way', 0, 'loading'],
    ['a list that could not be read', 0, 'unavailable'],
  ] as const)('offers no more under %s', (_case, count, all) => {
    renderList({
      catalogRows: catalog(count),
      catalogStates: { all, trending: all, fixedIncome: all },
    });
    expect(shown()).toHaveLength(count);
    expect(label()).toBeUndefined();
  });

  it('folds again over what another kind, network or search leaves', () => {
    const stable = catalog(30, 'S');
    mockNetworkCatalog.rows = stable.slice(0, 24);
    renderList({
      catalogRows: [
        ...stable,
        ...catalog(21, 'E', { category: 'eth' }),
        ...catalog(22, 'F', { productType: 'fixed' }),
      ],
    });
    const steps: [change: () => void, name: string, count: number][] = [
      [() => press('earn-desktop-category-eth'), 'E', 1],
      [() => press('earn-desktop-category-all'), 'S', 53],
      [() => press('earn-desktop-category-fixedIncome'), 'F', 2],
      [() => press('earn-desktop-category-stable'), 'S', 10],
      [() => pickNetworks(['evm--1']), 'S', 4],
      [() => pickNetworks([]), 'S', 10],
      [() => search('s'), 'S', 10],
      [() => search(''), 'S', 10],
    ];
    steps.forEach(([change, name, count]) => {
      press(MORE);
      expect(label()).toBe(LESS);
      change();
      expect(shown()).toEqual(names(1, 20, name));
      expect(label()).toBe(more(count));
    });
    // Few enough to need no fold; the list left expanded is back folded
    press(MORE);
    search('s2');
    expect(shown()).toEqual(['S2', ...names(20, 29, 'S')]);
    expect(label()).toBeUndefined();
    search('');
    expect(label()).toBe(more(10));
  });

  const firstRanking: Partial<typeof props> = {
    accountRankReady: true,
    positionReadState: (_provider, _networkId, symbol) =>
      symbol === 'T40' ? 10 : 0,
  };

  it('stays as it is through a sort and a refresh that ranks a deposit first', () => {
    const update = renderList({ catalogRows: catalog(45) });
    update({ catalogRows: catalog(45), ...firstRanking });
    expect(shown()).toEqual(['T40', ...names(1, 19)]);
    press('sort');
    expect(shown()).toEqual(names(26, 45).toReversed());
    press(MORE);
    press('sort');
    expect(shown()).toEqual(names(1, 45));
    update({ catalogRows: catalog(44) });
    expect(shown()).toHaveLength(44);
    expect(label()).toBe(LESS);
  });

  it.each([
    ['past them, the list unfolded', 'T30', 101, 45],
    ['among them, the list folded', 'T5', 102, 20],
  ])("shows a breadcrumb's row %s", (_case, symbol, at, count) => {
    const update = renderList({ catalogRows: catalog(45) });
    const input = screen.getByRole('textbox');
    input.focus();
    update({ openRequest: { symbol, at } });
    const row = screen.getByTestId(`earn-desktop-row-earn:${symbol}`);
    expect(isOpen(row)).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(shown()).toContain(symbol);
    expect(shown()).toHaveLength(count);
  });

  const target = 'earn-desktop-row-earn:T20';
  const beforeRanking = (at?: number, symbol = 'T20') =>
    renderList({
      catalogRows: catalog(45),
      accountRankReady: false,
      openRequest: at ? { symbol, at } : undefined,
    });
  const pageContent = () => {
    const page = screen.getByTestId('earn-page-scroller');
    Object.defineProperty(page, 'scrollHeight', { value: 4000 });
    const content = page.firstElementChild as HTMLElement;
    content.style.overflowAnchor = 'auto';
    return content;
  };

  it('reveals a breadcrumb target pushed past twenty by the first ranking without scrolling twice', () => {
    const update = beforeRanking(103);
    const page = pageContent();
    expect(shown()).toEqual(names(1, 20));
    update(firstRanking);
    expect(page.style.overflowAnchor).toBe('none');
    act(() => jest.advanceTimersByTime(16));
    expect(page.style.overflowAnchor).toBe('none');
    act(() => jest.advanceTimersByTime(16));
    expect(page.style.overflowAnchor).toBe('auto');
    expect(shown()[20]).toBe('T20');
    expect(label()).toBe(LESS);
    expect(isOpen(screen.getByTestId(target))).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  const market = {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: '0xabc',
  };
  const reserveAddress = '0xdef';
  const supply = {
    market,
    reserves: {
      supplied: {
        assets: [{ reserveAddress, suppliedAmount: { fiatValue: '10' } }],
      },
    },
  } as IEarnDesktopAccountMarket;
  const beforeLending = (at: number) =>
    renderList({
      catalogRows: [
        ...catalog(20),
        ...catalog(1, 'L', {
          offers: [
            {
              ...catalogProtocol,
              ...market,
              kind: 'lending',
              marketName: 'Aave',
              reserveAddress,
              actions: ['supply'],
            },
          ],
        }),
      ],
      openRequest: { symbol: 'T20', at },
      accountRankReady: true,
      isWalletKnown: true,
      positionReadState: (_provider, _networkId, symbol) =>
        symbol === 'T2' ? 1 : 0,
      accountEntries: [],
      accountMarketsSettled: false,
    });
  const lendingReady = {
    accountEntries: [supply],
    accountMarketsSettled: true,
  };

  it('ranks portfolio deposits immediately and reveals the target when the first lending deposit moves it to 21', () => {
    const update = beforeLending(114);
    const firstTwenty = ['T2', 'T1', ...names(3, 20)];
    expect(shown()).toEqual(firstTwenty);
    update(lendingReady);
    act(() => jest.advanceTimersByTime(1000));
    expect(shown()).toEqual(['L1', ...firstTwenty]);
    expect(isOpen(screen.getByTestId(target))).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('consumes the request on lending failure so a later retry cannot expand the list', () => {
    const update = beforeLending(115);
    update({
      accountEntries: [{ market: supply.market, accountDataUnavailable: true }],
      accountMarketsSettled: true,
    });
    update(lendingReady);
    expect(shown()).toEqual(['L1', 'T2', 'T1', ...names(3, 19)]);
    expect(label()).toBe(more(1));
  });

  it('keeps a manual fold while the first lending read is pending', () => {
    const update = beforeLending(116);
    press(MORE);
    press(MORE);
    update(lendingReady);
    expect(label()).toBe(more(1));
  });

  const listenForScroll = () => {
    // jest-setup replaces this listener, so use jsdom's real event dispatch.
    const events: EventTarget = globalThis.window;
    jest
      .spyOn(events, 'addEventListener')
      .mockImplementation(EventTarget.prototype.addEventListener.bind(events));
  };

  it.each([
    ['the pin expires', () => act(() => jest.advanceTimersByTime(1000))],
    ['the user scrolls', () => fireEvent.wheel(document.body)],
    ['the tab unmounts', cleanup],
  ] as const)(
    'restores anchoring after a mouse fold followed by a row click when %s',
    (_reason, finish) => {
      listenForScroll();
      renderList({ catalogRows: catalog(21) });
      const scroller = screen.getByTestId('earn-page-scroller');
      Object.defineProperty(scroller, 'scrollHeight', { value: 4000 });
      scroller.style.overflowAnchor = 'auto';
      press(MORE);
      press(MORE);
      expect(scroller.style.overflowAnchor).toBe('none');
      act(() => jest.advanceTimersByTime(48));
      press(target);
      expect(isOpen(screen.getByTestId(target))).toBe(true);
      expect(scroller.style.overflowAnchor).toBe('none');
      finish();
      expect(scroller.style.overflowAnchor).toBe('auto');
    },
  );

  it.each([
    ['the user scrolls', 112, () => fireEvent.wheel(document.body)],
    ['the tab unmounts', 113, cleanup],
  ] as const)('restores anchoring immediately if %s', (_reason, at, cancel) => {
    listenForScroll();
    const update = beforeRanking(at);
    const page = pageContent();
    update(firstRanking);
    expect(page.style.overflowAnchor).toBe('none');
    cancel();
    expect(page.style.overflowAnchor).toBe('auto');
  });

  it('also checks the row kept by Compare all after the first ranking', () => {
    const update = beforeRanking();
    const categoryRequest = {
      category: 'stable',
      at: 2,
      keepsPlace: true,
    } as const;
    placeRows(300);
    search('T20');
    press(target);
    update({ categoryRequest });
    expect(shown()).toEqual(names(1, 20));
    // Hiding the open card, even for one commit, loses its height and scroll position.
    const row = screen.getByTestId(target);
    const visibility = new MutationObserver(() => undefined);
    visibility.observe(screen.getByTestId('earn-page-scroller'), {
      subtree: true,
      attributeFilter: ['hidden'],
    });
    update({ categoryRequest, ...firstRanking });
    expect(visibility.takeRecords().some((m) => m.target.contains(row))).toBe(
      false,
    );
    visibility.disconnect();
    expect(shown()[20]).toBe('T20');
  });

  it('does not expand for a manually opened row', () => {
    const update = beforeRanking();
    press(target);
    update(firstRanking);
    expect(shown()).toEqual(['T40', ...names(1, 19)]);
  });

  it('consumes the request even when the first ranking leaves it in the first twenty', () => {
    const update = beforeRanking(104, 'T19');
    const page = pageContent();
    update(firstRanking);
    expect(page.style.overflowAnchor).toBe('auto');
    expect(shown()).toEqual(['T40', ...names(1, 19)]);
    update({
      accountRankReady: true,
      positionReadState: (_provider, _networkId, symbol) =>
        symbol === 'T40' || symbol === 'T41' ? 10 : 0,
    });
    expect(shown()).toEqual(['T40', 'T41', ...names(1, 18)]);
    expect(page.style.overflowAnchor).toBe('auto');
  });

  const pressTwice = (id: string) => {
    press(id);
    press(id);
  };
  const sortByRate = () => fireEvent.click(screen.getAllByTestId('sort')[0]);
  it.each([
    ['the user folds the list', 105, () => pressTwice(MORE)],
    ['the user reopens the row', 106, () => pressTwice(target)],
    ['the filter changes', 107, () => search('t')],
    ['the sort changes', 108, sortByRate],
  ] as const)('cancels the pending reveal when %s', (_reason, at, change) => {
    const update = beforeRanking(at);
    change();
    update(firstRanking);
    expect(label()).toBe(more(25));
  });

  it('drops a pending request on account change', () => {
    const update = beforeRanking(109);
    update({ accountScope: 'second' });
    update(firstRanking);
    expect(label()).toBe(more(25));
  });

  it('lets a newer breadcrumb supersede the target as the first ranking arrives', () => {
    const update = beforeRanking(110);
    update({ ...firstRanking, openRequest: { symbol: 'T5', at: 111 } });
    expect(isOpen(screen.getByTestId('earn-desktop-row-earn:T5'))).toBe(true);
    expect(label()).toBe(more(25));
  });

  it('keeps the row Compare all came from in view when it is past them', () => {
    const update = renderList({ catalogRows: catalog(45) });
    placeRows(300);
    search('T30');
    press('earn-desktop-row-earn:T30');
    update({
      categoryRequest: { category: 'stable', at: 1, keepsPlace: true },
    });
    expect(isOpen(screen.getByTestId('earn-desktop-row-earn:T30'))).toBe(true);
    expect(shown()).toEqual(names(1, 45));
  });

  it('projects Arbitrum USD.AI strategy onto USDC when filtering by Arbitrum and renders search empty state on true misses (P2-R5-03)', () => {
    const usdcEthOnly = catalog(1, 'USDC', {
      assetId: 'usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      offers: [
        {
          ...catalogProtocol,
          actionType: 'deposit',
          networkId: 'evm--1',
          symbol: 'USDC',
        },
      ],
    })[0];
    const usdAiArbitrum = catalog(1, 'USDai', {
      assetId: 'usdai-arb',
      symbol: 'USDai',
      name: 'USDai',
      offers: [
        {
          ...catalogProtocol,
          actionType: 'deposit',
          offerId: 'usdai-arb-1',
          networkId: 'evm--42161',
          symbol: 'USDai',
          provider: 'USDai',
        },
      ],
    })[0];
    mockNetworkCatalog.rows = [usdAiArbitrum];
    renderList({ catalogRows: [usdcEthOnly, usdAiArbitrum] });
    pickNetworks(['evm--42161']);
    search('USDC');
    expect(shown()).toEqual(['usdc']);

    // If filtered network catalog genuinely omits USDai, searching USDC renders the search empty state instead of a blank void
    mockNetworkCatalog.rows = [
      catalog(1, 'ARB', {
        assetId: 'arb',
        symbol: 'ARB',
        name: 'Arbitrum',
        offers: [
          { ...catalogProtocol, networkId: 'evm--42161', symbol: 'ARB' },
        ],
      })[0],
    ];
    cleanup();
    renderList({ catalogRows: [usdcEthOnly, usdAiArbitrum] });
    pickNetworks(['evm--42161']);
    search('USDC');
    expect(shown()).toEqual([]);
    expect(screen.getByTestId('earn-desktop-earn-clear-search')).toBeTruthy();
  });

  it('recomputes parent USDC rateRange and TVL from actual projected offers instead of inheriting unrelated USDai products (P2-R6-04)', () => {
    const usdcEth = catalog(1, 'USDC', {
      assetId: 'usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      rateRange: { kind: 'apy', min: '4.2', max: '4.2' },
      tvlFiatValue: '1000',
      offers: [
        {
          ...catalogProtocol,
          actionType: 'deposit',
          offerId: 'eth-usdc-plain',
          networkId: 'evm--1',
          symbol: 'USDC',
          rate: { kind: 'apy', value: '4.2' },
          tvlFiatValue: '1000',
        },
      ],
    })[0];
    const usdAiMulti = catalog(1, 'USDai', {
      assetId: 'usdai-arb',
      symbol: 'USDai',
      name: 'USDai',
      rateRange: { kind: 'apy', min: '11.4', max: '22.1' },
      tvlFiatValue: '1400',
      offers: [
        {
          ...catalogProtocol,
          actionType: 'deposit',
          offerId: 'usdai-arb-strategy',
          networkId: 'evm--42161',
          symbol: 'USDai',
          provider: 'USDai',
          vault: '0x0B2b2B2076d95dda7817e785989fE353fe955ef9',
          rate: { kind: 'apy', value: '11.4' },
          tvlFiatValue: '500',
        },
        {
          ...catalogProtocol,
          actionType: 'deposit',
          offerId: 'usdai-arb-other',
          networkId: 'evm--42161',
          symbol: 'USDai',
          provider: 'morpho',
          vault: '0x2222222222222222222222222222222222222222',
          rate: { kind: 'apy', value: '22.1' },
          tvlFiatValue: '900',
        },
      ],
    })[0];

    const allNetworkProjected = appendCatalogStrategies([usdcEth, usdAiMulti]);
    const allUsdc = allNetworkProjected.find(
      (row) => row.item.assetId === 'usdc',
    );
    expect(allUsdc?.item.rateRange).toEqual({
      kind: 'apy',
      min: '4.2',
      max: '11.4',
    });
    expect(allUsdc?.item.tvlFiatValue).toBe('1500');

    const arbFilteredProjected = appendCatalogStrategies(
      [usdAiMulti],
      [usdcEth, usdAiMulti],
    );
    const arbUsdc = arbFilteredProjected.find(
      (row) => row.item.assetId === 'usdc',
    );
    expect(arbUsdc?.item.rateRange).toEqual({
      kind: 'apy',
      min: '11.4',
      max: '11.4',
    });
    expect(arbUsdc?.item.tvlFiatValue).toBe('500');

    // P2-R7-02: Small positive rate (<0.01%) formats as <0.01% rather than 0.00%
    const tinyUsdcEth = catalog(1, 'USDC', {
      assetId: 'usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      offers: [
        {
          ...catalogProtocol,
          actionType: 'deposit',
          offerId: 'eth-usdc-tiny',
          networkId: 'evm--1',
          symbol: 'USDC',
          rate: { kind: 'apy', value: '0.004' },
          tvlFiatValue: '100',
        },
      ],
    })[0];
    const tinyProjected = appendCatalogStrategies([tinyUsdcEth, usdAiMulti]);
    expect(
      tinyProjected.find((row) => row.item.assetId === 'usdc')?.item.aprInfo
        ?.normal.text,
    ).toBe('<0.01% - 11.40%');
  });
});
