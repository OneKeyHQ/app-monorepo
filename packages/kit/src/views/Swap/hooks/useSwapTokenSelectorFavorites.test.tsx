/** @jest-environment jsdom */

import { renderHook, waitFor } from '@testing-library/react';

import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import { useSwapTokenSelectorFavorites } from './useSwapTokenSelectorFavorites';

const mockFetchMarketBasicConfig = jest.fn<Promise<unknown>, []>();
const mockFetchSwapTokenDetails = jest.fn<Promise<unknown>, [unknown]>();

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketBasicConfig: () => mockFetchMarketBasicConfig(),
    },
    serviceSwap: {
      fetchSwapTokenDetails: (params: unknown) =>
        mockFetchSwapTokenDetails(params),
    },
  },
}));
jest.mock('../../../states/jotai/contexts/marketV2', () => ({
  useMarketWatchListV2Atom: jest.fn(),
}));
jest.mock('../../Market/components/watchListHooksV2', () => ({
  useWatchListV2Action: jest.fn(),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

const networks = [
  { networkId: 'onekeyall--0', isAllNetworks: true },
  { networkId: 'evm--1', name: 'Ethereum' },
] as ISwapNetwork[];
const link = {
  networkId: 'evm--1',
  contractAddress: '0x514910771af9ca656af840dff83e8264ecf986ca',
  symbol: 'LINK',
  name: 'Chainlink',
  decimals: 18,
};
const linkFavorite = {
  chainId: 'evm--1',
  contractAddress: link.contractAddress,
};
const solanaFavorite = {
  chainId: 'sol--101',
  contractAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
};

type IParams = Parameters<typeof useSwapTokenSelectorFavorites>[0];

function render({
  saved,
  ...params
}: Partial<IParams> & { saved: IMarketWatchListItemV2[] | undefined }) {
  const watchlist = {
    items: saved,
    addToken: jest.fn(),
    removeToken: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
  };
  return renderHook(() =>
    useSwapTokenSelectorFavorites({
      watchlist,
      active: true,
      networks,
      networksReady: true,
      walletTokens: undefined,
      currency: 'usd',
      searchKeyword: '',
      ...params,
    }),
  );
}

describe('useSwapTokenSelectorFavorites', () => {
  beforeEach(() => {
    mockFetchMarketBasicConfig.mockReset().mockResolvedValue({
      data: {
        recommendTokens: [{ ...linkFavorite, symbol: 'LINK' }],
      },
    });
    mockFetchSwapTokenDetails.mockReset().mockResolvedValue([link]);
  });

  it('offers recommended tokens to a user who saved nothing', async () => {
    const { result } = render({ saved: [] });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.emptyReason).toBe('noneSaved');
    expect(result.current.suggestions).toHaveLength(1);
  });

  it('tells saved favorites that cannot be chosen here from no favorites', () => {
    const { result } = render({ saved: [solanaFavorite] });

    expect(result.current.loading).toBe(false);
    expect(result.current.emptyReason).toBe('noneAvailable');
    expect(result.current.otherNetworks).toBe('all');
    expect(result.current.suggestions).toEqual([]);
    expect(mockFetchMarketBasicConfig).not.toHaveBeenCalled();
  });

  it('reports the favorites of other networks once every row is known', async () => {
    const { result } = render({ saved: [solanaFavorite, linkFavorite] });

    expect(result.current.loading).toBe(true);
    expect(result.current.otherNetworks).toBe('none');

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.emptyReason).toBeUndefined();
    expect(result.current.items).toHaveLength(1);
    expect(result.current.otherNetworks).toBe('some');
  });

  it('keeps loading until the networks are known', () => {
    const { result } = render({
      saved: [linkFavorite],
      networks: [],
      networksReady: false,
    });

    expect(result.current.loading).toBe(true);
    expect(result.current.emptyReason).toBeUndefined();
    expect(result.current.otherNetworks).toBe('none');
  });
});
