import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

import { throttle } from 'lodash';

import type { ISizableTextProps } from '@onekeyhq/components';
import { NumberSizeableText } from '@onekeyhq/components';

class MarketTokenPriceEvent {
  private tokenPriceMap = new Map<
    string,
    {
      price: string;
      lastUpdated: number;
    }
  >();

  private priceChangedListenerMap = new Map<string, (() => void)[]>();

  private buildKey(name: string, symbol: string, cacheKey?: string) {
    return cacheKey ?? `${name}-${symbol}`;
  }

  public updateTokenPrice({
    name: tokenName,
    symbol: tokenSymbol,
    price: tokenPrice,
    lastUpdated: tokenLastUpdated,
    cacheKey,
  }: {
    name: string;
    symbol: string;
    price: string;
    lastUpdated: number;
    cacheKey?: string;
  }) {
    const priceCacheKey = this.buildKey(tokenName, tokenSymbol, cacheKey);
    const cachedData = this.tokenPriceMap.get(priceCacheKey);
    const { lastUpdated = 0 } = cachedData || {};

    if (tokenLastUpdated > lastUpdated) {
      this.tokenPriceMap.set(priceCacheKey, {
        price: tokenPrice,
        lastUpdated: tokenLastUpdated,
      });

      const listeners = this.priceChangedListenerMap.get(priceCacheKey) || [];
      listeners.forEach((i) => i());
    }
  }

  public getCachedTokenPrice(
    tokenName: string,
    tokenSymbol: string,
    cacheKey?: string,
  ) {
    return this.tokenPriceMap.get(
      this.buildKey(tokenName, tokenSymbol, cacheKey),
    );
  }

  public onPriceChange(
    tokenName: string,
    tokenSymbol: string,
    callback: () => void,
    cacheKey?: string,
  ) {
    const priceCacheKey = this.buildKey(tokenName, tokenSymbol, cacheKey);
    const listeners = this.priceChangedListenerMap.get(priceCacheKey) || [];
    const throttleCallback = throttle(callback, 450);
    listeners.push(throttleCallback);
    this.priceChangedListenerMap.set(priceCacheKey, listeners);
    return () => {
      throttleCallback.cancel();
      const callbacks = this.priceChangedListenerMap.get(priceCacheKey) || [];
      this.priceChangedListenerMap.set(
        priceCacheKey,
        callbacks.filter((i) => i !== throttleCallback),
      );
    };
  }
}

const marketTokenPriceEvent = new MarketTokenPriceEvent();

export const useTokenPrice = ({
  name: tokenName,
  symbol: tokenSymbol,
  price: tokenPrice,
  lastUpdated: tokenLastUpdated,
  cacheKey,
}: {
  name: string;
  symbol: string;
  price: string;
  lastUpdated: number;
  cacheKey?: string;
}) => {
  const subscribe = useCallback(
    (onChange: () => void) =>
      marketTokenPriceEvent.onPriceChange(
        tokenName,
        tokenSymbol,
        onChange,
        cacheKey,
      ),
    [cacheKey, tokenName, tokenSymbol],
  );
  const getSnapshot = useCallback(() => {
    const cached = marketTokenPriceEvent.getCachedTokenPrice(
      tokenName,
      tokenSymbol,
      cacheKey,
    );
    // The producer can show its latest price before the commit publishes it to subscribers.
    const price =
      tokenLastUpdated > (cached?.lastUpdated ?? 0)
        ? tokenPrice
        : cached?.price;
    return price || '-';
  }, [cacheKey, tokenLastUpdated, tokenName, tokenPrice, tokenSymbol]);

  useLayoutEffect(() => {
    marketTokenPriceEvent.updateTokenPrice({
      name: tokenName,
      symbol: tokenSymbol,
      price: tokenPrice,
      lastUpdated: tokenLastUpdated,
      cacheKey,
    });
  }, [cacheKey, tokenLastUpdated, tokenName, tokenPrice, tokenSymbol]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

export function MarketTokenPrice({
  price,
  tokenName,
  tokenSymbol,
  lastUpdated,
  cacheKey,
  size,
  ...props
}: {
  price: string;
  tokenSymbol: string;
  tokenName: string;
  lastUpdated?: string;
  cacheKey?: string;
} & ISizableTextProps) {
  const lastUpdateDate = useMemo(() => {
    if (
      typeof lastUpdated === 'string' &&
      lastUpdated.length === '1757498100000'.length
    ) {
      return Number(lastUpdated);
    }

    return lastUpdated ? new Date(lastUpdated).getTime() : Date.now();
  }, [lastUpdated]);

  const tokenPrice = useTokenPrice({
    name: tokenName,
    price,
    symbol: tokenSymbol,
    lastUpdated: lastUpdateDate,
    cacheKey,
  });

  return (
    <NumberSizeableText
      userSelect="none"
      formatter="price"
      size={size}
      formatterOptions={{ currency: '$' }}
      {...props}
    >
      {tokenPrice}
    </NumberSizeableText>
  );
}

export function BaseMarketTokenPrice({
  price,
  tokenName,
  tokenSymbol,
  lastUpdated,
  size,
  currency = '$',
  ...props
}: {
  price: string;
  // Unused; kept so existing callers need no change.
  tokenSymbol?: string;
  tokenName?: string;
  lastUpdated?: string;
  currency?: string;
} & ISizableTextProps) {
  return (
    <NumberSizeableText
      userSelect="none"
      formatter="price"
      size={size}
      formatterOptions={{ currency }}
      {...props}
    >
      {price}
    </NumberSizeableText>
  );
}
