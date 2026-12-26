/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import { useUniversalSearchActions } from './actions.desktop';

const mockGet = jest.fn();
const mockSet = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      universalSearch: {
        getData: () => mockGet() as unknown,
        setRawData: (data: unknown) => mockSet(data) as unknown,
      },
    },
  },
}));

const item = {
  id: 'eth',
  text: 'ETH',
  type: EUniversalSearchType.V2MarketToken,
  timestamp: 1,
};
beforeEach(() => jest.clearAllMocks());

it('keeps nothing that was opened', () => {
  const { result } = renderHook(() => useUniversalSearchActions());
  result.current.current.addIntoRecentSearchList(item);
  expect(mockSet).not.toHaveBeenCalled();
});

it('clears what an earlier version kept, and writes nothing otherwise', async () => {
  const { result } = renderHook(() => useUniversalSearchActions());
  mockGet.mockResolvedValueOnce({ recentSearch: [item] });
  await result.current.current.clearAllRecentSearch();
  expect(mockSet).toHaveBeenCalledWith({ recentSearch: [] });
  mockSet.mockClear();
  mockGet.mockResolvedValueOnce({ recentSearch: [] });
  await result.current.current.clearAllRecentSearch();
  expect(mockSet).not.toHaveBeenCalled();
});
