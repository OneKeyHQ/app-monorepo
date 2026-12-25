import { CanceledError, isCancel } from 'axios';
import BigNumber from 'bignumber.js';
import { debounce, isNil, uniq, uniqBy } from 'lodash';

import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { AGGREGATE_TOKEN_MOCK_NETWORK_ID } from '@onekeyhq/shared/src/consts/networkConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { aggregateHomeTokenGroups } from '@onekeyhq/shared/src/utils/buildMergedAllNetworkSnapshot';
import { LRUCache, memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import perfUtils, {
  EPerformanceTimerLogNames,
} from '@onekeyhq/shared/src/utils/debug/perfUtils';
import deriveTypeCollapseUtils from '@onekeyhq/shared/src/utils/deriveTypeCollapseUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  PROMISE_CONCURRENCY_LIMIT,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import { applySharedBalanceExclusionToTokenGroups } from '@onekeyhq/shared/src/utils/sharedBalanceUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { filterTokenSelectorTokenDataByDappTokenFilterParams } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import {
  buildAggregateTokenListMapKeyForTokenList,
  buildAggregateTokenMapKeyForAggregateConfig,
  buildTokenSearchKeywordQueries,
  filterAccountTokenListByLimit,
  findTokenKeysMissingFromMap,
  getEmptyTokenData,
  getMergedDeriveTokenData,
  getMergedTokenData,
  mergeTokenMetadataWithCustomDataBatchSync,
  mergeTokenMetadataWithCustomDataSync,
  normalizeTokenSearchResults,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  getCommonTokenGroupsCurrency,
  sumTokenGroupsFiatValueIgnoringUnavailable,
} from '@onekeyhq/shared/src/utils/tokenValueUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type {
  IBinancePreOrderParams,
  IBinancePreOrderResponse,
  IBinanceSupportedAssets,
} from '@onekeyhq/shared/types/exchange';
import type {
  IAccountToken,
  IAccountTokensCacheScope,
  ICachedAccountTokens,
  IFetchAccountTokensParams,
  IFetchAccountTokensResp,
  IFetchTokenDetailBatchParams,
  IFetchTokenDetailBatchResp,
  IFetchTokenDetailItem,
  IFetchTokenDetailParams,
  IHomeSingleNetworkIngestOptions,
  IHomeTokenRequest,
  IHomeTokenRequestInvalidation,
  ISearchTokensParams,
  IToken,
  ITokenData,
  ITokenFiat,
} from '@onekeyhq/shared/types/token';

