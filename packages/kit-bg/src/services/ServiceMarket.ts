import { AxiosError, isAxiosError } from 'axios';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  type ISharedAsyncRead,
  memoizee,
  shareAsyncRead,
} from '@onekeyhq/shared/src/utils/cacheUtils';
import { resolveMarketAssetVariant } from '@onekeyhq/shared/src/utils/marketAssetVariant';
import { normalizeMarketApiKLineInterval } from '@onekeyhq/shared/src/utils/marketKLineUtils';
import { generateLocalIndexedIdFunc } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  PROMISE_CONCURRENCY_LIMIT,
  createTimeoutPromise,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import sortUtils from '@onekeyhq/shared/src/utils/sortUtils';
import { isMarketXmrUnavailableOnWeb } from '@onekeyhq/shared/src/utils/swapXmrUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IMarketAssetDetailData,
  IMarketAssetKLineData,
  IMarketAssetListData,
  IMarketCategory,
  IMarketDetailPlatform,
  IMarketDetailPool,
  IMarketSearchV2Token,
  IMarketToken,
  IMarketTokenChart,
  IMarketTokenDetail,
  IMarketWatchListItem,
} from '@onekeyhq/shared/types/market';

import { type IDBCloudSyncItem } from '../dbs/local/types';
import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';

import ServiceBase from './ServiceBase';

import type { AxiosRequestConfig } from 'axios';

const ONEKEY_SEARCH_TRANDING = 'onekey-search-trending';
const SEARCH_ASSET_RESOLUTION_TIMEOUT_MS = 2000;
const WATCHLIST_QUOTE_RETRY_TIMEOUT_MS = 3000;
// A Top Coins entry resolves the asset once, then the detail page asks for the
// same asset again right away. Reuse that answer briefly instead of paying a
// second round trip. Detail polling (6s) stays fresh.
const MARKET_ASSET_DETAIL_REUSE_MS = 3000;

type IMarketAssetDetailCacheEntry = {
  expiresAt: number;
  data: IMarketAssetDetailData;
};

function buildMarketAssetDetailCacheKey({
  assetId,
  variantId,
  currency,
}: {
  assetId: string;
  variantId?: string;
  currency: string;
}) {
  return [assetId, variantId ?? '', currency].join('|');
}

type IMarketAssetDetailParams = {
  assetId: string;
  variantId?: string;
  currency?: string;
  autoHandleError?: boolean;
};

