import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { normalizeMarketTokenAddress } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketTokenIdentity';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  getCurrentVisibilityState,
  onVisibilityStateChange,
} from '@onekeyhq/shared/src/utils/appVisibility';
import { isMarketWsPriceData } from '@onekeyhq/shared/src/utils/marketWsUtils';
import type { IMarketWsDataUpdatePayload } from '@onekeyhq/shared/types/marketV2';

import { calculateMarketTokenLivePriceChange } from '../utils/tokenListHelpers';

import { useApplyRecentMarketTokenQuotes } from './marketRecentTokenQuotes';

import type { IMarketToken } from '../MarketTokenData';

export type IMarketTokenListLiveOverride = Partial<
  Pick<
    IMarketToken,
    | 'price'
    | 'change24h'
    | 'marketCap'
    | 'liquidity'
    | 'transactions'
    | 'uniqueTraders'
    | 'holders'
    | 'turnover'
    | 'walletInfo'
  >
> &
  Pick<IMarketToken, 'networkId' | 'address'>;

type IMarketTokenListStoredLiveOverride = IMarketTokenListLiveOverride & {
  basePrice?: IMarketToken['price'];
  priceChangeBasePrice?: IMarketToken['priceChangeBasePrice'];
};

type IMarketHomeTokenSubscription = {
  key: string;
  networkId: string;
  address: string;
  symbol: string;
  chartType: string;
  currency: string;
};

type IMarketHomeTokenListWebSocketParams = {
  tokens: IMarketToken[];
  subscriptionTokens?: IMarketToken[];
  enabled?: boolean;
  chartType?: string;
  currency?: string;
  onSubscriptionCountChange?: (count: number) => void;
};

// The most token subscriptions one Market list keeps open at a time.
export const MARKET_HOME_WS_MAX_SUBSCRIPTIONS = 80;
export const MOBILE_MARKET_HOME_WS_MAX_SUBSCRIPTIONS = 20;
export const MOBILE_MARKET_HOME_WS_OVERSCAN_ROWS = 2;
export const MOBILE_MARKET_HOME_WS_INITIAL_ROWS = 12;
const MOBILE_MARKET_HOME_WS_SCROLL_SYNC_DELAY_MS = 120;
// Clear tracker counts well before MarketSubscriptionTracker's 100-tick
// auto-unsubscribe threshold while avoiding a bg RPC on every price tick.
export const MARKET_HOME_WS_CLEAR_DATA_COUNT_TICK_INTERVAL = 20;
const DEFAULT_MARKET_HOME_WS_CHART_TYPE = '1m';
const DEFAULT_MARKET_HOME_WS_CURRENCY = 'usd';

export type IMarketHomeSubscriptionRange = {
  start: number;
  end: number;
};

export type IMobileMarketWsVisibleRange = {
  firstIndex: number;
  lastIndex: number;
};

export function getLimitedMarketHomeSubscriptionRange({
  tokenCount,
  visibleStartIndex,
  visibleEndIndex,
  maxSubscriptions = MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
  overscanRows = 0,
}: {
  tokenCount: number;
  visibleStartIndex: number;
  visibleEndIndex: number;
  maxSubscriptions?: number;
  overscanRows?: number;
}): IMarketHomeSubscriptionRange {
  if (tokenCount <= 0) {
    return { start: 0, end: 0 };
  }

  const normalizedVisibleStart = Math.min(
    Math.max(0, visibleStartIndex),
    tokenCount - 1,
  );
  const normalizedVisibleEnd = Math.min(
    Math.max(normalizedVisibleStart + 1, visibleEndIndex),
    tokenCount,
  );
  const visibleCount = normalizedVisibleEnd - normalizedVisibleStart;
  const maxCount = Math.min(maxSubscriptions, tokenCount);

  let start = Math.max(0, normalizedVisibleStart - overscanRows);
  let end = Math.min(tokenCount, normalizedVisibleEnd + overscanRows);

  if (end - start > maxCount) {
    const beforeCount = Math.max(0, Math.floor((maxCount - visibleCount) / 2));
    start = Math.max(0, normalizedVisibleStart - beforeCount);
    end = Math.min(tokenCount, start + maxCount);
    start = Math.max(0, end - maxCount);
  }

  return { start, end };
}

