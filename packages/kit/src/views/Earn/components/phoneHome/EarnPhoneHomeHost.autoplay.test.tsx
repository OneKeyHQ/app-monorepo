/** @jest-environment jsdom */

import type { ComponentProps, PropsWithChildren, ReactElement } from 'react';

import { act, render } from '@testing-library/react';

import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import {
  requestEarnHomeCategory,
  requestEarnHomeLoansTab,
} from './earnHomeRequestStore';
import { EarnPhoneHomeHost } from './EarnPhoneHomeHost';

import type { EarnPhoneHomePage } from './EarnPhoneHomePage';
import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';

type IPageProps = ComponentProps<typeof EarnPhoneHomePage>;

const mockPage: { props?: IPageProps } = {};
const mockModelParams = jest.fn();
const mockLoansRequestAts: Array<number | undefined> = [];
let mockIsLoansPhase = false;
let mockIsGuidePhase = false;
const mockGuideHomeParams = jest.fn();
const mockGuideHome = {
  onEarn: jest.fn(),
  onConnectWallet: jest.fn(),
  onFold: jest.fn(),
  onOpenStep: jest.fn(),
  onHide: jest.fn(),
};

jest.mock('@onekeyhq/components', () => ({
  HeaderScrollGestureWrapper: ({
    children,
    onHorizontalSwipe,
    disableVerticalScroll,
    excludeBottomEdgeHeight,
  }: PropsWithChildren<{
    onHorizontalSwipe?: () => void;
    disableVerticalScroll?: boolean;
    excludeBottomEdgeHeight?: number;
  }>) => (
    <div
      data-testid="header-gesture"
      data-swipe={String(Boolean(onHorizontalSwipe))}
      data-vertical-disabled={String(Boolean(disableVerticalScroll))}
      data-exclude-bottom={excludeBottomEdgeHeight}
    >
      {children}
    </div>
  ),
  RefreshControl: ({ refreshing }: { refreshing: boolean }) => (
    <span data-testid="refresh-control" data-refreshing={String(refreshing)} />
  ),
  YStack: ({
    children,
    testID,
    display,
    opacity,
    pointerEvents,
    accessibilityElementsHidden,
    importantForAccessibility,
  }: PropsWithChildren<{
    testID?: string;
    display?: string;
    opacity?: number;
    pointerEvents?: string;
    accessibilityElementsHidden?: boolean;
    importantForAccessibility?: string;
  }>) => (
    <div
      data-testid={testID}
      data-display={display}
      data-opacity={opacity}
      data-pointer={pointerEvents}
      data-a11y-hidden={String(accessibilityElementsHidden)}
      data-a11y-mode={importantForAccessibility}
    >
      {children}
    </div>
  ),
  useScrollContentTabBarOffset: () => 83,
}));
jest.mock('../EarnHomeBanner', () => ({
  EARN_HOME_BANNER_BLOCK_HEIGHT: 230,
  EarnHomeBanner: ({ autoPlayEnabled }: { autoPlayEnabled: boolean }) => (
    <span data-testid="earn-banner" data-autoplay={String(autoPlayEnabled)} />
  ),
}));
jest.mock('./useEarnHomeModel', () => ({
  useEarnHomeModel: (params: unknown) => {
    mockModelParams(params);
    return { isModel: true };
  },
}));
jest.mock('./EarnPhoneHomePage', () => ({
  EarnPhoneHomePage: (props: IPageProps) => {
    mockPage.props = props;
    mockLoansRequestAts.push(props.loansRequestAt);
    const top = <div data-testid="top">{props.banner}</div>;
    return (
      <div data-testid="page">
        {props.wrapTop ? props.wrapTop(top as ReactElement) : top}
        {props.refreshControl}
      </div>
    );
  },
}));

const EMPTY_BANNERS: IEarnPageBannerListItem[] = [];
const EMPTY_FAQS: Array<{ question: string; answer: string }> = [];
const portfolioData = {} as IUseEarnPortfolioReturn;
const noop = () => undefined;
const refresh = jest.fn(async () => undefined);
const retryCatalog = jest.fn(async () => undefined);

