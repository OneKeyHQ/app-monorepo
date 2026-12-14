/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  type ITradingViewNativeChartSettings,
  type ITradingViewNativeChartTypePreference,
  createTradingViewNativeChartSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import { TradingViewMobileChartSettingsDialogContent } from './TradingViewMobileChartSettingsDialogContent';

type IChartSettingsUpdater = (
  settings: ITradingViewNativeChartSettings,
) => ITradingViewNativeChartSettings;
type ISelectProps = {
  testID?: string;
  value?: ITradingViewNativeChartTypePreference;
  items?: Array<{
    value: ITradingViewNativeChartTypePreference;
    label: string;
  }>;
  onChange?: (value: ITradingViewNativeChartTypePreference) => void;
};
type IChartModeSelectProps = {
  chartMode: 'native' | 'tradingView';
  isDisabled?: boolean;
  onChartSwitch: () => void;
};

const mockSelect = jest.fn<null, [ISelectProps]>(() => null);
const mockChartModeSelect = jest.fn<null, [IChartModeSelectProps]>(() => null);
type ISwitchProps = {
  testID?: string;
  accessibilityLabel?: string;
  value?: boolean;
  onChange?: (value: boolean) => void;
};

const mockSwitch = jest.fn<null, [ISwitchProps]>(() => null);
const mockDialogClose = jest.fn<Promise<void>, []>(() => Promise.resolve());
const mockSetSettings = jest.fn<Promise<void>, [IChartSettingsUpdater]>();
let mockSettings = createTradingViewNativeChartSettings();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const View = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );

  return {
    ESwitchSize: { small: 'small' },
    Icon: () => null,
    Select: (props: ISelectProps) => mockSelect(props),
    SizableText: View,
    Switch: (props: ISwitchProps) => mockSwitch(props),
    XStack: View,
    YStack: View,
    useDialogInstance: () => ({ close: mockDialogClose }),
  };
});

jest.mock('../TradingViewChartControls', () => ({
  TradingViewChartModeSelect: (props: IChartModeSelectProps) =>
    mockChartModeSelect(props),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketTradingViewChartSettingsPersistAtom: () => [
    mockSettings,
    mockSetSettings,
  ],
}));

describe('TradingViewMobileChartSettingsDialogContent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettings = createTradingViewNativeChartSettings();
    mockSetSettings.mockImplementation((update) => {
      mockSettings = update(mockSettings);
      return Promise.resolve();
    });
  });

  it('shows and persists the chart type preference', () => {
    render(
      <TradingViewMobileChartSettingsDialogContent
        onOpenSettings={jest.fn()}
      />,
    );

    const chartStyleProps = mockSelect.mock.calls[0][0];
    expect(chartStyleProps.testID).toBe(
      'trading-view-native-chart-settings-dialog-chart-style-select',
    );
    expect(chartStyleProps.value).toBe('auto');
    expect(chartStyleProps.items?.map((item) => item.value)).toEqual([
      'auto',
      'candlestick',
      'heikinAshi',
      'bars',
      'line',
      'area',
    ]);

    act(() => {
      chartStyleProps.onChange?.('line');
    });

    expect(mockSetSettings).toHaveBeenCalledTimes(1);
    expect(mockSettings.chartType).toBe('line');
  });

  it('lists Prev close only when the chart opts in', () => {
    const renderedOptions = () => [
      ...new Set(mockSwitch.mock.calls.map(([props]) => props.testID)),
    ];

    const { unmount } = render(
      <TradingViewMobileChartSettingsDialogContent
        onOpenSettings={jest.fn()}
      />,
    );
    expect(renderedOptions()).toEqual([
      'trading-view-native-chart-settings-dialog-option-yAxis',
    ]);
    unmount();
    mockSwitch.mockClear();

    render(
      <TradingViewMobileChartSettingsDialogContent
        onOpenSettings={jest.fn()}
        showPreviousClose
      />,
    );
    expect(renderedOptions()).toEqual([
      'trading-view-native-chart-settings-dialog-option-yAxis',
      'trading-view-native-chart-settings-dialog-option-previousClose',
    ]);
  });

  it('toggles quick settings with switches', () => {
    render(
      <TradingViewMobileChartSettingsDialogContent
        onOpenSettings={jest.fn()}
      />,
    );

    const yAxisProps = mockSwitch.mock.calls.find(
      ([props]) =>
        props.testID ===
        'trading-view-native-chart-settings-dialog-option-yAxis',
    )?.[0];
    expect(yAxisProps?.value).toBe(true);
    expect(yAxisProps?.accessibilityLabel).toBe(
      'market.chart_settings__y_axis',
    );

    act(() => {
      yAxisProps?.onChange?.(false);
    });

    expect(mockSetSettings).toHaveBeenCalledTimes(1);
    expect(mockSettings.options.yAxis).toBe(false);
  });

  it('shows the chart source switch and closes before switching', async () => {
    const handleChartSwitch = jest.fn();

    render(
      <TradingViewMobileChartSettingsDialogContent
        chartMode="native"
        isChartSwitchDisabled
        onChartSwitch={handleChartSwitch}
        onOpenSettings={jest.fn()}
      />,
    );

    const chartModeProps = mockChartModeSelect.mock.calls[0][0];
    expect(chartModeProps).toEqual(
      expect.objectContaining({
        chartMode: 'native',
        isDisabled: true,
      }),
    );

    await act(async () => {
      chartModeProps.onChartSwitch();
    });

    expect(mockDialogClose).toHaveBeenCalledTimes(1);
    expect(handleChartSwitch).toHaveBeenCalledTimes(1);
  });

  it('allows switching away from an unready TradingView without chart settings', async () => {
    const onChartSwitch = jest.fn();
    render(
      <TradingViewMobileChartSettingsDialogContent
        chartMode="tradingView"
        onChartSwitch={onChartSwitch}
      />,
    );
    expect(screen.queryByText(ETranslations.market_chart_settings)).toBeNull();
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockSwitch).not.toHaveBeenCalled();
    const chartModeProps = mockChartModeSelect.mock.calls[0][0];
    expect(chartModeProps.isDisabled).toBe(false);
    await act(async () => {
      chartModeProps.onChartSwitch();
    });
    expect(mockDialogClose).toHaveBeenCalledTimes(1);
    expect(onChartSwitch).toHaveBeenCalledTimes(1);
    expect(mockDialogClose.mock.invocationCallOrder[0]).toBeLessThan(
      onChartSwitch.mock.invocationCallOrder[0],
    );
  });

  it('hides native-only quick settings in TradingView mode', () => {
    render(
      <TradingViewMobileChartSettingsDialogContent
        chartMode="tradingView"
        onChartSwitch={jest.fn()}
        onOpenSettings={jest.fn()}
      />,
    );

    expect(mockChartModeSelect).toHaveBeenCalledWith(
      expect.objectContaining({ chartMode: 'tradingView' }),
    );
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it('lists the host page rows', () => {
    render(
      <TradingViewMobileChartSettingsDialogContent
        chartMode="tradingView"
        onChartSwitch={jest.fn()}
        hostRows={<span>host rows</span>}
      />,
    );

    expect(screen.getByText('host rows')).toBeTruthy();
  });
});
