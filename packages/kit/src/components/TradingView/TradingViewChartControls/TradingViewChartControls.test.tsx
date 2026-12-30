/**
 * @jest-environment jsdom
 */

import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { TradingViewNativeMultiChartLayoutSelect } from '../TradingViewNative/multiChart/TradingViewNativeMultiChartLayoutSelect';

import {
  TradingViewChartControls,
  TradingViewChartModeSelect,
  TradingViewChartModeSelectContext,
} from './TradingViewChartControls';
import { TradingViewDesktopChartToolsContext } from './TradingViewDesktopChartToolsContext';
import { TradingViewDesktopHeaderActionsContext } from './TradingViewDesktopHeaderActionsContext';
import { TradingViewDesktopToolbarContext } from './TradingViewDesktopToolbarContext';

const mockWorkspaceSelect = {
  value: 'depth',
  items: [
    { value: 'native', label: 'Original' },
    { value: 'tradingView', label: 'TradingView' },
    { value: 'depth', label: 'Depth' },
  ],
  onChange: jest.fn(),
};
const mockSelectTriggerPress = jest.fn();
const HOST_CHART_TOOLS = (
  <button data-testid="host-chart-tools" type="button">
    Host tools
  </button>
);
const mockTradingViewNativeIntervalSelector = jest.fn<null, [unknown]>(
  () => null,
);
const mockLayoutHandlers = new Map<
  string,
  (event: { nativeEvent: { layout: { width: number } } }) => void
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  IconButton: ({
    hotKey,
    hoverStyle,
    iconSize,
    onPress,
    testID,
    title,
  }: {
    hotKey?: boolean;
    hoverStyle?: { bg?: string };
    iconSize?: string;
    onPress?: () => void;
    testID?: string;
    title?: string;
  }) => (
    <button
      data-testid={testID}
      data-hot-key={hotKey}
      data-hover-bg={hoverStyle?.bg}
      data-icon-size={iconSize}
      onClick={onPress}
      type="button"
    >
      {title}
    </button>
  ),
  Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
  ScrollView: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
  Select: ({
    disabled,
    items,
    onChange,
    renderTrigger,
    testID,
  }: {
    disabled?: boolean;
    items: { label: string; value: string }[];
    onChange: (value: string) => void;
    renderTrigger: (props: {
      disabled: boolean;
      onPress: () => void;
    }) => ReactNode;
    testID?: string;
  }) => (
    <div data-disabled={disabled ? 'true' : 'false'} data-testid={testID}>
      {renderTrigger({
        disabled: Boolean(disabled),
        onPress: mockSelectTriggerPress,
      })}
      {items.map((item) => (
        <button
          data-testid={`chart-mode-option-${item.value}`}
          disabled={disabled}
          key={item.value}
          onClick={() => onChange(item.value)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
  Stack: ({
    bg,
    borderBottomColor,
    borderBottomWidth,
    children,
    flexShrink,
    h,
    justifyContent,
    minHeight,
    mr,
    pb,
    pr,
    pt,
    py,
    testID,
    w,
  }: {
    bg?: string;
    borderBottomColor?: string;
    borderBottomWidth?: number;
    children?: ReactNode;
    flexShrink?: number;
    h?: number | string;
    justifyContent?: string;
    minHeight?: number;
    mr?: number;
    pb?: string;
    pr?: string;
    pt?: string;
    py?: string;
    testID?: string;
    w?: string;
  }) => (
    <div
      data-bg={bg}
      data-mr={mr}
      data-border-bottom-color={borderBottomColor}
      data-border-bottom-width={borderBottomWidth}
      data-flex-shrink={flexShrink}
      data-height={h}
      data-justify-content={justifyContent}
      data-min-height={minHeight}
      data-pb={pb}
      data-pr={pr}
      data-pt={pt}
      data-py={py}
      data-testid={testID}
      data-width={w}
    >
      {children}
    </div>
  ),
  XStack: ({
    accessibilityLabel,
    alignSelf,
    children,
    flex,
    flexShrink,
    onLayout,
    onPress,
    gap,
    pl,
    pr,
    testID,
    transform,
  }: {
    accessibilityLabel?: string;
    alignSelf?: string;
    children?: ReactNode;
    flex?: number;
    flexShrink?: number;
    gap?: string;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
    onPress?: (event: unknown) => void;
    pl?: string;
    pr?: string;
    testID?: string;
    transform?: { translateY: number }[];
  }) => {
    if (testID) {
      if (onLayout) {
        mockLayoutHandlers.set(testID, onLayout);
      } else {
        mockLayoutHandlers.delete(testID);
      }
    }
    return onPress ? (
      <button
        aria-label={accessibilityLabel}
        data-align-self={alignSelf}
        data-flex={flex}
        data-flex-shrink={flexShrink}
        data-gap={gap}
        data-pl={pl}
        data-pr={pr}
        data-testid={testID}
        data-translate-y={transform?.[0]?.translateY}
        onClick={onPress}
        type="button"
      >
        {children}
      </button>
    ) : (
      <div
        aria-label={accessibilityLabel}
        data-align-self={alignSelf}
        data-flex={flex}
        data-flex-shrink={flexShrink}
        data-gap={gap}
        data-pl={pl}
        data-pr={pr}
        data-testid={testID}
        data-translate-y={transform?.[0]?.translateY}
      >
        {children}
      </div>
    );
  },
}));

jest.mock('@onekeyhq/kit/src/components/EdgeArrowScrollView', () => ({
  EdgeArrowScrollView: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => (
    <div data-edge-arrows="true" data-testid={testID}>
      {children}
    </div>
  ),
}));
jest.mock('./calendarControls/CalendarPanelPopover', () => ({
  CalendarPanelPopover: () => null,
}));
jest.mock('./chartType/ChartTypeSelect', () => ({
  ChartTypeSelect: () => null,
}));
jest.mock('./indicatorSelector/NativeIndicatorSelector', () => ({
  IndicatorPopover: () => null,
}));
jest.mock('./intervalSelector/NativeIntervalSelector', () => ({
  TradingViewNativeIntervalSelector: (props: unknown) => {
    mockTradingViewNativeIntervalSelector(props);
    return (
      <button data-testid="interval-selector" type="button">
        Intervals
      </button>
    );
  },
}));
jest.mock('./priceMarketCap/PriceMarketCapSelect', () => ({
  PriceMarketCapSelect: () => null,
}));

const BASE_PROPS: ComponentProps<typeof TradingViewChartControls> = {
  activeChartType: undefined,
  activeIndicatorValues: new Set(),
  calendarAvailableTimeRange: undefined,
  chartSettingsTitle: 'Settings',
  chartStyleTitle: 'Style',
  chartTimezone: 'UTC',
  chartTypeToggleIcon: 'TradingViewCandlesOutline',
  chartTypes: [],
  fullscreenHeader: undefined,
  hasVisibleControls: true,
  hasVisibleIndicators: false,
  hasVisibleIntervalSelector: true,
  indicators: [],
  indicatorsTitle: 'Indicators',
  intervalConfig: { activeInterval: '60', intervals: [] },
  intervalControlMode: 'dialog',
  isControlsReady: true,
  isFullscreen: false,
  layoutMode: 'mobile',
  nextChartTypeLabel: 'Chart type',
  onChartTypeChange: jest.fn(),
  onChartTypeToggle: jest.fn(),
  onIndicatorPress: jest.fn(),
  onIntervalChange: jest.fn(),
  onPriceMarketCapModeChange: jest.fn(),
  onSettingsPress: jest.fn(),
  onShowIndicatorsDialog: jest.fn(),
  priceMarketCap: undefined,
  settingsEnabled: false,
  showChartTypeSelect: false,
  showChartTypeToggle: false,
  showIndicatorPopover: false,
  showPriceMarketCapSelect: false,
};

function renderChartControls(
  overrides: Partial<ComponentProps<typeof TradingViewChartControls>> = {},
) {
  const props: ComponentProps<typeof TradingViewChartControls> = {
    intervalConfig: null,
    activeChartType: undefined,
    activeIndicatorValues: new Set(),
    chartSettingsTitle: 'Settings',
    chartStyleTitle: 'Chart style',
    chartTypeToggleIcon: 'TradingViewCandlesOutline',
    chartTypes: [],
    hasVisibleControls: false,
    hasVisibleIndicators: false,
    hasVisibleIntervalSelector: false,
    indicators: [],
    indicatorsTitle: 'Indicators',
    nextChartTypeLabel: 'Next chart type',
    priceMarketCap: undefined,
    settingsEnabled: false,
    showChartTypeSelect: false,
    showChartTypeToggle: false,
    showIndicatorPopover: false,
    showPriceMarketCapSelect: false,
    isControlsReady: true,
    intervalControlMode: 'dialog',
    layoutMode: 'mobile',
    chartTimezone: 'UTC',
    isFullscreen: false,
    onIntervalChange: jest.fn(),
    onIndicatorPress: jest.fn(),
    onShowIndicatorsDialog: jest.fn(),
    onChartTypeChange: jest.fn(),
    onChartTypeToggle: jest.fn(),
    onPriceMarketCapModeChange: jest.fn(),
    onSettingsPress: jest.fn(),
    ...overrides,
  };

  return render(<TradingViewChartControls {...props} />);
}

describe('TradingView chart controls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLayoutHandlers.clear();
  });

  it('renders a chart mode select and switches to the other chart', () => {
    const handleChartSwitch = jest.fn();

    renderChartControls({
      chartMode: 'native',
      onChartSwitch: handleChartSwitch,
    });

    // The label is translated now, and this file's intl mock echoes the key.
    expect(
      screen.getByTestId('trading-view-chart-switch-trigger').textContent,
    ).toBe('market.chart_original');

    fireEvent.click(screen.getByTestId('trading-view-chart-switch-trigger'));
    expect(mockSelectTriggerPress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('chart-mode-option-native'));
    expect(handleChartSwitch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('chart-mode-option-tradingView'));

    expect(handleChartSwitch).toHaveBeenCalledTimes(1);
  });

  it('selects workspace views and returns to the current candle engine', () => {
    const onChange = mockWorkspaceSelect.onChange;
    const onChartSwitch = jest.fn();
    const { rerender } = render(
      <TradingViewChartModeSelectContext.Provider value={mockWorkspaceSelect}>
        <TradingViewChartModeSelect
          chartMode="native"
          onChartSwitch={onChartSwitch}
        />
      </TradingViewChartModeSelectContext.Provider>,
    );
    expect(
      screen.getByTestId('trading-view-chart-switch-trigger').textContent,
    ).toBe('Depth');
    fireEvent.click(screen.getByTestId('chart-mode-option-depth'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('chart-mode-option-native'));
    expect(onChange).toHaveBeenCalledWith('native');
    expect(onChartSwitch).not.toHaveBeenCalled();

    rerender(
      <TradingViewChartModeSelect
        chartMode="native"
        onChartSwitch={onChartSwitch}
      />,
    );
    expect(screen.queryByTestId('chart-mode-option-depth')).toBeNull();
  });

  it('disables switching to TradingView until its parameters are ready', () => {
    const handleChartSwitch = jest.fn();

    renderChartControls({
      chartMode: 'native',
      isChartSwitchDisabled: true,
      onChartSwitch: handleChartSwitch,
    });

    expect(
      screen.getByTestId('trading-view-chart-switch').dataset.disabled,
    ).toBe('true');

    fireEvent.click(screen.getByTestId('trading-view-chart-switch-trigger'));
    fireEvent.click(screen.getByTestId('chart-mode-option-tradingView'));

    expect(mockSelectTriggerPress).not.toHaveBeenCalled();
    expect(handleChartSwitch).not.toHaveBeenCalled();
  });

  it.each(['desktop', 'mobile'] as const)(
    'keeps recovery controls interactive while %s chart controls load',
    (layoutMode) => {
      const handleChartSwitch = jest.fn();
      const handleFullscreenToggle = jest.fn();

      renderChartControls({
        chartMode: 'tradingView',
        isControlsReady: false,
        isFullscreen: true,
        layoutMode,
        onChartSwitch: handleChartSwitch,
        onFullscreenToggle: handleFullscreenToggle,
      });

      const readyControls = screen.getByTestId(
        'trading-view-chart-ready-controls',
      );
      const chartSwitch = screen.getByTestId(
        'trading-view-chart-switch-trigger',
      );
      const fullscreenToggle = screen.getByTestId(
        'trading-view-native-fullscreen-toggle',
      );

      expect(readyControls.contains(chartSwitch)).toBe(false);
      expect(readyControls.contains(fullscreenToggle)).toBe(false);

      fireEvent.click(screen.getByTestId('chart-mode-option-native'));
      fireEvent.click(fullscreenToggle);

      expect(handleChartSwitch).toHaveBeenCalledTimes(1);
      expect(handleFullscreenToggle).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps fullscreen identity and exit outside the scrollable mobile tools', () => {
    const handleFullscreenToggle = jest.fn();
    const { rerender } = render(
      <TradingViewChartControls
        {...BASE_PROPS}
        fullscreenHeader={<span>Long token name</span>}
        isFullscreen
        onFullscreenToggle={handleFullscreenToggle}
      />,
    );
    const toolbar = screen.getByTestId(
      'trading-view-mobile-fullscreen-toolbar',
    );
    const exit = screen.getByTestId('trading-view-native-fullscreen-toggle');
    expect(toolbar.contains(screen.getByTestId('interval-selector'))).toBe(
      true,
    );
    expect(toolbar.contains(screen.getByText('Long token name'))).toBe(false);
    expect(toolbar.contains(exit)).toBe(false);
    fireEvent.click(exit);
    expect(handleFullscreenToggle).toHaveBeenCalledTimes(1);

    rerender(
      <TradingViewChartControls
        {...BASE_PROPS}
        fullscreenHeader={<span>Long token name</span>}
        onFullscreenToggle={handleFullscreenToggle}
      />,
    );
    expect(screen.queryByText('Long token name')).toBeNull();
    expect(
      screen.queryByTestId('trading-view-mobile-fullscreen-toolbar'),
    ).toBeNull();
  });

  it('extends only the mobile fullscreen row into a clear trailing inset', () => {
    const { rerender } = render(
      <TradingViewChartControls
        {...BASE_PROPS}
        fullscreenHeader={<span>Token</span>}
        isFullscreen
        clearTrailingInset={62}
        onFullscreenToggle={jest.fn()}
      />,
    );
    const row = () => screen.getByTestId('trading-view-chart-controls');
    // The exit control at the row's end moves with the indicator rail.
    expect(row().getAttribute('data-mr')).toBe('-62');

    rerender(
      <TradingViewChartControls
        {...BASE_PROPS}
        clearTrailingInset={62}
        onFullscreenToggle={jest.fn()}
      />,
    );
    expect(row().hasAttribute('data-mr')).toBe(false);
  });

  it('widens regular mobile interval preferences once the interval area fits six', () => {
    render(<TradingViewChartControls {...BASE_PROPS} />);
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({ wideMobileLayout: false }),
    );

    const layoutIntervalArea = (width: number) => {
      const handler = mockLayoutHandlers.get(
        'trading-view-chart-interval-area',
      );
      expect(handler).toBeDefined();
      act(() => {
        handler?.({ nativeEvent: { layout: { width } } });
      });
    };

    // A tablet column leaves room beside the trailing tools.
    layoutIntervalArea(480);
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compactMobileLayout: false,
        wideMobileLayout: true,
      }),
    );

    // A phone-width toolbar keeps the regular four slots.
    layoutIntervalArea(336);
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({ wideMobileLayout: false }),
    );
  });

  it('keeps compact and desktop interval limits independent of the interval area width', () => {
    const { rerender } = render(
      <TradingViewChartControls {...BASE_PROPS} compactMobileLayout />,
    );
    expect(mockLayoutHandlers.has('trading-view-chart-interval-area')).toBe(
      false,
    );
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compactMobileLayout: true,
        wideMobileLayout: false,
      }),
    );

    rerender(<TradingViewChartControls {...BASE_PROPS} />);
    act(() => {
      mockLayoutHandlers.get('trading-view-chart-interval-area')?.({
        nativeEvent: { layout: { width: 480 } },
      });
    });
    rerender(
      <TradingViewChartControls
        {...BASE_PROPS}
        intervalControlMode="popover"
        layoutMode="desktop"
      />,
    );
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({ wideMobileLayout: false }),
    );
  });

  it('uses text-only active intervals in compact mode', () => {
    const { rerender } = render(<TradingViewChartControls {...BASE_PROPS} />);

    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compactMobileLayout: false,
        fullWidth: false,
        showActiveBackground: true,
      }),
    );

    rerender(<TradingViewChartControls {...BASE_PROPS} compactMobileLayout />);
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compactMobileLayout: true,
        fullWidth: true,
        showActiveBackground: false,
      }),
    );
    expect(
      screen
        .getByTestId('trading-view-chart-ready-controls')
        .getAttribute('data-gap'),
    ).toBe('$0');
  });
  it('keeps the original height while filling compact charts without a close control', () => {
    const view = render(
      <TradingViewChartControls {...BASE_PROPS} compactMobileLayout />,
    );

    expect(view.container.firstElementChild?.getAttribute('data-pt')).toBe(
      '$1.5',
    );
    expect(view.container.firstElementChild?.getAttribute('data-pb')).toBe(
      '$0.5',
    );
    expect(
      view.container.firstElementChild?.getAttribute('data-min-height'),
    ).toBeNull();
    expect(
      view.container.firstElementChild?.getAttribute('data-justify-content'),
    ).toBeNull();
    expect(
      view.queryByTestId('trading-view-compact-chart-controls-row'),
    ).toBeNull();
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compactMobileLayout: true,
        fullWidth: true,
      }),
    );
    expect(
      view.container.firstElementChild?.getAttribute(
        'data-border-bottom-width',
      ),
    ).toBe('0.5');
    expect(
      view.container.firstElementChild?.getAttribute(
        'data-border-bottom-color',
      ),
    ).toBe('$borderSubdued');

    view.rerender(<TradingViewChartControls {...BASE_PROPS} />);
    expect(view.container.firstElementChild?.getAttribute('data-py')).toBe(
      '$2',
    );
    expect(
      view.container.firstElementChild?.getAttribute(
        'data-border-bottom-width',
      ),
    ).toBe('0');
  });
  it('lets compact intervals fill the space beside the close action', () => {
    const handleClose = jest.fn();
    const { container, getByTestId } = render(
      <TradingViewChartControls
        {...BASE_PROPS}
        compactMobileLayout
        rightControl={<span>Chevron</span>}
        rightControlLabel="Close chart"
        onRightControlPress={handleClose}
      />,
    );

    expect(container.firstElementChild?.getAttribute('data-py')).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-pt')).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-pb')).toBeNull();
    expect(container.firstElementChild?.getAttribute('data-min-height')).toBe(
      '42',
    );
    expect(
      container.firstElementChild?.getAttribute('data-justify-content'),
    ).toBe('center');
    expect(
      getByTestId('trading-view-compact-chart-controls-row').getAttribute(
        'data-translate-y',
      ),
    ).toBe('2');
    fireEvent.click(getByTestId('interval-selector'));
    expect(handleClose).not.toHaveBeenCalled();
    expect(mockTradingViewNativeIntervalSelector).toHaveBeenLastCalledWith(
      expect.objectContaining({ fullWidth: true }),
    );
    expect(
      getByTestId('trading-view-chart-ready-controls').getAttribute('data-gap'),
    ).toBe('$0');
    expect(
      getByTestId('trading-view-chart-ready-controls').getAttribute(
        'data-flex',
      ),
    ).toBe('1');
    expect(
      getByTestId('trading-view-chart-ready-controls').getAttribute(
        'data-flex-shrink',
      ),
    ).toBe('1');
    expect(
      getByTestId('interval-selector').parentElement?.getAttribute('data-flex'),
    ).toBe('1');
    expect(
      getByTestId('interval-selector').parentElement?.getAttribute(
        'data-flex-shrink',
      ),
    ).toBe('1');

    const closeArea = getByTestId('trading-view-native-chart-close');
    const closeDivider = getByTestId('trading-view-native-chart-close-divider');
    expect(closeDivider.nextElementSibling).toBe(closeArea);
    expect(closeDivider.getAttribute('data-height')).toBe('$4');
    expect(closeDivider.getAttribute('data-width')).toBe('$px');
    expect(closeDivider.getAttribute('data-bg')).toBe('$borderSubdued');
    expect(closeDivider.getAttribute('data-flex-shrink')).toBe('0');
    expect(closeArea.getAttribute('aria-label')).toBe('Close chart');
    expect(closeArea.getAttribute('data-flex')).toBeNull();
    expect(closeArea.getAttribute('data-align-self')).toBe('stretch');
    expect(closeArea.getAttribute('data-pl')).toBe('$2');
    expect(closeArea.getAttribute('data-pr')).toBe('$2');
    fireEvent.click(closeArea);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('shows host chart tools after the indicators in the desktop row only', () => {
    const { unmount } = render(
      <TradingViewDesktopChartToolsContext.Provider value={HOST_CHART_TOOLS}>
        <TradingViewChartControls
          {...BASE_PROPS}
          layoutMode="desktop"
          hasVisibleIndicators
          settingsEnabled
        />
      </TradingViewDesktopChartToolsContext.Provider>,
    );

    const tools = screen.getByTestId('host-chart-tools');
    expect(
      screen.getByTestId('trading-view-chart-ready-controls').contains(tools),
    ).toBe(true);
    expect(
      Array.from(tools.parentElement?.children ?? []).map((item) =>
        item.getAttribute('data-testid'),
      ),
    ).toEqual([
      'trading-view-native-indicators-trigger',
      'host-chart-tools',
      'trading-view-native-chart-settings-trigger',
    ]);
    unmount();

    render(
      <TradingViewDesktopChartToolsContext.Provider value={HOST_CHART_TOOLS}>
        <TradingViewChartControls {...BASE_PROPS} layoutMode="mobile" />
      </TradingViewDesktopChartToolsContext.Provider>,
    );
    expect(screen.queryByTestId('host-chart-tools')).toBeNull();
  });

  it('puts the edge arrows on the part of the desktop row that scrolls', () => {
    const desktopProps: ComponentProps<typeof TradingViewChartControls> = {
      ...BASE_PROPS,
      chartMode: 'native',
      layoutMode: 'desktop',
      onChartSwitch: jest.fn(),
      onFullscreenToggle: jest.fn(),
    };
    const { unmount } = render(<TradingViewChartControls {...desktopProps} />);

    // The intervals and tools scroll; the trailing controls stay in view.
    const toolGroup = screen.getByTestId('trading-view-desktop-tool-group');
    expect(toolGroup.getAttribute('data-edge-arrows')).toBe('true');
    expect(
      screen
        .getByTestId('trading-view-desktop-toolbar')
        .getAttribute('data-edge-arrows'),
    ).toBeNull();
    expect(toolGroup.contains(screen.getByTestId('interval-selector'))).toBe(
      true,
    );
    expect(
      toolGroup.contains(
        screen.getByTestId('trading-view-chart-switch-trigger'),
      ),
    ).toBe(false);
    expect(
      toolGroup.contains(
        screen.getByTestId('trading-view-native-fullscreen-toggle'),
      ),
    ).toBe(false);
    unmount();

    // A host toolbar makes the whole row scroll instead.
    render(
      <TradingViewDesktopToolbarContext.Provider value={HOST_CHART_TOOLS}>
        <TradingViewChartControls {...desktopProps} />
      </TradingViewDesktopToolbarContext.Provider>,
    );
    const toolbar = screen.getByTestId('trading-view-desktop-toolbar');
    expect(toolbar.getAttribute('data-edge-arrows')).toBe('true');
    expect(
      screen
        .getByTestId('trading-view-desktop-tool-group')
        .getAttribute('data-edge-arrows'),
    ).toBeNull();
    expect(
      toolbar.contains(screen.getByTestId('trading-view-chart-switch-trigger')),
    ).toBe(true);
    expect(toolbar.contains(screen.getByTestId('host-chart-tools'))).toBe(true);
  });

  it('keeps a desktop row that only has host chart tools', () => {
    renderChartControls({ layoutMode: 'desktop' });
    expect(screen.queryByTestId('trading-view-chart-controls')).toBeNull();

    render(
      <TradingViewDesktopChartToolsContext.Provider value={HOST_CHART_TOOLS}>
        <TradingViewChartControls
          {...BASE_PROPS}
          layoutMode="desktop"
          hasVisibleControls={false}
          hasVisibleIntervalSelector={false}
        />
      </TradingViewDesktopChartToolsContext.Provider>,
    );
    expect(screen.getByTestId('host-chart-tools')).toBeTruthy();
  });
});

