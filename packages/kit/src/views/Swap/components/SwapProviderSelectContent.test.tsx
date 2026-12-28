/** @jest-environment jsdom */
import {
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
} from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import SwapProviderListPanel from './SwapProviderListPanel';
import { SwapProviderSelectContent } from './SwapProviderSelectContent';

const token: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xtoken',
  symbol: 'USDT',
  decimals: 18,
};

const mockReveal = jest.fn();
const mockScrollIntoView = jest.fn();
const mockScrollTo = jest.fn();
const mockScrollToLocation = jest.fn();
let mockFetching = false;
let mockAmount = '5';
let mockQuotes: IFetchQuoteResult[] = [];
let mockRequestAmount: string | undefined;
let mockEventCompleted: boolean | undefined;

afterEach(() => {
  mockRequestAmount = undefined;
  mockEventCompleted = undefined;
});

jest.mock('moti', () => ({
  AnimatePresence: ({ children }: PropsWithChildren) => children,
  MotiView: ({ children }: PropsWithChildren) => children,
}));
jest.mock('react-native', () => ({
  StyleSheet: { create: <T,>(styles: T) => styles },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({}));
jest.mock('./SwapPreQuoteIntro', () => ({ SwapPreQuoteIntro: () => null }));
jest.mock('./SwapRefreshButton', () => () => null);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsAtom: () => [{}],
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('../hooks/useSwapState', () => ({
  useSwapQuoteLoading: () => false,
  useSwapQuoteEventFetching: () => mockFetching,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapFromTokenAmountAtom: () => [{ value: mockAmount, isInput: true }],
  useSwapToTokenAmountAtom: () => [{}],
  useSwapSelectFromTokenAtom: () => [token],
  useSwapSelectToTokenAtom: () => [token],
  useSwapSortedQuoteListAtom: () => [mockQuotes],
  useSwapQuoteCurrentSelectAtom: () => [mockQuotes[1]],
  useSwapQuoteEventTotalCountAtom: () => [
    { count: 4, eventId: 'test', totalQuoteCountReceived: true },
  ],
  useSwapQuoteEventCompletedAtom: () => [mockEventCompleted ?? !mockFetching],
  useSwapQuoteActionLockAtom: () => [
    {
      type: 'swap',
      fromToken: token,
      toToken: token,
      fromTokenAmount: mockRequestAmount ?? mockAmount,
    },
  ],
  useSwapQuoteCurrentEventReceivedCountAtom: () => [mockQuotes.length],
  useSwapQuoteCurrentEventProviderKeysAtom: () => [
    ['A-A', 'B-B', 'C-C', 'D-D'],
  ],
  useSwapManualSelectQuoteProvidersAtom: () => [undefined],
  useSwapProviderSortAtom: () => ['recommended'],
  useSwapTypeSwitchAtom: () => ['swap'],
}));

jest.mock('@onekeyhq/components', () => {
  function MockStack({
    children,
    onLayout,
    testID,
  }: PropsWithChildren<{
    onLayout?: (event: { nativeEvent: { layout: { y: number } } }) => void;
    testID?: string;
  }>) {
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { y: 240 } } });
    }, [onLayout]);
    return <div data-testid={testID}>{children}</div>;
  }
  type IListProps = { dataSet?: Record<string, string> };
  function MockList({ dataSet, children }: PropsWithChildren<IListProps>) {
    return (
      <div
        data-testid="provider-list"
        data-swap-provider-list={dataSet?.['swap-provider-list']}
        ref={(node) => {
          if (node) {
            node.scrollBy = mockReveal;
            node.getBoundingClientRect = jest
              .fn()
              .mockReturnValue({ top: 0, bottom: 200 });
          }
        }}
      >
        {children}
      </div>
    );
  }
  function MockScrollView({
    ref,
    ...props
  }: PropsWithChildren<
    IListProps & { ref: Ref<{ scrollTo: typeof mockScrollTo }> }
  >) {
    useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
    return <MockList {...props} />;
  }
  type ISection = { type: string; data: IFetchQuoteResult[] };
  function MockSectionList({
    ref,
    dataSet,
    onContentSizeChange,
    ListHeaderComponent: listHeader,
    sections,
    renderItem,
    renderSectionHeader,
  }: IListProps & {
    ref: Ref<{ scrollToLocation: typeof mockScrollToLocation }>;
    onContentSizeChange: () => void;
    ListHeaderComponent?: ReactNode;
    sections: ISection[];
    renderSectionHeader: (props: { section: ISection }) => ReactNode;
    renderItem: (props: {
      item: IFetchQuoteResult;
      section: ISection;
      index: number;
    }) => ReactNode;
  }) {
    useImperativeHandle(ref, () => ({
      scrollToLocation: mockScrollToLocation,
    }));
    useEffect(() => {
      onContentSizeChange();
    }, [onContentSizeChange]);
    const items = sections.map((section) => (
      <div key={section.type} data-testid={`section-${section.type}`}>
        {renderSectionHeader({ section })}
        {section.data.map((item, index) => (
          <div key={item.info.provider}>
            {renderItem({ item, section, index })}
          </div>
        ))}
      </div>
    ));
    return (
      <MockList dataSet={dataSet}>
        {listHeader}
        {items}
      </MockList>
    );
  }
  const Page = Object.assign(MockStack, { Header: () => null });
  return {
    Button: ({
      children,
      onPress,
      'aria-expanded': expanded,
    }: PropsWithChildren<{
      onPress?: () => void;
      'aria-expanded'?: boolean;
    }>) => (
      <button type="button" aria-expanded={expanded} onClick={onPress}>
        {children}
      </button>
    ),
    Icon: MockStack,
    IconButton: MockStack,
    LottieView: MockStack,
    Page,
    Popover: MockStack,
    SectionList: MockSectionList,
    ScrollView: MockScrollView,
    Skeleton: MockStack,
    Select: MockStack,
    SizableText: MockStack,
    Stack: MockStack,
    XStack: MockStack,
    YStack: MockStack,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('./SwapProviderListItem', () => ({
  __esModule: true,
  default: ({
    providerResult,
    ref,
    isUnavailable,
    onPress,
  }: {
    providerResult: IFetchQuoteResult;
    ref?: (node: HTMLElement | null) => void;
    isUnavailable: boolean;
    onPress?: () => void;
  }) => (
    <button
      type="button"
      disabled={!onPress}
      data-unavailable={isUnavailable}
      onClick={onPress}
      ref={(node) => {
        if (node && ref) {
          node.scrollIntoView = mockScrollIntoView;
          node.style.marginBottom = '8px';
          const top = providerResult.info.providerName === 'Other' ? 270 : 180;
          node.getBoundingClientRect = jest
            .fn()
            .mockReturnValue({ top, bottom: top + 74 });
          ref(node);
        }
      }}
    >
      {providerResult.info.providerName}
    </button>
  ),
}));

function makeQuote(
  providerName: string,
  values: Partial<IFetchQuoteResult>,
): IFetchQuoteResult {
  return {
    info: { provider: providerName, providerName },
    fromTokenInfo: token,
    toTokenInfo: token,
    ...values,
  };
}

it('groups and selects providers by the amount, not merely the presence of limits', () => {
  const inRange = makeQuote('In range', {
    toAmount: '9',
    limit: { min: '5', max: '10' },
  });
  const overMax = makeQuote('Above maximum', {
    toAmount: '9',
    limit: { max: '9' },
  });
  const belowMin = makeQuote('Below minimum', {
    toAmount: '9',
    limit: { min: '11' },
  });
  const noQuote = makeQuote('No quote', { limit: { max: '10' } });
  const providerError = makeQuote('Provider error', {
    toAmount: '9',
    limit: { max: '10' },
    errorMessage: 'failed',
  });
  const zeroQuote = makeQuote('Zero quote', { toAmount: '0' });
  const onSelectQuote = jest.fn();
  render(
    <SwapProviderSelectContent
      quoteListForDisplay={[
        inRange,
        overMax,
        belowMin,
        noQuote,
        providerError,
        zeroQuote,
      ]}
      activeFromTokenAmount="10"
      activeFromToken={token}
      activeToToken={token}
      currencySymbol="$"
      onSelectQuote={onSelectQuote}
    />,
  );

  const available = screen.getByTestId('section-Available');
  const unavailable = screen.getByTestId('section-Unavailable');
  const toggle = within(unavailable).getByRole('button', { expanded: false });
  expect(toggle.textContent).toBe('provider.unavailable');
  expect(within(unavailable).getAllByRole('button')).toHaveLength(1);
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(within(available).getByRole('button', { name: 'In range' }));
  expect(onSelectQuote).toHaveBeenCalledWith(expect.objectContaining(inRange));
  for (const name of [
    'Above maximum',
    'Below minimum',
    'No quote',
    'Provider error',
    'Zero quote',
  ]) {
    const item = within(unavailable).getByRole('button', { name });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(item);
  }
  fireEvent.click(toggle);
  expect(within(unavailable).queryByText('Above maximum')).toBeNull();
  expect(onSelectQuote).toHaveBeenCalledTimes(1);
});

const surfaces = ['picker', 'panel', 'compact panel'];

function providerView(surface: string) {
  return surface === 'picker' ? (
    <SwapProviderSelectContent
      quoteListForDisplay={mockQuotes}
      activeFromTokenAmount={mockAmount}
      isQuoteFetching={mockFetching}
      currencySymbol="$"
      onSelectQuote={jest.fn()}
    />
  ) : (
    <SwapProviderListPanel
      compact={surface === 'compact panel'}
      hasXmrQuoteAddresses={false}
      refreshAction={jest.fn()}
    />
  );
}

it.each(surfaces)(
  'shows sorting only for available providers in the %s',
  (surface) => {
    const isPicker = surface === 'picker';
    const view = () => providerView(surface);
    const first = makeQuote('A', { limit: { min: '0.02' } });
    const second = makeQuote('B', {});
    mockReveal.mockClear();
    mockAmount = '0.01';
    mockFetching = true;
    mockQuotes = [first];
    const { rerender, unmount } = render(view());
    expect(screen.queryByTestId('swap-select')).toBeNull();
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText('A')).toBeNull();

    mockFetching = false;
    mockQuotes = [first, second];
    rerender(view());
    expect(screen.queryByTestId('swap-select')).toBeNull();
    expect(screen.queryByTestId('section-Available')).toBeNull();
    const list = screen.getByTestId('provider-list');
    // Only the panels have a title above the list. The list has a single group.
    expect(list.parentElement?.childNodes).toHaveLength(isPicker ? 1 : 2);
    expect(list.childNodes).toHaveLength(1);
    expect(
      within(list)
        .getAllByText(/\S/)
        .map((node) => node.textContent),
    ).toEqual(['provider.unavailable', 'A', 'B']);
    const toggle = within(list).getByRole('button', { expanded: true });
    const limited = screen.getByRole('button', { name: 'A' });
    const failed = screen.getByRole('button', { name: 'B' });
    expect(limited.dataset.unavailable).toBe('true');
    expect(failed.dataset.unavailable).toBe('true');
    expect(limited.hasAttribute('disabled')).toBe(isPicker);
    expect(failed.hasAttribute('disabled')).toBe(true);
    expect(mockReveal).not.toHaveBeenCalled();

    // A refresh of the same results keeps the group open.
    mockFetching = true;
    rerender(view());
    expect(screen.getByRole('button', { expanded: true })).toBeTruthy();
    expect(screen.queryByTestId('swap-select')).toBeNull();
    fireEvent.click(toggle);
    mockFetching = false;
    rerender(view());
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText('A')).toBeNull();
    expect(screen.queryByTestId('swap-select')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText('A')).toBeTruthy();

    mockAmount = '0.1';
    mockQuotes = [makeQuote('A', { toAmount: '10' }), second];
    rerender(view());
    expect(screen.getByTestId('swap-select')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'A' }).dataset.unavailable).toBe(
      'false',
    );
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText('B')).toBeNull();

    mockAmount = '0.01';
    mockQuotes = [first, second];
    rerender(view());
    expect(screen.queryByTestId('swap-select')).toBeNull();
    fireEvent.click(screen.getByRole('button', { expanded: true }));
    unmount();
    render(view());
    expect(screen.getByRole('button', { expanded: true })).toBeTruthy();
    expect(screen.queryByTestId('swap-select')).toBeNull();
  },
);

