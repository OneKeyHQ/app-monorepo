/** @jest-environment jsdom */

import { act, fireEvent, render } from '@testing-library/react';

import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { EEnterMethod } from '@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
  type IUniversalSearchDapp,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchDappItem } from './UniversalSearchDappItem';

const mockHandleWebSite = jest.fn();
const mockAddIntoRecentSearchList = jest.fn();
const mockUniversalSearchClick = jest.fn();

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  Image: Object.assign(() => null, { Fallback: () => null }),
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const ListItem = ({ onPress }: { onPress?: () => void }) =>
    ReactModule.createElement('button', {
      'data-testid': 'dapp-result',
      onClick: onPress,
    });
  return { ListItem };
});

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: {
      addIntoRecentSearchList: mockAddIntoRecentSearchList,
    },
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

function buildGoogleSearchItem(input: string): IUniversalSearchDapp {
  return {
    type: EUniversalSearchType.Dapp,
    payload: {
      dappId: SEARCH_ITEM_ID,
      name: `Search "${input}"`,
      url: uriUtils.buildGoogleSearchUrl(input),
      logo: '',
      description: '',
      networkIds: [],
      tags: [],
    },
  };
}

function pressItem(item: IUniversalSearchDapp, input: string) {
  const { getByTestId, unmount } = render(
    <UniversalSearchDappItem
      item={item}
      getSearchInput={() => input}
      source={EUniversalSearchSource.Browser}
    />,
  );
  fireEvent.click(getByTestId('dapp-result'));
  act(() => {
    jest.runAllTimers();
  });
  unmount();
}

describe('UniversalSearchDappItem', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    'baidu.com',
    'www.baidu.com',
    'https://baidu.com',
    'https://www.baidu.com',
    'googl.com',
    'safe.global',
    'http://baidu.com/path?x=1&y=2#top',
    'baidu',
    '百度',
    'baidu 是什么',
    'how to use baidu',
    'btc price',
    'a.b',
    'node.js',
    'localhost',
    'localhost:3000',
    '127.0.0.1:8080',
    '6.6.6.6',
    '@#$%',
    'abcd1234喊腻😂',
    '比'.repeat(300),
  ])(
    'opens a Google results page for the search item with input %p',
    (input) => {
      pressItem(buildGoogleSearchItem(input), input);

      const expectedUrl = `https://www.google.com/search?q=${encodeURIComponent(
        input,
      )}`;
      expect(mockHandleWebSite).toHaveBeenCalledTimes(1);
      expect(mockHandleWebSite).toHaveBeenCalledWith({
        dApp: undefined,
        webSite: { title: 'Google', url: expectedUrl },
        enterMethod: EEnterMethod.search,
      });
      // The browser validates the URL again before opening it; a search URL
      // must survive that step unchanged instead of becoming the typed site.
      expect(uriUtils.validateUrl(expectedUrl)).toBe(expectedUrl);
    },
  );

  it('uses the latest input when it changed after results were built', () => {
    pressItem(buildGoogleSearchItem('baidu'), 'baidu.com');

    expect(mockHandleWebSite).toHaveBeenCalledWith(
      expect.objectContaining({
        webSite: {
          title: 'Google',
          url: 'https://www.google.com/search?q=baidu.com',
        },
      }),
    );
  });

  it('still opens the dApp itself for a regular dApp result', () => {
    const dappItem: IUniversalSearchDapp = {
      type: EUniversalSearchType.Dapp,
      payload: {
        dappId: 'baidu',
        name: 'Baidu',
        url: 'https://baidu.com',
        logo: '',
        description: '',
        networkIds: [],
        tags: [],
      },
    };
    pressItem(dappItem, 'baidu');

    expect(mockHandleWebSite).toHaveBeenCalledWith({
      dApp: dappItem.payload,
      webSite: undefined,
      enterMethod: EEnterMethod.search,
    });
  });

  it('logs the row of a typed address without an item ID', () => {
    const url = 'https://example.com/path?x=1';
    pressItem(
      {
        type: EUniversalSearchType.Dapp,
        payload: {
          dappId: `exact-url:${url}`,
          name: url,
          url,
          logo: '',
          description: '',
          networkIds: [],
          tags: [],
          isExactUrl: true,
        },
      },
      url,
    );

    expect(mockUniversalSearchClick).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: '' }),
    );
  });
});
