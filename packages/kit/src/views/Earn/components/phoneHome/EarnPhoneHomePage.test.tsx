/** @jest-environment jsdom */
import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';

import { EarnPhoneHomePage } from './EarnPhoneHomePage';

import type { EarnPhoneEarnListControls } from './EarnPhoneEarnListControls';
import type { EarnPhoneHoldingSection } from './EarnPhoneHoldingSection';
import type { IEarnHomeModel } from './useEarnHomeModel';
import type { IEarnDesktopOfferRow } from '../desktopHome/earnDesktopHome.utils';
import type { IEarnGuideHome } from '../desktopHome/useEarnGuideHome';

type IControlsProps = ComponentProps<typeof EarnPhoneEarnListControls>;
type IHoldingProps = ComponentProps<typeof EarnPhoneHoldingSection>;

const mockNavigation = { push: jest.fn() };
const mockPushOffers = jest.fn();
const mockScrollToOffset = jest.fn();
const mockControls: { props?: IControlsProps } = {};
const mockHolding: { props?: IHoldingProps } = {};
const mockStableList = {
  stableSymbols: new Set(['USDC']),
  isStableListIn: true,
  hasStableListError: false,
  retryStableList: jest.fn(async () => undefined),
};

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: Record<string, string>) =>
      values?.query ? `${id}:${values.query}` : id,
  }),
}));
jest.mock('../phoneGuide/EarnPhoneGuideBar', () => ({
  EarnPhoneGuideBar: ({
    done,
    total,
    onPress,
    onHide,
  }: {
    done: number;
    total: number;
    onPress: () => void;
    onHide: () => void;
  }) => (
    <div data-testid="guide-bar">
      <button type="button" onClick={onPress}>
        {`open ${done}/${total}`}
      </button>
      <button type="button" onClick={onHide}>
        hide guide
      </button>
    </div>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    testID,
    role,
    onPress,
    'aria-selected': selected,
  }: {
    children?: ReactNode;
    testID?: string;
    role?: string;
    onPress?: () => void;
    'aria-selected'?: boolean;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div
      data-testid={testID}
      role={role}
      aria-selected={selected}
      onClick={onPress}
    >
      {children}
    </div>
  );
  const ListView = forwardRef(
    (
      {
        testID,
        data,
        renderItem,
        keyExtractor,
        ListHeaderComponent,
        ListEmptyComponent,
        ListFooterComponent,
      }: {
        testID?: string;
        data: unknown[];
        renderItem: (info: { item: unknown; index: number }) => ReactNode;
        keyExtractor: (item: unknown) => string;
        ListHeaderComponent?: ReactElement;
        ListEmptyComponent?: ReactElement | null;
        ListFooterComponent?: ReactElement;
      },
      ref,
    ) => {
      useImperativeHandle(ref, () => ({ scrollToOffset: mockScrollToOffset }));
      return (
        <div data-testid={testID}>
          {ListHeaderComponent}
          {data.length
            ? data.map((item, index) => (
                <div key={keyExtractor(item)}>
                  {renderItem({ item, index })}
                </div>
              ))
            : ListEmptyComponent}
          {ListFooterComponent}
        </div>
      );
    },
  );
  return {
    ListView,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnOffersDeposit: (...args: unknown[]): unknown =>
      mockPushOffers(...args),
    pushToEarnPositions: jest.fn(),
  },
}));
jest.mock('../../hooks/useEarnAllProtocols', () => ({
  useEarnAllProtocols: () => ({ providers: [], isSettled: true }),
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => false,
}));
jest.mock('../desktopHome/EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({
    testID,
    onRetry,
  }: {
    testID?: string;
    onRetry: () => Promise<void>;
  }) => (
    <button
      type="button"
      aria-label="retry"
      data-testid={testID}
      onClick={() => onRetry()}
    />
  ),
}));
jest.mock('../desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({ loadFailed: 'load-failed' }),
}));
jest.mock('../desktopHome/EarnDesktopRewardPills', () => ({
  EarnDesktopRewardPills: () => <span data-testid="reward-pills" />,
}));
jest.mock('../desktopHome/useEarnDesktopHoldData', () => ({
  useEarnDesktopOpenHoldRow: () => jest.fn(),
}));
jest.mock('../desktopHome/useEarnPageAvailableAssets', () => ({
  useEarnStableAssetList: () => mockStableList,
}));
jest.mock('../EarnEmptyState', () => ({
  EarnEmptyState: ({
    testID,
    title,
    action,
  }: {
    testID?: string;
    title: string;
    action?: { label: string; onPress: () => void; testID?: string };
  }) => (
    <div data-testid={testID}>
      <span>{title}</span>
      {action ? (
        <button
          type="button"
          data-testid={action.testID}
          onClick={() => action.onPress()}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  ),
}));
jest.mock('../earnListRhythm', () => ({
  EARN_LIST_ESTIMATED_ITEM_SIZE: 68,
  EARN_LIST_ROW_GAP: '$2',
  EARN_SECTION_GAP: '$10',
  EarnListRowSeparator: () => null,
}));
jest.mock('../earnListScrollProps', () => ({
  earnListScrollBehaviorProps: {},
}));
jest.mock('../EarnTotalEarned/EarnEarningsPeriodContext', () => ({
  EarnEarningsPeriodProvider: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('../FAQContent', () => ({
  FAQContent: () => <div data-testid="faq" />,
}));
jest.mock('../PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('./EarnPhoneHero', () => ({
  EarnPhoneHero: () => <div data-testid="hero" />,
}));
jest.mock('./EarnPhoneEarnListControls', () => ({
  EarnPhoneEarnListControls: (props: IControlsProps) => {
    mockControls.props = props;
    return <div data-testid="controls" data-category={props.category} />;
  },
}));
jest.mock('./EarnPhoneHoldingSection', () => ({
  EarnPhoneHoldingSection: (props: IHoldingProps) => {
    mockHolding.props = props;
    return <div data-testid="holding" data-mode={props.mode} />;
  },
}));
jest.mock('./EarnPhoneTokenRow', () => ({
  EarnPhoneTokenRow: ({
    row,
    onPress,
  }: {
    row: { key: string };
    onPress: (row: { key: string }) => void;
  }) => (
    <button
      type="button"
      aria-label={row.key}
      data-testid={`row-${row.key}`}
      onClick={() => onPress(row)}
    />
  ),
}));

const asset = (symbol: string, apr: string, networkId = 'evm--1') =>
  ({
    name: symbol,
    symbol,
    logoURI: `${symbol}.png`,
    aprWithoutFee: apr,
    protocols: [{ networkId }],
    badges: [],
  }) as unknown as IEarnAvailableAsset;

const USDC = asset('USDC', '5');
const ETH = asset('ETH', '3');
const SOL = asset('SOL', '7', 'sol--101');

const buildModel = (overrides: Record<string, unknown> = {}) =>
  ({
    trendingAssets: [USDC, ETH, SOL],
    fixedRateAssets: [],
    isAssetsLoading: false,
    lendingOffers: new Map(),
    portfolioDeposits: { byToken: new Map([['eth', 100]]) },
    tableStates: { all: 'ready', trending: 'ready', fixedIncome: 'ready' },
    retryAssets: jest.fn(async () => undefined),
    hasNoWallet: false,
    isPortfolioSettled: true,
    arePositionsSettled: true,
    wallet: { isLoaded: true, hasError: false, refresh: jest.fn() },
    accountMarkets: { hasError: false, refresh: jest.fn() },
    hasPrincipalError: false,
    canShowPortfolioValue: true,
    isEmptyPortfolio: false,
    phoneShowsHoldings: true,
    hideUnavailableHoldings: false,
    hasMissingAssetError: false,
    hold: {
      rows: [{ key: 'held' }],
      isDisplayReady: true,
      failedSymbols: [],
      retry: jest.fn(),
      isRetrying: false,
    },
    refresh: jest.fn(async () => undefined),
    claimableRewards: [],
    rewardsReadOnly: false,
    shares: { top: [], total: 0 },
    ...overrides,
  }) as unknown as IEarnHomeModel;

const baseProps = {
  isActive: true,
  banner: <div data-testid="banner" />,
  faqList: [{ question: 'q', answer: 'a' }],
  isFaqLoading: false,
  onOpenPortfolio: jest.fn(),
};

const rowKeys = () =>
  screen
    .queryAllByTestId(/^row-/)
    .map((node) => node.getAttribute('data-testid'));

beforeEach(() => {
  mockPushOffers.mockReset();
  mockScrollToOffset.mockReset();
  mockControls.props = undefined;
  mockHolding.props = undefined;
  mockStableList.hasStableListError = false;
});

describe("the phone home's Earn tab (P400, P466 to P477)", () => {
  it('puts the rows with a deposit first by default, then sorts by rate (P473)', () => {
    render(<EarnPhoneHomePage {...baseProps} model={buildModel()} />);
    expect(rowKeys()).toEqual([
      'row-earn:ETH',
      'row-earn:USDC',
      'row-earn:SOL',
    ]);
    act(() => mockControls.props?.onSortChange('aprDesc'));
    expect(rowKeys()).toEqual([
      'row-earn:SOL',
      'row-earn:USDC',
      'row-earn:ETH',
    ]);
    act(() => mockControls.props?.onSortChange('aprAsc'));
    expect(rowKeys()).toEqual([
      'row-earn:ETH',
      'row-earn:USDC',
      'row-earn:SOL',
    ]);
  });

  it("keeps the catalog's order until the account's deposits are in", () => {
    render(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel({ isPortfolioSettled: false })}
      />,
    );
    expect(rowKeys()).toEqual([
      'row-earn:USDC',
      'row-earn:ETH',
      'row-earn:SOL',
    ]);
  });

  it('filters by kind, network and words, and clears a search that misses (P472, P474, P475)', () => {
    render(<EarnPhoneHomePage {...baseProps} model={buildModel()} />);
    expect(mockControls.props?.categories).toEqual([
      'all',
      'stable',
      'eth',
      'sol',
    ]);
    expect(mockControls.props?.networkAssetCounts).toEqual({
      'evm--1': 2,
      'sol--101': 1,
    });
    act(() => mockControls.props?.onCategoryChange('stable'));
    expect(rowKeys()).toEqual(['row-earn:USDC']);
    act(() => mockControls.props?.onCategoryChange('all'));
    act(() => mockControls.props?.onNetworksChange(['sol--101']));
    expect(rowKeys()).toEqual(['row-earn:SOL']);
    act(() => mockControls.props?.onNetworksChange([]));
    act(() => mockControls.props?.onSearchTextChange('zzz'));
    expect(rowKeys()).toEqual([]);
    const title = screen.getByText('global.search_no_results_title');
    act(() => mockControls.props?.onSearchTextChange('zzzz'));
    expect(screen.getByText('global.search_no_results_title')).toBe(title);
    fireEvent.click(screen.getByTestId('earn-phone-clear-search'));
    expect(rowKeys()).toHaveLength(3);
  });

  it("opens a row's Earn panel across networks, never the protocol list (P476)", () => {
    render(<EarnPhoneHomePage {...baseProps} model={buildModel()} />);
    fireEvent.click(screen.getByTestId('row-earn:USDC'));
    expect(mockPushOffers).toHaveBeenCalledWith(mockNavigation, {
      symbol: 'USDC',
      networkId: 'evm--1',
      logoURI: 'USDC.png',
      offerKey: undefined,
      allNetworks: true,
    });
  });

  it("draws the rows' outline while the catalog comes in (P477)", () => {
    render(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel({
          trendingAssets: [],
          tableStates: {
            all: 'loading',
            trending: 'loading',
            fixedIncome: 'loading',
          },
        })}
      />,
    );
    expect(screen.getByTestId('earn-phone-list-skeleton')).toBeTruthy();
    expect(screen.getByTestId('controls')).toBeTruthy();
  });

  it('says a list that could not be read in one line with Retry, reading the lists again (P192)', () => {
    const onRetryCatalog = jest.fn(async () => undefined);
    const model = buildModel({ trendingAssets: [] });
    const view = render(
      <EarnPhoneHomePage
        {...baseProps}
        model={model}
        onRetryCatalog={onRetryCatalog}
      />,
    );
    // The line every failed read has, alone: no rows of a list on its way
    const failed = screen.getByTestId('earn-phone-list-failed');
    expect(failed.children).toHaveLength(1);
    expect(screen.queryByTestId('earn-phone-list-skeleton')).toBeNull();
    fireEvent.click(screen.getByTestId('earn-phone-list-retry'));
    expect(onRetryCatalog).toHaveBeenCalledTimes(1);
    // Without its own retry the shared catalog's
    view.rerender(<EarnPhoneHomePage {...baseProps} model={model} />);
    fireEvent.click(screen.getByTestId('earn-phone-list-retry'));
    expect(model.retryAssets).toHaveBeenCalledTimes(1);
  });

  it('shows the FAQ under the list', () => {
    render(<EarnPhoneHomePage {...baseProps} model={buildModel()} />);
    expect(screen.getByTestId('faq')).toBeTruthy();
  });
});

describe("the phone home's sections and tabs", () => {
  it('keeps a holdings read failure out of the trending section', () => {
    const model = buildModel();
    const hold = { ...model.hold, failedSymbols: ['USDC'] };
    const view = render(
      <EarnPhoneHomePage
        {...baseProps}
        model={{ ...model, hold, isEmptyPortfolio: true }}
      />,
    );
    expect(screen.queryByTestId('earn-assets-retry')).toBeNull();
    view.rerender(
      <EarnPhoneHomePage {...baseProps} model={{ ...model, hold }} />,
    );
    fireEvent.click(screen.getByTestId('earn-assets-retry'));
    expect(hold.retry).toHaveBeenCalledTimes(1);
  });

  it('shows the holdings with a position, Trending tokens without one (P467)', () => {
    const view = render(
      <EarnPhoneHomePage {...baseProps} model={buildModel()} />,
    );
    expect(screen.getByTestId('holding').getAttribute('data-mode')).toBe(
      'holdings',
    );
    view.rerender(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel({ isEmptyPortfolio: true })}
      />,
    );
    expect(screen.getByTestId('holding').getAttribute('data-mode')).toBe(
      'trending',
    );
    // A watch account too: never a guide
    view.rerender(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel({ hasNoWallet: true })}
      />,
    );
    expect(screen.getByTestId('holding').getAttribute('data-mode')).toBe(
      'trending',
    );
    mockHolding.props?.onOpenTrendingRow({
      asset: { symbol: 'ETH', logoURI: 'ETH.png' },
      networkId: 'evm--1',
      offers: [{ key: 'lido' }],
    } as unknown as IEarnDesktopOfferRow);
    expect(mockPushOffers).toHaveBeenCalledWith(mockNavigation, {
      symbol: 'ETH',
      networkId: 'evm--1',
      logoURI: 'ETH.png',
      offerKey: 'lido',
      allNetworks: true,
    });
  });

  it('opens the kind Compare all asked for, once, the other filters let go (P466)', () => {
    const onHandled = jest.fn();
    const request = { category: 'stable' as const, at: 1 };
    const view = render(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        openCategoryRequest={request}
        onCategoryRequestHandled={onHandled}
      />,
    );
    expect(screen.getByTestId('controls').getAttribute('data-category')).toBe(
      'stable',
    );
    expect(rowKeys()).toEqual(['row-earn:USDC']);
    expect(onHandled).toHaveBeenCalledWith(request);
    expect(mockScrollToOffset).toHaveBeenCalled();
    act(() => mockControls.props?.onCategoryChange('all'));
    view.rerender(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        openCategoryRequest={request}
        onCategoryRequestHandled={onHandled}
      />,
    );
    expect(onHandled).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('controls').getAttribute('data-category')).toBe(
      'all',
    );
  });

  it('opens Loans as its own page where the tab has no content (native)', () => {
    const onOpenLoans = jest.fn();
    render(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        onOpenLoans={onOpenLoans}
      />,
    );
    fireEvent.click(screen.getByTestId('earn-phone-tab-loans'));
    expect(onOpenLoans).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('controls')).toBeTruthy();
  });

  it("shows the Loans tab's content, on a press or a link's request (web)", () => {
    const loans = <div data-testid="loans-preview" />;
    const view = render(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        loansContent={loans}
      />,
    );
    fireEvent.click(screen.getByTestId('earn-phone-tab-loans'));
    expect(screen.getByTestId('loans-preview')).toBeTruthy();
    expect(screen.queryByTestId('controls')).toBeNull();
    expect(rowKeys()).toEqual([]);
    fireEvent.click(screen.getByTestId('earn-phone-tab-earn'));
    expect(screen.queryByTestId('loans-preview')).toBeNull();
    // A link that asked for the borrow side
    view.rerender(
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        loansContent={loans}
        loansRequestAt={5}
      />,
    );
    expect(screen.getByTestId('loans-preview')).toBeTruthy();
  });

  it('selects Earn for a new home handoff and preserves manual selection on rerender', () => {
    const home = (earnRequestAt: number) => (
      <EarnPhoneHomePage
        {...baseProps}
        model={buildModel()}
        loansContent={<div data-testid="loans-preview" />}
        earnRequestAt={earnRequestAt}
      />
    );
    const view = render(home(1001));
    const earn = screen.getByTestId('earn-phone-tab-earn');
    const loans = screen.getByTestId('earn-phone-tab-loans');

    fireEvent.click(loans);
    expect(loans.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('loans-preview')).toBeTruthy();
    expect(screen.queryByTestId('controls')).toBeNull();

    view.rerender(home(1002));
    expect(earn.getAttribute('aria-selected')).toBe('true');
    expect(loans.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByTestId('controls')).toBeTruthy();
    expect(screen.queryByTestId('loans-preview')).toBeNull();

    fireEvent.click(loans);
    view.rerender(home(1002));
    expect(loans.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('loans-preview')).toBeTruthy();
  });
});

describe("the phone home's guide (P402, P456, P462)", () => {
  const guideHome = (patch: Partial<IEarnGuideHome> = {}): IEarnGuideHome => ({
    onEarn: jest.fn(),
    onConnectWallet: jest.fn(),
    onFold: jest.fn(),
    onOpenStep: jest.fn(),
    onHide: jest.fn(),
    ...patch,
  });

  it('hands the entry card to the section under the banner', () => {
    const guide = guideHome({ entry: 'wallet' });
    render(
      <EarnPhoneHomePage {...baseProps} model={buildModel()} guide={guide} />,
    );
    expect(mockHolding.props?.guide).toBe(guide);
    expect(screen.queryByTestId('guide-bar')).toBeNull();
  });

  it("shows the folded guide's bar over the list, opening the current step or hiding", () => {
    const guide = guideHome({ bar: { done: 1, total: 3 } });
    render(
      <EarnPhoneHomePage {...baseProps} model={buildModel()} guide={guide} />,
    );
    fireEvent.click(screen.getByText('open 1/3'));
    expect(guide.onOpenStep).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('hide guide'));
    expect(guide.onHide).toHaveBeenCalledTimes(1);
  });
});
