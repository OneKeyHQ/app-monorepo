import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { normalizeMarketTokenAddress } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketTokenIdentity';

import { calculateMarketTokenLivePriceChange } from '../utils/tokenListHelpers';

import type { IMarketToken } from '../MarketTokenData';

export interface IRecentMarketTokenQuote {
  networkId: string;
  address: string;
  price: number;
  updatedAt: number;
}

export const RECENT_MARKET_TOKEN_QUOTE_TTL_MS = 60_000;
const RECENT_MARKET_TOKEN_QUOTE_MAX_ENTRIES = 30;

const recentQuotesByKey = new Map<string, IRecentMarketTokenQuote>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;
let expirationTimer: ReturnType<typeof setTimeout> | undefined;

export function getRecentMarketTokenQuoteKey({
  networkId,
  address,
}: {
  networkId: string;
  address: string;
}) {
  return `${networkId}:${normalizeMarketTokenAddress(address, networkId)}`;
}

function clearExpirationTimer() {
  if (expirationTimer !== undefined) {
    clearTimeout(expirationTimer);
    expirationTimer = undefined;
  }
}

function pruneExpiredRecentQuotes(now: number) {
  let pruned = false;
  for (const [key, entry] of recentQuotesByKey) {
    if (now - entry.updatedAt > RECENT_MARKET_TOKEN_QUOTE_TTL_MS) {
      recentQuotesByKey.delete(key);
      pruned = true;
    }
  }
  return pruned;
}

function notifyRecentQuoteListeners() {
  snapshotVersion += 1;
  listeners.forEach((listener) => listener());
}

function scheduleNextExpiration(now = Date.now()) {
  clearExpirationTimer();
  if (listeners.size === 0 || recentQuotesByKey.size === 0) {
    return;
  }

  let earliestExpiresAt = Number.POSITIVE_INFINITY;
  for (const entry of recentQuotesByKey.values()) {
    const expiresAt = entry.updatedAt + RECENT_MARKET_TOKEN_QUOTE_TTL_MS;
    if (expiresAt < earliestExpiresAt) {
      earliestExpiresAt = expiresAt;
    }
  }
  if (!Number.isFinite(earliestExpiresAt)) {
    return;
  }

  const delayMs = Math.max(0, earliestExpiresAt - now + 1);
  expirationTimer = setTimeout(() => {
    expirationTimer = undefined;
    const currentNow = Date.now();
    if (pruneExpiredRecentQuotes(currentNow)) {
      notifyRecentQuoteListeners();
    }
    scheduleNextExpiration(currentNow);
  }, delayMs);
}

export function recordRecentMarketTokenQuote(
  quote: {
    networkId: string;
    address: string;
    price?: number;
  },
  updatedAt = Date.now(),
) {
  const now = Date.now();
  if (
    !quote.networkId ||
    quote.address === undefined ||
    quote.price === undefined ||
    !Number.isFinite(quote.price) ||
    quote.price <= 0 ||
    !Number.isFinite(updatedAt) ||
    now - updatedAt > RECENT_MARKET_TOKEN_QUOTE_TTL_MS
  ) {
    return;
  }

  pruneExpiredRecentQuotes(now);
  const key = getRecentMarketTokenQuoteKey({
    networkId: quote.networkId,
    address: quote.address,
  });
  const previous = recentQuotesByKey.get(key);
  if (previous && updatedAt < previous.updatedAt) {
    return;
  }
  const nextEntry: IRecentMarketTokenQuote = {
    networkId: quote.networkId,
    address: quote.address,
    price: quote.price,
    updatedAt,
  };

  // Refresh LRU position.
  recentQuotesByKey.delete(key);
  recentQuotesByKey.set(key, nextEntry);

  while (recentQuotesByKey.size > RECENT_MARKET_TOKEN_QUOTE_MAX_ENTRIES) {
    const oldestKey = recentQuotesByKey.keys().next().value;
    if (oldestKey === undefined) break;
    recentQuotesByKey.delete(oldestKey);
  }

  if (!previous || previous.price !== nextEntry.price) {
    notifyRecentQuoteListeners();
  }
  scheduleNextExpiration(now);
}

export function clearRecentMarketTokenQuotes() {
  clearExpirationTimer();
  if (recentQuotesByKey.size === 0) {
    return;
  }
  recentQuotesByKey.clear();
  notifyRecentQuoteListeners();
}

function subscribeRecentQuotes(listener: () => void) {
  listeners.add(listener);
  scheduleNextExpiration();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearExpirationTimer();
    }
  };
}

function getRecentQuotesSnapshotVersion() {
  return snapshotVersion;
}

export type ISeenMarketTokenPriceMap = Map<
  string,
  { price: number; seenAt: number }
>;

function findRecentQuoteForToken(
  token: Pick<IMarketToken, 'networkId' | 'address' | 'quoteAddress'>,
  quotesByKey: ReadonlyMap<string, IRecentMarketTokenQuote>,
): { key: string; quote: IRecentMarketTokenQuote } | undefined {
  if (!token.networkId) {
    return undefined;
  }

  const rowKey = getRecentMarketTokenQuoteKey({
    networkId: token.networkId,
    address: token.address,
  });
  const rowQuote = quotesByKey.get(rowKey);
  if (rowQuote) {
    return { key: rowKey, quote: rowQuote };
  }

  if (
    token.quoteAddress !== undefined &&
    token.quoteAddress !== token.address
  ) {
    const quoteKey = getRecentMarketTokenQuoteKey({
      networkId: token.networkId,
      address: token.quoteAddress,
    });
    const aliasQuote = quotesByKey.get(quoteKey);
    if (aliasQuote) {
      return { key: quoteKey, quote: aliasQuote };
    }
  }

  return undefined;
}

