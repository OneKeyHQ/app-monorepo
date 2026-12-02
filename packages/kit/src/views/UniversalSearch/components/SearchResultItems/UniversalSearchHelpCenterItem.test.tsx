/** @jest-environment jsdom */

import { fireEvent, render, waitFor } from '@testing-library/react';

import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchHelpCenterItem } from './UniversalSearchHelpCenterItem';

const mockAddIntoRecentSearchList = jest.fn();

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ onPress }: { onPress: () => void }) => (
    <button type="button" aria-label="result" onClick={onPress} />
  ),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: { addIntoRecentSearchList: mockAddIntoRecentSearchList },
  }),
}));
jest.mock('../../../Discovery/hooks/useWebSiteHandler', () => ({
  useWebSiteHandler: () => jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

it('refills the article title from search history, not the typed query', async () => {
  const title = 'OneKey × Ethena USDe Earn Campaign';
  const { getByLabelText } = render(
    <UniversalSearchHelpCenterItem
      item={{
        type: EUniversalSearchType.HelpCenter,
        payload: { id: '1', title, summary: '', url: 'https://help.onekey.so' },
      }}
      getSearchInput={() => 'eth'}
      source={EUniversalSearchSource.Browser}
    />,
  );
  fireEvent.click(getByLabelText('result'));

  await waitFor(() => {
    expect(mockAddIntoRecentSearchList).toHaveBeenCalledWith(
      expect.objectContaining({ text: title, extra: { autoFillText: title } }),
    );
  });
});
