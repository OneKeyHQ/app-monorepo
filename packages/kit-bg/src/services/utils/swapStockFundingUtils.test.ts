import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  decideStockTopUpSource,
  getStockFundingTokenKey,
  isSameStockTopUpAsset,
  isStockPayNetworkFunded,
  selectStockFundingToken,
  selectStockTopUpSource,
} from './swapStockFundingUtils';

function token(
  symbol: string,
  value: string,
  networkId = 'evm--1',
): ISwapToken {
  return {
    symbol,
    networkId,
    contractAddress: `0x${symbol}`,
    decimals: 6,
    balanceParsed: value,
    fiatValue: value,
    price: '1',
  };
}

describe('stock funding source selection', () => {
  const dai = token('DAI', '800');
  const usdt = token('USDT', '500');
  const usdc = token('USDC.e', '50', 'evm--42161');
  const select = (tokens: ISwapToken[], stableTokenKeys?: Set<string>) =>
    selectStockFundingToken({
      tokens,
      stableTokenKeys,
      targetNetworkId: 'evm--56',
      targetSymbol: 'USDC',
    });
  const verified = new Set([dai, usdt, usdc].map(getStockFundingTokenKey));

  it('prefers the target family, then USDT/USDC, then other verified stablecoins', () => {
    expect(select([dai, usdt, usdc], verified)).toEqual(usdc);
    expect(select([dai, usdt], verified)).toEqual(usdt);
    expect(select([dai], verified)).toEqual(dai);
  });

  it('takes the largest fiat value within the preferred family', () => {
    const largerUsdc = token('USDbC', '75', 'evm--8453');
    expect(select([usdc, largerUsdc])).toEqual(largerUsdc);
  });

  it('excludes the target chain, zero balances and holdings below $5', () => {
    expect(
      select([
        token('USDC', '1000', 'evm--56'),
        token('USDC', '4.99'),
        { ...usdc, balanceParsed: '0' },
      ]),
    ).toBeUndefined();
    expect(select([token('USDC', '5')])?.fiatValue).toBe('5');
  });

  it('uses price times balance when fiat value is missing', () => {
    expect(
      select([{ ...usdt, fiatValue: undefined, balanceParsed: '5' }]),
    ).toEqual({
      ...usdt,
      fiatValue: undefined,
      balanceParsed: '5',
    });
  });

  it('rejects a spoofed USDT when the backend does not verify its address', () => {
    const spoof = { ...usdt, contractAddress: '0xfake', fiatValue: '9000' };
    expect(select([spoof, usdc], verified)).toEqual(usdc);
    expect(select([spoof], new Set())).toBeUndefined();
  });

  it.each(['USDT', 'usdt0', 'USD₮0', 'USDC', 'USDC.e', 'USDbC'])(
    'recognizes %s during a classification outage',
    (symbol) => {
      expect(select([dai, token(symbol, '10')])?.symbol).toBe(symbol);
    },
  );

  it('never falls back to other symbols during an outage', () => {
    expect(select([dai, token('USDe', '100')])).toBeUndefined();
  });
});

describe('funded stock pay network', () => {
  it('needs 20 USD of a single pay token', () => {
    expect(isStockPayNetworkFunded([token('USDC', '20')])).toBe(true);
    expect(isStockPayNetworkFunded([token('USDT', '19.99')])).toBe(false);
    // A buy spends one token, so two small balances do not add up.
    expect(
      isStockPayNetworkFunded([token('USDC', '12'), token('USDT', '12')]),
    ).toBe(false);
    expect(isStockPayNetworkFunded([])).toBe(false);
  });

  it('counts only USDT and USDC, never the native token', () => {
    expect(isStockPayNetworkFunded([token('DAI', '500')])).toBe(false);
    expect(isStockPayNetworkFunded([token('USDT0', '500')])).toBe(false);
    expect(
      isStockPayNetworkFunded([{ ...token('USDC', '500'), isNative: true }]),
    ).toBe(false);
  });

  it('values a stable coin by its balance when the price is missing', () => {
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '25'), fiatValue: undefined, price: undefined },
      ]),
    ).toBe(true);
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '25'), fiatValue: '0', price: '0' },
      ]),
    ).toBe(true);
    expect(
      isStockPayNetworkFunded([
        { ...token('USDC', '0'), fiatValue: undefined, price: undefined },
      ]),
    ).toBe(false);
  });
});

