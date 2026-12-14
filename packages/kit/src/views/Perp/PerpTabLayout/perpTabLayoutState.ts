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
]);

export function getPerpTwoColumnLayout({
  isTwoColumn,
  hasVisitedTab,
  isTabFocused,
  topRouteName,
  isFullscreen,
}: {
  isTwoColumn: boolean;
  hasVisitedTab: boolean;
  isTabFocused: boolean;
  topRouteName: string;
  isFullscreen: boolean;
}): {
  mountChart: boolean;
  showChart: boolean;
  showLeft: boolean;
  hideTabBar: boolean;
} {
  // The Perps tab is rendered at launch; its chart only loads once the user
  // has opened the tab.
  const mountChart = isTwoColumn && hasVisitedTab;
  const showChart = mountChart && ROUTES_BESIDE_CHART.has(topRouteName);
  const fullscreen = showChart && isFullscreen;
  return {
    mountChart,
    showChart,
    showLeft: !fullscreen,
    hideTabBar: fullscreen && isTabFocused,
  };
}
