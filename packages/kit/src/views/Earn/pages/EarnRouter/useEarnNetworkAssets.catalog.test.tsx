/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import {
  ArbitrumSUSDai,
  ArbitrumUSDC,
  ArbitrumUSDai,
  EthereumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnCatalogItem } from '@onekeyhq/shared/types/earn/desktopCatalog';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import {
  appendCatalogStrategies,
  projectCatalog,
} from '../../components/desktopHome/desktopCatalog';
import { USD_AI_STRATEGY_KIND } from '../../utils/usdAiOtherStrategy';

import { getCatalogClassHint, holdingMenuTokens } from './earnCatalogAssets';
import {
  getProtocolTokenKey,
  matchEarnProtocolContracts,
} from './readEarnProtocolTokenAddresses';
import { resolveEarnAssetContracts } from './resolveEarnAssetContracts';
import {
  matchesOfferAssetPick,
  useEarnNetworkAssets,
} from './useEarnNetworkAssets';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

let mockProtocolError = false;
let mockWide = false;
let mockAccountNetworks: string[] = [];
let mockWalletNetworkGroups: { networkId: string }[] = [];
const mockListPayTokens = jest.fn<unknown[], [unknown]>(() => []);
let mockCatalogRows: ReturnType<typeof projectCatalog>[] = [];
const mockMarkets = jest.fn();
const mockDesktop = jest.fn();
jest.mock('../../components/desktopHome/useDesktopCatalog', () => ({
  useDesktopCatalog: (options: unknown) => {
    mockDesktop(options);
    return {
      rows: mockCatalogRows,
      isLoading: false,
      failed: false,
      retry: jest.fn(),
    };
  },
}));
let mockProtocolItems: IStakeProtocolListItem[] | undefined;
let mockTokenAddresses: Map<string, string> | undefined;
let mockNetworkOffers: IEarnDesktopHoldOffer[] = [];
let mockOfferMarkets: { market: { networkId: string }; reserves?: object }[] =
  [];

jest.mock('@onekeyhq/components', () => ({
  useIsWebHorizontalLayout: () => mockWide,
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
  useEarnDesktopMarkets: (options: unknown) => {
    mockMarkets(options);
    return {
      offerMarkets: mockOfferMarkets,
      marketList: [],
      isLoaded: true,
      hasListError: false,
      hasFailedReserves: false,
      retryList: jest.fn(),
      retryFailedReserves: jest.fn(),
    };
  },
  useEarnDesktopWalletHoldings: () => ({
    hasError: false,
    refresh: jest.fn(),
    networkGroups: mockWalletNetworkGroups,
    accountNetworkIds: mockAccountNetworks,
    isLoaded: true,
  }),
}));
jest.mock('../EarnAssetSelect/earnAssetSelect.utils', () => ({
  getEarnAssetType: jest.fn(),
  listAssetSelectNetworks: () => [],
  matchesAssetPickContract: jest.requireActual<
    typeof import('../EarnAssetSelect/earnAssetSelect.utils')
  >('../EarnAssetSelect/earnAssetSelect.utils').matchesAssetPickContract,
}));
jest.mock('./earnRouter.utils', () => ({
  getEarnContractBalance: jest.fn(),
  listEarnNetworkIds: () => [],
  listPayTokens: (args: unknown) => mockListPayTokens(args),
}));
jest.mock('./readEarnAssetProtocols', () => ({
  readEarnAssetProtocols: jest.fn(),
}));
jest.mock('./resolveEarnAssetContracts', () => ({
  resolveEarnAssetContracts: jest.fn(),
}));

const originalDesktop = platformEnv.isDesktop;
afterEach(() => {
  platformEnv.isDesktop = originalDesktop;
});