describe('stock top-up source selection', () => {
  const native = (
    symbol: string,
    balance: string,
    price: string,
    networkId: string,
  ): ISwapToken => ({
    symbol,
    networkId,
    contractAddress: '',
    isNative: true,
    decimals: 18,
    balanceParsed: balance,
    price,
  });
  const bnb = native('BNB', '0.05', '600', 'evm--56');
  const eth = native('ETH', '0.1', '1500', 'evm--1');
  const sol = native('SOL', '2', '100', 'sol--101');
  const ethUsdt = token('USDT', '518');
  const arbUsdc = token('USDC', '40', 'evm--42161');
  const select = (
    tokens: ISwapToken[],
    options: Partial<Parameters<typeof selectStockTopUpSource>[0]> = {},
  ) =>
    selectStockTopUpSource({
      tokens,
      toToken: token('USDC', '0', 'evm--56'),
      ...options,
    });

  it('tries the pay network native token, then stable coins and native tokens elsewhere', () => {
    expect(select([eth, ethUsdt, sol, bnb])).toEqual(bnb);
    expect(select([eth, ethUsdt, sol])).toEqual(ethUsdt);
    expect(select([eth, sol])).toEqual(sol);
    expect(select([])).toBeUndefined();
  });

  it('takes the holding worth the most within a kind', () => {
    expect(select([arbUsdc, ethUsdt])).toEqual(ethUsdt);
    expect(select([eth, sol])).toEqual(sol);
  });

  it('asks $20 of the pay network native token and $5 of the others', () => {
    const smallBnb = { ...bnb, balanceParsed: '0.03' };
    expect(select([smallBnb, arbUsdc])).toEqual(arbUsdc);
    expect(select([smallBnb])).toBeUndefined();
    expect(
      select([token('USDC', '4.99'), native('ETH', '0.003', '1500', 'evm--1')]),
    ).toBeUndefined();
  });

  it('never offers another token of the pay network or an unverified one', () => {
    const sameChainUsdc = token('USDC', '900', 'evm--56');
    const meme = token('PEPE', '900');
    expect(select([sameChainUsdc, meme])).toBeUndefined();
    // With the stable coin check answered, symbols alone no longer count.
    expect(select([ethUsdt], { stableTokenKeys: new Set() })).toBeUndefined();
    expect(
      select([meme], {
        stableTokenKeys: new Set([getStockFundingTokenKey(meme)]),
      }),
    ).toEqual(meme);
  });

  it('lets a holding that covers the shortfall win over an earlier kind', () => {
    // $30 of BNB cannot pay for $45.78; the stable coin on Ethereum can.
    expect(select([bnb, ethUsdt], { neededUsd: '45.78' })).toEqual(ethUsdt);
    expect(select([bnb, ethUsdt], { neededUsd: '25' })).toEqual(bnb);
    // Nothing covers it: back to the plain order.
    expect(select([bnb, arbUsdc], { neededUsd: '500' })).toEqual(bnb);
  });

  it('uses a verified same-chain stablecoin that covers a small TWAP shortfall', () => {
    const local = token('USDT', '3', 'evm--56');
    expect(
      select([local], {
        buyToken: bnb,
        stableTokenKeys: new Set([getStockFundingTokenKey(local)]),
        neededUsd: '2.5',
      }),
    ).toBe(local);
  });

  it('prefers a bridge with gas to a TWAP stable below the gas reserve', () => {
    const local = token('USDT', '50', bnb.networkId);
    const gas = { ...bnb, balanceParsed: '0.001' };
    const options = {
      buyToken: bnb,
      stableTokenKeys: new Set([getStockFundingTokenKey(local)]),
      neededUsd: '9',
      reserveGasByNetwork: { [bnb.networkId]: 0.01 },
    };
    expect(select([gas, local, eth], options)).toBe(eth);
    expect(select([gas, local], options)).toBe(local);
  });

  it('takes a small pay network native balance when it covers the shortfall', () => {
    // $18 of BNB is under the $20 asked of it, but pays for $10 in place.
    const smallBnb = { ...bnb, balanceParsed: '0.03' };
    const smallUsdc = token('USDC', '6', 'evm--42161');
    expect(select([smallBnb, smallUsdc], { neededUsd: '10' })).toEqual(
      smallBnb,
    );
    // Only $6 of it is left after fees: the plain order stands.
    expect(
      select([smallBnb, smallUsdc], {
        neededUsd: '10',
        reserveGasByNetwork: { 'evm--56': 0.02 },
      }),
    ).toEqual(smallUsdc);
    // Holdings elsewhere still have to reach their own minimum.
    expect(
      select([token('USDC', '4', 'evm--42161')], { neededUsd: '2' }),
    ).toBeUndefined();
  });

  it('counts a native token without what it keeps back for fees', () => {
    // 0.05 BNB is $30, but only 0.04 of it, $24, can be swapped away.
    const options = {
      neededUsd: '28',
      reserveGasByNetwork: { 'evm--56': 0.01 },
    };
    expect(select([bnb, arbUsdc], options)).toEqual(arbUsdc);
    expect(select([bnb, arbUsdc], { ...options, neededUsd: '24' })).toEqual(
      bnb,
    );
  });
});

