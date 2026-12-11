import { getHyperliquidCandleHistoryBoundary } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/hyperliquidCandleUtils';
import {
  DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL,
  getTradingViewNativeKLineInterval,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervals';
import {
  getTradingViewNativeIntervalStorageNamespace,
  readStoredTradingViewActiveInterval,
  readTradingViewNativeActiveInterval,
  saveTradingViewNativeActiveInterval,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type {
  IFloatingChartInstrument,
  IFloatingChartInterval,
} from '@onekeyhq/shared/src/modules/FloatingChart/types';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Every interval either chart mode can be on, by its stored value.
const INTERVALS: Record<string, IFloatingChartInterval> = {
  '1': { label: '1m', source: '1m', sourceSeconds: MINUTE },
  '3': { label: '3m', source: '3m', sourceSeconds: 3 * MINUTE },
  '5': { label: '5m', source: '5m', sourceSeconds: 5 * MINUTE },
  '15': { label: '15m', source: '15m', sourceSeconds: 15 * MINUTE },
  '30': { label: '30m', source: '30m', sourceSeconds: 30 * MINUTE },
  '60': { label: '1H', source: '1h', sourceSeconds: HOUR },
  '120': { label: '2H', source: '2h', sourceSeconds: 2 * HOUR },
  '240': { label: '4H', source: '4h', sourceSeconds: 4 * HOUR },
  '480': { label: '8H', source: '8h', sourceSeconds: 8 * HOUR },
  '720': { label: '12H', source: '12h', sourceSeconds: 12 * HOUR },
  '1D': { label: '1D', source: '1d', sourceSeconds: DAY },
  '3D': { label: '3D', source: '3d', sourceSeconds: 3 * DAY },
  // Weeks and months of the app's charts are built from days.
  '1W': { label: '1W', source: '1d', sourceSeconds: DAY, calendar: 'week' },
  '1M': { label: '1M', source: '1d', sourceSeconds: DAY, calendar: 'month' },
};

export function getPerpsFloatingChartInterval(
  storedInterval: string | undefined,
): IFloatingChartInterval {
  return (
    INTERVALS[storedInterval ?? ''] ??
    INTERVALS[DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL]
  );
}

interface IPerpsChartSite {
  chartMode: NonNullable<IPerpsCustomSettings['chartMode']>;
  coin: string;
  /** The split view's extra panel the chart is in, with an interval of its own. */
  panelId?: string;
}

function getIntervalNamespace(coin: string, panelId?: string) {
  return getTradingViewNativeIntervalStorageNamespace(
    { kind: 'hyperliquid', coin, environment: 'mainnet' },
    'perps',
    panelId,
  );
}

/** The interval the Perps chart is on, by its stored value. */
function readPerpsChartInterval({ chartMode, coin, panelId }: IPerpsChartSite) {
  const namespace = getIntervalNamespace(coin, panelId);
  // The Original chart keeps a TradingView-only interval for TradingView
  // and shows its default meanwhile.
  return chartMode === 'native'
    ? readTradingViewNativeActiveInterval(namespace)
    : readStoredTradingViewActiveInterval(namespace);
}

/**
 * The trade instrument on the interval the Perps chart is on, or on the one
 * an open window is on already.
 */
export function buildPerpsFloatingChartInstrument({
  badge,
  displayName,
  interval,
  isSpot,
  ...site
}: IPerpsChartSite & {
  badge: string;
  displayName: string;
  /** Of the window that moves to the instrument and stays on its interval. */
  interval?: IFloatingChartInterval;
  isSpot: boolean;
}): IFloatingChartInstrument {
  const { coin } = site;
  return {
    coin,
    title: isSpot ? displayName : `${displayName}USDC`,
    badge,
    interval:
      interval ?? getPerpsFloatingChartInterval(readPerpsChartInterval(site)),
    historyBoundary: getHyperliquidCandleHistoryBoundary(coin, 'mainnet'),
  };
}

/**
 * The web's and the desktop app's floating window shows the app's own chart,
 * which keeps its interval apart from the page's charts, as a split-view
 * panel does.
 */
export const PERPS_FLOATING_CHART_PANEL_ID = 'floating';

/** Where the window's chart keeps its interval, whichever engine it is on. */
export function getPerpsFloatingChartIntervalNamespace(coin: string) {
  return getIntervalNamespace(coin, PERPS_FLOATING_CHART_PANEL_ID);
}

/**
 * Starts the floating window's chart on the interval of the chart it is opened
 * from. An interval only TradingView has leaves it on the one it was on.
 */
export function startPerpsFloatingChartOnInterval(site: IPerpsChartSite) {
  const interval = getTradingViewNativeKLineInterval(
    readPerpsChartInterval(site) ?? '',
  )?.value;
  if (!interval) return;
  void saveTradingViewNativeActiveInterval({
    interval,
    namespace: getPerpsFloatingChartIntervalNamespace(site.coin),
  });
}
