import { getHyperliquidCandleHistoryBoundary } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/hyperliquidCandleUtils';
import { DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervals';
import {
  getTradingViewNativeIntervalStorageNamespace,
  readStoredTradingViewActiveInterval,
  readTradingViewNativeActiveInterval,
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

/** The trade instrument on the interval the Perps chart is on. */
export function buildPerpsFloatingChartInstrument({
  badge,
  chartMode,
  coin,
  displayName,
  isSpot,
  panelId,
}: {
  badge: string;
  chartMode: NonNullable<IPerpsCustomSettings['chartMode']>;
  coin: string;
  displayName: string;
  isSpot: boolean;
  /** The split view's extra panel the chart is in, with an interval of its own. */
  panelId?: string;
}): IFloatingChartInstrument {
  const intervalNamespace = getTradingViewNativeIntervalStorageNamespace(
    { kind: 'hyperliquid', coin, environment: 'mainnet' },
    'perps',
    panelId,
  );
  return {
    coin,
    title: isSpot ? displayName : `${displayName}USDC`,
    badge,
    interval: getPerpsFloatingChartInterval(
      // The Original chart keeps a TradingView-only interval for TradingView
      // and shows its default meanwhile.
      chartMode === 'native'
        ? readTradingViewNativeActiveInterval(intervalNamespace)
        : readStoredTradingViewActiveInterval(intervalNamespace),
    ),
    historyBoundary: getHyperliquidCandleHistoryBoundary(coin, 'mainnet'),
  };
}
