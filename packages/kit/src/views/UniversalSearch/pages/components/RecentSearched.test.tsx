/** @jest-environment jsdom */

import { fireEvent, render } from '@testing-library/react';

import {
  EUniversalSearchType,
  type IIUniversalRecentSearchItem,
} from '@onekeyhq/shared/types/search';

import { UniversalSearchTestIDs } from '../../testIDs';

import { RecentSearched } from './RecentSearched';

let mockRecentSearch: IIUniversalRecentSearchItem[] = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const ReactModule = jest.requireActual<typeof import('react')>('react');
  const Passthrough = ({ children }: { children?: React.ReactNode }) =>
    ReactModule.createElement('div', null, children);
  return {
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
    }) =>
      ReactModule.createElement(
        'button',
        { 'data-testid': testID, onClick: onPress },
        children,
      ),
    IconButton: () => null,
    SizableText: Passthrough,
    Stack: Passthrough,
    XStack: Passthrough,
    YStack: Passthrough,
  };
});

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchAtom: () => [{ recentSearch: mockRecentSearch }],
  useUniversalSearchActions: () => ({
    current: { clearAllRecentSearch: jest.fn() },
  }),
}));

const helpCenterTitle = 'OneKey × Ethena USDe Earn Campaign';

const recentItems: IIUniversalRecentSearchItem[] = [
  {
    id: 'help-center-12345',
    text: helpCenterTitle,
    type: EUniversalSearchType.HelpCenter,
    timestamp: 3,
    extra: { autoFillText: helpCenterTitle },
  },
  {
    id: 'dapp-uniswap-Uniswap%20Interface',
    text: 'Uniswap Inter...',
    type: EUniversalSearchType.Dapp,
    timestamp: 2,
    extra: { autoFillText: 'Uniswap Interface' },
  },
  {
    id: 'perp-ETH',
    text: 'ETH',
    type: EUniversalSearchType.Perp,
    timestamp: 1,
    extra: { coin: 'ETH' },
  },
];

function renderRecent(onSearchTextFill: (text: string) => void) {
  mockRecentSearch = recentItems;
  return render(
    <RecentSearched
      filterTypes={[
        EUniversalSearchType.HelpCenter,
        EUniversalSearchType.Dapp,
        EUniversalSearchType.Perp,
      ]}
      onSearchTextFill={onSearchTextFill}
    />,
  );
}

describe('RecentSearched chip refill', () => {
  it('refills the help center article title, matching the chip label', () => {
    const onSearchTextFill = jest.fn();
    const { getByTestId } = renderRecent(onSearchTextFill);

    const chip = getByTestId(
      `${UniversalSearchTestIDs.recentSearchItem}-help-center-12345`,
    );
    // Long titles are shortened on the chip only.
    expect(chip.textContent).toBe('OneKey × Ethena U...');
    fireEvent.click(chip);

    expect(onSearchTextFill).toHaveBeenCalledWith(helpCenterTitle);
  });

  it('keeps the existing refill text for other result types', () => {
    const onSearchTextFill = jest.fn();
    const { getByTestId } = renderRecent(onSearchTextFill);

    fireEvent.click(
      getByTestId(
        `${UniversalSearchTestIDs.recentSearchItem}-dapp-uniswap-Uniswap%20Interface`,
      ),
    );
    fireEvent.click(
      getByTestId(`${UniversalSearchTestIDs.recentSearchItem}-perp-ETH`),
    );

    expect(onSearchTextFill).toHaveBeenNthCalledWith(1, 'Uniswap Interface');
    expect(onSearchTextFill).toHaveBeenNthCalledWith(2, 'ETH');
  });
});
