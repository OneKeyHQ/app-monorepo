import platformEnv from '../src/platformEnv';

export const TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION = 7 as const;
export const TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION = 2 as const;
// Whether chart interactions vibrate when nothing is saved yet. Both chart
// settings factories read it, so the default changes in this one place.
export const TRADING_VIEW_NATIVE_CHART_VIBRATION_DEFAULT = false;

export const TRADING_VIEW_NATIVE_THEME_COLORS = {
  background: '$bgApp',
  backgroundSubdued: '$bgSubdued',
  band: '$neutral9',
  brand: '$brand9',
  crosshair: '$textSubdued',
  grid: '$borderSubdued',
  indicatorPrimary: '$blue9',
  indicatorPrimarySubdued: '$blue3',
  indicatorSecondary: '$orange9',
  indicatorTertiary: '$purple9',
  negative: '$red9',
  negativeSubdued: '$red6',
  positive: '$green9',
  positiveSubdued: '$green6',
  quaternary: '$pink9',
  quinary: '$cyan9',
  referenceLine: '$textDisabled',
  warning: '$amber9',
} as const;

export type ITradingViewNativeThemeColor =
  (typeof TRADING_VIEW_NATIVE_THEME_COLORS)[keyof typeof TRADING_VIEW_NATIVE_THEME_COLORS];

export type ITradingViewNativeChartLineStyle = 'solid' | 'dashed';
/**
 * How the chart describes the candle under its crosshair: in a floating
 * window in a top corner of the plot, in the legend rows at the top, or not
 * at all.
 */
export type ITradingViewNativeChartDataPanelStyle = 'window' | 'top' | 'none';

export type ITradingViewNativeChartBackgroundStyle = 'solid' | 'gradient';

export type ITradingViewNativeChartGridStyle =
  | 'both'
  | 'horizontal'
  | 'vertical'
  | 'none';

export type ITradingViewNativeChartColorMode = 'modern' | 'classic';

export type ITradingViewNativeChartPriceColorMode =
  | 'greenUpRedDown'
  | 'redUpGreenDown';

export type ITradingViewNativeChartType =
  | 'area'
  | 'bars'
  | 'candlestick'
  | 'heikinAshi'
  | 'line';

export type ITradingViewNativeChartTypePreference =
  | 'auto'
  | ITradingViewNativeChartType;

export type ITradingViewNativeMainIndicatorId =
  | 'MA'
  | 'EMA'
  | 'WMA'
  | 'VWMA'
  | 'BOLL'
  | 'SAR'
  | 'SUPERTREND'
  | 'ENV'
  | 'VWAP'
  | 'DC';

export type ITradingViewNativeSubIndicatorId =
  | 'VOL'
  | 'MACD'
  | 'KDJ'
  | 'SKDJ'
  | 'RSI'
  | 'StochRSI'
  | 'OBV'
  | 'MFI'
  | 'DMA'
  | 'TRIX'
  | 'VR'
  | 'BRAR'
  | 'EMV'
  | 'WR'
  | 'ROC'
  | 'MTM'
  | 'PSY'
  | 'DMI'
  | 'CCI'
  | 'PVT'
  | 'ATR'
  | 'SMI'
  | 'TSI'
  | 'RVI'
  | 'QQE'
  | 'MASS'
  | 'KST'
  | 'BBP'
  | 'NVI'
  | 'PMO'
  | 'RCI'
  | 'SLOPE';

export type ITradingViewNativeAnyIndicatorId =
  | ITradingViewNativeMainIndicatorId
  | ITradingViewNativeSubIndicatorId;

export type ITradingViewNativeIndicatorLineStyle =
  | 'solid'
  | 'medium'
  | 'bold'
  | 'extraBold'
  | 'dashed'
  | 'dotted';

export type ITradingViewNativeIndicatorLineSettings = {
  color: string;
  enabled: boolean;
  period: number;
  secondaryStyle?: ITradingViewNativeIndicatorLineStyle;
  style: ITradingViewNativeIndicatorLineStyle;
};

export type ITradingViewNativeIndicatorSettingsItem = {
  active: boolean;
  id: ITradingViewNativeAnyIndicatorId;
  /**
   * Set on every instance of a sub-indicator after its first, e.g. a second
   * pane of one oscillator with its own periods, and unique among the
   * sub-indicators. The first instance has none, so it is the one a build
   * without instances reads.
   */
  instanceId?: string;
  lines: Record<string, ITradingViewNativeIndicatorLineSettings>;
  opacityColors?: {
    downColor: string;
    upColor: string;
  };
  parameters: Record<string, number>;
  transparency: number;
};

export type ITradingViewNativeIndicatorSettings = {
  schemaVersion: typeof TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION;
  mainIndicators: ITradingViewNativeIndicatorSettingsItem[];
  subIndicators: ITradingViewNativeIndicatorSettingsItem[];
};

export type ITradingViewNativeChartCandlePartSettings = {
  enabled: boolean;
  upColor: string;
  downColor: string;
};

