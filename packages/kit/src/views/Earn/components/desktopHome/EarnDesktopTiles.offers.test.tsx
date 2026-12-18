/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IEarnCatalogItem } from '@onekeyhq/shared/types/earn/desktopCatalog';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';

import { projectCatalog } from './desktopCatalog';
import { EarnDesktopTiles } from './EarnDesktopTiles';

import type { IEarnDesktopOfferRow } from './earnDesktopHome.utils';
import type { IEarnGuideHome } from './useEarnGuideHome';

const mockPushDeposit = jest.fn();
const mockIsProtocolsEnabled = jest.fn();
const mockWarm = jest.fn();
const mockNavigation = { push: jest.fn() };
const mockTokenOffers = [{ key: 'every-network-offer' }];
const mockCollectTokenOffers = jest.fn((_params: unknown) => mockTokenOffers);
const mockActiveItem = { provider: { name: 'aave', group: 'available' } };
const mockWithdrawOnlyItem = {
  provider: { name: 'babylon', group: EStakeProtocolGroupEnum.WithdrawOnly },
};
const mockLendingOffer = { key: 'lending-usdc' };
let mockOfferRows: IEarnDesktopOfferRow[] = [];

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    ref,
    testID,
    role,
    onPress,
    onHoverIn,
  }: {
    children?: ReactNode;
    ref?: ComponentProps<'div'>['ref'];
    testID?: string;
    role?: string;
    onPress?: () => void;
    onHoverIn?: () => void;
  }) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        onClick={onPress}
        onMouseEnter={onHoverIn}
      >
        {children}
      </button>
    ) : (
      <div ref={ref} data-testid={testID} role={role}>
        {children}
      </div>
    );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    Icon: () => null,
    Skeleton: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    useMedia: () => ({ gtLg: true, gtMd: true }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('../phoneGuide/EarnGuidePulse', () => ({
  EarnGuidePulse: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
}));
jest.mock('../phoneGuide/EarnPhoneGuideCard', () => ({
  EarnGuideEntryCard: ({
    hasWallet,
    arrow,
  }: {
    hasWallet: boolean;
    arrow?: string;
  }) => (
    <div
      data-testid="guide-entry"
      data-arrow={arrow ?? 'none'}
      data-wallet={String(hasWallet)}
    />
  ),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnOffersDeposit: (...args: unknown[]): unknown =>
      mockPushDeposit(...args),
  },
}));
jest.mock('../../hooks/useEarnAllProtocols', () => ({
  useEarnAllProtocols: ({ enabled }: { enabled: boolean }) => {
    mockIsProtocolsEnabled(enabled);
    return {
      providers: [
        {
          tokens: [
            { symbol: 'USDC', item: mockActiveItem },
            { symbol: 'USDC', item: mockWithdrawOnlyItem },
          ],
        },
      ],
      isSettled: enabled,
    };
  },
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => mockWarm,
}));
jest.mock('./EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: () => null,
}));
jest.mock('./EarnDesktopBorrowTab', () => ({
  useEarnDesktopLoanPairs: () => ({
    pairs: [],
    isStableListIn: true,
    hasStableListError: false,
    retryStableList: jest.fn(),
  }),
  EarnDesktopLoanNetApy: () => null,
  EarnDesktopLoanPairIcons: () => null,
  warmEarnLoanRouter: jest.fn(),
}));
jest.mock('./useEarnLoanDirectory', () => ({
  useEarnLoanPreview: () => ({
    loans: [],
    isLoading: false,
    hasError: false,
    retry: jest.fn(),
  }),
}));
jest.mock('./EarnDesktopHoldCard', () => ({
  EarnDesktopHoldCard: ({ rows }: { rows: unknown[] }) => (
    <div data-testid="hold-card">{rows.length}</div>
  ),
  EarnDesktopHoldCardSkeleton: () => <div data-testid="hold-skeleton" />,
  OfferRate: () => null,
}));
jest.mock('./earnDesktopHome.utils', () => ({
  ...jest.requireActual<object>('./earnDesktopHome.utils'),
  buildOfferRows: ({ isFixedRate }: { isFixedRate: boolean }) =>
    isFixedRate ? [] : mockOfferRows,
  collectTokenOffers: (params: unknown) => mockCollectTokenOffers(params),
}));
jest.mock('./earnDesktopPressable', () => ({
  EarnDesktopSurfaceProvider: ({ children }: { children: ReactNode }) =>
    children,
  SurfaceToken: () => null,
  buildKeyboardPressProps: () => undefined,
  usePressableSurface: () => ({
    surface: undefined,
    isActive: false,
    handlers: undefined,
  }),
}));
jest.mock('./EarnDesktopProtocolSplit', () => ({ SkeletonLine: () => null }));
jest.mock('./renderEarnBonusMark', () => ({ renderEarnBonusMark: () => null }));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));

// The Trending card's USDC row, its best offer on Base
const usdcOnBase = {
  key: 'evm--8453:usdc',
  asset: { symbol: 'USDC', name: 'USD Coin', logoURI: 'usdc.png' },
  networkId: 'evm--8453',
  tvl: 100,
  offers: [{ key: 'aave:evm--8453:usdc', kind: 'lending', apr: 4.2 }],
} as unknown as IEarnDesktopOfferRow;

