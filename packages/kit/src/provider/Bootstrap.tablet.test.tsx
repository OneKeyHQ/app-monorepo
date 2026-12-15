/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  ERootRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import { useTabletDetailView } from './Bootstrap';

const mockDispatch = jest.fn();
const mockGetRootState = jest.fn<unknown, []>();

jest.mock('@react-navigation/native', () =>
  jest.requireActual<typeof import('@react-navigation/routers')>(
    '@react-navigation/routers',
  ),
);
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('../background/instance/backgroundApiProxy', () => ({}));
jest.mock('../components/AccountSelector/AccountSelectorProvider', () => ({}));
jest.mock('../components/AppUpdate', () => ({}));
jest.mock('../components/AppUpdate/useDesktopUpdateMenu', () => ({}));
jest.mock('../components/SplitViewPrompt', () => ({}));
jest.mock('./preloadComponents', () => ({}));
jest.mock('./showAboutDialog', () => ({}));
jest.mock('./useIPadMainMenu', () => ({}));
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: { getRootState: () => mockGetRootState() } },
  useSplitSubView: () => true,
}));
jest.mock('../hooks/useAppNavigation', () => () => ({
  dispatch: mockDispatch,
}));

function cleanTabletDetail(tab: ETabRoutes, screens: string[], stale = false) {
  const routes = screens.map((name, i) => ({ name, key: String(i) }));
  const state = { key: 'right', routes, index: routes.length - 1, stale };
  mockGetRootState.mockReturnValue({
    index: 0,
    routes: [
      {
        name: ERootRoutes.Main,
        state: { index: 0, routes: [{ name: tab, state }] },
      },
    ],
  });
  const { unmount } = renderHook(useTabletDetailView);
  appEventBus.emit(
    EAppEventBusNames.CleanTokenDetailInTabletDetailView,
    undefined,
  );
  unmount();
  return routes;
}

beforeEach(() => {
  mockDispatch.mockClear();
});

it('does not dispatch into the previous Perps stack while switching to Market', () => {
  cleanTabletDetail(ETabRoutes.Perp, [
    'Perp',
    EModalPerpRoutes.MobilePerpSimpleMarket,
  ]);
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('ignores market detail routes owned by Discovery', () => {
  cleanTabletDetail(ETabRoutes.Discovery, [ETabMarketRoutes.MarketDetailV2]);
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('leaves a partially restored Market stack alone', () => {
  cleanTabletDetail(ETabRoutes.Market, [ETabMarketRoutes.MarketDetailV2], true);
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('leaves a Market list and stock detail alone', () => {
  cleanTabletDetail(ETabRoutes.Market, [
    ETabMarketRoutes.TabMarket,
    ETabMarketRoutes.MarketStockDetail,
  ]);
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('removes token details only and preserves the list and banner keys', () => {
  const [list, banner] = cleanTabletDetail(ETabRoutes.Market, [
    ETabMarketRoutes.TabMarket,
    ETabMarketRoutes.MarketBannerDetail,
    ETabMarketRoutes.MarketNativeDetail,
    ETabMarketRoutes.MarketDetailV2,
  ]);
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'RESET',
      target: 'right',
      payload: expect.objectContaining({ index: 1, routes: [list, banner] }),
    }),
  );
});
