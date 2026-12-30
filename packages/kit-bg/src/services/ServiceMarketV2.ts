// cspell:ignore financials
import { Semaphore } from 'async-mutex';
import { isAxiosError } from 'axios';
import { chunk, isNil } from 'lodash';
import pLimit from 'p-limit';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  DEFAULT_MARKET_STOCK_SORT_BY,
  DEFAULT_MARKET_STOCK_SORT_TYPE,
  MARKET_STOCK_BATCH_MAX_IDS,
} from '@onekeyhq/shared/src/consts/marketConsts';
import { IMPL_XMR } from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyError, OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { getDefaultLocale } from '@onekeyhq/shared/src/locale/getDefaultLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import marketWidget from '@onekeyhq/shared/src/modules/MarketWidget';
import type { IMarketWidgetConfiguration } from '@onekeyhq/shared/src/modules/MarketWidget/types';
import {
  getMarketBasicConfigValidUntil,
  requestMarketBasicConfig,
} from '@onekeyhq/shared/src/request/marketBasicConfigApi';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import { normalizeMarketApiKLineInterval } from '@onekeyhq/shared/src/utils/marketKLineUtils';
import { toMarketTokenBatchRequestItems } from '@onekeyhq/shared/src/utils/marketTokenBatchUtils';
import {
  getLegacyNativeAliasAddresses,
  getMarketWatchlistKey,
  isLegacyNativeFavorite,
} from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { dedupeTokenSelectorFavoriteCoins } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import sortUtils from '@onekeyhq/shared/src/utils/sortUtils';
import { getDefaultStockTokenVariant } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { getDeviceTimeZone } from '@onekeyhq/shared/src/utils/timeZoneUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { PERPS_ASSET_TYPE_VERSION } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IMarketListingWatchlistQuote,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type {
  IStockFinancialPeriod,
  IStockFinancials,
} from '@onekeyhq/shared/types/marketStockFinancials';
import type {
  IMarketAccountPortfolioResponse,
  IMarketAccountTokenTransactionsResponse,
  IMarketBannerItem,
  IMarketBannerListResponse,
  IMarketBannerTokenListResponse,
  IMarketBasicConfigResponse,
  IMarketChainsResponse,
  IMarketHighlight,
  IMarketPerpsTokenListData,
  IMarketPerpsTokenListResponse,
  IMarketStockDetail,
  IMarketStockEventsResponse,
  IMarketStockNewsResponse,
  IMarketStockPublicChartRequest,
  IMarketStockPublicChartResponse,
  IMarketStockPublicDetail,
  IMarketStockPublicItem,
  IMarketStockPublicListRequest,
  IMarketStockPublicListResponse,
  IMarketStockPublicSearchRequest,
  IMarketStockTokenVariantsResponse,
  IMarketTokenBatchListResponse,
  IMarketTokenBatchRequestParams,
  IMarketTokenDetailResponse,
  IMarketTokenHoldersResponse,
  IMarketTokenKLineResponse,
  IMarketTokenListItem,
  IMarketTokenListResponse,
  IMarketTokenSecurityBatchResponse,
  IMarketTokenTopLiquidityItem,
  IMarketTokenTopLiquidityResponse,
  IMarketTokenTransactionsResponse,
} from '@onekeyhq/shared/types/marketV2';
import type { INotificationWatchlistToken } from '@onekeyhq/shared/types/notification';

