/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { PerpDesktopLayout } from './PerpDesktopLayout.web';

type IMockLayoutState = {
  chartExpanded?: boolean;
  marketSidebarCollapsed?: boolean;
  chartHeight?: number;
  orderBook?: { visible: boolean };
};

type IMockAllotmentProps = {
  children?: ReactNode;
  defaultSizes?: number[];
  id?: string;
  onDragEnd?: (sizes: number[]) => void;
  onDragStart?: (sizes: number[]) => void;
  onReset?: () => void;
  separator?: boolean;
  vertical?: boolean;
};

const mockSetRouteState = jest.fn();
const mockActions = { current: { setTradeRouteViewState: mockSetRouteState } };
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
}));

let mockWide = true;
let mockExtraWide = false;
let mockExtension = false;
let mockLayoutState: IMockLayoutState;
const mockMarketPanelMount = jest.fn();
const mockMarketPanelUnmount = jest.fn();
const mockAllotmentProps = new Map<string, IMockAllotmentProps>();
const mockAllotmentResize = new Map<string, jest.Mock>();
let mockTheme = {
  borderActive: { val: '#44AAFF' },
  borderStrong: { val: '#334455' },
  borderSubdued: { val: '#223344' },
};

const mockSetLayoutState = jest.fn(
  (updater: (prev: IMockLayoutState) => IMockLayoutState) => {
    mockLayoutState = updater(mockLayoutState);
  },
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ height: 982, width: 1512 }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Container = React.forwardRef<
    HTMLDivElement,
    {
      children?: ReactNode;
      style?: React.CSSProperties;
      testID?: string;
    }
  >(({ children, style, testID }, ref) => (
    <div ref={ref} style={style} data-testid={testID}>
      {children}
    </div>
  ));
  Container.displayName = 'MockContainer';
  return {
    IconButton: ({
      accessibilityLabel,
      icon,
      iconProps,
      iconSize,
      m,
      testID,
      onPress,
    }: {
      accessibilityLabel?: string;
      icon: string;
      iconProps?: { scaleX?: number; scaleY?: number };
      iconSize?: string;
      m?: string;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-icon={icon}
        data-scale-x={iconProps?.scaleX}
        data-scale-y={iconProps?.scaleY}
        data-icon-size={iconSize}
        data-margin={m}
        onClick={onPress}
        aria-label={accessibilityLabel}
      >
        toggle
      </button>
    ),
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Stack: Container,
    XStack: Container,
    YStack: Container,
    useMedia: () => ({ gtXl: mockWide, gt2xl: mockExtraWide }),
    useTheme: () => mockTheme,
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsLayoutStateAtom: () => [mockLayoutState, mockSetLayoutState],
}));

jest.mock('allotment', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Allotment = React.forwardRef<
    { reset: () => void; resize: (sizes: number[]) => void },
    IMockAllotmentProps
  >((props, ref) => {
    const id = props.id ?? 'unknown-allotment';
    mockAllotmentProps.set(id, props);
    const resize = mockAllotmentResize.get(id) ?? jest.fn();
    mockAllotmentResize.set(id, resize);
    React.useImperativeHandle(ref, () => ({
      reset: jest.fn(),
      resize,
    }));
    return <div>{props.children}</div>;
  }) as ReturnType<typeof React.forwardRef> & {
    Pane: ({
      children,
      visible,
    }: {
      children?: ReactNode;
      visible?: boolean;
    }) => ReactNode;
  };
  Allotment.displayName = 'MockAllotment';
  Allotment.Pane = ({ children, visible = true }) => (
    <div hidden={!visible}>{children}</div>
  );
  return { Allotment };
});

