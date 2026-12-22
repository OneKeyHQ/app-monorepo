import { sortBy } from 'lodash';

import { EAddressEncodings } from '@onekeyhq/core/src/types';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { HELP_CENTER_URL } from '@onekeyhq/shared/src/config/appConfig';
import {
  GOOGLE_LOGO_URL,
  SEARCH_ITEM_ID,
} from '@onekeyhq/shared/src/consts/discovery';
import {
  IMPL_APTOS,
  IMPL_BFC,
  IMPL_EVM,
  IMPL_NEAR,
  IMPL_STARKNET,
  IMPL_SUI,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { buildFuse } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import { mapMarketStockPublicItemToSearchToken } from '@onekeyhq/shared/src/utils/marketSearchStock';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import {
  buildCoinFromSearchAssetType,
  buildTradablePerpMaxLeverageMap,
  isPerpsUniverseCacheComplete,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import { matchesTokenSearchAlias } from '@onekeyhq/shared/src/utils/perpsUtils';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import {
  PROMISE_CONCURRENCY_LIMIT,
  promiseAllSettledEnhanced,
} from '@onekeyhq/shared/src/utils/promiseUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  getFilteredTokenBySearchKey,
  getMergedDeriveTokenData,
  sortTokensByFiatValue,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IAddressValidation } from '@onekeyhq/shared/types/address';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import { PERPS_ASSET_TYPE_VERSION } from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { IRpcProxyResponse } from '@onekeyhq/shared/types/proxy';
import type {
  IUniversalSearchAddress,
  IUniversalSearchBatchResult,
  IUniversalSearchDappResult,
  IUniversalSearchHelpCenterArticle,
  IUniversalSearchHelpCenterResult,
  IUniversalSearchPerpResult,
  IUniversalSearchResultItem,
  IUniversalSearchSingleResult,
  IUniversalSearchV2MarketToken,
} from '@onekeyhq/shared/types/search';
import { EUniversalSearchType } from '@onekeyhq/shared/types/search';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { isWalletSecretSearchInput } from '../utils/walletSecretSearchUtils';
import { mayBeLocalWalletAddress } from '../vaults/localWallet/isLocalWalletNetwork';
import { getVaultSettings } from '../vaults/settings';

import ServiceBase from './ServiceBase';

const PERPS_UNIVERSE_SEARCH_MAX_AGE_MS = timerUtils.getTimeDurationMs({
  minute: 5,
});
// Every market's search aliases include its pair notations (`btc-usdc`), so
// `usdc` returns every USDC settled market. Only short ASCII tickers are held
// to a literal match: a longer query is where the index's description hits
// such as `nasdaq` are the point, and a non-ASCII one is where the localized
// aliases the server may hold beyond our cached map are.
const PERPS_SEARCH_LITERAL_MATCH_MAX_QUERY_LENGTH = 4;
const UNIVERSAL_SEARCH_STOCK_LIMIT = 10;
// Server accepts 1-100 chars for `keyword` and 1-50 for `limit`.
const HELP_CENTER_SEARCH_KEYWORD_MAX_LENGTH = 100;
const HELP_CENTER_SEARCH_LIMIT = 20;
// The chain types whose local address check takes bare 32-byte hex, in the
// order of their rows. Starknet takes only a value that fits a felt.
const HEX64_ADDRESS_IMPLS = [
  IMPL_APTOS,
  IMPL_NEAR,
  IMPL_SUI,
  IMPL_BFC,
  IMPL_STARKNET,
];

@backgroundClass()
class ServiceUniversalSearch extends ServiceBase {
  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private getAccountPriority(accountId?: string): number {
    if (!accountId) return 1;
    if (accountUtils.isOwnAccount({ accountId })) {
      return 0; // Internal accounts first (HD/HW/QR/Imported)
    }
    return 1; // Others accounts (Watching/External)
  }

  private buildAddressImplDedupeKey(
    displayAddress: string,
    networkId: string,
  ): string {
    const networkImpl = networkUtils.getNetworkImpl({ networkId });
    return `${displayAddress}_${networkImpl}`;
  }

  @backgroundMethod()
  async universalSearchRecommend({
    searchTypes,
  }: {
    searchTypes: EUniversalSearchType[];
  }): Promise<IUniversalSearchBatchResult> {
    const result: IUniversalSearchBatchResult = {};
    if (!searchTypes.length) {
      return [] as IUniversalSearchBatchResult;
    }
    if (searchTypes.includes(EUniversalSearchType.V2MarketToken)) {
      try {
        // Prefer V2 trending endpoint (has network badge, dynamic data)
        const trendingItems =
          await this.backgroundApi.serviceMarket.fetchTrendingV2();

        const validTrendingItems = trendingItems.filter(
          (item) => Boolean(item.price) && Number(item.price) > 0,
        );
        if (validTrendingItems.length) {
          result[EUniversalSearchType.V2MarketToken] = {
            items: validTrendingItems.map((item) => ({
              type: EUniversalSearchType.V2MarketToken,
              payload: item,
            })),
          };
          return result;
        }
      } catch {
        // V2 trending failed, fall through to searchRecommendTokens
      }

      try {
        // Fallback to searchRecommendTokens from market basic config
        const basicConfig =
          await this.backgroundApi.serviceMarketV2.fetchMarketBasicConfig();
        const recommendTokens = basicConfig?.data?.searchRecommendTokens;

        if (recommendTokens?.length) {
          const batchResult =
            await this.backgroundApi.serviceMarketV2.fetchMarketTokenListBatch({
              tokenAddressList: recommendTokens.map((t) => ({
                contractAddress: t.contractAddress,
                chainId: t.chainId,
                isNative: t.isNative,
              })),
            });

          const chainIdToNetworkId = new Map(
            basicConfig?.data?.networkList?.map((n) => [
              n.chainId,
              n.networkId,
            ]) ?? [],
          );

          const v2Items: IUniversalSearchV2MarketToken[] = recommendTokens
            .map((configToken, index) => {
              const batchItem = batchResult?.list?.[index];
              const networkId =
                batchItem?.networkId ??
                chainIdToNetworkId.get(configToken.chainId) ??
                configToken.chainId;
              return {
                type: EUniversalSearchType.V2MarketToken as const,
                payload: {
                  assetId: configToken.assetId,
                  name: batchItem?.name ?? configToken.name,
                  symbol: batchItem?.symbol ?? configToken.symbol,
                  price: batchItem?.price ?? '0',
                  address: batchItem?.address ?? configToken.contractAddress,
                  network: networkId,
                  logoUrl: batchItem?.logoUrl ?? configToken.logo ?? '',
                  isNative: configToken.isNative,
                  decimals: batchItem?.decimals ?? 18,
                  liquidity: batchItem?.liquidity ?? '0',
                  volume_24h: batchItem?.volume24h ?? '0',
                  volume24h: batchItem?.volume24h,
                  marketCap: batchItem?.marketCap,
                  priceChange24hPercent: batchItem?.priceChange24hPercent,
                  communityRecognized: batchItem?.communityRecognized,
                },
              };
            })
            .filter(
              (item) =>
                (Boolean(item.payload.address) || item.payload.isNative) &&
                Number(item.payload.price) > 0,
            );

          if (v2Items.length) {
            const tokens =
              await this.backgroundApi.serviceMarket.resolveSearchTokenAssets(
                v2Items.map((item) => item.payload),
              );
            result[EUniversalSearchType.V2MarketToken] = {
              items: tokens.map((payload) => ({
                type: EUniversalSearchType.V2MarketToken,
                payload,
              })),
            };
          }
        }
      } catch {
        // searchRecommendTokens also failed
      }
    }
    return result;
  }

  @backgroundMethod()
  async universalSearch({
    input,
    networkId,
    accountId,
    indexedAccountId,
    searchTypes,
    tokenListCache,
    tokenListCacheMap,
    aggregateTokenListCacheMap,
    includeAllNetworks,
    allowHex64Address,
  }: {
    input: string;
    networkId?: string;
    accountId?: string;
    indexedAccountId?: string;
    searchTypes: EUniversalSearchType[];
    tokenListCache?: IAccountToken[];
    tokenListCacheMap?: Record<string, ITokenFiat>;
    aggregateTokenListCacheMap?: Record<string, { tokens: IAccountToken[] }>;
    // Resolves a new address on every network, not only indexed ones; for
    // callers that infer a network (address-only account links), not for
    // search suggestions.
    includeAllNetworks?: boolean;
    // For an address that code supplies (an account link), never for typed
    // text: a 32-byte hex input is then checked as an address, not withheld as
    // a private key.
    allowHex64Address?: boolean;
  }): Promise<IUniversalSearchBatchResult> {
    const result: IUniversalSearchBatchResult = {};
    const promiseResults = await Promise.allSettled([
      searchTypes.includes(EUniversalSearchType.Address)
        ? this.universalSearchOfAddress({
            input,
            networkId,
            includeAllNetworks,
            allowHex64Address,
          })
        : Promise.resolve([]),
      searchTypes.includes(EUniversalSearchType.V2MarketToken)
        ? this.universalSearchOfV2MarketToken(input)
        : Promise.resolve([]),
      searchTypes.includes(EUniversalSearchType.MarketStock)
        ? this.universalSearchOfMarketStock(input)
        : Promise.resolve([]),
      searchTypes.includes(EUniversalSearchType.MarketToken)
        ? this.universalSearchOfMarketToken(input)
        : Promise.resolve([]),
      searchTypes.includes(EUniversalSearchType.AccountAssets) &&
      accountId &&
      networkId &&
      indexedAccountId
        ? this.universalSearchOfAccountAssets({
            input,
            networkId,
            accountId,
            indexedAccountId,
            tokenListCache,
            tokenListCacheMap,
            aggregateTokenListCacheMap,
          })
        : Promise.resolve({
            tokens: [],
            tokenMap: {} as Record<string, ITokenFiat>,
          }),
      searchTypes.includes(EUniversalSearchType.Dapp)
        ? this.universalSearchOfDapp({ input })
        : Promise.resolve({ items: [] }),
      searchTypes.includes(EUniversalSearchType.Perp)
        ? this.universalSearchOfPerp({ input })
        : Promise.resolve({ items: [] }),
    ]);
    const [
      addressResultSettled,
      v2MarketTokenResultSettled,
      marketStockResultSettled,
      marketTokenResultSettled,
      accountAssetsResultSettled,
      dappResultSettled,
      perpResultSettled,
    ] = promiseResults;

    if (
      addressResultSettled.status === 'fulfilled' &&
      addressResultSettled.value &&
      'items' in addressResultSettled.value &&
      addressResultSettled.value.items.length > 0
    ) {
      result[EUniversalSearchType.Address] = addressResultSettled.value;
    }

    if (
      v2MarketTokenResultSettled.status === 'fulfilled' &&
      v2MarketTokenResultSettled.value &&
      v2MarketTokenResultSettled.value.length > 0
    ) {
      result[EUniversalSearchType.V2MarketToken] = {
        items: v2MarketTokenResultSettled.value.map((item) => ({
          type: EUniversalSearchType.V2MarketToken,
          payload: item,
        })),
      };
    }

    if (
      marketStockResultSettled.status === 'fulfilled' &&
      marketStockResultSettled.value &&
      marketStockResultSettled.value.length > 0
    ) {
      result[EUniversalSearchType.MarketStock] = {
        items: marketStockResultSettled.value.map((item) => ({
          type: EUniversalSearchType.MarketStock,
          payload: item,
        })),
      };
    }

    if (
      marketTokenResultSettled.status === 'fulfilled' &&
      marketTokenResultSettled.value &&
      marketTokenResultSettled.value.length > 0
    ) {
      result[EUniversalSearchType.MarketToken] = {
        items: marketTokenResultSettled.value.map((item) => ({
          type: EUniversalSearchType.MarketToken,
          payload: item,
        })),
      };
    }

    if (
      accountAssetsResultSettled.status === 'fulfilled' &&
      accountAssetsResultSettled.value &&
      accountAssetsResultSettled.value.tokens.length > 0 &&
      accountAssetsResultSettled.value.tokenMap
    ) {
      result[EUniversalSearchType.AccountAssets] = {
        items: accountAssetsResultSettled.value.tokens.map((token) => ({
          type: EUniversalSearchType.AccountAssets,
          payload: {
            token,
            tokenFiat:
              accountAssetsResultSettled.value.tokenMap[token.$key || ''],
          },
        })),
      };
    }

    if (
      dappResultSettled.status === 'fulfilled' &&
      dappResultSettled.value &&
      dappResultSettled.value.items.length > 0
    ) {
      result[EUniversalSearchType.Dapp] = dappResultSettled.value;
    }

    if (
      perpResultSettled.status === 'fulfilled' &&
      perpResultSettled.value &&
      perpResultSettled.value.items.length > 0
    ) {
      result[EUniversalSearchType.Perp] = perpResultSettled.value;
    }

    return result;
  }

  async universalSearchOfMarketToken(query: string) {
    return this.backgroundApi.serviceMarket.searchToken(query);
  }

  @backgroundMethod()
  async universalSearchOfV2MarketToken(query: string) {
    return this.backgroundApi.serviceMarket.searchV2Token(query);
  }

  @backgroundMethod()
  async universalSearchOfMarketStock(query: string) {
    const stockResult =
      await this.backgroundApi.serviceMarketV2.searchMarketStocks({
        query,
        limit: UNIVERSAL_SEARCH_STOCK_LIMIT,
      });
    if (!Array.isArray(stockResult?.items)) {
      return [];
    }
    return stockResult.items.map(mapMarketStockPublicItemToSearchToken);
  }

  async universalSearchOfAccountAssets({
    input,
    networkId,
    accountId,
    indexedAccountId,
    tokenListCache,
    tokenListCacheMap,
    aggregateTokenListCacheMap,
  }: {
    input: string;
    networkId: string;
    accountId: string;
    indexedAccountId: string;
    tokenListCache?: IAccountToken[];
    tokenListCacheMap?: Record<string, ITokenFiat>;
    aggregateTokenListCacheMap?: Record<string, { tokens: IAccountToken[] }>;
  }) {
    // PR-3 D2=B1 (tokenList cells full-delete): the UI no longer threads the
    // home `aggregateTokensListMapAtom` into the search params. When the caller
    // omits `aggregateTokenListCacheMap` the BG self-derives the scoped owned
    // sub-token list map for the searched owner so aggregate sub-token
    // (contract-address) matching in `getFilteredTokenBySearchKey`
    // (tokenUtils.ts:248-260,271-273) is preserved. Scoped to `{accountId,
    // networkId}` — the same owner key the home write uses
    // (TokenListBlock.tsx:2019) — and derived at most once per call.
    const resolvedAggregateTokenListMap =
      aggregateTokenListCacheMap ??
      (await this.backgroundApi.serviceToken.getLocalAggregateTokenListMap({
        accountId,
        networkId,
      }));

    if (tokenListCache && tokenListCacheMap) {
      return {
        tokens: sortTokensByFiatValue({
          tokens: getFilteredTokenBySearchKey({
            tokens: tokenListCache,
            searchKey: input,
            allowEmptyWhenBelowMinLength: true,
            aggregateTokenListMap: resolvedAggregateTokenListMap,
          }),
          map: tokenListCacheMap,
        }),
        tokenMap: tokenListCacheMap,
      };
    }

    await this.backgroundApi.serviceToken.abortFetchAccountTokens();

    const isAllNetwork = networkUtils.isAllNetwork({ networkId });

    let tokens: IAccountToken[] = [];
    let tokenMap: Record<string, ITokenFiat> = {};

    if (isAllNetwork) {
      const customTokensRawData =
        (await this.backgroundApi.simpleDb.customTokens.getRawData()) ??
        undefined;
      const { accountsInfo } =
        await this.backgroundApi.serviceAllNetwork.getAllNetworkAccounts({
          accountId,
          networkId,
          deriveType: undefined,
          nftEnabledOnly: false,
          excludeTestNetwork: true,
          networksEnabledOnly: !accountUtils.isOthersAccount({
            accountId,
          }),
        });

      const allNetworks = accountsInfo;
      const requests = allNetworks.map((networkDataString) => {
        return this.backgroundApi.serviceToken.fetchAccountTokens({
          dbAccount: networkDataString.dbAccount,
          networkId: networkDataString.networkId,
          accountId: networkDataString.accountId,
          flag: 'universal-search',
          isAllNetworks: true,
          isManualRefresh: false,
          mergeTokens: true,
          allNetworksAccountId: accountId,
          allNetworksNetworkId: networkId,
          saveToLocal: true,
          customTokensRawData,
          indexedAccountId,
        });
      });

      try {
        const resp = (await promiseAllSettledEnhanced(requests)).filter(
          Boolean,
        );

        const { allTokenList, allTokenListMap } = getMergedDeriveTokenData({
          data: resp,
          mergeDeriveAssetsEnabled: true,
        });

        tokens = allTokenList.tokens;
        tokenMap = allTokenListMap;
      } catch (e) {
        console.error(e);
        await this.backgroundApi.serviceToken.abortFetchAccountTokens();
        return {
          tokens,
          tokenMap,
        };
      }

      return {
        tokens: sortTokensByFiatValue({
          tokens: getFilteredTokenBySearchKey({
            tokens,
            searchKey: input,
            aggregateTokenListMap: resolvedAggregateTokenListMap,
          }),
          map: tokenMap,
        }),
        tokenMap,
      };
    }

    const vaultSettings = await getVaultSettings({ networkId });
    if (vaultSettings.mergeDeriveAssetsEnabled) {
      const { networkAccounts } =
        await this.backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes(
          {
            networkId,
            indexedAccountId,
            excludeEmptyAccount: true,
          },
        );

      const resp = await promiseAllSettledEnhanced(
        networkAccounts.map(
          (networkAccount) => () =>
            this.backgroundApi.serviceToken.fetchAccountTokens({
              accountId: networkAccount.account?.id ?? '',
              mergeTokens: true,
              networkId,
              flag: 'universal-search',
              saveToLocal: true,
              indexedAccountId,
            }),
        ),
        { continueOnError: true, concurrency: PROMISE_CONCURRENCY_LIMIT },
      );

      const { allTokenList, allTokenListMap } = getMergedDeriveTokenData({
        data: resp.filter(Boolean),
        mergeDeriveAssetsEnabled: true,
      });

      tokens = allTokenList.tokens;
      tokenMap = allTokenListMap;
    } else {
      const r = await this.backgroundApi.serviceToken.fetchAccountTokens({
        accountId,
        mergeTokens: true,
        networkId,
        flag: 'universal-search',
        saveToLocal: true,
        indexedAccountId,
      });

      tokens = r.allTokens?.data ?? [];
      tokenMap = r.allTokens?.map ?? ({} as Record<string, ITokenFiat>);
    }

    return {
      tokens: sortTokensByFiatValue({
        tokens: getFilteredTokenBySearchKey({
          tokens,
          searchKey: input,
          aggregateTokenListMap: resolvedAggregateTokenListMap,
        }),
        map: tokenMap,
      }),
      tokenMap,
    };
  }

  // `indexedOnly` keeps the networks the backend indexes, the only ones a new
  // (not yet added) address is offered on. A current EVM network without an
  // index then yields to the first indexed EVM network.
  private getUniversalValidateNetworkIds = memoizee(
    async ({
      networkId,
      indexedOnly,
    }: {
      networkId?: string;
      indexedOnly?: boolean;
    }) => {
      const { serviceNetwork } = this.backgroundApi;
      const { networks: allNetworks } = await serviceNetwork.getAllNetworks();
      const networks = indexedOnly
        ? allNetworks.filter((network) => network.backendIndex === true)
        : allNetworks;
      let isEvmAddressChecked = false;
      const items: string[] = [];

      if (
        networkId &&
        networkUtils.isEvmNetwork({ networkId }) &&
        networks.some((network) => network.id === networkId)
      ) {
        isEvmAddressChecked = true;
        items.push(networkId);
      }

      for (const network of networks) {
        if (networkUtils.isLightningNetworkByNetworkId(network.id)) {
          // eslint-disable-next-line no-continue
          continue;
        }

        if (isEvmAddressChecked && network.impl === IMPL_EVM) {
          // eslint-disable-next-line no-continue
          continue;
        }
        items.push(network.id);

        // evm address check only once
        if (network.impl === IMPL_EVM) {
          isEvmAddressChecked = true;
        }
      }
      return items;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ hour: 1 }),
    },
  );

  async universalSearchOfAddress({
    input,
    networkId,
    includeAllNetworks,
    allowHex64Address,
  }: {
    input: string;
    networkId?: string;
    includeAllNetworks?: boolean;
    allowHex64Address?: boolean;
  }): Promise<IUniversalSearchSingleResult> {
    const { serviceValidator } = this.backgroundApi;
    const trimmedInput = input.trim();

    // Always search for account names regardless of address validation
    const accountNameSearchPromise = this.searchAccountsByName({
      searchTerm: trimmedInput,
      networkId,
    });

    // Step 1: Match added accounts (incl. watch-only) locally, without
    // waiting for the server-side format check.
    let addressSearchItems = await this.findInternalAccountsByAddress({
      input: trimmedInput,
      networkId,
    });

    // Step 2: If no added account matches, look for a new address on the
    // networks the backend indexes.
    if (addressSearchItems.length === 0) {
      const networkIdList = await this.getUniversalValidateNetworkIds({
        networkId,
        indexedOnly: !includeAllNetworks,
      });
      try {
        const batchValidateResult = networkIdList.length
          ? await serviceValidator.validateAddressBatch({
              networkIdList,
              accountAddress: trimmedInput,
              allowHex64Address,
            })
          : undefined;
        if (batchValidateResult?.isValid) {
          const externalAddressResults = await this.findExternalAddresses({
            input: trimmedInput,
            networkId,
            batchValidateResult,
          });
          addressSearchItems = externalAddressResults.items;
        }
      } catch (error) {
        // Keep the local results when the format check is unreachable.
        console.error('[universalSearchOfAddress] validate failed', error);
      }
    }

    const accountNameResults = await accountNameSearchPromise;

    // Step 3: Merge results with address search results having priority
    const mergedItems = [
      ...addressSearchItems, // Address search results first (higher priority)
      ...accountNameResults.items, // Account name search results second
    ];

    if (process.env.NODE_ENV !== 'production') {
      console.log('[universalSearchOfAddress] mergedItems: ', mergedItems);
    }

    return { items: mergedItems } as IUniversalSearchSingleResult;
  }

  private async findInternalAccountsByAddress({
    input,
    networkId,
  }: {
    input: string;
    networkId?: string;
  }): Promise<IUniversalSearchResultItem[]> {
    const { serviceAccount, serviceValidator } = this.backgroundApi;
    const [allNetworkIds, { accounts }] = await Promise.all([
      this.getUniversalValidateNetworkIds({ networkId }),
      serviceAccount.getAllAccounts({ filterRemoved: true }),
    ]);
    // Only chains that hold a local account can match one.
    const accountImpls = new Set(accounts.map((account) => account.impl));
    const networkIds = allNetworkIds.filter((id) =>
      accountImpls.has(networkUtils.getNetworkImpl({ networkId: id })),
    );
    const validations = await Promise.all(
      networkIds.map(async (id) => {
        try {
          // Skip loading a privacy chain runtime for input of another shape.
          if (
            !(await mayBeLocalWalletAddress({ networkId: id, address: input }))
          )
            return undefined;
          const validation = await serviceValidator.localValidateAddress({
            networkId: id,
            address: input,
          });
          return validation.isValid ? validation : undefined;
        } catch {
          return undefined;
        }
      }),
    );

    const items: IUniversalSearchResultItem[] = [];
    // Deduplicate by address + impl combination
    // (e.g., same Polkadot address valid on hydration, bifrost, asset-hub should show once)
    const processedAddressImplKeys = new Set<string>();
    for (const [index, validNetworkId] of networkIds.entries()) {
      const validation = validations[index];
      if (!validation) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const dedupeKey = this.buildAddressImplDedupeKey(
        validation.displayAddress,
        validNetworkId,
      );
      if (processedAddressImplKeys.has(dedupeKey)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      const internalItems = await this.findInternalWalletAccounts({
        address: validation.displayAddress,
        networkId: validNetworkId,
        searchedEncoding: validation.encoding,
      });
      if (internalItems.length > 0) {
        items.push(...internalItems);
        processedAddressImplKeys.add(dedupeKey);
      }
    }
    return items;
  }

  private async findInternalWalletAccounts({
    address,
    networkId,
    searchedEncoding,
  }: {
    address: string;
    networkId?: string;
    searchedEncoding?: EAddressEncodings;
  }): Promise<IUniversalSearchResultItem[]> {
    const { serviceNetwork, serviceAccount } = this.backgroundApi;
    const items: IUniversalSearchResultItem[] = [];

    // Get all accounts with this address
    const walletAccountItems = await serviceAccount.getAccountNameFromAddress({
      networkId: networkId || '',
      address,
    });

    if (!walletAccountItems.length) {
      return items;
    }

    // Sort accounts by type (HD/HW first)
    const sortedAccounts = sortBy(walletAccountItems, (item) =>
      this.getAccountPriority(item.accountId),
    );

    // Get network info
    const network = await serviceNetwork.getNetworkSafe({
      networkId: networkId || '',
    });
    if (!network) {
      return items;
    }

    const deFiRawData =
      (await this.backgroundApi.simpleDb.deFi.getRawData()) ?? undefined;

    // Create search result items
    for (const accountItem of sortedAccounts) {
      let account;
      let indexedAccount;
      let wallet;
      let accountsValue;
      let accountsDeFiOverview;
      // Default to the validated network. For watch-only / imported /
      // external accounts this is re-resolved below to the account's own
      // network, since the validated networkId may point at a different
      // chain of the same impl (e.g. eth vs polygon for EVM addresses).
      let resolvedNetwork = network;
      let resolvedNetworkId = networkId || '';
      try {
        if (
          accountUtils.isOthersAccount({
            accountId: accountItem.accountId,
          })
        ) {
          account = await serviceAccount.getAccount({
            accountId: accountItem.accountId,
            networkId: networkId || '',
          });
          // Address index entries written by older versions may map an
          // address of another chain to this network.
          if (
            account &&
            !accountUtils.isAccountCompatibleWithNetwork({
              account,
              networkId: networkId || '',
            })
          ) {
            // eslint-disable-next-line no-continue
            continue;
          }
          if (account?.id) {
            // Watch-only / imported / external accounts are bound to the
            // network they were created on (createAtNetwork). When the same
            // EVM address is searched while the active network is non-EVM,
            // the validated networkId resolves to the default EVM chain (eth)
            // rather than the account's real network — so the value lookup
            // and navigation would target the wrong chain. Re-resolve the
            // network from the account itself.
            const createdNetworkId =
              await serviceAccount.getAccountCreatedNetworkId({ account });
            if (createdNetworkId && createdNetworkId !== resolvedNetworkId) {
              const createdNetwork = await serviceNetwork.getNetworkSafe({
                networkId: createdNetworkId,
              });
              if (createdNetwork) {
                resolvedNetwork = createdNetwork;
                resolvedNetworkId = createdNetworkId;
              }
            }
            accountsValue = (
              await this.backgroundApi.serviceAccountProfile.getAccountsValue({
                accounts: [
                  {
                    accountId: account.id,
                    networkId: resolvedNetworkId,
                    accountAddress: account.address,
                    xpub: accountUtils.pickXpubFromDBAccount(account),
                  },
                ],
              })
            )?.[0];
          }
        } else {
          indexedAccount = await serviceAccount.getIndexedAccount({
            id: accountItem.accountId,
          });

          // Locate the dbAccount that actually owns the searched address.
          // `getNetworkAccountsInSameIndexedAccountId` picks the first
          // network-compatible dbAccount, which for chains with multiple
          // derive types under one indexed account (e.g. BTC
          // legacy/nested-segwit/native-segwit/taproot) is not necessarily
          // the one whose address matched the search — leading to a worth
          // lookup against the wrong xpub.
          const { accounts: allDbAccounts } =
            await serviceAccount.getAccountsInSameIndexedAccountId({
              indexedAccountId: accountItem.accountId,
            });
          const normalizedAddress = address.toLowerCase();
          const exactMatches = allDbAccounts.filter(
            (a) => a.address?.toLowerCase() === normalizedAddress,
          );
          let matchedDbAccount = exactMatches.find((a) =>
            accountUtils.isAccountCompatibleWithNetwork({
              account: a,
              networkId: networkId || '',
            }),
          );
          // The address belongs to this account on another chain only: a
          // cross-chain address index entry written by an older version.
          if (!matchedDbAccount && exactMatches.length > 0) {
            // eslint-disable-next-line no-continue
            continue;
          }

          if (!matchedDbAccount) {
            const compatibles = allDbAccounts.filter((a) =>
              accountUtils.isAccountCompatibleWithNetwork({
                account: a,
                networkId: networkId || '',
              }),
            );
            // BTC fresh-address mode registers non-0/0 receive addresses
            // against the indexedAccountId, but `dbAccount.address` stays at
            // the derive type's 0/0 master — so the exact match above misses.
            // Each derive type owns a unique encoding, so resolve via the
            // dbAccount's `template` before the "first compatible" fallback,
            // otherwise the row would show the wrong derive type's balance.
            if (networkId && searchedEncoding) {
              const deriveInfoMap =
                await serviceNetwork.getDeriveInfoMapOfNetwork({ networkId });
              const templateToEncoding = new Map<
                string,
                EAddressEncodings | undefined
              >();
              for (const info of Object.values(deriveInfoMap)) {
                if (info?.template) {
                  templateToEncoding.set(info.template, info.addressEncoding);
                }
              }
              matchedDbAccount = compatibles.find(
                (a) =>
                  a.template &&
                  templateToEncoding.get(a.template) === searchedEncoding,
              );
            }

            if (!matchedDbAccount) {
              matchedDbAccount = compatibles[0];
            }
          }

          if (matchedDbAccount) {
            try {
              account = await serviceAccount.getAccount({
                accountId: matchedDbAccount.id,
                networkId: networkId || '',
              });
            } catch {
              // Incompatible or unresolvable account is skipped below.
            }
          }

          if (account?.id) {
            // Scope the worth lookup to the matched (address, xpub) — not the
            // whole indexedAccount — so identical-address rows from different
            // wallets read the same SimpleDb entry and agree.
            accountsValue =
              await this.backgroundApi.serviceAccountProfile.getAllNetworkAccountsValueByAddress(
                {
                  networkAccountId: account.id,
                  accountAddress: matchedDbAccount?.address,
                  xpub: matchedDbAccount
                    ? accountUtils.pickXpubFromDBAccount(matchedDbAccount)
                    : undefined,
                },
              );
          }
        }

        if (!account?.id) {
          // UniversalSearchAddressItem treats items without `account` (and not
          // searched by account name) as external watch-only addresses. Skip if
          // no concrete account resolved on this network.
          // eslint-disable-next-line no-continue
          continue;
        }

        accountsDeFiOverview = (
          await this.backgroundApi.serviceDeFi.getAccountsLocalDeFiOverview({
            accounts: [
              {
                accountId: accountItem.accountId,
                networkId: resolvedNetworkId,
                accountAddress: address,
              },
            ],
            deFiRawData,
          })
        )?.[0];

        const walletId = accountUtils.getWalletIdFromAccountId({
          accountId: accountItem.accountId,
        });
        wallet = await serviceAccount.getWalletSafe({
          walletId,
        });
      } catch (e) {
        console.error('Failed to get account or indexedAccount:', e);
        // if get account or indexedAccount failed, skip current account, continue to next
        // eslint-disable-next-line no-continue
        continue;
      }

      items.push({
        type: EUniversalSearchType.Address,
        payload: {
          addressInfo: {
            isValid: true,
            displayAddress: address,
            normalizedAddress: address,
            encoding: EAddressEncodings.P2PKH,
          },
          network: resolvedNetwork,
          accountInfo: {
            accountId: accountItem.accountId,
            formattedName: `${accountItem.walletName} / ${accountItem.accountName}`,
          },
          wallet,
          account,
          indexedAccount,
          accountsValue,
          accountsDeFiOverview,
        },
      } as IUniversalSearchResultItem);
    }

    return items;
  }

  private nearSearchAccountExists = memoizee(
    async (networkId: string, address: string): Promise<boolean> => {
      const client = await this.getClient(EServiceEndpointEnum.Wallet);
      const resp = await client.post<IRpcProxyResponse<{ amount: string }>>(
        '/wallet/v1/proxy/wallet',
        {
          networkId,
          body: [
            {
              route: 'rpc',
              params: {
                method: 'query',
                params: {
                  request_type: 'view_account',
                  account_id: address,
                  finality: 'final',
                },
              },
            },
          ],
        },
        { timeout: timerUtils.getTimeDurationMs({ seconds: 3 }) },
      );
      const response = resp.data.data.data?.[0];
      const error = response?.error;
      if (error && 'cause' in error) {
        const { cause } = error;
        if (
          cause &&
          typeof cause === 'object' &&
          'name' in cause &&
          cause.name === 'UNKNOWN_ACCOUNT'
        ) {
          return false;
        }
      }
      if (error || typeof response?.result?.amount !== 'string') {
        // Reject transient/malformed responses so memoizee does not cache them.
        throw new OneKeyLocalError('NEAR search account lookup failed');
      }
      return true;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
      max: 100,
      promise: true,
    },
  );

  private async findExternalAddresses({
    input,
    networkId,
    batchValidateResult,
  }: {
    input: string;
    networkId?: string;
    batchValidateResult: { networkIds: string[] };
  }): Promise<IUniversalSearchSingleResult> {
    const { serviceNetwork, serviceValidator } = this.backgroundApi;
    const items: IUniversalSearchResultItem[] = [];

    // Deduplicate by address + impl combination
    const processedAddressImplKeys = new Set<string>();

    // Validate for each supported network
    for (const batchNetworkId of batchValidateResult.networkIds) {
      const settings = await getVaultSettings({ networkId: batchNetworkId });
      if (settings.watchingAccountEnabled) {
        const network = await serviceNetwork.getNetworkSafe({
          networkId: batchNetworkId,
        });
        // A result opens a watch-only account, so it takes the watch-only address forms.
        const localValidateResult =
          await serviceValidator.localValidateWatchingAddress({
            networkId: batchNetworkId,
            address: input,
          });

        if (network && localValidateResult.isValid) {
          if (
            network.impl === IMPL_NEAR &&
            localValidateResult.encoding === EAddressEncodings.REGISTER_ACCOUNT
          ) {
            // A syntactically valid name can also be an ordinary web domain.
            const exists = await this.nearSearchAccountExists(
              batchNetworkId,
              localValidateResult.normalizedAddress,
            ).catch(() => false);
            if (!exists) {
              // eslint-disable-next-line no-continue
              continue;
            }
          }
          const dedupeKey = this.buildAddressImplDedupeKey(
            localValidateResult.displayAddress,
            batchNetworkId,
          );

          if (processedAddressImplKeys.has(dedupeKey)) {
            // eslint-disable-next-line no-continue
            continue;
          }

          items.push({
            type: EUniversalSearchType.Address,
            payload: {
              addressInfo: localValidateResult,
              network,
            },
          } as IUniversalSearchResultItem);
          processedAddressImplKeys.add(dedupeKey);
        }
      }
    }

    // Sort results with current network priority
    const currentNetwork = await serviceNetwork.getNetworkSafe({
      networkId: networkId || '',
    });
    const sortedItems = this.sortAddressResults(items, currentNetwork);

    console.log('[universalSearchOfAddress] externalItems: ', {
      items: sortedItems,
    });

    return { items: sortedItems } as IUniversalSearchSingleResult;
  }

  @backgroundMethod()
  async searchUrlAccount({
    input,
    networkId,
    isHex64AddressLookup,
  }: {
    input: string;
    networkId?: string;
    // Set by a press on "Look up by address" in universal search, never while
    // text is typed: bare 32-byte hex is then checked as an address on the
    // device, by the chain types that take that format. Nothing is sent.
    isHex64AddressLookup?: boolean;
  }): Promise<IUniversalSearchSingleResult> {
    const { serviceNetwork, serviceValidator } = this.backgroundApi;
    const trimmedInput = input.trim();
    if (isHex64AddressLookup && isHex64KeyFormat(trimmedInput)) {
      const { networks } = await serviceNetwork.getAllNetworks();
      const networkIds = HEX64_ADDRESS_IMPLS.flatMap((impl) =>
        networks.filter((item) => item.impl === impl).map((item) => item.id),
      );
      // Lower case is the spelling each of these checks takes.
      return this.findExternalAddresses({
        input: trimmedInput.toLowerCase(),
        networkId,
        batchValidateResult: { networkIds },
      });
    }

    // Step 1: Get indexed networks and batch validate
    const networkIdList = await this.getUniversalValidateNetworkIds({
      networkId,
      indexedOnly: true,
    });
    if (!networkIdList.length) {
      return { items: [] } as IUniversalSearchSingleResult;
    }
    const batchValidateResult = await serviceValidator.validateAddressBatch({
      networkIdList,
      accountAddress: trimmedInput,
    });

    if (!batchValidateResult.isValid) {
      return { items: [] } as IUniversalSearchSingleResult;
    }

    // Step 2: Only search for external addresses
    const externalAddressResults = await this.findExternalAddresses({
      input: trimmedInput,
      networkId,
      batchValidateResult,
    });

    console.log('[searchUrlAccount] externalItems: ', {
      items: externalAddressResults.items,
    });

    return externalAddressResults;
  }

  private sortAddressResults(
    items: IUniversalSearchResultItem[],
    currentNetwork?: IServerNetwork,
  ): IUniversalSearchResultItem[] {
    return sortBy(items as IUniversalSearchAddress[], (item) => {
      if (currentNetwork?.id) {
        const currentImpl = networkUtils.getNetworkImpl({
          networkId: currentNetwork.id,
        });
        if (
          currentImpl === IMPL_EVM &&
          item.payload.network?.impl === currentImpl
        ) {
          // A current network without an index keeps the indexed EVM network.
          if (currentNetwork.backendIndex === true) {
            item.payload.network = currentNetwork;
          }
          return 0;
        }
      }
      return 1;
    });
  }

  private async searchAccountsByName({
    searchTerm,
    networkId,
  }: {
    searchTerm: string;
    networkId?: string;
  }): Promise<IUniversalSearchSingleResult> {
    const {
      serviceAccount,
      serviceNetwork,
      serviceAccountProfile,
      serviceValidator,
    } = this.backgroundApi;

    if (!searchTerm.trim()) {
      return { items: [] } as IUniversalSearchSingleResult;
    }

    const threshold = 0.3;
    const maxResults = 20;
    const includeScore = true;
    const includeMatches = true;
    const shouldSort = true;
    const minMatchCharLength = 3;

    // search indexed accounts
    const { indexedAccounts } = await serviceAccount.getAllIndexedAccounts({
      filterRemoved: true,
    });
    const indexedAccountsFuse = buildFuse(indexedAccounts, {
      keys: ['name'],
      threshold,
      includeScore,
      includeMatches,
      minMatchCharLength,
      shouldSort,
    });
    const indexedAccountsSearchResult = indexedAccountsFuse.search(searchTerm);
    const indexedAccountsResults = indexedAccountsSearchResult
      .slice(0, maxResults)
      .map((i) => async () => {
        try {
          const wallet = await serviceAccount.getWalletSafe({
            walletId: i.item.walletId,
          });
          // Compound-key shape consumed by `calculateAccountTotalValue`; the
          // per-networkId shape from the indexed-account aggregator would not
          // match the row's linkedAccountId.
          const accountsValue =
            await serviceAccountProfile.getAllNetworkAccountsValueByAccountId({
              accountId: i.item.id,
            });

          let account: INetworkAccount | undefined;
          let addressInfo: IAddressValidation | undefined;

          if (networkId && !networkUtils.isAllNetwork({ networkId })) {
            const deriveType =
              await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork(
                {
                  networkId,
                },
              );
            account = await this.backgroundApi.serviceAccount.getNetworkAccount(
              {
                accountId: undefined,
                indexedAccountId: i.item.id,
                networkId,
                deriveType,
              },
            );

            if (account) {
              addressInfo =
                await this.backgroundApi.serviceValidator.localValidateAddress({
                  networkId,
                  address: account.address,
                });
            }
          }

          return {
            wallet,
            indexedAccount: i.item,
            accountsValue,
            accountInfo: {
              accountId: i.item.id,
              formattedName: `${wallet?.name || ''} / ${i.item.name}`,
              accountName: i.item.name,
            },
            score: i.score,
            network: undefined,
            account,
            addressInfo,
          };
        } catch (e) {
          console.error('Failed to get indexed account data:', e);
          return null;
        }
      });

    // search other accounts
    const { accounts } = await serviceAccount.getAllAccounts({
      filterRemoved: true,
    });
    const otherAccounts = accounts.filter((account) =>
      accountUtils.isOthersAccount({ accountId: account.id }),
    );
    const otherAccountsFuse = buildFuse(otherAccounts, {
      keys: ['name'],
      threshold,
      includeScore,
      includeMatches,
      minMatchCharLength,
      shouldSort,
    });
    const otherAccountsSearchResult = otherAccountsFuse.search(searchTerm);
    const otherAccountsResults = otherAccountsSearchResult
      .slice(0, maxResults)
      .map((i) => async () => {
        try {
          const walletId = accountUtils.getWalletIdFromAccountId({
            accountId: i.item.id,
          });
          const wallet = await serviceAccount.getWalletSafe({
            walletId,
          });
          const network = await serviceNetwork.getNetworkSafe({
            networkId: i.item.createAtNetwork,
          });
          let account = i.item;
          if (!account.address && network?.id) {
            account = await serviceAccount.getAccount({
              accountId: i.item.id,
              networkId: network.id,
            });
          }
          const accountsValue = (
            await serviceAccountProfile.getAccountsValue({
              accounts: [
                {
                  accountId: i.item.id,
                  networkId: i.item.createAtNetwork ?? network?.id ?? '',
                  accountAddress: account.address,
                  xpub: accountUtils.pickXpubFromDBAccount(account),
                },
              ],
            })
          )?.[0];
          const localValidateResult =
            await serviceValidator.localValidateAddress({
              networkId: i.item.createAtNetwork ?? '',
              address: i.item.address,
            });
          return {
            wallet,
            network,
            account,
            accountsValue,
            addressInfo: localValidateResult,
            accountInfo: {
              accountId: i.item.id,
              formattedName: `${wallet?.name || ''} / ${i.item.name}`,
              accountName: i.item.name,
            },
            score: i.score,
            indexedAccount: undefined,
          };
        } catch (e) {
          console.error('Failed to get other account data:', e);
          return null;
        }
      });

    const allResults = [
      ...(await promiseAllSettledEnhanced(indexedAccountsResults, {
        continueOnError: true,
        concurrency: PROMISE_CONCURRENCY_LIMIT,
      })),
      ...(await promiseAllSettledEnhanced(otherAccountsResults, {
        continueOnError: true,
        concurrency: PROMISE_CONCURRENCY_LIMIT,
      })),
    ]
      .filter(Boolean)
      // First sort by account type (HD/HW/QR/Imported first, then others)
      .toSorted((a, b) => {
        const aAccountId = a?.account?.id || a?.indexedAccount?.id;
        const bAccountId = b?.account?.id || b?.indexedAccount?.id;
        const aPriority = this.getAccountPriority(aAccountId);
        const bPriority = this.getAccountPriority(bAccountId);

        if (aPriority !== bPriority) {
          return aPriority - bPriority;
        }

        // Then sort by account value
        const aValue = Number(a?.accountsValue?.value) || 0;
        const bValue = Number(b?.accountsValue?.value) || 0;
        if (aValue !== bValue) {
          return bValue - aValue;
        }

        // Finally sort by search score
        const aScore = a?.score ?? 0;
        const bScore = b?.score ?? 0;
        return bScore - aScore;
      })
      .slice(0, maxResults);

    // Format results as IUniversalSearchAddress items
    const items = allResults.map((result) => {
      return {
        type: EUniversalSearchType.Address,
        payload: {
          wallet: result.wallet,
          account: result.account,
          indexedAccount: result.indexedAccount,
          network: result.network,
          addressInfo: result.addressInfo,
          accountInfo: result.accountInfo,
          accountsValue: result.accountsValue,
          isSearchedByAccountName: true,
        },
      };
    });

    console.log('[searchAccountsByName] items: ', items);

    return { items } as IUniversalSearchSingleResult;
  }

  // Undefined when the universe is not fully cached: an incomplete cache cannot
  // prove an asset is gone, and filtering against it would empty the results.
  private async readTradablePerpMaxLeverageMap(): Promise<
    Map<string, number> | undefined
  > {
    try {
      const { universesByDex, updatedAt } =
        await this.backgroundApi.simpleDb.perp.getTradingUniverse();
      if (!isPerpsUniverseCacheComplete(universesByDex)) {
        return undefined;
      }
      const isStale =
        !updatedAt || Date.now() - updatedAt > PERPS_UNIVERSE_SEARCH_MAX_AGE_MS;
      if (isStale) {
        return undefined;
      }
      return buildTradablePerpMaxLeverageMap(universesByDex);
    } catch {
      return undefined;
    }
  }

  private universalSearchOfPerpCached = memoizee(
    async (input: string): Promise<IUniversalSearchPerpResult> => {
      try {
        // Kick the refresh off before the request so both are in flight at
        // once: a missing or stale universe is only awaited below, and only
        // when there are perp rows that actually need filtering.
        const cachedPerpMaxLeverage =
          await this.readTradablePerpMaxLeverageMap();
        const refreshPromise = cachedPerpMaxLeverage
          ? undefined
          : this.backgroundApi.serviceHyperliquid
              .refreshTradingMeta()
              .then(() => true)
              .catch(() => false);

        const client = await this.getClient(EServiceEndpointEnum.Wallet);
        const response = await client.get<{
          data: Array<{
            type: string;
            logoUrl: string;
            name: string;
            maxLeverage: number;
            midPx: string;
            dayNtlVlm: string;
            subtitle?: string;
          }>;
        }>('/wallet/v1/proxy/hyperliquid/perpsAsset', {
          params: {
            query: input,
            assetTypeVersion: PERPS_ASSET_TYPE_VERSION,
          },
        });

        const rawAssets = response?.data?.data;
        // Only wait on the refresh when there is something to filter: a query
        // that matches no perp asset needs no universe at all.
        const tradablePerpMaxLeverage =
          rawAssets?.length && (await refreshPromise)
            ? await this.readTradablePerpMaxLeverageMap()
            : cachedPerpMaxLeverage;

        const normalizedQuery = input.trim().toLowerCase();
        const requiresLiteralMatch =
          /^[a-z0-9]+$/.test(normalizedQuery) &&
          normalizedQuery.length <= PERPS_SEARCH_LITERAL_MATCH_MAX_QUERY_LENGTH;
        // Read only when the filter can drop something: an alias is the only
        // way a query reaches a market whose ticker and subtitle both miss it.
        const tokenSearchAliases = requiresLiteralMatch
          ? await this.backgroundApi.serviceHyperliquid.getTokenSearchAliases()
          : undefined;

        const items: IUniversalSearchPerpResult['items'] =
          rawAssets
            ?.filter((asset) => {
              const coin = buildCoinFromSearchAssetType({
                assetType: asset.type,
                name: asset.name,
              });
              // `asset.type` is the dex prefix, so matching it exactly keeps
              // `xyz` browsing that sub-dex without a fragment such as `ar`
              // waving through every `para` row.
              if (
                requiresLiteralMatch &&
                asset.type?.toLowerCase() !== normalizedQuery &&
                ![asset.name, asset.subtitle].some((field) =>
                  field?.toLowerCase().includes(normalizedQuery),
                ) &&
                !matchesTokenSearchAlias({
                  query: normalizedQuery,
                  aliases: coin
                    ? tokenSearchAliases?.[coin]?.aliases
                    : undefined,
                })
              ) {
                return false;
              }
              // The search index still carries delisted assets — `xyz:UNITREE`
              // survives there after moving to `para`, so the same ticker would
              // appear twice with one dead row.
              if (!tradablePerpMaxLeverage) {
                return true;
              }
              return Boolean(coin && tradablePerpMaxLeverage.has(coin));
            })
            .map((asset) => {
              const coin = buildCoinFromSearchAssetType({
                assetType: asset.type,
                name: asset.name,
              });
              return {
                type: EUniversalSearchType.Perp,
                payload: {
                  assetType: asset.type,
                  logoUrl: asset.logoUrl,
                  name: asset.name,
                  maxLeverage:
                    (coin ? tradablePerpMaxLeverage?.get(coin) : undefined) ??
                    asset.maxLeverage,
                  midPx: asset.midPx,
                  dayNtlVlm: asset.dayNtlVlm,
                  subtitle: asset.subtitle,
                },
              };
            }) ?? [];

        return { items };
      } catch (error) {
        console.error('[universalSearchOfPerp] error:', error);
        throw error; // Re-throw to prevent caching failed results
      }
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
      promise: true,
    },
  );

  async universalSearchOfPerp({
    input,
  }: {
    input: string;
  }): Promise<IUniversalSearchPerpResult> {
    if (isWalletSecretSearchInput(input)) {
      return { items: [] };
    }
    return this.universalSearchOfPerpCached(input);
  }

  // Keyed by locale too: the server localizes articles by the request locale
  // header, so a language switch must not reuse the previous language's hits.
  private universalSearchOfHelpCenterCached = memoizee(
    async (
      keyword: string,
      _locale: string,
    ): Promise<IUniversalSearchHelpCenterResult> => {
      try {
        const client = await this.getClient(EServiceEndpointEnum.Utility);
        const response = await client.get<{
          code: number;
          data?: {
            items?: Partial<IUniversalSearchHelpCenterArticle>[];
          };
        }>('/utility/v1/help-center/search', {
          params: {
            keyword,
            limit: HELP_CENTER_SEARCH_LIMIT,
          },
        });

        const helpCenterOrigin = uriUtils.safeParseURL(HELP_CENTER_URL)?.origin;
        const items: IUniversalSearchHelpCenterResult['items'] = (
          response?.data?.data?.items ?? []
        )
          .filter(
            (article): article is IUniversalSearchHelpCenterArticle =>
              Boolean(article?.id && article?.title && article?.url) &&
              // Results open in the in-app browser without showing their
              // destination, so only official help center links are kept.
              Boolean(helpCenterOrigin) &&
              uriUtils.safeParseURL(article.url ?? '')?.origin ===
                helpCenterOrigin,
          )
          .map(({ id, title, summary, url }) => ({
            type: EUniversalSearchType.HelpCenter as const,
            payload: { id, title, summary: summary ?? '', url },
          }));

        return { items };
      } catch (error) {
        console.error('[universalSearchOfHelpCenter] error:', error);
        // Optional section: the page degrades silently, never a global toast.
        errorToastUtils.toastIfErrorDisable(error);
        throw error; // Re-throw to prevent caching failed results
      }
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ seconds: 30 }),
      max: 50,
      promise: true,
    },
  );

  // Called on its own rather than through `universalSearch`: the endpoint is
  // slow, so the page waits for it with its own budget.
  @backgroundMethod()
  async universalSearchOfHelpCenter({
    input,
  }: {
    input: string;
  }): Promise<IUniversalSearchHelpCenterResult> {
    // Checked before the cut below, which would leave part of a phrase.
    if (isWalletSecretSearchInput(input)) {
      return { items: [] };
    }
    let keyword = input.trim().slice(0, HELP_CENTER_SEARCH_KEYWORD_MAX_LENGTH);
    // A cut through a surrogate pair leaves a lone half that URL encoding
    // rejects.
    if (/[\uD800-\uDBFF]$/.test(keyword)) {
      keyword = keyword.slice(0, -1);
    }
    keyword = keyword.trim();
    if (!keyword) {
      return { items: [] };
    }
    return this.universalSearchOfHelpCenterCached(
      keyword,
      appLocale.getLocale(),
    );
  }

  async universalSearchOfDapp({
    input,
  }: {
    input: string;
  }): Promise<IUniversalSearchDappResult> {
    const { serviceDiscovery } = this.backgroundApi;
    const searchResult = await serviceDiscovery.searchDApp(input);

    // Filter and process results similar to Discovery search
    const exactUrlResults =
      searchResult?.filter((item) => item.isExactUrl) || [];
    const otherResults = searchResult?.filter((item) => !item.isExactUrl) || [];

    // Add Google search item if there is input. A wallet credential gets no
    // such row: pressing it saves the typed text to recent searches and opens
    // a web search with it.
    const googleSearchDapp =
      input.trim() && !isWalletSecretSearchInput(input)
        ? {
            dappId: SEARCH_ITEM_ID,
            name: `${appLocale.intl.formatMessage({
              id: ETranslations.explore_search_placeholder,
            })} "${input}"`,
            url: uriUtils.buildGoogleSearchUrl(input),
            logo: GOOGLE_LOGO_URL,
            description: '',
            networkIds: [],
            tags: [],
          }
        : null;

    // Format results into universal search format
    const allDapps = [
      ...exactUrlResults,
      ...otherResults,
      ...(googleSearchDapp ? [googleSearchDapp] : []),
    ];
    const items = allDapps.map((dapp) => ({
      type: EUniversalSearchType.Dapp as const,
      payload: dapp,
    }));

    return { items };
  }
}

export default ServiceUniversalSearch;
