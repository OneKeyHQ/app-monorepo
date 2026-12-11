import {
  ARC_ERC20_USDC_CONTRACT_ADDRESS,
  ARC_EURC_CONTRACT_ADDRESS,
  ARC_NETWORK_ID,
} from '../../types/swap/SwapProvider.constants';

import {
  getSwapConfiguredDefaultToToken,
  getSwapDefaultCounterpartToken,
  getSwapEntryDefaultToToken,
  getSwapEntryNetworkSupport,
  getSwapNetworkDefaultTokenPair,
  isSwapEntryDisabledToken,
  shouldReserveSwapGas,
} from './swapEntryUtils';

import type { ISwapNetwork, ISwapToken } from '../../types/swap/types';

function buildArcToken(overrides: Partial<ISwapToken> = {}): ISwapToken {
  return {
    contractAddress: ARC_ERC20_USDC_CONTRACT_ADDRESS,
    decimals: 6,
    isNative: false,
    name: 'USD Coin',
    networkId: ARC_NETWORK_ID,
    symbol: 'USDC',
    ...overrides,
  };
}

describe('isSwapEntryDisabledToken', () => {
  it('disables the Arc native USDC representation', () => {
    expect(
      isSwapEntryDisabledToken({
        contractAddress: '',
        isNative: true,
        networkId: ARC_NETWORK_ID,
      }),
    ).toBe(true);
  });

  it('keeps the Arc ERC-20 USDC representation tradable', () => {
    expect(isSwapEntryDisabledToken(buildArcToken())).toBe(false);
  });

  it('does not affect native tokens on other networks', () => {
    expect(
      isSwapEntryDisabledToken({
        contractAddress: '',
        isNative: true,
        networkId: 'evm--1',
      }),
    ).toBe(false);
  });
});

describe('getSwapEntryNetworkSupport', () => {
  const ethereum: ISwapNetwork = {
    networkId: 'evm--1',
    name: 'Ethereum',
    symbol: 'ETH',
    supportSingleSwap: true,
  };
  const bitcoin: ISwapNetwork = {
    networkId: 'btc--0',
    name: 'Bitcoin',
    symbol: 'BTC',
    supportCrossChainSwap: true,
  };
  const limitOnly: ISwapNetwork = {
    networkId: 'evm--100',
    name: 'Gnosis',
    symbol: 'XDAI',
    supportLimit: true,
  };

  it('supports a network with same-chain or cross-chain Swap', () => {
    const swapNetworks = [ethereum, bitcoin, limitOnly];

    expect(
      getSwapEntryNetworkSupport({ networkId: 'evm--1', swapNetworks }),
    ).toBe('supported');
    expect(
      getSwapEntryNetworkSupport({ networkId: 'btc--0', swapNetworks }),
    ).toBe('supported');
  });

  it('rules out a network the catalog omits or lists without Swap or Bridge', () => {
    const swapNetworks = [ethereum, limitOnly];

    expect(
      getSwapEntryNetworkSupport({ networkId: 'algo--4160', swapNetworks }),
    ).toBe('unsupported');
    expect(
      getSwapEntryNetworkSupport({ networkId: 'evm--100', swapNetworks }),
    ).toBe('unsupported');
  });

  it('does not rule a network out before a usable catalog is known', () => {
    expect(getSwapEntryNetworkSupport({ networkId: 'algo--4160' })).toBe(
      'unknown',
    );
    expect(
      getSwapEntryNetworkSupport({ networkId: 'algo--4160', swapNetworks: [] }),
    ).toBe('unknown');
    expect(
      getSwapEntryNetworkSupport({
        networkId: 'algo--4160',
        swapNetworks: [limitOnly],
      }),
    ).toBe('unknown');
    expect(getSwapEntryNetworkSupport({ swapNetworks: [ethereum] })).toBe(
      'unknown',
    );
  });
});

