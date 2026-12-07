/** @jest-environment jsdom */

import type { AriaRole, PropsWithChildren } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import type { IMarketHighlight } from '@onekeyhq/shared/types/marketV2';

import { MarketHighlightStrip } from './MarketHighlightStrip';

let mockRouteFocused = true;
let mockLiquidGlass = false;
const mockPushModal = jest.fn();
const mockHighlightClick = jest.fn();
const mockQuote = { price: '123', logoUrl: 'https://example.com/token.png' };

type ILayoutHandler = (event: {
  nativeEvent: { layout: { width: number } };
}) => void;
// The latest `onLayout` of each rendered stack, for a test to report a width.
const mockLayoutHandlers = new WeakMap<Element, ILayoutHandler>();

type IStackProps = PropsWithChildren<{
  role?: AriaRole;
  tabIndex?: number;
  onPress?: () => void;
  'aria-hidden'?: boolean;
  pointerEvents?: 'auto' | 'none';
  flexDirection?: 'row' | 'column';
  onLayout?: ILayoutHandler;
}>;

jest.mock('@onekeyhq/components', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  const Stack = forwardRef<HTMLDivElement, IStackProps>(function MockStack(
    {
      children,
      role,
      tabIndex,
      onPress,
      'aria-hidden': hidden,
      pointerEvents,
      flexDirection,
      onLayout,
    },
    ref,
  ) {
    const setRef = (node: HTMLDivElement | null) => {
      if (node && onLayout) mockLayoutHandlers.set(node, onLayout);
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };
    if (onPress) {
      return (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={onPress}
          aria-hidden={hidden}
          style={{ pointerEvents }}
        >
          {children}
        </button>
      );
    }
    return (
      <div
        ref={setRef}
        role={role}
        tabIndex={tabIndex}
        aria-hidden={hidden}
        data-direction={flexDirection}
        data-measured={onLayout ? '' : undefined}
        style={{ pointerEvents }}
      >
        {children}
      </div>
    );
  });
  return {
    XStack: Stack,
    YStack: Stack,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    NumberSizeableText: ({ children }: PropsWithChildren) => (
      <span data-testid="price">{children}</span>
    ),
    Icon: () => null,
    GlassView: ({ children }: PropsWithChildren) => (
      <div data-testid="glass">{children}</div>
    ),
    LinearGradient: () => <div data-testid="top-fade" />,
    Skeleton: () => <div data-testid="skeleton" />,
    isLiquidGlassAvailable: () => mockLiquidGlass,
    useTheme: () => ({ bgApp: { val: '#FFFFFF' } }),
  };
});
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const { YStack } = jest.requireMock<{ YStack: unknown }>(
    '@onekeyhq/components',
  );
  let animation: ReturnType<typeof setTimeout> | undefined;
  return {
    __esModule: true,
    cancelAnimation: () => clearTimeout(animation),
    default: { View: YStack },
    Easing: { inOut: (value: unknown) => value, cubic: jest.fn() },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: () => 1,
    useAnimatedStyle: (callback: () => object) => callback(),
    useReducedMotion: () => false,
    useSharedValue: (value: number) => useRef({ value }).current,
    runOnJS: (callback: unknown) => callback,
    withTiming: (
      value: number,
      config: { duration: number },
      complete?: (finished: boolean) => void,
    ) => {
      animation = setTimeout(() => complete?.(true), config.duration);
      return value;
    },
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: {
      home: {
        marketHighlightClick: (payload: unknown) => {
          mockHighlightClick(payload);
        },
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocused,
}));

