/** @jest-environment jsdom */

import { useContext } from 'react';
import type { Context, ReactNode } from 'react';

import { act, cleanup, render } from '@testing-library/react';

import type { ITradingViewNativeProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { IFloatingChartHost } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import { FLOATING_CHART_TITLE_HEIGHT } from '@onekeyhq/shared/src/modules/FloatingChart/web/floatingChartWindowModule';

import { PerpsFloatingChartWindow } from './PerpsFloatingChartWindow';

const mockStopMirror = jest.fn();
const mockMirrorDocument = jest.fn(
  (_source: Document, _target: Window) => mockStopMirror,
);
const mockCompareSymbolProvider = { getDefaultSymbols: jest.fn() };
let mockChartProps: ITradingViewNativeProps | undefined;
type IMockChartModeSelect = { value: string } | null;
let mockChartModeSelect: IMockChartModeSelect = null;
const mockChartSwitch = jest.fn();
let mockMode = {
  engine: 'native',
  showsDepthChart: false,
  select: { value: 'native' },
  onChartSwitch: mockChartSwitch as (() => void) | undefined,
};
const mockStorage = new Map<string, unknown>();
const mockStorageSet = jest.fn((key: string, value: unknown) =>
  mockStorage.set(key, value),
);
const mockTokenSync = jest.fn<void, []>();
// A token's metadata stays on its way unless a test hands it over.
const mockGetSymbolMeta = jest.fn(
  (_: { coin: string }) => new Promise<unknown>(() => {}),
);

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    h,
    testID,
  }: {
    children?: ReactNode;
    h?: number;
    testID?: string;
  }) => (
    <div data-testid={testID} data-height={h}>
      {children}
    </div>
  );
  return { SizableText: Box, XStack: Box, YStack: Box };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls',
  () => ({
    TradingViewChartModeSelectContext: jest
      .requireActual<typeof import('react')>('react')
      .createContext(null),
  }),
);
jest.mock('./PerpsFloatingChartModes', () => ({
  usePerpsFloatingChartMode: () => mockMode,
  PerpsFloatingTradingViewChart: ({
    coin,
    onChartSwitch,
  }: {
    coin: string;
    onChartSwitch?: () => void;
  }) => (
    <div data-testid="floating-trading-view" data-switch={!!onChartSwitch}>
      {coin}
    </div>
  ),
  PerpsFloatingDepthChart: ({
    coin,
    engine,
  }: {
    coin: string;
    engine: string;
  }) => (
    <div data-testid="floating-depth">
      {coin} over {engine}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNative: (props: ITradingViewNativeProps) => {
    mockChartProps = props;
    const { TradingViewChartModeSelectContext } = jest.requireMock<{
      TradingViewChartModeSelectContext: Context<IMockChartModeSelect>;
    }>('@onekeyhq/kit/src/components/TradingView/TradingViewChartControls');
    // eslint-disable-next-line react-hooks/rules-of-hooks
    mockChartModeSelect = useContext(TradingViewChartModeSelectContext);
    const { source, testID } = props as ITradingViewNativeProps & {
      source: { coin: string };
    };
    return <div data-testid={testID}>chart of {source.coin}</div>;
  },
}));
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getBoolean: (key: string) => mockStorage.get(key),
      set: (key: string, value: unknown) => mockStorageSet(key, value),
    },
  },
}));
jest.mock('../../hooks/usePerpsChartCompareSymbolProvider', () => ({
  usePerpsChartCompareSymbolProvider: () => mockCompareSymbolProvider,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useTradingViewNativeSettings',
  () => ({
    useTradingViewNativeIndicatorSettings: () => [{}, () => undefined],
  }),
);
jest.mock(
  '@onekeyhq/shared/src/modules/FloatingChart/web/mirrorDocument',
  () => ({
    mirrorDocument: (source: Document, target: Window) =>
      mockMirrorDocument(source, target),
  }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getSymbolMeta: (params: { coin: string }) => mockGetSymbolMeta(params),
    },
  },
}));
jest.mock('../../hooks/usePerpsNativeChartLines', () => ({
  usePerpsNativeChartLines: () => ({ chartComponents: [] }),
}));
jest.mock('../../hooks/usePerpsNativeChartMarks', () => ({
  usePerpsNativeChartMarks: () => [],
}));
jest.mock('../../hooks/usePerpsNativeChartMetadata', () => ({
  usePerpsNativeChartMetadata: () => ({ priceDecimalPlaces: 2 }),
}));
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../PerpChartTradeSettingsPopover', () => ({
  PerpChartTradeSettingsPopover: () => null,
}));
jest.mock('./perpsFloatingChartInstrument', () => ({
  PERPS_FLOATING_CHART_PANEL_ID: 'floating',
}));
jest.mock('./usePerpsFloatingChartTokenSync', () => ({
  usePerpsFloatingChartTokenSync: () => mockTokenSync(),
}));

/** An empty window of the page, as the floating chart module hands it over. */
function createHost(titleBarShowsTitle: boolean): IFloatingChartHost {
  const windowDocument = document.implementation.createHTMLDocument('');
  return {
    window: { document: windowDocument } as unknown as Window,
    title: 'BTC-USDC',
    titleBarShowsTitle,
  };
}

const find = (host: IFloatingChartHost, testID: string) =>
  host.window.document.body.querySelector(`[data-testid="${testID}"]`);

