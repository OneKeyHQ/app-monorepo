/** @jest-environment jsdom */
import { useMemo } from 'react';
import type { ComponentProps, PropsWithChildren } from 'react';

import { act, render, renderHook, screen } from '@testing-library/react';

import {
  clearHideTabBarRequests,
  isTabBarHiddenByRequest,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { MarketTwoColumnContext } from '../../MarketTabLayout/MarketTwoColumnContext';

import {
  MarketDetailFooterFrame,
  useMarketDetailTabBarSpace,
} from './MarketDetailFooterFrame';

const TAB_BAR_HEIGHT = 77;
const SAFE_AREA_BOTTOM = 20;
const WINDOW_WIDTH = 1200;
const DETAIL_WIDTH = 600;
const PADDING = 20;

let mockIsTabBarVisible = true;

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    ...props
  }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID} data-props={JSON.stringify(props)}>
      {children}
    </div>
  );
  return {
    Divider: () => null,
    Stack: Box,
    YStack: Box,
    useSafeAreaInsets: () => ({ bottom: SAFE_AREA_BOTTOM }),
    useScrollContentTabBarOffset: () => TAB_BAR_HEIGHT,
    usePageFooterSafeAreaBottom: () =>
      mockIsTabBarVisible ? 0 : SAFE_AREA_BOTTOM,
    usePageFooterTabBarHeight: () => (mockIsTabBarVisible ? TAB_BAR_HEIGHT : 0),
  };
});
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({
      children,
      testID,
      style,
    }: PropsWithChildren<{ testID?: string; style: object[] }>) => (
      <div
        data-testid={testID}
        data-props={JSON.stringify(Object.assign({}, ...style))}
      >
        {children}
      </div>
    ),
  },
  useAnimatedStyle: (style: () => unknown) => style(),
  useReducedMotion: () => false,
}));
// Moves stop where they start until the test ends them by hand.
let mockEndMove: (() => void) | undefined;
jest.mock(
  '@onekeyhq/kit/src/components/InPageTwoColumn/useSteppedMotion',
  () => {
    const { useRef } = jest.requireActual<typeof import('react')>('react');
    return {
      useSteppedMotion: ({
        initial,
        onEnd,
      }: {
        initial: 0 | 1;
        onEnd: (at: 0 | 1) => void;
      }) => {
        const value = useRef({ value: initial }).current;
        const target = useRef(initial);
        const moveTo = useRef((to: 0 | 1, isAnimated: boolean) => {
          if (to === target.current) return;
          target.current = to;
          const end = () => {
            value.value = to;
          };
          if (!isAnimated) end();
          mockEndMove = () => {
            end();
            onEnd(to);
          };
        }).current;
        return { value, moveTo };
      },
    };
  },
);
const mockPlatformEnv = { isNativeIOSPad: true };
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));

type IContext = ComponentProps<typeof MarketTwoColumnContext.Provider>['value'];
const noop = () => {};

function readProps(testID: string) {
  return JSON.parse(
    screen.getByTestId(testID).getAttribute('data-props') ?? '{}',
  ) as {
    mt?: number;
    pb?: number;
    width?: number;
    transform?: { translateX?: number; translateY?: number }[];
  };
}

const besideList: IContext = {
  canFullscreen: true,
  isListShown: true,
  isListPageOpen: false,
  isFullscreen: false,
  toggleFullscreen: noop,
  setChartFullscreen: noop,
};
const oneColumn = { canFullscreen: false, isListShown: false };

function wrapIn(context: Partial<IContext>) {
  return function Wrapper({ children }: PropsWithChildren) {
    const value = useMemo(() => ({ ...besideList, ...context }), []);
    return (
      <MarketTwoColumnContext.Provider value={value}>
        {children}
      </MarketTwoColumnContext.Provider>
    );
  };
}

function renderFooter(context: Partial<IContext>, isPlaceholder?: boolean) {
  return render(
    <MarketDetailFooterFrame isPlaceholder={isPlaceholder}>
      <span>buttons</span>
    </MarketDetailFooterFrame>,
    { wrapper: wrapIn(context) },
  );
}

// Where the buttons sit inside the detail, whose left and bottom edges move
// with the columns.
function readButtons() {
  const moved = readProps('market-detail-footer-moved');
  const content = readProps('market-detail-footer-content');
  const left = PADDING + (content.transform?.[0]?.translateX ?? 0);
  const width = content.width ?? 0;
  return {
    left,
    right: left + width,
    bottom:
      (readProps('market-detail-footer-inset').pb ?? 0) -
      (moved.transform?.[0]?.translateY ?? 0),
  };
}

const motionAt = (value: number) => ({
  progress: { value } as NonNullable<IContext['detailMotion']>['progress'],
  besideListWidth: DETAIL_WIDTH,
  fullWidth: WINDOW_WIDTH,
});

beforeEach(() => {
  mockPlatformEnv.isNativeIOSPad = true;
  mockIsTabBarVisible = true;
  clearHideTabBarRequests();
});

it('fills the half beside the list, clear of the tab bar', () => {
  renderFooter({ detailMotion: motionAt(0) });
  const buttons = readButtons();
  expect(buttons.left).toBe(PADDING);
  expect(buttons.right).toBe(DETAIL_WIDTH - PADDING);
  expect(buttons.bottom).toBeGreaterThan(TAB_BAR_HEIGHT);
  expect(readProps('market-detail-footer').mt).toBe(0);
});