const props: ComponentProps<typeof EarnDesktopTiles> = {
  holdRows: [],
  markets: [],
  isMarketsLoaded: true,
  hasPositions: false,
  isLoading: false,
  trendingAssets: [],
  fixedRateAssets: [],
  isTrendingLoading: false,
  isFixedRateLoading: false,
  // Only the key the mocked collector passes on matters here
  lendingOffers: new Map([
    ['usdc', [mockLendingOffer]],
  ]) as unknown as ComponentProps<typeof EarnDesktopTiles>['lendingOffers'],
  onOpenLoans: jest.fn(),
  onOpenTokens: jest.fn(),
  onOpenFixedIncome: jest.fn(),
  onOpenHoldRow: jest.fn(),
  onOpenLoanPair: jest.fn(),
};

const offerRow = () => screen.getByTestId('earn-desktop-offer-evm--8453-USDC');

beforeEach(() => {
  mockOfferRows = [usdcOnBase];
  mockPushDeposit.mockClear();
  mockIsProtocolsEnabled.mockClear();
  mockWarm.mockClear();
  mockCollectTokenOffers.mockClear();
});

it('uses only actionable directory offers, preserving the best offer on each network and product type without prefetching legacy data', () => {
  const offer: IEarnCatalogItem['offers'][number] = {
    kind: 'protocol',
    offerId: 'base-first',
    provider: 'spark',
    symbol: 'USDC',
    networkId: 'evm--8453',
    logoURI: 'spark.png',
    token: { address: '0xABCD', decimals: 6 },
    tvlFiatValue: '12.5',
    rate: { value: '4.1', kind: 'apy' },
    withdrawal: [],
    actionType: 'deposit',
    actions: ['deposit'],
  };
  const item: IEarnCatalogItem = {
    assetId: 'usdc',
    category: 'stable',
    symbol: 'USDC',
    logoURI: 'coin.png',
    productType: 'flexible',
    rateRange: null,
    tvlFiatValue: '15',
    offers: [
      offer,
      {
        ...offer,
        offerId: 'base-second',
        rate: { value: '4.100000000000000001', kind: 'apr' },
      },
      {
        ...offer,
        offerId: 'base-disabled',
        actions: ['withdrawOnly'],
        actionType: undefined,
        rate: { value: '15', kind: 'apy' },
      },
    ],
  };
  const catalogRows = [
    projectCatalog(item, new Map(), 'usd'),
    projectCatalog(
      {
        ...item,
        productType: 'fixed',
        offers: [
          {
            ...offer,
            offerId: 'fixed',
            networkId: 'evm--1',
            actionType: 'buy',
          },
        ],
      },
      new Map(),
      'usd',
    ),
  ];
  const view = render(
    <EarnDesktopTiles {...props} catalogRows={catalogRows} />,
  );
  expect(mockIsProtocolsEnabled).toHaveBeenLastCalledWith(false);
  fireEvent.mouseEnter(offerRow());
  expect(mockCollectTokenOffers).not.toHaveBeenCalled();
  expect(mockWarm).not.toHaveBeenCalled();
  fireEvent.click(offerRow());
  expect(mockPushDeposit).toHaveBeenLastCalledWith(mockNavigation, {
    symbol: 'USDC',
    logoURI: 'coin.png',
    networkId: 'evm--8453',
    assetId: 'usdc',
    offerKey: 'base-second',
    depositRoute: JSON.stringify([
      'protocol',
      'evm--8453',
      'usdc',
      'spark',
      '',
    ]),
    allNetworks: true,
  });
  fireEvent.click(screen.getByTestId('earn-desktop-offer-evm--1-USDC'));
  expect(mockPushDeposit).toHaveBeenLastCalledWith(
    mockNavigation,
    expect.objectContaining({ networkId: 'evm--1', offerKey: 'fixed' }),
  );
  view.rerender(<EarnDesktopTiles {...props} catalogRows={[]} />);
  expect(screen.queryByTestId('earn-desktop-offer-evm--8453-USDC')).toBeNull();
  expect(screen.queryByTestId('earn-desktop-offer-evm--1-USDC')).toBeNull();
});

it('opens an offer row on every network, at the offer it shows (EARN-10)', () => {
  render(<EarnDesktopTiles {...props} />);
  fireEvent.click(offerRow());
  expect(mockPushDeposit).toHaveBeenCalledWith(mockNavigation, {
    symbol: 'USDC',
    networkId: 'evm--8453',
    logoURI: 'usdc.png',
    offerKey: 'aave:evm--8453:usdc',
    allNetworks: true,
  });
});

it("warms the row with every network's offers for its token, take-out-only ones aside", () => {
  render(<EarnDesktopTiles {...props} />);
  fireEvent.mouseEnter(offerRow());
  expect(mockCollectTokenOffers).toHaveBeenCalledWith({
    protocols: [mockActiveItem],
    lendingOffers: [mockLendingOffer],
  });
  expect(mockWarm).toHaveBeenCalledWith({
    symbol: 'USDC',
    networkId: 'evm--8453',
    offers: mockTokenOffers,
    offerKey: 'aave:evm--8453:usdc',
    allNetworks: true,
  });
});