describe('stock top-up source decided before every network answers', () => {
  const bnb: ISwapToken = {
    symbol: 'BNB',
    networkId: 'evm--56',
    contractAddress: '',
    isNative: true,
    decimals: 18,
    balanceParsed: '0.05',
    price: '600',
  };
  const arbUsdc = token('USDC', '40', 'evm--42161');
  // Only the pay network has answered; the others are still being read.
  const decideEarly = (
    tokens: ISwapToken[],
    options: {
      neededUsd?: string;
      reserveGasByNetwork?: Record<string, number>;
    } = {},
  ) =>
    decideStockTopUpSource({
      tokens,
      toToken: token('USDC', '0', 'evm--56'),
      pendingNetworkIds: ['evm--1', 'evm--42161'],
      ...options,
    });

  it('answers when the pay network native token covers the shortfall', () => {
    expect(decideEarly([bnb], { neededUsd: '20' })).toEqual({
      token: bnb,
      settled: true,
    });
  });

  it('answers when the pay network native token is worth $20 and no shortfall is named', () => {
    expect(decideEarly([bnb])).toEqual({ token: bnb, settled: true });
  });

  it('waits when another network could still cover the shortfall', () => {
    // $30 of BNB is the pick so far, but cannot pay for $45.
    expect(decideEarly([bnb], { neededUsd: '45' }).settled).toBe(false);
    // Covered before fees, not after them.
    expect(
      decideEarly([bnb], {
        neededUsd: '28',
        reserveGasByNetwork: { 'evm--56': 0.01 },
      }).settled,
    ).toBe(false);
  });

  it('waits when the pay network has nothing that qualifies on its own', () => {
    expect(decideEarly([{ ...bnb, balanceParsed: '0.03' }]).settled).toBe(
      false,
    );
    expect(decideEarly([]).settled).toBe(false);
  });

  it('never answers before the pay network itself', () => {
    expect(
      decideStockTopUpSource({
        tokens: [arbUsdc],
        toToken: token('USDC', '0', 'evm--56'),
        pendingNetworkIds: ['evm--56'],
      }).settled,
    ).toBe(false);
  });

  it('agrees with the full choice whenever it answers early', () => {
    // Deterministic pseudo-random wallets: for any subset of networks still
    // pending, an early answer must be the token the full holdings would give.
    let seed = 20_261_214;
    const random = () => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 2 ** 32;
      return seed / 2 ** 32;
    };
    const pickOne = <T>(items: readonly T[]) =>
      items[Math.floor(random() * items.length)];
    const values = [0, 4.99, 5, 12, 19.99, 20, 20.01, 37, 80, 400];
    const networks = ['n1', 'n2', 'n3', 'n4', 'n5'];
    let earlyAnswers = 0;
    for (let i = 0; i < 4000; i += 1) {
      const targetNetworkId = pickOne(networks);
      const tokens: ISwapToken[] = [];
      const reserveGasByNetwork: Record<string, number> = {};
      for (const networkId of networks) {
        const price = pickOne([0.5, 650, 3100]);
        const nativeValue = pickOne(values);
        if (nativeValue > 0) {
          tokens.push({
            symbol: 'NAT',
            networkId,
            contractAddress: '',
            isNative: true,
            decimals: 18,
            balanceParsed: String(nativeValue / price),
            price: String(price),
          });
          reserveGasByNetwork[networkId] = (nativeValue / price) * random();
        }
        for (const symbol of ['USDT', 'USDC', 'PEPE']) {
          const value = pickOne(values);
          if (value > 0 && random() < 0.4) {
            tokens.push(token(symbol, String(value), networkId));
          }
        }
      }
      const params = {
        toToken: token('USDC', '0', targetNetworkId),
        buyToken: i % 2 ? token('UNI', '0', targetNetworkId) : undefined,
        stableTokenKeys: new Set(
          tokens
            .filter((item) => item.symbol === 'USDT' || item.symbol === 'USDC')
            .map(getStockFundingTokenKey),
        ),
        reserveGasByNetwork,
        neededUsd: pickOne([undefined, '0', '10', '30', '75', '500']),
      };
      const full = selectStockTopUpSource({ ...params, tokens });
      expect(decideStockTopUpSource({ ...params, tokens })).toEqual({
        token: full,
        settled: true,
      });
      const pendingNetworkIds = networks.filter(
        (networkId) => networkId !== targetNetworkId && random() < 0.7,
      );
      const early = decideStockTopUpSource({
        ...params,
        tokens: tokens.filter(
          (item) => !pendingNetworkIds.includes(item.networkId),
        ),
        pendingNetworkIds,
      });
      if (early.settled) {
        earlyAnswers += 1;
        expect(early.token).toBe(full);
      }
    }
    // The property is only meaningful if early answers actually happen.
    expect(earlyAnswers).toBeGreaterThan(500);
  });
});