beforeEach(() => {
  platformEnv.isNative = false;
  mockWide = false;
  mockAccountNetworks = [];
  mockWalletNetworkGroups = [];
  mockListPayTokens.mockReset();
  mockListPayTokens.mockReturnValue([]);
  mockCatalogRows = [];
  mockMarkets.mockClear();
  mockDesktop.mockClear();
  jest.mocked(resolveEarnAssetContracts).mockClear();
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

const makeCatalogRow = (
  symbol: string,
  rate: string,
  overrides: Partial<IEarnCatalogItem> = {},
  disabled = false,
) => {
  const item: IEarnCatalogItem = {
    assetId: symbol.toLowerCase(),
    category: 'stable',
    symbol,
    logoURI: symbol,
    productType: 'flexible',
    rateRange: null,
    tvlFiatValue: null,
    offers: [
      {
        kind: 'protocol',
        offerId: symbol + rate,
        networkId: 'evm--1',
        symbol,
        provider: 'Unitas',
        token: { address: '0xAa', decimals: 6 },
        vault: symbol + rate,
        logoURI: symbol,
        withdrawal: [],
        rate: { kind: 'apy', value: rate },
        tvlFiatValue: null,
        actionType: disabled ? undefined : 'deposit',
        actions: disabled ? ['withdrawOnly'] : ['deposit'],
      },
    ],
    ...overrides,
  };
  return projectCatalog(item, new Map(), 'usd');
};

it.each([true, false])(
  'uses catalog addresses without public markets on wide layouts (Electron=%s)',
  (desktop) => {
    mockWide = true;
    platformEnv.isDesktop = desktop;
    mockCatalogRows = [
      makeCatalogRow('U', '6'),
      makeCatalogRow('U', '8', { productType: 'fixed' }),
    ];
    const { result } = renderHook(() => useEarnNetworkAssets({}));
    expect(mockDesktop).toHaveBeenCalledWith({ enabled: true });
    expect(mockMarkets).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, isActive: false }),
    );
    expect(result.current.tokens).toMatchObject([
      {
        symbol: 'U',
        type: 'stable',
        rate: 8,
        addresses: [{ address: '0xAa', networkId: 'evm--1', rate: 8 }],
      },
    ]);
    expect(result.current.isLoaded).toBe(true);
    expect(result.current.resolveContract).toBeUndefined();
    expect(resolveEarnAssetContracts).not.toHaveBeenCalled();
    const offers = result.current.offersBySymbol.get('u') ?? [];
    expect(offers.map((offer) => offer.key)).toEqual(['U8', 'U6']);
    const pick = {
      kind: 'token' as const,
      symbol: 'U',
      networkId: 'evm--1',
      contractAddress: '0xaa',
    };
    expect(matchesOfferAssetPick(offers[0], pick)).toBe(true);
    expect(
      matchesOfferAssetPick(offers[0], { ...pick, networkId: 'evm--56' }),
    ).toBe(false);
    expect(
      matchesOfferAssetPick(offers[0], {
        ...pick,
        contractAddress: '0xbb',
        protocolOfferKeys: ['U8'],
      }),
    ).toBe(false);
  },
);

it('shares the account network scope with cached desktop recommendations only', () => {
  platformEnv.isDesktop = true;
  mockWide = true;
  mockCatalogRows = [makeCatalogRow('U', '5')];
  mockAccountNetworks = ['evm--8453'];
  const { result, rerender } = renderHook(() => useEarnNetworkAssets({}));
  expect(result.current.catalogAccountNetworks).toEqual(new Set(['evm--8453']));
  expect(result.current.offersBySymbol.get('u')?.map((o) => o.key)).toEqual([
    'U5',
  ]);
  mockAccountNetworks = [];
  rerender();
  expect(result.current.catalogAccountNetworks).toEqual(new Set());
  mockWide = false;
  rerender();
  expect(result.current.catalogAccountNetworks).toBeUndefined();
});

it('keeps public markets and address resolution on narrow web', () => {
  platformEnv.isDesktop = false;
  mockWide = false;
  const { result } = renderHook(() => useEarnNetworkAssets({}));
  expect(mockDesktop).toHaveBeenCalledWith({ enabled: false });
  expect(mockMarkets).toHaveBeenCalledWith(
    expect.objectContaining({ enabled: true, isActive: true }),
  );
  expect(result.current.resolveContract).toBeDefined();
  expect(result.current.catalogAccountNetworks).toBeUndefined();
});

