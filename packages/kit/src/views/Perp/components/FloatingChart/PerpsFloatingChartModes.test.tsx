/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, cleanup, render, renderHook } from '@testing-library/react';

import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { startPerpsFloatingChartOnEngine } from './perpsFloatingChartMode';
import {
  PerpsFloatingDepthChart,
  PerpsFloatingTradingViewChart,
  usePerpsFloatingChartMode,
} from './PerpsFloatingChartModes';

type ITradeInstrument = {
  mode: 'perp' | 'spot';
  coin: string;
  universe?: { baseName: string; quoteName: string };
};

let mockIsDesktop = false;
let mockTradeInstrument: ITradeInstrument = { mode: 'perp', coin: 'BTC' };
let mockTradingViewProps: Record<string, unknown> | undefined;
let mockDepthProps: Record<string, unknown> | undefined;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isDesktop() {
      return mockIsDesktop;
    },
  },
}));
jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    XStack: Box,
    YStack: Box,
    // The app's own visibility, for charts in the page's document.
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
  };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
  () => ({
    TRADING_VIEW_CHART_CONTROLS_HEIGHT: 44,
    TradingViewChartModeSelect: ({ chartMode }: { chartMode: string }) => (
      <div data-testid="chart-mode-select">{chartMode}</div>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/TradingViewPerpsV2',
  () => ({
    TradingViewPerpsV2: (props: Record<string, unknown>) => {
      mockTradingViewProps = props;
      return <div data-testid="trading-view">{String(props.symbol)}</div>;
    },
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [mockTradeInstrument],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0xabc' }],
  usePerpsCandlesWebviewReloadHookAtom: () => [{ reloadHook: 100 }],
}));
jest.mock('../PerpOrderBook', () => ({
  PerpDepthChartContent: (props: Record<string, unknown>) => {
    mockDepthProps = props;
    return <div data-testid="depth-chart" />;
  },
}));
jest.mock('./perpsFloatingChartInstrument', () => ({
  getPerpsFloatingChartIntervalNamespace: () => 'perps:panel:floating',
}));

describe('the floating window chart mode', () => {
  beforeEach(() => {
    mockIsDesktop = false;
    startPerpsFloatingChartOnEngine('native');
  });

  it("starts on the page chart's engine and keeps its own from then on", () => {
    startPerpsFloatingChartOnEngine('tradingView');
    const { result } = renderHook(() => usePerpsFloatingChartMode('BTC'));
    expect(result.current.engine).toBe('tradingView');
    expect(result.current.select.value).toBe('tradingView');
    expect(result.current.select.items.map((item) => item.value)).toEqual([
      'native',
      'tradingView',
      'depth',
    ]);
    expect(result.current.select.items[0].label).toBe(
      ETranslations.market_chart_original,
    );

    // The page's chart moving to another engine leaves the open window.
    startPerpsFloatingChartOnEngine('native');
    act(() => result.current.select.onChange('native'));
    expect(result.current.engine).toBe('native');
    act(() => result.current.onChartSwitch?.());
    expect(result.current.engine).toBe('tradingView');
  });

  it('offers the depth chart of a perpetual and leaves it on a spot pair', () => {
    const { result, rerender } = renderHook(
      ({ coin }) => usePerpsFloatingChartMode(coin),
      { initialProps: { coin: 'BTC' } },
    );
    act(() => result.current.select.onChange('depth'));
    expect(result.current.showsDepthChart).toBe(true);
    expect(result.current.select.value).toBe('depth');
    expect(result.current.engine).toBe('native');

    // As on the page: a spot pair has no depth chart and shows its engine.
    rerender({ coin: '@107' });
    expect(result.current.showsDepthChart).toBe(false);
    expect(result.current.select.value).toBe('native');
    expect(result.current.select.items.map((item) => item.value)).toEqual([
      'native',
      'tradingView',
    ]);
    rerender({ coin: 'ETH' });
    expect(result.current.showsDepthChart).toBe(false);
  });

  it('offers no TradingView where the window cannot frame it', () => {
    mockIsDesktop = true;
    startPerpsFloatingChartOnEngine('tradingView');
    const { result, rerender } = renderHook(
      ({ coin }) => usePerpsFloatingChartMode(coin),
      { initialProps: { coin: 'BTC' } },
    );
    expect(result.current.engine).toBe('native');
    expect(result.current.select.items.map((item) => item.value)).toEqual([
      'native',
      'depth',
    ]);
    act(() => result.current.select.onChange('tradingView'));
    expect(result.current.engine).toBe('native');

    // Nothing to switch to on a spot pair: no switch.
    rerender({ coin: '@107' });
    expect(result.current.select.items).toHaveLength(1);
    expect(result.current.onChartSwitch).toBeUndefined();
  });
});

describe('the floating window views', () => {
  beforeEach(() => {
    mockTradeInstrument = { mode: 'perp', coin: 'BTC' };
    mockTradingViewProps = undefined;
    mockDepthProps = undefined;
  });
  afterEach(cleanup);

  it('shows the TradingView chart read-only, on the interval of the window', () => {
    const onChartSwitch = jest.fn();
    render(
      <PerpsFloatingTradingViewChart
        coin="BTC"
        onChartSwitch={onChartSwitch}
      />,
    );
    expect(mockTradingViewProps).toMatchObject({
      symbol: 'BTC',
      userAddress: '0xabc',
      enablePerpsTradingUi: false,
      enableNativeChartControls: true,
      intervalStorageNamespace: 'perps:panel:floating',
      onChartSwitch,
      webviewKey: '100',
    });
    // No full screen and no floating button inside the window.
    expect(mockTradingViewProps?.onNativeChartFullscreenChange).toBeUndefined();
    expect(mockTradingViewProps?.nativeControlsTrailing).toBeUndefined();
  });

  it("names a spot pair as the page does once it trades the window's token", () => {
    mockTradeInstrument = {
      mode: 'spot',
      coin: '@107',
      universe: { baseName: 'HYPE', quoteName: 'USDC' },
    };
    const { rerender } = render(<PerpsFloatingTradingViewChart coin="@107" />);
    expect(mockTradingViewProps).toMatchObject({
      symbol: '@107',
      displayPair: 'HYPE/USDC',
      displayCoin: 'HYPE',
    });
    rerender(<PerpsFloatingTradingViewChart coin="@1" />);
    expect(mockTradingViewProps?.displayPair).toBeUndefined();
  });

  it('streams the order book only while the window shows', () => {
    const hostDocument = document.implementation.createHTMLDocument('');
    let visibilityState: DocumentVisibilityState = 'visible';
    Object.defineProperty(hostDocument, 'visibilityState', {
      get: () => visibilityState,
    });
    const { getByTestId, queryByTestId } = render(
      <HostDocumentProvider value={hostDocument}>
        <PerpsFloatingDepthChart
          coin="BTC"
          engine="tradingView"
          onChartSwitch={jest.fn()}
        />
      </HostDocumentProvider>,
    );
    expect(getByTestId('chart-mode-select').textContent).toBe('tradingView');
    expect(mockDepthProps).toMatchObject({
      instrument: mockTradeInstrument,
      visible: true,
      showHeader: false,
    });

    act(() => {
      visibilityState = 'hidden';
      hostDocument.dispatchEvent(new Event('visibilitychange'));
    });
    expect(queryByTestId('depth-chart')).toBeNull();
    act(() => {
      visibilityState = 'visible';
      hostDocument.dispatchEvent(new Event('visibilitychange'));
    });
    expect(queryByTestId('depth-chart')).not.toBeNull();
  });

  it('waits for the page to trade the token before showing its depth', () => {
    mockTradeInstrument = { mode: 'perp', coin: 'ETH' };
    const { queryByTestId } = render(
      <PerpsFloatingDepthChart coin="BTC" engine="native" />,
    );
    expect(queryByTestId('depth-chart')).toBeNull();
    expect(queryByTestId('chart-mode-select')).toBeNull();
  });
});
