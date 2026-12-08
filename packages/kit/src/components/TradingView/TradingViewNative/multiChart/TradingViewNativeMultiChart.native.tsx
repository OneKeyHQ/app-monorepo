import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { ITradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';

import {
  TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID,
  normalizeTradingViewNativeMultiChartLayout,
} from './multiChartLayout';

import type { ITradingViewNativeMultiChartProps } from './TradingViewNativeMultiChart.types';

// Split view is a web, extension and desktop feature. iOS and Android keep the
// single chart and ignore any layout saved by another platform.
export function TradingViewNativeMultiChart({
  activeSource,
  onSelectPanel,
  renderPanel,
}: ITradingViewNativeMultiChartProps) {
  return renderPanel({
    id: TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID,
    index: 0,
    isMain: true,
    isActive: true,
    isSplit: false,
    isSymbolSynced: false,
    source: activeSource,
    layoutControl: null,
    intervalControl: null,
    // The only chart shows the host's source, so a token picked in it is the
    // host's to switch to.
    selectSource: (source) => {
      void onSelectPanel(source).catch(() => false);
    },
  });
}

/**
 * Saves another split view in place of the saved one, e.g. an opened chart
 * layout's. Without a grid there is nothing on its way to drop.
 */
export function replaceTradingViewNativeMultiChartLayout({
  layout,
  onLayoutChange,
}: {
  layout: ITradingViewNativeMultiChartLayout;
  layoutKey?: string;
  onLayoutChange: ITradingViewNativeMultiChartProps['onLayoutChange'];
}) {
  return onLayoutChange((current) => ({
    ...normalizeTradingViewNativeMultiChartLayout(layout),
    revision:
      (normalizeTradingViewNativeMultiChartLayout(current).revision ?? 0) + 1,
    writeId: generateUUID(),
  }));
}
