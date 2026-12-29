/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';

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
    'aria-pressed': pressed,
    onHoverIn,
    onHoverOut,
    onPress,
    role,
    testID,
  }: {
    children?: ReactNode;
    'aria-pressed'?: boolean;
    onHoverIn?: () => void;
    onHoverOut?: () => void;
    onPress?: () => void;
    role?: string;
    testID?: string;
  }) =>
    onPress ? (
      <div
        data-testid={testID}
        aria-pressed={pressed}
        role="button"
        tabIndex={0}
        onClick={onPress}
        onMouseEnter={onHoverIn}
        onMouseLeave={onHoverOut}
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
    IconButton: Box,
    Notice: ({ title }: { title: string }) => <div>{title}</div>,
    ListView: <T,>({
      data,
      renderItem,
      keyExtractor,
      onScroll,
    }: {
      data: T[];
      onScroll: (event: {
        nativeEvent: { contentOffset: { y: number } };
      }) => void;
      renderItem: (info: { item: T }) => ReactNode;
      keyExtractor: (item: T) => string;
    }) => (
      <div
        data-testid="results"
        onScroll={(event) =>
          onScroll({
            nativeEvent: {
              contentOffset: { y: event.currentTarget.scrollTop },
            },
          })
        }
      >
        {data.map((item) => (
          <div key={keyExtractor(item)}>{renderItem({ item })}</div>
        ))}
      </div>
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
    YStack: ({
      maxHeight,
      ...props
    }: Parameters<typeof Box>[0] & { maxHeight?: number }) => (
      <div data-max-height={maxHeight}>
        <Box {...props} />
      </div>
    ),
  };
});
jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: 900, width: 1440 }),
}));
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

it('clears the hovered row on pointer exit and supports explicit keyboard selection', async () => {
  const eth = candidate('ETH');
  const sol = candidate('SOL');
  const onAdd = jest.fn();
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'main',
    maxSymbols: 6,
    onAdd,
    onRemove: jest.fn(),
    provider: {
      getDefaultSymbols: async () => [eth, sol],
      searchSymbols: async () => [],
    },
    symbols: [],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const modes = () =>
    screen.queryAllByTestId(/^trading-view-native-compare-mode-/);
  const row = screen.getByTestId(
    `trading-view-native-compare-option-${sol.key}`,
  );
  expect(modes()).toHaveLength(0);
  fireEvent.mouseEnter(row);
  expect(modes()).toHaveLength(3);
  expect(modes().every((mode) => row.contains(mode))).toBe(true);
  fireEvent.mouseLeave(row);
  expect(modes()).toHaveLength(0);

  const field = screen.getByTestId('search');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onAdd).toHaveBeenCalledWith(eth, 'percent');
  expect(modes()).toHaveLength(0);
});

it('does not submit an implicit first result after it scrolls out of view', async () => {
  const items = Array.from({ length: 30 }, (_, i) => candidate(String(i)));
  const onAdd = jest.fn();
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'main',
    maxSymbols: 6,
    onAdd,
    onRemove: jest.fn(),
    provider: {
      getDefaultSymbols: async () => [],
      searchSymbols: async () => items,
    },
    symbols: [],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const field = screen.getByTestId('search');
  fireEvent.change(field, { target: { value: 'USDC' } });
  const row = await screen.findByTestId(
    `trading-view-native-compare-option-${items[10].key}`,
  );
  fireEvent.scroll(screen.getByTestId('results'), {
    target: { scrollTop: 580 },
  });
  fireEvent.mouseEnter(row);
  fireEvent.mouseLeave(row);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onAdd).not.toHaveBeenCalled();
});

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
  const spot = { ...candidate('PURR'), categoryId: 'spot' };
  const getDefaultSymbols = jest.fn(async (categoryId?: string) =>
    categoryId === 'spot' ? [spot] : [candidate('ETH')],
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
      getDefaultSymbols,
      searchSymbols,
    },
    symbols: [],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const spotTab = screen.getByTestId(
    'trading-view-native-compare-category-spot',
  );
  fireEvent.click(spotTab);
  await screen.findByTestId(
    'trading-view-native-compare-option-hyperliquid:mainnet:PURR',
  );
  expect(getDefaultSymbols).toHaveBeenLastCalledWith('spot');
  expect(spotTab.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(
    screen.getByTestId('trading-view-native-compare-category-__all__'),
  );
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
  fireEvent.change(screen.getByTestId('search'), { target: { value: '' } });
  await waitFor(() =>
    expect(getDefaultSymbols).toHaveBeenLastCalledWith('spot'),
  );
  expect(spotTab.getAttribute('aria-pressed')).toBe('true');
});

