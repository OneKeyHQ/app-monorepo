/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import { buildReserveBorrowParams } from '../../../Borrow/pages/ReserveDetails/components/reservePosition.utils';

import { useLoanMarkets } from './useLoanMarkets';

import type { IEarnDesktopMarketReserves } from '../../components/desktopHome/earnDesktopHome.utils';
import type { IEarnAssetPick } from '../EarnAssetSelect/earnAssetSelect.utils';

let mockSource: {
  markets: IEarnDesktopMarketReserves[];
  isLoaded: boolean;
  isPublicMarketCurrent: (market: IBorrowMarketItem) => boolean;
  retryFailedReserves: () => Promise<void>;
};
const mockGetBorrowReserves = jest.fn<
  Promise<unknown>,
  [{ networkId: string; marketAddress: string }]
>();

jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
// The token selector opens over the window
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: ({ enabled }: { enabled: boolean }) => !enabled,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowReserves: (args: { networkId: string; marketAddress: string }) =>
        mockGetBorrowReserves(args),
    },
  },
}));
jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  MARKET_POLLING_INTERVAL: 0,
  useEarnDesktopMarkets: () => mockSource,
}));

const BASE_ID = 'evm--8453';
const text = { title: { text: '0' }, description: { text: '0' } };
const token = (symbol: string) => ({
  symbol,
  name: symbol,
  address: `0x${symbol.toLowerCase()}`,
  decimals: 8,
  logoURI: '',
});
const reserves = (collateral: string, loan: string) =>
  ({
    overview: { netWorth: text.title, netApy: text.title },
    supplied: { suppliedBalance: text, suppliedApy: text, assets: [] },
    borrowed: { borrowedBalance: text, borrowedApy: text, assets: [] },
    supply: {
      assets: [
        {
          reserveAddress: token(collateral).address,
          token: token(collateral),
          apyDetail: { apy: '0' },
          canBeCollateral: true,
          liquidationLtv: '86',
          walletBalance: text,
        },
      ],
    },
    borrow: {
      assets: [
        {
          reserveAddress: token(loan).address,
          token: token(loan),
          apyDetail: { apy: '4' },
          canBeBorrowed: true,
          available: text,
        },
      ],
    },
  }) as unknown as IBorrowReserveItem;
const market = (
  provider: string,
  networkId: string,
  marketAddress: string,
  name: string,
) =>
  ({
    provider,
    networkId,
    marketAddress,
    name,
    logoURI: '',
    network: { networkId, name: networkId, logoURI: '' },
  }) as IBorrowMarketItem;
const pair = (collateral: string, loan: string) => ({
  marketAddress: `0x${collateral}-${loan}`,
  marketName: `${collateral} / ${loan} · 86%`,
  collateral: { ...token(collateral), reserveAddress: '0x' },
  loan: { ...token(loan), reserveAddress: '0x' },
  canSupply: true,
  canBorrow: true,
  borrowApy: '4',
  liquidationLtv: '86',
});
const aave = {
  market: market('aave', 'evm--1', '0xcore', 'Aave Core Instance'),
  reserves: reserves('cbBTC', 'USDC'),
};
const kamino = {
  market: market('kamino', 'sol--101', 'main', 'Kamino Main Market'),
  reserves: reserves('cbBTC', 'USDC'),
};
const morphoOn = (
  networkId: string,
  pairs: ReturnType<typeof pair>[],
): IEarnDesktopMarketReserves => ({
  market: market('morpho-market', networkId, '0xmorpho', 'Morpho Market'),
  reserves: { ...reserves('cbBTC', 'USDC'), pairs },
});
const morphoBase = morphoOn(BASE_ID, [
  pair('cbBTC', 'USDC'),
  pair('WETH', 'USDC'),
]);

const cbBTC: IEarnAssetPick = { kind: 'token', symbol: 'cbBTC' };
const WETH: IEarnAssetPick = { kind: 'token', symbol: 'WETH' };
const USDC: IEarnAssetPick = { kind: 'token', symbol: 'USDC' };
type IParams = Parameters<typeof useLoanMarkets>[0];
const stableSymbols = new Set(['USDC']);
const render = (params: Partial<IParams> = {}) => {
  const initialProps: IParams = {
    collateral: cbBTC,
    borrow: USDC,
    networkId: BASE_ID,
    stableSymbols,
    ...params,
  };
  return renderHook(useLoanMarkets, { initialProps });
};
const labelsOf = ({ routes }: ReturnType<typeof useLoanMarkets>) =>
  routes.map((route) => route.marketPair ?? route.marketLabel);

