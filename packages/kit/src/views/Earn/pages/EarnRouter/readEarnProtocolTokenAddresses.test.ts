import type backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  getProtocolTokenKey,
  matchEarnProtocolContracts,
  mergeEarnContractMatches,
  readEarnProtocolTokenAddresses,
} from './readEarnProtocolTokenAddresses';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

type IConfigLookup = Parameters<
  typeof backgroundApiProxy.serviceStaking.getStakingConfigTokenAddresses
>[0];
type IDetailLookup = Parameters<
  typeof backgroundApiProxy.serviceStaking.getProtocolDetails
>[0];
const mockTokenAddresses = jest.fn<
  Promise<(string | null)[]>,
  [IConfigLookup]
>();
const mockProtocolDetails = jest.fn<
  Promise<{
    token?: { info?: { address?: string; isNative?: boolean } };
  }>,
  [IDetailLookup]
>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceStaking: {
    getStakingConfigTokenAddresses: (input: IConfigLookup) =>
      mockTokenAddresses(input),
    getProtocolDetails: (input: IDetailLookup) => mockProtocolDetails(input),
  },
}));

const U = '0xCe24439F2D9C6a2289F741120FE202248B666666';

function item(
  networkId: string,
  provider: string,
  symbol: string,
  vault = '',
): IStakeProtocolListItem {
  return {
    symbol,
    isEarning: false,
    provider: {
      name: provider,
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
  };
}

const offer = (
  protocol: IStakeProtocolListItem,
  key: string,
  apr: number,
): IEarnDesktopHoldOffer => ({
  kind: 'protocol',
  key,
  apr,
  isFixedRate: false,
  item: protocol,
});

beforeEach(() => {
  mockTokenAddresses.mockReset();
  mockProtocolDetails.mockReset();
});

describe('a protocol token contract (TOKENS-03)', () => {
  it('reads each protocol token once and leaves coins and unknown flows out', async () => {
    // The background names a token only for an enabled flow that has one
    mockTokenAddresses.mockImplementation(async (lookups) =>
      lookups.map(({ symbol }) => (symbol === 'U' ? U : null)),
    );
    const uVaultA = item('evm--56', 'Lista', 'U', 'vault-a');
    const uVaultB = item('evm--56', 'lista', 'U', 'vault-b');
    const read = await readEarnProtocolTokenAddresses([
      uVaultA,
      uVaultB,
      item('evm--56', 'Lista', 'BNB'),
      item('evm--56', 'Lista', 'BTW'),
      item('evm--56', 'Other', 'sUSDu'),
    ]);
    expect([...read]).toEqual([[getProtocolTokenKey(uVaultA), U]]);
    expect(getProtocolTokenKey(uVaultB)).toBe(getProtocolTokenKey(uVaultA));
    // One call for the whole list (CR #3)
    expect(mockTokenAddresses).toHaveBeenCalledTimes(1);
    expect(mockTokenAddresses).toHaveBeenCalledWith([
      { networkId: 'evm--56', provider: 'Lista', symbol: 'U' },
      { networkId: 'evm--56', provider: 'Lista', symbol: 'BNB' },
      { networkId: 'evm--56', provider: 'Lista', symbol: 'BTW' },
      { networkId: 'evm--56', provider: 'Other', symbol: 'sUSDu' },
    ]);

    // The config ships with the app: a second list reads nothing again
    mockTokenAddresses.mockClear();
    const again = await readEarnProtocolTokenAddresses([uVaultB]);
    expect(again.get(getProtocolTokenKey(uVaultA))).toBe(U);
    expect(mockTokenAddresses).not.toHaveBeenCalled();
  });

  it('asks again after a failed read', async () => {
    const vbUsdc = item('evm--747474', 'Morpho', 'vbUSDC');
    mockTokenAddresses.mockRejectedValueOnce(new OneKeyLocalError('offline'));
    expect((await readEarnProtocolTokenAddresses([vbUsdc])).size).toBe(0);
    mockTokenAddresses.mockResolvedValueOnce(['0x203a']);
    expect(
      (await readEarnProtocolTokenAddresses([vbUsdc])).get(
        getProtocolTokenKey(vbUsdc),
      ),
    ).toBe('0x203a');
    expect(mockTokenAddresses).toHaveBeenCalledTimes(2);
  });

  it('binds a pasted contract to the offers whose configured token it is', () => {
    const onBsc = item('evm--56', 'Lista', 'U', 'vault-a');
    const otherVault = item('evm--56', 'Lista', 'U', 'vault-b');
    const onEth = item('evm--1', 'Lista', 'U');
    const tokenAddresses = new Map([
      [getProtocolTokenKey(onBsc), U],
      [
        getProtocolTokenKey(onEth),
        '0x0000000000000000000000000000000000000001',
      ],
    ]);
    const offersBySymbol = new Map([
      [
        'u',
        [offer(onBsc, 'a', 3), offer(otherVault, 'b', 5), offer(onEth, 'c', 9)],
      ],
    ]);
    // An EVM address is matched whatever its case
    expect(
      matchEarnProtocolContracts({
        address: U.toLowerCase(),
        offersBySymbol,
        tokenAddresses,
      }),
    ).toEqual([
      {
        symbol: 'u',
        networkId: 'evm--56',
        address: U.toLowerCase(),
        protocolOfferKeys: ['a', 'b'],
        rate: 5,
      },
    ]);
    expect(
      matchEarnProtocolContracts({
        address: U,
        selectedNetworkId: 'evm--1',
        offersBySymbol,
        tokenAddresses,
      }),
    ).toEqual([]);
  });

  it('merges both bindings of one contract, each token and network once', () => {
    const resolved = [
      {
        symbol: 'u',
        networkId: 'evm--56',
        address: U,
        protocolOfferKeys: ['a'],
        rate: 3,
      },
    ];
    const merged = mergeEarnContractMatches(resolved, [
      {
        symbol: 'u',
        networkId: 'evm--56',
        address: U,
        protocolOfferKeys: ['a', 'b'],
        rate: 5,
      },
      {
        symbol: 'usdt',
        networkId: 'evm--56',
        address: U,
        protocolOfferKeys: ['c'],
        rate: 1,
      },
    ]);
    expect(merged).toEqual([
      {
        symbol: 'u',
        networkId: 'evm--56',
        address: U,
        protocolOfferKeys: ['a', 'b'],
        rate: 5,
      },
      {
        symbol: 'usdt',
        networkId: 'evm--56',
        address: U,
        protocolOfferKeys: ['c'],
        rate: 1,
      },
    ]);
    // The resolver's own answer is left as it came
    expect(resolved[0].protocolOfferKeys).toEqual(['a']);
  });

  it('resolves Pendle deposit tokens from protocol details while excluding native coins', async () => {
    const PENDLE_TOKEN = '0x0a1a1a107e45b7ced86833863f482bc5f4ed82ef';
    mockProtocolDetails.mockImplementation(async ({ symbol }) => {
      if (symbol === 'sUSDe') {
        return { token: { info: { address: PENDLE_TOKEN, isNative: false } } };
      }
      if (symbol === 'APT') {
        return {
          token: {
            info: { address: '0x1::aptos_coin::AptosCoin', isNative: false },
          },
        };
      }
      return { token: { info: { address: '', isNative: true } } };
    });
    const pendleVaultA = item('evm--42161', 'pendle', 'sUSDe', '0xvault1');
    const pendleVaultB = item('evm--42161', 'Pendle', 'sUSDe', '0xvault2');
    const pendleEth = item('evm--42161', 'pendle', 'ETH', '0xvault3');
    const pendleApt = item('aptos--1', 'pendle', 'APT', '0xvault4');
    const read = await readEarnProtocolTokenAddresses([
      pendleVaultA,
      pendleVaultB,
      pendleEth,
      pendleApt,
    ]);
    expect([...read]).toEqual([
      [getProtocolTokenKey(pendleVaultA), PENDLE_TOKEN],
    ]);
    expect(mockTokenAddresses).not.toHaveBeenCalled();
    // Deduplicated across multiple maturities of the same (network, pendle, symbol)
    expect(mockProtocolDetails).toHaveBeenCalledTimes(3);
  });
});
