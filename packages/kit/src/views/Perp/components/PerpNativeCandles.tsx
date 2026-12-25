import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  TradingViewNative,
  TradingViewNativeMultiChart,
  getTradingViewNativeSourceKey,
  replaceTradingViewNativeMultiChartLayout,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type {
  ITradingViewNativeMultiChartPanel,
  ITradingViewNativeMultiChartProps,
  ITradingViewNativeProps,
  ITradingViewNativeReferenceLineAction,
  ITradingViewNativeSource,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
// Imported from its own module, not the chart's index: pages that only use
// the index's helpers must not load the chart settings code it brings.
import { TradingViewNativeLayoutsProvider } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider';
import type { ITradingViewNativeLayoutsMultiChart } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider';
import {
  getTradingViewNativeMultiChartActivePanelId,
  getTradingViewNativeMultiChartPanelIds,
  getTradingViewNativeMultiChartSync,
  normalizeTradingViewNativeMultiChartLayout,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/multiChartLayout';
import { TradingViewNativeTokenHeader } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader';
import {
  useChartSelectedPanelIdAtom,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsTradingViewIndicatorSettingsPersistAtom,
  usePerpsTradingViewLayoutsAtom,
  usePerpsTradingViewMultiChartPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { getDexIndexByAssetId } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  formatSpotPairDisplayName,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  isSpotInstrument,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { getTradingViewNativeLayoutsRevision } from '@onekeyhq/shared/types/tradingViewNative';

import { useActiveTradeDisplay } from '../hooks/useActiveTradeDisplay';
import { usePerpLatestTrade } from '../hooks/usePerpLatestTrade';
import { usePerpMarketForeground } from '../hooks/usePerpMarketForeground';
import { useActivePerpsChartInstrument } from '../hooks/usePerpsChartInstrument';
import { usePerpsChartOrderMenu } from '../hooks/usePerpsChartOrderMenu';
import { usePerpsChartPanelInstrument } from '../hooks/usePerpsChartPanelInstrument';
import { usePerpsNativeChartLines } from '../hooks/usePerpsNativeChartLines';
import { usePerpsNativeChartLiquidationMap } from '../hooks/usePerpsNativeChartLiquidationMap';
import { usePerpsNativeChartMarks } from '../hooks/usePerpsNativeChartMarks';
import { usePerpsNativeChartMetadata } from '../hooks/usePerpsNativeChartMetadata';
import { PerpTestIDs } from '../testIDs';

import {
  CtxPriceDisplay,
  TABULAR_NUMS_STYLE,
  getStablePriceMinWidth,
} from './FavoritesBar/FavoriteTokenItem';
import { PerpFloatingChartButton } from './FloatingChart/PerpFloatingChartButton';
import { PerpLiquidationMapCard } from './PerpLiquidationMapCard';
import { usePerpLiquidationMapSettingsSections } from './PerpLiquidationMapSettings';
import { PerpChartTokenSelector } from './TokenSelector/PerpChartTokenSelector';

import type { IPerpTokenSelection } from './TokenSelector/PerpTokenSelector';
import type {
  IPerpsChartInstrument,
  IPerpsChartInstrumentDisplay,
} from '../hooks/usePerpsChartInstrument';

export type IPerpNativeCandlesProps = ITradingViewNativeProps & {
  enableTradingUi: boolean;
  /**
   * False while the page keeps the chart mounted behind another view. The
   * split view then lets go of the quotes only its panel headers need.
   */
  isVisible?: boolean;
};

// The chart of the active trade instrument, with its trading integrations.
export function PerpNativeCandles({
  enableTradingUi,
  // Only the split view has quotes of its own to let go of.
  isVisible,
  ...props
}: IPerpNativeCandlesProps) {
  const { chartComponents: lines, onReferenceLineAction } =
    usePerpsNativeChartLines(enableTradingUi);
  const marks = usePerpsNativeChartMarks(props.active);
  const metadata = usePerpsNativeChartMetadata();
  const orderMenu = usePerpsChartOrderMenu(enableTradingUi);
  const chartComponents = useMemo(() => [...lines, ...marks], [lines, marks]);
  const { baseName, coin, displayName, mode } = useActiveTradeDisplay();
  const fullscreenHeader = useMemo(
    () =>
      platformEnv.isNative ? (
        <TradingViewNativeTokenHeader
          name={mode === 'spot' ? displayName : `${displayName}USDC`}
          {...(mode === 'spot'
            ? { tokenImageUri: getHyperliquidTokenImageUrl(baseName) }
            : { tokenImageUris: getHyperliquidTokenImageUris(coin) })}
        />
      ) : undefined,
    [baseName, coin, displayName, mode],
  );
  return (
    <TradingViewNative
      {...props}
      {...metadata}
      {...orderMenu}
      isPricePrecisionLoading={metadata.priceDecimalPlaces === undefined}
      nativeChartFullscreenHeader={fullscreenHeader}
      chartComponents={chartComponents}
      onReferenceLineAction={
        enableTradingUi ? onReferenceLineAction : undefined
      }
    />
  );
}

/** The trade instrument as a split-view panel's token picker shows it. */
export function usePerpsActiveChartDisplay(): IPerpsChartInstrumentDisplay {
  const { baseName, coin, displayName, mode } = useActiveTradeDisplay();
  return useMemo<IPerpsChartInstrumentDisplay>(
    () =>
      mode === 'spot'
        ? {
            label: displayName,
            tokenImageUri: getHyperliquidTokenImageUrl(baseName),
          }
        : {
            label: `${displayName}USDC`,
            tokenImageUris: getHyperliquidTokenImageUris(coin),
          },
    [baseName, coin, displayName, mode],
  );
}

// Names the saved split view, so grids mounted one after another share the
// writes still on their way.
const PERPS_MULTI_CHART_LAYOUT_KEY = 'perps';

const PANEL_HEADER_HEIGHT = 32;
// One line of the header's items: the height of its token picker.
const PANEL_HEADER_ITEM_HEIGHT = 28;

// Offered to newly opened panels, most liquid first.
const DEFAULT_PANEL_COINS = ['BTC', 'ETH', 'SOL', 'HYPE'];

function getHyperliquidSource(coin: string): ITradingViewNativeSource {
  return { kind: 'hyperliquid', coin, environment: 'mainnet' };
}

// A token as the layout list and exported files name it, e.g. "PURR/USDC"
// for a spot pair, which is an ID such as "@1" until its metadata is read.
async function getPerpsChartSourceLabel(source: ITradingViewNativeSource) {
  if (source.kind !== 'hyperliquid')
    return getTradingViewNativeSourceKey(source);
  if (!isSpotInstrument(source.coin)) {
    return parseDexCoin(source.coin).displayName;
  }
  const meta = await backgroundApiProxy.serviceHyperliquid.getSymbolMeta({
    coin: source.coin,
  });
  const universe = meta?.spotUniverse;
  return universe
    ? formatSpotPairDisplayName(universe.baseName, universe.quoteName)
    : source.coin;
}

export const getPerpsChartDefaultPanelSource: ITradingViewNativeMultiChartProps['getDefaultPanelSource'] =
  ({ usedSources }) => {
    const usedCoins = new Set(
      usedSources.flatMap((source) =>
        source.kind === 'hyperliquid' ? [source.coin] : [],
      ),
    );
    return getHyperliquidSource(
      DEFAULT_PANEL_COINS.find((coin) => !usedCoins.has(coin)) ??
        DEFAULT_PANEL_COINS[0],
    );
  };

// The token's latest trade, priced and colored like the page header's latest
// price, which follows the same trade feed.
function PerpChartPanelLatestPrice({
  coin,
  followsPage,
}: {
  coin: string;
  followsPage: boolean;
}) {
  const foreground = usePerpMarketForeground();
  // Another window of the page, e.g. the floating one, shows it while the
  // page is elsewhere.
  const { trade } = usePerpLatestTrade(coin, foreground || !followsPage);
  let color: '$text' | '$green11' | '$red11' = '$text';
  if (trade) color = trade.side === 'B' ? '$green11' : '$red11';
  return (
    <SizableText
      size="$bodySmMedium"
      color={color}
      style={TABULAR_NUMS_STYLE}
      // Trade prices drop trailing zeros; without a stable width the 24h
      // change after it would shift with each trade.
      minWidth={trade ? getStablePriceMinWidth(trade.px) : undefined}
      textAlign="right"
    >
      {trade ? formatLocalizedNumberString(trade.px) : '--'}
    </SizableText>
  );
}

// Latest price and 24h change of a panel's token, as in the page header.
function PerpChartPanelQuote({
  assetId,
  coin,
  followsPage,
  isLive,
  mode,
}: {
  assetId?: number;
  coin: string;
  /** Streams only while the page is on screen and focused, too. */
  followsPage: boolean;
  /** The quote is on screen, so it has to stream. */
  isLive: boolean;
  mode: 'perp' | 'spot';
}) {
  const actions = useHyperliquidActions();
  // Perp quotes come from the shared asset contexts, which only update while
  // something on screen needs them.
  useEffect(() => {
    if (mode !== 'perp' || !isLive) return;
    const { markAllAssetCtxsNotRequired, markAllAssetCtxsRequired } =
      actions.current;
    markAllAssetCtxsRequired();
    return () => markAllAssetCtxsNotRequired();
  }, [actions, isLive, mode]);
  // Off screen the quote would still follow the trade instrument's own ticks,
  // and the trade feed would stay subscribed.
  if (!isLive) return null;
  return (
    <>
      {/* The trade feed needs only the token, so the price does not wait for
          the panel's metadata, which can still be loading or have failed. */}
      <PerpChartPanelLatestPrice coin={coin} followsPage={followsPage} />
      {assetId === undefined ? null : (
        <CtxPriceDisplay
          key={`${mode}:${coin}:${assetId}`}
          coinName={coin}
          dexIndex={getDexIndexByAssetId(assetId)}
          assetId={assetId}
          mode={mode}
          displayMode="percent"
        />
      )}
    </>
  );
}

/**
 * One split-view panel. The selected panel is the trading chart: once the
 * trade instrument has switched to its token it has every trading integration.
 * The others show their token's candles with the account's lines and fills
 * read-only. Selecting a panel only changes these props, so no chart remounts.
 * Only the selected panel's controls are on screen, above the grid, so every
 * panel gets the page-level controls; in a split each panel shows its token,
 * latest price, 24h change and interval instead. The token is a picker: a
 * press on it selects the panel like any press in it, and a pick selects the
 * panel with the picked token, so one switch of the trade instrument decides
 * both.
 * The interval is the chart's own picker, so a pick there changes only its
 * panel's interval, or every panel's while the intervals are synced.
 */
export function PerpNativeSplitPanel({
  activeDisplay,
  enableTradingUi,
  hostProps,
  isInFloatingWindow = false,
  isVisible,
  panel,
  switchingCoin,
}: {
  activeDisplay: IPerpsChartInstrumentDisplay;
  enableTradingUi: boolean;
  hostProps: Omit<ITradingViewNativeProps, 'source'>;
  /**
   * The panel is in the floating window: it offers no floating window of its
   * own, and its quote streams while `isVisible`, wherever the page is.
   */
  isInFloatingWindow?: boolean;
  isVisible: boolean;
  panel: ITradingViewNativeMultiChartPanel;
  /** The token of a panel switch still on its way. */
  switchingCoin?: string;
}) {
  const {
    id,
    intervalControl,
    isActive,
    isMain,
    isSplit,
    layoutControl,
    selectSource,
    source,
  } = panel;
  const coin = source.kind === 'hyperliquid' ? source.coin : '';
  const activeInstrument = useActivePerpsChartInstrument();
  const { display, instrument: panelInstrument } =
    usePerpsChartPanelInstrument(coin);
  // A selected panel keeps its own token until the switch has landed, so it
  // never shows the previous token's orders or menu.
  const isTrading = isActive && activeInstrument.coin === coin;
  // A switch publishes the trade instrument before its metadata has loaded.
  // The panel already has the same token's metadata, so its chart keeps its
  // precision and quote meanwhile instead of flashing the loading mask.
  const instrument = useMemo<IPerpsChartInstrument>(
    () =>
      isTrading
        ? {
            ...activeInstrument,
            szDecimals:
              activeInstrument.szDecimals ?? panelInstrument.szDecimals,
            spotName: activeInstrument.spotName ?? panelInstrument.spotName,
            assetId: activeInstrument.assetId ?? panelInstrument.assetId,
          }
        : panelInstrument,
    [activeInstrument, isTrading, panelInstrument],
  );
  // Orders wait for the switch to land: until then the trade instrument
  // shows the token without its metadata, trade mode and form. The panel's
  // own metadata above is for display only.
  const isTradeReady =
    isTrading &&
    switchingCoin !== coin &&
    activeInstrument.szDecimals !== undefined;
  const canTrade = isTradeReady && enableTradingUi;
  const { chartComponents: lines, onReferenceLineAction } =
    usePerpsNativeChartLines(canTrade, instrument);
  const marks = usePerpsNativeChartMarks(isVisible, instrument);
  // Only this desktop-layout chart draws the liquidation map; the mobile chart
  // above leaves it out.
  const liquidationMap = usePerpsNativeChartLiquidationMap(
    instrument,
    isVisible,
  );
  const liquidationMapSettingsSections = usePerpLiquidationMapSettingsSections(
    instrument.mode === 'perp',
  );
  const metadata = usePerpsNativeChartMetadata(instrument);
  const orderMenu = usePerpsChartOrderMenu(canTrade);
  const chartComponents = useMemo(
    () => [...liquidationMap.chartComponents, ...lines, ...marks],
    [liquidationMap.chartComponents, lines, marks],
  );
  // The map's what-if line drags like an order line; the rest are orders.
  const { onWhatIfLineAction, whatIfLineId } = liquidationMap;
  const orderLineAction = canTrade ? onReferenceLineAction : undefined;
  const handleReferenceLineAction = useMemo(() => {
    if (!whatIfLineId) return orderLineAction;
    return async (action: ITradingViewNativeReferenceLineAction) => {
      if (action.id === whatIfLineId) {
        await onWhatIfLineAction(action);
        return;
      }
      await orderLineAction?.(action);
    };
  }, [onWhatIfLineAction, orderLineAction, whatIfLineId]);
  const isActiveToken = coin === activeInstrument.coin;
  const tokenDisplay = isActiveToken ? activeDisplay : display;
  // A spot pair gets its name with the spot markets. Until they load its label
  // is its index, e.g. `@107`, which the chart's price label leaves out.
  const isTokenNamed =
    instrument.mode !== 'spot' ||
    (isActiveToken ? activeInstrument : panelInstrument).spotName !== undefined;
  const handleSelectToken = useCallback(
    (selection: IPerpTokenSelection) =>
      selectSource(getHyperliquidSource(selection.coin)),
    [selectSource],
  );
  const { onInteractionChange, testID, ...pageProps } = hostProps;
  return (
    // The header slot is always there, so a preset change never remounts the
    // chart beside it.
    <YStack flex={1} minHeight={0}>
      {isSplit ? (
        <XStack
          h={PANEL_HEADER_HEIGHT}
          px="$2"
          gap="$2"
          flexShrink={0}
          alignItems="center"
          overflow="hidden"
          testID={`${PerpTestIDs.NativeChartPanelHeader}-${id}`}
        >
          {/* Gives way first on a narrow panel, so the interval picker after
              it stays whole. What does not fit wraps onto a line out of view,
              so a price is left out rather than cut short. */}
          <XStack
            h={PANEL_HEADER_ITEM_HEIGHT}
            flexShrink={1}
            minWidth={0}
            flexWrap="wrap"
            gap="$2"
            alignItems="center"
            overflow="hidden"
          >
            <PerpChartTokenSelector
              coin={coin}
              display={tokenDisplay}
              onSelectToken={handleSelectToken}
              testID={`${PerpTestIDs.NativeChartPanelToken}-${id}`}
            />
            <PerpChartPanelQuote
              coin={coin}
              mode={instrument.mode}
              assetId={instrument.assetId}
              isLive={isVisible}
              followsPage={!isInFloatingWindow}
            />
          </XStack>
          {/* Leaves with the chart, e.g. for another workspace view, so its
              popover cannot stay open over that view. */}
          {isVisible ? intervalControl : null}
        </XStack>
      ) : null}
      <TradingViewNative
        {...pageProps}
        {...(canTrade ? orderMenu : {})}
        testID={isMain ? testID : `${PerpTestIDs.NativeChartPanel}-${id}`}
        onInteractionChange={isMain ? onInteractionChange : undefined}
        source={source}
        compareMainSymbolLabel={isTokenNamed ? tokenDisplay.label : ''}
        priceDecimalPlaces={metadata.priceDecimalPlaces}
        isPricePrecisionLoading={metadata.priceDecimalPlaces === undefined}
        chartComponents={chartComponents}
        onReferenceLineAction={handleReferenceLineAction}
        onPriceUpdate={liquidationMap.onPriceUpdate ?? pageProps.onPriceUpdate}
        candlesRef={liquidationMap.candlesRef}
        onLiquidationMapHover={liquidationMap.onLiquidationMapHover}
        onPriceRangeDrawn={liquidationMap.onPriceRangeDrawn}
        nativeChartSettingsExtraSections={liquidationMapSettingsSections}
        nativeControlsTrailing={
          <>
            {isInFloatingWindow ? null : <PerpFloatingChartButton />}
            {layoutControl}
          </>
        }
      />
      <PerpLiquidationMapCard {...liquidationMap.card} />
    </YStack>
  );
}

/**
 * The trading chart with optional extra panels for other tokens. Only the
 * large web, extension and desktop layouts mount this. Selecting a panel makes
 * its token the trade instrument; every chart keeps its place and token.
 */
export function PerpNativeSplitCandles({
  enableTradingUi,
  isVisible = true,
  source,
  ...hostProps
}: IPerpNativeCandlesProps) {
  const actions = useHyperliquidActions();
  const [layout, setLayout] = usePerpsTradingViewMultiChartPersistAtom();
  // A chart layout opened on any page saves its split view in place of this
  // one; the grid from before then saves nothing more into it.
  const [chartLayouts] = usePerpsTradingViewLayoutsAtom();
  const layoutGeneration = getTradingViewNativeLayoutsRevision(chartLayouts);
  // The saved layout is shared with other pages, e.g. extension tabs, each
  // on a trade instrument of its own; the panel selected here stays with
  // this page's.
  const [selectedPanelId, setSelectedPanelId] = useChartSelectedPanelIdAtom();
  const [indicatorSettings] = usePerpsTradingViewIndicatorSettingsPersistAtom();
  const activeDisplay = usePerpsActiveChartDisplay();
  // The panel switch on its way, whose chart stays read-only until it lands.
  const [switchingCoin, setSwitchingCoin] = useState<string>();
  const switchSeq = useRef(0);
  const handleSelectPanel = useCallback(
    async (panelSource: ITradingViewNativeSource) => {
      if (panelSource.kind !== 'hyperliquid') return false;
      switchSeq.current += 1;
      const seq = switchSeq.current;
      setSwitchingCoin(panelSource.coin);
      try {
        const switched = await actions.current.switchTradeInstrument({
          mode: isSpotInstrument(panelSource.coin) ? 'spot' : 'perp',
          coin: panelSource.coin,
          // A token it cannot trade is none to select: the grid then returns
          // the selection, which a page left on that token would keep.
          requireSpotMetadata: true,
        });
        return switched !== false;
      } finally {
        if (switchSeq.current === seq) setSwitchingCoin(undefined);
      }
    },
    [actions],
  );
  // Spot quotes only stream while something asks for them; the selected
  // panel's token is covered by the trade instrument itself.
  const hasSpotQuote = useMemo(() => {
    const saved = normalizeTradingViewNativeMultiChartLayout(layout);
    const activeId = getTradingViewNativeMultiChartActivePanelId(
      selectedPanelId ? { ...saved, activePanelId: selectedPanelId } : saved,
    );
    const panelIds = getTradingViewNativeMultiChartPanelIds(saved.preset);
    return (
      panelIds.length > 1 &&
      // A shared token is the trade instrument in every panel.
      !getTradingViewNativeMultiChartSync(saved).symbol &&
      panelIds.some((id) => {
        const panelSource = saved.panels[id]?.source;
        return (
          id !== activeId &&
          panelSource?.kind === 'hyperliquid' &&
          isSpotInstrument(panelSource.coin)
        );
      })
    );
  }, [layout, selectedPanelId]);
  // Hidden charts stay mounted with their layout, without the quotes.
  const streamsSpotQuote = hasSpotQuote && isVisible;
  useEffect(() => {
    if (!streamsSpotQuote) return;
    const { setTradeRouteViewState } = actions.current;
    setTradeRouteViewState({ chartPanelsSpotActive: true });
    return () => setTradeRouteViewState({ chartPanelsSpotActive: false });
  }, [actions, streamsSpotQuote]);
  // Opening a chart layout trades its token, as a panel selection does.
  const handleLayoutSourceChange = useCallback(
    async (layoutSource: ITradingViewNativeSource) => {
      if (layoutSource.kind !== 'hyperliquid') return false;
      const switched = await actions.current.switchTradeInstrument({
        mode: isSpotInstrument(layoutSource.coin) ? 'spot' : 'perp',
        coin: layoutSource.coin,
        requireSpotMetadata: true,
      });
      return switched !== false;
    },
    [actions],
  );
  const layoutsMultiChart = useMemo<ITradingViewNativeLayoutsMultiChart>(
    () => ({
      layout,
      replaceLayout: (next) =>
        replaceTradingViewNativeMultiChartLayout({
          layout: next,
          layoutKey: PERPS_MULTI_CHART_LAYOUT_KEY,
          onLayoutChange: setLayout,
        }),
      onSelectedPanelIdChange: setSelectedPanelId,
    }),
    [layout, setLayout, setSelectedPanelId],
  );
  const renderPanel = (panel: ITradingViewNativeMultiChartPanel) => (
    <PerpNativeSplitPanel
      key={getTradingViewNativeSourceKey(panel.source)}
      panel={panel}
      activeDisplay={activeDisplay}
      enableTradingUi={enableTradingUi}
      hostProps={hostProps}
      isVisible={isVisible}
      switchingCoin={switchingCoin}
    />
  );
  return (
    // Each chart layout saves the split view with the charts' settings.
    <TradingViewNativeLayoutsProvider
      namespace="perps"
      source={source}
      getSourceLabel={getPerpsChartSourceLabel}
      onSourceChange={handleLayoutSourceChange}
      multiChart={layoutsMultiChart}
    >
      <TradingViewNativeMultiChart
        testID={PerpTestIDs.NativeChartSplitView}
        layout={layout}
        layoutKey={PERPS_MULTI_CHART_LAYOUT_KEY}
        layoutGeneration={layoutGeneration}
        onLayoutChange={setLayout}
        activeSource={source}
        selectedPanelId={selectedPanelId}
        onSelectedPanelIdChange={setSelectedPanelId}
        onSelectPanel={handleSelectPanel}
        defaultIndicatorSettings={indicatorSettings}
        getDefaultPanelSource={getPerpsChartDefaultPanelSource}
        renderPanel={renderPanel}
      />
    </TradingViewNativeLayoutsProvider>
  );
}