function view({
  showContent = true,
  keepHiddenLayout = false,
  isActive = true,
  bannerAutoPlayEnabled = true,
  isPullRefreshing = false,
  onHeaderHorizontalSwipe,
}: {
  showContent?: boolean;
  keepHiddenLayout?: boolean;
  isActive?: boolean;
  bannerAutoPlayEnabled?: boolean;
  isPullRefreshing?: boolean;
  onHeaderHorizontalSwipe?: (direction: 'left' | 'right') => void;
} = {}) {
  return (
    <EarnPhoneHomeHost
      portfolioData={portfolioData}
      bannerList={EMPTY_BANNERS}
      isBannerLoading={false}
      faqList={EMPTY_FAQS}
      isFaqLoading={false}
      isActive={isActive}
      bannerAutoPlayEnabled={bannerAutoPlayEnabled}
      showContent={showContent}
      keepHiddenLayout={keepHiddenLayout}
      isPullRefreshing={isPullRefreshing}
      onRefresh={refresh}
      onRetryCatalog={retryCatalog}
      onOpenPortfolio={noop}
      onOpenLoans={noop}
      onHeaderHorizontalSwipe={onHeaderHorizontalSwipe}
    />
  );
}

jest.mock('../../earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) =>
    (phase === 'loans' && mockIsLoansPhase) ||
    (phase === 'guide' && mockIsGuidePhase),
}));
jest.mock('../desktopHome/useEarnGuideHome', () => ({
  useEarnGuideHome: (params: unknown) => {
    mockGuideHomeParams(params);
    return mockGuideHome;
  },
}));
jest.mock('./EarnPhoneLoansTab', () => ({
  EarnPhoneHomeLoansTab: () => <span data-testid="loans-tab" />,
}));

beforeEach(() => {
  mockPage.props = undefined;
  mockModelParams.mockReset();
  mockLoansRequestAts.length = 0;
  mockIsLoansPhase = false;
  mockIsGuidePhase = false;
  mockGuideHomeParams.mockReset();
});

it('retains hidden iOS pager layout without allowing touches, accessibility or autoplay', () => {
  const screen = render(
    view({
      showContent: false,
      keepHiddenLayout: true,
      isActive: false,
      bannerAutoPlayEnabled: false,
    }),
  );
  const host = screen.getByTestId('earn-phone-home-host');
  expect(host.getAttribute('data-display')).toBe('flex');
  expect(host.getAttribute('data-opacity')).toBe('0');
  expect(host.getAttribute('data-pointer')).toBe('none');
  expect(host.getAttribute('data-a11y-hidden')).toBe('true');
  expect(host.getAttribute('data-a11y-mode')).toBe('no-hide-descendants');
  expect(screen.getByTestId('earn-banner').getAttribute('data-autoplay')).toBe(
    'false',
  );

  screen.rerender(view({ keepHiddenLayout: true }));
  expect(host.getAttribute('data-display')).toBe('flex');
  expect(host.hasAttribute('data-opacity')).toBe(false);
  expect(host.hasAttribute('data-pointer')).toBe(false);
  expect(screen.getByTestId('earn-banner').getAttribute('data-autoplay')).toBe(
    'true',
  );
});

it('keeps other hosts hidden with display:none and pauses while visible during a transition', () => {
  const screen = render(
    view({ showContent: false, isActive: false, bannerAutoPlayEnabled: false }),
  );
  const host = screen.getByTestId('earn-phone-home-host');
  expect(host.getAttribute('data-display')).toBe('none');
  expect(host.hasAttribute('data-opacity')).toBe(false);
  screen.rerender(
    view({ keepHiddenLayout: true, bannerAutoPlayEnabled: false }),
  );
  expect(host.getAttribute('data-display')).toBe('flex');
  expect(screen.getByTestId('earn-banner').getAttribute('data-autoplay')).toBe(
    'false',
  );
});

