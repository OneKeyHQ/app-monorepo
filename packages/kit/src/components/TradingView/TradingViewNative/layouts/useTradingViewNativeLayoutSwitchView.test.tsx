/**
 * @jest-environment jsdom
 */

import {
  Suspense,
  startTransition,
  use,
  useMemo,
  useRef,
  useState,
} from 'react';

import { act, render, screen } from '@testing-library/react';

import { TradingViewNativeLayoutChartsFrame } from './TradingViewNativeLayoutChartsFrame';
import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';
import { copyTradingViewNativeChartsPicture } from './TradingViewNativeLayoutSwitchCover';
import { useTradingViewNativeChartSettled } from './useTradingViewNativeChartSettled';
import { useTradingViewNativeLayoutSwitchView } from './useTradingViewNativeLayoutSwitchView';

import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';
import type { ITradingViewNativeLayoutChartsView } from './TradingViewNativeLayoutsProvider';

const mockLog = jest.fn<void, [string]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLog(message) } },
  },
}));
jest.mock('../../TradingViewChartLoadingMask', () => ({
  TradingViewChartLoadingMask: ({ testID }: { testID?: string }) => (
    <span data-testid={testID ?? 'loading-mask'} />
  ),
}));

const COVER = 'trading-view-native-layout-switch';
const LOADING = 'trading-view-native-layout-loading';

type ISwitchView = ReturnType<typeof useTradingViewNativeLayoutSwitchView>;

let switchView: ISwitchView;
// What each mounted chart reports, by its label.
let settled: Record<string, boolean> = {};
let rerenderCharts: () => void = () => undefined;
const drawImage = jest.fn();
// How wide each chart's canvas is: 0 for charts that have no size yet.
let canvasWidth = 20;
const failToRead = () => {
  throw new DOMException('The BTC chart is tainted', 'SecurityError');
};

function Chart({ label }: { label: string }) {
  useTradingViewNativeChartSettled(Boolean(settled[label]));
  return (
    <div data-testid={`chart-${label}`}>
      <span>{label}</span>
      <canvas width={canvasWidth} height={10} />
    </div>
  );
}

// A page as the layouts provider builds it, showing `charts` while it is on
// `symbol`. A busy page renders what it shows `renderDelayMs` late.
function Page({
  charts,
  renderDelayMs,
  symbol = 'BTC',
}: {
  charts: string[];
  renderDelayMs?: number;
  symbol?: string;
}) {
  const [view, setView] = useState<ITradingViewNativeLayoutChartsView>({
    hasCharts: true,
    cover: null,
  });
  const [, setVersion] = useState(0);
  rerenderCharts = () => setVersion((version) => version + 1);
  const chartsRef = useRef<HTMLDivElement>(null);
  switchView = useTradingViewNativeLayoutSwitchView({
    chartsRef,
    onChartsViewChange: renderDelayMs
      ? (next) => setTimeout(() => setView(next), renderDelayMs)
      : setView,
    sourceKey: symbol,
  });
  const { chartSettle } = switchView;
  const controller = useMemo(
    () => ({ chartSettle }) as ITradingViewNativeLayoutsController,
    [chartSettle],
  );
  return (
    <TradingViewNativeLayoutsContext.Provider value={controller}>
      <TradingViewNativeLayoutChartsFrame
        chartsRef={chartsRef}
        cover={view.cover}
      >
        {view.hasCharts
          ? charts.map((label) => <Chart key={label} label={label} />)
          : null}
      </TradingViewNativeLayoutChartsFrame>
    </TradingViewNativeLayoutsContext.Provider>
  );
}

const cover = () => screen.queryByTestId(COVER);
const liveChart = (label: string) => screen.queryByTestId(`chart-${label}`);
// The charts' own element: hidden while they draw under the cover.
const chartsElement = (label: string) => liveChart(label)?.parentElement;

function settle(label: string) {
  settled[label] = true;
  act(() => rerenderCharts());
}

