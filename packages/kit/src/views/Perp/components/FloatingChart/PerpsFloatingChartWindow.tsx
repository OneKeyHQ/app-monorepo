import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { TradingViewChartModeSelectContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import { TradingViewDesktopChartToolsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext';
import type {
  ITradingViewNativeDrawingToolsCollapse,
  ITradingViewNativeProps,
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
import { PerpsFloatingSplitChart } from './PerpsFloatingSplitChart';
import { usePerpsFloatingChartFirstPanel } from './usePerpsFloatingChartFirstPanel';
import { usePerpsFloatingChartTokenSync } from './usePerpsFloatingChartTokenSync';

import type { IPerpsFloatingChartFirstPanel } from './usePerpsFloatingChartFirstPanel';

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
 * Names the chart on screen: the page's trade token as the window was opened
 * on it, or another token picked there as its panel's header names it.
 */
function useFloatingChartTitle({
  coin,
  shownCoin,
  host,
}: {
  coin: string;
  shownCoin: string;
  host: IFloatingChartHost;
}) {
  const isPicked = shownCoin !== coin;
  const { display } = usePerpsChartPanelInstrument(isPicked ? shownCoin : '');
  const title = isPicked ? display.label : host.title;
  // The title bar of the desktop app's window shows the page title.
  useEffect(() => {
    host.window.document.title = title;
  }, [host, title]);
  return title;
}

/**
 * The Original chart as the Perps page shows it, controls and drawing tools
 * included, which the user can split into several charts there. It keeps an
 * interval, compared symbols and a split view of its own, shares the page's
 * indicators, settings and drawings, and shows the account's lines and fills
 * read-only: orders stay on the page.
 */
function PerpsFloatingNativeChart({
  firstPanel,
  onChartSwitch,
}: {
  firstPanel: IPerpsFloatingChartFirstPanel;
  onChartSwitch?: () => void;
}) {
  const compareSymbolProvider = usePerpsChartCompareSymbolProvider(true);
  const drawingToolsCollapse = useDrawingToolsCollapse();
  const chartProps = useMemo<Omit<ITradingViewNativeProps, 'source'>>(
    () => ({
      testID: PerpTestIDs.FloatingChartWindowChart,
      storageNamespace: 'perps',
      compareSymbolProvider,
      enableDrawings: true,
      enableNativeChartSettings: true,
      nativeControlsLayoutMode: 'desktop',
      onChartSwitch,
    }),
    [compareSymbolProvider, onChartSwitch],
  );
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
    // The first panel's chart: its interval and panes are the window's own,
    // apart from the page's charts.
    <TradingViewNativeMultiChartPanelContext.Provider value={panelScope}>
      <PerpsFloatingSplitChart
        chartProps={chartProps}
        drawingToolsCollapse={drawingToolsCollapse}
        firstPanel={firstPanel}
      />
    </TradingViewNativeMultiChartPanelContext.Provider>
  );
}

/**
 * The window's chart, on an engine of the window's own: the Original chart,
 * TradingView or the depth chart. The last two show the token the page trades;
 * a token picked in the Original chart waits there until the page moves on.
 */
function PerpsFloatingChart({
  coin,
  host,
}: {
  coin: string;
  host: IFloatingChartHost;
}) {
  // The window moves with the token the page trades.
  usePerpsFloatingChartTokenSync();
  const firstPanel = usePerpsFloatingChartFirstPanel(coin);
  const { engine, showsDepthChart, select, onChartSwitch } =
    usePerpsFloatingChartMode(coin);
  let shownCoin = coin;
  let chart: ReactNode;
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
  } else {
    shownCoin = firstPanel.coin;
    chart = (
      <PerpsFloatingNativeChart
        firstPanel={firstPanel}
        onChartSwitch={onChartSwitch}
      />
    );
  }
  const title = useFloatingChartTitle({ coin, shownCoin, host });
  return (
    <YStack
      flex={1}
      minHeight={0}
      bg="$bgApp"
      testID={PerpTestIDs.FloatingChartWindow}
    >
      {/* Heads the chart, in a window whose title bar does not show it. */}
      {host.titleBarShowsTitle ? null : (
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
      )}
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
          <PerpsFloatingChart coin={coin} host={host} />
        </PerpsProviderMirror>
      </PerpsAccountSelectorProviderMirror>
    </HostDocumentProvider>,
    root,
  );
}
