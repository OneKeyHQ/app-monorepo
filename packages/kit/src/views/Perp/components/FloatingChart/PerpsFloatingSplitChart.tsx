import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  TradingViewNativeMultiChart,
  getTradingViewNativeSourceKey,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type {
  ITradingViewNativeDrawingToolsCollapse,
  ITradingViewNativeMultiChartPanel,
  ITradingViewNativeMultiChartProps,
  ITradingViewNativeProps,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import {
  readChartLocalStorage,
  writeChartLocalStorage,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartLocalStorage';
import {
  getChartVisibilityState,
  onChartVisibilityStateChange,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/chartVisibility';
import {
  TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID,
  getTradingViewNativeMultiChartPanelIds,
  getTradingViewNativeMultiChartSync,
  normalizeTradingViewNativeMultiChartLayout,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsTradingViewIndicatorSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';
import { createTradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';

import { PerpTestIDs } from '../../testIDs';
import {
  PerpNativeSplitPanel,
  getPerpsChartDefaultPanelSource,
  usePerpsActiveChartDisplay,
} from '../PerpNativeCandles';

import { PERPS_FLOATING_CHART_PANEL_ID } from './perpsFloatingChartInstrument';

// The window's split view, apart from the page's: neither changes the other,
// and chart layouts leave it alone.
const LAYOUT_STORAGE_KEY = 'perps-floating-chart-multi-chart:v1';
// Names the grid's writes still on their way, apart from the page's grid.
const LAYOUT_KEY = 'perps-floating-chart';
// The window's extra panels keep their intervals, panes and compared symbols
// apart from the page's panels of the same IDs, and out of chart layouts.
const PANEL_SCOPE_PREFIX = `${PERPS_FLOATING_CHART_PANEL_ID}-`;

type IOnLayoutChange = ITradingViewNativeMultiChartProps['onLayoutChange'];

function parseLayout(saved: string | null) {
  if (!saved) return createTradingViewNativeMultiChartLayout();
  try {
    return normalizeTradingViewNativeMultiChartLayout(JSON.parse(saved));
  } catch {
    return createTradingViewNativeMultiChartLayout();
  }
}

/**
 * The window's saved split view: a single chart until the user splits it
 * there. Undefined while it is read.
 */
function useFloatingChartLayout() {
  const [layout, setLayout] = useState<ITradingViewNativeMultiChartLayout>();
  const latest = useRef(layout);
  useEffect(() => {
    let isCancelled = false;
    void readChartLocalStorage(LAYOUT_STORAGE_KEY)
      .then(parseLayout, () => createTradingViewNativeMultiChartLayout())
      .then((saved) => {
        // A change made meanwhile is newer than what was read.
        if (isCancelled || latest.current) return;
        latest.current = saved;
        setLayout(saved);
      });
    return () => {
      isCancelled = true;
    };
  }, []);
  const onLayoutChange = useCallback<IOnLayoutChange>((update) => {
    const current = latest.current ?? createTradingViewNativeMultiChartLayout();
    const next = update(current);
    if (next === current) return;
    latest.current = next;
    setLayout(next);
    return writeChartLocalStorage(LAYOUT_STORAGE_KEY, JSON.stringify(next));
  }, []);
  return [layout, onLayoutChange] as const;
}

/** Whether the window is on screen, whatever the page shows. */
function useHostDocumentVisible() {
  const hostDocument = useHostDocument();
  const [isVisible, setIsVisible] = useState(() =>
    getChartVisibilityState(hostDocument),
  );
  useEffect(() => {
    setIsVisible(getChartVisibilityState(hostDocument));
    return onChartVisibilityStateChange(hostDocument, setIsVisible);
  }, [hostDocument]);
  return isVisible;
}

function getHyperliquidSource(coin: string): ITradingViewNativeSource {
  return { kind: 'hyperliquid', coin, environment: 'mainnet' };
}

/**
 * The floating window's charts: the page's trade token in the first panel,
 * and as the user splits the window, other tokens beside it, each with a
 * header like the page's split view has. The first panel follows the page as
 * it moves to another token; the others keep theirs. Selecting a panel, or
 * picking a token in one, never changes what the page trades.
 */
export function PerpsFloatingSplitChart({
  chartProps,
  coin,
  drawingToolsCollapse,
}: {
  /** The props every panel's chart shares. */
  chartProps: Omit<ITradingViewNativeProps, 'source'>;
  /** The page's trade token, which the window shows. */
  coin: string;
  drawingToolsCollapse: ITradingViewNativeDrawingToolsCollapse;
}) {
  const [layout, onLayoutChange] = useFloatingChartLayout();
  const [selectedPanelId, setSelectedPanelId] = useState<string>();
  const [indicatorSettings] = usePerpsTradingViewIndicatorSettingsPersistAtom();
  const activeDisplay = usePerpsActiveChartDisplay();
  const isVisible = useHostDocumentVisible();
  // A token picked for the first panel holds until the page moves on.
  const [picked, setPicked] = useState<{
    pageCoin: string;
    source: ITradingViewNativeSource;
  }>();
  useEffect(() => setPicked(undefined), [coin]);
  const activeSource = useMemo(
    () =>
      picked?.pageCoin === coin ? picked.source : getHyperliquidSource(coin),
    [coin, picked],
  );
  const handleSelectPanel = useCallback(
    async (source: ITradingViewNativeSource) => {
      if (source.kind !== 'hyperliquid') return false;
      setPicked({ pageCoin: coin, source });
      return true;
    },
    [coin],
  );

  // Spot quotes only stream while something asks for them; the window's
  // panels ask apart from the page's.
  const actions = useHyperliquidActions();
  const hasSpotQuote = useMemo(() => {
    if (!layout) return false;
    const panelIds = getTradingViewNativeMultiChartPanelIds(layout.preset);
    if (panelIds.length < 2) return false;
    const isSymbolSynced = getTradingViewNativeMultiChartSync(layout).symbol;
    return panelIds.some((id) => {
      const source =
        isSymbolSynced || id === TRADING_VIEW_NATIVE_MULTI_CHART_MAIN_PANEL_ID
          ? activeSource
          : layout.panels[id]?.source;
      return source?.kind === 'hyperliquid' && isSpotInstrument(source.coin);
    });
  }, [activeSource, layout]);
  const streamsSpotQuote = hasSpotQuote && isVisible;
  useEffect(() => {
    if (!streamsSpotQuote) return;
    const { setTradeRouteViewState } = actions.current;
    setTradeRouteViewState({ floatingChartPanelsSpotActive: true });
    return () =>
      setTradeRouteViewState({ floatingChartPanelsSpotActive: false });
  }, [actions, streamsSpotQuote]);

  const renderPanel = (panel: ITradingViewNativeMultiChartPanel) => (
    <PerpNativeSplitPanel
      key={getTradingViewNativeSourceKey(panel.source)}
      panel={panel}
      activeDisplay={activeDisplay}
      // The window shows the account's orders and fills, read-only.
      enableTradingUi={false}
      hostProps={chartProps}
      isVisible={isVisible}
      isInFloatingWindow
    />
  );
  if (!layout) return null;
  return (
    <TradingViewNativeMultiChart
      testID={PerpTestIDs.FloatingChartWindowSplitView}
      layout={layout}
      layoutKey={LAYOUT_KEY}
      onLayoutChange={onLayoutChange}
      activeSource={activeSource}
      hostSourcePanel="main"
      selectedPanelId={selectedPanelId}
      onSelectedPanelIdChange={setSelectedPanelId}
      onSelectPanel={handleSelectPanel}
      defaultIndicatorSettings={indicatorSettings}
      getDefaultPanelSource={getPerpsChartDefaultPanelSource}
      panelScopePrefix={PANEL_SCOPE_PREFIX}
      drawingToolsCollapse={drawingToolsCollapse}
      renderPanel={renderPanel}
    />
  );
}
