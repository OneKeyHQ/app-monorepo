export type IMarketWidgetAsset =
  | {
      kind: 'stock';
      stockId: string;
      symbol: string;
      name: string;
      logoURL?: string;
    }
  | {
      kind: 'asset';
      assetId: string;
      symbol: string;
      name: string;
      logoURL?: string;
    }
  | {
      kind: 'token';
      chainId: string;
      contractAddress: string;
      requestTokenAddress: string;
      isNative: boolean;
      symbol: string;
      name: string;
      logoURL?: string;
    };

export type IMarketWidgetConfiguration = {
  schemaVersion: 1;
  assets: IMarketWidgetAsset[];
  greenUp: boolean;
  locale: string;
  privacyMasked?: boolean;
};

export type IMarketWidgetChartMode = 'simple' | 'pro';

export type IMarketWidgetQuoteUpdate = {
  currency: 'usd';
  quote: {
    asset: IMarketWidgetAsset;
    price: string;
    change24h?: string;
    isDetailQuote?: true;
    chartMode?: IMarketWidgetChartMode;
    detailFetchedAt?: number;
    proFallbackAt?: number;
    // Source observation time, never the time a cached value is read.
    fetchedAt: number;
    stockSparkline?: number[];
    priceUpdatedAt?: number;
    marketClosed?: boolean;
  };
};

export type IMarketWidgetKind = 'single' | 'list';
export type IMarketWidgetSource = 'watchlist' | 'hot';

export type IMarketWidgetProfile = {
  id: string;
  kind: IMarketWidgetKind;
  name: string;
  source: IMarketWidgetSource;
  asset?: IMarketWidgetAsset;
  assets?: IMarketWidgetAsset[];
  instanceNumber?: number;
};

export type IMarketWidgetProfileInput = Omit<
  IMarketWidgetProfile,
  'id' | 'instanceNumber'
> & {
  id?: string;
};

export type IMarketWidgetEditorState = {
  profiles: IMarketWidgetProfile[];
  settings?: IMarketWidgetProfile[];
  watchlist: IMarketWidgetAsset[];
  hot: IMarketWidgetAsset[];
  searchAssets?: IMarketWidgetAsset[];
  searchResults?: IMarketWidgetAsset[];
  searchIncomplete?: boolean;
  unboundCounts?: Partial<Record<IMarketWidgetKind, number>>;
  privacyMasked: boolean;
};

export type IMarketWidgetInstalledInstance = {
  id: string;
  kind: IMarketWidgetKind;
  instanceNumber: number;
  symbols: string[];
};

export type IMarketWidgetModule = {
  isSupported: () => boolean;
  supportsStockAssets: () => boolean;
  supportsProfileEditing: () => boolean;
  supportsSettingsEditing: () => boolean;
  supportsQuoteSync: () => boolean;
  supportsChartModeQuotes?: () => boolean;
  supportsAssetSearch?: () => boolean;
  syncQuote: (update: IMarketWidgetQuoteUpdate) => Promise<boolean>;
  setChartMode?: (mode: IMarketWidgetChartMode) => Promise<void>;
  setConfiguration: (
    configuration: IMarketWidgetConfiguration,
  ) => Promise<void>;
  maskForTravelMode: () => Promise<void>;
  getInstalledInstances?: () => Promise<IMarketWidgetInstalledInstance[]>;
  beginEditing?: (instance?: {
    id: string;
    kind: IMarketWidgetKind;
  }) => Promise<string | undefined>;
  setEditorDraft?: (
    assets: IMarketWidgetAsset[],
    editorSession: string,
    visibleAssets?: IMarketWidgetAsset[],
  ) => Promise<IMarketWidgetEditorState>;
  getEditorState: (editorSession?: string) => Promise<IMarketWidgetEditorState>;
  refreshEditorState?: (
    editorSession?: string,
  ) => Promise<IMarketWidgetEditorState>;
  searchAssets?: (
    query: string,
    editorSession?: string,
  ) => Promise<IMarketWidgetEditorState>;
  finishEditing?: (editorSession: string, saved: boolean) => Promise<void>;
  saveProfile: (
    profile: IMarketWidgetProfileInput,
  ) => Promise<IMarketWidgetProfile>;
  saveSettings: (
    settings: Omit<IMarketWidgetProfile, 'id'>,
    editorSession?: string,
  ) => Promise<IMarketWidgetProfile>;
};
