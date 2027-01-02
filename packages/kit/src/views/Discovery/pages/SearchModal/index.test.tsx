/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import SearchModal from '.';

import { fireEvent, render, screen } from '@testing-library/react';

/*
yarn jest packages/kit/src/views/Discovery/pages/SearchModal/index.test.tsx
*/

const mockPop = jest.fn();
const mockHandleWebSite = jest.fn();

jest.mock('@react-navigation/core', () => ({
  useFocusEffect: () => undefined,
  useRoute: () => ({ params: { useCurrentWindow: true, tabId: 'tab-1' } }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockPop,
}));
jest.mock('../../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('../../hooks/useSearchModalData', () => ({
  useSearchModalData: () => ({
    localData: null,
    refreshLocalData: jest.fn(),
    searchList: [],
    displaySearchList: false,
    displayBookmarkList: false,
    displayHistoryList: false,
    SEARCH_ITEM_ID: 'search-item',
  }),
}));
jest.mock('../../components/SearchResultContent', () => ({
  SearchResultContent: () => null,
}));
jest.mock('../Browser/WithBrowserProvider', () => ({
  withBrowserProvider: <T,>(Component: T) => Component,
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    Page: Object.assign(Container, { Header: () => null, Body: Container }),
    ScrollView: Container,
    Stack: Container,
    SearchBar: ({
      value,
      onSearchTextChange,
      onSubmitEditing,
    }: {
      value: string;
      onSearchTextChange: (value: string) => void;
      onSubmitEditing: () => void;
    }) => (
      <div>
        <input
          aria-label="Discovery Search"
          value={value}
          onChange={(event) => onSearchTextChange(event.target.value)}
        />
        <button type="button" onClick={onSubmitEditing}>
          Submit
        </button>
      </div>
    ),
  };
});

describe('Discovery SearchModal submit behavior', () => {
  const HEX_32 = `0x${'0'.repeat(63)}1`;
  const BASE58_64_BYTES = '4'.repeat(87);

  beforeEach(() => {
    mockPop.mockClear();
    mockHandleWebSite.mockClear();
  });

  const submitValue = (value: string) => {
    render(<SearchModal />);
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Discovery Search' }),
      {
        target: { value },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  };

  it.each([HEX_32, HEX_32.slice(2), BASE58_64_BYTES])(
    'closes the modal when submitting %s that opens in external browser',
    (value) => {
      submitValue(value);
      expect(mockHandleWebSite).toHaveBeenCalledWith(
        expect.objectContaining({
          webSite: expect.objectContaining({ url: value, title: value }),
        }),
      );
      expect(mockPop).toHaveBeenCalledTimes(1);
    },
  );

  it('does not pop the modal when submitting an unsearchable word list', () => {
    submitValue(`${'abandon '.repeat(11)}about`);
    expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('does not double-pop when submitting a regular URL or search query', () => {
    submitValue('https://app.uniswap.org');
    expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });
});