import {
  currencyPersistAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { buildHomeTokenListCacheIngestRound } from '../states/jotai/contexts/tokenList/cellsPure/buildHomeTokenListCacheIngestRound';
import {
  AccountTokensSnapshotCache,
  copyAccountTokenGroup,
} from '../utils/accountTokensSnapshotCache';
import { homeTokenRequestRegistry } from '../utils/homeTokenRequestRegistry';
import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';
import { vaultFactory } from '../vaults/factory';
import { getVaultSettings } from '../vaults/settings';

import ServiceBase from './ServiceBase';

import type { IDBAccount } from '../dbs/local/types';
import type {
  IAccountTokenListCache,
  ISimpleDBLocalTokens,
} from '../dbs/simple/entity/SimpleDbEntityLocalTokens';
import type { IRiskTokenManagementDBStruct } from '../dbs/simple/entity/SimpleDbEntityRiskTokenManagement';
import type { EJotaiContextStoreNames } from '../states/jotai/atoms';
import type { IAccountDeriveInfo, IAccountDeriveTypes } from '../vaults/types';

export type IDeriveTypesCollapseState =
  | { collapsed: false }
  | {
      collapsed: true;
      // The default address type's account: the one every entry point uses
      // while collapsed.
      defaultNetworkAccount: {
        account: INetworkAccount;
        deriveInfo: IAccountDeriveInfo;
        deriveType: IAccountDeriveTypes;
      };
    };

type IFetchAccountTokensController = {
  controller: AbortController;
  flag?: string;
  homeRequest?: IHomeTokenRequest;
  isAllNetworks?: boolean;
};

type IAbortFetchAccountTokensOptions = {
  // Requests carrying one of these flags survive.
  excludedFlags?: string[];
  // Only requests carrying one of these flags are aborted.
  includedFlags?: string[];
  // Only requests issued with this `isAllNetworks` value are aborted.
  isAllNetworks?: boolean;
};

function shouldKeepFetchAccountTokensController(
  item: IFetchAccountTokensController,
  options?: IAbortFetchAccountTokensOptions,
): boolean {
  if (item.flag && options?.excludedFlags?.includes(item.flag)) {
    return true;
  }
  const includedFlags = options?.includedFlags ?? [];
  if (
    includedFlags.length > 0 &&
    (!item.flag || !includedFlags.includes(item.flag))
  ) {
    return true;
  }
  if (
    options?.isAllNetworks !== undefined &&
    !!item.isAllNetworks !== options.isAllNetworks
  ) {
    return true;
  }
  return false;
}

const TOKEN_INFO_TTL = timerUtils.getTimeDurationMs({ minute: 3 });
const TOKEN_INFO_MAX = 10;

function tokenInfoKey(params: {
  networkId: string;
  tokenAddress: string;
  requestCurrency?: string;
}) {
  return `${params.networkId}:${params.tokenAddress}:${params.requestCurrency ?? ''}`;
}

@backgroundClass()
class ServiceToken extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
    // Drop memoized token info / unblocked / blocked / exchange-supported
    // assets caches under critical memory pressure. These cumulatively
    // pin sizeable token-metadata structures that are cheap to refetch.
    appEventBus.on(EAppEventBusNames.MemoryPressureWarning, (event) => {
      if (event.level !== 'critical') return;
      this.fetchTokenInfoOnlyMemo.clear();
      this.tokenQuotes.clear();
      this.getUnblockedTokensMemo.clear();
      this.getBlockedTokensMemo.clear();
      this.accountTokensSnapshotCache.clear();
      void this._getBinanceSupportedAssetsMemo.clear();
    });
  }

  _fetchAccountTokensControllers: IFetchAccountTokensController[] = [];

  _searchTokensControllers: AbortController[] = [];

  private accountTokensSnapshotCache = new AccountTokensSnapshotCache();

  private homeTokenContext:
    | {
        homeRequest: IHomeTokenRequest;
        data: ReturnType<ServiceToken['loadHomeTokenContext']>;
      }
    | undefined;

  private async loadHomeTokenContext(homeRequest: IHomeTokenRequest) {
    const [customTokensRawData, riskTokenManagementRawData, config] =
      await Promise.all([
        this.backgroundApi.simpleDb.customTokens.getRawData(),
        this.backgroundApi.simpleDb.riskTokenManagement.getRawData(),
        this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenConfigSnapshot(),
      ]);
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    let aggregateTokenConfigMap = config.aggregateTokenConfigMap;
    if (!aggregateTokenConfigMap) {
      await this.backgroundApi.serviceSetting.syncWalletConfig();
      homeTokenRequestRegistry.assertCurrent(homeRequest);
      aggregateTokenConfigMap = (
        await this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenConfigSnapshot()
      ).aggregateTokenConfigMap;
    } else {
      void this.backgroundApi.serviceSetting
        .syncWalletConfigIfNeeded()
        .catch(() => undefined);
    }
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const aggregateTokenInfo =
      await this.backgroundApi.serviceToken.getAllAggregateTokenInfo();
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    return {
      customTokensRawData: customTokensRawData ?? undefined,
      blockedTokensRawData: riskTokenManagementRawData?.blockedTokens ?? {},
      unblockedTokensRawData: riskTokenManagementRawData?.unblockedTokens ?? {},
      aggregateTokenConfigMap,
      aggregateTokenInfo,
    };
  }

  private getHomeTokenContext(homeRequest: IHomeTokenRequest) {
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const current = this.homeTokenContext;
    if (
      current?.homeRequest.mainRuntimeId === homeRequest.mainRuntimeId &&
      current.homeRequest.generation === homeRequest.generation &&
      current.homeRequest.ownerKey === homeRequest.ownerKey
    ) {
      return current.data;
    }
    const data = this.loadHomeTokenContext(homeRequest);
    const entry = { homeRequest, data };
    this.homeTokenContext = entry;
    // Concurrent callers share one load, but a transient failure must not
    // poison the rest of this generation: evict it so the next caller retries.
    void data.catch(() => {
      if (this.homeTokenContext === entry) {
        this.homeTokenContext = undefined;
      }
    });
    return data;
  }

  @backgroundMethod()
  public async prepareHomeTokenRequest(homeRequest: IHomeTokenRequest) {
    this.claimHomeTokenRequest(homeRequest);
    await this.getHomeTokenContext(homeRequest);
    homeTokenRequestRegistry.assertCurrent(homeRequest);
  }

  private discardStaleHomeRequests() {
    if (
      this.homeTokenContext &&
      !homeTokenRequestRegistry.isCurrent(this.homeTokenContext.homeRequest)
    ) {
      this.homeTokenContext = undefined;
    }
    this._fetchAccountTokensControllers =
      this._fetchAccountTokensControllers.filter((item) => {
        if (
          item.homeRequest &&
          !homeTokenRequestRegistry.isCurrent(item.homeRequest)
        ) {
          item.controller.abort();
          return false;
        }
        return true;
      });
    // Completed responses are already keyed by account/network. Keep their
    // pending persistence batch when retiring in-flight work for the UI.
  }

  @backgroundMethod()
  public async invalidateHomeTokenRequests(
    request: IHomeTokenRequestInvalidation,
  ) {
    homeTokenRequestRegistry.invalidate(request);
    this.backgroundApi.serviceTokenViewModel.retireHomeTokenRounds(request);
    this.discardStaleHomeRequests();
  }

  @backgroundMethod()
  public async cancelHomeTokenRequest(request: IHomeTokenRequest) {
    const wasCurrent = homeTokenRequestRegistry.isCurrent(request);
    homeTokenRequestRegistry.cancel(request);
    if (wasCurrent)
      this.backgroundApi.serviceTokenViewModel.retireHomeTokenRounds(request);
    this.discardStaleHomeRequests();
  }

  private claimHomeTokenRequest(request: IHomeTokenRequest | undefined) {
    homeTokenRequestRegistry.claim(request);
    if (request)
      this.backgroundApi.serviceTokenViewModel.alignHomeTokenRequest(request);
    this.discardStaleHomeRequests();
  }

  @backgroundMethod()
  public async abortSearchTokens() {
    this._searchTokensControllers.forEach((controller) => controller.abort());
    this._searchTokensControllers = [];
  }

  @backgroundMethod()
  public async abortFetchAccountTokens(
    options?: IAbortFetchAccountTokensOptions,
  ) {
    const nextControllers: IFetchAccountTokensController[] = [];

    this._fetchAccountTokensControllers.forEach((item) => {
      if (shouldKeepFetchAccountTokensController(item, options)) {
        nextControllers.push(item);
        return;
      }
      item.controller.abort();
    });
    this._fetchAccountTokensControllers = nextControllers;
  }

  private removeFetchAccountTokensController(controller: AbortController) {
    this._fetchAccountTokensControllers =
      this._fetchAccountTokensControllers.filter(
        (item) => item.controller !== controller,
      );
  }

  localAccountTokensCache: IAccountTokenListCache = {
    tokenList: {},
    smallBalanceTokenList: {},
    riskyTokenList: {},
    tokenListValue: {},
    tokenListMap: {},
    tokenListCurrency: {},
    tokenListHasAssets: {},
  };

  // Batches of `localAccountTokensCache` being written: no longer pending, not
  // yet in storage.
  private localAccountTokensFlushing = new Set<IAccountTokenListCache>();

  private homeLocalAccountTokensCache: IAccountTokenListCache | undefined;

  // Home batches being written: no longer pending, not yet in storage. A slow
  // write can still be running when the next batch starts its own.
  private homeLocalAccountTokensFlushing = new Set<IAccountTokenListCache>();

  // Returns `null` when the rate is missing or unusable so callers can skip
  // conversion and tag entries with the source currency instead — the cache
  // would otherwise be tagged 'usd' but hold values in the request currency.
  private async resolveCurrencyRate(
    currency: string,
  ): Promise<BigNumber | null> {
    if (currency === USD_CURRENCY_ID) return new BigNumber(1);
    const { currencyMap } = await currencyPersistAtom.get();
    const rateItem = currencyMap[currency];
    if (!rateItem) return null;
    const rate = new BigNumber(rateItem.value);
    if (!rate.isFinite() || rate.isZero()) return null;
    return rate;
  }

  // price24h is a percentage and is left untouched.
  private convertFiatToCurrency(
    fiat: ITokenFiat,
    rate: BigNumber,
    targetCurrency: string,
  ): void {
    if (!rate.eq(1)) {
      if (fiat.fiatValue) {
        fiat.fiatValue = new BigNumber(fiat.fiatValue).div(rate).toFixed();
      }
      if (fiat.frozenBalanceFiatValue) {
        fiat.frozenBalanceFiatValue = new BigNumber(fiat.frozenBalanceFiatValue)
          .div(rate)
          .toFixed();
      }
      if (fiat.totalBalanceFiatValue) {
        fiat.totalBalanceFiatValue = new BigNumber(fiat.totalBalanceFiatValue)
          .div(rate)
          .toFixed();
      }
      // `price` is typed as number but the API can deliver it as a numeric
      // string, so a `typeof === 'number'` guard silently skips it — leaving
      // price in the request currency while the render layer still converts
      // USD -> display currency, double-applying the rate (CNY price ends up
      // ~rate^2 off). Guard on truthiness like the fiat fields above.
      if (fiat.price) {
        const priceBn = new BigNumber(fiat.price);
        if (priceBn.isFinite()) {
          fiat.price = priceBn.div(rate).toNumber();
        }
      }
    }
    fiat.currency = targetCurrency;
  }

  // Returns the currency the response was actually normalized to. When the
  // rate for `requestCurrency` is missing/invalid, values stay in the source
  // currency — callers MUST use the return value as the cache tag, otherwise
  // the cache claims USD basis while holding non-USD values.
  private async normalizeTokensRespToUsd(
    data: IFetchAccountTokensResp,
    requestCurrency: string,
  ): Promise<string> {
    const rate = await this.resolveCurrencyRate(requestCurrency);
    const resolvedCurrency = rate ? USD_CURRENCY_ID : requestCurrency;
    const effectiveRate = rate ?? new BigNumber(1);

    const visitFiat = (fiat: ITokenFiat): void =>
      this.convertFiatToCurrency(fiat, effectiveRate, resolvedCurrency);
    const visitTokenData = (td: ITokenData | undefined): void => {
      if (!td) return;
      Object.values(td.map ?? {}).forEach(visitFiat);
      if (!effectiveRate.eq(1) && td.fiatValue) {
        td.fiatValue = new BigNumber(td.fiatValue).div(effectiveRate).toFixed();
      }
      td.currency = resolvedCurrency;
    };

    visitTokenData(data.tokens);
    visitTokenData(data.smallBalanceTokens);
    visitTokenData(data.riskTokens);
    visitTokenData(data.allTokens);
    if (data.aggregateTokenMap) {
      Object.values(data.aggregateTokenMap).forEach(visitFiat);
    }
    return resolvedCurrency;
  }

  @backgroundMethod()
  public async fetchAccountTokens(
    params: IFetchAccountTokensParams & {
      mergeTokens?: boolean;
      dbAccount?: IDBAccount;
      expectedAccountAddress?: string;
    },
  ): Promise<IFetchAccountTokensResp> {
    return this.fetchAccountTokensWithRequest(params);
  }

  private async fetchAccountTokensWithRequest(
    params: Parameters<ServiceToken['fetchAccountTokens']>[0],
    skipHomeTokenCatalogUpdate = false,
  ): Promise<IFetchAccountTokensResp> {
    this.claimHomeTokenRequest(params.homeRequest);
    const controller = new AbortController();
    this._fetchAccountTokensControllers.push({
      controller,
      flag: params.flag,
      homeRequest: params.homeRequest,
      isAllNetworks: !!params.isAllNetworks,
    });
    if (
      params.mergeDeriveAddressData &&
      params.indexedAccountId &&
      !params.isAllNetworks
    ) {
      try {
        return await this.fetchMergedDeriveAccountTokensInBg(
          params,
          controller,
        );
      } finally {
        this.removeFetchAccountTokensController(controller);
      }
    }
    const cacheRequest =
      params.flag === 'home-token-list' ||
      params.flag === 'dust-sweep' ||
      params.isManualRefresh
        ? this.accountTokensSnapshotCache.begin(params, params.isManualRefresh)
        : undefined;
    try {
      return await this.fetchAccountTokensInternal(
        params,
        controller,
        cacheRequest,
        skipHomeTokenCatalogUpdate,
      );
    } finally {
      if (cacheRequest) this.accountTokensSnapshotCache.finish(cacheRequest);
      this.removeFetchAccountTokensController(controller);
    }
  }

  private async fetchMergedDeriveAccountTokensInBg(
    params: IFetchAccountTokensParams & {
      mergeTokens?: boolean;
      dbAccount?: IDBAccount;
    },
    controller: AbortController,
  ): Promise<IFetchAccountTokensResp> {
    const {
      accountId,
      networkId,
      indexedAccountId = '',
      homeRequest,
      homeIngest,
      mergeDeriveAddressData: _mergeDeriveAddressData,
      ...rest
    } = params;
    const throwIfRequestAborted = () => {
      homeTokenRequestRegistry.assertCurrent(homeRequest);
      if (controller.signal.aborted) {
        throw new CanceledError('fetchAccountTokens canceled');
      }
    };
    throwIfRequestAborted();
    const { networkAccounts } =
      await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
        {
          networkId,
          indexedAccountId,
          excludeEmptyAccount: true,
        },
      );
    throwIfRequestAborted();

    const resp = await Promise.all(
      networkAccounts.map((networkAccount) =>
        this.fetchAccountTokensWithRequest(
          {
            ...rest,
            accountId: networkAccount.account?.id ?? '',
            networkId,
            indexedAccountId,
            homeRequest,
            mergeDeriveAddressData: false,
            homeIngest: undefined,
          },
          true,
        ),
      ),
    );
    throwIfRequestAborted();

    const homePortfolioTotalFiatCurrency = getCommonTokenGroupsCurrency(resp);

    const {
      tokenList,
      smallBalanceTokenList,
      riskyTokenList,
      tokenListMap,
      smallBalanceTokenListMap,
      riskyTokenListMap,
      allTokenList,
    } = getMergedDeriveTokenData({
      data: resp,
      mergeDeriveAssetsEnabled: true,
    });

    if (
      params.saveToLocal &&
      params.flag === 'home-token-list' &&
      allTokenList.tokens.length
    ) {
      void this.updateLocalTokens({ networkId, tokens: allTokenList.tokens });
    }

    const homeAccountWorth: Record<string, string> = {};
    let portfolioTotal = new BigNumber(0);
    for (const item of resp) {
      const worth = sumTokenGroupsFiatValueIgnoringUnavailable(item);
      if (item.accountId && item.networkId) {
        const key = accountUtils.buildAccountValueKey({
          accountId: item.accountId,
          networkId: item.networkId,
        });
        homeAccountWorth[key] = worth;
      }
      if (homePortfolioTotalFiatCurrency) {
        portfolioTotal = portfolioTotal.plus(worth);
      }
    }
    const homePortfolioTotalFiat = homePortfolioTotalFiatCurrency
      ? portfolioTotal.toFixed()
      : undefined;

    const hasVmIngest = Boolean(
      homeIngest &&
      this.backgroundApi.serviceTokenViewModel &&
      'ingestRound' in this.backgroundApi.serviceTokenViewModel,
    );
    if (homeIngest && hasVmIngest) {
      let resolvedHomeDefaultTokenMap = homeIngest.homeDefaultTokenMap;
      if (
        !resolvedHomeDefaultTokenMap &&
        this.backgroundApi.simpleDb?.aggregateToken &&
        'getHomeDefaultTokenMap' in this.backgroundApi.simpleDb.aggregateToken
      ) {
        resolvedHomeDefaultTokenMap =
          await this.backgroundApi.simpleDb.aggregateToken.getHomeDefaultTokenMap();
      }
      let resolvedCustomTokens = homeIngest.customTokens;
      if (
        (!resolvedCustomTokens || resolvedCustomTokens.length === 0) &&
        this.backgroundApi.serviceCustomToken &&
        'getCustomTokensBatch' in this.backgroundApi.serviceCustomToken
      ) {
        resolvedCustomTokens =
          await this.backgroundApi.serviceCustomToken.getCustomTokensBatch({
            pairs: [
              ...networkAccounts.map((na) => ({
                accountId: na.account?.id ?? '',
                networkId,
              })),
              {
                accountId: indexedAccountId || accountId,
                accountXpubOrAddress: indexedAccountId || accountId,
                networkId: AGGREGATE_TOKEN_MOCK_NETWORK_ID,
              },
            ],
          });
      }
      throwIfRequestAborted();
      await this.backgroundApi.serviceTokenViewModel.ingestRound({
        homeRequest,
        ownerKey: homeIngest.ownerKey,
        orderedTokens: tokenList.tokens,
        smallBalanceTokens: smallBalanceTokenList.smallBalanceTokens,
        tokenListMap: {
          ...tokenListMap,
          ...smallBalanceTokenListMap,
        },
        aggregateTokensMap: {},
        ownedAggregateTokenListMap: {},
        smallBalanceFiatValue: smallBalanceTokenList.fiatValue ?? '0',
        storeData: {
          storeName: homeIngest.storeName as unknown as EJotaiContextStoreNames,
        },
        keepDefault: homeIngest.keepDefault,
        homeDefaultTokenMap: resolvedHomeDefaultTokenMap,
        customTokens: resolvedCustomTokens,
        riskyTokens: riskyTokenList.riskyTokens,
        riskyMap: riskyTokenListMap,
        accountId: homeIngest.settledAccountId ?? accountId,
        networkId,
        rawKeys: allTokenList.keys,
        source: 'single',
      });
    }

    if (homeIngest?.omitResponseTokenLists && hasVmIngest) {
      return {
        ...getEmptyTokenData(),
        accountId,
        networkId,
        homeIngested: true,
        homeAccountWorth,
        homeCreateAtNetworkWorth: '0',
        homePortfolioTotalFiat,
        homePortfolioTotalFiatCurrency,
      };
    }

    return {
      ...getEmptyTokenData(),
      accountId,
      networkId,
      homeIngested: hasVmIngest,
      homeAccountWorth,
      homeCreateAtNetworkWorth: '0',
      homePortfolioTotalFiat,
      homePortfolioTotalFiatCurrency,
      tokens: {
        data: tokenList.tokens,
        keys: tokenList.keys,
        fiatValue: tokenList.fiatValue,
        map: tokenListMap,
        currency: homePortfolioTotalFiatCurrency,
      },
      smallBalanceTokens: {
        data: smallBalanceTokenList.smallBalanceTokens,
        keys: smallBalanceTokenList.keys,
        fiatValue: smallBalanceTokenList.fiatValue,
        map: smallBalanceTokenListMap,
        currency: homePortfolioTotalFiatCurrency,
      },
      riskTokens: {
        data: riskyTokenList.riskyTokens,
        keys: riskyTokenList.keys,
        fiatValue: riskyTokenList.fiatValue,
        map: riskyTokenListMap,
        currency: homePortfolioTotalFiatCurrency,
      },
    };
  }

  private async fetchAccountTokensInternal(
    params: IFetchAccountTokensParams & {
      mergeTokens?: boolean;
      dbAccount?: IDBAccount;
      expectedAccountAddress?: string;
    },
    controller: AbortController,
    cacheRequest: ReturnType<AccountTokensSnapshotCache['begin']> | undefined,
    skipHomeTokenCatalogUpdate: boolean,
  ): Promise<IFetchAccountTokensResp> {
    const {
      mergeTokens,
      flag,
      accountId,
      indexedAccountId,
      dbAccount,
      expectedAccountAddress,
      isAllNetworks,
      isManualRefresh,
      allNetworksAccountId,
      allNetworksNetworkId,
      saveToLocal,
      saveToLocalLimit = 50,
      customTokensRawData,
      blockedTokensRawData,
      unblockedTokensRawData,
      homeRequest,
      homeIngest,
      mergeDeriveAddressData: _mergeDeriveAddressData,
      ...rest
    } = params;
    const { networkId } = rest;
    const throwIfRequestAborted = () => {
      homeTokenRequestRegistry.assertCurrent(homeRequest);
      if (controller.signal.aborted) {
        throw new CanceledError('fetchAccountTokens canceled');
      }
    };

    throwIfRequestAborted();
    // Taken before any other await so persistence follows request start order.
    const localTokensWriteOrder = saveToLocal
      ? await this.backgroundApi.simpleDb.localTokens.reserveAccountTokenListWriteOrder()
      : undefined;

    // All-network flows must fan out per real network before reaching this
    // method; the wallet API always rejects the all-network mock id, so a
    // direct request with it is a caller bug — drop it before the network layer.
    if (networkUtils.isAllNetwork({ networkId })) {
      if (expectedAccountAddress !== undefined)
        throw new OneKeyLocalError('Token balance requires a concrete network');
      defaultLogger.token.request.fetchAccountTokensBlockedAllNetworkRequest({
        params,
      });
      return {
        ...getEmptyTokenData(),
        networkId,
      };
    }

    const isUrlAccount = accountUtils.isUrlAccountFn({ accountId });

    const currentNetworkId = isUrlAccount
      ? this._currentUrlNetworkId
      : this._currentNetworkId;

    const currentAccountId = isUrlAccount
      ? this._currentUrlAccountId
      : this._currentAccountId;

    if (isAllNetworks && currentNetworkId !== getNetworkIdsMap().onekeyall) {
      if (expectedAccountAddress !== undefined)
        throw new OneKeyLocalError('Token balance request is unavailable');
      return {
        ...getEmptyTokenData(),
        networkId: currentNetworkId,
      };
    }

    const homeContext = homeRequest
      ? await this.getHomeTokenContext(homeRequest)
      : undefined;
    throwIfRequestAborted();
    const customTokensSnapshot =
      homeContext?.customTokensRawData ?? customTokensRawData;
    const accountParams = {
      accountId,
      networkId,
      dbAccount,
      customTokensRawData: customTokensSnapshot,
    };
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub(accountParams),
      this.backgroundApi.serviceAccount.getAccountAddressForApi(accountParams),
    ]);
    throwIfRequestAborted();
    const assertExpectedAddress = (actual: string | undefined) => {
      if (expectedAccountAddress === undefined) return;
      const matches =
        expectedAccountAddress &&
        actual &&
        (networkUtils.isEvmNetwork({ networkId })
          ? actual.toLowerCase() === expectedAccountAddress.toLowerCase()
          : actual === expectedAccountAddress);
      if (!matches) throw new OneKeyLocalError('Token balance account changed');
    };
    const verifyCurrentAddress = async () => {
      if (expectedAccountAddress === undefined) return;
      const actual =
        await this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        });
      assertExpectedAddress(actual);
      throwIfRequestAborted();
    };
    assertExpectedAddress(accountAddress);
    if (expectedAccountAddress !== undefined && dbAccount) {
      await verifyCurrentAddress();
    }
    if (!accountAddress && !xpub) {
      console.log(
        `fetchAccountTokens ERROR: accountAddress and xpub are both empty`,
      );
      defaultLogger.token.request.fetchAccountTokenAccountAddressAndXpubBothEmpty(
        { params, accountAddress, xpub },
      );
      return getEmptyTokenData();
    }

    const accountXpubOrAddress =
      await this.backgroundApi.serviceAccount.buildAccountXpubOrAddress({
        getAccountXpubFn: async () => xpub,
        getAccountAddressFn: async () => accountAddress,
      });
    throwIfRequestAborted();

    /* eslint-disable prefer-const */
    let [
      customTokens,
      hiddenTokens,
      unblockedTokens,
      blockedTokens,
      vaultSettings,
      network,
      aggregateHiddenTokens,
      aggregateCustomTokens,
      allAggregateTokenInfo,
    ] = await Promise.all([
      this.backgroundApi.serviceCustomToken.getCustomTokens({
        ...accountParams,
        accountXpubOrAddress,
      }),
      this.backgroundApi.serviceCustomToken.getHiddenTokens({
        ...accountParams,
        accountXpubOrAddress,
      }),
      this.backgroundApi.serviceToken.getUnblockedTokens({
        networkId,
        unblockedTokensRawData:
          homeContext?.unblockedTokensRawData ?? unblockedTokensRawData,
      }),
      this.backgroundApi.serviceToken.getBlockedTokens({
        networkId,
        blockedTokensRawData:
          homeContext?.blockedTokensRawData ?? blockedTokensRawData,
      }),
      this.backgroundApi.serviceNetwork.getVaultSettings({ networkId }),
      this.backgroundApi.serviceNetwork.getNetworkSafe({ networkId }),
      // get aggregate hidden tokens
      this.backgroundApi.serviceCustomToken.getHiddenTokens({
        accountId: indexedAccountId ?? accountId ?? '',
        accountXpubOrAddress: indexedAccountId ?? accountId,
        networkId: AGGREGATE_TOKEN_MOCK_NETWORK_ID,
        customTokensRawData: customTokensSnapshot,
      }),
      // get aggregate custom tokens
      this.backgroundApi.serviceCustomToken.getCustomTokens({
        accountId: indexedAccountId ?? accountId ?? '',
        accountXpubOrAddress: indexedAccountId ?? accountId,
        networkId: AGGREGATE_TOKEN_MOCK_NETWORK_ID,
        customTokensRawData: customTokensSnapshot,
      }),
      homeContext
        ? Promise.resolve(homeContext.aggregateTokenInfo)
        : this.backgroundApi.serviceToken.getAllAggregateTokenInfo(),
    ]);
    throwIfRequestAborted();
    /* eslint-enable prefer-const */

    if (aggregateCustomTokens?.length > 0) {
      aggregateCustomTokens.forEach((t) => {
        if (allAggregateTokenInfo.allAggregateTokenMap[t.$key]) {
          // @ts-ignore
          customTokens = [
            ...customTokens,
            ...allAggregateTokenInfo.allAggregateTokenMap[t.$key].tokens.filter(
              (token) => token.networkId === networkId,
            ),
          ];
        }
      });
    }

    if (aggregateHiddenTokens?.length > 0) {
      aggregateHiddenTokens.forEach((t) => {
        if (allAggregateTokenInfo.allAggregateTokenMap[t.$key]) {
          // @ts-ignore
          hiddenTokens = [
            ...hiddenTokens,
            ...allAggregateTokenInfo.allAggregateTokenMap[t.$key].tokens.filter(
              (token) => token.networkId === networkId,
            ),
          ];
        }
      });
    }

    rest.contractList = uniq([
      ...(rest.contractList ?? []),
      ...customTokens.map((t) => t.address),
    ]);

    rest.hiddenTokens = uniq(hiddenTokens.map((t) => t.address));

    rest.unblockedTokens = unblockedTokens;
    rest.blockedTokens = blockedTokens;

    // const client = await this.getClient(EServiceEndpointEnum.Wallet);
    // const resp = await client.post<{
    //   data: IFetchAccountTokensResp;
    // }>(
    //   `/wallet/v1/account/token/list?flag=${flag || ''}`,
    //   {
    //     ...rest,
    //     accountAddress,
    //     xpub,
    //     isAllNetwork: isAllNetworks,
    //     isForceRefresh: isManualRefresh,
    //   },
    //   {
    //     signal: controller.signal,
    //     headers:
    //       await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
    //         accountId,
    //       }),
    //   },
    // );
    const vault = await vaultFactory.getVault({
      accountId,
      networkId,
    });
    throwIfRequestAborted();
    const requestCurrency =
      (await settingsPersistAtom.get())?.currencyInfo?.id ?? USD_CURRENCY_ID;
    throwIfRequestAborted();

    const fetchTokenListParams = {
      accountId,
      requestApiParams: {
        ...rest,
        accountAddress,
        xpub,
        isAllNetwork: isAllNetworks,
        isForceRefresh: isManualRefresh,
      },
      flag,
      signal: controller.signal,
      // Pin the server pricing currency at capture time — the axios
      // interceptor would otherwise re-read settings.currencyInfo.id at send
      // time, and a mid-flight currency switch would tag the cache wrongly.
      requestCurrency,
    };
    const resp = await vault.fetchTokenList(fetchTokenListParams);
    throwIfRequestAborted();

    // OK-66042: a row listed in `data` without a `map` entry reaches Home as a
    // "--" price with an empty balance / value column. Log the mismatch at the
    // response boundary so an intermittent server omission is attributable.
    const keysMissingFromMap = findTokenKeysMissingFromMap(resp.data.data);
    if (keysMissingFromMap.length > 0) {
      const groups: Record<string, number> = {};
      for (const item of keysMissingFromMap) {
        groups[item.group] = (groups[item.group] ?? 0) + 1;
      }
      defaultLogger.token.request.fetchAccountTokensMapMissingKeys({
        networkId,
        flag: flag ?? '',
        missingCount: keysMissingFromMap.length,
        groups,
      });
      defaultLogger.token.request.fetchAccountTokensMapMissingSymbols({
        networkId,
        flag: flag ?? '',
        symbols: uniq(keysMissingFromMap.map((item) => item.symbol)).slice(
          0,
          10,
        ),
      });
    }

    const resolvedCurrency = await this.normalizeTokensRespToUsd(
      resp.data.data,
      requestCurrency,
    );
    throwIfRequestAborted();

    let allTokens: ITokenData | undefined;

    resp.data.data.tokens.data = resp.data.data.tokens.data.map((token) => {
      return {
        ...this.mergeTokenMetadataWithCustomDataSync({
          token,
          customTokens,
          networkId,
        }),
        accountId,
        networkId,
        networkName: network?.name,
        mergeAssets: vaultSettings.mergeDeriveAssetsEnabled,
      };
    });

    resp.data.data.riskTokens.data = resp.data.data.riskTokens.data.map(
      (token) => ({
        ...this.mergeTokenMetadataWithCustomDataSync({
          token,
          customTokens,
          networkId,
        }),
        accountId,
        networkId,
        networkName: network?.name,
        mergeAssets: vaultSettings.mergeDeriveAssetsEnabled,
      }),
    );

    resp.data.data.smallBalanceTokens.data =
      resp.data.data.smallBalanceTokens.data.map((token) => {
        return {
          ...this.mergeTokenMetadataWithCustomDataSync({
            token,
            customTokens,
            networkId,
          }),
          accountId,
          networkId,
          networkName: network?.name,
          mergeAssets: vaultSettings.mergeDeriveAssetsEnabled,
        };
      });

    // Explicit custom contracts may still be returned when the wallet-token
    // request excludes dApp tokens. Normalize the complete groups before
    // cache and account-worth consumers see them.
    const tokenSelectorFilterParams = {
      withoutDappToken: rest.withoutDappToken,
      withoutWalletToken: rest.withoutWalletToken,
    };
    resp.data.data.tokens = filterTokenSelectorTokenDataByDappTokenFilterParams(
      {
        tokenData: resp.data.data.tokens,
        tokenSelectorFilterParams,
      },
    );
    resp.data.data.riskTokens =
      filterTokenSelectorTokenDataByDappTokenFilterParams({
        tokenData: resp.data.data.riskTokens,
        tokenSelectorFilterParams,
      });
    resp.data.data.smallBalanceTokens =
      filterTokenSelectorTokenDataByDappTokenFilterParams({
        tokenData: resp.data.data.smallBalanceTokens,
        tokenSelectorFilterParams,
      });
    if (resp.data.data.allTokens) {
      resp.data.data.allTokens =
        filterTokenSelectorTokenDataByDappTokenFilterParams({
          tokenData: resp.data.data.allTokens,
          tokenSelectorFilterParams,
        });
    }

    // Shared-balance groups (OK-63633, Arc native USDC vs ERC-20 0x3600…):
    // resolve ONCE over the FILTERED tokens ∪ smallBalanceTokens which marked
    // rows must be skipped by totals and flag their fiat-map entries. Runs
    // after the selector filters so a marked row whose primary was filtered
    // out is counted once instead of zero times. Rows are never dropped — the
    // ERC-20 interface stays listed / swappable.
    applySharedBalanceExclusionToTokenGroups({
      tokens: resp.data.data.tokens,
      smallBalanceTokens: resp.data.data.smallBalanceTokens,
    });

    if (mergeTokens) {
      const { tokens, riskTokens, smallBalanceTokens } = resp.data.data as any;
      ({ allTokens } = getMergedTokenData({
        tokens,
        riskTokens,
        smallBalanceTokens,
      }));
      if (allTokens) {
        allTokens.data = allTokens.data.map((token) => ({
          ...token,
          accountId,
          networkId,
          networkName: network?.name,
          mergeAssets: vaultSettings.mergeDeriveAssetsEnabled,
        }));
        allTokens.currency = resolvedCurrency;
      }
      resp.data.data.allTokens = allTokens;
    }

    throwIfRequestAborted();
    if (expectedAccountAddress !== undefined) await verifyCurrentAddress();
    if (saveToLocal) {
      let tokenListValue = new BigNumber(0);
      tokenListValue = tokenListValue
        .plus(resp.data.data.tokens.fiatValue ?? '0')
        .plus(resp.data.data.smallBalanceTokens.fiatValue ?? '0');

      const tokenListMap = {
        ...resp.data.data.tokens.map,
        ...resp.data.data.smallBalanceTokens.map,
        ...resp.data.data.riskTokens.map,
      };
      // Read before the lists are capped: a holding beyond the cap counts.
      const hasAssets = deriveTypeCollapseUtils.hasAssetsInTokenListMap({
        tokenListMap,
      });
      const {
        filteredTokenList,
        filteredSmallBalanceTokenList,
        filteredRiskyTokenList,
        filteredTokenListMap,
      } = filterAccountTokenListByLimit({
        tokenList: resp.data.data.tokens.data,
        smallBalanceTokenList: resp.data.data.smallBalanceTokens.data,
        riskyTokenList: resp.data.data.riskTokens.data,
        limit: saveToLocalLimit,
        tokenListMap,
      });

      if (isAllNetworks) {
        const key = accountUtils.buildAccountLocalAssetsKey({
          networkId,
          accountAddress,
          xpub,
        });

        let cache = this.localAccountTokensCache;
        if (homeRequest) {
          this.homeLocalAccountTokensCache ??= {
            tokenList: {},
            smallBalanceTokenList: {},
            riskyTokenList: {},
            tokenListValue: {},
            tokenListMap: {},
            tokenListCurrency: {},
            tokenListHasAssets: {},
          };
          cache = this.homeLocalAccountTokensCache;
        }
        // A slower older response for this key may land after a newer one
        // in the same pending batch; keep the newer snapshot.
        const pendingWriteOrder = cache.tokenListWriteOrder?.[key];
        const isOlderThanPending =
          localTokensWriteOrder !== undefined &&
          pendingWriteOrder !== undefined &&
          localTokensWriteOrder < pendingWriteOrder;
        if (!isOlderThanPending) {
          if (localTokensWriteOrder !== undefined) {
            cache.tokenListWriteOrder ??= {};
            cache.tokenListWriteOrder[key] = localTokensWriteOrder;
          }
          cache.tokenList[key] = filteredTokenList;
          cache.smallBalanceTokenList[key] = filteredSmallBalanceTokenList;
          cache.riskyTokenList[key] = filteredRiskyTokenList;
          cache.tokenListValue[key] = tokenListValue.toFixed();
          cache.tokenListMap[key] = filteredTokenListMap;
          cache.tokenListCurrency[key] = resolvedCurrency;
          cache.tokenListHasAssets[key] = hasAssets;
        }

        if (homeRequest) {
          void this._updateHomeAccountLocalTokensDebounced();
        } else {
          await this._updateAccountLocalTokensDebounced();
        }
      } else {
        // Address preflight and response validation have already completed.
        // Persist this accepted snapshot even if its Home owner has retired;
        // only a newer committed response for the same key supersedes it. UI
        // publication remains guarded below the storage await.
        await this.backgroundApi.simpleDb.localTokens.updateAccountTokenList({
          writeOrder: localTokensWriteOrder,
          accountAddress,
          xpub,
          networkId,
          tokenList: filteredTokenList,
          smallBalanceTokenList: filteredSmallBalanceTokenList,
          riskyTokenList: filteredRiskyTokenList,
          tokenListValue: tokenListValue.toFixed(),
          tokenListMap: filteredTokenListMap,
          currency: resolvedCurrency,
          hasAssets,
        });
        throwIfRequestAborted();
        if (flag === 'home-token-list' && !skipHomeTokenCatalogUpdate) {
          const mergedLocalTokens = [
            ...resp.data.data.tokens.data,
            ...resp.data.data.smallBalanceTokens.data,
            ...resp.data.data.riskTokens.data,
          ];
          if (mergedLocalTokens.length) {
            void this.updateLocalTokens({
              networkId,
              tokens: mergedLocalTokens,
            });
          }
        }
      }
    }
    throwIfRequestAborted();
    const publicSnapshot =
      cacheRequest && (flag === 'home-token-list' || flag === 'dust-sweep')
        ? {
            tokens: resp.data.data.tokens,
            smallBalanceTokens: resp.data.data.smallBalanceTokens,
            riskTokens: resp.data.data.riskTokens,
          }
        : undefined;
    if (vault.overlaySessionTokenListResponse && !params.withoutWalletToken) {
      // Clone persisted token groups before overlaying session-only private
      // balances so `localAccountTokensCache` / `simpleDb.localTokens` stay
      // strictly public-only even after wallet lock.
      resp.data.data = {
        ...resp.data.data,
        tokens: {
          ...resp.data.data.tokens,
          data: [...resp.data.data.tokens.data],
          map: { ...resp.data.data.tokens.map },
        },
        smallBalanceTokens: {
          ...resp.data.data.smallBalanceTokens,
          data: [...resp.data.data.smallBalanceTokens.data],
          map: { ...resp.data.data.smallBalanceTokens.map },
        },
        riskTokens: {
          ...resp.data.data.riskTokens,
          data: [...resp.data.data.riskTokens.data],
          map: { ...resp.data.data.riskTokens.map },
        },
      };
      await vault.overlaySessionTokenListResponse(resp, fetchTokenListParams);
      throwIfRequestAborted();
    }
    if (expectedAccountAddress !== undefined) await verifyCurrentAddress();
    if (
      cacheRequest &&
      publicSnapshot &&
      (flag === 'home-token-list' || flag === 'dust-sweep')
    ) {
      // Commit the public-only snapshot only after the post-overlay cancellation
      // check so neither shielded data nor canceled requests enter the cache.
      this.accountTokensSnapshotCache.set(cacheRequest, {
        accountId,
        networkId,
        accountAddress,
        xpub,
        source: flag,
        coverage: 'partial',
        ...publicSnapshot,
      });
    }
    resp.data.data.isSameAllNetworksAccountData = !!(
      allNetworksAccountId &&
      allNetworksNetworkId &&
      allNetworksAccountId === currentAccountId &&
      allNetworksNetworkId === currentNetworkId
    );

    resp.data.data.accountId = accountId;
    resp.data.data.networkId = networkId;

    if (homeRequest && isAllNetworks && homeContext) {
      const groups = aggregateHomeTokenGroups({
        tokenList: resp.data.data.tokens.data,
        smallBalanceTokenList: resp.data.data.smallBalanceTokens.data,
        tokenListMap: resp.data.data.tokens.map,
        smallBalanceTokenListMap: resp.data.data.smallBalanceTokens.map,
        aggregateTokenConfigMapRawData: homeContext.aggregateTokenConfigMap,
        accountId,
        networkId,
        networkName: network?.name ?? '',
      });
      const round = {
        ...resp.data.data,
        tokens: { ...resp.data.data.tokens, data: groups.tokenList },
        smallBalanceTokens: {
          ...resp.data.data.smallBalanceTokens,
          data: groups.smallBalanceTokenList,
        },
        aggregateTokenListMap: groups.aggregateTokenListMap,
        aggregateTokenMap: groups.aggregateTokenMap,
        mergeDeriveAssets: !!vaultSettings.mergeDeriveAssetsEnabled,
      };
      let mergedAllTokens: ITokenData | undefined;
      if (mergeTokens) {
        const merged = getMergedTokenData(round);
        if (merged.allTokens) {
          merged.allTokens.data = merged.allTokens.data.map((token) => ({
            ...token,
            accountId,
            networkId,
            networkName: network?.name,
            mergeAssets: vaultSettings.mergeDeriveAssetsEnabled,
          }));
        }
        mergedAllTokens = merged.allTokens;
      }
      return {
        ...round,
        allTokens: mergedAllTokens,
        homeTokenRoundRef:
          this.backgroundApi.serviceTokenViewModel.retainHomeTokenRound({
            homeRequest,
            round,
            origin: 'live',
          }),
      };
    }

    if (
      !isAllNetworks &&
      homeIngest &&
      this.backgroundApi.serviceTokenViewModel &&
      'ingestRound' in this.backgroundApi.serviceTokenViewModel
    ) {
      let resolvedHomeDefaultTokenMap = homeIngest.homeDefaultTokenMap;
      if (
        !resolvedHomeDefaultTokenMap &&
        this.backgroundApi.simpleDb?.aggregateToken &&
        'getHomeDefaultTokenMap' in this.backgroundApi.simpleDb.aggregateToken
      ) {
        resolvedHomeDefaultTokenMap =
          await this.backgroundApi.simpleDb.aggregateToken.getHomeDefaultTokenMap();
        throwIfRequestAborted();
      }
      const roundCustomTokens = [
        ...customTokens,
        ...(aggregateCustomTokens ?? []),
      ];
      const resolvedCustomTokens = homeIngest.customTokens?.length
        ? uniqBy(
            [...homeIngest.customTokens, ...roundCustomTokens],
            (t) => `${t.networkId ?? ''}_${t.address?.toLowerCase() ?? ''}`,
          )
        : roundCustomTokens;
      const singleWorth = sumTokenGroupsFiatValueIgnoringUnavailable(
        resp.data.data,
      );
      const singleCurrency = getCommonTokenGroupsCurrency([resp.data.data]);
      const homeAccountWorth = {
        [accountUtils.buildAccountValueKey({
          accountId,
          networkId,
        })]: singleWorth,
      };
      await this.backgroundApi.serviceTokenViewModel.ingestRound({
        homeRequest,
        ownerKey: homeIngest.ownerKey,
        orderedTokens: resp.data.data.tokens.data,
        smallBalanceTokens: resp.data.data.smallBalanceTokens.data,
        tokenListMap: {
          ...resp.data.data.tokens.map,
          ...resp.data.data.smallBalanceTokens.map,
        },
        aggregateTokensMap: {},
        ownedAggregateTokenListMap: {},
        smallBalanceFiatValue:
          resp.data.data.smallBalanceTokens.fiatValue ?? '0',
        storeData: {
          storeName: homeIngest.storeName as unknown as EJotaiContextStoreNames,
        },
        keepDefault: homeIngest.keepDefault,
        homeDefaultTokenMap: resolvedHomeDefaultTokenMap,
        customTokens: resolvedCustomTokens,
        riskyTokens: resp.data.data.riskTokens.data,
        riskyMap: resp.data.data.riskTokens.map,
        accountId: homeIngest.settledAccountId ?? accountId,
        networkId,
        rawKeys: `${resp.data.data.tokens.keys}_${resp.data.data.smallBalanceTokens.keys}_${resp.data.data.riskTokens.keys}`,
        source: 'single',
      });
      if (homeIngest.omitResponseTokenLists) {
        return {
          ...getEmptyTokenData(),
          accountId,
          networkId,
          isSameAllNetworksAccountData:
            resp.data.data.isSameAllNetworksAccountData,
          homeIngested: true,
          homeAccountWorth,
          homeCreateAtNetworkWorth: singleWorth,
          homePortfolioTotalFiat: singleWorth,
          homePortfolioTotalFiatCurrency: singleCurrency,
        };
      }
      return {
        ...resp.data.data,
        homeIngested: true,
        homeAccountWorth,
        homeCreateAtNetworkWorth: singleWorth,
        homePortfolioTotalFiat: singleWorth,
        homePortfolioTotalFiatCurrency: singleCurrency,
      };
    }

    return resp.data.data;
  }

  @backgroundMethod()
  async mergeTokenMetadataWithCustomData<T extends IToken>(params: {
    token: T;
    customTokens: IAccountToken[];
    networkId: string;
  }): Promise<T> {
    return Promise.resolve(this.mergeTokenMetadataWithCustomDataSync(params));
  }

  /**
   * Batched variant: callers that need to merge metadata across a whole
   * token list (e.g. `useTokenManagement`) MUST use this instead of N
   * parallel `mergeTokenMetadataWithCustomData` calls. The single-item
   * bridge method is a `Promise.resolve()` wrap around a sync function —
   * each call pays the full BgTransport round-trip cost (one
   * dispatchRemoteRequest + one handleResponse + one JSON.parse on the main
   * runtime) for zero real async work, which is exactly the N+1 pattern
   * that shows up as 808 mergeTokenMetadataWithCustomData calls in the
   * OK-perp/swap freeze trace. Batching collapses it to 1 bridge call.
   */
  @backgroundMethod()
  async mergeTokenMetadataWithCustomDataBatch<T extends IToken>(params: {
    tokens: T[];
    customTokens: IAccountToken[];
    networkId: string;
  }): Promise<T[]> {
    return mergeTokenMetadataWithCustomDataBatchSync(params);
  }

  private mergeTokenMetadataWithCustomDataSync<T extends IToken>(params: {
    token: T;
    customTokens: IAccountToken[];
    networkId: string;
  }): T {
    return mergeTokenMetadataWithCustomDataSync(params);
  }

  _updateAccountLocalTokensDebounced = debounce(
    async () => {
      const pending = this.localAccountTokensCache;
      // Detach before awaiting storage: responses arriving meanwhile start the
      // next batch instead of being cleared with this one.
      this.localAccountTokensCache = {
        tokenList: {},
        smallBalanceTokenList: {},
        riskyTokenList: {},
        tokenListValue: {},
        tokenListMap: {},
        tokenListCurrency: {},
        tokenListHasAssets: {},
      };
      this.localAccountTokensFlushing.add(pending);
      try {
        await this.backgroundApi.simpleDb.localTokens.updateAccountTokenListByCache(
          pending,
        );
      } finally {
        this.localAccountTokensFlushing.delete(pending);
      }
    },
    3000,
    {
      leading: false,
      trailing: true,
    },
  );

  private _updateHomeAccountLocalTokensDebounced = debounce(
    async () => {
      const pending = this.homeLocalAccountTokensCache;
      // Detach before awaiting storage so completion cannot clear a newer batch.
      this.homeLocalAccountTokensCache = undefined;
      if (!pending) return;
      this.homeLocalAccountTokensFlushing.add(pending);
      try {
        await this.backgroundApi.simpleDb.localTokens.updateAccountTokenListByCache(
          pending,
        );
      } catch (error) {
        // Lodash invokes trailing callbacks from a timer; there is no caller
        // awaiting this promise to observe a persistence failure.
        if (!isCancel(error)) {
          defaultLogger.app.error.log(
            `Home token cache persistence failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      } finally {
        this.homeLocalAccountTokensFlushing.delete(pending);
      }
    },
    3000,
    { leading: false, trailing: true },
  );

  @backgroundMethod()
  public async fetchTokensDetails(
    params: IFetchTokenDetailParams,
  ): Promise<IFetchTokenDetailItem[]> {
    const {
      accountId,
      networkId,
      contractList,
      withCheckInscription,
      withFrozenBalance,
      expectedAccountAddress,
    } = params;

    const [accountAddress, xpub] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountXpub({
        accountId,
        networkId,
      }),
    ]);

    if (expectedAccountAddress !== undefined) {
      if (!expectedAccountAddress || !accountAddress)
        throw new OneKeyLocalError('Token balance account changed');
      const matches = networkUtils.isEvmNetwork({ networkId })
        ? accountAddress.toLowerCase() === expectedAccountAddress.toLowerCase()
        : accountAddress === expectedAccountAddress;
      if (!matches) throw new OneKeyLocalError('Token balance account changed');
    }

    if (!accountAddress && !xpub) {
      console.log(
        `fetchTokensDetails ERROR: accountAddress and xpub are both empty`,
      );
      defaultLogger.token.request.fetchTokensDetailsAccountAddressAndXpubBothEmpty(
        { params, accountAddress, xpub },
      );
      return [];
    }

    const vault = await vaultFactory.getVault({
      accountId,
      networkId,
    });
    const requestCurrency =
      (await settingsPersistAtom.get())?.currencyInfo?.id ?? USD_CURRENCY_ID;

    const resp = await vault.fetchTokenDetails({
      accountId,
      networkId,
      accountAddress,
      xpub,
      contractList,
      withCheckInscription,
      withFrozenBalance,
      requestCurrency,
    });

    if (resp.data.data?.length) {
      const rate = await this.resolveCurrencyRate(requestCurrency);
      const resolvedCurrency = rate ? USD_CURRENCY_ID : requestCurrency;
      const effectiveRate = rate ?? new BigNumber(1);
      for (const item of resp.data.data) {
        this.convertFiatToCurrency(item, effectiveRate, resolvedCurrency);
      }
    }

    return vault.fillTokensDetails({
      tokensDetails: resp.data.data,
    });
  }

  @backgroundMethod()
  public async fetchTokensDetailsBatch(
    params: IFetchTokenDetailBatchParams,
  ): Promise<IFetchTokenDetailBatchResp> {
    const { accountId, networkId, contractList, queries } = params;

    if (!queries.length) {
      return [];
    }

    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    const resp = await client.post<{
      data: IFetchTokenDetailBatchResp;
    }>(
      '/wallet/v1/account/token/search-batch',
      {
        networkId,
        contractList,
        queries,
      },
      {
        headers:
          await this.backgroundApi.serviceAccountProfile._getWalletTypeHeader({
            accountId,
          }),
      },
    );

    const result = resp.data.data ?? [];

    const normalized = result.map((item) => {
      const tokens = item.tokens.map((token) => ({
        ...token,
        info: {
          ...token.info,
          networkId,
        },
      }));
      tokenRebaseUtils.normalizeTokenDetailItemsBalanceMultiplier(tokens);
      return { ...item, tokens };
    });

    // Mirror the single-account path: chains with a native reserve (OK-64709)
    // must split it here too, or bulk send treats the reserve as spendable.
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    return vault.fillTokensDetailsBatch({ tokensDetailsBatch: normalized });
  }

  @backgroundMethod()
  public async fetchTokenInfoOnly(params: {
    networkId: string;
    tokenAddress: string;
    autoHandleError?: boolean;
    forceRefresh?: boolean;
    requestCurrency?: string;
  }) {
    try {
      return await (params.forceRefresh
        ? this.fetchTokenInfoOnlyUncached(params)
        : this.fetchTokenInfoOnlyMemo(params));
    } catch (error) {
      if (params.autoHandleError === false) {
        // Callers that wait for the same request share its error object, so
        // this one leaves it alone and throws its own without a toast.
        throw new OneKeyLocalError({
          message: (error as Error | undefined)?.message,
          autoToast: false,
        });
      }
      throw error;
    }
  }

  // memoizee has no public read-only lookup. Keep only resolved quotes
  // so privacy history can read them without starting a request.
  private tokenQuotes = new LRUCache<
    string,
    Pick<IFetchTokenDetailItem, 'price' | 'currency'>
  >({
    max: TOKEN_INFO_MAX,
    ttl: TOKEN_INFO_TTL,
  });

  getCachedTokenQuote(params: {
    networkId: string;
    tokenAddress: string;
    requestCurrency: string;
  }) {
    return this.tokenQuotes.get(tokenInfoKey(params));
  }

  private async fetchTokenInfoOnlyUncached({
    networkId,
    tokenAddress,
    requestCurrency,
  }: {
    networkId: string;
    tokenAddress: string;
    requestCurrency?: string;
  }) {
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const resp = await vault.fetchTokenDetails({
      networkId,
      contractList: [tokenAddress],
      requestCurrency,
    });
    const token = resp.data.data[0];
    if (
      token &&
      requestCurrency &&
      (!token.currency || token.currency === requestCurrency)
    ) {
      this.tokenQuotes.set(
        tokenInfoKey({ networkId, tokenAddress, requestCurrency }),
        {
          price: token.price,
          currency: requestCurrency,
        },
      );
    }
    return token && requestCurrency && !token.currency
      ? { ...token, currency: requestCurrency }
      : token;
  }

  fetchTokenInfoOnlyMemo = memoizee(
    (params: {
      networkId: string;
      tokenAddress: string;
      requestCurrency?: string;
    }) => this.fetchTokenInfoOnlyUncached(params),
    {
      promise: true,
      primitive: true,
      normalizer: ([params]) => tokenInfoKey(params),
      maxAge: TOKEN_INFO_TTL,
      max: TOKEN_INFO_MAX,
    },
  );

  @backgroundMethod()
  public async searchTokens(params: ISearchTokensParams) {
    const { accountId, networkId, contractList, keywords, typedKeywords } =
      params;
    // Checked as typed: the selector may have stripped a network name, and
    // the alias queries below rewrite single words.
    if (
      isWalletSecretSearchInput(keywords) ||
      isWalletSecretSearchInput(typedKeywords)
    ) {
      return [];
    }
    const controller = new AbortController();
    this._searchTokensControllers.push(controller);
    const vault = await vaultFactory.getChainOnlyVault({ networkId });
    const keywordQueries = buildTokenSearchKeywordQueries(keywords);
    const queries = keywordQueries.length ? keywordQueries : [keywords];
    const settledResponses = await Promise.allSettled(
      queries.map((queryKeywords) =>
        vault.fetchTokenDetails({
          accountId,
          networkId,
          contractList,
          keywords: queryKeywords,
          signal: controller.signal,
        }),
      ),
    );

    const fulfilledResponses = settledResponses.flatMap((settled) =>
      settled.status === 'fulfilled' ? [settled.value] : [],
    );

    // Surface an error only when every query failed (e.g. all aborted by
    // abortSearchTokens). A single fallback-query failure — such as the
    // `eth -> ether` alias query timing out — must not discard the primary
    // query's hits.
    if (fulfilledResponses.length === 0) {
      const firstRejected = settledResponses.find(
        (settled): settled is PromiseRejectedResult =>
          settled.status === 'rejected',
      );
      if (firstRejected) {
        throw firstRejected.reason;
      }
    }

    // The dedupe key and the row `$key` must stay identical, so derive both
    // from one builder. networkId is part of it because native tokens across
    // chains share uniqueKey 'native' and an empty address: a bare
    // `uniqueKey ?? address` collides and downstream $key-keyed maps
    // (TokenListView tokenByKey) collapse them into one row.
    const buildSearchTokenKey = (info: IToken) =>
      `${info.networkId ?? ''}_${info.uniqueKey ?? info.address}`;

    // Catalog for the delisted-network filter inside
    // normalizeTokenSearchResults (OK-60860). The lookup is best-effort: a
    // transient catalog failure must not discard the token queries that
    // already succeeded, so fail open and skip the filter.
    let availableNetworkIds: Set<string> | undefined;
    try {
      const { networks: availableNetworks } =
        await this.backgroundApi.serviceNetwork.getAllNetworks();
      availableNetworkIds = new Set(
        availableNetworks.map((network) => network.id),
      );
    } catch {
      availableNetworkIds = undefined;
    }

    // Normalize before deduping so the key sees the stamped networkId: a hit
    // that omits it under a scoped request would otherwise collide across
    // networks and, on press, fall back to the selector's own network.
    return uniqBy(
      normalizeTokenSearchResults({
        items: fulfilledResponses.flatMap((resp) => resp.data.data),
        requestNetworkId: networkId,
        availableNetworkIds,
      }),
      (item) => buildSearchTokenKey(item.info),
    ).map((item) => ({
      ...item.info,
      $key: buildSearchTokenKey(item.info),
    }));
  }

  @backgroundMethod()
  public async updateLocalTokens({
    networkId,
    tokens,
  }: {
    networkId: string;
    tokens: IToken[];
  }) {
    return this.backgroundApi.simpleDb?.localTokens?.updateTokens?.({
      networkId,
      tokens,
    });
  }

  @backgroundMethod()
  public async clearLocalTokens() {
    this.accountTokensSnapshotCache.clear();
    return this.backgroundApi.simpleDb.localTokens.clearTokens();
  }

  @backgroundMethod()
  public async getNativeTokenAddress({ networkId }: { networkId: string }) {
    const vaultSettings = await getVaultSettings({ networkId });
    let tokenAddress = vaultSettings.networkInfo[networkId]?.nativeTokenAddress;
    if (typeof tokenAddress === 'string') {
      return tokenAddress;
    }
    tokenAddress = vaultSettings.networkInfo.default.nativeTokenAddress;
    if (typeof tokenAddress === 'string') {
      return tokenAddress;
    }
    return '';
  }

  @backgroundMethod()
  public async getNativeToken({
    accountId,
    networkId,
    tokenIdOnNetwork,
    tokenInfoOnly,
  }: {
    networkId: string;
    accountId: string;
    tokenIdOnNetwork?: string;
    tokenInfoOnly?: boolean;
  }) {
    let tokenAddress = tokenIdOnNetwork;

    if (networkUtils.isAllNetwork({ networkId })) {
      return null;
    }

    if (isNil(tokenAddress)) {
      tokenAddress = await this.getNativeTokenAddress({ networkId });
    }

    return this.getToken({
      accountId,
      networkId,
      tokenIdOnNetwork: tokenAddress ?? '',
      tokenInfoOnly,
    });
  }

  @backgroundMethod()
  public async getToken(params: {
    accountId: string;
    networkId: string;
    tokenIdOnNetwork: string;
    tokenInfoOnly?: boolean;
  }) {
    const { accountId, networkId, tokenIdOnNetwork, tokenInfoOnly } = params;
    const localToken = await this.backgroundApi.simpleDb.localTokens.getToken({
      networkId,
      tokenIdOnNetwork,
    });

    if (localToken) {
      if (!localToken.symbol || !localToken.name) {
        const customTokens =
          await this.backgroundApi.serviceCustomToken.getCustomTokens({
            accountId,
            networkId,
          });
        return this.mergeTokenMetadataWithCustomData({
          token: localToken,
          customTokens,
          networkId,
        });
      }
      return localToken;
    }

    if (localToken) return localToken;

    try {
      let tokensDetails: IFetchTokenDetailItem[] = [];

      if (accountId === '' || tokenInfoOnly) {
        tokensDetails = [
          await this.fetchTokenInfoOnly({
            networkId,
            tokenAddress: tokenIdOnNetwork,
          }),
        ];
      } else {
        tokensDetails = await this.fetchTokensDetails({
          accountId,
          networkId,
          contractList: [tokenIdOnNetwork],
        });
      }

      let tokenInfo = tokensDetails[0].info;

      if (!tokenInfo.symbol || !tokenInfo.name) {
        const customTokens =
          await this.backgroundApi.serviceCustomToken.getCustomTokens({
            accountId,
            networkId,
          });

        tokenInfo = this.mergeTokenMetadataWithCustomDataSync({
          token: tokenInfo,
          customTokens,
          networkId,
        });
      }

      void this.updateLocalTokens({
        networkId,
        tokens: [tokenInfo],
      });

      return tokenInfo;
    } catch (error) {
      console.log('fetchTokensDetails ERROR:', error);
    }

    return null;
  }

  @backgroundMethod()
  public async updateAccountLocalTokens(params: {
    homeRequest?: IHomeTokenRequest;
    dbAccount?: IDBAccount;
    accountId: string;
    networkId: string;
    tokenList: IAccountToken[];
    smallBalanceTokenList: IAccountToken[];
    riskyTokenList: IAccountToken[];
    tokenListMap: Record<string, ITokenFiat>;
    tokenListValue: string;
    currency: string;
    // Whether the complete list held any amount; see tokenListHasAssets.
    hasAssets: boolean;
  }) {
    const {
      dbAccount,
      accountId,
      networkId,
      tokenList,
      smallBalanceTokenList,
      riskyTokenList,
      tokenListMap,
      tokenListValue,
      currency,
      hasAssets,
      homeRequest,
    } = params;
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const [xpub, accountAddress] = await Promise.all([
      this.backgroundApi.serviceAccount.getAccountXpub({
        dbAccount,
        accountId,
        networkId,
      }),
      this.backgroundApi.serviceAccount.getAccountAddressForApi({
        dbAccount,
        accountId,
        networkId,
      }),
    ]);

    homeTokenRequestRegistry.assertCurrent(homeRequest);
    await this.backgroundApi.simpleDb.localTokens.updateAccountTokenList({
      networkId,
      accountAddress,
      xpub,
      tokenList,
      smallBalanceTokenList,
      riskyTokenList,
      tokenListMap,
      tokenListValue,
      currency,
      hasAssets,
      homeRequest,
    });
  }

  @backgroundMethod()
  public async getCachedAccountTokens({
    accounts,
  }: {
    accounts: IAccountTokensCacheScope[];
  }): Promise<(ICachedAccountTokens | null)[]> {
    const result = accounts.map(
      (account) => this.accountTokensSnapshotCache.get(account) ?? null,
    );
    const missing = accounts.flatMap((account, index) =>
      result[index] ? [] : [{ account, index }],
    );
    if (!missing.length) return result;
    // Cache readers do not claim or retire the active Home request owner.
    const persisted = await this.getAccountsLocalTokens({
      accounts: missing.map(({ account }) => account),
    }).catch(() => []);
    missing.forEach(({ account, index }, persistedIndex) => {
      // A live response may have completed during the single disk read.
      const latest = this.accountTokensSnapshotCache.get(account);
      if (latest) {
        result[index] = latest;
        return;
      }
      const local = persisted[persistedIndex];
      if (!local?.hasCache) return;
      const group = (data: IAccountToken[]) =>
        copyAccountTokenGroup({
          data,
          keys: '',
          map: local.tokenListMap,
          currency: local.currency,
        });
      result[index] = {
        ...account,
        source: 'persisted',
        coverage: 'partial',
        tokens: group(local.tokenList),
        smallBalanceTokens: group(local.smallBalanceTokenList),
        riskTokens: group(local.riskyTokenList),
      };
    });
    return result;
  }

  @backgroundMethod()
  public async getAccountsLocalTokens({
    accounts,
    homeRequest,
  }: {
    homeRequest?: IHomeTokenRequest;
    accounts: {
      accountId: string;
      networkId: string;
      accountAddress?: string;
      xpub?: string;
    }[];
  }) {
    this.claimHomeTokenRequest(homeRequest);
    if (!accounts.length) return [];
    // Keep one immutable read for the entire cache round inside bg. An absent
    // database is an empty snapshot, not a reason to re-read for each network.
    const rawData =
      (await this.backgroundApi.simpleDb.localTokens.getRawData()) ?? {
        data: {},
        tokenList: {},
        smallBalanceTokenList: {},
        riskyTokenList: {},
        tokenListMap: {},
        tokenListValue: {},
      };
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const result = await promiseAllSettledEnhanced(
      accounts.map((account) => async () => {
        homeTokenRequestRegistry.assertCurrent(homeRequest);
        const tokens = await this.getAccountLocalTokens({
          ...account,
          homeRequest,
          simpleDbLocalTokensRawData: rawData ?? undefined,
        });
        homeTokenRequestRegistry.assertCurrent(homeRequest);
        if (homeRequest) {
          const context = await this.getHomeTokenContext(homeRequest);
          homeTokenRequestRegistry.assertCurrent(homeRequest);
          const groups = aggregateHomeTokenGroups({
            tokenList: tokens.tokenList,
            smallBalanceTokenList: tokens.smallBalanceTokenList,
            tokenListMap: tokens.tokenListMap,
            aggregateTokenConfigMapRawData: context.aggregateTokenConfigMap,
            accountId: tokens.accountId,
            networkId: tokens.networkId,
            networkName:
              tokens.tokenList[0]?.networkName ??
              tokens.smallBalanceTokenList[0]?.networkName ??
              tokens.riskyTokenList[0]?.networkName ??
              '',
          });
          const cacheResult = { ...tokens, ...groups };
          const homeTokenRoundRef =
            this.backgroundApi.serviceTokenViewModel.retainHomeTokenRound({
              homeRequest,
              origin: 'cache',
              round: {
                accountId: cacheResult.accountId,
                networkId: cacheResult.networkId,
                tokens: {
                  data: cacheResult.tokenList,
                  keys: cacheResult.tokenList.map((t) => t.$key).join(','),
                  map: cacheResult.tokenListMap,
                },
                smallBalanceTokens: {
                  data: cacheResult.smallBalanceTokenList,
                  keys: cacheResult.smallBalanceTokenList
                    .map((t) => t.$key)
                    .join(','),
                  map: cacheResult.tokenListMap,
                },
                riskTokens: {
                  data: cacheResult.riskyTokenList,
                  keys: cacheResult.riskyTokenList.map((t) => t.$key).join(','),
                  map: cacheResult.tokenListMap,
                },
                aggregateTokenListMap: cacheResult.aggregateTokenListMap,
                aggregateTokenMap: cacheResult.aggregateTokenMap,
                accountWorth: cacheResult.tokenListValue,
                mergeDeriveAssets: [
                  cacheResult.tokenList,
                  cacheResult.smallBalanceTokenList,
                  cacheResult.riskyTokenList,
                ].some((list) => list.some((token) => !!token.mergeAssets)),
              },
            });
          return { ...cacheResult, homeTokenRoundRef };
        }
        return tokens;
      }),
      {
        continueOnError: true,
        concurrency: platformEnv.isNative
          ? PROMISE_CONCURRENCY_LIMIT
          : Math.max(accounts.length, PROMISE_CONCURRENCY_LIMIT),
      },
    );
    // continueOnError preserves partial account failures, but cancellation of
    // the owner must reject the batch instead of becoming successful nulls.
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    return result;
  }

  @backgroundMethod()
  public async getAccountLocalTokens(params: {
    homeRequest?: IHomeTokenRequest;
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    mergeDeriveAddressData?: boolean;
    homeIngest?: IHomeSingleNetworkIngestOptions;
    accountAddress?: string;
    xpub?: string;
    simpleDbLocalTokensRawData?: ISimpleDBLocalTokens;
  }): Promise<{
    tokenList: IAccountToken[];
    smallBalanceTokenList: IAccountToken[];
    riskyTokenList: IAccountToken[];
    tokenListMap: Record<string, ITokenFiat>;
    tokenListValue: string;
    currency: string | undefined;
    hasCache: boolean;
    hasNonEmptyTokens?: boolean;
    homeIngested?: boolean;
    homeAccountWorth?: Record<string, string>;
    accountId: string;
    networkId: string;
  }> {
    this.claimHomeTokenRequest(params.homeRequest);
    if (params.mergeDeriveAddressData && params.indexedAccountId) {
      return this.getMergedDeriveAccountLocalTokensInBg(params);
    }
    const perf = perfUtils.createPerf({
      name: EPerformanceTimerLogNames.allNetwork__getAccountLocalTokens,
    });

    const {
      accountId,
      networkId,
      simpleDbLocalTokensRawData,
      homeRequest,
      homeIngest,
      indexedAccountId,
    } = params;

    let accountAddress: string | undefined;
    let xpub: string | undefined;

    if (params.accountAddress || params.xpub) {
      accountAddress = params.accountAddress;
      xpub = params.xpub;
    } else {
      perf.markStart('getAccountXpubAndAddress');
      [xpub, accountAddress] = await Promise.all([
        this.backgroundApi.serviceAccount.getAccountXpub({
          accountId,
          networkId,
        }),
        this.backgroundApi.serviceAccount.getAccountAddressForApi({
          accountId,
          networkId,
        }),
      ]);
      homeTokenRequestRegistry.assertCurrent(homeRequest);
      perf.markEnd('getAccountXpubAndAddress');
    }

    perf.markStart('getAccountTokenList', {
      accountAddress,
      networkId,
      rawDataExist: !!simpleDbLocalTokensRawData,
    });
    const localTokens =
      await this.backgroundApi.simpleDb.localTokens.getAccountTokenList({
        networkId,
        accountAddress,
        xpub,
        simpleDbLocalTokensRawData,
      });
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    perf.markEnd('getAccountTokenList');

    let tokenList = localTokens.tokenList;
    let smallBalanceTokenList = localTokens.smallBalanceTokenList;
    let riskyTokenList = localTokens.riskyTokenList;

    if (
      (tokenList[0]?.accountId && tokenList[0]?.accountId !== accountId) ||
      (smallBalanceTokenList[0]?.accountId &&
        smallBalanceTokenList[0]?.accountId !== accountId) ||
      (riskyTokenList[0]?.accountId &&
        riskyTokenList[0]?.accountId !== accountId)
    ) {
      perf.markStart('mapAccountTokenList');
      tokenList = tokenList.map((token) => ({
        ...token,
        accountId,
        networkId,
      }));

      smallBalanceTokenList = smallBalanceTokenList.map((token) => ({
        ...token,
        accountId,
        networkId,
      }));

      riskyTokenList = riskyTokenList.map((token) => ({
        ...token,
        accountId,
        networkId,
      }));
      perf.markEnd('mapAccountTokenList');
    }

    // Pre-migration entries have no currency tag; assume the user's current
    // display currency so <Currency> renders them as a no-op until the next
    // fetch overwrites them with USD-normalized data.
    let resolvedCurrency = localTokens.currency;
    if (!resolvedCurrency && localTokens.hasCache) {
      resolvedCurrency =
        (await settingsPersistAtom.get())?.currencyInfo?.id ?? USD_CURRENCY_ID;
      homeTokenRequestRegistry.assertCurrent(homeRequest);
    }

    // Decorate ITokenFiat entries with the resolved currency tag so UI
    // callers can pass it to <Currency sourceCurrency=...> without having to
    // thread the outer tag through every component. Skip the rebuild when
    // every entry already carries a tag — `convertFiatToCurrency` writes one
    // on the fetch path, so the post-migration steady state is no-op here.
    const rawTokenListMap = localTokens.tokenListMap;
    let tokenListMap = rawTokenListMap;
    if (resolvedCurrency) {
      const entries = Object.entries(rawTokenListMap);
      const needsRebuild = entries.some(([, fiat]) => !fiat.currency);
      if (needsRebuild) {
        tokenListMap = Object.fromEntries(
          entries.map(([k, fiat]) => [
            k,
            { ...fiat, currency: fiat.currency ?? resolvedCurrency },
          ]),
        );
      }
    }

    // Hoist legacy (non-USD) cache to USD basis before returning, so callers
    // that merge results from multiple (account, network) pairs can rely on a
    // single basis. Without this, an All Networks batch may contain entries
    // tagged 'usd' (post-migration) alongside entries tagged in the user's
    // display currency (pre-migration), and downstream sums would silently
    // mix bases.
    let tokenListValue = localTokens.tokenListValue;
    if (resolvedCurrency && resolvedCurrency !== USD_CURRENCY_ID) {
      const rate = await this.resolveCurrencyRate(resolvedCurrency);
      homeTokenRequestRegistry.assertCurrent(homeRequest);
      if (rate && !rate.eq(1)) {
        tokenListMap = Object.fromEntries(
          Object.entries(tokenListMap).map(([k, fiat]) => {
            const next: ITokenFiat = { ...fiat };
            this.convertFiatToCurrency(next, rate, USD_CURRENCY_ID);
            return [k, next];
          }),
        );
        if (tokenListValue) {
          tokenListValue = new BigNumber(tokenListValue).div(rate).toFixed();
        }
        resolvedCurrency = USD_CURRENCY_ID;
      }
    }

    homeTokenRequestRegistry.assertCurrent(homeRequest);
    perf.done();
    const homeAccountWorth = {
      [accountUtils.buildAccountValueKey({
        accountId,
        networkId,
      })]: tokenListValue,
    };
    const pickFiatMap = (tokens: IAccountToken[]) => {
      const map: Record<string, ITokenFiat> = {};
      for (const token of tokens) {
        const fiat = tokenListMap[token.$key];
        if (fiat) {
          map[token.$key] = fiat;
        }
      }
      return map;
    };
    return this.finalizeLocalTokensForHomeIngest({
      baseResult: {
        ...localTokens,
        tokenList,
        smallBalanceTokenList,
        riskyTokenList,
        tokenListMap,
        tokenListValue,
        currency: resolvedCurrency,
        hasCache: localTokens.hasCache,
        accountId,
        networkId,
      },
      tokenListMapForVm: pickFiatMap(tokenList),
      smallBalanceTokenListMapForVm: pickFiatMap(smallBalanceTokenList),
      riskyTokenListMapForVm: pickFiatMap(riskyTokenList),
      homeAccountWorth,
      homeRequest,
      homeIngest,
      customTokenAccountIds: [accountId],
      indexedAccountId,
    });
  }

  private async getMergedDeriveAccountLocalTokensInBg(params: {
    homeRequest?: IHomeTokenRequest;
    accountId: string;
    networkId: string;
    indexedAccountId?: string;
    homeIngest?: IHomeSingleNetworkIngestOptions;
    simpleDbLocalTokensRawData?: ISimpleDBLocalTokens;
  }) {
    const {
      accountId,
      networkId,
      indexedAccountId = '',
      homeRequest,
      homeIngest,
      simpleDbLocalTokensRawData,
    } = params;
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const { networkAccounts } =
      await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
        {
          networkId,
          indexedAccountId,
          excludeEmptyAccount: true,
        },
      );
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const rawData =
      simpleDbLocalTokensRawData ??
      (await this.backgroundApi.simpleDb?.localTokens?.getRawData?.());
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const resp = await Promise.all(
      networkAccounts.map((networkAccount) =>
        this.getAccountLocalTokens({
          homeRequest,
          accountId: networkAccount.account?.id ?? '',
          networkId,
          accountAddress: networkAccount.account?.address ?? '',
          xpub:
            (networkAccount.account as { xpubSegwit?: string } | undefined)
              ?.xpubSegwit ||
            (networkAccount.account as { xpub?: string } | undefined)?.xpub,
          simpleDbLocalTokensRawData: rawData ?? undefined,
          mergeDeriveAddressData: false,
          homeIngest: undefined,
        }),
      ),
    );
    homeTokenRequestRegistry.assertCurrent(homeRequest);
    const hasCache = resp.some((item) => item.hasCache);
    const resolvedCurrency = resp.find((r) => r.currency)?.currency;
    const homeAccountWorth: Record<string, string> = {};
    let totalValue = new BigNumber(0);
    const pickFiatMap = (
      tokens: IAccountToken[],
      map: Record<string, ITokenFiat>,
    ) => {
      const picked: Record<string, ITokenFiat> = {};
      for (const token of tokens) {
        const fiat = map[token.$key];
        if (fiat) {
          picked[token.$key] = fiat;
        }
      }
      return picked;
    };
    const mergeInput = resp.map((r) => {
      if (r.accountId && r.networkId) {
        homeAccountWorth[
          accountUtils.buildAccountValueKey({
            accountId: r.accountId,
            networkId: r.networkId,
          })
        ] = r.tokenListValue;
      }
      totalValue = totalValue.plus(r.tokenListValue ?? '0');
      return {
        tokens: {
          data: r.tokenList,
          keys: '',
          map: pickFiatMap(r.tokenList, r.tokenListMap),
        },
        smallBalanceTokens: {
          data: r.smallBalanceTokenList,
          keys: '',
          map: pickFiatMap(r.smallBalanceTokenList, r.tokenListMap),
        },
        riskTokens: {
          data: r.riskyTokenList,
          keys: '',
          map: pickFiatMap(r.riskyTokenList, r.tokenListMap),
        },
      };
    });
    const merged = getMergedDeriveTokenData({
      data: mergeInput,
      mergeDeriveAssetsEnabled: true,
    });
    const tokenList = merged.tokenList.tokens;
    const smallBalanceTokenList =
      merged.smallBalanceTokenList.smallBalanceTokens;
    const riskyTokenList = merged.riskyTokenList.riskyTokens;
    const combinedTokenListMap = {
      ...merged.tokenListMap,
      ...merged.smallBalanceTokenListMap,
      ...merged.riskyTokenListMap,
    };
    return this.finalizeLocalTokensForHomeIngest({
      baseResult: {
        tokenList,
        smallBalanceTokenList,
        riskyTokenList,
        tokenListMap: combinedTokenListMap,
        tokenListValue: totalValue.toFixed(),
        currency: resolvedCurrency,
        hasCache,
        accountId,
        networkId,
      },
      tokenListMapForVm: merged.tokenListMap,
      smallBalanceTokenListMapForVm: merged.smallBalanceTokenListMap,
      riskyTokenListMapForVm: merged.riskyTokenListMap,
      homeAccountWorth,
      homeRequest,
      homeIngest,
      customTokenAccountIds: networkAccounts.map((na) => na.account?.id ?? ''),
      indexedAccountId,
    });
  }

  private async finalizeLocalTokensForHomeIngest({
    baseResult,
    tokenListMapForVm,
    smallBalanceTokenListMapForVm,
    riskyTokenListMapForVm,
    homeAccountWorth,
    homeRequest,
    homeIngest,
    customTokenAccountIds,
    indexedAccountId,
  }: {
    baseResult: {
      tokenList: IAccountToken[];
      smallBalanceTokenList: IAccountToken[];
      riskyTokenList: IAccountToken[];
      tokenListMap: Record<string, ITokenFiat>;
      tokenListValue: string;
      currency: string | undefined;
      hasCache: boolean;
      accountId: string;
      networkId: string;
    };
    tokenListMapForVm: Record<string, ITokenFiat>;
    smallBalanceTokenListMapForVm: Record<string, ITokenFiat>;
    riskyTokenListMapForVm: Record<string, ITokenFiat>;
    homeAccountWorth: Record<string, string>;
    homeRequest?: IHomeTokenRequest;
    homeIngest?: IHomeSingleNetworkIngestOptions;
    customTokenAccountIds: string[];
    indexedAccountId?: string;
  }) {
    const {
      tokenList,
      smallBalanceTokenList,
      riskyTokenList,
      hasCache,
      accountId,
      networkId,
    } = baseResult;
    const hasNonEmptyTokens =
      tokenList.length > 0 ||
      smallBalanceTokenList.length > 0 ||
      riskyTokenList.length > 0;
    const hasVmIngest = Boolean(
      homeIngest &&
      this.backgroundApi.serviceTokenViewModel &&
      'ingestRound' in this.backgroundApi.serviceTokenViewModel,
    );
    if (homeIngest && hasVmIngest && (hasNonEmptyTokens || hasCache)) {
      let resolvedHomeDefaultTokenMap = homeIngest.homeDefaultTokenMap;
      if (
        !resolvedHomeDefaultTokenMap &&
        this.backgroundApi.simpleDb?.aggregateToken &&
        'getHomeDefaultTokenMap' in this.backgroundApi.simpleDb.aggregateToken
      ) {
        resolvedHomeDefaultTokenMap =
          await this.backgroundApi.simpleDb.aggregateToken.getHomeDefaultTokenMap();
      }
      let resolvedCustomTokens = homeIngest.customTokens;
      if (
        (!resolvedCustomTokens || resolvedCustomTokens.length === 0) &&
        this.backgroundApi.serviceCustomToken &&
        'getCustomTokensBatch' in this.backgroundApi.serviceCustomToken
      ) {
        resolvedCustomTokens =
          await this.backgroundApi.serviceCustomToken.getCustomTokensBatch({
            pairs: [
              ...customTokenAccountIds
                .filter(Boolean)
                .map((id) => ({ accountId: id, networkId })),
              {
                accountId: indexedAccountId || accountId,
                accountXpubOrAddress: indexedAccountId || accountId,
                networkId: AGGREGATE_TOKEN_MOCK_NETWORK_ID,
              },
            ],
          });
      }
      homeTokenRequestRegistry.assertSingleNetworkCacheCanPublish(homeRequest);
      await this.backgroundApi.serviceTokenViewModel.ingestRound({
        homeRequest,
        ...buildHomeTokenListCacheIngestRound({
          ownerKey: homeIngest.ownerKey,
          accountId: homeIngest.settledAccountId ?? accountId,
          networkId,
          tokenList,
          smallBalanceTokenList,
          riskyTokenList,
          tokenListMap: tokenListMapForVm,
          smallBalanceTokenListMap: smallBalanceTokenListMapForVm,
          riskyTokenListMap: riskyTokenListMapForVm,
          keepDefault: homeIngest.keepDefault,
          homeDefaultTokenMap: resolvedHomeDefaultTokenMap,
          customTokens: resolvedCustomTokens,
          source: hasNonEmptyTokens
            ? 'singleCacheSeed'
            : 'singleEmptyCacheSeed',
        }),
      });
      homeTokenRequestRegistry.assertSingleNetworkCacheCanPublish(homeRequest);
      if (homeIngest.omitResponseTokenLists) {
        return {
          ...baseResult,
          tokenList: [],
          smallBalanceTokenList: [],
          riskyTokenList: [],
          tokenListMap: {},
          hasNonEmptyTokens,
          homeIngested: true,
          homeAccountWorth,
        };
      }
      return {
        ...baseResult,
        hasNonEmptyTokens,
        homeIngested: true,
        homeAccountWorth,
      };
    }
    if (homeIngest) {
      homeTokenRequestRegistry.assertSingleNetworkCacheCanPublish(homeRequest);
    }
    return {
      ...baseResult,
      hasNonEmptyTokens,
      homeAccountWorth,
    };
  }

  // Whether this account shows only its default address type on the network.
  // Decided from balances Home has already read (pending or persisted); this
  // never fetches. Anything unknown or failing resolves to not collapsed, so
  // the worst case is the existing multi-type UI.
  @backgroundMethod()
  public async getDeriveTypesCollapseState({
    networkId,
    indexedAccountId,
  }: {
    networkId: string;
    indexedAccountId: string | undefined;
  }): Promise<IDeriveTypesCollapseState> {
    if (
      !indexedAccountId ||
      !deriveTypeCollapseUtils.isDeriveTypeCollapseSupportedNetwork({
        networkId,
      })
    ) {
      return { collapsed: false };
    }

    const { serviceAccount, serviceNetwork, simpleDb } = this.backgroundApi;
    try {
      const defaultDeriveType =
        await serviceNetwork.getGlobalDeriveTypeOfNetwork({ networkId });
      const { networkAccounts } =
        await serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
          { networkId, indexedAccountId },
        );
      const defaultNetworkAccount = networkAccounts.find(
        (item) => item.deriveType === defaultDeriveType,
      );
      // Every address type needs an account before its balances can be known.
      // Also a cheap exit before the local tokens blob is read and parsed.
      if (
        !defaultNetworkAccount?.account ||
        networkAccounts.some((item) => !item.account)
      ) {
        return { collapsed: false };
      }

      // Responses waiting for, or in the middle of, the debounced writes are
      // newer than storage unless storage has since committed a newer write
      // for the key. Among them the newest write wins, as it does on flush.
      const pendingSources = [
        this.homeLocalAccountTokensCache,
        ...this.homeLocalAccountTokensFlushing,
        this.localAccountTokensCache,
        ...this.localAccountTokensFlushing,
      ].filter((source): source is IAccountTokenListCache => !!source);
      const hasRecord = (
        source:
          | { tokenListHasAssets?: Record<string, boolean> }
          | null
          | undefined,
        key: string,
      ) => source?.tokenListHasAssets?.[key] !== undefined;
      const writeOrderOf = (source: IAccountTokenListCache, key: string) =>
        source.tokenListWriteOrder?.[key] ?? -1;
      const pendingStates = await Promise.all(
        networkAccounts.map(async (item) => {
          const key = accountUtils.buildAccountLocalAssetsKey({
            networkId,
            accountAddress: item.account?.address,
            xpub: accountUtils.pickXpubFromDBAccount(item.account),
          });
          const currentSources = await Promise.all(
            pendingSources.map(async (source) =>
              hasRecord(source, key) &&
              !(await simpleDb.localTokens.isStaleAccountTokenListCacheEntry({
                cache: source,
                key,
              }))
                ? source
                : undefined,
            ),
          );
          const pendingRecord = currentSources.reduce<
            IAccountTokenListCache | undefined
          >(
            (newest, source) =>
              source &&
              (!newest || writeOrderOf(source, key) > writeOrderOf(newest, key))
                ? source
                : newest,
            undefined,
          );
          return { deriveType: item.deriveType, key, pendingRecord };
        }),
      );
      // Read only now: a write that made a pending entry stale has committed
      // by then, so storage already holds it.
      const storedSource = await simpleDb.localTokens.getRawData();
      const collapsed = deriveTypeCollapseUtils.shouldCollapseDeriveTypes({
        defaultDeriveType,
        deriveTypeStates: pendingStates.map(
          ({ deriveType, key, pendingRecord }) => {
            const record =
              pendingRecord ??
              (hasRecord(storedSource, key) ? storedSource : undefined);
            return {
              deriveType,
              hasBalanceRecord: !!record,
              hasAssets: !!record?.tokenListHasAssets?.[key],
            };
          },
        ),
      });
      if (collapsed) {
        return {
          collapsed: true,
          defaultNetworkAccount: {
            ...defaultNetworkAccount,
            account: defaultNetworkAccount.account,
          },
        };
      }
    } catch (_error) {
      // Falls through to not collapsed.
    }
    return { collapsed: false };
  }

  // Exchange deposits take the account from a merged token row, which keeps
  // whichever derive type answered first. On Bitcoin they always go to the
  // default address type's account instead, collapsed or not.
  @backgroundMethod()
  public async getDefaultDeriveTypeAccountId({
    networkId,
    indexedAccountId,
    accountId,
  }: {
    networkId: string;
    indexedAccountId: string | undefined;
    accountId: string;
  }): Promise<string> {
    if (
      !indexedAccountId ||
      !deriveTypeCollapseUtils.isDeriveTypeCollapseSupportedNetwork({
        networkId,
      })
    ) {
      return accountId;
    }
    const { serviceAccount, serviceNetwork } = this.backgroundApi;
    try {
      const defaultDeriveType =
        await serviceNetwork.getGlobalDeriveTypeOfNetwork({ networkId });
      const { networkAccounts } =
        await serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
          { networkId, indexedAccountId },
        );
      // Callers may fall back to the Home account's indexedAccountId. Only an
      // address type of that same account is swapped: an imported account or
      // another wallet's account being topped up keeps its own address.
      if (!networkAccounts.some((item) => item.account?.id === accountId)) {
        return accountId;
      }
      return (
        networkAccounts.find((item) => item.deriveType === defaultDeriveType)
          ?.account?.id ?? accountId
      );
    } catch (_error) {
      return accountId;
    }
  }

  @backgroundMethod()
  public async getRiskTokenManagementRawData() {
    return this.backgroundApi.simpleDb.riskTokenManagement.getRawData();
  }

  @backgroundMethod()
  public async getCustomTokensRawData() {
    return this.backgroundApi.simpleDb.customTokens.getRawData();
  }

  getUnblockedTokensMemo = memoizee(
    async ({ networkId }: { networkId: string }) => {
      return this.backgroundApi.simpleDb.riskTokenManagement.getUnblockedTokens(
        {
          networkId,
        },
      );
    },
    {
      promise: true,
      primitive: true,
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
    },
  );

  getBlockedTokensMemo = memoizee(
    async ({ networkId }: { networkId: string }) => {
      return this.backgroundApi.simpleDb.riskTokenManagement.getBlockedTokens({
        networkId,
      });
    },
    {
      promise: true,
      primitive: true,
      max: 50,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
    },
  );

  @backgroundMethod()
  public async clearRiskTokensManagementCache() {
    this.getUnblockedTokensMemo.clear();
    this.getBlockedTokensMemo.clear();
  }

  @backgroundMethod()
  public async getUnblockedTokensMap({
    networkId,
    unblockedTokensRawData,
  }: {
    networkId: string;
    unblockedTokensRawData?: IRiskTokenManagementDBStruct['unblockedTokens'];
  }) {
    if (unblockedTokensRawData) {
      return {
        [networkId]: unblockedTokensRawData[networkId] ?? {},
      };
    }

    return this.getUnblockedTokensMemo({ networkId });
  }

  @backgroundMethod()
  public async getBlockedTokensMap({
    networkId,
    blockedTokensRawData,
  }: {
    networkId: string;
    blockedTokensRawData?: IRiskTokenManagementDBStruct['blockedTokens'];
  }) {
    if (blockedTokensRawData) {
      return {
        [networkId]: blockedTokensRawData[networkId] ?? {},
      };
    }

    return this.getBlockedTokensMemo({ networkId });
  }

  @backgroundMethod()
  public async getBlockedTokens({
    networkId,
    blockedTokensRawData,
  }: {
    networkId: string;
    blockedTokensRawData?: IRiskTokenManagementDBStruct['blockedTokens'];
  }) {
    const blockedTokensMap = await this.getBlockedTokensMap({
      networkId,
      blockedTokensRawData,
    });
    const blockedTokensMapByNetworkId = blockedTokensMap[networkId] ?? {};
    return Object.keys(blockedTokensMapByNetworkId).filter(
      (tokenAddress) => blockedTokensMapByNetworkId[tokenAddress],
    );
  }

  @backgroundMethod()
  public async getUnblockedTokens({
    networkId,
    unblockedTokensRawData,
  }: {
    networkId: string;
    unblockedTokensRawData?: IRiskTokenManagementDBStruct['unblockedTokens'];
  }) {
    const unblockedTokensMap = await this.getUnblockedTokensMap({
      networkId,
      unblockedTokensRawData,
    });
    const unblockedTokensMapByNetworkId = unblockedTokensMap[networkId] ?? {};
    return Object.keys(unblockedTokensMapByNetworkId).filter(
      (tokenAddress) => unblockedTokensMapByNetworkId[tokenAddress],
    );
  }

  @backgroundMethod()
  public async updateRiskTokensState({
    blockedTokens,
    unblockedTokens,
  }: {
    blockedTokens: IRiskTokenManagementDBStruct['blockedTokens'];
    unblockedTokens: IRiskTokenManagementDBStruct['unblockedTokens'];
  }) {
    return this.backgroundApi.simpleDb.riskTokenManagement.updateRiskTokensState(
      {
        blockedTokens,
        unblockedTokens,
      },
    );
  }

  @backgroundMethod()
  public async getHomeDefaultTokenMap() {
    return this.backgroundApi.simpleDb.aggregateToken.getHomeDefaultTokenMap();
  }

  @backgroundMethod()
  public async getAggregateTokenSymbolMap() {
    return this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenSymbolMap();
  }

  @backgroundMethod()
  public async getAggregateTokenConfigMap() {
    return this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenConfigMap();
  }

  @backgroundMethod()
  public async updateLocalAggregateTokenMap({
    networkId,
    accountId,
    aggregateTokenMap,
  }: {
    networkId: string;
    accountId: string;
    aggregateTokenMap: Record<string, Record<string, ITokenFiat>>;
  }) {
    return this.backgroundApi.simpleDb.aggregateToken.updateAggregateTokenMap({
      networkId,
      accountId,
      aggregateTokenMap,
    });
  }

  @backgroundMethod()
  public async getLocalAggregateTokenMap({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    return this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenMap({
      networkId,
      accountId,
    });
  }

  @backgroundMethod()
  public async getLocalAggregateTokenListMap({
    networkId,
    accountId,
  }: {
    networkId: string;
    accountId: string;
  }) {
    return this.backgroundApi.simpleDb.aggregateToken.getAggregateTokenListMap({
      networkId,
      accountId,
    });
  }

  @backgroundMethod()
  public async updateLocalAggregateTokenListMap({
    accountId,
    networkId,
    aggregateTokenListMap,
  }: {
    accountId: string;
    networkId: string;
    aggregateTokenListMap: Record<
      string,
      {
        tokens: IAccountToken[];
      }
    >;
  }) {
    return this.backgroundApi.simpleDb.aggregateToken.updateAggregateTokenListMap(
      {
        accountId,
        networkId,
        aggregateTokenListMap,
      },
    );
  }

  // Networks this build serves, or undefined when the registry is not
  // authoritative yet (fail open). See getAllAggregateTokenInfo.
  private async _getAggregateEligibleNetworkIds(): Promise<
    Set<string> | undefined
  > {
    try {
      const registryFilled =
        await this.backgroundApi.serviceCustomRpc.isServerNetworkRegistryFilled();
      if (registryFilled) {
        const { networks: eligibleNetworks } =
          await this.backgroundApi.serviceNetwork.getAllNetworks({
            excludeCustomNetwork: true,
            excludeAllNetworkItem: true,
          });
        return new Set(eligibleNetworks.map((n) => n.id));
      }
      // Kick the fill so the next read is gated; single-flight and
      // fetch failures are swallowed inside.
      void this.backgroundApi.serviceCustomRpc.ensureServerNetworksFetched();
    } catch {
      // fail open
    }
    return undefined;
  }

  @backgroundMethod()
  public async getAllAggregateTokenInfo() {
    const rawData =
      await this.backgroundApi.simpleDb.aggregateToken.getRawData();
    // Drop tokens on networks this build no longer serves: the cached wallet
    // config may have been persisted by an older app version whose network
    // list included networks that were delisted since. Gate on the merged
    // network registry, not the preset-only listed map: aggregate members may
    // live on server-delivered chains (e.g. Robinhood) that presetNetworks
    // never bundles, and ServiceSetting.syncWalletConfig applies the same
    // registry gate at write time.
    //
    // The registry is only authoritative once the server-network record has
    // been filled: getServerNetworks() returns an empty list while that record
    // is unfilled (it only kicks a background refresh) or unreadable (storage
    // errors are swallowed), and getAllNetworks() then resolves with presets
    // only, which would silently drop every server-delivered member. Probe the
    // record first and fail open (skip the filter) when it is unfilled or
    // unreadable. The write path awaits the fill instead; this runs on the
    // token-list hot path and must not block on a network request.
    const eligibleNetworkIds = await this._getAggregateEligibleNetworkIds();
    const allAggregateTokenMap: Record<string, { tokens: IAccountToken[] }> =
      {};
    Object.entries(rawData?.allAggregateTokenMap ?? {}).forEach(
      ([key, value]) => {
        const tokens = value.tokens.filter(
          (token) =>
            !!token.networkId &&
            (!eligibleNetworkIds || eligibleNetworkIds.has(token.networkId)),
        );
        if (tokens.length > 0) {
          allAggregateTokenMap[key] = { tokens };
        }
      },
    );
    return {
      allAggregateTokenMap,
      allAggregateTokens: (rawData?.allAggregateTokens ?? []).filter(
        (token) => allAggregateTokenMap[token.$key]?.tokens.length,
      ),
    };
  }

  // Resolves the multi-chain group a token belongs to from the synced wallet
  // config, so a Receive page entered with a single-network token (token
  // details member tab, single-network mode) can offer the same network
  // switch as the Receive token list. The config map is keyed by
  // network + lowercased contract address, and native coins are stored under
  // an empty address. A native coin whose token carries a spelled-out address
  // (e.g. "uatom") therefore also tries the empty key; a contract token
  // matches its own address only, or it would resolve to the group of the
  // network's native coin. One raw read (the entity is uncached) and only the
  // matched group is filtered by the network registry. Returns undefined when
  // the config has not synced yet or the token is not part of any group.
  @backgroundMethod()
  public async findAggregateGroupByNetworkAndAddress({
    networkId,
    address,
    isNative,
  }: {
    networkId: string;
    address?: string;
    isNative?: boolean;
  }): Promise<
    { aggregateToken: IAccountToken; members: IAccountToken[] } | undefined
  > {
    const rawData =
      await this.backgroundApi.simpleDb.aggregateToken.getRawData();
    const configMap = rawData?.aggregateTokenConfigMap ?? {};
    const tokenAddress = address ?? '';
    const candidateAddresses =
      tokenAddress && isNative ? [tokenAddress, ''] : [tokenAddress];
    const commonSymbol = candidateAddresses
      .map(
        (candidateAddress) =>
          configMap[
            buildAggregateTokenMapKeyForAggregateConfig({
              networkId,
              tokenAddress: candidateAddress,
            })
          ]?.commonSymbol,
      )
      .find(Boolean);
    if (!commonSymbol) {
      return undefined;
    }
    const groupKey = buildAggregateTokenListMapKeyForTokenList({
      commonSymbol,
    });
    const aggregateToken = rawData?.allAggregateTokens?.find(
      (token) => token.$key === groupKey,
    );
    const eligibleNetworkIds = await this._getAggregateEligibleNetworkIds();
    const members = (
      rawData?.allAggregateTokenMap?.[groupKey]?.tokens ?? []
    ).filter(
      (token) =>
        !!token.networkId &&
        (!eligibleNetworkIds || eligibleNetworkIds.has(token.networkId)),
    );
    if (!aggregateToken || members.length === 0) {
      return undefined;
    }
    return { aggregateToken, members };
  }

  @backgroundMethod()
  public async clearLastActiveTabNameData() {
    return this.backgroundApi.simpleDb.aggregateToken.clearLastActiveTabNameData();
  }

  // ---- Binance Connect ----

  @backgroundMethod()
  public async getBinanceSupportedAssets(): Promise<IBinanceSupportedAssets> {
    return this._getBinanceSupportedAssetsMemo();
  }

  _getBinanceSupportedAssetsMemo = memoizee(
    async (): Promise<IBinanceSupportedAssets> => {
      const client = await this.getClient(EServiceEndpointEnum.Wallet);
      const resp = await client.get<{ data: IBinanceSupportedAssets }>(
        '/wallet/v1/exchange/binance/supported-assets',
      );
      return resp.data.data;
    },
    {
      promise: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 10 }),
    },
  );

  @backgroundMethod()
  public async createBinancePreOrder(
    params: IBinancePreOrderParams,
  ): Promise<IBinancePreOrderResponse> {
    const client = await this.getClient(EServiceEndpointEnum.Wallet);
    const resp = await client.post<{ data: IBinancePreOrderResponse }>(
      '/wallet/v1/exchange/binance/pre-order',
      params,
    );
    return resp.data.data;
  }
}

export default ServiceToken;