it.each(surfaces)(
  'resets manual expansion only when availability changes in the %s',
  (surface) => {
    const failed = makeQuote('A', {});
    const mixed = [failed, makeQuote('B', { toAmount: '1' })];
    const toggle = () =>
      screen.getByRole('button', { name: 'provider.unavailable' });
    mockAmount = '5';
    mockFetching = false;
    mockQuotes = [failed];
    const { rerender } = render(providerView(surface));
    fireEvent.click(toggle());
    fireEvent.click(toggle());

    mockQuotes = mixed;
    rerender(providerView(surface));
    expect(screen.getByTestId('swap-select')).toBeTruthy();
    expect(screen.queryByText('A')).toBeNull();

    fireEvent.click(toggle());
    mockFetching = true;
    mockQuotes = [failed];
    rerender(providerView(surface));
    expect(screen.getByText('A')).toBeTruthy();
    mockFetching = false;
    mockQuotes = mixed;
    rerender(providerView(surface));
    expect(screen.getByText('A')).toBeTruthy();

    fireEvent.click(toggle());
    mockQuotes = [failed];
    rerender(providerView(surface));
    expect(screen.queryByTestId('swap-select')).toBeNull();
    expect(screen.getByText('A')).toBeTruthy();
  },
);

it.each([true, false])(
  'keeps picker expansion (%s) across the empty interval before the first refresh result',
  (expanded) => {
    const failed = makeQuote('A', {});
    mockFetching = false;
    mockQuotes = [failed, makeQuote('B', {})];
    const { rerender } = render(providerView('picker'));
    if (!expanded) {
      fireEvent.click(screen.getByRole('button', { expanded: true }));
    }

    mockFetching = true;
    mockQuotes = [];
    rerender(providerView('picker'));
    expect(screen.queryByTestId('section-Unavailable')).toBeNull();
    mockQuotes = [failed];
    rerender(providerView('picker'));
    expect(screen.getByRole('button', { expanded })).toBeTruthy();
    expect(Boolean(screen.queryByText('A'))).toBe(expanded);
    mockFetching = false;
    rerender(providerView('picker'));
    expect(screen.getByRole('button', { expanded })).toBeTruthy();
  },
);

