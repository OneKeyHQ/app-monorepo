import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export type IPerpsFloatingChartEngine = NonNullable<
  IPerpsCustomSettings['chartMode']
>;

/**
 * Whether the window can show the TradingView chart, a page of its own that
 * the window frames. The desktop app's window takes no such page yet.
 */
export function isPerpsFloatingTradingViewSupported() {
  return !platformEnv.isDesktop;
}

// The engine of the chart the window was last opened from.
let startEngine: IPerpsFloatingChartEngine = 'native';

/**
 * Starts the next floating window on the engine of the chart it is opened
 * from. The window then keeps an engine of its own, as it keeps an interval.
 */
export function startPerpsFloatingChartOnEngine(
  engine: IPerpsFloatingChartEngine,
) {
  startEngine = engine;
}

/** The engine a window starts on: the Original chart where it has no other. */
export function getPerpsFloatingChartStartEngine(): IPerpsFloatingChartEngine {
  return startEngine === 'tradingView' && !isPerpsFloatingTradingViewSupported()
    ? 'native'
    : startEngine;
}