describe('floating chart window of the web and the desktop app', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockChartProps = undefined;
    mockChartModeSelect = null;
    mockMode = {
      engine: 'native',
      showsDepthChart: false,
      select: { value: 'native' },
      onChartSwitch: mockChartSwitch,
    };
  });
  afterEach(cleanup);

  it('names the token above the chart when the title bar shows the site', () => {
    const host = createHost(false);
    const { container } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    const title = find(host, 'perp-floating-chart-window-title');
    expect(title?.textContent).toBe('BTC-USDC');
    // The row the window module adds to the chart's size on the page.
    expect(Number(title?.parentElement?.getAttribute('data-height'))).toBe(
      FLOATING_CHART_TITLE_HEIGHT,
    );
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
    // In the window, in the page's styles; nothing of it on the page.
    expect(container.textContent).toBe('');
    expect(mockMirrorDocument).toHaveBeenCalledWith(document, host.window);
  });

  it('leaves the token to a title bar that shows it', () => {
    const host = createHost(true);
    render(<PerpsFloatingChartWindow coin="BTC" host={host} />);
    expect(find(host, 'perp-floating-chart-window-title')).toBeNull();
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of BTC',
    );
  });

  it('leaves the window as it found it', () => {
    const host = createHost(true);
    const { unmount } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(host.window.document.body.childElementCount).toBe(1);
    unmount();
    expect(host.window.document.body.childElementCount).toBe(0);
    expect(mockStopMirror).toHaveBeenCalledTimes(1);
  });

  it('runs the trade token sync and shows the chart of the coin it is given', () => {
    const host = createHost(true);
    const { rerender } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    expect(mockTokenSync).toHaveBeenCalled();

    // Moved to the page's next token, it shows that token's chart.
    rerender(<PerpsFloatingChartWindow coin="ETH" host={host} />);
    expect(find(host, 'perp-floating-chart-window-chart')?.textContent).toBe(
      'chart of ETH',
    );
  });

  it('offers the compare symbols of the Perps page', () => {
    render(<PerpsFloatingChartWindow coin="BTC" host={createHost(true)} />);
    expect(mockChartProps?.compareSymbolProvider).toBe(
      mockCompareSymbolProvider,
    );
  });

  it('keeps its drawing tools collapsed until opened there, apart from the page', () => {
    const { unmount } = render(
      <PerpsFloatingChartWindow coin="BTC" host={createHost(true)} />,
    );
    expect(mockChartProps?.enableDrawings).toBe(true);
    expect(mockChartProps?.drawingToolsCollapse?.isCollapsed).toBe(true);

    act(() => mockChartProps?.drawingToolsCollapse?.onCollapsedChange(false));
    expect(mockChartProps?.drawingToolsCollapse?.isCollapsed).toBe(false);
    expect(mockStorageSet).toHaveBeenCalledWith(
      'onekey_floating_chart_drawing_toolbar_collapsed',
      false,
    );

    // The next window opens them as they were left.
    unmount();
    render(<PerpsFloatingChartWindow coin="ETH" host={createHost(true)} />);
    expect(mockChartProps?.drawingToolsCollapse?.isCollapsed).toBe(false);
  });

  it("shows the window's own chart view and offers its switch", () => {
    const host = createHost(true);
    const { rerender } = render(
      <PerpsFloatingChartWindow coin="BTC" host={host} />,
    );
    // The Original chart, with the window's view in its switch.
    expect(mockChartProps?.onChartSwitch).toBe(mockChartSwitch);
    expect(mockChartModeSelect).toBe(mockMode.select);

    mockMode = {
      ...mockMode,
      engine: 'tradingView',
      select: { value: 'tradingView' },
    };
    rerender(<PerpsFloatingChartWindow coin="ETH" host={host} />);
    expect(find(host, 'floating-trading-view')?.textContent).toBe('ETH');
    expect(find(host, 'perp-floating-chart-window-chart')).toBeNull();

    // The depth chart keeps the engine it leaves for the switch.
    mockMode = {
      ...mockMode,
      showsDepthChart: true,
      select: { value: 'depth' },
    };
    rerender(<PerpsFloatingChartWindow coin="ETH" host={host} />);
    expect(find(host, 'floating-depth')?.textContent).toBe(
      'ETH over tradingView',
    );
    expect(find(host, 'floating-trading-view')).toBeNull();
  });

  describe('the name on the price label among compared symbols', () => {
    it('is the one in the chart header of the page', () => {
      render(
        <PerpsFloatingChartWindow coin="xyz:NVDA" host={createHost(true)} />,
      );
      expect(mockChartProps?.compareMainSymbolLabel).toBe('NVDAUSDC');
    });

    // OK-68471: a reopened spot chart was named by its index, `@107`.
    it('waits for the spot pair rather than show it by its index', async () => {
      let loadMeta: (meta: unknown) => void = () => {};
      mockGetSymbolMeta.mockReturnValueOnce(
        new Promise((resolve) => {
          loadMeta = resolve;
        }),
      );
      render(<PerpsFloatingChartWindow coin="@107" host={createHost(true)} />);
      // An empty name leaves the label without one.
      expect(mockChartProps?.compareMainSymbolLabel).toBe('');

      await act(async () =>
        loadMeta({
          coin: '@107',
          assetId: 10_107,
          spotUniverse: {
            name: '@107',
            baseName: 'HYPE',
            quoteName: 'USDC',
            baseSzDecimals: 2,
          },
        }),
      );
      expect(mockChartProps?.compareMainSymbolLabel).toBe('HYPE/USDC');
    });
  });
});