describe('top-up source never sells what the funds will buy', () => {
  const native = (
    networkId: string,
    balance: string,
    symbol = 'ETH',
  ): ISwapToken => ({
    symbol,
    networkId,
    contractAddress: '',
    isNative: true,
    decimals: 18,
    balanceParsed: balance,
    price: '2000',
  });
  const erc20 = (
    symbol: string,
    networkId: string,
    contractAddress: string,
    value = '1',
  ): ISwapToken => ({
    symbol,
    networkId,
    contractAddress,
    decimals: 18,
    balanceParsed: value,
    fiatValue: value,
    price: '1',
  });
  const ethMainnet = native('evm--1', '0.5');
  const ethArbitrum = native('evm--42161', '0.25');
  const usdtBase = erc20('USDT', 'evm--8453', '0xusdt', '300');
  const usdcEArbitrum = erc20('USDC.e', 'evm--42161', '0xusdce', '500');
  const holdings = [ethMainnet, ethArbitrum, usdtBase, usdcEArbitrum];
  // A TWAP order selling USDT on Ethereum is short of it.
  const select = (buyToken?: ISwapToken, tokens = holdings) =>
    selectStockTopUpSource({ tokens, toToken: token('USDT', '0'), buyToken });

  it.each([
    [
      'WETH on Ethereum',
      erc20('WETH', 'evm--1', '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'),
    ],
    ['ETH on Arbitrum', native('evm--42161', '0')],
    [
      'WETH on Polygon, not its wrapped native',
      erc20('WETH', 'evm--137', '0x7ceb23fd6bc0add59e62ac25578270cff1b9f619'),
    ],
  ])('skips ETH on every network when buying %s', (_, buyToken) => {
    // Without the rule the ETH on the pay network would be sold.
    expect(select()).toEqual(ethMainnet);
    expect(select(buyToken)).toEqual(usdcEArbitrum);
  });

  it('skips a bridged form of the stable coin being bought', () => {
    const usdc = erc20('USDC', 'evm--1', '0xa0b8');
    expect(select(usdc, [usdtBase, usdcEArbitrum])).toEqual(usdtBase);
  });

  it('skips USDC.e when a recovered USDC buy uses the address as its symbol', () => {
    const address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const buyToken = erc20(address, 'evm--1', address);
    expect(select(buyToken, [usdcEArbitrum, usdtBase])).toEqual(usdtBase);
  });

  it('skips USDT0 when a recovered USDT buy has an empty symbol', () => {
    const address = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const usdt0 = erc20('USDT0', 'evm--42161', '0xusdt0', '500');
    expect(select(erc20('', 'evm--1', address), [usdt0])).toBeUndefined();
  });

  it('does not treat the Ethereum USDC address on another network as USDC', () => {
    const address = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const buyToken = erc20(address, 'evm--56', address);
    expect(select(buyToken, [usdcEArbitrum])).toEqual(usdcEArbitrum);
  });

  it('skips a native token whose wrapped form is being bought', () => {
    const wbnb = erc20(
      'WBNB',
      'evm--56',
      '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
    );
    const bnb = native('evm--56', '1', 'BNB');
    expect(
      selectStockTopUpSource({
        tokens: [bnb, usdtBase],
        toToken: token('USDC', '0', 'evm--56'),
        buyToken: wbnb,
      }),
    ).toEqual(usdtBase);
  });

  it('excludes ETH when a recovered WETH order uses its address as the symbol', () => {
    const address = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
    expect(select(erc20(address, 'evm--1', address))).toEqual(usdcEArbitrum);
  });

  it('recognizes the Polygon wrapped native contract even with its former symbol', () => {
    const wmatic = erc20(
      'WMATIC',
      'evm--137',
      '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
    );
    expect(
      selectStockTopUpSource({
        tokens: [native('evm--137', '1', 'POL'), usdtBase],
        toToken: token('USDT', '0', 'evm--137'),
        buyToken: wmatic,
      }),
    ).toEqual(usdtBase);
  });

  it('keeps the usual choice when buying something else', () => {
    expect(select(erc20('UNI', 'evm--1', '0x1f98'))).toEqual(ethMainnet);
    // Staked ETH is a different token from ETH.
    expect(select(erc20('stETH', 'evm--1', '0xae7a'))).toEqual(ethMainnet);
  });

  it('settles early only on a holding the buy allows', () => {
    const decision = decideStockTopUpSource({
      tokens: [ethMainnet],
      toToken: token('USDT', '0'),
      buyToken: native('evm--1', '0'),
      pendingNetworkIds: ['evm--42161'],
    });
    expect(decision).toEqual({ token: undefined, settled: false });
  });

  it('tells which holdings are the same asset as the buy', () => {
    const weth = erc20(
      'WETH',
      'evm--8453',
      '0x4200000000000000000000000000000000000006',
    );
    expect(isSameStockTopUpAsset(ethMainnet, weth)).toBe(true);
    expect(isSameStockTopUpAsset(usdtBase, weth)).toBe(false);
  });
});