jest.mock('../components/FavoritesBar/FavoritesBar.web', () => ({
  FavoritesBar: () => <div>Favorites</div>,
}));
jest.mock('../components/MarketDetail/PerpMarketWorkspacePanel', () => ({
  PerpDesktopOrderBookPanel: ({
    collapsed,
    headerLeading,
  }: {
    collapsed?: boolean;
    headerLeading?: ReactNode;
  }) => (collapsed ? null : <div>{headerLeading}Order book</div>),
  PerpMarketWorkspacePanel: ({
    headerLeading,
    headerTrailing,
  }: {
    headerLeading?: ReactNode;
    headerTrailing?: ReactNode;
  }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(() => {
      mockMarketPanelMount();
      return mockMarketPanelUnmount;
    }, []);
    return (
      <div>
        {headerLeading}Market workspace{headerTrailing}
      </div>
    );
  },
}));
jest.mock('../components/OrderInfoPanel/PerpOrderInfoPanel', () => ({
  PerpOrderInfoPanel: ({ isVisible }: { isVisible: boolean }) => (
    <div data-visible={isVisible}>Order info</div>
  ),
}));
jest.mock('../components/PerpNetworkAlert', () => ({
  PerpNetworkAlert: () => null,
}));
jest.mock('../components/PerpsRecallBanner', () => ({
  PerpsRecallBanner: () => <div>Recall banner</div>,
}));
jest.mock('../components/PerpTips', () => ({ PerpTips: () => null }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isWeb() {
      return !mockExtension;
    },
    get isExtensionUi() {
      return mockExtension;
    },
  },
}));
jest.mock('../components/TokenSelector/PerpTokenSelector', () => ({
  PerpTokenSelectorSidebar: ({
    collapsed,
    onCollapse,
  }: {
    collapsed: boolean;
    onCollapse: () => void;
  }) => (
    <div hidden={collapsed}>
      <input />
      <button type="button" onClick={onCollapse}>
        Collapse market
      </button>
    </div>
  ),
}));
jest.mock('../components/TickerBar/PerpTickerBarDesktop', () => ({
  PerpTickerBarDesktop: () => <div>Ticker</div>,
}));
jest.mock('../components/TradingPanel/panels/PerpAccountPanel', () => ({
  PerpAccountDebugInfo: () => null,
  PerpAccountPanel: () => <div>Account</div>,
  PerpAccountPanelTitle: () => <div>Account Overview</div>,
}));
jest.mock('../components/TradingPanel/PerpTradingPanel', () => ({
  PerpTradingPanel: () => <div>Trading</div>,
}));

