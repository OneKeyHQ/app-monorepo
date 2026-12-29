import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';

import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  useSwapStockPayTokenDisplayAtom,
  useSwapStockPayTokenPreferenceAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import type { IToken } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/types';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import { mevSwapNetworks } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  type ISpeedSwapConfig,
  type ISwapStockSpeedConfig,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { resolveSwapNetworkAccount } from './resolveSwapNetworkAccount';
import {
  ESwapStockChannelAsyncStatus,
  buildStockPayTokenDisplaySeed,
  filterStockPayTokenCandidates,
  findTokenFromCandidates,
  getTokenIdentityKey,
  resolveStockPayTokenDisplaySeed,
  upsertSwapStockPayTokenScopeCache,
} from './swapStockChannelUtils';
import { markStockUsdPriceCurrency } from './swapStockFiatValueUtils';
import {
  buildStockTokenDetailsRequestScope,
  runStockPayTokenDetailsRequest,
  shouldRefreshStockPayTokensForHistoryEvent,
  shouldSyncStockPayTokenDetail,
} from './swapStockPayTokenUtils';
import { useSwapNetworkDeriveTypeRevision } from './useSwapAccount';
import { resolveSwapBalanceAccount } from './useSwapAccount.utils';
import { getSwapStockPayTokenDisplayFromGlobalSnapshot } from './useSwapColdStartDisplayTokens';

const defaultSpeedSwapConfig: ISpeedSwapConfig = {
  provider: '',
  speedConfig: {
    spenderAddress: '',
    slippage: 0.5,
    defaultTokens: [],
    defaultLimitTokens: [],
    swapMevNetConfig: mevSwapNetworks,
  },
  supportSpeedSwap: undefined,
  onlySupportCrossChain: false,
  onlySupportSingleChain: false,
  speedDefaultSelectToken: undefined,
};

const EMPTY_DEFAULT_TOKENS: IToken[] = [];
const USD_CURRENCY_SYMBOL = '$';

type IStockPayToken = IToken & {
  balance?: string;
  networkImageSrc?: string;
  valueProps?: { value: string; currency: string };
};

type IStockPayTokenDetailsResult = {
  scope: string;
  tokens: IStockPayToken[];
  balances: Record<string, string | undefined>;
  cacheable: boolean;
};

const EMPTY_STOCK_PAY_TOKENS: IStockPayToken[] = [];

// The stock detail page's portfolio polls at this cadence. The pay token list
// keeps the same rhythm so both surfaces show balances of the same age.
const STOCK_PAY_TOKEN_DETAILS_POLLING_INTERVAL_MS =
  timerUtils.getTimeDurationMs({ seconds: 15 });

function buildStockPayTokenPreferenceScope({
  accountId,
  indexedAccountId,
  stockNetworkId,
}: {
  accountId?: string;
  indexedAccountId?: string;
  stockNetworkId: string;
}) {
  if (!stockNetworkId) {
    return '';
  }
  return `${stockNetworkId}:${
    indexedAccountId || accountId || 'no-active-account'
  }`;
}

function getNetworkLogoURI(networkId?: string) {
  if (!networkId) {
    return undefined;
  }
  return Object.values(presetNetworksMap).find(
    (network) => network.id === networkId,
  )?.logoURI;
}

function getTokenValueBN(token: Partial<ISwapToken>) {
  const fiatValueBN = new BigNumber(token.fiatValue ?? '');
  if (fiatValueBN.isFinite()) {
    return fiatValueBN;
  }
  const balanceBN = new BigNumber(token.balanceParsed ?? 0);
  const priceBN = new BigNumber(token.price ?? 0);
  const valueBN = balanceBN.multipliedBy(priceBN);
  return valueBN.isFinite() ? valueBN : new BigNumber(0);
}