it('starts the push from where the buttons were beside the list', () => {
  const { unmount } = renderFooter({ detailMotion: motionAt(0) });
  const start = readButtons();
  unmount();
  renderFooter({ isListShown: false, detailMotion: motionAt(0) });
  expect(readButtons()).toEqual(start);
});

it('ends the push centered at a readable width above the home indicator', () => {
  renderFooter({ isListShown: false, detailMotion: motionAt(1) });
  const buttons = readButtons();
  expect(buttons.right - buttons.left).toBe(640);
  expect((buttons.left + buttons.right) / 2).toBe(WINDOW_WIDTH / 2);
  expect(buttons.bottom).toBe(SAFE_AREA_BOTTOM);
  // The page above ends where the footer now starts.
  const { mt = 0 } = readProps('market-detail-footer');
  const moved = readProps('market-detail-footer-moved');
  expect(mt).toBeLessThan(0);
  expect(moved.transform?.[0]?.translateY).toBe(-mt);
});

it('moves the buttons evenly between the two places', () => {
  const places = [0, 0.5, 1].map((value) => {
    const { unmount } = renderFooter({
      isListShown: false,
      detailMotion: motionAt(value),
    });
    const buttons = readButtons();
    unmount();
    return buttons;
  });
  expect(places[1].left).toBe((places[0].left + places[2].left) / 2);
  expect(places[1].bottom).toBe((places[0].bottom + places[2].bottom) / 2);
});

it('sits at the bottom of the window beside a page that hides the tab bar', () => {
  renderFooter({ isListPageOpen: true, detailMotion: motionAt(0) });
  const buttons = readButtons();
  expect(buttons.left).toBe(PADDING);
  expect(buttons.bottom).toBe(SAFE_AREA_BOTTOM);
  // The page above ends where the footer now starts.
  const { mt = 0 } = readProps('market-detail-footer');
  const moved = readProps('market-detail-footer-moved');
  expect(mt).toBeLessThan(0);
  expect(moved.transform?.[0]?.translateY).toBe(-mt);
});

it('stays at the bottom while a detail beside such a page goes full screen', () => {
  renderFooter({
    isListPageOpen: true,
    isListShown: false,
    detailMotion: motionAt(0.5),
  });
  expect(readButtons().bottom).toBe(SAFE_AREA_BOTTOM);
});

it('moves with the tab bar as the page beside it opens and closes', () => {
  const footer = (isListPageOpen: boolean) => (
    <MarketTwoColumnContext.Provider
      // oxlint-disable-next-line react/jsx-no-constructed-context-values
      value={{ ...besideList, isListPageOpen, detailMotion: motionAt(0) }}
    >
      <MarketDetailFooterFrame>
        <span>buttons</span>
      </MarketDetailFooterFrame>
    </MarketTwoColumnContext.Provider>
  );
  const { rerender } = render(footer(false));
  const up = readButtons().bottom;

  rerender(footer(true));
  expect(readButtons().bottom).toBe(up);
  expect(readProps('market-detail-footer').mt).toBeLessThan(0);
  act(() => mockEndMove?.());
  rerender(footer(true));
  expect(readButtons().bottom).toBe(SAFE_AREA_BOTTOM);

  // The page beside it closes and lets go of the tab bar, which would cover the
  // buttons on their way up. The page above keeps its room until they are there.
  expect(isTabBarHiddenByRequest()).toBe(false);
  rerender(footer(false));
  expect(isTabBarHiddenByRequest()).toBe(true);
  expect(readButtons().bottom).toBe(SAFE_AREA_BOTTOM);
  expect(readProps('market-detail-footer').mt).toBeLessThan(0);
  act(() => mockEndMove?.());
  expect(isTabBarHiddenByRequest()).toBe(false);
  expect(readButtons().bottom).toBe(up);
  expect(readProps('market-detail-footer').mt).toBe(0);
});

it('keeps the plain footer in one column, at a readable width on an iPad', () => {
  const { unmount } = renderFooter(oneColumn);
  expect(screen.queryByTestId('market-detail-footer-moved')).toBeNull();
  expect(readProps('market-detail-footer-content')).toEqual({
    w: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  });
  unmount();
  mockPlatformEnv.isNativeIOSPad = false;
  renderFooter(oneColumn);
  expect(readProps('market-detail-footer-content')).toEqual({});
});

it('keeps a one-column footer clear of a tab bar it has not hidden yet', () => {
  const { unmount } = renderFooter(oneColumn);
  expect(readProps('market-detail-footer-inset').pb).toBe(TAB_BAR_HEIGHT);
  unmount();
  mockIsTabBarVisible = false;
  renderFooter(oneColumn);
  expect(readProps('market-detail-footer-inset').pb).toBe(SAFE_AREA_BOTTOM);
});

it('gives the placeholder the place of the footer once the tab bar is hidden', () => {
  renderFooter(oneColumn, true);
  expect(readProps('market-detail-footer-inset').pb).toBe(SAFE_AREA_BOTTOM);
});

it('leaves room for the tab bar under a detail without a footer', () => {
  const read = (context: Partial<IContext>) =>
    renderHook(() => useMarketDetailTabBarSpace(), {
      wrapper: wrapIn(context),
    }).result.current;
  expect(read({})).toBe(TAB_BAR_HEIGHT);
  expect(read({ isListShown: false })).toBe(0);
  expect(read({ isListPageOpen: true })).toBe(0);
  expect(read(oneColumn)).toBe(0);
});