beforeEach(() => {
  mockRouteFocused = true;
  mockLiquidGlass = false;
});

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
jest.mock('../components/PerpsBadges', () => ({
  LeverageBadge: () => <span data-testid="leverage" />,
}));
jest.mock('../components/PriceChangePercentage', () => ({
  PriceChangePercentage: () => null,
}));
jest.mock('../MarketDetailV2/utils/marketDetailImagePreload', () => ({
  prewarmMarketTokenImages: jest.fn(),
}));
jest.mock('./useMarketHighlightQuotes', () => ({
  useMarketHighlightQuotes: (assets?: IMarketHighlight['assets']) =>
    new Map(
      assets?.map((asset) =>
        asset.type === 'perp'
          ? [`perps:${asset.perpsCoin}`, { ...mockQuote, maxLeverage: 25 }]
          : [`stock:${asset.type === 'stock' ? asset.stockId : ''}`, mockQuote],
      ),
    ),
}));

it('keeps the visible first headline interactive throughout the carousel wrap', () => {
  jest.useFakeTimers();
  const items: IMarketHighlight[] = ['First', 'Last'].map((title) => ({
    highlightId: title,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [],
  }));
  const view = render(
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />,
  );
  try {
    act(() => jest.advanceTimersByTime(8000));
    const [original, , copy] = view.getAllByRole('button', { hidden: true });
    expect(copy.tabIndex).toBe(0);
    expect(copy.parentElement?.getAttribute('aria-hidden')).toBe('false');
    expect(copy.parentElement?.style.pointerEvents).toBe('auto');
    fireEvent.click(copy);
    expect(mockPushModal).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        params: expect.objectContaining({
          initialHighlights: { locale: 'en-US', items },
        }),
      }),
    );

    act(() => jest.advanceTimersByTime(600));
    expect(original.tabIndex).toBe(0);
    expect(original.parentElement?.getAttribute('aria-hidden')).toBe('false');
    expect(original.parentElement?.style.pointerEvents).toBe('auto');
    expect(copy.tabIndex).toBe(-1);
    expect(copy.parentElement?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(original);
    expect(mockPushModal).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('opens the details with prefetched quotes beyond the five carousel headlines', () => {
  const items: IMarketHighlight[] = Array.from({ length: 6 }, (_, index) => ({
    highlightId: String(index),
    title: `Headline ${index}`,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [
      {
        type: 'stock',
        symbol: `STOCK${index}`,
        stockId: `STOCK${index}`,
        favorite: {
          stockId: `STOCK${index}`,
          chainId: '',
          contractAddress: '',
        },
      },
    ],
    links: [],
  }));
  const view = render(
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />,
  );
  fireEvent.click(view.getAllByRole('button')[0]);
  expect(mockPushModal).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      params: expect.objectContaining({
        initialQuotes: expect.arrayContaining([['stock:STOCK5', mockQuote]]),
      }),
    }),
  );
});