describe('getSwapConfiguredDefaultToToken', () => {
  it('resolves Arc ERC-20 USDC to Arc EURC', () => {
    expect(getSwapConfiguredDefaultToToken(buildArcToken())).toEqual(
      expect.objectContaining({
        contractAddress: ARC_EURC_CONTRACT_ADDRESS,
        isNative: false,
        networkId: ARC_NETWORK_ID,
        symbol: 'EURC',
      }),
    );
  });

  it('does not apply the Arc default pair to another Arc token', () => {
    expect(
      getSwapConfiguredDefaultToToken(
        buildArcToken({
          contractAddress: '0x1111111111111111111111111111111111111111',
          symbol: 'OTHER',
        }),
      ),
    ).toBeUndefined();
  });

  it('returns no configured token for networks without a default pair', () => {
    expect(
      getSwapConfiguredDefaultToToken({
        contractAddress: '',
        decimals: 9,
        isNative: true,
        name: 'Solana',
        networkId: 'sol--101',
        symbol: 'SOL',
      }),
    ).toBeUndefined();
  });
});

describe('shouldReserveSwapGas', () => {
  it('reserves gas for Arc ERC-20 USDC without changing its token identity', () => {
    const token = buildArcToken();
    expect(shouldReserveSwapGas(token)).toBe(true);
    expect(token.isNative).toBe(false);
    expect(isSwapEntryDisabledToken(token)).toBe(false);
  });

  it.each([
    { networkId: 'evm--1' },
    { contractAddress: ARC_EURC_CONTRACT_ADDRESS },
    { contractAddress: '' },
    { contractAddress: '0x1111111111111111111111111111111111111111' },
  ])('does not expand the Arc exception to other tokens: %j', (overrides) => {
    expect(shouldReserveSwapGas(buildArcToken(overrides))).toBe(false);
  });

  it('preserves native-token reserves and handles an unset input token', () => {
    expect(
      shouldReserveSwapGas(
        buildArcToken({
          networkId: 'evm--1',
          contractAddress: '',
          isNative: true,
        }),
      ),
    ).toBe(true);
    expect(shouldReserveSwapGas(undefined)).toBe(false);
  });
});

describe('API defaults preserve asset-entry selection rules', () => {
  const sol = {
    networkId: 'sol--101',
    contractAddress: '',
    symbol: 'SOL',
    decimals: 9,
    isNative: true,
  };
  const usdt = {
    networkId: sol.networkId,
    contractAddress: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    symbol: 'USDT',
    decimals: 6,
    isNative: false,
  };
  const network = {
    networkId: sol.networkId,
    defaultSelectTokenDetail: { from: sol, to: usdt },
  };
  it('uses the configured stablecoin for native SOL', () => {
    expect(
      getSwapDefaultCounterpartToken({
        fromToken: sol,
        swapNetworks: [network as ISwapNetwork],
      }),
    ).toEqual(usdt);
  });
  it('keeps native SOL as the counterpart for an ordinary SPL token', () => {
    expect(
      getSwapDefaultCounterpartToken({
        fromToken: { ...usdt, contractAddress: 'another-token' },
        swapNetworks: [network as ISwapNetwork],
      }),
    ).toEqual(sol);
  });
  it('retains the local native fallback when the configured pair contains two ERC20 tokens', () => {
    const token = { ...usdt, networkId: 'evm--1', contractAddress: '0xother' };
    const erc20Network = {
      ...network,
      networkId: token.networkId,
      defaultSelectTokenDetail: {
        from: { ...token, contractAddress: '0xshei' },
        to: { ...token, contractAddress: '0xusdc' },
      },
    };
    expect(
      getSwapDefaultCounterpartToken({
        fromToken: token,
        swapNetworks: [erc20Network as ISwapNetwork],
      })?.symbol,
    ).toBe('ETH');
  });
});

