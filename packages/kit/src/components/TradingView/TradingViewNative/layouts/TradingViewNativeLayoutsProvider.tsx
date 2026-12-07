import { Fragment, Suspense, lazy, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { getTradingViewNativeLayoutsRevision } from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeMultiChartLayout,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { loadTradingViewNativeContainer } from '../loadTradingViewNativeContainer';

import { TradingViewNativeLayoutChartsFrame } from './TradingViewNativeLayoutChartsFrame';
import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';
import { useTradingViewNativeLayouts } from './useTradingViewNativeLayouts';

import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';

export interface ITradingViewNativeLayoutsMultiChart {
  /** The split view the page saves. */
  layout: ITradingViewNativeMultiChartLayout;
  /** Saves another split view in place of the page's, e.g. an opened layout's. */
  replaceLayout: (layout: ITradingViewNativeMultiChartLayout) => unknown;
  /** Selects the panel an opened layout had selected, on this page. */
  onSelectedPanelIdChange?: (panelId: string) => void;
}

/** What a page shows in the place of its charts. */
export interface ITradingViewNativeLayoutChartsView {
  /** False while a layout's state is written back: the charts are away. */
  hasCharts: boolean;
  /**
   * Stands in for the charts while they are away, and stays over them until
   * they have drawn, e.g. the picture of the charts the page left.
   */
  cover: ReactNode;
}

export interface ITradingViewNativeLayoutsProviderProps {
  namespace: ITradingViewNativeLayoutNamespace;
  /** The symbol on screen: the selected panel's in a split view. */
  source: ITradingViewNativeSource;
  /**
   * Names a symbol in the layout list, e.g. a pair's display name, which can
   * take a lookup.
   */
  getSourceLabel?: (
    source: ITradingViewNativeSource,
  ) => string | Promise<string>;
  /**
   * Switches the page to an opened layout's symbol, resolving whether it did.
   * A page without it keeps its own symbol, which then is no part of a layout.
   */
  onSourceChange?: (source: ITradingViewNativeSource) => Promise<boolean>;
  /** The page's split view, saved with each layout. */
  multiChart?: ITradingViewNativeLayoutsMultiChart;
  children: ReactNode;
}

// The flows read and normalize every chart setting, as the charts do; they
// load from the charts' chunk instead of with the page, and share its modules.
const LazyTradingViewNativeLayoutsManager = lazy(async () => {
  const { loadTradingViewNativeLayoutsManager } =
    await loadTradingViewNativeContainer();
  const { TradingViewNativeLayoutsManager } =
    await loadTradingViewNativeLayoutsManager();
  return { default: TradingViewNativeLayoutsManager };
});

/**
 * Manages a namespace's chart layouts on a page: what each layout saves,
 * opening, copying and deleting them, and the menu its charts show.
 *
 * The namespace's chart state (settings, indicators, intervals, pane heights,
 * the split view and the symbol) is the open layout as it is now; each
 * layout keeps a snapshot of it from its last save. Drawings stay in storage
 * under keys of their own layout. Opening a layout writes its snapshot back
 * and remounts the charts on it; the page shows the switch in one step, see
 * `useTradingViewNativeLayoutSwitchView`.
 */
export function TradingViewNativeLayoutsProvider({
  children,
  ...props
}: ITradingViewNativeLayoutsProviderProps) {
  const { loaded, storedLayouts } = useTradingViewNativeLayouts(
    props.namespace,
  );
  const revision = getTradingViewNativeLayoutsRevision(storedLayouts);
  const [controller, setController] =
    useState<ITradingViewNativeLayoutsController | null>(null);
  const [chartsView, setChartsView] =
    useState<ITradingViewNativeLayoutChartsView>({
      hasCharts: true,
      cover: null,
    });
  const chartsRef = useRef<HTMLDivElement>(null);
  return (
    <TradingViewNativeLayoutsContext.Provider value={controller}>
      {/* Until the saved layouts are read, the flows would take the default
          layout for the open one; the charts wait for them too. */}
      {loaded ? (
        <Suspense fallback={null}>
          <LazyTradingViewNativeLayoutsManager
            {...props}
            chartsRef={chartsRef}
            onControllerChange={setController}
            onChartsViewChange={setChartsView}
          />
        </Suspense>
      ) : null}
      <TradingViewNativeLayoutChartsFrame
        chartsRef={chartsRef}
        cover={chartsView.cover}
      >
        {chartsView.hasCharts ? (
          // Another page can open a layout too; the charts here remount on it.
          <Fragment key={revision}>{children}</Fragment>
        ) : null}
      </TradingViewNativeLayoutChartsFrame>
    </TradingViewNativeLayoutsContext.Provider>
  );
}
