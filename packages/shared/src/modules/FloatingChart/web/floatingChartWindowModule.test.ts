import { OneKeyLocalError } from '../../../errors';

import {
  FLOATING_CHART_TITLE_HEIGHT,
  createFloatingChartWindowModule,
} from './floatingChartWindowModule';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
  IFloatingChartSize,
} from '../types';

let mockMasked = false;

jest.mock('../../../travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => mockMasked },
}));

class FakeWindow {
  private readonly listeners = new Map<string, () => void>();

  readonly document = {
    title: '',
    documentElement: { lang: '', style: { height: '' } },
    body: {
      style: { background: '', height: '', margin: '', overflow: '' },
    },
  };

  close = jest.fn(() => this.fire('pagehide'));

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }

  fire(type: string) {
    const listener = this.listeners.get(type);
    this.listeners.delete(type);
    listener?.();
  }
}

const instrument: IFloatingChartInstrument = {
  coin: 'BTC',
  title: 'BTC-USDC',
  badge: 'Perp',
  interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
};
const appearance = {
  locale: 'en-US',
  colors: { background: '#101010' },
} as IFloatingChartAppearance;

describe('floating chart in a window of the page', () => {
  // The app's page, which the test environment lacks.
  const pageListeners = new Set<() => void>();
  const leavePage = () => [...pageListeners].forEach((listener) => listener());
  let windows: FakeWindow[];
  let requestWindow: jest.Mock<Promise<Window>, [IFloatingChartSize?]>;
  let isAvailable: boolean;
  let floatingChart: ReturnType<typeof createFloatingChartWindowModule>;

  beforeAll(() => {
    globalThis.addEventListener = ((_type: string, listener: () => void) =>
      pageListeners.add(
        listener,
      )) as unknown as typeof globalThis.addEventListener;
    globalThis.removeEventListener = ((_type: string, listener: () => void) =>
      pageListeners.delete(
        listener,
      )) as unknown as typeof globalThis.removeEventListener;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    pageListeners.clear();
    mockMasked = false;
    isAvailable = true;
    windows = [];
    requestWindow = jest.fn(async () => {
      const chartWindow = new FakeWindow();
      windows.push(chartWindow);
      return chartWindow as unknown as Window;
    });
    floatingChart = createFloatingChartWindowModule({
      isAvailable: () => isAvailable,
      requestWindow,
      // As a browser's window, whose title bar shows the site's address.
      titleBarShowsTitle: false,
    });
  });

  it('is offered where the window opens, outside Travel Mode', async () => {
    expect(floatingChart.isSupported()).toBe(true);
    await expect(floatingChart.hasPermission()).resolves.toBe(true);
    mockMasked = true;
    expect(floatingChart.isSupported()).toBe(false);
    mockMasked = false;
    isAvailable = false;
    expect(floatingChart.isSupported()).toBe(false);
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'unavailable',
    );
    expect(requestWindow).not.toHaveBeenCalled();
  });

  it('hands the app an empty window in its look to render the chart into', async () => {
    await floatingChart.open(instrument, appearance);
    const [chartWindow] = windows;
    expect(floatingChart.getState()).toEqual({
      isOpen: true,
      coin: 'BTC',
      host: {
        window: chartWindow,
        title: 'BTC-USDC',
        titleBarShowsTitle: false,
      },
    });
    const { title, documentElement, body } = chartWindow.document;
    expect(title).toBe('BTC-USDC');
    expect(documentElement.lang).toBe('en-US');
    // The chart fills the window, which shows no page of its own.
    expect(documentElement.style.height).toBe('100%');
    expect(body.style).toEqual({
      background: '#101010',
      height: '100%',
      margin: '0',
      overflow: 'hidden',
    });
  });

  it('says when the title bar of the window names the instrument', async () => {
    // As the desktop app's window, whose title bar shows its page title.
    const desktopChart = createFloatingChartWindowModule({
      isAvailable: () => true,
      requestWindow,
      titleBarShowsTitle: true,
    });
    await desktopChart.open(instrument, appearance);
    expect(desktopChart.getState().host).toEqual({
      window: windows[0],
      title: 'BTC-USDC',
      titleBarShowsTitle: true,
    });
    expect(windows[0].document.title).toBe('BTC-USDC');

    await desktopChart.open(
      { ...instrument, coin: 'ETH', title: 'ETH-USDC' },
      appearance,
    );
    expect(windows[0].document.title).toBe('ETH-USDC');
    expect(desktopChart.getState().host?.titleBarShowsTitle).toBe(true);
  });

  it('opens the window at the size of the chart on the page', async () => {
    // A browser's window adds the row naming the instrument.
    await floatingChart.open(instrument, appearance, {
      chartSize: { width: 840.4, height: 549.6 },
    });
    expect(requestWindow).toHaveBeenLastCalledWith({
      width: 840,
      height: 550 + FLOATING_CHART_TITLE_HEIGHT,
    });
    await floatingChart.close();

    // Without a measured chart, the platform's own size.
    await floatingChart.open(instrument, appearance, {
      chartSize: { width: 0, height: 0 },
    });
    expect(requestWindow).toHaveBeenLastCalledWith(undefined);
    await floatingChart.close();
    await floatingChart.open(instrument, appearance);
    expect(requestWindow).toHaveBeenLastCalledWith(undefined);

    // Moving the open window to another token keeps its size.
    await floatingChart.open(instrument, appearance, {
      chartSize: { width: 900, height: 600 },
    });
    expect(requestWindow).toHaveBeenCalledTimes(3);

    // The desktop app's title bar names it instead.
    const desktopChart = createFloatingChartWindowModule({
      isAvailable: () => true,
      requestWindow,
      titleBarShowsTitle: true,
    });
    await desktopChart.open(instrument, appearance, {
      chartSize: { width: 840, height: 550 },
    });
    expect(requestWindow).toHaveBeenLastCalledWith({ width: 840, height: 550 });
  });

  it('moves the one window between tokens', async () => {
    await floatingChart.open(instrument, appearance);
    const states: unknown[] = [];
    floatingChart.subscribe(() => states.push(floatingChart.getState()));

    await floatingChart.open(
      { ...instrument, coin: 'ETH', title: 'ETH-USDC' },
      appearance,
    );
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(states).toEqual([
      {
        isOpen: true,
        coin: 'ETH',
        host: {
          window: windows[0],
          title: 'ETH-USDC',
          titleBarShowsTitle: false,
        },
      },
    ]);
    expect(windows[0].document.title).toBe('ETH-USDC');

    // The app renders the chart in its own look, so there is none to pass on.
    await floatingChart.update({ ...appearance, locale: 'ja' });
    expect(states).toHaveLength(1);
    expect(windows[0].document.documentElement.lang).toBe('en-US');
  });

  it('follows the window closing from its own controls', async () => {
    await floatingChart.open(instrument, appearance);
    windows[0].fire('pagehide');
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(pageListeners.size).toBe(0);

    await floatingChart.open(instrument, appearance);
    expect(requestWindow).toHaveBeenCalledTimes(2);
    expect(floatingChart.getState().host?.window).toBe(windows[1]);
    await floatingChart.close();
    expect(windows[1].close).toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
  });

  it('closes the window with the app page', async () => {
    await floatingChart.open(instrument, appearance);
    leavePage();
    expect(windows[0].close).toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(pageListeners.size).toBe(0);
  });

  it('stays closed when the window is refused', async () => {
    requestWindow.mockRejectedValueOnce(
      new OneKeyLocalError('NotAllowedError'),
    );
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'NotAllowedError',
    );
    expect(floatingChart.getState()).toEqual({ isOpen: false });

    // The next press opens one.
    await floatingChart.open(instrument, appearance);
    expect(floatingChart.getState().isOpen).toBe(true);
  });

  it('opens one window for presses that come together', async () => {
    await Promise.all([
      floatingChart.open(instrument, appearance),
      floatingChart.open({ ...instrument, coin: 'ETH' }, appearance),
    ]);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(floatingChart.getState().coin).toBe('ETH');
  });
});