it.each(['panel', 'compact panel'])(
  'waits for the new amount to finish quoting in the %s',
  (surface) => {
    mockAmount = '5';
    mockFetching = false;
    mockQuotes = [makeQuote('A', { limit: { min: '10' } }), makeQuote('B', {})];
    const { rerender } = render(providerView(surface));
    expect(screen.getByText('B')).toBeTruthy();

    // The draft changes before the request, then the request starts before the first event.
    mockRequestAmount = '5';
    mockAmount = '1';
    rerender(providerView(surface));
    expect(screen.queryByText('B')).toBeNull();
    mockRequestAmount = '1';
    mockEventCompleted = false;
    rerender(providerView(surface));
    expect(screen.queryByText('B')).toBeNull();

    mockFetching = true;
    mockQuotes = [makeQuote('A', { limit: { min: '2' } })];
    rerender(providerView(surface));
    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.queryByText('A')).toBeNull();

    mockFetching = false;
    mockEventCompleted = true;
    rerender(providerView(surface));
    expect(screen.getByText('A')).toBeTruthy();
  },
);

it('reveals only the first unavailable quote on expansion and leaves scrolling alone on refresh', () => {
  mockReveal.mockClear();
  mockScrollIntoView.mockClear();
  const quotes = (name: string) => (
    <SwapProviderSelectContent
      quoteListForDisplay={[
        makeQuote('Available', { toAmount: '1' }),
        makeQuote(name, {}),
        makeQuote('Other', {}),
      ]}
      currencySymbol="$"
      onSelectQuote={jest.fn()}
    />
  );
  const { rerender } = render(quotes('First'));
  const toggle = screen.getByRole('button', { expanded: false });
  expect(mockReveal).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  expect(mockScrollIntoView).not.toHaveBeenCalled();
  expect(mockReveal).toHaveBeenCalledWith({ top: 62, behavior: 'smooth' });
  rerender(quotes('New result'));
  expect(mockReveal).toHaveBeenCalledTimes(1);
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(mockReveal).toHaveBeenCalledTimes(2);
});

