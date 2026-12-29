import type { PropsWithChildren } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { IPageNavigationProp } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  StockDetailProvider,
  useStockDetail,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import {
  type EJotaiContextStoreNames,
  useSwapStockIssuerPreferencePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import {
  EModalSwapRoutes,
  type IModalSwapParamList,
} from '@onekeyhq/shared/src/routes/swap';
import { normalizeStockIssuer } from '@onekeyhq/shared/src/utils/stockTokenVariant';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketStockDetailPreview,
  IMarketStockPublicItem,
  IMarketStockTokenVariant,
} from '@onekeyhq/shared/types/marketV2';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  ESwapStockTradeSide,
  getTokenIdentityKey,
  isSwapStockTokenKeySettled,
  settleSwapStockTokenKey,
  unsettleSwapStockTokenKey,
} from '../../hooks/swapStockChannelUtils';
import { ESwapStockChannelAsyncStatus } from '../../hooks/useSwapStockChannel';
import {
  useSwapStockFundedNetworks,
  useSwapStockFundingAccount,
} from '../../hooks/useSwapStockFundedNetworks';
import { useSwapTokenRiskCheck } from '../../hooks/useSwapTokenRiskCheck';
import {
  getSwapStockFundingOwnerKey,
  getTradableStockVariantNetworkIds,
} from '../../utils/swapStockFundedNetworks';
import {
  type ISwapStockAvailability,
  type ISwapStockDisplayScope,
  type ISwapStockSelectionKind,
  type ISwapStockSelectionOperation,
  type ISwapStockTokenIdentityResult,
  fetchSwapStockSelection,
  fetchSwapStockTokenIdentity,
  fetchSwapStockVariantToken,
  getCachedSwapStockAssetPreview,
  getCachedSwapStockDisplayVariants,
  getCachedSwapStockId,
  getCachedSwapStockSelection,
  getCachedSwapStockVariantToken,
  resolveSwapStockAutoVariant,
  resolveSwapStockAvailability,
  resolveSwapStockLoadingScopes,
  resolveSwapStockSelectionToken,
  resolveSwapStockTokenSelectionKind,
} from '../../utils/swapStockMarketData';

import { useSwapStockTradeContext } from './SwapStockTradeProvider';

type ISwapStockSelection = {
  storeName: EJotaiContextStoreNames;
  cancelSelection: () => void;
  selecting: boolean;
  stockSelectionPending: boolean;
  displayStockId?: string;
  displayTokenVariants: IMarketStockTokenVariant[];
  loadingScopes: ReturnType<typeof resolveSwapStockLoadingScopes>;
  pendingStock?: IMarketStockDetailPreview;
  selectedStockPreview?: IMarketStockDetailPreview;
  availability: ISwapStockAvailability;
  selectionError: boolean;
  retrySelection: () => Promise<boolean>;
  // The stock behind the current token is still unknown, which is not the same
  // as a token that has no stock.
  identityResolutionPending: boolean;
  identityResolutionError: boolean;
  retryIdentityResolution: () => void;
  selectStock: (
    stock: IMarketStockPublicItem,
    query?: string,
  ) => Promise<boolean>;
  selectVariant: (variant: IMarketStockTokenVariant) => Promise<boolean>;
  // A hand pick from the issuer list: also remembers the issuer once the
  // switch commits (not when a risk prompt is cancelled).
  pickVariant: (variant: IMarketStockTokenVariant) => Promise<boolean>;
  selectToken: (token: ISwapToken) => Promise<boolean>;
};

const SwapStockSelectionContext = createContext<
  ISwapStockSelection | undefined
>(undefined);

// Upper bound for holding the trade target while the automatic issuer switch
// is undecided (variant list) or in flight (target token), so a stalled
// request cannot hide it.
const AUTO_VARIANT_WAIT_MS = 8000;

function withAutoVariantTimeout<T>(request: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new OneKeyLocalError('Stock variant switch timed out')),
      AUTO_VARIANT_WAIT_MS,
    );
  });
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
}

