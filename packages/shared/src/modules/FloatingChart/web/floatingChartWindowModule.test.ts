import { OneKeyLocalError } from '../../../errors';

import { createFloatingChartWindowModule } from './floatingChartWindowModule';

import type {
  IFloatingChartAppearance,
  IFloatingChartInstrument,
} from '../types';

const mockShow = jest.fn();
const mockDispose = jest.fn();
let mockMountFails = false;
const mockMount = jest.fn((_window: unknown, _config: unknown) => {
  if (mockMountFails) throw new OneKeyLocalError('No canvas');
  return { show: mockShow, dispose: mockDispose };
});
let mockMasked = false;

jest.mock('./floatingChartWindow', () => ({
  mountFloatingChartWindow: (window: unknown, config: unknown) =>
    mockMount(window, config),
}));
jest.mock('../../../travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => mockMasked },
}));

class FakeWindow {
  private readonly listeners = new Map<string, () => void>();

  readonly document = { body: { style: { background: '' } } };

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
  title: 'BTCUSDC',
  badge: 'Perp',
  interval: { label: '1H', source: '1h', sourceSeconds: 3600 },
};
const appearance = {
  locale: 'en-US',
  colors: { background: '#101010' },
} as IFloatingChartAppearance;

const flush = async () => {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
};

describe('floating chart in a window of the page', () => {
  // The app's page, which the test environment lacks.
  const pageListeners = new Set<() => void>();
  const leavePage = () => [...pageListeners].forEach((listener) => listener());
  let windows: FakeWindow[];
  let requestWindow: jest.Mock<Promise<Window>, []>;
  let isAvailable: boolean;
  let floatingChart: ReturnType<typeof createFloatingChartWindowModule>;

  beforeAll(() => {
    globalThis.addEventListener = ((_type: string, listener: () => void) =>
      pageListeners.add(listener)) as unknown as typeof addEventListener;
    globalThis.removeEventListener = ((_type: string, listener: () => void) =>
      pageListeners.delete(listener)) as unknown as typeof removeEventListener;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    pageListeners.clear();
    mockMasked = false;
    mockMountFails = false;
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

  it('opens one window and moves it between tokens', async () => {
    await floatingChart.open(instrument, appearance);
    expect(floatingChart.getState()).toEqual({ isOpen: true, coin: 'BTC' });
    expect(windows[0].document.body.style.background).toBe('#101010');
    expect(mockMount).toHaveBeenCalledWith(windows[0], {
      instrument,
      appearance,
    });

    const eth = { ...instrument, coin: 'ETH', title: 'ETHUSDC' };
    await floatingChart.open(eth, appearance);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenLastCalledWith({ instrument: eth, appearance });
    expect(floatingChart.getState()).toEqual({ isOpen: true, coin: 'ETH' });

    const dark = { ...appearance, locale: 'ja' };
    await floatingChart.update(dark);
    expect(mockShow).toHaveBeenLastCalledWith({
      instrument: eth,
      appearance: dark,
    });
  });

  it('is open only once the window draws', async () => {
    const mountsWhenOpen: number[] = [];
    floatingChart.subscribe(() =>
      mountsWhenOpen.push(mockMount.mock.calls.length),
    );
    await floatingChart.open(instrument, appearance);
    expect(mountsWhenOpen).toEqual([1]);
  });

  it('closes a window it cannot draw into, and opens again', async () => {
    mockMountFails = true;
    await expect(floatingChart.open(instrument, appearance)).rejects.toThrow(
      'No canvas',
    );
    expect(windows[0].close).toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(pageListeners.size).toBe(0);

    mockMountFails = false;
    await floatingChart.open(instrument, appearance);
    expect(requestWindow).toHaveBeenCalledTimes(2);
    expect(floatingChart.getState()).toEqual({ isOpen: true, coin: 'BTC' });
  });

  it('follows the window closing from its own controls', async () => {
    await floatingChart.open(instrument, appearance);
    windows[0].fire('pagehide');
    expect(floatingChart.getState()).toEqual({ isOpen: false });
    expect(mockDispose).toHaveBeenCalledTimes(1);
    // An update for the closed window goes nowhere.
    await floatingChart.update(appearance);
    expect(mockShow).not.toHaveBeenCalled();

    await floatingChart.open(instrument, appearance);
    expect(requestWindow).toHaveBeenCalledTimes(2);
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
    expect(mockMount).not.toHaveBeenCalled();
  });

  it('does not draw into a window closed while it loaded', async () => {
    const opened = floatingChart.open(instrument, appearance);
    await Promise.resolve();
    await Promise.resolve();
    windows[0]?.fire('pagehide');
    await opened;
    await flush();
    expect(mockMount).not.toHaveBeenCalled();
    expect(floatingChart.getState()).toEqual({ isOpen: false });
  });
});
