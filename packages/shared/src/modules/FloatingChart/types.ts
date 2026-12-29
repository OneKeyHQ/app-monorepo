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

/**
 * The open window where the app renders the chart itself: the web's and the
 * desktop app's. iOS and Android draw their windows natively.
 */
export interface IFloatingChartHost {
  /** An empty window of the app's own page. */
  window: Window;
  /**
   * The instrument's name, which is also the window's page title until the
   * chart there shows another token.
   */
  title: string;
  /**
   * Whether the window's own title bar shows `title`, as the desktop app's
   * does. A browser's shows the site's address instead, which a page cannot
   * change.
   */
  titleBarShowsTitle: boolean;
}

export interface IFloatingChartSize {
  width: number;
  height: number;
}

export interface IFloatingChartOpenOptions {
  /**
   * The size of the chart on the page, controls included. The web's and the
   * desktop app's window first opens at it, so the chart comes out of the page
   * as it is.
   */
  chartSize?: IFloatingChartSize;
}

export interface IFloatingChartState {
  isOpen: boolean;
  /** The coin the open window shows. */
  coin?: string;
  /**
   * The interval of a window the platform draws, which has no control to
   * change it: the window stays on it when it moves to another instrument.
   * The app's own chart in a window keeps its interval itself.
   */
  interval?: IFloatingChartInterval;
  host?: IFloatingChartHost;
}

/**
 * A live chart in a system window above the app's own pages and other apps: a
 * picture in picture on iOS, a system overlay on Android, a Document
 * Picture-in-Picture window on the web and a window kept on top on desktop.
 * The iOS and Android windows draw themselves and get their candles from the
 * exchange, as the app's JavaScript stops in the background. The web's and the
 * desktop app's are empty windows of the app's own page, which the app renders
 * its chart into (see `IFloatingChartHost`).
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
    options?: IFloatingChartOpenOptions,
  ) => Promise<void>;
  /** Restyles the window a platform draws itself. */
  update: (appearance: IFloatingChartAppearance) => Promise<void>;
  close: () => Promise<void>;
  getState: () => IFloatingChartState;
  subscribe: (listener: () => void) => () => void;
  /** Calls back with the coin when the user returns to the app from the window. */
  onRestore: (listener: (coin: string) => void) => () => void;
}
