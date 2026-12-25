import {
  MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
  MOBILE_MARKET_HOME_WS_INITIAL_ROWS,
  MOBILE_MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
  applyMarketTokenListLiveOverrides,
  buildMarketHomeTokenSubscriptions,
  findMatchingSubscription,
  getLimitedMarketHomeSubscriptionRange,
  getMobileMarketWsSubscriptionRange,
} from './useMarketHomeTokenListWebSocket';

import type { IMarketToken } from '../MarketTokenData';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketWS: {},
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MarketWSDataUpdate: 'MarketWSDataUpdate',
  },
  appEventBus: {
    on: jest.fn(),
    off: jest.fn(),
  },
}));

function buildToken(overrides: Partial<IMarketToken> = {}): IMarketToken {
  return {
    id: 'token-1',
    name: 'Token',
    symbol: 'TOKEN',
    address: '0xabc',
    decimals: 18,
    price: 1,
    change24h: 10,
    marketCap: 100,
    liquidity: 50,
    transactions: 20,
    uniqueTraders: 15,
    holders: 1000,
    turnover: 200,
    tokenImageUri: '',
    networkLogoUri: '',
    networkId: 'evm--1',
    ...overrides,
  };
}

describe('market home token list websocket helpers', () => {
  test('applies external live overrides without a price change base snapshot', () => {
    const token = buildToken({ priceChangeBasePrice: 100 });

    const nextTokens = applyMarketTokenListLiveOverrides({
      tokens: [token],
      liveTokenOverrides: [
        {
          networkId: token.networkId,
          address: token.address,
          price: 2,
          change24h: 20,
        },
      ],
    });

    expect(nextTokens[0].price).toBe(2);
    expect(nextTokens[0].change24h).toBe(20);
  });

  test('marks a live change as present when the feed had none', () => {
    const token = buildToken({ change24h: 0, priceChangeRaw: undefined });

    const nextTokens = applyMarketTokenListLiveOverrides({
      tokens: [token],
      liveTokenOverrides: [
        {
          networkId: token.networkId,
          address: token.address,
          change24h: 3.5,
        },
      ],
    });

    expect(nextTokens[0].change24h).toBe(3.5);
    expect(nextTokens[0].priceChangeRaw).toBe('3.5');
  });

  test('keeps stored websocket prices when only the base price snapshot changed', () => {
    const token = buildToken({ priceChangeBasePrice: 100 });
    const storedOverride = {
      networkId: token.networkId,
      address: token.address,
      price: 110,
      change24h: 11.11,
      basePrice: token.price,
      priceChangeBasePrice: 99,
    };

    const nextTokens = applyMarketTokenListLiveOverrides({
      tokens: [token],
      liveTokenOverrides: [storedOverride],
    });

    expect(nextTokens[0].price).toBe(110);
    expect(nextTokens[0].change24h).toBe(10);
  });

  test('keeps the current range change when websocket updates have no base price', () => {
    const token = buildToken({
      change24h: 25,
      priceChangeBasePrice: undefined,
    });
    const storedOverride = {
      networkId: token.networkId,
      address: token.address,
      price: 110,
      change24h: undefined,
      basePrice: token.price,
      priceChangeBasePrice: undefined,
    };

    const nextTokens = applyMarketTokenListLiveOverrides({
      tokens: [token],
      liveTokenOverrides: [storedOverride],
    });

    expect(nextTokens[0].price).toBe(110);
    expect(nextTokens[0].change24h).toBe(25);
  });

  test('builds subscriptions for native tokens with empty addresses', () => {
    const subscriptions = buildMarketHomeTokenSubscriptions({
      tokens: [
        buildToken({
          networkId: 'btc--0',
          address: '',
          symbol: 'BTC',
          isNative: true,
        }),
        buildToken({
          networkId: 'hyperliquid',
          address: 'BTC',
          perpsCoin: 'BTC',
        }),
      ],
    });

    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]).toMatchObject({
      networkId: 'btc--0',
      address: '',
      symbol: 'BTC',
      chartType: '1m',
      currency: 'usd',
    });
  });

  test('matches native token websocket updates by network id and empty address', () => {
    const subscriptions = buildMarketHomeTokenSubscriptions({
      tokens: [
        buildToken({
          networkId: 'btc--0',
          address: '',
          isNative: true,
        }),
      ],
    });

    const matchedSubscription = findMatchingSubscription({
      subscriptions,
      payload: {
        channel: 'ohlcv',
        tokenAddress: '',
        networkId: 'btc--0',
        data: {
          address: '',
          c: 59_077,
          unixTime: 3600,
        },
      },
    });

    expect(matchedSubscription).toMatchObject({
      networkId: 'btc--0',
      address: '',
    });
  });

  test.each(['', 'native'])(
    'uses the native quote alias %j throughout the live update',
    (quoteAddress) => {
      const token = buildToken({
        address: '0x0000000000000000000000000000000000000000',
        quoteAddress,
        isNative: true,
      });
      const subscriptions = buildMarketHomeTokenSubscriptions({
        tokens: [token],
      });
      const subscription = findMatchingSubscription({
        subscriptions,
        payload: {
          channel: 'ohlcv',
          tokenAddress: quoteAddress,
          networkId: token.networkId,
          data: { address: quoteAddress, c: 2, unixTime: 3600 },
        },
      });
      expect(subscription?.address).toBe(quoteAddress);
      expect(
        applyMarketTokenListLiveOverrides({
          tokens: [token],
          matchAddress: 'quote',
          liveTokenOverrides: [
            { networkId: token.networkId, address: quoteAddress, price: 2 },
          ],
        })[0],
      ).toMatchObject({ address: token.address, price: 2 });
    },
  );

  test('matches a detail update by the saved native address by default', () => {
    const token = buildToken({
      networkId: 'near--0',
      address: '',
      quoteAddress: 'native',
      isNative: true,
    });

    expect(
      applyMarketTokenListLiveOverrides({
        tokens: [token],
        liveTokenOverrides: [
          { networkId: token.networkId, address: '', price: 2, turnover: 5 },
        ],
      })[0],
    ).toMatchObject({ address: '', price: 2, turnover: 5 });
  });

  test('computes restrained mobile visible-row subscription ranges', () => {
    expect(getMobileMarketWsSubscriptionRange({ tokenCount: 0 })).toEqual({
      start: 0,
      end: 0,
    });
    expect(getMobileMarketWsSubscriptionRange({ tokenCount: 5 })).toEqual({
      start: 0,
      end: 5,
    });
    expect(getMobileMarketWsSubscriptionRange({ tokenCount: 50 })).toEqual({
      start: 0,
      end: MOBILE_MARKET_HOME_WS_INITIAL_ROWS,
    });
    expect(
      getMobileMarketWsSubscriptionRange({
        tokenCount: 50,
        visibleRange: { firstIndex: 10, lastIndex: 18 },
      }),
    ).toEqual({
      start: 8,
      end: 21,
    });
    const capped = getMobileMarketWsSubscriptionRange({
      tokenCount: 50,
      visibleRange: { firstIndex: 5, lastIndex: 45 },
    });
    expect(capped.end - capped.start).toBe(
      MOBILE_MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
    );
  });

  test('shares capped subscription window calculation across desktop and mobile bounds', () => {
    expect(
      getLimitedMarketHomeSubscriptionRange({
        tokenCount: 120,
        visibleStartIndex: 10,
        visibleEndIndex: 30,
        maxSubscriptions: MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
        overscanRows: 5,
      }),
    ).toEqual({
      start: 5,
      end: 35,
    });
    const desktopCapped = getLimitedMarketHomeSubscriptionRange({
      tokenCount: 120,
      visibleStartIndex: 10,
      visibleEndIndex: 110,
      maxSubscriptions: MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
      overscanRows: 5,
    });
    expect(desktopCapped.end - desktopCapped.start).toBe(
      MARKET_HOME_WS_MAX_SUBSCRIPTIONS,
    );
  });
});
