import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { useNavigation } from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IActionListItemProps } from '@onekeyhq/components';
import {
  ActionList,
  Button,
  Divider,
  Empty,
  Icon,
  ListView,
  Notice,
  Page,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  runAfterActionListClose,
  useClipboard,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import NetworkToggleGroup from '@onekeyhq/kit/src/components/NetworkToggleGroup';
import type { ITokenListItemProps } from '@onekeyhq/kit/src/components/TokenListItem';
import { TokenListItem } from '@onekeyhq/kit/src/components/TokenListItem';
import { TokenSelectorLpTokenSwitch } from '@onekeyhq/kit/src/components/TokenSelectorFilter';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useAppRoute } from '@onekeyhq/kit/src/hooks/useAppRoute';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { openTokenDetailsUrl } from '@onekeyhq/kit/src/utils/explorerUtils';
import { convertFiat } from '@onekeyhq/kit/src/utils/fiatConvert';
import useConfigurableChainSelector from '@onekeyhq/kit/src/views/ChainSelector/hooks/useChainSelector';
import SwapPopularTokenGroup from '@onekeyhq/kit/src/views/Swap/components/SwapPopularTokenGroup';
import { SwapTokenContractLookupSuggestions } from '@onekeyhq/kit/src/views/Swap/components/SwapTokenContractLookupSuggestions';
import { SwapTokenSelectorDesktop } from '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop';
import { SwapTokenSelectListSkeleton } from '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop/SwapTokenSelectListSkeleton';
import {
  buildSwapTokenSelectorAssetNetworks,
  getSwapTokenSelectorTokenKey,
} from '@onekeyhq/kit/src/views/Swap/components/SwapTokenSelectorDesktop/SwapTokenSelectorDesktop.utils';
import { resolveSwapTokenSearchNetworkId } from '@onekeyhq/kit/src/views/Swap/hooks/swapTokenFetchParamsUtils';
import { useSwapTokenContractLookup } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapTokenContractLookup';
import { useSwapTokenRiskCheck } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapTokenRiskCheck';
import { buildServerAuthoritativeSearchResults } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapTokens.utils';
import { useSwapTokenSelectorSearch } from '@onekeyhq/kit/src/views/Swap/hooks/useSwapTokenSelectorSearch';
import { groupSwapSearchTokensBySelectedNetwork } from '@onekeyhq/kit/src/views/Swap/pages/modal/SwapTokenSelectModal.utils';
import { getSwapTokenContractKeyword } from '@onekeyhq/kit/src/views/Swap/utils/swapTokenContractLookupUtils';
import {
  EJotaiContextStoreNames,
  useCurrencyPersistAtom,
  useSettingsPersistAtom,
  useTokenSelectorFilterPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { dangerAllNetworkRepresent } from '@onekeyhq/shared/src/config/presetNetworks';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { useFuse } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import type { IFuseResult } from '@onekeyhq/shared/src/modules3rdParty/fuse';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type {
  IEarnPayWithToken,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import { isTokenContractAddressKeywords } from '@onekeyhq/shared/src/utils/tokenSelectorCrossNetworkUtils';
import { SWAP_LP_TOKEN_FILTER_SERVER_SUPPORTED } from '@onekeyhq/shared/src/utils/tokenSelectorFilterUtils';
import { swapPopularTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  ESwapFetchCancelCause,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { EarnAccountMarketsError } from '../../components/desktopHome/EarnAccountMarketsError';
import { useEarnDesktopHomeCopy } from '../../components/desktopHome/earnDesktopHomeCopy';
import { useIsEarnPhoneSheet } from '../../earnPhoneRollout';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { getUSDaiPaymentToken } from '../../utils/usdAiOtherStrategy';
import {
  buildPayWithPickerHeldDeFiKey,
  buildPayWithPickerRequestKey,
  getPayWithPickerAccountAddress,
  getPayWithPickerNetwork,
  isPayWithPickerLpFilterShown,
  payWithPickerHeldDeFiLists,
  payWithPickerTokenLists,
  readPayWithPickerAccountAddress,
  readPayWithPickerHeldDeFiTokens,
  readPayWithPickerNetwork,
  readPayWithPickerTokens,
  readVerifiedPayWithPickerAccountAddress,
} from '../EarnRouter/earnPayWithPickerData';
import {
  getPayTokenAddressesForNetwork,
  isPayWithTokenSelected,
  listPayWithPickerNetworks,
  listWithPayTokens,
  matchesPayTokenKeyword,
  normalizeEarnPayTokenAddress,
} from '../EarnRouter/earnRouter.utils';
import { getEarnPayWithPickerModalSize } from '../EarnRouter/earnRouterModalSize';
import {
  PAY_WITH_TRIGGER_TEST_ID,
  getCachedPayWithSwapNetworks,
} from '../EarnRouter/EarnRouterPayWith';

import { getPayWithNetworkTokens } from './payWithNetworkTokens';

import type { NativeListRef } from '@onekeyfe/react-native-native-list';
import type { FlatList } from 'react-native';

type ITokenItem = IEarnPayWithToken | IFuseResult<IEarnPayWithToken>;

const getRawToken = (item: ITokenItem) => ('item' in item ? item.item : item);

const getPayWithTokenKey = (item: ITokenItem) => {
  const { payWithAccountId } = getRawToken(item);
  const tokenKey = getSwapTokenSelectorTokenKey(item);
  return payWithAccountId ? `${payWithAccountId}:${tokenKey}` : tokenKey;
};

// The rows drawn as the list first shows, in this long after it, fade in:
// from dim, so no frame between the placeholder rows and them is blank
const ROWS_REVEAL_MS = 300;
const ROW_FADE_IN = { opacity: 0.4 } as const;
const SEARCH_DEBOUNCE_MS = 300;
const RETRY_AFTER_CANCEL_MS = 300;
const MODAL_SCREEN_SELECTOR = '[data-testid="APP-Modal-Screen"]';
const NO_NETWORKS: ISwapNetwork[] = [];
const NO_TOKENS: IEarnPayWithToken[] = [];
const NO_NETWORK_IDS: string[] = [];
const NO_ASSET_NETWORKS: [] = [];
const noop = () => {};
const subscribeNoOwner = () => () => undefined;
const isNoOwnerCurrent = () => true;
// The phone's row of network icons before the one that opens them all
const PHONE_VISIBLE_NETWORKS = 5;

const findPickerSearch = (screen?: HTMLElement) =>
  screen?.querySelector<HTMLInputElement>(
    '[data-testid="swap-token-selector-token-search"]',
  );

const focusPickerSearch = (screen?: HTMLElement) => {
  findPickerSearch(screen)?.focus({ preventScroll: true });
};

const isFocusOnPage = () =>
  !document.activeElement || document.activeElement === document.body;

// The phone's empty list, the selector's own as Swap's: a search icon and
// one line (P453, P454)
function PickerSearchEmpty({ title }: { title: string }) {
  return (
    <YStack
      testID="earn-pay-with-search-empty"
      alignItems="center"
      gap="$2"
      px="$5"
      pt="$14"
    >
      <Icon name="SearchOutline" size="$6" color="$iconSubdued" />
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        {title}
      </SizableText>
    </YStack>
  );
}

// View in explorer, as Swap's picker opens it: on native once the menu's
// sheet has closed, as iOS loses a link opened under it
function openTokenInExplorer({
  networkId,
  contractAddress,
}: Pick<IEarnPayWithToken, 'networkId' | 'contractAddress'>): NonNullable<
  IActionListItemProps['onPress']
> {
  const open = () =>
    openTokenDetailsUrl({
      networkId,
      tokenAddress: contractAddress,
      openInExternal: true,
    });
  if (platformEnv.isNative) {
    return (close) =>
      runAfterActionListClose(close, open, { waitForAnimation: false });
  }
  return open;
}

// A token's row, fading in when it is among the first the list draws
function PickerRow({
  fadesIn,
  children,
}: {
  fadesIn: boolean;
  children: ReactNode;
}) {
  // As it mounts, and kept: a view that gained an enterStyle later would be
  // drawn again as a new view
  const [entryFadesIn] = useState(fadesIn);
  return (
    <YStack
      transition="quick"
      animateOnly={ANIMATE_ONLY_OPACITY}
      enterStyle={entryFadesIn ? ROW_FADE_IN : undefined}
    >
      {children}
    </YStack>
  );
}

// The deposit's network, at once when the form read it ahead
function useLockedNetwork(networkId: string) {
  const { result } = usePromiseResult(
    () => readPayWithPickerNetwork(networkId),
    [networkId],
  );
  return result ?? getPayWithPickerNetwork(networkId);
}

// Swap owns desktop selection and search interactions. The form owns the
// eligible payment accounts, verified balances and final selection.
function EarnPayWithTokenSelectPage() {
  const earnCopy = useEarnDesktopHomeCopy();
  const intl = useIntl();
  const navigation = useAppNavigation();
  const screenNavigation = useNavigation();
  const route = useAppRoute<
    IModalStakingParamList,
    EModalStakingRoutes.EarnPayWithTokenSelect
  >();
  const {
    accountId: depositAccountId,
    networkId: depositNetworkId,
    payTokenAddresses,
    selectedToken,
    selectedPayWithAccountId,
    verifiedBalance,
    acrossNetworks: allowAcrossNetworks = false,
    usdAiOnly = false,
    heldTokens,
    accountIdByNetwork,
    externalOwner,
    onSelect,
  } = route.params;
  const acrossNetworks = allowAcrossNetworks && !usdAiOnly;
  const acceptsToken = useCallback(
    (token: ISwapToken) =>
      !usdAiOnly ||
      (token.networkId === depositNetworkId &&
        Boolean(
          getUSDaiPaymentToken({
            networkId: token.networkId,
            address: token.contractAddress,
            isNative: token.isNative,
          }),
        )),
    [depositNetworkId, usdAiOnly],
  );
  const isCapturedOwnerCurrent = useSyncExternalStore(
    externalOwner?.subscribe ?? subscribeNoOwner,
    externalOwner?.isCurrent ?? isNoOwnerCurrent,
    externalOwner?.isCurrent ?? isNoOwnerCurrent,
  );
  const ownerPickerMounted = useRef(false);
  const ownerSelectionRevision = useRef(0);
  const ownerSelectionPending = useRef(false);
  const ownerCommitPending = useRef(false);
  const ownerRiskTransition = useRef(false);
  useEffect(() => {
    ownerPickerMounted.current = true;
    const unsubscribe = screenNavigation.addListener('blur', () => {
      if (ownerRiskTransition.current) {
        ownerRiskTransition.current = false;
      } else {
        ownerSelectionRevision.current += 1;
        ownerSelectionPending.current = false;
      }
    });
    return () => {
      ownerPickerMounted.current = false;
      ownerSelectionRevision.current += 1;
      unsubscribe();
    };
  }, [screenNavigation]);
  const ownerScope = externalOwner
    ? JSON.stringify([externalOwner.token, externalOwner.revision])
    : undefined;
  const { md } = useMedia();
  const { bottom } = useSafeAreaInsets();
  const { copyText, getClipboard } = useClipboard();
  const [settingsPersist] = useSettingsPersistAtom();
  const [tokenSelectorFilter, setTokenSelectorFilter] =
    useTokenSelectorFilterPersistAtom();
  const listViewRef = useRef<FlatList<ITokenItem>>(null);
  const useDesktopTokenSelector = useIsEarnDesktopDesign();
  const nativeListRef = useRef<NativeListRef>(null);
  const {
    input: searchInput,
    onChangeText: setSearchInput,
    requestedSearchKeyword: keyword,
    rowSearchKeyword,
    isSearchKeywordSettling: isSearchSettling,
    searchRound,
    leaveFavorites,
    favorites,
  } = useSwapTokenSelectorSearch(
    useDesktopTokenSelector,
    useDesktopTokenSelector ? undefined : SEARCH_DEBOUNCE_MS,
  );
  // The phone design's selector (P420, P451-P454), with the Earn sheet's
  // phase; with the phase off, the phone keeps Swap's picker as it was
  const isPhoneDesign = useIsEarnPhoneSheet();

  // The route determines the layout. Only the contents of the left column
  // depend on the catalog, which the form usually has already loaded.
  const {
    result: swapNetworks,
    isLoading: isLoadingNetworks,
    run: retryNetworks,
  } = usePromiseResult(
    async () =>
      acrossNetworks
        ? backgroundApiProxy.serviceSwap
            .fetchSwapNetworks()
            .catch(() => NO_NETWORKS)
        : NO_NETWORKS,
    [acrossNetworks],
    {
      initResult:
        acrossNetworks && useDesktopTokenSelector
          ? (getCachedPayWithSwapNetworks() ?? NO_NETWORKS)
          : NO_NETWORKS,
      watchLoading: true,
    },
  );
  // Swap's own entry for every network, as its picker builds it, named in
  // the app's own words as the Earn window's token selector names it
  const allNetworksLabel = intl.formatMessage({
    id: ETranslations.global_all_networks,
  });
  const allNetwork = useMemo<ISwapNetwork | undefined>(
    () =>
      swapNetworks.length
        ? {
            networkId: getNetworkIdsMap().onekeyall,
            name: allNetworksLabel,
            symbol: dangerAllNetworkRepresent.symbol,
            logoURI: dangerAllNetworkRepresent.logoURI,
            shortcode: dangerAllNetworkRepresent.shortcode,
            isAllNetworks: true,
          }
        : undefined,
    [allNetworksLabel, swapNetworks],
  );
  // The networks a token can come from: the deposit's, and the ones a
  // bridge leaves from where the wallet holds something to pay with
  const columnNetworks = useMemo(
    () =>
      listPayWithPickerNetworks({
        swapNetworks,
        depositNetworkId,
        heldTokens: heldTokens ?? NO_TOKENS,
      }),
    [depositNetworkId, heldTokens, swapNetworks],
  );
  const [listNetworkId, setListNetworkId] = useState(
    (acrossNetworks && selectedToken?.networkId) || depositNetworkId,
  );
  const networkId = acrossNetworks ? listNetworkId : depositNetworkId;
  const isAllNetworksView =
    acrossNetworks &&
    Boolean(allNetwork) &&
    networkId === allNetwork?.networkId;
  const scopedPayTokenAddresses = useMemo(
    () =>
      acrossNetworks
        ? getPayTokenAddressesForNetwork(heldTokens ?? [], networkId)
        : (payTokenAddresses ?? []),
    [acrossNetworks, heldTokens, networkId, payTokenAddresses],
  );
  // The wallet's account on the network listed, for its balances there
  const getPayerId = useCallback(
    (id: string) => {
      if (id === depositNetworkId) return depositAccountId;
      const selectedId =
        acrossNetworks && selectedToken?.networkId === id
          ? selectedToken.payWithAccountId
          : undefined;
      return selectedId ?? accountIdByNetwork?.[id] ?? '';
    },
    [
      accountIdByNetwork,
      acrossNetworks,
      depositAccountId,
      depositNetworkId,
      selectedToken,
    ],
  );
  const accountId = isAllNetworksView ? '' : getPayerId(networkId);
  const heldByPayer = useMemo(
    () => new Map(heldTokens?.map((item) => [getPayWithTokenKey(item), item])),
    [heldTokens],
  );
  const withPayWithAccount = useCallback(
    (token: IEarnPayWithToken): IEarnPayWithToken => {
      // Only the form can supply a payer identity. A directory result may
      // supply the token, never a different wallet or derivation.
      const payer =
        acrossNetworks && token.payWithAccountId
          ? heldByPayer.get(getPayWithTokenKey(token))
          : undefined;
      const payWithAccountId = acrossNetworks
        ? (payer?.payWithAccountId ?? getPayerId(token.networkId)) || undefined
        : undefined;
      if (
        payWithAccountId === token.payWithAccountId &&
        payer?.payerLabel === token.payerLabel
      )
        return token;
      return { ...token, payWithAccountId, payerLabel: payer?.payerLabel };
    },
    [acrossNetworks, getPayerId, heldByPayer],
  );
  const selectorScopeKey = JSON.stringify([
    route.key,
    depositAccountId,
    depositNetworkId,
    accountId,
    networkId,
    ownerScope,
  ]);
  const handleSelectNetwork = useCallback(
    (item: ISwapNetwork) => {
      leaveFavorites();
      setListNetworkId(item.networkId);
      nativeListRef.current?.scrollToOffset({ offset: 0, animated: false });
      listViewRef.current?.scrollToOffset({ offset: 0, animated: false });
    },
    [leaveFavorites],
  );

  const network = useLockedNetwork(
    isAllNetworksView ? depositNetworkId : networkId,
  );
  const supportsLpFilter =
    useDesktopTokenSelector && isAllNetworksView
      ? SWAP_LP_TOKEN_FILTER_SERVER_SUPPORTED
      : isPayWithPickerLpFilterShown({
          networkId,
          network,
        });
  const showLpTokenFilterSwitch = supportsLpFilter && !usdAiOnly;
  const showLpTokensOnly = showLpTokenFilterSwitch
    ? tokenSelectorFilter.swapShowLpTokensOnly
    : false;
  const requestLpToken = supportsLpFilter ? showLpTokensOnly : undefined;
  const handleLpTokenFilterChange = useCallback(
    (value: boolean) => {
      setTokenSelectorFilter((prev) => ({
        ...prev,
        swapShowLpTokensOnly: value,
      }));
      nativeListRef.current?.scrollToOffset({ offset: 0, animated: false });
      listViewRef.current?.scrollToOffset({ offset: 0, animated: false });
    },
    [setTokenSelectorFilter],
  );

  // The rows, the costly part to draw, come a frame after the picker: its
  // frame (title, search, placeholder rows) shows at once with the modal's
  // fade and scale, and the rows fade in after it
  const [isListShown, setIsListShown] = useState(
    useDesktopTokenSelector || !platformEnv.isRuntimeBrowser,
  );
  const rowsFadeInRef = useRef(false);
  useEffect(() => {
    if (isListShown) {
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        rowsFadeInRef.current = true;
        timer = setTimeout(() => {
          rowsFadeInRef.current = false;
        }, ROWS_REVEAL_MS);
        startTransition(() => {
          setIsListShown(true);
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    // Once, as the picker opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Search text that is 32-byte hex may be a private key and is not searched:
  // the list is asked for without it, and the text is matched against that
  // list on the device (below)
  const requestKeyword = getSwapTokenContractKeyword(keyword) ? '' : keyword;
  const allNetworksId =
    useDesktopTokenSelector && acrossNetworks
      ? allNetwork?.networkId
      : undefined;
  const searchNetworkId = resolveSwapTokenSearchNetworkId({
    selectedNetworkId: networkId,
    keywords: requestKeyword,
    allNetworksId,
    swapType: ESwapTabSwitchType.SWAP,
  });
  const queryAllNetworks = Boolean(
    allNetworksId && searchNetworkId === allNetworksId,
  );
  const pendingSearch = useDesktopTokenSelector && isSearchSettling;
  const requestedRound =
    requestKeyword && useDesktopTokenSelector ? searchRound : undefined;
  const handlePaste = useCallback(async () => {
    const text = await getClipboard();
    if (text) {
      setSearchInput(text.trim());
    }
  }, [getClipboard, setSearchInput]);

  // The wallet's address on the network, so the list carries its balances
  const { result: readAccount, run: retryAccount } =
    usePromiseResult(async () => {
      if (externalOwner) {
        const address = await readVerifiedPayWithPickerAccountAddress({
          accountId,
          networkId,
          owner: externalOwner,
        });
        return { scope: selectorScopeKey, address };
      }
      return {
        scope: selectorScopeKey,
        address: accountId
          ? await readPayWithPickerAccountAddress({ accountId, networkId })
          : undefined,
      };
    }, [accountId, networkId, selectorScopeKey, externalOwner]);
  // Without an account on the network, Swap's list for it without balances,
  // as Swap's own picker shows it, rather than no list at all
  let accountAddress: string | undefined;
  if (isCapturedOwnerCurrent && !accountId) {
    accountAddress = '';
  } else if (isCapturedOwnerCurrent && accountId) {
    accountAddress =
      (readAccount?.scope === selectorScopeKey
        ? readAccount.address
        : undefined) ??
      (externalOwner
        ? undefined
        : getPayWithPickerAccountAddress({ accountId, networkId }));
  }
  // The request the list on screen has to answer, once the network says
  // whether the DeFi tokens filter goes with it
  const currencyId = settingsPersist.currencyInfo.id;
  const request = useMemo(
    () =>
      accountAddress === undefined ||
      !network ||
      (isAllNetworksView && !queryAllNetworks) ||
      pendingSearch
        ? undefined
        : {
            accountId: queryAllNetworks ? '' : accountId,
            networkId: queryAllNetworks
              ? getNetworkIdsMap().onekeyall
              : networkId,
            accountAddress: queryAllNetworks ? '' : accountAddress,
            lpToken: requestLpToken,
            currencyId,
            keyword: requestKeyword,
            searchRound: requestedRound,
            ...(externalOwner
              ? {
                  ownerScope,
                  isOwnerCurrent: externalOwner.isCurrent,
                  verifyOwnerCurrent: externalOwner.verifyCurrent,
                }
              : undefined),
          },
    [
      accountAddress,
      accountId,
      currencyId,
      isAllNetworksView,
      queryAllNetworks,
      pendingSearch,
      requestKeyword,
      requestedRound,
      network,
      networkId,
      requestLpToken,
      externalOwner,
      ownerScope,
    ],
  );
  const requestKey = request
    ? buildPayWithPickerRequestKey(request)
    : undefined;
  const lastRequestKeyRef = useRef(requestKey);
  lastRequestKeyRef.current = requestKey;
  const { result, run: retryTokens } = usePromiseResult(async () => {
    if (
      !request ||
      requestKey === undefined ||
      (externalOwner && !externalOwner.isCurrent())
    ) {
      return undefined;
    }
    const fetchTokens = () => readPayWithPickerTokens(request);
    let tokens: ISwapToken[];
    try {
      tokens = await fetchTokens();
    } catch (error) {
      if (lastRequestKeyRef.current !== requestKey) {
        return undefined;
      }
      // Swap may cancel a shared read. An actual search failure already
      // raised a toast in the service, so leave retry to the user.
      if (
        request.searchRound !== undefined &&
        !(
          error instanceof Error &&
          error.cause === ESwapFetchCancelCause.SWAP_TOKENS_CANCEL
        )
      ) {
        return { requestKey, tokens: [], hasError: true };
      }
      await timerUtils.wait(RETRY_AFTER_CANCEL_MS);
      if (lastRequestKeyRef.current !== requestKey) {
        return undefined;
      }
      try {
        tokens = await fetchTokens();
      } catch {
        return {
          requestKey,
          tokens:
            (!requestKeyword && payWithPickerTokenLists.get(requestKey)) || [],
          hasError: Boolean(
            externalOwner || requestKeyword || queryAllNetworks,
          ),
        };
      }
    }
    if (
      externalOwner &&
      (!externalOwner.isCurrent() ||
        !(await externalOwner.verifyCurrent()) ||
        !externalOwner.isCurrent())
    )
      return undefined;
    return { requestKey, tokens };
  }, [externalOwner, queryAllNetworks, request, requestKey, requestKeyword]);
  // The wallet's tokens on every network, in the currency the app shows,
  // each with its network's logo: All Networks lists them, and the column
  // sums them by network
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const withVerifiedBalance = useCallback(
    (token: IEarnPayWithToken): IEarnPayWithToken => {
      const isVerifiedNative = !verifiedBalance?.address;
      if (
        !verifiedBalance ||
        (token.payWithAccountId &&
          token.payWithAccountId !== depositAccountId) ||
        token.networkId !== depositNetworkId ||
        (isVerifiedNative
          ? !token.isNative
          : Boolean(token.isNative) ||
            normalizeEarnPayTokenAddress({
              networkId: token.networkId,
              address: token.contractAddress,
            }) !==
              normalizeEarnPayTokenAddress({
                networkId: token.networkId,
                address: verifiedBalance.address,
              }))
      ) {
        return token;
      }
      const price = new BigNumber(token.price ?? '');
      const usdFiatValue = price.isFinite()
        ? price.times(verifiedBalance.amount).toFixed()
        : undefined;
      const targetCurrency = token.currency;
      return {
        ...token,
        balanceParsed: verifiedBalance.amount,
        fiatValue:
          usdFiatValue !== undefined &&
          targetCurrency &&
          targetCurrency !== USD_CURRENCY_ID
            ? convertFiat({
                value: usdFiatValue,
                sourceCurrency: USD_CURRENCY_ID,
                targetCurrency,
                currencyMap,
              })
            : usdFiatValue,
      };
    },
    [currencyMap, depositAccountId, depositNetworkId, verifiedBalance],
  );
  const heldSwapTokens = useMemo(() => {
    if (!isCapturedOwnerCurrent || !acrossNetworks || !heldTokens?.length) {
      return NO_TOKENS;
    }
    const logoById = new Map(
      columnNetworks.map((item) => [item.networkId, item.logoURI]),
    );
    return heldTokens.map(withVerifiedBalance).map((token) => ({
      ...token,
      fiatValue: convertFiat({
        value: token.fiatValue ?? '0',
        sourceCurrency: USD_CURRENCY_ID,
        targetCurrency: currencyId,
        currencyMap,
      }),
      currency: currencyId,
      networkLogoURI: token.networkLogoURI || logoById.get(token.networkId),
    }));
  }, [
    acrossNetworks,
    columnNetworks,
    currencyId,
    currencyMap,
    heldTokens,
    isCapturedOwnerCurrent,
    withVerifiedBalance,
  ]);
  const assetNetworks = useMemo(
    () =>
      acrossNetworks
        ? buildSwapTokenSelectorAssetNetworks({
            networks: columnNetworks,
            tokens: heldSwapTokens,
          })
        : NO_ASSET_NETWORKS,
    [acrossNetworks, columnNetworks, heldSwapTokens],
  );
  const answered =
    (isAllNetworksView && !queryAllNetworks) ||
    Boolean(requestKey && result?.requestKey === requestKey);
  const cachedTokens =
    requestKey && !requestKeyword
      ? payWithPickerTokenLists.get(requestKey)
      : undefined;
  const requestTokens = answered ? result?.tokens : cachedTokens;
  const networkRows = useMemo(() => {
    if (queryAllNetworks) {
      if (!requestTokens && (keyword || requestLpToken)) return undefined;
      return getPayWithNetworkTokens({
        tokens: requestTokens ?? NO_TOKENS,
        held: heldSwapTokens,
        networks: columnNetworks,
        keyword,
        lpToken: requestLpToken,
      });
    }
    if (isAllNetworksView) {
      return keyword
        ? heldSwapTokens.filter((token) =>
            matchesPayTokenKeyword(token, keyword),
          )
        : heldSwapTokens;
    }
    return requestTokens;
  }, [
    columnNetworks,
    heldSwapTokens,
    isAllNetworksView,
    keyword,
    queryAllNetworks,
    requestLpToken,
    requestTokens,
  ]);

  // With DeFi tokens off, the wallet's tokens Swap files there, read beside
  // the list: the ones Pay with offers (sUSDe, sUSD3) show in it, in a search
  // too, so the token on Pay with's chip is always there
  const hasPayTokens = Boolean(scopedPayTokenAddresses.length);
  const heldDeFiRequest = useMemo(
    () =>
      requestLpToken === false &&
      accountAddress &&
      hasPayTokens &&
      !isAllNetworksView &&
      !queryAllNetworks
        ? {
            accountId,
            networkId,
            accountAddress,
            currencyId,
            ...(externalOwner
              ? {
                  ownerScope,
                  isOwnerCurrent: externalOwner.isCurrent,
                  verifyOwnerCurrent: externalOwner.verifyCurrent,
                }
              : undefined),
          }
        : undefined,
    [
      accountAddress,
      accountId,
      currencyId,
      hasPayTokens,
      isAllNetworksView,
      queryAllNetworks,
      networkId,
      requestLpToken,
      externalOwner,
      ownerScope,
    ],
  );
  const heldDeFiKey = heldDeFiRequest
    ? buildPayWithPickerHeldDeFiKey(heldDeFiRequest)
    : undefined;
  const { result: heldDeFiResult, run: retryHeldDeFi } =
    usePromiseResult(async () => {
      if (!heldDeFiRequest || heldDeFiKey === undefined) {
        return undefined;
      }
      let hasError = false;
      const tokens = await readPayWithPickerHeldDeFiTokens(
        heldDeFiRequest,
      ).catch(() => {
        hasError = Boolean(externalOwner);
        return payWithPickerHeldDeFiLists.get(heldDeFiKey) ?? NO_TOKENS;
      });
      if (
        externalOwner &&
        (!externalOwner.isCurrent() ||
          !(await externalOwner.verifyCurrent()) ||
          !externalOwner.isCurrent())
      )
        return undefined;
      return { heldDeFiKey, tokens, hasError };
    }, [externalOwner, heldDeFiKey, heldDeFiRequest]);
  let heldDeFiTokens: ISwapToken[] | undefined = NO_TOKENS;
  if (heldDeFiKey !== undefined) {
    heldDeFiTokens =
      heldDeFiResult?.heldDeFiKey === heldDeFiKey
        ? heldDeFiResult.tokens
        : payWithPickerHeldDeFiLists.get(heldDeFiKey);
  }
  // Hex64 input never goes to the search endpoint. Only the explicit
  // per-network lookup below may query that contract.
  const fullList = requestKeyword ? undefined : requestTokens;
  // While the switch is off, the list shows only those of the wallet's DeFi
  // tokens that Pay with offers. A match by contract follows the same rule.
  const offeredHeldDeFiTokens = useMemo(
    () =>
      heldDeFiTokens &&
      listWithPayTokens({
        list: NO_TOKENS,
        candidates: heldDeFiTokens,
        payTokenAddresses: scopedPayTokenAddresses,
      }),
    [heldDeFiTokens, scopedPayTokenAddresses],
  );
  const contractKnownTokenSources = useMemo(
    () =>
      requestLpToken
        ? [fullList]
        : [
            allNetworksId
              ? heldSwapTokens
              : heldSwapTokens.filter((token) => token.networkId === networkId),
            offeredHeldDeFiTokens,
            fullList,
            ...(allNetworksId
              ? columnNetworks.map((item) => swapPopularTokens[item.networkId])
              : [swapPopularTokens[networkId]]),
          ],
    [
      allNetworksId,
      columnNetworks,
      fullList,
      heldSwapTokens,
      networkId,
      offeredHeldDeFiTokens,
      requestLpToken,
    ],
  );
  const contractLookupNetworks = useMemo(() => {
    if (
      accountAddress === undefined ||
      requestLpToken ||
      (isAllNetworksView && !allNetworksId)
    )
      return [];
    const current = {
      networkId,
      name: network?.name,
      logoURI: network?.logoURI,
      accountAddress: accountAddress || undefined,
      accountId: accountAddress ? accountId : undefined,
    };
    return allNetworksId
      ? columnNetworks.map((item) =>
          item.networkId === networkId
            ? current
            : {
                networkId: item.networkId,
                name: item.name,
                logoURI: item.logoURI,
              },
        )
      : [current];
  }, [
    accountAddress,
    accountId,
    allNetworksId,
    columnNetworks,
    isAllNetworksView,
    network,
    networkId,
    requestLpToken,
  ]);
  const isContractAnswerCurrent = useCallback(
    async () =>
      !externalOwner ||
      (externalOwner.isCurrent() &&
        (await externalOwner.verifyCurrent()) &&
        externalOwner.isCurrent()),
    [externalOwner],
  );
  const contractLookup = useSwapTokenContractLookup({
    keywords: keyword,
    enabled: !isAllNetworksView || Boolean(allNetworksId),
    knownTokenSources: contractKnownTokenSources,
    networks: contractLookupNetworks,
    protocol: ESwapTabSwitchType.SWAP,
    currency: currencyId,
    isAnswerCurrent: isContractAnswerCurrent,
  });
  const {
    contractAddress: lookupContractAddress,
    suggestions: lookupSuggestions,
    lookUp: lookUpByContract,
  } = contractLookup;
  const listTokens = lookupContractAddress
    ? contractLookup.tokens
    : networkRows;
  const hasAddressError = Boolean(
    externalOwner &&
    !isAllNetworksView &&
    accountId &&
    readAccount?.scope === selectorScopeKey &&
    !readAccount.address,
  );
  const hasTokenReadError = Boolean(
    (requestKey && result?.requestKey === requestKey && result.hasError) ||
    (heldDeFiKey &&
      heldDeFiResult?.heldDeFiKey === heldDeFiKey &&
      heldDeFiResult.hasError),
  );
  // The rows show once both are in: Pay with's tokens go in among the
  // wallet's, and coming later they would push the rows under them down
  const shownTokens = useMemo(() => {
    if (pendingSearch || hasAddressError || hasTokenReadError) return NO_TOKENS;
    if (!listTokens || !heldDeFiTokens) {
      return undefined;
    }
    if (
      queryAllNetworks ||
      lookupContractAddress ||
      !heldDeFiTokens.length ||
      !scopedPayTokenAddresses.length
    ) {
      return listTokens;
    }
    return listWithPayTokens({
      list: listTokens,
      candidates: keyword
        ? heldDeFiTokens.filter((token) =>
            matchesPayTokenKeyword(token, keyword),
          )
        : heldDeFiTokens,
      payTokenAddresses: scopedPayTokenAddresses,
    });
  }, [
    pendingSearch,
    queryAllNetworks,
    lookupContractAddress,
    hasAddressError,
    hasTokenReadError,
    heldDeFiTokens,
    keyword,
    listTokens,
    scopedPayTokenAddresses,
  ]);
  // Each row's network badge, which Swap takes from the network it shows:
  // the list itself doesn't carry it
  const networkLogoURI = network?.logoURI;
  const badgedTokens = useMemo(() => {
    const list = shownTokens ?? NO_TOKENS;
    const tokens = usdAiOnly ? list.filter(acceptsToken) : list;
    return tokens.map((token) => {
      const current = withVerifiedBalance(withPayWithAccount(token));
      const logoURI =
        current.networkId === networkId && !isAllNetworksView
          ? networkLogoURI
          : columnNetworks.find((item) => item.networkId === current.networkId)
              ?.logoURI;
      return {
        ...current,
        networkLogoURI: current.networkLogoURI || logoURI,
        ...(useDesktopTokenSelector && current.isNative && current.payerLabel
          ? { name: current.payerLabel }
          : {}),
      };
    });
  }, [
    acceptsToken,
    columnNetworks,
    isAllNetworksView,
    networkId,
    networkLogoURI,
    shownTokens,
    usdAiOnly,
    useDesktopTokenSelector,
    withPayWithAccount,
    withVerifiedBalance,
  ]);
  // Search results in the server's order, with the letters that match marked
  // as Swap marks them
  const fuseTokens = useFuse(keyword ? badgedTokens : NO_TOKENS, {
    shouldSort: false,
    keys: ['symbol', 'name', 'contractAddress', 'subtitles'],
  });
  const matchedTokens = useMemo<ITokenItem[]>(() => {
    if (!keyword) {
      return badgedTokens;
    }
    const matchesByToken = new Map(
      fuseTokens.search(keyword).map((found) => [found.item, found.matches]),
    );
    return buildServerAuthoritativeSearchResults(badgedTokens, matchesByToken);
  }, [badgedTokens, fuseTokens, keyword]);
  const { tokens: displayTokens, otherNetworkStartIndex } = useMemo(
    () =>
      groupSwapSearchTokensBySelectedNetwork({
        tokens: matchedTokens,
        selectedNetworkId:
          !isAllNetworksView &&
          (queryAllNetworks || (allNetworksId && lookupContractAddress))
            ? networkId
            : undefined,
        getNetworkId: (item) => getRawToken(item).networkId,
      }),
    [
      allNetworksId,
      isAllNetworksView,
      lookupContractAddress,
      matchedTokens,
      networkId,
      queryAllNetworks,
    ],
  );
  // For 32-byte hex too: no lookup is offered before the list it is matched
  // against is in
  const listLoading = !answered || isSearchSettling || !heldDeFiTokens;

  const popularTokens = useMemo(() => {
    const tokens = isAllNetworksView
      ? NO_TOKENS
      : (swapPopularTokens[networkId] ?? []);
    if (usdAiOnly) return tokens.filter(acceptsToken);
    return acrossNetworks ? tokens.map(withPayWithAccount) : tokens;
  }, [
    acceptsToken,
    isAllNetworksView,
    networkId,
    acrossNetworks,
    usdAiOnly,
    withPayWithAccount,
  ]);
  const showPopularTokens =
    popularTokens.length > 0 &&
    !keyword &&
    !pendingSearch &&
    !hasAddressError &&
    !hasTokenReadError;
  // One note above the first token with no price, as Swap has it
  const alertIndex = useMemo(
    () =>
      displayTokens.findIndex((item) => {
        const raw = getRawToken(item);
        // A popular token matched by its contract comes from the static list,
        // which carries no price
        return (
          !raw.isPopular && (!raw.price || new BigNumber(raw.price).isZero())
        );
      }),
    [displayTokens],
  );
  const searchTitle =
    keyword && network?.name && !isAllNetworksView
      ? intl.formatMessage(
          { id: ETranslations.title_tokens_on_network },
          { network: network.name },
        )
      : undefined;

  // Keys stay in the picker on the web, as in a dialog: the search takes the
  // cursor on wide windows, what is under it (the page, the form's modal)
  // takes no focus while it is up (Tab would walk the hidden form and its
  // button), and focus goes back to what opened it when it closes
  const openerRef = useRef(
    platformEnv.isRuntimeBrowser ? document.activeElement : null,
  );
  const focusesSearchRef = useRef(useDesktopTokenSelector);
  const ownScreenRef = useRef<HTMLElement | undefined>(undefined);
  useEffect(() => {
    if (!platformEnv.isRuntimeBrowser) {
      return undefined;
    }
    // This picker is the newest modal
    const screens = Array.from(
      document.querySelectorAll<HTMLElement>(MODAL_SCREEN_SELECTOR),
    );
    const ownScreen = screens[screens.length - 1];
    ownScreenRef.current = ownScreen;
    const opener = openerRef.current;
    // Where the chip is: a pick draws the form again, with a new chip
    const openerScope =
      opener instanceof HTMLElement
        ? opener.closest<HTMLElement>(MODAL_SCREEN_SELECTOR)
        : null;
    // Under it: beside its own branch, under the element it shares with the
    // chip that opened it (the page, and the modal the form is in). Opened
    // some other way, the modals before it
    let under: HTMLElement[] = screens.slice(0, -1);
    if (
      ownScreen &&
      opener instanceof HTMLElement &&
      !ownScreen.contains(opener)
    ) {
      let shared = opener.parentElement;
      while (shared && !shared.contains(ownScreen)) {
        shared = shared.parentElement;
      }
      if (shared) {
        under = Array.from(shared.children).filter(
          (child): child is HTMLElement =>
            child instanceof HTMLElement && !child.contains(ownScreen),
        );
      }
    }
    const covered = under.filter((element) => !element.inert);
    // The chip lets go of the focus now: left to the browser, the blur comes
    // a frame later and can take the search's focus with it
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      covered.some((element) => element.contains(focused))
    ) {
      focused.blur();
    }
    covered.forEach((element) => {
      element.inert = true;
    });
    // Once the modal shows: a field in one still coming in can't take it
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (focusesSearchRef.current && !ownScreen?.contains(active)) {
          focusPickerSearch(ownScreen);
        }
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      covered.forEach((element) => {
        element.inert = false;
      });
      if (!isFocusOnPage()) {
        return;
      }
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
        return;
      }
      // After a pick of another token: the form's new chip, once drawn
      requestAnimationFrame(() => {
        const scope = openerScope?.isConnected ? openerScope : document;
        const chip = Array.from(
          scope.querySelectorAll<HTMLElement>(
            `[data-testid="${PAY_WITH_TRIGGER_TEST_ID}"]`,
          ),
        ).find((element) => element.offsetParent !== null);
        if (chip && isFocusOnPage()) {
          chip.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  // Back from the risk reminder (its Cancel or back arrow), the search takes
  // the cursor again, as when the picker opened. The reminder's button that
  // was pressed slides away with the focus in it
  const isFocused = useIsFocused();
  const wasFocusedRef = useRef(isFocused);
  useEffect(() => {
    const wasFocused = wasFocusedRef.current;
    wasFocusedRef.current = isFocused;
    if (
      !platformEnv.isRuntimeBrowser ||
      !isFocused ||
      wasFocused ||
      !focusesSearchRef.current
    ) {
      return undefined;
    }
    let tries = 0;
    let frame = 0;
    const focusSearch = () => {
      const search = findPickerSearch(ownScreenRef.current);
      if (search) {
        if (document.activeElement !== search) {
          search.focus({ preventScroll: true });
        }
        return;
      }
      // The list slides back in: its search shows within a few frames
      tries += 1;
      if (tries < 10) {
        frame = requestAnimationFrame(focusSearch);
      }
    };
    frame = requestAnimationFrame(focusSearch);
    return () => cancelAnimationFrame(frame);
  }, [isFocused]);

  const checkRiskToken = useSwapTokenRiskCheck();
  const handleSelectToken = useCallback(
    async (picked: IEarnPayWithToken, isFavoriteCurrent?: () => boolean) => {
      if (!acceptsToken(picked) || pendingSearch) return;
      if (
        useDesktopTokenSelector &&
        picked.networkId !== depositNetworkId &&
        (!acrossNetworks ||
          !columnNetworks.some((item) => item.networkId === picked.networkId))
      )
        return;
      // Favorite details are refreshed without a payer. Restore the same
      // holding the watchlist used to display the balance, including BTC.
      const payer = isFavoriteCurrent
        ? heldSwapTokens.find(
            (item) =>
              getSwapTokenSelectorTokenKey(item) ===
              getSwapTokenSelectorTokenKey(picked),
          )
        : undefined;
      const token = withVerifiedBalance(
        withPayWithAccount(
          payer
            ? {
                ...picked,
                payWithAccountId: payer.payWithAccountId,
                payerLabel: payer.payerLabel,
              }
            : picked,
        ),
      );
      if (
        externalOwner &&
        (ownerSelectionPending.current || !screenNavigation.isFocused())
      )
        return;
      if (externalOwner) ownerSelectionPending.current = true;
      ownerSelectionRevision.current += 1;
      const selectionRevision = ownerSelectionRevision.current;
      const isSelectionCurrent = () =>
        !externalOwner ||
        (ownerPickerMounted.current &&
          selectionRevision === ownerSelectionRevision.current &&
          externalOwner.isCurrent());
      try {
        if (
          externalOwner &&
          (!isSelectionCurrent() ||
            !(await externalOwner.verifyCurrent()) ||
            !isSelectionCurrent() ||
            !screenNavigation.isFocused())
        )
          return;
        if (
          tokenRebaseUtils.isScalingBalanceMultiplier(token.balanceMultiplier)
        ) {
          Toast.message({
            title: intl.formatMessage({
              id: ETranslations.earn_unsupported_token,
            }),
          });
          return;
        }
        const commit = async (fromRisk: boolean) => {
          if (externalOwner && ownerCommitPending.current) return;
          if (externalOwner) ownerCommitPending.current = true;
          try {
            const isRiskFocused = () => {
              const state = screenNavigation.getState();
              return (
                state?.routes[state.index]?.name ===
                EModalStakingRoutes.EarnPayWithTokenRisk
              );
            };
            if (
              externalOwner &&
              (!isSelectionCurrent() ||
                !(await externalOwner.verifyCurrent()) ||
                !isSelectionCurrent() ||
                (fromRisk ? !isRiskFocused() : !screenNavigation.isFocused()))
            )
              return;
            if (
              !acceptsToken(token) ||
              (!fromRisk && isFavoriteCurrent && !isFavoriteCurrent())
            )
              return;
            ownerSelectionRevision.current += 1;
            navigation.popStack();
            onSelect(token);
          } finally {
            if (externalOwner) ownerCommitPending.current = false;
          }
        };
        // Swap's risk reminder, in this modal as in Swap's: its OK closes the
        // two together, its Cancel goes back to the list
        if (await checkRiskToken(token)) {
          if (isFavoriteCurrent && !isFavoriteCurrent()) return;
          if (
            externalOwner &&
            (!isSelectionCurrent() || !screenNavigation.isFocused())
          )
            return;
          if (externalOwner) ownerRiskTransition.current = true;
          navigation.push(EModalStakingRoutes.EarnPayWithTokenRisk, {
            storeName: EJotaiContextStoreNames.swap,
            token,
            onConfirm: () => void commit(true),
            wideDesktopPicker: useDesktopTokenSelector && acrossNetworks,
          });
          return;
        }
        await commit(false);
      } finally {
        if (externalOwner) ownerSelectionPending.current = false;
      }
    },
    [
      acceptsToken,
      acrossNetworks,
      columnNetworks,
      depositNetworkId,
      heldSwapTokens,
      pendingSearch,
      withPayWithAccount,
      withVerifiedBalance,
      checkRiskToken,
      externalOwner,
      intl,
      navigation,
      onSelect,
      screenNavigation,
      useDesktopTokenSelector,
    ],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: ITokenItem; index: number }) => {
      const raw = getRawToken(item);
      const balanceBN = new BigNumber(raw.balanceParsed ?? 0);
      const fiatValueBN = new BigNumber(raw.fiatValue ?? 0);
      const contractAddressDisplay = md
        ? accountUtils.shortenAddress({ address: raw.contractAddress })
        : raw.contractAddress;
      // The token paying now: the row lit and checked, as the Deposit
      // picker marks its pick
      const isSelected = isPayWithTokenSelected({
        token: raw,
        selectedToken:
          selectedToken && selectedPayWithAccountId
            ? { ...selectedToken, payWithAccountId: selectedPayWithAccountId }
            : selectedToken,
        acrossNetworks,
      });
      // The phone's search results keep the list's own rows (P452): the
      // token's name, where Swap's search shows its contract
      const showsContract = Boolean(keyword) && !isPhoneDesign;
      const tokenItem: ITokenListItemProps = {
        isSearch: showsContract,
        tokenImageSrc: raw.logoURI,
        tokenName:
          isAllNetworksView && raw.isNative
            ? (raw.payerLabel ?? raw.name)
            : raw.name,
        tokenSymbol: raw.symbol,
        networkImageSrc: raw.networkLogoURI,
        tokenContrastAddress: showsContract
          ? contractAddressDisplay
          : undefined,
        balance: !balanceBN.isZero() ? raw.balanceParsed : undefined,
        valueProps:
          raw.fiatValue && !fiatValueBN.isZero()
            ? {
                value: raw.fiatValue,
                currency: settingsPersist.currencyInfo.symbol,
              }
            : undefined,
        onPress: () => void handleSelectToken(raw),
        titleMatchStr:
          'item' in item
            ? item.matches?.find((match) => match.key === 'symbol')
            : undefined,
      };
      const menuItems: IActionListItemProps[] = [
        {
          icon: 'Copy3Outline',
          label: intl.formatMessage({
            id: ETranslations.global_copy_token_contract,
          }),
          onPress: () => {
            copyText(raw.contractAddress);
          },
          disabled: raw.isNative,
        },
        {
          icon: 'OpenOutline',
          label: intl.formatMessage({
            id: ETranslations.swap_token_selector_contract_info,
          }),
          onPress: openTokenInExplorer(raw),
          disabled: raw.isNative,
        },
      ];
      // On the phone only a token with one contract has the menu (P451). Its
      // button is a real 44 pt square on every platform: a halo pulled back
      // with a negative margin would reach past the row, where Android takes
      // no touch
      const hasTokenMenu = !raw.isNative && Boolean(raw.contractAddress);
      const phoneTrailing = isPhoneDesign ? (
        <XStack alignSelf="center" alignItems="center" gap="$3">
          {/* As drawn, the check takes room on the picked row only */}
          {isSelected ? (
            <Icon
              name="CheckLargeOutline"
              size="$5"
              color="$iconSuccess"
              flexShrink={0}
            />
          ) : null}
          {hasTokenMenu ? (
            <ActionList
              title={tokenItem.tokenSymbol ?? ''}
              renderTrigger={
                <ListItem.IconButton
                  testID="earn-pay-with-token-menu"
                  icon="DotVerSolid"
                  variant="tertiary"
                  p="$2.5"
                  m="$0"
                  aria-label={intl.formatMessage({
                    id: ETranslations.more_options,
                  })}
                />
              }
              items={menuItems}
            />
          ) : (
            // The menu's place, so the figures line up
            <Stack w="$11" flexShrink={0} />
          )}
        </XStack>
      ) : undefined;
      return (
        <PickerRow fadesIn={rowsFadeInRef.current}>
          {searchTitle && index === 0 ? (
            <SizableText
              size="$bodyMd"
              color="$textSubdued"
              px="$5"
              pt="$3"
              pb="$1"
            >
              {searchTitle}
            </SizableText>
          ) : null}
          {alertIndex === index ? (
            <Stack pt="$3" pb="$2" mx="$0">
              <Notice
                fullBleed
                type="default"
                title={intl.formatMessage({
                  id: ETranslations.token_selector_unverified_token_warning,
                })}
                icon="InfoCircleOutline"
              />
            </Stack>
          ) : null}
          <TokenListItem
            {...tokenItem}
            // The menu's dots end 20 px in, as the page's other edges do
            {...(isPhoneDesign ? { pr: '$0.5' } : {})}
            {...(isSelected ? { bg: '$bgHover' } : undefined)}
            aria-selected={isSelected}
            moreComponent={
              phoneTrailing ?? (
                <XStack alignSelf="center" ai="center" gap="$1">
                  {/* Its place kept on every row, so the figures line up */}
                  {isSelected ? (
                    <Icon
                      name="CheckLargeOutline"
                      size="$5"
                      color="$iconSuccess"
                      flexShrink={0}
                    />
                  ) : (
                    <Stack w="$5" h="$5" flexShrink={0} />
                  )}
                  <ActionList
                    title={tokenItem.tokenSymbol ?? ''}
                    disabled={raw.isNative}
                    renderTrigger={
                      <ListItem.IconButton
                        icon="DotVerSolid"
                        variant="tertiary"
                      />
                    }
                    items={menuItems}
                  />
                </XStack>
              )
            }
          />
        </PickerRow>
      );
    },
    [
      acrossNetworks,
      alertIndex,
      copyText,
      handleSelectToken,
      intl,
      isAllNetworksView,
      isPhoneDesign,
      keyword,
      selectedPayWithAccountId,
      md,
      searchTitle,
      selectedToken,
      settingsPersist.currencyInfo.symbol,
    ],
  );
  // The phone's row of networks, as Swap's: the ones the wallet holds most
  // on first, the rest in the chain selector
  const openChainSelector = useConfigurableChainSelector();
  const toggleNetworks = useMemo(() => {
    if (!acrossNetworks) {
      return NO_NETWORKS;
    }
    const heldIds = assetNetworks.map((item) => item.network.networkId);
    const held = heldIds.flatMap((id) => {
      const found = columnNetworks.find((item) => item.networkId === id);
      return found ? [found] : [];
    });
    const rest = columnNetworks.filter(
      (item) => !heldIds.includes(item.networkId),
    );
    return [...(allNetwork ? [allNetwork] : []), ...held, ...rest];
  }, [acrossNetworks, allNetwork, assetNetworks, columnNetworks]);
  const selectedListNetwork = isAllNetworksView
    ? allNetwork
    : (columnNetworks.find((item) => item.networkId === networkId) ?? network);
  const handleMoreNetworks = useCallback(() => {
    openChainSelector({
      defaultNetworkId: isAllNetworksView ? undefined : networkId,
      networkIds: columnNetworks.map((item) => item.networkId),
      grouped: false,
      onSelect: (picked) => {
        const found = picked
          ? columnNetworks.find((item) => item.networkId === picked.id)
          : undefined;
        if (found) {
          handleSelectNetwork(found);
        }
      },
    });
  }, [
    columnNetworks,
    handleSelectNetwork,
    isAllNetworksView,
    networkId,
    openChainSelector,
  ]);

  // All Networks lists the wallet's tokens on every network: no one network
  // to name
  const emptyNetworkName = isAllNetworksView
    ? undefined
    : (selectedListNetwork?.name ?? network?.name);
  const tokenListEmptyComponent = useMemo(() => {
    if (hasAddressError) {
      return (
        <EarnAccountMarketsError
          testID="earn-pay-with-address-retry"
          onRetry={() => retryAccount({ alwaysSetState: true })}
        />
      );
    }
    if (hasTokenReadError) {
      return (
        <EarnAccountMarketsError
          testID="earn-pay-with-tokens-retry"
          onRetry={async () => {
            await Promise.all([
              retryTokens({ alwaysSetState: true }),
              retryHeldDeFi({ alwaysSetState: true }),
            ]);
          }}
        />
      );
    }
    if (listLoading) {
      return <SwapTokenSelectListSkeleton />;
    }
    if (lookupContractAddress && lookupSuggestions.length) {
      return (
        <SwapTokenContractLookupSuggestions
          contractAddress={lookupContractAddress}
          suggestions={lookupSuggestions}
          onLookUp={(id) => void lookUpByContract(id)}
          {...(useDesktopTokenSelector
            ? {
                captionProps: { size: '$bodyMdMedium' },
                rowProps: { mx: '$4', px: '$1' },
              }
            : undefined)}
        />
      );
    }
    if (isPhoneDesign) {
      // A pasted address that is no token here names the network the list
      // looked on (P454): the list is that network's, and an address of
      // another network is the usual miss. Anything else found no token
      // (P453)
      return (
        <PickerSearchEmpty
          title={
            emptyNetworkName && isTokenContractAddressKeywords(keyword)
              ? intl.formatMessage(
                  {
                    id: ETranslations.token_selector_no_match_on_network__desc,
                  },
                  { network: emptyNetworkName },
                )
              : intl.formatMessage({ id: ETranslations.empty_no_tokens_found })
          }
        />
      );
    }
    return (
      <Empty
        illustration="TwoBlocks"
        title={intl.formatMessage({ id: ETranslations.global_no_results })}
        description={intl.formatMessage({
          id: ETranslations.token_no_search_results_desc,
        })}
      />
    );
  }, [
    emptyNetworkName,
    hasAddressError,
    hasTokenReadError,
    intl,
    isPhoneDesign,
    keyword,
    listLoading,
    retryAccount,
    retryHeldDeFi,
    retryTokens,
    lookUpByContract,
    lookupContractAddress,
    lookupSuggestions,
    useDesktopTokenSelector,
  ]);

  // The same word in every selector, the phone's too (P452)
  const searchPlaceholder = intl.formatMessage({
    id:
      useDesktopTokenSelector || isPhoneDesign
        ? ETranslations.global_search
        : ETranslations.token_selector_search_placeholder,
  });
  let networkListPlaceholder: ReactElement | undefined;
  if (useDesktopTokenSelector && acrossNetworks && !allNetwork) {
    networkListPlaceholder =
      isLoadingNetworks === false ? (
        <EarnAccountMarketsError
          testID="earn-pay-with-networks-retry"
          onRetry={() => retryNetworks({ alwaysSetState: true })}
        />
      ) : (
        <SwapTokenSelectListSkeleton />
      );
  }

  if (externalOwner && !isCapturedOwnerCurrent) {
    return (
      <Page safeAreaEnabled={false}>
        <Page.Header title={earnCopy.payWith} />
        <Page.Body>
          <YStack p="$5" gap="$3">
            <SizableText color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_failed })}
            </SizableText>
            <Button
              testID="earn-pay-with-owner-back"
              onPress={() => navigation.popStack()}
            >
              {intl.formatMessage({ id: ETranslations.global_back })}
            </Button>
          </YStack>
        </Page.Body>
      </Page>
    );
  }
  return (
    <Page safeAreaEnabled={false}>
      <Page.Header
        // Named for what it picks, as the Deposit picker is (demo 10-29)
        title={earnCopy.payWith}
        {...(useDesktopTokenSelector
          ? getEarnPayWithPickerModalSize(route.params)
          : {})}
        {...(!useDesktopTokenSelector
          ? {
              headerSearchBarOptions: {
                placeholder: searchPlaceholder,
                onChangeText: ({ nativeEvent }) => {
                  setSearchInput(nativeEvent.text);
                },
                searchBarInputValue: searchInput,
                ...(searchInput.length === 0 && !platformEnv.isExtension
                  ? {
                      addOns: [
                        {
                          iconName: 'ClipboardOutline' as const,
                          onPress: handlePaste,
                        },
                      ],
                    }
                  : {}),
              },
            }
          : {})}
      />
      <Page.Body>
        {useDesktopTokenSelector && network ? (
          <SwapTokenSelectorDesktop
            sessionScopeKey={selectorScopeKey}
            networksReady={!acrossNetworks || Boolean(allNetwork)}
            hideNetworkColumn={!acrossNetworks}
            networkListPlaceholder={networkListPlaceholder}
            allNetwork={(acrossNetworks && allNetwork) || network}
            networks={acrossNetworks ? columnNetworks : NO_NETWORKS}
            selectedNetwork={
              acrossNetworks ? (selectedListNetwork ?? network) : network
            }
            assetNetworks={assetNetworks}
            disableNetworks={NO_NETWORK_IDS}
            tokenSearchValue={searchInput}
            rowSearchKeyword={rowSearchKeyword}
            allNetworksLabel={allNetworksLabel}
            sameChainLabel=""
            onTokenSearchChange={setSearchInput}
            onSelectNetwork={acrossNetworks ? handleSelectNetwork : noop}
            onDisableNetworksClick={noop}
            onSelectToken={handleSelectToken}
            nativeListRef={nativeListRef}
            favorites={acrossNetworks ? favorites : undefined}
            walletTokens={heldSwapTokens}
            onSearchEmptyFavorites={handleSelectNetwork}
            popularTokens={popularTokens}
            showPopularTokens={showPopularTokens}
            enablePopularTokenKeyboard
            showLpTokenFilterSwitch={showLpTokenFilterSwitch}
            showLpTokensOnly={showLpTokensOnly}
            onLpTokenFilterChange={handleLpTokenFilterChange}
            tokens={displayTokens}
            warningIndex={alertIndex}
            otherNetworkStartIndex={otherNetworkStartIndex}
            searchSectionTitles={
              searchTitle
                ? {
                    selectedNetwork: searchTitle,
                    otherNetworks: intl.formatMessage({
                      id: ETranslations.title_tokens_on_other,
                    }),
                  }
                : undefined
            }
            currencySymbol={settingsPersist.currencyInfo.symbol}
            tokenListEmptyComponent={tokenListEmptyComponent}
          />
        ) : null}
        {!useDesktopTokenSelector ? (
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
                <SizableText size="$bodyMd" numberOfLines={1} lineHeight={32}>
                  {selectedListNetwork?.name ?? network?.name}
                </SizableText>
              </XStack>
              {showLpTokenFilterSwitch && !isAllNetworksView ? (
                <TokenSelectorLpTokenSwitch
                  value={showLpTokensOnly}
                  onChange={handleLpTokenFilterChange}
                />
              ) : null}
            </XStack>
            {acrossNetworks && toggleNetworks.length ? (
              <NetworkToggleGroup
                networks={toggleNetworks}
                maxVisibleNetworks={PHONE_VISIBLE_NETWORKS}
                selectedNetwork={selectedListNetwork}
                onSelectNetwork={handleSelectNetwork}
                onMoreNetwork={handleMoreNetworks}
                testIDPrefix="earn-pay-with-network"
              />
            ) : null}
            {/* Where Swap ends its header, under its network chips; the
              phone design keeps it in every state, a search's too */}
            {showPopularTokens || isPhoneDesign ? <Divider /> : null}
            <YStack flex={1}>
              <ListView
                useFlashList={platformEnv.isNative}
                ref={listViewRef}
                data={displayTokens}
                keyExtractor={acrossNetworks ? getPayWithTokenKey : undefined}
                renderItem={renderItem}
                estimatedItemSize={60}
                ListHeaderComponent={
                  showPopularTokens ? (
                    <YStack px="$5" pt="$3" gap="$2">
                      <SizableText size="$bodyMd" color="$textSubdued" pr="$2">
                        {intl.formatMessage({
                          id: ETranslations.swap_token_selector_popular_token,
                        })}
                      </SizableText>
                      <SwapPopularTokenGroup
                        onSelectToken={handleSelectToken}
                        tokens={popularTokens}
                      />
                    </YStack>
                  ) : null
                }
                ListFooterComponent={<Stack h={bottom || '$2'} />}
                ListEmptyComponent={tokenListEmptyComponent}
              />
            </YStack>
          </>
        ) : null}
      </Page.Body>
    </Page>
  );
}

export default EarnPayWithTokenSelectPage;
