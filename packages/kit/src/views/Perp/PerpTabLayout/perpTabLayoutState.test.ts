/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  exitPerpPairModal,
  getPerpPairScreenOptions,
  mountPerpTab,
  openPerpPairBesideList,
  openPerpPairFromModal,
  useIsPerpPairOverOtherTab,
  useIsPerpTabInFront,
} from './perpTabLayoutState';

let mockIsTwoColumn = true;
let mockRootState: unknown;
const mockCalls: unknown[][] = [];

jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => mockIsTwoColumn,
  resetAboveMainRoute: () => mockCalls.push(['resetAboveMainRoute']),
  switchTabAsync: async (...args: unknown[]) => {
    mockCalls.push(['switchTabAsync', ...args]);
  },
  rootNavigationRef: {
    current: {
      dispatch: (action: unknown) => mockCalls.push(['dispatch', action]),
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

const TABS = [ETabRoutes.Home, ETabRoutes.Swap, ETabRoutes.Perp];
const tabsInFront = (tab: ETabRoutes, perpTabState?: object) => ({
  name: ERootRoutes.Main,
  state: {
    key: 'tabs',
    index: TABS.indexOf(tab),
    routes: TABS.map((name) => ({
      name,
      state: name === ETabRoutes.Perp ? perpTabState : { routes: [] },
    })),
  },
});
const modalWith = (...pages: string[]) => ({
  name: ERootRoutes.Modal,
  state: {
    routes: [
      {
        name: EModalRoutes.PerpModal,
        state: { routes: pages.map((name) => ({ name })) },
      },
    ],
  },
});

beforeEach(() => {
  mockIsTwoColumn = true;
  mockCalls.length = 0;
  mockRootState = undefined;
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
  const { result, rerender } = renderHook(() => useIsPerpTabInFront());
  expect(result.current).toBe(false);
  mockRootState = { routes: [tabsInFront(ETabRoutes.Swap)] };
  rerender();
  expect(result.current).toBe(false);
  mockRootState = {
    routes: [tabsInFront(ETabRoutes.Perp), { name: ERootRoutes.Modal }],
  };
  rerender();
  expect(result.current).toBe(true);
});

describe('a pair over the tab the user is on', () => {
  const { MobilePerpSimpleMarket, MobilePerpSimpleOrder } = EModalPerpRoutes;
  const deposit = EModalPerpRoutes.MobileDepositWithdrawModal;

  it.each([
    [
      'knows it over the wallet',
      ETabRoutes.Home,
      [[MobilePerpSimpleMarket]],
      true,
    ],
    [
      'knows it with its order page',
      ETabRoutes.Home,
      [[MobilePerpSimpleMarket, MobilePerpSimpleOrder]],
      true,
    ],
    [
      'knows it under the deposit it opened',
      ETabRoutes.Home,
      [[MobilePerpSimpleMarket], [deposit]],
      true,
    ],
    [
      'leaves out one over the Perps tab',
      ETabRoutes.Perp,
      [[MobilePerpSimpleMarket]],
      false,
    ],
    ['leaves out a deposit alone', ETabRoutes.Home, [[deposit]], false],
    ['knows when it is closed', ETabRoutes.Home, [], false],
  ])('%s', (_name, tab, modals, expected) => {
    const { result, rerender } = renderHook(() => useIsPerpPairOverOtherTab());
    expect(result.current).toBe(false);
    mockRootState = {
      routes: [tabsInFront(tab), ...modals.map((m) => modalWith(...m))],
    };
    rerender();
    expect(result.current).toBe(expected);
  });

  it('mounts the Perps tab behind it, which runs its live data', () => {
    mockRootState = { routes: [tabsInFront(ETabRoutes.Home)] };
    mountPerpTab();
    // No params: they would open a page inside the tab.
    expect(mockCalls).toEqual([
      [
        'dispatch',
        {
          type: 'PRELOAD',
          payload: { name: ETabRoutes.Perp, params: undefined },
          target: 'tabs',
        },
      ],
    ]);
  });

  it.each([
    ['is mounted', [tabsInFront(ETabRoutes.Home, { routes: [] })]],
    ['is not known yet', []],
  ])('leaves the Perps tab alone when it %s', (_name, routes) => {
    mockRootState = { routes };
    mountPerpTab();
    expect(mockCalls).toEqual([]);
  });

  it('goes on in the Perps tab when the simple mode is left', () => {
    const popStack = () => mockCalls.push(['popStack']);
    mockRootState = {
      routes: [
        tabsInFront(ETabRoutes.Home),
        modalWith(EModalPerpRoutes.MobilePerpSimpleMarket),
      ],
    };
    exitPerpPairModal(popStack);
    mockRootState = {
      routes: [
        tabsInFront(ETabRoutes.Perp),
        modalWith(EModalPerpRoutes.MobilePerpSimpleMarket),
      ],
    };
    exitPerpPairModal(popStack);
    expect(mockCalls).toEqual([
      [
        'switchTabAsync',
        ETabRoutes.Perp,
        { shouldContinue: expect.any(Function) as unknown },
      ],
      ['popStack'],
    ]);
  });
});
