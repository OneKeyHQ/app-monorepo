/** @jest-environment jsdom */

import { fireEvent, render, waitFor } from '@testing-library/react';

import {
  EUniversalSearchSource,
  EUniversalSearchType,
  type IUniversalSearchHelpCenter,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchHelpCenterItem } from './UniversalSearchHelpCenterItem';

const mockAddIntoRecentSearchList = jest.fn();
const mockOpenUrlExternal = jest.fn();
const mockUniversalSearchClick = jest.fn();

jest.mock('@onekeyhq/kit/src/components/ListItem', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const ListItem = ({
    children,
    onPress,
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
  }) =>
    ReactModule.createElement(
      'button',
      { 'data-testid': 'help-center-result', onClick: onPress },
      children,
    );
  ListItem.Text = ({ primary }: { primary?: React.ReactNode }) =>
    ReactModule.createElement('span', null, primary);
  return { ListItem };
});

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pop: jest.fn() }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: {
      addIntoRecentSearchList: mockAddIntoRecentSearchList,
    },
  }),
}));

jest.mock('../../../Discovery/hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: false, isNative: false },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (...args: unknown[]) => {
    mockOpenUrlExternal(...args);
  },
  openUrlInDiscovery: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: {
        universalSearchClick: (...args: unknown[]) => {
          mockUniversalSearchClick(...args);
        },
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: {
    wait: jest.fn(async () => undefined),
  },
}));

const article: IUniversalSearchHelpCenter = {
  type: EUniversalSearchType.HelpCenter,
  payload: {
    id: '12345',
    title: 'OneKey × Ethena USDe Earn Campaign',
    summary: 'Earn rewards with USDe',
    url: 'https://help.onekey.so/articles/12345',
  },
};

describe('UniversalSearchHelpCenterItem recent search history', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('records the article title, not the typed query, as the refill text', async () => {
    const { getByTestId } = render(
      <UniversalSearchHelpCenterItem
        item={article}
        getSearchInput={() => 'eth'}
        source={EUniversalSearchSource.Browser}
      />,
    );
    fireEvent.click(getByTestId('help-center-result'));

    await waitFor(() => {
      expect(mockAddIntoRecentSearchList).toHaveBeenCalledTimes(1);
    });
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'help-center-12345',
        text: 'OneKey × Ethena USDe Earn Campaign',
        type: EUniversalSearchType.HelpCenter,
        extra: { autoFillText: 'OneKey × Ethena USDe Earn Campaign' },
      }),
    );
    // Analytics still reports the query that found the article.
    expect(mockUniversalSearchClick).toHaveBeenCalledWith(
      expect.objectContaining({
        searchText: 'eth',
        itemId: '12345',
        itemTitle: 'OneKey × Ethena USDe Earn Campaign',
      }),
    );
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(article.payload.url);
  });

  it('keeps one stable id per article so repeat clicks and locale changes dedupe', async () => {
    const localizedArticle: IUniversalSearchHelpCenter = {
      ...article,
      payload: { ...article.payload, title: 'OneKey × Ethena USDe 赚币活动' },
    };
    const { getByTestId, rerender } = render(
      <UniversalSearchHelpCenterItem
        item={article}
        getSearchInput={() => 'eth'}
        source={EUniversalSearchSource.Browser}
      />,
    );
    fireEvent.click(getByTestId('help-center-result'));
    rerender(
      <UniversalSearchHelpCenterItem
        item={localizedArticle}
        getSearchInput={() => 'usde'}
        source={EUniversalSearchSource.Browser}
      />,
    );
    fireEvent.click(getByTestId('help-center-result'));

    await waitFor(() => {
      expect(mockAddIntoRecentSearchList).toHaveBeenCalledTimes(2);
    });
    const [first, second] = mockAddIntoRecentSearchList.mock.calls.map(
      ([params]: [{ id: string; extra: { autoFillText: string } }]) => params,
    );
    expect(first.id).toBe('help-center-12345');
    expect(second.id).toBe('help-center-12345');
    expect(second.extra.autoFillText).toBe('OneKey × Ethena USDe 赚币活动');
  });
});