it('groups added symbols by market and drops the section after its last removal', async () => {
  const perp = { ...candidate('ETH'), categoryId: 'perp' };
  const spot = { ...candidate('@17'), symbol: 'ETH/USDC', categoryId: 'spot' };
  const onRemove = jest.fn();
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'main',
    maxSymbols: 2,
    onAdd: jest.fn(),
    onRemove,
    provider: {
      categories: [
        { id: 'perp', label: 'Perp' },
        { id: 'spot', label: 'Spot' },
      ],
      getDefaultSymbols: async () => [perp, spot],
      searchSymbols: async () => [],
    },
    symbols: [perp, spot].map((item) => ({
      ...item,
      mode: 'percent',
      color: 'blue',
    })),
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const limitMessage = 'market_chart_compare_limit__msg';
  expect(screen.getByText(limitMessage)).toBeTruthy();
  for (const item of [perp, spot]) {
    fireEvent.click(
      screen.getByTestId(
        `trading-view-native-compare-category-${item.categoryId}`,
      ),
    );
    await screen.findByText('added');
    const entries = Array.from(screen.getByTestId('results').children);
    expect(entries.map((entry) => entry.textContent)).toEqual([
      'added',
      item.symbol,
      item.categoryId === 'perp' ? 'Perp' : 'Spot',
      item.symbol,
    ]);
    fireEvent.click(
      screen.getAllByTestId(
        `trading-view-native-compare-remove-${item.key}`,
      )[0],
    );
    expect(onRemove).toHaveBeenLastCalledWith(item.key);
    expect(screen.queryByText(limitMessage)).toBeNull();
    expect(screen.queryByText('added')).toBeNull();
    expect(screen.getByText(item.symbol)).toBeTruthy();
  }
});

it('keeps an added symbol the provider no longer lists under Added in All', async () => {
  // E.g. a spot pair compared before it fell under the host's volume rule.
  const kept = { ...candidate('@310'), symbol: 'KITE/USDC' };
  const onRemove = jest.fn();
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'main',
    maxSymbols: 6,
    onAdd: jest.fn(),
    onRemove,
    provider: {
      getDefaultSymbols: async () => [candidate('ETH')],
      searchSymbols: async () => [],
    },
    symbols: [{ ...kept, mode: 'percent', color: 'blue' }],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const entries = Array.from(screen.getByTestId('results').children);
  expect(entries.map((entry) => entry.textContent)).toEqual([
    'added',
    'KITE/USDC',
    'global.all',
    'ETHUSDC',
  ]);
  fireEvent.click(
    screen.getByTestId(`trading-view-native-compare-remove-${kept.key}`),
  );
  expect(onRemove).toHaveBeenCalledWith(kept.key);
});

it('lists every ticker under All, including popular and already added symbols', async () => {
  const items = Array.from({ length: 60 }, (_, n) => candidate(`T${n}`));
  const spot = { ...candidate('@17'), symbol: 'SOL/USDC', categoryId: 'spot' };
  showTradingViewNativeCompareDialog({
    mainSourceKey: 'main',
    maxSymbols: 6,
    onAdd: jest.fn(),
    onRemove: jest.fn(),
    provider: {
      defaultListTitle: 'Popular',
      getDefaultSymbols: async () => [...items, spot],
      searchSymbols: async () => [],
    },
    symbols: [{ ...items[0], mode: 'percent', color: 'blue' }],
    title: 'Compare',
  });
  await act(async () => {
    render(<>{mockDialogContent}</>);
  });
  const titles = Array.from(screen.getByTestId('results').children);
  const allStart = titles.findIndex(
    (entry) => entry.textContent === 'global.all',
  );
  const popularStart = titles.findIndex(
    (entry) => entry.textContent === 'Popular',
  );
  expect(popularStart).toBeGreaterThan(0);
  expect(allStart).toBeGreaterThan(popularStart);
  const all = titles.slice(allStart + 1);
  expect(all).toHaveLength(61);
  const keys = all.map((entry) =>
    entry.querySelector('[data-testid]')?.getAttribute('data-testid'),
  );
  expect(new Set(keys).size).toBe(61);
  expect(keys).toContain(`trading-view-native-compare-option-${spot.key}`);
  expect(keys).toContain(`trading-view-native-compare-option-${items[0].key}`);
});

it('leaves the list what a short window has room for', async () => {
  const show = () =>
    showTradingViewNativeCompareDialog({
      mainSourceKey: 'main',
      maxSymbols: 6,
      onAdd: jest.fn(),
      onRemove: jest.fn(),
      provider: {
        getDefaultSymbols: async () => [candidate('ETH')],
        searchSymbols: async () => [],
      },
      symbols: [],
      title: 'Compare',
    });
  const getMaxHeight = () =>
    Number(
      screen.getByTestId('trading-view-native-compare-dialog-content')
        .parentElement?.dataset.maxHeight,
    );

  // The page's window.
  show();
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = render(<>{mockDialogContent}</>);
  });
  expect(getMaxHeight()).toBe(900 * 0.9 - 70);
  view?.unmount();

  // A floating chart's window, 524 tall.
  show();
  const hostDocument = { defaultView: { innerHeight: 524 } } as Document;
  await act(async () => {
    render(
      <HostDocumentProvider value={hostDocument}>
        {mockDialogContent}
      </HostDocumentProvider>,
    );
  });
  expect(getMaxHeight()).toBeCloseTo(524 * 0.9 - 70);
});
