/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import SearchModal from '.';

import { fireEvent, render } from '@testing-library/react';

import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';

/*
yarn jest packages/kit/src/views/Discovery/pages/SearchModal/SearchModal.test.tsx
*/

// The public test vector of private key 1.
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

const mockHandleWebSite = jest.fn();

jest.mock('@react-navigation/core', () => ({
  useFocusEffect: () => {},
  useRoute: () => ({ params: { useCurrentWindow: false, tabId: 'tab-1' } }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  Keyboard: { dismiss: jest.fn() },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  const Page = Object.assign(Box, { Header: () => null, Body: Box });
  return {
    Page,
    ScrollView: Box,
    SearchBar: ({
      testID,
      value,
      onSearchTextChange,
      onSubmitEditing,
    }: {
      testID: string;
      value: string;
      onSearchTextChange: (text: string) => void;
      onSubmitEditing: () => void;
    }) => (
      <input
        aria-label={testID}
        value={value}
        onChange={(event) => onSearchTextChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            onSubmitEditing();
          }
        }}
      />
    ),
    Stack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: jest.fn(),
}));
jest.mock('../../components/SearchResultContent', () => ({
  SearchResultContent: () => null,
}));
jest.mock('../../hooks/useSearchModalData', () => ({
  useSearchModalData: () => ({
    localData: null,
    refreshLocalData: jest.fn(),
    searchList: [],
    displaySearchList: false,
    displayBookmarkList: false,
    displayHistoryList: false,
    SEARCH_ITEM_ID: 'SEARCH_ITEM_ID',
  }),
}));
jest.mock('../../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('../Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (Component: () => JSX.Element) => Component,
}));

describe('SearchModal submit', () => {
  // The website handler checks text passed with this enter method for a
  // wallet credential before it opens it.
  it('passes the submitted text as typed text', () => {
    const text = `localhost:3000/tx/${TEST_HEX_KEY}`;
    const view = render(<SearchModal />);
    const input = view.getByLabelText('discovery-search-input');

    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockHandleWebSite).toHaveBeenCalledWith({
      webSite: {
        url: text,
        title: text,
        logo: undefined,
        sortIndex: undefined,
      },
      useCurrentWindow: false,
      tabId: 'tab-1',
      enterMethod: EEnterMethod.addressBar,
    });
  });
});