const renderInHostHeader = (actions: ReactNode) => (
  <div data-testid="host-header">{actions}</div>
);
const renderNoHostHeaderActions = () => null;
const mockRenderInHostHeader = jest.fn(renderInHostHeader);

describe('view actions in a host header', () => {
  const TRAILING_CONTROLS = (
    <>
      <button data-testid="host-floating-window" type="button">
        Floating window
      </button>
      <button data-testid="host-split-layout" type="button">
        Split layout
      </button>
    </>
  );
  const DESKTOP_PROPS: ComponentProps<typeof TradingViewChartControls> = {
    ...BASE_PROPS,
    chartMode: 'native',
    layoutMode: 'desktop',
    onChartSwitch: jest.fn(),
    onFullscreenToggle: jest.fn(),
    trailingControl: TRAILING_CONTROLS,
  };
  // The row's separators, drawn by the mocked Stack at this height.
  const countSeparators = () =>
    screen
      .getByTestId('trading-view-desktop-toolbar')
      .querySelectorAll('[data-height="$6"]').length;

  it('moves the expand toggle and the trailing controls into the header, in the row order', () => {
    const { unmount } = render(<TradingViewChartControls {...DESKTOP_PROPS} />);
    // Without a host they end the row after the chart switch.
    const toolbar = screen.getByTestId('trading-view-desktop-toolbar');
    expect(
      toolbar.contains(
        screen.getByTestId('trading-view-native-fullscreen-toggle'),
      ),
    ).toBe(true);
    expect(toolbar.contains(screen.getByTestId('host-split-layout'))).toBe(
      true,
    );
    expect(countSeparators()).toBe(1);
    unmount();

    render(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={renderInHostHeader}
      >
        <TradingViewChartControls {...DESKTOP_PROPS} />
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    const header = screen.getByTestId('host-header');
    const actions = [
      'trading-view-native-fullscreen-toggle',
      'host-floating-window',
      'host-split-layout',
    ].map((testID) => screen.getByTestId(testID));
    actions.forEach((action) => {
      expect(header.contains(action)).toBe(true);
      expect(
        screen.getByTestId('trading-view-desktop-toolbar').contains(action),
      ).toBe(false);
    });
    expect(
      Array.from(header.querySelectorAll('button')).map((item) =>
        item.getAttribute('data-testid'),
      ),
    ).toEqual([
      'trading-view-native-fullscreen-toggle',
      'host-floating-window',
      'host-split-layout',
    ]);
    // The chart switch stays and ends the row without a separator after it.
    expect(
      screen
        .getByTestId('trading-view-desktop-toolbar')
        .contains(screen.getByTestId('trading-view-chart-switch-trigger')),
    ).toBe(true);
    expect(countSeparators()).toBe(0);
  });

  it('matches the header actions and leaves room outside the trailing switch hover background', () => {
    const controls = (
      <TradingViewChartControls
        {...DESKTOP_PROPS}
        trailingControl={
          <TradingViewNativeMultiChartLayoutSelect
            preset="1"
            sync={{
              symbol: false,
              interval: false,
              crosshair: false,
              time: false,
              dateRange: false,
            }}
            onChange={jest.fn()}
            onSyncChange={jest.fn()}
          />
        }
      />
    );
    const { rerender } = render(controls);
    const rightInset = () =>
      screen.getByTestId('trading-view-chart-controls').getAttribute('data-pr');
    const switchPadding = () =>
      screen
        .getByTestId('trading-view-chart-switch-trigger')
        .getAttribute('data-pr');
    expect(rightInset()).toBe('$4');
    expect(switchPadding()).toBe('$3');
    rerender(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={renderInHostHeader}
      >
        {controls}
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    expect(rightInset()).toBe('$1.5');
    expect(switchPadding()).toBe('$1.5');
    const expand = screen.getByTestId('trading-view-native-fullscreen-toggle');
    const layout = screen.getByTestId(
      'trading-view-multi-chart-layout-trigger',
    );
    expect(layout.tagName).toBe('BUTTON');
    expect(layout.dataset.hotKey).toBe('true');
    expect(layout.dataset.iconSize).toBe(expand.dataset.iconSize);
    expect(layout.dataset.hoverBg).toBe(expand.dataset.hoverBg);
  });

  it('still expands from the header', () => {
    const handleFullscreenToggle = jest.fn();
    render(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={renderInHostHeader}
      >
        <TradingViewChartControls
          {...DESKTOP_PROPS}
          onFullscreenToggle={handleFullscreenToggle}
        />
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    fireEvent.click(
      screen.getByTestId('trading-view-native-fullscreen-toggle'),
    );
    expect(handleFullscreenToggle).toHaveBeenCalledTimes(1);
  });

  it('shows nothing of them while the header hides them', () => {
    render(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={renderNoHostHeaderActions}
      >
        <TradingViewChartControls {...DESKTOP_PROPS} />
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    expect(
      screen.queryByTestId('trading-view-native-fullscreen-toggle'),
    ).toBeNull();
    expect(screen.queryByTestId('host-floating-window')).toBeNull();
    expect(
      screen.getByTestId('trading-view-chart-switch-trigger'),
    ).toBeTruthy();
  });

  it('keeps the header actions when the row has nothing else to show', () => {
    render(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={renderInHostHeader}
      >
        <TradingViewChartControls
          {...BASE_PROPS}
          layoutMode="desktop"
          hasVisibleControls={false}
          hasVisibleIntervalSelector={false}
          onFullscreenToggle={jest.fn()}
        />
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    expect(screen.queryByTestId('trading-view-chart-controls')).toBeNull();
    expect(
      screen
        .getByTestId('host-header')
        .contains(screen.getByTestId('trading-view-native-fullscreen-toggle')),
    ).toBe(true);
  });

  it('leaves the mobile row as it is', () => {
    mockRenderInHostHeader.mockClear();
    render(
      <TradingViewDesktopHeaderActionsContext.Provider
        value={mockRenderInHostHeader}
      >
        <TradingViewChartControls
          {...BASE_PROPS}
          layoutMode="mobile"
          onFullscreenToggle={jest.fn()}
        />
      </TradingViewDesktopHeaderActionsContext.Provider>,
    );
    expect(mockRenderInHostHeader).not.toHaveBeenCalled();
    expect(screen.queryByTestId('host-header')).toBeNull();
    expect(
      screen
        .getByTestId('trading-view-chart-controls')
        .contains(screen.getByTestId('trading-view-native-fullscreen-toggle')),
    ).toBe(true);
  });
});
