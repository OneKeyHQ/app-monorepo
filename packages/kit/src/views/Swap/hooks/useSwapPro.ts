import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { NavigationContext } from '@react-navigation/core';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { useRouteIsFocused as useIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  getSwapDisplayAmount,
  getSwapRawInputAmount,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import type { IAccountSelectorSelectedAccount } from '@onekeyhq/kit-bg/src/dbs/simple/entity/SimpleDbEntityAccountSelector';
import { useCurrencyPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  ESwapProJumpTokenDirection,
  useSwapProJumpTokenAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/swap';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  checkWrappedTokenPair,
  equalTokenNoCaseSensitive,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type { INetworkAccount } from '@onekeyhq/shared/types/account';
import type { IMarketSearchV2Token } from '@onekeyhq/shared/types/market';
import type {
  IMarketBasicConfigNetwork,
  IMarketTokenListItem,
} from '@onekeyhq/shared/types/marketV2';
import {
  SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS,
  swapDefaultSetTokens,
  wrappedTokens,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapInitParams,
  ISwapNetwork,
  ISwapToken,
  ISwapTokenBase,
} from '@onekeyhq/shared/types/swap/types';
import {
  ESwapDirectionType,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useCurrency } from '../../../components/Currency';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  useAccountSelectorStorageInitDoneAtom,
  useActiveAccount,
  useSelectedAccount,
} from '../../../states/jotai/contexts/accountSelector';
import { useAccountSelectorActions } from '../../../states/jotai/contexts/accountSelector/actions';
import { ACTIVE_ACCOUNT_RELOAD_SELECTION_FIELDS } from '../../../states/jotai/contexts/accountSelector/selectedAccountCompare';
import {
  buildSwapProPositionsOwnerKey,
  swapProSelectTokenAtom,
  swapTypeSwitchAtom,
  useSwapActions,
  useSwapContextData,
  useSwapFromTokenAmountAtom,
  useSwapLimitPriceFromAmountAtom,
  useSwapLimitPriceToAmountAtom,
  useSwapLimitPriceUseRateAtom,
  useSwapNetworkConfigStatusAtom,
  useSwapProDirectionAtom,
  useSwapProErrorAlertAtom,
  useSwapProInputAmountAtom,
  useSwapProPositionsRuntimeDataAtom,
  useSwapProSelectTokenAtom,
  useSwapProSellToTokenAtom,
  useSwapProTokenBalanceLoadingAtom,
  useSwapProTokenMarketDetailInfoAtom,
  useSwapProTokenSupportLimitAtom,
  useSwapProTradeTypeAtom,
  useSwapProUseSelectBuyTokenAtom,
  useSwapQuoteCurrentSelectAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapToTokenAmountAtom,
  useSwapTypeSwitchAtom,
} from '../../../states/jotai/contexts/swap';
import { useMarketBasicConfig } from '../../Market/hooks';
import { useSpeedSwapInit } from '../../Market/MarketDetailV2/components/SwapPanel/hooks/useSpeedSwapInit';
import { ESwapDirection } from '../../Market/MarketDetailV2/components/SwapPanel/hooks/useTradeType';
import {
  type ESwapProAccountStatus,
  ESwapProErrorAlertAction,
  buildSwapProAccountScope,
  getSwapProAccountForCurrentScope,
  getSwapProErrorAlertAction,
  getSwapProPositionsAccountScope,
  resolveSwapProAccountIdentity,
  resolveSwapProAccountStatus,
  shouldSyncSwapProAccountNetwork,
} from '../utils/swapProAccountUtils';
import { isSwapProPositionsAccountMatch } from '../utils/swapProPositionsCacheUtils';
import { buildSwapProPositionsNetworkIdsKey } from '../utils/swapProPositionsKeyUtils';
import { loadSwapProPositions } from '../utils/swapProPositionsLoader';
import {
  SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK,
  getSwapAnalyticsTokenListType,
  getSwapAnalyticsTokenRole,
} from '../utils/swapStockAnalytics';
import {
  filterSwapProCounterpartyTokens,
  getSwapProDefaultTokens,
  isSwapProModeActive,
} from '../utils/swapTypeUtils';
import { isTradePositionVisible } from '../utils/tradePositionUtils';

import { backfillSwapProTokenStockIdentity } from './swapStockChannelUtils';
import { useSwapSlippagePercentageModeInfo } from './useSwapState';

type ISwapProSearchTokenListItem = IMarketSearchV2Token & {
  networkLogoURI: string;
};

const SWAP_PRO_SEARCH_RESULTS_REFRESH_INTERVAL = timerUtils.getTimeDurationMs({
  seconds: 15,
});
const swapProAccountCache = new LRUCache<string, INetworkAccount>({ max: 20 });
const swapProSearchTokenCache = new LRUCache<
  string,
  ISwapProSearchTokenListItem[]
>({ max: 30 });
const EMPTY_SWAP_PRO_SEARCH_TOKEN_LIST: ISwapProSearchTokenListItem[] = [];

export function isSwapProTokenBalanceRequestCurrent({
  requestId,
  currentRequestId,
  requestedAccountId,
  requestedAccountAddress,
  requestedToken,
  currentAccountId,
  currentAccountAddress,
  currentToken,
}: {
  requestId: number;
  currentRequestId: number;
  requestedAccountId: string;
  requestedAccountAddress: string;
  requestedToken: ISwapToken | undefined;
  currentAccountId: string | undefined;
  currentAccountAddress: string | undefined;
  currentToken: ISwapToken | undefined;
}) {
  return (
    requestId === currentRequestId &&
    requestedAccountId === currentAccountId &&
    requestedAccountAddress === currentAccountAddress &&
    equalTokenNoCaseSensitive({
      token1: requestedToken,
      token2: currentToken,
    })
  );
}

export function useSwapProInit() {
  const [, setSwapSwitchType] = useSwapTypeSwitchAtom();
  const [, setSwapProDirection] = useSwapProDirectionAtom();
  const { basicConfig, networkList } = useMarketBasicConfig();
  const { initializeSwapProSelectToken, selectFromToken, selectToToken } =
    useSwapActions().current;
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProJumpToken, setSwapProJumpToken] = useSwapProJumpTokenAtom();
  const swapSwitchProToken = useCallback(
    (payload: { token: ISwapToken }) => {
      setSwapSwitchType(ESwapTabSwitchType.LIMIT);
      void initializeSwapProSelectToken(payload.token);
    },
    [initializeSwapProSelectToken, setSwapSwitchType],
  );
  const swapProSelectTokenRef = useRef<ISwapToken | undefined>(
    swapProSelectToken,
  );
  if (swapProSelectTokenRef.current !== swapProSelectToken) {
    swapProSelectTokenRef.current = swapProSelectToken;
  }
  const swapProJumpTokenRef = useRef<ISwapToken | undefined>(
    swapProJumpToken?.token,
  );
  if (swapProJumpTokenRef.current !== swapProJumpToken?.token) {
    swapProJumpTokenRef.current = swapProJumpToken?.token;
  }
  useEffect(() => {
    if (swapProJumpToken.token) {
      const jumpToken = swapProJumpToken.token;
      const isSell =
        swapProJumpToken.direction === ESwapProJumpTokenDirection.SELL;
      swapSwitchProToken({ token: jumpToken });
      setSwapProDirection(isSell ? ESwapDirection.SELL : ESwapDirection.BUY);
      if (
        !isSwapProModeActive(ESwapTabSwitchType.LIMIT, platformEnv.isNative)
      ) {
        const preset = swapDefaultSetTokens[jumpToken.networkId];
        const counterpart = [
          preset?.limitToToken,
          preset?.toToken,
          preset?.limitFromToken,
          preset?.fromToken,
        ].find((item): item is ISwapToken =>
          Boolean(
            item &&
            !item.isNative &&
            !equalTokenNoCaseSensitive({ token1: item, token2: jumpToken }),
          ),
        );
        const nextFrom = isSell ? jumpToken : counterpart;
        const nextTo = isSell ? counterpart : jumpToken;
        if (nextFrom) {
          void selectFromToken(nextFrom, false, Boolean(nextTo), true);
        }
        if (nextTo) {
          void selectToToken(nextTo, true, true);
        }
      }
      setSwapProJumpToken({
        token: undefined,
        direction: ESwapProJumpTokenDirection.BUY,
        marketPresetToken: undefined,
      });
    }
  }, [
    swapProJumpToken,
    swapSwitchProToken,
    setSwapProJumpToken,
    setSwapProDirection,
    selectFromToken,
    selectToToken,
  ]);
  return {
    supportNetworksReady: Boolean(basicConfig),
    networkList,
  };
}

export function useSwapProInputToken() {
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProUseSelectBuyTokenAtom] = useSwapProUseSelectBuyTokenAtom();
  const inputToken = useMemo(() => {
    if (swapProDirection === ESwapDirection.BUY) {
      return swapProUseSelectBuyTokenAtom;
    }
    return swapProSelectToken;
  }, [swapProDirection, swapProUseSelectBuyTokenAtom, swapProSelectToken]);
  return inputToken;
}

export function useSwapProToToken() {
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProSellToTokenAtom] = useSwapProSellToTokenAtom();
  const toToken = useMemo(() => {
    if (swapProDirection === ESwapDirection.BUY) {
      return swapProSelectToken;
    }
    return swapProSellToTokenAtom;
  }, [swapProDirection, swapProSellToTokenAtom, swapProSelectToken]);
  return toToken;
}

function getSwapProNetworkSyncSelectionKey(
  selectedAccount: IAccountSelectorSelectedAccount,
) {
  return JSON.stringify(
    ACTIVE_ACCOUNT_RELOAD_SELECTION_FIELDS.map(
      (field) => selectedAccount[field],
    ),
  );
}