it('ranks distinct assets in the server category by available APR or APY and caps the logos at three', () => {
  const rows = [
    makeCatalogRow('U', '4'),
    makeCatalogRow('U', '8', { productType: 'fixed' }),
    makeCatalogRow('T', '7'),
    makeCatalogRow('A', '7.000000000000000001'),
    makeCatalogRow('V', '6'),
    makeCatalogRow('D', '90', {}, true),
    makeCatalogRow('O', '99', { category: 'other' }),
  ];
  expect(getCatalogClassHint(rows, 'U')).toEqual({
    assetClass: 'stable',
    rate: 8,
    logos: ['U', 'A', 'T'],
  });
  expect(getCatalogClassHint(rows, 'O')).toBeUndefined();
  expect(getCatalogClassHint(rows.slice(0, 2), 'U')).toBeUndefined();
});

it('keeps same-symbol assets separate and excludes products lacking a deposit action', () => {
  mockWide = true;
  platformEnv.isDesktop = true;
  mockCatalogRows = [
    makeCatalogRow('ETH', '3', { assetId: 'native-eth', category: 'eth' }),
    makeCatalogRow('ETH', '5', { assetId: 'bridged-eth', category: 'eth' }),
    makeCatalogRow(
      'ETH',
      '12',
      { assetId: 'native-eth', category: 'eth' },
      true,
    ),
  ];
  const { result } = renderHook(() => useEarnNetworkAssets({}));
  expect(result.current.tokens.map((token) => token.assetId)).toEqual([
    'native-eth',
    'bridged-eth',
  ]);
  const offers = result.current.offersBySymbol.get('eth') ?? [];
  expect(offers.map((offer) => offer.key)).toEqual(['ETH5', 'ETH3']);
  const pick = { kind: 'token' as const, symbol: 'ETH', assetId: 'native-eth' };
  expect(
    offers
      .filter((offer) => matchesOfferAssetPick(offer, pick))
      .map((offer) => offer.key),
  ).toEqual(['ETH3']);
});

it('includes paused holding networks only for this asset and supported account', () => {
  const row = makeCatalogRow('U', '4');
  const [offer] = row.offers;
  const paused = {
    ...offer,
    catalogOffer: {
      ...row.item.offers[0],
      networkId: 'evm--8453',
      disable: true,
      networkName: 'Base',
    },
  };
  const token = {
    assetId: row.item.assetId,
    name: 'U',
    symbol: 'U',
    type: 'stable' as const,
    logoURI: '',
    networks: [],
    addresses: [],
  };
  const tokens = [token, { ...token, assetId: 'other' }];
  expect(holdingMenuTokens(tokens, [paused], new Set())).toEqual(tokens);
  const menu = holdingMenuTokens(
    tokens,
    [paused, paused],
    new Set(['evm--8453']),
  );
  expect(menu[0].networks).toEqual([
    { id: 'evm--8453', name: 'Base', logoURI: '' },
  ]);
  expect(menu[1]).toBe(tokens[1]);
  expect(tokens[0].networks).toEqual([]);

  const withSolana = {
    ...token,
    networks: [{ id: 'sol--101', name: 'Solana', logoURI: '' }],
  };
  const supported = new Set(['evm--8453']);
  // The paused Base recommendation replaces the unsupported network.
  expect(
    holdingMenuTokens([withSolana], [paused], supported)[0].networks,
  ).toEqual(menu[0].networks);
  expect(holdingMenuTokens([withSolana], [offer], supported)[0]).toBe(
    withSolana,
  );
});

