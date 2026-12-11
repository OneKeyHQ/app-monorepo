import { ArbitrumUSDC } from '@onekeyhq/shared/src/consts/addresses';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  filterUSDaiOtherStrategyProtocols,
  seedUsdcPayKeyForUSDai,
} from './usdAiOtherStrategy';

const mockRememberPicked = jest.fn();
const mockRefreshPicked = jest.fn();

jest.mock('../pages/EarnRouter/EarnRouterPayWith', () => ({
  rememberPickedPayTokenIfMissing: (...args: unknown[]) => {
    mockRememberPicked(...args);
  },
  refreshPickedPayToken: (...args: unknown[]) => {
    mockRefreshPicked(...args);
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: jest.fn(),
    },
  },
}));

describe('usdAiOtherStrategy', () => {
  beforeEach(() => {
    mockRememberPicked.mockReset();
    mockRefreshPicked.mockReset();
  });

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

  it('seeds Arbitrum USDC payKey and refreshes balance/price when accountId is set', async () => {
    const key = await seedUsdcPayKeyForUSDai({
      accountId: 'acc-1',
      indexedAccountId: 'idx-1',
      usdcLogoURI: 'https://example.com/usdc.png',
    });

    expect(key).toBe(
      `earn-pay-picked|evm--42161|${ArbitrumUSDC.toLowerCase()}|acc-1`,
    );
    expect(mockRememberPicked).toHaveBeenCalledTimes(1);
    expect(mockRefreshPicked).toHaveBeenCalledTimes(1);
  });
});