it('leaves the page still when the first unavailable card fits inside the list', () => {
  mockReveal.mockClear();
  mockScrollIntoView.mockClear();
  render(
    <SwapProviderSelectContent
      quoteListForDisplay={[
        makeQuote('Available', { toAmount: '1' }),
        makeQuote('First', {}),
      ]}
      currencySymbol="$"
      onSelectQuote={jest.fn()}
    />,
  );
  screen.getByTestId('provider-list').getBoundingClientRect = jest
    .fn()
    .mockReturnValue({ top: 0, bottom: 300 });
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  expect(screen.getByText('First')).toBeTruthy();
  expect(mockScrollIntoView).not.toHaveBeenCalled();
  expect(mockReveal).not.toHaveBeenCalled();
});

describe('provider panel scroll on quote completion', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    'expand while loading',
    'expand during delay',
    'stay collapsed',
    'change amount',
    'unmount',
  ])('handles selected provider positioning on %s', (action) => {
    jest.useFakeTimers();
    mockScrollTo.mockClear();
    mockReveal.mockClear();
    mockAmount = '5';
    mockFetching = true;
    mockQuotes = [
      makeQuote('A', { toAmount: '10' }),
      makeQuote('B', { toAmount: '9' }),
      makeQuote('C', { errorMessage: 'unavailable' }),
    ];
    const panel = () => (
      <SwapProviderListPanel
        hasXmrQuoteAddresses={false}
        refreshAction={jest.fn()}
      />
    );
    const { rerender, unmount } = render(panel());
    const expand = () =>
      fireEvent.click(screen.getByRole('button', { expanded: false }));
    if (action === 'expand while loading') expand();
    mockFetching = false;
    mockQuotes = [...mockQuotes, makeQuote('D', {})];
    rerender(panel());
    if (action === 'expand during delay') expand();
    if (action === 'unmount') unmount();
    if (action === 'change amount') {
      mockAmount = '6';
      rerender(panel());
    }
    jest.runOnlyPendingTimers();
    expect(mockReveal).toHaveBeenCalledTimes(
      action.startsWith('expand') ? 1 : 0,
    );
    if (action === 'stay collapsed') {
      expect(mockScrollTo).toHaveBeenCalledWith({ y: 120, animated: true });
    } else {
      expect(mockScrollTo).not.toHaveBeenCalled();
    }
  });
});