function SwapStockSelectionProvider({
  children,
  identityResolutionPending,
  identityResolutionError,
  retryIdentityResolution,
  storeName,
}: PropsWithChildren<
  Pick<
    ISwapStockSelection,
    | 'identityResolutionPending'
    | 'identityResolutionError'
    | 'retryIdentityResolution'
  > & { storeName: EJotaiContextStoreNames }
>) {
  const locale = useLocaleVariant().toLowerCase();
  const {
    stockId,
    stockDetail,
    stockPreview: committedStockPreview,
    tokenVariants,
    isTokenVariantPending,
    isTokenVariantsError,
    isTokenVariantsFresh,
    defaultTokenId,
  } = useStockDetail();
  const {
    currentStockToken,
    selectStockSwapToken,
    stockTokenStatus,
    tradeSide,
  } = useSwapStockTradeContext();
  // Balances steer only what a buy defaults to. On the Sell side the stock
  // token is what gets spent, so the pay network says nothing about it.
  const isBuySide = tradeSide === ESwapStockTradeSide.Buy;
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const checkRiskToken = useSwapTokenRiskCheck();
  const [{ issuer: preferredIssuer }, setIssuerPreference] =
    useSwapStockIssuerPreferencePersistAtom();
  const [operation, setOperation] = useState<ISwapStockSelectionOperation>({
    phase: 'idle',
  });
  const [selectedStockPreview, setSelectedStockPreview] =
    useState<IMarketStockDetailPreview>();
  const requestRef = useRef(0);
  // The automatic switch in flight, with the account it was settled for.
  const pendingAutoSwitchRef = useRef<
    | { tokenKey: string; settledFor: string; decisionAccountKey?: string }
    | undefined
  >(undefined);
  const retrySelectionRef = useRef<(() => Promise<boolean>) | undefined>(
    undefined,
  );
  const currentStockIdRef = useRef<string | undefined>(undefined);
  currentStockIdRef.current =
    resolveMarketStockId(currentStockToken ?? {}) ?? stockId;
  const identity = getTokenIdentityKey(currentStockToken);
  const selectedVariant = tokenVariants.find(
    (variant) =>
      currentStockToken &&
      equalTokenNoCaseSensitive({ token1: variant, token2: currentStockToken }),
  );
  const selecting =
    operation.phase === 'resolving' || operation.phase === 'checkingRisk';
  const tickerOperation =
    (operation.phase === 'resolving' || operation.phase === 'applying') &&
    operation.kind === 'ticker'
      ? operation
      : undefined;
  const displayTargetStockId = tickerOperation?.stockPreview
    ? resolveMarketStockId(tickerOperation.stockPreview)
    : tickerOperation?.targetStockId;
  const targetVariants =
    tickerOperation?.tokenVariants ??
    (displayTargetStockId === stockId &&
    !isTokenVariantPending &&
    !isTokenVariantsError
      ? tokenVariants
      : undefined);
  // Display readiness must not delay committing a known trade token. Keep
  // the previous title and positions together until the target list arrives.
  const displayScope = useMemo(() => {
    if (!tickerOperation)
      return operation.previousDisplay &&
        (operation.phase === 'checkingRisk' ||
          isTokenVariantPending ||
          isTokenVariantsError)
        ? operation.previousDisplay
        : undefined;
    if (targetVariants === undefined) return tickerOperation.previousDisplay;
    return {
      stockId: displayTargetStockId,
      tokenVariants: targetVariants,
      stockPreview: tickerOperation.stockPreview,
    };
  }, [
    tickerOperation,
    targetVariants,
    displayTargetStockId,
    operation,
    isTokenVariantPending,
    isTokenVariantsError,
  ]);
  const displayStockId = displayScope ? displayScope.stockId : stockId;
  const displayTokenVariants = displayScope?.tokenVariants ?? tokenVariants;
  const pendingStock = displayScope?.stockPreview;
  const currentDisplay = useMemo<ISwapStockDisplayScope>(
    () => ({
      stockId: displayStockId,
      tokenVariants: displayTokenVariants,
      stockPreview:
        pendingStock ??
        (selectedStockPreview?.stockId === displayStockId
          ? selectedStockPreview
          : undefined) ??
        (stockId === displayStockId
          ? (stockDetail ?? committedStockPreview)
          : undefined),
    }),
    [
      displayStockId,
      displayTokenVariants,
      pendingStock,
      selectedStockPreview,
      stockId,
      stockDetail,
      committedStockPreview,
    ],
  );
  const isDisplayPending = Boolean(
    (tickerOperation && targetVariants === undefined) ||
    (displayScope && displayScope.stockId !== stockId),
  );
  const selectionError = operation.phase === 'failed';

  // Only the first token this page shows can be implicit (restored, or the
  // default loader's pick); any later token came from a user action. The token
  // is held in the loading state until it is decided, so one about to move is
  // never shown. Decide only from a fetched list: a persisted cache can still
  // carry an issuer that has since been retired, and the decision is final.
  //
  // Final for the account that pays, that is: a buy default follows where the
  // account holds pay tokens, so the token on screen when the account changes
  // counts as a first token again and is decided for the new account. Selling
  // spends the stock token itself and keeps one decision across accounts.
  const [, setSettledVersion] = useState(0);
  // Not the account key: its derive type follows the selected network, and a
  // network change is not another account.
  const fundingAccountKey = getSwapStockFundingOwnerKey(
    useSwapStockFundingAccount(),
  );
  const decisionAccountKey = isBuySide ? fundingAccountKey : undefined;
  const fundingAccountKeyRef = useRef(fundingAccountKey);
  fundingAccountKeyRef.current = fundingAccountKey;
  const firstTokenRef = useRef<
    { accountKey: string | undefined; tokenKey: string } | undefined
  >(undefined);
  const firstToken = firstTokenRef.current;
  const firstTokenKey =
    firstToken && firstToken.accountKey === decisionAccountKey
      ? firstToken.tokenKey
      : undefined;
  // Tokens an explicit entry brought in (Market's Buy/Sell) arrive settled.
  const isAutoVariantCandidate = Boolean(
    identity &&
    (firstTokenKey ?? identity) === identity &&
    !isSwapStockTokenKeySettled(identity, decisionAccountKey),
  );
  const isAutoVariantListReady =
    isTokenVariantsFresh && !isTokenVariantPending && !!selectedVariant;
  const fundedNetworks = useSwapStockFundedNetworks({
    networkIds: getTradableStockVariantNetworkIds(tokenVariants),
    enabled: isBuySide && isAutoVariantCandidate,
  });
  const fundedLookup = isBuySide ? fundedNetworks.lookup : undefined;
  // Undefined off the buy side, where the lookup above is not enabled.
  const autoVariantFundedNetworkIds = fundedNetworks.fundedNetworkIds;
  // The balance answer, or the end of its wait: decide once, with whichever.
  const isAutoVariantFundingReady = fundedNetworks.isSettled;
  // Nothing more will arrive to decide with: keep the token as it is.
  const isAutoVariantListBlocked =
    isTokenVariantsError ||
    identityResolutionError ||
    (isTokenVariantsFresh && !selectedVariant);
  const autoVariantTarget = useMemo(
    () =>
      isAutoVariantCandidate &&
      isAutoVariantListReady &&
      isAutoVariantFundingReady &&
      selectedVariant
        ? resolveSwapStockAutoVariant({
            variants: tokenVariants,
            current: selectedVariant,
            defaultTokenId,
            preferredIssuer,
            fundedNetworkIds: autoVariantFundedNetworkIds,
          })
        : undefined,
    [
      autoVariantFundedNetworkIds,
      defaultTokenId,
      isAutoVariantCandidate,
      isAutoVariantFundingReady,
      isAutoVariantListReady,
      preferredIssuer,
      selectedVariant,
      tokenVariants,
    ],
  );
  const isAutoVariantPending =
    isAutoVariantCandidate &&
    operation.phase === 'idle' &&
    (!!autoVariantTarget ||
      (!isAutoVariantListBlocked &&
        (!isAutoVariantListReady || !isAutoVariantFundingReady)));
  const loadingScopes = useMemo(() => {
    const scopes = resolveSwapStockLoadingScopes({
      operation,
      currentTokenKey: identity,
      isTokenVariantPending,
      isAutoVariantPending,
    });
    return { ...scopes, stock: isDisplayPending || scopes.stock };
  }, [
    identity,
    isAutoVariantPending,
    isDisplayPending,
    isTokenVariantPending,
    operation,
  ]);
  const stockSelectionPending = loadingScopes.stock;
  const availability = resolveSwapStockAvailability({
    pending:
      operation.phase === 'checkingRisk' ||
      loadingScopes.tradeTarget ||
      isTokenVariantPending ||
      stockTokenStatus === ESwapStockChannelAsyncStatus.Initializing ||
      Boolean(currentStockToken && !stockId && !identityResolutionError),
    failed: isTokenVariantsError || identityResolutionError,
    selectedVariant,
  });
  useEffect(() => {
    if (
      (operation.phase === 'idle' || operation.phase === 'failed') &&
      operation.previousDisplay &&
      !isTokenVariantPending &&
      !isTokenVariantsError
    ) {
      setOperation({ ...operation, previousDisplay: undefined });
      return;
    }
    // The fetched token may commit before its variant list catches up.
    if (
      operation.phase === 'applying' &&
      operation.tokenKey === identity &&
      !isTokenVariantPending &&
      !isDisplayPending &&
      (operation.kind !== 'ticker' ||
        (stockId === displayStockId && !isTokenVariantsError))
    ) {
      setOperation({ phase: 'idle' });
    }
  }, [
    identity,
    displayStockId,
    stockId,
    isDisplayPending,
    isTokenVariantsError,
    isTokenVariantPending,
    operation,
  ]);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const cancelSelection = useCallback(() => {
    requestRef.current += 1;
    setOperation((current) =>
      current.phase === 'applying' && current.tokenKey === identityRef.current
        ? current
        : { phase: 'idle', previousDisplay: current.previousDisplay },
    );
    setSelectedStockPreview((preview) =>
      preview?.stockId.toUpperCase() ===
      currentStockIdRef.current?.toUpperCase()
        ? preview
        : undefined,
    );
  }, []);
  const retrySelection = useCallback(() => {
    const retry = retrySelectionRef.current;
    return retry ? retry() : Promise.resolve(false);
  }, []);
  useEffect(() => {
    requestRef.current += 1;
    // An automatic switch is settled when it starts. One dropped here by an
    // account change was never decided: its account picks again on return.
    const pendingAutoSwitch = pendingAutoSwitchRef.current;
    if (
      pendingAutoSwitch &&
      pendingAutoSwitch.decisionAccountKey !== decisionAccountKey
    ) {
      pendingAutoSwitchRef.current = undefined;
      unsettleSwapStockTokenKey(
        pendingAutoSwitch.tokenKey,
        pendingAutoSwitch.settledFor,
      );
      setSettledVersion((version) => version + 1);
    }
    setOperation((current) =>
      current.phase === 'applying' && current.tokenKey === identity
        ? current
        : { phase: 'idle', previousDisplay: current.previousDisplay },
    );
    setSelectedStockPreview((preview) =>
      preview?.stockId.toUpperCase() ===
      currentStockIdRef.current?.toUpperCase()
        ? preview
        : undefined,
    );
    // A selection still resolving was picked with the previous account's
    // balances: another account drops it, as another token does.
  }, [identity, decisionAccountKey]);
  useEffect(
    () => () => {
      requestRef.current += 1;
    },
    [],
  );

  const select = useCallback(
    async ({
      kind,
      fetchToken,
      stockPreview,
      targetStockId = resolveMarketStockId(stockPreview ?? {}),
      tokenVariants: initialVariants,
      previousDisplay,
      hasCachedToken = false,
      silent = false,
      onCommitted,
    }: {
      kind: ISwapStockSelectionKind;
      fetchToken: (
        onVariantsResolved: (
          variants: IMarketStockTokenVariant[],
          stockId?: string,
        ) => void,
      ) => Promise<ISwapToken>;
      stockPreview?: IMarketStockDetailPreview;
      targetStockId?: string;
      tokenVariants?: IMarketStockTokenVariant[];
      previousDisplay?: ISwapStockDisplayScope;
      hasCachedToken?: boolean;
      // Automatic switches keep the current token on failure: no error
      // state and no risk prompt the user did not ask for.
      silent?: boolean;
      // Runs once the token is actually applied (after a risk confirm).
      onCommitted?: () => void;
    }) => {
      requestRef.current += 1;
      const request = requestRef.current;
      const initialIdentity = identityRef.current;
      // A user's own pick ends the implicit correction of the first token, so
      // a variant list landing during its risk prompt cannot replace it.
      if (!silent && initialIdentity) {
        settleSwapStockTokenKey(initialIdentity, fundingAccountKeyRef.current);
        setSettledVersion((version) => version + 1);
      }
      // Cached data needs only the risk check. Keep the committed display
      // coherent until that check permits the new token to commit.
      setOperation(
        hasCachedToken
          ? { phase: 'checkingRisk', kind, previousDisplay }
          : {
              phase: 'resolving',
              kind,
              stockPreview,
              targetStockId,
              tokenVariants: initialVariants,
              previousDisplay,
            },
      );
      try {
        let resolvedVariants = initialVariants;
        const token = await fetchToken((variants, resolvedStockId) => {
          if (
            request !== requestRef.current ||
            initialIdentity !== identityRef.current
          )
            return;
          resolvedVariants = variants;
          setOperation((previous) =>
            previous.phase === 'resolving'
              ? {
                  ...previous,
                  tokenVariants: variants,
                  targetStockId: resolvedStockId ?? previous.targetStockId,
                }
              : previous,
          );
        });
        if (
          request !== requestRef.current ||
          initialIdentity !== identityRef.current
        )
          return false;
        const commitSelection = () => {
          if (
            request === requestRef.current &&
            initialIdentity === identityRef.current
          ) {
            if (stockPreview) setSelectedStockPreview(stockPreview);
            setOperation({
              phase: 'applying',
              kind,
              tokenKey: getTokenIdentityKey(token),
              stockPreview,
              targetStockId: resolveMarketStockId(token) ?? targetStockId,
              tokenVariants: resolvedVariants,
              previousDisplay,
            });
            selectStockSwapToken(token, {
              resetReceiveAmount: true,
              manual: !silent,
            });
            onCommitted?.();
          }
        };
        const isRiskToken = await checkRiskToken(token);
        if (
          request !== requestRef.current ||
          initialIdentity !== identityRef.current
        ) {
          return false;
        }
        if (isRiskToken) {
          setOperation({ phase: 'idle', previousDisplay });
          // An automatic switch never raises a prompt the user did not ask for.
          if (silent) return false;
          navigation.pushModal(EModalRoutes.SwapModal, {
            screen: EModalSwapRoutes.TokenRiskReminder,
            params: {
              storeName,
              token,
              onConfirm: (close) => {
                close();
                commitSelection();
              },
            },
          });
        } else {
          commitSelection();
        }
        return true;
      } catch (_error) {
        if (request === requestRef.current)
          setOperation(
            silent
              ? { phase: 'idle', previousDisplay }
              : { phase: 'failed', kind, previousDisplay },
          );
        return false;
      }
    },
    [checkRiskToken, navigation, selectStockSwapToken, storeName],
  );
  const selectStock = useCallback(
    (stock: IMarketStockPublicItem, query?: string) => {
      const retry = () => {
        const cached = getCachedSwapStockSelection(
          stock,
          query,
          locale,
          preferredIssuer,
          fundedLookup,
        );
        return select({
          kind: 'ticker',
          fetchToken: async (onVariantsResolved) =>
            cached ??
            fetchSwapStockSelection(
              stock,
              query,
              locale,
              preferredIssuer,
              onVariantsResolved,
              fundedLookup,
            ),
          stockPreview: stock,
          tokenVariants: getCachedSwapStockDisplayVariants(
            stock.stockId,
            locale,
          ),
          hasCachedToken: Boolean(cached),
          previousDisplay: currentDisplay,
        });
      };
      retrySelectionRef.current = retry;
      return retry();
    },
    [locale, preferredIssuer, select, currentDisplay, fundedLookup],
  );
  const requestVariant = useCallback(
    (variant: IMarketStockTokenVariant, onCommitted?: () => void) => {
      if (!stockId) return Promise.resolve(false);
      const retry = () => {
        const cached = getCachedSwapStockVariantToken(variant, stockId, locale);
        return select({
          kind: 'variant',
          fetchToken: async () =>
            cached ?? fetchSwapStockVariantToken(variant, stockId, locale),
          hasCachedToken: Boolean(cached),
          onCommitted,
        });
      };
      retrySelectionRef.current = retry;
      return retry();
    },
    [locale, select, stockId],
  );
  const selectVariant = useCallback(
    (variant: IMarketStockTokenVariant) => requestVariant(variant),
    [requestVariant],
  );
  const pickVariant = useCallback(
    (variant: IMarketStockTokenVariant) => {
      const issuer = normalizeStockIssuer(variant.issuer);
      return requestVariant(variant, () =>
        setIssuerPreference((previous) =>
          previous.issuer === issuer ? previous : { issuer },
        ),
      );
    },
    [requestVariant, setIssuerPreference],
  );
  const selectToken = useCallback(
    (token: ISwapToken) => {
      const retry = () => {
        const stockPreview = getCachedSwapStockAssetPreview(token, locale);
        const targetStockId =
          getCachedSwapStockId(token, locale) ??
          token.stock?.underlyingAssetTicker?.trim().toUpperCase();
        const kind =
          stockPreview?.stockId === currentStockIdRef.current
            ? 'token'
            : resolveSwapStockTokenSelectionKind(
                token,
                currentStockIdRef.current,
              );
        return select({
          kind,
          fetchToken: () => resolveSwapStockSelectionToken(token, locale),
          stockPreview,
          targetStockId,
          tokenVariants: targetStockId
            ? getCachedSwapStockDisplayVariants(targetStockId, locale)
            : undefined,
          hasCachedToken: Boolean(stockPreview),
          previousDisplay: currentDisplay,
        });
      };
      retrySelectionRef.current = retry;
      return retry();
    },
    [locale, select, currentDisplay],
  );

  const markSettled = useCallback((key: string) => {
    settleSwapStockTokenKey(key, fundingAccountKeyRef.current);
    setSettledVersion((version) => version + 1);
  }, []);
  useEffect(() => {
    if (!identity) return;
    if (
      !firstTokenRef.current ||
      firstTokenRef.current.accountKey !== decisionAccountKey
    ) {
      firstTokenRef.current = {
        accountKey: decisionAccountKey,
        tokenKey: identity,
      };
    }
    if (identity !== firstTokenRef.current.tokenKey) {
      settleSwapStockTokenKey(identity, fundingAccountKeyRef.current);
      return;
    }
    if (
      isSwapStockTokenKeySettled(identity, decisionAccountKey) ||
      operation.phase !== 'idle'
    ) {
      return;
    }
    if (autoVariantTarget && stockId) {
      markSettled(identity);
      const pendingAutoSwitch = {
        tokenKey: identity,
        settledFor: fundingAccountKeyRef.current,
        decisionAccountKey,
      };
      pendingAutoSwitchRef.current = pendingAutoSwitch;
      const cached = getCachedSwapStockVariantToken(
        autoVariantTarget,
        stockId,
        locale,
      );
      // Silent: a timeout or failure keeps the current token without an
      // error state, and the token stays settled so it is not retried.
      void select({
        kind: 'variant',
        fetchToken: async () =>
          cached ??
          withAutoVariantTimeout(
            fetchSwapStockVariantToken(autoVariantTarget, stockId, locale),
          ),
        hasCachedToken: Boolean(cached),
        silent: true,
      }).finally(() => {
        if (pendingAutoSwitchRef.current === pendingAutoSwitch) {
          pendingAutoSwitchRef.current = undefined;
        }
      });
    } else if (
      (isAutoVariantListReady && isAutoVariantFundingReady) ||
      isAutoVariantListBlocked
    ) {
      markSettled(identity);
    }
  }, [
    autoVariantTarget,
    decisionAccountKey,
    identity,
    isAutoVariantFundingReady,
    isAutoVariantListBlocked,
    isAutoVariantListReady,
    locale,
    markSettled,
    operation.phase,
    select,
    stockId,
  ]);
  useEffect(() => {
    if (!isAutoVariantPending || autoVariantTarget || !identity) return;
    const timer = setTimeout(() => markSettled(identity), AUTO_VARIANT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [autoVariantTarget, identity, isAutoVariantPending, markSettled]);

  const value = useMemo(
    () => ({
      storeName,
      cancelSelection,
      selecting,
      stockSelectionPending,
      displayStockId,
      displayTokenVariants,
      loadingScopes,
      pendingStock,
      selectedStockPreview,
      availability,
      selectionError,
      retrySelection,
      identityResolutionPending,
      identityResolutionError,
      retryIdentityResolution,
      selectStock,
      selectVariant,
      pickVariant,
      selectToken,
    }),
    [
      storeName,
      cancelSelection,
      selecting,
      stockSelectionPending,
      displayStockId,
      displayTokenVariants,
      loadingScopes,
      pendingStock,
      selectedStockPreview,
      availability,
      selectionError,
      retrySelection,
      identityResolutionPending,
      identityResolutionError,
      retryIdentityResolution,
      selectStock,
      selectVariant,
      pickVariant,
      selectToken,
    ],
  );
  return (
    <SwapStockSelectionContext.Provider value={value}>
      {children}
    </SwapStockSelectionContext.Provider>
  );
}

export function SwapStockMarketProvider({
  children,
  storeName,
}: PropsWithChildren<{ storeName: EJotaiContextStoreNames }>) {
  const { currentStockToken, displayStockTokenDetail, stockTokenStatus } =
    useSwapStockTradeContext();
  const locale = useLocaleVariant().toLowerCase();
  const explicitStockId =
    resolveMarketStockId(displayStockTokenDetail ?? {}) ??
    (currentStockToken
      ? getCachedSwapStockId(currentStockToken, locale)
      : undefined);
  const tokenIdentity = getTokenIdentityKey(currentStockToken);
  const networkId = currentStockToken?.networkId;
  const contractAddress = currentStockToken?.contractAddress;
  const identityResolutionSwrKey = tokenIdentity
    ? swrKeys.swapStockTokenIdentity({ tokenScope: tokenIdentity })
    : undefined;
  const { result: resolvedStock, run: retryResolution } = usePromiseResult<
    ISwapStockTokenIdentityResult | undefined
  >(
    async () => {
      if (explicitStockId || !contractAddress || !networkId) return undefined;
      try {
        const stock = await fetchSwapStockTokenIdentity({
          networkId,
          contractAddress,
        });
        return {
          tokenIdentity,
          stock,
          failed: false,
        };
      } catch (_error) {
        return { tokenIdentity, stock: undefined, failed: true };
      }
    },
    [contractAddress, networkId, explicitStockId, tokenIdentity],
    {
      checkIsFocused: false,
      // Persisted selections can predate `stockId`, which leaves this contract
      // lookup as the only way to learn the identity. Caching what it resolves
      // lets the next mount — including a cold start — key the stock detail
      // cache from the first render instead of waiting for the network again.
      swrKey: identityResolutionSwrKey,
      swrShouldPersist: (result) =>
        Boolean(result && !result.failed && result.stock),
    },
  );
  const stock =
    resolvedStock?.tokenIdentity === tokenIdentity
      ? resolvedStock.stock
      : undefined;
  const retryIdentityResolution = useCallback(() => {
    void retryResolution();
  }, [retryResolution]);
  const identityResolutionError = Boolean(
    !explicitStockId &&
    resolvedStock?.tokenIdentity === tokenIdentity &&
    resolvedStock?.failed,
  );
  // Without a token there is nothing to look up until the default one loads.
  const isIdentityUnsettled =
    contractAddress && networkId
      ? resolvedStock?.tokenIdentity !== tokenIdentity
      : stockTokenStatus === ESwapStockChannelAsyncStatus.Initializing;
  const identityResolutionPending = !explicitStockId && isIdentityUnsettled;
  return (
    <StockDetailProvider
      preserveInitialToken
      stockId={explicitStockId ?? stock?.stockId}
      initialStockPreview={stock}
      initialNetworkId={currentStockToken?.networkId}
      initialTokenAddress={currentStockToken?.contractAddress}
    >
      <SwapStockSelectionProvider
        identityResolutionPending={identityResolutionPending}
        identityResolutionError={identityResolutionError}
        retryIdentityResolution={retryIdentityResolution}
        storeName={storeName}
      >
        {children}
      </SwapStockSelectionProvider>
    </StockDetailProvider>
  );
}

export function useSwapStockSelection() {
  return useContext(SwapStockSelectionContext);
}
