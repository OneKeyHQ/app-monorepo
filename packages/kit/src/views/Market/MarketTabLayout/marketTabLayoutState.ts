import { useSyncExternalStore } from 'react';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { createInPageFullscreenStore } from '../../../components/InPageTwoColumn/createInPageFullscreenStore';

export const MARKET_SIDE_LIST_WIDTH = 380;

const DETAIL_ROUTES = new Set<string>([
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
]);

// Whether the detail in the right column covers the list beside it.
export const marketDetailFullscreenStore = createInPageFullscreenStore();
// The detail's chart in its own full screen mode also needs the whole width.
export const marketChartFullscreenStore = createInPageFullscreenStore();

// Only a detail opened straight from the market home gets the list beside
// it: deeper stacks (banner pages, a detail opened from a detail) keep one
// column so going back always lands where the user came from.
export function getMarketTwoColumnLayout({
  isTwoColumn,
  routeNames,
  index,
  isFullscreen,
  isChartFullscreen,
  isPushSettled,
}: {
  isTwoColumn: boolean;
  routeNames: string[];
  index: number;
  isFullscreen: boolean;
  isChartFullscreen: boolean;
  // The push from the wide table has finished. Showing the list earlier
  // squeezes the outgoing table into the right column for a frame.
  isPushSettled: boolean;
}): { isTwoColumnDetail: boolean; showList: boolean } {
  const isTwoColumnDetail =
    isTwoColumn &&
    index === 1 &&
    routeNames[0] === ETabMarketRoutes.TabMarket &&
    DETAIL_ROUTES.has(routeNames[1]);
  return {
    isTwoColumnDetail,
    showList:
      isTwoColumnDetail && isPushSettled && !isFullscreen && !isChartFullscreen,
  };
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