describe('native provider reveal', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(['picker', 'compact panel'])(
    'scrolls the native %s once per expansion, including after a refresh',
    (surface) => {
      jest.replaceProperty(platformEnv, 'isNative', true);
      const isPicker = surface === 'picker';
      const scroll = isPicker ? mockScrollToLocation : mockScrollTo;
      scroll.mockClear();
      mockReveal.mockClear();
      mockFetching = false;
      mockQuotes = [
        makeQuote('A', { toAmount: '10' }),
        makeQuote('B', { toAmount: '9' }),
        makeQuote('C', { errorMessage: 'unavailable' }),
      ];
      const view = () =>
        isPicker ? (
          <SwapProviderSelectContent
            quoteListForDisplay={mockQuotes}
            currencySymbol="$"
            onSelectQuote={jest.fn()}
          />
        ) : (
          <SwapProviderListPanel
            compact
            hasXmrQuoteAddresses={false}
            refreshAction={jest.fn()}
          />
        );
      const { rerender } = render(view());
      const toggle = screen.getByRole('button', { expanded: false });
      expect(scroll).not.toHaveBeenCalled();
      fireEvent.click(toggle);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith(
        isPicker
          ? { sectionIndex: 1, animated: true }
          : { y: 240, animated: true },
      );

      mockQuotes = [...mockQuotes, makeQuote('D', {})];
      rerender(view());
      expect(screen.getByText('D')).toBeTruthy();
      expect(scroll).toHaveBeenCalledTimes(1);
      fireEvent.click(toggle);
      expect(screen.queryByText('D')).toBeNull();
      expect(scroll).toHaveBeenCalledTimes(1);
      fireEvent.click(toggle);
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(mockReveal).not.toHaveBeenCalled();
    },
  );
});
