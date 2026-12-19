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
  useSwapQuoteEventCompletedAtom: () => [!mockFetching],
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
  }: PropsWithChildren<{
    onLayout?: (event: { nativeEvent: { layout: { y: number } } }) => void;
  }>) {
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { y: 240 } } });
    }, [onLayout]);
    return <div>{children}</div>;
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
    sections,
    renderItem,
    renderSectionHeader,
  }: IListProps & {
    ref: Ref<{ scrollToLocation: typeof mockScrollToLocation }>;
    onContentSizeChange: () => void;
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
    return <MockList dataSet={dataSet}>{items}</MockList>;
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
    disabled,
    onPress,
  }: {
    providerResult: IFetchQuoteResult;
    ref?: (node: HTMLElement | null) => void;
    disabled?: boolean;
    onPress?: () => void;
  }) => (
    <button
      type="button"
      disabled={disabled}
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

it('keeps an all-unavailable group open through new results and starts collapsed on reopen', () => {
  const renderQuotes = (quotes: IFetchQuoteResult[]) => (
    <SwapProviderSelectContent
      quoteListForDisplay={quotes}
      currencySymbol="$"
      onSelectQuote={jest.fn()}
    />
  );
  const first = makeQuote('First', {});
  const second = makeQuote('Second', {});
  const { rerender, unmount } = render(renderQuotes([first]));
  const toggle = screen.getByRole('button', { expanded: false });
  expect(screen.queryByText('First')).toBeNull();
  fireEvent.click(toggle);
  rerender(renderQuotes([first, second]));
  expect(toggle.textContent).toBe('provider.unavailable');
  expect(screen.getByRole('button', { name: 'Second' })).toBeTruthy();
  rerender(renderQuotes([makeQuote('Available', { toAmount: '1' })]));
  expect(screen.queryByTestId('section-Unavailable')).toBeNull();
  unmount();
  render(renderQuotes([second]));
  expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
  expect(screen.queryByText('Second')).toBeNull();
});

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
      quoteListForDisplay={[makeQuote('First', {})]}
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
