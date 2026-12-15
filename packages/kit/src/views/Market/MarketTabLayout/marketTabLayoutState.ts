import { useSyncExternalStore } from 'react';

import type { IStackNavigationOptions } from '@onekeyhq/components';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { createInPageFullscreenStore } from '../../../components/InPageTwoColumn/createInPageFullscreenStore';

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
// leads to the home), or over another detail. Once a banner page is in the
// stack it keeps one column, so going back lands on that page as it was.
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
  const isDetailStack =
    DETAIL_ROUTES.has(routeNames[index]) &&
    routeNames
      .slice(0, index + 1)
      .every(
        (name, position) =>
          DETAIL_ROUTES.has(name) ||
          (position === 0 && name === ETabMarketRoutes.TabMarket),
      );
  const isTwoColumnDetail = isTwoColumn && isDetailStack;
  return {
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

// In the two-column window the market home and a detail replace each other at
// once. A slide would run over the whole width first, as if the detail opened
// full screen before taking the right column.
export function getMarketScreenOptions({
  isTwoColumn,
}: {
  isTwoColumn: boolean;
}): IStackNavigationOptions {
  return isTwoColumn ? { animation: 'none' } : {};
}

export type IMarketShownScreen = {
  key: string;
  name: string;
  isTwoColumnDetail: boolean;
};

// Whether the columns already changed for the next screen while the native
// stack still shows the last one, which would be squeezed into the right
// column or stretched over the whole width until it is replaced.
export function isSwitchingMarketColumns(
  shown: IMarketShownScreen,
  next: IMarketShownScreen,
): boolean {
  return (
    shown.key !== next.key &&
    shown.isTwoColumnDetail !== next.isTwoColumnDetail &&
    [shown.name, next.name].includes(ETabMarketRoutes.TabMarket)
  );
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