function buildStockPayToken({
  token,
  detail,
}: {
  token: IToken;
  detail?: ISwapToken;
}): IStockPayToken {
  const usdDetail = markStockUsdPriceCurrency(detail);
  const balanceParsed = usdDetail?.balanceParsed ?? token.balanceParsed ?? '0';
  const price = usdDetail?.price ?? token.price;
  const fiatValue = usdDetail?.fiatValue ?? token.fiatValue;
  const currency = usdDetail?.currency ?? token.currency;
  const tokenWithValue = {
    ...token,
    ...usdDetail,
    balanceParsed,
    currency,
    price,
    fiatValue,
    speedSwapDefaultAmount:
      token.speedSwapDefaultAmount ?? usdDetail?.speedSwapDefaultAmount ?? [],
  };
  const valueBN = getTokenValueBN(tokenWithValue);
  return {
    ...tokenWithValue,
    balance: balanceParsed,
    networkImageSrc:
      detail?.networkLogoURI ?? getNetworkLogoURI(token.networkId),
    valueProps: valueBN.isFinite()
      ? {
          value: valueBN.toFixed(2),
          currency: USD_CURRENCY_SYMBOL,
        }
      : undefined,
  };
}

function sortStockPayTokens(tokens: IStockPayToken[]) {
  return tokens
    .map((token, index) => ({ token, index }))
    .toSorted((a, b) => {
      const valueCompare = getTokenValueBN(b.token).comparedTo(
        getTokenValueBN(a.token),
      );
      return valueCompare || a.index - b.index;
    })
    .map((item) => item.token);
}