export type ITradingViewNativeChartSettingsOptions = {
  yAxis: boolean;
  depth: boolean;
  priceChange: boolean;
  latestPrice: boolean;
  previousClose: boolean;
  futureEvents: boolean;
  pastEvents: boolean;
  clickInteraction: boolean;
  crossLine: boolean;
  navigationButtons: boolean;
  vibration: boolean;
};

export type ITradingViewNativeChartSettings = {
  schemaVersion: typeof TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION;
  chartType: ITradingViewNativeChartTypePreference;
  candles: {
    body: ITradingViewNativeChartCandlePartSettings;
    border: ITradingViewNativeChartCandlePartSettings;
    wick: ITradingViewNativeChartCandlePartSettings;
  };
  options: ITradingViewNativeChartSettingsOptions;
  latestPriceLine: {
    upColor: string;
    downColor: string;
    style: ITradingViewNativeChartLineStyle;
  };
  background: {
    style: ITradingViewNativeChartBackgroundStyle;
    colors: [string, string];
  };
  grid: {
    style: ITradingViewNativeChartGridStyle;
    horizontalColor: string;
    verticalColor: string;
  };
  crossLine: {
    color: string;
    style: ITradingViewNativeChartLineStyle;
  };
  dataPanel: ITradingViewNativeChartDataPanelStyle;
  colorMode: ITradingViewNativeChartColorMode;
  priceColorMode: ITradingViewNativeChartPriceColorMode;
};

export function createTradingViewNativeChartSettings(): ITradingViewNativeChartSettings {
  const colors = TRADING_VIEW_NATIVE_THEME_COLORS;
  return {
    schemaVersion: TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
    chartType: 'auto',
    candles: {
      body: {
        enabled: true,
        upColor: colors.positive,
        downColor: colors.negative,
      },
      border: {
        enabled: true,
        upColor: colors.positive,
        downColor: colors.negative,
      },
      wick: {
        enabled: true,
        upColor: colors.positive,
        downColor: colors.negative,
      },
    },
    options: {
      yAxis: true,
      depth: true,
      priceChange: true,
      latestPrice: true,
      previousClose: false,
      futureEvents: true,
      pastEvents: false,
      // A tap shows the crosshair in the iOS and Android apps, the only charts
      // that read this; browser charts follow the pointer.
      clickInteraction: Boolean(platformEnv.isNative),
      crossLine: true,
      navigationButtons: false,
      vibration: TRADING_VIEW_NATIVE_CHART_VIBRATION_DEFAULT,
    },
    latestPriceLine: {
      upColor: colors.positive,
      downColor: colors.negative,
      style: 'dashed',
    },
    background: {
      style: 'solid',
      colors: [colors.background, colors.backgroundSubdued],
    },
    grid: {
      style: 'both',
      horizontalColor: colors.grid,
      verticalColor: colors.grid,
    },
    crossLine: {
      color: colors.crosshair,
      style: 'dashed',
    },
    dataPanel: 'window',
    colorMode: 'classic',
    priceColorMode: 'greenUpRedDown',
  };
}

export function createTradingViewNativeIndicatorSettings(): ITradingViewNativeIndicatorSettings {
  return {
    schemaVersion: TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
    mainIndicators: [],
    subIndicators: [],
  };
}

/** The indicators a fresh Perps chart starts with: volume only. */
export function createPerpsTradingViewNativeIndicatorSettings(): ITradingViewNativeIndicatorSettings {
  return {
    ...createTradingViewNativeIndicatorSettings(),
    subIndicators: [
      {
        active: true,
        id: 'VOL',
        lines: {},
        parameters: {},
        transparency: 50,
      },
    ],
  };
}

export type ITradingViewNativeHyperliquidEnvironment = 'mainnet' | 'testnet';

export type ITradingViewNativeSource =
  | {
      kind: 'asset';
      assetId: string;
    }
  | {
      kind: 'hyperliquid';
      coin: string;
      environment: ITradingViewNativeHyperliquidEnvironment;
    }
  | {
      kind: 'market';
      fallbackCoinGeckoId?: string;
      isNative?: boolean;
      networkId: string;
      tokenAddress: string;
      symbol: string;
      realtime: 'disabled' | 'websocket';
    }
  | {
      kind: 'stock';
      stockId: string;
    };

export const TRADING_VIEW_NATIVE_MULTI_CHART_PRESETS = [
  '1',
  '2h',
  '2v',
  '3',
  '4',
] as const;

export type ITradingViewNativeMultiChartPreset =
  (typeof TRADING_VIEW_NATIVE_MULTI_CHART_PRESETS)[number];

/** Track fractions of one preset's grid; each axis sums to 1. */
export type ITradingViewNativeMultiChartSizes = {
  columns: number[];
  rows: number[];
};

export type ITradingViewNativeMultiChartPanelState = {
  /** What the panel shows while it is not the selected one. */
  source?: ITradingViewNativeSource;
  indicatorSettings?: ITradingViewNativeIndicatorSettings;
};

