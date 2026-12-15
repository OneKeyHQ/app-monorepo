import { createInPageFullscreenStore } from '@onekeyhq/kit/src/components/InPageTwoColumn/createInPageFullscreenStore';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

// Kept apart from the layout component so the form's chart button can toggle
// it without importing the layout (which imports the chart page).
export const perpChartFullscreenStore = createInPageFullscreenStore();

// Pages that trade the pair the chart shows. Any other page pushed onto the
// Perps tab (portfolio, guide, …) takes the whole width and the chart waits
// behind it, mounted.
const ROUTES_BESIDE_CHART = new Set<string>([
  ETabRoutes.Perp,
  EModalPerpRoutes.MobilePerpSimpleMarket,
  EModalPerpRoutes.MobilePerpSimpleOrder,
]);

// Pushed onto the Perps tab (opened in iPad landscape) these pages own the
// screen like a market detail: the tab bar would cover their bottom buttons.
const ROUTES_WITHOUT_TAB_BAR = new Set<string>([
  EModalPerpRoutes.MobilePerpSimpleMarket,
  EModalPerpRoutes.MobilePerpSimpleOrder,
]);

export function getPerpTwoColumnLayout({
  isTwoColumn,
  hasVisitedTab,
  topRouteName,
}: {
  isTwoColumn: boolean;
  hasVisitedTab: boolean;
  topRouteName: string;
}): { mountChart: boolean; showChart: boolean } {
  // The Perps tab is rendered at launch; its chart only loads once the user
  // has opened the tab.
  const mountChart = isTwoColumn && hasVisitedTab;
  return {
    mountChart,
    showChart: mountChart && ROUTES_BESIDE_CHART.has(topRouteName),
  };
}

export function isPerpTabBarHidden({
  isTabFocused,
  topRouteName,
  isChartWide,
}: {
  isTabFocused: boolean;
  topRouteName: string;
  isChartWide: boolean;
}): boolean {
  return (
    isTabFocused && (isChartWide || ROUTES_WITHOUT_TAB_BAR.has(topRouteName))
  );
}
