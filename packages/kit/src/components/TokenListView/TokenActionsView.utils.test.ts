import type { IAccountToken } from '@onekeyhq/shared/types/token';

import {
  buildTokenActionSwapFromToken,
  getHomeAggregateSwapOptions,
  getResolvedTokenActionToken,
  isResolvedTokenActionReady,
} from './TokenActionsView.utils';

function buildAccountToken(
  overrides: Partial<IAccountToken> = {},
): IAccountToken {
  return {
    $key: 'btc-token',
    address: '',
    decimals: 8,
    isNative: true,
    name: 'Bitcoin',
    networkId: 'btc--0',
    symbol: 'BTC',
    ...overrides,
  };
}

describe('getResolvedTokenActionToken', () => {
  it('keeps an aggregate action disabled until a concrete member is resolved', () => {
    const aggregateToken = buildAccountToken({
      $key: 'aggregate_BTC_',
      address: 'aggregate_BTC_',
      isAggregateToken: true,
      networkId: 'aggregate--0',
    });

    expect(
      getResolvedTokenActionToken({
        token: aggregateToken,
        activeToken: aggregateToken,
        aggregateTokens: [buildAccountToken()],
      }),
    ).toBeUndefined();
  });

  it('returns the concrete member selected for the current aggregate row', () => {
    const aggregateToken = buildAccountToken({
      $key: 'aggregate_BTC_',
      address: 'aggregate_BTC_',
      isAggregateToken: true,
      networkId: 'aggregate--0',
    });
    const resolvedToken = buildAccountToken();

    expect(
      getResolvedTokenActionToken({
        token: aggregateToken,
        activeToken: resolvedToken,
        aggregateTokens: [resolvedToken],
      }),
    ).toBe(resolvedToken);
  });

  it('rejects a stale member from another aggregate row', () => {
    const aggregateToken = buildAccountToken({
      $key: 'aggregate_BTC_',
      address: 'aggregate_BTC_',
      isAggregateToken: true,
      networkId: 'aggregate--0',
    });

    expect(
      getResolvedTokenActionToken({
        token: aggregateToken,
        activeToken: buildAccountToken({ $key: 'stale-token' }),
        aggregateTokens: [buildAccountToken()],
      }),
    ).toBeUndefined();
  });

  it('returns fresh metadata when the current aggregate member keeps the same key', () => {
    const aggregateToken = buildAccountToken({
      $key: 'aggregate_BTC_',
      address: 'aggregate_BTC_',
      isAggregateToken: true,
      networkId: 'aggregate--0',
    });
    const staleToken = buildAccountToken({
      accountId: 'stale-account',
    });
    const currentToken = buildAccountToken({
      accountId: 'current-account',
    });

    expect(
      getResolvedTokenActionToken({
        token: aggregateToken,
        activeToken: staleToken,
        aggregateTokens: [currentToken],
      }),
    ).toBe(currentToken);
  });
});

describe('getHomeAggregateSwapOptions', () => {
  const ethereum = {
    networkId: 'evm--1',
    name: 'Ethereum',
    symbol: 'ETH',
    supportSingleSwap: true,
  };
  const polygon = {
    networkId: 'evm--137',
    name: 'Polygon',
    symbol: 'POL',
    supportCrossChainSwap: true,
  };
  const ethToken = buildAccountToken({
    $key: 'eth',
    networkId: ethereum.networkId,
    accountId: 'eth-account',
    order: 1,
  });
  const polygonToken = buildAccountToken({
    $key: 'polygon',
    networkId: polygon.networkId,
    accountId: 'polygon-account',
    order: 2,
  });

  it.each([
    { balanceParsed: '0', balanceKnown: true },
    { balanceParsed: undefined, balanceKnown: false },
  ])(
    'prefers a funded bridge chain when the same-chain balance is $balanceParsed',
    ({ balanceParsed, balanceKnown }) => {
      const options = getHomeAggregateSwapOptions({
        members: [
          { token: ethToken, balanceParsed },
          { token: polygonToken, balanceParsed: '0.000000000000000001' },
        ],
        networks: [ethereum, polygon],
      });

      expect(options.find(({ funded }) => funded)?.token).toBe(polygonToken);
      expect(options.find(({ network }) => network === ethereum)).toMatchObject(
        { funded: false, balanceKnown },
      );
    },
  );

  it('preserves same-chain priority and excludes unsupported networks', () => {
    const unsupported = buildAccountToken({
      networkId: 'evm--42161',
      accountId: 'arbitrum-account',
    });
    const options = getHomeAggregateSwapOptions({
      members: [
        { token: polygonToken, balanceParsed: '22' },
        { token: unsupported, balanceParsed: '99' },
        { token: ethToken, balanceParsed: '1' },
      ],
      networks: [polygon, ethereum],
    });

    expect(options.map(({ token }) => token)).toEqual([ethToken, polygonToken]);
    expect(options.find(({ funded }) => funded)?.token).toBe(ethToken);
  });
});

describe('isResolvedTokenActionReady', () => {
  const aggregateToken = buildAccountToken({
    $key: 'aggregate_BTC_',
    address: 'aggregate_BTC_',
    isAggregateToken: true,
    networkId: 'aggregate--0',
  });
  const resolvedToken = buildAccountToken({
    accountId: 'btc-account',
  });

  it('waits for account metadata from the resolved aggregate member', () => {
    expect(
      isResolvedTokenActionReady({
        token: aggregateToken,
        resolvedToken,
        resolvedAccountId: 'stale-account',
        resolvedNetworkId: resolvedToken.networkId,
      }),
    ).toBe(false);
  });

  it('waits for network metadata from the resolved aggregate member', () => {
    expect(
      isResolvedTokenActionReady({
        token: aggregateToken,
        resolvedToken,
        resolvedAccountId: resolvedToken.accountId,
        resolvedNetworkId: 'evm--1',
      }),
    ).toBe(false);
  });

  it('enables an aggregate action after token and account metadata match', () => {
    expect(
      isResolvedTokenActionReady({
        token: aggregateToken,
        resolvedToken,
        resolvedAccountId: resolvedToken.accountId,
        resolvedNetworkId: resolvedToken.networkId,
      }),
    ).toBe(true);
  });

  it('preserves the existing readiness behavior for a concrete token', () => {
    expect(
      isResolvedTokenActionReady({
        token: resolvedToken,
        resolvedToken,
      }),
    ).toBe(true);
  });
});

describe('buildTokenActionSwapFromToken', () => {
  it('normalizes the native address used by Home', () => {
    const fromToken = buildTokenActionSwapFromToken({
      token: buildAccountToken({ address: 'native' }),
      networkId: 'btc--0',
    });
    expect(fromToken.contractAddress).toBe('');
  });

  it('leaves account-scoped balances to Swap after the Home handoff', () => {
    const fromToken = buildTokenActionSwapFromToken({
      token: buildAccountToken(),
      networkId: 'btc--0',
    });
    expect(fromToken).not.toHaveProperty('accountAddress');
    expect(fromToken).not.toHaveProperty('balanceParsed');
  });
});
