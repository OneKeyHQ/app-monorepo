/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ProviderJotaiContextUniversalSearch } from '@onekeyhq/kit/src/states/jotai/contexts/universalSearch';
import { SEARCH_ITEM_ID } from '@onekeyhq/shared/src/consts/discovery';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchDappItem } from './UniversalSearchDappItem';

/*
yarn jest packages/kit/src/views/UniversalSearch/components/SearchResultItems/UniversalSearchDappItem.webSearch.test.tsx
*/

const mockHandleOpenWebSite = jest.fn();
const mockSaveRecentSearch = jest.fn();

jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 } }));
jest.mock('expo-linking', () => ({}));
jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  Image: Object.assign(() => null, { Fallback: () => null }),
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ title, onPress }: { title: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {title}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      universalSearch: {
        getRawData: async () => undefined,
        setRawData: async (data: unknown) => {
          mockSaveRecentSearch(data);
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      handleOpenWebSite: (params: unknown) => {
        mockHandleOpenWebSite(params);
      },
    },
  }),
}));
jest.mock('../../../Discovery/hooks/useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: '' }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  const { SearchScene } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/logger/scopes/universalSearch/scenes/search')
  >('@onekeyhq/shared/src/logger/scopes/universalSearch/scenes/search');
  const { DappScene } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp')
  >('@onekeyhq/shared/src/logger/scopes/discovery/scenes/dapp');
  return {
    defaultLogger: {
      universalSearch: { search: new SearchScene() },
      discovery: { dapp: new DappScene() },
    },
  };
});

// Hashes, an address and a signature have these forms.
const HEX_32 = `0x${'ab'.repeat(32)}`;
const BASE58_64_BYTES = '4'.repeat(87);

describe('web search row', () => {
  const mockFetch = jest.fn();
  const mockXhrOpen = jest.fn();
  const mockOpen = jest.fn();
  const logged: unknown[] = [];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    logged.length = 0;
    Object.assign(globalThis, { fetch: mockFetch, open: mockOpen });
    jest
      .spyOn(XMLHttpRequest.prototype, 'open')
      .mockImplementation(mockXhrOpen);
    for (const scene of [
      defaultLogger.universalSearch.search,
      defaultLogger.discovery.dapp,
    ]) {
      jest.spyOn(scene, '_emitLog').mockImplementation((...args) => {
        logged.push(args);
      });
    }
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const renderRow = (input: string) =>
    render(
      <ProviderJotaiContextUniversalSearch>
        <UniversalSearchDappItem
          item={{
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
          }}
          getSearchInput={() => input}
          source={EUniversalSearchSource.Wallet}
        />
      </ProviderJotaiContextUniversalSearch>,
    );
  const runTimers = () =>
    act(async () => {
      await jest.runAllTimersAsync();
    });

  it.each([HEX_32, HEX_32.slice(2), BASE58_64_BYTES])(
    'opens %s only when pressed and keeps it out of logs and saved searches',
    async (input) => {
      renderRow(input);
      await runTimers();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockXhrOpen).not.toHaveBeenCalled();
      expect(mockOpen).not.toHaveBeenCalled();
      expect(logged).toEqual([]);

      fireEvent.click(screen.getByRole('button'));
      await runTimers();
      expect(mockOpen.mock.calls).toEqual([
        [uriUtils.buildGoogleSearchUrl(input), '_blank'],
      ]);
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockXhrOpen).not.toHaveBeenCalled();
      expect(mockHandleOpenWebSite).not.toHaveBeenCalled();
      expect(mockSaveRecentSearch).not.toHaveBeenCalled();
      // The click and the opened site.
      expect(logged).toHaveLength(2);
      expect(JSON.stringify(logged)).not.toContain(input);
    },
  );

  it('opens an ordinary search in the app and saves it', async () => {
    renderRow('uniswap');
    fireEvent.click(screen.getByRole('button'));
    await runTimers();
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockHandleOpenWebSite).toHaveBeenCalledTimes(1);
    expect(mockSaveRecentSearch).toHaveBeenCalledWith({
      recentSearch: [expect.objectContaining({ text: 'uniswap' })],
    });
  });
});