beforeEach(() => {
  mockSource = {
    markets: [aave, morphoBase, kamino],
    isLoaded: true,
    isPublicMarketCurrent: () => true,
    retryFailedReserves: jest.fn(async () => undefined),
  };
  mockGetBorrowReserves
    .mockReset()
    .mockImplementation(async ({ marketAddress }) => {
      const [collateral, loan] = marketAddress.slice(2).split('-');
      return reserves(collateral, loan);
    });
});

describe('USDC against cbBTC (OK-70493)', () => {
  it("lists Morpho's market on Base alone, with the others to show", async () => {
    const { result } = render();
    // Its reserves are still on their way: one card stands in for it
    expect(result.current).toMatchObject({
      isLoaded: false,
      isFolded: true,
      comingCount: 1,
      foldCount: 2,
    });
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    expect(labelsOf(result.current)).toEqual(['cbBTC / USDC 86%']);
    expect(result.current.comingCount).toBe(0);
    // Only the pair the picks take in is read in full
    expect(mockGetBorrowReserves.mock.calls).toEqual([
      [
        {
          provider: 'morpho-market',
          networkId: BASE_ID,
          marketAddress: '0xcbBTC-USDC',
        },
      ],
    ]);
  });

  it('brings the others with every network, and reads nothing again', async () => {
    const { result, rerender } = render();
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    rerender({ collateral: cbBTC, borrow: USDC, stableSymbols });
    expect(labelsOf(result.current)).toEqual([
      'Aave Core',
      'cbBTC / USDC 86%',
      'Kamino Main',
    ]);
    expect(result.current).toMatchObject({
      isLoaded: true,
      isFolded: false,
      comingCount: 0,
      foldCount: 2,
    });
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
  });

  it("lists another network's own markets, with nothing behind them", async () => {
    const { result } = render({ networkId: 'evm--1' });
    expect(labelsOf(result.current)).toEqual(['Aave Core']);
    expect(result.current).toMatchObject({ isFolded: false, foldCount: 0 });
    expect(mockGetBorrowReserves).not.toHaveBeenCalled();
  });

  it("lists Aave's market on Base beside it where the window opened on that one", async () => {
    const aaveBase = {
      market: market('aave', BASE_ID, '0xbase', 'Aave Base Market'),
      reserves: reserves('cbBTC', 'USDC'),
    };
    mockSource = { ...mockSource, markets: [aaveBase, morphoBase, kamino] };
    // As Borrow on that market's USDC page asks for it
    const { networkId, routeKey } = buildReserveBorrowParams({
      market: aaveBase.market,
      symbol: 'USDC',
      reserveAddress: token('USDC').address,
      contractAddress: token('USDC').address,
      collateral: {
        symbol: 'cbBTC',
        reserveAddress: token('cbBTC').address,
        contractAddress: token('cbBTC').address,
      },
      wide: false,
    });
    const onBase = (pick: IEarnAssetPick, { address }: { address: string }) =>
      ({ ...pick, networkId, contractAddress: address }) as IEarnAssetPick;
    const { result } = render({
      collateral: onBase(cbBTC, token('cbBTC')),
      borrow: onBase(USDC, token('USDC')),
      networkId,
      directoryRouteKey: routeKey,
    });
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    expect(labelsOf(result.current)).toEqual(['Aave Base', 'cbBTC / USDC 86%']);
    expect(result.current.routes[0].key).toBe(routeKey);
    expect(result.current).toMatchObject({
      isFolded: false,
      foldCount: 0,
      scopeNetworkId: BASE_ID,
    });
  });

  it('waits on Base for the lists, one card in its place', () => {
    mockSource = { ...mockSource, markets: [], isLoaded: false };
    const { result } = render();
    expect(result.current).toMatchObject({
      isLoaded: false,
      isFolded: true,
      comingCount: 1,
      foldCount: 0,
    });
  });

  it('compares every network where nothing on Base lends the pair any more', () => {
    mockSource = { ...mockSource, markets: [aave, kamino] };
    const { result } = render();
    expect(labelsOf(result.current)).toEqual(['Aave Core', 'Kamino Main']);
    expect(result.current).toMatchObject({
      isFolded: false,
      foldCount: 0,
      scopeNetworkId: undefined,
    });
  });

  it('releases an automatic Base filter when Morpho stops lending the pair even if Aave Base remains', () => {
    const aaveBase = {
      market: market('aave', BASE_ID, '0xbase', 'Aave Base Market'),
      reserves: reserves('cbBTC', 'USDC'),
    };
    mockSource = { ...mockSource, markets: [aaveBase, aave, kamino] };
    const auto = render({ isAutoLeadNetwork: true });
    expect(labelsOf(auto.result.current)).toEqual([
      'Aave Base',
      'Aave Core',
      'Kamino Main',
    ]);
    expect(auto.result.current.scopeNetworkId).toBeUndefined();

    const explicit = render({ isAutoLeadNetwork: false });
    expect(labelsOf(explicit.result.current)).toEqual(['Aave Base']);
    expect(explicit.result.current.scopeNetworkId).toBe(BASE_ID);
  });

  it('names its market when that fails, and reads it again on Retry', async () => {
    mockGetBorrowReserves.mockRejectedValueOnce(new Error('offline'));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.failedMarkets.map(({ name }) => name)).toEqual([
        'cbBTC / USDC · 86%',
      ]),
    );
    expect(result.current).toMatchObject({
      routes: [],
      isFolded: true,
      comingCount: 0,
      foldCount: 2,
    });
    await act(async () => result.current.retryFailedReserves());
    expect(result.current.failedMarkets).toEqual([]);
    expect(labelsOf(result.current)).toEqual(['cbBTC / USDC 86%']);
    expect(mockSource.retryFailedReserves).toHaveBeenCalledTimes(1);
  });

  it("keeps its last figures through a failed refresh, but can't open a loan on them", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    const [{ market: lead }] = result.current.routes;
    expect(result.current.isPublicMarketCurrent(lead)).toBe(true);
    mockGetBorrowReserves.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.retryFailedReserves());
    expect(labelsOf(result.current)).toEqual(['cbBTC / USDC 86%']);
    expect(result.current.isPublicMarketCurrent(lead)).toBe(false);
  });
});

