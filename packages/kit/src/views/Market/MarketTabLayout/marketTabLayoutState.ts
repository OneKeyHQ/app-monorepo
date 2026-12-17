import { getIsInPageTwoColumn } from '@onekeyhq/components';
import type {
  IInPageTwoColumnOptions,
  IStackNavigationOptions,
} from '@onekeyhq/components';
import {
  ETabMarketRoutes,
  type ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';

import {
  createInPageFullscreenStore,
  createInPageStore,
} from '../../../components/InPageTwoColumn/createInPageStore';

// The list and the detail are both phone pages, so a tablet held upright shows
// them side by side like one in landscape.
export const MARKET_TWO_COLUMN_OPTIONS: IInPageTwoColumnOptions = {
  allowPhoneWideColumns: true,
};

// The left column's pages: the market home, or a banner page opened from it.
const LIST_ROUTES = new Set<string>([
  ETabMarketRoutes.TabMarket,
  ETabMarketRoutes.MarketBannerDetail,
]);
// The right column's: they share the MarketDetailV2 screen component.
export const MARKET_DETAIL_V2_ROUTE_NAMES = new Set<string>([
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
]);
const isColumnRoute = (name: string) =>
  LIST_ROUTES.has(name) || MARKET_DETAIL_V2_ROUTE_NAMES.has(name);

export const isMarketListRoute = (name: string) => LIST_ROUTES.has(name);

// Whether the detail in the right column covers the list beside it.
export const marketDetailFullscreenStore = createInPageFullscreenStore();
// The detail's chart in its own full screen mode also needs the whole width.
export const marketChartFullscreenStore = createInPageFullscreenStore();
// The row of the detail on the right, highlighted in the list on the left.
// Every tap is a selection of its own, also one on the row already selected.
const selectedRowStore = createInPageStore<{ key?: string }>({});
export const marketSelectedRowKeyStore = {
  useSelection: selectedRowStore.useValue,
  get: () => selectedRowStore.get().key,
  set: (key: string | undefined) => selectedRowStore.set({ key }),
};

// Whether the last of these screens is a detail in the right column. It gets
// the list page it was opened from beside it, or the market home when that was
// never shown.
export function isMarketDetailBesideList(
  routeNames: string[],
  isTwoColumn = getIsInPageTwoColumn(MARKET_TWO_COLUMN_OPTIONS),
): boolean {
  return (
    isTwoColumn &&
    MARKET_DETAIL_V2_ROUTE_NAMES.has(routeNames[routeNames.length - 1]) &&
    routeNames.every(isColumnRoute)
  );
}

// The right column holds one detail, on top of the stack. The pages of the left
// column lie below it. A detail under a list page belonged to the list before
// that one. Another tab that leads to the market home puts a new one on top: it
// takes the place of the old one and of all that was open over that, in one
// column too. Returns the stack in that order, or undefined when it is already.
export function arrangeMarketColumns<T extends { name: string }>(
  routes: T[],
  isTwoColumn: boolean,
): T[] | undefined {
  if (!routes.every(({ name }) => isColumnRoute(name))) return undefined;
  const homeIndex = routes.findLastIndex(
    ({ name }) => name === ETabMarketRoutes.TabMarket,
  );
  const arranged = routes.filter(
    ({ name }, index) =>
      index >= homeIndex &&
      (!isTwoColumn || LIST_ROUTES.has(name) || index === routes.length - 1),
  );
  return arranged.length === routes.length ? undefined : arranged;
}

export type IMarketListPageParams =
  ITabMarketParamList[ETabMarketRoutes.MarketBannerDetail];
export type IMarketStackRoute = { name: string; key?: string; params?: object };

// Opens a banner page in the left column, below the detail, which the layout
// then closes. Returns undefined when the page is there already.
export function openMarketListPage(
  routes: IMarketStackRoute[],
  params: IMarketListPageParams,
): IMarketStackRoute[] | undefined {
  const name = ETabMarketRoutes.MarketBannerDetail;
  const current = routes[routes.length - 2];
  const isOpen =
    current?.name === name &&
    (current.params as IMarketListPageParams | undefined)?.tokenListId ===
      params.tokenListId;
  return isOpen
    ? undefined
    : [...routes.slice(0, -1), { name, params }, ...routes.slice(-1)];
}

export function closeMarketDetail(
  routes: IMarketStackRoute[],
): IMarketStackRoute[] {
  return routes.filter(({ name }) => LIST_ROUTES.has(name));
}

// Closing a list page closes the detail beside it as well. A page that has left
// the stack by the time its slide ends closes nothing.
export function closeMarketListPage(
  routes: IMarketStackRoute[],
  key: string,
): IMarketStackRoute[] {
  const index = routes.findIndex((route) => route.key === key);
  if (index < 0) return routes;
  const kept = routes.slice(0, index);
  return kept.length ? kept : [{ name: ETabMarketRoutes.TabMarket }];
}

// A detail beside the list comes in and goes out with its column (see
// useScreensSlide), and one that replaces it there shows at once.
// Read whenever the stack renders, so it follows the window and the screens
// below at that moment.
export function getMarketDetailScreenOptions({
  route,
  navigation,
}: {
  route: { key: string };
  navigation: {
    getState: () => { routes: { key: string; name: string }[] };
  };
}): IStackNavigationOptions {
  const { routes } = navigation.getState();
  const index = routes.findIndex(({ key }) => key === route.key);
  const routeNames = routes.slice(0, index + 1).map(({ name }) => name);
  return isMarketDetailBesideList(routeNames) ? { animation: 'none' } : {};
}

// Whether closing the last of these screens shows a list page: one is the
// screen below it, or the market home takes its place when it was never shown.
export function isOpenOverMarketList(routeNames: string[]): boolean {
  const index = routeNames.length - 1;
  return (
    !LIST_ROUTES.has(routeNames[index]) &&
    (index === 0 || LIST_ROUTES.has(routeNames[index - 1]))
  );
}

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
