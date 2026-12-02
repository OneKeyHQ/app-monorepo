import type backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';

import { resolveEarnAssetContracts } from './resolveEarnAssetContracts';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

type ITokenLookup = Parameters<
  typeof backgroundApiProxy.serviceToken.fetchTokenInfoOnly
>[0];
type IProtocolLookup = Parameters<
  typeof backgroundApiProxy.serviceStaking.getProtocolDetails
>[0];
const mockTokenInfo = jest.fn<Promise<unknown>, [ITokenLookup]>();
const mockProtocol = jest.fn<Promise<unknown>, [IProtocolLookup]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceToken: {
    fetchTokenInfoOnly: (input: ITokenLookup) => mockTokenInfo(input),
  },
  serviceStaking: {
    getProtocolDetails: (input: IProtocolLookup) => mockProtocol(input),
  },
}));

const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const eth = 'evm--1';
const base = 'evm--8453';
const info = (networkId: string, contractAddress = address) => ({
  name: 'USD Coin',
  symbol: 'USDC',
  decimals: 6,
  address: contractAddress,
  networkId,
  isNative: false,
});
function protocol(vault: string, networkId = eth): IEarnDesktopHoldOffer {
  return {
    kind: 'protocol',
    apr: 1,
    isFixedRate: false,
    key: vault,
    item: {
      symbol: 'USDC',
      isEarning: false,
      provider: {
        name: 'Morpho',
        vault,
        group: EStakeProtocolGroupEnum.Available,
        logoURI: '',
        website: '',
        rewardUnit: 'APY',
        poolFee: '0',
        totalStaked: '0',
        totalStakedFiatValue: '0',
        totalFiatValue: '0',
        minStakeAmount: '0',
        maxStakeAmount: '0',
        buttonStake: true,
        buttonUnstake: true,
        alerts: [],
      },
      network: { networkId, name: networkId, logoURI: '' },
    },
  };
}

const resolve = (
  offers: IEarnDesktopHoldOffer[],
  options: Partial<Parameters<typeof resolveEarnAssetContracts>[0]> = {},
) =>
  resolveEarnAssetContracts({
    address,
    offersBySymbol: new Map([['usdc', offers]]),
    holdings: [],
    signal: new AbortController().signal,
    ...options,
  });

beforeEach(() => {
  mockTokenInfo.mockReset();
  mockProtocol.mockReset();
});

it('uses the public deposit token of the same network, provider, symbol and vault for an unheld token', async () => {
  mockTokenInfo.mockResolvedValue({ info: info(eth) });
  mockProtocol.mockImplementation(async ({ vault }) => ({
    token: {
      info: info(eth, vault === 'correct' ? address.toUpperCase() : '0xother'),
    },
  }));
  const { matches, incomplete } = await resolve(
    [
      protocol('namesake'),
      protocol('correct'),
      protocol('correct'),
      protocol('elsewhere', base),
    ],
    { selectedNetworkId: eth },
  );
  expect(mockTokenInfo.mock.calls).toEqual([
    [{ networkId: eth, tokenAddress: address }],
  ]);
  expect(mockProtocol.mock.calls).toEqual(
    ['namesake', 'correct'].map((vault) => [
      { networkId: eth, provider: 'Morpho', symbol: 'USDC', vault },
    ]),
  );
  expect(matches).toEqual([
    {
      symbol: 'usdc',
      networkId: eth,
      address,
      protocolOfferKeys: ['correct'],
      rate: 1,
    },
  ]);
  expect(incomplete).toBe(false);
});

it('uses wallet holdings only to narrow candidates and never binds a token based on its symbol', async () => {
  mockProtocol.mockResolvedValue({ token: { info: info(eth, '0xother') } });
  const { matches } = await resolve([protocol('namesake')], {
    holdings: [
      {
        accountId: 'selected',
        networkId: eth,
        tokens: [{ $key: 'held', ...info(eth) }],
        map: {},
      },
    ],
  });
  expect(mockTokenInfo).not.toHaveBeenCalled();
  expect(mockProtocol.mock.calls).toEqual([
    [{ networkId: eth, provider: 'Morpho', symbol: 'USDC', vault: 'namesake' }],
  ]);
  expect(matches).toEqual([]);
});

it('retains independently verified matches on another network when one lookup fails', async () => {
  mockTokenInfo.mockImplementation(async ({ networkId }) => ({
    info: info(networkId),
  }));
  mockProtocol.mockImplementation(async ({ networkId }) => {
    if (networkId === eth) throw new OneKeyLocalError('unavailable');
    return { token: { info: info(networkId) } };
  });
  await expect(
    resolve([protocol('one'), protocol('two', base)]),
  ).resolves.toEqual({
    matches: [
      {
        symbol: 'usdc',
        networkId: base,
        address,
        protocolOfferKeys: ['two'],
        rate: 1,
      },
    ],
    incomplete: true,
  });
});

it('preserves case on Solana, excludes an incompatible chain and skips canceled searches', async () => {
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const sol = 'sol--101';
  mockTokenInfo.mockResolvedValue({ info: info(sol, mint) });
  mockProtocol.mockResolvedValue({
    token: { info: info(sol, mint.toLowerCase()) },
  });
  const offers = [protocol('solana', sol), protocol('evm', eth)];
  expect((await resolve(offers, { address: mint })).matches).toEqual([]);
  expect(mockTokenInfo).toHaveBeenCalledTimes(1);
  const controller = new AbortController();
  controller.abort();
  await resolve(offers, { address: mint, signal: controller.signal });
  expect(mockTokenInfo).toHaveBeenCalledTimes(1);
  expect(mockProtocol).toHaveBeenCalledTimes(1);
});
