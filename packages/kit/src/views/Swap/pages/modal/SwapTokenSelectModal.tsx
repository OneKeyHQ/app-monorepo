import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useRoute } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type {
  IActionListItemProps,
  IPageNavigationProp,
} from '@onekeyhq/components';
import {
  ActionList,
  Divider,
  Empty,
  ListView,
  Notice,
  Page,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  XStack,
  YStack,
  isNativeTablet,
  runAfterActionListClose,
  useClipboard,
  useIPadModalPageWidth,
  useMedia,
  useSafeAreaInsets,
  useTheme,
} from '@onekeyhq/components';
import {
  type IOverlayWidthClass,
  getOverlayWidthClass,
  useOverlayWidthClass,
} from '@onekeyhq/components/src/hooks/useOverlayWidthClass';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import type { ITokenListItemProps } from '@onekeyhq/kit/src/components/TokenListItem';
import { TokenListItem } from '@onekeyhq/kit/src/components/TokenListItem';
import { TokenSelectorLpTokenSwitch } from '@onekeyhq/kit/src/components/TokenSelectorFilter';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useAccountSelectorActions } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions';
import {
  useSwapActions,
  useSwapAllNetworkTokenListMapAtom,
  useSwapAllNetworkTokenListStatusAtom,
  useSwapNetworksAtom,
  useSwapNetworksIncludeAllNetworkAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectTokenNetworkAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { openTokenDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { StockSourceLogo } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { MarketWatchListProviderMirrorV2 } from '@onekeyhq/kit/src/views/Market/MarketWatchListProviderMirrorV2';
import { getSwapDisplayAmount } from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import {
  EJotaiContextStoreNames,
  useSettingsPersistAtom,
  useTokenSelectorFilterPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes/swap';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { swrCacheUtils } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import {
  SWAP_LP_TOKEN_FILTER_SERVER_SUPPORTED,
  buildSwapAllNetworkTokenListCacheKey,
  isTokenSelectorDappTokenFilterSupportedNetwork,
} from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketStockInfo } from '@onekeyhq/shared/types/marketV2';
import {
  swapNetworksCommonCount,
  swapNetworksCommonCountMD,
  swapPopularTokens,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  ESwapDirectionType,
  ESwapSelectTokenSource,
  ESwapTabSwitchType,
  type ISwapNetwork,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import useConfigurableChainSelector from '../../../ChainSelector/hooks/useChainSelector';
import { SwapFavoriteSuggestions } from '../../components/SwapFavoriteSuggestions';
import NetworkToggleGroup from '../../components/SwapNetworkToggleGroup';
import SwapPopularTokenGroup from '../../components/SwapPopularTokenGroup';
import { SwapTokenContractLookupSuggestions } from '../../components/SwapTokenContractLookupSuggestions';
import {
  SwapTokenSelectorDesktop,
  buildSwapTokenSelectorAssetNetworks,
  getSwapTokenSelectorTokenKey,
  removeImeCompositionSpaces,
} from '../../components/SwapTokenSelectorDesktop';
import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { useSwapSelectorAssetNetworks } from '../../hooks/useSwapSelectorAssetNetworks';
import { useSwapTokenRiskCheck } from '../../hooks/useSwapTokenRiskCheck';
import {
  useSwapTokenList,
  useSwapTokenSearchKeyword,
} from '../../hooks/useSwapTokens';
import {
  useSwapFavoriteWatchlist,
  useSwapTokenSelectorFavorites,
} from '../../hooks/useSwapTokenSelectorFavorites';
import { SwapTestIDs } from '../../testIDs';
import { isSwapNetworkCacheReadyForBasicList } from '../../utils/swapNetworkCacheUtils';
import {
  SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
  SWAP_STOCK_ANALYTICS_TOKEN_ROLE_STOCK,
  getSwapAnalyticsTokenListType,
  getSwapAnalyticsTokenRole,
} from '../../utils/swapStockAnalytics';
import {
  getSwapTokenSelectorCacheEpoch,
  subscribeSwapTokenSelectorCache,
  supportsSwapFullChainLists,
} from '../../utils/swapTokenSelectorCacheUtils';
import { SwapProviderMirror } from '../SwapProviderMirror';

import {
  SWAP_TOKEN_LIST_CONTENT_INSET,
  buildSwapTokenNativeListSnapshot,
  getSwapTokenListGroupKey,
} from './SwapTokenSelectModal.nativeList';
import {
  buildSwapStockMetadataKey,
  buildSwapStockSelectableNetworks,
  buildSwapTokenSelectorDisableNetworks,
  buildSwapTokenSelectorMoreNetworkIds,
  buildSwapTokenSelectorNetworkView,
  getSwapStockTokenDisplayName,
  groupSwapSearchTokensBySelectedNetwork,
  isSwapFavoriteNetworksReady,
  isSwapSelectorAssetSnapshotReady,
  isSwapStockMetadataPending,
  isSwapStockTokenSearchMatch,
  isSwapTokenSelectorFromNetworkBridgeOnly,
  normalizeSwapStockSelectableToken,
  shouldShowSwapTokenSelectorNetworkColumn,
} from './SwapTokenSelectModal.utils';

import type { ISwapFavoriteWatchlist } from '../../hooks/useSwapTokenSelectorFavorites';
import type {
  ActionAnchorInvalidatedEvent,
  NativeListRef,
  NativeListTheme,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { RouteProp } from '@react-navigation/core';
import type { FlatList } from 'react-native';

type ISwapTokenWithStock = ISwapToken & {
  stock?: IMarketStockInfo;
};

type IStockMetadataRequest = {
  tokenAddressEntries: [
    string,
    {
      contractAddress: string;
      chainId: string;
      isNative: boolean;
    },
  ][];
  tokenKey: string;
};

type IStockMetadataResult = {
  cacheable?: boolean;
  metadataMap: Record<string, IMarketStockInfo>;
  tokenKey: string;
};

const getRawSwapToken = (item: ISwapToken | IFuseResult<ISwapToken>) =>
  (item as IFuseResult<ISwapToken>).item
    ? (item as IFuseResult<ISwapToken>).item
    : (item as ISwapToken);

const EMPTY_SWAP_TOKEN_LIST: (ISwapToken | IFuseResult<ISwapToken>)[] = [];
// A menu entry is handed the way to close its menu; a row's star has none.
const EMPTY_STOCK_METADATA_REQUEST: IStockMetadataRequest = {
  tokenAddressEntries: [],
  tokenKey: '',
};
const TOKEN_SELECTOR_LOADING_ROW_COUNT = 5;
const SUPPORTS_DESKTOP_TOKEN_SELECTOR = Boolean(
  platformEnv.isDesktop || platformEnv.isWeb || platformEnv.isExtension,
);

function createOpenContractAction({
  networkId,
  contractAddress,
}: Pick<ISwapToken, 'networkId' | 'contractAddress'>): NonNullable<
  IActionListItemProps['onPress']
> {
  const openContract = () =>
    openTokenDetailsUrl({
      networkId,
      tokenAddress: contractAddress,
      openInExternal: true,
    });

  if (platformEnv.isNative) {
    return (close) =>
      runAfterActionListClose(close, openContract, { waitForAnimation: false });
  }
  return openContract;
}

function buildStockMetadataRequest({
  excludedTokenKeys,
  tokens,
}: {
  excludedTokenKeys?: ReadonlySet<string>;
  tokens: (ISwapToken | IFuseResult<ISwapToken>)[];
}): IStockMetadataRequest {
  const tokenAddressMap = new Map<
    string,
    IStockMetadataRequest['tokenAddressEntries'][number][1]
  >();
  for (const item of tokens) {
    const rawItem = getRawSwapToken(item);
    const key = buildSwapStockMetadataKey({
      contractAddress: rawItem.contractAddress,
      networkId: rawItem.networkId,
    });
    if (key && !excludedTokenKeys?.has(key) && !tokenAddressMap.has(key)) {
      tokenAddressMap.set(key, {
        chainId: rawItem.networkId,
        contractAddress: rawItem.contractAddress,
        isNative: rawItem.isNative ?? false,
      });
    }
  }
  const tokenAddressEntries = Array.from(tokenAddressMap.entries());
  return {
    tokenAddressEntries,
    tokenKey: tokenAddressEntries.map(([key]) => key).join(','),
  };
}

function useStockMetadata({
  enabled,
  requestLocale,
  requestSnapshot,
}: {
  enabled: boolean;
  requestLocale: string;
  requestSnapshot: IStockMetadataRequest;
}) {
  const requestRef = useRef<IStockMetadataRequest>(requestSnapshot);
  if (requestRef.current.tokenKey !== requestSnapshot.tokenKey) {
    requestRef.current = requestSnapshot;
  }
  const request = requestRef.current;
  const tokenKey = request.tokenKey;
  const swrKey =
    enabled && tokenKey
      ? ['swapStockSelectorMetadata', 'v1', requestLocale, tokenKey].join(':')
      : undefined;
  const { result } = usePromiseResult<IStockMetadataResult>(
    async () => {
      if (!enabled || !tokenKey) {
        return {
          metadataMap: {},
          tokenKey,
        };
      }
      const response = await backgroundApiProxy.serviceMarketV2
        .fetchMarketTokenListBatch({
          requestLocale,
          tokenAddressList: request.tokenAddressEntries.map(
            ([, token]) => token,
          ),
        })
        .catch(() => undefined);
      if (!response) {
        const cachedResult = swrKey
          ? swrCacheUtils.get<IStockMetadataResult>(swrKey)
          : undefined;
        return cachedResult?.tokenKey === tokenKey
          ? cachedResult
          : { cacheable: false, metadataMap: {}, tokenKey };
      }
      const metadataMap: Record<string, IMarketStockInfo> = {};
      response.list.forEach((token, index) => {
        const requestKey = request.tokenAddressEntries[index]?.[0];
        if (requestKey && token?.stock) {
          metadataMap[requestKey] = token.stock;
        }
      });
      return {
        metadataMap,
        tokenKey,
      };
    },
    [enabled, request, requestLocale, swrKey, tokenKey],
    {
      initResult: {
        metadataMap: {},
        tokenKey: '',
      },
      watchLoading: enabled,
      swrKey,
      swrShouldPersist: (value) =>
        value.cacheable !== false && value.tokenKey === tokenKey,
    },
  );

  return {
    metadataMap: result.metadataMap,
    pending: isSwapStockMetadataPending({
      isSwapStockSelectTarget: enabled,
      resolvedStockMetadataTokenKey: result.tokenKey,
      stockMetadataTokenKey: tokenKey,
    }),
  };
}

// A page knows the width of its iPad sheet only inside Page.
function SheetWidthClassReporter({
  onChange,
}: {
  onChange: (widthClass: IOverlayWidthClass) => void;
}) {
  const width = useIPadModalPageWidth();
  useLayoutEffect(() => {
    if (width) {
      onChange(getOverlayWidthClass(width));
    }
  }, [onChange, width]);
  return null;
}

function SwapTokenSelectListSkeletonItem() {
  return (
    <ListItem>
      <Skeleton w="$10" h="$10" radius="round" />
      <YStack>
        <YStack py="$1">
          <Skeleton h="$4" w="$32" />
        </YStack>
        <YStack py="$1">
          <Skeleton h="$3" w="$24" />
        </YStack>
      </YStack>
    </ListItem>
  );
}

function SwapTokenSelectListSkeleton() {
  return (
    <>
      {Array.from({ length: TOKEN_SELECTOR_LOADING_ROW_COUNT }).map(
        (_, index) => (
          <SwapTokenSelectListSkeletonItem
            key={`swap-token-select-skeleton-${index}`}
          />
        ),
      )}
    </>
  );
}

const SwapTokenSelectPage = ({
  autoSearch = false,
  favoriteWatchlist,
}: {
  autoSearch?: boolean;
  // Present only where the selector offers Favorites.
  favoriteWatchlist?: ISwapFavoriteWatchlist;
}) => {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.SwapTokenSelect>
    >();
  const type = useMemo(
    () => route.params?.type ?? ESwapDirectionType.FROM,
    [route.params?.type],
  );
  const isSwapStockSelectTarget = route.params?.selectTarget === 'swapStock';
  const stockSelectDefaultNetworkId = isSwapStockSelectTarget
    ? route.params?.defaultNetworkId
    : undefined;
  const intl = useIntl();
  const colors = useTheme();
  const [searchInputValue, setSearchInputValue] = useState<string>('');
  const {
    searchKeyword,
    setSearchKeyword,
    requestedSearchKeyword: debouncedSearchKeyword,
    searchRound,
    isSearchKeywordSettling: isDebouncedSearchKeywordSettling,
  } = useSwapTokenSearchKeyword();
  const [networkSearchInputValue, setNetworkSearchInputValue] =
    useState<string>('');
  const [rawSwapNetworks] = useSwapNetworksAtom();
  const [swapNetworksIncludeAllNetworkBase] =
    useSwapNetworksIncludeAllNetworkAtom();
  const swapNetworksIncludeAllNetwork = useMemo(() => {
    return buildSwapStockSelectableNetworks({
      isSwapStockSelectTarget,
      rawSwapNetworks,
      stockSelectDefaultNetworkId,
      swapNetworksIncludeAllNetworkBase,
    });
  }, [
    isSwapStockSelectTarget,
    rawSwapNetworks,
    stockSelectDefaultNetworkId,
    swapNetworksIncludeAllNetworkBase,
  ]);
  const swapAllSupportNetworks = swapNetworksIncludeAllNetwork;
  const [fromToken, setSwapSelectFromToken] = useSwapSelectFromTokenAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [swapAllNetworkTokenListMap] = useSwapAllNetworkTokenListMapAtom();
  const [swapAllNetworkTokenListStatus] =
    useSwapAllNetworkTokenListStatusAtom();
  const tokenSelectorCacheEpoch = useSyncExternalStore(
    subscribeSwapTokenSelectorCache,
    getSwapTokenSelectorCacheEpoch,
    getSwapTokenSelectorCacheEpoch,
  );
  const swapFromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM, {
    networkScope: 'selector',
  });
  const swapToAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO, {
    networkScope: 'selector',
  });
  const [toToken, setSwapSelectToToken] = useSwapSelectToTokenAtom();
  const [settingsPersistAtom] = useSettingsPersistAtom();
  const [tokenSelectorFilter, setTokenSelectorFilter] =
    useTokenSelectorFilterPersistAtom();
  const {
    selectFromToken,
    selectToToken,
    syncNetworksSort,
    requestSelectedTokenBalanceRefresh,
    swapLoadAllNetworkTokenList,
  } = useSwapActions().current;
  const [currentSelectNetwork, setCurrentSelectNetwork] =
    useSwapSelectTokenNetworkAtom();
  const showLpTokenFilterSwitch = useMemo(() => {
    if (isSwapStockSelectTarget) {
      return false;
    }
    if (!SWAP_LP_TOKEN_FILTER_SERVER_SUPPORTED || !currentSelectNetwork) {
      return false;
    }

    return isTokenSelectorDappTokenFilterSupportedNetwork({
      network: {
        id: currentSelectNetwork.networkId,
        isAllNetworks: currentSelectNetwork.isAllNetworks,
        backendIndex: currentSelectNetwork.backendIndex,
      },
      isDeFiEnabled: currentSelectNetwork.isAllNetworks
        ? true
        : currentSelectNetwork.isDeFiEnabled,
    });
  }, [currentSelectNetwork, isSwapStockSelectTarget]);
  const showLpTokensOnly = showLpTokenFilterSwitch
    ? tokenSelectorFilter.swapShowLpTokensOnly
    : false;
  const requestLpToken = useMemo(() => {
    if (isSwapStockSelectTarget) {
      return false;
    }
    if (showLpTokenFilterSwitch) {
      return showLpTokensOnly;
    }
    return undefined;
  }, [isSwapStockSelectTarget, showLpTokenFilterSwitch, showLpTokensOnly]);
  const { gtMd, md } = useMedia();
  const windowWidthClass = useOverlayWidthClass();
  const [sheetWidthClass, setSheetWidthClass] = useState<IOverlayWidthClass>();
  const onSheetWidthClassChange = useCallback(
    (widthClass: IOverlayWidthClass) => {
      setSheetWidthClass(widthClass);
      // Only the network column has a network search.
      if (widthClass === 'compact') {
        setNetworkSearchInputValue('');
      }
    },
    [],
  );
  const useDesktopTokenSelector = shouldShowSwapTokenSelectorNetworkColumn({
    supportsDesktopSelector: SUPPORTS_DESKTOP_TOKEN_SELECTOR,
    gtMd,
    isTablet: isNativeTablet(),
    isSwapStockSelectTarget,
    sheetWidthClass,
    windowWidthClass,
  });
  const favoritesEnabled = Boolean(
    useDesktopTokenSelector && favoriteWatchlist,
  );
  // Favorites is a choice of the desktop network column, kept for this
  // selector session. The network atom keeps its network meanwhile, so the
  // account and the network list behind the view stay as they are.
  const [favoritesSelected, setFavoritesSelected] = useState(false);
  // The search a user brings into Favorites, as opposed to one typed there.
  const [favoritesEntryKeyword, setFavoritesEntryKeyword] = useState('');
  const showFavoritesView = favoritesEnabled && favoritesSelected;
  // Favorites are filtered locally: the network list keeps its unfiltered
  // request while that view is shown.
  const requestedSearchKeyword = showFavoritesView
    ? ''
    : debouncedSearchKeyword;
  const isSearchKeywordSettling =
    !showFavoritesView && isDebouncedSearchKeywordSettling;
  // Rows show the contract address while the visible list is being searched.
  const rowSearchKeyword = showFavoritesView
    ? searchKeyword
    : requestedSearchKeyword;
  const selectorAddressInfo =
    type === ESwapDirectionType.FROM ? swapFromAddressInfo : swapToAddressInfo;
  const selectorIndexedAccountId =
    selectorAddressInfo.accountInfo?.indexedAccount?.id;
  const selectorOtherWalletTypeAccountId = !selectorIndexedAccountId
    ? (selectorAddressInfo.accountInfo?.account?.id ??
      selectorAddressInfo.accountInfo?.dbAccount?.id)
    : undefined;
  // The network column and the compact "more networks" page summarize
  // wallet holdings independently of the token filter.
  const selectorAllNetworkTokenListCacheKey = useMemo(
    () =>
      buildSwapAllNetworkTokenListCacheKey({
        accountId:
          selectorIndexedAccountId ??
          selectorOtherWalletTypeAccountId ??
          'noAccountId',
        lpToken: false,
        currency: settingsPersistAtom.currencyInfo.id,
        protocol: swapTypeSwitch,
      }),
    [
      selectorIndexedAccountId,
      selectorOtherWalletTypeAccountId,
      settingsPersistAtom.currencyInfo.id,
      swapTypeSwitch,
    ],
  );
  const selectorAllNetworkTokens =
    swapAllNetworkTokenListMap[selectorAllNetworkTokenListCacheKey];
  const selectorAllNetworkStatus =
    swapAllNetworkTokenListStatus[selectorAllNetworkTokenListCacheKey];
  const selectorAssetSnapshotReady = isSwapSelectorAssetSnapshotReady({
    hasTokens: selectorAllNetworkTokens !== undefined,
    status: selectorAllNetworkStatus,
    identityVersion: tokenSelectorCacheEpoch.identity,
  });
  const desktopSessionScopeKey = `${selectorAllNetworkTokenListCacheKey}__${tokenSelectorCacheEpoch.identity}`;
  const disableNetworks = useMemo(() => {
    return buildSwapTokenSelectorDisableNetworks({
      type,
      swapTypeSwitch,
      fromToken,
      swapNetworksIncludeAllNetwork,
    });
  }, [fromToken, swapNetworksIncludeAllNetwork, swapTypeSwitch, type]);
  // Favorites list only what this side can choose: a favorite on a network
  // the side does not allow could not be selected.
  const favoriteNetworks = useMemo(
    () =>
      swapAllSupportNetworks.filter(
        (network) => !disableNetworks.includes(network.networkId),
      ),
    [disableNetworks, swapAllSupportNetworks],
  );
  const selectorNetworksReady = useMemo(
    () => isSwapNetworkCacheReadyForBasicList(rawSwapNetworks),
    [rawSwapNetworks],
  );
  const favoriteNetworksReady = useMemo(
    () =>
      isSwapFavoriteNetworksReady({
        networks: rawSwapNetworks,
        swapTypeSwitch,
      }),
    [rawSwapNetworks, swapTypeSwitch],
  );
  const favoriteView = useSwapTokenSelectorFavorites({
    watchlist: favoritesEnabled ? favoriteWatchlist : undefined,
    active: showFavoritesView,
    networks: favoriteNetworks,
    networksReady: favoriteNetworksReady,
    // Only the loaded snapshot of the selector's own account: another
    // account's balances never reach the rows.
    walletTokens: selectorAssetSnapshotReady
      ? selectorAllNetworkTokens
      : undefined,
    currency: settingsPersistAtom.currencyInfo.id,
    searchKeyword,
  });
  const selectorAccountReady = Boolean(
    selectorAddressInfo.isAddressInfoReady &&
    selectorAddressInfo.accountInfo?.ready &&
    (selectorIndexedAccountId || selectorOtherWalletTypeAccountId),
  );
  // Desktop, web and the wide extension already keep this snapshot loaded:
  // the main page preloads it and every selector opening revalidates it.
  const hasFullChainListLoader = supportsSwapFullChainLists(gtMd);
  const allNetworkLoadScopeRef = useRef<string | undefined>(undefined);
  // Elsewhere the holdings are only loaded while All Networks is selected.
  // Load them once per opening so the "more networks" page can group networks
  // like the desktop column, and again after a refresh event (e.g. a finished
  // swap) or an account change. The action itself returns early while its
  // snapshot is current.
  useEffect(() => {
    if (
      hasFullChainListLoader ||
      isSwapStockSelectTarget ||
      swapTypeSwitch === ESwapTabSwitchType.STOCK ||
      !selectorAccountReady ||
      !selectorNetworksReady
    ) {
      return;
    }
    const loadScope = `${selectorAllNetworkTokenListCacheKey}__${tokenSelectorCacheEpoch.refresh}__${tokenSelectorCacheEpoch.identity}`;
    if (allNetworkLoadScopeRef.current === loadScope) {
      return;
    }
    allNetworkLoadScopeRef.current = loadScope;
    void swapLoadAllNetworkTokenList(
      selectorIndexedAccountId,
      selectorOtherWalletTypeAccountId,
      false,
      settingsPersistAtom.currencyInfo.id,
      { background: true },
    ).catch(() => undefined);
  }, [
    hasFullChainListLoader,
    isSwapStockSelectTarget,
    selectorAccountReady,
    selectorAllNetworkTokenListCacheKey,
    selectorIndexedAccountId,
    selectorNetworksReady,
    selectorOtherWalletTypeAccountId,
    settingsPersistAtom.currencyInfo.id,
    swapLoadAllNetworkTokenList,
    swapTypeSwitch,
    tokenSelectorCacheEpoch,
  ]);
  const fromTokenRef = useRef<ISwapToken | undefined>(fromToken);
  const toTokenRef = useRef<ISwapToken | undefined>(toToken);
  const hasUserSelectedNetworkRef = useRef(false);
  if (fromTokenRef.current !== fromToken) {
    fromTokenRef.current = fromToken;
  }
  if (toTokenRef.current !== toToken) {
    toTokenRef.current = toToken;
  }
  const { updateSelectedAccountNetwork } = useAccountSelectorActions().current;
  const getSelectableDefaultNetwork = useCallback(
    (networkId?: string) => {
      const preferredNetwork = networkId
        ? swapNetworksIncludeAllNetwork.find(
            (item: ISwapNetwork) => item.networkId === networkId,
          )
        : undefined;

      if (preferredNetwork) {
        return preferredNetwork;
      }

      return (
        swapNetworksIncludeAllNetwork.find(
          (network) => network.isAllNetworks,
        ) ?? swapNetworksIncludeAllNetwork[0]
      );
    },
    [swapNetworksIncludeAllNetwork],
  );
  const isFromTokenNetworkBridgeOnly = useMemo(
    () =>
      isSwapTokenSelectorFromNetworkBridgeOnly({
        fromTokenNetworkId: fromToken?.networkId,
        swapNetworksIncludeAllNetwork,
      }),
    [fromToken?.networkId, swapNetworksIncludeAllNetwork],
  );
  const syncDefaultNetworkSelect = useCallback(() => {
    if (stockSelectDefaultNetworkId) {
      return getSelectableDefaultNetwork(stockSelectDefaultNetworkId);
    }
    if (type === ESwapDirectionType.FROM) {
      if (fromToken?.networkId) {
        return getSelectableDefaultNetwork(fromToken.networkId);
      }
      if (toToken?.networkId && swapTypeSwitch === ESwapTabSwitchType.SWAP) {
        return getSelectableDefaultNetwork(toToken.networkId);
      }
    } else {
      if (toToken?.networkId) {
        return getSelectableDefaultNetwork(toToken.networkId);
      }
      if (
        fromToken?.networkId &&
        (swapTypeSwitch === ESwapTabSwitchType.SWAP ||
          swapTypeSwitch === ESwapTabSwitchType.LIMIT ||
          swapTypeSwitch === ESwapTabSwitchType.TWAP)
      ) {
        if (
          swapTypeSwitch === ESwapTabSwitchType.SWAP &&
          isFromTokenNetworkBridgeOnly
        ) {
          return getSelectableDefaultNetwork();
        }
        return getSelectableDefaultNetwork(fromToken.networkId);
      }
    }
    return getSelectableDefaultNetwork();
  }, [
    fromToken?.networkId,
    getSelectableDefaultNetwork,
    isFromTokenNetworkBridgeOnly,
    stockSelectDefaultNetworkId,
    swapTypeSwitch,
    toToken?.networkId,
    type,
  ]);
  const listViewRef = useRef<FlatList>(null);
  const nativeListRef = useRef<NativeListRef>(null);
  const nativeMenuRef = useRef<
    { token: string; close: () => void } | undefined
  >(undefined);
  const scrollTokenListToTop = useCallback(() => {
    listViewRef.current?.scrollToOffset({ offset: 0, animated: false });
    nativeListRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);
  const handleLpTokenFilterChange = useCallback(
    (value: boolean) => {
      setTokenSelectorFilter((prev) => ({
        ...prev,
        swapShowLpTokensOnly: value,
      }));
      scrollTokenListToTop();
    },
    [scrollTokenListToTop, setTokenSelectorFilter],
  );

  useEffect(() => {
    if (hasUserSelectedNetworkRef.current) {
      return;
    }
    const nextNetwork = syncDefaultNetworkSelect();
    if (!nextNetwork) {
      return;
    }
    setCurrentSelectNetwork((prev) => {
      if (
        !prev ||
        prev.isAllNetworks ||
        prev.networkId === nextNetwork.networkId
      ) {
        return nextNetwork;
      }
      return prev;
    });
  }, [setCurrentSelectNetwork, syncDefaultNetworkSelect]);

  useEffect(() => {
    if (!currentSelectNetwork?.networkId) {
      return;
    }

    const latestNetwork = swapNetworksIncludeAllNetwork.find(
      (network) => network.networkId === currentSelectNetwork.networkId,
    );
    if (!latestNetwork || latestNetwork === currentSelectNetwork) {
      return;
    }

    setCurrentSelectNetwork((prev) => {
      if (!prev || prev.networkId !== latestNetwork.networkId) {
        return prev;
      }
      return latestNetwork;
    });
  }, [
    currentSelectNetwork,
    setCurrentSelectNetwork,
    swapNetworksIncludeAllNetwork,
  ]);

  useEffect(
    () => () => {
      setCurrentSelectNetwork(undefined);
    },
    [setCurrentSelectNetwork],
  );

  useEffect(() => {
    const accountNet =
      type === ESwapDirectionType.FROM
        ? swapFromAddressInfo.networkId
        : swapToAddressInfo.networkId;
    if (
      currentSelectNetwork?.networkId &&
      currentSelectNetwork?.networkId !== accountNet
    ) {
      void updateSelectedAccountNetwork({
        num: type === ESwapDirectionType.FROM ? 0 : 1,
        networkId: currentSelectNetwork?.networkId,
        reason: 'swapTokenSelectNetworkSync',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSelectNetwork?.networkId]);

  const searchAnalyticsOverride = useMemo(
    () =>
      isSwapStockSelectTarget
        ? {
            tokenRole: SWAP_STOCK_ANALYTICS_TOKEN_ROLE_STOCK,
            tokenListType: SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
          }
        : undefined,
    [isSwapStockSelectTarget],
  );
  const { fetchLoading, currentTokens, searchNetworkId, contractLookup } =
    useSwapTokenList(
      type,
      currentSelectNetwork?.networkId,
      requestedSearchKeyword,
      swapTypeSwitch,
      requestLpToken,
      searchAnalyticsOverride,
      swapNetworksIncludeAllNetwork,
      searchRound,
      isSearchKeywordSettling,
      disableNetworks,
    );
  const stockSearchBaseNetworkId = currentSelectNetwork?.networkId;
  const stockSearchBaseTokensRef = useRef<{
    networkId?: string;
    tokens: (ISwapToken | IFuseResult<ISwapToken>)[];
  }>({
    tokens: [],
  });
  useEffect(() => {
    if (
      isSwapStockSelectTarget &&
      !requestedSearchKeyword &&
      currentTokens.length > 0
    ) {
      stockSearchBaseTokensRef.current = {
        networkId: stockSearchBaseNetworkId,
        tokens: currentTokens,
      };
    }
  }, [
    currentTokens,
    isSwapStockSelectTarget,
    requestedSearchKeyword,
    stockSearchBaseNetworkId,
  ]);
  const stockSearchBaseTokens =
    stockSearchBaseTokensRef.current.networkId === stockSearchBaseNetworkId
      ? stockSearchBaseTokensRef.current.tokens
      : EMPTY_SWAP_TOKEN_LIST;
  const stockBaseMetadataRequestSnapshot =
    useMemo<IStockMetadataRequest>(() => {
      if (!isSwapStockSelectTarget) {
        return EMPTY_STOCK_METADATA_REQUEST;
      }
      return buildStockMetadataRequest({
        tokens: requestedSearchKeyword ? stockSearchBaseTokens : currentTokens,
      });
    }, [
      currentTokens,
      isSwapStockSelectTarget,
      requestedSearchKeyword,
      stockSearchBaseTokens,
    ]);
  const stockBaseMetadataTokenKeys = useMemo(
    () =>
      new Set(
        stockBaseMetadataRequestSnapshot.tokenAddressEntries.map(
          ([key]) => key,
        ),
      ),
    [stockBaseMetadataRequestSnapshot],
  );
  const stockSearchMetadataRequestSnapshot =
    useMemo<IStockMetadataRequest>(() => {
      if (!isSwapStockSelectTarget || !requestedSearchKeyword) {
        return EMPTY_STOCK_METADATA_REQUEST;
      }
      return buildStockMetadataRequest({
        excludedTokenKeys: stockBaseMetadataTokenKeys,
        tokens: currentTokens,
      });
    }, [
      currentTokens,
      isSwapStockSelectTarget,
      requestedSearchKeyword,
      stockBaseMetadataTokenKeys,
    ]);
  const stockBaseMetadata = useStockMetadata({
    enabled: isSwapStockSelectTarget,
    requestLocale: settingsPersistAtom.locale,
    requestSnapshot: stockBaseMetadataRequestSnapshot,
  });
  const stockSearchMetadata = useStockMetadata({
    enabled: isSwapStockSelectTarget && Boolean(requestedSearchKeyword),
    requestLocale: settingsPersistAtom.locale,
    requestSnapshot: stockSearchMetadataRequestSnapshot,
  });
  const stockMetadataMap = useMemo(
    () => ({
      ...stockBaseMetadata.metadataMap,
      ...stockSearchMetadata.metadataMap,
    }),
    [stockBaseMetadata.metadataMap, stockSearchMetadata.metadataMap],
  );
  const stockMetadataPending =
    stockBaseMetadata.pending || stockSearchMetadata.pending;
  const stockSearchFallbackTokens = useMemo(() => {
    if (
      !isSwapStockSelectTarget ||
      !requestedSearchKeyword ||
      currentTokens.length > 0 ||
      stockMetadataPending
    ) {
      return EMPTY_SWAP_TOKEN_LIST;
    }

    return stockSearchBaseTokens.filter((item) => {
      const rawItem = getRawSwapToken(item);
      const stock =
        rawItem.contractAddress && rawItem.networkId
          ? stockMetadataMap?.[
              buildSwapStockMetadataKey({
                contractAddress: rawItem.contractAddress,
                networkId: rawItem.networkId,
              })
            ]
          : undefined;
      return isSwapStockTokenSearchMatch({
        keyword: requestedSearchKeyword,
        stock,
        token: rawItem,
      });
    });
  }, [
    currentTokens.length,
    isSwapStockSelectTarget,
    requestedSearchKeyword,
    stockMetadataMap,
    stockMetadataPending,
    stockSearchBaseTokens,
  ]);
  const tokensForDisplay =
    stockSearchFallbackTokens.length > 0
      ? stockSearchFallbackTokens
      : currentTokens;
  // useSwapTokenList widens pasted-address searches to all networks; group
  // those results so the selected network's matches stay on top.
  const groupedSearchNetworkId =
    searchNetworkId !== currentSelectNetwork?.networkId
      ? currentSelectNetwork?.networkId
      : undefined;
  // Search results on a concrete network are titled by scope.
  const searchSectionTitles = useMemo(() => {
    const networkName = currentSelectNetwork?.name;
    if (
      !requestedSearchKeyword ||
      isSwapStockSelectTarget ||
      currentSelectNetwork?.isAllNetworks ||
      !networkName
    ) {
      return undefined;
    }
    return {
      selectedNetwork: intl.formatMessage(
        { id: ETranslations.title_tokens_on_network },
        { network: networkName },
      ),
      otherNetworks: intl.formatMessage({
        id: ETranslations.title_tokens_on_other,
      }),
    };
  }, [
    currentSelectNetwork?.isAllNetworks,
    currentSelectNetwork?.name,
    intl,
    isSwapStockSelectTarget,
    requestedSearchKeyword,
  ]);
  const {
    tokens: networkDisplayTokens,
    otherNetworkStartIndex: networkOtherNetworkStartIndex,
  } = useMemo(
    () =>
      groupSwapSearchTokensBySelectedNetwork({
        tokens: stockMetadataPending ? EMPTY_SWAP_TOKEN_LIST : tokensForDisplay,
        selectedNetworkId: groupedSearchNetworkId,
        getNetworkId: (item) => getRawSwapToken(item).networkId,
      }),
    [groupedSearchNetworkId, stockMetadataPending, tokensForDisplay],
  );
  // Favorites have their own rows, built by `favoriteView`.
  const displayTokens = showFavoritesView
    ? EMPTY_SWAP_TOKEN_LIST
    : networkDisplayTokens;
  // Favorites are never split by network.
  const otherNetworkStartIndex = showFavoritesView
    ? -1
    : networkOtherNetworkStartIndex;
  const tokenListLoading = showFavoritesView
    ? favoriteView.loading
    : fetchLoading || stockMetadataPending || isSearchKeywordSettling;
  // The warning heads the unpriced tail of a network list. Favorites keep
  // watchlist order, where it would label priced tokens below it too.
  const alertIndex = useMemo(
    () =>
      showFavoritesView
        ? -1
        : displayTokens.findIndex((item) => {
            const rawItem = getRawSwapToken(item);
            // A popular token matched by its contract comes from the static
            // list, which carries no price.
            return (
              !rawItem.isPopular &&
              (!rawItem.price || new BigNumber(rawItem.price).isZero())
            );
          }),
    [displayTokens, showFavoritesView],
  );

  const checkRiskToken = useSwapTokenRiskCheck();

  const selectTokenHandler = useCallback(
    (token: ISwapToken) => {
      if (isSwapStockSelectTarget) {
        appEventBus.emit(EAppEventBusNames.SwapStockTokenSelected, {
          token,
          storeName: route.params.storeName,
        });
        navigation.popStack();
        return;
      }
      navigation.popStack();
      if (type === ESwapDirectionType.FROM) {
        if (
          equalTokenNoCaseSensitive({
            token1: toTokenRef.current,
            token2: token,
          })
        ) {
          setSwapSelectToToken(fromTokenRef.current);
        }
        void selectFromToken(token);
      } else {
        if (
          equalTokenNoCaseSensitive({
            token1: fromTokenRef.current,
            token2: token,
          })
        ) {
          setSwapSelectFromToken(toTokenRef.current);
        }
        void selectToToken(token);
      }
    },
    [
      navigation,
      selectFromToken,
      selectToToken,
      setSwapSelectFromToken,
      setSwapSelectToToken,
      isSwapStockSelectTarget,
      type,
      route.params.storeName,
    ],
  );

  // The Favorites selection being looked up, if any. Leaving Favorites,
  // closing the picker or choosing another token drops it, so its lookup
  // cannot apply a token the user has moved on from.
  const pendingFavoriteSelectionRef = useRef<object | undefined>(undefined);
  useEffect(
    () => () => {
      pendingFavoriteSelectionRef.current = undefined;
    },
    [showFavoritesView],
  );

  const onSelectToken = useCallback(
    async (item: ISwapToken, isCurrent?: () => boolean) => {
      if (!isCurrent) {
        pendingFavoriteSelectionRef.current = undefined;
      }
      const risky = await checkRiskToken(item);
      if (isCurrent && !isCurrent()) {
        return;
      }
      if (risky) {
        navigation.push(EModalSwapRoutes.TokenRiskReminder, {
          storeName: route.params.storeName,
          token: item,
          onConfirm: () => {
            selectTokenHandler(item);
          },
        });
      } else {
        selectTokenHandler(item);
      }
      if (!isSwapStockSelectTarget) {
        defaultLogger.swap.selectToken.selectToken({
          selectFrom: item.isPopular
            ? ESwapSelectTokenSource.POPULAR_SELECT
            : ESwapSelectTokenSource.NORMAL_SELECT,
          tokenRole: getSwapAnalyticsTokenRole(type),
          tokenListType: getSwapAnalyticsTokenListType({
            swapType: swapTypeSwitch,
          }),
        });
      }
    },
    [
      checkRiskToken,
      isSwapStockSelectTarget,
      navigation,
      route.params.storeName,
      selectTokenHandler,
      swapTypeSwitch,
      type,
    ],
  );

  const onSelectCurrentNetwork = useCallback(
    (network: ISwapNetwork) => {
      hasUserSelectedNetworkRef.current = true;
      setFavoritesSelected(false);
      setCurrentSelectNetwork(network);
      scrollTokenListToTop();
    },
    [scrollTokenListToTop, setCurrentSelectNetwork],
  );
  const onSelectFavorites = useCallback(() => {
    setFavoritesEntryKeyword(searchKeyword);
    setFavoritesSelected(true);
    scrollTokenListToTop();
  }, [scrollTokenListToTop, searchKeyword]);

  const { copyText, getClipboard } = useClipboard();

  const handlePaste = useCallback(async () => {
    const text = await getClipboard();
    if (text) {
      const trimmedText = text.trim();
      setSearchInputValue(trimmedText);
      setSearchKeyword(trimmedText);
    }
  }, [getClipboard, setSearchKeyword]);

  const disableNetworksOnClick = useCallback(() => {
    // STOCK keeps the legacy copy until stock-specific copy is defined
    let disabledNetworkTipId = ETranslations.swap_toast_bridge_tip;
    if (swapTypeSwitch === ESwapTabSwitchType.SWAP) {
      disabledNetworkTipId = ETranslations.trade_swap_network_only_cross;
    } else if (
      swapTypeSwitch === ESwapTabSwitchType.LIMIT ||
      swapTypeSwitch === ESwapTabSwitchType.TWAP
    ) {
      disabledNetworkTipId = ETranslations.trade_limit_network_only_swap;
    }
    Toast.message({
      title: intl.formatMessage({
        id: disabledNetworkTipId,
      }),
    });
  }, [intl, swapTypeSwitch]);

  const getFavoriteMenuItem = favoriteView.getMenuItem;
  const renderItem = useCallback(
    ({
      item,
      index,
    }: {
      item: ISwapToken | IFuseResult<ISwapToken>;
      index: number;
    }) => {
      const rawItem = getRawSwapToken(item);
      const stock =
        isSwapStockSelectTarget && rawItem.contractAddress
          ? ((rawItem as ISwapTokenWithStock).stock ??
            stockMetadataMap?.[
              buildSwapStockMetadataKey({
                contractAddress: rawItem.contractAddress,
                networkId: rawItem.networkId,
              })
            ])
          : undefined;
      const displayItem: ISwapTokenWithStock =
        normalizeSwapStockSelectableToken({
          stock,
          token: rawItem,
        });
      const balanceBN = new BigNumber(rawItem.balanceParsed ?? 0);
      const fiatValueBN = new BigNumber(rawItem.fiatValue ?? 0);
      const contractAddressDisplay = md
        ? accountUtils.shortenAddress({
            address: rawItem.contractAddress,
          })
        : rawItem.contractAddress;
      let displayTokenName = rawItem.name;
      if (isSwapStockSelectTarget) {
        displayTokenName = getSwapStockTokenDisplayName({
          stock,
          tokenName: rawItem.name,
        });
      }

      let badgeText: string | undefined;
      if (rawItem.freeFeeObject && rawItem.freeFeeObject.tokenList) {
        const targetToken =
          type === ESwapDirectionType.FROM
            ? toTokenRef.current
            : fromTokenRef.current;
        if (targetToken) {
          const hasMatch = rawItem.freeFeeObject.tokenList.some((feeToken) =>
            equalTokenNoCaseSensitive({
              token1: targetToken,
              token2: {
                networkId: feeToken.networkId,
                contractAddress: feeToken.contractAddress,
              },
            }),
          );
          if (hasMatch) {
            badgeText = rawItem.freeFeeObject.tag;
          }
        }
      }

      const tokenItem: ITokenListItemProps = {
        isSearch: !isSwapStockSelectTarget && !!rowSearchKeyword,
        tokenImageSrc: rawItem.logoURI,
        tokenName: displayTokenName,
        tokenSymbol: rawItem.symbol,
        networkImageSrc: rawItem.networkLogoURI,
        tokenSymbolAccessory:
          isSwapStockSelectTarget && stock?.sourceLogoUri ? (
            <StockSourceLogo stock={stock} />
          ) : undefined,
        tokenContrastAddress:
          rowSearchKeyword && !isSwapStockSelectTarget
            ? contractAddressDisplay
            : undefined,
        balance:
          !balanceBN.isZero() && rawItem.balanceParsed
            ? getSwapDisplayAmount(
                rawItem.balanceParsed,
                rawItem.balanceMultiplier,
              )
            : undefined,
        valueProps:
          rawItem.fiatValue && !fiatValueBN.isZero()
            ? {
                value: rawItem.fiatValue,
                currency: settingsPersistAtom.currencyInfo.symbol,
              }
            : undefined,
        onPress: !disableNetworks.includes(rawItem.networkId)
          ? () => onSelectToken(displayItem)
          : () => disableNetworksOnClick(),
        disabled: disableNetworks.includes(rawItem.networkId),
        titleMatchStr: (item as IFuseResult<ISwapToken>).matches?.find(
          (v) => v.key === 'symbol',
        ),
        badgeText,
      };
      let sectionTitle: string | undefined;
      if (searchSectionTitles && index === otherNetworkStartIndex) {
        sectionTitle = searchSectionTitles.otherNetworks;
      } else if (searchSectionTitles && index === 0) {
        sectionTitle = searchSectionTitles.selectedNetwork;
      }
      return (
        <>
          {sectionTitle ? (
            <SizableText
              size={useDesktopTokenSelector ? '$bodyMdMedium' : '$bodyMd'}
              color="$textSubdued"
              px="$5"
              pt="$3"
              pb="$1"
            >
              {sectionTitle}
            </SizableText>
          ) : null}
          {alertIndex === index ? (
            <Stack
              pt={useDesktopTokenSelector ? '$0' : '$3'}
              pb={useDesktopTokenSelector ? '$0' : '$2'}
              mx={useDesktopTokenSelector ? '$4' : '$0'}
            >
              <Notice
                fullBleed
                type="warning"
                title={intl.formatMessage({
                  id: ETranslations.token_selector_unverified_token_warning,
                })}
              />
            </Stack>
          ) : null}
          <TokenListItem
            {...tokenItem}
            {...(useDesktopTokenSelector ? { mx: '$4', px: '$1' } : {})}
            moreComponent={
              <Stack alignSelf="center">
                <ActionList
                  title={tokenItem.tokenSymbol ?? ''}
                  disabled={rawItem.isNative}
                  renderTrigger={
                    <ListItem.IconButton
                      icon="DotVerSolid"
                      variant="tertiary"
                      {...(useDesktopTokenSelector ? { m: '$0' } : {})}
                    />
                  }
                  items={[
                    {
                      icon: 'Copy3Outline',
                      label: intl.formatMessage({
                        id: ETranslations.global_copy_token_contract,
                      }),
                      onPress: () => {
                        copyText(rawItem.contractAddress);
                      },
                      disabled: rawItem.isNative,
                    },
                    {
                      icon: 'OpenOutline',
                      label: intl.formatMessage({
                        id: ETranslations.swap_token_selector_contract_info,
                      }),
                      onPress: createOpenContractAction(rawItem),
                      disabled: rawItem.isNative,
                    },
                  ]}
                />
              </Stack>
            }
          />
        </>
      );
    },
    [
      alertIndex,
      otherNetworkStartIndex,
      searchSectionTitles,
      copyText,
      disableNetworks,
      intl,
      disableNetworksOnClick,
      md,
      onSelectToken,
      rowSearchKeyword,
      settingsPersistAtom.currencyInfo.symbol,
      isSwapStockSelectTarget,
      stockMetadataMap,
      type,
      useDesktopTokenSelector,
    ],
  );

  const useNativeTokenRows = !isSwapStockSelectTarget;
  const nativeListTheme = useMemo<NativeListTheme>(
    () => ({
      background: colors.bgApp.val,
      rowBackground: colors.bgApp.val,
      rowSelectedBackground: colors.bgActive.val,
      rowPressedBackground: colors.bgActive.val,
      rowHoverBackground: platformEnv.isNative ? undefined : colors.bgHover.val,
      subduedBackground: colors.bgSubdued.val,
      strongBackground: colors.bgStrong.val,
      primaryText: colors.text.val,
      secondaryText: colors.textSubdued.val,
      disabledText: colors.textDisabled.val,
      icon: colors.icon.val,
      iconSubdued: colors.iconSubdued.val,
      separator: colors.borderSubdued.val,
      accent: colors.iconActive.val,
      positive: colors.textSuccess.val,
      negative: colors.textCritical.val,
    }),
    [colors],
  );
  const tokenFallbackTheme = useMemo(
    () => ({
      inverseBackground: colors.bgInverse.val,
      inverseText: colors.textInverse.val,
    }),
    [colors],
  );
  const nativeListItems = showFavoritesView
    ? favoriteView.items
    : displayTokens;
  const toggleFavoriteGroup = favoriteView.toggleGroup;
  const favoriteGroupTransitionId = favoriteView.groupTransitionId;
  const {
    snapshot: nativeListSnapshot,
    tokensByKey: nativeTokensByKey,
    groupKeysByRowKey: nativeGroupKeysByRowKey,
  } = useMemo(
    () =>
      buildSwapTokenNativeListSnapshot({
        tokens: useNativeTokenRows ? nativeListItems : EMPTY_SWAP_TOKEN_LIST,
        theme: nativeListTheme,
        tokenFallbackTheme,
        disabledNetworkIds: disableNetworks,
        searchKeyword: rowSearchKeyword,
        isMediumScreen: md,
        isDesktopSelector: Boolean(useDesktopTokenSelector),
        isNativeIOS: platformEnv.isNativeIOS,
        currencySymbol: settingsPersistAtom.currencyInfo.symbol,
        oppositeToken:
          type === ESwapDirectionType.FROM
            ? toTokenRef.current
            : fromTokenRef.current,
        otherNetworkStartIndex,
        warningIndex: alertIndex,
        warningText: intl.formatMessage({
          id: ETranslations.token_selector_unverified_token_warning,
        }),
        warningIconColor: colors.iconCaution.val,
        searchSectionTitles,
        // In Favorites the star of a row is that action.
        nativeTokenMenuEnabled: favoritesEnabled && !showFavoritesView,
        favoriteStarColor: showFavoritesView
          ? colors.iconActive.val
          : undefined,
        formatGroupTokenCount: (count) =>
          intl.formatMessage(
            { id: ETranslations.market_number_tokens },
            { number: count },
          ),
        structuralTransitionId: showFavoritesView
          ? favoriteGroupTransitionId
          : undefined,
      }),
    [
      useNativeTokenRows,
      nativeListItems,
      nativeListTheme,
      tokenFallbackTheme,
      disableNetworks,
      rowSearchKeyword,
      md,
      useDesktopTokenSelector,
      settingsPersistAtom.currencyInfo.symbol,
      type,
      otherNetworkStartIndex,
      alertIndex,
      intl,
      colors.iconCaution.val,
      searchSectionTitles,
      favoritesEnabled,
      showFavoritesView,
      colors.iconActive.val,
      favoriteGroupTransitionId,
    ],
  );
  useEffect(() => {
    if (!useNativeTokenRows) {
      nativeMenuRef.current?.close();
      nativeMenuRef.current = undefined;
    }
  }, [useNativeTokenRows]);
  useEffect(
    () => () => {
      nativeMenuRef.current?.close();
      nativeMenuRef.current = undefined;
    },
    [],
  );
  const removeFavoriteGroup = favoriteView.removeGroup;
  const toggleTokenFavorite = favoriteView.toggleTokenFavorite;
  const resolveFavoriteSelection = favoriteView.resolveSelection;
  const handleNativeRowAction = useCallback(
    (event: RowActionEvent) => {
      const rowKey = event.rowKey ?? '';
      const groupKey = getSwapTokenListGroupKey(rowKey);
      if (groupKey) {
        if (event.actionKey === 'press') {
          toggleFavoriteGroup(groupKey);
        } else if (event.actionKey === 'unfavorite') {
          removeFavoriteGroup(groupKey);
        }
        return;
      }
      const token = nativeTokensByKey.get(rowKey);
      if (!token) return;
      if (event.actionKey === 'press') {
        if (disableNetworks.includes(token.networkId)) {
          disableNetworksOnClick();
        } else if (showFavoritesView) {
          // One Favorites selection is checked at a time.
          if (pendingFavoriteSelectionRef.current) return;
          const selection = {};
          pendingFavoriteSelectionRef.current = selection;
          const isCurrent = () =>
            pendingFavoriteSelectionRef.current === selection;
          // The picker stays open when the token cannot be confirmed.
          void resolveFavoriteSelection(
            token,
            nativeGroupKeysByRowKey.get(rowKey),
          )
            .then(
              (resolved) =>
                isCurrent() ? onSelectToken(resolved, isCurrent) : undefined,
              () => {
                if (!isCurrent()) return;
                Toast.error({
                  title: intl.formatMessage({
                    id: ETranslations.global_an_error_occurred,
                  }),
                });
              },
            )
            .finally(() => {
              if (isCurrent()) {
                pendingFavoriteSelectionRef.current = undefined;
              }
            });
        } else {
          void onSelectToken(token);
        }
      } else if (event.actionKey === 'unfavorite') {
        void toggleTokenFavorite(token);
      } else if (
        event.actionKey === 'menu' &&
        (!token.isNative || favoritesEnabled) &&
        event.anchor
      ) {
        // In Favorites the star of a row removes it: its menu does not
        // repeat that.
        const favoriteMenuItem = showFavoritesView
          ? undefined
          : getFavoriteMenuItem(token);
        // A network coin has no contract actions: without a favorite action
        // its menu would be empty.
        if (token.isNative && !favoriteMenuItem) return;
        const anchor = event.anchor;
        nativeMenuRef.current?.close();
        nativeListRef.current?.setActionAnchorState({
          token: anchor.token,
          open: true,
        });
        const activeMenu: NonNullable<typeof nativeMenuRef.current> = {
          token: anchor.token,
          close: () => undefined,
        };
        nativeMenuRef.current = activeMenu;
        const menu = ActionList.show({
          title: token.symbol,
          triggerRect: anchor.windowRect,
          onClose: () => {
            if (nativeMenuRef.current === activeMenu) {
              nativeListRef.current?.setActionAnchorState({
                token: anchor.token,
                open: false,
                restoreFocus: true,
              });
              nativeMenuRef.current = undefined;
            }
          },
          items: [
            {
              icon: 'Copy3Outline',
              label: intl.formatMessage({
                id: ETranslations.global_copy_token_contract,
              }),
              onPress: () => copyText(token.contractAddress),
              disabled: token.isNative,
            },
            {
              icon: 'OpenOutline',
              label: intl.formatMessage({
                id: ETranslations.swap_token_selector_contract_info,
              }),
              onPress: createOpenContractAction(token),
              disabled: token.isNative,
            },
            ...(favoriteMenuItem ? [favoriteMenuItem] : []),
          ],
        });
        activeMenu.close = menu.close;
      }
    },
    [
      getFavoriteMenuItem,
      copyText,
      disableNetworks,
      disableNetworksOnClick,
      favoritesEnabled,
      intl,
      nativeGroupKeysByRowKey,
      nativeTokensByKey,
      onSelectToken,
      removeFavoriteGroup,
      resolveFavoriteSelection,
      showFavoritesView,
      toggleFavoriteGroup,
      toggleTokenFavorite,
    ],
  );
  const handleNativeAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (nativeMenuRef.current?.token === event.token) {
        nativeMenuRef.current.close();
        nativeMenuRef.current = undefined;
      }
    },
    [],
  );

  const networkFilterData = useMemo(() => {
    return buildSwapTokenSelectorNetworkView({
      type,
      swapTypeSwitch,
      isSwapStockSelectTarget,
      fromToken,
      toToken,
      swapNetworksIncludeAllNetwork,
    });
  }, [
    fromToken,
    isSwapStockSelectTarget,
    swapNetworksIncludeAllNetwork,
    swapTypeSwitch,
    toToken,
    type,
  ]);
  const sameChainBadgeText = intl.formatMessage({
    id: ETranslations.trade_token_same_chain,
  });
  const allNetwork = swapAllSupportNetworks.find(
    (network) => network.isAllNetworks,
  );
  const favoritesEmptyReason = favoriteView.emptyReason;
  // Where to go from a Favorites view without rows: every network, which comes
  // first, or the one network this selector allows.
  const emptyFavoritesNetwork = favoritesEmptyReason
    ? favoriteNetworks[0]
    : undefined;
  // Without rows there is nothing to filter: a search typed in that view is a
  // search of the network above. It waits for the keyword to settle, so the
  // view changes once, into that search. A search brought in from another
  // list stays, so choosing Favorites still shows its own empty state.
  const searchNetworkOfEmptyFavorites =
    debouncedSearchKeyword &&
    debouncedSearchKeyword !== favoritesEntryKeyword &&
    !isDebouncedSearchKeywordSettling
      ? emptyFavoritesNetwork
      : undefined;
  useEffect(() => {
    if (searchNetworkOfEmptyFavorites) {
      onSelectCurrentNetwork(searchNetworkOfEmptyFavorites);
    }
  }, [onSelectCurrentNetwork, searchNetworkOfEmptyFavorites]);
  const selectorAssetNetworks = useMemo(
    () =>
      selectorAssetSnapshotReady
        ? buildSwapTokenSelectorAssetNetworks({
            networks: swapAllSupportNetworks.filter(
              (network) => !network.isAllNetworks,
            ),
            tokens: selectorAllNetworkTokens,
          })
        : undefined,
    [
      selectorAssetSnapshotReady,
      selectorAllNetworkTokens,
      swapAllSupportNetworks,
    ],
  );
  const { columnAssetNetworks, getMoreNetworksValues } =
    useSwapSelectorAssetNetworks({
      assetNetworks: selectorAssetNetworks,
      status: selectorAllNetworkStatus,
      refreshVersion: tokenSelectorCacheEpoch.refresh,
    });

  const openChainSelector = useConfigurableChainSelector();
  const { bottom } = useSafeAreaInsets();
  const currentNetworkPopularTokens = useMemo(() => {
    let popularTokens =
      swapPopularTokens[currentSelectNetwork?.networkId ?? ''] ?? [];
    if (swapTypeSwitch === ESwapTabSwitchType.LIMIT) {
      const wrappedToken = popularTokens.find((item) => item.isWrapped);
      if (wrappedToken) {
        popularTokens = [
          wrappedToken,
          ...popularTokens.filter((item) => !item.isWrapped),
        ];
      }
    }
    return popularTokens;
  }, [currentSelectNetwork?.networkId, swapTypeSwitch]);
  const shouldShowPopularTokens =
    !isSwapStockSelectTarget &&
    currentNetworkPopularTokens.length > 0 &&
    !requestedSearchKeyword &&
    !showFavoritesView;
  // Says why favorites are missing, so a saved token that cannot be chosen
  // here does not look lost.
  let otherNetworkFavoritesText: string | undefined;
  if (favoriteView.otherNetworks !== 'none') {
    otherNetworkFavoritesText = intl.formatMessage({
      id:
        favoriteView.otherNetworks === 'all'
          ? ETranslations.swap_favorites_unavailable__desc
          : ETranslations.swap_favorites_supported_networks_only__desc,
    });
  }
  const favoriteSuggestions = favoriteView.suggestions;
  const addFavoriteSuggestions = favoriteView.addSuggestions;
  const {
    contractAddress: lookupContractAddress,
    suggestions: lookupSuggestions,
    lookUp: lookUpByContract,
  } = contractLookup;
  const tokenListEmptyComponent = useMemo(() => {
    if (tokenListLoading) {
      return <SwapTokenSelectListSkeleton />;
    }
    // Favorites own their empty state. The lookup rows below belong to a
    // searched network list: the Favorites view passes that list no search
    // text, so it has no contract to look up.
    if (favoritesEmptyReason === 'noneAvailable') {
      return (
        <Empty
          illustration="QuestionMark"
          title={intl.formatMessage({
            id: ETranslations.swap_favorites_unavailable__title,
          })}
          description={otherNetworkFavoritesText}
          buttonProps={
            emptyFavoritesNetwork
              ? {
                  testID: SwapTestIDs.tokenSelectorSeeAll,
                  onPress: () => onSelectCurrentNetwork(emptyFavoritesNetwork),
                  children: intl.formatMessage({
                    id: ETranslations.explore_see_all,
                  }),
                }
              : undefined
          }
        />
      );
    }
    if (favoritesEmptyReason === 'noneSaved') {
      return (
        <Empty
          illustration="QuestionMark"
          title={intl.formatMessage({
            id: ETranslations.market_favorites_empty,
          })}
          description={intl.formatMessage({
            id: ETranslations.market_favorites_empty_desc,
          })}
          button={
            favoriteSuggestions.length ? (
              <SwapFavoriteSuggestions
                tokens={favoriteSuggestions}
                onAdd={addFavoriteSuggestions}
              />
            ) : null
          }
        />
      );
    }
    if (lookupContractAddress && lookupSuggestions.length) {
      return (
        <SwapTokenContractLookupSuggestions
          contractAddress={lookupContractAddress}
          suggestions={lookupSuggestions}
          onLookUp={(networkId) => void lookUpByContract(networkId)}
          {...(useDesktopTokenSelector
            ? {
                captionProps: { size: '$bodyMdMedium' },
                rowProps: { mx: '$4', px: '$1' },
              }
            : undefined)}
        />
      );
    }

    return (
      <Empty
        illustration="TwoBlocks"
        title={intl.formatMessage({
          id: ETranslations.global_no_results,
        })}
        description={intl.formatMessage({
          id: ETranslations.token_no_search_results_desc,
        })}
      />
    );
  }, [
    addFavoriteSuggestions,
    emptyFavoritesNetwork,
    favoriteSuggestions,
    favoritesEmptyReason,
    intl,
    lookUpByContract,
    lookupContractAddress,
    lookupSuggestions,
    onSelectCurrentNetwork,
    otherNetworkFavoritesText,
    tokenListLoading,
    useDesktopTokenSelector,
  ]);
  return (
    <Page safeAreaEnabled={false} onClose={requestSelectedTokenBalanceRefresh}>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.token_selector_title })}
        modalContentMaxWidth={useDesktopTokenSelector ? 880 : undefined}
        modalContentMaxHeight={useDesktopTokenSelector ? 700 : undefined}
        // Always passed: the header keeps the last bar it got until told
        // otherwise, so unfolding would show it above the desktop one
        headerSearchBarOptions={
          useDesktopTokenSelector
            ? undefined
            : {
                placeholder: intl.formatMessage({
                  id: ETranslations.token_selector_search_placeholder,
                }),
                onChangeText: ({ nativeEvent }) => {
                  setSearchInputValue(nativeEvent.text);
                },
                onSearchTextChange: (text: string) => {
                  setSearchKeyword(text.trim());
                },
                ...(autoSearch ? { autoFocus: true } : {}),
                searchBarInputValue: searchInputValue,
                ...(searchKeyword?.length === 0 && !platformEnv.isExtension
                  ? {
                      addOns: [
                        {
                          iconName: 'ClipboardOutline' as const,
                          onPress: handlePaste,
                        },
                      ],
                    }
                  : {}),
              }
        }
      />
      <Page.Body>
        <SheetWidthClassReporter onChange={onSheetWidthClassChange} />
        {useDesktopTokenSelector && allNetwork ? (
          <SwapTokenSelectorDesktop
            key={desktopSessionScopeKey}
            sessionScopeKey={desktopSessionScopeKey}
            networksReady={selectorNetworksReady}
            allNetwork={allNetwork}
            networks={networkFilterData.networks}
            sameChainNetwork={networkFilterData.sameChainNetwork}
            selectedNetwork={currentSelectNetwork}
            favorites={
              favoritesEnabled
                ? {
                    label: intl.formatMessage({
                      id: ETranslations.global_favorites,
                    }),
                    selected: showFavoritesView,
                    onSelect: onSelectFavorites,
                  }
                : undefined
            }
            assetNetworks={columnAssetNetworks}
            disableNetworks={disableNetworks}
            networkSearchValue={networkSearchInputValue}
            tokenSearchValue={searchInputValue}
            tokenSearchPlaceholder={intl.formatMessage({
              id: ETranslations.token_selector_search_placeholder,
            })}
            allNetworksLabel={intl.formatMessage({
              id: ETranslations.global_all_networks,
            })}
            // Same copy as the selector's "Same network" group title above
            // this row (OK-65493); the mobile network toggles keep theirs.
            sameChainLabel={intl.formatMessage({
              id: ETranslations.label_same_network,
            })}
            onNetworkSearchChange={setNetworkSearchInputValue}
            onTokenSearchChange={(text) => {
              setSearchInputValue(text);
              setSearchKeyword(removeImeCompositionSpaces(text).trim());
            }}
            onSelectNetwork={(network) => {
              onSelectCurrentNetwork(network);
              void syncNetworksSort(network.networkId);
            }}
            onDisableNetworksClick={disableNetworksOnClick}
            onSelectToken={onSelectToken}
            listViewRef={listViewRef}
            nativeListRef={nativeListRef}
            nativeListSnapshot={nativeListSnapshot}
            onNativeRowAction={handleNativeRowAction}
            onNativeAnchorInvalidated={handleNativeAnchorInvalidated}
            useNativeTokenRows={useNativeTokenRows}
            popularTokens={currentNetworkPopularTokens}
            showPopularTokens={shouldShowPopularTokens}
            showLpTokenFilterSwitch={
              showLpTokenFilterSwitch && !showFavoritesView
            }
            showLpTokensOnly={showLpTokensOnly}
            onLpTokenFilterChange={handleLpTokenFilterChange}
            tokens={displayTokens}
            renderToken={renderItem}
            currencySymbol={settingsPersistAtom.currencyInfo.symbol}
            tokenListEmptyComponent={tokenListEmptyComponent}
            tokenListFooterComponent={
              otherNetworkFavoritesText &&
              !favoritesEmptyReason &&
              !searchKeyword ? (
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  px="$3"
                  py="$3"
                >
                  {otherNetworkFavoritesText}
                </SizableText>
              ) : undefined
            }
          />
        ) : (
          <>
            <XStack
              px="$5"
              pb="$2"
              alignItems="center"
              justifyContent="space-between"
              gap="$3"
            >
              <XStack alignItems="center" flexShrink={1} h="$8" minWidth={0}>
                <SizableText
                  size="$bodyMd"
                  color="$textSubdued"
                  pr="$2"
                  lineHeight={32}
                >
                  {intl.formatMessage({
                    id: ETranslations.token_selector_network,
                  })}
                </SizableText>
                <XStack alignItems="center" flexShrink={1} h="$8" minWidth={0}>
                  <SizableText size="$bodyMd" numberOfLines={1} lineHeight={32}>
                    {currentSelectNetwork?.isAllNetworks
                      ? intl.formatMessage({
                          id: ETranslations.global_all_networks,
                        })
                      : currentSelectNetwork?.name}
                  </SizableText>
                </XStack>
              </XStack>
              {showLpTokenFilterSwitch ? (
                <TokenSelectorLpTokenSwitch
                  value={showLpTokensOnly}
                  onChange={handleLpTokenFilterChange}
                  disabled={!SWAP_LP_TOKEN_FILTER_SERVER_SUPPORTED}
                />
              ) : null}
            </XStack>
            <NetworkToggleGroup
              onMoreNetwork={() => {
                // Same three layers as the desktop network column: the
                // same-chain network, networks with assets by value, then
                // every other network A-Z.
                const moreNetworkIds = buildSwapTokenSelectorMoreNetworkIds({
                  networks: networkFilterData.networks,
                  sameChainNetwork: networkFilterData.sameChainNetwork,
                  disableNetworks,
                });
                // The page treats an empty id list as "no filter" and would
                // list every app network.
                if (moreNetworkIds.length === 0) return;
                openChainSelector({
                  networkIds: moreNetworkIds,
                  // The holdings the desktop column sums up. Without any the
                  // page lists no asset section, and it adds one when they
                  // arrive. The page counts a network as holding assets above
                  // 1 unit of the display currency, the desktop column above
                  // zero.
                  ...getMoreNetworksValues(),
                  networkValueCurrency: settingsPersistAtom.currencyInfo.id,
                  hideLowValueNetworkValue: true,
                  groupByNetworkValue: true,
                  recentNetworksEnabled: false,
                  // No default network is passed, so the page opens at the
                  // top with no row marked. The flag only drops the check
                  // mark column the list otherwise reserves beside values.
                  highlightSelected: true,
                  featuredNetwork: networkFilterData.sameChainNetwork
                    ? {
                        networkId: networkFilterData.sameChainNetwork.networkId,
                        badgeText: sameChainBadgeText,
                        disabled: disableNetworks.includes(
                          networkFilterData.sameChainNetwork.networkId,
                        ),
                      }
                    : undefined,
                  onSelect: (network) => {
                    if (!network) return;
                    const findSwapNetwork = swapAllSupportNetworks.find(
                      (net) => net.networkId === network.id,
                    );
                    if (!findSwapNetwork) return;
                    onSelectCurrentNetwork(findSwapNetwork);
                    void syncNetworksSort(findSwapNetwork.networkId);
                  },
                });
              }}
              networks={networkFilterData.networks}
              sameChainNetwork={networkFilterData.sameChainNetwork}
              sameChainBadgeText={sameChainBadgeText}
              fitToAvailableWidth
              maxVisibleNetworks={
                md
                  ? swapNetworksCommonCountMD -
                    (networkFilterData.sameChainNetwork ? 1 : 0)
                  : swapNetworksCommonCount
              }
              selectedNetwork={currentSelectNetwork}
              disableNetworks={disableNetworks}
              onSelectNetwork={onSelectCurrentNetwork}
              onDisableNetworksClick={disableNetworksOnClick}
            />
            {shouldShowPopularTokens ? <Divider mt="$2" /> : null}
            <YStack flex={1}>
              {useNativeTokenRows ? (
                <NativeList
                  ref={nativeListRef}
                  style={{ flex: 1 }}
                  snapshot={nativeListSnapshot}
                  keyboardDismissMode="on-drag"
                  keyboardShouldPersistTaps="handled"
                  onRowAction={handleNativeRowAction}
                  onActionAnchorInvalidated={handleNativeAnchorInvalidated}
                  listHeader={
                    shouldShowPopularTokens ? (
                      <YStack
                        mx={-SWAP_TOKEN_LIST_CONTENT_INSET}
                        px="$5"
                        pt="$3"
                        gap="$2"
                      >
                        <SizableText
                          size="$bodyMd"
                          color="$textSubdued"
                          pr="$2"
                        >
                          {intl.formatMessage({
                            id: ETranslations.swap_token_selector_popular_token,
                          })}
                        </SizableText>
                        <SwapPopularTokenGroup
                          onSelectToken={onSelectToken}
                          tokens={currentNetworkPopularTokens}
                        />
                      </YStack>
                    ) : null
                  }
                  listFooter={<Stack h={bottom || '$2'} />}
                  listEmpty={tokenListEmptyComponent}
                />
              ) : (
                <ListView
                  useFlashList={platformEnv.isNative}
                  ref={listViewRef}
                  data={displayTokens}
                  keyExtractor={getSwapTokenSelectorTokenKey}
                  renderItem={renderItem}
                  estimatedItemSize={60}
                  ListHeaderComponent={
                    shouldShowPopularTokens ? (
                      <YStack
                        mx={-SWAP_TOKEN_LIST_CONTENT_INSET}
                        px="$5"
                        pt="$3"
                        gap="$2"
                      >
                        <SizableText
                          size="$bodyMd"
                          color="$textSubdued"
                          pr="$2"
                        >
                          {intl.formatMessage({
                            id: ETranslations.swap_token_selector_popular_token,
                          })}
                        </SizableText>
                        <SwapPopularTokenGroup
                          onSelectToken={onSelectToken}
                          tokens={currentNetworkPopularTokens}
                        />
                      </YStack>
                    ) : null
                  }
                  ListFooterComponent={<Stack h={bottom || '$2'} />}
                  ListEmptyComponent={tokenListEmptyComponent}
                />
              )}
            </YStack>
          </>
        )}
      </Page.Body>
    </Page>
  );
};

