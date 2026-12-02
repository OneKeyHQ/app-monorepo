/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { showTradingViewNativeCompareDialog } from './TradingViewNativeCompareDialog';

import type {
  ITradingViewNativeCompareSymbolCandidate,
  ITradingViewNativeCompareSymbolProvider,
} from './types';

let mockDialogContent: ReactNode = null;

jest.mock('@onekeyhq/components', () => {
  const { useRef, useState } =
    jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    onPress,
    role,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    role?: string;
    testID?: string;
  }) =>
    onPress ? (
      <div
        data-testid={testID}
        role="button"
        tabIndex={0}
        onClick={onPress}
        onKeyDown={onPress}
      >
        {children}
      </div>
    ) : (
      <div data-testid={testID} role={role}>
        {children}
      </div>
    );
  return {
    Dialog: {
      show: ({ renderContent }: { renderContent: ReactNode }) => {
        mockDialogContent = renderContent;
        return {};
      },
    },
    IconButton: () => null,
    ScrollView: ({ children }: { children?: ReactNode }) => (
      <div>{children}</div>
    ),
    SearchBar: ({
      onKeyPress,
      onSearchTextChange,
      onSubmitEditing,
      value,
    }: {
      onKeyPress: (event: unknown) => void;
      onSearchTextChange: (text: string) => void;
      onSubmitEditing: () => void;
      value?: string;
    }) => {
      const [text, setText] = useState('');
      const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
      return (
        <input
          data-testid="search"
          value={value ?? text}
          onChange={(event) => {
            const next = event.target.value;
            if (value !== undefined) {
              onSearchTextChange(next);
              return;
            }
            // As the real field: without a value, text comes after a pause.
            setText(next);
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => onSearchTextChange(next), 300);
          }}
          onKeyDown={(event) =>
            event.key === 'Enter' ? onSubmitEditing() : onKeyPress(event)
          }
        />
      );
    },
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Spinner: () => null,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

function candidate(coin: string): ITradingViewNativeCompareSymbolCandidate {
  return {
    key: `hyperliquid:mainnet:${coin}`,
    source: { coin, environment: 'mainnet', kind: 'hyperliquid' },
    symbol: `${coin}USDC`,
  };
}

it('adds on Enter only from the results of what the field shows', async () => {
  const searches = new Map<
    string,
    (items: ITradingViewNativeCompareSymbolCandidate[]) => void
  >();
  const provider: ITradingViewNativeCompareSymbolProvider = {
    getDefaultSymbols: async () => [],
    searchSymbols: (query) =>
      new Promise((resolve) => {
        searches.set(query, resolve);
      }),
  };
  const onAdd = jest.fn();
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'hyperliquid:mainnet:BTC',
    maxSymbols: 6,
    onAdd,
    onRemove: jest.fn(),
    provider,
    symbols: [],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const field = screen.getByTestId('search');

  fireEvent.change(field, { target: { value: 'ETH' } });
  await waitFor(() => expect(searches.has('ETH')).toBe(true));
  await act(async () => searches.get('ETH')?.([candidate('ETH')]));
  expect(
    screen.getByTestId(
      'trading-view-native-compare-option-hyperliquid:mainnet:ETH',
    ),
  ).toBeTruthy();

  // SOL's results are not back yet: Enter adds nothing, ETH least of all.
  fireEvent.change(field, { target: { value: 'SOL' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onAdd).not.toHaveBeenCalled();

  await waitFor(() => expect(searches.has('SOL')).toBe(true));
  await act(async () => searches.get('SOL')?.([candidate('SOL')]));
  // The add clears the field, which lists the default symbols again.
  await act(async () => {
    fireEvent.keyDown(field, { key: 'Enter' });
  });
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith(candidate('SOL'), 'percent');
});

it('searches one category before the provider cuts its results', async () => {
  const resolvers: ((
    items: ITradingViewNativeCompareSymbolCandidate[],
  ) => void)[] = [];
  const searchSymbols = jest.fn(
    (_query: string, _categoryId?: string) =>
      new Promise<ITradingViewNativeCompareSymbolCandidate[]>((resolve) => {
        resolvers.push(resolve);
      }),
  );
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'hyperliquid:mainnet:BTC',
    maxSymbols: 6,
    onAdd: jest.fn(),
    onRemove: jest.fn(),
    provider: {
      categories: [
        { id: 'perp', label: 'Perp' },
        { id: 'spot', label: 'Spot' },
      ],
      getDefaultSymbols: async () => [],
      searchSymbols,
    },
    symbols: [],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  fireEvent.change(screen.getByTestId('search'), {
    target: { value: 'usdc' },
  });
  await waitFor(() =>
    expect(searchSymbols).toHaveBeenLastCalledWith('usdc', undefined),
  );
  await act(async () =>
    resolvers.at(-1)?.([{ ...candidate('ETH'), categoryId: 'perp' }]),
  );
  fireEvent.click(
    screen.getByTestId('trading-view-native-compare-category-spot'),
  );
  await waitFor(() =>
    expect(searchSymbols).toHaveBeenLastCalledWith('usdc', 'spot'),
  );
  await act(async () =>
    resolvers.at(-1)?.([{ ...candidate('PURR'), categoryId: 'spot' }]),
  );
  expect(
    screen.getByTestId(
      'trading-view-native-compare-option-hyperliquid:mainnet:PURR',
    ),
  ).toBeTruthy();
});
