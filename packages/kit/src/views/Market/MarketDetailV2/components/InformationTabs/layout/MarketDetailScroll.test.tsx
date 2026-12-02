/** @jest-environment jsdom */

import { act, render } from '@testing-library/react';

import { ScrollContentRegistrationContext } from '@onekeyhq/components/src/composite/ScrollContentRegistration';

import { MarketDetailList } from './MarketDetailScroll';

const mockPage = { width: 512, height: 200, scrollTop: 0, isFocused: true };
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => mockPage,
}));
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<
    typeof import('../../../../../../../../components/src/composite/Tabs/List')
  >('../../../../../../../../components/src/composite/Tabs/List'),
  ...jest.requireActual<
    typeof import('../../../../../../../../components/src/composite/ScrollContentRegistration')
  >(
    '../../../../../../../../components/src/composite/ScrollContentRegistration',
  ),
}));
jest.mock('react-native-reanimated', () => ({
  useSharedValue: (value: unknown) => ({ value }),
}));
jest.mock('react-virtualized', () => ({
  ...jest.requireActual<typeof import('react-virtualized')>(
    'react-virtualized',
  ),
  AutoSizer: ({
    children,
  }: {
    children: (size: { width: number; height: number }) => React.ReactNode;
  }) => children({ width: 512, height: 200 }),
}));

it('virtualizes and paginates from the pager viewport without legacy Tabs providers', () => {
  const cleanup = jest.fn();
  const register = jest.fn(() => cleanup);
  const endReached = jest.fn();
  const data = Array.from({ length: 100 }, (_, index) => index);
  const list = () => (
    <ScrollContentRegistrationContext.Provider value={register}>
      <MarketDetailList
        data={data}
        renderItem={({ item }) => <span>Row {item}</span>}
        getWebRowHeight={() => 40}
        webOverscanRowCount={1}
        onEndReached={endReached}
        onEndReachedThreshold={0.2}
      />
    </ScrollContentRegistrationContext.Provider>
  );
  const screen = render(list());
  expect(screen.queryByText('Row 0')).toBeTruthy();
  expect(screen.queryByText('Row 90')).toBeNull();
  expect(register).toHaveBeenCalledTimes(1);
  expect(endReached).not.toHaveBeenCalled();

  act(() => {
    mockPage.scrollTop = 3600;
  });
  screen.rerender(list());
  expect(screen.queryByText('Row 90')).toBeTruthy();
  expect(screen.queryByText('Row 0')).toBeNull();
  expect(endReached).toHaveBeenCalled();

  mockPage.isFocused = false;
  screen.rerender(list());
  expect(cleanup).toHaveBeenCalledTimes(1);
  mockPage.isFocused = true;
  screen.rerender(list());
  expect(screen.queryByText('Row 90')).toBeTruthy();
  expect(register).toHaveBeenCalledTimes(2);
});