export function useSwapProAccount({
  syncAccountNetwork = false,
}: { syncAccountNetwork?: boolean } = {}) {
  const isFocused = useIsFocused();
  const navigation = useContext(NavigationContext);
  const { store: swapStore } = useSwapContextData();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const [isAccountSelectorStorageInitDone] =
    useAccountSelectorStorageInitDoneAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const inputToken = useSwapProInputToken();
  const [selectMarketToken] = useSwapProSelectTokenAtom();
  const { getSelectedAccount, updateSelectedAccountNetwork } =
    useAccountSelectorActions().current;
  const targetNetworkId =
    inputToken?.networkId ?? selectMarketToken?.networkId ?? '';
  const accountNetworkSyncTargetId = selectMarketToken?.networkId ?? '';
  const { indexedAccountId, accountId } = resolveSwapProAccountIdentity({
    isAccountSelectorStorageInitDone,
    selectedNetworkId: selectedAccount.networkId,
    selectedWalletId: selectedAccount.walletId,
    selectedFocusedWallet: selectedAccount.focusedWallet,
    selectedIndexedAccountId: selectedAccount.indexedAccountId,
    selectedAccountId: selectedAccount.othersWalletAccountId,
    activeIndexedAccountId: activeAccount?.indexedAccount?.id,
    activeAccountId: activeAccount?.account?.id ?? activeAccount?.dbAccount?.id,
  });
  const hasConnectedAccount = Boolean(indexedAccountId || accountId);
  const accountIdentityScope = buildSwapProAccountScope({
    targetNetworkId,
    indexedAccountId,
    accountId,
  });
  const selectedDeriveType =
    indexedAccountId && selectedAccount.networkId === targetNetworkId
      ? selectedAccount.deriveType
      : undefined;
  const knownAccountDeriveType = indexedAccountId
    ? selectedDeriveType
    : 'default';
  const knownAccountScope =
    accountIdentityScope && knownAccountDeriveType
      ? `${accountIdentityScope}|${knownAccountDeriveType}`
      : '';
  const accountRequestScope =
    knownAccountScope ||
    (accountIdentityScope ? `${accountIdentityScope}|network-default` : '');
  const shouldResolveAccount = Boolean(accountRequestScope && targetNetworkId);
  const cachedNetAccount = knownAccountScope
    ? swapProAccountCache.get(knownAccountScope)
    : undefined;
  const netAccountStateRes = usePromiseResult<{
    requestScope: string;
    scope: string;
    account: INetworkAccount | undefined;
  }>(
    async () => {
      if (!shouldResolveAccount) {
        return {
          requestScope: '',
          scope: '',
          account: undefined,
        };
      }
      let resolvedAccountScope = '';
      try {
        const accountDeriveType =
          knownAccountDeriveType ??
          (await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
            {
              networkId: targetNetworkId,
            },
          ));
        resolvedAccountScope = `${accountIdentityScope}|${
          indexedAccountId ? (accountDeriveType ?? 'default') : 'default'
        }`;
        const account =
          await backgroundApiProxy.serviceAccount.getNetworkAccount({
            accountId,
            indexedAccountId: indexedAccountId ?? '',
            networkId: targetNetworkId,
            deriveType: accountDeriveType ?? 'default',
          });
        if (account) {
          swapProAccountCache.set(resolvedAccountScope, account);
        }
        return {
          requestScope: accountRequestScope,
          scope: resolvedAccountScope,
          account,
        };
      } catch (_e) {
        const cachedAccount = resolvedAccountScope
          ? swapProAccountCache.get(resolvedAccountScope)
          : undefined;
        return {
          requestScope: accountRequestScope,
          scope: resolvedAccountScope,
          account: cachedAccount,
        };
      }
    },
    [
      accountId,
      accountIdentityScope,
      accountRequestScope,
      indexedAccountId,
      knownAccountDeriveType,
      shouldResolveAccount,
      targetNetworkId,
    ],
    {
      initResult: {
        requestScope: cachedNetAccount ? accountRequestScope : '',
        scope: cachedNetAccount ? knownAccountScope : '',
        account: cachedNetAccount,
      },
    },
  );
  const isResolvedAccountScopeCurrent =
    netAccountStateRes.result.requestScope === accountRequestScope ||
    Boolean(
      knownAccountScope &&
      netAccountStateRes.result.scope === knownAccountScope,
    );
  const resolvedAccountScope = isResolvedAccountScopeCurrent
    ? netAccountStateRes.result.scope
    : '';
  const accountScope = knownAccountScope || resolvedAccountScope;

  const accountStatus = resolveSwapProAccountStatus({
    hasConnectedAccount,
    accountScope,
    resolvedAccountScope,
    accountAddress: netAccountStateRes.result.account?.addressDetail.address,
  });
  const accountForCurrentScope = getSwapProAccountForCurrentScope({
    accountScope,
    resolvedAccountScope,
    account: netAccountStateRes.result.account,
  });
  const isSwapProActive = Boolean(
    syncAccountNetwork &&
    platformEnv.isNative &&
    swapTypeSwitch === ESwapTabSwitchType.LIMIT,
  );
  const hasIndexedAccount = Boolean(indexedAccountId);
  const isSingletonAccountReady = Boolean(
    !hasIndexedAccount &&
    accountId &&
    activeAccount.ready &&
    activeAccount.dbAccount?.id === accountId,
  );
  const isSingletonAccountCompatible = Boolean(
    isSingletonAccountReady &&
    activeAccount.dbAccount &&
    accountNetworkSyncTargetId &&
    accountUtils.isAccountCompatibleWithNetwork({
      account: activeAccount.dbAccount,
      networkId: accountNetworkSyncTargetId,
    }),
  );
  const shouldSyncAccountNetwork = shouldSyncSwapProAccountNetwork({
    isFocused,
    isSwapProActive,
    targetNetworkId: accountNetworkSyncTargetId,
    currentNetworkId: selectedAccount.networkId ?? activeAccount?.network?.id,
    hasConnectedAccount,
    hasIndexedAccount,
    isSingletonAccountReady,
    isSingletonAccountCompatible,
  });
  const accountNetworkSyncSelectionKey = shouldSyncAccountNetwork
    ? getSwapProNetworkSyncSelectionKey(selectedAccount)
    : undefined;

  useLayoutEffect(() => {
    if (
      accountNetworkSyncSelectionKey === undefined ||
      !swapStore ||
      !navigation
    ) {
      return;
    }
    const typeAtom = swapTypeSwitchAtom();
    const targetAtom = swapProSelectTokenAtom();
    const isProTargetCurrent = () =>
      swapStore.get(typeAtom) === ESwapTabSwitchType.LIMIT &&
      swapStore.get(targetAtom)?.networkId === accountNetworkSyncTargetId;
    const ownsNetworkSync = () =>
      navigation.isFocused() &&
      isProTargetCurrent() &&
      getSwapProNetworkSyncSelectionKey(getSelectedAccount({ num: 0 })) ===
        accountNetworkSyncSelectionKey;
    if (!ownsNetworkSync()) return;

    let active = true;
    const invalidate = () => {
      active = false;
    };
    const invalidateIfOwnerChanged = () => {
      if (!isProTargetCurrent()) invalidate();
    };
    // Apply ownership changes even while React is still rendering the next tab.
    const removeListeners = [
      navigation.addListener('blur', invalidate),
      swapStore.sub(typeAtom, invalidateIfOwnerChanged),
      swapStore.sub(targetAtom, invalidateIfOwnerChanged),
    ];
    const dispose = () => {
      invalidate();
      removeListeners.splice(0).forEach((unsubscribe) => unsubscribe());
    };
    void updateSelectedAccountNetwork({
      num: 0,
      networkId: accountNetworkSyncTargetId,
      reason: 'swapProNetworkSync',
      shouldCommit: () => active && ownsNetworkSync(),
    }).finally(dispose);
    return dispose;
  }, [
    accountNetworkSyncSelectionKey,
    accountNetworkSyncTargetId,
    getSelectedAccount,
    navigation,
    swapStore,
    updateSelectedAccountNetwork,
  ]);

  return {
    ...netAccountStateRes,
    result: accountForCurrentScope,
    accountScope,
    accountStatus,
    hasConnectedAccount,
    indexedAccountId,
    accountId,
  };
}

export function useSwapTokenPairBalanceSyncForPosition() {
  const { updateSwapProPositionTokenBalances } = useSwapActions().current;
  const syncTokensToPosition = useCallback(
    async (
      tokens: ISwapToken[],
      positionOwnerKey: string,
      positionAccountIdentity: {
        indexedAccountId?: string;
        accountId?: string;
      },
      currencyId: string,
    ) => {
      if (
        tokens.length === 0 ||
        !positionOwnerKey ||
        !currencyId ||
        (!positionAccountIdentity.indexedAccountId &&
          !positionAccountIdentity.accountId)
      ) {
        return;
      }
      const requests: Promise<ISwapToken | undefined>[] = tokens.map(
        async (token) => {
          const defaultDeriveType =
            await backgroundApiProxy.serviceNetwork.getGlobalDeriveTypeOfNetwork(
              {
                networkId: token.networkId ?? '',
              },
            );
          const res = await backgroundApiProxy.serviceAccount.getNetworkAccount(
            {
              accountId: positionAccountIdentity.indexedAccountId
                ? undefined
                : positionAccountIdentity.accountId,
              indexedAccountId: positionAccountIdentity.indexedAccountId ?? '',
              networkId: token.networkId ?? '',
              deriveType: defaultDeriveType ?? 'default',
            },
          );
          const balanceTokenInfo =
            await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: token.networkId ?? '',
              contractAddress: token.contractAddress,
              accountAddress: res.addressDetail.address,
              accountId: res.id ?? '',
              currency: currencyId,
            });
          const tokenDetail = balanceTokenInfo?.[0];
          return tokenDetail
            ? {
                ...tokenDetail,
                isStock: token.isStock,
                stock: token.stock,
              }
            : undefined;
        },
      );
      const results = await Promise.all(requests);
      const validResults = results.filter((token): token is ISwapToken =>
        Boolean(token),
      );
      if (validResults.length > 0) {
        updateSwapProPositionTokenBalances({
          positionOwnerKey,
          tokens: validResults,
        });
      }
    },
    [updateSwapProPositionTokenBalances],
  );

  return {
    syncTokensToPosition,
  };
}

