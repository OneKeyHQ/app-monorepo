import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

export type IPerpsFloatingChartEngine = NonNullable<
  IPerpsCustomSettings['chartMode']
>;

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

/** The engine a window starts on. */
export function getPerpsFloatingChartStartEngine(): IPerpsFloatingChartEngine {
  return startEngine;
}
