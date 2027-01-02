import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  buildUSDaiStrategyOfferKey,
  filterUSDaiOtherStrategyProtocols,
  getUSDaiStrategyCopy,
  getUSDaiUsdcToken,
} from './usdAiOtherStrategy';

describe('usdAiOtherStrategy', () => {
  it('filters only active Arbitrum USD.AI deposit protocols', () => {
    const items = [
      {
        provider: { name: 'USDai', logoURI: '', aprWithoutFee: '27' },
        network: { networkId: 'evm--42161', name: 'Arbitrum', logoURI: '' },
        isEarning: false,
      },
      {
        provider: { name: 'USDai', logoURI: '', aprWithoutFee: '27' },
        network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
        isEarning: false,
      },
      {
        provider: { name: 'USDai', logoURI: '', aprWithoutFee: '0' },
        network: { networkId: 'evm--42161', name: 'Arbitrum', logoURI: '' },
        aprInfo: { button: { type: 'redeem' } },
        isEarning: false,
      },
      {
        provider: { name: 'Morpho', logoURI: '', aprWithoutFee: '5' },
        network: { networkId: 'evm--42161', name: 'Arbitrum', logoURI: '' },
        isEarning: false,
      },
    ] as IStakeProtocolListItem[];

    const filtered = filterUSDaiOtherStrategyProtocols(items);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].provider.name).toBe('USDai');
    expect(filtered[0].network.networkId).toBe('evm--42161');
  });

  it('prefers canonical Arbitrum USDC without carrying a source account', () => {
    const token = getUSDaiUsdcToken();
    expect(token).toMatchObject({
      networkId: 'evm--42161',
      contractAddress: ArbitrumUSDC,
      symbol: 'USDC',
      decimals: 6,
      isNative: false,
    });
    expect(token.payWithAccountId).toBeUndefined();
  });

  it('localizes USD.AI strategy copy across Simplified Chinese, Traditional Chinese and English (OK-70861, OK-70862)', () => {
    expect(buildUSDaiStrategyOfferKey('usdai-arb')).toBe(
      'strategy:usdai-usdc:usdai-arb',
    );
    expect(getUSDaiStrategyCopy('zh-CN')).toEqual({
      strategyBadge: '策略',
      cardBadge: 'USDai 策略',
      subtitle: 'USDC 兑换为 sUSDai',
    });
    expect(getUSDaiStrategyCopy('zh-HK')).toEqual({
      strategyBadge: '策略',
      cardBadge: 'USDai 策略',
      subtitle: 'USDC 兌換為 sUSDai',
    });
    expect(getUSDaiStrategyCopy('en-US')).toEqual({
      strategyBadge: 'Strategy',
      cardBadge: 'USDai Strategy',
      subtitle: 'USDC to sUSDai',
    });
  });
});