describe('any other pair', () => {
  it("lists every network's markets, Morpho's among them", async () => {
    mockSource = {
      ...mockSource,
      markets: [
        { ...aave, reserves: reserves('WETH', 'USDC') },
        morphoBase,
        morphoOn('evm--1', [pair('WETH', 'USDC')]),
      ],
    };
    const { result } = render({ collateral: WETH, networkId: undefined });
    // The cards come in together
    expect(result.current).toMatchObject({
      routes: [],
      isLoaded: false,
      comingCount: 3,
    });
    await waitFor(() => expect(result.current.isLoaded).toBe(true));
    expect(
      result.current.routes.map((route) => route.market.networkId),
    ).toEqual(['evm--1', BASE_ID, 'evm--1']);
    expect(result.current).toMatchObject({ isFolded: false, foldCount: 0 });
  });

  it('keeps the cards that are up while a pick brings more', async () => {
    const BTC: IEarnAssetPick = { kind: 'class', assetClass: 'btc' };
    mockSource = {
      ...mockSource,
      markets: [
        aave,
        morphoOn(BASE_ID, [pair('cbBTC', 'USDC'), pair('WBTC', 'USDC')]),
      ],
    };
    const { result, rerender } = render({ networkId: undefined });
    await waitFor(() => expect(result.current.routes).toHaveLength(2));
    rerender({ collateral: BTC, borrow: USDC, stableSymbols });
    expect(result.current).toMatchObject({ isLoaded: true, comingCount: 1 });
    expect(result.current.routes).toHaveLength(2);
    await waitFor(() => expect(result.current.routes).toHaveLength(3));
    expect(result.current.comingCount).toBe(0);
  });
});
