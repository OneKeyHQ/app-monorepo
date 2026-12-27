/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { parseEarnCatalog } from '@onekeyhq/shared/types/earn/desktopCatalog';

import { projectCatalog } from './desktopCatalog';
import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';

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
    'aria-expanded': expanded,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    'aria-expanded'?: boolean;
  }) => (
    <div
      role="button"
      tabIndex={0}
      data-testid={testID}
      aria-expanded={expanded}
      onClick={onPress}
      onKeyDown={onPress}
    >
      {children}
    </div>
  ),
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
jest.mock('../NetworkFilterControl', () => ({
  NetworkFilterControl: () => null,
}));
jest.mock('../EarnListEmptyState', () => ({
  EarnListEmptyState: () => null,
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
  EarnDesktopSortLabel: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
  SurfaceToken: () => null,
  EarnDesktopSurfaceProvider: ({ children }: { children?: ReactNode }) =>
    children,
  usePressableSurface: () => ({}),
}));
jest.mock('./earnDesktopWarm', () => ({}));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));
jest.mock('./useDesktopCatalog', () => ({
  useDesktopCatalog: () => ({ rows: [], isLoading: false, failed: false }),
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
  accountRankReady: true,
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