it('keeps the offer cards for an account without positions (HOME-03)', () => {
  const view = render(<EarnDesktopTiles {...props} hasPositions />);
  expect(screen.queryByTestId('earn-desktop-offer-evm--8453-USDC')).toBeNull();
  expect(screen.queryByTestId('hold-card')).toBeNull();

  view.rerender(
    <EarnDesktopTiles
      {...props}
      hasPositions
      holdRows={
        [{ key: 'eth' }] as unknown as ComponentProps<
          typeof EarnDesktopTiles
        >['holdRows']
      }
    />,
  );
  expect(screen.getByTestId('hold-card')).toBeTruthy();

  view.rerender(<EarnDesktopTiles {...props} />);
  expect(offerRow()).toBeTruthy();
});

describe("the guide's entry card (D120, D127)", () => {
  const guideHome = (entry: IEarnGuideHome['entry']): IEarnGuideHome => ({
    entry,
    onEarn: jest.fn(),
    onConnectWallet: jest.fn(),
    onFold: jest.fn(),
    onOpenStep: jest.fn(),
    onHide: jest.fn(),
  });

  it("hangs under the Trending USDC on Base row, ringing it, the row opening the guide's window", () => {
    const guide = guideHome('wallet');
    render(<EarnDesktopTiles {...props} guide={guide} />);
    const card = screen.getByTestId('guide-entry');
    expect(card.getAttribute('data-arrow')).toBe('up');
    expect(card.getAttribute('data-wallet')).toBe('true');
    expect(
      screen.getByTestId('earn-guide-entry-ring').contains(offerRow()),
    ).toBe(true);
    fireEvent.click(offerRow());
    expect(guide.onEarn).toHaveBeenCalledTimes(1);
    expect(mockPushDeposit).not.toHaveBeenCalled();
  });

  it('leaves the row to open as it does without a wallet', () => {
    const guide = guideHome('noWallet');
    render(<EarnDesktopTiles {...props} guide={guide} />);
    expect(screen.getByTestId('guide-entry').getAttribute('data-wallet')).toBe(
      'false',
    );
    fireEvent.click(offerRow());
    expect(mockPushDeposit).toHaveBeenCalledTimes(1);
    expect(guide.onEarn).not.toHaveBeenCalled();
  });

  it('stands under the cards without a USDC row, and under the holdings', () => {
    mockOfferRows = [
      {
        ...usdcOnBase,
        key: 'evm--1:eth',
        networkId: 'evm--1',
        asset: { symbol: 'ETH', name: 'Ether', logoURI: 'eth.png' },
      } as unknown as IEarnDesktopOfferRow,
    ];
    const view = render(
      <EarnDesktopTiles {...props} guide={guideHome('wallet')} />,
    );
    expect(screen.getByTestId('guide-entry').getAttribute('data-arrow')).toBe(
      'none',
    );
    expect(screen.queryByTestId('earn-guide-entry-ring')).toBeNull();
    view.rerender(
      <EarnDesktopTiles
        {...props}
        guide={guideHome('wallet')}
        holdRows={
          [{ key: 'eth' }] as unknown as ComponentProps<
            typeof EarnDesktopTiles
          >['holdRows']
        }
      />,
    );
    expect(screen.getByTestId('hold-card')).toBeTruthy();
    expect(screen.getByTestId('guide-entry').getAttribute('data-arrow')).toBe(
      'none',
    );
  });

  it('shows nothing of the guide without its entry', () => {
    render(<EarnDesktopTiles {...props} guide={guideHome(undefined)} />);
    expect(screen.queryByTestId('guide-entry')).toBeNull();
    expect(screen.queryByTestId('earn-guide-entry-ring')).toBeNull();
  });

  it('keeps the USDC row in Trending while it shows, below the most deposited', () => {
    const other = (symbol: string, tvl: number) =>
      ({
        ...usdcOnBase,
        key: `evm--1:${symbol.toLowerCase()}`,
        networkId: 'evm--1',
        tvl,
        asset: { symbol, name: symbol, logoURI: `${symbol}.png` },
      }) as unknown as IEarnDesktopOfferRow;
    mockOfferRows = [
      other('ETH', 900),
      other('SOL', 500),
      other('USDT', 400),
      usdcOnBase,
    ];
    const view = render(
      <EarnDesktopTiles {...props} guide={guideHome('wallet')} />,
    );
    expect(
      screen.getByTestId('earn-guide-entry-ring').contains(offerRow()),
    ).toBe(true);
    expect(screen.queryByTestId('earn-desktop-offer-evm--1-USDT')).toBeNull();

    view.rerender(<EarnDesktopTiles {...props} guide={guideHome(undefined)} />);
    expect(
      screen.queryByTestId('earn-desktop-offer-evm--8453-USDC'),
    ).toBeNull();
    expect(screen.getByTestId('earn-desktop-offer-evm--1-USDT')).toBeTruthy();
  });
});
