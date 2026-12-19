/** @jest-environment jsdom */

import { useImperativeHandle } from 'react';
import type { ReactNode, RefObject } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';

import { SearchInput } from './SearchInput';

import type { ISearchResultContentRef } from '../../../components/SearchResultContent';

/*
yarn jest packages/kit/src/views/Discovery/pages/Dashboard/Welcome/SearchInput.test.tsx
*/

// Public test vectors: the BIP39 phrase of all-zero entropy, and private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

const mockHandleWebSite = jest.fn();
const mockOpenSelectedItem = jest.fn();
let mockSearchList: { type: string }[] = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Icon: () => null,
    Input: ({
      value,
      onChangeText,
      onKeyPress,
      onFocus,
      testID,
    }: {
      value: string;
      onChangeText: (text: string) => void;
      onKeyPress: (event: unknown) => void;
      onFocus: () => void;
      testID: string;
    }) => (
      <input
        aria-label={testID}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
        onKeyDown={onKeyPress}
        onFocus={onFocus}
      />
    ),
    ScrollView: Box,
    SizableText: Box,
    Stack: Box,
    View: Box,
    XStack: Box,
    useShortcuts: () => {},
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../../hooks/useSearchPopoverFeatureFlag', () => ({
  useSearchPopoverShortcutsFeatureFlag: () => false,
  useSearchPopoverUIFeatureFlag: () => true,
}));
jest.mock('../../../hooks/useSearchModalData', () => ({
  useSearchModalData: (searchValue: string) => ({
    localData: null,
    searchList: mockSearchList,
    displaySearchList: Boolean(searchValue) && mockSearchList.length > 0,
    displayHistoryList: false,
    SEARCH_ITEM_ID: 'SEARCH_ITEM_ID',
    refreshLocalData: () => {},
    totalItems: mockSearchList.length,
  }),
}));
jest.mock('../../../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('../../../hooks/useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: 'tab-1' }),
  useWebTabs: () => ({ tabs: [] }),
}));
// Mounts the list only while the popover shows, as the real one does.
jest.mock('./SearchPopover', () => ({
  SearchPopover: ({
    isOpen,
    children,
  }: {
    isOpen: boolean;
    children: ReactNode;
  }) => (isOpen ? <div>{children}</div> : null),
}));
jest.mock('./KeyboardShortcutKey', () => ({
  KeyboardShortcutKey: () => null,
}));
jest.mock('../../../components/SearchResultContent', () => ({
  SearchResultContent: ({
    innerRef,
  }: {
    innerRef: RefObject<ISearchResultContentRef>;
  }) => {
    useImperativeHandle(innerRef, () => ({
      openSelectedItem: mockOpenSelectedItem,
    }));
    return null;
  },
}));

function typeAndPressEnter(text: string) {
  const view = render(<SearchInput />);
  const input = view.getByLabelText('search-input') as HTMLInputElement;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
  return input;
}

describe('Discover search box Enter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchList = [];
  });

  it('opens the selected row and clears the field when a list is shown', () => {
    mockSearchList = [{ type: 'search-action' }];

    const input = typeAndPressEnter('how to stake eth');

    expect(mockOpenSelectedItem).toHaveBeenCalledTimes(1);
    expect(mockHandleWebSite).not.toHaveBeenCalled();
    expect(input.value).toBe('');
  });

  // Nothing is listed when the web search row is withheld and nothing else
  // matches.
  it.each([
    ['a wallet credential', TEST_MNEMONIC],
    ['localhost text with a key', `localhost:3000/tx/${TEST_HEX_KEY}`],
    ['ordinary text', 'how to stake eth'],
  ])(
    'submits %s through the checked path and clears the field when nothing is listed',
    (_, text) => {
      const input = typeAndPressEnter(text);

      expect(mockOpenSelectedItem).not.toHaveBeenCalled();
      expect(mockHandleWebSite).toHaveBeenCalledWith({
        webSite: {
          url: text,
          title: text,
          logo: undefined,
          sortIndex: undefined,
        },
        enterMethod: EEnterMethod.search,
      });
      expect(input.value).toBe('');
    },
  );
});
