/** @jest-environment jsdom */

import { act, fireEvent, render } from '@testing-library/react';

import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';
import type { IUniversalSearchDapp } from '@onekeyhq/shared/types/search';

import { UniversalSearchDappItem } from './UniversalSearchDappItem';

/*
yarn jest packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchDappItem.test.tsx
*/

// The public BIP39 test vector.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const mockAddIntoRecentSearchList = jest.fn();
const mockHandleWebSite = jest.fn();
const mockUniversalSearchClick = jest.fn();
const mockIsWalletSecretSearchInput = jest.fn(
  async (input: string) => input === TEST_MNEMONIC,
);

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  Image: Object.assign(() => null, { Fallback: () => null }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ onPress }: { onPress: () => void }) => (
    <button type="button" aria-label="result" onClick={onPress} />
  ),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      isWalletSecretSearchInput: (input: string) =>
        mockIsWalletSecretSearchInput(input),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: { addIntoRecentSearchList: mockAddIntoRecentSearchList },
  }),
}));
jest.mock('../../../Discovery/hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: {
        universalSearchClick: (params: unknown) => {
          mockUniversalSearchClick(params);
        },
      },
    },
  },
}));

const dappPayload = {
  name: 'Uniswap',
  url: 'https://app.uniswap.org',
  logo: '',
  description: '',
  networkIds: [],
  tags: [],
};
const webSearchItem = {
  type: EUniversalSearchType.Dapp,
  payload: { ...dappPayload, dappId: SEARCH_ITEM_ID, name: 'Search' },
} as IUniversalSearchDapp;
const dappItem = {
  type: EUniversalSearchType.Dapp,
  payload: { ...dappPayload, dappId: 'uniswap' },
} as IUniversalSearchDapp;

// Presses the row, then lets the check and both delayed steps run.
async function pressRow(
  item: IUniversalSearchDapp,
  getSearchInput: () => string,
) {
  const { getByLabelText } = render(
    <UniversalSearchDappItem
      item={item}
      getSearchInput={getSearchInput}
      source={EUniversalSearchSource.Browser}
    />,
  );
  await act(async () => {
    fireEvent.click(getByLabelText('result'));
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(200);
  });
}

describe('UniversalSearchDappItem', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('searches the web for the text in the field at the press, not a later edit', async () => {
    const getSearchInput = jest
      .fn<string, []>()
      .mockReturnValue(TEST_MNEMONIC)
      .mockReturnValueOnce('uniswap fees');

    await pressRow(webSearchItem, getSearchInput);

    expect(getSearchInput).toHaveBeenCalledTimes(1);
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith('uniswap fees');
    expect(mockUniversalSearchClick).toHaveBeenCalledWith(
      expect.objectContaining({ searchText: 'uniswap fees' }),
    );
    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: { title: 'Google', url: 'uniswap fees' },
      }),
    );
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledWith(
      expect.objectContaining({
        extra: expect.objectContaining({ searchQuery: 'uniswap fees' }),
      }),
    );
  });

  it('does nothing when the web search text is a wallet credential', async () => {
    await pressRow(webSearchItem, () => TEST_MNEMONIC);

    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    expect(mockUniversalSearchClick).not.toHaveBeenCalled();
    expect(mockHandleWebSite).not.toHaveBeenCalled();
    expect(mockAddIntoRecentSearchList).not.toHaveBeenCalled();
  });

  it('opens a dApp row without the check', async () => {
    await pressRow(dappItem, () => 'uniswap');

    expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({ dApp: dappItem.payload, webSite: undefined }),
    );
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledTimes(1);
  });
});
