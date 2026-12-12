import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import { createPortal } from 'react-dom';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { TradingViewChartModeSelectContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import { TradingViewDesktopChartToolsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type {
  ITradingViewNativeDrawingToolsCollapse,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TradingViewNativeMultiChartPanelContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import type { ITradingViewNativeMultiChartPanelScope } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { useTradingViewNativeIndicatorSettings } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings';
import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import { FLOATING_CHART_TITLE_HEIGHT } from '@onekeyhq/shared/src/modules/FloatingChart/web/floatingChartWindowModule';
import { mirrorDocument } from '@onekeyhq/shared/src/modules/FloatingChart/web/mirrorDocument';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';

import { usePerpsChartCompareSymbolProvider } from '../../hooks/usePerpsChartCompareSymbolProvider';
import { usePerpsChartPanelInstrument } from '../../hooks/usePerpsChartPanelInstrument';
import { usePerpsNativeChartLines } from '../../hooks/usePerpsNativeChartLines';
import { usePerpsNativeChartMarks } from '../../hooks/usePerpsNativeChartMarks';
import { usePerpsNativeChartMetadata } from '../../hooks/usePerpsNativeChartMetadata';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { PerpTestIDs } from '../../testIDs';
import { PerpChartTradeSettingsPopover } from '../PerpChartTradeSettingsPopover';

import { PERPS_FLOATING_CHART_PANEL_ID } from './perpsFloatingChartInstrument';
import {
  PerpsFloatingDepthChart,
  PerpsFloatingTradingViewChart,
  usePerpsFloatingChartMode,
} from './PerpsFloatingChartModes';
import { usePerpsFloatingChartTokenSync } from './usePerpsFloatingChartTokenSync';

// The account's lines and fills show read-only, so no quick order to offer.
const CHART_TRADE_TOOLS = (
  <PerpChartTradeSettingsPopover showQuickOrder={false} />
);

const DRAWING_TOOLS_COLLAPSED_KEY =
  EAppSyncStorageKeys.onekey_floating_chart_drawing_toolbar_collapsed;

function readDrawingToolsCollapsed() {
  try {
    return (
      appStorage.syncStorage.getBoolean(DRAWING_TOOLS_COLLAPSED_KEY) !== false
    );
  } catch {
    return true;
  }
}

/**
 * The window's drawing tools column: collapsed until the user opens it there,
 * apart from the page charts' column.
 */
function useDrawingToolsCollapse(): ITradingViewNativeDrawingToolsCollapse {
  const [isCollapsed, setIsCollapsed] = useState(readDrawingToolsCollapsed);
  const onCollapsedChange = useCallback((nextCollapsed: boolean) => {
    setIsCollapsed(nextCollapsed);
    try {
      void Promise.resolve(
        appStorage.syncStorage.set(DRAWING_TOOLS_COLLAPSED_KEY, nextCollapsed),
      ).catch(() => undefined);
    } catch {
      // The column still follows the press without preference storage.
    }
  }, []);
  return useMemo(
    () => ({ isCollapsed, onCollapsedChange }),
    [isCollapsed, onCollapsedChange],
  );
}

/**
 * A token's Original chart as the Perps page shows it, controls and drawing
 * tools included. It keeps an interval and compared symbols of its own, shares
 * the page's indicators, settings and drawings, and shows the account's lines
 * and fills read-only: orders stay on the page.
 */
function PerpsFloatingNativeChart({
  coin,
  onChartSwitch,
}: {
  coin: string;
  onChartSwitch?: () => void;
}) {
  const { display, instrument } = usePerpsChartPanelInstrument(coin);
  // As on the page: a spot pair gets its name with its metadata. Until that
  // loads its label is its index, e.g. `@107`, which the chart's price label
  // leaves out.
  const isTokenNamed =
    instrument.mode !== 'spot' || instrument.spotName !== undefined;
  const { chartComponents: lines } = usePerpsNativeChartLines(
    false,
    instrument,
  );
  const marks = usePerpsNativeChartMarks(true, instrument);
  const { priceDecimalPlaces } = usePerpsNativeChartMetadata(instrument);
  const chartComponents = useMemo(() => [...lines, ...marks], [lines, marks]);
  const source = useMemo<ITradingViewNativeSource>(
    () => ({ kind: 'hyperliquid', coin, environment: 'mainnet' }),
    [coin],
  );
  const compareSymbolProvider = usePerpsChartCompareSymbolProvider(true);
  const drawingToolsCollapse = useDrawingToolsCollapse();
  const [indicatorSettings, setIndicatorSettings] =
    useTradingViewNativeIndicatorSettings('perps');
  const panelScope = useMemo<ITradingViewNativeMultiChartPanelScope>(
    () => ({
      panelId: PERPS_FLOATING_CHART_PANEL_ID,
      indicatorSettingsState: [indicatorSettings, setIndicatorSettings],
    }),
    [indicatorSettings, setIndicatorSettings],
  );
  return (
    <TradingViewNativeMultiChartPanelContext.Provider value={panelScope}>
      <TradingViewNative
        // A chart of its own for each token the window moves to.
        key={coin}
        testID={PerpTestIDs.FloatingChartWindowChart}
        source={source}
        compareMainSymbolLabel={isTokenNamed ? display.label : ''}
        storageNamespace="perps"
        priceDecimalPlaces={priceDecimalPlaces}
        isPricePrecisionLoading={priceDecimalPlaces === undefined}
        chartComponents={chartComponents}
        compareSymbolProvider={compareSymbolProvider}
        enableDrawings
        drawingToolsCollapse={drawingToolsCollapse}
        enableNativeChartSettings
        nativeControlsLayoutMode="desktop"
        onChartSwitch={onChartSwitch}
      />
    </TradingViewNativeMultiChartPanelContext.Provider>
  );
}

/**
 * A token's chart as the Perps page shows it, on an engine of the window's
 * own: the Original chart, TradingView or the depth chart.
 */
function PerpsFloatingChart({
  coin,
  title,
}: {
  coin: string;
  /** Heads the chart, in a window whose title bar does not show it. */
  title?: string;
}) {
  // The window moves with the token the page trades.
  usePerpsFloatingChartTokenSync();
  const { engine, showsDepthChart, select, onChartSwitch } =
    usePerpsFloatingChartMode(coin);
  let chart = (
    <PerpsFloatingNativeChart coin={coin} onChartSwitch={onChartSwitch} />
  );
  if (showsDepthChart) {
    chart = (
      <PerpsFloatingDepthChart
        coin={coin}
        engine={engine}
        onChartSwitch={onChartSwitch}
      />
    );
  } else if (engine === 'tradingView') {
    chart = (
      <PerpsFloatingTradingViewChart
        coin={coin}
        onChartSwitch={onChartSwitch}
      />
    );
  }
  return (
    <YStack
      flex={1}
      minHeight={0}
      bg="$bgApp"
      testID={PerpTestIDs.FloatingChartWindow}
    >
      {title ? (
        <XStack
          h={FLOATING_CHART_TITLE_HEIGHT}
          px="$3"
          alignItems="center"
          flexShrink={0}
        >
          <SizableText
            size="$headingSm"
            numberOfLines={1}
            testID={PerpTestIDs.FloatingChartWindowTitle}
          >
            {title}
          </SizableText>
        </XStack>
      ) : null}
      <TradingViewDesktopChartToolsContext.Provider value={CHART_TRADE_TOOLS}>
        <TradingViewChartModeSelectContext.Provider value={select}>
          {chart}
        </TradingViewChartModeSelectContext.Provider>
      </TradingViewDesktopChartToolsContext.Provider>
    </YStack>
  );
}

/** Where the chart mounts in the window, once the window has the app's styles. */
function useFloatingChartRoot(hostWindow: Window) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const hostDocument = hostWindow.document;
    const stopMirror = mirrorDocument(document, hostWindow);
    const element = hostDocument.createElement('div');
    element.style.cssText =
      'display:flex;flex-direction:column;width:100%;height:100%';
    hostDocument.body.append(element);
    setRoot(element);
    return () => {
      stopMirror();
      element.remove();
      setRoot(null);
    };
  }, [hostWindow]);
  return root;
}

/**
 * Renders the Perps chart into the floating window of the web and the desktop
 * app, which is an empty window of the app's own page. The chart is the app's
 * own, in the app's React tree; only its elements live in the window, where
 * its overlays open too.
 */
export function PerpsFloatingChartWindow({
  coin,
  host,
}: {
  coin: string;
  host: IFloatingChartHost;
}) {
  const root = useFloatingChartRoot(host.window);
  if (!root) return null;
  return createPortal(
    <HostDocumentProvider value={host.window.document}>
      <PerpsAccountSelectorProviderMirror>
        <PerpsProviderMirror>
          <PerpsFloatingChart
            coin={coin}
            title={host.titleBarShowsTitle ? undefined : host.title}
          />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    </HostDocumentProvider>,
    root,
  );
}
