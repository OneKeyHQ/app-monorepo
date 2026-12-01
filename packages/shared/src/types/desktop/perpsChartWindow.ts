import type { ILocaleSymbol } from '@onekeyhq/shared/src/locale';
import type {
  ITradingViewNativeChartSettings,
  ITradingViewNativeIndicatorSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

// The `render` query value the floating chart window loads the renderer with.
export const PERPS_CHART_WINDOW_RENDER_MODE = 'perps-chart';

/**
 * What the floating chart window shows. The main renderer owns every field:
 * the window runs without a background service of its own, so it cannot look
 * any of them up.
 */
export interface IPerpsChartWindowPayload {
  /** Hyperliquid coin id, e.g. `BTC`, `xyz:NVDA` or `@107`. */
  coin: string;
  /** The pair as the trade page's header names it. */
  displayName: string;
  tokenImageUris?: string[];
  priceDecimalPlaces: number;
  theme: 'light' | 'dark';
  locale: ILocaleSymbol;
  chartSettings: ITradingViewNativeChartSettings;
  indicatorSettings: ITradingViewNativeIndicatorSettings;
}

/** What an open window follows of the app, whichever token it shows. */
export type IPerpsChartWindowSyncPatch = Pick<
  IPerpsChartWindowPayload,
  'theme' | 'locale' | 'chartSettings' | 'indicatorSettings'
>;

export interface IPerpsChartWindowState {
  isOpen: boolean;
  /** The token the open window shows. */
  coin?: string;
}

export const PERPS_CHART_WINDOW_IPC = {
  // Main renderer → main: open the window on a token, or move an open one
  // to another token.
  OPEN: 'perpsChartWindow/open',
  // Main renderer → main: refresh what an open window follows of the app.
  SYNC: 'perpsChartWindow/sync',
  // Either renderer → main.
  CLOSE: 'perpsChartWindow/close',
  // Chart renderer → main: its listener is attached, safe to push UPDATE.
  READY: 'perpsChartWindow/ready',
  // Main → chart renderer.
  UPDATE: 'perpsChartWindow/update',
  // Main renderer → main, answered with the current state.
  GET_STATE: 'perpsChartWindow/getState',
  // Main → main renderer.
  STATE: 'perpsChartWindow/state',
} as const;

export function isPerpsChartWindowRenderer(): boolean {
  return (
    typeof globalThis.location !== 'undefined' &&
    new URLSearchParams(globalThis.location.search ?? '').get('render') ===
      PERPS_CHART_WINDOW_RENDER_MODE
  );
}