export function getMobileMarketWsSubscriptionRange({
  tokenCount,
  visibleRange,
}: {
  tokenCount: number;
  visibleRange?: IMobileMarketWsVisibleRange;
}): IMarketHomeSubscriptionRange {
  if (tokenCount <= 0) {
    return { start: 0, end: 0 };
  }

  const maxCount = Math.min(
    MOBILE_MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
    tokenCount,
  );
  if (
    !visibleRange ||
    !Number.isFinite(visibleRange.firstIndex) ||
    !Number.isFinite(visibleRange.lastIndex) ||
    visibleRange.firstIndex < 0 ||
    visibleRange.lastIndex < visibleRange.firstIndex
  ) {
    return {
      start: 0,
      end: Math.min(MOBILE_MARKET_HOME_WS_INITIAL_ROWS, maxCount),
    };
  }

  return getLimitedMarketHomeSubscriptionRange({
    tokenCount,
    visibleStartIndex: Math.trunc(visibleRange.firstIndex),
    visibleEndIndex: Math.trunc(visibleRange.lastIndex) + 1,
    maxSubscriptions: MOBILE_MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
    overscanRows: MOBILE_MARKET_HOME_WS_OVERSCAN_ROWS,
  });
}

const getBackgroundApiProxy = async () => {
  const { default: backgroundApiProxy } =
    await import('@onekeyhq/kit/src/background/instance/backgroundApiProxy');
  return backgroundApiProxy;
};

function getTokenLiveOverrideKey(
  {
    networkId,
    address,
    quoteAddress,
  }: Pick<IMarketToken, 'networkId' | 'address' | 'quoteAddress'>,
  matchAddress: 'row' | 'quote' = 'row',
) {
  return `${networkId}:${normalizeMarketTokenAddress(
    matchAddress === 'quote' ? (quoteAddress ?? address) : address,
    networkId,
  )}`;
}

function getTokenSubscriptionKey({
  networkId,
  address,
  chartType,
  currency,
}: Omit<IMarketHomeTokenSubscription, 'key'>) {
  return `${networkId}:${normalizeMarketTokenAddress(
    address,
    networkId,
  )}:${chartType}:${currency}`;
}

function getLiveOverrideBasePrice(override: IMarketTokenListLiveOverride) {
  return (override as IMarketTokenListStoredLiveOverride).basePrice;
}

function getLiveOverridePriceChangeBasePrice(
  override: IMarketTokenListLiveOverride,
) {
  return (override as IMarketTokenListStoredLiveOverride).priceChangeBasePrice;
}

function hasLiveOverridePriceChangeBasePriceSnapshot(
  override: IMarketTokenListLiveOverride,
) {
  return Object.prototype.hasOwnProperty.call(override, 'priceChangeBasePrice');
}

function findTokenByLiveOverrideKey({
  tokens,
  liveOverrideKey,
}: {
  tokens: IMarketToken[];
  liveOverrideKey: string;
}) {
  return tokens.find(
    (token) => getTokenLiveOverrideKey(token, 'quote') === liveOverrideKey,
  );
}

export function buildMarketHomeTokenSubscriptions({
  tokens,
  chartType = DEFAULT_MARKET_HOME_WS_CHART_TYPE,
  currency = DEFAULT_MARKET_HOME_WS_CURRENCY,
}: {
  tokens: IMarketToken[];
  chartType?: string;
  currency?: string;
}): IMarketHomeTokenSubscription[] {
  const subscriptionMap = new Map<string, IMarketHomeTokenSubscription>();

  for (const token of tokens) {
    if (!token.perpsCoin && token.networkId) {
      const subscription = {
        networkId: token.networkId,
        address: token.quoteAddress ?? token.address,
        symbol: token.symbol,
        chartType,
        currency,
      };
      const key = getTokenSubscriptionKey(subscription);

      if (!subscriptionMap.has(key)) {
        subscriptionMap.set(key, {
          ...subscription,
          key,
        });
      }
    }
  }

  return [...subscriptionMap.values()];
}

