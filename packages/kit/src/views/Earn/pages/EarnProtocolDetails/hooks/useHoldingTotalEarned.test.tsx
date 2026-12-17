/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import {
  buildHoldingEarningsPositions,
  findHoldingTotalEarned,
  useHoldingTotalEarned,
} from './useHoldingTotalEarned';

import type {
  IEarnPositionTotalEarned,
  IUsePortfolioEarningsResult,
  usePortfolioEarnings,
} from '../../../hooks/usePortfolioEarnings';
import type { IEarnPositionView } from '../../EarnPositions/mobile/earnPositionModel';

const mockUsePortfolioEarnings = jest.fn<
  IUsePortfolioEarningsResult,
  Parameters<typeof usePortfolioEarnings>
>();

jest.mock('../../../hooks/usePortfolioEarnings', () => ({
  usePortfolioEarnings: (params: Parameters<typeof usePortfolioEarnings>[0]) =>
    mockUsePortfolioEarnings(params),
}));

const owner = '0xowner';
function source({
  provider,
  symbol,
  vault,
  category = 'vault',
}: {
  provider: string;
  symbol: string;
  vault?: string;
  category?: string;
}) {
  return {
    category,
    networkId: 'evm--1',
    owner,
    earn: { manage: { provider, symbol, vault } },
  };
}
const holdingOf = (...sources: ReturnType<typeof source>[]) =>
  ({ sources }) as unknown as IEarnPositionView;

const morpho = source({ provider: 'morpho', symbol: 'USDC', vault: '0xVault' });
const lido = source({ provider: 'lido', symbol: 'ETH' });
const pendle = source({ provider: 'pendle', symbol: 'PT-USDe', vault: '0xPt' });
const aave = source({
  provider: 'aave',
  symbol: 'USDC',
  vault: '0xMarket',
  category: 'lending',
});

const figure = { value: '1.25', syncing: false } as IEarnPositionTotalEarned;

function earningsWith(
  getPosition: IUsePortfolioEarningsResult['getPosition'],
): IUsePortfolioEarningsResult {
  return {
    excludedProtocols: [],
    getPosition,
    refresh: async () => {},
  };
}

beforeEach(() => {
  mockUsePortfolioEarnings.mockReset();
  mockUsePortfolioEarnings.mockReturnValue(earningsWith(() => undefined));
});

// VAULT-TOTAL-EARNED: the vault page asks for its own positions' figures
describe('buildHoldingEarningsPositions', () => {
  it("names the page's positions as the earnings request keys them, a vault only where there is one", () => {
    expect(buildHoldingEarningsPositions(holdingOf(morpho, lido))).toEqual([
      {
        networkId: 'evm--1',
        accountAddress: owner,
        provider: 'morpho',
        symbol: 'USDC',
        vault: '0xVault',
      },
      {
        networkId: 'evm--1',
        accountAddress: owner,
        provider: 'lido',
        symbol: 'ETH',
      },
    ]);
  });

  it("leaves out Pendle, which keeps its own figures, and a lending supply, keyed by a reserve the page doesn't have", () => {
    expect(buildHoldingEarningsPositions(holdingOf(pendle, aave))).toEqual([]);
    expect(buildHoldingEarningsPositions(undefined)).toEqual([]);
  });
});

describe('findHoldingTotalEarned', () => {
  it('takes the first of the positions the answer has a figure for', () => {
    const positions = buildHoldingEarningsPositions(holdingOf(lido, morpho));
    const getPosition = jest.fn<
      IEarnPositionTotalEarned | undefined,
      Parameters<IUsePortfolioEarningsResult['getPosition']>
    >((query) => (query.provider === 'morpho' ? figure : undefined));
    expect(findHoldingTotalEarned(getPosition, positions)).toBe(figure);
    expect(getPosition).toHaveBeenCalledWith({
      networkId: 'evm--1',
      provider: 'morpho',
      vault: '0xVault',
      symbol: 'USDC',
    });
    expect(findHoldingTotalEarned(() => undefined, positions)).toBeUndefined();
  });
});

describe('useHoldingTotalEarned', () => {
  it("asks for the page's positions with the account the holding was read with", () => {
    mockUsePortfolioEarnings.mockReturnValue(earningsWith(() => figure));
    const { result } = renderHook(() =>
      useHoldingTotalEarned({
        holding: holdingOf(morpho),
        accountId: 'account-1',
        networkId: 'evm--1',
        indexedAccountId: 'indexed-a',
      }),
    );
    expect(result.current).toBe(figure);
    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith({
      accountId: 'account-1',
      networkId: 'evm--1',
      indexedAccountId: 'indexed-a',
      positions: buildHoldingEarningsPositions(holdingOf(morpho)),
      enabled: true,
    });
  });

  it('asks nothing for a page without a position it counts, keeping the 24h estimate', () => {
    const { result } = renderHook(() =>
      useHoldingTotalEarned({
        holding: holdingOf(pendle),
        accountId: 'account-1',
        networkId: 'evm--1',
      }),
    );
    expect(result.current).toBeUndefined();
    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith(
      expect.objectContaining({ positions: [], enabled: false }),
    );
  });
});
