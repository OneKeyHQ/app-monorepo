import { ARC_NETWORK_ID } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type { IAccountToken } from '@onekeyhq/shared/types/token';

import {
  buildTokenActionSwapFromToken,
  getHomeAggregateSwapBlock,
  getHomeAggregateSwapOptions,
  getResolvedTokenActionToken,
  isResolvedTokenActionReady,
  selectHomeAggregateSwapSource,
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
        { token: polygonToken, balanceParsed: '22', fiatValue: '22' },
        { token: unsupported, balanceParsed: '99', fiatValue: '99' },
        { token: ethToken, balanceParsed: '1', fiatValue: '1' },
      ],
      networks: [polygon, ethereum],
    });

    expect(options.map(({ token }) => token)).toEqual([ethToken, polygonToken]);
    expect(options.find(({ funded }) => funded)?.token).toBe(ethToken);
  });

  it('prefers the highest-value funded network over an earlier config order (OK-68879)', async () => {
    const solana = {
      networkId: 'sol--101',
      name: 'Solana',
      symbol: 'SOL',
      supportSingleSwap: true,
    };
    const arbitrum = {
      networkId: 'evm--42161',
      name: 'Arbitrum',
      symbol: 'ETH',
      supportSingleSwap: true,
    };
    const solanaUsdt = buildAccountToken({
      $key: 'sol-usdt',
      networkId: solana.networkId,
      accountId: 'sol-account',
      symbol: 'USDT',
      isNative: false,
      address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
      order: 2,
    });
    const arbitrumUsdt = buildAccountToken({
      $key: 'arb-usdt',
      networkId: arbitrum.networkId,
      accountId: 'arb-account',
      symbol: 'USDT',
      isNative: false,
      address: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
      order: 5,
    });

    const members = [
      { token: ethToken, balanceParsed: '0', fiatValue: '0' },
      { token: solanaUsdt, balanceParsed: '12.5', fiatValue: '12.5' },
      { token: arbitrumUsdt, balanceParsed: '80', fiatValue: '80' },
    ];
    const options = getHomeAggregateSwapOptions({
      members,
      networks: [ethereum, solana, arbitrum],
    });

    expect(options.map(({ token }) => token)).toEqual([
      arbitrumUsdt,
      solanaUsdt,
      ethToken,
    ]);

    await expect(
      selectHomeAggregateSwapSource({
        readMembers: () => members,
        swapNetworks: [ethereum, solana, arbitrum],
        refreshSwapNetworks: jest.fn(async () => [ethereum, solana, arbitrum]),
        isCurrent: () => true,
        resolveSource: async (networkId, member) =>
          networkId && member.accountId
            ? { accountId: member.accountId }
            : undefined,
      }),
    ).resolves.toMatchObject({
      status: 'selected',
      token: arbitrumUsdt,
      network: arbitrum,
    });
  });

  it('falls back to display balance and then config order when fiat value is unavailable or tied', () => {
    const solana = {
      networkId: 'sol--101',
      name: 'Solana',
      symbol: 'SOL',
      supportSingleSwap: true,
    };
    const arbitrum = {
      networkId: 'evm--42161',
      name: 'Arbitrum',
      symbol: 'ETH',
      supportSingleSwap: true,
    };
    const solanaScaled = buildAccountToken({
      $key: 'sol-scaled',
      networkId: solana.networkId,
      accountId: 'sol-account',
      balanceMultiplier: '3',
      order: 4,
    });
    const arbitrumPlain = buildAccountToken({
      $key: 'arb-plain',
      networkId: arbitrum.networkId,
      accountId: 'arb-account',
      order: 2,
    });

    // Display balance 2 * 3 = 6 beats raw 5 when fiatValue is unavailable.
    const unpricedOptions = getHomeAggregateSwapOptions({
      members: [
        { token: arbitrumPlain, balanceParsed: '5' },
        { token: solanaScaled, balanceParsed: '2' },
      ],
      networks: [solana, arbitrum],
    });
    expect(unpricedOptions.map(({ token }) => token)).toEqual([
      solanaScaled,
      arbitrumPlain,
    ]);

    // Equal fiat and equal display balance fall back to config `order` (2 < 4).
    const tiedOptions = getHomeAggregateSwapOptions({
      members: [
        { token: solanaScaled, balanceParsed: '2', fiatValue: '6' },
        { token: arbitrumPlain, balanceParsed: '6', fiatValue: '6' },
      ],
      networks: [solana, arbitrum],
    });
    expect(tiedOptions.map(({ token }) => token)).toEqual([
      arbitrumPlain,
      solanaScaled,
    ]);
  });

  it('refreshes stale capabilities before ruling out a funded member', async () => {
    const refreshedMember: IAccountToken = {
      ...polygonToken,
      balanceMultiplier: '2',
    };
    const readMembers = jest
      .fn(() => [{ token: refreshedMember, balanceParsed: '2' }])
      .mockReturnValueOnce([
        { token: ethToken, balanceParsed: '0' },
        { token: polygonToken, balanceParsed: '2' },
      ]);
    const refreshSwapNetworks = jest.fn(async () => [ethereum, polygon]);
    const resolveSource = jest.fn(async () => ({
      accountId: 'polygon-account',
    }));

    await expect(
      selectHomeAggregateSwapSource({
        readMembers,
        refreshSwapNetworks,
        swapNetworks: [ethereum],
        isCurrent: () => true,
        resolveSource,
      }),
    ).resolves.toMatchObject({
      status: 'selected',
      token: refreshedMember,
      network: polygon,
    });
    expect(refreshSwapNetworks).toHaveBeenCalledTimes(1);
    expect(resolveSource).toHaveBeenCalledWith(
      polygon.networkId,
      refreshedMember,
    );
  });

  it('distinguishes a failed capability refresh from a confirmed unsupported network', async () => {
    const params = {
      readMembers: () => [{ token: polygonToken, balanceParsed: '2' }],
      swapNetworks: [ethereum],
      resolveSource: jest.fn(async () => undefined),
      isCurrent: () => true,
    };
    await expect(
      selectHomeAggregateSwapSource({
        ...params,
        refreshSwapNetworks: async () => undefined,
      }),
    ).resolves.toEqual({ status: 'networkError' });
    await expect(
      selectHomeAggregateSwapSource({
        ...params,
        refreshSwapNetworks: async () => [ethereum],
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(params.resolveSource).not.toHaveBeenCalled();
  });

  it('discards a refresh result superseded by a newer Home selection', async () => {
    let current = true;
    const resolveSource = jest.fn(async () => undefined);
    await expect(
      selectHomeAggregateSwapSource({
        readMembers: () => [{ token: polygonToken, balanceParsed: '2' }],
        swapNetworks: [ethereum],
        refreshSwapNetworks: async () => {
          current = false;
          return [ethereum, polygon];
        },
        isCurrent: () => current,
        resolveSource,
      }),
    ).resolves.toBeUndefined();
    expect(resolveSource).not.toHaveBeenCalled();
  });

  it('hands off the funded BTC account and rechecks its balance after lookup', async () => {
    const bitcoin = {
      networkId: 'btc--0',
      name: 'Bitcoin',
      symbol: 'BTC',
      supportCrossChainSwap: true,
    };
    const funded = buildAccountToken({ accountId: 'funded-btc-account' });
    const source = {
      accountId: 'funded-btc-account',
      deriveType: 'BIP84' as const,
      indexedAccountId: 'indexed-account',
      networkId: bitcoin.networkId,
      walletId: 'wallet',
    };
    const refreshSwapNetworks = jest.fn(async () => [bitcoin]);
    const params = {
      refreshSwapNetworks,
      swapNetworks: [bitcoin],
      isCurrent: () => true,
      resolveSource: async () => ({
        accountId: source.accountId,
        importFromAccount: source,
      }),
    };
    const members = [
      { token: funded, balanceParsed: '0.01' },
      {
        token: buildAccountToken({ accountId: 'global-btc-account' }),
        balanceParsed: '0',
      },
    ];

    await expect(
      selectHomeAggregateSwapSource({
        ...params,
        readMembers: () => members,
      }),
    ).resolves.toMatchObject({
      status: 'selected',
      token: funded,
      importFromAccount: source,
    });
    await expect(
      selectHomeAggregateSwapSource({
        ...params,
        readMembers: jest
          .fn(() => [{ token: funded, balanceParsed: '0' }])
          .mockReturnValueOnce(members),
      }),
    ).resolves.toEqual({ status: 'unavailable' });
    expect(refreshSwapNetworks).not.toHaveBeenCalled();
  });
});

describe('getHomeAggregateSwapBlock', () => {
  const ethereum = {
    networkId: 'evm--1',
    name: 'Ethereum',
    symbol: 'ETH',
    logoURI: '',
    supportSingleSwap: true,
  };
  const arc = { ...ethereum, networkId: ARC_NETWORK_ID, name: 'Arc' };
  const buildMember = (networkId: string, networkName: string) =>
    buildAccountToken({
      $key: `${networkId}-usdc`,
      address: '0xusdc',
      isNative: false,
      networkId,
      networkName,
    });
  const algoMember = buildMember('algo--4160', 'Algorand');
  const tronMember = buildMember('tron--0x2b6653dc', 'Tron');
  const ethMember = buildMember(ethereum.networkId, 'Ethereum');

  it('names the only network held when Swap lacks it', () => {
    expect(
      getHomeAggregateSwapBlock({
        members: [algoMember],
        swapNetworks: [ethereum],
      }),
    ).toEqual({ recheckNetworks: true, networkName: 'Algorand' });
  });

  it('names no network when Swap lacks every one of several held', () => {
    expect(
      getHomeAggregateSwapBlock({
        members: [algoMember, tronMember],
        swapNetworks: [ethereum],
      }),
    ).toEqual({ recheckNetworks: true, networkName: undefined });
  });

  it('does not blame the network for a token Swap cannot trade', () => {
    const arcNative = buildAccountToken({
      networkId: ARC_NETWORK_ID,
      networkName: 'Arc',
    });
    expect(
      getHomeAggregateSwapBlock({
        members: [arcNative],
        swapNetworks: [ethereum, arc],
      }),
    ).toEqual({ recheckNetworks: false, networkName: undefined });
  });

  it.each([
    { name: 'a held network can trade', members: [algoMember, ethMember] },
    { name: 'the row holds nothing yet', members: [] },
  ])('leaves the pick to the press while $name', ({ members }) => {
    expect(
      getHomeAggregateSwapBlock({ members, swapNetworks: [ethereum] }),
    ).toBeUndefined();
  });

  it('leaves the pick to the press while the catalog is unknown', () => {
    expect(
      getHomeAggregateSwapBlock({ members: [algoMember] }),
    ).toBeUndefined();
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