export function findMatchingSubscription({
  payload,
  subscriptions,
}: {
  payload: IMarketWsDataUpdatePayload;
  subscriptions: IMarketHomeTokenSubscription[];
}) {
  const wsPriceData = isMarketWsPriceData(payload.data)
    ? payload.data
    : undefined;
  const tokenAddress = payload.tokenAddress || wsPriceData?.address || '';
  if (
    !tokenAddress &&
    (!payload.networkId || payload.isSubscriptionAmbiguous)
  ) {
    return undefined;
  }

  if (!payload.networkId && payload.isSubscriptionAmbiguous) {
    return undefined;
  }

  const matchedSubscriptions = subscriptions.filter((subscription) => {
    if (payload.networkId && subscription.networkId !== payload.networkId) {
      return false;
    }

    if (wsPriceData?.type && subscription.chartType !== wsPriceData.type) {
      return false;
    }

    return (
      normalizeMarketTokenAddress(
        subscription.address,
        subscription.networkId,
      ) === normalizeMarketTokenAddress(tokenAddress, subscription.networkId)
    );
  });

  return matchedSubscriptions.length === 1
    ? matchedSubscriptions[0]
    : undefined;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function mergeLiveOverride(
  token: IMarketToken,
  override: IMarketTokenListLiveOverride,
) {
  const nextToken = { ...token };
  let hasOverride = false;

  if (override.price !== undefined) {
    nextToken.price = override.price;
    hasOverride = true;
  }
  if (override.change24h !== undefined) {
    nextToken.change24h = override.change24h;
    // Keep the raw value in step, so a row whose feed had no change ('-' or
    // omitted) shows the live change instead of still reading as missing.
    nextToken.priceChangeRaw = String(override.change24h);
    hasOverride = true;
  }
  if (override.marketCap !== undefined) {
    nextToken.marketCap = override.marketCap;
    hasOverride = true;
  }
  if (override.liquidity !== undefined) {
    nextToken.liquidity = override.liquidity;
    hasOverride = true;
  }
  if (override.transactions !== undefined) {
    nextToken.transactions = override.transactions;
    hasOverride = true;
  }
  if (override.uniqueTraders !== undefined) {
    nextToken.uniqueTraders = override.uniqueTraders;
    hasOverride = true;
  }
  if (override.holders !== undefined) {
    nextToken.holders = override.holders;
    hasOverride = true;
  }
  if (override.turnover !== undefined) {
    nextToken.turnover = override.turnover;
    hasOverride = true;
  }
  if (override.walletInfo !== undefined) {
    nextToken.walletInfo = override.walletInfo;
    hasOverride = true;
  }

  return hasOverride ? nextToken : token;
}

export function applyMarketTokenListLiveOverrides({
  tokens,
  liveTokenOverrides,
  matchAddress = 'row',
}: {
  tokens: IMarketToken[];
  liveTokenOverrides: IMarketTokenListLiveOverride[];
  matchAddress?: 'row' | 'quote';
}) {
  if (liveTokenOverrides.length === 0) {
    return tokens;
  }

  const overrideMap = new Map<string, IMarketTokenListLiveOverride>();
  for (const override of liveTokenOverrides) {
    overrideMap.set(getTokenLiveOverrideKey(override), override);
  }

  let hasMatchedToken = false;
  const nextTokens = tokens.map((token) => {
    const override = overrideMap.get(
      getTokenLiveOverrideKey(token, matchAddress),
    );
    if (!override) {
      return token;
    }

    const basePrice = getLiveOverrideBasePrice(override);
    if (basePrice !== undefined && token.price !== basePrice) {
      return token;
    }

    if (hasLiveOverridePriceChangeBasePriceSnapshot(override)) {
      const priceChangeBasePrice =
        getLiveOverridePriceChangeBasePrice(override);
      if (token.priceChangeBasePrice !== priceChangeBasePrice) {
        if (override.price === undefined) {
          return token;
        }

        const nextPriceChange = calculateMarketTokenLivePriceChange({
          price: override.price,
          priceChangeBasePrice: token.priceChangeBasePrice,
        });
        hasMatchedToken = true;
        return mergeLiveOverride(token, {
          ...override,
          change24h: nextPriceChange,
        });
      }
    }

    hasMatchedToken = true;
    return mergeLiveOverride(token, override);
  });

  return hasMatchedToken ? nextTokens : tokens;
}

function readMarketHomeWsAppVisibility() {
  try {
    return getCurrentVisibilityState({ ignoreDesktopFocus: true });
  } catch {
    return true;
  }
}

export function useMarketHomeTokenListWebSocket({
  tokens,
  subscriptionTokens,
  enabled = false,
  chartType = DEFAULT_MARKET_HOME_WS_CHART_TYPE,
  currency = DEFAULT_MARKET_HOME_WS_CURRENCY,
  onSubscriptionCountChange,
}: IMarketHomeTokenListWebSocketParams) {
  const tokensForSubscription = subscriptionTokens ?? tokens;
  const subscriptions = useMemo(
    () =>
      buildMarketHomeTokenSubscriptions({
        tokens: tokensForSubscription,
        chartType,
        currency,
      }),
    [tokensForSubscription, chartType, currency],
  );
  const subscriptionsRef = useRef(subscriptions);
  subscriptionsRef.current = subscriptions;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const desiredSubscriptionsRef = useRef<
    Map<string, IMarketHomeTokenSubscription>
  >(new Map());
  const ownedSubscriptionsRef = useRef<
    Map<string, IMarketHomeTokenSubscription>
  >(new Map());
  const onSubscriptionCountChangeRef = useRef(onSubscriptionCountChange);
  onSubscriptionCountChangeRef.current = onSubscriptionCountChange;
  const isMountedRef = useRef(true);
  const isSyncingSubscriptionsRef = useRef(false);
  const syncRequestIdRef = useRef(0);
  const receivedDataCountByKeyRef = useRef<Map<string, number>>(new Map());
  const [isAppVisible, setIsAppVisible] = useState(() =>
    enabled ? readMarketHomeWsAppVisibility() : true,
  );

  useEffect(() => {
    if (!enabled) {
      setIsAppVisible(true);
      return;
    }

    setIsAppVisible(readMarketHomeWsAppVisibility());
    try {
      return onVisibilityStateChange(
        (visible) => {
          setIsAppVisible(visible);
        },
        {
          ignoreDesktopFocus: true,
          ignoreUnknownDesktopState: true,
        },
      );
    } catch {
      return undefined;
    }
  }, [enabled]);

  const effectiveEnabled = Boolean(enabled && isAppVisible);

  const subscriptionIdentity = useMemo(
    () => subscriptions.map((item) => item.key).join('|'),
    [subscriptions],
  );
  const [liveOverridesByKey, setLiveOverridesByKey] = useState<
    Record<string, IMarketTokenListStoredLiveOverride>
  >({});

  const emitSubscriptionCountChange = useCallback(() => {
    if (!isMountedRef.current) {
      return;
    }

    onSubscriptionCountChangeRef.current?.(ownedSubscriptionsRef.current.size);
  }, []);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      onSubscriptionCountChangeRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    onSubscriptionCountChange?.(ownedSubscriptionsRef.current.size);
  }, [onSubscriptionCountChange]);

  useEffect(() => {
    if (!enabled) {
      setLiveOverridesByKey((prev) =>
        Object.keys(prev).length === 0 ? prev : {},
      );
      return;
    }

    const liveOverrideKeys = new Set(
      subscriptions.map((item) =>
        getTokenLiveOverrideKey({
          networkId: item.networkId,
          address: item.address,
        }),
      ),
    );

    setLiveOverridesByKey((prev) => {
      const next: Record<string, IMarketTokenListStoredLiveOverride> = {};
      let hasChanged = false;

      for (const [key, value] of Object.entries(prev)) {
        if (liveOverrideKeys.has(key)) {
          next[key] = value;
        } else {
          hasChanged = true;
        }
      }

      return hasChanged ? next : prev;
    });
  }, [enabled, subscriptions, subscriptionIdentity]);

  useEffect(() => {
    setLiveOverridesByKey((prev) => {
      let next: Record<string, IMarketTokenListStoredLiveOverride> | undefined;
      const tokenByKey = new Map(
        tokens.map((token) => [getTokenLiveOverrideKey(token, 'quote'), token]),
      );

      for (const [key, value] of Object.entries(prev)) {
        const basePrice = getLiveOverrideBasePrice(value);
        const token = tokenByKey.get(key);
        const tokenPrice = token?.price;
        const priceChangeBasePrice = getLiveOverridePriceChangeBasePrice(value);
        if (
          !token ||
          (basePrice !== undefined &&
            tokenPrice !== undefined &&
            tokenPrice !== basePrice)
        ) {
          next ??= { ...prev };
          delete next[key];
        } else if (token.priceChangeBasePrice !== priceChangeBasePrice) {
          const nextPriceChange = calculateMarketTokenLivePriceChange({
            price: value.price,
            priceChangeBasePrice: token.priceChangeBasePrice,
          });
          next ??= { ...prev };
          next[key] = {
            ...value,
            change24h: nextPriceChange,
            priceChangeBasePrice: token.priceChangeBasePrice,
          };
        }
      }

      return next ?? prev;
    });
  }, [tokens]);

  const unsubscribeSubscription = useCallback(
    async (subscription: IMarketHomeTokenSubscription) => {
      const backgroundApiProxy = await getBackgroundApiProxy();
      await backgroundApiProxy.serviceMarketWS.unsubscribeOHLCV({
        networkId: subscription.networkId,
        tokenAddress: subscription.address,
        chartType: subscription.chartType,
        currency: subscription.currency,
      });
    },
    [],
  );

  const subscribeSubscription = useCallback(
    async (subscription: IMarketHomeTokenSubscription) => {
      const backgroundApiProxy = await getBackgroundApiProxy();
      await backgroundApiProxy.serviceMarketWS.subscribeOHLCV({
        networkId: subscription.networkId,
        tokenAddress: subscription.address,
        symbol: subscription.symbol,
        chartType: subscription.chartType,
        currency: subscription.currency,
      });
      return subscription;
    },
    [],
  );

  const syncMarketHomeTokenSubscriptions = useCallback(async () => {
    if (isSyncingSubscriptionsRef.current) {
      return;
    }

    isSyncingSubscriptionsRef.current = true;
    let handledRequestId = -1;

    try {
      while (handledRequestId !== syncRequestIdRef.current) {
        handledRequestId = syncRequestIdRef.current;
        const desiredSubscriptions = desiredSubscriptionsRef.current;
        const ownedSubscriptions = ownedSubscriptionsRef.current;
        const subscriptionsToUnsubscribe = [
          ...ownedSubscriptions.values(),
        ].filter((item) => !desiredSubscriptions.has(item.key));

        if (subscriptionsToUnsubscribe.length > 0) {
          const unsubscribeResults = await Promise.allSettled(
            subscriptionsToUnsubscribe.map(unsubscribeSubscription),
          );
          let hasSubscriptionCountChanged = false;
          unsubscribeResults.forEach((result, index) => {
            const subscription = subscriptionsToUnsubscribe[index];
            if (result.status === 'fulfilled') {
              ownedSubscriptionsRef.current.delete(subscription.key);
              receivedDataCountByKeyRef.current.delete(subscription.key);
              hasSubscriptionCountChanged = true;
              return;
            }

            defaultLogger.networkDoctor.log.error({
              info: `Failed to unsubscribe market home token data: ${getErrorMessage(
                result.reason,
              )}`,
            });
          });
          if (hasSubscriptionCountChanged) {
            emitSubscriptionCountChange();
          }
        }

        const latestDesiredSubscriptions = desiredSubscriptionsRef.current;
        const latestOwnedSubscriptions = ownedSubscriptionsRef.current;
        const subscriptionsToSubscribe = [
          ...latestDesiredSubscriptions.values(),
        ].filter((item) => !latestOwnedSubscriptions.has(item.key));

        if (subscriptionsToSubscribe.length > 0) {
          let isConnected = false;
          try {
            const backgroundApiProxy = await getBackgroundApiProxy();
            await backgroundApiProxy.serviceMarketWS.connect();
            isConnected = true;
          } catch (error) {
            defaultLogger.networkDoctor.log.error({
              info: `Failed to connect market home token websocket: ${getErrorMessage(
                error,
              )}`,
            });
          }

          if (isConnected) {
            const desiredAfterConnect = desiredSubscriptionsRef.current;
            const ownedAfterConnect = ownedSubscriptionsRef.current;
            const subscriptionsToSubscribeAfterConnect = [
              ...desiredAfterConnect.values(),
            ].filter((item) => !ownedAfterConnect.has(item.key));

            const subscribeResults = await Promise.allSettled(
              subscriptionsToSubscribeAfterConnect.map(subscribeSubscription),
            );

            let hasSubscriptionCountChanged = false;
            subscribeResults.forEach((result) => {
              if (result.status === 'rejected') {
                defaultLogger.networkDoctor.log.error({
                  info: `Failed to subscribe market home token data: ${getErrorMessage(
                    result.reason,
                  )}`,
                });
                return;
              }

              const subscription = result.value;
              if (desiredSubscriptionsRef.current.has(subscription.key)) {
                ownedSubscriptionsRef.current.set(
                  subscription.key,
                  subscription,
                );
                hasSubscriptionCountChanged = true;
                return;
              }

              void unsubscribeSubscription(subscription).catch((error) => {
                defaultLogger.networkDoctor.log.error({
                  info: `Failed to rollback market home token subscription: ${getErrorMessage(
                    error,
                  )}`,
                });
              });
            });
            if (hasSubscriptionCountChanged) {
              emitSubscriptionCountChange();
            }
          }
        }
      }
    } finally {
      isSyncingSubscriptionsRef.current = false;
    }

    if (handledRequestId !== syncRequestIdRef.current) {
      void syncMarketHomeTokenSubscriptions();
    }
  }, [
    emitSubscriptionCountChange,
    subscribeSubscription,
    unsubscribeSubscription,
  ]);

  useEffect(() => {
    desiredSubscriptionsRef.current = effectiveEnabled
      ? new Map(subscriptions.map((item) => [item.key, item]))
      : new Map<string, IMarketHomeTokenSubscription>();
    syncRequestIdRef.current += 1;
    void syncMarketHomeTokenSubscriptions();
  }, [
    effectiveEnabled,
    subscriptions,
    subscriptionIdentity,
    syncMarketHomeTokenSubscriptions,
  ]);

  useEffect(() => {
    return () => {
      desiredSubscriptionsRef.current = new Map();
      syncRequestIdRef.current += 1;
      void syncMarketHomeTokenSubscriptions();
    };
  }, [syncMarketHomeTokenSubscriptions]);

  useEffect(() => {
    if (!effectiveEnabled) {
      return;
    }

    const receivedDataCountByKey = receivedDataCountByKeyRef.current;

    const handleMarketDataUpdate = (payload: IMarketWsDataUpdatePayload) => {
      if (payload.channel !== 'ohlcv' || !isMarketWsPriceData(payload.data)) {
        return;
      }

      const matchedSubscription = findMatchingSubscription({
        payload,
        subscriptions: subscriptionsRef.current,
      });
      if (!matchedSubscription) {
        return;
      }

      const liveOverrideKey = getTokenLiveOverrideKey({
        networkId: matchedSubscription.networkId,
        address: matchedSubscription.address,
      });
      const nextPrice = payload.data.c;
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
        return;
      }
      const baseToken = findTokenByLiveOverrideKey({
        tokens: tokensRef.current,
        liveOverrideKey,
      });
      const basePrice = baseToken?.price;
      const priceChangeBasePrice = baseToken?.priceChangeBasePrice;
      const nextPriceChange = calculateMarketTokenLivePriceChange({
        price: nextPrice,
        priceChangeBasePrice,
      });

      if (basePrice === undefined) {
        setLiveOverridesByKey((prev) => {
          if (!prev[liveOverrideKey]) {
            return prev;
          }

          const next = { ...prev };
          delete next[liveOverrideKey];
          return next;
        });
      } else {
        setLiveOverridesByKey((prev) => {
          if (
            prev[liveOverrideKey]?.price === nextPrice &&
            prev[liveOverrideKey]?.basePrice === basePrice &&
            prev[liveOverrideKey]?.priceChangeBasePrice ===
              priceChangeBasePrice &&
            prev[liveOverrideKey]?.change24h === nextPriceChange
          ) {
            return prev;
          }

          return {
            ...prev,
            [liveOverrideKey]: {
              networkId: matchedSubscription.networkId,
              address: matchedSubscription.address,
              price: nextPrice,
              change24h: nextPriceChange,
              basePrice,
              priceChangeBasePrice,
            },
          };
        });
      }

      const nextReceivedCount =
        (receivedDataCountByKey.get(matchedSubscription.key) ?? 0) + 1;
      if (nextReceivedCount >= MARKET_HOME_WS_CLEAR_DATA_COUNT_TICK_INTERVAL) {
        receivedDataCountByKey.set(matchedSubscription.key, 0);
        void getBackgroundApiProxy()
          .then((backgroundApiProxy) =>
            backgroundApiProxy.serviceMarketWS.clearDataCount({
              address: matchedSubscription.address,
              type: 'ohlcv',
              networkId: matchedSubscription.networkId,
              chartType: matchedSubscription.chartType,
              currency: matchedSubscription.currency,
            }),
          )
          .catch((error: unknown) => {
            defaultLogger.networkDoctor.log.error({
              info: `Failed to clear market home token websocket data count: ${getErrorMessage(
                error,
              )}`,
            });
          });
      } else {
        receivedDataCountByKey.set(matchedSubscription.key, nextReceivedCount);
      }
    };

    appEventBus.on(
      EAppEventBusNames.MarketWSDataUpdate,
      handleMarketDataUpdate,
    );

    return () => {
      receivedDataCountByKey.clear();
      appEventBus.off(
        EAppEventBusNames.MarketWSDataUpdate,
        handleMarketDataUpdate,
      );
    };
  }, [effectiveEnabled]);

  const liveTokenOverrides = useMemo(
    () => Object.values(liveOverridesByKey),
    [liveOverridesByKey],
  );

  return useMemo(() => {
    if (!effectiveEnabled) {
      return tokens;
    }

    return applyMarketTokenListLiveOverrides({
      tokens,
      liveTokenOverrides,
      matchAddress: 'quote',
    });
  }, [effectiveEnabled, tokens, liveTokenOverrides]);
}