it('passes the clicked headline for initial modal positioning', () => {
  jest.useFakeTimers();
  const items: IMarketHighlight[] = ['First', 'Later'].map((title) => ({
    highlightId: title,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [],
  }));
  const view = render(
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />,
  );
  try {
    act(() => jest.advanceTimersByTime(4600));
    fireEvent.click(view.getByRole('button', { name: 'Later' }));
    expect(mockPushModal).toHaveBeenLastCalledWith(expect.anything(), {
      screen: expect.anything(),
      params: {
        initialHighlightId: 'Later',
        initialHighlights: { locale: 'en-US', items },
        initialQuotes: [],
      },
    });
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('keeps the current headline while away and waits a full interval on return', () => {
  jest.useFakeTimers();
  const items: IMarketHighlight[] = ['First', 'Later'].map((title) => ({
    highlightId: title,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [],
  }));
  const strip = () => (
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />
  );
  const view = render(strip());
  try {
    act(() => jest.advanceTimersByTime(4200));
    mockRouteFocused = false;
    view.rerender(strip());
    act(() => jest.advanceTimersByTime(20_000));
    expect(view.getByRole('button', { name: 'Later' }).tabIndex).toBe(0);
    mockRouteFocused = true;
    view.rerender(strip());
    act(() => jest.advanceTimersByTime(3999));
    expect(view.getByRole('button', { name: 'Later' }).tabIndex).toBe(0);
    act(() => jest.advanceTimersByTime(1));
    expect(view.getByRole('button', { name: 'First' }).tabIndex).toBe(0);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('does not rotate a preloaded Market tab before it becomes visible', () => {
  jest.useFakeTimers();
  mockRouteFocused = false;
  const items: IMarketHighlight[] = ['First', 'Later'].map((title) => ({
    highlightId: title,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [],
  }));
  const strip = () => (
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />
  );
  const view = render(strip());
  try {
    act(() => jest.advanceTimersByTime(4600));
    expect(view.getByRole('button', { name: 'First' }).tabIndex).toBe(0);
    mockRouteFocused = true;
    view.rerender(strip());
    act(() => jest.advanceTimersByTime(3999));
    expect(view.getByRole('button', { name: 'First' }).tabIndex).toBe(0);
    act(() => jest.advanceTimersByTime(1));
    expect(view.getByRole('button', { name: 'Later' }).tabIndex).toBe(0);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('reports the pressed headline before opening the details', () => {
  mockHighlightClick.mockClear();
  mockPushModal.mockClear();
  const items: IMarketHighlight[] = ['First', 'Later'].map((title) => ({
    highlightId: `id-${title}`,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [{ title: 'Source', url: 'https://example.com/news' }],
  }));
  const view = render(
    <MarketHighlightStrip highlight={items[0]} highlights={items} compact />,
  );
  try {
    fireEvent.click(view.getByRole('button', { name: 'First' }));
    expect(mockHighlightClick).toHaveBeenCalledTimes(1);
    expect(mockHighlightClick).toHaveBeenCalledWith({
      highlightId: 'id-First',
    });
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

describe('capsule row', () => {
  const items: IMarketHighlight[] = ['First', 'Later'].map((title) => ({
    highlightId: title,
    title,
    description: '',
    publishedAt: '2026-11-16T00:00:00Z',
    assets: [],
    links: [],
  }));
  const capsuleRow = (
    highlights: IMarketHighlight[] | undefined,
    withTrailingAction = true,
  ) => (
    <MarketHighlightStrip
      highlight={highlights?.[0]}
      highlights={highlights}
      compact
      capsule
      trailingAction={
        withTrailingAction ? <span data-testid="trailing" /> : undefined
      }
    />
  );

  it('keeps the title beside its assets and each headline pressable without the capsule', () => {
    const view = render(
      <MarketHighlightStrip highlight={items[0]} highlights={items} compact />,
    );
    // The two headlines and the copy of the first that closes the loop.
    expect(view.getAllByRole('button', { hidden: true })).toHaveLength(3);
    expect(
      view.container.querySelector('[data-direction="column"]'),
    ).toBeNull();
    expect(view.queryByTestId('glass')).toBeNull();
    expect(view.queryByTestId('top-fade')).toBeNull();
  });

  it.each([false, true])(
    'stacks the headline in one pressable capsule beside the trailing action (Liquid Glass: %s)',
    (liquidGlass) => {
      mockLiquidGlass = liquidGlass;
      const view = render(capsuleRow(items));
      // The capsule is the only press target: no pressable inside another.
      const buttons = view.getAllByRole('button', { hidden: true });
      expect(buttons).toHaveLength(1);
      const [capsule] = buttons;
      const headline = view.getAllByText('First')[0];
      expect(capsule.contains(headline)).toBe(true);
      expect(headline.parentElement?.dataset.direction).toBe('column');
      const trailing = view.getByTestId('trailing');
      expect(capsule.contains(trailing)).toBe(false);
      // The glass holds the press target; the fade only covers its shadow.
      expect(view.queryByTestId('glass')?.contains(capsule) ?? false).toBe(
        liquidGlass,
      );
      expect(view.queryByTestId('top-fade') !== null).toBe(liquidGlass);
    },
  );

  const withAsset: IMarketHighlight[] = [
    {
      ...items[0],
      assets: [
        {
          type: 'perp',
          symbol: 'PERP',
          perpsCoin: 'PERP',
          favorite: { perpsCoin: 'PERP', chainId: '', contractAddress: '' },
        },
        {
          type: 'stock',
          symbol: 'STOCK',
          stockId: 'STOCK',
          favorite: { stockId: 'STOCK', chainId: '', contractAddress: '' },
        },
      ],
    },
  ];

  it('gives the capsule one asset with its price and without its leverage', () => {
    const inline = render(
      <MarketHighlightStrip
        highlight={withAsset[0]}
        highlights={withAsset}
        compact={false}
      />,
    );
    expect(inline.getByText('PERP')).toBeTruthy();
    expect(inline.getByText('STOCK')).toBeTruthy();
    expect(inline.getAllByTestId('price')).toHaveLength(2);
    expect(inline.getByTestId('leverage')).toBeTruthy();
    inline.unmount();

    const compact = render(
      <MarketHighlightStrip
        highlight={withAsset[0]}
        highlights={withAsset}
        compact
      />,
    );
    expect(compact.queryByTestId('price')).toBeNull();
    expect(compact.getByTestId('leverage')).toBeTruthy();
    compact.unmount();

    const capsule = render(capsuleRow(withAsset));
    expect(capsule.getByText('PERP')).toBeTruthy();
    expect(capsule.queryByText('STOCK')).toBeNull();
    expect(capsule.getByTestId('price').textContent).toBe(mockQuote.price);
    expect(capsule.queryByTestId('leverage')).toBeNull();
  });

  it('drops the price while the asset line is too narrow for it', () => {
    const view = render(capsuleRow(withAsset));
    const report = (node: Element, width: number) =>
      act(() =>
        mockLayoutHandlers.get(node)?.({ nativeEvent: { layout: { width } } }),
      );
    const [line, asset] = view.container.querySelectorAll('[data-measured]');
    report(line, 170);
    report(asset, 170);
    expect(view.getByTestId('price')).toBeTruthy();

    // A longer price makes the line wider than the capsule has room for.
    report(asset, 190);
    expect(view.queryByTestId('price')).toBeNull();
    expect(view.getByText('PERP')).toBeTruthy();
    // The narrower line without its price says nothing about the full one.
    expect(view.container.querySelectorAll('[data-measured]')).toHaveLength(1);

    report(line, 200);
    expect(view.getByTestId('price')).toBeTruthy();
  });

  it('stands alone where the page already offers search', () => {
    const view = render(capsuleRow(items, false));
    expect(view.getAllByRole('button', { hidden: true })).toHaveLength(1);
    expect(view.queryByTestId('trailing')).toBeNull();
    expect(view.getAllByText('First')[0].parentElement?.dataset.direction).toBe(
      'column',
    );
  });

  it('opens the headline in view with one press on the capsule', () => {
    jest.useFakeTimers();
    mockPushModal.mockClear();
    mockHighlightClick.mockClear();
    const view = render(capsuleRow(items));
    try {
      const [capsule] = view.getAllByRole('button', { hidden: true });
      fireEvent.click(capsule);
      expect(mockPushModal).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          params: expect.objectContaining({ initialHighlightId: 'First' }),
        }),
      );
      expect(mockPushModal).toHaveBeenCalledTimes(1);
      expect(mockHighlightClick).toHaveBeenCalledTimes(1);

      act(() => jest.advanceTimersByTime(4600));
      fireEvent.click(capsule);
      expect(mockPushModal).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          params: expect.objectContaining({ initialHighlightId: 'Later' }),
        }),
      );
      expect(mockPushModal).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('holds the row with a loading capsule until the highlights arrive', () => {
    const view = render(capsuleRow(undefined));
    expect(view.getAllByTestId('skeleton').length).toBeGreaterThan(0);
    expect(view.getByTestId('trailing')).toBeTruthy();
    // Nothing to open yet.
    expect(view.queryByRole('button')).toBeNull();
  });
});
