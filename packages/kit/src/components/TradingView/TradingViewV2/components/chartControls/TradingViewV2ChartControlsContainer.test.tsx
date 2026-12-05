/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { render } from '@testing-library/react';

import { TradingViewMobileChartSettingsHostContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewMobileChartSettingsHostContext';

import { TradingViewV2ChartControlsContainer } from './TradingViewV2ChartControlsContainer';

type IMobileSettingsProps = {
  chartMode: 'tradingView';
  hostRows?: ReactNode;
  onChartSwitch?: () => void;
  onOpenSettings: () => void;
};

const HOST_SETTINGS = { pageGroups: <div />, dialogRows: <div /> };

function HostSettingsProvider({ children }: { children: ReactNode }) {
  return (
    <TradingViewMobileChartSettingsHostContext.Provider value={HOST_SETTINGS}>
      {children}
    </TradingViewMobileChartSettingsHostContext.Provider>
  );
}

type IDialogConfig = {
  renderContent: ReactElement<Record<string, unknown>>;
  testID?: string;
};

const mockDialogShow = jest.fn<void, [IDialogConfig]>();
const mockShowTradingViewChartSettingsDialog = jest.fn<void, []>();
const mockTradingViewChartControls = jest.fn<null, [Record<string, unknown>]>(
  () => null,
);

jest.mock('@onekeyhq/components', () => ({
  IconButton: () => null,
  Dialog: {
    show: (config: IDialogConfig) => mockDialogShow(config),
  },
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
  () => ({
    IndicatorListDialogContent: () => null,
    TradingViewChartControls: (props: Record<string, unknown>) =>
      mockTradingViewChartControls(props),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings',
  () => ({
    ChartSettingsDialogContent: () => null,
    showTradingViewChartSettingsDialog: () =>
      mockShowTradingViewChartSettingsDialog(),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewMobileChartSettingsDialogContent',
  () => ({
    TradingViewMobileChartSettingsDialogContent: () => null,
  }),
);

jest.mock('../indicatorControls/hooks/useNativeIndicatorActiveValues', () => ({
  canToggleTradingViewNativeIndicatorOn: () => true,
}));

const mockShowIndicatorsDialog = jest.fn<void, []>();

jest.mock('../indicatorControls/hooks/useShowNativeIndicatorsDialog', () => ({
  useShowNativeIndicatorsDialog: () => mockShowIndicatorsDialog,
}));

let mockNativeChartControlsOverrides: Record<string, unknown> = {};

jest.mock('./hooks/useNativeChartControls', () => ({
  useNativeChartControls: () => ({
    activeChartType: 1,
    activeIndicatorValues: new Set(),
    chartSettingsTitle: 'Chart settings',
    chartStyleTitle: 'Chart style',
    chartTypeToggleIcon: 'TradingViewCandlesOutline',
    chartTypes: [],
    hasVisibleControls: true,
    hasVisibleIndicators: false,
    hasVisibleIntervalSelector: true,
    indicators: [],
    indicatorsTitle: 'Indicators',
    nextChartType: undefined,
    nextChartTypeLabel: 'Chart type',
    priceMarketCap: undefined,
    priceMarketCapSettings: undefined,
    priceScale: undefined,
    resetLayout: jest.fn(),
    settingsEnabled: true,
    showChartTypeSelect: false,
    showChartTypeToggle: false,
    showIndicatorPopover: false,
    showPriceMarketCapSelect: false,
    ...mockNativeChartControlsOverrides,
  }),
}));

function renderControls({
  enableNativeChartSettings = true,
  layoutMode = 'mobile',
  onChartSwitch,
  onControlInteraction,
  onOpenChartSettings,
  isControlsReady = true,
  wrapper,
}: {
  enableNativeChartSettings?: boolean;
  layoutMode?: 'mobile' | 'desktop';
  onChartSwitch?: () => void;
  onControlInteraction?: () => void;
  onOpenChartSettings?: () => void;
  isControlsReady?: boolean;
  wrapper?: typeof HostSettingsProvider;
}) {
  return render(
    <TradingViewV2ChartControlsContainer
      enableNativeChartSettings={enableNativeChartSettings}
      isControlsReady={isControlsReady}
      intervalConfig={{ activeInterval: '60', intervals: [] }}
      nativeChartControlsConfig={null}
      nativeIndicatorState={{
        activeIndicatorValues: new Set(),
        getActiveIndicatorValues: () => new Set(),
        isInitialized: true,
        sourceIndicators: [],
        updateActiveIndicatorValue: jest.fn(),
      }}
      layoutMode={layoutMode}
      chartTimezone="UTC"
      onChartSwitch={onChartSwitch}
      onControlInteraction={onControlInteraction}
      onOpenChartSettings={onOpenChartSettings}
      onIntervalChange={jest.fn()}
      onIndicatorSelect={jest.fn()}
      onChartTypeChange={jest.fn()}
      onResetLayout={jest.fn()}
      onPriceScaleModeChange={jest.fn()}
      onPriceMarketCapModeChange={jest.fn()}
    />,
    { wrapper },
  );
}

describe('TradingViewV2ChartControlsContainer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNativeChartControlsOverrides = {};
  });

  it('keeps a settings recovery action when the chart never becomes ready', () => {
    const onChartSwitch = jest.fn();
    const onOpenChartSettings = jest.fn();
    renderControls({
      isControlsReady: false,
      onChartSwitch,
      onOpenChartSettings,
    });

    const controls = mockTradingViewChartControls.mock.calls.at(-1)?.[0];
    expect(controls?.isControlsReady).toBe(false);
    const recovery = controls?.rightControl as ReactElement<{
      onPress: () => void;
      icon: string;
    }>;
    expect(recovery).toBeTruthy();
    expect(recovery.props.icon).toBe('SliderHorOutline');
    recovery.props.onPress();

    const content = mockDialogShow.mock.calls.at(-1)?.[0].renderContent;
    expect(content?.props.onOpenSettings).toBeUndefined();
    expect(content?.props.tradingViewChartStyle).toBeUndefined();
    (content?.props.onChartSwitch as () => void)();
    expect(onChartSwitch).toHaveBeenCalledTimes(1);
    expect(onOpenChartSettings).not.toHaveBeenCalled();
  });

  it.each([
    { isControlsReady: true },
    { isControlsReady: false, layoutMode: 'desktop' as const },
    { isControlsReady: false, enableNativeChartSettings: false },
  ])(
    'does not add a recovery control outside the mobile unready state: %j',
    (options) => {
      renderControls({ onChartSwitch: jest.fn(), ...options });
      expect(
        mockTradingViewChartControls.mock.calls.at(-1)?.[0].rightControl,
      ).toBeUndefined();
    },
  );

  it.each<{
    enableNativeChartSettings: boolean;
    layoutMode: 'desktop' | 'mobile';
    expectedVisible: boolean;
  }>([
    {
      enableNativeChartSettings: true,
      layoutMode: 'mobile',
      expectedVisible: false,
    },
    {
      enableNativeChartSettings: false,
      layoutMode: 'mobile',
      expectedVisible: true,
    },
    {
      enableNativeChartSettings: true,
      layoutMode: 'desktop',
      expectedVisible: true,
    },
  ])(
    'shows chart style and indicator controls on $layoutMode with native settings $enableNativeChartSettings: $expectedVisible',
    ({ enableNativeChartSettings, layoutMode, expectedVisible }) => {
      mockNativeChartControlsOverrides = {
        hasVisibleIndicators: true,
        showChartTypeSelect: true,
        showChartTypeToggle: true,
      };
      renderControls({ enableNativeChartSettings, layoutMode });

      expect(mockTradingViewChartControls.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          hasVisibleIndicators: expectedVisible,
          showChartTypeSelect: expectedVisible,
          showChartTypeToggle: expectedVisible,
        }),
      );
    },
  );

  it.each<{
    enableNativeChartSettings: boolean;
    layoutMode: 'desktop' | 'mobile';
  }>([
    { enableNativeChartSettings: false, layoutMode: 'desktop' },
    { enableNativeChartSettings: true, layoutMode: 'desktop' },
    { enableNativeChartSettings: false, layoutMode: 'mobile' },
    { enableNativeChartSettings: true, layoutMode: 'mobile' },
  ])(
    'opens built-in $layoutMode chart settings when native settings are enabled: $enableNativeChartSettings',
    ({ enableNativeChartSettings, layoutMode }) => {
      const onControlInteraction = jest.fn();
      const onOpenChartSettings = jest.fn();
      renderControls({
        enableNativeChartSettings,
        layoutMode,
        onChartSwitch: layoutMode === 'desktop' ? jest.fn() : undefined,
        onControlInteraction,
        onOpenChartSettings,
      });

      const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
        onSettingsPress: () => void;
      };
      controlsProps.onSettingsPress();

      expect(onControlInteraction).toHaveBeenCalledTimes(1);
      expect(onOpenChartSettings).toHaveBeenCalledTimes(1);
      expect(onControlInteraction.mock.invocationCallOrder[0]).toBeLessThan(
        onOpenChartSettings.mock.invocationCallOrder[0],
      );
      expect(mockDialogShow).not.toHaveBeenCalled();
      expect(mockShowTradingViewChartSettingsDialog).not.toHaveBeenCalled();
    },
  );

  it('opens built-in settings from the mobile dialog while keeping the chart switch', () => {
    const onChartSwitch = jest.fn();
    const onOpenChartSettings = jest.fn();
    renderControls({ onChartSwitch, onOpenChartSettings });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onSettingsPress: () => void;
    };
    controlsProps.onSettingsPress();

    expect(onOpenChartSettings).not.toHaveBeenCalled();
    const settingsProps = mockDialogShow.mock.calls[0][0].renderContent
      .props as IMobileSettingsProps;
    expect(settingsProps.onChartSwitch).toBe(onChartSwitch);
    settingsProps.onOpenSettings();

    expect(onOpenChartSettings).toHaveBeenCalledTimes(1);
    expect(mockShowTradingViewChartSettingsDialog).not.toHaveBeenCalled();
  });

  it('opens mobile settings with the TradingView source switch', () => {
    const handleChartSwitch = jest.fn();
    renderControls({ onChartSwitch: handleChartSwitch });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onSettingsPress: () => void;
    };
    controlsProps.onSettingsPress();

    expect(mockDialogShow).toHaveBeenCalledWith(
      expect.objectContaining({
        testID: 'trading-view-native-chart-settings-quick-dialog',
      }),
    );
    const settingsProps = mockDialogShow.mock.calls[0][0].renderContent
      .props as IMobileSettingsProps;
    expect(settingsProps).toEqual(
      expect.objectContaining({
        chartMode: 'tradingView',
        onChartSwitch: handleChartSwitch,
      }),
    );
    settingsProps.onOpenSettings();
    expect(mockShowTradingViewChartSettingsDialog).toHaveBeenCalledTimes(1);
  });

  it('lists the host page rows in the mobile settings dialog', () => {
    renderControls({ onChartSwitch: jest.fn(), wrapper: HostSettingsProvider });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onSettingsPress: () => void;
    };
    controlsProps.onSettingsPress();

    const settingsProps = mockDialogShow.mock.calls[0][0].renderContent
      .props as IMobileSettingsProps;
    expect(settingsProps.hostRows).toBe(HOST_SETTINGS.dialogRows);
  });

  it('moves mobile chart style options into the settings dialog', () => {
    const chartTypes = [
      { value: 1, label: 'Candles', id: 'candle' },
      { value: 2, label: 'Line', id: 'line' },
    ];
    mockNativeChartControlsOverrides = { chartTypes };
    const onOpenChartSettings = jest.fn();
    renderControls({ onOpenChartSettings });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onSettingsPress: () => void;
    };
    controlsProps.onSettingsPress();

    expect(onOpenChartSettings).not.toHaveBeenCalled();
    const settingsProps = mockDialogShow.mock.calls[0][0].renderContent
      .props as IMobileSettingsProps & {
      tradingViewChartStyle?: {
        activeChartType?: number;
        chartTypes: unknown[];
      };
    };
    expect(settingsProps.tradingViewChartStyle).toEqual(
      expect.objectContaining({ activeChartType: 1, chartTypes }),
    );
  });

  it('opens the shared indicators dialog from the header trigger', () => {
    renderControls({ layoutMode: 'desktop' });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onShowIndicatorsDialog: () => void;
    };
    controlsProps.onShowIndicatorsDialog();

    expect(mockShowIndicatorsDialog).toHaveBeenCalledTimes(1);
  });

  it('keeps desktop settings on the full settings dialog', () => {
    renderControls({ layoutMode: 'desktop', onChartSwitch: jest.fn() });

    const controlsProps = mockTradingViewChartControls.mock.calls[0][0] as {
      onSettingsPress: () => void;
    };
    controlsProps.onSettingsPress();

    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockShowTradingViewChartSettingsDialog).toHaveBeenCalledTimes(1);
  });
});