export function useMobileMarketTokenListLiveQuotes({
  tokens,
  enabled,
}: {
  tokens: IMarketToken[];
  enabled: boolean;
}) {
  const recentQuoteTokens = useApplyRecentMarketTokenQuotes(tokens);
  const [visibleRange, setVisibleRange] = useState<
    IMobileMarketWsVisibleRange | undefined
  >(undefined);
  const pendingVisibleRangeRef = useRef<
    IMobileMarketWsVisibleRange | undefined
  >(undefined);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const onVisibleRangeChanged = useCallback(
    (event: IMobileMarketWsVisibleRange) => {
      pendingVisibleRangeRef.current = {
        firstIndex: event.firstIndex,
        lastIndex: event.lastIndex,
      };
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = undefined;
        const pending = pendingVisibleRangeRef.current;
        if (!pending) return;
        setVisibleRange((prev) =>
          prev &&
          prev.firstIndex === pending.firstIndex &&
          prev.lastIndex === pending.lastIndex
            ? prev
            : pending,
        );
      }, MOBILE_MARKET_HOME_WS_SCROLL_SYNC_DELAY_MS);
    },
    [],
  );

  useEffect(
    () => () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
    },
    [],
  );

  const subscriptionRange = useMemo(
    () =>
      getMobileMarketWsSubscriptionRange({
        tokenCount: tokens.length,
        visibleRange,
      }),
    [tokens.length, visibleRange],
  );

  const subscriptionTokens = useMemo(
    () => tokens.slice(subscriptionRange.start, subscriptionRange.end),
    [subscriptionRange.end, subscriptionRange.start, tokens],
  );

  // Track WebSocket overrides against raw REST tokens so temporary detail
  // overlay expiry cannot invalidate a newer live WebSocket tick.
  const wsLiveTokens = useMarketHomeTokenListWebSocket({
    tokens,
    subscriptionTokens,
    enabled: Boolean(enabled && subscriptionTokens.length > 0),
  });

  const mergedTokens = useMemo(() => {
    if (wsLiveTokens === tokens) {
      return recentQuoteTokens;
    }
    if (recentQuoteTokens === tokens) {
      return wsLiveTokens;
    }
    return tokens.map((rawToken, index) => {
      const wsToken = wsLiveTokens[index];
      if (wsToken && wsToken !== rawToken) {
        return wsToken;
      }
      return recentQuoteTokens[index] ?? rawToken;
    });
  }, [recentQuoteTokens, tokens, wsLiveTokens]);

  return {
    data: mergedTokens,
    onVisibleRangeChanged,
  };
}