export function applyRecentMarketTokenQuotes({
  tokens,
  quotesByKey,
  seenTokenPrices,
  now = Date.now(),
}: {
  tokens: IMarketToken[];
  quotesByKey: ReadonlyMap<string, IRecentMarketTokenQuote>;
  seenTokenPrices: ReadonlyMap<string, { price: number; seenAt: number }>;
  now?: number;
}): IMarketToken[] {
  if (tokens.length === 0 || quotesByKey.size === 0) {
    return tokens;
  }

  let hasUpdated = false;
  const nextTokens = tokens.map((token) => {
    if (token.perpsCoin || !token.networkId) {
      return token;
    }

    const match = findRecentQuoteForToken(token, quotesByKey);
    if (!match) {
      return token;
    }

    const { key, quote } = match;
    if (now - quote.updatedAt > RECENT_MARKET_TOKEN_QUOTE_TTL_MS) {
      return token;
    }

    const seen = seenTokenPrices.get(key);
    // Only apply when this list previously observed an older snapshot of the
    // token whose REST price has not yet moved past it. If the list just loaded
    // a brand-new price after the detail quote was recorded, keep the fresh
    // list response instead of overwriting it with an older detail quote.
    if (!seen || seen.price !== token.price || quote.updatedAt < seen.seenAt) {
      return token;
    }

    if (token.price === quote.price) {
      return token;
    }

    const nextChange = calculateMarketTokenLivePriceChange({
      price: quote.price,
      priceChangeBasePrice: token.priceChangeBasePrice,
    });

    hasUpdated = true;
    return {
      ...token,
      price: quote.price,
      ...(nextChange !== undefined
        ? {
            change24h: nextChange,
            priceChangeRaw: String(nextChange),
          }
        : undefined),
    };
  });

  return hasUpdated ? nextTokens : tokens;
}

export function useApplyRecentMarketTokenQuotes(
  tokens: IMarketToken[],
  enabled = true,
): IMarketToken[] {
  const version = useSyncExternalStore(
    subscribeRecentQuotes,
    getRecentQuotesSnapshotVersion,
    getRecentQuotesSnapshotVersion,
  );
  const seenTokenPricesRef = useRef<ISeenMarketTokenPriceMap>(new Map());
  const hasMountedRef = useRef(false);

  // Record each token's baseline REST price and timestamp.
  // - Tokens already present on the initial mount render come from synchronous
  //   SWR/memory cache, so their baseline timestamp starts at 0 and can receive
  //   a recent detail quote immediately (including after tab remounts).
  // - When the same cached price is returned again on revalidation, keep the
  //   earlier `seenAt` so a newer detail quote continues to win until the REST
  //   price actually advances or the TTL expires.
  // - When a post-mount fetch brings a new token or changed REST price, record
  //   `now` so an older detail quote cannot overwrite the fresher list response.
  const baselineSeenAt = hasMountedRef.current ? Date.now() : 0;
  const seenTokenPrices = seenTokenPricesRef.current;
  for (const token of tokens) {
    if (!token.perpsCoin && token.networkId) {
      const rowKey = getRecentMarketTokenQuoteKey({
        networkId: token.networkId,
        address: token.address,
      });
      const existingRow = seenTokenPrices.get(rowKey);
      if (!existingRow || existingRow.price !== token.price) {
        seenTokenPrices.set(rowKey, {
          price: token.price,
          seenAt: baselineSeenAt,
        });
      }
      if (
        token.quoteAddress !== undefined &&
        token.quoteAddress !== token.address
      ) {
        const quoteKey = getRecentMarketTokenQuoteKey({
          networkId: token.networkId,
          address: token.quoteAddress,
        });
        const existingAlias = seenTokenPrices.get(quoteKey);
        if (!existingAlias || existingAlias.price !== token.price) {
          seenTokenPrices.set(quoteKey, {
            price: token.price,
            seenAt: baselineSeenAt,
          });
        }
      }
    }
  }

  useEffect(() => {
    hasMountedRef.current = true;
  }, []);

  useEffect(() => {
    const activeKeys = new Set<string>();
    for (const token of tokens) {
      if (!token.perpsCoin && token.networkId) {
        activeKeys.add(
          getRecentMarketTokenQuoteKey({
            networkId: token.networkId,
            address: token.address,
          }),
        );
        if (
          token.quoteAddress !== undefined &&
          token.quoteAddress !== token.address
        ) {
          activeKeys.add(
            getRecentMarketTokenQuoteKey({
              networkId: token.networkId,
              address: token.quoteAddress,
            }),
          );
        }
      }
    }
    for (const key of seenTokenPricesRef.current.keys()) {
      if (!activeKeys.has(key)) {
        seenTokenPricesRef.current.delete(key);
      }
    }
  }, [tokens]);

  return useMemo(() => {
    if (!enabled) {
      return tokens;
    }
    // Depend on `version` so newly recorded detail quotes recompute immediately.
    void version;
    return applyRecentMarketTokenQuotes({
      tokens,
      quotesByKey: recentQuotesByKey,
      seenTokenPrices: seenTokenPricesRef.current,
    });
  }, [enabled, tokens, version]);
}