describe('asset entry counterpart routing', () => {
  const btc: ISwapToken = {
    networkId: 'btc--0',
    contractAddress: '',
    symbol: 'BTC',
    decimals: 8,
    isNative: true,
  };

  const bnb: ISwapToken = {
    networkId: 'evm--56',
    contractAddress: '',
    symbol: 'BNB',
    decimals: 18,
    isNative: true,
  };
  const btcNetwork: ISwapNetwork = {
    networkId: btc.networkId,
    name: 'Bitcoin',
    symbol: 'BTC',
    supportCrossChainSwap: true,
    defaultSelectTokenDetail: { from: btc, to: bnb },
  };
  const bnbNetwork: ISwapNetwork = {
    networkId: bnb.networkId,
    name: 'BNB Smart Chain',
    symbol: 'BNB',
    supportSingleSwap: true,
    supportCrossChainSwap: true,
  };

  it('uses the configured cross-chain counterpart for native BTC', () => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: btc,
        swapNetworks: [btcNetwork, bnbNetwork],
        isSupportSwap: false,
        isSupportCrossChain: true,
      }),
    ).toEqual(bnb);
  });

  it('uses native XMR units for a configured BTC counterpart', () => {
    const xmr = {
      networkId: 'xmr--0',
      contractAddress: '',
      symbol: 'XMR',
      decimals: 12,
      isNative: true,
    };
    expect(
      getSwapEntryDefaultToToken({
        fromToken: btc,
        swapNetworks: [
          {
            ...btcNetwork,
            defaultSelectTokenDetail: {
              from: btc,
              to: { ...xmr, balanceMultiplier: '2' },
            },
          },
          {
            networkId: xmr.networkId,
            name: 'Monero',
            symbol: xmr.symbol,
            supportCrossChainSwap: true,
          },
        ],
      }),
    ).toEqual(xmr);
  });

  it('allows a configured counterpart with a balance multiplier', () => {
    const scaledTarget = { ...bnb, balanceMultiplier: '2' };
    expect(
      getSwapEntryDefaultToToken({
        fromToken: btc,
        swapNetworks: [
          {
            ...btcNetwork,
            defaultSelectTokenDetail: { from: btc, to: scaledTarget },
          },
          bnbNetwork,
        ],
        isSupportSwap: false,
        isSupportCrossChain: true,
      }),
    ).toEqual(scaledTarget);
  });

  it.each([
    [
      'missing pair',
      { ...btcNetwork, defaultSelectTokenDetail: undefined },
      bnbNetwork,
    ],
    [
      'different source',
      {
        ...btcNetwork,
        defaultSelectTokenDetail: {
          from: { ...btc, contractAddress: 'other' },
          to: bnb,
        },
      },
      bnbNetwork,
    ],
    [
      'same-chain target',
      {
        ...btcNetwork,
        defaultSelectTokenDetail: {
          from: btc,
          to: { ...bnb, networkId: btc.networkId },
        },
      },
      bnbNetwork,
    ],
    [
      'invalid target',
      {
        ...btcNetwork,
        defaultSelectTokenDetail: { from: btc, to: { ...bnb, decimals: -1 } },
      },
      bnbNetwork,
    ],
    [
      'empty token address',
      {
        ...btcNetwork,
        defaultSelectTokenDetail: {
          from: btc,
          to: { ...bnb, isNative: false, contractAddress: '  ' },
        },
      },
      bnbNetwork,
    ],
    [
      'unsupported target network',
      btcNetwork,
      { ...bnbNetwork, supportSingleSwap: false, supportCrossChainSwap: false },
    ],
    [
      'malformed target multiplier',
      {
        ...btcNetwork,
        defaultSelectTokenDetail: {
          from: btc,
          to: {
            ...bnb,
            balanceMultiplier: {
              _isBigNumber: true,
              c: {},
              e: 0,
            } as unknown as string,
          },
        },
      },
      bnbNetwork,
    ],
  ])('falls back locally for %s', (_reason, source, target) => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: btc,
        swapNetworks: [source, target],
        isSupportSwap: false,
        isSupportCrossChain: true,
      }),
    ).toEqual(expect.objectContaining({ networkId: 'evm--1', symbol: 'ETH' }));
  });

  it('falls back locally when the configured target network is missing', () => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: btc,
        swapNetworks: [btcNetwork],
      }),
    ).toEqual(expect.objectContaining({ networkId: 'evm--1', symbol: 'ETH' }));
  });

  it.each([undefined, false, true])(
    'keeps native BTC bridged to ETH with same-chain support %s',
    (isSupportSwap) => {
      expect(
        getSwapEntryDefaultToToken({
          fromToken: btc,
          isSupportSwap,
          isSupportCrossChain: true,
        }),
      ).toEqual(
        expect.objectContaining({ networkId: 'evm--1', symbol: 'ETH' }),
      );
    },
  );

  it('keeps the cross-chain-only route for an ordinary token', () => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: {
          ...btc,
          networkId: 'sol--101',
          symbol: 'SOL',
          decimals: 9,
        },
        isSupportSwap: false,
        isSupportCrossChain: true,
      }),
    ).toEqual(expect.objectContaining({ networkId: 'evm--1', symbol: 'ETH' }));
  });

  it('uses local stablecoin defaults for supported native tokens', () => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: { ...btc, networkId: 'evm--1', symbol: 'ETH', decimals: 18 },
        isSupportSwap: true,
      }),
    ).toEqual(expect.objectContaining({ networkId: 'evm--1', symbol: 'USDC' }));
  });

  it.each(['0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', '0xother'])(
    'uses BNB as the counterpart for a non-native BSC token %s',
    (contractAddress) => {
      expect(
        getSwapDefaultCounterpartToken({
          fromToken: {
            ...btc,
            networkId: 'evm--56',
            isNative: false,
            contractAddress,
          },
        }),
      ).toEqual(
        expect.objectContaining({
          networkId: 'evm--56',
          symbol: 'BNB',
          isNative: true,
        }),
      );
    },
  );

  it('keeps the Arc ERC-20 pair without selecting native USDC for other tokens', () => {
    expect(
      getSwapEntryDefaultToToken({
        fromToken: buildArcToken(),
        isSupportSwap: true,
      })?.symbol,
    ).toBe('EURC');
    expect(
      getSwapEntryDefaultToToken({
        fromToken: buildArcToken({ contractAddress: '0xother' }),
        isSupportSwap: true,
      }),
    ).toBeUndefined();
  });
});

