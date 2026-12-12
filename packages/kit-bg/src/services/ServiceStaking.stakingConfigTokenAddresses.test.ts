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

  it('excludes native coin addresses such as Aptos APT, Cosmos ATOM and Sui SUI', async () => {
    const getNativeTokenAddress = jest.fn(
      async ({ networkId }: { networkId: string }) => {
        if (networkId === 'aptos--1') return '0x1::aptos_coin::AptosCoin';
        if (networkId === 'cosmos--cosmoshub-4') return 'uatom';
        return '';
      },
    );
    const service = new ServiceStaking({
      backgroundApi: { serviceToken: { getNativeTokenAddress } },
    });
    jest
      .spyOn(service, 'getStakingConfigs')
      .mockImplementation(async ({ symbol }) => {
        const bySymbol: Record<string, string> = {
          APT: '0x1::aptos_coin::AptosCoin',
          ATOM: 'uatom',
          SUI: '0x2::sui::SUI',
          USDC: '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b',
        };
        return {
          enabled: true,
          tokenAddress: bySymbol[symbol] ?? '',
        } as Awaited<ReturnType<typeof service.getStakingConfigs>>;
      });
    await expect(
      service.getStakingConfigTokenAddresses([
        { networkId: 'aptos--1', provider: 'everstake', symbol: 'APT' },
        {
          networkId: 'cosmos--cosmoshub-4',
          provider: 'everstake',
          symbol: 'ATOM',
        },
        { networkId: 'sui--mainnet', provider: 'momentum', symbol: 'SUI' },
        { networkId: 'sui--mainnet', provider: 'momentum', symbol: 'USDC' },
      ]),
    ).resolves.toEqual([
      null,
      null,
      null,
      '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b',
    ]);
    // Native token address lookup is deduplicated per networkId
    expect(getNativeTokenAddress).toHaveBeenCalledTimes(3);
  });
});
