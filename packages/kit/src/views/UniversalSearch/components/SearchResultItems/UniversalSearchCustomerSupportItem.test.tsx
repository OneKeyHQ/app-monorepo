/** @jest-environment jsdom */

import { fireEvent, render, waitFor } from '@testing-library/react';

import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchCustomerSupportItem } from './UniversalSearchCustomerSupportItem';

const mockCalls: string[] = [];
const mockPop = jest.fn(() => mockCalls.push('pop'));
const mockShowIntercom = jest.fn(async () => {
  mockCalls.push('showIntercom');
});
const mockSearchClick = jest.fn();
const mockAddIntoRecentSearchList = jest.fn();

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    onPress,
    title,
    testID,
  }: {
    onPress: () => void;
    title: string;
    testID: string;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockPop,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: { addIntoRecentSearchList: mockAddIntoRecentSearchList },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: () => mockShowIntercom(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: {
        universalSearchClick: (...args: unknown[]) => {
          mockSearchClick(...args);
        },
      },
    },
  },
}));

it('closes search, opens support and records the search', async () => {
  const { getByTestId } = render(
    <UniversalSearchCustomerSupportItem
      item={{
        type: EUniversalSearchType.CustomerSupport,
        payload: { title: '客服' },
      }}
      getSearchInput={() => '客服'}
      source={EUniversalSearchSource.Wallet}
    />,
  );
  const row = getByTestId('universal-search-customer-support-item');
  expect(row.textContent).toBe('客服');

  fireEvent.click(row);

  await waitFor(() =>
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'customer-support',
        text: '客服',
        type: EUniversalSearchType.CustomerSupport,
      }),
    ),
  );
  expect(mockCalls).toEqual(['pop', 'showIntercom']);
  expect(mockSearchClick).toHaveBeenCalledWith({
    source: EUniversalSearchSource.Wallet,
    searchText: '客服',
    type: EUniversalSearchType.CustomerSupport,
    itemId: 'customer-support',
    itemTitle: '客服',
  });
});