describe('configured native XMR defaults', () => {
  const xmr: ISwapToken = {
    networkId: 'xmr--0',
    contractAddress: '',
    symbol: 'XMR',
    decimals: 12,
    isNative: true,
  };

  it.each([
    ['native ETH', 'evm--1', '', true, '1', undefined],
    ['EVM contract token', 'evm--1', '0xtoken', false, '1', undefined],
    ['Solana contract token', 'sol--101', 'token', false, '1.25', '1.25'],
    ['TON contract token', 'ton--mainnet', 'token', false, '1.25', '1.25'],
  ])(
    'uses canonical XMR units and the correct multiplier for %s',
    (
      _label,
      networkId,
      contractAddress,
      isNative,
      balanceMultiplier,
      expectedMultiplier,
    ) => {
      const toToken = {
        networkId,
        contractAddress,
        isNative,
        symbol: isNative ? 'ETH' : 'TOKEN',
        decimals: isNative ? 18 : 9,
        balanceMultiplier,
      };
      const xmrNetwork: ISwapNetwork = {
        networkId: xmr.networkId,
        name: 'Monero',
        symbol: 'XMR',
        supportCrossChainSwap: true,
        defaultSelectTokenDetail: {
          from: { ...xmr, symbol: 'xmr' },
          to: toToken,
        },
      };

      expect(
        getSwapNetworkDefaultTokenPair(xmrNetwork, [
          xmrNetwork,
          {
            networkId,
            name: 'Target network',
            symbol: toToken.symbol,
            supportCrossChainSwap: true,
          },
        ]),
      ).toEqual({
        fromToken: xmr,
        toToken: { ...toToken, balanceMultiplier: expectedMultiplier },
      });
    },
  );
});

describe('default source preserves ordinary Swap semantics', () => {
  it('keeps the Arc exception scoped to asset entries', () => {
    expect(
      getSwapDefaultCounterpartToken({ fromToken: buildArcToken() }),
    ).toBeUndefined();
    expect(
      getSwapEntryDefaultToToken({
        fromToken: buildArcToken(),
        isSupportSwap: true,
      })?.symbol,
    ).toBe('EURC');
  });

  it.each([false, true])(
    'uses the networks counterpart for native SOL with reversed pair=%s',
    (reversed) => {
      const sol: ISwapToken = {
        networkId: 'sol--101',
        contractAddress: '',
        symbol: 'SOL',
        decimals: 9,
        isNative: true,
      };
      const usdt: ISwapToken = {
        networkId: sol.networkId,
        contractAddress: 'USDT',
        symbol: 'USDT',
        decimals: 6,
        isNative: false,
      };
      const network: ISwapNetwork = {
        networkId: sol.networkId,
        name: 'Solana',
        symbol: 'SOL',
        defaultSelectTokenDetail: {
          from: reversed ? usdt : sol,
          to: reversed ? sol : usdt,
        },
      };
      expect(
        getSwapEntryDefaultToToken({
          fromToken: sol,
          swapNetworks: [network],
          isSupportSwap: true,
        }),
      ).toBe(usdt);
      expect(
        getSwapDefaultCounterpartToken({
          fromToken: usdt,
          swapNetworks: [network],
        }),
      ).toBe(sol);
    },
  );
});