export function useSwapProTokenInfoSync() {
  const [balanceLoading] = useSwapProTokenBalanceLoadingAtom();
  const {
    beginSwapProTokenBalanceRequest,
    finishSwapProTokenBalanceRequest,
    invalidateSwapProTokenBalanceRequest,
    isSwapProTokenBalanceRequestLatest,
    syncSwapProReceiveTokenDetail,
  } = useSwapActions().current;
  const [swapProSelectToken, setSwapProSelectToken] =
    useSwapProSelectTokenAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProUseSelectBuyToken, setSwapProUseSelectBuyTokenAtom] =
    useSwapProUseSelectBuyTokenAtom();
  const netAccountRes = useSwapProAccount();
  const inputToken = useSwapProInputToken();
  const tokenInfoSyncIdentityRef = useRef({
    accountId: netAccountRes.result?.id,
    accountAddress: netAccountRes.result?.addressDetail.address,
    inputToken,
    swapProDirection,
    swapProSelectToken,
    swapProUseSelectBuyToken,
  });
  tokenInfoSyncIdentityRef.current = {
    accountId: netAccountRes.result?.id,
    accountAddress: netAccountRes.result?.addressDetail.address,
    inputToken,
    swapProDirection,
    swapProSelectToken,
    swapProUseSelectBuyToken,
  };
  const tokenInfoSyncRequestIdRef = useRef(0);
  const activeStoreRequestIdRef = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      // Atom setters outlive this hook, so unmount must invalidate old responses.
      tokenInfoSyncRequestIdRef.current += 1;
      if (activeStoreRequestIdRef.current !== undefined) {
        invalidateSwapProTokenBalanceRequest(activeStoreRequestIdRef.current);
      }
    },
    [invalidateSwapProTokenBalanceRequest],
  );

  const syncInputTokenBalance = useCallback(async () => {
    const requestId = tokenInfoSyncRequestIdRef.current + 1;
    tokenInfoSyncRequestIdRef.current = requestId;
    const requestIdentity = tokenInfoSyncIdentityRef.current;
    if (
      !requestIdentity.inputToken?.networkId ||
      !requestIdentity.accountAddress ||
      !requestIdentity.accountId
    ) {
      if (activeStoreRequestIdRef.current !== undefined) {
        invalidateSwapProTokenBalanceRequest(activeStoreRequestIdRef.current);
        activeStoreRequestIdRef.current = undefined;
      }
      return;
    }
    const storeRequestId = beginSwapProTokenBalanceRequest();
    activeStoreRequestIdRef.current = storeRequestId;
    const requestedAccountId = requestIdentity.accountId;
    const requestedAccountAddress = requestIdentity.accountAddress;
    const requestedInputToken = requestIdentity.inputToken;
    const requestedDirection = requestIdentity.swapProDirection;
    const isRequestCurrent = (currentToken: ISwapToken | undefined) =>
      isSwapProTokenBalanceRequestLatest(storeRequestId) &&
      requestedDirection ===
        tokenInfoSyncIdentityRef.current.swapProDirection &&
      isSwapProTokenBalanceRequestCurrent({
        requestId,
        currentRequestId: tokenInfoSyncRequestIdRef.current,
        requestedAccountId,
        requestedAccountAddress,
        requestedToken: requestedInputToken,
        currentAccountId: tokenInfoSyncIdentityRef.current.accountId,
        currentAccountAddress: tokenInfoSyncIdentityRef.current.accountAddress,
        currentToken,
      });
    try {
      const balanceTokenInfo =
        await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
          networkId: requestedInputToken.networkId,
          contractAddress: requestedInputToken.contractAddress ?? '',
          accountAddress: requestedAccountAddress,
          accountId: requestedAccountId,
          currency: 'usd',
          ...(requestedInputToken.balanceMultiplier
            ? { balanceMultiplier: requestedInputToken.balanceMultiplier }
            : {}),
        });
      const balanceTokenDetail = balanceTokenInfo?.[0];
      const currentInputToken =
        requestedDirection === ESwapDirection.BUY
          ? tokenInfoSyncIdentityRef.current.swapProUseSelectBuyToken
          : tokenInfoSyncIdentityRef.current.swapProSelectToken;
      if (
        balanceTokenDetail &&
        isRequestCurrent(currentInputToken) &&
        equalTokenNoCaseSensitive({
          token1: requestedInputToken,
          token2: balanceTokenDetail,
        })
      ) {
        if (requestedDirection === ESwapDirection.BUY) {
          setSwapProUseSelectBuyTokenAtom((prev) =>
            prev && isRequestCurrent(prev)
              ? {
                  ...prev,
                  isNative: balanceTokenDetail.isNative ?? false,
                  balanceParsed: balanceTokenDetail.balanceParsed ?? '',
                  balanceMultiplier:
                    balanceTokenDetail.balanceMultiplier ??
                    prev.balanceMultiplier,
                  price: balanceTokenDetail.price ?? '',
                  fiatValue: balanceTokenDetail.fiatValue ?? '',
                  accountAddress: requestedAccountAddress,
                }
              : prev,
          );
        } else {
          setSwapProSelectToken((prev) =>
            prev && isRequestCurrent(prev)
              ? {
                  ...prev,
                  isNative: balanceTokenDetail.isNative ?? false,
                  balanceParsed: balanceTokenDetail.balanceParsed ?? '',
                  balanceMultiplier:
                    balanceTokenDetail.balanceMultiplier ??
                    prev.balanceMultiplier,
                  price: balanceTokenDetail.price ?? '',
                  fiatValue: balanceTokenDetail.fiatValue ?? '',
                  accountAddress: requestedAccountAddress,
                }
              : prev,
          );
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      finishSwapProTokenBalanceRequest(storeRequestId);
      if (activeStoreRequestIdRef.current === storeRequestId) {
        activeStoreRequestIdRef.current = undefined;
      }
    }
  }, [
    beginSwapProTokenBalanceRequest,
    finishSwapProTokenBalanceRequest,
    invalidateSwapProTokenBalanceRequest,
    isSwapProTokenBalanceRequestLatest,
    setSwapProSelectToken,
    setSwapProUseSelectBuyTokenAtom,
  ]);
  const syncOrderTokenBalance = useCallback(
    async (currency = 'usd') => {
      const requestId = tokenInfoSyncRequestIdRef.current + 1;
      tokenInfoSyncRequestIdRef.current = requestId;
      const requestIdentity = tokenInfoSyncIdentityRef.current;
      if (
        !requestIdentity.inputToken?.networkId ||
        !requestIdentity.accountAddress ||
        !requestIdentity.accountId
      ) {
        if (activeStoreRequestIdRef.current !== undefined) {
          invalidateSwapProTokenBalanceRequest(activeStoreRequestIdRef.current);
          activeStoreRequestIdRef.current = undefined;
        }
        return;
      }
      const storeRequestId = beginSwapProTokenBalanceRequest();
      activeStoreRequestIdRef.current = storeRequestId;
      const requestedAccountId = requestIdentity.accountId;
      const requestedAccountAddress = requestIdentity.accountAddress;
      const requestedSwapProSelectToken = requestIdentity.swapProSelectToken;
      const requestedSwapProUseSelectBuyToken =
        requestIdentity.swapProUseSelectBuyToken;
      const isRequestCurrent = ({
        requestedToken,
        currentToken,
      }: {
        requestedToken: ISwapToken | undefined;
        currentToken: ISwapToken | undefined;
      }) =>
        isSwapProTokenBalanceRequestLatest(storeRequestId) &&
        isSwapProTokenBalanceRequestCurrent({
          requestId,
          currentRequestId: tokenInfoSyncRequestIdRef.current,
          requestedAccountId,
          requestedAccountAddress,
          requestedToken,
          currentAccountId: tokenInfoSyncIdentityRef.current.accountId,
          currentAccountAddress:
            tokenInfoSyncIdentityRef.current.accountAddress,
          currentToken,
        });
      try {
        const [swapProSelectTokenDetail, swapProUseSelectBuyTokenDetail] =
          await Promise.all([
            backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: requestedSwapProSelectToken?.networkId ?? '',
              contractAddress:
                requestedSwapProSelectToken?.contractAddress ?? '',
              accountAddress: requestedAccountAddress,
              accountId: requestedAccountId,
              currency,
              ...(requestedSwapProSelectToken?.balanceMultiplier
                ? {
                    balanceMultiplier:
                      requestedSwapProSelectToken.balanceMultiplier,
                  }
                : {}),
            }),
            backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
              networkId: requestedSwapProUseSelectBuyToken?.networkId ?? '',
              contractAddress:
                requestedSwapProUseSelectBuyToken?.contractAddress ?? '',
              accountAddress: requestedAccountAddress,
              accountId: requestedAccountId,
              currency,
              ...(requestedSwapProUseSelectBuyToken?.balanceMultiplier
                ? {
                    balanceMultiplier:
                      requestedSwapProUseSelectBuyToken.balanceMultiplier,
                  }
                : {}),
            }),
          ]);
        const currentSwapProSelectTokenDetail = isRequestCurrent({
          requestedToken: requestedSwapProSelectToken,
          currentToken: tokenInfoSyncIdentityRef.current.swapProSelectToken,
        })
          ? swapProSelectTokenDetail?.[0]
          : undefined;
        const currentSwapProUseSelectBuyTokenDetail = isRequestCurrent({
          requestedToken: requestedSwapProUseSelectBuyToken,
          currentToken:
            tokenInfoSyncIdentityRef.current.swapProUseSelectBuyToken,
        })
          ? swapProUseSelectBuyTokenDetail?.[0]
          : undefined;
        if (currentSwapProSelectTokenDetail) {
          setSwapProSelectToken((prev) =>
            prev &&
            isRequestCurrent({
              requestedToken: requestedSwapProSelectToken,
              currentToken: prev,
            })
              ? {
                  ...prev,
                  isNative: currentSwapProSelectTokenDetail.isNative ?? false,
                  balanceParsed:
                    currentSwapProSelectTokenDetail.balanceParsed ?? '',
                  balanceMultiplier:
                    currentSwapProSelectTokenDetail.balanceMultiplier ??
                    prev.balanceMultiplier,
                  price: currentSwapProSelectTokenDetail.price ?? '',
                  fiatValue: currentSwapProSelectTokenDetail.fiatValue ?? '',
                  accountAddress: requestedAccountAddress,
                }
              : prev,
          );
        }
        if (currentSwapProUseSelectBuyTokenDetail) {
          setSwapProUseSelectBuyTokenAtom((prev) =>
            prev &&
            isRequestCurrent({
              requestedToken: requestedSwapProUseSelectBuyToken,
              currentToken: prev,
            })
              ? {
                  ...prev,
                  isNative:
                    currentSwapProUseSelectBuyTokenDetail.isNative ?? false,
                  balanceParsed:
                    currentSwapProUseSelectBuyTokenDetail.balanceParsed ?? '',
                  balanceMultiplier:
                    currentSwapProUseSelectBuyTokenDetail.balanceMultiplier ??
                    prev.balanceMultiplier,
                  price: currentSwapProUseSelectBuyTokenDetail.price ?? '',
                  fiatValue:
                    currentSwapProUseSelectBuyTokenDetail.fiatValue ?? '',
                  accountAddress: requestedAccountAddress,
                }
              : prev,
          );
        }
        if (
          !currentSwapProSelectTokenDetail &&
          !currentSwapProUseSelectBuyTokenDetail
        ) {
          return;
        }
        return {
          swapProSelectTokenDetail: currentSwapProSelectTokenDetail,
          swapProUseSelectBuyTokenDetail: currentSwapProUseSelectBuyTokenDetail,
        };
      } catch (e) {
        console.error(e);
      } finally {
        finishSwapProTokenBalanceRequest(storeRequestId);
        if (activeStoreRequestIdRef.current === storeRequestId) {
          activeStoreRequestIdRef.current = undefined;
        }
      }
    },
    [
      beginSwapProTokenBalanceRequest,
      finishSwapProTokenBalanceRequest,
      invalidateSwapProTokenBalanceRequest,
      isSwapProTokenBalanceRequestLatest,
      setSwapProSelectToken,
      setSwapProUseSelectBuyTokenAtom,
    ],
  );

  return {
    syncOrderTokenBalance,
    syncInputTokenBalance,
    syncSwapProReceiveTokenDetail,
    balanceLoading,
    netAccountRes,
    indexedAccountId: netAccountRes.indexedAccountId,
    accountId: netAccountRes.accountId,
  };
}

export function isSwapProTradeStateOwner({
  isNative,
  swapTypeSwitch,
}: {
  isNative: boolean;
  swapTypeSwitch: ESwapTabSwitchType;
}) {
  return (
    swapTypeSwitch === ESwapTabSwitchType.STOCK ||
    (isNative && swapTypeSwitch === ESwapTabSwitchType.LIMIT)
  );
}

export function resolveLimitHistoryProPair<T extends ISwapTokenBase>({
  fromToken,
  toToken,
  defaultLimitTokens,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  defaultLimitTokens: T[];
}) {
  if (!fromToken || !toToken || fromToken.networkId !== toToken.networkId) {
    return undefined;
  }
  const findCandidate = (token: ISwapToken, isStockPair: boolean) =>
    filterSwapProCounterpartyTokens({
      tokens: defaultLimitTokens,
      isStockPair,
    }).find((candidate) =>
      equalTokenNoCaseSensitive({ token1: token, token2: candidate }),
    );
  const fromPayToken = findCandidate(fromToken, !!toToken.isStock);
  const toPayToken = findCandidate(toToken, !!fromToken.isStock);
  if (fromPayToken) {
    return {
      direction: ESwapDirection.BUY,
      target: toToken,
      pay: fromPayToken,
    };
  }
  if (toPayToken) {
    return {
      direction: ESwapDirection.SELL,
      target: fromToken,
      pay: toPayToken,
    };
  }
  return undefined;
}

