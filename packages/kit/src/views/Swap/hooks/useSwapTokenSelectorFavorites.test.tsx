/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useSwapFavoriteWatchlist } from './useSwapTokenSelectorFavorites';

const mockAddIntoWatchListV2 = jest.fn(async () => true);
const mockRemoveFromWatchListV2 = jest.fn(async () => true);
const mockResolveNativeMarketAssetId = jest.fn<
  Promise<string | undefined>,
  [{ networkId: string; symbol?: string; singleVariantOnly?: boolean }]
>();

jest.mock('../../../states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: () => [
    { data: [] as IMarketWatchListItemV2[], isMounted: true },
  ],
}));
jest.mock('../../Market/components/watchListHooksV2', () => ({
  useWatchListV2Action: () => ({
    addIntoWatchListV2: mockAddIntoWatchListV2,
    removeFromWatchListV2: mockRemoveFromWatchListV2,
  }),
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      resolveNativeMarketAssetId: (params: {
        networkId: string;
        symbol?: string;
        singleVariantOnly?: boolean;
      }) => mockResolveNativeMarketAssetId(params),
    },
  },
}));

const makeToken = (overrides: Partial<ISwapToken>): ISwapToken => ({
  networkId: 'xrp--0',
  contractAddress: '',
  isNative: true,
  symbol: 'XRP',
  name: 'XRP Ledger',
  decimals: 6,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveNativeMarketAssetId.mockResolvedValue(undefined);
});

describe('useSwapFavoriteWatchlist', () => {
  it('saves single-variant native coins by assetId and falls back to chain identity otherwise', async () => {
    const { result } = renderHook(() => useSwapFavoriteWatchlist());

    mockResolveNativeMarketAssetId.mockResolvedValueOnce('xrp');
    await act(() => result.current.toggle(makeToken({})));
    expect(mockResolveNativeMarketAssetId).toHaveBeenCalledWith({
      networkId: 'xrp--0',
      symbol: 'XRP',
      singleVariantOnly: true,
    });
    expect(mockAddIntoWatchListV2).toHaveBeenLastCalledWith([
      { chainId: '', contractAddress: '', assetId: 'xrp' },
    ]);

    mockResolveNativeMarketAssetId.mockRejectedValueOnce(
      new OneKeyLocalError('offline'),
    );
    await act(() =>
      result.current.toggle(
        makeToken({ networkId: 'evm--42161', symbol: 'ETH' }),
      ),
    );
    expect(mockAddIntoWatchListV2).toHaveBeenLastCalledWith([
      { chainId: 'evm--42161', contractAddress: '', isNative: true },
    ]);

    mockResolveNativeMarketAssetId.mockClear();
    const usdc = makeToken({
      networkId: 'evm--1',
      contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      isNative: false,
      symbol: 'USDC',
    });
    await act(() => result.current.toggle(usdc));
    expect(mockResolveNativeMarketAssetId).not.toHaveBeenCalled();
    expect(mockAddIntoWatchListV2).toHaveBeenLastCalledWith([
      {
        chainId: 'evm--1',
        contractAddress: usdc.contractAddress,
        isNative: false,
      },
    ]);
  });
});