describe('PerpDesktopLayout web chart split', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWide = true;
    mockExtraWide = false;
    mockExtension = false;
    mockAllotmentProps.clear();
    mockAllotmentResize.clear();
    mockTheme = {
      borderActive: { val: '#44AAFF' },
      borderStrong: { val: '#334455' },
      borderSubdued: { val: '#223344' },
    };
    mockLayoutState = {
      chartExpanded: false,
      chartHeight: 700,
      orderBook: { visible: true },
    };
  });

  it('mounts the sidebar only on extra-wide screens outside expanded chart mode', () => {
    const view = render(<PerpDesktopLayout />);
    expect(view.queryByRole('textbox')).toBeNull();

    mockExtraWide = true;
    view.rerender(<PerpDesktopLayout />);
    const search = view.getByRole('textbox');
    expect(
      search.compareDocumentPosition(view.getByText('Market workspace')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    mockLayoutState = { ...mockLayoutState, chartExpanded: true };
    view.rerender(<PerpDesktopLayout />);
    expect(view.queryByRole('textbox')).toBeNull();
    expect(mockMarketPanelMount).toHaveBeenCalledTimes(1);
    expect(mockMarketPanelUnmount).not.toHaveBeenCalled();
  });

  it.each(['web', 'extension'])(
    'preserves the search and chart when toggling the %s sidebar',
    (platform) => {
      mockExtension = platform === 'extension';
      mockExtraWide = true;
      const view = render(<PerpDesktopLayout />);
      const input = view.getByRole('textbox');
      fireEvent.change(input, { target: { value: 'ETH' } });
      fireEvent.click(view.getByRole('button', { name: 'Collapse market' }));
      expect(mockLayoutState.marketSidebarCollapsed).toBe(true);
      view.rerender(<PerpDesktopLayout />);
      expect(view.queryByRole('textbox')).toBeNull();
      fireEvent.click(
        view.getByRole('button', {
          name: 'global.market shortcut.show_sidebar',
        }),
      );
      view.rerender(<PerpDesktopLayout />);
      expect(view.getByDisplayValue('ETH')).toBe(input);
      expect(view.getByRole('textbox')).toBe(input);
      expect(mockMarketPanelMount).toHaveBeenCalledTimes(1);
      expect(mockMarketPanelUnmount).not.toHaveBeenCalled();
    },
  );

  it('moves the order book toggle between headers independently of the market sidebar', () => {
    mockExtraWide = true;
    mockLayoutState.marketSidebarCollapsed = true;
    const view = render(<PerpDesktopLayout />);
    const workspace = view.getByText('Market workspace');
    const collapse = view.getByTestId('perp-collapse-order-book');
    expect(view.getByText('Order book').contains(collapse)).toBe(true);
    expect(collapse.dataset.icon).toBe('SidebarLeftArrowCustom');
    expect(collapse.dataset.scaleX).toBe('-1.1');
    expect(view.queryByTestId('perp-icon-btn')).toBeNull();
    fireEvent.click(collapse);
    view.rerender(<PerpDesktopLayout />);
    expect(view.queryByText('Order book')).toBeNull();
    const expand = view.getByTestId('perp-expand-order-book');
    expect(workspace.lastElementChild).toBe(expand);
    const market = view.getByTestId('perp-expand-market-sidebar');
    expect(workspace.firstElementChild).toBe(market);
    expect(market.dataset.icon).toBe('SidebarRightArrowCustom');
    expect(expand.dataset.icon).toBe(market.dataset.icon);
    expect(market.dataset.scaleX).toBe('1.1');
    expect(expand.dataset.scaleX).toBe('-1.1');
    for (const button of [market, expand, collapse]) {
      expect(button.dataset.scaleY).toBe('1.1');
      expect(button.dataset.iconSize).toBe('$5');
      expect(button.dataset.margin).toBe('$0');
    }
    fireEvent.click(expand);
    view.rerender(<PerpDesktopLayout />);
    expect(view.queryByTestId('perp-expand-order-book')).toBeNull();
    expect(view.getByText('Order book')).toBeTruthy();
    expect(mockLayoutState).toMatchObject({
      chartHeight: 700,
      marketSidebarCollapsed: true,
      orderBook: { visible: true },
    });
    expect(mockMarketPanelMount).toHaveBeenCalledTimes(1);
  });

  it('releases the collapsed state when the book moves into a tab or the layout unmounts', () => {
    mockLayoutState.orderBook = { visible: false };
    const view = render(<PerpDesktopLayout />);
    expect(mockSetRouteState).toHaveBeenLastCalledWith({
      desktopOrderBookCollapsed: true,
    });
    mockWide = false;
    view.rerender(<PerpDesktopLayout />);
    expect(mockSetRouteState).toHaveBeenLastCalledWith({
      desktopOrderBookCollapsed: false,
    });
    mockWide = true;
    view.rerender(<PerpDesktopLayout />);
    expect(mockSetRouteState).toHaveBeenLastCalledWith({
      desktopOrderBookCollapsed: true,
    });
    view.unmount();
    expect(mockSetRouteState).toHaveBeenLastCalledWith({
      desktopOrderBookCollapsed: false,
    });
  });

  it('hides the order book controls on narrow screens and in fullscreen', () => {
    mockWide = false;
    const view = render(<PerpDesktopLayout />);
    expect(view.queryByRole('button')).toBeNull();
    mockWide = true;
    mockLayoutState = { chartExpanded: true, orderBook: { visible: false } };
    view.rerender(<PerpDesktopLayout />);
    expect(view.queryByRole('button')).toBeNull();
  });

  it('renders only the left chart boundary as draggable', () => {
    render(<PerpDesktopLayout />);

    expect(mockAllotmentProps.get('perp-desktop-chart-split')?.vertical).toBe(
      true,
    );
    expect(mockAllotmentProps.get('perp-desktop-chart-split')?.separator).toBe(
      false,
    );
    expect(mockAllotmentProps.size).toBe(1);
    expect(mockAllotmentProps.has('perp-desktop-main-split')).toBe(false);
    expect(mockAllotmentProps.has('perp-desktop-trading-split')).toBe(false);
  });

  it('persists only the left chart split size', () => {
    render(<PerpDesktopLayout />);

    act(() => {
      mockAllotmentProps
        .get('perp-desktop-chart-split')
        ?.onDragEnd?.([640, 428]);
    });
    expect(mockLayoutState.chartHeight).toBe(640);
  });

  it('re-applies the persisted left chart boundary after hydration updates', () => {
    const view = render(<PerpDesktopLayout />);

    expect(
      mockAllotmentResize.get('perp-desktop-chart-split'),
    ).toHaveBeenLastCalledWith([700, 368]);

    mockLayoutState = {
      ...mockLayoutState,
      chartHeight: 620,
    };
    view.rerender(<PerpDesktopLayout />);

    expect(
      mockAllotmentResize.get('perp-desktop-chart-split'),
    ).toHaveBeenLastCalledWith([620, 448]);
  });

  it('keeps the workspace mounted and updates order panel visibility in fullscreen', () => {
    const view = render(<PerpDesktopLayout />);
    const panel = view.getByText('Order info');
    expect(panel.dataset.visible).toBe('true');

    expect(mockMarketPanelMount).toHaveBeenCalledTimes(1);
    expect(mockMarketPanelUnmount).not.toHaveBeenCalled();

    mockLayoutState = { ...mockLayoutState, chartExpanded: true };
    view.rerender(<PerpDesktopLayout />);

    expect(panel.dataset.visible).toBe('false');
    mockLayoutState = { ...mockLayoutState, chartExpanded: false };
    view.rerender(<PerpDesktopLayout />);
    expect(panel.dataset.visible).toBe('true');
    expect(mockMarketPanelMount).toHaveBeenCalledTimes(1);
    expect(mockMarketPanelUnmount).not.toHaveBeenCalled();
  });

  it('resets the visible split immediately before clearing persistence', () => {
    render(<PerpDesktopLayout />);

    act(() => {
      mockAllotmentProps.get('perp-desktop-chart-split')?.onReset?.();
    });

    expect(
      mockAllotmentResize.get('perp-desktop-chart-split'),
    ).toHaveBeenCalledWith([588, 480]);
    expect(mockLayoutState.chartHeight).toBeUndefined();
  });

  it('uses theme tokens for visible and active split lines', () => {
    const view = render(<PerpDesktopLayout />);
    const root = view.getByTestId('perp-desktop-split-root');

    expect(root.style.getPropertyValue('--separator-border')).toBe('#334455');
    expect(root.style.getPropertyValue('--focus-border')).toBe('#44AAFF');

    mockTheme = {
      borderActive: { val: '#0055CC' },
      borderStrong: { val: '#CCDDEE' },
      borderSubdued: { val: '#AABBCC' },
    };
    view.rerender(<PerpDesktopLayout />);

    expect(root.style.getPropertyValue('--separator-border')).toBe('#CCDDEE');
    expect(root.style.getPropertyValue('--focus-border')).toBe('#0055CC');
  });

  it('uses a 1px line on the order info panel boundary', () => {
    const view = render(<PerpDesktopLayout />);
    const boundary = view.getByTestId('perp-desktop-chart-boundary');

    expect(boundary.style.borderTopColor).toBe('#223344');
    expect(boundary.style.borderTopStyle).toBe('solid');
    expect(boundary.style.borderTopWidth).toBe('1px');

    mockTheme = {
      borderActive: { val: '#0055CC' },
      borderStrong: { val: '#CCDDEE' },
      borderSubdued: { val: '#AABBCC' },
    };
    view.rerender(<PerpDesktopLayout />);

    expect(boundary.style.borderTopColor).toBe('#AABBCC');
  });

  it('uses a 1px line on the account panel boundary', () => {
    const view = render(<PerpDesktopLayout />);
    const boundary = view.getByTestId('perp-desktop-account-boundary');

    expect(boundary.style.borderTopColor).toBe('#223344');
    expect(boundary.style.borderTopStyle).toBe('solid');
    expect(boundary.style.borderTopWidth).toBe('1px');

    mockTheme = {
      borderActive: { val: '#0055CC' },
      borderStrong: { val: '#CCDDEE' },
      borderSubdued: { val: '#AABBCC' },
    };
    view.rerender(<PerpDesktopLayout />);

    expect(boundary.style.borderTopColor).toBe('#AABBCC');
  });

  it('shields the TradingView iframe only while the chart split is dragging', () => {
    const view = render(<PerpDesktopLayout />);

    expect(view.queryByTestId('perp-desktop-chart-drag-shield')).toBeNull();

    act(() => {
      mockAllotmentProps
        .get('perp-desktop-chart-split')
        ?.onDragStart?.([588, 480]);
    });

    expect(view.queryByTestId('perp-desktop-chart-drag-shield')).not.toBeNull();

    act(() => {
      mockAllotmentProps
        .get('perp-desktop-chart-split')
        ?.onDragEnd?.([640, 428]);
    });

    expect(view.queryByTestId('perp-desktop-chart-drag-shield')).toBeNull();
  });
});
