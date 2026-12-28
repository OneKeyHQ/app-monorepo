/**
 * @jest-environment jsdom
 */
// cspell:ignore MACD

import type { ReactElement, ReactNode, SetStateAction } from 'react';
import {
  Children,
  Suspense,
  isValidElement,
  startTransition,
  use,
  useState,
} from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { AppPagerPageContext } from '@onekeyhq/kit/src/components/AppPager/context';
import { getMarketDetailTradingViewNativeSource } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/getMarketDetailTradingViewNativeSource';
import { perpsTradingViewIndicatorSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import * as wrapAtomPro from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import {
  type ITradingViewNativeChartSettings,
  type ITradingViewNativeIndicatorSettings,
  type ITradingViewNativeLayouts,
  createTradingViewNativeChartSettings,
  createTradingViewNativeIndicatorSettings,
  createTradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';

import { fetchAccountTransactionMarks } from '../utils/accountTransactionMarks';

import { TRADING_VIEW_NATIVE_KLINE_INTERVALS } from './data/tradingViewNativeIntervals';
import {
  createTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeIndicatorSettings,
  getTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeVisibleSubIndicatorCount,
} from './indicatorSettingsAdapter';
import { TradingViewNativeLayoutsContext } from './layouts/TradingViewNativeLayoutsContext';
import {
  TradingViewNativeMultiChartControlsContext,
  TradingViewNativeMultiChartPanelContext,
} from './multiChart/TradingViewNativeMultiChartPanelContext';
import { TradingViewNativeChartActiveContext } from './TradingViewNativeChartActiveContext';
import {
  TradingViewNativeChartArea,
  TradingViewNativeContainer,
  updateTradingViewNativeSubIndicatorInstances,
} from './TradingViewNativeContainer';
import { TRADING_VIEW_NATIVE_SUB_INDICATORS } from './utils/chartIndicators';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compare/compareSeriesLoader';
import type { ITradingViewNativeCompareSymbolProvider } from './compare/types';
import type { ITradingViewNativeLayoutsController } from './layouts/TradingViewNativeLayoutsContext';
import type {
  ITradingViewNativeMultiChartControlsSlot,
  ITradingViewNativeMultiChartPanelScope,
} from './multiChart/TradingViewNativeMultiChartPanelContext';
import type { ITradingViewNativeChartProps } from './TradingViewNativeChart.types';
import type { ITradingViewNativeFullscreenIndicatorPanelProps } from './TradingViewNativeFullscreenIndicatorPanel';
import type {
  ITradingViewNativeChartType,
  ITradingViewNativeDataState,
} from './types';
import type { ITradingViewNativeSubIndicatorInstanceConfig } from './utils/subIndicatorRender/types';
import type { ITradingViewNativeIndicatorQuickBarState } from '../TradingViewChartControls/indicatorSelector/nativeIndicatorQuickBarState';

jest.mock('./data/localAccountTransactionMarks', () => ({
  ...jest.requireActual<typeof import('./data/localAccountTransactionMarks')>(
    './data/localAccountTransactionMarks',
  ),
  fetchLocalAccountTransactionMarks: jest.fn(async () => []),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

const mockHandleRetry = jest.fn();
const mockFetchAccountTransactionMarks = jest.mocked(
  fetchAccountTransactionMarks,
);

jest.mock('../utils/accountTransactionMarks', () => ({
  fetchAccountTransactionMarks: jest.fn(async () => []),
}));
const mockPushModal = jest.fn();
const mockNavigation = { pushModal: mockPushModal };

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
const mockHandleHistoryBoundaryPrefetch = jest.fn();
const mockHandleIntervalChange = jest.fn();
const mockHandleViewportRequestApplied = jest.fn();
const mockHandleViewportTargetChange = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
let mockChartAreaOnLayout:
  | ((event: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void)
  | undefined;
const mockTradingViewNativeChartControlsContainer = jest.fn<null, [unknown]>(
  () => null,
);
interface IMockIntervalDropdownProps {
  intervalConfig: { activeInterval: string } | null;
  onIntervalChange: (interval: string) => void;
}
const mockTradingViewNativeIntervalDropdown = jest.fn<
  null,
  [IMockIntervalDropdownProps]
>(() => null);
const mockTradingViewNativeChart = jest.fn<null, [unknown]>(() => null);
const mockTradingViewNativeChartSettingsButton = jest.fn<
  null,
  [
    {
      priceAxisWidth: number;
      enablePreviousClose?: boolean;
      isChartSwitchDisabled?: boolean;
      onChartSwitch?: () => void;
    },
  ]
>(() => null);
const mockShowTradingViewNativeIndicatorSettingsDialog = jest.fn<
  void,
  [unknown]
>();
const mockTradingViewNativeFullscreenIndicatorPanel = jest.fn<
  ReactNode,
  [ITradingViewNativeFullscreenIndicatorPanelProps]
>(() => <div data-testid="fullscreen-indicator-panel" />);
const mockTradingViewNativeFullscreenButton = jest.fn<
  ReactNode,
  [{ onPress: () => void }]
>(({ onPress }) => (
  <button
    aria-label="Toggle fullscreen"
    data-testid="trading-view-native-fullscreen-toggle"
    onClick={onPress}
    type="button"
  />
));
let mockDataProviderKey = 'market:evm--1:0xabc:TOKEN';
let mockDataState: ITradingViewNativeDataState;
let mockActiveInterval = '60';
// The interval of the candles on screen, the picked one's until they load.
let mockDisplayedInterval: string | undefined;
let mockCandleIntervalSeconds = 3600;
// The compared symbols' candles of the interval the K-line hook shows.
let mockCompareSeriesData: ReadonlyMap<
  string,
  ITradingViewNativeCompareSeriesSnapshot
> = new Map();
let mockChartType: 'candlestick' | 'line' = 'candlestick';
let mockPoints: IMarketTokenKLineDataPoint[];
// The points are candles kept from the last time the chart was open.
let mockIsShowingRecentChartData = false;
let mockCandleTimeMode: 'calendar' | 'fixed' = 'calendar';
let mockVisibleTimeRange: { from: number; to: number } | undefined;
const mockGetVisibleTimeRange = jest.fn(
  (_options?: { requireCandleInView?: boolean }) => mockVisibleTimeRange,
);
let mockViewportRequest: unknown;
let mockInitialChartSettings: ITradingViewNativeChartSettings | undefined;
let mockPersistedChartSettings: ITradingViewNativeChartSettings | undefined;
let mockPersistedSwapChartSettings: ITradingViewNativeChartSettings | undefined;
let mockPersistedSwapIndicatorSettings:
  | ITradingViewNativeIndicatorSettings
  | undefined;
let mockInitialIndicatorSettings:
  | ITradingViewNativeIndicatorSettings
  | undefined;
let mockPersistedIndicatorSettings:
  | ITradingViewNativeIndicatorSettings
  | undefined;
let mockIndicatorSettingsPersistence: Promise<void> | undefined;
// The saved chart layouts every namespace reads; the open one scopes drawings.
let mockLayouts: ITradingViewNativeLayouts | undefined;
let mockRealtimePointListener:
  | ((point: IMarketTokenKLineDataPoint) => void)
  | undefined;
const mockUseTradingViewNativeKLine = jest.fn(
  ({
    onRealtimePoint,
  }: {
    onRealtimePoint?: (point: IMarketTokenKLineDataPoint) => void;
  }) => {
    mockRealtimePointListener = onRealtimePoint;
    return {
      calendarAvailableTimeRange: { from: 100 },
      candleIntervalSeconds: mockCandleIntervalSeconds,
      candleTimeMode: mockCandleTimeMode,
      chartType: mockChartType,
      chartPictureVersion: 0,
      dataProviderKey: mockDataProviderKey,
      dataState: mockDataState,
      displayedInterval:
        TRADING_VIEW_NATIVE_KLINE_INTERVALS.find(
          (interval) =>
            interval.value === (mockDisplayedInterval ?? mockActiveInterval),
        ) ?? TRADING_VIEW_NATIVE_KLINE_INTERVALS[4],
      getVisibleTimeRange: mockGetVisibleTimeRange,
      handleHistoryBoundaryPrefetch: mockHandleHistoryBoundaryPrefetch,
      handleIntervalChange: mockHandleIntervalChange,
      handleRetry: mockHandleRetry,
      handleViewportTargetChange: mockHandleViewportTargetChange,
      handleViewportRequestApplied: mockHandleViewportRequestApplied,
      handleVisiblePointRangeChange: jest.fn(),
      intervalConfig: {
        activeInterval: mockActiveInterval,
        intervals: TRADING_VIEW_NATIVE_KLINE_INTERVALS,
      },
      isShowingRecentChartData: mockIsShowingRecentChartData,
      isSwitchingInterval: false,
      points: mockPoints,
      viewportRequest: mockViewportRequest,
    };
  },
);

const mockIntl = {
  formatMessage: ({ id }: { id: string }) => id,
  locale: 'zh-CN',
};

jest.mock('react-intl', () => ({
  useIntl: () => mockIntl,
}));

const mockSaveChartDataCsv = jest.fn(async (_csv: string, _fileName: string) =>
  Promise.resolve(true),
);
jest.mock('./layouts/chartDataExport', () => ({
  ...jest.requireActual<Record<string, unknown>>('./layouts/chartDataExport'),
  saveTradingViewNativeChartDataCsv: (csv: string, fileName: string) =>
    mockSaveChartDataCsv(csv, fileName),
}));

let mockGtMd = true;
jest.mock('@onekeyhq/components', () => ({
  getFontSize: (size: '$bodyXs' | '$bodySm' | '$bodyMd') =>
    ({ $bodyXs: 11, $bodySm: 12, $bodyMd: 14 })[size],
  useMedia: () => ({ gtMd: mockGtMd }),
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
  IconButton: ({
    onPress,
    testID,
    accessibilityLabel,
  }: {
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
  }) => (
    <button
      data-testid={testID}
      aria-label={accessibilityLabel}
      onClick={onPress}
      type="button"
    />
  ),
  Button: ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button data-testid={testID} onClick={onPress} type="button">
      {children}
    </button>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  ScrollView: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
  XStack: ({
    children,
    testID,
    onPress,
    accessibilityState,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    accessibilityState?: { selected: boolean; disabled: boolean };
  }) =>
    accessibilityState ? (
      <button
        data-testid={testID}
        type="button"
        aria-pressed={accessibilityState.selected}
        disabled={accessibilityState.disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    ),
  LottieView: () => <div data-testid="trading-view-native-loading-animation" />,
  Stack: ({
    children,
    onLayout,
    testID,
  }: {
    children?: ReactNode;
    onLayout?: (event: {
      nativeEvent: { layout: { height: number; width: number } };
    }) => void;
    testID?: string;
  }) => {
    if (onLayout) {
      mockChartAreaOnLayout = onLayout;
    }
    return <div data-testid={testID}>{children}</div>;
  },
  useTheme: () => ({
    amber9: { val: '#amber9' },
    bgApp: { val: '#bgApp' },
    bgSubdued: { val: '#bgSubdued' },
    blue3: { val: '#blue3' },
    blue9: { val: '#blue9' },
    borderSubdued: { val: '#borderSubdued' },
    brand9: { val: '#brand9' },
    cyan9: { val: '#cyan9' },
    green6: { val: '#green6' },
    green9: { val: '#green9' },
    neutral9: { val: '#neutral9' },
    orange9: { val: '#orange9' },
    pink9: { val: '#pink9' },
    purple9: { val: '#purple9' },
    red6: { val: '#red6' },
    red9: { val: '#red9' },
    textDisabled: { val: '#textDisabled' },
    textSubdued: { val: '#textSubdued' },
  }),
  Toast: { success: jest.fn(), error: jest.fn() },
  YStack: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { atom } = jest.requireActual<typeof import('jotai')>('jotai');
  const tradingViewNative = jest.requireActual<
    typeof import('@onekeyhq/shared/types/tradingViewNative')
  >('@onekeyhq/shared/types/tradingViewNative');
  const perpsIndicatorSettingsAtom = atom(
    tradingViewNative.createTradingViewNativeIndicatorSettings(),
  );

  const useLayouts = () =>
    [
      mockLayouts ?? tradingViewNative.createTradingViewNativeLayouts(),
      () => Promise.resolve(),
    ] as const;
  return {
    perpsTradingViewIndicatorSettingsPersistAtom: {
      atom: () => perpsIndicatorSettingsAtom,
      get: () =>
        Promise.resolve(jotaiDefaultStore.get(perpsIndicatorSettingsAtom)),
      setOptimistic: () => Promise.resolve(),
    },
    usePerpsTradingViewLayoutsAtom: useLayouts,
    useMarketTradingViewLayoutsAtom: useLayouts,
    usePerpsTradingViewChartSettingsPersistAtom: () =>
      React.useState(tradingViewNative.createTradingViewNativeChartSettings),
    usePerpsTradingViewIndicatorSettingsPersistAtom: () =>
      React.useState(() => jotaiDefaultStore.get(perpsIndicatorSettingsAtom)),
    useSwapTradingViewChartSettingsPersistAtom: () => {
      const [settings, setSettings] = React.useState(
        () =>
          mockPersistedSwapChartSettings ??
          tradingViewNative.createTradingViewNativeChartSettings(),
      );
      const setTrackedSettings = React.useCallback(
        (nextSettings: SetStateAction<ITradingViewNativeChartSettings>) => {
          setSettings((currentSettings) => {
            const resolvedSettings =
              typeof nextSettings === 'function'
                ? nextSettings(currentSettings)
                : nextSettings;
            mockPersistedSwapChartSettings = resolvedSettings;
            return resolvedSettings;
          });
        },
        [],
      );
      return [settings, setTrackedSettings] as const;
    },
    useSwapTradingViewIndicatorSettingsPersistAtom: () => {
      const [settings, setSettings] = React.useState(
        () =>
          mockPersistedSwapIndicatorSettings ??
          tradingViewNative.createTradingViewNativeIndicatorSettings(),
      );
      const setTrackedSettings = React.useCallback(
        (nextSettings: SetStateAction<ITradingViewNativeIndicatorSettings>) => {
          setSettings((currentSettings) => {
            const resolvedSettings =
              typeof nextSettings === 'function'
                ? nextSettings(currentSettings)
                : nextSettings;
            mockPersistedSwapIndicatorSettings = resolvedSettings;
            return resolvedSettings;
          });
          return mockIndicatorSettingsPersistence;
        },
        [],
      );
      return [settings, setTrackedSettings] as const;
    },
    useMarketTradingViewChartSettingsPersistAtom: () => {
      const [settings, setSettings] = React.useState(
        () =>
          mockInitialChartSettings ??
          tradingViewNative.createTradingViewNativeChartSettings(),
      );
      const setTrackedSettings = React.useCallback(
        (nextSettings: SetStateAction<ITradingViewNativeChartSettings>) => {
          setSettings((currentSettings) => {
            const resolvedSettings =
              typeof nextSettings === 'function'
                ? nextSettings(currentSettings)
                : nextSettings;
            mockPersistedChartSettings = resolvedSettings;
            return resolvedSettings;
          });
        },
        [],
      );
      return [settings, setTrackedSettings] as const;
    },
    useMarketTradingViewIndicatorSettingsPersistAtom: () => {
      const [settings, setSettings] = React.useState(
        () =>
          mockInitialIndicatorSettings ??
          tradingViewNative.createTradingViewNativeIndicatorSettings(),
      );
      const setTrackedSettings = React.useCallback(
        (nextSettings: SetStateAction<ITradingViewNativeIndicatorSettings>) => {
          setSettings((currentSettings) => {
            const resolvedSettings =
              typeof nextSettings === 'function'
                ? nextSettings(currentSettings)
                : nextSettings;
            mockPersistedIndicatorSettings = resolvedSettings;
            return resolvedSettings;
          });
          return mockIndicatorSettingsPersistence;
        },
        [],
      );
      return [settings, setTrackedSettings] as const;
    },
  };
});

jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro', () => ({
  __esModule: true,
  shouldProxyAtomUpdateFromUiToBg: () => false,
}));

let mockIsPageFocused = true;
jest.mock('@react-navigation/core', () => ({
  useIsFocused: () => mockIsPageFocused,
}));
const mockShownTab = { key: 'chart', name: 'Chart', isFocused: true };
const mockHiddenTab = { ...mockShownTab, isFocused: false };
let mockIsAppLocked = false;
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockIsAppLocked],
}));

jest.mock('./compare/useTradingViewNativeCompareSeries', () => ({
  useTradingViewNativeCompareSeries: () => mockCompareSeriesData,
}));
jest.mock('./data/useTradingViewNativeKLine', () => ({
  useTradingViewNativeKLine: (params: {
    onRealtimePoint?: (point: IMarketTokenKLineDataPoint) => void;
  }) => mockUseTradingViewNativeKLine(params),
}));

jest.mock('./TradingViewNativeChart', () => ({
  TradingViewNativeChart: (props: unknown) => mockTradingViewNativeChart(props),
}));

jest.mock('./TradingViewNativeChartControlsContainer', () => ({
  TradingViewNativeChartControlsContainer: (props: unknown) =>
    mockTradingViewNativeChartControlsContainer(props),
}));

jest.mock(
  '../TradingViewChartControls/intervalSelector/NativeIntervalDropdown',
  () => ({
    TradingViewNativeIntervalDropdown: (props: IMockIntervalDropdownProps) =>
      mockTradingViewNativeIntervalDropdown(props),
  }),
);

jest.mock('./TradingViewNativeChartSettingsButton', () => ({
  TradingViewNativeChartSettingsButton: (props: {
    priceAxisWidth: number;
    enablePreviousClose?: boolean;
    isChartSwitchDisabled?: boolean;
    onChartSwitch?: () => void;
  }) => mockTradingViewNativeChartSettingsButton(props),
}));

jest.mock('./showTradingViewNativeIndicatorSettingsDialog', () => ({
  showTradingViewNativeIndicatorSettingsDialog: (options: unknown) =>
    mockShowTradingViewNativeIndicatorSettingsDialog(options),
}));

jest.mock('./TradingViewNativeFullscreenIndicatorPanel', () => ({
  TradingViewNativeFullscreenIndicatorPanel: (
    props: ITradingViewNativeFullscreenIndicatorPanelProps,
  ) => mockTradingViewNativeFullscreenIndicatorPanel(props),
}));

jest.mock('./TradingViewNativeFullscreenButton', () => ({
  TradingViewNativeFullscreenButton: (props: { onPress: () => void }) =>
    mockTradingViewNativeFullscreenButton(props),
}));

const mockPanelScope: ITradingViewNativeMultiChartPanelScope = {
  panelId: 'panel-2',
  indicatorSettingsState: [
    createTradingViewNativeIndicatorSettings(),
    jest.fn(),
  ],
};
const mockPlacedControls: ReactNode[] = [];
const mockDrawingTools: ITradingViewNativeMultiChartControlsSlot['drawingTools'] =
  {
    container: null,
    isCollapsed: false,
    isToggleOver: false,
    onCollapsedChange: () => {},
    getCollapseGain: () => 0,
  };
const mockShownControlsSlot: ITradingViewNativeMultiChartControlsSlot = {
  renderControls: (controls) => {
    mockPlacedControls.push(controls);
    return controls;
  },
  renderIntervalControl: () => null,
  drawingTools: mockDrawingTools,
};
const mockHiddenControlsSlot: ITradingViewNativeMultiChartControlsSlot = {
  renderControls: () => null,
  renderIntervalControl: () => null,
  drawingTools: mockDrawingTools,
};
// A panel that is not selected, whose host shows its interval, e.g. in a
// header: the controls row is the selected panel's.
const mockIntervalOnlySlot: ITradingViewNativeMultiChartControlsSlot = {
  ...mockHiddenControlsSlot,
  renderIntervalControl: (control) => control,
};

// The layouts of a page that names its symbols, for an exported file.
const mockExportController = {
  namespace: 'perps',
  getSourceLabel: () => Promise.resolve('BTC'),
} as unknown as ITradingViewNativeLayoutsController;
// The same for a Market chart, whose layouts are a namespace of their own.
const mockMarketExportController: ITradingViewNativeLayoutsController = {
  ...mockExportController,
  namespace: 'market',
};

describe('TradingViewNativeContainer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jotaiDefaultStore.set(
      perpsTradingViewIndicatorSettingsPersistAtom.atom(),
      createTradingViewNativeIndicatorSettings(),
    );
    mockFetchAccountTransactionMarks.mockResolvedValue([]);
    mockDataProviderKey = 'market:evm--1:0xabc:TOKEN';
    mockActiveInterval = '60';
    mockDisplayedInterval = undefined;
    mockCandleIntervalSeconds = 3600;
    mockCompareSeriesData = new Map();
    mockChartType = 'candlestick';
    mockDataState = {
      status: 'error',
      error: new Error('history unavailable'),
    };
    mockPoints = [];
    mockIsShowingRecentChartData = false;
    mockCandleTimeMode = 'calendar';
    mockVisibleTimeRange = undefined;
    mockRealtimePointListener = undefined;
    mockViewportRequest = null;
    mockChartAreaOnLayout = undefined;
    mockInitialChartSettings = undefined;
    mockPersistedChartSettings = undefined;
    mockPersistedSwapChartSettings = undefined;
    mockPersistedSwapIndicatorSettings = undefined;
    mockInitialIndicatorSettings = undefined;
    mockPersistedIndicatorSettings = undefined;
    mockIndicatorSettingsPersistence = undefined;
    mockLayouts = undefined;
    mockIsPageFocused = true;
    mockIsAppLocked = false;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    ['hyperliquid', 'ZEC', 1278.4, 4, 1, '1278.4'],
    ['hyperliquid', '@143', 1.234_567, 6, 6, '1.234567'],
    ['hyperliquid', 'PURR/USDC', 1.234_567, 6, 6, '1.234567'],
    ['hyperliquid', '@143', 0.000_000_12, 8, 8, '0.00000012'],
    ['hyperliquid', '@143', 0.123_456, 6, 6, '0.123456'],
    ['market', 'TOKEN', 1271.25, 1, undefined, '1271.3'],
  ] as const)(
    'keeps %s %s prices intact while choosing axis precision',
    (kind, coin, price, decimals, axisDecimals, label) => {
      mockDataState = { status: 'live' };
      mockPoints = [
        { c: 999.1234, h: 999.2345, l: 998.1234, o: 999.1, t: 1, v: 10 },
        { c: price, h: price, l: price, o: price, t: 2, v: 10 },
      ];
      const chart = (sourceCoin: string) => (
        <TradingViewNativeContainer
          source={
            kind === 'hyperliquid'
              ? { kind, coin: sourceCoin, environment: 'mainnet' }
              : {
                  kind,
                  networkId: 'evm--1',
                  tokenAddress: '0x123',
                  symbol: 'TOKEN',
                  realtime: 'disabled',
                }
          }
          priceDecimalPlaces={decimals}
        />
      );
      const view = render(chart('ZEC'));
      view.rerender(chart(coin));
      expect(mockTradingViewNativeChart.mock.lastCall?.[0]).toMatchObject({
        priceAxisDecimalPlaces: axisDecimals,
        priceDecimalPlaces: decimals,
        currentPriceLabel: label,
        points: mockPoints,
      });
    },
  );

  it('formats a derived latest price with the axis display precision', () => {
    mockDataState = { status: 'live' };
    // An averaged candle close can carry more decimals than a traded price.
    mockPoints = [{ c: 1278.4567, h: 1279, l: 1278, o: 1278.2, t: 1, v: 10 }];
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ZEC', environment: 'mainnet' }}
        priceDecimalPlaces={4}
      />,
    );

    expect(mockTradingViewNativeChart.mock.lastCall?.[0]).toMatchObject({
      priceAxisDecimalPlaces: 1,
      currentPriceLabel: '1278.5',
    });
  });

  it.each([
    ['on its page', {}, false],
    ['under another page', { isPageFocused: false }, true],
    ['behind another tab of its page', { isTabShown: false }, true],
    ['under the lock screen', { isAppLocked: true }, true],
    ['in full screen', { isPageFocused: false, fullscreen: true }, false],
  ])('knows whether a chart %s is covered', (_name, state, isCovered) => {
    const { fullscreen, isAppLocked, isPageFocused, isTabShown } = {
      fullscreen: false,
      isAppLocked: false,
      isPageFocused: true,
      isTabShown: true,
      ...state,
    };
    mockIsPageFocused = isPageFocused;
    mockIsAppLocked = isAppLocked;
    render(
      <AppPagerPageContext.Provider
        value={isTabShown ? mockShownTab : mockHiddenTab}
      >
        <TradingViewNativeContainer
          source={{ kind: 'asset', assetId: 'bitcoin' }}
          isNativeChartFullscreen={fullscreen}
        />
      </AppPagerPageContext.Provider>,
    );
    expect(mockUseTradingViewNativeKLine).toHaveBeenLastCalledWith(
      expect.objectContaining({ isCovered }),
    );
  });

  it('tells the chart that a stock feed sends zero for a volume it lacks', () => {
    const view = render(
      <TradingViewNativeContainer
        source={{ kind: 'stock', stockId: 'NVDA' }}
      />,
    );
    expect(mockTradingViewNativeChart.mock.lastCall?.[0]).toMatchObject({
      zeroVolumeIsMissing: true,
    });

    view.rerender(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ZEC', environment: 'mainnet' }}
      />,
    );
    expect(mockTradingViewNativeChart.mock.lastCall?.[0]).toMatchObject({
      zeroVolumeIsMissing: false,
    });
  });

  it('restores retained inline dimensions and ignores a closing fullscreen layout', () => {
    const onSizeChange = jest.fn();
    const area = (isActive: boolean) => (
      <TradingViewNativeChartActiveContext.Provider value={isActive}>
        <TradingViewNativeChartArea onSizeChange={onSizeChange} />
      </TradingViewNativeChartActiveContext.Provider>
    );
    const inline = render(area(true));
    act(() => {
      mockChartAreaOnLayout?.({
        nativeEvent: { layout: { width: 360, height: 240 } },
      });
    });
    inline.rerender(area(false));
    const fullscreen = render(area(true));
    act(() => {
      mockChartAreaOnLayout?.({
        nativeEvent: { layout: { width: 800, height: 400 } },
      });
    });
    expect(onSizeChange).toHaveBeenLastCalledWith({ width: 800, height: 400 });
    onSizeChange.mockClear();
    inline.rerender(area(true));
    fullscreen.rerender(area(false));
    act(() => {
      mockChartAreaOnLayout?.({
        nativeEvent: { layout: { width: 360, height: 800 } },
      });
    });
    expect(onSizeChange).toHaveBeenCalledTimes(1);
    expect(onSizeChange).toHaveBeenLastCalledWith({ width: 360, height: 240 });
  });

  describe.each(['mobile', 'desktop'] as const)(
    '%s chart navigation',
    (nativeControlsLayoutMode) => {
      it.each(['market', 'perps', 'swap'] as const)(
        'enables %s navigation by default and disables it only in compact mode',
        (storageNamespace) => {
          const chart = (nativeChartDisplayMode: 'default' | 'compact') => (
            <TradingViewNativeContainer
              source={{
                kind: 'hyperliquid',
                coin: 'BTC',
                environment: 'mainnet',
              }}
              storageNamespace={storageNamespace}
              nativeControlsLayoutMode={nativeControlsLayoutMode}
              nativeChartDisplayMode={nativeChartDisplayMode}
            />
          );
          const { rerender } = render(chart('default'));
          const expectNavigation = (enabled: boolean) => {
            expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
              expect.objectContaining({ enableNavigationControls: enabled }),
            );
            expect(
              mockTradingViewNativeChartControlsContainer,
            ).toHaveBeenLastCalledWith(
              expect.objectContaining({ enableNavigationButtons: enabled }),
            );
          };
          expectNavigation(true);
          rerender(chart('compact'));
          expectNavigation(false);
          rerender(chart('default'));
          expectNavigation(true);
        },
      );
    },
  );

  describe.each(['mobile', 'desktop'] as const)(
    '%s Market drawing tools',
    (nativeControlsLayoutMode) => {
      it.each([
        ['BTC', 'btc--0'],
        ['ETH', 'evm--1'],
        ['BNB', 'evm--56'],
      ])(
        'enables drawings for the %s Hyperliquid-backed main chart',
        (symbol, networkId) => {
          const source = getMarketDetailTradingViewNativeSource({
            hyperliquidCoin: '',
            isNative: true,
            marketDataSource: 'websocket',
            networkId,
            symbol,
            tokenAddress: '',
          });
          expect(source.kind).toBe('hyperliquid');
          render(
            <TradingViewNativeContainer
              source={source}
              enableDrawings
              nativeControlsLayoutMode={nativeControlsLayoutMode}
            />,
          );
          expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
            expect.objectContaining({ enableDrawings: true }),
          );
        },
      );
    },
  );

  it.each([
    { name: 'charts without opt-in', props: {} },
    {
      name: 'Perps compact charts',
      props: { nativeChartDisplayMode: 'compact' },
    },
    {
      name: 'compact charts even with opt-in',
      props: { enableDrawings: true, nativeChartDisplayMode: 'compact' },
    },
    {
      name: 'Swap charts even with opt-in',
      props: { enableDrawings: true, storageNamespace: 'swap' },
    },
  ] as const)('keeps drawings disabled for $name', ({ props }) => {
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        {...props}
      />,
    );
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ enableDrawings: false }),
    );
  });

  it('shares the drawings of a token with split-view panels while panes stay per panel', () => {
    const chart = (
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        storageNamespace="perps"
        enableDrawings
      />
    );
    render(chart);
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enableDrawings: true,
        drawingStorageKey: `perps:${mockDataProviderKey}`,
        indicatorPanesStorageKey: 'perps',
      }),
    );

    render(
      <TradingViewNativeMultiChartPanelContext.Provider value={mockPanelScope}>
        {chart}
      </TradingViewNativeMultiChartPanelContext.Provider>,
    );
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enableDrawings: true,
        drawingStorageKey: `perps:${mockDataProviderKey}`,
        indicatorPanesStorageKey: 'perps:panel:panel-2',
      }),
    );
  });

  it('keeps the drawings of a token in the open chart layout', () => {
    mockLayouts = {
      ...createTradingViewNativeLayouts(),
      activeLayoutId: 'l1',
      layouts: [{ id: 'l1', name: 'Swing', createdAt: 1, updatedAt: 1 }],
    };
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        storageNamespace="perps"
        enableDrawings
      />,
    );
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        drawingStorageKey: `layout:perps:l1:${mockDataProviderKey}`,
        // Pane heights go with the layout's state, not with its key.
        indicatorPanesStorageKey: 'perps',
      }),
    );
  });

  it('shows the layouts menu in the desktop row of a page that keeps layouts', () => {
    const controller = {
      namespace: 'perps',
    } as ITradingViewNativeLayoutsController;
    const getLayoutsControl = () =>
      (
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          layoutsControl?: ReactElement | null;
        }
      ).layoutsControl;
    const renderChart = (
      layoutMode: 'desktop' | 'mobile',
      value: ITradingViewNativeLayoutsController | null,
    ) =>
      render(
        <TradingViewNativeLayoutsContext.Provider value={value}>
          <TradingViewNativeContainer
            source={{
              kind: 'hyperliquid',
              coin: 'BTC',
              environment: 'mainnet',
            }}
            storageNamespace="perps"
            nativeControlsLayoutMode={layoutMode}
          />
        </TradingViewNativeLayoutsContext.Provider>,
      );
    renderChart('desktop', controller);
    expect(getLayoutsControl()).toBeTruthy();
    // The mobile row has no room for it, and a page without layouts none.
    renderChart('mobile', controller);
    expect(getLayoutsControl()).toBeNull();
    renderChart('desktop', null);
    expect(getLayoutsControl()).toBeNull();
    // Layouts of another namespace are not this chart's.
    renderChart('desktop', { ...controller, namespace: 'market' });
    expect(getLayoutsControl()).toBeNull();
  });

  it('names exported data by the interval of the candles it holds', async () => {
    // 5m is picked, and the 1H candles stay on screen until its history loads.
    mockActiveInterval = '5';
    mockDisplayedInterval = '60';
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    render(
      <TradingViewNativeLayoutsContext.Provider value={mockExportController}>
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
          storageNamespace="perps"
          nativeControlsLayoutMode="desktop"
        />
      </TradingViewNativeLayoutsContext.Provider>,
    );
    const layoutsControl = (
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        layoutsControl?: ReactElement<{ onExportChartData: () => void }>;
      }
    ).layoutsControl;
    await act(async () => {
      layoutsControl?.props.onExportChartData();
    });
    // The export module loads on the first export.
    await waitFor(() => expect(mockSaveChartDataCsv).toHaveBeenCalledTimes(1));
    expect(mockSaveChartDataCsv.mock.calls[0]?.[1]).toMatch(/^BTC_1H_/);
  });

  it('hands its controls row to the split view that places it', () => {
    const chart = (
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        storageNamespace="perps"
      />
    );
    render(
      <TradingViewNativeMultiChartControlsContext.Provider
        value={mockHiddenControlsSlot}
      >
        {chart}
      </TradingViewNativeMultiChartControlsContext.Provider>,
    );
    // A panel that is not selected leaves its controls to the selected one.
    expect(mockTradingViewNativeChartControlsContainer).not.toHaveBeenCalled();
    expect(mockTradingViewNativeChart).toHaveBeenCalled();

    mockPlacedControls.length = 0;
    render(
      <TradingViewNativeMultiChartControlsContext.Provider
        value={mockShownControlsSlot}
      >
        {chart}
      </TradingViewNativeMultiChartControlsContext.Provider>,
    );
    expect(mockPlacedControls.length).toBeGreaterThan(0);
    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalled();
  });

  it('hands its own interval picker to the split view, selected or not', () => {
    const handleIntervalChange = jest.fn();
    const handleIntervalSelect = jest.fn();
    render(
      <TradingViewNativeMultiChartControlsContext.Provider
        value={mockIntervalOnlySlot}
      >
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
          storageNamespace="perps"
          onIntervalChange={handleIntervalChange}
          onIntervalSelect={handleIntervalSelect}
        />
      </TradingViewNativeMultiChartControlsContext.Provider>,
    );
    expect(mockTradingViewNativeChartControlsContainer).not.toHaveBeenCalled();
    const picker = mockTradingViewNativeIntervalDropdown.mock.calls.at(-1)?.[0];
    expect(picker?.intervalConfig?.activeInterval).toBe('60');

    // A pick there is the chart's own, as one in its controls row.
    act(() => picker?.onIntervalChange('15'));
    expect(mockHandleIntervalChange).toHaveBeenCalledWith('15', undefined);
    expect(handleIntervalChange).toHaveBeenCalledWith({
      fromInterval: '60',
      toInterval: '15',
    });
    expect(handleIntervalSelect).toHaveBeenCalledWith('15');
  });

  it('keeps its interval in its controls row outside a split view', () => {
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        storageNamespace="perps"
      />,
    );

    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalled();
    expect(mockTradingViewNativeIntervalDropdown).not.toHaveBeenCalled();
  });

  it('passes account trade marks to the renderer alongside custom chart components', async () => {
    const mark = {
      id: 'test-buy',
      transactionHash: 'test-transaction',
      label: 'B',
      time: 1500,
      text: 'Buy TOKEN',
      color: '#0A7AFF',
    } as const;
    mockFetchAccountTransactionMarks.mockResolvedValue([mark]);
    mockPoints = [{ t: 1000, o: 1, h: 2, l: 1, c: 2, v: 10 }];
    mockDataState = { status: 'live' };
    const context = {
      accountAddress: 'test-account',
      networkId: 'evm--1',
      tokenAddress: '0xabc',
    };
    const referenceLine = {
      id: 'test-reference',
      type: 'referenceLine',
      props: {
        anchor: { type: 'price', price: 1 },
        color: '#ffffff',
        interactive: false,
        style: 'solid',
        title: 'Reference',
      },
    } as const;
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        accountMarksContext={context}
        chartComponents={[referenceLine]}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetchAccountTransactionMarks).toHaveBeenCalledWith(
      expect.objectContaining({ ...context, from: 1000 }),
    );
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        chartComponents: [
          referenceLine,
          {
            id: 'system.accountTradeMarks',
            type: 'tradeMarks',
            props: { marks: [mark] },
          },
        ],
      }),
    );
  });

  it('passes the market detail inset to the mobile toolbar', () => {
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
        nativeChartDisplayMode="marketDetail"
        nativeControlsLayoutMode="mobile"
        mobileControlsPaddingHorizontal={20}
      />,
    );
    expect(
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0],
    ).toMatchObject({ mobileControlsPaddingHorizontal: 20 });
  });

  it('only shows the quick bar when opted into a mobile layout, including fullscreen', () => {
    const source = {
      kind: 'hyperliquid',
      coin: 'ETH',
      environment: 'mainnet',
    } as const;
    const quickBarTestId = 'trading-view-native-indicator-quick-bar';
    const { rerender } = render(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
      />,
    );
    expect(screen.queryByTestId(quickBarTestId)).toBeNull();

    rerender(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
      />,
    );
    expect(screen.getByTestId(quickBarTestId)).toBeTruthy();

    rerender(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        isNativeChartFullscreen
      />,
    );
    expect(screen.getByTestId(quickBarTestId)).toBeTruthy();

    rerender(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="desktop"
        showNativeIndicatorQuickBar
      />,
    );
    expect(screen.queryByTestId(quickBarTestId)).toBeNull();
  });

  it('moves the page quick bar into fullscreen and clears it on unmount', () => {
    function ChartWithFooter({
      fullscreen = false,
      mounted = true,
    }: {
      fullscreen?: boolean;
      mounted?: boolean;
    }) {
      const [quickBarState, setQuickBarState] =
        useState<ITradingViewNativeIndicatorQuickBarState>({
          status: 'loading',
          quickBar: null,
        });
      return (
        <>
          {mounted ? (
            <TradingViewNativeContainer
              source={{
                kind: 'hyperliquid',
                coin: 'ETH',
                environment: 'mainnet',
              }}
              nativeControlsLayoutMode="mobile"
              showNativeIndicatorQuickBar
              isNativeChartFullscreen={fullscreen}
              onNativeIndicatorQuickBarChange={setQuickBarState}
            />
          ) : null}
          <div data-testid="page-quick-bar">{quickBarState.quickBar}</div>
        </>
      );
    }
    const quickBarTestId = 'trading-view-native-indicator-quick-bar';
    const { rerender } = render(<ChartWithFooter />);
    expect(
      screen
        .getByTestId('page-quick-bar')
        .contains(screen.getByTestId(quickBarTestId)),
    ).toBe(true);
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ resizesWithSubIndicatorPanes: true }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'RSI' }));

    rerender(<ChartWithFooter fullscreen />);
    expect(screen.getByTestId('page-quick-bar').childElementCount).toBe(0);
    expect(screen.getAllByTestId(quickBarTestId)).toHaveLength(1);
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ resizesWithSubIndicatorPanes: false }),
    );
    expect(
      screen.getByRole('button', { name: 'RSI' }).getAttribute('aria-pressed'),
    ).toBe('true');

    rerender(<ChartWithFooter />);
    expect(
      screen
        .getByTestId('page-quick-bar')
        .contains(screen.getByTestId(quickBarTestId)),
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'RSI' }).getAttribute('aria-pressed'),
    ).toBe('true');

    rerender(<ChartWithFooter mounted={false} />);
    expect(screen.queryByTestId(quickBarTestId)).toBeNull();
  });

  it.each([
    ['inline list', false, undefined],
    ['fullscreen list', true, undefined],
    ['fullscreen RSI', true, 'RSI'],
  ] as const)(
    'opens %s settings after the fullscreen exit commits',
    (_label, isFullscreen, indicatorId) => {
      jest.useFakeTimers();
      const onFullscreenChange = jest.fn();
      const chart = (fullscreen: boolean) => (
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
          nativeControlsLayoutMode="mobile"
          showNativeIndicatorQuickBar
          isNativeChartFullscreen={fullscreen}
          onNativeChartFullscreenChange={onFullscreenChange}
        />
      );
      const { rerender } = render(chart(isFullscreen));
      if (indicatorId) {
        const chartProps = mockTradingViewNativeChart.mock.calls.at(
          -1,
        )?.[0] as {
          onSubIndicatorSettingsPress: (indicator: 'RSI') => void;
        };
        act(() => chartProps.onSubIndicatorSettingsPress(indicatorId));
      } else {
        fireEvent.click(
          screen.getByTestId('trading-view-native-indicator-settings-trigger'),
        );
      }
      if (isFullscreen) {
        expect(onFullscreenChange).toHaveBeenCalledWith(false);
        act(() => jest.advanceTimersByTime(32));
        expect(mockPushModal).not.toHaveBeenCalled();
        rerender(chart(false));
        expect(mockPushModal).not.toHaveBeenCalled();
        act(() => jest.advanceTimersByTime(16));
      } else {
        expect(onFullscreenChange).not.toHaveBeenCalled();
      }
      expect(mockPushModal).toHaveBeenCalledTimes(1);
      expect(mockPushModal).toHaveBeenCalledWith('MarketModal', {
        screen: 'MarketIndicatorSettings',
        params: { storageNamespace: 'market', indicatorId },
      });
    },
  );

  it.each([
    ['list', undefined],
    ['RSI', 'RSI'],
  ] as const)(
    'edits %s settings in a native fullscreen panel without leaving fullscreen',
    (_label, indicatorId) => {
      const platform = jest.replaceProperty(platformEnv, 'isNative', true);
      try {
        const onFullscreenChange = jest.fn();
        const chart = (fullscreen: boolean) => (
          <TradingViewNativeContainer
            source={{
              kind: 'hyperliquid',
              coin: 'ETH',
              environment: 'mainnet',
            }}
            nativeControlsLayoutMode="mobile"
            showNativeIndicatorQuickBar
            isNativeChartFullscreen={fullscreen}
            onNativeChartFullscreenChange={onFullscreenChange}
          />
        );
        const { rerender } = render(chart(true));
        expect(screen.queryByTestId('fullscreen-indicator-panel')).toBeNull();
        // The bottom quick bar moves into the rail beside the price axis.
        expect(
          screen.queryByTestId(
            'trading-view-native-indicator-settings-trigger',
          ),
        ).toBeNull();
        expect(
          screen.getByTestId('trading-view-native-fullscreen-indicator-rail'),
        ).toBeTruthy();
        if (indicatorId) {
          const chartProps = mockTradingViewNativeChart.mock.calls.at(
            -1,
          )?.[0] as {
            onSubIndicatorSettingsPress: (indicator: 'RSI') => void;
          };
          act(() => chartProps.onSubIndicatorSettingsPress(indicatorId));
        } else {
          fireEvent.click(
            screen.getByTestId(
              'trading-view-native-fullscreen-indicator-rail-panel-trigger',
            ),
          );
        }
        expect(screen.getByTestId('fullscreen-indicator-panel')).toBeTruthy();
        expect(
          mockTradingViewNativeFullscreenIndicatorPanel.mock.lastCall?.[0],
        ).toMatchObject({ initialIndicatorId: indicatorId });
        expect(onFullscreenChange).not.toHaveBeenCalled();
        expect(mockPushModal).not.toHaveBeenCalled();

        rerender(chart(false));
        expect(screen.queryByTestId('fullscreen-indicator-panel')).toBeNull();
        expect(
          screen.queryByTestId('trading-view-native-fullscreen-indicator-rail'),
        ).toBeNull();
        expect(
          screen.getByTestId('trading-view-native-indicator-settings-trigger'),
        ).toBeTruthy();
        rerender(chart(true));
        expect(screen.queryByTestId('fullscreen-indicator-panel')).toBeNull();
        expect(mockPushModal).not.toHaveBeenCalled();
      } finally {
        platform.restore();
      }
    },
  );

  it('persists native fullscreen panel toggles and edits, then closes on request', async () => {
    const platform = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      render(
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
          nativeControlsLayoutMode="mobile"
          showNativeIndicatorQuickBar
          isNativeChartFullscreen
          onNativeChartFullscreenChange={jest.fn()}
        />,
      );
      fireEvent.click(
        screen.getByTestId(
          'trading-view-native-fullscreen-indicator-rail-panel-trigger',
        ),
      );
      const panelProps =
        mockTradingViewNativeFullscreenIndicatorPanel.mock.lastCall?.[0];
      expect(panelProps?.activeIndicatorValues.has('EMA')).toBe(false);
      act(() => panelProps?.onIndicatorToggle({ label: 'EMA', value: 'EMA' }));
      expect(
        mockPersistedIndicatorSettings?.mainIndicators.find(
          ({ id }) => id === 'EMA',
        )?.active,
      ).toBe(true);
      expect(
        mockTradingViewNativeFullscreenIndicatorPanel.mock.lastCall?.[0].activeIndicatorValues.has(
          'EMA',
        ),
      ).toBe(true);
      const movingAverage = panelProps?.value.indicators.find(
        ({ id }) => id === 'MA',
      );
      expect(movingAverage).toBeDefined();
      if (!panelProps || !movingAverage) {
        return;
      }
      await act(async () => {
        await panelProps.onSave({
          ...movingAverage,
          lines: movingAverage.lines.map((line, index) =>
            index === 0 ? { ...line, period: 27 } : line,
          ),
        });
      });
      expect(mockPersistedIndicatorSettings).toBeDefined();
      if (!mockPersistedIndicatorSettings) {
        return;
      }
      const savedMovingAverage = getTradingViewNativeIndicatorSettingsValue(
        mockPersistedIndicatorSettings,
      ).indicators.find(({ id }) => id === 'MA');
      expect(savedMovingAverage?.lines[0]?.period).toBe(27);
      expect(savedMovingAverage?.active).toBe(movingAverage.active);

      act(() => panelProps.onClose());
      expect(screen.queryByTestId('fullscreen-indicator-panel')).toBeNull();
    } finally {
      platform.restore();
    }
  });

  it.each(['unmount', 'source change'] as const)(
    'cancels pending indicator navigation after %s',
    (reason) => {
      jest.useFakeTimers();
      const chart = (fullscreen: boolean) => (
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
          nativeControlsLayoutMode="mobile"
          showNativeIndicatorQuickBar
          isNativeChartFullscreen={fullscreen}
          onNativeChartFullscreenChange={jest.fn()}
        />
      );
      const { rerender, unmount } = render(chart(true));
      fireEvent.click(
        screen.getByTestId('trading-view-native-indicator-settings-trigger'),
      );
      expect(mockPushModal).not.toHaveBeenCalled();
      if (reason === 'source change') {
        mockDataProviderKey = 'hyperliquid:BTC:mainnet';
      }
      rerender(chart(false));
      if (reason === 'unmount') {
        unmount();
      }
      act(() => jest.advanceTimersByTime(32));
      expect(mockPushModal).not.toHaveBeenCalled();
    },
  );

  it('resizes with sub-indicator panes when the parent grows the chart', () => {
    const source = {
      kind: 'hyperliquid' as const,
      coin: 'ETH',
      environment: 'mainnet' as const,
    };
    const { rerender } = render(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        nativeChartGrowsWithSubIndicators
      />,
    );
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ resizesWithSubIndicatorPanes: true }),
    );

    rerender(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        nativeChartGrowsWithSubIndicators
        isNativeChartFullscreen
      />,
    );
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ resizesWithSubIndicatorPanes: false }),
    );
  });

  it('preserves the toolbar settings element across chart updates and hides the button in fullscreen', () => {
    const onFullscreenChange = jest.fn();
    const toolbarExtra = <span data-testid="toolbar-extra" />;
    const source = {
      kind: 'market',
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'websocket',
    } as const;
    const chart = (isFullscreen = false) => (
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        enableNativeChartSettings
        nativeChartSettingsInToolbar
        mobileToolbarExtra={toolbarExtra}
        isNativeChartFullscreen={isFullscreen}
        onNativeChartFullscreenChange={onFullscreenChange}
      />
    );
    const getSettingsControl = () => {
      const props = mockTradingViewNativeChartControlsContainer.mock.calls.at(
        -1,
      )?.[0] as {
        mobileSettingsControl?: ReactElement<{ children?: ReactNode }>;
      };
      return props.mobileSettingsControl;
    };
    const getToolbarItems = () =>
      Children.toArray(getSettingsControl()?.props.children).filter(
        (child): child is ReactElement<{ placement?: string }> =>
          isValidElement<{ placement?: string }>(child),
      );
    const hasSettingsButton = () =>
      getToolbarItems().some(({ props }) => props.placement === 'toolbar');
    const hasToolbarExtra = () =>
      getToolbarItems().some(({ type }) => type === toolbarExtra.type);

    const { rerender } = render(chart());
    const settingsControl = getSettingsControl();
    expect(hasSettingsButton()).toBe(true);
    expect(hasToolbarExtra()).toBe(true);

    mockPoints = [{ o: 100, h: 110, l: 99, c: 105, v: 10, t: 1000 }];
    rerender(chart());
    expect(getSettingsControl()).toBe(settingsControl);

    rerender(chart(true));
    // The control itself must stay so the toolbar keeps its other actions hidden.
    expect(getSettingsControl()).toBeTruthy();
    expect(hasSettingsButton()).toBe(false);
    expect(hasToolbarExtra()).toBe(true);

    rerender(chart());
    expect(hasSettingsButton()).toBe(true);
    expect(onFullscreenChange).not.toHaveBeenCalled();
  });

  it('syncs quick bar selections with chart indicators, settings, and the sub-indicator cap', () => {
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        maxSelectableSubIndicatorCount={1}
      />,
    );

    const emaButton = screen.getByRole('button', { name: 'EMA' });
    const rsiButton = screen.getByRole('button', { name: 'RSI' });
    const secondaryIndicatorButton = screen.getByRole('button', {
      name: 'MACD',
    });
    fireEvent.click(rsiButton);
    expect(rsiButton.getAttribute('aria-pressed')).toBe('true');
    expect(secondaryIndicatorButton.hasAttribute('disabled')).toBe(true);
    expect(emaButton.hasAttribute('disabled')).toBe(false);
    fireEvent.click(secondaryIndicatorButton);
    fireEvent.click(emaButton);

    const chartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as ITradingViewNativeChartProps;
    expect(chartProps.indicatorSeries?.map(({ key }) => key)).toEqual([
      'ema-1',
      'ema-2',
      'ema-3',
    ]);
    expect(
      chartProps.subIndicatorPanes?.map(({ indicator }) => indicator),
    ).toEqual(['RSI']);
    expect(
      mockPersistedIndicatorSettings?.mainIndicators.find(
        ({ id }) => id === 'EMA',
      )?.active,
    ).toBe(true);
    expect(
      mockPersistedIndicatorSettings?.subIndicators.find(
        ({ id }) => id === 'RSI',
      )?.active,
    ).toBe(true);

    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onIndicatorChange: (indicator: 'EMA', active: boolean) => void;
      };
    act(() => controlsProps.onIndicatorChange('EMA', false));
    expect(emaButton.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(rsiButton);
    expect(rsiButton.getAttribute('aria-pressed')).toBe('false');
    expect(secondaryIndicatorButton.hasAttribute('disabled')).toBe(false);
    fireEvent.click(secondaryIndicatorButton);
    const updatedChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as ITradingViewNativeChartProps;
    expect(
      updatedChartProps.subIndicatorPanes?.map(({ indicator }) => indicator),
    ).toEqual(['MACD']);
  });

  it('uses visible panes for standalone Perps toggles, including secondary instances', () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    const value = createTradingViewNativeIndicatorSettingsValue();
    for (const item of value.indicators) {
      item.active = ['VOL', 'OBV', 'KDJ'].includes(item.id);
      if (item.id === 'VOL') {
        item.lines.forEach((line) => {
          line.enabled = false;
        });
      }
    }
    const settings = getTradingViewNativeIndicatorSettings(value);
    settings.subIndicators.push({
      active: true,
      id: 'MACD',
      instanceId: 'MACD#2',
      lines: {},
      parameters: {},
      transparency: 0,
    });
    jotaiDefaultStore.set(
      perpsTradingViewIndicatorSettingsPersistAtom.atom(),
      settings,
    );
    mockPoints = [{ c: 12, h: 13, l: 10, o: 11, t: 1000, v: 25 }];
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
        storageNamespace="perps"
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        maxSelectableSubIndicatorCount={4}
      />,
    );

    const macd = screen.getByRole('button', { name: 'MACD' });
    const rsi = screen.getByRole('button', { name: 'RSI' });
    const volume = screen.getByTestId(
      'trading-view-native-indicator-quick-bar-item-VOL',
    );
    expect(volume.getAttribute('aria-pressed')).toBe('false');
    expect(macd.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(rsi);
    expect(rsi.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(macd);
    expect(macd.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(volume);
    expect(volume.getAttribute('aria-pressed')).toBe('true');
    const chart = mockTradingViewNativeChart.mock
      .lastCall?.[0] as ITradingViewNativeChartProps;
    expect(chart.subIndicatorPanes).toHaveLength(4);
    expect(
      chart.subIndicatorPanes?.find((pane) => pane.indicator === 'VOL')?.series,
    ).toContainEqual(expect.objectContaining({ values: [25] }));
  });

  it('composes standalone Perps quick-bar taps while optimistic writes are pending', async () => {
    jest.replaceProperty(platformEnv, 'isNative', true);
    jest
      .spyOn(wrapAtomPro, 'shouldProxyAtomUpdateFromUiToBg')
      .mockReturnValue(true);

    const perpsAtom = perpsTradingViewIndicatorSettingsPersistAtom.atom();
    const initialValue = createTradingViewNativeIndicatorSettingsValue();
    initialValue.indicators.forEach((indicator) => {
      indicator.active = indicator.id === 'VOL' || indicator.id === 'OBV';
    });
    const storedSettings = getTradingViewNativeIndicatorSettings(initialValue);
    const ready = Promise.withResolvers<ITradingViewNativeIndicatorSettings>();
    jest
      .spyOn(perpsTradingViewIndicatorSettingsPersistAtom, 'get')
      .mockReturnValueOnce(ready.promise)
      .mockReturnValueOnce(ready.promise)
      .mockReturnValueOnce(ready.promise);
    const pending = Promise.withResolvers<void>();
    const setOptimistic = jest
      .spyOn(perpsTradingViewIndicatorSettingsPersistAtom, 'setOptimistic')
      .mockImplementation(async (settings) => {
        await Promise.resolve();
        jotaiDefaultStore.set(perpsAtom, settings);
        return pending.promise;
      });
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' }}
        storageNamespace="perps"
        nativeControlsLayoutMode="mobile"
        showNativeIndicatorQuickBar
        maxSelectableSubIndicatorCount={4}
      />,
    );

    const kdjButton = screen.getByRole('button', { name: 'KDJ' });
    const divergenceButton = screen.getByRole('button', { name: 'MACD' });
    act(() => {
      fireEvent.click(kdjButton);
      fireEvent.click(divergenceButton);
      // The second tap filled the last pane before the UI could disable RSI.
      fireEvent.click(screen.getByRole('button', { name: 'RSI' }));
    });

    expect(setOptimistic).not.toHaveBeenCalled();
    await act(async () => {
      ready.resolve(storedSettings);
      await ready.promise;
    });
    const getWrittenActiveSubIndicators = () =>
      setOptimistic.mock.calls.map(([settings]) =>
        settings.subIndicators
          .filter(({ active }) => active)
          .map(({ id }) => id)
          .toSorted(),
      );
    expect(getWrittenActiveSubIndicators()).toEqual([
      ['KDJ', 'OBV', 'VOL'],
      ['KDJ', 'MACD', 'OBV', 'VOL'],
    ]);
    expect(jotaiDefaultStore.get(perpsAtom)).toBe(
      setOptimistic.mock.calls[1]?.[0],
    );
    expect(divergenceButton.getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      fireEvent.click(divergenceButton);
    });
    expect(getWrittenActiveSubIndicators().slice(2)).toEqual([
      ['KDJ', 'OBV', 'VOL'],
    ]);
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    const logError = jest.spyOn(defaultLogger.app.error, 'log');
    setOptimistic.mockRejectedValueOnce(new Error('write rejected'));
    await act(async () => {
      fireEvent.click(divergenceButton);
    });
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      'Perps chart indicator persistence failed (Error)',
    );
    await act(async () => {
      fireEvent.click(divergenceButton);
    });
    expect(getWrittenActiveSubIndicators().slice(3)).toEqual([
      ['KDJ', 'MACD', 'OBV', 'VOL'],
      ['KDJ', 'MACD', 'OBV', 'VOL'],
    ]);
  });

  it('isolates Swap chart settings and indicators from Market across remounts', () => {
    mockInitialChartSettings = {
      ...createTradingViewNativeChartSettings(),
      chartType: 'line',
    };
    const marketIndicators = createTradingViewNativeIndicatorSettingsValue();
    marketIndicators.indicators.forEach((indicator) => {
      indicator.active = indicator.id === 'RSI';
    });
    mockInitialIndicatorSettings =
      getTradingViewNativeIndicatorSettings(marketIndicators);
    const source = {
      kind: 'hyperliquid',
      coin: 'ETH',
      environment: 'mainnet',
    } as const;
    const { rerender } = render(<TradingViewNativeContainer source={source} />);
    expect(
      mockTradingViewNativeChartControlsContainer,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeChartType: 'line',
        activeIndicatorValues: new Set(['RSI']),
      }),
    );

    rerender(
      <TradingViewNativeContainer source={source} storageNamespace="swap" />,
    );
    expect(
      mockTradingViewNativeChartControlsContainer,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeChartType: 'candlestick',
        activeIndicatorValues: new Set(),
      }),
    );
    expect(mockUseTradingViewNativeKLine).toHaveBeenLastCalledWith(
      expect.objectContaining({ storageNamespace: 'swap' }),
    );
    const swapControls =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onChartTypeChange: (chartType: ITradingViewNativeChartType) => void;
        onIndicatorChange: (indicator: 'EMA', active: boolean) => void;
      };
    act(() => {
      swapControls.onChartTypeChange('bars');
      swapControls.onIndicatorChange('EMA', true);
    });
    expect(mockPersistedSwapChartSettings?.chartType).toBe('bars');
    expect(
      mockPersistedSwapIndicatorSettings?.mainIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['EMA']);
    expect(mockPersistedChartSettings).toBeUndefined();
    expect(mockPersistedIndicatorSettings).toBeUndefined();

    rerender(<TradingViewNativeContainer source={source} />);
    expect(
      mockTradingViewNativeChartControlsContainer,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeChartType: 'line',
        activeIndicatorValues: new Set(['RSI']),
      }),
    );
    rerender(
      <TradingViewNativeContainer source={source} storageNamespace="swap" />,
    );
    expect(
      mockTradingViewNativeChartControlsContainer,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeChartType: 'bars',
        activeIndicatorValues: new Set(['EMA']),
      }),
    );
  });

  it('keeps the precision mask inside the fullscreen portal until metadata is ready', () => {
    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    const chart = (fullscreen: boolean, loading = true) => {
      const props = { isPricePrecisionLoading: loading };
      return (
        <TradingViewNativeContainer
          {...props}
          source={{ kind: 'hyperliquid', coin: 'ZEC', environment: 'mainnet' }}
          useFullscreenOverlay
          isNativeChartFullscreen={fullscreen}
          priceDecimalPlaces={loading ? undefined : 4}
          testID="chart"
        />
      );
    };
    const view = render(chart(true));
    const layer = screen.getByTestId('trading-view-native-fullscreen-layer');
    const chartTree = layer.firstElementChild;
    expect(layer.contains(screen.getByTestId('chart-loading'))).toBe(true);
    expect(view.container.contains(layer)).toBe(false);

    view.rerender(chart(false));
    expect(view.container.contains(screen.getByTestId('chart-loading'))).toBe(
      true,
    );
    view.rerender(chart(true));
    expect(layer.contains(screen.getByTestId('chart-loading'))).toBe(true);

    view.rerender(chart(true, false));
    expect(screen.queryByTestId('chart-loading')).toBeNull();
    expect(layer.firstElementChild).toBe(chartTree);
  });

  it('clears the loading mask when the native chart displays its unavailable state', () => {
    mockDataState = { status: 'idle' };
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'ZEC', environment: 'mainnet' }}
        testID="chart"
      />,
    );
    expect(screen.getByTestId('chart-loading')).toBeTruthy();

    const chartProps = mockTradingViewNativeChart.mock.lastCall?.[0] as
      | { onChartUnavailable: () => void }
      | undefined;
    act(() => chartProps?.onChartUnavailable());

    expect(screen.queryByTestId('chart-loading')).toBeNull();
  });

  it('shows the loading animation until the initial K-line points arrive', () => {
    mockDataState = { status: 'idle' };
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };
    const { rerender } = render(
      <TradingViewNativeContainer source={source} testID="chart" />,
    );

    expect(screen.getByTestId('chart-loading')).toBeTruthy();
    expect(
      screen.getByTestId('trading-view-native-loading-animation'),
    ).toBeTruthy();
    // The chart knows it is covered: it has not drawn what it will show.
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ isLoading: true }),
    );

    mockDataState = { status: 'loading' };
    rerender(
      <TradingViewNativeContainer source={{ ...source }} testID="chart" />,
    );
    expect(screen.getByTestId('chart-loading')).toBeTruthy();

    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    rerender(
      <TradingViewNativeContainer source={{ ...source }} testID="chart" />,
    );
    expect(screen.queryByTestId('chart-loading')).toBeNull();
    expect(mockTradingViewNativeChart.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ isLoading: false }),
    );
  });

  it('emits history prices when the latest point changes, not when the callback changes', () => {
    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };
    const firstOnPriceUpdate = jest.fn();
    const { rerender } = render(
      <TradingViewNativeContainer
        source={source}
        onPriceUpdate={firstOnPriceUpdate}
      />,
    );
    expect(firstOnPriceUpdate).toHaveBeenCalledTimes(1);
    expect(firstOnPriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 100, source: 'history', timestamp: 1 }),
    );

    // A retained route re-creating its callback must not replay the old close.
    const nextOnPriceUpdate = jest.fn();
    rerender(
      <TradingViewNativeContainer
        source={source}
        onPriceUpdate={nextOnPriceUpdate}
      />,
    );
    expect(nextOnPriceUpdate).not.toHaveBeenCalled();

    mockPoints = [
      ...mockPoints,
      { c: 101, h: 102, l: 100, o: 100, t: 2, v: 10 },
    ];
    rerender(
      <TradingViewNativeContainer
        source={{ ...source }}
        onPriceUpdate={nextOnPriceUpdate}
      />,
    );
    expect(nextOnPriceUpdate).toHaveBeenCalledTimes(1);
    expect(nextOnPriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 101, source: 'history', timestamp: 2 }),
    );
  });

  it('holds the close of kept Market candles until loaded history replaces them', () => {
    mockDataState = { status: 'stale' };
    mockIsShowingRecentChartData = true;
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    const handlePriceUpdate = jest.fn();
    const renderChart = () => (
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        onPriceUpdate={handlePriceUpdate}
      />
    );
    const { rerender } = render(renderChart());
    // Market detail keeps the first history price as its quote.
    expect(handlePriceUpdate).not.toHaveBeenCalled();

    // The loaded history ends on the same price and time as the kept candles.
    mockDataState = { status: 'live' };
    mockIsShowingRecentChartData = false;
    mockPoints = [{ ...mockPoints[0] }];
    rerender(renderChart());
    expect(handlePriceUpdate).toHaveBeenCalledTimes(1);
    expect(handlePriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 100, source: 'history', timestamp: 1 }),
    );

    handlePriceUpdate.mockClear();
    rerender(renderChart());
    expect(handlePriceUpdate).not.toHaveBeenCalled();
  });

  it('reports the frame its chart drew candles in, and whether they are kept ones', () => {
    const handleChartShown = jest.fn();
    const renderChart = (onChartShown?: typeof handleChartShown) => (
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        onChartShown={onChartShown}
      />
    );
    const getChartProps = () =>
      mockTradingViewNativeChart.mock.lastCall?.[0] as Pick<
        ITradingViewNativeChartProps,
        'onChartDrawn'
      >;
    // The loading state covers what the chart draws.
    mockDataState = { status: 'loading' };
    mockPoints = [];
    const { rerender, unmount } = render(renderChart(handleChartShown));
    expect(getChartProps().onChartDrawn).toBeUndefined();

    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    rerender(renderChart(handleChartShown));
    const { onChartDrawn } = getChartProps();
    expect(handleChartShown).not.toHaveBeenCalled();
    onChartDrawn?.(1234);
    expect(handleChartShown.mock.calls).toEqual([
      [{ isKeptData: false, shownAt: 1234 }],
    ]);
    // The next candles are not a new chart: another handler would report again.
    mockPoints = [{ ...mockPoints[0], c: 101 }];
    rerender(renderChart(handleChartShown));
    expect(getChartProps().onChartDrawn).toBe(onChartDrawn);
    unmount();

    mockIsShowingRecentChartData = true;
    const kept = render(renderChart(handleChartShown));
    const { onChartDrawn: onKeptChartDrawn } = getChartProps();
    // The refresh can arrive before the report of the kept candles' frame.
    mockIsShowingRecentChartData = false;
    kept.rerender(renderChart(handleChartShown));
    onKeptChartDrawn?.(1400);
    expect(handleChartShown).toHaveBeenLastCalledWith({
      isKeptData: true,
      shownAt: 1400,
    });
    kept.rerender(renderChart());
    expect(getChartProps().onChartDrawn).toBeUndefined();
  });

  it('reports the close of kept Perps candles as it did', () => {
    mockDataProviderKey = 'hyperliquid:mainnet:BTC';
    mockDataState = { status: 'stale' };
    mockIsShowingRecentChartData = true;
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    const handlePriceUpdate = jest.fn();
    render(
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
        storageNamespace="perps"
        onPriceUpdate={handlePriceUpdate}
      />,
    );
    expect(handlePriceUpdate).toHaveBeenCalledTimes(1);
    expect(handlePriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 100, source: 'history', timestamp: 1 }),
    );
  });

  it('renders a retryable error state when history has no points', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        testID="chart"
      />,
    );

    expect(screen.getByTestId('chart-error')).toBeTruthy();
    expect(screen.queryByTestId('chart-loading')).toBeNull();
    fireEvent.click(screen.getByTestId('chart-retry'));
    expect(mockHandleRetry).toHaveBeenCalledTimes(1);
  });

  it('passes localized candle abbreviations to the chart', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({
        candleLabels: {
          close: 'market.close_abbr',
          high: 'market.high_abbr',
          low: 'market.low_abbr',
          open: 'market.open_abbr',
          dataPanel: {
            amplitude: 'market_chart_candle_summary_amplitude__title',
            change: 'market_chart_candle_summary_change__title',
            changePercent: 'market_chart_candle_summary_change_percent__title',
            close: 'market_chart_candle_summary_close__title',
            high: 'market_chart_candle_summary_high__title',
            low: 'market_chart_candle_summary_low__title',
            open: 'market_chart_candle_summary_open__title',
            price: 'global.price',
            time: 'global.time',
            volume: 'market_chart_candle_summary_volume__title',
          },
        },
        locale: 'zh-CN',
      }),
    );
  });

  it('persists menu chart type changes and renders Heikin Ashi points', () => {
    mockDataState = { status: 'live' };
    mockPoints = [
      { c: 106, h: 110, l: 90, o: 100, t: 1, v: 10 },
      { c: 108, h: 112, l: 100, o: 106, t: 2, v: 20 },
    ];

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      activeChartType: ITradingViewNativeChartType;
      onChartTypeChange: (chartType: ITradingViewNativeChartType) => void;
    };
    expect(controlsProps.activeChartType).toBe('candlestick');

    act(() => controlsProps.onChartTypeChange('heikinAshi'));

    expect(mockPersistedChartSettings?.chartType).toBe('heikinAshi');
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        chartType: 'heikinAshi',
        points: [
          { c: 101.5, h: 110, l: 90, o: 103, t: 1, v: 10 },
          { c: 106.5, h: 112, l: 100, o: 102.25, t: 2, v: 20 },
        ],
        // The last trade, which the averaged close has moved away from.
        lastTradedPrice: 108,
      }),
    );
  });

  it('forwards the initial right-offset configuration to the chart', () => {
    const initialRightOffset = {
      type: 'chartWidthPercentage' as const,
      value: 5,
    };

    render(
      <TradingViewNativeContainer
        initialRightOffset={initialRightOffset}
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({ initialRightOffset }),
    );
  });

  it('forces candlesticks without changing the stored native chart preference', () => {
    mockChartType = 'line';

    render(
      <TradingViewNativeContainer
        forcedChartType="candlestick"
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({ chartType: 'candlestick' }),
    );
  });

  it('renders volume only as an explicitly selected sub-indicator', () => {
    mockDataState = { status: 'live' };
    mockPoints = [
      { c: 100, h: 101, l: 99, o: 100, t: 1000, v: 0 },
      { c: 101, h: 102, l: 100, o: 100, t: 2000, v: 0 },
    ];
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };
    const { rerender } = render(<TradingViewNativeContainer source={source} />);

    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ hasVolume: false }),
    );

    mockPoints = [...mockPoints, { ...mockPoints[1], t: 3000, v: 1 }];
    rerender(<TradingViewNativeContainer source={{ ...source }} />);

    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ hasVolume: false, subIndicatorPanes: [] }),
    );

    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onIndicatorChange: (indicator: 'VOL', desiredActive: boolean) => void;
    };
    act(() => controlsProps.onIndicatorChange('VOL', true));

    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      hasVolume: boolean;
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(chartProps.hasVolume).toBe(false);
    expect(
      chartProps.subIndicatorPanes.map(({ indicator }) => indicator),
    ).toEqual(['VOL']);
  });

  it.each([
    {
      expectedObv: [0, 10, 20, null, null],
      source: { kind: 'stock' as const, stockId: 'NVDA' },
    },
    {
      expectedObv: [0, 10, 20, 20, 20],
      source: {
        kind: 'hyperliquid' as const,
        coin: 'ETH',
        environment: 'mainnet' as const,
      },
    },
  ])(
    'reads zero volume on $source.kind bars for OBV',
    ({ expectedObv, source }) => {
      mockDataState = { status: 'live' };
      mockPoints = Array.from({ length: 5 }, (_, index) => ({
        c: 100 + index,
        h: 101 + index,
        l: 99 + index,
        o: 100 + index,
        t: 1000 + index * 3600,
        v: index < 3 ? 10 : 0,
      }));
      render(<TradingViewNativeContainer source={source} />);

      const controlsProps = mockTradingViewNativeChartControlsContainer.mock
        .calls[0][0] as {
        onIndicatorChange: (indicator: 'OBV', desiredActive: boolean) => void;
      };
      act(() => controlsProps.onIndicatorChange('OBV', true));

      const chartProps = mockTradingViewNativeChart.mock.calls.at(
        -1,
      )?.[0] as ITradingViewNativeChartProps;
      expect(
        chartProps.subIndicatorPanes?.[0]?.series.find(({ id }) => id === 'obv')
          ?.values,
      ).toEqual(expectedObv);
    },
  );

  it.each(['market', 'swap', 'perps'] as const)(
    'opens the %s mobile editor on the selected sub-indicator from its chart legend',
    (storageNamespace) => {
      render(
        <TradingViewNativeContainer
          storageNamespace={storageNamespace}
          nativeControlsLayoutMode="mobile"
          source={{
            kind: 'market',
            networkId: 'evm--1',
            tokenAddress: '0xabc',
            symbol: 'TOKEN',
            realtime: 'disabled',
          }}
        />,
      );

      const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
        onSubIndicatorSettingsPress: (indicator: 'RSI') => void;
      };
      act(() => chartProps.onSubIndicatorSettingsPress('RSI'));

      expect(mockPushModal).toHaveBeenCalledWith('MarketModal', {
        screen: 'MarketIndicatorSettings',
        params: { storageNamespace, indicatorId: 'RSI' },
      });
      expect(
        mockShowTradingViewNativeIndicatorSettingsDialog,
      ).not.toHaveBeenCalled();
    },
  );

  it.each(['market', 'swap', 'perps'] as const)(
    'opens the mobile settings list with the %s storage namespace',
    (storageNamespace) => {
      render(
        <TradingViewNativeContainer
          storageNamespace={storageNamespace}
          nativeControlsLayoutMode="mobile"
          source={{
            kind: 'market',
            networkId: 'evm--1',
            tokenAddress: '0xabc',
            symbol: 'TOKEN',
            realtime: 'disabled',
          }}
        />,
      );
      const controlsProps =
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          onIndicatorSettingsPress: () => void;
        };
      act(() => controlsProps.onIndicatorSettingsPress());
      expect(mockPushModal).toHaveBeenCalledWith('MarketModal', {
        screen: 'MarketIndicatorSettings',
        params: { storageNamespace },
      });
      expect(
        mockShowTradingViewNativeIndicatorSettingsDialog,
      ).not.toHaveBeenCalled();
    },
  );

  it('opens the full indicator editor from desktop chart controls', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        nativeControlsLayoutMode="desktop"
      />,
    );

    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onIndicatorSettingsPress: () => void;
      };
    act(() => controlsProps.onIndicatorSettingsPress());

    expect(
      mockShowTradingViewNativeIndicatorSettingsDialog,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        displayMode: 'full',
        initialIndicatorId: undefined,
      }),
    );
  });

  describe('a sub-indicator shown in two panes', () => {
    const marketSource = {
      kind: 'market',
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled',
    } as const;

    beforeEach(() => {
      mockInitialIndicatorSettings = {
        ...createTradingViewNativeIndicatorSettings(),
        subIndicators: [
          {
            active: true,
            id: 'MACD',
            lines: {},
            parameters: {},
            transparency: 0,
          },
          {
            active: true,
            id: 'MACD',
            instanceId: 'MACD#2',
            lines: {},
            parameters: { fastPeriod: 5 },
            transparency: 0,
          },
        ],
      };
    });

    it('draws each pane with its own settings and opens the pressed one on desktop', () => {
      render(
        <TradingViewNativeContainer
          source={marketSource}
          nativeControlsLayoutMode="desktop"
        />,
      );

      const chartProps = mockTradingViewNativeChart.mock.calls.at(
        -1,
      )?.[0] as ITradingViewNativeChartProps;
      expect(
        chartProps.subIndicatorPanes?.map(
          ({ indicator, inputValues, instanceId }) => [
            indicator,
            instanceId,
            inputValues.fastPeriod,
          ],
        ),
      ).toEqual([
        ['MACD', 'MACD', 12],
        ['MACD', 'MACD#2', 5],
      ]);

      act(() => chartProps.onSubIndicatorSettingsPress('MACD', 'MACD#2'));

      const dialogOptions = mockShowTradingViewNativeIndicatorSettingsDialog
        .mock.lastCall?.[0] as {
        displayMode: string;
        initialIndicatorId?: string;
        value: { indicators: { id: string; instanceOf?: string }[] };
      };
      expect(dialogOptions.displayMode).toBe('full');
      expect(dialogOptions.initialIndicatorId).toBe('MACD#2');
      expect(
        dialogOptions.value.indicators.find(({ id }) => id === 'MACD#2'),
      ).toMatchObject({ instanceOf: 'MACD' });
    });

    it('exports the data of each pane under its own column names', async () => {
      // Enough candles for both MACDs to have values.
      mockPoints = Array.from({ length: 60 }, (_, index) => {
        const close = 100 + index + Math.sin(index / 3) * 10;
        return {
          c: close,
          h: close + 1,
          l: close - 1,
          o: close,
          t: 1000 + index * 3600,
          v: 10,
        };
      });
      render(
        <TradingViewNativeLayoutsContext.Provider
          value={mockMarketExportController}
        >
          <TradingViewNativeContainer
            source={marketSource}
            nativeControlsLayoutMode="desktop"
          />
        </TradingViewNativeLayoutsContext.Provider>,
      );
      const layoutsControl = (
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          layoutsControl?: ReactElement<{ onExportChartData: () => void }>;
        }
      ).layoutsControl;
      await act(async () => {
        layoutsControl?.props.onExportChartData();
      });
      await waitFor(() =>
        expect(mockSaveChartDataCsv).toHaveBeenCalledTimes(1),
      );

      const [header, ...rows] = (mockSaveChartDataCsv.mock.calls[0]?.[0] ?? '')
        .split('\n')
        .map((row) => row.split(','));
      // The second pane goes by the name the indicator settings give it.
      expect(header.slice(6)).toEqual([
        'MACD DIF',
        'MACD DEA',
        'MACD',
        'MACD 2 DIF',
        'MACD 2 DEA',
        'MACD 2',
      ]);
      // Read by column name, both panes keep their own values: the fast
      // period is 12 in one and 5 in the other.
      const lastRow = Object.fromEntries(
        header.map((name, index) => [name, Number(rows.at(-1)?.[index])]),
      );
      expect(Number.isFinite(lastRow['MACD DIF'])).toBe(true);
      expect(Number.isFinite(lastRow['MACD 2 DIF'])).toBe(true);
      expect(lastRow['MACD 2 DIF']).not.toBe(lastRow['MACD DIF']);
    });

    it('counts panes saved in a desktop layout against a mobile limit', () => {
      // VOL and three MACD panes, as a desktop layout can save them, then
      // the same settings in a mobile layout that allows four panes.
      const subIndicator = (
        id: 'VOL' | 'MACD',
        instanceId?: string,
      ): ITradingViewNativeIndicatorSettings['subIndicators'][number] => ({
        active: true,
        id,
        ...(instanceId ? { instanceId } : {}),
        lines: {},
        parameters: {},
        transparency: 0,
      });
      mockInitialIndicatorSettings = {
        ...createTradingViewNativeIndicatorSettings(),
        subIndicators: [
          subIndicator('VOL'),
          subIndicator('MACD'),
          subIndicator('MACD', 'MACD#2'),
          subIndicator('MACD', 'MACD#3'),
        ],
      };
      render(
        <TradingViewNativeContainer
          source={marketSource}
          nativeControlsLayoutMode="mobile"
          showNativeIndicatorQuickBar
          maxSelectableSubIndicatorCount={4}
        />,
      );
      const paneIds = () =>
        (
          mockTradingViewNativeChart.mock.calls.at(
            -1,
          )?.[0] as ITradingViewNativeChartProps
        ).subIndicatorPanes?.map(({ instanceId }) => instanceId);
      const chip = (indicator: string) =>
        screen.getByTestId<HTMLButtonElement>(
          `trading-view-native-indicator-quick-bar-item-${indicator}`,
        );
      const controlsProps = () =>
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          subIndicatorPaneCounts?: Record<string, number>;
        };

      expect(paneIds()).toEqual(['VOL', 'MACD', 'MACD#2', 'MACD#3']);
      // The selection controls get the same count the quick bar uses.
      expect(controlsProps().subIndicatorPaneCounts).toEqual({
        MACD: 3,
        VOL: 1,
      });
      // All four panes are taken: the quick bar offers no fifth one, and the
      // indicators on show can still be turned off.
      expect(chip('RSI').disabled).toBe(true);
      expect(chip('MACD').disabled).toBe(false);
      fireEvent.click(chip('RSI'));
      expect(paneIds()).toEqual(['VOL', 'MACD', 'MACD#2', 'MACD#3']);

      // Turning MACD off frees its three panes.
      fireEvent.click(chip('MACD'));
      expect(paneIds()).toEqual(['VOL']);
      expect(controlsProps().subIndicatorPaneCounts).toBeUndefined();
      expect(chip('RSI').disabled).toBe(false);
      fireEvent.click(chip('RSI'));
      expect(paneIds()).toEqual(['VOL', 'RSI']);
    });

    it('counts both panes and edits the indicator itself on mobile', () => {
      const onSubIndicatorCountChange = jest.fn();
      render(
        <TradingViewNativeContainer
          source={marketSource}
          nativeControlsLayoutMode="mobile"
          onNativeSubIndicatorCountChange={onSubIndicatorCountChange}
        />,
      );
      expect(onSubIndicatorCountChange).toHaveBeenLastCalledWith(2);

      const chartProps = mockTradingViewNativeChart.mock.calls.at(
        -1,
      )?.[0] as ITradingViewNativeChartProps;
      act(() => chartProps.onSubIndicatorSettingsPress('MACD', 'MACD#2'));

      // The mobile editor has one entry per indicator.
      expect(mockPushModal).toHaveBeenCalledWith('MarketModal', {
        screen: 'MarketIndicatorSettings',
        params: { storageNamespace: 'market', indicatorId: 'MACD' },
      });
      expect(
        mockShowTradingViewNativeIndicatorSettingsDialog,
      ).not.toHaveBeenCalled();
    });
  });
  it('starts without indicators and updates series from indicator controls', () => {
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        indicatorSeries: [],
      }),
    );

    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onIndicatorChange: (indicator: 'EMA', desiredActive: boolean) => void;
    };
    act(() => controlsProps.onIndicatorChange('EMA', true));

    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      indicatorSeries: Array<{ key: string }>;
    };
    expect(chartProps.indicatorSeries.map(({ key }) => key)).toEqual([
      'ema-1',
      'ema-2',
      'ema-3',
    ]);
  });

  it.each([false, true])(
    'lays out VOL beside KST only when a volume plot is visible (MA enabled: %s)',
    (showVolumeMA) => {
      const settings = createTradingViewNativeIndicatorSettingsValue();
      for (const item of settings.indicators) {
        item.active = item.id === 'VOL' || item.id === 'KST';
        if (item.id === 'VOL') {
          for (const line of item.lines) {
            line.enabled = showVolumeMA && line.id === 'plot:movingAverage';
          }
        }
      }
      mockInitialIndicatorSettings =
        getTradingViewNativeIndicatorSettings(settings);
      const expected = showVolumeMA ? ['VOL', 'KST'] : ['KST'];
      expect(
        getTradingViewNativeVisibleSubIndicatorCount(
          mockInitialIndicatorSettings,
        ),
      ).toBe(expected.length);
      const onCountChange = jest.fn();
      render(
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
          onNativeSubIndicatorCountChange={onCountChange}
        />,
      );
      const chart = mockTradingViewNativeChart.mock
        .lastCall?.[0] as ITradingViewNativeChartProps;
      expect(chart.subIndicatorPanes?.map((pane) => pane.indicator)).toEqual(
        expected,
      );
      expect(onCountChange).toHaveBeenLastCalledWith(expected.length);
    },
  );

  it('restores volume bars on the first mobile tap when saved VOL plots are all hidden', () => {
    const platform = jest.replaceProperty(platformEnv, 'isNative', true);
    try {
      const settings = createTradingViewNativeIndicatorSettingsValue();
      for (const item of settings.indicators) {
        item.active = item.id === 'VOL';
        if (item.active)
          item.lines.forEach((line) => {
            line.enabled = false;
          });
      }
      mockInitialIndicatorSettings =
        getTradingViewNativeIndicatorSettings(settings);
      mockPoints = [{ c: 12, h: 13, l: 10, o: 11, t: 1000, v: 25 }];
      const onCountChange = jest.fn();
      render(
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
          showNativeIndicatorQuickBar
          maxSelectableSubIndicatorCount={1}
          onNativeSubIndicatorCountChange={onCountChange}
        />,
      );
      const chip = screen.getByTestId(
        'trading-view-native-indicator-quick-bar-item-VOL',
      );
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      expect(onCountChange).toHaveBeenLastCalledWith(0);
      fireEvent.click(chip);
      expect(chip.getAttribute('aria-pressed')).toBe('true');
      expect(onCountChange).toHaveBeenLastCalledWith(1);
      const chart = mockTradingViewNativeChart.mock
        .lastCall?.[0] as ITradingViewNativeChartProps;
      expect(chart.subIndicatorPanes?.[0]).toMatchObject({
        indicator: 'VOL',
        series: expect.arrayContaining([
          expect.objectContaining({ values: [25] }),
        ]),
      });
      const saved = mockPersistedIndicatorSettings?.subIndicators.find(
        ({ id }) => id === 'VOL',
      );
      expect(saved?.lines['plot:volume'].enabled).toBe(true);
      expect(saved?.lines['plot:movingAverage'].enabled).toBe(false);
      fireEvent.click(chip);
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      expect(onCountChange).toHaveBeenLastCalledWith(0);
    } finally {
      platform.restore();
    }
  });

  it('tracks visible sub-indicators without rebuilding main-chart series', () => {
    const handleSubIndicatorCountChange = jest.fn();
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        onNativeSubIndicatorCountChange={handleSubIndicatorCountChange}
      />,
    );

    const initialChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as { indicatorSeries: Array<{ key: string }> };
    expect(initialChartProps.indicatorSeries).toEqual([]);
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(0);

    const initialControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
        onIndicatorChange: (
          indicator: 'EMA' | 'RSI',
          desiredActive: boolean,
        ) => void;
      };
    act(() => initialControlsProps.onIndicatorChange('RSI', true));

    const activeControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
        onIndicatorChange: (
          indicator: 'EMA' | 'RSI',
          desiredActive: boolean,
        ) => void;
      };
    const activeChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as {
      indicatorSeries: Array<{ key: string }>;
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(activeControlsProps.activeIndicatorValues.has('RSI')).toBe(true);
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(1);
    expect(activeChartProps.indicatorSeries).toBe(
      initialChartProps.indicatorSeries,
    );
    expect(
      activeChartProps.subIndicatorPanes.map(({ indicator }) => indicator),
    ).toEqual(['RSI']);

    act(() => activeControlsProps.onIndicatorChange('RSI', false));

    const inactiveControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
      };
    const inactiveChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as {
      indicatorSeries: Array<{ key: string }>;
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(inactiveControlsProps.activeIndicatorValues.has('RSI')).toBe(false);
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(0);
    expect(inactiveChartProps.indicatorSeries).toBe(
      initialChartProps.indicatorSeries,
    );
    expect(inactiveChartProps.subIndicatorPanes).toEqual([]);
  });

  it('enforces the sub-indicator selection cap while keeping main indicators independent', () => {
    const handleSubIndicatorCountChange = jest.fn();
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        maxSelectableSubIndicatorCount={4}
        onNativeSubIndicatorCountChange={handleSubIndicatorCountChange}
      />,
    );

    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
        maxSelectableSubIndicatorCount?: number;
        onIndicatorChange: (indicator: string, desiredActive: boolean) => void;
      };
    expect(controlsProps.maxSelectableSubIndicatorCount).toBe(4);

    act(() => {
      controlsProps.onIndicatorChange('VOL', true);
      controlsProps.onIndicatorChange('MACD', true);
      controlsProps.onIndicatorChange('RSI', true);
      controlsProps.onIndicatorChange('OBV', true);
      controlsProps.onIndicatorChange('MFI', true);
      controlsProps.onIndicatorChange('EMA', true);
    });

    let latestControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
        onIndicatorChange: (indicator: string, desiredActive: boolean) => void;
      };
    expect([...latestControlsProps.activeIndicatorValues]).toEqual([
      'EMA',
      'VOL',
      'MACD',
      'RSI',
      'OBV',
    ]);
    expect(latestControlsProps.activeIndicatorValues.has('MFI')).toBe(false);
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(4);

    const cappedChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as {
      indicatorSeries: Array<{ key: string }>;
    };
    expect(cappedChartProps.indicatorSeries.map(({ key }) => key)).toEqual([
      'ema-1',
      'ema-2',
      'ema-3',
    ]);

    act(() => {
      latestControlsProps.onIndicatorChange('RSI', false);
      latestControlsProps.onIndicatorChange('MFI', true);
    });

    latestControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
        onIndicatorChange: (indicator: string, desiredActive: boolean) => void;
      };
    expect([...latestControlsProps.activeIndicatorValues]).toEqual([
      'EMA',
      'VOL',
      'MACD',
      'OBV',
      'MFI',
    ]);
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(4);
  });

  it('renders a snapshot above the selection cap in every layout', () => {
    const handleSubIndicatorCountChange = jest.fn();
    const activeSubIndicatorIds = new Set<string>(
      TRADING_VIEW_NATIVE_SUB_INDICATORS,
    );
    const settingsValue = createTradingViewNativeIndicatorSettingsValue();
    settingsValue.indicators.forEach((indicator) => {
      if (activeSubIndicatorIds.has(indicator.id)) {
        indicator.active = true;
      }
    });
    mockInitialIndicatorSettings =
      getTradingViewNativeIndicatorSettings(settingsValue);
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));

    const { rerender } = render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        maxSelectableSubIndicatorCount={4}
        nativeControlsLayoutMode="mobile"
        onNativeSubIndicatorCountChange={handleSubIndicatorCountChange}
      />,
    );

    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(
      chartProps.subIndicatorPanes.map(({ indicator }) => indicator),
    ).toEqual(TRADING_VIEW_NATIVE_SUB_INDICATORS);
    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
      };
    expect([...controlsProps.activeIndicatorValues]).toEqual(
      TRADING_VIEW_NATIVE_SUB_INDICATORS,
    );
    expect(handleSubIndicatorCountChange).toHaveBeenLastCalledWith(
      TRADING_VIEW_NATIVE_SUB_INDICATORS.length,
    );
    expect(
      mockInitialIndicatorSettings.subIndicators.filter(
        (indicator) => indicator.active,
      ),
    ).toHaveLength(TRADING_VIEW_NATIVE_SUB_INDICATORS.length);
    expect(mockPersistedIndicatorSettings).toBeUndefined();

    rerender(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        nativeControlsLayoutMode="desktop"
        onNativeSubIndicatorCountChange={handleSubIndicatorCountChange}
      />,
    );

    const desktopChartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as {
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(
      desktopChartProps.subIndicatorPanes.map(({ indicator }) => indicator),
    ).toEqual(TRADING_VIEW_NATIVE_SUB_INDICATORS);
    expect(mockPersistedIndicatorSettings).toBeUndefined();
  });

  it.each(['market', 'swap'] as const)(
    'returns the %s indicator persistence promise so navigation can wait for the background write',
    async (storageNamespace) => {
      let finishPersistence: (() => void) | undefined;
      mockIndicatorSettingsPersistence = new Promise<void>((resolve) => {
        finishPersistence = resolve;
      });
      render(
        <TradingViewNativeContainer
          source={{
            kind: 'market',
            networkId: 'evm--1',
            tokenAddress: '0xabc',
            symbol: 'TOKEN',
            realtime: 'disabled',
          }}
          storageNamespace={storageNamespace}
        />,
      );
      const controlsProps =
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          onIndicatorSelectionConfirm: (selection: {
            activeIndicatorValues: ReadonlySet<string>;
            replaceMainIndicators: boolean;
            replaceSubIndicators: boolean;
          }) => void | Promise<void>;
        };
      act(() => {
        expect(
          controlsProps.onIndicatorSelectionConfirm({
            activeIndicatorValues: new Set(['MA', 'RSI']),
            replaceMainIndicators: true,
            replaceSubIndicators: true,
          }),
        ).toBe(mockIndicatorSettingsPersistence);
      });
      await act(async () => finishPersistence?.());
    },
  );

  it('only removes the explicitly deselected indicator above the selection cap', () => {
    const activeSubIndicatorIds = new Set([
      'VOL',
      'MACD',
      'RSI',
      'StochRSI',
      'OBV',
    ]);
    const settingsValue = createTradingViewNativeIndicatorSettingsValue();
    settingsValue.indicators.forEach((indicator) => {
      if (activeSubIndicatorIds.has(indicator.id)) {
        indicator.active = true;
      }
    });
    mockInitialIndicatorSettings =
      getTradingViewNativeIndicatorSettings(settingsValue);
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 1,
    }));

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        maxSelectableSubIndicatorCount={4}
      />,
    );

    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onIndicatorSelectionConfirm: (selection: {
          activeIndicatorValues: ReadonlySet<string>;
          replaceMainIndicators: boolean;
          replaceSubIndicators: boolean;
        }) => void;
      };
    act(() => {
      controlsProps.onIndicatorSelectionConfirm({
        activeIndicatorValues: new Set([
          'MA',
          'VOL',
          'MACD',
          'RSI',
          'StochRSI',
        ]),
        replaceMainIndicators: true,
        replaceSubIndicators: false,
      });
    });

    expect(
      mockPersistedIndicatorSettings?.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL', 'MACD', 'RSI', 'StochRSI', 'OBV']);
    const updatedControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onIndicatorSelectionConfirm: (selection: {
          activeIndicatorValues: ReadonlySet<string>;
          replaceMainIndicators: boolean;
          replaceSubIndicators: boolean;
        }) => void;
      };
    act(() => {
      updatedControlsProps.onIndicatorSelectionConfirm({
        activeIndicatorValues: new Set(['MA', 'VOL', 'RSI', 'StochRSI', 'OBV']),
        replaceMainIndicators: false,
        replaceSubIndicators: true,
      });
    });

    const latestControlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        activeIndicatorValues: Set<string>;
      };
    expect([...latestControlsProps.activeIndicatorValues]).toEqual([
      'MA',
      'VOL',
      'RSI',
      'StochRSI',
      'OBV',
    ]);
    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      subIndicatorPanes: Array<{ indicator: string }>;
    };
    expect(
      chartProps.subIndicatorPanes.map(({ indicator }) => indicator),
    ).toEqual(['VOL', 'RSI', 'StochRSI', 'OBV']);
    expect(
      mockPersistedIndicatorSettings?.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL', 'RSI', 'StochRSI', 'OBV']);
  });

  it('preserves a sub-indicator instance and settings when visibility changes', () => {
    const settings = {
      inputs: { period: 7 },
      plots: { rsi: { visible: false } },
    };
    const instances: ITradingViewNativeSubIndicatorInstanceConfig[] = [
      { id: 'RSI', indicator: 'RSI', settings },
    ];

    const hiddenInstances = updateTradingViewNativeSubIndicatorInstances(
      instances,
      'RSI',
      false,
    );
    const blockedInstances = updateTradingViewNativeSubIndicatorInstances(
      hiddenInstances,
      'RSI',
      true,
      0,
    );
    const restoredInstances = updateTradingViewNativeSubIndicatorInstances(
      blockedInstances,
      'RSI',
      true,
      1,
    );

    expect(hiddenInstances).toEqual([
      { id: 'RSI', indicator: 'RSI', isVisible: false, settings },
    ]);
    expect(restoredInstances).toEqual([
      { id: 'RSI', indicator: 'RSI', isVisible: true, settings },
    ]);
    expect(blockedInstances).toBe(hiddenInstances);
    expect(restoredInstances[0].settings).toBe(settings);
  });

  it('forwards desktop controlled fullscreen props to chart controls', () => {
    const handleFullscreenChange = jest.fn();
    const fullscreenHeader = <div>Token info</div>;

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        isNativeChartFullscreen
        nativeControlsLayoutMode="desktop"
        nativeChartFullscreenHeader={fullscreenHeader}
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        isFullscreen: true,
        fullscreenHeader,
        onFullscreenChange: handleFullscreenChange,
      }),
    );
    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({
        isMobileLayout: false,
        compactPriceLabels: false,
      }),
    );
  });

  it.each(['app', 'narrow web'])(
    'keeps price labels over the plot when entering and leaving fullscreen on %s',
    (platform) => {
      const native = jest.replaceProperty(
        platformEnv,
        'isNative',
        platform === 'app',
      );
      const web = jest.replaceProperty(
        platformEnv,
        'isWeb',
        platform === 'narrow web',
      );
      mockGtMd = platform === 'app';
      try {
        const chart = (fullscreen: boolean) => (
          <TradingViewNativeContainer
            source={{
              kind: 'hyperliquid',
              coin: 'ETH',
              environment: 'mainnet',
            }}
            nativeControlsLayoutMode="mobile"
            compactPriceLabels={fullscreen ? undefined : true}
            isNativeChartFullscreen={fullscreen}
          />
        );
        const { rerender } = render(chart(false));
        const expected = expect.objectContaining({
          compactPriceLabels: true,
          showPriceLegend: true,
          timeAxisHeight: 24,
        });
        expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(expected);
        rerender(chart(true));
        expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(expected);
        rerender(chart(false));
        expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(expected);
      } finally {
        mockGtMd = true;
        web.restore();
        native.restore();
      }
    },
  );

  it('renders the mobile fullscreen control after initial loading finishes', () => {
    const handleFullscreenChange = jest.fn();
    mockDataState = { status: 'loading' };
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };

    const { rerender } = render(
      <TradingViewNativeContainer
        source={source}
        nativeControlsLayoutMode="mobile"
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );

    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        onFullscreenChange: undefined,
      }),
    );
    expect(
      screen.queryByTestId('trading-view-native-fullscreen-toggle'),
    ).toBeNull();
    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({ isMobileLayout: true }),
    );

    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    rerender(
      <TradingViewNativeContainer
        source={{ ...source }}
        nativeControlsLayoutMode="mobile"
        onNativeChartFullscreenChange={handleFullscreenChange}
      />,
    );
    expect(mockTradingViewNativeFullscreenButton).toHaveBeenCalledWith(
      expect.objectContaining({
        isFullscreen: false,
        visibleSubIndicatorCount: 0,
      }),
    );

    fireEvent.click(
      screen.getByTestId('trading-view-native-fullscreen-toggle'),
    );
    expect(handleFullscreenChange).toHaveBeenCalledWith(true);
  });

  it('hides the mobile fullscreen control while the chart shows its crosshair', () => {
    mockDataState = { status: 'live' };
    mockPoints = [{ c: 100, h: 101, l: 99, o: 100, t: 1, v: 10 }];
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        nativeControlsLayoutMode="mobile"
        onNativeChartFullscreenChange={jest.fn()}
      />,
    );
    const reportCrosshair = (isVisible: boolean) =>
      act(() =>
        (
          mockTradingViewNativeChart.mock.calls.at(
            -1,
          )?.[0] as ITradingViewNativeChartProps
        ).onCrosshairVisibleChange?.(isVisible),
      );
    const queryFullscreenToggle = () =>
      screen.queryByTestId('trading-view-native-fullscreen-toggle');
    expect(queryFullscreenToggle()).not.toBeNull();

    // The crosshair data panel can reach the corner the control sits in.
    reportCrosshair(true);
    expect(queryFullscreenToggle()).toBeNull();

    reportCrosshair(false);
    expect(queryFullscreenToggle()).not.toBeNull();
  });

  it('reuses the native runtime across fullscreen and resets it for another data provider', () => {
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };
    const onFullscreenChange = jest.fn();
    const chart = (isFullscreen: boolean) => (
      <TradingViewNativeContainer
        source={{ ...source }}
        nativeControlsLayoutMode="mobile"
        isNativeChartFullscreen={isFullscreen}
        onNativeChartFullscreenChange={onFullscreenChange}
      />
    );
    const getRuntimeRef = () =>
      (
        mockTradingViewNativeChart.mock.calls.at(
          -1,
        )?.[0] as ITradingViewNativeChartProps
      ).runtimeRef;
    const { rerender } = render(chart(false));
    const inlineRuntimeRef = getRuntimeRef();
    expect(inlineRuntimeRef).toBeDefined();

    rerender(chart(true));
    expect(getRuntimeRef()).toBe(inlineRuntimeRef);
    expect(
      screen.queryByTestId('trading-view-native-fullscreen-toggle'),
    ).toBeNull();
    expect(
      mockTradingViewNativeChartControlsContainer,
    ).toHaveBeenLastCalledWith(
      expect.objectContaining({ isFullscreen: true, onFullscreenChange }),
    );

    rerender(chart(false));
    expect(getRuntimeRef()).toBe(inlineRuntimeRef);
    mockDataProviderKey = 'market:evm--1:0xdef:OTHER';
    rerender(chart(false));
    expect(getRuntimeRef()).not.toBe(inlineRuntimeRef);
  });

  it.each([
    { isNative: true, storageNamespace: 'perps' as const },
    { isNative: true, storageNamespace: 'swap' as const },
    { isNative: true, storageNamespace: undefined },
    { isNative: false, storageNamespace: 'perps' as const },
    { isNative: false, storageNamespace: 'swap' as const },
    { isNative: false, storageNamespace: undefined },
  ])(
    'preserves the canvas on interval changes only on native (native=$isNative, namespace=$storageNamespace)',
    ({ isNative, storageNamespace }) => {
      const platform = jest.replaceProperty(platformEnv, 'isNative', isNative);
      const mounted = jest.fn(() => null);
      mockTradingViewNativeChart.mockImplementation(function Chart() {
        useState(mounted);
        return null;
      });
      const getRuntimeRef = () =>
        (
          mockTradingViewNativeChart.mock.calls.at(
            -1,
          )?.[0] as ITradingViewNativeChartProps
        ).runtimeRef;
      const chart = () => (
        <TradingViewNativeContainer
          source={{ kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' }}
          storageNamespace={storageNamespace}
        />
      );
      try {
        const { rerender } = render(chart());
        expect(mounted).toHaveBeenCalledTimes(1);
        const runtimeRef = getRuntimeRef();
        mockCandleIntervalSeconds = 60;
        rerender(chart());
        expect(mounted).toHaveBeenCalledTimes(isNative ? 1 : 2);
        expect(getRuntimeRef() === runtimeRef).toBe(isNative);

        // Another symbol always owns a fresh canvas and viewport.
        const mountCount = mounted.mock.calls.length;
        const intervalRuntimeRef = getRuntimeRef();
        mockDataProviderKey = 'hyperliquid:ETH:mainnet';
        rerender(chart());
        expect(mounted).toHaveBeenCalledTimes(mountCount + 1);
        expect(getRuntimeRef()).not.toBe(intervalRuntimeRef);
      } finally {
        platform.restore();
        mockTradingViewNativeChart.mockImplementation(() => null);
      }
    },
  );

  it('hands the pane heights to the chart web remounts on an interval change', () => {
    const platform = jest.replaceProperty(platformEnv, 'isNative', false);
    const getPanesCache = () =>
      (
        mockTradingViewNativeChart.mock.calls.at(
          -1,
        )?.[0] as ITradingViewNativeChartProps
      ).indicatorPanesCache;
    const chart = () => (
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'SOL', environment: 'mainnet' }}
        storageNamespace="perps"
      />
    );
    try {
      const { rerender } = render(chart());
      const panesCache = getPanesCache();
      expect(panesCache).toBeInstanceOf(Map);
      mockCandleIntervalSeconds = 14_400;
      rerender(chart());
      expect(getPanesCache()).toBe(panesCache);
      mockDataProviderKey = 'hyperliquid:ETH:mainnet';
      rerender(chart());
      expect(getPanesCache()).toBe(panesCache);
    } finally {
      platform.restore();
    }
  });

  it('keeps the chart on the interval before until compared symbols have the new one', () => {
    jest.useFakeTimers();
    const hourPoints = [{ c: 2, h: 2, l: 2, o: 2, t: 3600, v: 1 }];
    const fourHourPoints = [{ c: 3, h: 3, l: 3, o: 3, t: 14_400, v: 1 }];
    const compared = (
      status: ITradingViewNativeCompareSeriesSnapshot['status'],
      points: IMarketTokenKLineDataPoint[],
    ) =>
      new Map<string, ITradingViewNativeCompareSeriesSnapshot>([
        ['hyperliquid:mainnet:ETH', { points, status, unloadedRanges: [] }],
      ]);
    const chart = () => (
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin: 'SOL', environment: 'mainnet' }}
        storageNamespace="perps"
      />
    );
    const lastChartProps = () =>
      mockTradingViewNativeChart.mock.calls.at(
        -1,
      )?.[0] as ITradingViewNativeChartProps;
    mockDataState = { status: 'live' };
    mockPoints = hourPoints;
    mockCandleTimeMode = 'fixed';
    mockCompareSeriesData = compared('ready', hourPoints);
    const { rerender } = render(chart());
    expect(lastChartProps()).toMatchObject({
      candleIntervalSeconds: 3600,
      candleTimeMode: 'fixed',
      isSwitchingInterval: false,
      points: hourPoints,
    });

    // 4H candles of the chart's own symbol are in, ETH's are still loading.
    // The candles the chart goes on showing keep their time mode.
    mockActiveInterval = '240';
    mockDisplayedInterval = '240';
    mockCandleIntervalSeconds = 14_400;
    mockCandleTimeMode = 'calendar';
    mockPoints = fourHourPoints;
    mockCompareSeriesData = compared('loading', []);
    rerender(chart());
    expect(lastChartProps()).toMatchObject({
      candleIntervalSeconds: 3600,
      candleTimeMode: 'fixed',
      isSwitchingInterval: true,
      points: hourPoints,
    });

    mockCompareSeriesData = compared('ready', fourHourPoints);
    rerender(chart());
    expect(lastChartProps()).toMatchObject({
      candleIntervalSeconds: 14_400,
      candleTimeMode: 'calendar',
      isSwitchingInterval: false,
      points: fourHourPoints,
    });
  });

  describe('a chart with a compared symbol', () => {
    const ETH_KEY = 'hyperliquid:mainnet:ETH';
    const points = [{ c: 2, h: 2, l: 2, o: 2, t: 3600, v: 1 }];
    const compareSymbolProvider: ITradingViewNativeCompareSymbolProvider = {
      getDefaultSymbols: async () => [],
      searchSymbols: async () => [],
    };
    const chart = (coin = 'SOL') => (
      <TradingViewNativeContainer
        source={{ kind: 'hyperliquid', coin, environment: 'mainnet' }}
        storageNamespace="perps"
        nativeControlsLayoutMode="desktop"
        compareSymbolProvider={compareSymbolProvider}
      />
    );
    const lastChartProps = () =>
      mockTradingViewNativeChart.mock.calls.at(
        -1,
      )?.[0] as ITradingViewNativeChartProps;
    const compared = (
      status: ITradingViewNativeCompareSeriesSnapshot['status'],
      candles: IMarketTokenKLineDataPoint[] = [],
    ) =>
      new Map<string, ITradingViewNativeCompareSeriesSnapshot>([
        [ETH_KEY, { points: candles, status, unloadedRanges: [] }],
      ]);
    const saveCompared = (...symbols: { hidden?: boolean }[]) => {
      const saved = symbols.map((symbol) => ({
        color: '#3179F5',
        key: ETH_KEY,
        mode: 'pane',
        source: { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
        symbol: 'ETHUSDC',
        ...symbol,
      }));
      jest
        .spyOn(appStorage, 'getItem')
        .mockImplementation(async (key: string) =>
          key === 'trading-view-native-compare:v1:perps'
            ? JSON.stringify(saved)
            : null,
        );
      jest.spyOn(appStorage, 'setItem').mockResolvedValue(undefined);
    };
    const renderChart = async () => {
      mockDataState = { status: 'live' };
      mockPoints = points;
      const view = render(chart());
      // The chart's own candles are in, what is compared with them is not
      // read yet.
      expect(lastChartProps()).toMatchObject({ isLoading: true, points });
      await act(async () => undefined);
      return view;
    };

    it('is loading until the symbol has its candles', async () => {
      saveCompared({});
      const { rerender } = await renderChart();
      expect(lastChartProps().compareSymbols).toHaveLength(1);
      expect(lastChartProps().isLoading).toBe(true);
      for (const status of ['idle', 'loading'] as const) {
        mockCompareSeriesData = compared(status);
        rerender(chart());
        expect(lastChartProps().isLoading).toBe(true);
      }
      mockCompareSeriesData = compared('ready', points);
      rerender(chart());
      expect(lastChartProps().isLoading).toBe(false);
    });

    it.each([
      ['failed and is sent again', 'retrying'],
      ['failed for good', 'error'],
      ['came back empty', 'ready'],
    ] as const)(
      'does not wait for a symbol whose request %s',
      async (_, status) => {
        saveCompared({});
        mockCompareSeriesData = compared('loading');
        const { rerender } = await renderChart();
        expect(lastChartProps().isLoading).toBe(true);
        mockCompareSeriesData = compared(status);
        rerender(chart());
        expect(lastChartProps().isLoading).toBe(false);
      },
    );

    it.each(['remove', 'toggleHidden'] as const)(
      'does not wait for a symbol any longer after %s in its legend',
      async (type) => {
        saveCompared({});
        mockCompareSeriesData = compared('loading');
        await renderChart();
        expect(lastChartProps().isLoading).toBe(true);
        await act(async () => {
          lastChartProps().onCompareLegendAction?.({ key: ETH_KEY, type });
        });
        expect(lastChartProps().compareSymbols).toHaveLength(
          type === 'remove' ? 0 : 1,
        );
        expect(lastChartProps().isLoading).toBe(false);
      },
    );

    it('does not wait for the symbol the chart itself moves to', async () => {
      saveCompared({});
      mockCompareSeriesData = compared('loading');
      const { rerender } = await renderChart();
      expect(lastChartProps().isLoading).toBe(true);
      rerender(chart('ETH'));
      expect(lastChartProps().compareSymbols).toHaveLength(0);
      expect(lastChartProps().isLoading).toBe(false);
    });

    it('does not wait for a symbol saved hidden, nor without any', async () => {
      saveCompared({ hidden: true });
      const { unmount } = await renderChart();
      expect(lastChartProps().compareSymbols).toHaveLength(1);
      expect(lastChartProps().isLoading).toBe(false);
      unmount();

      saveCompared();
      await renderChart();
      expect(lastChartProps().compareSymbols).toHaveLength(0);
      expect(lastChartProps().isLoading).toBe(false);
    });

    it('waits for no symbol when the chart has no candles of its own', async () => {
      // A compared symbol loads the time the chart's own candles span.
      saveCompared({});
      mockCompareSeriesData = compared('idle');
      render(chart());
      await act(async () => undefined);
      expect(lastChartProps()).toMatchObject({ isLoading: false, points: [] });
    });
  });

  it('renders chart settings inside the opted-in mobile native chart', () => {
    const handleChartSwitch = jest.fn();
    const source = {
      kind: 'market' as const,
      networkId: 'evm--1',
      tokenAddress: '0xabc',
      symbol: 'TOKEN',
      realtime: 'disabled' as const,
    };

    render(
      <TradingViewNativeContainer
        source={source}
        enableNativeChartSettings
        isChartSwitchDisabled
        nativeControlsLayoutMode="mobile"
        onChartSwitch={handleChartSwitch}
      />,
    );

    expect(mockTradingViewNativeChartSettingsButton).toHaveBeenCalledWith({
      enableNavigationButtons: true,
      enablePreviousClose: false,
      isChartSwitchDisabled: true,
      onChartSwitch: handleChartSwitch,
      priceAxisWidth: 0,
    });

    mockTradingViewNativeChartSettingsButton.mockClear();
    render(
      <TradingViewNativeContainer
        source={source}
        enableNativeChartSettings
        nativeControlsLayoutMode="desktop"
      />,
    );

    expect(mockTradingViewNativeChartSettingsButton).not.toHaveBeenCalled();
  });

  it('keeps the settings trigger on its fallback until plot width is ready', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        enableNativeChartSettings
        nativeControlsLayoutMode="mobile"
      />,
    );

    act(() => {
      mockChartAreaOnLayout?.({
        nativeEvent: { layout: { height: 240, width: 360 } },
      });
    });
    expect(mockTradingViewNativeChartSettingsButton).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceAxisWidth: 0 }),
    );

    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      onChartWidthChange: (width: number) => void;
    };
    act(() => {
      chartProps.onChartWidthChange(300);
    });
    expect(mockTradingViewNativeChartSettingsButton).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceAxisWidth: 60 }),
    );
  });

  it('maps calendar submissions to native viewport targets', () => {
    const goToTimestamp = 1_751_328_000;
    const halfSevenDays = (7 * 24 * 60 * 60) / 2;
    mockDataState = { status: 'stale' };
    mockPoints = [
      {
        o: 100,
        h: 101,
        l: 99,
        c: 100,
        v: 10,
        t: 1000,
      },
    ];
    mockViewportRequest = {
      requestId: 1,
      target: { kind: 'timestamp', timestamp: 1000 },
    };

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onCalendarPanelOpen: () => void;
      onCalendarPanelSubmit: (payload: {
        panel: 'goToDate' | 'timeRange';
        timestamp?: number;
        from?: number;
        to?: number;
      }) => void;
    };
    controlsProps.onCalendarPanelOpen();
    controlsProps.onCalendarPanelSubmit({
      panel: 'goToDate',
      timestamp: goToTimestamp,
    });
    controlsProps.onCalendarPanelSubmit({
      panel: 'timeRange',
      from: 100,
      to: 200,
    });

    expect(mockHandleViewportTargetChange).toHaveBeenNthCalledWith(1, {
      kind: 'timeRange',
      from: goToTimestamp - halfSevenDays,
      to: goToTimestamp + halfSevenDays,
    });
    expect(mockHandleViewportTargetChange).toHaveBeenNthCalledWith(2, {
      kind: 'timeRange',
      from: 100,
      to: 200,
    });
    expect(mockHandleHistoryBoundaryPrefetch).toHaveBeenCalledTimes(1);
    expect(controlsProps).toEqual(
      expect.objectContaining({
        calendarAvailableTimeRange: { from: 100 },
      }),
    );
    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({
        onViewportRequestApplied: mockHandleViewportRequestApplied,
        viewportRequest: mockViewportRequest,
      }),
    );
  });

  it('opens the calendar time range on the candles in view', () => {
    const daySeconds = 24 * 60 * 60;
    mockActiveInterval = '1D';
    mockDataState = { status: 'stale' };
    mockPoints = [{ o: 100, h: 101, l: 99, c: 100, v: 10, t: 1000 }];

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    const getCalendarInitialTimeRange = () =>
      (
        mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
          getCalendarInitialTimeRange: () =>
            | { from: number; to: number }
            | undefined;
        }
      ).getCalendarInitialTimeRange();

    expect(getCalendarInitialTimeRange()).toBeUndefined();
    // A plot with no candle in view must not open on the nearest loaded one.
    expect(mockGetVisibleTimeRange).toHaveBeenLastCalledWith({
      requireCandleInView: true,
    });

    // The range in view ends at the last candle's close.
    mockVisibleTimeRange = { from: 1000, to: 1000 + 30 * daySeconds };
    expect(getCalendarInitialTimeRange()).toEqual({
      from: 1000,
      to: 1000 + 29 * daySeconds,
    });
  });

  it('switches to the V2 adaptive interval before navigating to a date', () => {
    const timestamp = 1_751_328_000;
    const halfSevenDays = (7 * 24 * 60 * 60) / 2;
    const handleIntervalChange = jest.fn();
    mockActiveInterval = '1';
    mockDataState = { status: 'stale' };
    mockPoints = [
      {
        o: 100,
        h: 101,
        l: 99,
        c: 100,
        v: 10,
        t: timestamp,
      },
    ];

    const renderChart = () => (
      <TradingViewNativeContainer
        source={{
          kind: 'market' as const,
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled' as const,
        }}
        onIntervalChange={handleIntervalChange}
      />
    );
    const { rerender } = render(renderChart());
    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onCalendarPanelSubmit: (payload: {
        panel: 'goToDate';
        timestamp: number;
      }) => void;
    };

    act(() => {
      controlsProps.onCalendarPanelSubmit({
        panel: 'goToDate',
        timestamp,
      });
    });

    expect(mockHandleIntervalChange).toHaveBeenCalledWith('60', {
      skipNextHistoryRequest: true,
    });
    expect(handleIntervalChange).toHaveBeenCalledWith({
      fromInterval: '1',
      toInterval: '60',
    });
    expect(mockHandleViewportTargetChange).not.toHaveBeenCalled();

    mockActiveInterval = '60';
    rerender(renderChart());

    expect(mockHandleViewportTargetChange).toHaveBeenCalledWith({
      kind: 'timeRange',
      from: timestamp - halfSevenDays,
      to: timestamp + halfSevenDays,
    });
  });

  it('reports only interval picks from the chart controls as selections', () => {
    const timestamp = 1_751_328_000;
    const handleIntervalSelect = jest.fn();
    mockActiveInterval = '1';
    mockDataState = { status: 'stale' };
    mockPoints = [{ o: 100, h: 101, l: 99, c: 100, v: 10, t: timestamp }];

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market' as const,
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled' as const,
        }}
        onIntervalSelect={handleIntervalSelect}
      />,
    );
    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onIntervalChange: (interval: string) => void;
      onCalendarPanelSubmit: (payload: {
        panel: 'goToDate';
        timestamp: number;
      }) => void;
    };

    // The calendar picks its own interval; that is not a user selection.
    act(() => {
      controlsProps.onCalendarPanelSubmit({ panel: 'goToDate', timestamp });
    });
    expect(mockHandleIntervalChange).toHaveBeenCalledTimes(1);
    expect(handleIntervalSelect).not.toHaveBeenCalled();

    // Re-picking the active interval changes nothing.
    act(() => {
      controlsProps.onIntervalChange('1');
    });
    expect(handleIntervalSelect).not.toHaveBeenCalled();

    act(() => {
      controlsProps.onIntervalChange('15');
    });
    expect(handleIntervalSelect).toHaveBeenCalledTimes(1);
    expect(handleIntervalSelect).toHaveBeenCalledWith('15');
  });

  it('switches to the V2 adaptive interval before navigating a large time range', () => {
    const from = 1_751_328_000;
    const to = from + 2 * 24 * 60 * 60;
    const handleIntervalChange = jest.fn();
    mockActiveInterval = '1';
    mockDataState = { status: 'stale' };
    mockPoints = [
      {
        o: 100,
        h: 101,
        l: 99,
        c: 100,
        v: 10,
        t: to,
      },
    ];

    const renderChart = () => (
      <TradingViewNativeContainer
        source={{
          kind: 'market' as const,
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled' as const,
        }}
        onIntervalChange={handleIntervalChange}
      />
    );
    const { rerender } = render(renderChart());
    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onCalendarPanelSubmit: (payload: {
        panel: 'timeRange';
        from: number;
        to: number;
      }) => void;
    };

    act(() => {
      controlsProps.onCalendarPanelSubmit({
        panel: 'timeRange',
        from,
        to,
      });
    });

    expect(mockHandleIntervalChange).toHaveBeenCalledWith('15', {
      skipNextHistoryRequest: true,
    });
    expect(handleIntervalChange).toHaveBeenCalledWith({
      fromInterval: '1',
      toInterval: '15',
    });
    expect(mockHandleViewportTargetChange).not.toHaveBeenCalled();

    mockActiveInterval = '15';
    rerender(renderChart());

    expect(mockHandleViewportTargetChange).toHaveBeenCalledWith({
      kind: 'timeRange',
      from,
      to,
    });
  });

  it('uses the measured chart width when choosing an adaptive interval', () => {
    const from = 1_751_328_000;
    const to = from + 2 * 24 * 60 * 60;
    mockActiveInterval = '1';
    mockDataState = { status: 'stale' };
    mockPoints = [];

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );
    const chartProps = mockTradingViewNativeChart.mock.calls.at(-1)?.[0] as {
      onChartWidthChange: (width: number) => void;
    };
    act(() => chartProps.onChartWidthChange(320));
    const controlsProps =
      mockTradingViewNativeChartControlsContainer.mock.calls.at(-1)?.[0] as {
        onCalendarPanelSubmit: (payload: {
          panel: 'timeRange';
          from: number;
          to: number;
        }) => void;
      };
    act(() => {
      controlsProps.onCalendarPanelSubmit({
        panel: 'timeRange',
        from,
        to,
      });
    });

    expect(mockHandleIntervalChange).toHaveBeenCalledWith('15', {
      skipNextHistoryRequest: true,
    });
  });

  it('discards a pending calendar target when the data provider changes', () => {
    const from = 1_751_328_000;
    const to = from + 2 * 24 * 60 * 60;
    mockActiveInterval = '1';
    mockDataState = { status: 'stale' };
    mockPoints = [];

    const renderChart = () => (
      <TradingViewNativeContainer
        source={{
          kind: 'market' as const,
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled' as const,
        }}
      />
    );
    const { rerender } = render(renderChart());
    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onCalendarPanelSubmit: (payload: {
        panel: 'timeRange';
        from: number;
        to: number;
      }) => void;
    };
    act(() => {
      controlsProps.onCalendarPanelSubmit({
        panel: 'timeRange',
        from,
        to,
      });
    });

    mockDataProviderKey = 'market:evm--1:0xdef:OTHER';
    mockActiveInterval = '15';
    rerender(renderChart());

    expect(mockHandleViewportTargetChange).not.toHaveBeenCalled();
  });

  it('does not replace an interval that is already coarser than the range preset', () => {
    const from = 1_751_328_000;
    const to = from + 2 * 24 * 60 * 60;
    mockActiveInterval = '240';
    mockDataState = { status: 'stale' };
    mockPoints = [
      {
        o: 100,
        h: 101,
        l: 99,
        c: 100,
        v: 10,
        t: to,
      },
    ];

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );
    const controlsProps = mockTradingViewNativeChartControlsContainer.mock
      .calls[0][0] as {
      onCalendarPanelSubmit: (payload: {
        panel: 'timeRange';
        from: number;
        to: number;
      }) => void;
    };

    controlsProps.onCalendarPanelSubmit({
      panel: 'timeRange',
      from,
      to,
    });

    expect(mockHandleIntervalChange).not.toHaveBeenCalled();
    expect(mockHandleViewportTargetChange).toHaveBeenCalledWith({
      kind: 'timeRange',
      from,
      to,
    });
  });

  it('reports the same latest close rendered by the chart for history and realtime updates', () => {
    const historyPoint = {
      o: 99,
      h: 101,
      l: 98,
      c: 100,
      v: 10,
      t: 1000,
    };
    const realtimePoint = {
      o: 100,
      h: 103,
      l: 99,
      c: 102,
      v: 12,
      t: 2000,
    };
    const handlePriceUpdate = jest.fn();
    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(1500);
    mockDataState = { status: 'stale', lastUpdatedAt: 1500 };
    mockPoints = [historyPoint];

    const renderChart = () => (
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'websocket',
        }}
        onPriceUpdate={handlePriceUpdate}
      />
    );
    const { rerender } = render(renderChart());

    expect(handlePriceUpdate).toHaveBeenLastCalledWith({
      price: historyPoint.c,
      receivedAt: 1500,
      source: 'history',
      timestamp: historyPoint.t,
    });
    expect(mockTradingViewNativeChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ currentPriceLabel: '100.00' }),
    );

    handlePriceUpdate.mockClear();
    dateNowSpy.mockReturnValue(2500);
    act(() => {
      mockRealtimePointListener?.(realtimePoint);
      mockDataState = { status: 'live', lastUpdatedAt: 2500 };
      mockPoints = [historyPoint, realtimePoint];
    });
    rerender(renderChart());

    expect(handlePriceUpdate).toHaveBeenCalledTimes(1);
    expect(handlePriceUpdate).toHaveBeenLastCalledWith({
      price: realtimePoint.c,
      receivedAt: 2500,
      source: 'realtime',
      timestamp: realtimePoint.t,
    });

    handlePriceUpdate.mockClear();
    dateNowSpy.mockReturnValue(3000);
    act(() => {
      mockRealtimePointListener?.(realtimePoint);
      mockDataState = { status: 'live', lastUpdatedAt: 3000 };
    });
    rerender(renderChart());

    expect(handlePriceUpdate).toHaveBeenCalledTimes(1);
    expect(handlePriceUpdate).toHaveBeenLastCalledWith({
      price: realtimePoint.c,
      receivedAt: 3000,
      source: 'realtime',
      timestamp: realtimePoint.t,
    });
  });

  it('keeps the committed price callback while a replacement render is suspended', async () => {
    const currentPriceUpdate = jest.fn();
    const pendingPriceUpdate = jest.fn();
    const suspendedRender = jest.fn();
    const suspension = new Promise<void>(() => undefined);
    function SuspendedContent({ shouldSuspend }: { shouldSuspend: boolean }) {
      if (shouldSuspend) {
        suspendedRender();
        use(suspension);
      }
      return null;
    }
    const renderChart = (
      onPriceUpdate: typeof currentPriceUpdate,
      shouldSuspend = false,
    ) => (
      <Suspense fallback={null}>
        <TradingViewNativeContainer
          source={{
            kind: 'market',
            networkId: 'evm--1',
            tokenAddress: '0xabc',
            symbol: 'TOKEN',
            realtime: 'websocket',
          }}
          onPriceUpdate={onPriceUpdate}
        />
        <SuspendedContent shouldSuspend={shouldSuspend} />
      </Suspense>
    );
    const { rerender } = render(renderChart(currentPriceUpdate));
    const currentListener = mockRealtimePointListener;
    currentPriceUpdate.mockClear();

    await act(async () => {
      startTransition(() => rerender(renderChart(pendingPriceUpdate, true)));
    });

    expect(suspendedRender).toHaveBeenCalled();
    const point = { o: 100, h: 106, l: 99, c: 105, v: 12, t: 2000 };
    act(() => currentListener?.(point));
    expect(currentPriceUpdate).toHaveBeenCalledTimes(1);
    expect(currentPriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: point.c, source: 'realtime' }),
    );
    expect(pendingPriceUpdate).not.toHaveBeenCalled();

    rerender(renderChart(pendingPriceUpdate));
    pendingPriceUpdate.mockClear();
    act(() => currentListener?.({ ...point, c: 110 }));
    expect(pendingPriceUpdate).toHaveBeenCalledTimes(1);
    expect(pendingPriceUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 110, source: 'realtime' }),
    );
  });

  it('hides saved indicators in compact mode and restores them in default mode', () => {
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 10,
    }));
    const settings = createTradingViewNativeIndicatorSettingsValue();
    settings.indicators.forEach((indicator) => {
      indicator.active = ['EMA', 'RSI', 'VOL'].includes(indicator.id);
    });
    mockInitialIndicatorSettings =
      getTradingViewNativeIndicatorSettings(settings);
    const onNativeSubIndicatorCountChange = jest.fn();
    const source = {
      kind: 'hyperliquid',
      coin: 'ETH',
      environment: 'mainnet',
    } as const;

    const { rerender } = render(
      <TradingViewNativeContainer
        nativeChartDisplayMode="compact"
        nativeControlsLayoutMode="mobile"
        source={source}
        showNativeIndicatorQuickBar
        onNativeChartFullscreenChange={jest.fn()}
        onNativeSubIndicatorCountChange={onNativeSubIndicatorCountChange}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({
        compactPriceLabels: true,
        extendTimeAxisBorderToCanvasEdge: true,
        hasVolume: false,
        indicatorSeries: [],
        subIndicatorPanes: [],
        priceAxisFontSize: 11,
        priceAxisTickCount: 4,
        showLegend: false,
        timeAxisFontSize: 11,
        timeAxisHeight: 20,
        timeAxisBorderWidth: 0.5,
      }),
    );
    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({ compactMobileLayout: true }),
    );
    expect(mockTradingViewNativeFullscreenButton).toHaveBeenCalledWith(
      expect.objectContaining({
        timeAxisHeight: 20,
        visibleSubIndicatorCount: 0,
      }),
    );
    expect(onNativeSubIndicatorCountChange).toHaveBeenLastCalledWith(0);
    expect(
      screen.queryByTestId('trading-view-native-indicator-quick-bar'),
    ).toBeNull();
    expect(
      screen.queryByTestId('trading-view-native-indicator-settings-trigger'),
    ).toBeNull();
    expect(mockPersistedIndicatorSettings).toBeUndefined();

    rerender(
      <TradingViewNativeContainer
        nativeControlsLayoutMode="mobile"
        source={source}
        showNativeIndicatorQuickBar
        onNativeSubIndicatorCountChange={onNativeSubIndicatorCountChange}
      />,
    );
    const chartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as ITradingViewNativeChartProps;
    expect(chartProps.indicatorSeries?.map(({ key }) => key)).toEqual([
      'ema-1',
      'ema-2',
      'ema-3',
    ]);
    expect(
      chartProps.subIndicatorPanes?.map(({ indicator }) => indicator),
    ).toEqual(['VOL', 'RSI']);
    expect(onNativeSubIndicatorCountChange).toHaveBeenLastCalledWith(2);
    expect(
      screen.queryByTestId('trading-view-native-indicator-quick-bar'),
    ).not.toBeNull();
    expect(mockPersistedIndicatorSettings).toBeUndefined();
  });
  it('draws saved main indicators on opted-in compact charts without sub panes', () => {
    mockDataState = { status: 'live' };
    mockPoints = Array.from({ length: 25 }, (_, index) => ({
      c: 100 + index,
      h: 101 + index,
      l: 99 + index,
      o: 100 + index,
      t: 1000 + index,
      v: 10,
    }));
    const settings = createTradingViewNativeIndicatorSettingsValue();
    settings.indicators.forEach((indicator) => {
      indicator.active = ['EMA', 'RSI', 'VOL'].includes(indicator.id);
    });
    mockInitialIndicatorSettings =
      getTradingViewNativeIndicatorSettings(settings);
    const onNativeSubIndicatorCountChange = jest.fn();

    render(
      <TradingViewNativeContainer
        nativeChartDisplayMode="compact"
        showCompactMainIndicators
        nativeControlsLayoutMode="mobile"
        source={{
          kind: 'hyperliquid',
          coin: 'ETH',
          environment: 'mainnet',
        }}
        showNativeIndicatorQuickBar
        onNativeSubIndicatorCountChange={onNativeSubIndicatorCountChange}
      />,
    );

    const chartProps = mockTradingViewNativeChart.mock.calls.at(
      -1,
    )?.[0] as ITradingViewNativeChartProps;
    expect(chartProps.indicatorSeries?.map(({ key }) => key)).toEqual([
      'ema-1',
      'ema-2',
      'ema-3',
    ]);
    expect(chartProps.subIndicatorPanes).toEqual([]);
    // Only the indicators' legend rows, without the candle's price row.
    expect(chartProps.showLegend).toBe(true);
    expect(chartProps.showPriceLegend).toBe(false);
    expect(onNativeSubIndicatorCountChange).toHaveBeenLastCalledWith(0);
    expect(
      screen.queryByTestId('trading-view-native-indicator-quick-bar'),
    ).toBeNull();
    expect(mockPersistedIndicatorSettings).toBeUndefined();
  });
  it.each([true, false])(
    'uses the price axis font size for mobile time ticks (dense indicators: %s)',
    (denseIndicators) => {
      const platform = jest.replaceProperty(platformEnv, 'isNative', true);
      try {
        render(
          <TradingViewNativeContainer
            source={{
              kind: 'hyperliquid',
              coin: 'ETH',
              environment: 'mainnet',
            }}
            mobileControlsAppearance={{
              denseIndicators,
              settingsButton: {},
              fullscreenButton: {},
              renderIntervals: () => <div />,
            }}
          />,
        );
        expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
          expect.objectContaining({
            priceAxisFontSize: 11,
            timeAxisFontSize: 11,
          }),
        );
      } finally {
        platform.restore();
      }
    },
  );
  it('keeps shared chart defaults outside compact mode', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
      />,
    );

    expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
      expect.objectContaining({
        compactPriceLabels: false,
        extendTimeAxisBorderToCanvasEdge: false,
        priceAxisFontSize: undefined,
        priceAxisTickCount: undefined,
        showLegend: true,
        showPriceLegend: true,
        timeAxisFontSize: undefined,
        timeAxisHeight: 24,
        timeAxisBorderWidth: undefined,
      }),
    );
    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({ compactMobileLayout: false }),
    );
  });
  it.each([['isWeb'], ['isDesktop']] as const)(
    'extends time axis border to canvas edge on %s without compact width',
    (platformFlag) => {
      const platform = jest.replaceProperty(platformEnv, platformFlag, true);
      try {
        render(
          <TradingViewNativeContainer
            source={{
              kind: 'market',
              networkId: 'evm--1',
              tokenAddress: '0xabc',
              symbol: 'TOKEN',
              realtime: 'disabled',
            }}
          />,
        );

        expect(mockTradingViewNativeChart).toHaveBeenCalledWith(
          expect.objectContaining({
            extendTimeAxisBorderToCanvasEdge: true,
            timeAxisBorderWidth: undefined,
          }),
        );
      } finally {
        platform.restore();
      }
    },
  );
  it('forwards the native close action to chart controls', () => {
    const handleChartClose = jest.fn();

    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        onNativeChartClose={handleChartClose}
      />,
    );

    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        onChartClose: handleChartClose,
      }),
    );
  });
  it('forwards native close-control visibility to chart controls', () => {
    render(
      <TradingViewNativeContainer
        source={{
          kind: 'market',
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          symbol: 'TOKEN',
          realtime: 'disabled',
        }}
        onNativeChartClose={jest.fn()}
        showNativeChartCloseControl={false}
      />,
    );

    expect(mockTradingViewNativeChartControlsContainer).toHaveBeenCalledWith(
      expect.objectContaining({
        showChartCloseControl: false,
      }),
    );
  });

  it('renders the empty interval hint instead of loading or error when status is empty', () => {
    mockDataState = { status: 'empty' };
    mockPoints = [];
    const view = render(
      <TradingViewNativeContainer
        testID="native-kline"
        source={{
          kind: 'market',
          networkId: 'sol--101',
          tokenAddress: '5dvXTZ-EMBER',
          symbol: 'EMBER',
          realtime: 'disabled',
        }}
      />,
    );

    expect(view.getByTestId('native-kline-empty')).toBeTruthy();
    expect(view.queryByTestId('native-kline-loading')).toBeNull();
    expect(view.queryByTestId('native-kline-error')).toBeNull();
  });
});
