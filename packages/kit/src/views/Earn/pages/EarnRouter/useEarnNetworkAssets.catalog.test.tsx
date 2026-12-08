/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { getProtocolTokenKey } from './readEarnProtocolTokenAddresses';
import { resolveEarnAssetContracts } from './resolveEarnAssetContracts';
import { useEarnNetworkAssets } from './useEarnNetworkAssets';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

let mockProtocolError = false;
let mockProtocolItems: IStakeProtocolListItem[] | undefined;
let mockTokenAddresses: Map<string, string> | undefined;
let mockNetworkOffers: IEarnDesktopHoldOffer[] = [];
let mockOfferMarkets: { market: { networkId: string }; reserves?: object }[] =
  [];

jest.mock('@onekeyhq/components', () => ({
  useIsWebHorizontalLayout: () => true,
  useMedia: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
// The protocol catalog is the only read with five dependencies; it answers
// for its own scope (the fourth), as a settled read does. The protocols'
// configured contracts are the only read with two
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (_run: unknown, deps: unknown[]) => {
    let result: unknown;
    if (deps.length === 5 && mockProtocolError) {
      result = { items: [], hasError: true, scope: deps[3] };
    } else if (deps.length === 5 && mockProtocolItems) {
      result = { items: mockProtocolItems, hasError: false, scope: deps[3] };
    } else if (deps.length === 2) {
      result = mockTokenAddresses;
    }
    return { result, run: jest.fn() };
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { account: { id: 'account' }, network: { id: 'evm--1' } },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnAtom: () => [{ availableAssetsByType: {} }],
}));
jest.mock('../../components/desktopHome/earnDesktopHome.utils', () => ({
  collectLendingOffers: () => new Map(),
  collectNetworkOffers: ({ networkId }: { networkId: string }) =>
    mockNetworkOffers.filter(
      (offer) =>
        offer.kind === 'protocol' && offer.item.network.networkId === networkId,
    ),
}));
jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopMarkets: () => ({
    offerMarkets: mockOfferMarkets,
    marketList: [],
    isLoaded: true,
    hasListError: false,
    hasFailedReserves: false,
    retryList: jest.fn(),
    retryFailedReserves: jest.fn(),
  }),
  useEarnDesktopWalletHoldings: () => ({
    hasError: false,
    refresh: jest.fn(),
    networkGroups: [],
    accountNetworkIds: [],
    isLoaded: true,
  }),
}));
jest.mock('../EarnAssetSelect/earnAssetSelect.utils', () => ({
  getEarnAssetType: jest.fn(),
  listAssetSelectNetworks: () => [],
  matchesAssetPickContract: jest.fn(),
}));
jest.mock('./earnRouter.utils', () => ({
  getEarnContractBalance: jest.fn(),
  listEarnNetworkIds: () => [],
  listPayTokens: () => [],
}));
jest.mock('./readEarnAssetProtocols', () => ({
  readEarnAssetProtocols: jest.fn(),
}));
jest.mock('./resolveEarnAssetContracts', () => ({
  resolveEarnAssetContracts: jest.fn(),
}));

beforeEach(() => {
  platformEnv.isNative = false;
  mockProtocolError = false;
  mockProtocolItems = undefined;
  mockTokenAddresses = undefined;
  mockNetworkOffers = [];
  mockOfferMarkets = [
    { market: { networkId: 'evm--1' }, reserves: {} },
    { market: { networkId: 'evm--8453' } },
  ];
});

it('names the network whose market reserves failed off native', () => {
  const { result } = renderHook(() => useEarnNetworkAssets({}));
  expect(result.current.incompleteCatalogNetworks).toEqual(['evm--8453']);
});

// Only the strict market source retries failed reserves, and native reads
// the other one: a search there keeps the short list instead of an error
// nothing can retry
it('keeps the short list on native when market reserves failed', () => {
  platformEnv.isNative = true;
  const { result } = renderHook(() => useEarnNetworkAssets({}));
  expect(result.current.incompleteCatalogNetworks).toBeUndefined();
  expect(result.current.hasCatalogError).toBe(false);
});

it.each([
  { platform: 'web', isNative: false },
  { platform: 'native', isNative: true },
])(
  'reports a failed protocol catalog, which the page retries ($platform)',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockProtocolError = true;
    const across = renderHook(() => useEarnNetworkAssets({}));
    expect(across.result.current.incompleteCatalogNetworks).toBe('all');
    expect(across.result.current.hasCatalogError).toBe(true);
    const onNetwork = renderHook(() =>
      useEarnNetworkAssets({ networkId: 'evm--1' }),
    );
    expect(onNetwork.result.current.incompleteCatalogNetworks).toEqual([
      'evm--1',
    ]);
  },
);

describe('a protocol-only token on one network (TOKENS-03)', () => {
  const U = '0xCe24439F2D9C6a2289F741120FE202248B666666';
  const lista: IStakeProtocolListItem = {
    symbol: 'U',
    isEarning: false,
    provider: {
      name: 'Lista',
      vault: '',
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
    network: { networkId: 'evm--56', name: 'BNB Chain', logoURI: '' },
  };

  beforeEach(() => {
    mockProtocolItems = [lista];
    mockNetworkOffers = [
      {
        kind: 'protocol',
        key: 'u-lista',
        apr: 5,
        isFixedRate: false,
        item: lista,
      },
    ];
  });

  it('carries the contract its config names, so the row has its menu', async () => {
    mockTokenAddresses = new Map([[getProtocolTokenKey(lista), U]]);
    const { result } = renderHook(() => useEarnNetworkAssets({}));
    expect(result.current.tokens.map((token) => token.addresses)).toEqual([
      [{ networkId: 'evm--56', address: U, rate: 5 }],
    ]);

    // A pasted contract binds the offer even when its details can't be read
    jest
      .mocked(resolveEarnAssetContracts)
      .mockResolvedValue({ matches: [], incomplete: true });
    await expect(
      result.current.resolveContract?.(
        U.toLowerCase(),
        undefined,
        new AbortController().signal,
      ),
    ).resolves.toEqual({
      matches: [
        {
          symbol: 'u',
          networkId: 'evm--56',
          address: U.toLowerCase(),
          protocolOfferKeys: ['u-lista'],
          rate: 5,
        },
      ],
      incomplete: true,
    });
  });

  it('has no contract while the config has not named one', () => {
    const { result } = renderHook(() => useEarnNetworkAssets({}));
    expect(result.current.tokens.map((token) => token.addresses)).toEqual([[]]);
  });
});