import { type IDBCloudSyncItem } from '../dbs/local/types';
import {
  type IMarketHomePreferences,
  devSettingsPersistAtom,
  marketHomePreferencesAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { perpTokenFavoritesPersistAtom } from '../states/jotai/atoms/perps';
import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';
import { isAddressWithheldFromBackend } from '../vaults/localWallet/isLocalWalletNetwork';

import ServiceBase from './ServiceBase';
import { MOCK_MARKET_BANNER_LIST } from './ServiceMarketV2.const';
import {
  type IMarketStockAssetApiData,
  buildMarketStockDetail,
} from './utils/marketStockUtils';
import { resolveMarketTokenDetailRequestTokenAddress } from './utils/marketTokenDetailUtils';

type IMarketTokenListRequestParams = {
  networkId: string;
  sortBy?: string;
  sortType?: 'asc' | 'desc';
  page?: number;
  limit?: number;
  minLiquidity?: number;
  maxLiquidity?: number;
  type?: string;
  category?: string;
  timeFrame?: string;
};

type INormalizedMarketTokenListRequestParams = IMarketTokenListRequestParams & {
  page: number;
  limit: number;
};

type IFetchMarketTokenListOptions = {
  forceRemote?: boolean;
};

function isLegacyNativeSpotWatchlistItem(item: IMarketWatchListItemV2) {
  return (
    !item.assetId &&
    !item.stockId &&
    !item.perpsCoin &&
    Boolean(item.chainId) &&
    isLegacyNativeFavorite(item)
  );
}

@backgroundClass()
class ServiceMarketV2 extends ServiceBase {
  @backgroundMethod()
  async setMarketWidgetConfiguration(
    configuration: IMarketWidgetConfiguration,
  ) {
    await marketWidget.setConfiguration(configuration);
  }

  @backgroundMethod()
  async updateMarketHomePreferences(preferences: IMarketHomePreferences) {
    await marketHomePreferencesAtom.set((prev) => ({
      ...prev,
      ...preferences,
      revision: (prev.revision ?? 0) + 1,
    }));
    return (await marketHomePreferencesAtom.get()).revision ?? 0;
  }

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
    // Drop the in-memory market data cache + memoized batch fetchers on
    // critical memory pressure. These are the largest known per-route
    // cache footprints (token logos + pricing for 218 batch fetches in
    // 27 min in observed sessions).
    //
    // Intentionally NOT clearing memoizedFetchMarketChains /
    // memoizedFetchMarketBasicConfig: both are KB-sized constant configs
    // with a 1 h TTL. Previously these were dropped here too, which made
    // every critical-memory event force a network refetch of small
    // constants — observed as 16+ basicConfig RPCs per 4 min window in
    // iPad logs (cleared 3× by 3 critical warnings, then immediately
    // re-fetched by 5 active components).
    appEventBus.on(EAppEventBusNames.MemoryPressureWarning, (event) => {
      if (event.level !== 'critical') return;
      this._marketTokenBatchCache.clear();
      void this.memoizedFetchMarketTokenList.clear();
      void this.memoizedFetchMarketStockByTicker.clear();
      void this.memoizedFetchMarketListingAssetQuote.clear();
    });
  }

  // Cache for batch token list items with auto-expiration
  // Key: chainId:contractAddress, Value: { data, timestamp }
  private _legacyWatchlistMigrationMutex = new Semaphore(1);

  private _watchlistWriteMutex = new Semaphore(1);

  private _marketTokenBatchCache = new Map<
    string,
    { data: IMarketTokenListItem; timestamp: number }
  >();

  private _marketTokenBatchCacheTTL = timerUtils.getTimeDurationMs({
    seconds: 30,
  });

  private _marketTokenListCacheTTL = timerUtils.getTimeDurationMs({
    seconds: 20,
  });

  private memoizedFetchMarketStockByTicker = memoizee(
    async (ticker: string, locale: string) => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        code: number;
        message: string;
        data?: IMarketStockAssetApiData | null;
      }>('/utility/v1/market/stock', {
        params: {
          ticker,
        },
        headers: {
          'x-onekey-request-currency': 'usd',
          'x-onekey-request-locale': locale,
        },
      });
      const data = response.data?.data;
      return data ? buildMarketStockDetail(data) : undefined;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ hour: 1 }),
      promise: true,
    },
  );

  private memoizedFetchMarketListingAssetQuote = memoizee(
    async (
      assetId: string,
    ): Promise<IMarketListingWatchlistQuote | undefined> => {
      const { asset, market } =
        await this.backgroundApi.serviceMarket.fetchMarketAssetDetailForWatchlistQuote(
          assetId,
        );
      return {
        ...market,
        symbol: asset.symbol,
        name: asset.name,
        logoUrl: asset.logoUrl,
      };
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ seconds: 15 }),
      promise: true,
      max: 200,
    },
  );

  private _cleanExpiredMarketTokenBatchCache() {
    const now = Date.now();
    for (const [key, value] of this._marketTokenBatchCache) {
      if (now - value.timestamp > this._marketTokenBatchCacheTTL) {
        this._marketTokenBatchCache.delete(key);
      }
    }
  }

  private async _getMarketTokenBatchCacheLocale(requestLocale?: string) {
    let locale = requestLocale?.trim();
    if (!locale) {
      const settings = await settingsPersistAtom.get();
      locale = settings.locale;
    }

    return (locale === 'system' ? getDefaultLocale() : locale).toLowerCase();
  }

  private _normalizeMarketTokenListParams({
    page = 1,
    limit = 20,
    ...rest
  }: IMarketTokenListRequestParams): INormalizedMarketTokenListRequestParams {
    return {
      ...rest,
      page,
      limit,
    };
  }

  private async _fetchMarketTokenListFromApi({
    networkId,
    sortBy,
    sortType,
    page,
    limit,
    minLiquidity,
    maxLiquidity,
    type,
    category,
    timeFrame,
  }: INormalizedMarketTokenListRequestParams) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketTokenListResponse;
    }>('/utility/v2/market/token/list', {
      params: {
        networkId,
        sortBy,
        sortType,
        page,
        limit,
        minLiquidity,
        maxLiquidity,
        type,
        category,
        timeFrame,
        currency: 'usd',
      },
    });
    const { data } = response.data;
    return data;
  }

  private memoizedFetchMarketTokenList = memoizee(
    async (params: INormalizedMarketTokenListRequestParams) =>
      this._fetchMarketTokenListFromApi(params),
    {
      maxAge: this._marketTokenListCacheTTL,
      promise: true,
    },
  );

  @backgroundMethod()
  async fetchMarketTokenDetailByTokenAddress(
    tokenAddress: string,
    networkId: string,
    options?: {
      autoHandleError?: boolean;
      skipConvertCurrency?: boolean;
    },
  ) {
    const selectedCurrencyId = options?.skipConvertCurrency
      ? 'usd'
      : ((await settingsPersistAtom.get()).currencyInfo?.id ?? 'usd');
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestTokenAddress =
      await resolveMarketTokenDetailRequestTokenAddress({
        tokenAddress,
        networkId,
        getNativeTokenAddress: (params) =>
          this.backgroundApi.serviceToken.getNativeTokenAddress(params),
      });
    const params: Record<string, string> = {
      tokenAddress: requestTokenAddress,
      networkId,
      currency: 'usd',
    };
    // When the user has selected a non-USD currency, request a converted price
    if (!options?.skipConvertCurrency && selectedCurrencyId !== 'usd') {
      params.convertCurrency = selectedCurrencyId;
    }
    const response = await client.get<IMarketTokenDetailResponse>(
      '/utility/v2/market/token/detail',
      {
        params,
        ...(options?.skipConvertCurrency
          ? { headers: { 'x-onekey-request-currency': 'usd' } }
          : {}),
        ...(options?.autoHandleError === false
          ? { autoHandleError: false }
          : {}),
      },
    );
    return response.data;
  }

  @backgroundMethod()
  async fetchMarketStockByTicker(
    ticker: string,
  ): Promise<IMarketStockDetail | undefined> {
    const normalizedTicker = ticker.trim().toUpperCase();
    if (!normalizedTicker) {
      return undefined;
    }
    const locale = await this._getMarketTokenBatchCacheLocale();
    const detail = await this.memoizedFetchMarketStockByTicker(
      normalizedTicker,
      locale,
    );
    if (!detail) {
      await this.memoizedFetchMarketStockByTicker.delete(
        normalizedTicker,
        locale,
      );
    }
    return detail;
  }

  private memoizedFetchMarketChains = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data: IMarketChainsResponse;
      }>('/utility/v2/market/chains');
      const { data } = response.data;
      return data;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ hour: 1 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async fetchMarketChains() {
    return this.memoizedFetchMarketChains();
  }

  private invalidatedMarketBasicConfigs =
    new WeakSet<IMarketBasicConfigResponse>();

  // Category names in the config are localized by the server. Some language
  // pickers (e.g. onboarding) switch locale without restarting the app, so the
  // locale must be part of the cache key.
  private memoizedFetchMarketBasicConfig = memoizee(
    async (locale: string, timeZone: string, autoHandleError?: boolean) => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      return requestMarketBasicConfig({
        client,
        locale,
        timeZone,
        autoHandleError,
      });
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ hour: 1 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async fetchMarketBasicConfig(options?: { autoHandleError?: boolean }) {
    const locale = await this._getMarketTokenBatchCacheLocale();
    const timeZone = getDeviceTimeZone();
    try {
      const response = await this.memoizedFetchMarketBasicConfig(
        locale,
        timeZone,
        options?.autoHandleError,
      );
      const validUntil = getMarketBasicConfigValidUntil(response);
      if (validUntil === undefined || validUntil * 1000 <= Date.now()) {
        // Concurrent consumers must invalidate the same stale response only once.
        if (!this.invalidatedMarketBasicConfigs.has(response)) {
          this.invalidatedMarketBasicConfigs.add(response);
          void this.memoizedFetchMarketBasicConfig.delete(
            locale,
            timeZone,
            options?.autoHandleError,
          );
        }
        if (validUntil !== undefined) {
          return await this.memoizedFetchMarketBasicConfig(
            locale,
            timeZone,
            options?.autoHandleError,
          );
        }
      }
      return response;
    } catch (error) {
      // memoizee({ promise: true }) retains rejected promises. Drop the
      // failure so reconnect / retry can reach the network again.
      void this.memoizedFetchMarketBasicConfig.delete(
        locale,
        timeZone,
        options?.autoHandleError,
      );
      if (options?.autoHandleError === false)
        errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async fetchMarketTokenList(
    {
      networkId,
      sortBy,
      sortType,
      page = 1,
      limit = 20,
      minLiquidity,
      maxLiquidity,
      type,
      category,
      timeFrame,
    }: IMarketTokenListRequestParams,
    options?: IFetchMarketTokenListOptions,
  ) {
    const normalizedParams = this._normalizeMarketTokenListParams({
      networkId,
      sortBy,
      sortType,
      page,
      limit,
      minLiquidity,
      maxLiquidity,
      type,
      category,
      timeFrame,
    });
    if (options?.forceRemote) {
      // memoizee({ promise: true }) retains rejected promises across recovery.
      // Invalidate this query so later polling cannot reuse that failure.
      void this.memoizedFetchMarketTokenList.delete(normalizedParams);
      return this._fetchMarketTokenListFromApi(normalizedParams);
    }
    return this.memoizedFetchMarketTokenList(normalizedParams);
  }

  @backgroundMethod()
  async fetchMarketTokenKline({
    tokenAddress,
    networkId,
    interval,
    timeFrom,
    timeTo,
    autoHandleError,
    autoToast,
  }: {
    tokenAddress: string;
    networkId: string;
    interval?: string;
    timeFrom?: number;
    timeTo?: number;
    autoHandleError?: boolean;
    autoToast?: boolean;
  }) {
    const innerInterval = normalizeMarketApiKLineInterval(interval);

    const requestConfig = {
      params: {
        tokenAddress,
        networkId,
        interval: innerInterval,
        timeFrom,
        timeTo,
        currency: 'usd',
      },
      ...(autoHandleError === false ? { autoHandleError: false } : {}),
    };

    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        code: number;
        message: string;
        data: IMarketTokenKLineResponse;
      }>('/utility/v2/market/token/kline', requestConfig);
      const { data } = response.data;
      return data;
    } catch (error) {
      // An HTTP 403 raises a toast even when autoHandleError is off.
      if (autoToast === false) errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async fetchMarketTokenTransactions({
    tokenAddress,
    networkId,
    cursor,
    limit,
  }: {
    tokenAddress: string;
    networkId: string;
    cursor?: string;
    limit?: number;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketTokenTransactionsResponse;
    }>('/utility/v3/market/token/transactions', {
      params: {
        tokenAddress,
        networkId,
        currency: 'usd',
        ...(cursor !== undefined && { cursor }),
        ...(limit !== undefined && { limit }),
      },
    });
    const { data } = response.data;
    return data;
  }

  @backgroundMethod()
  async fetchMarketAccountTokenTransactions({
    accountAddress,
    tokenAddress,
    networkId,
    cursor,
    timeFrom,
    timeTo,
  }: {
    accountAddress: string;
    tokenAddress: string;
    networkId: string;
    cursor?: string;
    timeFrom?: number;
    timeTo?: number;
  }): Promise<IMarketAccountTokenTransactionsResponse> {
    // Keep XMR private even if the vault settings fail to load.
    if (
      networkUtils.getNetworkImpl({ networkId }) === IMPL_XMR ||
      (await isAddressWithheldFromBackend({ networkId }))
    ) {
      return { list: [] };
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketAccountTokenTransactionsResponse;
    }>('/utility/v2/market/account/token/transactions', {
      params: {
        accountAddress,
        tokenAddress,
        networkId,
        currency: 'usd',
        ...(cursor !== undefined && { cursor }),
        ...(timeFrom !== undefined && { timeFrom }),
        ...(timeTo !== undefined && { timeTo }),
      },
    });
    // Let chart callers distinguish a failed refresh from a successful empty list.
    const { data } = response.data;
    return data;
  }

  @backgroundMethod()
  async fetchMarketTokenHolders({
    tokenAddress,
    networkId,
  }: {
    tokenAddress: string;
    networkId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketTokenHoldersResponse;
    }>('/utility/v2/market/token/top-holders', {
      params: {
        tokenAddress,
        networkId,
        currency: 'usd',
      },
    });
    const { data } = response.data;
    return data;
  }

  @backgroundMethod()
  async fetchMarketTokenTopLiquidity({
    tokenAddress,
    networkId,
  }: {
    tokenAddress: string;
    networkId: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketTokenTopLiquidityResponse | IMarketTokenTopLiquidityItem[];
    }>('/utility/v1/market/token/top-liquidity', {
      params: {
        tokenAddress,
        networkId,
      },
    });
    const { data } = response.data;
    if (Array.isArray(data)) {
      return { list: data };
    }
    return data ?? { list: [] };
  }

  @backgroundMethod()
  async fetchMarketTokenListBatch({
    tokenAddressList,
    requestLocale,
    skipCache = false,
  }: IMarketTokenBatchRequestParams) {
    // Clean expired cache entries periodically
    this._cleanExpiredMarketTokenBatchCache();

    const now = Date.now();
    const cacheLocale =
      await this._getMarketTokenBatchCacheLocale(requestLocale);
    const cachedResults: IMarketTokenListItem[] = [];
    const missingTokens: typeof tokenAddressList = [];
    const tokenIndexMap = new Map<string, number>();

    // Check cache for each token
    tokenAddressList.forEach((token, index) => {
      const cacheKey = `${cacheLocale}:${
        token.chainId
      }:${token.contractAddress.toLowerCase()}`;
      tokenIndexMap.set(cacheKey, index);

      if (skipCache) {
        missingTokens.push(token);
        return;
      }

      const cached = this._marketTokenBatchCache.get(cacheKey);
      if (cached && now - cached.timestamp < this._marketTokenBatchCacheTTL) {
        cachedResults[index] = cached.data;
      } else {
        missingTokens.push(token);
      }
    });

    // If all tokens are cached, return immediately
    if (missingTokens.length === 0) {
      return { list: cachedResults };
    }

    // Fetch missing tokens from API
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.post<{
      code: number;
      message: string;
      data: IMarketTokenBatchListResponse;
    }>(
      '/utility/v2/market/token/list/batch',
      {
        tokenAddressList: toMarketTokenBatchRequestItems(missingTokens),
        currency: 'usd',
      },
      {
        headers: {
          'x-onekey-request-currency': 'usd',
          'x-onekey-request-locale': cacheLocale,
        },
      },
    );

    const { data } = response.data;

    if (!Array.isArray(data?.list)) {
      throw new OneKeyLocalError('Invalid market token batch response');
    }

    // The API omits unknown tokens, so response indices cannot identify requests.
    data.list.forEach((item) => {
      if (!item) return;
      const itemNetworkId = item.networkId || item.chainId;
      const itemAddress = (item.address ?? '').toLowerCase();
      const matches = missingTokens.filter(
        (token) =>
          (!itemNetworkId || token.chainId === itemNetworkId) &&
          (token.isNative && item.isNative !== false
            ? item.isNative === true ||
              itemAddress === '' ||
              itemAddress === token.contractAddress.toLowerCase()
            : itemAddress === token.contractAddress.toLowerCase()),
      );
      if (matches.length !== 1) return;
      const token = matches[0];
      const cacheKey = `${cacheLocale}:${
        token.chainId
      }:${token.contractAddress.toLowerCase()}`;
      const originalIndex = tokenIndexMap.get(cacheKey);

      // Update cache
      const matchedItem = {
        ...item,
        networkId: itemNetworkId || token.chainId,
        isNative: item.isNative ?? token.isNative,
      };
      this._marketTokenBatchCache.set(cacheKey, {
        data: matchedItem,
        timestamp: now,
      });

      // Place in correct position
      if (originalIndex !== undefined) {
        cachedResults[originalIndex] = matchedItem;
      }
    });

    return { list: cachedResults };
  }

  async buildMarketWatchListV2SyncItems({
    watchList,
    isDeleted,
    dataTime,
    dataTimeByKey,
    allowHistoricalTime,
  }: {
    watchList: IMarketWatchListItemV2[];
    isDeleted?: boolean;
    dataTime?: number;
    dataTimeByKey?: ReadonlyMap<string, number>;
    allowHistoricalTime?: boolean;
  }): Promise<IDBCloudSyncItem[]> {
    const syncManagers = this.backgroundApi.servicePrimeCloudSync.syncManagers;
    const syncCredential =
      await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();

    const syncItems = (
      await Promise.all(
        watchList.map(async (watchListItem) => {
          const itemDataTime =
            dataTimeByKey?.get(getMarketWatchlistKey(watchListItem)) ??
            dataTime;
          return syncManagers.marketWatchList.buildSyncItemByDBQuery({
            syncCredential,
            dbRecord: watchListItem,
            dataTime: itemDataTime,
            ...(itemDataTime !== undefined && allowHistoricalTime
              ? { allowHistoricalTime: true }
              : undefined),
            isDeleted,
          });
        }),
      )
    ).filter(Boolean);
    return syncItems;
  }

  async withMarketWatchListV2CloudSync({
    fn,
    watchList,
    isDeleted,
    skipSaveLocalSyncItem,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    skipEventEmit,
    dataTime,
    dataTimeByKey,
    allowHistoricalTime,
  }: {
    fn: () => Promise<void>;
    watchList: IMarketWatchListItemV2[];
    isDeleted: boolean;
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
    dataTime?: number;
    dataTimeByKey?: ReadonlyMap<string, number>;
    allowHistoricalTime?: boolean;
  }) {
    let syncItems: IDBCloudSyncItem[] = [];
    if (!skipSaveLocalSyncItem) {
      syncItems = await this.buildMarketWatchListV2SyncItems({
        watchList,
        isDeleted,
        dataTime,
        dataTimeByKey,
        allowHistoricalTime,
      });
    }
    await this.backgroundApi.localDb.addAndUpdateFreshSyncItems({
      items: syncItems,
      fn,
    });
  }

  private async _addMarketWatchListV2Locked({
    watchList,
    skipSaveLocalSyncItem,
    skipEventEmit,
    dataTime,
    dataTimeByKey,
    allowHistoricalTime,
    callerName,
  }: {
    watchList: IMarketWatchListItemV2[];
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
    dataTime?: number;
    dataTimeByKey?: ReadonlyMap<string, number>;
    allowHistoricalTime?: boolean;
    callerName: string;
  }) {
    const currentData =
      await this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListV2();
    const newWatchList = sortUtils.fillingSaveItemsSortIndex({
      oldList: currentData?.data ?? [],
      saveItems: watchList,
    });
    return this.withMarketWatchListV2CloudSync({
      watchList: newWatchList,
      isDeleted: false,
      skipSaveLocalSyncItem,
      skipEventEmit,
      dataTime,
      dataTimeByKey,
      allowHistoricalTime,
      fn: async () => {
        const result =
          await this.backgroundApi.simpleDb.marketWatchListV2.addMarketWatchListV2(
            {
              watchList: newWatchList,
              callerName,
            },
          );
        appEventBus.emit(EAppEventBusNames.MarketWatchListV2Changed, undefined);
        return result;
      },
    });
  }

  @backgroundMethod()
  async addMarketWatchListV2({
    watchList,
    skipSaveLocalSyncItem,
    skipEventEmit,
    callerName,
  }: {
    watchList: IMarketWatchListItemV2[];
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
    callerName: string;
  }) {
    return this._watchlistWriteMutex.runExclusive(() =>
      this._addMarketWatchListV2Locked({
        watchList,
        skipSaveLocalSyncItem,
        skipEventEmit,
        callerName,
      }),
    );
  }

  private async _getMarketWatchListCloudSyncItem(
    item: IMarketWatchListItemV2,
  ): Promise<IDBCloudSyncItem | undefined> {
    const manager =
      this.backgroundApi.servicePrimeCloudSync?.syncManagers?.marketWatchList;
    if (
      !manager ||
      typeof manager.buildSyncTargetByDBQuery !== 'function' ||
      typeof manager.buildSyncKeyInfo !== 'function' ||
      typeof this.backgroundApi.localDb?.getSyncItemSafe !== 'function'
    ) {
      return undefined;
    }
    const target = await manager.buildSyncTargetByDBQuery({ dbRecord: item });
    const keyInfo = await manager.buildSyncKeyInfo({ target });
    if (!keyInfo?.key) return undefined;
    return this.backgroundApi.localDb.getSyncItemSafe({
      id: keyInfo.key,
    });
  }

  private async _hasLiveMarketWatchListCloudSyncItem(
    item: IMarketWatchListItemV2,
  ): Promise<boolean> {
    const existingSyncItem = await this._getMarketWatchListCloudSyncItem(item);
    return Boolean(existingSyncItem && !existingSyncItem.isDeleted);
  }

  private async _expandLegacyNativeAliasesForRemoval(
    items: IMarketWatchListItemV2[],
  ): Promise<IMarketWatchListItemV2[]> {
    const removedAssetIds = [
      ...new Set(
        items
          .map((item) => item.assetId?.trim())
          .filter((assetId): assetId is string => Boolean(assetId)),
      ),
    ];
    if (
      removedAssetIds.length === 0 ||
      typeof this.backgroundApi.serviceMarket
        ?.getCanonicalNativeWatchlistNetworkId !== 'function'
    ) {
      return items;
    }
    const currentData = await this.getMarketWatchListV2();
    const legacyNativeEntries = (currentData?.data ?? []).filter(
      isLegacyNativeSpotWatchlistItem,
    );
    const hasCloudSyncLookup = Boolean(
      this.backgroundApi.servicePrimeCloudSync?.syncManagers?.marketWatchList &&
      typeof this.backgroundApi.localDb?.getSyncItemSafe === 'function',
    );
    if (legacyNativeEntries.length === 0 && !hasCloudSyncLookup) {
      return items;
    }

    const deduped = new Map(
      items.map((item) => [getMarketWatchlistKey(item), item]),
    );
    await Promise.all(
      removedAssetIds.map(async (assetId) => {
        try {
          const canonicalNetworkId =
            await this.backgroundApi.serviceMarket.getCanonicalNativeWatchlistNetworkId(
              { assetId },
            );
          if (!canonicalNetworkId) return;
          legacyNativeEntries.forEach((entry) => {
            if (entry.chainId === canonicalNetworkId) {
              const key = getMarketWatchlistKey(entry);
              if (!deduped.has(key)) deduped.set(key, entry);
            }
          });
          if (hasCloudSyncLookup) {
            const nativeTokenAddress =
              typeof this.backgroundApi.serviceToken?.getNativeTokenAddress ===
              'function'
                ? await this.backgroundApi.serviceToken
                    .getNativeTokenAddress({ networkId: canonicalNetworkId })
                    .catch(() => '')
                : '';
            const candidateAddresses = [
              ...new Set([
                ...getLegacyNativeAliasAddresses(canonicalNetworkId),
                ...(nativeTokenAddress ? [nativeTokenAddress] : []),
              ]),
            ];
            for (const contractAddress of candidateAddresses) {
              const legacyAlias: IMarketWatchListItemV2 = {
                chainId: canonicalNetworkId,
                contractAddress,
                isNative: true,
              };
              const aliasKey = getMarketWatchlistKey(legacyAlias);
              if (
                !deduped.has(aliasKey) &&
                (await this._hasLiveMarketWatchListCloudSyncItem(legacyAlias))
              ) {
                deduped.set(aliasKey, legacyAlias);
              }
            }
          }
        } catch (error) {
          // Optional alias cleanup must never block removing the listing favorite.
          defaultLogger.app?.error?.log(
            `[ServiceMarketV2] _expandLegacyNativeAliasesForRemoval failed (${assetId}): ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }),
    );
    return [...deduped.values()];
  }

  private async _removeMarketWatchListV2Locked({
    items,
    skipSaveLocalSyncItem,
    skipEventEmit,
    dataTime,
    allowHistoricalTime,
    callerName,
  }: {
    items: IMarketWatchListItemV2[];
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
    dataTime?: number;
    allowHistoricalTime?: boolean;
    callerName: string;
  }) {
    return this.withMarketWatchListV2CloudSync({
      watchList: items,
      isDeleted: true,
      skipSaveLocalSyncItem,
      skipEventEmit,
      dataTime,
      allowHistoricalTime,
      fn: async () => {
        const result =
          await this.backgroundApi.simpleDb.marketWatchListV2.removeMarketWatchListV2(
            {
              items,
              callerName,
            },
          );
        appEventBus.emit(EAppEventBusNames.MarketWatchListV2Changed, undefined);
        return result;
      },
    });
  }

  @backgroundMethod()
  async removeMarketWatchListV2({
    items,
    skipSaveLocalSyncItem,
    skipExpandLegacyAliases,
    skipEventEmit,
    dataTime,
    allowHistoricalTime,
    callerName,
  }: {
    items: IMarketWatchListItemV2[];
    skipSaveLocalSyncItem?: boolean;
    skipExpandLegacyAliases?: boolean;
    skipEventEmit?: boolean;
    dataTime?: number;
    allowHistoricalTime?: boolean;
    callerName: string;
  }) {
    const itemsToRemove =
      skipSaveLocalSyncItem || skipExpandLegacyAliases
        ? items
        : await this._expandLegacyNativeAliasesForRemoval(items);

    return this._watchlistWriteMutex.runExclusive(() =>
      this._removeMarketWatchListV2Locked({
        items: itemsToRemove,
        skipSaveLocalSyncItem,
        skipEventEmit,
        dataTime,
        allowHistoricalTime,
        callerName,
      }),
    );
  }

  @backgroundMethod()
  async migrateLegacyNativeWatchListItemsV2({
    items,
  }: {
    items: IMarketWatchListItemV2[];
  }): Promise<{ migratedKeys: string[]; unresolvedKeys: string[] }> {
    const candidateKeys = [
      ...new Set(
        items
          .filter(isLegacyNativeSpotWatchlistItem)
          .map(getMarketWatchlistKey),
      ),
    ];
    if (
      candidateKeys.length === 0 ||
      typeof this.backgroundApi.serviceMarket?.resolveNativeMarketAssetId !==
        'function'
    ) {
      return { migratedKeys: [], unresolvedKeys: [] };
    }

    return this._legacyWatchlistMigrationMutex.runExclusive(async () => {
      const currentData = await this.getMarketWatchListV2();
      const currentByKey = new Map(
        (currentData?.data ?? []).map((entry) => [
          getMarketWatchlistKey(entry),
          entry,
        ]),
      );
      const stillPresent = candidateKeys
        .map((key) => currentByKey.get(key))
        .filter((entry): entry is IMarketWatchListItemV2 => Boolean(entry));
      if (stillPresent.length === 0) {
        return { migratedKeys: [], unresolvedKeys: [] };
      }

      const limit = pLimit(4);
      const resolvedEntries: Array<{
        existing: IMarketWatchListItemV2;
        assetId: string;
      }> = [];
      const unresolvedKeys: string[] = [];

      await Promise.all(
        stillPresent.map((existing) =>
          limit(async () => {
            try {
              const assetId =
                await this.backgroundApi.serviceMarket.resolveNativeMarketAssetId(
                  { networkId: existing.chainId },
                );
              const canonicalNetworkId =
                assetId &&
                typeof this.backgroundApi.serviceMarket
                  .getCanonicalNativeWatchlistNetworkId === 'function'
                  ? await this.backgroundApi.serviceMarket.getCanonicalNativeWatchlistNetworkId(
                      { assetId },
                    )
                  : existing.chainId;
              if (assetId && canonicalNetworkId === existing.chainId) {
                resolvedEntries.push({ existing, assetId });
              } else {
                unresolvedKeys.push(getMarketWatchlistKey(existing));
              }
            } catch (error) {
              // Leave transient lookup failures retryable on a later refresh.
              defaultLogger.app?.error?.log(
                `[ServiceMarketV2] migrateLegacyNativeWatchListItemsV2 lookup failed (${existing.chainId}): ${
                  error instanceof Error ? error.message : String(error)
                }`,
              );
            }
          }),
        ),
      );
      if (resolvedEntries.length === 0) {
        return { migratedKeys: [], unresolvedKeys };
      }

      // Hold the watchlist write mutex across the final re-read and writes so
      // concurrent removals/clears cannot be resurrected by migration.
      return this._watchlistWriteMutex.runExclusive(async () => {
        const latestKeys = new Set(
          ((await this.getMarketWatchListV2())?.data ?? []).map(
            getMarketWatchlistKey,
          ),
        );
        const toAddByKey = new Map<string, IMarketWatchListItemV2>();
        const historicalDataTimeByKey = new Map<string, number>();
        const toRemove: IMarketWatchListItemV2[] = [];

        for (const { existing, assetId } of resolvedEntries) {
          if (latestKeys.has(getMarketWatchlistKey(existing))) {
            const existingSyncItem =
              await this._getMarketWatchListCloudSyncItem(existing);
            if (!existingSyncItem?.isDeleted) {
              const listingItem: IMarketWatchListItemV2 = {
                chainId: '',
                contractAddress: '',
                assetId,
                sortIndex: existing.sortIndex,
              };
              const listingKey = getMarketWatchlistKey(listingItem);
              const listingSyncItem =
                await this._getMarketWatchListCloudSyncItem(listingItem);
              // Do not write a listing locally when Cloud Sync already holds a
              // newer deletion for it (the sync pool would reject the older add).
              const listingHasNewerDeletion = Boolean(
                listingSyncItem?.isDeleted &&
                (existingSyncItem?.dataTime === undefined ||
                  (listingSyncItem.dataTime !== undefined &&
                    listingSyncItem.dataTime >= existingSyncItem.dataTime)),
              );
              if (
                !listingHasNewerDeletion &&
                !latestKeys.has(listingKey) &&
                !toAddByKey.has(listingKey)
              ) {
                toAddByKey.set(listingKey, listingItem);
                if (existingSyncItem?.dataTime !== undefined) {
                  historicalDataTimeByKey.set(
                    listingKey,
                    existingSyncItem.dataTime,
                  );
                }
              }
              toRemove.push(existing);
            }
          }
        }
        if (toRemove.length === 0) {
          return { migratedKeys: [], unresolvedKeys };
        }

        // Persist listing favorites before removing legacy records to avoid data loss on write failure.
        // Preserve the legacy sync record's historical dataTime so migration never outranks an earlier removal.
        if (toAddByKey.size > 0) {
          await this._addMarketWatchListV2Locked({
            watchList: [...toAddByKey.values()],
            dataTimeByKey: historicalDataTimeByKey,
            allowHistoricalTime: historicalDataTimeByKey.size > 0,
            callerName: 'migrateLegacyNativeWatchListItemsV2',
          });
        }
        // Keep legacy chain records intact on Cloud Sync so older clients
        // (which skip empty-chainId asset listings) do not lose existing favorites.
        await this._removeMarketWatchListV2Locked({
          items: toRemove,
          skipSaveLocalSyncItem: true,
          callerName: 'migrateLegacyNativeWatchListItemsV2',
        });
        return {
          migratedKeys: toRemove.map(getMarketWatchlistKey),
          unresolvedKeys,
        };
      });
    });
  }

  @backgroundMethod()
  async fetchMarketListingWatchlistQuote(
    identity: Pick<IMarketWatchListItemV2, 'assetId' | 'stockId'>,
  ): Promise<IMarketListingWatchlistQuote | undefined> {
    if (identity.assetId) {
      return this.memoizedFetchMarketListingAssetQuote(identity.assetId);
    }
    if (identity.stockId) {
      return (
        (await this.fetchMarketStockDetail({ stockId: identity.stockId })) ??
        undefined
      );
    }
    return undefined;
  }

  private _isConfirmedMissingListingError(error: unknown): boolean {
    if (isAxiosError(error)) {
      return error.response?.status === 404;
    }
    if (typeof error === 'object' && error !== null) {
      const candidate = error as {
        httpStatusCode?: unknown;
        status?: unknown;
        response?: { status?: unknown };
      };
      return (
        candidate.httpStatusCode === 404 ||
        candidate.status === 404 ||
        candidate.response?.status === 404
      );
    }
    return false;
  }

  @backgroundMethod()
  async fetchMarketListingWatchlistQuoteResults(
    identities: Array<Pick<IMarketWatchListItemV2, 'assetId' | 'stockId'>>,
  ): Promise<
    Array<{
      quote: IMarketListingWatchlistQuote | undefined;
      failed: boolean;
    }>
  > {
    if (identities.length === 0) {
      return [];
    }
    const limit = pLimit(4);
    return Promise.all(
      identities.map((identity) =>
        limit(async () => {
          try {
            const quote = await this.fetchMarketListingWatchlistQuote(identity);
            return { quote, failed: false };
          } catch (error) {
            return {
              quote: undefined,
              failed: !this._isConfirmedMissingListingError(error),
            };
          }
        }),
      ),
    );
  }

  @backgroundMethod()
  async fetchMarketListingWatchlistQuotes(
    identities: Array<Pick<IMarketWatchListItemV2, 'assetId' | 'stockId'>>,
  ): Promise<Array<IMarketListingWatchlistQuote | undefined>> {
    const results =
      await this.fetchMarketListingWatchlistQuoteResults(identities);
    return results.map((entry) => entry.quote);
  }

  @backgroundMethod()
  async getMarketWatchListV2() {
    return this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListV2();
  }

  @backgroundMethod()
  async getMarketWatchListItemV2(
    identity: IMarketWatchListItemV2,
  ): Promise<IMarketWatchListItemV2 | undefined> {
    return this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListItemV2(
      identity,
    );
  }

  async getMarketWatchListWithFillingSortIndexV2() {
    const items = await this.getMarketWatchListV2();
    const hasMissingSortIndex = items.data.some((item) =>
      isNil(item.sortIndex),
    );
    if (hasMissingSortIndex) {
      const newList = sortUtils.fillingMissingSortIndex({ items: items.data });
      await this.backgroundApi.simpleDb.marketWatchListV2.addMarketWatchListV2({
        watchList: newList.items,
        callerName: 'getMarketWatchListWithFillingSortIndexV2',
      });
    }
    return this.getMarketWatchListV2();
  }

  @backgroundMethod()
  async clearAllMarketWatchListV2() {
    return this._watchlistWriteMutex.runExclusive(async () => {
      const result =
        await this.backgroundApi.simpleDb.marketWatchListV2.clearAllMarketWatchListV2();
      appEventBus.emit(EAppEventBusNames.MarketWatchListV2Changed, undefined);
      return result;
    });
  }

  @backgroundMethod()
  async buildWatchlistTokensForNotification(): Promise<
    INotificationWatchlistToken[]
  > {
    const watchlistData = await this.getMarketWatchListV2();

    if (watchlistData.data.length === 0) {
      return [];
    }

    const listingCache =
      await this.backgroundApi.simpleDb.notificationSettings.getMarketListingTokens();
    type IResolvedToken = {
      chainId: string;
      contractAddress: string;
      isNative?: boolean;
      cacheKey?: string;
      cachedToken?: INotificationWatchlistToken;
    };
    const limit = pLimit(4);
    const resolvedItems = await Promise.all(
      watchlistData.data.map((item) =>
        limit(async (): Promise<IResolvedToken | undefined> => {
          if (item.perpsCoin) return undefined;
          if (!item.assetId && !item.stockId) return item;
          const cacheKey = getMarketWatchlistKey(item);
          const cachedToken = listingCache[cacheKey];
          try {
            if (item.assetId) {
              const { selectedVariant } =
                await this.backgroundApi.serviceMarket.fetchMarketAssetDetail({
                  assetId: item.assetId,
                  currency: 'usd',
                  autoHandleError: false,
                });
              return {
                chainId: selectedVariant.networkId,
                contractAddress: selectedVariant.tokenAddress,
                isNative: selectedVariant.isNative,
                cacheKey,
                cachedToken,
              };
            }
            const { items, defaultTokenId } =
              await this.fetchMarketStockTokenVariants({
                stockId: item.stockId ?? '',
              });
            const variant = getDefaultStockTokenVariant(items, defaultTokenId);
            if (variant) {
              return {
                chainId: variant.networkId,
                contractAddress: variant.contractAddress,
                isNative: false,
                cacheKey,
                cachedToken,
              };
            }
          } catch {
            // A failed listing must not block other subscriptions or discard its last known identity.
          }
          return cachedToken
            ? {
                chainId: cachedToken.networkId,
                contractAddress: cachedToken.tokenAddress,
                isNative: cachedToken.isNative,
                cacheKey,
                cachedToken,
              }
            : undefined;
        }),
      ),
    );
    const spotItems = resolvedItems.filter(
      (item): item is NonNullable<typeof item> =>
        Boolean(item?.chainId?.trim()),
    );
    const tokenAddressList = spotItems.map((item) => ({
      chainId: item.chainId,
      contractAddress: item.contractAddress,
      isNative: item.isNative ?? false,
    }));

    let tokenDetails: IMarketTokenBatchListResponse = { list: [] };
    let batchSucceeded = false;

    try {
      tokenDetails = await this.fetchMarketTokenListBatch({
        tokenAddressList,
      });
      batchSucceeded = true;
    } catch (error) {
      console.error(
        '[ServiceMarketV2] buildWatchlistTokensForNotification fetchMarketTokenListBatch error:',
        error,
      );
    }

    const tokens: INotificationWatchlistToken[] = spotItems.map(
      (item, index) => {
        const detail = tokenDetails.list[index];
        // Keep the complete last known subscription until fresh metadata is available.
        // A newly selected variant must not inherit another token's metadata.
        if (!detail?.symbol && item.cachedToken) return item.cachedToken;

        return {
          networkId: item.chainId,
          tokenAddress: item.contractAddress,
          isNative: item.isNative ?? false,
          symbol: detail?.symbol || '',
          logoURI: detail?.logoUrl || '',
        };
      },
    );

    const nextListingTokens: Record<string, INotificationWatchlistToken> = {};
    spotItems.forEach((item, index) => {
      if (item.cacheKey && tokens[index].symbol) {
        nextListingTokens[item.cacheKey] = tokens[index];
      }
    });
    if (Object.keys(nextListingTokens).length) {
      await this.backgroundApi.simpleDb.notificationSettings.saveMarketListingTokens(
        nextListingTokens,
      );
    }

    // Only filter out symbol-less tokens when batch succeeded;
    // if batch failed, return all entries to avoid wiping server-side watchlist.
    // Note: empty networkId is already filtered out at the spotItems stage above.
    return batchSucceeded ? tokens.filter((t) => t.symbol) : tokens;
  }

  private _fetchMarketTokenSecurityCached = memoizee(
    async (
      contractAddress: string,
      chainId: string,
    ): Promise<IMarketTokenSecurityBatchResponse> => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.post<{
        code: number;
        message: string;
        data: IMarketTokenSecurityBatchResponse;
      }>('/utility/v2/market/token/security/batch', {
        tokenAddressList: [
          {
            contractAddress,
            chainId,
          },
        ],
      });
      const { data } = response.data;

      return data;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      promise: true,
    },
  );

  @backgroundMethod()
  async fetchMarketTokenSecurity(item: {
    contractAddress: string;
    chainId: string;
  }) {
    return this._fetchMarketTokenSecurityCached(
      item.contractAddress,
      item.chainId,
    );
  }

  @backgroundMethod()
  async fetchMarketAccountPortfolio({
    accountAddress,
    networkId,
    tokenAddress,
    xpub,
    throwOnError,
  }: {
    accountAddress: string;
    networkId: string;
    tokenAddress: string;
    xpub?: string;
    throwOnError?: boolean;
  }): Promise<IMarketAccountPortfolioResponse> {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);

      const response = await client.get<{
        code: number;
        message: string;
        data: IMarketAccountPortfolioResponse;
      }>('/utility/v2/market/account/portfolio', {
        params: {
          networkId,
          accountAddress,
          tokenAddress,
          xpub,
          currency: 'usd',
        },
      });

      const { data } = response.data;
      return data;
    } catch (error) {
      console.error(
        '[ServiceMarketV2] fetchMarketAccountPortfolio error:',
        error,
      );
      if (throwOnError) {
        errorToastUtils.toastIfErrorDisable(error);
        throw error;
      }
      // Return empty list on error instead of throwing
      return { list: [] };
    }
  }

  private memoizedFetchMarketHighlights = memoizee(
    async (locale: string): Promise<IMarketHighlight[]> => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const requestConfig: Parameters<typeof client.get>[1] & {
        autoHandleError?: boolean;
      } = {
        headers: { 'x-onekey-request-locale': locale },
        autoHandleError: false,
      };
      const response = await client.get<{
        code: number;
        data: { data: IMarketHighlight[] };
      }>('/utility/v1/market/highlight', requestConfig);
      const items = response.data.data?.data;
      if (response.data.code !== 0 || !Array.isArray(items)) {
        throw new OneKeyLocalError('Invalid market highlights response');
      }
      return items.map((item) => ({
        ...item,
        assets: item.assets.map((asset) => {
          // Existing highlights use the documented slug for Bitcoin. Market
          // detail, candles and favorites use the listing's canonical ID.
          if (asset.type === 'asset' && asset.assetId === 'bitcoin') {
            return {
              ...asset,
              assetId: 'btc',
              favorite: { ...asset.favorite, assetId: 'btc' },
            };
          }
          return asset;
        }),
      }));
    },
    { maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }), promise: true },
  );

  @backgroundMethod()
  async fetchMarketHighlights(locale: string): Promise<IMarketHighlight[]> {
    return this.memoizedFetchMarketHighlights(locale);
  }

  private memoizedFetchMarketBannerData = memoizee(
    async (path: string, locale: string) => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data:
          | IMarketBannerListResponse
          | IMarketBannerTokenListResponse
          | IMarketStockPublicItem[]
          | {
              list?: IMarketStockPublicItem[];
              items?: IMarketStockPublicItem[];
            };
      }>(path, {
        params: { currency: 'usd' },
        headers: { 'x-onekey-request-locale': locale },
      });
      return response.data.data;
    },
    { maxAge: timerUtils.getTimeDurationMs({ seconds: 5 }), promise: true },
  );

  @backgroundMethod()
  async fetchMarketBannerList(): Promise<IMarketBannerItem[]> {
    const devSettings = await devSettingsPersistAtom.get();
    if (devSettings.enabled && devSettings.settings?.enableMockMarketBanner) {
      return MOCK_MARKET_BANNER_LIST;
    }
    const data = (await this.memoizedFetchMarketBannerData(
      '/utility/v2/market/banner/list',
      await this._getMarketTokenBatchCacheLocale(),
    )) as IMarketBannerListResponse;
    return data.data;
  }

  @backgroundMethod()
  async clearMarketBannerCache(): Promise<void> {
    this.memoizedFetchMarketBannerData.clear();
  }

  @backgroundMethod()
  async fetchMarketBannerTokenList({ tokenListId }: { tokenListId: string }) {
    const data = (await this.memoizedFetchMarketBannerData(
      `/utility/v2/market/banner/token-list/${encodeURIComponent(tokenListId)}`,
      await this._getMarketTokenBatchCacheLocale(),
    )) as IMarketBannerTokenListResponse;
    return data.list;
  }

  @backgroundMethod()
  async fetchMarketBannerStockTokenList({ id }: { id: string }) {
    const data = (await this.memoizedFetchMarketBannerData(
      `/utility/v2/market/banner/stock-token-list/${encodeURIComponent(id)}`,
      await this._getMarketTokenBatchCacheLocale(),
    )) as
      | IMarketStockPublicItem[]
      | { list?: IMarketStockPublicItem[]; items?: IMarketStockPublicItem[] };
    return Array.isArray(data) ? data : (data.list ?? data.items ?? []);
  }

  @backgroundMethod()
  async fetchMarketBannerPerpsTokenList({
    tokenListId,
  }: {
    tokenListId: string;
  }): Promise<IMarketPerpsTokenListData> {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<IMarketPerpsTokenListResponse>(
      `/utility/v2/market/banner/perps-token-list/${encodeURIComponent(tokenListId)}`,
    );
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockList(params: IMarketStockPublicListRequest = {}) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      params: {
        cursor: params.cursor,
        limit: params.limit ?? 20,
        category: params.category,
        sortBy: params.sortBy ?? DEFAULT_MARKET_STOCK_SORT_BY,
        sortType: params.sortType ?? DEFAULT_MARKET_STOCK_SORT_TYPE,
      },
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockPublicListResponse;
    }>('/utility/v1/stocks', requestConfig);
    return response.data.data;
  }

  @backgroundMethod()
  async searchMarketStocks({
    query,
    cursor,
    limit = 20,
    allowHex64Query,
  }: IMarketStockPublicSearchRequest & {
    // For a token's own contract address that code supplies, never for typed
    // text.
    allowHex64Query?: boolean;
  }) {
    const normalizedQuery = query.trim();
    if (
      !normalizedQuery ||
      isWalletSecretSearchInput(normalizedQuery, {
        allowHex64: allowHex64Query,
      })
    ) {
      return { items: [], total: 0 } satisfies IMarketStockPublicListResponse;
    }

    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      params: {
        query: normalizedQuery,
        limit,
        ...(cursor ? { cursor } : {}),
      },
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockPublicListResponse;
    }>('/utility/v1/stocks/search', requestConfig);
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockDetail({ stockId }: { stockId: string }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockPublicDetail | null;
    }>(`/utility/v1/stocks/${encodeURIComponent(stockId)}`, requestConfig);
    return response.data.data;
  }

  // Same item shape as the Stocks list, variants included. Unknown IDs are
  // omitted from the response rather than failing the request.
  @backgroundMethod()
  async fetchMarketStockBatch({
    stockIds,
  }: {
    stockIds: string[];
  }): Promise<IMarketStockPublicItem[]> {
    if (stockIds.length === 0) {
      return [];
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.post>[2] & {
      autoHandleError?: boolean;
    } = {
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const responses = await Promise.all(
      chunk(stockIds, MARKET_STOCK_BATCH_MAX_IDS).map((stockIdsChunk) =>
        client.post<{
          code: number;
          message: string;
          data: IMarketStockPublicListResponse | null;
        }>(
          '/utility/v1/stocks/batch',
          { stockIds: stockIdsChunk },
          requestConfig,
        ),
      ),
    );
    return responses.flatMap((response) => {
      const { code, data } = response.data;
      if (code !== 0 || !Array.isArray(data?.items)) {
        throw new OneKeyLocalError('Invalid market stock batch response');
      }
      return data.items;
    });
  }

  @backgroundMethod()
  async fetchMarketStockFinancials({
    stockId,
    period,
  }: {
    stockId: string;
    period: IStockFinancialPeriod;
  }): Promise<IStockFinancials | null> {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      params: { period, limit: 5 },
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IStockFinancials | null;
    }>(
      `/utility/v1/stocks/${encodeURIComponent(stockId)}/financials`,
      requestConfig,
    );
    if (response.data.code !== 0) {
      throw new OneKeyError('Unable to load stock financials');
    }
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockTokenVariants({ stockId }: { stockId: string }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockTokenVariantsResponse;
    }>(
      `/utility/v1/stocks/${encodeURIComponent(stockId)}/tokens`,
      requestConfig,
    );
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockChart(params: IMarketStockPublicChartRequest) {
    const { stockId } = params;
    const chartParams = params.interval
      ? {
          interval: params.interval,
          from: params.from,
          to: params.to,
          ...(params.period ? { period: params.period } : undefined),
        }
      : {
          period: params.period ?? '1d',
          ...(params.session ? { session: params.session } : undefined),
        };
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      params: chartParams,
      headers: { 'x-onekey-request-currency': 'usd' },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockPublicChartResponse;
    }>(
      `/utility/v1/stocks/${encodeURIComponent(stockId)}/chart`,
      requestConfig,
    );
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockEvents({ stockId }: { stockId: string }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = { autoHandleError: false };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockEventsResponse;
    }>(
      `/utility/v1/stocks/${encodeURIComponent(stockId)}/events`,
      requestConfig,
    );
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketStockNews({
    stockId,
    limit = 20,
  }: {
    stockId: string;
    limit?: number;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const requestConfig: Parameters<typeof client.get>[1] & {
      autoHandleError?: boolean;
    } = {
      params: { limit },
      autoHandleError: false,
    };
    const response = await client.get<{
      code: number;
      message: string;
      data: IMarketStockNewsResponse;
    }>(`/utility/v1/stocks/${encodeURIComponent(stockId)}/news`, requestConfig);
    return response.data.data;
  }

  @backgroundMethod()
  async fetchMarketPerpsTokenList(params?: {
    category?: string;
  }): Promise<IMarketPerpsTokenListData> {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<IMarketPerpsTokenListResponse>(
      '/utility/v2/market/perps/token-list',
      {
        params: {
          ...(params?.category ? { category: params.category } : undefined),
          assetTypeVersion: PERPS_ASSET_TYPE_VERSION,
        },
      },
    );
    return response.data.data;
  }

  // ── Perps Favorites Bidirectional Sync ──

  @backgroundMethod()
  async syncToPerpsAtom({
    coin,
    action,
  }: {
    coin: string;
    action: 'add' | 'remove';
  }) {
    try {
      const current = await perpTokenFavoritesPersistAtom.get();
      const favorites = dedupeTokenSelectorFavoriteCoins(current.favorites);
      const hasCoin = favorites.includes(coin);

      if (action === 'add' && !hasCoin) {
        await perpTokenFavoritesPersistAtom.set({
          ...current,
          favorites: [...favorites, coin],
        });
      } else if (action === 'remove' && hasCoin) {
        await perpTokenFavoritesPersistAtom.set({
          ...current,
          favorites: favorites.filter((f) => f !== coin),
        });
      } else if (favorites.length !== current.favorites.length) {
        await perpTokenFavoritesPersistAtom.set({
          ...current,
          favorites,
        });
      }
    } catch (error) {
      defaultLogger.cloudSync.market.syncToPerpsAtomFailed(coin, action, error);
    }
  }

  @backgroundMethod()
  async syncToMarketWatchList({
    coin,
    action,
  }: {
    coin: string;
    action: 'add' | 'remove';
  }) {
    try {
      const existing =
        await this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListItemV2(
          { chainId: '', contractAddress: '', perpsCoin: coin },
        );

      if (action === 'add' && !existing) {
        const { data } =
          await this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListV2();
        const [sortIndex] = sortUtils.buildTopSortIndexes({
          oldList: data,
          count: 1,
        });
        await this.addMarketWatchListV2({
          watchList: [
            { chainId: '', contractAddress: '', perpsCoin: coin, sortIndex },
          ],
          callerName: 'syncToMarketWatchList',
        });
      } else if (action === 'remove' && existing) {
        await this.removeMarketWatchListV2({
          items: [{ chainId: '', contractAddress: '', perpsCoin: coin }],
          callerName: 'syncToMarketWatchList',
        });
      }
    } catch (error) {
      defaultLogger.cloudSync.market.syncToMarketWatchListFailed(
        coin,
        action,
        error,
      );
    }
  }

  @backgroundMethod()
  async reconcilePerpsFavorites() {
    try {
      const [watchListData, perpsFavorites] = await Promise.all([
        this.backgroundApi.simpleDb.marketWatchListV2.getMarketWatchListV2(),
        perpTokenFavoritesPersistAtom.get(),
      ]);

      const marketPerpsCoins = new Set(
        watchListData.data
          .filter((item) => !!item.perpsCoin)
          .map((item) => item.perpsCoin ?? ''),
      );
      const dedupedPerpsFavorites = dedupeTokenSelectorFavoriteCoins(
        perpsFavorites.favorites,
      );
      const perpsCoins = new Set(dedupedPerpsFavorites);

      // Market has but Perps doesn't
      const missingInPerps = [...marketPerpsCoins].filter(
        (c) => !perpsCoins.has(c),
      );
      // Perps has but Market doesn't
      const missingInMarket = [...perpsCoins].filter(
        (c) => !marketPerpsCoins.has(c),
      );

      if (
        dedupedPerpsFavorites.length !== perpsFavorites.favorites.length &&
        missingInPerps.length === 0
      ) {
        await perpTokenFavoritesPersistAtom.set({
          ...perpsFavorites,
          favorites: dedupedPerpsFavorites,
        });
      }

      if (missingInPerps.length === 0 && missingInMarket.length === 0) {
        return;
      }

      // Sync missing items to Perps atom
      if (missingInPerps.length > 0) {
        const current = await perpTokenFavoritesPersistAtom.get();
        const favorites = dedupeTokenSelectorFavoriteCoins(current.favorites);
        const existingSet = new Set(favorites);
        const toAdd = missingInPerps.filter((c) => !existingSet.has(c));
        if (toAdd.length > 0) {
          await perpTokenFavoritesPersistAtom.set({
            ...current,
            favorites: [...favorites, ...toAdd],
          });
        } else if (favorites.length !== current.favorites.length) {
          await perpTokenFavoritesPersistAtom.set({
            ...current,
            favorites,
          });
        }
      }

      // Sync missing items to Market watchlist
      if (missingInMarket.length > 0) {
        // Perps favorites are stored oldest-first, so the newest lands on top.
        const sortIndexes = sortUtils.buildTopSortIndexes({
          oldList: watchListData.data,
          count: missingInMarket.length,
        });
        await this.addMarketWatchListV2({
          watchList: missingInMarket.map((coin, index) => ({
            chainId: '',
            contractAddress: '',
            perpsCoin: coin,
            sortIndex: sortIndexes[index],
          })),
          callerName: 'reconcilePerpsFavorites',
        });
      }
    } catch (error) {
      defaultLogger.cloudSync.market.reconcilePerpsFavoritesFailed(error);
    }
  }
}

export default ServiceMarketV2;
