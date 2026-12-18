/** @jest-environment jsdom */

import { useImperativeHandle } from 'react';
import type { ReactNode, RefObject } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';

import HeaderLeftToolBarInput from './HeaderLeftToolBarInput';

import type { ISearchResultContentRef } from '../SearchResultContent';

/*
yarn jest packages/kit/src/views/Discovery/components/HeaderLeftToolBar/HeaderLeftToolBarInput.test.tsx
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
    Popover: () => null,
    ScrollView: Box,
    Stack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => () => {});
jest.mock('@onekeyhq/kit/src/hooks/useShortcutsOnRouteFocused', () => ({
  useShortcutsOnRouteFocused: () => {},
}));
jest.mock('@onekeyhq/kit/src/views/Prime/hooks/usePrimeAvailable', () => ({
  usePrimeAvailable: () => ({ isPrimeAvailable: false }),
}));
jest.mock('../../hooks/usePageTranslation', () => ({
  TranslatePopoverContent: () => null,
}));
jest.mock('../../hooks/useSearchPopoverFeatureFlag', () => ({
  useSearchPopoverShortcutsFeatureFlag: () => false,
  useSearchPopoverUIFeatureFlag: () => true,
}));
jest.mock('../../hooks/useSearchModalData', () => ({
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
jest.mock('../../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('../../utils/explorerUtils', () => ({
  formatHiddenHttpsUrl: (url: string) => ({ hiddenHttpsUrl: url }),
}));
// Mounts the list only while the popover shows, as the real one does.
jest.mock('../../pages/Dashboard/Welcome/SearchPopover', () => ({
  SearchPopover: ({
    isOpen,
    children,
  }: {
    isOpen: boolean;
    children: ReactNode;
  }) => (isOpen ? <div>{children}</div> : null),
}));
jest.mock('../DappInfoPopoverContent', () => ({
  DappInfoPopoverContent: () => null,
}));
jest.mock('../SearchResultContent', () => ({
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
  const view = render(
    <HeaderLeftToolBarInput
      iconConfig={{ iconName: 'LockSolid', iconColor: '$iconSuccess' }}
      url="https://example.com/page"
      hostSecurity={undefined}
    />,
  );
  const input = view.getByLabelText('explore-index-search-input');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('browser address bar Enter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchList = [];
  });

  it('opens the selected row when a list is shown', () => {
    mockSearchList = [{ type: 'search-action' }];

    typeAndPressEnter('how to stake eth');

    expect(mockOpenSelectedItem).toHaveBeenCalledTimes(1);
    expect(mockHandleWebSite).not.toHaveBeenCalled();
  });

  // Nothing is listed when the web search row is withheld and nothing else
  // matches.
  it.each([
    ['a wallet credential', TEST_MNEMONIC],
    ['localhost text with a key', `localhost:3000/tx/${TEST_HEX_KEY}`],
    ['ordinary text', 'how to stake eth'],
  ])(
    'submits %s through the checked path when nothing is listed',
    (_, text) => {
      typeAndPressEnter(text);

      expect(mockOpenSelectedItem).not.toHaveBeenCalled();
      expect(mockHandleWebSite).toHaveBeenCalledWith({
        webSite: {
          url: text,
          title: text,
          logo: undefined,
          sortIndex: undefined,
        },
        useCurrentWindow: true,
        enterMethod: EEnterMethod.search,
      });
    },
  );
});