export function useSwapStockPayTokens({
  currentStockTokenKey,
  disableNativePayToken,
  manualStockPayTokenKeyRef,
  payToken,
  selectPayToken,
  stockNetworkId,
  stockSpeedConfig,
  syncPayTokenDetail,
}: {
  currentStockToken?: ISwapToken;
  currentStockTokenKey: string;
  disableNativePayToken?: boolean;
  manualStockPayTokenKeyRef: MutableRefObject<string>;
  payToken?: ISwapToken;
  selectPayToken: (token: IToken, manual?: boolean) => void;
  stockNetworkId: string;
  stockSpeedConfig?: ISwapStockSpeedConfig;
  syncPayTokenDetail: (token: IToken) => void;
}) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  const [payTokenPreferenceByScope, setPayTokenPreferenceByScope] =
    useSwapStockPayTokenPreferenceAtom();
  const [payTokenDisplayByScope, setPayTokenDisplayByScope] =
    useSwapStockPayTokenDisplayAtom();
  const stockPayTokenPreferenceScope = useMemo(
    () =>
      buildStockPayTokenPreferenceScope({
        accountId: activeAccount?.account?.id,
        indexedAccountId: activeAccount?.indexedAccount?.id,
        stockNetworkId,
      }),
    [
      activeAccount?.account?.id,
      activeAccount?.indexedAccount?.id,
      stockNetworkId,
    ],
  );
  const persistedStockPayTokenKey = stockPayTokenPreferenceScope
    ? (payTokenPreferenceByScope[stockPayTokenPreferenceScope] ?? '')
    : '';
  const coldStartPayTokenDisplayRef = useRef<
    | {
        scope: string;
        token?: ISwapToken;
      }
    | undefined
  >(undefined);
  if (
    stockPayTokenPreferenceScope &&
    coldStartPayTokenDisplayRef.current?.scope !== stockPayTokenPreferenceScope
  ) {
    coldStartPayTokenDisplayRef.current = {
      scope: stockPayTokenPreferenceScope,
      token: getSwapStockPayTokenDisplayFromGlobalSnapshot({
        scope: stockPayTokenPreferenceScope,
      }),
    };
  }
  const persistedStockPayTokenDisplay = stockPayTokenPreferenceScope
    ? (payTokenDisplayByScope[stockPayTokenPreferenceScope] ??
      coldStartPayTokenDisplayRef.current?.token)
    : undefined;
  const speedSwapConfigScope = stockNetworkId;
  const { result: speedSwapConfigState, isLoading: speedSwapConfigLoading } =
    usePromiseResult(
      async () => {
        if (stockSpeedConfig?.networkId === stockNetworkId) {
          return {
            scope: speedSwapConfigScope,
            config: stockSpeedConfig.config,
          };
        }
        if (!stockNetworkId) {
          return {
            scope: speedSwapConfigScope,
            config: defaultSpeedSwapConfig,
          };
        }
        const config =
          await backgroundApiProxy.serviceSwap.fetchSpeedSwapConfig({
            networkId: stockNetworkId,
          });
        return {
          scope: speedSwapConfigScope,
          config,
        };
      },
      [speedSwapConfigScope, stockNetworkId, stockSpeedConfig],
      {
        initResult: {
          scope: '',
          config: defaultSpeedSwapConfig,
        },
        watchLoading: true,
        swrKey: speedSwapConfigScope
          ? swrKeys.swapStockSpeedConfig({ networkId: speedSwapConfigScope })
          : undefined,
        // Market's target-filtered candidates must not replace the network cache.
        swrShouldPersist: () => stockSpeedConfig?.networkId !== stockNetworkId,
      },
    );
  const speedConfigReady = speedSwapConfigState?.scope === speedSwapConfigScope;
  const defaultTokens = useMemo(
    () =>
      (speedConfigReady
        ? (speedSwapConfigState?.config?.speedConfig?.defaultTokens ??
          EMPTY_DEFAULT_TOKENS)
        : EMPTY_DEFAULT_TOKENS) as IToken[],
    [
      speedConfigReady,
      speedSwapConfigState?.config?.speedConfig?.defaultTokens,
    ],
  );

  useEffect(() => {
    manualStockPayTokenKeyRef.current = persistedStockPayTokenKey;
  }, [
    manualStockPayTokenKeyRef,
    persistedStockPayTokenKey,
    stockPayTokenPreferenceScope,
  ]);

  const stockPayTokenCandidates = useMemo(() => {
    const candidates = filterStockPayTokenCandidates(defaultTokens ?? []);
    const nonNativeTokens = candidates.filter((token) => !token.isNative);
    return nonNativeTokens.length ? nonNativeTokens : candidates;
  }, [defaultTokens]);
  const rawPayTokensValue = useMemo(() => {
    if (!stockPayTokenCandidates.length) {
      return EMPTY_DEFAULT_TOKENS;
    }
    if (!currentStockTokenKey || stockPayTokenCandidates.length === 1) {
      return stockPayTokenCandidates;
    }
    const normalizedCurrentStockTokenKey = currentStockTokenKey.toLowerCase();
    const currentStockTokenIsPayToken = stockPayTokenCandidates.some(
      (token) =>
        getTokenIdentityKey(token).toLowerCase() ===
        normalizedCurrentStockTokenKey,
    );
    if (!currentStockTokenIsPayToken) {
      return stockPayTokenCandidates;
    }
    return stockPayTokenCandidates.filter(
      (token) =>
        getTokenIdentityKey(token).toLowerCase() !==
        normalizedCurrentStockTokenKey,
    );
  }, [currentStockTokenKey, stockPayTokenCandidates]);
  const rawPayTokensRef = useRef(rawPayTokensValue);
  if (!isEqual(rawPayTokensRef.current, rawPayTokensValue)) {
    rawPayTokensRef.current = rawPayTokensValue;
  }
  const rawPayTokens = rawPayTokensRef.current;

  const rawPayTokenKeys = useMemo(
    () => rawPayTokens.map(getTokenIdentityKey).join('|'),
    [rawPayTokens],
  );
  const hasActiveAccount = Boolean(
    activeAccount?.indexedAccount?.id || activeAccount?.account?.id,
  );
  const shouldLoadPayTokenDetails = Boolean(
    speedConfigReady && rawPayTokens.length > 0,
  );
  // The pay network's derived account can change while the shared selector
  // sits on another chain, so its derive type changes key both scopes below.
  const payNetworkDeriveTypeRevision =
    useSwapNetworkDeriveTypeRevision(stockNetworkId);
  const payTokenDetailsScope = `${
    shouldLoadPayTokenDetails ? '1' : '0'
  }:${rawPayTokenKeys}:${activeAccount?.indexedAccount?.id ?? ''}:${
    activeAccount?.account?.id ?? ''
  }:${activeAccount?.deriveType ?? ''}:${activeAccount.network?.id ?? ''}:${
    activeAccount.account?.addressDetail?.address ?? ''
  }:${activeAccount.ready ? '1' : '0'}:${stockNetworkId}:${payNetworkDeriveTypeRevision}`;
  const successfulPayTokenDetailsRef = useRef<{
    scope: string;
    details: Map<string, ISwapToken>;
  }>({ scope: payTokenDetailsScope, details: new Map() });
  if (successfulPayTokenDetailsRef.current.scope !== payTokenDetailsScope) {
    successfulPayTokenDetailsRef.current = {
      scope: payTokenDetailsScope,
      details: new Map(),
    };
  }
  const currentPayTokenDetailsScopeRef = useRef(payTokenDetailsScope);
  const completedPayTokenDetailsScopeRef = useRef('');
  const explicitPayTokenDetailsRevalidationScopeRef = useRef('');
  currentPayTokenDetailsScopeRef.current = payTokenDetailsScope;
  const {
    result: payTokenDetailsState,
    isLoading: payTokenDetailsLoading,
    run: reloadPayTokenDetails,
  } = usePromiseResult<IStockPayTokenDetailsResult>(
    async () => {
      const requestScope = payTokenDetailsScope;
      const requestPayTokenDetailsCache =
        successfulPayTokenDetailsRef.current.details;
      const shouldExplicitlyRevalidate =
        explicitPayTokenDetailsRevalidationScopeRef.current === requestScope;
      if (shouldExplicitlyRevalidate) {
        explicitPayTokenDetailsRevalidationScopeRef.current = '';
      }
      const requestMode =
        shouldExplicitlyRevalidate ||
        completedPayTokenDetailsScopeRef.current === requestScope
          ? 'revalidate'
          : 'dedupe';
      const completeRequestScope = <T>(result: T) => {
        if (currentPayTokenDetailsScopeRef.current === requestScope) {
          completedPayTokenDetailsScopeRef.current = requestScope;
        }
        return result;
      };
      if (!shouldLoadPayTokenDetails) {
        return completeRequestScope({
          scope: payTokenDetailsScope,
          tokens: [] as IStockPayToken[],
          balances: {} as Record<string, string | undefined>,
          cacheable: false,
        });
      }
      if (!hasActiveAccount) {
        const tokens = sortStockPayTokens(
          rawPayTokens.map((token) => buildStockPayToken({ token })),
        );
        return completeRequestScope({
          scope: payTokenDetailsScope,
          tokens,
          balances: tokens.reduce<Record<string, string | undefined>>(
            (acc, token) => {
              acc[getTokenIdentityKey(token)] = token.balanceParsed ?? '0';
              return acc;
            },
            {},
          ),
          cacheable: false,
        });
      }

      const accountRequestMap = new Map<
        string,
        Promise<
          | {
              id?: string;
              address?: string;
            }
          | undefined
        >
      >();
      const getNetworkAccount = (tokenNetworkId: string) => {
        const cachedRequest = accountRequestMap.get(tokenNetworkId);
        if (cachedRequest) {
          return cachedRequest;
        }
        const request = (async () => {
          const account = await resolveSwapBalanceAccount({
            activeAccount,
            networkId: tokenNetworkId,
            resolveNetworkAccount: async () => {
              const result = await resolveSwapNetworkAccount({
                accountId: activeAccount.account?.id,
                indexedAccountId: activeAccount.indexedAccount?.id,
                dbAccount: activeAccount.dbAccount,
                networkId: tokenNetworkId,
              });
              return result.account;
            },
          });
          return account
            ? { id: account.id, address: account.addressDetail?.address }
            : undefined;
        })();
        accountRequestMap.set(tokenNetworkId, request);
        return request;
      };

      let hasAuthoritativeBalance = true;
      const tokens = await Promise.all(
        rawPayTokens.map(async (token) => {
          try {
            const networkAccount = await getNetworkAccount(token.networkId);
            if (!networkAccount?.id || !networkAccount?.address) {
              hasAuthoritativeBalance = false;
              return buildStockPayToken({
                token,
                detail: requestPayTokenDetailsCache.get(
                  getTokenIdentityKey(token),
                ),
              });
            }
            const details = await runStockPayTokenDetailsRequest({
              mode: requestMode,
              scope: buildStockTokenDetailsRequestScope({
                protocol: EProtocolOfExchange.STOCK,
                networkId: token.networkId,
                contractAddress: token.contractAddress,
                accountId: networkAccount.id,
                accountAddress: networkAccount.address,
                currency: 'usd',
              }),
              request: () =>
                backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
                  protocol: EProtocolOfExchange.STOCK,
                  networkId: token.networkId,
                  contractAddress: token.contractAddress,
                  accountId: networkAccount.id,
                  accountAddress: networkAccount.address,
                  currency: 'usd',
                }),
            });
            const firstDetail = details?.find((detail) =>
              equalTokenNoCaseSensitive({ token1: detail, token2: token }),
            );
            if (firstDetail?.balanceParsed !== undefined) {
              const detail = {
                ...firstDetail,
                accountAddress: networkAccount.address,
              };
              requestPayTokenDetailsCache.set(
                getTokenIdentityKey(token),
                detail,
              );
              return buildStockPayToken({ token, detail });
            }
            hasAuthoritativeBalance = false;
            return buildStockPayToken({
              token,
              detail: requestPayTokenDetailsCache.get(
                getTokenIdentityKey(token),
              ),
            });
          } catch {
            hasAuthoritativeBalance = false;
            return buildStockPayToken({
              token,
              detail: requestPayTokenDetailsCache.get(
                getTokenIdentityKey(token),
              ),
            });
          }
        }),
      );
      const sortedTokens = sortStockPayTokens(tokens);
      return completeRequestScope({
        scope: payTokenDetailsScope,
        tokens: sortedTokens,
        balances: Object.fromEntries(
          sortedTokens.map((token) => [
            getTokenIdentityKey(token),
            token.balanceParsed ?? '0',
          ]),
        ),
        cacheable: hasAuthoritativeBalance,
      });
    },
    [
      activeAccount,
      hasActiveAccount,
      payTokenDetailsScope,
      rawPayTokens,
      shouldLoadPayTokenDetails,
    ],
    {
      initResult: {
        scope: '',
        tokens: [] as IStockPayToken[],
        balances: {} as Record<string, string | undefined>,
        cacheable: false,
      },
      watchLoading: shouldLoadPayTokenDetails,
      revalidateOnFocus: true,
      // Keep the interval identity stable. The callback itself exits while
      // the speed config or token candidates are still loading; changing the
      // interval here would make usePromiseResult wait a full 15 seconds
      // before the first authoritative balance request.
      pollingInterval: STOCK_PAY_TOKEN_DETAILS_POLLING_INTERVAL_MS,
      swrKey: shouldLoadPayTokenDetails
        ? swrKeys.swapStockPayTokenDetails({
            scope: payTokenDetailsScope,
          })
        : undefined,
      // Only a real balance response may seed the next cold start: the
      // no-account placeholder carries zeroed balances that would otherwise be
      // replayed as if they were the account's funds. Same rule as the market
      // stock caches, which never persist a failed or empty payload.
      swrShouldPersist: (result) =>
        hasActiveAccount && result.cacheable && result.tokens.length > 0,
    },
  );
  // The request scope follows the shared `num: 0` account, which a funding
  // modal can switch to another chain while this panel cannot refetch. Pay
  // token balances belong to the wallet, so show its last result meanwhile.
  const payTokenDetailsOwnerScope = `${
    shouldLoadPayTokenDetails ? '1' : '0'
  }:${rawPayTokenKeys}:${
    activeAccount?.indexedAccount?.id || activeAccount?.account?.id || ''
  }:${stockNetworkId}:${payNetworkDeriveTypeRevision}`;
  const lastPayTokenDetailsRef = useRef<{
    ownerScope: string;
    result: IStockPayTokenDetailsResult;
  }>(undefined);
  if (payTokenDetailsState.scope === payTokenDetailsScope) {
    lastPayTokenDetailsRef.current = {
      ownerScope: payTokenDetailsOwnerScope,
      result: payTokenDetailsState,
    };
  }
  const shownPayTokenDetails =
    lastPayTokenDetailsRef.current?.ownerScope === payTokenDetailsOwnerScope
      ? lastPayTokenDetailsRef.current.result
      : undefined;
  const payTokenDetailsReady = Boolean(shownPayTokenDetails);
  const payTokens = shownPayTokenDetails?.tokens ?? EMPTY_STOCK_PAY_TOKENS;
  const selectablePayTokens = useMemo(
    () =>
      disableNativePayToken
        ? payTokens.filter((token) => !token.isNative)
        : payTokens,
    [disableNativePayToken, payTokens],
  );
  const activeSelectablePayToken = useMemo(
    () =>
      findTokenFromCandidates({
        candidates: selectablePayTokens,
        token: payToken,
      }),
    [payToken, selectablePayTokens],
  );
  const payTokenBalances = shownPayTokenDetails?.balances;
  const displayPayTokenCandidate = useMemo(
    () =>
      resolveStockPayTokenDisplaySeed({
        allowPersistedTokenFallback: !speedConfigReady || !payTokenDetailsReady,
        balances: payTokenBalances,
        candidates: selectablePayTokens,
        persistedToken: persistedStockPayTokenDisplay,
        persistedTokenKey: persistedStockPayTokenKey,
        selectedToken: payToken,
      }),
    [
      payToken,
      payTokenBalances,
      payTokenDetailsReady,
      persistedStockPayTokenDisplay,
      persistedStockPayTokenKey,
      selectablePayTokens,
      speedConfigReady,
    ],
  );
  const displayPayToken = displayPayTokenCandidate as ISwapToken | undefined;

  useEffect(() => {
    if (!shouldLoadPayTokenDetails) {
      return;
    }
    const handleSwapHistoryStatusUpdate = ({
      fromToken,
      toToken,
    }: {
      fromToken?: ISwapToken;
      toToken?: ISwapToken;
    }) => {
      if (
        shouldRefreshStockPayTokensForHistoryEvent({
          fromToken,
          rawPayTokens,
          toToken,
        })
      ) {
        explicitPayTokenDetailsRevalidationScopeRef.current =
          payTokenDetailsScope;
        void reloadPayTokenDetails();
      }
    };
    appEventBus.on(
      EAppEventBusNames.SwapTxHistoryStatusUpdate,
      handleSwapHistoryStatusUpdate,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.SwapTxHistoryStatusUpdate,
        handleSwapHistoryStatusUpdate,
      );
    };
  }, [
    payTokenDetailsScope,
    rawPayTokens,
    reloadPayTokenDetails,
    shouldLoadPayTokenDetails,
  ]);

  useEffect(() => {
    const manualPayTokenKey = manualStockPayTokenKeyRef.current;
    if (!stockPayTokenPreferenceScope || !manualPayTokenKey || !payToken) {
      return;
    }
    if (manualPayTokenKey !== getTokenIdentityKey(payToken)) {
      return;
    }
    setPayTokenPreferenceByScope((prev) => {
      if (prev[stockPayTokenPreferenceScope] === manualPayTokenKey) {
        return prev;
      }
      return upsertSwapStockPayTokenScopeCache({
        cache: prev,
        scope: stockPayTokenPreferenceScope,
        value: manualPayTokenKey,
      });
    });
  }, [
    manualStockPayTokenKeyRef,
    payToken,
    setPayTokenPreferenceByScope,
    stockPayTokenPreferenceScope,
  ]);

  useEffect(() => {
    if (
      !stockPayTokenPreferenceScope ||
      !payTokenDetailsReady ||
      !displayPayTokenCandidate
    ) {
      return;
    }
    const liveDisplayPayToken = findTokenFromCandidates({
      candidates: selectablePayTokens,
      token: displayPayTokenCandidate,
    });
    if (!liveDisplayPayToken) {
      return;
    }
    const nextDisplaySeed = buildStockPayTokenDisplaySeed(
      liveDisplayPayToken as ISwapToken,
    );
    setPayTokenDisplayByScope((prev) => {
      if (isEqual(prev[stockPayTokenPreferenceScope], nextDisplaySeed)) {
        return prev;
      }
      return upsertSwapStockPayTokenScopeCache({
        cache: prev,
        scope: stockPayTokenPreferenceScope,
        value: nextDisplaySeed,
      });
    });
  }, [
    displayPayTokenCandidate,
    payTokenDetailsReady,
    selectablePayTokens,
    setPayTokenDisplayByScope,
    stockPayTokenPreferenceScope,
  ]);

  useEffect(() => {
    if (!payTokenDetailsReady || !activeSelectablePayToken) {
      return;
    }
    if (
      shouldSyncStockPayTokenDetail({
        currentToken: payToken,
        nextToken: activeSelectablePayToken,
      })
    ) {
      syncPayTokenDetail(activeSelectablePayToken);
    }
  }, [
    activeSelectablePayToken,
    payToken,
    payTokenDetailsReady,
    syncPayTokenDetail,
  ]);

  useEffect(() => {
    if (
      !speedConfigReady ||
      selectablePayTokens.length === 0 ||
      !payTokenDetailsReady
    ) {
      return;
    }

    const nextPayToken = findTokenFromCandidates({
      candidates: selectablePayTokens,
      token: displayPayTokenCandidate,
    });
    if (!nextPayToken) {
      return;
    }
    if (
      activeSelectablePayToken &&
      (manualStockPayTokenKeyRef.current ===
        getTokenIdentityKey(activeSelectablePayToken) ||
        equalTokenNoCaseSensitive({
          token1: activeSelectablePayToken,
          token2: nextPayToken,
        }))
    ) {
      return;
    }

    selectPayToken(nextPayToken, false);
  }, [
    activeSelectablePayToken,
    displayPayTokenCandidate,
    manualStockPayTokenKeyRef,
    payToken,
    payTokenDetailsReady,
    selectablePayTokens,
    selectPayToken,
    speedConfigReady,
  ]);

  const payTokenStatus = useMemo(() => {
    const speedSwapConfigBlockingLoading =
      speedSwapConfigLoading && !speedConfigReady;
    const payTokenDetailsBlockingLoading =
      payTokenDetailsLoading && !payTokenDetailsReady;
    if (!stockNetworkId) {
      return ESwapStockChannelAsyncStatus.Idle;
    }
    if (
      speedSwapConfigBlockingLoading ||
      !speedConfigReady ||
      (shouldLoadPayTokenDetails &&
        (!payTokenDetailsReady || payTokenDetailsBlockingLoading))
    ) {
      return ESwapStockChannelAsyncStatus.Initializing;
    }
    if (selectablePayTokens.length === 0) {
      return ESwapStockChannelAsyncStatus.Empty;
    }
    if (!activeSelectablePayToken) {
      return ESwapStockChannelAsyncStatus.Initializing;
    }
    return ESwapStockChannelAsyncStatus.Ready;
  }, [
    activeSelectablePayToken,
    payTokenDetailsReady,
    payTokenDetailsLoading,
    selectablePayTokens.length,
    shouldLoadPayTokenDetails,
    speedConfigReady,
    speedSwapConfigLoading,
    stockNetworkId,
  ]);
  const speedSwapConfigBlockingLoading =
    speedSwapConfigLoading && !speedConfigReady;
  const payTokenDetailsBlockingLoading =
    payTokenDetailsLoading && !payTokenDetailsReady;
  const stockPayTokenOptionsLoading =
    speedSwapConfigBlockingLoading ||
    (shouldLoadPayTokenDetails &&
      (!payTokenDetailsReady || payTokenDetailsBlockingLoading));

  return {
    displayPayToken,
    payTokenStatus,
    payTokenOptionsLoading: !!stockPayTokenOptionsLoading,
    payTokens,
    selectablePayTokens,
    speedConfigReady,
  };
}
