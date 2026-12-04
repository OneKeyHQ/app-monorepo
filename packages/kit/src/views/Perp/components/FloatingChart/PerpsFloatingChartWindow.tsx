import { useLayoutEffect, useMemo, useState } from 'react';

import { createPortal } from 'react-dom';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { TradingViewDesktopChartToolsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { ITradingViewNativeSource } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TradingViewNativeMultiChartPanelContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import type { ITradingViewNativeMultiChartPanelScope } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { useTradingViewNativeIndicatorSettings } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings';
import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import { mirrorDocument } from '@onekeyhq/shared/src/modules/FloatingChart/web/mirrorDocument';

import { usePerpsChartPanelInstrument } from '../../hooks/usePerpsChartPanelInstrument';
import { usePerpsNativeChartLines } from '../../hooks/usePerpsNativeChartLines';
import { usePerpsNativeChartMarks } from '../../hooks/usePerpsNativeChartMarks';
import { usePerpsNativeChartMetadata } from '../../hooks/usePerpsNativeChartMetadata';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import { PerpTestIDs } from '../../testIDs';
import { PerpChartTradeSettingsPopover } from '../PerpChartTradeSettingsPopover';

import { PERPS_FLOATING_CHART_PANEL_ID } from './perpsFloatingChartInstrument';

// As tall as the chart's controls row under it.
const TITLE_HEIGHT = 36;

// The account's lines and fills show read-only, so no quick order to offer.
const CHART_TRADE_TOOLS = (
  <PerpChartTradeSettingsPopover showQuickOrder={false} />
);

/**
 * A token's chart as the Perps page shows it, controls and drawing tools
 * included. It keeps an interval of its own, shares the page's indicators,
 * settings and drawings, and shows the account's lines and fills read-only:
 * orders stay on the page.
 */
function PerpsFloatingChart({
  coin,
  title,
}: {
  coin: string;
  /** Heads the chart, in a window whose title bar does not show it. */
  title?: string;
}) {
  const { instrument } = usePerpsChartPanelInstrument(coin);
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
    <YStack
      flex={1}
      minHeight={0}
      bg="$bgApp"
      testID={PerpTestIDs.FloatingChartWindow}
    >
      {title ? (
        <XStack h={TITLE_HEIGHT} px="$4" alignItems="center" flexShrink={0}>
          <SizableText
            size="$headingMd"
            numberOfLines={1}
            testID={PerpTestIDs.FloatingChartWindowTitle}
          >
            {title}
          </SizableText>
        </XStack>
      ) : null}
      <TradingViewDesktopChartToolsContext.Provider value={CHART_TRADE_TOOLS}>
        <TradingViewNativeMultiChartPanelContext.Provider value={panelScope}>
          <TradingViewNative
            // A chart of its own for each token the window moves to.
            key={coin}
            testID={PerpTestIDs.FloatingChartWindowChart}
            source={source}
            storageNamespace="perps"
            priceDecimalPlaces={priceDecimalPlaces}
            isPricePrecisionLoading={priceDecimalPlaces === undefined}
            chartComponents={chartComponents}
            enableDrawings
            enableNativeChartSettings
            nativeControlsLayoutMode="desktop"
          />
        </TradingViewNativeMultiChartPanelContext.Provider>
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
