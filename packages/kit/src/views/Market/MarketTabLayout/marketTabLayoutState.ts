import { useSyncExternalStore } from 'react';

import type {
  IInPageTwoColumnOptions,
  IStackNavigationOptions,
} from '@onekeyhq/components';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { createInPageFullscreenStore } from '../../../components/InPageTwoColumn/createInPageFullscreenStore';

// The list and the detail are both phone pages, so an iPad held upright shows
// them side by side like one in landscape.
export const MARKET_TWO_COLUMN_OPTIONS: IInPageTwoColumnOptions = {
  allowPhoneWideColumns: true,
};

// The list and the detail beside it split the window evenly.
export function getMarketSideListWidth(windowWidth: number): number {
  return Math.floor(windowWidth / 2);
}

const DETAIL_ROUTES = new Set<string>([
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
]);

// Whether the detail in the right column covers the list beside it.
export const marketDetailFullscreenStore = createInPageFullscreenStore();
// The detail's chart in its own full screen mode also needs the whole width.
export const marketChartFullscreenStore = createInPageFullscreenStore();

// A detail gets the list beside it while only details sit between it and the
// market home: one opened from the home, from another tab (over a detail, or
// as the only screen when the home was never shown; its back button then
// leads to the home), or over another detail. A banner page and the details
// opened from it keep one column, so going back lands on that page as it was.
// `detailIndex` is the detail that has the two columns, on top or kept ready
// below such a page, and -1 without one.
export function getMarketTwoColumnLayout({
  isTwoColumn,
  routeNames,
  index,
  isFullscreen,
  isChartFullscreen,
}: {
  isTwoColumn: boolean;
  routeNames: string[];
  index: number;
  isFullscreen: boolean;
  isChartFullscreen: boolean;
}): { detailIndex: number; isTwoColumnDetail: boolean; showList: boolean } {
  const shown = routeNames.slice(0, index + 1);
  const firstOther = shown.findIndex(
    (name, position) =>
      !DETAIL_ROUTES.has(name) &&
      !(position === 0 && name === ETabMarketRoutes.TabMarket),
  );
  const lastIndex = firstOther === -1 ? index : firstOther - 1;
  const detailIndex =
    isTwoColumn && DETAIL_ROUTES.has(shown[lastIndex]) ? lastIndex : -1;
  const isTwoColumnDetail = detailIndex === index;
  return {
    detailIndex,
    isTwoColumnDetail,
    showList: isTwoColumnDetail && !isFullscreen && !isChartFullscreen,
  };
}

// The right column holds one detail. Returns the stack with only the detail on
// top, or undefined when nothing has to go.
export function keepTopDetailOnly<T extends { name: string }>(
  routes: T[],
  index: number,
): T[] | undefined {
  const kept = routes.filter(
    (route, position) => position === index || !DETAIL_ROUTES.has(route.name),
  );
  return kept.length === routes.length ? undefined : kept;
}

// The two-column detail a banner page was opened over. Set before that page
// opens, and until the two columns are laid out again after it has closed.
let coveredDetailKey: string | undefined;
export const marketCoveredDetailStore = {
  get: () => coveredDetailKey,
  set: (key?: string) => {
    coveredDetailKey = key;
  },
};

type IMarketScreenOptionsParams = {
  isTwoColumn: boolean;
  routes: { key: string; name: string }[];
  routeKey: string;
};

function getTwoColumnDetailIndex({
  isTwoColumn,
  routes,
  index,
}: {
  isTwoColumn: boolean;
  routes: { name: string }[];
  index: number;
}) {
  return getMarketTwoColumnLayout({
    isTwoColumn,
    routeNames: routes.map((route) => route.name),
    index,
    isFullscreen: false,
    isChartFullscreen: false,
  }).detailIndex;
}

// A detail beside the list comes in and goes out with its column (see
// useScreensSlide), and one that replaces it there shows at once.
//
// `contentReady: false` has the native screen keep the last frame on top from
// when it appears until the option is lifted. The system back button and the
// edge swipe close a banner page before JS can lay out the columns below it.
export function getMarketDetailScreenOptions({
  isTwoColumn,
  routes,
  routeKey,
}: IMarketScreenOptionsParams): IStackNavigationOptions {
  const index = routes.findIndex((route) => route.key === routeKey);
  if (
    index === -1 ||
    getTwoColumnDetailIndex({ isTwoColumn, routes, index }) !== index
  ) {
    return {};
  }
  return routeKey === coveredDetailKey
    ? { animation: 'none', contentReady: false }
    : { animation: 'none' };
}

// A banner page covers the whole window, so opening it over a two-column
// detail takes the columns apart first. The last frame with both stays on
// screen until the page can be shown.
export function getMarketCoveringScreenOptions({
  isTwoColumn,
  routes,
  routeKey,
}: IMarketScreenOptionsParams): IStackNavigationOptions {
  const index = routes.findIndex((route) => route.key === routeKey);
  return getTwoColumnDetailIndex({ isTwoColumn, routes, index }) === -1
    ? {}
    : { animation: 'none', contentReady: false };
}

// Whether closing the page on top shows the market home: the home is the
// screen below it, or takes its place when it was never shown.
export function isOpenOverMarketHome(
  routeNames: string[],
  index: number,
): boolean {
  return (
    routeNames[index] !== ETabMarketRoutes.TabMarket &&
    (index === 0 || routeNames[index - 1] === ETabMarketRoutes.TabMarket)
  );
}

export type IMarketShownScreen = {
  key: string;
  name: string;
  isTwoColumnDetail: boolean;
};

// Whether the detail is closed but the native stack still shows it, stretched
// over the whole width its screens have again.
export function isLeavingMarketColumns(
  shown: IMarketShownScreen,
  next: IMarketShownScreen,
): boolean {
  return shown.isTwoColumnDetail && next.name === ETabMarketRoutes.TabMarket;
}

// The row of the detail on the right, highlighted in the list on the left.
let selectedRowKey: string | undefined;
const selectedRowListeners = new Set<() => void>();
const subscribeSelectedRow = (listener: () => void) => {
  selectedRowListeners.add(listener);
  return () => {
    selectedRowListeners.delete(listener);
  };
};
const getSelectedRowKey = () => selectedRowKey;

export const marketSelectedRowKeyStore = {
  useKey: () => useSyncExternalStore(subscribeSelectedRow, getSelectedRowKey),
  get: getSelectedRowKey,
  set: (key?: string) => {
    if (key === selectedRowKey) return;
    selectedRowKey = key;
    selectedRowListeners.forEach((listener) => listener());
  },
};

// A detail opened from outside the tab (a search, another tab, a link) and a
// stock tapped in the wide table arrive through the Market tab's own params,
// which the navigator drops again once it has used them. Stock rows are keyed
// by stock id, so the stock's row is highlighted; token rows are keyed per
// list, so the row of the detail shown before is only cleared.
export function highlightRowOpenedByTab(tabParams: unknown) {
  if (!tabParams) return;
  const { params } = tabParams as { params?: { stockId?: unknown } };
  marketSelectedRowKeyStore.set(
    typeof params?.stockId === 'string' ? params.stockId : undefined,
  );
}
