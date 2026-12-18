/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { getMarketMobileBannerHeaderHeight } from '../../layouts/mobileLayoutUtils';
import { MarketTestIDs } from '../../testIDs';

import {
  MarketBannerLayout,
  MarketBannerList,
  MarketBannerProvider,
} from './MarketBannerList';

import type { useMarketBannerList } from './useMarketBannerList';

let mockState: ReturnType<typeof useMarketBannerList>;
let mockIsSmallScreen = true;
jest.mock('./useMarketBannerList', () => ({
  useMarketBannerList: () => mockState,
}));
jest.mock('./useToMarketBannerDetail', () => ({
  useToMarketBannerDetail: () => jest.fn(),
}));
jest.mock('./MarketBannerItem', () => ({
  MarketBannerItem: ({
    item,
    divided,
  }: {
    item: { _id: string };
    divided?: boolean;
  }) => (
    <div data-testid="banner" data-divided={String(divided)}>
      {item._id}
    </div>
  ),
}));
jest.mock('./MarketBannerDesktopScroller', () => ({
  MarketBannerDesktopScroller: ({
    children,
    divided,
  }: PropsWithChildren<{ divided: boolean }>) => (
    <div data-testid="desktop-web-scroller" data-divided={String(divided)}>
      <div data-testid="market-banner-scroll-view">{children}</div>
    </div>
  ),
}));
jest.mock('./MarketBannerItemSkeleton', () => ({
  MarketBannerItemSkeleton: () => <div data-testid="skeleton" />,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/components', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  return {
    s: (value: number) => value,
    ScrollGuard: ({ children }: PropsWithChildren) => <div>{children}</div>,
    ScrollView: ({
      children,
      opacity,
      h,
    }: PropsWithChildren<{ opacity?: number; h?: number }>) => (
      <div
        data-testid="mobile-banner-container"
        data-height={h}
        aria-hidden={opacity === 0 ? true : undefined}
      >
        {children}
      </div>
    ),
    XStack: ({ children, pt }: PropsWithChildren<{ pt?: string }>) => (
      <div data-testid="reserved-space" data-padding-top={pt}>
        {children}
      </div>
    ),
    YStack: forwardRef<
      HTMLDivElement,
      PropsWithChildren<{
        opacity?: number;
        top?: number;
        'aria-hidden'?: boolean;
      }>
    >(({ children, opacity, top, 'aria-hidden': ariaHidden }, ref) => (
      <div ref={ref} style={{ opacity, top }} aria-hidden={ariaHidden}>
        {children}
      </div>
    )),
    useMedia: () => ({ md: mockIsSmallScreen }),
  };
});

function Page() {
  return (
    <MarketBannerProvider>
      <MarketBannerList />
    </MarketBannerProvider>
  );
}
const populated = (id = 'banner') => ({
  bannerList: [{ _id: id }] as ReturnType<
    typeof useMarketBannerList
  >['bannerList'],
  isLoading: false,
  isFetched: true,
  scope: 'en-US:false',
});

beforeEach(() => {
  mockIsSmallScreen = true;
  platformEnv.isNative = true;
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps native tablet banner padding aligned with the fixed header height', () => {
  mockIsSmallScreen = false;
  mockState = populated();
  render(<Page />);
  expect(screen.getByTestId('reserved-space').dataset.paddingTop).toBe('$4');
});

it('divides desktop web banners only when every card has token previews', () => {
  platformEnv.isNative = false;
  mockIsSmallScreen = false;
  mockState = populated('legacy');
  const { rerender } = render(<Page />);
  const scroller = () => screen.getByTestId('desktop-web-scroller');
  expect(scroller().dataset.divided).toBe('false');
  mockState = {
    ...populated(),
    bannerList: [{ ...populated('modern').bannerList[0], tokens: [] }],
  };
  rerender(<Page />);
  expect(scroller().dataset.divided).toBe('true');
  mockState = {
    ...mockState,
    bannerList: [...mockState.bannerList, ...populated('legacy').bannerList],
  };
  rerender(<Page />);
  expect(scroller().dataset.divided).toBe('false');
  // The cards follow the same decision, so a mixed row never mixes layouts.
  expect(
    screen.getAllByTestId('banner').map((node) => node.dataset.divided),
  ).toEqual(['false', 'false']);
});

it('keeps the desktop scroll host when initial placeholders become cards', () => {
  platformEnv.isNative = false;
  mockIsSmallScreen = false;
  mockState = {
    bannerList: [],
    isLoading: true,
    isFetched: false,
    scope: 'en-US:false',
  };
  const { rerender } = render(<Page />);
  const host = screen.getByTestId('desktop-web-scroller');
  expect(screen.getAllByTestId('skeleton')).toHaveLength(7);

  mockState = populated();
  rerender(<Page />);

  expect(screen.getByTestId('desktop-web-scroller')).toBe(host);
  expect(screen.queryByTestId('skeleton')).toBeNull();
  expect(screen.getByTestId('banner')).toBeTruthy();
});

