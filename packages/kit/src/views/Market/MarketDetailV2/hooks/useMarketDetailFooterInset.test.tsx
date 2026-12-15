/** @jest-environment jsdom */
import { useMemo } from 'react';
import type { ReactNode } from 'react';

import { renderHook } from '@testing-library/react';

import { MarketTwoColumnContext } from '../../MarketTabLayout/MarketTwoColumnContext';

import {
  useMarketDetailFooterInset,
  useMarketDetailFooterSkeletonInset,
  useMarketDetailTabBarSpace,
} from './useMarketDetailFooterInset';

const TAB_BAR_HEIGHT = 77;
const SAFE_AREA_BOTTOM = 20;

let mockIsTabBarVisible = true;
// Native reports 0 for a hidden bar, and the height a moment after it is back.
let mockMeasuredHeight = TAB_BAR_HEIGHT;
let mockTwoColumn = { canFullscreen: true, isListShown: true };
jest.mock('@onekeyhq/components', () => ({
  useSafeAreaInsets: () => ({ bottom: SAFE_AREA_BOTTOM }),
  useScrollContentTabBarOffset: () => mockMeasuredHeight,
  usePageFooterSafeAreaBottom: () =>
    mockIsTabBarVisible ? 0 : SAFE_AREA_BOTTOM,
  usePageFooterTabBarHeight: () =>
    mockIsTabBarVisible ? mockMeasuredHeight || SAFE_AREA_BOTTOM : 0,
}));

const noop = () => {};
function Wrapper({ children }: { children: ReactNode }) {
  const { canFullscreen, isListShown } = mockTwoColumn;
  const value = useMemo(
    () => ({
      canFullscreen,
      isListShown,
      isFullscreen: !isListShown,
      toggleFullscreen: noop,
      setChartFullscreen: noop,
    }),
    [canFullscreen, isListShown],
  );
  return (
    <MarketTwoColumnContext.Provider value={value}>
      {children}
    </MarketTwoColumnContext.Provider>
  );
}

function renderInsets() {
  return renderHook(
    () => ({
      footer: useMarketDetailFooterInset(),
      skeleton: useMarketDetailFooterSkeletonInset(),
      withoutFooter: useMarketDetailTabBarSpace(),
    }),
    { wrapper: Wrapper },
  );
}

beforeEach(() => {
  mockIsTabBarVisible = true;
  mockMeasuredHeight = TAB_BAR_HEIGHT;
  mockTwoColumn = { canFullscreen: true, isListShown: true };
});

it('lifts the trade buttons and their placeholder clear of the tab bar beside the list', () => {
  const { footer, skeleton, withoutFooter } = renderInsets().result.current;
  expect(footer).toBeGreaterThan(TAB_BAR_HEIGHT);
  expect(skeleton).toBe(footer);
  expect(withoutFooter).toBe(TAB_BAR_HEIGHT);
});

it('moves the buttons once, without waiting for the tab bar to slide', () => {
  const { result, rerender } = renderInsets();
  const besideList = result.current.footer;

  // Full screen: the bar is still on its way out.
  mockTwoColumn = { canFullscreen: true, isListShown: false };
  rerender();
  expect(result.current.footer).toBe(SAFE_AREA_BOTTOM);
  expect(result.current.withoutFooter).toBe(0);
  mockIsTabBarVisible = false;
  mockMeasuredHeight = 0;
  rerender();
  expect(result.current.footer).toBe(SAFE_AREA_BOTTOM);

  // Beside the list again: the bar has yet to show, then to be measured.
  mockTwoColumn = { canFullscreen: true, isListShown: true };
  rerender();
  expect(result.current.footer).toBe(besideList);
  mockIsTabBarVisible = true;
  rerender();
  expect(result.current.footer).toBe(besideList);
  mockMeasuredHeight = TAB_BAR_HEIGHT;
  rerender();
  expect(result.current.footer).toBe(besideList);
});

it('keeps a one-column detail clear of a tab bar it has not hidden yet', () => {
  mockTwoColumn = { canFullscreen: false, isListShown: false };
  const { result, rerender } = renderInsets();
  expect(result.current).toEqual({
    footer: TAB_BAR_HEIGHT,
    skeleton: SAFE_AREA_BOTTOM,
    withoutFooter: 0,
  });
  mockIsTabBarVisible = false;
  mockMeasuredHeight = 0;
  rerender();
  expect(result.current.footer).toBe(SAFE_AREA_BOTTOM);
});