// A chart draws the state it reported in the next frame; the page waits two.
const passFrames = () => act(() => jest.advanceTimersByTime(40));

beforeEach(() => {
  jest.useFakeTimers();
  settled = {};
  canvasWidth = 20;
  mockLog.mockClear();
  drawImage.mockReset();
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    // The spy takes the method's last overload, which is not the 2D one.
    .mockReturnValue({ drawImage } as unknown as ReturnType<
      HTMLCanvasElement['getContext']
    >);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useTradingViewNativeLayoutSwitchView', () => {
  it('keeps the picture of the charts it left until the opened ones have drawn', () => {
    const view = render(<Page charts={['BTC']} />);
    const drawn = liveChart('BTC')?.querySelector('canvas');
    act(() => switchView.hideCharts());
    // The charts are away; their picture stands in, canvas included.
    expect(liveChart('BTC')).toBeNull();
    expect(cover()?.textContent).toBe('BTC');
    expect(drawImage).toHaveBeenCalledWith(drawn, 0, 0);
    expect(screen.queryByTestId(LOADING)).toBeNull();

    // The opened layout's charts mount under the picture and draw there.
    view.rerender(<Page charts={['ETH', 'SOL']} />);
    act(() => switchView.returnCharts());
    expect(liveChart('ETH')).not.toBeNull();
    expect(chartsElement('ETH')?.style.visibility).toBe('hidden');
    expect(cover()?.textContent).toBe('BTC');

    // One chart drawn is not the layout drawn.
    settle('ETH');
    passFrames();
    expect(cover()).not.toBeNull();

    settle('SOL');
    passFrames();
    expect(cover()).toBeNull();
    expect(chartsElement('ETH')?.style.visibility).toBe('');
    // Such a switch leaves no line in the log.
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('waits for a chart that started loading again before it showed', () => {
    render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    act(() => switchView.returnCharts());
    settle('BTC');
    // E.g. its candles are replaced before the frame that would show them.
    settled.BTC = false;
    act(() => rerenderCharts());
    passFrames();
    expect(cover()).not.toBeNull();
    settle('BTC');
    passFrames();
    expect(cover()).toBeNull();
  });

  it('shows the charts as they are once they take long to draw', () => {
    render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    // The page takes long to bring them back: the wait starts with them.
    act(() => jest.advanceTimersByTime(1900));
    act(() => switchView.returnCharts());
    act(() => jest.advanceTimersByTime(1900));
    expect(cover()).not.toBeNull();
    act(() => jest.advanceTimersByTime(100));
    expect(cover()).toBeNull();
    expect(liveChart('BTC')).not.toBeNull();
  });

  it.each([
    [
      'gets nothing to draw on',
      () =>
        jest
          .spyOn(HTMLCanvasElement.prototype, 'getContext')
          .mockReturnValue(null),
      '{"blankCount":2,"canvasCount":2}',
    ],
    [
      'cannot be read',
      () => drawImage.mockImplementation(failToRead),
      '{"blankCount":2,"canvasCount":2,"error":{"code":18,"name":"SecurityError"}}',
    ],
  ])(
    'shows the loading state at once when every copy %s',
    (_, failCopies, logged) => {
      failCopies();
      render(<Page charts={['BTC', 'ETH']} />);
      act(() => switchView.hideCharts());
      expect(liveChart('BTC')).toBeNull();
      // Without a chart in it, the picture is empty plots under controls that
      // do nothing.
      expect(cover()?.textContent).toBe('');
      expect(screen.queryByTestId(LOADING)).not.toBeNull();
      expect(mockLog.mock.calls).toEqual([
        [`[TradingViewNativeLayouts] charts picture incomplete: ${logged}`],
      ]);
      // Nothing covers the charts once they are back: they show as they load.
      act(() => switchView.returnCharts());
      expect(cover()).toBeNull();
      expect(liveChart('BTC')).not.toBeNull();
    },
  );

  it('shows the loading state at once when no chart has a size to copy', () => {
    canvasWidth = 0;
    render(<Page charts={['BTC', 'ETH']} />);
    act(() => switchView.hideCharts());
    expect(cover()?.textContent).toBe('');
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    // No copy was tried, so none failed.
    expect(drawImage).not.toHaveBeenCalled();
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('keeps the picture when one of several charts could not be copied', () => {
    drawImage.mockImplementationOnce(failToRead);
    render(<Page charts={['BTC', 'ETH', 'SOL']} />);
    act(() => switchView.hideCharts());
    // The other charts are still what the page showed.
    expect(cover()?.textContent).toBe('BTCETHSOL');
    expect(screen.queryByTestId(LOADING)).toBeNull();
    // It covers the opened charts until they have drawn, as a whole one does.
    act(() => switchView.returnCharts());
    expect(chartsElement('BTC')?.style.visibility).toBe('hidden');
    expect(cover()?.textContent).toBe('BTCETHSOL');
    expect(screen.queryByTestId(LOADING)).toBeNull();
  });

  it('logs a blank picture and charts that never settle, once each', () => {
    // The first canvas gets nothing to draw its copy on and the second cannot
    // be read; the third is copied.
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValueOnce(null);
    drawImage.mockImplementationOnce(failToRead);
    render(<Page charts={['BTC', 'ETH', 'SOL']} />);
    act(() => switchView.hideCharts());
    expect(cover()?.textContent).toBe('BTCETHSOL');
    act(() => jest.advanceTimersByTime(500));
    act(() => switchView.returnCharts());
    settle('ETH');
    act(() => jest.advanceTimersByTime(2000));
    // The page has its charts back all the same.
    expect(cover()).toBeNull();
    expect(chartsElement('BTC')?.style.visibility).toBe('');
    // Counts, the time and the kind of error: no symbol, no text of an error.
    expect(mockLog.mock.calls).toEqual([
      [
        '[TradingViewNativeLayouts] charts picture incomplete: {"blankCount":2,"canvasCount":3,"error":{"code":18,"name":"SecurityError"}}',
      ],
      [
        '[TradingViewNativeLayouts] charts not settled in time: {"elapsedMs":2500,"notSettledCount":2}',
      ],
    ]);
  });

  it('says the layout is loading once the switch takes long', () => {
    render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    act(() => jest.advanceTimersByTime(600));
    // Also while the charts are back and drawing.
    act(() => switchView.returnCharts());
    act(() => jest.advanceTimersByTime(399));
    expect(screen.queryByTestId(LOADING)).toBeNull();
    act(() => jest.advanceTimersByTime(1));
    // Over the picture, which stays.
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    expect(cover()?.textContent).toBe('BTC');
    // The page still changes once, when the charts have drawn.
    settle('BTC');
    passFrames();
    expect(cover()).toBeNull();
    expect(screen.queryByTestId(LOADING)).toBeNull();
  });

  it('takes the picture down once the page is on another symbol', () => {
    const view = render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    expect(cover()?.textContent).toBe('BTC');
    // The page switches to the opened layout's symbol: beside its quote and
    // order form the candles of the symbol before would pass for its own.
    view.rerender(<Page charts={['BTC']} symbol="ETH" />);
    expect(cover()?.textContent).toBe('');
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    expect(liveChart('ETH')).toBeNull();
    // The loading state covers the charts until they have drawn, as the
    // picture would.
    view.rerender(<Page charts={['ETH']} symbol="ETH" />);
    act(() => switchView.returnCharts());
    expect(chartsElement('ETH')?.style.visibility).toBe('hidden');
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    settle('ETH');
    passFrames();
    expect(cover()).toBeNull();
    expect(chartsElement('ETH')?.style.visibility).toBe('');
  });

  it('takes down a picture taken while React was rendering the next symbol', async () => {
    let load: () => void = () => undefined;
    const loaded = new Promise<void>((resolve) => {
      load = resolve;
    });
    function OrderForm({ symbol }: { symbol: string }) {
      if (symbol === 'ETH') use(loaded);
      return <span data-testid="order-form">{symbol}</span>;
    }
    const page = (symbol: string) => (
      <Suspense>
        <Page charts={['BTC']} symbol={symbol} />
        <OrderForm symbol={symbol} />
      </Suspense>
    );
    const orderForm = () => screen.getByTestId('order-form').textContent;
    const view = render(page('BTC'));
    // The page renders on ETH, but its order form is not ready: React gives
    // that render up, keeps BTC on screen and renders again later.
    await act(async () => startTransition(() => view.rerender(page('ETH'))));
    expect(orderForm()).toBe('BTC');
    await act(async () => switchView.hideCharts());
    expect(orderForm()).toBe('BTC');
    expect(cover()?.textContent).toBe('BTC');

    await act(async () => load());
    expect(orderForm()).toBe('ETH');
    expect(cover()?.textContent).toBe('');
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
  });

  it('takes the picture down when the symbol changes under charts that are back', () => {
    const view = render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    act(() => switchView.returnCharts());
    expect(cover()?.textContent).toBe('BTC');
    // E.g. a token picked from the page's market list meanwhile.
    view.rerender(<Page charts={['BTC']} symbol="SOL" />);
    expect(cover()?.textContent).toBe('');
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    expect(liveChart('BTC')).not.toBeNull();
    settle('BTC');
    passFrames();
    expect(cover()).toBeNull();
  });

  it('keeps the picture on screen for a layout opened before the last one drew', () => {
    const view = render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    view.rerender(<Page charts={['ETH']} />);
    act(() => switchView.returnCharts());
    // ETH has not drawn yet: its picture would be an empty chart.
    act(() => switchView.hideCharts());
    expect(liveChart('ETH')).toBeNull();
    expect(cover()?.textContent).toBe('BTC');
    view.rerender(<Page charts={['SOL']} />);
    act(() => switchView.returnCharts());
    settle('SOL');
    passFrames();
    expect(cover()).toBeNull();
    expect(liveChart('SOL')).not.toBeNull();
  });

  it('waits for charts that the page renders after its next frames', () => {
    const view = render(<Page charts={['BTC']} renderDelayMs={100} />);
    act(() => switchView.hideCharts());
    act(() => jest.advanceTimersByTime(100));
    expect(cover()?.textContent).toBe('BTC');
    view.rerender(<Page charts={['ETH']} renderDelayMs={100} />);
    act(() => switchView.returnCharts());
    // Frames pass before the page renders the charts that are back.
    passFrames();
    act(() => jest.advanceTimersByTime(100));
    expect(liveChart('ETH')).not.toBeNull();
    expect(chartsElement('ETH')?.style.visibility).toBe('hidden');
    expect(cover()?.textContent).toBe('BTC');
    settle('ETH');
    passFrames();
    act(() => jest.advanceTimersByTime(100));
    expect(cover()).toBeNull();
  });

  it('shows a page that mounts no chart once it renders them on another symbol', () => {
    const view = render(<Page charts={['BTC']} renderDelayMs={100} />);
    act(() => switchView.hideCharts());
    act(() => jest.advanceTimersByTime(100));
    view.rerender(<Page charts={[]} renderDelayMs={100} />);
    act(() => switchView.returnCharts());
    // The page renders the charts back and its new symbol in one go.
    view.rerender(<Page charts={[]} renderDelayMs={100} symbol="ETH" />);
    act(() => jest.advanceTimersByTime(100));
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    passFrames();
    act(() => jest.advanceTimersByTime(100));
    expect(cover()).toBeNull();
  });

  it('shows a page that mounts no chart at once', () => {
    const view = render(<Page charts={['BTC']} />);
    act(() => switchView.hideCharts());
    view.rerender(<Page charts={[]} />);
    act(() => switchView.returnCharts());
    passFrames();
    expect(cover()).toBeNull();
  });

  it('shows the loading state at once where it has no picture to keep', () => {
    function Empty() {
      const [view, setView] = useState<ITradingViewNativeLayoutChartsView>({
        hasCharts: true,
        cover: null,
      });
      const chartsRef = useRef<HTMLDivElement>(null);
      switchView = useTradingViewNativeLayoutSwitchView({
        chartsRef,
        onChartsViewChange: setView,
        sourceKey: 'BTC',
      });
      return (
        <TradingViewNativeLayoutChartsFrame
          chartsRef={chartsRef}
          cover={view.cover}
        >
          {view.hasCharts ? <span data-testid="chart" /> : null}
        </TradingViewNativeLayoutChartsFrame>
      );
    }
    render(<Empty />);
    act(() => switchView.hideCharts());
    expect(screen.queryByTestId('chart')).toBeNull();
    expect(screen.queryByTestId(LOADING)).not.toBeNull();
    // Nothing covers the charts once they are back: they show as they load.
    act(() => switchView.returnCharts());
    expect(cover()).toBeNull();
    expect(screen.queryByTestId('chart')).not.toBeNull();
  });

  it('shows the charts again when its flows leave the page', () => {
    function Host({ hasFlows }: { hasFlows: boolean }) {
      const [view, setView] = useState<ITradingViewNativeLayoutChartsView>({
        hasCharts: true,
        cover: null,
      });
      const chartsRef = useRef<HTMLDivElement>(null);
      return (
        <>
          {hasFlows ? (
            <Flows
              chartsRef={chartsRef}
              onChartsViewChange={setView}
              sourceKey="BTC"
            />
          ) : null}
          <TradingViewNativeLayoutChartsFrame
            chartsRef={chartsRef}
            cover={view.cover}
          >
            {view.hasCharts ? <Chart label="BTC" /> : null}
          </TradingViewNativeLayoutChartsFrame>
        </>
      );
    }
    function Flows(
      props: Parameters<typeof useTradingViewNativeLayoutSwitchView>[0],
    ) {
      switchView = useTradingViewNativeLayoutSwitchView(props);
      return null;
    }
    const view = render(<Host hasFlows />);
    act(() => switchView.hideCharts());
    expect(liveChart('BTC')).toBeNull();
    view.rerender(<Host hasFlows={false} />);
    expect(cover()).toBeNull();
    expect(liveChart('BTC')).not.toBeNull();
  });
});

describe('copyTradingViewNativeChartsPicture', () => {
  it('copies what is drawn, out of reach of tests, focus and readers', () => {
    const charts = document.createElement('div');
    charts.innerHTML =
      '<div data-testid="controls" style="overflow:auto"><button data-testid="tool">Tool</button></div><canvas width="20" height="10"></canvas>';
    document.body.appendChild(charts);
    const controls = charts.firstElementChild as HTMLElement;
    controls.scrollLeft = 40;
    const picture = copyTradingViewNativeChartsPicture(charts);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const remove = picture?.show(host);
    const copy = host.firstElementChild as HTMLElement;
    expect(copy.textContent).toBe('Tool');
    expect(copy.querySelector('[data-testid]')).toBeNull();
    expect(copy.hasAttribute('inert')).toBe(true);
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    // Scrolled as the page's own row was.
    expect((copy.firstElementChild as HTMLElement).scrollLeft).toBe(40);
    expect(drawImage).toHaveBeenCalledWith(
      charts.querySelector('canvas'),
      0,
      0,
    );
    // The page's own elements keep their test IDs.
    expect(charts.querySelector('[data-testid="tool"]')).not.toBeNull();
    remove?.();
    expect(host.childElementCount).toBe(0);
    charts.remove();
    host.remove();
  });

  it('shows the page’s own icon nodes once the charts are gone', () => {
    const charts = document.createElement('div');
    charts.innerHTML =
      '<button><svg data-testid="file-icon"><use href="/icons/Fx.svg#onekey-Fx"></use></svg></button><svg><use href="#onekey-Inline"></use></svg><canvas width="20" height="10"></canvas>';
    document.body.appendChild(charts);
    const [fileIcon, inlineIcon] = charts.querySelectorAll('svg');
    const host = document.createElement('div');
    document.body.appendChild(host);
    // While the page still shows the charts, the picture has copies only.
    const early = copyTradingViewNativeChartsPicture(charts);
    const removeEarly = early?.show(host);
    expect(charts.contains(fileIcon)).toBe(true);
    expect(host.querySelectorAll('svg')).toHaveLength(2);
    removeEarly?.();

    // A copy of an icon from a file shows late: the charts' own node, free
    // once they left the page, shows at once.
    const picture = copyTradingViewNativeChartsPicture(charts);
    charts.remove();
    const remove = picture?.show(host);
    const shown = host.querySelectorAll('svg');
    expect(shown[0]).toBe(fileIcon);
    expect(shown[0].hasAttribute('data-testid')).toBe(false);
    // An icon of this document needs no lookup; its copy stays.
    expect(shown[1]).not.toBe(inlineIcon);
    // Shown again, e.g. by a development double mount, it is the same.
    remove?.();
    picture?.show(host);
    expect(host.querySelectorAll('svg')[0]).toBe(fileIcon);
    host.remove();
  });

  it('takes no picture where nothing is drawn', () => {
    const charts = document.createElement('div');
    charts.innerHTML = '<span>Loading</span>';
    expect(copyTradingViewNativeChartsPicture(charts)).toBeNull();
    expect(copyTradingViewNativeChartsPicture(null)).toBeNull();
  });

  it('takes no picture when only a plot the page hides was copied', () => {
    const charts = document.createElement('div');
    // A split view with its first panel maximized: the other one stays
    // mounted behind it, hidden.
    charts.innerHTML =
      '<canvas width="40" height="20"></canvas><div style="display:contents;visibility:hidden"><canvas width="20" height="10"></canvas></div>';
    document.body.appendChild(charts);
    const [maximized, covered] = charts.querySelectorAll('canvas');
    jest
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValueOnce(null);
    expect(copyTradingViewNativeChartsPicture(charts)).toBeNull();
    expect(drawImage.mock.calls).toEqual([[covered, 0, 0]]);

    // The plot on screen is the picture, with or without the hidden one.
    drawImage.mockClear();
    drawImage.mockImplementationOnce(() => undefined);
    drawImage.mockImplementationOnce(failToRead);
    expect(copyTradingViewNativeChartsPicture(charts)).not.toBeNull();
    expect(drawImage.mock.calls).toEqual([
      [maximized, 0, 0],
      [covered, 0, 0],
    ]);
    charts.remove();
  });

  it('takes no picture of a blank plot beside a canvas that is not one', () => {
    const charts = document.createElement('div');
    // A chart's plot, then the price scales of the symbols compared on it.
    charts.innerHTML =
      '<canvas width="20" height="10"></canvas><canvas data-chart-axis width="5" height="10"></canvas>';
    const [plot, scales] = charts.querySelectorAll('canvas');
    const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext');
    getContext.mockReturnValueOnce(null);
    expect(copyTradingViewNativeChartsPicture(charts)).toBeNull();
    // The scales were copied, and show no chart on their own.
    expect(drawImage.mock.calls).toEqual([[scales, 0, 0]]);

    // A plot without its scales is still the chart.
    drawImage.mockClear();
    drawImage.mockImplementationOnce(() => undefined);
    drawImage.mockImplementationOnce(failToRead);
    expect(copyTradingViewNativeChartsPicture(charts)).not.toBeNull();
    expect(drawImage.mock.calls).toEqual([
      [plot, 0, 0],
      [scales, 0, 0],
    ]);
  });
});