async function withSearchAssetTimeout<T>(
  promise: Promise<T>,
  timeout: number,
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(
          () => reject(new OneKeyLocalError('Market asset lookup timed out')),
          timeout,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function filterMarketSearchTokens(tokens: IMarketSearchV2Token[]) {
  return platformEnv.isWeb
    ? tokens.filter(
        ({ network, assetId }) =>
          !isMarketXmrUnavailableOnWeb({ networkId: network, assetId }),
      )
    : tokens;
}

@backgroundClass()
class ServiceMarket extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private marketAssetDetailCache = new Map<
    string,
    IMarketAssetDetailCacheEntry
  >();

  private marketAssetDetailInFlight = new Map<
    string,
    ISharedAsyncRead<IMarketAssetDetailData>
  >();

  _fetchCategories = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data: IMarketCategory[];
      }>('/utility/v1/market/category/list');
      return response.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 15 }),
    },
  );

  @backgroundMethod()
  async fetchCategories(filters = [ONEKEY_SEARCH_TRANDING]) {
    const data = await this._fetchCategories();
    return filters.length
      ? data
          .filter((i) => !filters.includes(i.categoryId))
          .toSorted((a, b) => Number(a.sequenceId) - Number(b.sequenceId))
      : data;
  }

  _fetchTrendingV2 = memoizee(
    async (): Promise<IMarketSearchV2Token[]> => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data: IMarketSearchV2Token[];
      }>('/utility/v2/market/trending', {
        headers: { 'x-onekey-request-currency': 'usd' },
      });
      return response.data.data ?? [];
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  @backgroundMethod()
  async fetchTrendingV2(): Promise<IMarketSearchV2Token[]> {
    return this.resolveSearchTokenAssets(
      filterMarketSearchTokens(await this._fetchTrendingV2()),
    );
  }

  _fetchMarketAssetIdentityList = memoizee(
    async () => {
      const assets = await withSearchAssetTimeout(
        this.fetchMarketAssetList({ autoHandleError: false }),
        SEARCH_ASSET_RESOLUTION_TIMEOUT_MS,
      );
      return assets.list.map(({ assetId, symbol }) => ({ assetId, symbol }));
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    },
  );

  _fetchMarketAssetNativeVariants = memoizee(
    async (assetId: string) => {
      const detail = await withSearchAssetTimeout(
        this.fetchMarketAssetDetail({
          assetId,
          currency: 'usd',
          autoHandleError: false,
        }),
        SEARCH_ASSET_RESOLUTION_TIMEOUT_MS,
      );
      const fallbackVariantCount = detail.selectedVariant ? 1 : 0;
      const totalVariantCount =
        detail.variants.length > 0
          ? detail.variants.length
          : fallbackVariantCount;
      return {
        assetId: detail.asset.assetId,
        selectedVariant: detail.selectedVariant,
        variants: detail.variants.filter((variant) => variant.isNative),
        totalVariantCount,
      };
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      max: 100,
    },
  );

  _resolveNativeMarketAssetId = memoizee(
    async (networkId: string, symbol: string): Promise<string | undefined> => {
      if (!networkId || !symbol) return undefined;
      const assets = await this._fetchMarketAssetIdentityList();
      const candidates = assets.filter(
        (asset) => asset.symbol.trim().toUpperCase() === symbol,
      );
      let resolveMatch: ((assetId: string) => void) | undefined;
      const matchedAsset = new Promise<string>((resolve) => {
        resolveMatch = resolve;
      });
      let failedCandidate: { error: unknown } | undefined;
      // Resolve the first verified match without waiting for stalled peers.
      const completedCandidates = Promise.all(
        candidates.map(async (candidate) => {
          try {
            const detail = await this._fetchMarketAssetNativeVariants(
              candidate.assetId,
            );
            if (
              resolveMarketAssetVariant({
                detail,
                networkId,
                tokenAddress: '',
                isNative: true,
              })
            ) {
              resolveMatch?.(detail.assetId);
            }
          } catch (error) {
            failedCandidate = { error };
          }
        }),
      ).then(() => {
        // Rejected lookups are evicted so a transient failure can be retried.
        if (failedCandidate) throw failedCandidate.error;
        return undefined;
      });
      return Promise.race([matchedAsset, completedCandidates]);
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      max: 100,
    },
  );

  @backgroundMethod()
  async resolveNativeMarketAssetId({
    networkId,
    symbol,
  }: {
    networkId: string;
    symbol?: string;
  }): Promise<string | undefined> {
    const network = networkUtils.getLocalNetworkInfo(networkId);
    if (network?.isTestnet) return undefined;
    const normalizedSymbol = (symbol ?? network?.symbol ?? '')
      .trim()
      .toUpperCase();
    if (!networkId || !normalizedSymbol) return undefined;
    return this._resolveNativeMarketAssetId(networkId, normalizedSymbol);
  }

  @backgroundMethod()
  async getCanonicalNativeWatchlistNetworkId({
    assetId,
  }: {
    assetId: string;
  }): Promise<string | undefined> {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) return undefined;
    const detail =
      await this._fetchMarketAssetNativeVariants(normalizedAssetId);
    if (
      detail.selectedVariant?.isNative &&
      detail.selectedVariant.networkId.trim()
    ) {
      return detail.selectedVariant.networkId;
    }
    if (
      detail.totalVariantCount === 1 &&
      detail.variants[0]?.networkId.trim()
    ) {
      return detail.variants[0].networkId;
    }
    return undefined;
  }

  async resolveSearchTokenAssets(tokens: IMarketSearchV2Token[]) {
    return Promise.all(
      tokens.map(async (token) => {
        if (!token.isNative || token.assetId || token.stock || token.stockId) {
          return token;
        }
        return createTimeoutPromise({
          timeout: SEARCH_ASSET_RESOLUTION_TIMEOUT_MS,
          timeoutResult: token,
          asyncFunc: async () => {
            try {
              const assetId = await this._resolveNativeMarketAssetId(
                token.network,
                token.symbol.trim().toUpperCase(),
              );
              return assetId ? { ...token, assetId } : token;
            } catch {
              // Optional metadata must not prevent searching or navigation.
              return token;
            }
          },
        });
      }),
    );
  }

  @backgroundMethod()
  async fetchMarketAssetList({
    currency = 'usd',
    type = 'top_coins',
    page = 1,
    limit = 100,
    autoHandleError,
  }: {
    currency?: string;
    type?: string;
    page?: number;
    limit?: number;
    autoHandleError?: boolean;
  } = {}) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        code?: number;
        data: IMarketAssetListData;
      }>('/utility/v1/market/asset/list', {
        params: { currency, type, page, limit },
        ...(autoHandleError === false ? { autoHandleError: false } : {}),
      });
      if (
        autoHandleError === false &&
        ((response.data.code !== undefined && response.data.code !== 0) ||
          !response.data.data)
      )
        throw new OneKeyLocalError('Market asset list request failed');
      return response.data.data;
    } catch (error) {
      if (autoHandleError === false) errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async fetchMarketAssetDetail(params: IMarketAssetDetailParams) {
    const currency = params.currency ?? 'usd';
    const cacheKey = buildMarketAssetDetailCacheKey({ ...params, currency });
    const cached = this.marketAssetDetailCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const inFlightKey = `${cacheKey}|${
      params.autoHandleError === false ? 'silent' : 'default'
    }`;
    return shareAsyncRead(this.marketAssetDetailInFlight, inFlightKey, () =>
      this.requestMarketAssetDetail(params),
    );
  }

  private rememberMarketAssetDetail(
    params: { assetId: string; variantId?: string; currency: string },
    data: IMarketAssetDetailData,
  ) {
    const now = Date.now();
    for (const [key, entry] of this.marketAssetDetailCache) {
      if (entry.expiresAt <= now) this.marketAssetDetailCache.delete(key);
    }
    const entry = { expiresAt: now + MARKET_ASSET_DETAIL_REUSE_MS, data };
    this.marketAssetDetailCache.set(
      buildMarketAssetDetailCacheKey(params),
      entry,
    );
    // A default lookup also answers the follow-up request that pins the
    // variant the server selected.
    const selectedVariantId = data?.selectedVariant?.variantId;
    if (!params.variantId && selectedVariantId) {
      this.marketAssetDetailCache.set(
        buildMarketAssetDetailCacheKey({
          ...params,
          variantId: selectedVariantId,
        }),
        entry,
      );
    }
  }

  async fetchMarketAssetDetailForWatchlistQuote(assetId: string) {
    const params = { assetId, currency: 'usd', autoHandleError: false };
    if (!platformEnv.isNativeIOS) {
      return this.fetchMarketAssetDetail(params);
    }

    const options = { transitional: { clarifyTimeoutError: true } };
    try {
      return await this.requestMarketAssetDetail(params, options);
    } catch (error) {
      if (
        !isAxiosError(error) ||
        error.code !== AxiosError.ETIMEDOUT ||
        error.response ||
        error.config?.signal?.aborted
      ) {
        throw error;
      }
    }

    // Use one deadline across the retry's transport and any adapter fallback.
    const controller = new AbortController();
    const deadline = setTimeout(
      () => controller.abort(),
      WATCHLIST_QUOTE_RETRY_TIMEOUT_MS,
    );
    try {
      return await this.requestMarketAssetDetail(params, {
        ...options,
        timeout: WATCHLIST_QUOTE_RETRY_TIMEOUT_MS,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(deadline);
    }
  }

  private async requestMarketAssetDetail(
    {
      assetId,
      variantId,
      currency = 'usd',
      autoHandleError,
    }: IMarketAssetDetailParams,
    options?: Pick<AxiosRequestConfig, 'signal' | 'timeout' | 'transitional'>,
  ) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        code?: number;
        data: IMarketAssetDetailData;
      }>('/utility/v1/market/asset/detail', {
        ...options,
        params: {
          assetId,
          variantId,
          currency,
        },
        ...(autoHandleError === false ? { autoHandleError: false } : {}),
      });
      const isValidResponse =
        (response.data.code === undefined || response.data.code === 0) &&
        Boolean(response.data.data);
      if (autoHandleError === false && !isValidResponse) {
        throw new OneKeyLocalError('Market asset detail request failed');
      }
      if (isValidResponse) {
        this.rememberMarketAssetDetail(
          { assetId, variantId, currency },
          response.data.data,
        );
      }
      return response.data.data;
    } catch (error) {
      if (autoHandleError === false) {
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  @backgroundMethod()
  async fetchMarketAssetKline({
    assetId,
    interval,
    timeFrom,
    timeTo,
    currency = 'usd',
    autoHandleError,
  }: {
    assetId: string;
    interval: string;
    timeFrom?: number;
    timeTo?: number;
    currency?: string;
    autoHandleError?: boolean;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: IMarketAssetKLineData;
    }>('/utility/v1/market/asset/kline', {
      params: {
        assetId,
        interval: normalizeMarketApiKLineInterval(interval),
        timeFrom,
        timeTo,
        currency,
      },
      ...(autoHandleError === false ? { autoHandleError: false } : {}),
    });
    return response.data.data;
  }

  @backgroundMethod()
  async fetchCategory(
    category: string,
    coingeckoIds: string[],
    sparkline = false,
  ) {
    const requestParams: {
      category: string;
      sparkline: boolean;
      ids?: string;
      sparklinePoints?: number;
    } = {
      category,
      sparkline,
    };
    if (requestParams.sparkline) {
      requestParams.sparklinePoints = 100;
    }
    if (coingeckoIds.length) {
      requestParams.ids = encodeURI(coingeckoIds.join(','));
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: IMarketToken[];
    }>('/utility/v1/market/tokens', {
      params: requestParams,
      paramsSerializer: (params) => {
        const urlSearchParams = new URLSearchParams(params);
        return urlSearchParams.toString();
      },
    });
    const { data } = response.data;
    return data;
  }

  @backgroundMethod()
  async fetchMarketTokenDetail(
    coingeckoId: string,
    explorerPlatforms = true,
    requestCurrency?: string,
  ) {
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: IMarketTokenDetail;
    }>('/utility/v1/market/detail', {
      params: {
        id: coingeckoId,
        explorer_platforms: explorerPlatforms,
      },
      ...(requestCurrency
        ? { headers: { 'x-onekey-request-currency': requestCurrency } }
        : {}),
    });
    const { data } = response.data;
    if (data.tickers) {
      const buildId = generateLocalIndexedIdFunc();
      data.tickers.forEach((ticker, index) => {
        ticker.localId = buildId(index);
      });
    }
    return data;
  }

  @backgroundMethod()
  async fetchPools(detailPlatforms: IMarketDetailPlatform) {
    const keys = Object.keys(detailPlatforms);
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    try {
      const poolsData = await promiseAllSettledEnhanced(
        keys.map((key) => () => {
          const { contract_address: contractAddress, coingeckoNetworkId } =
            detailPlatforms[key];
          if (contractAddress && coingeckoNetworkId) {
            return client.get<{
              data: IMarketDetailPool[];
            }>('/utility/v1/market/pools', {
              params: {
                query: contractAddress,
                network: coingeckoNetworkId,
              },
            });
          }
          return Promise.resolve({ data: { data: [] as IMarketDetailPool[] } });
        }),
        { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
      );
      const buildId = generateLocalIndexedIdFunc();
      return keys
        .map((key, index) => ({
          ...detailPlatforms[key],
          data: poolsData[index]?.data?.data ?? [],
        }))
        .filter((i) => i.data.length)
        .map((i, index) => ({
          ...i,
          localId: buildId(index),
        }));
    } catch (error) {
      console.error('fetchPools error', error);
      return [];
    }
  }

  @backgroundMethod()
  async fetchTokenChart(
    coingeckoId: string | undefined,
    days: string,
    options?: {
      autoHandleError?: boolean;
      networkId?: string;
      requestCurrency?: string;
      tokenAddress?: string;
    },
  ) {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data: IMarketTokenChart;
      }>('/utility/v1/market/token/chart', {
        params: {
          coingeckoId,
          days,
          networkId: options?.networkId,
          points:
            !platformEnv.isNative || platformEnv.isNativeIOSPad ? 500 : 200,
          tokenAddress: options?.tokenAddress,
        },
        ...(options?.autoHandleError === false
          ? { autoHandleError: false }
          : {}),
        ...(options?.requestCurrency
          ? {
              headers: {
                'x-onekey-request-currency': options.requestCurrency,
              },
            }
          : {}),
      });
      const { data } = response.data;
      return data;
    } catch (error) {
      if (options?.autoHandleError === false)
        errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async searchToken(query: string) {
    if (isWalletSecretSearchInput(query)) {
      return [];
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      data: string[];
    }>('/utility/v1/market/search', {
      params: {
        query,
      },
    });
    const { data } = response.data;
    if (data.length) {
      return this.fetchCategory('all', data, false);
    }
    return [];
  }

  @backgroundMethod()
  async searchV2Token(
    query: string,
    options?: {
      autoHandleError?: boolean;
      resolveNativeAssetId?: boolean;
      // For a token's own contract address that code supplies, never for
      // typed text.
      allowHex64Query?: boolean;
    },
  ) {
    if (
      isWalletSecretSearchInput(query, {
        allowHex64: options?.allowHex64Query,
      })
    ) {
      return [];
    }
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        data: IMarketSearchV2Token[];
      }>('/utility/v2/market/search', {
        params: { query },
        headers: { 'x-onekey-request-currency': 'usd' },
        ...(options?.autoHandleError === false
          ? { autoHandleError: false }
          : {}),
      });
      const { data } = response.data;
      if (!Array.isArray(data) || !data.length) return [];
      const tokens = filterMarketSearchTokens(data);
      return options?.resolveNativeAssetId === false
        ? tokens
        : await this.resolveSearchTokenAssets(tokens);
    } catch (error) {
      if (options?.autoHandleError === false)
        errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  async buildMarketWatchListSyncItems(_: {
    watchList: IMarketWatchListItem[];
    isDeleted?: boolean;
  }): Promise<IDBCloudSyncItem[]> {
    throw new OneKeyLocalError(
      'MarketWatchList is deprecated, use ServiceMarketV2 instead',
    );
    // const syncManagers = this.backgroundApi.servicePrimeCloudSync.syncManagers;
    // const now = await this.backgroundApi.servicePrimeCloudSync.timeNow();
    // const syncCredential =
    //   await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();

    // const syncItems = (
    //   await Promise.all(
    //     watchList.map(async (watchListItem) => {
    //       return syncManagers.marketWatchList.buildSyncItemByDBQuery({
    //         syncCredential,
    //         dbRecord: watchListItem,
    //         dataTime: now,
    //         isDeleted,
    //       });
    //     }),
    //   )
    // ).filter(Boolean);
    // return syncItems;
  }

  async withMarketWatchListCloudSync({
    fn,
    watchList,
    isDeleted,
    skipSaveLocalSyncItem,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    skipEventEmit,
  }: {
    fn: () => Promise<void>;
    watchList: IMarketWatchListItem[];
    isDeleted: boolean;
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
  }) {
    let syncItems: IDBCloudSyncItem[] = [];
    if (!skipSaveLocalSyncItem) {
      syncItems = await this.buildMarketWatchListSyncItems({
        watchList,
        isDeleted,
      });
    }
    await this.backgroundApi.localDb.addAndUpdateFreshSyncItems({
      items: syncItems,
      fn,
    });
  }

  @backgroundMethod()
  async addMarketWatchList({
    watchList,
    skipSaveLocalSyncItem,
    skipEventEmit,
  }: {
    watchList: IMarketWatchListItem[];
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
  }) {
    const currentData =
      await this.backgroundApi.simpleDb.marketWatchList.getRawData();
    // eslint-disable-next-line no-param-reassign
    watchList = sortUtils.fillingSaveItemsSortIndex({
      oldList: currentData?.data ?? [],
      saveItems: watchList,
    });
    return this.withMarketWatchListCloudSync({
      watchList,
      isDeleted: false,
      skipSaveLocalSyncItem,
      skipEventEmit,
      fn: () =>
        this.backgroundApi.simpleDb.marketWatchList.addMarketWatchList({
          watchList,
        }),
    });
  }

  @backgroundMethod()
  async removeMarketWatchList({
    watchList,
    skipSaveLocalSyncItem,
    skipEventEmit,
  }: {
    watchList: IMarketWatchListItem[];
    skipSaveLocalSyncItem?: boolean;
    skipEventEmit?: boolean;
  }) {
    return this.withMarketWatchListCloudSync({
      watchList,
      isDeleted: true,
      skipSaveLocalSyncItem,
      skipEventEmit,
      fn: () =>
        this.backgroundApi.simpleDb.marketWatchList.removeMarketWatchList({
          coingeckoIds: watchList.map((i) => i.coingeckoId),
        }),
    });
  }

  @backgroundMethod()
  async getMarketWatchList() {
    return this.backgroundApi.simpleDb.marketWatchList.getMarketWatchList();
  }
}

export default ServiceMarket;
