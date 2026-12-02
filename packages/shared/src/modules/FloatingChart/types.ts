export interface IFloatingChartInterval {
  /** As the chart's interval row names it, e.g. `1H`. */
  label: string;
  /** The exchange interval to request, e.g. `1h`. */
  source: string;
  sourceSeconds: number;
  /** Builds weekly or monthly candles from the requested daily ones. */
  calendar?: 'week' | 'month';
}

/**
 * Where the exchange's own chart starts an instrument whose earlier data it
 * does not show. The app's chart follows the same rule.
 */
export interface IFloatingChartHistoryBoundary {
  /** Candles that closed before this time, in milliseconds, are left out. */
  startTime: number;
  /** Caps the prices of the candle open at `startTime`. */
  openingPriceCap: number;
}

/** What the floating chart shows. */
export interface IFloatingChartInstrument {
  /** Hyperliquid coin id, e.g. `BTC`, `xyz:NVDA` or `@107`. */
  coin: string;
  title: string;
  badge: string;
  interval: IFloatingChartInterval;
  historyBoundary?: IFloatingChartHistoryBoundary;
}

/** How the floating chart looks. Colors are hex, e.g. `#1b1b1b` or `#1b1b1bcc`. */
export interface IFloatingChartAppearance {
  colors: {
    background: string;
    text: string;
    textSubdued: string;
    badgeBackground: string;
    border: string;
    positive: string;
    negative: string;
    candleUp: string;
    candleDown: string;
    wickUp: string;
    wickDown: string;
    priceLineUp: string;
    priceLineDown: string;
  };
  /**
   * Font families by role. On iOS and Android each name is a weight of its
   * own; on the web each role draws its family at 400, 500 or 600.
   */
  fonts: {
    regular: string;
    medium: string;
    semibold: string;
  };
  labels: {
    price: string;
    close: string;
    open: string;
  };
  locale: string;
}

export interface IFloatingChartState {
  isOpen: boolean;
  /** The coin the open window shows. */
  coin?: string;
}

/**
 * A live chart in a system window above the app's own pages and other apps: a
 * picture in picture on iOS, a system overlay on Android, a Document
 * Picture-in-Picture window on the web and a window kept on top on desktop.
 * The window draws itself and gets its candles from the exchange, as the app's
 * JavaScript stops or slows its timers in the background.
 */
export interface IFloatingChartModule {
  isSupported: () => boolean;
  /** Whether the user allowed windows above other apps. */
  hasPermission: () => Promise<boolean>;
  /** Opens the system page for it, and answers once the user is back. */
  requestPermission: () => Promise<boolean>;
  /** Opens the window, or moves the open one to another instrument. */
  open: (
    instrument: IFloatingChartInstrument,
    appearance: IFloatingChartAppearance,
  ) => Promise<void>;
  /** Restyles the open window. */
  update: (appearance: IFloatingChartAppearance) => Promise<void>;
  close: () => Promise<void>;
  getState: () => IFloatingChartState;
  subscribe: (listener: () => void) => () => void;
  /** Calls back with the coin when the user returns to the app from the window. */
  onRestore: (listener: (coin: string) => void) => () => void;
}