it('shows the rendered headline in the recovery cover instead of restarting it', () => {
  const header = Object.assign(document.createElement('div'), {
    measure: jest.fn(),
    measureInWindow: jest.fn(),
    measureLayout: jest.fn(),
  });
  const headline = document.createElement('div');
  headline.textContent = 'Currently selected headline';
  headline.style.transform = 'translateY(-28px)';
  header.append(headline);
  render(
    <MarketBannerLayout
      active
      headerRef={{ current: header }}
      stickyHeaderRef={{ current: null }}
    >
      <div>Table</div>
    </MarketBannerLayout>,
  );
  expect(screen.getByText('Currently selected headline').style.transform).toBe(
    'translateY(-28px)',
  );
});

it.each([0, 690])(
  'keeps the banner aligned until pager insets are ready on entry and refocus (scrollLeft=%s)',
  async (scrollLeft) => {
    const frameApi: {
      requestAnimationFrame: (callback: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    } = globalThis;
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    jest
      .spyOn(frameApi, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        frameId += 1;
        frames.set(frameId, callback);
        return frameId;
      });
    jest
      .spyOn(frameApi, 'cancelAnimationFrame')
      .mockImplementation((id: number) => {
        frames.delete(id);
      });
    const paintFrame = () => {
      const pending = [...frames.values()];
      frames.clear();
      act(() => pending.forEach((callback) => callback(0)));
    };
    platformEnv.isNative = false;
    mockIsSmallScreen = false;
    mockState = {
      ...populated(),
      bannerList: [],
      isLoading: true,
      isFetched: false,
    };
    const stackMethods = {
      measure: jest.fn(),
      measureInWindow: jest.fn(),
      measureLayout: jest.fn(),
    };
    const header = Object.assign(document.createElement('div'), stackMethods);
    const stickyHeader = Object.assign(
      document.createElement('div'),
      stackMethods,
    );
    const headerRect = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 400,
      bottom: 224,
      width: 400,
      height: 224,
      toJSON: jest.fn(),
    };
    const measureHeader = jest
      .spyOn(header, 'getBoundingClientRect')
      .mockReturnValue(headerRect);
    jest
      .spyOn(stickyHeader, 'getBoundingClientRect')
      .mockReturnValue({ ...headerRect, height: 108, bottom: 108 });
    const sourceHeader = () => (
      <MarketBannerProvider>
        <div data-testid="highlight-header">Selected headline</div>
        <MarketBannerList compactTopSpacing />
      </MarketBannerProvider>
    );
    const sourceView = render(sourceHeader(), { container: header });
    const page = (active: boolean) => (
      <MarketBannerProvider>
        <MarketBannerLayout
          headerRef={{ current: header }}
          stickyHeaderRef={{ current: stickyHeader }}
          active={active}
        >
          <div data-testid="pager" data-collapsible-pager-active="true">
            <div data-testid={MarketTestIDs.bannerScrollView} />
            Table
          </div>
        </MarketBannerLayout>
      </MarketBannerProvider>
    );
    const { rerender } = render(page(true));
    const pager = screen.getByTestId('pager');
    expect(screen.getAllByTestId('skeleton')).toHaveLength(7);
    expect(pager.closest('[aria-hidden="true"]')).toBeTruthy();

    await act(async () => {
      pager.style.setProperty('--ok-collapsible-pager-header-inset', '224px');
      pager.style.setProperty('--ok-collapsible-pager-sticky-inset', '0px');
    });
    expect(screen.getAllByTestId('skeleton')).toHaveLength(7);
    expect(pager.closest('[aria-hidden="true"]')).toBeTruthy();

    await act(async () => {
      pager.style.setProperty('--ok-collapsible-pager-sticky-inset', '108px');
    });
    expect(screen.getAllByTestId('skeleton')).toHaveLength(7);
    expect(pager.closest('[aria-hidden="true"]')).toBeNull();
    paintFrame();
    expect(screen.getAllByTestId('skeleton')).toHaveLength(7);
    paintFrame();
    expect(screen.queryByTestId('skeleton')).toBeNull();

    mockState = populated();
    sourceView.rerender(sourceHeader());
    const scrollHost = within(pager).getByTestId(
      MarketTestIDs.bannerScrollView,
    );
    scrollHost.scrollLeft = scrollLeft;
    const sourceScroller = header.querySelector<HTMLElement>(
      `[data-testid="${MarketTestIDs.bannerScrollView}"]`,
    );
    if (sourceScroller) sourceScroller.scrollLeft = scrollLeft;
    const expectAlignedCover = () => {
      expect(
        screen.getByTestId('highlight-header').closest('[aria-hidden="true"]'),
      ).toBeTruthy();
      const cover = screen
        .getAllByTestId(MarketTestIDs.bannerScrollView)
        .find((element) => element !== scrollHost);
      expect(cover?.scrollLeft).toBe(scrollLeft);
      expect(scrollHost.scrollLeft).toBe(scrollLeft);
    };
    measureHeader.mockReturnValue({ ...headerRect, top: -224 });
    rerender(page(false));
    expectAlignedCover();
    pager.style.removeProperty('--ok-collapsible-pager-header-inset');
    pager.style.removeProperty('--ok-collapsible-pager-sticky-inset');
    rerender(page(true));
    expectAlignedCover();
    expect(screen.queryByTestId('skeleton')).toBeNull();
    expect(screen.getByTestId('banner')).toBeTruthy();
    expect(
      screen
        .getByTestId('banner')
        .closest('[aria-hidden="true"]')
        ?.getAttribute('style'),
    ).toContain('top: -224px');
    expect(pager.closest('[aria-hidden="true"]')).toBeTruthy();

    await act(async () => {
      pager.style.setProperty('--ok-collapsible-pager-header-inset', '224px');
      pager.style.setProperty('--ok-collapsible-pager-sticky-inset', '108px');
    });
    expect(pager.closest('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByTestId('banner')).toBeTruthy();
    expectAlignedCover();
    paintFrame();
    expect(screen.getByTestId('banner')).toBeTruthy();
    expectAlignedCover();
    paintFrame();
    expect(screen.queryByTestId('banner')).toBeNull();
    expect(scrollHost.scrollLeft).toBe(scrollLeft);
    expect(screen.queryByTestId('highlight-header')).toBeNull();
  },
);

it.each([
  {
    label: 'Retina subpixel width drift from untransformedHeight()',
    rectWidth: 1439.5,
    offsetWidth: 1440,
    headerHeight: 284,
    stickyHeight: 164,
    headerInset: `${284 / (1439.5 / 1440)}px`,
    stickyInset: `${164 / (1439.5 / 1440)}px`,
  },
  {
    label: 'exact integer insets with subpixel width layout',
    rectWidth: 1439.5,
    offsetWidth: 1440,
    headerHeight: 284,
    stickyHeight: 164,
    headerInset: '284px',
    stickyInset: '164px',
  },
  {
    label: 'ancestor CSS transform scale with untransformed pager insets',
    rectWidth: 1296,
    offsetWidth: 1440,
    headerHeight: 255.6,
    stickyHeight: 147.6,
    headerInset: '284px',
    stickyInset: '164px',
  },
])(
  'reveals the desktop pager when insets match under $label',
  async ({
    rectWidth,
    offsetWidth,
    headerHeight,
    stickyHeight,
    headerInset,
    stickyInset,
  }) => {
    platformEnv.isNative = false;
    mockIsSmallScreen = false;
    mockState = populated();
    const stackMethods = {
      measure: jest.fn(),
      measureInWindow: jest.fn(),
      measureLayout: jest.fn(),
    };
    const header = Object.assign(document.createElement('div'), stackMethods);
    const stickyHeader = Object.assign(
      document.createElement('div'),
      stackMethods,
    );
    Object.defineProperty(header, 'offsetWidth', { value: offsetWidth });
    Object.defineProperty(stickyHeader, 'offsetWidth', { value: offsetWidth });
    jest.spyOn(header, 'getBoundingClientRect').mockReturnValue({
      x: 72.5,
      y: 52.5,
      top: 52.5,
      left: 72.5,
      right: 72.5 + rectWidth,
      bottom: 52.5 + headerHeight,
      width: rectWidth,
      height: headerHeight,
      toJSON: jest.fn(),
    });
    jest.spyOn(stickyHeader, 'getBoundingClientRect').mockReturnValue({
      x: 72.5,
      y: 52.5 + headerHeight,
      top: 52.5 + headerHeight,
      left: 72.5,
      right: 72.5 + rectWidth,
      bottom: 52.5 + headerHeight + stickyHeight,
      width: rectWidth,
      height: stickyHeight,
      toJSON: jest.fn(),
    });
    render(
      <MarketBannerProvider>
        <MarketBannerLayout
          headerRef={{ current: header }}
          stickyHeaderRef={{ current: stickyHeader }}
          active
        >
          <div data-testid="pager" data-collapsible-pager-active="true">
            Table
          </div>
        </MarketBannerLayout>
      </MarketBannerProvider>,
    );
    const pager = screen.getByTestId('pager');
    expect(pager.closest('[aria-hidden="true"]')).toBeTruthy();

    // Still hidden when insets are stale/mismatched.
    await act(async () => {
      pager.style.setProperty('--ok-collapsible-pager-header-inset', '200px');
      pager.style.setProperty('--ok-collapsible-pager-sticky-inset', '0px');
    });
    expect(pager.closest('[aria-hidden="true"]')).toBeTruthy();

    await act(async () => {
      pager.style.setProperty(
        '--ok-collapsible-pager-header-inset',
        headerInset,
      );
      pager.style.setProperty(
        '--ok-collapsible-pager-sticky-inset',
        stickyInset,
      );
    });
    expect(pager.closest('[aria-hidden="true"]')).toBeNull();
  },
);

it('does not insert a banner after the native page has started without one', () => {
  mockState = {
    bannerList: [],
    isLoading: false,
    isFetched: true,
    scope: 'en-US:false',
  };
  const { rerender } = render(<Page />);
  mockState = populated();
  rerender(<Page />);
  expect(screen.queryByTestId('banner')).toBeNull();
});

it('keeps the occupied header height when a refresh removes all banners', () => {
  mockState = populated();
  const { rerender } = render(<Page />);
  expect(screen.getByTestId('banner')).toBeTruthy();
  mockState = {
    bannerList: [],
    isLoading: false,
    isFetched: true,
    scope: 'en-US:false',
  };
  rerender(<Page />);
  expect(
    screen.getByTestId('banner').closest('[aria-hidden=true]'),
  ).toBeTruthy();
});

it('retains the latest successful banners when a refresh removes them', () => {
  mockState = populated('legacy');
  const { rerender } = render(<Page />);
  mockState = populated('modern');
  rerender(<Page />);
  mockState = { ...populated(), bannerList: [] };
  rerender(<Page />);
  expect(screen.getByTestId('banner').textContent).toBe('modern');
  expect(
    screen.getByTestId('banner').closest('[aria-hidden=true]'),
  ).toBeTruthy();
});

it('reevaluates banner visibility when the locale has cached banners', () => {
  mockState = { ...populated(), bannerList: [] };
  const { rerender } = render(<Page />);
  mockState = { ...populated(), scope: 'zh-CN:false' };
  rerender(<Page />);
  expect(screen.getByTestId('banner')).toBeTruthy();
});

it('shows the first successful banners after an initial request failure', () => {
  mockState = { ...populated(), bannerList: [], isFetched: false };
  const { rerender } = render(<Page />);
  expect(screen.queryByTestId('banner')).toBeNull();
  mockState = populated();
  rerender(<Page />);
  expect(screen.getByTestId('banner')).toBeTruthy();
  mockState = { ...populated(), bannerList: [] };
  rerender(<Page />);
  expect(
    screen.getByTestId('banner').closest('[aria-hidden=true]'),
  ).toBeTruthy();
});

it('locks an empty header only after a successful retry returns no banners', () => {
  mockState = { ...populated(), bannerList: [], isFetched: false };
  const { rerender } = render(<Page />);
  mockState = { ...populated(), bannerList: [] };
  rerender(<Page />);
  mockState = populated();
  rerender(<Page />);
  expect(screen.queryByTestId('banner')).toBeNull();
});

it.each([true, false])(
  'matches the header height for legacy, modern and mixed cards (native=%s)',
  (native) => {
    platformEnv.isNative = native;
    mockState = populated('legacy');
    const { rerender } = render(<Page />);
    const expectHeight = (height: number) => {
      expect(getMarketMobileBannerHeaderHeight(mockState.bannerList)).toBe(
        height,
      );
      expect(screen.getByTestId('mobile-banner-container').dataset.height).toBe(
        String(height),
      );
    };
    expectHeight(150);
    mockState = {
      ...populated(),
      bannerList: [{ ...populated('modern').bannerList[0], tokens: [] }],
    };
    rerender(<Page />);
    expectHeight(212);
    mockState = {
      ...mockState,
      bannerList: [...mockState.bannerList, ...populated('legacy').bannerList],
    };
    rerender(<Page />);
    expectHeight(212);
    if (native) {
      mockState = { ...mockState, bannerList: [] };
      rerender(<Page />);
      expect(screen.getByTestId('mobile-banner-container').dataset.height).toBe(
        '212',
      );
    }
    mockState = populated('legacy');
    rerender(<Page />);
    expectHeight(150);
  },
);