export const TRADING_VIEW_NATIVE_MULTI_CHART_SYNC_OPTIONS = [
  // Every panel shows the selected panel's token.
  'symbol',
  // Every panel uses the same interval.
  'interval',
  // Hovering one chart shows its crosshair at the same time in the others.
  'crosshair',
  // Moving one chart scrolls the others to the same time.
  'time',
  // Moving one chart makes the others show the same span of time.
  'dateRange',
] as const;

export type ITradingViewNativeMultiChartSyncOption =
  (typeof TRADING_VIEW_NATIVE_MULTI_CHART_SYNC_OPTIONS)[number];

/** What the charts of a split view share. A missing option is off. */
export type ITradingViewNativeMultiChartSync = Partial<
  Record<ITradingViewNativeMultiChartSyncOption, boolean>
>;

export type ITradingViewNativeMultiChartLayout = {
  preset: ITradingViewNativeMultiChartPreset;
  sync?: ITradingViewNativeMultiChartSync;
  /**
   * The interval of the chart that interval syncing was turned on in. Saved
   * with the option, so every page that shows the layout takes it as the
   * option arrives and they all end up on the same interval, whichever panel
   * each has selected by then. Gone once the option is off.
   */
  intervalSyncStart?: string;
  /**
   * The selected panel, which shows the host's own source. The first panel
   * when absent or not shown by the preset.
   */
  activePanelId?: string;
  /**
   * State of each panel by panel ID. The first panel stores only its source:
   * it always keeps the host's own preferences.
   */
  panels: Partial<Record<string, ITradingViewNativeMultiChartPanelState>>;
  sizes?: Partial<
    Record<
      ITradingViewNativeMultiChartPreset,
      ITradingViewNativeMultiChartSizes
    >
  >;
  /**
   * Counts the split view's writes: each one carries the revision of the
   * layout it was worked out from, plus one. A write is no longer on its way
   * once the saved layout is that write, or has a newer revision, e.g. one
   * another window saved over it meanwhile.
   */
  revision?: number;
  /**
   * Tells a write from another one of the same revision, e.g. made in another
   * window over the same layout.
   */
  writeId?: string;
};

export function createTradingViewNativeMultiChartLayout(): ITradingViewNativeMultiChartLayout {
  return { preset: '1', panels: {} };
}

/**
 * The layout the chart state saved before layouts existed became. Its drawings
 * keep the storage keys they had then.
 */
export const TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID = 'default';

/** Chart namespaces that keep saved layouts. */
export type ITradingViewNativeLayoutNamespace = 'market' | 'perps';

/** What the layout list shows of a layout without loading its state. */
export type ITradingViewNativeLayoutSummary = {
  id: string;
  /**
   * Unset for the default layout, which the list names in the app language;
   * `{default} (n)` for a layout named after it with a copy number.
   */
  name?: string;
  createdAt: number;
  /** When the layout was last saved. */
  updatedAt: number;
  /** When the layout was last opened, for the recently used list. */
  openedAt?: number;
  /** Symbols of its charts, as the list describes the layout. */
  symbols?: string[];
  /** Interval of its first chart. */
  interval?: string;
};

export type ITradingViewNativeLayouts = {
  activeLayoutId: string;
  /** Saves the open layout as it changes; off, only a save does. */
  autoSave: boolean;
  /** The default layout is listed once it has a summary of its own. */
  layouts: ITradingViewNativeLayoutSummary[];
  /**
   * Counts the layouts opened since the list was read; it is not stored.
   * Charts of the namespace remount when it changes, so every page picks up
   * the state an opened layout brought.
   */
  revision: number;
};

/** What a namespace stores beside its layouts. */
export type ITradingViewNativeLayoutsSettings = Pick<
  ITradingViewNativeLayouts,
  'activeLayoutId' | 'autoSave'
>;

export type ITradingViewNativeLayoutSummaryField = Exclude<
  keyof ITradingViewNativeLayoutSummary,
  'id'
>;

/**
 * Edits of a namespace's layouts to store. A changed layout names the fields
 * it changed, and only those are stored: a page with an older list, e.g.
 * another web tab, keeps what other pages saved since.
 */
export type ITradingViewNativeLayoutsChanges = {
  settings?: Partial<ITradingViewNativeLayoutsSettings>;
  /** A new layout comes without `fields` and is stored whole. */
  layouts?: Array<{
    layout: ITradingViewNativeLayoutSummary;
    fields?: ITradingViewNativeLayoutSummaryField[];
  }>;
  deletedLayoutIds?: string[];
};

export function createTradingViewNativeLayouts(): ITradingViewNativeLayouts {
  return {
    activeLayoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    autoSave: true,
    layouts: [],
    revision: 0,
  };
}

/** The revision of a layouts value that has not been checked yet. */
export function getTradingViewNativeLayoutsRevision(layouts: unknown): number {
  const revision =
    layouts && typeof layouts === 'object'
      ? (layouts as { revision?: unknown }).revision
      : undefined;
  return typeof revision === 'number' &&
    Number.isSafeInteger(revision) &&
    revision > 0
    ? revision
    : 0;
}