it('matches pasted Arbitrum USDC contract onto non-catalog USD.AI USDC-to-sUSDai strategy rows (OK-70861)', () => {
  const usdAiItem: IStakeProtocolListItem = {
    symbol: 'USDai',
    isEarning: false,
    provider: {
      name: 'USD.AI',
      vault: ArbitrumSUSDai,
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
    network: { networkId: 'evm--42161', name: 'Arbitrum', logoURI: '' },
  };
  const offersBySymbol = new Map<string, IEarnDesktopHoldOffer[]>([
    [
      'usdc',
      [
        {
          kind: 'protocol',
          key: `evm--42161-usd.ai-${ArbitrumSUSDai.toLowerCase()}:${USD_AI_STRATEGY_KIND}`,
          apr: 11.4,
          isFixedRate: false,
          strategyKind: USD_AI_STRATEGY_KIND,
          item: usdAiItem,
        },
      ],
    ],
    [
      'USDai'.toLowerCase(),
      [
        {
          kind: 'protocol',
          key: `evm--42161-usd.ai-${ArbitrumSUSDai.toLowerCase()}`,
          apr: 11.4,
          isFixedRate: false,
          item: usdAiItem,
        },
      ],
    ],
  ]);
  const tokenAddresses = new Map<string, string>([
    [getProtocolTokenKey(usdAiItem), ArbitrumUSDai],
  ]);

  expect(
    matchEarnProtocolContracts({
      address: ArbitrumUSDC.toLowerCase(),
      offersBySymbol,
      tokenAddresses,
    }),
  ).toEqual([
    {
      symbol: 'usdc',
      networkId: 'evm--42161',
      address: ArbitrumUSDC.toLowerCase(),
      protocolOfferKeys: [
        `evm--42161-usd.ai-${ArbitrumSUSDai.toLowerCase()}:${USD_AI_STRATEGY_KIND}`,
      ],
      rate: 11.4,
    },
  ]);
});

it('binds Arbitrum USDC wallet holdings to the USDC catalog token when Arbitrum only offers the projected USD.AI strategy (P2-R4-02)', () => {
  mockWide = true;
  platformEnv.isDesktop = true;
  const usdcEthOnly = makeCatalogRow('USDC', '4.2');
  const usdAiArbitrum = projectCatalog(
    {
      assetId: 'usdai-arb',
      category: 'stable',
      symbol: 'USDai',
      logoURI: 'USDai',
      productType: 'flexible',
      rateRange: null,
      tvlFiatValue: null,
      offers: [
        {
          kind: 'protocol',
          offerId: 'usdai-arb-1',
          networkId: 'evm--42161',
          symbol: 'USDai',
          provider: 'USDai',
          token: { address: ArbitrumUSDai, decimals: 18 },
          vault: ArbitrumSUSDai,
          logoURI: 'USDai',
          withdrawal: [],
          rate: { kind: 'apy', value: '11.4' },
          tvlFiatValue: null,
          actionType: 'deposit',
          actions: ['deposit'],
        },
      ],
    },
    new Map([
      ['evm--42161', { id: 'evm--42161', name: 'Arbitrum', logoURI: '' }],
    ]),
    'usd',
  );
  mockCatalogRows = appendCatalogStrategies([usdcEthOnly, usdAiArbitrum]);
  mockWalletNetworkGroups = [{ networkId: 'evm--42161' }];
  mockListPayTokens.mockImplementation((args: unknown) => {
    const { group } = args as { group: { networkId: string } };
    if (group.networkId !== 'evm--42161') return [];
    return [
      {
        amount: new BigNumber('15'),
        fiatValueUsd: new BigNumber('15'),
        token: {
          symbol: 'USDC',
          name: 'USD Coin',
          logoURI: 'usdc.png',
          address: ArbitrumUSDC,
          isNative: false,
        },
      },
    ];
  });

  const { result } = renderHook(() => useEarnNetworkAssets({}));
  const usdcToken = result.current.tokens.find(
    (token) => token.symbol === 'USDC',
  );
  expect(
    usdcToken?.networks.find((network) => network.id === 'evm--42161'),
  ).toMatchObject({
    id: 'evm--42161',
    rate: 11.4,
    balance: '15',
    fiatValue: 15,
  });

  // P2-R5-04: When Arbitrum also offers a lower-rate plain USDC vault (4.2%), all-network, single-network, and contract address rates stay unified at 11.4%
  const usdcArbitrumAndEth = makeCatalogRow('USDC', '4.2', {
    offers: [
      {
        kind: 'protocol',
        offerId: 'usdc-arb-plain',
        networkId: 'evm--42161',
        symbol: 'USDC',
        provider: 'Morpho',
        token: { address: ArbitrumUSDC, decimals: 6 },
        vault: '0x1111111111111111111111111111111111111111',
        logoURI: 'USDC',
        withdrawal: [],
        rate: { kind: 'apy', value: '4.2' },
        tvlFiatValue: null,
        actionType: 'deposit',
        actions: ['deposit'],
      },
    ],
  });
  mockCatalogRows = appendCatalogStrategies([
    usdcArbitrumAndEth,
    usdAiArbitrum,
  ]);
  const { result: coexistingResult } = renderHook(() =>
    useEarnNetworkAssets({}),
  );
  const coexistingUsdc = coexistingResult.current.tokens.find(
    (token) => token.symbol === 'USDC',
  );
  expect(coexistingUsdc?.rate).toBe(11.4);
  expect(
    coexistingUsdc?.networks.find((network) => network.id === 'evm--42161')
      ?.rate,
  ).toBe(11.4);
  expect(
    coexistingUsdc?.addresses.find((entry) => entry.networkId === 'evm--42161')
      ?.rate,
  ).toBe(11.4);

  // P2-R6-05: Canonical USDC uniquely receives the USD.AI strategy and Arbitrum USDC balance regardless of namesake directory order
  const canonicalUsdc = makeCatalogRow('USDC', '4.2', {
    assetId: 'usdc',
    offers: [
      {
        kind: 'protocol',
        offerId: 'usdc-eth-canonical',
        networkId: 'evm--1',
        symbol: 'USDC',
        provider: 'Morpho',
        token: { address: EthereumUSDC, decimals: 6 },
        vault: '0x3333333333333333333333333333333333333333',
        logoURI: 'USDC',
        withdrawal: [],
        rate: { kind: 'apy', value: '4.2' },
        tvlFiatValue: null,
        actionType: 'deposit',
        actions: ['deposit'],
      },
    ],
  });
  const namesakeUsdc = makeCatalogRow('USDC', '9.9', {
    assetId: 'token:evm--56:0x9999999999999999999999999999999999999999',
    offers: [
      {
        kind: 'protocol',
        offerId: 'usdc-bsc-namesake',
        networkId: 'evm--56',
        symbol: 'USDC',
        provider: 'Morpho',
        token: {
          address: '0x9999999999999999999999999999999999999999',
          decimals: 18,
        },
        vault: '0x4444444444444444444444444444444444444444',
        logoURI: 'USDC',
        withdrawal: [],
        rate: { kind: 'apy', value: '9.9' },
        tvlFiatValue: null,
        actionType: 'deposit',
        actions: ['deposit'],
      },
    ],
  });

  for (const ordered of [
    [canonicalUsdc, namesakeUsdc, usdAiArbitrum],
    [namesakeUsdc, canonicalUsdc, usdAiArbitrum],
  ]) {
    mockCatalogRows = appendCatalogStrategies(ordered);
    const { result: orderResult } = renderHook(() => useEarnNetworkAssets({}));
    const canonicalToken = orderResult.current.tokens.find(
      (token) => token.assetId === 'usdc',
    );
    const namesakeToken = orderResult.current.tokens.find(
      (token) =>
        token.assetId ===
        'token:evm--56:0x9999999999999999999999999999999999999999',
    );
    expect(canonicalToken?.balance).toBe('15');
    expect(namesakeToken?.balance).toBeUndefined();
    const arbContractMatches = orderResult.current.tokens.filter((token) =>
      token.addresses.some(
        (addr) =>
          addr.networkId === 'evm--42161' &&
          addr.address.toLowerCase() === ArbitrumUSDC.toLowerCase(),
      ),
    );
    expect(arbContractMatches.map((token) => token.assetId)).toEqual(['usdc']);
  }
});
