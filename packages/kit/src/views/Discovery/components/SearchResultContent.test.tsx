/** @jest-environment jsdom */

import { createRef } from 'react';
import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { isWalletSecretSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';

import { SearchResultContent } from './SearchResultContent';

import type { ISearchResultContentRef } from './SearchResultContent';
import type { IDiscoverySearchListItem } from '../utils/searchResultRanking';

/*
yarn jest packages/kit/src/views/Discovery/components/SearchResultContent.test.tsx
*/

// Public test vectors: the BIP39 phrase of all-zero entropy, and private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;
const SEARCH_ITEM_ID = 'SEARCH_ITEM_ID';

const mockHandleWebSite = jest.fn();
// The background check, run in place.
const mockIsWalletSecretSearchInput = jest.fn(async (input: string) =>
  isWalletSecretSearchInput(input),
);

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Icon: () => null,
    Image: { Loading: Box },
    SizableText: Box,
    Skeleton: () => null,
    Stack: Box,
    XStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ onPress, testID }: { onPress: () => void; testID: string }) => (
    <button type="button" aria-label={testID} onClick={onPress} />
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
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: false }],
}));
jest.mock('../hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => mockHandleWebSite,
}));
jest.mock('../pages/SearchModal/DappSearchModalSectionHeader', () => ({
  DappSearchModalSectionHeader: () => null,
}));
jest.mock('./DiscoveryIcon', () => ({
  DiscoveryIcon: () => null,
}));

const webSearchRow: IDiscoverySearchListItem = {
  type: 'search-action',
  key: SEARCH_ITEM_ID,
  title: 'Search',
  url: '',
  logo: '',
};

// The row the list shows for text typed as a URL.
const exactUrlRow = (url: string): IDiscoverySearchListItem => ({
  type: 'dapp',
  source: 'remote',
  key: `exact-url:${url}`,
  title: url,
  url,
  isExactUrl: true,
  dapp: {
    dappId: `exact-url:${url}`,
    name: url,
    url,
    logo: '',
    description: '',
    networkIds: [],
    tags: [],
  },
});

function renderContent({
  searchValue,
  searchList,
}: {
  searchValue: string;
  searchList: IDiscoverySearchListItem[];
}) {
  const onItemClick = jest.fn();
  const innerRef = createRef<ISearchResultContentRef>();
  const view = render(
    <SearchResultContent
      searchValue={searchValue}
      localData={null}
      searchList={searchList}
      displaySearchList={searchList.length > 0}
      displayBookmarkList={false}
      displayHistoryList={false}
      SEARCH_ITEM_ID={SEARCH_ITEM_ID}
      tabId="tab-1"
      onItemClick={onItemClick}
      innerRef={innerRef as React.RefObject<ISearchResultContentRef>}
    />,
  );
  return { ...view, onItemClick, innerRef };
}

// Runs a press or a submit, then lets the check be answered.
async function settle(action: () => void) {
  await act(async () => {
    action();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

describe('SearchResultContent web search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens a web search for ordinary text from the row', async () => {
    const { getAllByRole, onItemClick } = renderContent({
      searchValue: 'how to stake eth',
      searchList: [webSearchRow],
    });

    await settle(() => fireEvent.click(getAllByRole('button')[0]));

    const url = 'https://www.google.com/search?q=how%20to%20stake%20eth';
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(
      'how to stake eth',
    );
    expect(onItemClick).toHaveBeenCalledWith(
      expect.objectContaining({ url, title: 'how to stake eth' }),
    );
    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({ url, title: 'how to stake eth' }),
        tabId: 'tab-1',
      }),
    );
  });

  it('closes the list at the press, before the check answers', async () => {
    let answerCheck: (isWalletSecret: boolean) => void = () => {};
    mockIsWalletSecretSearchInput.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          answerCheck = resolve;
        }),
    );
    const { getAllByRole, onItemClick } = renderContent({
      searchValue: 'how to stake eth',
      searchList: [webSearchRow],
    });

    fireEvent.click(getAllByRole('button')[0]);

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(mockHandleWebSite).not.toHaveBeenCalled();

    await settle(() => answerCheck(false));

    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
  });

  it('opens nothing when the row is pressed for a wallet credential', async () => {
    // The list can still hold the row of the text typed before.
    const { getAllByRole, onItemClick } = renderContent({
      searchValue: TEST_MNEMONIC,
      searchList: [webSearchRow],
    });

    await settle(() => fireEvent.click(getAllByRole('button')[0]));

    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    // The list closes as on any press.
    expect(onItemClick).toHaveBeenCalledTimes(1);
    expect(mockHandleWebSite).not.toHaveBeenCalled();
  });

  it.each([`localhost/${TEST_MNEMONIC}`, `localhost:3000/tx/${TEST_HEX_KEY}`])(
    'opens nothing when the row is pressed for localhost text with a wallet credential: %s',
    async (text) => {
      const { getAllByRole } = renderContent({
        searchValue: text,
        searchList: [webSearchRow],
      });

      await settle(() => fireEvent.click(getAllByRole('button')[0]));

      expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(text);
      expect(mockHandleWebSite).not.toHaveBeenCalled();
    },
  );

  it('opens nothing when a wallet credential is submitted with the keyboard', async () => {
    const { innerRef } = renderContent({
      searchValue: TEST_MNEMONIC,
      searchList: [],
    });

    await settle(() => innerRef.current?.openSelectedItem());

    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    expect(mockHandleWebSite).not.toHaveBeenCalled();
  });

  it('opens a web search when ordinary text is submitted with the keyboard', async () => {
    const { innerRef } = renderContent({
      searchValue: 'how to stake eth',
      searchList: [],
    });

    await settle(() => innerRef.current?.openSelectedItem());

    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: expect.objectContaining({
          url: 'https://www.google.com/search?q=how%20to%20stake%20eth',
        }),
      }),
    );
  });
});

describe('SearchResultContent exact URL row', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // The website handler checks text passed with this enter method for a
  // wallet credential before it opens it.
  it('passes typed localhost text as typed text', () => {
    const text = `localhost:3000/tx/${TEST_HEX_KEY}`;
    const url = `http://${text}`;
    const { getAllByRole } = renderContent({
      searchValue: text,
      searchList: [exactUrlRow(url)],
    });

    fireEvent.click(getAllByRole('button')[0]);

    expect(mockHandleWebSite).toHaveBeenCalledWith({
      dApp: expect.objectContaining({ url }),
      useCurrentWindow: undefined,
      tabId: 'tab-1',
      enterMethod: EEnterMethod.search,
    });
  });
});
