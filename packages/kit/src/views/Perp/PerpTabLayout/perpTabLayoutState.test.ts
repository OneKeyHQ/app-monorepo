/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  getPerpPairScreenOptions,
  openPerpPairBesideList,
  openPerpPairFromModal,
  useIsPerpTabInFront,
} from './perpTabLayoutState';

let mockIsTwoColumn = true;
let mockRootState: unknown;
const mockCalls: unknown[][] = [];

jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => mockIsTwoColumn,
  resetAboveMainRoute: () => mockCalls.push(['resetAboveMainRoute']),
  rootNavigationRef: {
    current: {
      navigate: (...args: unknown[]) => mockCalls.push(['navigate', ...args]),
      addListener: () => () => undefined,
      getRootState: () => mockRootState,
    },
  },
}));

const modal = {
  popStack: () => mockCalls.push(['popStack']),
  replace: (...args: unknown[]) => mockCalls.push(['replace', ...args]),
};
const openedBesideList = [
  'navigate',
  ERootRoutes.Main,
  {
    screen: ETabRoutes.Perp,
    params: {
      screen: EModalPerpRoutes.MobilePerpSimpleMarket,
      params: { coin: 'ETH' },
      initial: false,
      pop: true,
    },
  },
];

beforeEach(() => {
  mockIsTwoColumn = true;
  mockCalls.length = 0;
});

it('opens a pair in the Perps tab, in place of the one there', () => {
  openPerpPairBesideList({ coin: 'ETH' });
  expect(mockCalls).toEqual([openedBesideList]);
});

// A modal can lie over another one, such as the history over the deposit form.
it('closes every modal before the pair one picked opens beside the list', () => {
  openPerpPairFromModal(modal, { coin: 'ETH' });
  expect(mockCalls).toEqual([
    ['popStack'],
    ['resetAboveMainRoute'],
    openedBesideList,
  ]);
});

it('keeps the pair in the modal in one column', () => {
  mockIsTwoColumn = false;
  openPerpPairFromModal(modal, { coin: 'ETH' });
  expect(mockCalls).toEqual([
    ['replace', EModalPerpRoutes.MobilePerpSimpleMarket, { coin: 'ETH' }],
  ]);
});

it('leaves the motion of a pair beside the list to its column', () => {
  expect(getPerpPairScreenOptions()).toEqual({
    animation: 'none',
    gestureEnabled: false,
    headerBackVisible: false,
  });
  mockIsTwoColumn = false;
  expect(getPerpPairScreenOptions()).toEqual({});
});

it('knows the Perps tab in front, under a modal as well', () => {
  const tabs = (index: number) => ({
    name: ERootRoutes.Main,
    state: {
      index,
      routes: [{ name: ETabRoutes.Swap }, { name: ETabRoutes.Perp }],
    },
  });
  const { result, rerender } = renderHook(() => useIsPerpTabInFront());
  expect(result.current).toBe(false);
  mockRootState = { routes: [tabs(0)] };
  rerender();
  expect(result.current).toBe(false);
  mockRootState = { routes: [tabs(1), { name: ERootRoutes.Modal }] };
  rerender();
  expect(result.current).toBe(true);
});
