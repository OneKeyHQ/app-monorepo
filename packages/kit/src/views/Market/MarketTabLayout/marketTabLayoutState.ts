import { useSyncExternalStore } from 'react';

import type {
  IInPageTwoColumnOptions,
  IStackNavigationOptions,
} from '@onekeyhq/components';
import {
  ETabMarketRoutes,
  type ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';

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

// The left column's pages: the market home, or a banner page opened from it.
const LIST_ROUTES = new Set<string>([
  ETabMarketRoutes.TabMarket,
  ETabMarketRoutes.MarketBannerDetail,
]);
const DETAIL_ROUTES = new Set<string>([
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
]);
const isColumnRoute = (name: string) =>
  LIST_ROUTES.has(name) || DETAIL_ROUTES.has(name);

export const isMarketListRoute = (name: string) => LIST_ROUTES.has(name);

// Whether the detail in the right column covers the list beside it.
export const marketDetailFullscreenStore = createInPageFullscreenStore();
// The detail's chart in its own full screen mode also needs the whole width.
export const marketChartFullscreenStore = createInPageFullscreenStore();

// A detail on top gets the list page it was opened from beside it, or the
// market home when that was never shown.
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
}): { isTwoColumnDetail: boolean; showList: boolean } {
  const shown = routeNames.slice(0, index + 1);
  const isTwoColumnDetail =
    isTwoColumn &&
    DETAIL_ROUTES.has(routeNames[index]) &&
    shown.every(isColumnRoute);
  return {
    isTwoColumnDetail,
    showList: isTwoColumnDetail && !isFullscreen && !isChartFullscreen,
  };
}

// The right column holds one detail, on top of the stack. The pages of the left
// column lie below it. A detail under a list page belonged to the list before
// that one. Returns the stack in that order, or undefined when it is already.
export function arrangeMarketColumns<T extends { name: string }>(
  routes: T[],
): T[] | undefined {
  if (!routes.every(({ name }) => isColumnRoute(name))) return undefined;
  const arranged = routes.filter(
    ({ name }, index) => LIST_ROUTES.has(name) || index === routes.length - 1,
  );
  return arranged.length === routes.length ? undefined : arranged;
}

export type IMarketListPage = {
  name: ETabMarketRoutes.MarketBannerDetail;
  params: ITabMarketParamList[ETabMarketRoutes.MarketBannerDetail];
};
export type IMarketStackRoute = { name: string; key?: string; params?: object };
export type IMarketShownColumns = {
  // The detail in the right column, if any.
  detailKey: string | undefined;
  // The page over the market home in the left one, if any.
  listPageKey: string | undefined;
};

// Opens a page in the left column, below the detail, which then leaves (see
// isMarketListReplaced). Returns undefined when the page is there already.
export function openMarketListPage(
  routes: IMarketStackRoute[],
  page: IMarketListPage,
): IMarketStackRoute[] | undefined {
  const current = routes[routes.length - 2];
  const isOpen =
    current?.name === page.name &&
    (current.params as IMarketListPage['params'] | undefined)?.tokenListId ===
      page.params.tokenListId;
  return isOpen
    ? undefined
    : [...routes.slice(0, -1), page, ...routes.slice(-1)];
}

// The detail beside a list belongs to it: another list page in the left column
// closes the detail.
export function isMarketListReplaced(
  shown: IMarketShownColumns,
  next: IMarketShownColumns,
): boolean {
  return (
    next.detailKey !== undefined &&
    next.detailKey === shown.detailKey &&
    next.listPageKey !== shown.listPageKey
  );
}

export function closeMarketDetail(
  routes: IMarketStackRoute[],
): IMarketStackRoute[] {
  return routes.filter(({ name }) => LIST_ROUTES.has(name));
}

// Closing a list page closes the detail beside it as well.
export function closeMarketListPage(
  routes: IMarketStackRoute[],
  key: string,
): IMarketStackRoute[] {
  const kept = routes.slice(
    0,
    routes.findIndex((route) => route.key === key),
  );
  return kept.length ? kept : [{ name: ETabMarketRoutes.TabMarket }];
}

// A detail beside the list comes in and goes out with its column (see
// useScreensSlide), and one that replaces it there shows at once.
export function getMarketDetailScreenOptions({
  isTwoColumn,
  routes,
  routeKey,
}: {
  isTwoColumn: boolean;
  routes: { key: string; name: string }[];
  routeKey: string;
}): IStackNavigationOptions {
  const { isTwoColumnDetail } = getMarketTwoColumnLayout({
    isTwoColumn,
    routeNames: routes.map((route) => route.name),
    index: routes.findIndex((route) => route.key === routeKey),
    isFullscreen: false,
    isChartFullscreen: false,
  });
  return isTwoColumnDetail ? { animation: 'none' } : {};
}

// Whether closing the page on top shows a list page: one is the screen below
// it, or the market home takes its place when it was never shown.
export function isOpenOverMarketList(
  routeNames: string[],
  index: number,
): boolean {
  return (
    !LIST_ROUTES.has(routeNames[index]) &&
    (index === 0 || LIST_ROUTES.has(routeNames[index - 1]))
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
  return shown.isTwoColumnDetail && LIST_ROUTES.has(next.name);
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

// For a detail that was not opened by tapping its row. Stock rows are keyed by
// stock id, so the stock's row is highlighted; token rows are keyed per list,
// so the row of the detail shown before is only cleared.
export function highlightRowOfDetail(detailParams?: { stockId?: unknown }) {
  const stockId = detailParams?.stockId;
  marketSelectedRowKeyStore.set(
    typeof stockId === 'string' ? stockId : undefined,
  );
}

// A detail opened from outside the tab (a search, another tab, a link) and a
// stock tapped in the wide table arrive through the Market tab's own params,
// which the navigator drops again once it has used them.
export function highlightRowOpenedByTab(tabParams: unknown) {
  if (!tabParams) return;
  highlightRowOfDetail(
    (tabParams as { params?: { stockId?: unknown } }).params,
  );
}
