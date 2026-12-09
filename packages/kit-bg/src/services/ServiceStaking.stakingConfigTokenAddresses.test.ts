import ServiceStaking from './ServiceStaking';

// TOKENS-03: the Earn window reads every row's deposit token in one call
describe('reading staking config token addresses in one call', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps the token of each enabled flow, in the order asked', async () => {
    const service = new ServiceStaking({ backgroundApi: {} });
    const configs = jest
      .spyOn(service, 'getStakingConfigs')
      .mockImplementation(async ({ symbol }) => {
        if (symbol === 'ETH') return null;
        return {
          enabled: symbol !== 'OFF',
          tokenAddress: symbol === 'NONE' ? '' : `0x${symbol}`,
        } as Awaited<ReturnType<typeof service.getStakingConfigs>>;
      });
    const items = ['USDC', 'ETH', 'OFF', 'NONE', 'DAI'].map((symbol) => ({
      networkId: 'evm--1',
      provider: 'aave',
      symbol,
    }));
    await expect(
      service.getStakingConfigTokenAddresses(items),
    ).resolves.toEqual(['0xUSDC', null, null, null, '0xDAI']);
    expect(configs).toHaveBeenCalledTimes(5);
    expect(configs).toHaveBeenCalledWith(items[0]);
  });

  it('fails as a whole so a caller can ask again', async () => {
    const service = new ServiceStaking({ backgroundApi: {} });
    jest
      .spyOn(service, 'getStakingConfigs')
      .mockRejectedValue(new Error('settings unavailable'));
    await expect(
      service.getStakingConfigTokenAddresses([
        { networkId: 'evm--1', provider: 'aave', symbol: 'USDC' },
      ]),
    ).rejects.toThrow('settings unavailable');
  });
});