const SwapTokenSelectPageWithFavorites = ({
  autoSearch,
}: {
  autoSearch: boolean;
}) => {
  const favoriteWatchlist = useSwapFavoriteWatchlist();
  return (
    <SwapTokenSelectPage
      autoSearch={autoSearch}
      favoriteWatchlist={favoriteWatchlist}
    />
  );
};

const SwapTokenSelectPageWithProvider = () => {
  const route =
    useRoute<
      RouteProp<IModalSwapParamList, EModalSwapRoutes.SwapTokenSelect>
    >();
  const { storeName, autoSearch = false, selectTarget } = route.params;
  // Fixed for the life of the modal, so the page never remounts. Market's
  // watchlist store is only mounted where the two-pane selector can show
  // Favorites; like Market, travel mode has none.
  const supportsFavorites =
    (SUPPORTS_DESKTOP_TOKEN_SELECTOR || isNativeTablet()) &&
    selectTarget !== 'swapStock' &&
    travelModeManager.getRuntimeEnvironmentSync().profile.kind !==
      'travel-mode';
  return (
    <SwapProviderMirror storeName={storeName}>
      {supportsFavorites ? (
        <MarketWatchListProviderMirrorV2
          storeName={EJotaiContextStoreNames.marketWatchListV2}
        >
          <SwapTokenSelectPageWithFavorites autoSearch={autoSearch} />
        </MarketWatchListProviderMirrorV2>
      ) : (
        <SwapTokenSelectPage autoSearch={autoSearch} />
      )}
    </SwapProviderMirror>
  );
};
export default function SwapTokenSelectModal() {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.swap,
      }}
      enabledNum={[0, 1]}
    >
      <SwapTokenSelectPageWithProvider />
    </AccountSelectorProviderMirror>
  );
}