it('leaves vertical drags and the banner to the list and the banner (OK-59963, OK-61516, OK-60606)', () => {
  const screen = render(view());
  const gesture = screen.getByTestId('header-gesture');
  expect(gesture.getAttribute('data-vertical-disabled')).toBe('true');
  expect(gesture.getAttribute('data-exclude-bottom')).toBe('230');
  // Under the outer pager the header claims no horizontal drag
  expect(gesture.getAttribute('data-swipe')).toBe('false');
  // The hero and the banner swipe the tabs where no pager does
  screen.rerender(view({ onHeaderHorizontalSwipe: noop }));
  expect(gesture.getAttribute('data-swipe')).toBe('true');
  expect(gesture.querySelector('[data-testid="earn-banner"]')).toBeTruthy();
});

it('refreshes by pulling down, above the tab bar, and polls only while active', () => {
  const screen = render(view({ isPullRefreshing: true, isActive: false }));
  expect(
    screen.getByTestId('refresh-control').getAttribute('data-refreshing'),
  ).toBe('true');
  expect(mockPage.props?.contentBottomInset).toBe(83);
  // No refresh button where pulling refreshes (Q8)
  expect(mockPage.props?.onRefresh).toBeUndefined();
  expect(mockPage.props?.onRetryCatalog).toBe(retryCatalog);
  expect(mockModelParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ isActive: false, portfolioData }),
  );
  // With the Loans phase off, the Loans tab opens Loans as its own page
  expect(mockPage.props?.loansContent).toBeUndefined();
  expect(mockPage.props?.onOpenLoans).toBe(noop);
});

it("hands the page Compare all's kind once (P466)", () => {
  render(view());
  expect(mockPage.props?.openCategoryRequest).toBeUndefined();
  act(() => requestEarnHomeCategory('stable'));
  const request = mockPage.props?.openCategoryRequest;
  expect(request?.category).toBe('stable');
  act(() => {
    if (request) mockPage.props?.onCategoryRequestHandled?.(request);
  });
  expect(mockPage.props?.openCategoryRequest).toBeUndefined();
});

it('draws the Loans tab with the Loans phase and opens it once for a link that asked (P5)', () => {
  mockIsLoansPhase = true;
  render(view());
  expect(Boolean(mockPage.props?.loansContent)).toBe(true);
  act(() => requestEarnHomeLoansTab());
  const asked = mockLoansRequestAts.filter((at) => at !== undefined);
  expect(asked.length).toBeGreaterThan(0);
  expect(new Set(asked).size).toBe(1);
  // Answered: neither this page nor a home mounting later is asked again
  expect(mockPage.props?.loansRequestAt).toBeUndefined();
  render(view());
  expect(mockPage.props?.loansRequestAt).toBeUndefined();
  expect(
    new Set(mockLoansRequestAts.filter((at) => at !== undefined)).size,
  ).toBe(1);
});

it('leaves a request for the Loans tab to a home with the Loans phase', () => {
  render(view());
  act(() => requestEarnHomeLoansTab());
  expect(mockPage.props?.loansContent).toBeUndefined();
  expect(mockLoansRequestAts.filter((at) => at !== undefined)).toHaveLength(0);
  mockIsLoansPhase = true;
  render(view());
  expect(
    mockLoansRequestAts.filter((at) => at !== undefined).length,
  ).toBeGreaterThan(0);
  expect(mockPage.props?.loansRequestAt).toBeUndefined();
});

it("runs the home's guide in its phase only, handing it to the page (Phase 6)", () => {
  const first = render(view());
  expect(mockGuideHomeParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ model: { isModel: true }, enabled: false }),
  );
  expect(mockPage.props?.guide).toBe(mockGuideHome);
  first.unmount();
  mockIsGuidePhase = true;
  render(view());
  expect(mockGuideHomeParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: true }),
  );
});