export function useSwapProTokenInit(historyIntent?: {
  key: string;
  params: ISwapInitParams;
  claim: (key: string) => boolean;
}) {
  const { initializeSwapProSelectToken, resetQuoteAction } =
    useSwapActions().current;
  const [swapProSelectToken, setSwapProSelectToken] =
    useSwapProSelectTokenAtom();
  const [swapProTokenSupportLimit] = useSwapProTokenSupportLimitAtom();
  const [networkConfigStatus] = useSwapNetworkConfigStatusAtom();
  const [swapProJumpToken] = useSwapProJumpTokenAtom();
  const [swapProTradeType, setSwapProTradeType] = useSwapProTradeTypeAtom();
  const [swapProDirection, setSwapProDirection] = useSwapProDirectionAtom();
  const [swapProSellToToken, setSwapProSellToToken] =
    useSwapProSellToTokenAtom();
  const [swapProUseSelectBuyTokenAtom, setSwapProUseSelectBuyTokenAtom] =
    useSwapProUseSelectBuyTokenAtom();
  const [swapProInputAmount, setSwapProInputAmount] =
    useSwapProInputAmountAtom();
  const [swapFromInputAmount, setSwapFromInputAmount] =
    useSwapFromTokenAmountAtom();
  const [, setSwapToInputAmount] = useSwapToTokenAmountAtom();
  const [, setLimitPriceUseRate] = useSwapLimitPriceUseRateAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const isFocused = useIsFocused();
  const hasInitializedSwapProSelectTokenRef = useRef(false);
  const completedHistoryKeyRef = useRef<string | undefined>(undefined);
  const claimedHistoryKeyRef = useRef<string | undefined>(undefined);
  const waitingHistoryRef = useRef<
    | {
        key: string;
        direction: ESwapDirection;
        tradeType: ESwapProTradeType;
      }
    | undefined
  >(undefined);
  const pendingHistoryTargetRef = useRef<
    | {
        key: string;
        target: ISwapToken;
        pay: ISwapTokenBase;
        direction: ESwapDirection;
        tradeType: ESwapProTradeType;
      }
    | undefined
  >(undefined);
  const historyPreferenceTargetRef = useRef<ISwapToken | undefined>(undefined);
  useEffect(() => {
    if (!isFocused) historyPreferenceTargetRef.current = undefined;
  }, [isFocused]);
  const activeHistoryIntent =
    platformEnv.isNative &&
    swapTypeSwitch === ESwapTabSwitchType.LIMIT &&
    historyIntent?.params.tradeAgainFromHistory &&
    historyIntent.params.swapTabSwitchType === ESwapTabSwitchType.LIMIT &&
    completedHistoryKeyRef.current !== historyIntent.key
      ? historyIntent
      : undefined;
  useEffect(() => {
    if (
      !activeHistoryIntent &&
      historyIntent &&
      historyIntent.key === claimedHistoryKeyRef.current &&
      historyIntent.key !== completedHistoryKeyRef.current
    ) {
      completedHistoryKeyRef.current = historyIntent.key;
      pendingHistoryTargetRef.current = undefined;
      waitingHistoryRef.current = undefined;
    }
  }, [activeHistoryIntent, historyIntent]);
  const ownsActiveSwapProTradeState = isSwapProTradeStateOwner({
    isNative: Boolean(platformEnv.isNative),
    swapTypeSwitch,
  });
  const shouldSyncSwapProTokenInfo =
    ownsActiveSwapProTradeState && swapTypeSwitch !== ESwapTabSwitchType.STOCK;

  const {
    defaultTokens,
    defaultLimitTokens,
    isLoading,
    speedConfig,
    speedConfigReady,
    swapMevNetConfig,
    speedDefaultSelectToken,
    supportSpeedSwap,
    onlySupportCrossChain,
  } = useSpeedSwapInit(
    activeHistoryIntent?.params.importFromToken?.networkId ||
      swapProSelectToken?.networkId ||
      '',
    false,
  );

  useEffect(() => {
    if (!activeHistoryIntent) return;
    const { key, params, claim } = activeHistoryIntent;
    let justClaimed = false;
    if (claimedHistoryKeyRef.current !== key) {
      if (!claim(key)) {
        completedHistoryKeyRef.current = key;
        return;
      }
      claimedHistoryKeyRef.current = key;
      justClaimed = true;
      pendingHistoryTargetRef.current = undefined;
      waitingHistoryRef.current = {
        key,
        direction: swapProDirection,
        tradeType: swapProTradeType,
      };
      hasInitializedSwapProSelectTokenRef.current = true;
      historyPreferenceTargetRef.current = undefined;
      void resetQuoteAction();
      setSwapFromInputAmount({ value: '', isInput: false });
      setSwapToInputAmount({ value: '', isInput: false });
      setSwapProInputAmount('');
      setLimitPriceUseRate({ fromToken: undefined, toToken: undefined });
      setSwapProSelectToken(undefined);
      setSwapProUseSelectBuyTokenAtom(undefined);
      setSwapProSellToToken(undefined);
    }
    const pending = pendingHistoryTargetRef.current;
    if (pending?.key === key) {
      if (
        swapProDirection !== pending.direction ||
        swapProTradeType !== pending.tradeType ||
        !equalTokenNoCaseSensitive({
          token1: pending.pay,
          token2:
            pending.direction === ESwapDirection.BUY
              ? swapProUseSelectBuyTokenAtom
              : swapProSellToToken,
        }) ||
        Boolean(swapFromInputAmount.value || swapProInputAmount)
      ) {
        completedHistoryKeyRef.current = key;
        pendingHistoryTargetRef.current = undefined;
        return;
      }
      if (
        !equalTokenNoCaseSensitive({
          token1: swapProSelectToken,
          token2: pending.target,
        }) ||
        networkConfigStatus === 'pending'
      ) {
        if (
          swapProSelectToken &&
          !equalTokenNoCaseSensitive({
            token1: swapProSelectToken,
            token2: pending.target,
          })
        ) {
          completedHistoryKeyRef.current = key;
          pendingHistoryTargetRef.current = undefined;
        }
        return;
      }
      if (swapProTokenSupportLimit) {
        setSwapProTradeType(ESwapProTradeType.LIMIT);
      }
      completedHistoryKeyRef.current = key;
      pendingHistoryTargetRef.current = undefined;
      waitingHistoryRef.current = undefined;
      return;
    }
    const waiting = waitingHistoryRef.current;
    if (
      !justClaimed &&
      waiting?.key === key &&
      (swapProSelectToken ||
        swapProUseSelectBuyTokenAtom ||
        swapProSellToToken ||
        swapFromInputAmount.value ||
        swapProInputAmount ||
        swapProDirection !== waiting.direction ||
        swapProTradeType !== waiting.tradeType)
    ) {
      completedHistoryKeyRef.current = key;
      waitingHistoryRef.current = undefined;
      return;
    }
    if (!speedConfigReady) return;
    const pair = resolveLimitHistoryProPair({
      fromToken: params.importFromToken,
      toToken: params.importToToken,
      defaultLimitTokens,
    });
    if (!pair) {
      completedHistoryKeyRef.current = key;
      waitingHistoryRef.current = undefined;
      return;
    }
    pendingHistoryTargetRef.current = {
      key,
      target: pair.target,
      pay: pair.pay,
      direction: pair.direction,
      tradeType: swapProTradeType,
    };
    historyPreferenceTargetRef.current = pair.target;
    setSwapProDirection(pair.direction);
    setSwapProUseSelectBuyTokenAtom(pair.pay);
    setSwapProSellToToken(pair.pay);
    void initializeSwapProSelectToken(pair.target);
  }, [
    activeHistoryIntent,
    defaultLimitTokens,
    initializeSwapProSelectToken,
    networkConfigStatus,
    resetQuoteAction,
    setLimitPriceUseRate,
    setSwapFromInputAmount,
    setSwapProDirection,
    setSwapProInputAmount,
    setSwapProSelectToken,
    setSwapProSellToToken,
    setSwapProTradeType,
    setSwapProUseSelectBuyTokenAtom,
    setSwapToInputAmount,
    speedConfigReady,
    swapProSelectToken,
    swapProDirection,
    swapProTradeType,
    swapProUseSelectBuyTokenAtom,
    swapProSellToToken,
    swapProInputAmount,
    swapFromInputAmount.value,
    swapProTokenSupportLimit,
  ]);

  const defaultTokensFromType = useMemo(
    () =>
      getSwapProDefaultTokens({
        tradeType: swapProTradeType,
        defaultTokens,
        defaultLimitTokens,
      }),
    [swapProTradeType, defaultTokens, defaultLimitTokens],
  );

  // Read persisted token preference (shared with Instant Mode) via simpledb
  const { result: savedPreference } = usePromiseResult(
    async () => {
      const networkId = swapProSelectToken?.networkId || '';
      if (!networkId) return undefined;
      return backgroundApiProxy.simpleDb.marketTokenPreference.getPreference({
        networkId,
      });
    },
    [swapProSelectToken?.networkId],
    { revalidateOnFocus: true },
  );
  const findPreferredToken = useCallback((): ISwapTokenBase | undefined => {
    if (!savedPreference || defaultTokensFromType.length === 0)
      return undefined;
    // Search within the stock-safe pool so a persisted preference can never
    // resurrect a token the counterparty rule excludes.
    return filterSwapProCounterpartyTokens({
      tokens: defaultTokensFromType,
      isStockPair: !!swapProSelectToken?.isStock,
    }).find(
      (t) =>
        t.networkId === savedPreference.networkId &&
        t.contractAddress.toLowerCase() ===
          savedPreference.contractAddress.toLowerCase(),
    );
  }, [savedPreference, defaultTokensFromType, swapProSelectToken?.isStock]);

  const updateDefaultBuyToken = useCallback(
    (token: (typeof defaultTokensFromType)[number]) => {
      if (
        platformEnv.isNative &&
        swapTypeSwitch === ESwapTabSwitchType.LIMIT &&
        swapProTradeType === ESwapProTradeType.MARKET &&
        swapProDirection === ESwapDirection.BUY &&
        swapProUseSelectBuyTokenAtom &&
        !equalTokenNoCaseSensitive({
          token1: swapProUseSelectBuyTokenAtom,
          token2: token,
        })
      ) {
        // The input amount is denominated in the previous payment token.
        setSwapProInputAmount('');
        void resetQuoteAction();
      }
      setSwapProUseSelectBuyTokenAtom(token);
    },
    [
      swapTypeSwitch,
      swapProTradeType,
      swapProDirection,
      swapProUseSelectBuyTokenAtom,
      setSwapProInputAmount,
      resetQuoteAction,
      setSwapProUseSelectBuyTokenAtom,
    ],
  );

  useEffect(() => {
    if (activeHistoryIntent) return;
    // Stock tokens must be paid with stable coins: drop the native coin from
    // the candidate pool so a previously selected native coin is forced back
    // to a stable coin.
    const candidateTokens = filterSwapProCounterpartyTokens({
      tokens: defaultTokensFromType,
      isStockPair: !!swapProSelectToken?.isStock,
    });
    // Fail closed: with no whitelist candidate a stock pair must never keep
    // trading against the previously selected counterparty. Drop the
    // selection, its amount and any in-flight quote — the action button
    // stays disabled until the config provides valid candidates.
    if (candidateTokens.length === 0) {
      if (swapProUseSelectBuyTokenAtom) {
        setSwapProUseSelectBuyTokenAtom(undefined);
        setSwapProInputAmount('');
        if (ownsActiveSwapProTradeState) {
          void resetQuoteAction();
        }
      }
      return;
    }
    if (
      (!swapProUseSelectBuyTokenAtom && candidateTokens.length > 0) ||
      !candidateTokens.some((item) =>
        equalTokenNoCaseSensitive({
          token1: item,
          token2: swapProUseSelectBuyTokenAtom,
        }),
      )
    ) {
      // Prefer persisted preference, fallback to first default token
      const preferred = findPreferredToken();
      let selectedDefaultToken =
        (preferred as (typeof defaultTokensFromType)[0]) ?? candidateTokens[0];
      if (
        equalTokenNoCaseSensitive({
          token1: selectedDefaultToken,
          token2: {
            contractAddress: swapProSelectToken?.contractAddress ?? '',
            networkId: swapProSelectToken?.networkId ?? '',
          },
        })
      ) {
        selectedDefaultToken = candidateTokens[1] ?? candidateTokens[0];
      }
      updateDefaultBuyToken(selectedDefaultToken);
    } else if (
      swapProUseSelectBuyTokenAtom &&
      candidateTokens.length > 0 &&
      equalTokenNoCaseSensitive({
        token1: swapProUseSelectBuyTokenAtom,
        token2: {
          contractAddress: swapProSelectToken?.contractAddress ?? '',
          networkId: swapProSelectToken?.networkId ?? '',
        },
      })
    ) {
      const noEqualToken = candidateTokens.find(
        (item) =>
          !equalTokenNoCaseSensitive({
            token1: item,
            token2: swapProUseSelectBuyTokenAtom,
          }),
      );
      if (noEqualToken) {
        updateDefaultBuyToken(noEqualToken);
      }
    }
  }, [
    activeHistoryIntent,
    swapProSelectToken?.contractAddress,
    swapProSelectToken?.networkId,
    swapProSelectToken?.isStock,
    swapProUseSelectBuyTokenAtom,
    setSwapProUseSelectBuyTokenAtom,
    setSwapProInputAmount,
    resetQuoteAction,
    ownsActiveSwapProTradeState,
    defaultTokensFromType,
    findPreferredToken,
    updateDefaultBuyToken,
  ]);

  useEffect(() => {
    if (
      !activeHistoryIntent &&
      !swapProTokenSupportLimit &&
      swapProSelectToken &&
      swapProTradeType === ESwapProTradeType.LIMIT
    ) {
      setSwapProTradeType(ESwapProTradeType.MARKET);
    }
  }, [
    activeHistoryIntent,
    swapProTokenSupportLimit,
    swapProSelectToken,
    swapProTradeType,
    setSwapProTradeType,
  ]);

  useEffect(() => {
    if (activeHistoryIntent) return;
    if (swapProJumpToken?.token) {
      hasInitializedSwapProSelectTokenRef.current = true;
      return;
    }
    if (
      hasInitializedSwapProSelectTokenRef.current ||
      (!swapProSelectToken && !speedDefaultSelectToken)
    ) {
      return;
    }
    hasInitializedSwapProSelectTokenRef.current = true;
    void initializeSwapProSelectToken(undefined, speedDefaultSelectToken);
  }, [
    activeHistoryIntent,
    initializeSwapProSelectToken,
    speedDefaultSelectToken,
    swapProJumpToken?.token,
    swapProSelectToken,
  ]);

  useEffect(() => {
    if (activeHistoryIntent) return;
    // Stock tokens must trade against stable coins in BOTH directions, so the
    // SELL counterparty pool drops the native coin too.
    const sellCandidateTokens = filterSwapProCounterpartyTokens({
      tokens: defaultTokensFromType,
      isStockPair: !!swapProSelectToken?.isStock,
    });
    // Same fail-closed rule as the BUY init above: clear the SELL
    // counterparty (and the sell amount, which denominates in the traded
    // token but must not quote against a stale receive token).
    if (sellCandidateTokens.length === 0) {
      if (swapProSellToToken) {
        setSwapProSellToToken(undefined);
        if (ownsActiveSwapProTradeState) {
          setSwapFromInputAmount({ value: '', isInput: true });
          void resetQuoteAction();
        }
      }
      return;
    }
    if (
      (!swapProSellToToken && sellCandidateTokens.length > 0) ||
      !sellCandidateTokens.some((item) =>
        equalTokenNoCaseSensitive({
          token1: item,
          token2: swapProSellToToken,
        }),
      )
    ) {
      // Prefer persisted preference for sell-to token
      const preferred = findPreferredToken();
      let selectedDefaultToken = sellCandidateTokens[0];
      const nativeToken = sellCandidateTokens.find((item) => item.isNative);
      const wrappedToken = sellCandidateTokens.find((item) =>
        wrappedTokens.some(
          (wrapped) =>
            wrapped.address.toLowerCase() ===
              item.contractAddress.toLowerCase() &&
            wrapped.networkId === item.networkId,
        ),
      );
      if (preferred) {
        selectedDefaultToken = preferred as (typeof defaultTokensFromType)[0];
      } else if (nativeToken || wrappedToken) {
        if (swapProTradeType === ESwapProTradeType.MARKET && nativeToken) {
          selectedDefaultToken = nativeToken;
        } else if (
          swapProTradeType === ESwapProTradeType.LIMIT &&
          wrappedToken
        ) {
          if (
            equalTokenNoCaseSensitive({
              token1: wrappedToken,
              token2: {
                contractAddress: swapProSelectToken?.contractAddress ?? '',
                networkId: swapProSelectToken?.networkId ?? '',
              },
            })
          ) {
            const noWrappedToken = sellCandidateTokens.find(
              (item) =>
                !wrappedTokens.find(
                  (wrapped) =>
                    wrapped.address.toLowerCase() ===
                      item.contractAddress.toLowerCase() &&
                    wrapped.networkId === item.networkId,
                ),
            );
            if (noWrappedToken) {
              selectedDefaultToken = noWrappedToken;
            }
          } else {
            selectedDefaultToken = wrappedToken;
          }
        }
      } else {
        const defaultTokenZero = sellCandidateTokens[0];
        if (
          equalTokenNoCaseSensitive({
            token1: defaultTokenZero,
            token2: {
              contractAddress: swapProSelectToken?.contractAddress ?? '',
              networkId: swapProSelectToken?.networkId ?? '',
            },
          })
        ) {
          selectedDefaultToken = sellCandidateTokens[1] ?? defaultTokenZero;
        }
      }
      setSwapProSellToToken(selectedDefaultToken);
    } else if (
      swapProSellToToken &&
      sellCandidateTokens.length > 0 &&
      equalTokenNoCaseSensitive({
        token1: swapProSellToToken,
        token2: {
          contractAddress: swapProSelectToken?.contractAddress ?? '',
          networkId: swapProSelectToken?.networkId ?? '',
        },
      })
    ) {
      const noEqualToken = sellCandidateTokens.find(
        (item) =>
          !equalTokenNoCaseSensitive({
            token1: item,
            token2: {
              contractAddress: swapProSelectToken?.contractAddress ?? '',
              networkId: swapProSelectToken?.networkId ?? '',
            },
          }),
      );
      if (noEqualToken) {
        setSwapProSellToToken(noEqualToken);
      }
    }
  }, [
    activeHistoryIntent,
    defaultTokensFromType,
    setSwapProSellToToken,
    setSwapFromInputAmount,
    resetQuoteAction,
    ownsActiveSwapProTradeState,
    swapProSelectToken?.networkId,
    swapProSelectToken?.contractAddress,
    swapProSelectToken?.isStock,
    swapProSellToToken,
    swapProTradeType,
    findPreferredToken,
  ]);

  // Apply preference when it loads after init effects already set defaults
  useEffect(() => {
    if (activeHistoryIntent) return;
    if (
      historyPreferenceTargetRef.current &&
      equalTokenNoCaseSensitive({
        token1: historyPreferenceTargetRef.current,
        token2: swapProSelectToken,
      })
    ) {
      historyPreferenceTargetRef.current = undefined;
      return;
    }
    if (!savedPreference || defaultTokensFromType.length === 0) return;
    const preferred = findPreferredToken();
    if (!preferred) return;
    if (
      swapProUseSelectBuyTokenAtom &&
      !equalTokenNoCaseSensitive({
        token1: preferred,
        token2: swapProUseSelectBuyTokenAtom,
      })
    ) {
      updateDefaultBuyToken(preferred as (typeof defaultTokensFromType)[0]);
    }
    if (
      swapProSellToToken &&
      !equalTokenNoCaseSensitive({
        token1: preferred,
        token2: swapProSellToToken,
      })
    ) {
      setSwapProSellToToken(preferred as (typeof defaultTokensFromType)[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedPreference]);

  const inputToken = useSwapProInputToken();

  const {
    syncInputTokenBalance,
    syncSwapProReceiveTokenDetail,
    balanceLoading,
    netAccountRes,
  } = useSwapProTokenInfoSync();

  useEffect(() => {
    if (!shouldSyncSwapProTokenInfo) {
      return;
    }
    if (
      (inputToken && !inputToken.balanceParsed) ||
      (inputToken as ISwapToken)?.accountAddress !==
        netAccountRes.result?.addressDetail.address
    ) {
      void syncInputTokenBalance();
    }
  }, [
    inputToken,
    shouldSyncSwapProTokenInfo,
    syncInputTokenBalance,
    netAccountRes.result?.addressDetail.address,
  ]);

  const shouldSyncSellToToken = Boolean(
    swapProSellToToken &&
    (!swapProSellToToken.isNative || !swapProSellToToken.price),
  );
  const shouldSyncSelectedToken = Boolean(
    swapProSelectToken &&
    (swapProSelectToken.isNative === undefined ||
      (swapProDirection === ESwapDirection.BUY &&
        !swapProSelectToken.isNative)),
  );
  useEffect(() => {
    if (shouldSyncSwapProTokenInfo && shouldSyncSellToToken) {
      void syncSwapProReceiveTokenDetail(ESwapDirection.SELL);
    }
  }, [
    shouldSyncSellToToken,
    shouldSyncSwapProTokenInfo,
    swapProSellToToken?.contractAddress,
    swapProSellToToken?.networkId,
    syncSwapProReceiveTokenDetail,
  ]);

  useEffect(() => {
    if (shouldSyncSwapProTokenInfo && shouldSyncSelectedToken) {
      void syncSwapProReceiveTokenDetail(ESwapDirection.BUY);
    }
  }, [
    shouldSyncSelectedToken,
    shouldSyncSwapProTokenInfo,
    swapProSelectToken?.contractAddress,
    swapProSelectToken?.networkId,
    syncSwapProReceiveTokenDetail,
  ]);

  const isMEV = useMemo(() => {
    return Array.isArray(swapMevNetConfig)
      ? swapMevNetConfig.includes(swapProSelectToken?.networkId ?? '')
      : undefined;
  }, [swapMevNetConfig, swapProSelectToken?.networkId]);

  const hasEnoughBalance = useMemo(() => {
    if (balanceLoading) {
      return true;
    }
    const displayInputAmount =
      swapProTradeType === ESwapProTradeType.MARKET
        ? swapProInputAmount || '0'
        : swapFromInputAmount.value || '0';
    const inputAmountBN = new BigNumber(
      inputToken
        ? (getSwapRawInputAmount(displayInputAmount, inputToken, 'down') ??
            'NaN')
        : 'NaN',
    );
    if (inputAmountBN.isNaN() || inputAmountBN.isZero()) {
      return true;
    }
    const inputTokenBalanceBN = new BigNumber(inputToken?.balanceParsed || '0');
    return inputTokenBalanceBN.gte(inputAmountBN);
  }, [
    balanceLoading,
    swapProTradeType,
    swapProInputAmount,
    swapFromInputAmount.value,
    inputToken,
  ]);

  return {
    defaultTokensFromType,
    isLoading,
    balanceLoading,
    speedConfig,
    speedConfigReady,
    swapMevNetConfig,
    swapProSelectToken,
    isMEV,
    hasEnoughBalance,
    supportSpeedSwap,
    onlySupportCrossChain,
  };
}

export function useSwapProTokenSearch(
  input: string,
  selectedNetworkId?: string,
  analyticsOverride?: {
    tokenRole?: string;
    tokenListType?: string;
  },
) {
  const locale = useLocaleVariant();
  const searchScope = `${locale}|${input.trim().toLowerCase()}|${
    selectedNetworkId ?? ''
  }`;
  const cachedSearchTokenList = input
    ? swapProSearchTokenCache.get(searchScope)
    : undefined;
  const [searchLoadingScope, setSearchLoadingScope] = useState('');
  const [searchTokenState, setSearchTokenState] = useState<{
    items: ISwapProSearchTokenListItem[];
    scope: string;
  }>(() => ({
    items: cachedSearchTokenList ?? EMPTY_SWAP_PRO_SEARCH_TOKEN_LIST,
    scope: cachedSearchTokenList !== undefined ? searchScope : '',
  }));
  const searchTokenList =
    searchTokenState.scope === searchScope
      ? searchTokenState.items
      : (cachedSearchTokenList ?? EMPTY_SWAP_PRO_SEARCH_TOKEN_LIST);
  const searchLoading = Boolean(
    input &&
    searchTokenList.length === 0 &&
    cachedSearchTokenList === undefined &&
    (searchTokenState.scope !== searchScope ||
      searchLoadingScope === searchScope),
  );
  const lastLoggedSearchRef = useRef<string>(''); // query__networkId
  const searchTokenListRef =
    useRef<ISwapProSearchTokenListItem[]>(searchTokenList);

  if (searchTokenListRef.current !== searchTokenList) {
    searchTokenListRef.current = searchTokenList;
  }

  const mergeBatchQuotes = useCallback(
    (
      currentItems: ISwapProSearchTokenListItem[],
      latestItems: Array<IMarketTokenListItem | undefined>,
    ) => {
      let hasChanges = false;
      const merged = currentItems.map((item, index) => {
        const latest = latestItems[index];
        if (!latest) {
          return item;
        }

        const nextItem: ISwapProSearchTokenListItem = {
          ...item,
          price: latest.price ?? item.price,
          liquidity: latest.liquidity ?? item.liquidity,
          volume_24h: latest.volume24h ?? item.volume_24h,
          volume24h: latest.volume24h ?? item.volume24h,
          marketCap: latest.marketCap ?? item.marketCap,
          priceChange24hPercent:
            latest.priceChange24hPercent ?? item.priceChange24hPercent,
        };

        if (
          nextItem.price === item.price &&
          nextItem.liquidity === item.liquidity &&
          nextItem.volume_24h === item.volume_24h &&
          nextItem.volume24h === item.volume24h &&
          nextItem.marketCap === item.marketCap &&
          nextItem.priceChange24hPercent === item.priceChange24hPercent
        ) {
          return item;
        }

        hasChanges = true;
        return nextItem;
      });

      return hasChanges ? merged : currentItems;
    },
    [],
  );

  useEffect(() => {
    let isCancelled = false;

    void (async () => {
      if (!input) {
        setSearchTokenState({ items: [], scope: '' });
        setSearchLoadingScope('');
        return;
      }
      if (swapProSearchTokenCache.get(searchScope) === undefined) {
        setSearchLoadingScope(searchScope);
      }
      try {
        const searchRes =
          await backgroundApiProxy.serviceUniversalSearch.universalSearchOfV2MarketToken(
            input,
          );
        if (isCancelled) {
          return;
        }
        const searchTokenParse = searchRes?.map((t) => {
          const networkInfo = networkUtils.getLocalNetworkInfo(t.network);
          return {
            ...t,
            networkLogoURI: networkInfo?.logoURI ?? '',
          };
        });
        const finalList = searchTokenParse ?? [];
        swapProSearchTokenCache.set(searchScope, finalList);
        setSearchTokenState({ items: finalList, scope: searchScope });

        const queryLength = input.length;
        const currentNetworkId = selectedNetworkId ?? '';
        const logKey = [
          input,
          currentNetworkId,
          analyticsOverride?.tokenRole ?? '',
          analyticsOverride?.tokenListType ?? '',
        ].join('__');
        if (queryLength >= 1 && lastLoggedSearchRef.current !== logKey) {
          lastLoggedSearchRef.current = logKey;
          const networkInfo = selectedNetworkId
            ? networkUtils.getLocalNetworkInfo(selectedNetworkId)
            : undefined;
          const networkName =
            networkInfo?.name ?? selectedNetworkId ?? 'Market';
          const resultCount =
            analyticsOverride?.tokenListType ===
            SWAP_STOCK_ANALYTICS_TOKEN_LIST_TYPE_STOCK
              ? finalList.filter((item) => !!item.stock).length
              : finalList.length;
          defaultLogger.swap.tokenSelectorSearch.swapTokenSelectorSearch({
            resultCount,
            networkId: currentNetworkId,
            networkName,
            network: networkName,
            direction: ESwapDirectionType.FROM,
            from: 'pro',
            tokenRole:
              analyticsOverride?.tokenRole ??
              getSwapAnalyticsTokenRole(ESwapDirectionType.FROM),
            tokenListType:
              analyticsOverride?.tokenListType ??
              getSwapAnalyticsTokenListType({ from: 'pro' }),
          });
        }
      } catch (e) {
        if (!isCancelled) {
          console.error(e);
          if (swapProSearchTokenCache.get(searchScope) === undefined) {
            setSearchTokenState({ items: [], scope: searchScope });
          }
        }
      } finally {
        if (!isCancelled) {
          setSearchLoadingScope((currentScope) =>
            currentScope === searchScope ? '' : currentScope,
          );
        }
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [
    input,
    analyticsOverride?.tokenListType,
    analyticsOverride?.tokenRole,
    searchScope,
    selectedNetworkId,
  ]);

  const searchTokenListLength = searchTokenList.length;
  // Use a content-based key so the polling effect restarts when search
  // results change, even if the count stays the same.
  const searchTokenListKey = useMemo(
    () => searchTokenList.map((t) => `${t.network}:${t.address}`).join(','),
    [searchTokenList],
  );
  useEffect(() => {
    if (searchTokenListLength === 0) {
      return;
    }

    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const refreshQuotes = async () => {
      const snapshot = searchTokenListRef.current;
      try {
        const { list } =
          await backgroundApiProxy.serviceMarketV2.fetchMarketTokenListBatch({
            tokenAddressList: snapshot.map((item) => ({
              chainId: item.network,
              contractAddress: item.address,
              isNative: item.isNative,
            })),
            skipCache: true,
          });

        if (isCancelled) {
          return;
        }

        // Discard if search results were replaced by a new search
        if (searchTokenListRef.current !== snapshot) {
          return;
        }

        setSearchTokenState((prev) => {
          if (prev.scope !== searchScope) {
            return prev;
          }
          const items = mergeBatchQuotes(prev.items, list ?? []);
          swapProSearchTokenCache.set(searchScope, items);
          return { items, scope: searchScope };
        });
      } catch (error) {
        if (!isCancelled) {
          console.error(error);
        }
      } finally {
        if (!isCancelled) {
          timer = setTimeout(
            () => void refreshQuotes(),
            SWAP_PRO_SEARCH_RESULTS_REFRESH_INTERVAL,
          );
        }
      }
    };

    void refreshQuotes();

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mergeBatchQuotes, searchScope, searchTokenListKey]);

  return {
    searchLoading,
    searchTokenList,
  };
}

export function useSwapProTokenDetailInfo() {
  const {
    swapProTokenMarketDetailFetchAction,
    updateSwapProSelectTokenMetadata,
  } = useSwapActions().current;
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [proTokenDetail] = useSwapProTokenMarketDetailInfoAtom();
  // Tokens persisted before the isStock field existed restore without it and
  // would bypass the stock stable-coin rules; once the authoritative market
  // detail for the selected token arrives, backfill the flag and re-persist
  // so the migration sticks.
  useEffect(() => {
    const backfilled = backfillSwapProTokenStockIdentity({
      token: swapProSelectToken,
      tokenDetail: proTokenDetail,
    });
    if (backfilled && backfilled !== swapProSelectToken) {
      void updateSwapProSelectTokenMetadata(backfilled);
    }
  }, [proTokenDetail, swapProSelectToken, updateSwapProSelectTokenMetadata]);
  const fetchTokenMarketDetailInfo = useCallback(async () => {
    if (swapProSelectToken?.networkId) {
      void swapProTokenMarketDetailFetchAction(
        swapProSelectToken?.contractAddress,
        swapProSelectToken?.networkId,
      );
    }
  }, [
    swapProSelectToken?.contractAddress,
    swapProSelectToken?.networkId,
    swapProTokenMarketDetailFetchAction,
  ]);
  usePromiseResult(
    async () => {
      await fetchTokenMarketDetailInfo();
    },
    [fetchTokenMarketDetailInfo],
    {
      pollingInterval: timerUtils.getTimeDurationMs({ seconds: 10 }),
    },
  );

  return {
    fetchTokenMarketDetailInfo,
  };
}

export function useSwapProPositionAccountIdentity() {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const [isAccountSelectorStorageInitDone] =
    useAccountSelectorStorageInitDoneAtom();

  return useMemo(() => {
    const identity = resolveSwapProAccountIdentity({
      isAccountSelectorStorageInitDone,
      selectedNetworkId: selectedAccount.networkId,
      selectedWalletId: selectedAccount.walletId,
      selectedFocusedWallet: selectedAccount.focusedWallet,
      selectedIndexedAccountId: selectedAccount.indexedAccountId,
      selectedAccountId: selectedAccount.othersWalletAccountId,
      activeIndexedAccountId: activeAccount.indexedAccount?.id,
      activeAccountId: activeAccount.account?.id ?? activeAccount.dbAccount?.id,
    });
    const activeAccountScope = getSwapProPositionsAccountScope({
      ...identity,
      activeAccount,
      selectedDeriveType: selectedAccount.deriveType,
    });
    const networkAccount =
      activeAccountScope &&
      activeAccount.account?.address &&
      activeAccount.network?.id &&
      !networkUtils.isAllNetwork({ networkId: activeAccount.network.id })
        ? {
            networkId: activeAccount.network.id,
            accountId: activeAccount.account.id,
            apiAddress: activeAccount.account.address,
          }
        : undefined;
    return {
      ...identity,
      accountScope: identity.indexedAccountId ?? identity.accountId,
      networkAccount,
      pendingAccountNetworkId: activeAccountScope
        ? undefined
        : selectedAccount.networkId,
      isDeriveTypePending: Boolean(
        selectedAccount.networkId === activeAccount.network?.id &&
        selectedAccount.deriveType &&
        selectedAccount.deriveType !== (activeAccount.deriveType ?? 'default'),
      ),
    };
  }, [
    activeAccount,
    isAccountSelectorStorageInitDone,
    selectedAccount.deriveType,
    selectedAccount.focusedWallet,
    selectedAccount.indexedAccountId,
    selectedAccount.networkId,
    selectedAccount.othersWalletAccountId,
    selectedAccount.walletId,
  ]);
}

export function useSwapPositionsSupportTokenListAction() {
  const { swapProLoadSupportNetworksTokenList } = useSwapActions().current;
  const positionAccountIdentity = useSwapProPositionAccountIdentity();
  const currencyInfo = useCurrency();
  const positionCurrencyId = currencyInfo.id.toLowerCase();
  const swapProLoadSupportNetworksTokenListRun = useCallback(
    async (
      networkList: (IMarketBasicConfigNetwork | ISwapNetwork)[],
      options?: {
        forceRefresh?: boolean;
        retryMode?: ESwapTabSwitchType;
        stockOnly?: boolean;
        additionalNetworkScopes?: {
          networkList: (IMarketBasicConfigNetwork | ISwapNetwork)[];
          stockOnly?: boolean;
        }[];
      },
    ) => {
      if (!positionAccountIdentity.accountScope) return;
      await swapProLoadSupportNetworksTokenList(
        networkList.map((item) => ({
          networkId: item.networkId,
          symbol: item.name,
          name: item.name,
        })),
        positionAccountIdentity.indexedAccountId,
        positionAccountIdentity.accountId,
        positionCurrencyId,
        {
          forceRefresh: options?.forceRefresh,
          retryMode: options?.retryMode,
          accountScope: positionAccountIdentity.accountScope,
          pendingAccountNetworkId:
            positionAccountIdentity.pendingAccountNetworkId,
          networkAccount: positionAccountIdentity.networkAccount,
          positionLoader: loadSwapProPositions,
          stockOnly: options?.stockOnly,
          additionalSupportNetworkScopes: options?.additionalNetworkScopes?.map(
            (scope) => ({
              stockOnly: scope.stockOnly,
              supportNetworks: scope.networkList.map((item) => ({
                networkId: item.networkId,
                symbol: item.name,
                name: item.name,
              })),
            }),
          ),
        },
      );
    },
    [
      positionCurrencyId,
      positionAccountIdentity,
      swapProLoadSupportNetworksTokenList,
    ],
  );
  return {
    swapProLoadSupportNetworksTokenListRun,
  };
}

export function useSwapProSupportNetworksTokenList(
  networkList: (IMarketBasicConfigNetwork | ISwapNetwork)[],
  supportNetworksReady: boolean,
  options?: {
    stockOnly?: boolean;
  },
) {
  const positionAccountIdentity = useSwapProPositionAccountIdentity();
  const currencyInfo = useCurrency();
  const positionCurrencyId = currencyInfo.id.toLowerCase();
  const [swapSelectToken] = useSwapProSelectTokenAtom();
  const [swapProUseSelectBuyToken] = useSwapProUseSelectBuyTokenAtom();
  const { syncOrderTokenBalance } = useSwapProTokenInfoSync();
  const [swapProPositionsRuntimeData] = useSwapProPositionsRuntimeDataAtom();
  const { updateSwapProPositionTokenBalances } = useSwapActions().current;
  const { syncTokensToPosition } = useSwapTokenPairBalanceSyncForPosition();
  const positionAccountId =
    positionAccountIdentity.indexedAccountId ??
    positionAccountIdentity.accountId;
  const positionNetworkIdsKey = useMemo(() => {
    if (!supportNetworksReady) {
      return '';
    }
    return buildSwapProPositionsNetworkIdsKey(
      networkList.map((item) => item.networkId),
    );
  }, [networkList, supportNetworksReady]);
  const positionOwnerKey = useMemo(
    () =>
      buildSwapProPositionsOwnerKey({
        accountId: positionAccountId,
        networkIdsKey: positionNetworkIdsKey,
        currencyId: positionCurrencyId,
        stockOnly: options?.stockOnly,
      }),
    [
      options?.stockOnly,
      positionAccountId,
      positionCurrencyId,
      positionNetworkIdsKey,
    ],
  );
  const scopedEntry = positionOwnerKey
    ? swapProPositionsRuntimeData[positionOwnerKey]
    : undefined;
  const relevantNetworkAccount =
    options?.stockOnly &&
    positionAccountIdentity.networkAccount &&
    networkList.some(
      (network) =>
        network.networkId === positionAccountIdentity.networkAccount?.networkId,
    )
      ? positionAccountIdentity.networkAccount
      : undefined;
  const isRelevantDeriveTypePending =
    options?.stockOnly &&
    positionAccountIdentity.isDeriveTypePending &&
    networkList.some(
      (network) =>
        network.networkId === positionAccountIdentity.pendingAccountNetworkId,
    );
  const positionRuntimeEntry =
    !isRelevantDeriveTypePending &&
    isSwapProPositionsAccountMatch({
      entry: scopedEntry,
      accountScope: options?.stockOnly
        ? positionAccountIdentity.accountScope
        : undefined,
      networkAccount: relevantNetworkAccount,
      accountPending: Boolean(
        options?.stockOnly &&
        positionAccountIdentity.pendingAccountNetworkId &&
        networkList.some(
          (network) =>
            network.networkId ===
            positionAccountIdentity.pendingAccountNetworkId,
        ),
      ),
    })
      ? scopedEntry
      : undefined;
  const hasPositionOwner =
    Boolean(positionOwnerKey) ||
    (!supportNetworksReady && Boolean(positionAccountId));
  const swapProSelectTokenRef = useRef(swapSelectToken);
  if (swapProSelectTokenRef.current !== swapSelectToken) {
    swapProSelectTokenRef.current = swapSelectToken;
  }
  const swapProUseSelectBuyTokenRef = useRef(swapProUseSelectBuyToken);
  if (swapProUseSelectBuyTokenRef.current !== swapProUseSelectBuyToken) {
    swapProUseSelectBuyTokenRef.current = swapProUseSelectBuyToken;
  }
  const { swapProLoadSupportNetworksTokenListRun } =
    useSwapPositionsSupportTokenListAction();
  useEffect(() => {
    if (!platformEnv.isNative && supportNetworksReady) {
      void swapProLoadSupportNetworksTokenListRun(networkList, {
        stockOnly: options?.stockOnly,
      });
    }
  }, [
    networkList,
    options?.stockOnly,
    supportNetworksReady,
    swapProLoadSupportNetworksTokenListRun,
  ]);

  const checkSyncOrderTokenBalance = useCallback(
    async ({
      orderFromToken,
      orderToToken,
    }: {
      orderFromToken: ISwapTokenBase;
      orderToToken: ISwapTokenBase;
    }) => {
      const affectsSelectedToken = Boolean(
        swapProSelectTokenRef.current?.networkId &&
        swapProUseSelectBuyTokenRef.current?.networkId &&
        (equalTokenNoCaseSensitive({
          token1: swapProSelectTokenRef.current,
          token2: orderFromToken,
        }) ||
          equalTokenNoCaseSensitive({
            token1: swapProUseSelectBuyTokenRef.current,
            token2: orderFromToken,
          }) ||
          equalTokenNoCaseSensitive({
            token1: swapProSelectTokenRef.current,
            token2: orderToToken,
          }) ||
          equalTokenNoCaseSensitive({
            token1: swapProUseSelectBuyTokenRef.current,
            token2: orderToToken,
          })),
      );
      if (options?.stockOnly) {
        if (affectsSelectedToken) {
          await syncOrderTokenBalance(positionCurrencyId);
        }
        if (
          supportNetworksReady &&
          networkList.some(
            (network) =>
              network.networkId === orderFromToken.networkId ||
              network.networkId === orderToToken.networkId,
          )
        ) {
          await swapProLoadSupportNetworksTokenListRun(networkList, {
            forceRefresh: true,
            stockOnly: true,
          });
        }
        return;
      }
      if (affectsSelectedToken) {
        const balanceTokensInfoRes =
          await syncOrderTokenBalance(positionCurrencyId);
        if (balanceTokensInfoRes) {
          const newSwapProSelectTokenDetail =
            balanceTokensInfoRes.swapProSelectTokenDetail;
          const newSwapProUseSelectBuyTokenDetail =
            balanceTokensInfoRes.swapProUseSelectBuyTokenDetail;

          // Update swapProSupportNetworksTokenList with the new token details
          const tokensToUpdate = [
            newSwapProSelectTokenDetail,
            newSwapProUseSelectBuyTokenDetail,
          ].filter(Boolean);

          if (tokensToUpdate.length > 0 && positionOwnerKey) {
            updateSwapProPositionTokenBalances({
              positionOwnerKey,
              tokens: tokensToUpdate.filter((token): token is ISwapToken =>
                Boolean(token),
              ),
            });
          }
        }
      } else {
        void syncTokensToPosition(
          [orderFromToken, orderToToken],
          positionOwnerKey,
          positionAccountIdentity,
          positionCurrencyId,
        );
      }
    },
    [
      networkList,
      options?.stockOnly,
      supportNetworksReady,
      swapProLoadSupportNetworksTokenListRun,
      syncOrderTokenBalance,
      syncTokensToPosition,
      positionOwnerKey,
      positionAccountIdentity,
      positionCurrencyId,
      updateSwapProPositionTokenBalances,
    ],
  );

  useEffect(() => {
    appEventBus.off(
      EAppEventBusNames.SwapSpeedBalanceUpdate,
      checkSyncOrderTokenBalance,
    );
    appEventBus.on(
      EAppEventBusNames.SwapSpeedBalanceUpdate,
      checkSyncOrderTokenBalance,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapSpeedBalanceUpdate,
        checkSyncOrderTokenBalance,
      );
    };
  }, [checkSyncOrderTokenBalance]);

  return {
    hasAccount: Boolean(positionAccountId),
    positionOwnerKey,
    resolvedNetworkIds: positionRuntimeEntry?.resolvedNetworkIds ?? [],
    positionLoadError: positionRuntimeEntry?.status === 'error',
    failedNetworkIds: positionRuntimeEntry?.failedNetworkIds,
    positionRetryMode: positionRuntimeEntry?.retryMode,
    positionLoading:
      hasPositionOwner &&
      (!positionRuntimeEntry || positionRuntimeEntry.status === 'loading'),
    positionTokenList: positionRuntimeEntry?.tokens ?? [],
    swapProLoadSupportNetworksTokenListRun,
  };
}

export function useSwapProPositionsListFilter(
  filterToken?: ISwapToken[],
  sourceTokenList: ISwapToken[] = [],
  isStockPositions?: boolean,
) {
  const currencyInfo = useCurrency();
  const [{ currencyMap }] = useCurrencyPersistAtom();
  const filterMinValueTokenList = useMemo(() => {
    return sourceTokenList.filter((token) =>
      isTradePositionVisible({
        balance: token.balanceParsed,
        fiatValue: token.fiatValue,
        isStock: isStockPositions,
        currency: token.currency || currencyInfo.id,
        currencyMap,
      }),
    );
  }, [sourceTokenList, isStockPositions, currencyInfo.id, currencyMap]);

  const finallyTokenList = useMemo(
    () =>
      filterToken
        ? filterMinValueTokenList.filter((token) =>
            filterToken.some((t) =>
              equalTokenNoCaseSensitive({ token1: t, token2: token }),
            ),
          )
        : filterMinValueTokenList,
    [filterMinValueTokenList, filterToken],
  );
  return {
    finallyTokenList,
  };
}

export function useSwapBuildTxInfo() {
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const swapProFromToken = useSwapProInputToken();
  const swapProToToken = useSwapProToToken();
  const [fromSelectTokenAtom] = useSwapSelectFromTokenAtom();
  const [toSelectTokenAtom] = useSwapSelectToTokenAtom();
  const [currentQuote] = useSwapQuoteCurrentSelectAtom();
  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(swapTypeSwitch, platformEnv.isNative);
  }, [swapTypeSwitch]);
  const currentQuoteRes = currentQuote;
  const fromSelectToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProFromToken;
    }
    return fromSelectTokenAtom;
  }, [focusSwapPro, fromSelectTokenAtom, swapProFromToken]);
  const toSelectToken = useMemo(() => {
    if (focusSwapPro) {
      return swapProToToken;
    }
    return toSelectTokenAtom;
  }, [focusSwapPro, toSelectTokenAtom, swapProToToken]);

  const swapTypeFinal = useMemo(() => {
    if (focusSwapPro) {
      return swapProTradeType === ESwapProTradeType.LIMIT
        ? ESwapTabSwitchType.LIMIT
        : ESwapTabSwitchType.SWAP;
    }
    return swapTypeSwitch;
  }, [focusSwapPro, swapProTradeType, swapTypeSwitch]);
  return {
    currentQuoteRes,
    fromSelectToken,
    toSelectToken,
    swapTypeFinal,
  };
}

export function useSwapProActionsQuote() {
  const {
    quoteSpeedAction,
    resumeQuoteAction,
    resetQuoteAction,
    retrySwapProMarketQuote,
  } = useSwapActions().current;
  const [appIsLocked] = useAppIsLockedAtom();
  const isFocused = useIsFocused();
  const isMountedRef = useIsMounted();
  const [swapTabSwitchType] = useSwapTypeSwitchAtom();
  const [swapTradeType] = useSwapProTradeTypeAtom();
  const [swapProInputAmount, setSwapProInputAmount, maxAmountSnapshot] =
    useSwapProInputAmountAtom();
  const debounceInputAmount = useDebounce(
    swapProInputAmount,
    SWAP_PRO_QUOTE_INPUT_DEBOUNCE_MS,
    {
      leading: true,
    },
  );
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const [swapProDirection] = useSwapProDirectionAtom();
  const [swapProUseSelectBuyTokenAtom] = useSwapProUseSelectBuyTokenAtom();
  const [swapProSellToTokenAtom] = useSwapProSellToTokenAtom();
  const [proTokenDetail] = useSwapProTokenMarketDetailInfoAtom();
  // Live per-stock open state from the 10s-polled Pro token detail, used
  // ONLY as a quote re-run trigger below: a market reopen must re-request
  // the quote so a latched closed-market error clears without an input edit
  // (OK-58986). Guarded to the selected token as a defensive ownership check
  // so a stale response can never refresh the next token's quote.
  const selectedStockIsOpen = useMemo(() => {
    if (!proTokenDetail || !swapProSelectToken) {
      return undefined;
    }
    const detailMatchesSelectedToken = equalTokenNoCaseSensitive({
      token1: {
        networkId: proTokenDetail.networkId,
        contractAddress: proTokenDetail.address,
      },
      token2: swapProSelectToken,
    });
    return detailMatchesSelectedToken
      ? proTokenDetail.stock?.isOpen
      : undefined;
  }, [proTokenDetail, swapProSelectToken]);
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const swapProAccount = useSwapProAccount();
  const manualRefreshScope = {
    active: isFocused && !appIsLocked,
    accountId: swapProAccount.result?.id,
    address: swapProAccount.result?.addressDetail.address,
  };
  const manualRefreshScopeRef = useRef(manualRefreshScope);
  manualRefreshScopeRef.current = manualRefreshScope;
  const onRefreshQuote = useCallback(() => {
    const { active, accountId, address } = manualRefreshScopeRef.current;
    if (!active || !accountId || !address) return;
    void retrySwapProMarketQuote({
      slippageItem,
      address,
      accountId,
      isActive: () => {
        const current = manualRefreshScopeRef.current;
        return (
          isMountedRef.current &&
          current.active &&
          current.accountId === accountId &&
          current.address === address
        );
      },
    });
  }, [isMountedRef, retrySwapProMarketQuote, slippageItem]);
  const slippageItemRef = useRef(slippageItem);
  if (slippageItemRef.current !== slippageItem) {
    slippageItemRef.current = slippageItem;
  }
  const swapProMarketQuoteCustomSlippage =
    slippageItem.key === ESwapSlippageSegmentKey.CUSTOM
      ? slippageItem.value
      : undefined;
  const enableSwapProMarketQuote = useMemo(
    () =>
      swapTabSwitchType === ESwapTabSwitchType.LIMIT &&
      swapTradeType === ESwapProTradeType.MARKET,
    [swapTabSwitchType, swapTradeType],
  );

  const quoteFromToken = useSwapProInputToken();
  const quoteToToken = useSwapProToToken();
  const quoteFromMultiplier = quoteFromToken?.balanceMultiplier;
  const quoteToMultiplier = quoteToToken?.balanceMultiplier;
  const previousQuoteInputRef = useRef({
    amount: debounceInputAmount,
    maxAmountSnapshot,
    stockIsOpen: selectedStockIsOpen,
    fromMultiplier: quoteFromMultiplier,
    toMultiplier: quoteToMultiplier,
  });
  useEffect(() => {
    if (appIsLocked || !isFocused) {
      return;
    }
    const quoteInputChanged =
      previousQuoteInputRef.current.amount !== debounceInputAmount ||
      previousQuoteInputRef.current.maxAmountSnapshot !== maxAmountSnapshot ||
      previousQuoteInputRef.current.stockIsOpen !== selectedStockIsOpen;
    const multiplierChanged =
      previousQuoteInputRef.current.fromMultiplier !== quoteFromMultiplier ||
      previousQuoteInputRef.current.toMultiplier !== quoteToMultiplier;
    previousQuoteInputRef.current = {
      amount: debounceInputAmount,
      maxAmountSnapshot,
      stockIsOpen: selectedStockIsOpen,
      fromMultiplier: quoteFromMultiplier,
      toMultiplier: quoteToMultiplier,
    };
    const debounceInputAmountBN = new BigNumber(debounceInputAmount ?? '0');
    if (
      enableSwapProMarketQuote &&
      swapProAccount.result?.addressDetail.address &&
      !debounceInputAmountBN.isNaN() &&
      debounceInputAmountBN.gt(0)
    ) {
      // Only lifecycle recovery preserves the old refresh budget. Input edits
      // and either market-state transition must start a fresh quote round.
      if (platformEnv.isNative && !quoteInputChanged && !multiplierChanged) {
        void resumeQuoteAction({
          slippageItem: slippageItemRef.current,
          address: swapProAccount.result.addressDetail.address,
          accountId: swapProAccount.result.id,
          receivingAddress: swapProAccount.result.addressDetail.address,
          kind: ESwapQuoteKind.SELL,
          incognito: false,
        });
      } else {
        void quoteSpeedAction(
          slippageItemRef.current,
          swapProAccount.result.addressDetail.address,
          swapProAccount.result.id,
          swapProAccount.result.addressDetail.address,
          multiplierChanged && !quoteInputChanged
            ? 'multiplier-change'
            : undefined,
        );
      }
    }
  }, [
    appIsLocked,
    isFocused,
    debounceInputAmount,
    maxAmountSnapshot,
    quoteSpeedAction,
    resumeQuoteAction,
    swapProSelectToken?.contractAddress,
    swapProSelectToken?.networkId,
    swapProDirection,
    swapProUseSelectBuyTokenAtom?.contractAddress,
    swapProUseSelectBuyTokenAtom?.networkId,
    swapProSellToTokenAtom?.contractAddress,
    swapProSellToTokenAtom?.networkId,
    enableSwapProMarketQuote,
    swapProAccount.result?.addressDetail.address,
    swapProAccount.result?.id,
    slippageItem.key,
    swapProMarketQuoteCustomSlippage,
    selectedStockIsOpen,
    quoteFromMultiplier,
    quoteToMultiplier,
  ]);

  useEffect(() => {
    const debounceInputAmountBN = new BigNumber(debounceInputAmount || '0');
    if (debounceInputAmountBN.isNaN() || debounceInputAmountBN.lte(0)) {
      void resetQuoteAction();
    }
  }, [debounceInputAmount, resetQuoteAction]);

  useEffect(() => {
    if (
      !enableSwapProMarketQuote ||
      !swapProAccount.result?.addressDetail.address
    ) {
      setSwapProInputAmount('');
    }
  }, [
    enableSwapProMarketQuote,
    setSwapProInputAmount,
    swapProAccount.result?.addressDetail.address,
  ]);

  return {
    onRefreshQuote,
  };
}

export function useSwapProErrorAlert({
  isSwapProActive,
  isAccountContextReady,
  accountScope,
  accountStatus,
}: {
  isSwapProActive: boolean;
  isAccountContextReady: boolean;
  accountScope: string;
  accountStatus: ESwapProAccountStatus;
}) {
  const intl = useIntl();
  const [, setSwapProErrorAlert] = useSwapProErrorAlertAtom();
  const [swapCurrentQuote] = useSwapQuoteCurrentSelectAtom();
  const currentQuoteRes = swapCurrentQuote;
  const previousAccountScopeRef = useRef('');
  useEffect(() => {
    if (!isAccountContextReady) {
      previousAccountScopeRef.current = '';
      setSwapProErrorAlert(undefined);
      return;
    }
    const alertAction = getSwapProErrorAlertAction({
      isSwapProActive,
      previousAccountScope: previousAccountScopeRef.current,
      accountScope,
      accountStatus,
      hasQuoteError: Boolean(currentQuoteRes?.errorMessage),
    });
    previousAccountScopeRef.current = isSwapProActive ? accountScope : '';

    if (alertAction === ESwapProErrorAlertAction.PRESERVE) {
      return;
    }
    if (alertAction === ESwapProErrorAlertAction.UNSUPPORTED) {
      setSwapProErrorAlert({
        type: 'warning',
        title: intl.formatMessage({
          id: ETranslations.swap_page_alert_account_does_not_support_swap,
        }),
      });
    } else if (
      alertAction === ESwapProErrorAlertAction.QUOTE_ERROR &&
      currentQuoteRes?.errorMessage
    ) {
      setSwapProErrorAlert({
        type: 'critical',
        title: currentQuoteRes.errorMessage,
      });
    } else {
      setSwapProErrorAlert(undefined);
    }
  }, [
    accountScope,
    accountStatus,
    currentQuoteRes,
    intl,
    isAccountContextReady,
    isSwapProActive,
    setSwapProErrorAlert,
  ]);
}

export function useSwapLimitPriceCheck(
  fromToken?: ISwapToken,
  toToken?: ISwapToken,
) {
  const [swapLimitPriceFromAmount] = useSwapLimitPriceFromAmountAtom();
  const [swapLimitPriceToAmount] = useSwapLimitPriceToAmountAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const [swapTypeSwitchValue] = useSwapTypeSwitchAtom();
  const [, setFromInputAmount] = useSwapFromTokenAmountAtom();
  const [, setToInputAmount] = useSwapToTokenAmountAtom();
  const swapProtoToToken = useSwapProToToken();
  const [swapQuoteCurrentSelect] = useSwapQuoteCurrentSelectAtom();
  useEffect(() => {
    if (
      swapTypeSwitchValue === ESwapTabSwitchType.LIMIT &&
      swapLimitPriceFromAmount
    ) {
      setFromInputAmount({
        value: swapLimitPriceFromAmount,
        isInput: false,
      });
    }
  }, [setFromInputAmount, swapLimitPriceFromAmount, swapTypeSwitchValue]);

  useEffect(() => {
    if (
      swapTypeSwitchValue === ESwapTabSwitchType.LIMIT &&
      swapLimitPriceToAmount
    ) {
      setToInputAmount({
        value: swapLimitPriceToAmount,
        isInput: false,
      });
    }
  }, [
    setToInputAmount,
    swapLimitPriceToAmount,
    swapProTradeType,
    swapProtoToToken?.decimals,
    swapProtoToToken?.price,
    swapTypeSwitchValue,
  ]);

  useEffect(() => {
    if (swapTypeSwitchValue === ESwapTabSwitchType.TWAP) {
      return;
    }
    if (
      swapTypeSwitchValue !== ESwapTabSwitchType.LIMIT ||
      checkWrappedTokenPair({
        fromToken,
        toToken,
      })
    ) {
      let toAmount = '';
      if (
        equalTokenNoCaseSensitive({
          token1: fromToken,
          token2: swapQuoteCurrentSelect?.fromTokenInfo,
        }) &&
        equalTokenNoCaseSensitive({
          token1: toToken,
          token2: swapQuoteCurrentSelect?.toTokenInfo,
        })
      ) {
        toAmount = swapQuoteCurrentSelect?.toAmount ?? '';
      }
      if (
        checkWrappedTokenPair({
          fromToken,
          toToken,
        })
      ) {
        toAmount = swapQuoteCurrentSelect?.isWrapped
          ? (swapQuoteCurrentSelect?.toAmount ?? '')
          : '';
      }
      setToInputAmount({
        value: toAmount
          ? (getSwapDisplayAmount(toAmount, toToken?.balanceMultiplier) ?? '')
          : '',
        isInput: false,
      });
    }
  }, [
    swapQuoteCurrentSelect?.toAmount,
    swapQuoteCurrentSelect?.fromTokenInfo,
    swapQuoteCurrentSelect?.toTokenInfo,
    swapQuoteCurrentSelect?.isWrapped,
    setToInputAmount,
    setFromInputAmount,
    swapTypeSwitchValue,
    fromToken,
    toToken,
  ]);
}
